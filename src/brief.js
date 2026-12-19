import { completeJson } from './llm.js';
import { config, logUsage } from './config.js';
import { findLanguage, languageName } from './languages.js';

/**
 * Turn a plain-language request ("my internet is out, I want a credit and a
 * repair visit, account 4471-2290, don't give my birthday") into a call brief:
 * what the caller wants, what it may say, what it must never say.
 *
 * This is the "confirm before dialing" step — nothing is dialed until the
 * person reads and approves this card.
 */

const systemPrompt = (who) => `You plan phone calls for an AI phone assistant that places calls ON BEHALF OF a person (the user). The user describes what they need in everyday words. Turn it into a structured call brief.

Reply with ONLY a JSON object, no prose, no code fences, with exactly these keys:
{
  "callee": "who is being called, e.g. 'Northstar Internet customer care'",
  "to": "E.164 phone number if the user gave one (e.g. +13322372143), else empty string",
  "purpose": "one plain sentence: why we're calling",
  "goal": "what 'done' looks like, one or two sentences, concrete",
  "goalShort": "the same goal in at most 8 words, like 'Technician visit + credit for the outage'",
  "mustAsk": ["things the assistant must get before the call ends, e.g. 'the appointment date and time window'", "a reference or ticket number", "the credit amount"],
  "approvedInfo": [{"label": "Account number", "value": "4471-2290"}],
  "neverShare": ["date of birth", "social security number", "card or bank numbers"],
  "opening": "one natural spoken sentence the assistant says when a person answers: it must say it is an AI assistant calling on behalf of ${who} (it may give its name as Milo), and state the purpose",
  "notes": "anything else the assistant should know: preferences, flexibility, tone, time constraints"
}

Rules:
- approvedInfo holds ONLY facts the user actually stated or that appear in their remembered profile below: their full name exactly as remembered (label "Caller name"), account numbers for the company being called, addresses, dates. Never shorten a name (keep first and last name). Never invent numbers, addresses, dates or names. If the user gave none, use an empty array.
- Never put payment card numbers, bank details, passwords, or government ID numbers in approvedInfo — list those kinds of things in neverShare instead.
- neverShare always includes "anything not in approvedInfo", and should name the sensitive things a company might ask for (date of birth, social security number, card numbers, passwords).
- mustAsk always includes getting a reference number or ticket number if the call is about a service request, and the name of the person/department you spoke to if no reference exists.
- Keep every string short and phone-friendly. No markdown.`;

export async function draftBrief({ request, to, name, language, facts }) {
  const who = name || config.userName;
  const lang = findLanguage(language) || findLanguage(config.tts.language) || findLanguage('en-US');
  const userMsg = [
    `The user (${who}) says:`,
    request.trim(),
    to ? `\nThe phone number they want called: ${to}` : '',
    facts ? `\nRemembered profile of the user (use it for approvedInfo and neverShare, exact wording for names and numbers):\n${facts}` : '',
    `\nThis call will be spoken in ${lang.name} (${lang.code}). Write "opening" and the notes in ${lang.name}, in the words a native speaker would use.`,
  ].join('\n');

  const res = await completeJson({
    system: systemPrompt(who),
    messages: [{ role: 'user', content: userMsg }],
    temperature: 0.2,
    maxTokens: 1200,
  });
  logUsage({ stage: 'brief', provider: res.provider, ...res.usage, ...res.timing });

  const b = normalizeBrief(res.data, { to, name: who, language: lang.code });
  return b;
}

export function normalizeBrief(raw, { to, name, language } = {}) {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const arr = (v) => (Array.isArray(v) ? v : []);
  const approved = arr(raw.approvedInfo)
    .map((x) => (typeof x === 'string' ? { label: 'Info', value: x } : { label: str(x?.label) || 'Info', value: str(x?.value) }))
    .filter((x) => x.value);
  const neverShare = arr(raw.neverShare).map(str).filter(Boolean);
  if (!neverShare.some((x) => /anything not/i.test(x))) neverShare.push('anything not listed under approved info');
  return {
    callee: str(raw.callee) || 'the company',
    to: normalizePhone(str(raw.to)) || normalizePhone(to || '') || '',
    purpose: str(raw.purpose),
    goal: str(raw.goal),
    goalShort: str(raw.goalShort),
    mustAsk: arr(raw.mustAsk).map(str).filter(Boolean),
    approvedInfo: approved,
    neverShare,
    opening: str(raw.opening),
    notes: str(raw.notes),
    userName: name || config.userName,
    language: findLanguage(language || str(raw.language) || config.tts.language)?.code || 'en-US',
    languageName: languageName(language || str(raw.language) || config.tts.language),
  };
}

/** Loose phone normalisation: keep a leading + and digits; add +1 for 10-digit US numbers. */
export function normalizePhone(v = '') {
  let s = String(v).trim();
  if (!s) return '';
  s = s.replace(/[^\d+]/g, '');
  if (/^\d{10}$/.test(s)) s = '+1' + s;
  else if (/^1\d{10}$/.test(s)) s = '+' + s;
  return /^\+\d{7,15}$/.test(s) ? s : '';
}

/** Human-friendly phone: +13322372143 -> +1 (332) 237-2143 */
export function prettyPhone(v = '') {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(v || '');
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : v;
}
