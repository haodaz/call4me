# Design TODO: calmer pages, Milo you can feel

From Elodie, 12-19. Read this before touching `web/index.html`, `web/app.js` or `web/styles.css`.
Work top to bottom; tick each box; check every page at 1280×800 and 390×844 before calling it done.

## The problem in one line

Pages try to say everything at once (long lede, a placeholder that is a whole paragraph, 5 big cards, a status bar, two lists), and Milo is just a picture pasted on, not someone who is there.

## Rules (apply everywhere)

1. **One job per screen.** Each screen has one thing to do and one primary button. Everything else is hidden until needed.
2. **Word budget.** Heading ≤ 8 words. Sub line ≤ 12 words, or none. Placeholder ≤ 6 words. Button ≤ 3 words. Hint text under an input: none on the workbench home.
3. **Examples are chips, not paragraphs.** A suggestion is 2–4 words ("Internet's down", "Cancel my gym"). Clicking it fills the input with the full example; the full text never sits on the page.
4. **Milo speaks, the page doesn't.** Copy that explains the product goes into Milo's mouth as a short chat line ("Tell me who to call and what you need."), not into page headings and ledes. No "AI", no "workbench", no "concierge" in the app UI.
5. **Milo is present, not decorative.** Use the face (`img/flora-face.png`) small and often, the full body (`img/flora-full.png`) once, at a meaningful moment. Never as a giant faded background.
6. **System status is quiet.** "Phone service connected · Calling from … · Brain fireworks · nexus" moves out of the main view: a green dot by the sidebar is enough; details live in Settings. Show a banner only when something is broken.
7. **One tone.** Keep the cream background and the current fonts; no new colors.

## Where Milo should show up (presence, not pictures)

| Moment | What Milo does |
|---|---|
| Workbench home | Face (~64px) next to one greeting bubble: "Hi, I'm Milo. Which call can I take off your plate?" Full body optional, max ~160px tall, beside the bubble, not above everything |
| While planning | Face with the three-dot "thinking" bubble (already exists) |
| Plan card | Face at the card header: "Here's my plan. Okay to call?" |
| During the call | Face with a small live state under it: "Dialing…", "On hold 2:14", "Talking to Dana" — this is where Milo should feel alive |
| Refused info | One line from Milo: "They asked for your birthday. I said no." |
| Report | Full body, small, once, next to "Done. Here's what I got." |
| Empty states | Milo line, not grey system text ("No calls yet. Want to try a practice call?") |

## Page by page

### Workbench home (`#/app`) — done, waiting for Elodie's OK
- [x] Finish the new `wb-home2` layout: the full-body image must be capped (max-height ~160px), not fill the screen and not faded
- [x] Greeting bubble reads as Milo talking (bubble tail pointing to Milo)
- [x] Input: placeholder "Tell Milo what's going on…" (done), round send button (done)
- [x] 3–4 chips max under the input, 2–4 words each: "Internet's down", "Cancel a subscription", "Ask for a refund", "My past calls". Drop "Is my phone service connected?" and "Change my name" from the home (they belong in Settings)
- [x] No status bar at the bottom of home (rule 6)
- [x] Recent calls: at most one quiet line ("Last call: Northstar · ticket NS-48213 →"), or nothing

### New conversation / chat view
- [x] Same rules: Milo lines short (≤ 2 sentences per bubble); long info goes into cards with labels, not prose
- [x] Placeholder "Message Milo…" (done); no hint text under it
- [x] Plan card, call card, report card each have one primary button

### Landing page (`#/`)
- [x] Hero: heading + one 12-word line + one button. Move the long paragraph ("Hold music. Press 1 for billing…") into the "How it works" section
- [x] Milo is the hero, not a sticker on a phone mock-up: put Milo next to the heading, with one speech bubble ("I'll make that call for you.")
- [x] Drop the second button or the small print under the buttons, keep one
- [x] Each later section: heading + ≤ 3 short items; cut any paragraph over 25 words

## How to check you're done

- [x] Count words on the workbench home (excluding the sidebar): under 40
- [x] Squint test: from across the room you see Milo, one input, one button
- [x] Screenshot home, chat, plan card, report at 1280×800 and 390×844; show Elodie before committing
- [x] Nothing in the demo script breaks (simulated call still runs end to end)

