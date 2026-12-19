# Design feedback round 2 (12-19)

Big improvement: landing, home, quest card, report and the copy toast all read calm now. A short last pass, privacy first.

## 1. Privacy before recording (must)
- [ ] The tool chip above the plan card shows the callee number in full: "Drafted a call plan · Northstar Internet customer care · +1 (617) 959-0762". That is Elodie's own phone (she plays Dana). Mask it everywhere to last 4 (`+1 (•••) •••-0762`): tool chips, call history, report, live call panel, logs shown in the UI.
- [ ] Settings shows the Twilio number in full ("Calling from +1 (332) 237-2143") and the full tunnel URL. Mask the number to last 4 and shorten the URL to "Tunnel ready" (full URL on hover/click only). Search the whole UI for any other full number.

## 2. Small fixes
- [ ] Tool chips ("Drafted a call plan", "Started a simulated call"): yes, follow the user's language.
- [ ] "For you" should be something the user can do, said by Milo, not a log line. Now: "Date of birth on the account — Dana asked for it for security and the assistant could not share it". Make it: "Be home Thu 1–5 PM for the technician." (the real follow-up), and if the DOB matters: "If you call them back about NS-48213, have your date of birth ready." Never "the assistant" — Milo says "I".
- [ ] Live call header says "On the line" twice ("On the line" + "On the line — I'll handle it."). Keep the status ("On the line" / "On hold 0:42" / "Talking to Dana") and drop the duplicate sub line, or make the sub line Milo's line ("I've got this.").
- [ ] Report bottom button "Ask AI to call again" → "Call again" (rule: no "AI" in the app UI).
- [ ] Goal line on the quest card is cut off with "…". Give the card a short goal (≤ 8 words, e.g. "Technician visit + credit for the outage"); full goal in More details.
- [ ] Call history row: the title is a long sentence and the "practice" badge is truncated ("pract…"). Title: "Northstar · technician + $12 credit"; badge "Practice" fully visible; Milo stamp on Done.
- [ ] Settings intro is a long paragraph with "the AI" and "Twilio". Replace with Milo's one line beside her peeking image: "Only change these if something's off." Move the explanation into a small "How this works" toggle.

## 3. Let Milo stand free (Elodie, 12-19)
Bigger Milo images should not sit inside frames. No circles, no rounded boxes, no tinted card backgrounds behind them.
- [ ] Report: replace the round bust next to "Done. It's handled." with the ¾ chibi (transparent PNG) standing beside the text, ~96–120px tall, feet on the same baseline as the content, a soft ground shadow only. Same for the coin dragon banner: no cream box behind it, let it sit on the panel.
- [ ] Apply everywhere a Milo image is larger than ~48px: quest card header, About you header, Settings peek, landing, empty states. Circles are only for the tiny chat avatars (≤ 40px).
- [ ] Use the transparent cut-outs (chibi turnaround poses, smile/sad busts) so she overlaps edges a little if it looks nice (peeking over a card edge, standing next to the list) — playful, not boxed in.
