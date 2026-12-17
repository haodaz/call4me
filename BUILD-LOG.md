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

**Real-call debugging (same day):**
- Pushed the repo to https://github.com/haodaz/call4me (MIT).
- **Finding — self-calls:** Twilio rejects a call where To and From are the same number (error 21266). The account has one number, so the "borrowed number = caller ID = demo hotline" plan can't work with one number. Elodie chose: first test by calling her own phone; a second number (~$1.15/month) stays an option for the full demo hotline.
- **First real call to her phone:** connected (Twilio: answered by human, 5 s), then dropped. Cause found with a raw WebSocket probe: after the 101 upgrade, the server wrote a second `HTTP/1.1 400` onto the same socket. Two `WebSocketServer` instances (`/ws`, `/demo-ws`) were each attached to the HTTP server with a `path`; the one whose path didn't match aborted the handshake the other had just accepted. **Fix:** both servers use `noServer: true` and one `upgrade` handler routes by path. Also removed `MachineDetection` from the outbound call (not needed with ConversationRelay) and added HTTP + WS lifecycle logging.
- Verified after the fix with a fake ConversationRelay client on `/ws`: setup → prompt "Hello? Who is this?" → the assistant answered in character ("Hi Elodie, this is an AI assistant calling on behalf of Elodie…"). Simulated call still passes.
- **Finding — cloudflared quick tunnels:** re-provisioning is rate-limited (HTTP 429) and a fresh hostname takes minutes to route (error 1033 / 530 at first). Keep one tunnel alive for the whole demo session.

**Next:** retry the real call to Elodie's phone through the fixed server, then the demo video.

---

## 2026-12-16 (Wed) — Day 2: a page a stranger can understand

The web page used to open straight into "what call do you need made?" and settings lived only in files. Reworked it to explain the product first, then configure, then use.

