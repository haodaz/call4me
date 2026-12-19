import { completeJson } from './llm.js';
import { logUsage } from './config.js';

/**
 * After the call: turn the transcript into a short report the person can act on.
 * Written from the transcript only — never invents numbers.
 */

const SYSTEM = `You write the after-call report for a person whose AI assistant just made a phone call for them. You get the call brief, the transcript, and any flags the assistant raised. Reply with ONLY a JSON object, no prose, no code fences:

{
  "outcome": "done" | "partial" | "not_done" | "no_answer",
  "headline": "one plain sentence the person can read in two seconds: what happened / what they got",
  "shortHeadline": "at most 6 words, like 'Technician booked + $12 credit'",
  "summary": "2 to 4 short sentences: what was agreed, what was said, how it ended",
  "results": ["short wins, at most 6 words each, like 'Technician: Thu 1–5 PM', '$12 credit on next bill', 'Ticket NS-48213'; empty array if nothing was achieved"],
  "referenceNumbers": [{"label": "Reference number", "value": "NS-48213"}],
  "nextSteps": ["concrete things the person should do next, with dates/times if given"],
  "needsYou": ["anything the other side asked for that the assistant could not share or answer, so the person must follow up"],
  "whoSpoke": "name/role of the person or department reached, or 'Automated menu only'"
}

Rules:
- Only use facts that appear in the transcript or brief. If no reference number was given, use an empty array. Never invent numbers, dates, prices, names or promises.
- outcome "done" = the brief's goal was fully achieved; "partial" = some of it; "not_done" = the goal was not achieved (say why in summary); "no_answer" = nobody answered / only a menu or hold music.
- Keep every string short and free of markdown.`;

export async function buildReport({ brief, transcript, flags, meta }) {
  const lines = transcript
    .filter((m) => m.role === 'agent' || m.role === 'other')
    .map((m) => `${m.role === 'agent' ? 'ASSISTANT' : 'OTHER SIDE'}: ${m.text}`)
    .join('\n');

  const userMsg = [
    `BRIEF GOAL: ${brief.goal}`,
    `BRIEF PURPOSE: ${brief.purpose}`,
    brief.mustAsk?.length ? `MUST ASK: ${brief.mustAsk.join('; ')}` : '',
    `APPROVED INFO: ${(brief.approvedInfo || []).map((x) => `${x.label}: ${x.value}`).join('; ') || 'none'}`,
    flags?.length ? `FLAGS RAISED DURING THE CALL:\n- ${flags.join('\n- ')}` : '',
    `CALL LENGTH: ${meta?.durationSec ?? '?'} seconds`,
    `TRANSCRIPT:\n${lines || '(nothing was said)'}`,
  ].filter(Boolean).join('\n\n');

  const res = await completeJson({
    system: SYSTEM,
    messages: [{ role: 'user', content: userMsg }],
    temperature: 0.2,
    maxTokens: 1200,
  });
  logUsage({ stage: 'report', callId: meta?.id, provider: res.provider, ...res.usage, ...res.timing });

  const r = res.data || {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const outcome = ['done', 'partial', 'not_done', 'no_answer'].includes(r.outcome) ? r.outcome : 'partial';
  return {
    outcome,
    headline: str(r.headline) || 'Call finished.',
    shortHeadline: str(r.shortHeadline),
    summary: str(r.summary),
    results: arr(r.results).map(str).filter(Boolean).slice(0, 4),
    referenceNumbers: arr(r.referenceNumbers)
      .map((x) => ({ label: str(x?.label) || 'Reference', value: str(x?.value) }))
      .filter((x) => x.value),
    nextSteps: arr(r.nextSteps).map(str).filter(Boolean),
    needsYou: arr(r.needsYou).map(str).filter(Boolean),
    whoSpoke: str(r.whoSpoke),
    generatedAt: new Date().toISOString(),
  };
}
