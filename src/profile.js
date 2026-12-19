import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, rootDir, logUsage } from './config.js';
import { completeJson } from './llm.js';

/**
 * What Call 4 Me remembers about the person.
 *
 * - facts: short, timeless things learned in chats and calls (who they are,
 *   preferences, accounts they deal with, rules like "never share my date of
 *   birth", situations like "internet has been down since Monday").
 * - followups: concrete things to take care of later (confirm the technician,
 *   check the bill…). The agent proposes calls from these.
 *
 * Stored on this computer only: logs/profile.json. The person can see and
 * delete anything on the "About you" page.
 */

const profileFile = path.join(rootDir, 'logs/profile.json');

const KINDS = ['person', 'preference', 'account', 'situation', 'rule'];

function emptyProfile() {
  return { version: 1, updatedAt: new Date().toISOString(), facts: [], followups: [] };
}

export function readProfile() {
  try {
    const p = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
    if (!p || typeof p !== 'object') return emptyProfile();
    return { ...emptyProfile(), ...p, facts: p.facts || [], followups: p.followups || [] };
  } catch {
    return emptyProfile();
  }
}

function saveProfile(p) {
  p.updatedAt = new Date().toISOString();
  try {
    fs.mkdirSync(path.dirname(profileFile), { recursive: true });
    fs.writeFileSync(profileFile, JSON.stringify(p, null, 2), { mode: 0o600 });
  } catch (err) {
    console.warn('[profile] could not save:', err.message);
  }
  return p;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9一-鿿]+/g, ' ').trim();
const newId = (p) => p + '_' + crypto.randomBytes(3).toString('hex');

function similar(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

export function addFacts(items = [], source = 'chat') {
  const p = readProfile();
  const added = [];
  for (const it of items) {
    const text = String(it?.text || '').trim().slice(0, 240);
    if (!text) continue;
    if (p.facts.some((f) => similar(f.text, text))) continue;
    const fact = { id: newId('f'), kind: KINDS.includes(it.kind) ? it.kind : 'situation', text, at: new Date().toISOString(), source };
    p.facts.push(fact);
    added.push(fact);
  }
  if (p.facts.length > 80) p.facts = p.facts.slice(-80);
  saveProfile(p);
  return added;
}

export function addFollowups(items = [], source = 'chat') {
  const p = readProfile();
  const added = [];
  for (const it of items) {
    const text = String(typeof it === 'string' ? it : it?.text || '').trim().slice(0, 240);
    if (!text) continue;
    if (p.followups.some((f) => f.status === 'open' && similar(f.text, text))) continue;
    const f = { id: newId('t'), text, status: 'open', at: new Date().toISOString(), source };
    p.followups.push(f);
    added.push(f);
  }
  if (p.followups.length > 60) p.followups = p.followups.slice(-60);
  saveProfile(p);
  return added;
}

export function setFollowupStatus(ids = [], status = 'done') {
  const p = readProfile();
  const changed = [];
  for (const f of p.followups) {
    if (ids.includes(f.id) && f.status === 'open') {
      f.status = status;
      f.closedAt = new Date().toISOString();
      changed.push(f);
    }
  }
  saveProfile(p);
  return changed;
}

export function removeFact(id) {
  const p = readProfile();
  const before = p.facts.length;
  p.facts = p.facts.filter((f) => f.id !== id);
  saveProfile(p);
  return before !== p.facts.length;
}

export function removeFollowup(id) {
  const p = readProfile();
  const before = p.followups.length;
  p.followups = p.followups.filter((f) => f.id !== id);
  saveProfile(p);
  return before !== p.followups.length;
}

/** The person as the agent sees them: facts + open follow-ups. */
export function profileForPrompt() {
  const p = readProfile();
  const open = p.followups.filter((f) => f.status === 'open');
  const facts = p.facts.length
    ? p.facts.map((f) => `- [${f.kind}] ${f.text}`).join('\n')
    : '- (nothing recorded yet)';
  const todos = open.length ? open.map((f) => `- [${f.id}] ${f.text}`).join('\n') : '- (none)';
  return `What you already know about this person (their profile). Never ask again for something that is already here; if it may have changed, confirm briefly ("is it still …?").
Facts:
${facts}
Open follow-ups — things they still need to take care of:
${todos}`;
}

/**
 * After a call ends, learn from its brief + report: new facts about the
 * person, and follow-ups worth remembering. Fire-and-forget, never throws.
 */
export async function learnFromCall(rec) {
  if (!rec?.report) return { facts: [], followups: [] };
  try {
    const { report } = rec;
    const payload = {
      callee: rec.brief?.callee,
      to: rec.to,
      purpose: rec.brief?.purpose,
      approvedInfo: rec.brief?.approvedInfo,
      neverShare: rec.brief?.neverShare,
      outcome: report.outcome,
      headline: report.headline,
      summary: report.summary,
      referenceNumbers: report.referenceNumbers,
      nextSteps: report.nextSteps,
      needsYou: report.needsYou,
      flags: rec.flags,
    };
    const res = await completeJson({
      system:
        'You keep the memory of Call 4 Me, a phone-call assistant that makes calls for one person. ' +
        'Read the finished call below and extract (1) facts worth remembering about the person for future calls, and (2) follow-ups the person should take care of later. ' +
        'Reply with ONLY JSON: {"facts":[{"kind":"person|preference|account|situation|rule","text":"..."}],"followups":[{"text":"..."}]}. ' +
        'Rules: facts are short timeless statements, e.g. "Northstar Internet account number is 4471-2290", "Does not want to share their date of birth", "Internet outage started on Monday". ' +
        'Never store secrets such as passwords, full card numbers or government IDs. ' +
        'Follow-ups are short next actions — at most 10 words each — and ONLY what the call actually set up, e.g. "Be home Thu 1–5 PM for the technician", "Check the next bill for the $12 credit". Never add requirements or caveats nobody said. ' +
        'At most 4 facts and 2 follow-ups; empty arrays if nothing is worth keeping.',
      messages: [{ role: 'user', content: JSON.stringify(payload) }],
      maxTokens: 1400,
    });
    logUsage({ stage: 'profile-learn', callId: rec.id, provider: res.provider, ...res.usage, ...res.timing });
    const data = res.data || {};
    const facts = addFacts((data.facts || []).map((f) => ({ kind: f.kind, text: f.text })), `call:${rec.id}`);
    const shorten = (t) => {
      const words = String(t || '').trim().split(/\s+/);
      return words.length > 11 ? words.slice(0, 10).join(' ') : String(t || '').trim();
    };
    const todos = addFollowups((data.followups || []).map((f) => (typeof f === 'string' ? { text: shorten(f) } : { ...f, text: shorten(f.text) })), `call:${rec.id}`);
    if (facts.length || todos.length) {
      console.log(`[profile] learned from call ${rec.id}: +${facts.length} facts, +${todos.length} follow-ups`);
    }
    return { facts, followups: todos };
  } catch (err) {
    console.warn(`[profile] learnFromCall ${rec.id} failed:`, err.message);
    return { facts: [], followups: [] };
  }
}

export { config as _config };