| # | Work | Through Nexus? | Notes |
|---|------|----------------|-------|
| 1 | `web/index.html` + `styles.css` + `app.js` rewritten around a left icon rail (collapsible): **Home** (plain-language explainer: the problem, three cards, how it works in 3 steps, the safety promise, recent calls) · **Make a call** (the existing compose → brief → live → report flow) · **Call history** (every call grouped by day, opens its report and full transcript) · **Settings** · **How it works** (what happens on a call, what it will never do, what it's built with) | yes | hash routing (`#/`, `#/call/<id>`, `#/history`, `#/settings`, `#/about`) |
| 2 | `src/settings.js` + `GET/POST /api/settings`, `POST /api/settings/test-twilio` — settings page shows connection status (Twilio, brain, public tunnel) and lets the person edit name, Twilio SID / auth token / number, tunnel URL, demo hotline. Secrets are write-only (shown only as saved/`AC16…e387`), saved to `.env.call4me.local` (chmod 600), applied live without restart | yes | validation + friendly error messages |
| 3 | `store.js` — history returns up to 100 calls, marks simulated calls, and shows calls left mid-flight from an earlier run as ended | yes | |

**Verified:** settings API round-trip; `test-twilio` → "My First Twilio Account (active)"; bad phone number rejected with a plain message; in Chrome: home, settings, history, about all render; a full simulated call through the new UI (plan → brief → live → report, ticket NS-48213) completes with no console errors.

---

## 2026-12-16 (Wed), later — the page becomes a workbench (conversation + tool calling) and works on phones

Elodie's steer: people shouldn't have to fill in tables to configure Twilio or read a history list; they should describe what they need and let an AI agent use the tools. Reference pattern: `companydata`'s agent loop (system prompt + tools + confirmation card + UI cards back in the chat) and `zhijipro/docs/19-AI工作台版面与交互原则.md`.

| # | Work | Through Nexus? | Notes |
|---|------|----------------|-------|
| 1 | Probed the Nexus router for OpenAI-style tool calling (non-stream + streamed `tool_calls`) — works | yes | router picked `deepseek-v4p1-flash` |
| 2 | `src/llm.js` — `chatWithTools()`: streaming step with tool definitions, collects streamed `tool_calls` | yes | |
| 3 | `src/workbench.js` — workbench agent: system prompt, 8 tools (`get_settings`, `update_settings`, `test_twilio`, `list_calls`, `get_call`, `draft_brief`, `place_call`, `end_call`), agent loop (max 6 steps), card actions (`confirm` / `simulate` / `cancel` run `place_call` deterministically, then the agent replies) | yes | replies in the person's language; secrets never echoed |
| 4 | `src/chat-store.js` + chat API in `src/server.js`: `GET/POST /api/chats`, `GET/DELETE /api/chats/:id`, `PATCH /api/chats/:id/brief`, `POST /api/chats/:id/messages` and `/actions` (SSE: user, delta, tool_start, tool_end, card, card_update, ui, done, error) | yes | conversations saved to `logs/chats/*.json` |
| 5 | `web/` rewritten as a workbench: **Home** launch (chat box + "start from here" prompt cards + recent conversations / recent calls), **Chat** (centered thread, tool pills, brief confirmation card with *call now / simulated / edit / not now*, composer) with an **app panel** that opens beside the chat for live calls and reports, full-screen **Call history / Settings / How it works** kept | yes | |
| 6 | Phone layout (H5): top bar with menu + new chat, rail as a slide-in drawer, app panel as a bottom sheet that never opens by itself (an entry bar appears above the message box instead), safe-area padding, 16px inputs | yes | |

**Verified (Chrome + headless CDP at 390×844):**
- "Is my phone service connected?" → `get_settings` + `test_twilio` → answer with the calling number.
- Internet-down request → `draft_brief` → confirmation card in the chat → *Try simulated call* → live panel opens beside the chat (menu, `Pressed 2`, hold, Dana) → report replaces it in the panel (ticket NS-48213, $12 credit).
- Chinese question "我刚才打过哪些电话？" → `list_calls` + `get_call` → report opened in panel, answer in Chinese.
- `PATCH brief` (edit goal) and *Not now* → card state `cancelled`, nothing dialed.
- Phone: prompt card → card → simulated call → entry bar ("Call in progress — open panel") → bottom sheet live call → bottom sheet report; `scrollWidth` = 390 (no sideways overflow).

**Next:** retry the real call to Elodie's phone (through the chat workbench), then the demo video.

---

## 2026-12-16 (Wed), evening — memory and initiative: the assistant gets to know the person

Elodie's steer: the AI should not only understand one request — it should build a picture of the person and their habits over time, listen to their everyday situations, propose which outbound calls to make, and carry the communication so the person is freed from that load. (Recorded as product value in `README.md` → "Why it matters" and in the How it works page.)

| # | Work | Through Nexus? | Notes |
|---|------|----------------|-------|
| 1 | `src/profile.js` — persistent memory in `logs/profile.json`: facts (`person` / `preference` / `account` / `situation` / `rule`) and follow-ups (`open` / `done` / `dismissed`); dedupe; `profileForPrompt()`; `learnFromCall()` (model extracts facts + follow-ups from a finished call's brief and report) | yes | no secrets stored |
| 2 | Workbench agent: 3 new tools — `get_profile`, `remember` (add facts / follow-ups, close follow-ups), `suggest_calls` (shows a "Calls worth making" card). System prompt extended: remember quietly, confirm instead of re-asking, listen for problems a call could fix, propose 1–3 suggestions, never draft a brief until the person picks. Context each turn = profile + open follow-ups + last 5 calls (numbers/names) | yes | |
| 3 | Hooks: `makeReport()` calls `learnFromCall()` in the background (real and simulated calls) | yes | |
| 4 | API: `GET /api/profile`, `DELETE /api/profile/facts/:id`, `DELETE /api/profile/followups/:id`, `POST /api/profile/followups/:id/status` | | |
| 5 | Web: **About you** page (follow-ups with Done / Remove, facts grouped with remove ×, "What should I take care of today?" button); home shows a "Things to take care of" strip and a "What should I take care of today?" prompt card; suggestion card in chat with "Plan this call →" per item | | |

**Verified:**
- "Hi, I am Elodie. My internet with Northstar has been down since Monday again. My account is 4471-2290. Never share my date of birth. Also I keep meaning to cancel my gym membership." → `remember` (+5 facts), `update_settings` (name), `suggest_calls` (2 suggestions) → card in chat → "Plan this call →" produced a brief card.
- New chat "What should I take care of today?" → read the profile without asking anything, suggested 2 calls including Northstar at +1 (332) 237-2143 with account 4471-2290 (context now includes recent calls).
- Simulated call to completion → `learnFromCall`: +2 facts, +2 follow-ups ("Be available at home Thursday 1–5 PM…", "Check the next Northstar Internet bill for the $12 outage credit").
- About you page lists 7 facts + 2 follow-ups; home strip shows both follow-ups.



---

## 2026-12-16 (Wed), late — completeness & polish pass

Elodie's ask: what else could improve completeness and polish → picked all of it.

| # | Work | Through Nexus? | Notes |
|---|------|----------------|-------|
| 1 | Call-end loop: `src/announce.js` — when a call ends (real via `finishCall`, simulated via `simulate.js`), the assistant posts a note in the chat it came from (outcome + headline, what needs the person, follow-ups just added, report is in the panel). The open chat picks it up when the panel's report becomes ready | yes | call record now stores `chatId`; `learnFromCall` runs before the note so follow-ups are named; token budget raised to 1400 (500 was eaten by reasoning) |
| 2 | Plan card after confirming shows **Open call & report →** (`card.callId`) | | |
| 3 | Message segments: assistant messages keep the true order of text / tool pill / card (`segments[]`); live streaming appends in the same order | | old chats fall back to the previous layout |
| 4 | **Stop** button while the assistant is answering (AbortController; button turns into a square, chat refreshes quietly) | | |
| 5 | Delete conversation: two-tap inline confirm ("Delete?") instead of `window.confirm` | | |
| 6 | Favicon (indigo phone mark), per-conversation tab title | | |
| 7 | About you: **Add something to remember** form (About me / Preference / Account / Rule / Situation / To-do) → `POST /api/profile` | | |
| 8 | Home: phone-service status line (connected + calling number + brain, or an amber "not connected yet" hint) | | |
| 9 | Report page: **← Back to conversation** when the call came from a chat | | |
| 10 | Phone CSS: to-do rows stack, profile add form stacks | | |

**Verified:** simulated call → chat shows the call-end note (twice in the test chat only because the debug script ran it once more), card shows *Open call & report →*; segments order `tool, card, text`; About you add form adds a preference; report page back link points at the chat; home status line reads "Phone service connected · Calling from +1 (332) 237-2143 · Brain fireworks · nexus"; Stop button toggles Send ⇄ Stop and aborts; phone screenshots at 390 px show no overflow.



---

## 2026-12-16 (Wed), night — real call #1: voice bug found & fixed, call languages added

Elodie confirmed the test number; started a fresh cloudflared quick tunnel (the old one had died; hostname took ~4 min to route), pointed `PUBLIC_BASE_URL` at it, drafted the test-call brief in the chat, and dialled.

- **First dial: connected then dropped in 4 s, no voice.** Server log: Twilio `error 64112 — TTS provider rejected the request due to invalid parameters: Illegal language Optional[en-us] and voice Optional[Polly.Matthew]`. Cause: our `/twiml` passed `voice="Polly.Matthew"`; ConversationRelay's Amazon voices use the `<Name>-Neural` form, and Twilio's docs list e.g. `Joanna-Neural`; the default (no `voice`) is an ElevenLabs voice. The simulated call never touches Twilio TTS, which is why it always passed.
- **Fix + language choice** (after checking Rehearsal Line's working worktree app, which leaves the voice out for English and uses Google `cmn-CN-Chirp3-HD-Aoede` + `ttsLanguage="cmn-CN"` for Chinese):
  - `src/languages.js` — 8 call languages (en-US, en-GB, zh-CN, es-ES, ja-JP, fr-FR, ko-KR, de-DE) with per-language voice attributes; `relayAttrs()`.
  - `/twiml` builds ConversationRelay attributes from `rec.brief.language || config.tts.language` and logs them; demo hotline ConversationRelay no longer sets an Amazon voice.
  - `draft_brief` takes `language` (BCP-47); `draftBrief()` writes the opening in that language and stores `language` + `languageName` on the brief; caller prompt states the call's language; brief card shows a language tag when not en-US.
  - Settings: "Default call language" select (+ `CALL_LANGUAGE`, settings API, `update_settings` tool).
- **Second dial: worked.** 58 s, 11 transcript lines: "Hello?" → "Hi there! I'm an AI assistant calling on behalf of Elodie… can you hear me clearly?" → "Yes. I can hear you clearly." → asked for name/department → Diana, North Star → offered a repair slot tomorrow 4 PM → read back the confirmation and ended. Report `done` ("Line test passed…"), chat note posted, follow-up added, flags empty.

**Not yet tested on a real call:** a non-English call (e.g. `zh-CN` with the Google voice).



---

## 2026-12-17 — visual refresh: from "AI-built demo" to a lifestyle brand

Elodie: MVP works; make the visuals and intro page feel like something for ordinary young people — a lifestyle product, not a quick AI build.

- **Look & feel**: warm cream background (#F7F2E8), ink (#16151B), electric periwinkle (#5B4BFF) plus orange / lime / butter / blush accents; display type **Bricolage Grotesque** with **Instrument Serif** italic accents; pill buttons, ink-outlined cards with offset "sticker" shadows, circular ink-and-lime AI avatar, ink-outlined composer.
- **Home page rebuilt**: eyebrow chip ("Your phone-call concierge"), big headline "The calls you'd rather not make — *handled.*", lede, input card with hint + CTA; hand-drawn SVG hero (a phone showing the repair-booking chat: "my internet's been down since Monday" → "Pressed 2 ✓" → "Repair booked Thursday 1–5 PM · $12 credit" → "Ticket NS-48213" → "Report ready ✓", plus "on hold? handled." and "you: back to life ✿" stickers); scrolling ink marquee ("Press 1 for billing ✦ Hold music, handled ✦ …"); "For the calls you keep putting off" — three coloured cards; "Three steps. Zero hold music."; a dark "Built for the nervous." note; follow-ups strip, status line, recent conversations/calls below.
- **Everywhere else**: palette tokens flow through chat, brief card, live panel, report, history, settings, About you, How it works; chat empty state gets the italic accent ("What call do you need *made*?"); favicon recoloured.
- **Phone**: hero stacks (headline 34–38 px, art under the copy), marquee edges, sticker shadows smaller; 390 px screenshots show no overflow.

**Verified:** desktop screenshots of home (top + lower sections), chat, empty chat, About; phone screenshots (390×844) of home and About; `scrollWidth` = 390 on phone.



---

## 2026-12-17, later — landing split, modern new-chat, and Milo (the assistant's persona)

Elodie's steer: the lifestyle page is a static marketing page parallel to the workbench (enter the workbench by clicking in); "New chat" should look like a modern AI new chat (conversation area + quick cards); and the AI needs a face — a persona.

- **Landing vs workbench**: `#/` is now a standalone marketing page (own top nav: brand · Why it exists · How it works · "Open the workbench →"; no workbench rail or mobile bar) — hero + marquee + why cards + steps + "Built for the nervous" + closing CTA. The workbench lives behind it: `#/app` is the workbench home (input + quick cards + follow-ups + status + recent conversations/calls), with the rail (Home → `#/app`, brand → landing).
- **New chat**: rail "New chat" (and mobile +) goes to `#/chat/new` → creates a conversation and opens it: Milo's face, "Milo · your call concierge", "Hi, I'm Milo. What call do you need *made*?", and four quick cards (same set as the workbench home, rendered from one `QUICK` list) — tap one and it sends.
- **Milo** (`src/persona.js`): the assistant's name and voice — "calm, warm and a little playful, never pushy". Chat system prompt introduces him; the phone-caller prompt says "You are Milo, the Call 4 Me AI phone assistant" and the brief's opening line may say "Hi, I'm Milo, an AI assistant calling on behalf of …"; UI shows a sticker avatar (ink circle, lime face, butter sparkle) in messages, the brief card, the empty chat, the hero sticker and the composer placeholder ("Message Milo…").
- Fixed a bug found in testing: `findLanguage('en-US')` compared case-sensitively and returned null → `draft_brief` failed; now case-insensitive.

**Verified:** landing at `#/` (desktop + 390 px, no rail/mobile bar), workbench home at `#/app`, New chat → Milo empty state with 4 quick cards → tap card → brief card with Milo's opening line ("Hi, this is Milo, an AI assistant calling on behalf of Elodie…"); phone screenshots show no overflow.



---

## TODO — next session (set 2026-12-16 night)

1. **A friendly face for the AI — a 小龙人.** Replace Milo's black-circle sticker with **Flora the golden dragon** (芙洛拉·赫瑞德玛 / `fafnir`, a Western golden dragon) from `the drago art folder` (sprites in `art/sprites/chr_fafnir.png`, chibi/stand concepts in `art/concepts/fafnir_*.jpg`; character entry `src/game/characters.ts` ~line 450). Decided: the name stays **Milo**; Flora is Milo's face. Apply to chat avatar, brief card, new-chat empty state, hero sticker, favicon.
2. Real-call tests still open: call the demo hotline number (auto menu → hold → Dana asks for a date of birth → assistant refuses + flags), and one Chinese (`zh-CN`) call. Start a fresh cloudflared tunnel first (old ones die), update `PUBLIC_BASE_URL`.
3. Demo video for the Fireworks buildathon.

**Next:** real call to the demo hotline number (menu + hold + rep), try a Chinese call, then the demo video.

## 2026-12-16 evening — Flora becomes Milo's face; demo prep
- Flora (golden dragon from Elodie's Drago project) cut out of her magenta-background chibi concept with sharp → `web/img/flora-face.png` (chat/card avatar on a butter circle), `flora-full.png` (new-chat hero with a gentle bob, landing-page sticker "Milo · calls for you"), `favicon.png`. Name stays Milo.
- Recording-safe screens: every phone number on screen shows only its last 4 digits (`prettyPhone` + `maskPhones` in chat text).
- Demo prep: clean demo profile (old one backed up), test chats archived (not deleted).
- Planned demo: Milo calls Elodie's phone and she plays Dana, the Northstar rep (a one-number Twilio account can't call its own hotline, error 21266).
- Blocked tonight: Fireworks Nexus plan hit its rolling 5-hour usage cap (429 `usage_limit_reached`) — recording moved to 12-17.
