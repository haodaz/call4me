# Call 4 Me

**The calls you'd rather not make — an AI makes them for you.**

Tell it in your own words what you need: *"My internet has been down since Monday, call Northstar at …, get a repair appointment and a credit. My account is 4471-2290. Don't give my date of birth."*

Call 4 Me plans the call, shows you the plan (what it will say, what it will **never** share), and only dials after you confirm. Then it waits on hold, presses the right menu key, talks to whoever answers, and writes you a short report when it hangs up.

Built for the **Fireworks Ultra-fast Buildathon** (Dec 14–20, 2026), Indie track. See `BUILD-LOG.md` for how Fireworks Nexus was used.

![Call 4 Me landing page](docs/screenshots/landing.jpg)

| The plan it shows before dialing | The report after the call |
| --- | --- |
| ![Call plan card](docs/screenshots/plan-card.jpg) | ![Call report](docs/screenshots/report.jpg) |

![About you — what Call 4 Me remembers](docs/screenshots/about-you.jpg)

<!-- Demo video: paste the link here once it is uploaded -->

## The workbench

Open the workbench and you land on a chat, not a form (the landing page explains the product first). Tell the assistant in your own words what you need — "my internet is down, call Northstar and get me a credit, don't share my date of birth", "is Twilio connected?", "what calls did I make?" — and it picks the tools itself: reading and changing settings, looking up call history and reports, drafting the call plan, dialing, ending a call. Phones get the same workbench: the side panel becomes a bottom sheet and the rail a menu.

- **Tools** (`src/workbench.js`): `get_settings`, `update_settings`, `test_twilio`, `list_calls`, `get_call`, `draft_brief`, `place_call`, `end_call`, `get_profile`, `remember`, `suggest_calls`.
- **Memory** (`src/profile.js`, `logs/profile.json`): facts about you and open follow-ups; injected into the agent's context each turn; learned in chat via `remember` and after every call automatically; shown and editable on the **About you** page.
- **Confirmation card**: `draft_brief` shows the plan as a card in the chat; the call only starts when you press *Looks right — call now* (or *Try a simulated call*). Editing and *Not now* happen on the same card.
- **App panel**: while a call runs, a live panel opens beside the chat (status, timer, transcript, keypad presses, End call); when the call ends it turns into the report.
- Full-screen pages stay available: Call history, Settings, How it works.

## Why it matters — product value

Phone calls are a quiet tax on ordinary life: the hold music, the menus, the awkward ask, and the call you keep putting off because you dread making it. Call 4 Me starts as a caller and becomes a memory.

- **It remembers you.** Across chats and calls it builds a picture of who you are: the companies and account numbers you deal with, your rules ("never share my date of birth"), your preferences, and the situations you mention ("my internet has been down since Monday"). You never repeat yourself; the assistant confirms instead of asking.
- **It listens for the calls you need before you ask.** Everyday problems a phone call could fix — a broken service, a wrong bill, a subscription to cancel, an appointment to confirm, a follow-up that's due — turn into concrete suggestions: "Calls worth making". Pick one and it drafts the plan, you confirm, it makes the call.
- **It follows up.** After every call the report's next steps become follow-ups ("be home Thursday 1–5 PM", "check the next bill for the $12 credit"). They show up on the home page and in *About you*, and the assistant proposes the calls that close them.
- **It carries the communication.** The assistant does the dialing, waiting, menu-pressing, asking and repeating-back; you keep only the decisions. That gives back time, attention and nerve — the resources communication stress quietly eats.

You stay in control: everything remembered lives on your computer, and *About you* shows every fact and follow-up with a remove button.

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
src/workbench.js workbench agent: system prompt, tools, agent loop, card actions
src/chat-store.js conversations (logs/chats/*.json)
src/settings.js  settings page/API (secrets write-only, saved to .env.call4me.local)
src/server.js    Express + TwiML + /ws + /demo-ws + SSE + chat API
web/             workbench UI (home launch -> chat + app panel -> report; history; settings)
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
