const express = require("express");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const QRCode = require("qrcode");
const { Server } = require("socket.io");

const PORT = Number(process.env.PORT || 3000);
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const prompts = [
  "a dragon making pancakes",
  "a robot at a birthday party",
  "a shark in sunglasses",
  "a haunted toaster",
  "a moonwalking astronaut",
  "a cat running for mayor",
  "a pirate at the dentist",
  "a wizard stuck in traffic",
  "a dinosaur playing soccer",
  "a sandwich with stage fright",
  "a mermaid ordering coffee",
  "a sleepy volcano",
  "a detective banana",
  "a penguin on a roller coaster",
  "a ghost taking a selfie",
  "a cowboy riding a vacuum",
  "a superhero afraid of heights",
  "a duck in a courtroom",
  "a snowman at the beach",
  "a frog doing karaoke"
];

const state = {
  phase: "lobby",
  round: 0,
  artistId: null,
  prompt: "",
  promptOptions: [],
  promptStatus: "idle",
  players: {},
  playerOrder: [],
  strokes: [],
  guesses: [],
  guessedPlayerIds: [],
  lastWinnerId: null,
  lastWinningGuessId: null,
  lastResult: null,
  countdownEndsAt: null,
  countdownTimer: null
};

function localAddress() {
  const nets = os.networkInterfaces();
  for (const addresses of Object.values(nets)) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal) {
        return address.address;
      }
    }
  }
  return "localhost";
}

const host = localAddress();
const joinUrl = `http://${host}:${PORT}/player`;
let qrDataUrl = "";

function publicState() {
  return {
    phase: state.phase,
    round: state.round,
    artistId: state.artistId,
    artistName: state.artistId ? state.players[state.artistId]?.name : "",
    players: state.playerOrder
      .map((id) => state.players[id])
      .filter(Boolean)
      .map(({ id, name, score, connected, photo }) => ({ id, name, score, connected, photo })),
    strokes: state.strokes,
    guesses: state.guesses.map((guess) => ({
      id: guess.id,
      playerId: guess.playerId,
      playerName: state.players[guess.playerId]?.name || "Mystery player",
      text: guess.text
    })),
    votes: {},
    lastWinnerId: state.lastWinnerId,
    lastWinningGuessId: state.lastWinningGuessId,
    lastResult: state.lastResult,
    promptStatus: state.promptStatus,
    countdownEndsAt: state.countdownEndsAt,
    guessedPlayerIds: state.guessedPlayerIds,
    promptReveal: state.phase === "results" ? state.prompt : "",
    joinUrl,
    qrDataUrl
  };
}

function privateState(playerId) {
  return {
    ...publicState(),
    you: state.players[playerId] || null,
    prompt: state.artistId === playerId ? state.prompt : "",
    promptOptions: state.artistId === playerId ? state.promptOptions : []
  };
}

function emitState() {
  io.to("host").emit("state", publicState());
  for (const id of state.playerOrder) {
    io.to(`player:${id}`).emit("state", privateState(id));
  }
}

function cleanName(name) {
  const cleaned = String(name || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 22);
  const blocked = [
    /n[\W_]*i[\W_]*g[\W_]*(?:g|q)[\W_]*(?:e|a)[\W_]*r/i,
    /f[\W_]*a[\W_]*g/i,
    /r[\W_]*e[\W_]*t[\W_]*a[\W_]*r[\W_]*d/i
  ];
  if (blocked.some((pattern) => pattern.test(cleaned))) {
    return `Player ${Math.floor(1000 + Math.random() * 9000)}`;
  }
  return cleaned;
}

function nextArtistId() {
  const active = state.playerOrder.filter((id) => state.players[id]?.connected);
  if (active.length === 0) return null;
  if (!state.artistId) return active[0];
  const currentIndex = active.indexOf(state.artistId);
  return active[(currentIndex + 1 + active.length) % active.length];
}

function activeGuessers() {
  return state.playerOrder.filter((id) => state.players[id]?.connected && id !== state.artistId);
}

function fallbackPromptOptions() {
  const subjects = ["taco", "wizard", "toaster", "penguin", "banana", "robot", "frog", "sock", "pizza", "ghost"];
  const situations = [
    "at a job interview",
    "losing a dance battle",
    "trying to parallel park",
    "hosting a tiny parade",
    "stuck in an elevator",
    "making breakfast badly",
    "at the dentist",
    "running a lemonade stand",
    "doing karaoke",
    "taking a dramatic selfie"
  ];
  const picks = new Set();
  while (picks.size < 3) {
    const subject = subjects[Math.floor(Math.random() * subjects.length)];
    const situation = situations[Math.floor(Math.random() * situations.length)];
    picks.add(`a ${subject} ${situation}`);
  }
  return [...picks];
}

