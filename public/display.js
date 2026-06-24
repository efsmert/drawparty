const socket = io();
const canvas = document.getElementById("displayCanvas");
const overlay = document.getElementById("canvasOverlay");
const playerList = document.getElementById("playerList");
const activityList = document.getElementById("activityList");
const activityTitle = document.getElementById("activityTitle");
const headline = document.getElementById("headline");
const phaseLabel = document.getElementById("phaseLabel");
const roundLabel = document.getElementById("roundLabel");
const joinUrl = document.getElementById("joinUrl");
const qrCode = document.getElementById("qrCode");
const primaryButton = document.getElementById("primaryButton");
const secondaryButton = document.getElementById("secondaryButton");

let currentState = null;

socket.emit("host:join");
DrawParty.clearCanvas(canvas);
setInterval(() => {
  if (currentState?.phase === "countdown") render(currentState);
}, 250);

socket.on("state", (state) => {
  currentState = state;
  render(state);
});

socket.on("draw:stroke", (stroke) => {
  if (currentState) currentState.strokes = [...(currentState.strokes || []), stroke];
  DrawParty.drawStroke(canvas, stroke);
});
socket.on("draw:clear", () => {
  if (currentState) currentState.strokes = [];
  DrawParty.clearCanvas(canvas);
});

primaryButton.addEventListener("click", () => {
  if (!currentState) return;
  if (currentState.phase === "lobby" || currentState.phase === "results") socket.emit("host:start");
  if (currentState.phase === "drawing" || currentState.phase === "countdown") socket.emit("host:phase", "results");
});

secondaryButton.addEventListener("click", () => socket.emit("host:reset"));

function render(state) {
  DrawParty.renderAll(canvas, state.strokes);
  phaseLabel.textContent = DrawParty.phaseNames[state.phase] || state.phase;
  roundLabel.textContent = `Round ${state.round}`;
  joinUrl.textContent = state.joinUrl;
  if (state.qrDataUrl) qrCode.src = state.qrDataUrl;

  const canStart = state.players.length >= 2;
  primaryButton.disabled = !canStart && (state.phase === "lobby" || state.phase === "results");
  primaryButton.textContent = {
    lobby: canStart ? "Start Game" : "Need 2 Players",
    prompt_select: "Choosing...",
    drawing: "Reveal / Skip",
    countdown: "Reveal Now",
    results: "Next Round"
  }[state.phase] || "Continue";
  primaryButton.disabled = primaryButton.disabled || state.phase === "prompt_select";

  overlay.classList.toggle("hidden", state.phase !== "lobby");
  headline.textContent = headlineFor(state);
  renderPlayers(state);
  renderActivity(state);
}

function headlineFor(state) {
  if (state.phase === "lobby") return "DrawParty";
  if (state.phase === "prompt_select") return `${state.artistName} is choosing`;
  if (state.phase === "drawing") return `${state.artistName} is drawing`;
  if (state.phase === "countdown") return "All guesses are in";
  if (state.phase === "results") {
    const winner = state.players.find((player) => player.id === state.lastWinnerId);
    return winner ? `${winner.name} got it` : "Prompt revealed";
  }
  return "DrawParty";
}

function renderPlayers(state) {
  playerList.innerHTML = state.players.length
    ? state.players
        .map((player) => {
          const role = player.id === state.artistId ? "Artist" : `${player.score} pts`;
          return `<div class="player-row player-row-photo ${player.connected ? "" : "dim"}">
            <img class="face-thumb" alt="" src="${player.photo || ""}" />
            <span>${DrawParty.escapeHtml(player.name)}</span>
            <strong>${role}</strong>
          </div>`;
        })
        .join("")
    : `<p class="muted">No players yet.</p>`;
}

function renderActivity(state) {
  if (state.phase === "lobby") {
    activityTitle.textContent = "Join";
    activityList.innerHTML = `<p class="muted">Scan the QR code, take a face photo, and join on the same Wi-Fi.</p>`;
    return;
  }

  if (state.phase === "prompt_select") {
    activityTitle.textContent = "Prompt Cards";
    const promptStatus = state.promptStatus === "fallback" ? "Backup cards are ready." : state.promptStatus === "ready" ? "Fresh Codex cards are ready." : "Codex is making three fresh prompts.";
    activityList.innerHTML = `<div class="result-card"><span>Artist phone</span><strong>${promptStatus}</strong><p>${DrawParty.escapeHtml(state.artistName)} chooses one privately.</p></div>`;
    return;
  }

  if (state.phase === "drawing") {
    activityTitle.textContent = "Live Guesses";
    const guessers = state.players.filter((player) => player.id !== state.artistId && player.connected);
    const guessed = new Set(state.guessedPlayerIds || []);
    const guessProgress = guessers.length ? `<p class="muted">${guessed.size}/${guessers.length} players have guessed.</p>` : "";
    activityList.innerHTML = state.guesses.length
      ? state.guesses
          .map((guess) => `<div class="guess-card"><span>${DrawParty.escapeHtml(guess.playerName)}</span><strong>${DrawParty.escapeHtml(guess.text)}</strong></div>`)
          .join("") + guessProgress
      : `<div class="result-card"><span>Artist controls</span><strong>Draw until somebody shouts the answer.</strong><p>The artist taps the correct player on their phone.</p></div>`;
    return;
  }

  if (state.phase === "countdown") {
    activityTitle.textContent = "Locked";
    activityList.innerHTML = `<div class="result-card answer-card"><span>Everybody guessed</span><strong>${DrawParty.escapeHtml(countdownText(state))}</strong><p>No more guesses. The artist can still mark who got it.</p></div>`;
    return;
  }

  if (state.phase === "results") {
    activityTitle.textContent = "Answer";
    const winner = state.players.find((player) => player.id === state.lastWinnerId);
    activityList.innerHTML = `<div class="result-card answer-card">
      <span>Original prompt</span>
      <strong>${DrawParty.escapeHtml(state.promptReveal || "No prompt")}</strong>
      <p>${winner ? `${DrawParty.escapeHtml(winner.name)} +1000, artist +500.` : "No points awarded this round."}</p>
    </div>`;
  }
}

function countdownText(state) {
  if (!state.countdownEndsAt) return "Revealing soon";
  return `Revealing in ${Math.max(0, Math.ceil((state.countdownEndsAt - Date.now()) / 1000))}`;
}
