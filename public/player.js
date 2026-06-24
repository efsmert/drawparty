const socket = io();
const joinCard = document.getElementById("joinCard");
const joinForm = document.getElementById("joinForm");
const nameInput = document.getElementById("nameInput");
const photoInput = document.getElementById("photoInput");
const photoPreview = document.getElementById("photoPreview");
const controller = document.getElementById("controller");
const phoneFace = document.getElementById("phoneFace");
const phonePhase = document.getElementById("phonePhase");
const phoneHeadline = document.getElementById("phoneHeadline");
const scoreBadge = document.getElementById("scoreBadge");
const promptCard = document.getElementById("promptCard");
const promptLabel = document.getElementById("promptLabel");
const promptText = document.getElementById("promptText");
const promptChoiceList = document.getElementById("promptChoiceList");
const drawTools = document.getElementById("drawTools");
const swatches = document.getElementById("swatches");
const brushSize = document.getElementById("brushSize");
const clearButton = document.getElementById("clearButton");
const phoneCanvasWrap = document.getElementById("phoneCanvasWrap");
const phoneCanvas = document.getElementById("phoneCanvas");
const guessForm = document.getElementById("guessForm");
const guessInput = document.getElementById("guessInput");
const voteList = document.getElementById("voteList");
const waitingCard = document.getElementById("waitingCard");

let playerId = localStorage.getItem("drawPartyPlayerId") || "";
let currentState = null;
let selectedColor = DrawParty.colors[0];
let drawing = false;
let currentStroke = null;
let facePhoto = localStorage.getItem("drawPartyPhoto") || "";

nameInput.value = localStorage.getItem("drawPartyName") || "";
if (facePhoto) renderPhotoPreview(facePhoto);
DrawParty.clearCanvas(phoneCanvas);

DrawParty.colors.forEach((color) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `swatch ${color === selectedColor ? "active" : ""}`;
  button.style.background = color;
  button.setAttribute("aria-label", `Use ${color}`);
  button.addEventListener("click", () => {
    selectedColor = color;
    document.querySelectorAll(".swatch").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
  });
  swatches.appendChild(button);
});

joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!facePhoto) {
    photoPreview.textContent = "Take a selfie first";
    photoPreview.classList.add("photo-error");
    return;
  }
  localStorage.setItem("drawPartyName", name);
  localStorage.setItem("drawPartyPhoto", facePhoto);
  socket.emit("player:join", { name, playerId, photo: facePhoto });
});

photoInput.addEventListener("change", async () => {
  const file = photoInput.files && photoInput.files[0];
  if (!file) return;
  facePhoto = await compressPhoto(file);
  localStorage.setItem("drawPartyPhoto", facePhoto);
  renderPhotoPreview(facePhoto);
});

socket.on("join:error", (message) => {
  photoPreview.textContent = message;
  photoPreview.classList.add("photo-error");
});

socket.on("player:joined", (payload) => {
  playerId = payload.playerId;
  localStorage.setItem("drawPartyPlayerId", playerId);
  joinCard.classList.add("hidden");
  controller.classList.remove("hidden");
});

socket.on("state", (state) => {
  currentState = state;
  render(state);
});
setInterval(() => {
  if (currentState?.phase === "countdown") render(currentState);
}, 250);

socket.on("draw:stroke", (stroke) => {
  if (currentState) currentState.strokes = [...(currentState.strokes || []), stroke];
  DrawParty.drawStroke(phoneCanvas, stroke);
});
socket.on("draw:clear", () => {
  if (currentState) currentState.strokes = [];
  DrawParty.clearCanvas(phoneCanvas);
});

clearButton.addEventListener("click", () => socket.emit("draw:clear"));

guessForm.addEventListener("submit", (event) => {
  event.preventDefault();
  socket.emit("guess:submit", guessInput.value);
  guessInput.value = "";
});

phoneCanvas.addEventListener("pointerdown", startDrawing);
phoneCanvas.addEventListener("pointermove", drawMove);
phoneCanvas.addEventListener("pointerup", endDrawing);
phoneCanvas.addEventListener("pointercancel", endDrawing);
phoneCanvas.addEventListener("pointerleave", endDrawing);