function parsePromptOptions(text) {
  const matches = String(text || "").match(/\[[^\[\]]*\]/g) || [];
  for (const match of matches.reverse()) {
    try {
      const parsed = JSON.parse(match);
      if (!Array.isArray(parsed)) continue;
      const clean = parsed
        .map((item) => String(item || "").trim().toLowerCase())
        .filter((item) => item.length >= 8 && item.length <= 46)
        .slice(0, 3);
      if (clean.length === 3) return clean;
    } catch {
      // Keep scanning; Codex CLI output can include non-JSON bracketed warnings.
    }
  }
  return null;
}

function generatePromptOptions() {
  state.promptStatus = "generating";
  state.promptOptions = fallbackPromptOptions();
  emitState();

  const prompt = [
    "Return only a JSON array of exactly three strings.",
    "Make them fresh Pictionary drawing prompts for a living-room party game.",
    "Each prompt must be simple to draw in under a minute, funny, family-friendly, concrete, and visually distinct.",
    "Use 3 to 6 words each. Avoid celebrities, brands, politics, insults, slurs, abstract concepts, and anything sexual or graphic.",
    "Examples of the right vibe: \"a nervous taco\", \"a robot babysitter\", \"a wizard on a skateboard\"."
  ].join(" ");

  const child = execFile(
    "codex",
    [
      "exec",
      "--skip-git-repo-check",
      "--ephemeral",
      "--sandbox",
      "read-only",
      prompt
    ],
    { cwd: __dirname, timeout: 35000, maxBuffer: 1024 * 1024 },
    (error, stdout, stderr) => {
      if (state.phase !== "prompt_select") return;
      const options = !error && parsePromptOptions(`${stdout}\n${stderr}`);
      if (options) {
        state.promptOptions = options;
        state.promptStatus = "ready";
      } else {
        state.promptStatus = "fallback";
      }
      emitState();
    }
  );
  if (child.stdin) child.stdin.end();

  child.on("error", () => {
    if (state.phase !== "prompt_select") return;
    state.promptStatus = "fallback";
    emitState();
  });
}

function clearCountdown() {
  if (state.countdownTimer) clearTimeout(state.countdownTimer);
  state.countdownTimer = null;
  state.countdownEndsAt = null;
}

function startRound() {
  const active = state.playerOrder.filter((id) => state.players[id]?.connected);
  if (active.length < 2) return;
  clearCountdown();
  state.phase = "prompt_select";
  state.round += 1;
  state.artistId = nextArtistId();
  state.prompt = "";
  state.promptOptions = fallbackPromptOptions();
  state.promptStatus = "queued";
  state.strokes = [];
  state.guesses = [];
  state.guessedPlayerIds = [];
  state.lastWinnerId = null;
  state.lastWinningGuessId = null;
  state.lastResult = null;
  generatePromptOptions();
}

function finishRound(winnerId = null) {
  clearCountdown();
  const winner = winnerId && state.players[winnerId] && winnerId !== state.artistId ? state.players[winnerId] : null;
  state.phase = "results";
  state.lastWinnerId = winner?.id || null;
  state.lastWinningGuessId = null;
  state.lastResult = winner ? "correct" : "skipped";

  if (winner) winner.score += 1000;
  if (winner && state.players[state.artistId]) state.players[state.artistId].score += 500;
}

function startCountdownIfEveryoneGuessed() {
  if (state.phase !== "drawing") return;
  const guessers = activeGuessers();
  if (!guessers.length) return;
  const guessed = new Set(state.guessedPlayerIds);
  if (!guessers.every((id) => guessed.has(id))) return;

  state.phase = "countdown";
  state.countdownEndsAt = Date.now() + 5000;
  state.countdownTimer = setTimeout(() => {
    if (state.phase === "countdown") {
      finishRound();
      emitState();
    }
  }, 5100);
}

function cleanPhoto(photo) {
  const value = String(photo || "");
  if (!value.startsWith("data:image/")) return "";
  if (value.length > 220000) return "";
  return value;
}

app.get("/display", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "display.html"));
});

app.get("/player", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "player.html"));
});

app.get("/", (_req, res) => {
  res.redirect("/display");
});

app.get("/favicon.ico", (_req, res) => {
  res.status(204).end();
});

