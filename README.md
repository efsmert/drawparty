# DrawParty

A local Jackbox-style Pictionary game for a laptop/TV display and iPhone controllers on the same Wi-Fi.

## Run

```bash
npm install
npm start
```

Open the TV display at:

```text
http://localhost:3000/display
```

Players join from their phones using the QR code on the display.

## Features

- Phone-based player join with face photo capture
- Realtime drawing from the artist's phone
- TV display with player faces, scores, drawing canvas, and round state
- Fresh prompt cards generated through local `codex exec`
- Artist chooses one of three private prompts
- Guesses lock after everyone submits, then reveal after a 5-second countdown
- Artist can mark the correct guesser for points
