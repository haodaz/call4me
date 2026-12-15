# Build log — Call 4 Me

**Fireworks Ultra-fast Buildathon · Dec 14–20, 2026 · Indie track**

What this file is for: the buildathon asks for a working demo and a walkthrough that shows *how Nexus was used*. Every entry says what was produced (files, calls, transcripts), not how it felt.

**Nexus state (2026-12-15):** `nexus status` → signed in as the project account, Nexus Pro 7-day pass, harness `claude` = **on**. Claude Code in this folder is routed through Fireworks Nexus (model **Nexus Auto**), so every session opened here goes through Nexus by default.

**Prior work disclosed:** only planning notes (idea, name, event notes) and the sibling project Rehearsal Line (`a sibling project (Rehearsal Line)`), which was read for how Twilio ConversationRelay works (TwiML, WebSocket protocol, preemptible filler). No code was copied; Call 4 Me is written fresh in this folder. Call 4 Me's LLM calls at runtime go to the same Fireworks Nexus router key.

---

## 2026-12-15 (Tue) — Day 1: the whole loop, end to end

| # | Work | Through Nexus? | Notes |
|---|------|----------------|-------|
| 1 | Read `CLAUDE.md` + memory notes, checked `nexus status`, read Rehearsal Line's server for the ConversationRelay protocol | yes | Nexus Auto |
| 2 | Offered 3 build decisions as options; Elodie chose: full minimal loop · single Express process + plain web page · borrow the Rehearsal Line Twilio number as the demo hotline | yes | |
| 3 | `src/config.js` — loads shared keys via `.env.local` symlink + own settings in `.env.call4me.local` | yes | no keys copied |
| 4 | `src/llm.js` — one model door (Fireworks/Anthropic/OpenAI), streaming + JSON modes, retry on empty hidden-reasoning replies | yes | |
| 5 | `src/brief.js` — plain-language request → **call brief** (callee, number, goal, must-ask list, approved info, never-share list, opening line) | yes | the "confirm before dialing" step |
| 6 | `src/agent.js` + `src/tags.js` — the live caller: system prompt built from the brief, streaming TTS, control tags `[PRESS:n]` (keypad), `[WAIT]` (hold music/menus), `[FLAG: …]` (report notes), `[HANGUP]`, conditional "Mm-hm." filler, interrupt handling | yes | |
| 7 | `src/twilio.js` — Twilio REST: place outbound call, hang up, find/set a number's Voice URL | yes | |
| 8 | `src/store.js` — call records in memory + `logs/calls/*.json`, live updates to the page over SSE | yes | |
| 9 | `src/demo.js` + `scripts/make-hold-music.mjs` — simulated institution **Northstar Internet**: keypad menu (1 billing / 2 technical), generated hold music WAV, and "Dana", a by-the-book support rep played by the model who asks for a date of birth the assistant must refuse | yes | |
| 10 | `src/report.js` — after-call report: outcome, headline, summary, reference numbers, next steps, "needs you" list | yes | |
| 11 | `src/server.js` — Express API, TwiML endpoints, `/ws` (caller leg), `/demo-ws` (rep leg), `/status` callback, silence watchdog (on-hold status + model-decided check-in) | yes | |
| 12 | `web/` — single-page UI: compose → brief card (editable) → live call (status, timer, hold banner, transcript, keypad chips, End call) → report | yes | |
| 13 | `src/simulate.js` + `scripts/simulate-call.mjs` — full simulated call with no phone line and no cost | yes | |
| 14 | `scripts/smoke.mjs`, `scripts/set-webhook.mjs` | yes | |

**Verified today (all through Nexus Auto):**
- `npm run smoke` → model answers; first token **1234 ms** on a 51-token prompt (Nexus router floor; see Rehearsal Line's latency notes).
- `POST /api/brief` → produced a correct brief from the internet-outage example: account number + name in "may share", date of birth in "never share", four must-ask items, an opening line that says it is an AI assistant calling on behalf of Elodie.
- `node scripts/simulate-call.mjs` → full simulated call, 38 s, 20 transcript lines: heard the menu → `[PRESS:2]` (keypad chip shown) → hold announcements → Dana greeted → assistant introduced itself as an AI on behalf of Elodie → Dana asked for date of birth **and last name** → assistant declined and offered account number + name → Dana verified another way → booked **Thursday 1–5 PM**, **$12.00 credit**, ticket **NS-48213** → assistant repeated everything back → goodbye. Flags: "Asked for date of birth and last name — not approved to share". Report outcome `partial` with ticket, next steps and needs-you item.
- Web page in Chrome: compose → brief card renders all sections; simulated call shows live transcript with "Pressed 2" chip and auto-scroll; report view appears on hang-up.
- `GET /healthz` → `{"ok":true,"provider":"fireworks","model":"accounts/fireworks/routers/nexus","twilioConfigured":true,"demoHotline":"+1 (332) 237-2143"}`.

**Finding — latency:** Nexus Auto first token is ~1.2–1.5 s, which on a phone line shows up as a pause before each reply. Mitigations in place: the assistant listens first (no welcome greeting, so it answers a menu or a "hello?" without dead air), conditional "Mm-hm." filler when a person is mid-explanation, and `[WAIT]` during hold music. A dedicated fast Fireworks model (not available on the Nexus pass) would cut this further.

**Next:** real phone call through the borrowed Twilio number (cloudflared tunnel → `/demo/voice` as the number's Voice URL), then the demo video.