---

# Part 2 (Elodie, 12-19 later): it still looks rough — polish, and use all of Milo

Two complaints: **"thick black lines everywhere, it looks crude"** and **"Milo is the dragon Flora from drago, who has dozens of poses, expressions and small animations — why is only one picture used?"** People who dread calls also dread visual noise: calm, soft, finished.

## A. Polish: from thick outlines to soft and finished
- [x] Remove the 2px black outlines and the hard black offset shadows (the "sticker" look) from bubbles, input, chips, cards, buttons. Use a 1px warm hairline (e.g. `rgba(60,40,20,.12)`) and a soft blurred shadow (`0 1px 2px rgba(0,0,0,.04), 0 8px 24px rgba(60,40,20,.08)`)
- [x] One radius scale (e.g. 10 / 16 / 999 for chips) and one spacing scale (4/8/12/16/24/32); no ad-hoc values
- [x] Text: body #2b2620-ish, secondary 60% of it; no pure black. Headings one weight lighter than now
- [x] Primary button: solid brand color, no outline; secondary: text or hairline only
- [x] Motion: page fade-in ≤ 200ms (now the page sits washed-out for ~2–3 s on load), gentle hover lift (translateY(-1px)), nothing bouncy
- [x] Same treatment on landing page, chat, plan card, call card, report, settings, About you

## B. Flora's assets (source: `~/Documents/drago`, her own art — copy what you use into `web/img/milo/`, never hotlink, compress to webp)

| File in drago | What it is | Use in Call 4 Me |
|---|---|---|
| `dist/ui/portrait_fafnir.png` | bust, neutral, transparent, 386×607 | default avatar crop; plan card ("Here's my plan") |
| `dist/ui/portrait_fafnir_smile.png` | bust, smiling | greeting on home; report ("Done. Here's what I got.") |
| `dist/ui/portrait_fafnir_sad.png` | bust, worried | errors, call failed, "they asked for your birthday — I said no" |
| `.local/dragon_faces.png` (row 2 = Flora) | 3 pixel-art face expressions | small 32–40px chat avatar that changes with mood |
| `dist/ui/anim_fafnir.webm` | idle loop animation (2.8 MB) | home hero instead of the still image (muted, loop, `poster` = still, `prefers-reduced-motion` → still) |
| `art/concepts/fafnir_chibi_turn_v1.jpg` | chibi turnaround: front, ¾, side, back (magenta bg → needs keying) | ¾ chibi beside the greeting; side view "walking off to make the call" |
| `art/concepts/fafnir_chibi_run_v1.jpg` | chibi running | while dialing / working |
| `public/assets/generated/chr_fafnir.png` + `.json` | pixel sprite sheet, 8 directions, Idle_*/Run_* frames | tiny walking Milo as the live call progress indicator ("on hold 2:14") |
| `dist/ui/careform_fafnir.png` | golden dragon form lying on coins | report hero when money came back (credit/refund), or empty Call history |
| `dist/ui/careform_fafnir_paw.png`, `_wash.png` | dragon form variants | optional: settings / About you header |

Rules: one big Milo per screen at most; elsewhere the face, 32–64px. Her expression follows what is happening (smile when good news, worried when something is refused or fails). Skip the battle, gun and "defeat" images: wrong mood for this product.

## C. Moments to wire up (in this order)
- [x] Home: idle animation (or ¾ chibi) + smile bust in the greeting bubble
- [x] Chat avatar: small face that switches neutral / smile / worried by message type
- [x] Live call card: sprite Milo walking in place + state line ("Dialing…", "On hold 2:14", "Talking to Dana"), worried face when the rep asks for unapproved info
- [x] Report: smile bust, or the coin-dragon when a credit or refund was won
- [x] Empty Call history: dragon form + "No calls yet. Want to try a practice call?"
- [x] Screenshots before / after at 1280×800 and 390×844 → show Elodie

