# Design feedback round 3 (12-19): Home vs New chat

Elodie: "I can't tell Home and New chat apart — they look the same, and Home has nothing in it now."

We over-trimmed Home. The two screens need different jobs:

| | Home (`#/app`) | New chat (`#/chat/new`) |
|---|---|---|
| Job | Milo's desk: "here's where things stand, what's next" | A blank page to start one new call |
| Top | Milo (¾ chibi, free-standing) + a greeting that knows the state: "Morning. One thing's waiting on you." / "All clear. Nothing waiting." | Small Milo + "Hi, I'm Milo." + one line |
| Middle | The input, smaller ("Tell Milo what's going on…") + the 4 chips | The input, large, focused, + chips |
| Below | **The desk** (only cards that have content; each short, one action): | Nothing else |
| | • **Waiting on you** — follow-ups from About you, max 3 ("Be home Thu 1–5 PM for the technician" · Done) | |
| | • **Milo can do next** — 1 suggested call from follow-ups ("Check the $12 credit arrived? I can call." · Ask Milo) | |
| | • **Recent calls** — last 2–3 as quest-log rows with the Done stamp (Northstar · Technician booked + $12 credit) | |
| | • Empty desk: Milo line "Nothing on your plate. Nice." — no empty boxes | |

Rules: keep the soft style; the desk sits below the fold-line on small screens; no system/status info on Home; still no wall of text (each card ≤ 3 rows). Sidebar: Home and New chat stay separate items; "New chat" always opens the blank page.

Check: screenshot Home (with the Northstar call done and two follow-ups) and New chat side by side at 1280×800 and 390×844; they must look clearly different at a glance.

---

## Call history empty state (`#/history`) — Elodie: "the dragon is just dropped into a card frame; I've said this doesn't look good"

Now: a white rounded card with a small coin dragon (~100px) centred in it, text and button below. That is exactly the "picture in a box" look we want gone.

**Rule, everywhere, no exceptions:** illustrations of Milo (chibi, busts, dragon form) live on the page background, never inside a white card / bordered box / tinted panel. Cards are only for data (rows, chips, forms). If a screen has no data, it has no card.

Make the empty history a little scene instead:
- [ ] Remove the white card. The coin dragon lies directly on the cream page, big (~360–420px wide), slightly off-centre, with a soft ground shadow and a few scattered gold coins (CSS or small cut-outs) around her.
- [ ] Next to her (not inside anything): Milo's line as plain big text, "No calls yet." + smaller "Want to try a practice call?" + the button. On mobile: dragon on top (~280px), text below.
- [ ] Optional: a gentle idle (slow breathing scale 1.00→1.015, tail/wing sway if cheap); respects reduced motion.
- [ ] Then sweep every other screen for the same mistake (report panel, About you, Settings, quest card, home desk, How it works, landing) and fix any illustration that sits inside a framed box.
- [ ] Screenshot the empty history and the swept screens at 1280×800 and 390×844.

---

## Milo must react everywhere (Elodie: "the little figure has no interaction — click her and nothing happens")

Only the home chibi has a click handler (and its reaction is a quiet text swap that's easy to miss). Every other Milo image (history dragon, report chibi + dragon, About you, Settings peek, quest card, empty chat, landing) does nothing.

- [ ] One shared component for every Milo image > 40px: `cursor: pointer`, keyboard focusable (`role="button"`, Enter/Space), `aria-label="Talk to Milo"`.
- [ ] **Hover:** small head tilt / lift (rotate 3°, translateY -2px, 150ms).
- [ ] **Click:** an obvious reaction every time: a little hop (squash-and-stretch, ~350ms) + a speech bubble pops out next to HER (not replacing page text), stays ~3 s, fades. Clicking again shows the next line, never the same line twice in a row.
- [ ] **Line pools per place** (short, her voice: warm, a bit cheeky, money-minded):
  - Home: time-of-day greetings + "Leave the hold music to me." / "Who's ruining your day? I'll call them."
  - Call history (dragon): "Every one of these, I talked so you didn't have to." / empty: "No calls yet. My gold is getting bored."
  - Report: "Twelve dollars back. I counted it twice." / "Ticket's saved. You can relax."
  - About you: "I only write down what you tell me." / "Want me to forget something? Tap the ×."
  - Settings: "Only change these if something's off." / "Careful, that's my phone line."
  - Quest card: "Say the word and I'll dial." / "I won't share your birthday. Promise."
  - Landing: "I'll make that call for you." / "Yes, even the scary ones."
- [ ] **Idle nudge:** if the user does nothing for ~40 s on a page, Milo does one small idle action (blink, look at the user, count a coin) — no bubble, no sound.
- [ ] After the call result is in: Milo hops once by herself and says the success line (report and home desk).
- [ ] Respect `prefers-reduced-motion` (bubble still appears, no hop).
- [ ] Verify by clicking Milo on every page in the browser and screenshot a bubble on 3 different pages.
