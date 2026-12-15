# Call 4 Me

**The calls you'd rather not make — an AI makes them for you.**

Tell it in your own words what you need: *"My internet has been down since Monday, call Northstar at …, get a repair appointment and a credit. My account is 4471-2290. Don't give my date of birth."*

Call 4 Me plans the call, shows you the plan (what it will say, what it will **never** share), and only dials after you confirm. Then it waits on hold, presses the right menu key, talks to whoever answers, and writes you a short report when it hangs up.

Built for the **Fireworks Ultra-fast Buildathon** (Dec 14–20, 2026), Indie track. See `BUILD-LOG.md` for how Fireworks Nexus was used.

## What it does

1. **Plan** — your note becomes a call brief: goal, must-get list, approved info, never-share list, opening line. Nothing is dialed yet.
2. **Confirm** — you read the brief, edit anything, then press *Looks right — call now*.
3. **Call** — Twilio places a real outbound call. The assistant introduces itself as an AI calling on your behalf, listens first (menu or "hello?"), presses keypad keys with `[PRESS:2]`, stays quiet through hold music with `[WAIT]`, answers questions only from the approved info, and flags anything it refused with `[FLAG: …]`.
4. **Report** — outcome, headline, reference numbers, next steps, and anything the other side asked for that you hadn't approved.

You can watch the call live: status (dialing / ringing / on the line / waiting on hold), timer, transcript, keypad presses.

## How it is built

- **Twilio ConversationRelay** for the phone audio (speech in, speech out, DTMF out via `sendDigits`).
- **A switchable model brain** (`src/llm.js`) — Fireworks (Nexus router) by default; Anthropic and OpenAI are one line away in `.env.local`.
- **One Express process** (`src/server.js`): web page, JSON API, TwiML, two WebSocket endpoints (the AI caller, and the simulated rep).
- **A simulated institution hotline** (`src/demo.js`): "Northstar Internet customer care" — keypad menu → generated hold music → "Dana", a model-played support rep — so the whole loop can be demonstrated on the real phone network without calling strangers.

```
src/brief.js     plain-language request -> call brief (JSON)
src/agent.js     the live caller: prompt, streaming, control tags, filler, interrupts
src/tags.js      streaming filter for [PRESS]/[WAIT]/[FLAG]/[HANGUP]
src/report.js    transcript -> after-call report (JSON)
src/demo.js      simulated institution: IVR, hold, rep persona
src/simulate.js  in-process fake hotline (no phone line, no cost)
src/server.js    Express + TwiML + /ws + /demo-ws + SSE
web/             single-page UI (compose -> brief -> live call -> report)
```

## Run it

```bash
npm install
# .env.local: shared keys (FIREWORKS_API_KEY, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER)
# .env.call4me.local: PORT, PUBLIC_BASE_URL, USER_NAME, DEMO_COMPANY
npm run smoke            # check the model answers
npm start                # http://localhost:3300
node scripts/simulate-call.mjs   # full simulated call from the terminal
```

For real calls, `PUBLIC_BASE_URL` must be a public https tunnel to the server (e.g. `cloudflared tunnel --url http://localhost:3300`), and the demo hotline number's Voice URL points at `/demo/voice` (`node scripts/set-webhook.mjs --apply`).

## Ground rules it follows

- It says it is an AI assistant calling on behalf of you — it never pretends to be you.
- It only calls numbers you give and confirm, and only shares what you approved.
- If asked for something you didn't approve, it says it doesn't have that with you and flags it in the report — it never invents.
- The call is transcribed for your report, and the assistant tells the other side it is an AI.
- After the call: a short report — what was done, reference numbers, next steps, what needs you.
