# Call 4 Me · Redesign brief: from "chat box with a sticker" to "Milo's little world"

From Elodie, 12-19. **Run this pass on Claude Opus through Nexus** (`/model` → Opus), not a Flash model.
Bar to reach: our own earlier products, **cocoverse** (www.cocoverse.app, code in `~/Documents/coco`) and **Gemiverse** (gemiverse.vercel.app, code in `~/Documents/gemiverse`). Read the files named below before you start; copy the *ideas and craft*, not the code (Call 4 Me is vanilla JS + CSS in `web/`).

Today Milo is a picture next to a chat box. Elodie's verdict: "a customer-service chat with an avatar". The goal: a companion who lives somewhere, reacts, and makes progress with you, the way Coco and the Gemi do.

Do not break: the demo flow (New chat → two messages → quest card → Call now / Try a simulation → live call → report), element ids that `app.js` logic relies on, phone masking, the pacing rules in DESIGN-FEEDBACK-4. Keep all copy short (DESIGN-TODO rules still apply).

---

## 0. Read first (15 min, it saves hours)
| File | What to take from it |
|---|---|
| `~/Documents/coco/src/app/app/page.tsx` | Home composition: hero card (big character left, serif greeting, quote bubble, input, chips) + coloured "Today" card on the right + stat row + art strip + "pick up a conversation" |
| `~/Documents/coco/src/components/Shell.tsx` | Sidebar with the companion's profile card on top (portrait, name, progress bar) and a "Talk with Coco" button above the nav; badges on nav items |
| `~/Documents/coco/src/components/Companion.tsx` | The character as a living element (states, small motions) |
| `~/Documents/coco/src/components/HoloCard.tsx`, `DailyPack.tsx` | Collectible cards: tilt on hover, sheen, rarity edge; "reward" moments |
| `~/Documents/coco/src/app/globals.css` | Type: **Fraunces** serif for display (`--serif`), Inter for UI; soft gradients |
| `~/Documents/gemiverse/app/room/page.tsx` lines ~170–181 (`Dialogue`) | Visual-novel dialogue box: name tag, text typed letter by letter (~28 ms), click to finish/skip, ▼ bounce when done |
| `~/Documents/gemiverse/components/game.tsx` | `RadialMenu` (icons fan out above the character's head on tap, staggered pop), `GamePanel` (panel slides in from the side with a coloured header), `IconButton` (round, lifts on hover) |
| `~/Documents/gemiverse/app/room/page.tsx` `auto.current` | The character acts on its own when left alone (policy loop every few seconds), never while you're busy |

## 1. Look: tokens
- Fonts: add **Fraunces** (Google Fonts, opsz + italic) for display headings and Milo's quoted lines; keep Inter for UI. Drop Bricolage for headings.
- Palette (one light, warm tone; no dark blocks): page `#FBF6EE`; card `#FFFFFF`; ink `#2B2620`; muted `#7A7064`; hairline `rgba(60,40,20,.10)`.
  Milo's colours (from her art): gold `#E8B649`, honey `#F6D98B`, deep gold `#B8832A`, cloak blue `#2F3E6B`, leaf green `#7CC36A` (her eyes). Accent for buttons: cloak blue `#2F3E6B` (replace the current purple), hover `#24305A`.
- Gradients (soft, like cocoverse): hero `linear-gradient(135deg,#FFF4E0 0%,#FBE3D3 55%,#F3E6FF 100%)`; gold card `linear-gradient(150deg,#F6D98B,#E8B649 60%,#D99A3B)`; blue card `linear-gradient(150deg,#3B4C80,#2F3E6B)`.
- Radius 20/14/999. Shadow `0 1px 2px rgba(0,0,0,.04), 0 12px 32px rgba(60,40,20,.08)`. No outlines on cards.
- Width: content max 1200px, centred, with a 2-column grid on ≥1100px. Nothing should look like a phone column on a big screen.

## 2. Shell (every app page)
- **Milo's profile card** at the top of the sidebar (like Coco's): face (64px, smile), "Milo", sub line "Your call buddy", and a thin gold progress bar "Hold music I sat through: 14 min" (real number from calls; 0 → "Ready when you are").
- Under it a **"Talk to Milo"** button (her face + label) = New chat. Then nav: Home · Call history (badge = calls) · About you (badge = things waiting) · Settings · How it works.
- Footer: tiny green dot "Phone line ready". Sidebar collapses to icons on narrow screens.