function render(state) {
  const you = state.you || {};
  const isArtist = you.id && you.id === state.artistId;
  const hasGuessed = (state.guessedPlayerIds || []).includes(you.id);
  phoneFace.classList.toggle("hidden", !you.photo);
  if (you.photo) phoneFace.src = you.photo;
  scoreBadge.textContent = `${you.score || 0}`;
  phonePhase.textContent = DrawParty.phaseNames[state.phase] || state.phase;
  phoneHeadline.textContent = headlineForPhone(state, isArtist);
  DrawParty.renderAll(phoneCanvas, state.strokes);

  promptChoiceList.classList.toggle("hidden", !(state.phase === "prompt_select" && isArtist));
  if (state.phase === "prompt_select" && isArtist) renderPromptChoices(state);

  promptCard.classList.toggle("hidden", !((state.phase === "drawing" && isArtist) || state.phase === "countdown" || state.phase === "results"));
  promptLabel.textContent = state.phase === "results" ? "Original prompt" : state.phase === "countdown" ? "Guesses locked" : "Your prompt";
  promptText.textContent = state.phase === "results" ? state.promptReveal || "" : state.phase === "countdown" ? countdownText(state) : state.prompt || "";
  drawTools.classList.toggle("hidden", !(state.phase === "drawing" && isArtist));
  phoneCanvasWrap.classList.toggle("hidden", state.phase === "lobby");
  guessForm.classList.toggle("hidden", !(state.phase === "drawing" && !isArtist && !hasGuessed));
  voteList.classList.toggle("hidden", !((state.phase === "drawing" || state.phase === "countdown") && isArtist));
  waitingCard.classList.toggle(
    "hidden",
    state.phase === "prompt_select" || state.phase === "drawing" || state.phase === "countdown" || state.phase === "results"
  );

  if ((state.phase === "drawing" || state.phase === "countdown") && isArtist) renderCorrectChoices(state);
  else voteList.innerHTML = "";

  if (state.phase === "drawing" && !isArtist && hasGuessed) {
    waitingCard.classList.remove("hidden");
    waitingCard.textContent = "Guess sent. Wait for everyone else.";
  } else if (state.phase === "countdown" && !isArtist) {
    waitingCard.classList.remove("hidden");
    waitingCard.textContent = countdownText(state);
  } else {
    waitingCard.textContent = "Look up at the TV.";
  }
}

function headlineForPhone(state, isArtist) {
  if (state.phase === "lobby") return "Waiting for players";
  if (state.phase === "prompt_select") return isArtist ? "Choose a prompt" : `${state.artistName} is choosing`;
  if (state.phase === "drawing") return isArtist ? "You are drawing" : `${state.artistName} is drawing`;
  if (state.phase === "countdown") return isArtist ? "Pick who got it" : "Guesses are locked";
  if (state.phase === "results") return state.lastWinnerId === state.you.id ? "You got it" : "Answer revealed";
  return "Ready";
}

function renderPromptChoices(state) {
  if (state.promptStatus === "queued" || state.promptStatus === "generating") {
    promptChoiceList.innerHTML = `<div class="waiting-card">Codex is making three fresh prompt cards...</div>`;
    return;
  }
  const status = state.promptStatus === "fallback" ? `<p class="muted">Codex took too long, so the backup jar is ready.</p>` : "";
  promptChoiceList.innerHTML = `${status}${(state.promptOptions || [])
    .map((prompt) => `<button type="button" class="prompt-choice" data-prompt="${DrawParty.escapeHtml(prompt)}">${DrawParty.escapeHtml(prompt)}</button>`)
    .join("")}`;
  promptChoiceList.querySelectorAll("button[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => socket.emit("prompt:choose", button.dataset.prompt));
  });
}

function renderCorrectChoices(state) {
  const choices = state.players.filter((player) => player.id !== state.artistId && player.connected);
  voteList.innerHTML = choices.length
    ? choices
        .map((player) => {
          return `<button type="button" class="vote-choice correct-choice" data-player-id="${player.id}">
            <img class="face-thumb" alt="" src="${player.photo || ""}" />
            <span>${DrawParty.escapeHtml(player.name)} got it</span>
          </button>`;
        })
        .join("")
    : `<p class="muted">Need another connected player.</p>`;

  voteList.querySelectorAll("button[data-player-id]").forEach((button) => {
    button.addEventListener("click", () => socket.emit("round:correct", button.dataset.playerId));
  });
}

function countdownText(state) {
  if (!state.countdownEndsAt) return "Revealing soon";
  return `Revealing in ${Math.max(0, Math.ceil((state.countdownEndsAt - Date.now()) / 1000))}`;
}

function renderPhotoPreview(dataUrl) {
  photoPreview.classList.remove("empty", "photo-error");
  photoPreview.innerHTML = `<img alt="Your face photo" src="${dataUrl}" />`;
}

function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        canvas.width = size;
        canvas.height = size;
        const scale = Math.max(size / img.width, size / img.height);
        const width = img.width * scale;
        const height = img.height * scale;
        ctx.drawImage(img, (size - width) / 2, (size - height) / 2, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.76));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function canDraw() {
  return currentState?.phase === "drawing" && currentState?.you?.id === currentState?.artistId;
}

function canvasPoint(event) {
  const rect = phoneCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
  };
}

function startDrawing(event) {
  if (!canDraw()) return;
  event.preventDefault();
  phoneCanvas.setPointerCapture(event.pointerId);
  drawing = true;
  currentStroke = {
    color: selectedColor,
    width: Number(brushSize.value),
    points: [canvasPoint(event)]
  };
  DrawParty.drawStroke(phoneCanvas, currentStroke);
}

function drawMove(event) {
  if (!drawing || !currentStroke) return;
  event.preventDefault();
  currentStroke.points.push(canvasPoint(event));
  DrawParty.renderAll(phoneCanvas, [...(currentState?.strokes || []), currentStroke]);
}

function endDrawing(event) {
  if (!drawing || !currentStroke) return;
  event.preventDefault();
  drawing = false;
  socket.emit("draw:stroke", currentStroke);
  currentStroke = null;
}
