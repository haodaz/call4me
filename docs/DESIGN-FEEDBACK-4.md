# Feedback round 4 (12-19): demo reset + gentle pacing

## 1. A clean slate for the demo (must, before recording)
Elodie typed the demo line and Milo answered "We already handled this: technician Thursday, $12 credit, NS-48213…". Past calls leak into the demo.

- [ ] Add a **demo reset** (script `npm run demo:reset`, plus a small "Start fresh" link at the bottom of Settings → How this works): clears call history, chats, reports and "Things to take care of"; **keeps** the profile facts the demo needs (name Elodie Hart, Northstar account 4471-2290, service address, Northstar customer care number). Back up the state file first (`data/backup-<time>.json`).
- [ ] Milo must not bring up past calls unless the user asks about them ("what calls did I make?") or the new request clearly continues an open one. A fresh "my internet is down" starts a new plan.
- [ ] After reset, run the two demo messages end to end once (simulation) and confirm: no mention of earlier calls, the plan card appears after message 2. Then reset again so recording starts clean.

## 2. Gentle pacing: one small step at a time (Elodie: "the first time I tried, it said everything at once — no soft interaction, information overload. I raised this before.")
People who dread calls freeze when a wall of text arrives. Milo talks like a friend texting, not a form letter.

**Rules for every Milo turn**
- [ ] One idea per bubble, ≤ 2 short sentences. If there is more, send it as 2–3 separate bubbles with a short typing pause (~600–900 ms, three dots) between them.
- [ ] **One question per turn**, and offer quick-reply chips for it ("Yes, that's right" / "Something changed"). Never stack questions.
- [ ] Start with a human beat before business: "Ugh, since Monday? That's a long time." then the question.
- [ ] Facts Milo remembers are shown as a small confirm card with chips, not as prose: "Northstar · account ending 2290 · 214 Birchwood Lane — still right?" [Yes] [Change].
- [ ] No summaries of what Milo will do until the plan card. The plan card is the single place with details.

**The demo flow must look like this (2 user messages, unchanged):**
1. User: 我家网从周一开始断断续续，烦死了。
2. Milo bubble 1: 从周一到现在？那真的很烦。
   Milo bubble 2 (after typing dots): 是 Northstar 那条网吧？我记得的是这个账号，对吗？ + small confirm card (Northstar · 账号尾号 2290 · 214 Birchwood Lane) + chips [对] [有变化]
3. User: 对，帮我约师傅上门，再要点补偿。别告诉他们我生日。
4. Milo bubble: 好，交给我。我先把要说的话写给你看。 → typing dots → plan card.

- [ ] Same pacing after the call: bubble "办好了。" → dots → the ticked list → dots → "还有一件小事，等你有空再说：…" (one item).
- [ ] Keep the agent's internal reasoning and tool chatter out of the chat (only the small tool chips).
- [ ] Verify with a fresh reset: screenshot each step of the demo flow (4 screenshots) and show Elodie.

## 3. Small, from the round-3 screenshots
- [ ] Desk / "Things to take care of" items are long sentences, and one adds something nobody said ("follow up … whether the technician visit fee is waived"). Follow-ups must be short (≤ 10 words) and only from what happened on the call: "Be home Thu 1–5 PM for the technician" · "Check the next bill for the $12 credit".
- [ ] Home greeting wraps awkwardly ("Morning. 2 things waiting on / you."): widen the bubble or shorten ("Morning. Two things for you.").