io.on("connection", (socket) => {
  socket.on("host:join", () => {
    socket.join("host");
    socket.emit("state", publicState());
  });

  socket.on("player:join", ({ name, playerId, photo }) => {
    const cleanedName = cleanName(name);
    if (!cleanedName) {
      socket.emit("join:error", "Pick a name first.");
      return;
    }
    const cleanedPhoto = cleanPhoto(photo);
    if (!cleanedPhoto) {
      socket.emit("join:error", "Take a face photo first.");
      return;
    }

    let id = playerId && state.players[playerId] ? playerId : socket.id;
    if (!state.players[id]) {
      state.players[id] = { id, name: cleanedName, photo: cleanedPhoto, score: 0, connected: true };
      state.playerOrder.push(id);
    } else {
      state.players[id].name = cleanedName;
      state.players[id].photo = cleanedPhoto;
      state.players[id].connected = true;
    }

    socket.data.playerId = id;
    socket.join(`player:${id}`);
    socket.emit("player:joined", { playerId: id });
    emitState();
  });

  socket.on("host:start", () => {
    startRound();
    emitState();
  });

  socket.on("host:phase", (phase) => {
    if (phase === "results" && (state.phase === "drawing" || state.phase === "countdown")) finishRound();
    emitState();
  });

  socket.on("host:reset", () => {
    state.playerOrder = state.playerOrder.filter((id) => state.players[id]?.connected);
    for (const id of Object.keys(state.players)) {
      if (!state.players[id].connected) delete state.players[id];
    }
    state.phase = "lobby";
    state.round = 0;
    state.artistId = null;
    state.prompt = "";
    state.promptOptions = [];
    state.promptStatus = "idle";
    state.strokes = [];
    state.guesses = [];
    state.guessedPlayerIds = [];
    state.lastWinnerId = null;
    state.lastWinningGuessId = null;
    state.lastResult = null;
    clearCountdown();
    for (const player of Object.values(state.players)) player.score = 0;
    emitState();
  });

  socket.on("prompt:choose", (prompt) => {
    const playerId = socket.data.playerId;
    const selected = String(prompt || "").trim();
    if (state.phase !== "prompt_select" || playerId !== state.artistId) return;
    if (!state.promptOptions.includes(selected)) return;
    state.prompt = selected;
    state.phase = "drawing";
    state.promptStatus = "chosen";
    emitState();
  });

  socket.on("draw:stroke", (stroke) => {
    const playerId = socket.data.playerId;
    if (state.phase !== "drawing" || playerId !== state.artistId) return;
    const cleanStroke = {
      color: String(stroke.color || "#101018").slice(0, 16),
      width: Math.max(2, Math.min(24, Number(stroke.width) || 6)),
      points: Array.isArray(stroke.points)
        ? stroke.points
            .slice(0, 1600)
            .map((point) => ({ x: Number(point.x), y: Number(point.y) }))
            .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
        : []
    };
    if (cleanStroke.points.length < 1) return;
    state.strokes.push(cleanStroke);
    io.emit("draw:stroke", cleanStroke);
  });

  socket.on("draw:clear", () => {
    const playerId = socket.data.playerId;
    if (state.phase !== "drawing" || playerId !== state.artistId) return;
    state.strokes = [];
    io.emit("draw:clear");
    emitState();
  });

  socket.on("guess:submit", (text) => {
    const playerId = socket.data.playerId;
    if (state.phase !== "drawing" || !playerId || playerId === state.artistId) return;
    const cleaned = String(text || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!cleaned) return;
    const existing = state.guesses.find((guess) => guess.playerId === playerId);
    if (existing) existing.text = cleaned;
    else state.guesses.push({ id: `${playerId}-${Date.now()}`, playerId, text: cleaned });
    if (!state.guessedPlayerIds.includes(playerId)) state.guessedPlayerIds.push(playerId);
    startCountdownIfEveryoneGuessed();
    emitState();
  });

  socket.on("round:correct", (winnerId) => {
    const playerId = socket.data.playerId;
    if ((state.phase !== "drawing" && state.phase !== "countdown") || playerId !== state.artistId) return;
    finishRound(winnerId);
    emitState();
  });

  socket.on("disconnect", () => {
    const playerId = socket.data.playerId;
    if (playerId && state.players[playerId]) {
      state.players[playerId].connected = false;
      emitState();
    }
  });
});

QRCode.toDataURL(joinUrl, { margin: 1, width: 280 })
  .then((dataUrl) => {
    qrDataUrl = dataUrl;
  })
  .catch(() => {
    qrDataUrl = "";
  })
  .finally(() => {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`Display: http://localhost:${PORT}/display`);
      console.log(`Phones:  ${joinUrl}`);
    });
  });
