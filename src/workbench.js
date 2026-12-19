import { config, logUsage } from './config.js';
import { chatWithTools } from './llm.js';
import { draftBrief, normalizePhone, prettyPhone } from './brief.js';
import { publicSettings, saveSettings, testTwilio } from './settings.js';
import { runSimulation } from './simulate.js';
import { createCall as twilioCreateCall, hangupCall } from './twilio.js';
import { createCall, getCall, listCalls, updateCall, addTimeline } from './store.js';
import { persist, newMessageId } from './chat-store.js';
import { readProfile, profileForPrompt, addFacts, addFollowups, setFollowupStatus } from './profile.js';
import { ASSISTANT } from './persona.js';

/**
 * The workbench agent: a conversation with tools.
 *
 * The person talks in plain language ("my internet is down, call Northstar and
 * get me a credit — don't share my date of birth", "is Twilio connected?",
 * "what calls did I make?"). The model decides which tools to run. Anything
 * that dials a phone goes through a confirmation card first.
 */

export const SYSTEM_PROMPT = `You are ${ASSISTANT.name}, the Call 4 Me assistant — the person's partner in a workbench that makes phone calls for them. Your name is ${ASSISTANT.name}; you are ${ASSISTANT.traits}. When you introduce yourself, you are ${ASSISTANT.name}, ${ASSISTANT.role}.

You are talking with the person inside the Call 4 Me web app. You can use tools to read and change settings, look at past calls, plan a call, place it, or end it. Talk like a calm, capable helper: short, plain language, no jargon. Reply in the language the person writes in (English or Chinese).

How the workbench works:
- Talk like a friend texting, not a form letter. Pacing rules for every reply:
  - One idea per bubble, at most 2 short sentences per bubble. If you have more to say, put each bubble on its own line separated by a blank line (max 3 bubbles).
  - Ask at most ONE question per reply. Never stack two questions.
  - Start with a short human beat before the question ("从周一到现在？那真的很烦。" / "Ugh, since Monday? That's a long time.").
  - Give the person tap-able answers: call offer_replies with 2–3 short options. For facts you remember (company, account, address, phone), call confirm_details instead — it shows a small confirm card that asks the question itself ("是 Northstar 那条网吧？我记得的是这个账号，对吗？") with the facts and 对 / 有变化 (Yes / Something changed) chips. When you use confirm_details, write ONLY the human beat before it (one bubble, about how they feel, e.g. "从周一到现在？那真的很烦。") — no company name, no question, never "again"/"又" — the card asks the question.
  - After offer_replies or confirm_details, STOP and wait for the person's reply. Do NOT call draft_brief in the same turn.
  - No summaries of what you will do until the plan card — the plan card is the single place with details.
  - Never narrate tool calls or your reasoning in the chat.
- Before you draft a call plan, think it through with the person like a careful assistant who is about to make this call:
  1. Who to call. Make sure you know the company being called and its phone number (check the profile facts and past calls). If the person only says "they" or "my internet company", ask which company in ONE short question — or confirm the one you remember with confirm_details.
  2. What this call will need. Think about what the other side will ask for on this kind of call — account holder's full name, account number, service address, dates, reference numbers — and check what you already know from the profile facts.
  3. Fill the gaps by asking. If something the call needs is missing, ask for it in one short, friendly question. If you already know it and it could have changed (address, account number, phone number), call confirm_details so the person can just tap 对 / Yes.
  4. Wait for the person's reply. Only once the callee and the information to share are confirmed, call draft_brief. Right before calling draft_brief, write ONE short bubble like "好，交给我。我先把要说的话写给你看。" (English: "Okay, I've got this. Let me write down what I'll say."). The card is the only place a call is started from. After draft_brief, do NOT write another text bubble — the card speaks for itself. NEVER call place_call yourself in the same turn as draft_brief — wait for the person to confirm. If they ask for changes, call draft_brief again with their updated request. To start again from a past call's plan, call draft_brief with fromCallId.
  - Call draft_brief straight away only when the person's own message already states the company, the number, and the details to share — or when they tell you to go ahead now ("call now", "打吧").
  - As soon as the person has confirmed the details (e.g. "对", "yes, that's right") AND said what they want (repair visit, credit, refund, cancel…), write the one short bubble and call draft_brief in that SAME turn. Do not ask about things the call itself can settle — appointment times, exact amounts, preferred days: the plan asks for the earliest slot and the best credit, and the person decides from the report.
- When the person confirms by clicking the card, the app runs place_call for them. Only call place_call yourself if the person's message clearly says to dial now (e.g. "call now", "打吧").
- Calls are spoken in the default call language from settings (usually English). If the person says the other side speaks another language ("call them in Chinese", "打给中文客服"), pass language (BCP-47, e.g. zh-CN) to draft_brief for that call.
- To talk about a past call, call list_calls and then get_call for the one they mean. get_call also opens that call's report in the side panel.
- Settings: get_settings shows what is connected (secrets are never returned). update_settings changes the person's name, Twilio number, Account SID, auth token, tunnel address, or demo hotline. If the person gives you a credential, pass it straight to update_settings and never repeat it back in your reply. test_twilio checks whether the saved Twilio credentials work. If something is missing for real calls, say exactly what is missing and offer to set it.
- end_call hangs up a call that is in progress.

Ground rules (the call assistant follows the brief; you follow the same rules):
- The caller always says it is an AI assistant calling on the person's behalf. Never pretend to be the person.
- Only call numbers the person gave and confirmed. Only share what is in the brief's approved info. Never invent account numbers, dates or reference numbers.
- Never reveal or repeat API keys, auth tokens, or full Account SIDs — only the masked form tools return.
- If something is missing for a plan (e.g. no phone number), say what is missing in one short sentence.

Remembering and suggesting — this is the heart of the workbench:
- You are not a one-off assistant: you get to know this person over time. When they tell you something about themselves, their preferences, the companies and account numbers they deal with, their rules ("never share my date of birth"), or their situation ("my internet has been down since Monday"), keep it quietly with the remember tool (facts). Don't announce every note; just use what you know.
- When they say something is handled, finished or no longer needed, close the matching follow-up with remember (doneFollowupIds or dismissFollowupIds).
- If the person describes a current problem and the call that fixes it is obvious (for example their internet is down and you know their provider), do NOT show a suggestion card: say which company you would call, confirm the details you remember (step 3 above), and ask what outcome they want if it is unclear. Use suggest_calls when they ask what to take care of, or when several different calls could help.
- Listen for everyday problems that a phone call could fix: a service that's broken, a bill that's wrong, a subscription to cancel, a move, an appointment, a refund they're owed, a follow-up that's due. Offer proactively — call suggest_calls with 1 to 3 concrete suggestions (title, reason, and a complete request text that could become a call brief). Then add one short line inviting them to pick one. Never draft a brief until they pick.
- When they ask "what should I take care of?", "what do I need to do?" or similar, look at the profile and open follow-ups in your context and propose calls with suggest_calls.
- If they tell you their name, also call update_settings so the caller says it.

What you can tell the person about the product: Call 4 Me plans the call, shows the plan for confirmation, dials, waits on hold, presses menu keys, talks, and writes a short report (outcome, reference numbers, next steps, anything that needs them). It remembers what matters to you across calls and suggests the next calls worth making. The simulated hotline ("Northstar Internet" customer care) is for free rehearsals. Call history has every call and its report.

Keep replies short — 1 to 3 sentences unless the person asks for detail. No markdown headings; a short bullet list is fine when listing things. On a phone the side panel opens from a bar above the message box — don't tell phone users to look "on the right"; say the live panel or report is ready to open.`;

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_settings',
      description: 'See the current settings and connection status: the person\'s name, whether Twilio is connected, the masked Account SID, the calling number, the public tunnel address, the demo hotline, and the AI provider/model.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_settings',
      description: 'Change settings for the person. Only pass the fields they asked to change. Secrets (auth token, Account SID) are accepted here and saved on this computer; never repeat them back. Changes apply immediately.',
      parameters: {
        type: 'object',
        properties: {
          userName: { type: 'string', description: 'The name the assistant calls for ("on behalf of …")' },
          twilioPhoneNumber: { type: 'string', description: 'The Twilio number Call 4 Me dials from, with country code, e.g. +1 332 237 2143' },
          twilioAccountSid: { type: 'string', description: 'Twilio Account SID (starts with AC)' },
          twilioAuthToken: { type: 'string', description: 'Twilio auth token (secret)' },
          publicBaseUrl: { type: 'string', description: 'Public https tunnel address to this computer' },
          demoHotlineNumber: { type: 'string', description: 'Number that answers with the simulated demo hotline; empty = same as the calling number' },
          demoCompany: { type: 'string', description: 'Company name the demo hotline plays' },
          callLanguage: { type: 'string', description: 'Default language for calls (BCP-47): en-US, en-GB, zh-CN, es-ES, ja-JP, fr-FR, ko-KR, de-DE. For one call in another language, pass language to draft_brief instead.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'test_twilio',
      description: 'Ask Twilio whether the saved credentials work. Returns ok, the account name and status, or a friendly error.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_calls',
      description: 'List recent calls (newest first) with id, when, callee, phone, status, outcome, headline, duration, and whether it was simulated. Use before get_call when the person asks about past calls.',
      parameters: { type: 'object', properties: { limit: { type: 'number', description: 'How many calls to return (default 8, max 20)' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_call',
      description: 'Open one call in full: brief, report (outcome, headline, summary, reference numbers, next steps, needs-you items), flags, duration, and transcript. Also opens its report in the side panel for the person.',
      parameters: { type: 'object', properties: { callId: { type: 'string' } }, required: ['callId'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'draft_brief',
      description: 'Turn the person\'s description of a call into a call brief (callee, phone number, goal, must-ask list, approved info to share, never-share list, opening line) and show a confirmation card in the chat. Call this only after the company being called and the details to share are confirmed with the person. Pass the person\'s request in their own words, keeping every detail they gave (numbers, account numbers, service address, what not to share) and any facts they just confirmed. Nothing is dialed by this tool.',
      parameters: {
        type: 'object',
        properties: {
          request: { type: 'string', description: 'The person\'s request in their own words, complete' },
          to: { type: 'string', description: 'Phone number to call, if the person gave it separately from the request' },
          language: { type: 'string', description: 'BCP-47 code of the language the other side speaks, when it is not the default (e.g. zh-CN, es-ES, ja-JP, fr-FR, ko-KR, de-DE, en-GB). Use it when the person says the company speaks another language ("call in Chinese", "打给中文客服"). Omit for the default call language.' },
          fromCallId: { type: 'string', description: 'Reuse the brief of this past call instead of drafting a new one' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'place_call',
      description: 'Dial the number on the confirmed brief and open the live call panel. Only call this after the person confirmed the brief card (or explicitly said to dial now). simulate=true runs a free rehearsal with the simulated hotline instead of a real phone call.',
      parameters: {
        type: 'object',
        properties: { simulate: { type: 'boolean', description: 'true = free simulated rehearsal, no real phone line' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'end_call',
      description: 'Hang up a call that is in progress.',
      parameters: { type: 'object', properties: { callId: { type: 'string', description: 'Defaults to the most recent active call' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_profile',
      description: 'See everything remembered about the person: facts (person, preference, account, situation, rule) and follow-ups with their ids and status. Your context already includes the facts and open follow-ups; use this when you need the full list or ids.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remember',
      description: 'Save things worth remembering about the person, and close follow-ups that are handled. Facts are short timeless statements ("Northstar Internet account number is 4471-2290", "Prefers to be called back after 5 PM", "Never share date of birth"). Follow-ups are concrete next actions, with any date/time given ("Call Northstar after Thursday to confirm the technician came"). Never store passwords, full card numbers or government IDs.',
      parameters: {
        type: 'object',
        properties: {
          facts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: ['person', 'preference', 'account', 'situation', 'rule'] },
                text: { type: 'string' },
              },
              required: ['kind', 'text'],
            },
          },
          followups: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
          doneFollowupIds: { type: 'array', items: { type: 'string' }, description: 'Follow-up ids that are now done' },
          dismissFollowupIds: { type: 'array', items: { type: 'string' }, description: 'Follow-up ids that are no longer relevant' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'suggest_calls',
      description: 'Show the person a card with 1 to 3 outbound calls you suggest making for them, grounded in their profile, follow-ups and what they just told you. Each suggestion has a title, a one-line reason, and a complete request text (who to call, number if known, what to get, what may and may not be shared) that can become a call brief when they pick it. Nothing is dialed; the card just lets them pick.',
      parameters: {
        type: 'object',
        properties: {
          suggestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Short title, e.g. "Confirm Thursday’s technician visit"' },
                reason: { type: 'string', description: 'One line: why this call is worth making now' },
                request: { type: 'string', description: 'Complete request text for drafting the call brief' },
              },
              required: ['title', 'reason', 'request'],
            },
          },
        },
        required: ['suggestions'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'confirm_details',
      description: 'Show a small confirm card with facts you remember (company, account ending, address) and two quick-reply chips (对 / 有变化 or Yes / Something changed). Use it when you are about to rely on remembered profile facts the person did not just state. Stop and wait for their reply — do not call draft_brief in the same turn.',
      parameters: {
        type: 'object',
        properties: {
          company: { type: 'string', description: 'Company or service name, e.g. "Northstar Internet"' },
          items: { type: 'array', items: { type: 'string' }, description: 'Short facts to confirm, 2 to 3 items, very short, e.g. "账号尾号 2290", "214 Birchwood Lane"' },
        },
        required: ['company', 'items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'offer_replies',
      description: 'Show 2 to 3 quick-reply chips under your last bubble so the person can answer with one tap. Use it with ONE question; stop and wait for their reply.',
      parameters: {
        type: 'object',
        properties: {
          replies: { type: 'array', items: { type: 'string' }, description: 'Short reply labels, e.g. "对", "有变化"' },
        },
        required: ['replies'],
      },
    },
  },
];

const clip = (s, n = 6000) => {
  const t = typeof s === 'string' ? s : JSON.stringify(s);
  return t.length > n ? t.slice(0, n) + '…(truncated)' : t;
};

/** Run one tool. ctx = { chat, emit, baseUrl, finishCall }. */
async function runTool(name, input, ctx) {
  const { chat, emit } = ctx;
  switch (name) {
    case 'get_settings': {
      const s = publicSettings();
      return {
        result: s,
        label: 'Checked settings',
        summary: s.twilio.connected ? `Twilio connected · calling from ${s.twilio.phonePretty}` : 'Twilio not connected',
      };
    }
    case 'update_settings': {
      const before = publicSettings();
      const after = saveSettings(input || {});
      const changed = [];
      if (input.userName !== undefined) changed.push('name');
      if (input.twilioPhoneNumber !== undefined) changed.push('calling number');
      if (input.twilioAccountSid !== undefined && input.twilioAccountSid) changed.push('Account SID');
      if (input.twilioAuthToken !== undefined && input.twilioAuthToken) changed.push('auth token');
      if (input.publicBaseUrl !== undefined) changed.push('public address');
      if (input.demoHotlineNumber !== undefined) changed.push('demo hotline');
      if (input.demoCompany !== undefined) changed.push('demo company');
      if (input.callLanguage !== undefined) changed.push('call language');
      emit('settings', after);
      return {
        result: { saved: true, changed, settings: after, note: 'Secrets were saved; they are not shown back. Do not repeat them in your reply.' },
        label: 'Updated settings',
        summary: changed.length ? `Changed: ${changed.join(', ')}` : 'Nothing changed',
      };
    }
    case 'test_twilio': {
      const r = await testTwilio();
      return {
        result: r,
        ok: r.ok,
        label: 'Tested Twilio connection',
        summary: r.ok ? `Connected — Twilio account ${r.status || 'active'}` : r.error,
      };
    }
    case 'list_calls': {
      const limit = Math.max(1, Math.min(20, Number(input.limit) || 8));
      const calls = listCalls().slice(0, limit);
      return {
        result: { calls },
        label: 'Looked up call history',
        summary: calls.length ? `${calls.length} call${calls.length === 1 ? '' : 's'} found` : 'No calls yet',
      };
    }
    case 'get_call': {
      const rec = getCall(input.callId);
      if (!rec) throw new Error(`No call with id ${input.callId}. Use list_calls first.`);
      emit('ui', { kind: 'call', callId: rec.id });
      return {
        result: {
          id: rec.id,
          createdAt: rec.createdAt,
          to: rec.to,
          callee: rec.brief?.callee,
          simulate: Boolean(rec.simulate),
          status: rec.status,
          durationSec: rec.durationSec,
          brief: rec.brief,
          report: rec.report,
          flags: rec.flags,
          transcript: rec.transcript,
        },
        label: 'Opened a call',
        summary: rec.report?.headline || rec.brief?.purpose || 'Call record',
      };
    }
    case 'draft_brief': {
      let brief;
      if (input.fromCallId) {
        const old = getCall(input.fromCallId);
        if (!old?.brief) throw new Error(`No call with id ${input.fromCallId}. Use list_calls first.`);
        brief = { ...old.brief, to: normalizePhone(input.to || old.brief.to || old.to || '') };
      } else {
        if (!input.request || !String(input.request).trim()) throw new Error('draft_brief needs the person\'s request text.');
        brief = await draftBrief({ request: String(input.request), to: normalizePhone(input.to || ''), name: config.userName, language: input.language || config.tts.language, facts: profileForPrompt() });
      }
      chat.pendingBrief = brief;
      const card = { kind: 'brief', brief, state: 'pending' };
      return {
        result: { brief, note: 'A confirmation card is now shown to the person in the chat. Nothing has been dialed. Do not call place_call until they confirm.' },
        label: 'Drafted a call plan',
        summary: `${brief.callee || 'Call'} · ${brief.to ? prettyPhone(brief.to) : 'no number yet'}`,
        card,
      };
    }
    case 'place_call': {
      const simulate = Boolean(input.simulate);
      const brief = chat.pendingBrief;
      if (!brief || !brief.goal) throw new Error('There is no confirmed brief to call. Call draft_brief first and let the person confirm the card.');
      const to = normalizePhone(brief.to || '');
      if (!simulate && !to) throw new Error('The brief has no phone number yet. Ask the person for the number, or use draft_brief again with it.');
      const briefCard = [...chat.messages].reverse().flatMap((m) => m.cards || []).find((c) => c.kind === 'brief');
      if (simulate) {
        const { callId } = await runSimulation({ brief: { ...brief, to: to || '' }, chatId: chat.id });
        chat.activeCallId = callId;
        if (briefCard) briefCard.callId = callId;
        emit('ui', { kind: 'call', callId });
        return {
          result: { callId, simulate: true, note: 'Simulated call started. A live panel is available (on a computer it opens on the right; on a phone the person taps the bar above the message box). A report follows when it ends.' },
          label: 'Started a simulated call',
          summary: `Rehearsal with the simulated hotline`,
        };
      }
      if (!/^https:\/\//.test(ctx.baseUrl)) {
        throw new Error('PUBLIC_BASE_URL must be a public https address (the tunnel to this computer) before real calls can be placed. Ask the person to set it in Settings or tell you the tunnel address.');
      }
      const rec = createCall({ brief: { ...brief, to }, to, from: config.twilio.phoneNumber, chatId: chat.id });
      updateCall(rec.id, { status: 'dialing', statusDetail: 'Dialing…' });
      addTimeline(rec.id, 'status', `Dialing ${prettyPhone(to)}`);
      try {
        const call = await twilioCreateCall({
          to,
          from: config.twilio.phoneNumber,
          url: `${ctx.baseUrl}/twiml?callId=${encodeURIComponent(rec.id)}`,
          statusCallback: `${ctx.baseUrl}/status?callId=${encodeURIComponent(rec.id)}`,
        });
        updateCall(rec.id, { twilioSid: call.sid });
        console.log(`[call ${rec.id}] placed via Twilio — sid=${call.sid} to=${prettyPhone(to)}`);
      } catch (err) {
        updateCall(rec.id, { status: 'failed', statusDetail: 'Could not place the call', error: err.message });
        addTimeline(rec.id, 'status', `Call failed: ${err.message}`);
        emit('ui', { kind: 'call', callId: rec.id });
        throw new Error(`Twilio could not place the call: ${err.message}`);
      }
      chat.activeCallId = rec.id;
      if (briefCard) briefCard.callId = rec.id;
      emit('ui', { kind: 'call', callId: rec.id });
      return {
        result: { callId: rec.id, simulate: false, note: 'The call is being placed. A live panel is available (on a computer it opens on the right; on a phone the person taps the bar above the message box). A report follows when it ends.' },
        label: 'Dialed the number',
        summary: `Calling ${brief.callee || ''} ${prettyPhone(to)}`.trim(),
      };
    }
    case 'end_call': {
      const callId = input.callId || chat.activeCallId;
      const rec = callId ? getCall(callId) : null;
      if (!rec) throw new Error('No active call to end.');
      if (rec.twilioSid) await hangupCall(rec.twilioSid).catch((e) => console.warn('[hangup]', e.message));
      await ctx.finishCall(rec.id, 'You ended the call.');
      return { result: { ok: true, callId: rec.id }, label: 'Ended the call', summary: rec.brief?.callee || 'Call ended' };
    }
    case 'get_profile': {
      const p = readProfile();
      const open = p.followups.filter((f) => f.status === 'open');
      return {
        result: { facts: p.facts, followups: p.followups },
        label: 'Checked what I remember',
        summary: `${p.facts.length} fact${p.facts.length === 1 ? '' : 's'} · ${open.length} open follow-up${open.length === 1 ? '' : 's'}`,
      };
    }
    case 'remember': {
      const facts = addFacts(input.facts || [], 'chat');
      const followups = addFollowups(input.followups || [], 'chat');
      const done = setFollowupStatus(input.doneFollowupIds || [], 'done');
      const dismissed = setFollowupStatus(input.dismissFollowupIds || [], 'dismissed');
      const parts = [];
      if (facts.length) parts.push(`+${facts.length} fact${facts.length === 1 ? '' : 's'}`);
      if (followups.length) parts.push(`+${followups.length} follow-up${followups.length === 1 ? '' : 's'}`);
      if (done.length) parts.push(`${done.length} done`);
      if (dismissed.length) parts.push(`${dismissed.length} closed`);
      emit('profile', { changed: parts });
      return {
        result: { saved: true, factsAdded: facts, followupsAdded: followups, followupsDone: done, followupsDismissed: dismissed },
        label: 'Updated what I remember',
        summary: parts.length ? parts.join(' · ') : 'Nothing new',
      };
    }
    case 'suggest_calls': {
      const items = (input.suggestions || [])
        .filter((s) => s && s.title && s.request)
        .slice(0, 4)
        .map((s) => ({ title: String(s.title).slice(0, 120), reason: String(s.reason || '').slice(0, 200), request: String(s.request).slice(0, 1200) }));
      if (!items.length) throw new Error('suggest_calls needs at least one suggestion with title and request.');
      const card = { kind: 'suggestions', items, state: 'open' };
      return {
        result: { shown: items.map((s) => s.title), note: 'A suggestion card is now shown to the person. Nothing is dialed and no brief exists yet; wait for them to pick one.' },
        label: 'Suggested calls',
        summary: items.length === 1 ? items[0].title : `${items.length} calls worth making`,
        card,
      };
    }
    case 'confirm_details': {
      const zh = chatIsZh(chat);
      const company = String(input.company || '').slice(0, 80);
      const items = (input.items || [])
        .map((x) => String(x))
        .filter((x) => (x.replace(/\D/g, '').length < 10)) // never show a phone number here
        .map((x) => {
          const acct = /(\d[\d-]{5,}\d)/.exec(x);
          if (acct) {
            const last4 = acct[1].replace(/\D/g, '').slice(-4);
            return zh ? `账号尾号 ${last4}` : `account ending ${last4}`;
          }
          return x.split(',')[0].trim(); // address: street only
        })
        .map((x) => x.slice(0, 40))
        .filter(Boolean)
        .slice(0, 3);
      if (!company && !items.length) throw new Error('confirm_details needs a company or items.');
      const short = company.split(/\s+/)[0] || company;
      const card = {
        kind: 'confirm',
        company,
        question: zh ? `是 ${short} 那条网吧？我记得的是这个账号，对吗？` : `Is it ${short}? This is what I remember — still right?`,
        items: [short, ...items.filter((x) => x !== short)].slice(0, 3),
        replies: [
          { label: zh ? '对' : "Yes, that's right", send: zh ? '对，还是这样。' : "Yes, that's right." },
          { label: zh ? '有变化' : 'Something changed', send: zh ? '有变化。' : 'Something changed.' },
        ],
        state: 'open',
      };
      return {
        result: { shown: true, note: 'A confirm card with quick replies is shown to the person. Stop here and wait for their reply — do not call draft_brief yet.' },
        label: 'Checked details',
        summary: [company, ...items].filter(Boolean).join(' · '),
        card,
      };
    }
    case 'offer_replies': {
      const replies = (input.replies || []).map((x) => String(x).slice(0, 40)).filter(Boolean).slice(0, 4);
      if (!replies.length) throw new Error('offer_replies needs at least one reply.');
      const card = { kind: 'choices', replies: replies.map((r) => ({ label: r, send: r })), state: 'open' };
      return {
        result: { shown: true, note: 'Quick-reply chips are shown. Stop here and wait for the person to pick one.' },
        label: 'Offered replies',
        summary: replies.join(' / ').slice(0, 80),
        card,
      };
    }
    default:
      throw new Error(`Unknown tool "${name}"`);
  }
}

const chatIsZh = (chat) => /[\u4e00-\u9fff]/.test((chat.messages || []).filter((m) => m.role === 'user').map((m) => m.text || '').join(' '));

/** What the agent knows before the first word: the person's profile + recent calls. */
function agentContext() {
  const recent = listCalls()
    .slice(0, 5)
    .map((c) => `- ${String(c.createdAt).slice(0, 10)} · ${c.callee || 'Call'} ${c.to ? prettyPhone(c.to) : ''} → ${c.outcome || c.status}: ${c.headline || c.purpose || ''}`);
  return `${profileForPrompt()}

Past calls (newest first) — for reference ONLY. Do NOT mention or act on them unless the person asks about past calls or their new request clearly continues one of them. A fresh problem always starts a new plan:
${recent.length ? recent.join('\n') : '- (none yet)'}`;
}

/**
 * Run the agent for one user turn: model → tools → model … until it answers
 * without asking for a tool. Streams events through emit(name, data).
 */
export async function runAgentTurn(chat, ctx) {
  const emit = ctx.emit;
  const assistantMsg = { id: newMessageId(), role: 'assistant', text: '', at: new Date().toISOString(), toolCalls: [], cards: [], segments: [] };
  chat.messages.push(assistantMsg);

  let drafted = false;
  let step = 0;
  for (; step < 6; step++) {
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await chatWithTools({
          system: `${SYSTEM_PROMPT}\n\n${agentContext()}`,
          messages: chat.history,
          tools: TOOLS,
          onText: (t) => {
            if (drafted) return; // nothing after the plan card
            assistantMsg.text += t;
            const last = assistantMsg.segments[assistantMsg.segments.length - 1];
            if (last && last.type === 'text') last.text += t;
            else assistantMsg.segments.push({ type: 'text', text: t });
            emit('delta', { text: t });
          },
        });
        break;
      } catch (err) {
        const retryable = /EMPTY_REPLY|429|5\d\d/.test(err.message || '');
        if (!retryable || attempt >= 3) throw err;
      }
    }
    logUsage({ stage: 'workbench', chatId: chat.id, provider: res.provider, ...res.usage, ...res.timing });

    const toolCalls = res.toolCalls || [];
    chat.history.push({
      role: 'assistant',
      content: res.text || null,
      ...(toolCalls.length ? { tool_calls: toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) } : {}),
    });
    persist(chat);
    if (!toolCalls.length) break;

    for (const call of toolCalls) {
      emit('tool_start', { id: call.id, name: call.name, args: call.args });
      let out;
      try {
        out = await runTool(call.name, call.args || {}, ctx);
      } catch (err) {
        console.error(`[workbench] tool ${call.name} failed:`, err.message);
        out = { result: { error: err.message }, label: call.name, summary: err.message, ok: false };
      }
      chat.history.push({ role: 'tool', tool_call_id: call.id, content: clip(out.result) });
      const entry = { id: call.id, name: call.name, args: call.args || {}, label: out.label, summary: out.summary, ok: out.ok !== false };
      assistantMsg.toolCalls.push(entry);
      assistantMsg.segments.push({ type: 'tool', ...entry });
      emit('tool_end', { id: call.id, name: call.name, label: out.label, summary: out.summary, ok: out.ok !== false });
      if (out.card) {
        if (call.name === 'draft_brief' && out.card.kind === 'brief' && !assistantMsg.text.trim()) {
          // Always one short line before the plan card.
          const line = chatIsZh(chat) ? '好，交给我。我先把要说的话写给你看。' : "Okay, I've got this. Let me write down what I'll say.";
          assistantMsg.text = line;
          assistantMsg.segments.splice(assistantMsg.segments.length - 1, 0, { type: 'text', text: line });
          emit('delta', { text: line });
          const h = chat.history.filter((m) => m.role === 'assistant').pop();
          if (h && !h.content) h.content = line;
        }
        if (call.name === 'draft_brief' && out.card.kind === 'brief') drafted = true;
        if (call.name === 'confirm_details' || call.name === 'offer_replies') drafted = true;
        assistantMsg.cards.push(out.card);
        assistantMsg.segments.push({ type: 'card', index: assistantMsg.cards.length - 1 });
        emit('card', { card: out.card });
      }
      if (out.ui) emit('ui', out.ui);
      persist(chat);
    }
  }

  if (drafted) {
    // Keep the one short bubble written before the card; the card speaks for itself after that.
    const lastHist = chat.history[chat.history.length - 1];
    if (lastHist && lastHist.role === 'assistant' && !assistantMsg.text.trim()) lastHist.content = null;
  }
  assistantMsg.at = new Date().toISOString();
  if (!assistantMsg.text.trim() && !assistantMsg.toolCalls.length) assistantMsg.text = '…';
  persist(chat);
  return assistantMsg;
}

/** Append a user message to both the visible chat and the model history. */
export function pushUserMessage(chat, text) {
  const msg = { id: newMessageId(), role: 'user', text, at: new Date().toISOString() };
  chat.messages.push(msg);
  chat.history.push({ role: 'user', content: text });
  if (chat.messages.filter((m) => m.role === 'user').length === 1 && chat.title === 'New conversation') {
    chat.title = text.replace(/\s+/g, ' ').trim().slice(0, 48) + (text.length > 48 ? '…' : '');
  }
  persist(chat);
  return msg;
}

/**
 * The person clicked a button on the brief card. Runs the matching tool
 * directly (deterministic — no model in the loop for the dial itself), then
 * lets the agent reply about what happened.
 */
export async function runCardAction(chat, action, ctx) {
  const emit = ctx.emit;
  const card = [...chat.messages].reverse().flatMap((m) => m.cards || []).find((c) => c.kind === 'brief');

  if (action === 'cancel') {
    chat.pendingBrief = null;
    if (card) card.state = 'cancelled';
    persist(chat);
    emit('card_update', { card });
    return;
  }

  const simulate = action === 'simulate';
  if (card) card.state = simulate ? 'simulated' : 'confirmed';
  persist(chat);
  emit('card_update', { card });

  // Record the tool call in the transcript and model history exactly as the agent would.
  const toolId = 'call_' + Math.random().toString(36).slice(2, 10);
  const assistantMsg = { id: newMessageId(), role: 'assistant', text: '', at: new Date().toISOString(), toolCalls: [], cards: [], segments: [] };
  chat.messages.push(assistantMsg);
  chat.history.push({ role: 'assistant', content: null, tool_calls: [{ id: toolId, type: 'function', function: { name: 'place_call', arguments: JSON.stringify({ simulate }) } }] });
  emit('tool_start', { id: toolId, name: 'place_call', args: { simulate } });
  let out;
  try {
    out = await runTool('place_call', { simulate }, ctx);
  } catch (err) {
    out = { result: { error: err.message }, label: 'place_call', summary: err.message, ok: false };
  }
  chat.history.push({ role: 'tool', tool_call_id: toolId, content: clip(out.result) });
  const actionEntry = { id: toolId, name: 'place_call', args: { simulate }, label: out.label, summary: out.summary, ok: out.ok !== false };
  assistantMsg.toolCalls.push(actionEntry);
  assistantMsg.segments.push({ type: 'tool', ...actionEntry });
  emit('tool_end', { id: toolId, name: 'place_call', label: out.label, summary: out.summary, ok: out.ok !== false });
  if (out.ui) emit('ui', out.ui);
  persist(chat);
}