## 3. Home = Milo's desk (cocoverse home, Milo edition)
Grid on desktop: row 1 = **hero card (2/3)** + **Today card (1/3)**; row 2 = **three stat tiles**; row 3 = **recent call cards strip**; row 4 = **pick up a conversation**.
- **Hero card** (hero gradient, 300–340px tall): ¾ chibi Milo large on the left (≈260px tall, free-standing, idle bob, clickable), right side: eyebrow "HOME", Fraunces 44px "Good morning." (time-aware), italic Fraunces line under it "Your calls, handled by Milo"; Milo's quote in a white bubble with tail pointing to her ("Two things are waiting on you. Want to look?" — real state); input "Tell Milo what's going on…" + 3–4 chips.
- **Today card** (gold gradient, white text, coin dragon art peeking from the top right, cropped by the card edge on purpose): eyebrow "TODAY", big line "2 things waiting" (or "All clear"), small line with the first item, button "Take a look →" (opens the desk list / About you). If Milo has a suggestion: second line "Milo can call Northstar to check the credit" + "Ask Milo".
- **Stat tiles** (white): "Calls made · 3" · "Hold time I sat through · 14 min" · "Won back · $12" (each with a tiny gold icon; numbers from state; zero states read warmly: "No calls yet").
- **Recent call cards**: horizontal strip of 3–5 collectible cards (like cocoverse's art cards, ~180×240): top half art (pick per outcome: coin dragon for money won, smile bust for done, worried bust for failed) on a soft gradient, bottom: "Northstar", "Technician + $12", a gold ★ row for how much it got done, the Done stamp. Hover: tilt + sheen (HoloCard idea). Click → report.
- **Pick up a conversation**: 2 small cards with the last chats.
- Empty first-run home: hero + Today "All clear" + a single card "Try a practice call" in the strip area with Milo holding the phone.

## 4. New chat (cocoverse chat empty state, Milo edition)
Centred: chibi Milo ~220px with a little heart/sparkle pop on load, Fraunces 34px "Hi, it's me, Milo.", one line "Tell me who to call and what you need. Nothing goes out until you say yes.", 3–4 chips, input pinned at the bottom (max 760px). Big screens: the column can stay centred, but the empty state must fill the space with Milo, not leave a tiny column.

## 5. Inside a conversation
- Message column max 760px, centred; Milo's bubbles white with her small face (36px) that changes expression; user bubbles soft blue `#E9EDF8`.
- **Milo's newest line types out** letter by letter (≈22 ms/char, Gemiverse `Dialogue` idea), click to finish; earlier lines render instantly. Typing dots before each Milo bubble (pacing rules).
- **Quest card** = a "quest scroll": cream card with a gold top edge, small chibi standing on its top-left corner, Fraunces title "Call Northstar", rows: To / Goal / May share chips / Never share chips; buttons Call now (blue, primary) · Try a simulation · Edit; More details folded.
- **Live call** opens as a **GamePanel** sliding in from the right (≈440px, coloured header in cloak blue with Milo's face and the status "Dialing… / On hold 0:42 / Talking to Dana", timer, End call). Body: the transcript; menu presses as small key chips ("Pressed 2"); when the rep asks for unapproved info a gold banner slides in: Milo worried face + "They asked for your birthday. I didn't share it."
- **Report** = a reward moment in the same panel: coin dragon art large at the top (free-standing), Fraunces "Done. It's handled.", three loot rows appear one by one (150 ms stagger, little pop): ✓ Technician Thu 1–5 PM · ✓ $12 credit · ✓ Ticket NS-48213 (Copy). "For you" one item. Milo hops once. A tiny "+$12 won back" chip flies to the sidebar stat (optional, nice).

## 6. Milo is alive (everywhere)
- One `MiloSprite` component for every Milo > 40px: idle bob (3.5 s), blink every 4–7 s (swap to a closed-eye frame if available; otherwise a quick scaleY on a CSS eyelid overlay is fine to skip), hover tilt, click → hop + speech bubble beside her (pools per page, already written), never repeats twice.
- **Radial menu on Milo** (Gemiverse idea), on the home hero only: click Milo → 4 round icon buttons fan out above her head with a staggered pop: "New call" · "My calls" · "What's waiting" · "Talk". Click outside closes.
- **Left alone** (no input for ~45 s on home): Milo does one small thing by herself and says it in the bubble: "Counting coins…", "Checking your list.", "Still here." Never while typing or during a call.
- Respect `prefers-reduced-motion`.

## 7. Call history = a quest log with cards
Grid of the same collectible call cards as on home (3–4 per row), newest first, filter chips "All · Done · Needs you · Practice". Empty state stays the dragon scene.

## 8. About you = Milo's notebook
Two columns on desktop: left a "notebook" card (cream, faint ruled lines, Fraunces headings) with "What I know about you"; right "Waiting on you" list (checkbox rows, Done animates a tick and strikes through). Milo stands at the bottom-right of the notebook holding it.

## 9. Landing (`#/`)
Hero like cocoverse: full-width soft hero gradient, Fraunces headline, Milo large (≈420px) on the right with her bubble, one button. Remove the ticker. Sections below use the same cards and stat tiles as the app, so the landing previews the real product.

## 10. Order of work (screenshot after each step, 1440×900 and 390×844, and put a cocoverse screenshot next to ours)
1. Tokens + fonts + shell with Milo's profile card.
2. Home desk (hero, Today, stats, call cards, conversations).
3. New chat empty state.
4. Conversation: typing Milo line, quest scroll card.
5. Live call GamePanel + report reward moment.
6. MiloSprite everywhere (+ radial menu on home, idle actions).
7. Call history cards, About you notebook, landing.
8. Run the demo flow end to end after `npm run demo:reset`; screenshot every step.

**Done means:** put our home next to cocoverse's home at 1440×900: same level of richness and finish, Milo as present as Coco. If any screen still looks like a narrow chat tool, it is not done.