## D. The feel to aim for (Elodie): a cozy little game with a companion, not a SaaS tool
The people this is for (shy, homebody, anime/game people) should feel "my companion Milo lives here", like the home screen of a cozy companion game:
- [x] Milo is always somewhere on screen and alive: idle loop, blinks, small reactions (a tiny hop when a call succeeds, a worried face when something is refused). Clicking her gives one short line from a small pool (in her voice: warm, a little cheeky, money-minded — "Leave the hold music to me.")
- [x] Calls feel like little quests: the plan card is the "quest card" (goal, what she may say, what she never says), the live call shows progress like a quest in progress, the report feels like "quest complete" with the rewards (ticket number, visit time, $12 credit) laid out like loot — but stay calm, no confetti storms, no sound by default
- [x] Call history reads like a quest log; About you reads like Milo's notebook about you
- [x] Soft, warm, finished — the polish in part A is the base; the game feel comes from Milo and the moments, not from heavy borders or loud colors

## E. Milo keeps you company the whole way (Elodie: "encourage me, confirm it's done, caring and warm")
Small moments where Milo talks to the user. Short, warm, plain; never pushy, never shaming. One line each, with the matching face.

| When | Milo says (examples; keep a small pool and rotate) | Face |
|---|---|---|
| User opens the app | "Hi again. Anything weighing on you today?" | smile |
| User types the first message | "Got it. You don't have to explain more than that." | neutral |
| Before showing the plan | "Here's what I'll say. Nothing goes out until you say yes." | neutral |
| User presses Call | "Okay, I've got this. You can go make tea." | smile |
| On hold (every ~30 s, quietly) | "Still on hold. I'm not going anywhere." | neutral |
| Rep asks for unapproved info | "They asked for your birthday. I didn't share it." | worried → neutral |
| Call done (success) | "Done. It's handled." then the report, each item ticked: ✓ Technician booked · ✓ $12 credit · ✓ Ticket NS-48213 | smile + small hop |
| Something left for the user | "One small thing left for you, whenever you're ready." (one item, not a list of chores) | neutral |
| Call failed / no answer | "They didn't pick up. That's on them, not you. Want me to try again later?" | worried |
| After a hard call | "That was a long one. Thank you for letting me take it." | smile |
| Follow-up due (e.g. credit check) | "Want me to check if the $12 credit arrived? I can call for you." | neutral |
| User hasn't come back in a while | nothing — no nagging notifications |  |

- [x] Confirmation is visible, not just text: a clear "It's handled" state on the call card (check mark, the key results), and the chat thread shows the same.
- [x] Every confirmation the user must give (call now, share this detail) is a gentle question with two clear buttons, never a wall of text.
- [x] Tone check before shipping: read every Milo line aloud; cut anything that sounds like a corporate bot or a coach.

## F. Crafted everywhere, including when nothing is happening (Elodie: idle, home and every other page should feel delicate and well made)
Not just the call flow. Every screen, and the quiet moments in between, should feel hand-made.

**Idle (no call running, user just looking)**
- [x] Milo has a living idle: breathing loop, occasional blink, tail sway; every 20–40 s a tiny random action (looks at the user, counts a coin, yawns, glances at the phone). Never moves the layout; respects `prefers-reduced-motion`
- [x] Hover / click on Milo: a soft reaction (head tilt) and one short line from a pool, different by time of day ("Morning. Coffee first, calls later." / "Late night? I can take that call tomorrow.")
- [x] Gentle ambient detail on the home: a faint warm light or a few slow drifting gold specks behind Milo; very low contrast, no distraction

**Home**
- [x] Composition: Milo + greeting + input + chips, centred, with breathing room; nothing else above the fold
- [x] Chips have tiny icons and a soft hover; clicking one makes Milo react ("Ah, the internet again.")

**Every other page** (Call history, Settings, About you, How it works, chat, landing)
- [x] Each page has a small Milo touch matched to it: Call history = quest log with a small Milo stamp on finished calls; About you = Milo's notebook (paper texture edge, her handwriting-style heading); Settings = Milo peeking from the corner, one line ("Only change this if something's off."); empty states always have Milo
- [x] Section headings, lists and cards share the soft style from part A; consistent icon set (one line weight)
- [x] Micro-interactions everywhere: buttons press down a touch, toggles slide smoothly, new chat messages ease in, copied ticket numbers show "Copied" in a small bubble from Milo
- [x] Details: custom focus rings in the brand colour, nice scrollbars, favicon/tab title change during a live call ("On a call…"), loading skeletons instead of spinners

**Check**: open each page, leave it idle for a minute, and ask "does this feel like a little world Milo lives in?" If any page feels like a plain admin form, it isn't done.
