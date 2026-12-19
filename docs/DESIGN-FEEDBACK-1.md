# Design feedback round 1 (12-19, after DESIGN-TODO A–F)

Home is much better. The rest of the flow still talks too much. Fix in this order; screenshot each at 1280×800 and 390×844.

## Answers to your two questions
1. Home with the ¾ chibi: yes. The landing animation holds a gun — swap it for a pose without a weapon (the chibi, the smile bust, or a still frame without the gun). No guns anywhere in Call 4 Me.
2. Plan card avatar: crop to the head, ~40px — and use only ONE Milo in the card header (now there are two: bust + pixel face).

## Must fix (it breaks the "calm, little" feeling)
1. **Plan card is a wall of text.** Make it a compact quest card that fits on one screen with its buttons visible without scrolling:
   - Milo head + "Here's what I'll say. Nothing goes out until you say yes."
   - To: Northstar Internet · •••-0762
   - Goal: one line ("Book a technician + get a credit")
   - May share: chips · Never share: chips
   - Buttons: **Call now** (primary) · Try a simulation · Edit
   - Everything else (why, "it will get these before hanging up", notes, opening line) folds into a "More details" toggle, closed by default.
2. **Raw variable leaks into the UI:** a red chip reads `anything not in approvedInfo`. Replace with plain words ("anything you didn't approve") or drop it.
3. **After-call chat message is still four long paragraphs.** Replace with Milo's short line + the ticked list, same as the report:
   "Done. It's handled." ✓ Technician: Thu 1–5 PM · ✓ $12 credit on next bill · ✓ Ticket NS-48213 · then "One small thing left for you, whenever you're ready." + one item. Full story stays in the report panel.
4. **Extra chatter around the call.** Remove the narration bubbles "计划已经拟好，确认卡片就在聊天里…" and "模拟通话已经开始，是免费的演练…": the card and the call panel already show this. Pressing a card button should not echo as a user chat bubble ("Try a simulated call (free).").
5. **Language:** Milo's chat lines should follow the user's language consistently (Chinese user → Chinese Milo lines), while call content stays English. Right now Chinese and English Milo lines mix in one thread.

## Should fix
6. **Report header is cramped:** "Done. It's handled." wraps onto two lines, squeezed between a bust and a tiny coin dragon. Make it: coin dragon as a wide banner on top (it's the reward moment), then one line "Done. It's handled.", then the three ticked results as loot rows (visit, credit, ticket — ticket with a copy button), then "For you" with one item. The bold headline + long paragraph go under "What happened" (collapsed).
7. **Live call panel header is cramped:** "On the line — I'll handle it." wraps, the sprite is tiny, the status line ("On hold 0:42 / Talking to Dana") isn't visible in the screenshot. Give the header a full row: walking sprite (~48px), big status line, timer, End call. Don't repeat the goal there (it's on the card).
8. **The dark tilted ticker band on the landing page** is the last heavy, loud element and breaks the one-tone rule. Make it light (cream/soft tint, dark text, no tilt) or remove it.
9. **Pronoun:** the landing says "He plans the call" but Milo is drawn as a girl. Avoid the pronoun ("Milo plans the call, makes it, and reports back") unless Elodie picks one.
10. **Mobile home:** a stray white diamond sparkle sits left of the bubble; looks like a glitch. Remove or place it on purpose near Milo.
11. **Two Milos side by side on home** (chibi + pixel face inside the bubble). Drop the face in the bubble on home; the chibi is already there.

## Not seen yet (part F) — show me
- Idle life: breathing / blink / small random action every 20–40 s; time-of-day line on click
- Call history with entries (quest log + Milo stamp), About you (Milo's notebook), Settings (Milo peeking)
- Micro-interactions: "Copied" bubble on the ticket, tab title "On a call…" during a live call
