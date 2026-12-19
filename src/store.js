import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * Call records: one object per call, kept in memory while the server runs and
 * written to logs/calls/<id>.json so nothing is lost on restart. The web page
 * follows a call through subscribe() (served as Server-Sent Events).
 */

const calls = new Map();
const listeners = new Map(); // id -> Set<fn>

const newId = () => 'call_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

export function createCall({ brief, to, from, simulate = false, chatId = null }) {
  const rec = {
    id: newId(),
    createdAt: new Date().toISOString(),
    brief,
    to,
    from,
    simulate,
    chatId,
    twilioSid: null,
    status: 'draft', // draft | dialing | ringing | in_progress | ended | failed
    statusDetail: 'Ready',
    answeredAt: null,
    endedAt: null,
    durationSec: null,
    lastOtherAt: null,
    lastAgentAt: null,
    transcript: [], // { role: 'agent' | 'other', text, at }
    timeline: [], // { at, type: 'status' | 'dtmf' | 'flag' | 'note', text }
    flags: [],
    report: null,
    reportStatus: 'none', // none | working | ready | failed
    error: null,
  };
  calls.set(rec.id, rec);
  persist(rec);
  return rec;
}

export function getCall(id) {
  if (calls.has(id)) return calls.get(id);
  // Fall back to disk (e.g. server restarted while the page was open).
  const file = path.join(config.callsDir, `${id}.json`);
  if (fs.existsSync(file)) {
    try {
      const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
      calls.set(id, rec);
      return rec;
    } catch {
      return null;
    }
  }
  return null;
}

export function listCalls() {
  const out = [];
  const seen = new Set();
  try {
    for (const f of fs.readdirSync(config.callsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(fs.readFileSync(path.join(config.callsDir, f), 'utf8'));
        if (rec?.id) {
          seen.add(rec.id);
          out.push(summary(rec));
        }
      } catch {}
    }
  } catch {}
  for (const rec of calls.values()) {
    if (!seen.has(rec.id)) out.push(summary(rec));
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 100);
}

// Seconds Milo sat on hold: from "please hold" to the moment a person picked up.
function holdSeconds(rec) {
  const t = rec.transcript || [];
  const start = t.find((m) => m.role === 'other' && /please hold|hold while|continue to hold|on hold/i.test(m.text || ''));
  if (!start) return 0;
  const s = Date.parse(start.at);
  const end = t.find((m) => m.role === 'other' && Date.parse(m.at) > s && /thank you for holding|this is [A-Z][a-z]+|how can i help/i.test(m.text || ''));
  const e = end ? Date.parse(end.at) : s;
  return Math.max(0, Math.round((e - s) / 1000));
}
// Money Milo won back (credits / refunds) as a number of dollars.
function wonBack(rec) {
  const rep = rec.report || {};
  if (rep.outcome !== 'done' && rep.outcome !== 'partial') return 0;
  const lines = [...(rep.results || []), rep.headline || ''];
  for (const l of lines) {
    if (!/credit|refund|waive|back/i.test(l)) continue;
    const m = /\$\s?(\d+(?:\.\d{1,2})?)/.exec(l);
    if (m) return Number(m[1]);
  }
  return 0;
}

function summary(rec) {
  return {
    holdSec: holdSeconds(rec),
    wonBack: wonBack(rec),
    stars: rec.report ? ({ done: 3, partial: 2, not_done: 1, no_answer: 0 }[rec.report.outcome] ?? 1) : 0,
    needsYou: (rec.report?.needsYou || []).length,
    id: rec.id,
    createdAt: rec.createdAt,
    to: rec.to,
    callee: rec.brief?.callee,
    purpose: rec.brief?.purpose,
    simulate: Boolean(rec.simulate),
    // A call left "ringing"/"in progress" from a previous run (server stopped mid-call) is shown as ended.
    status: !['ended', 'failed'].includes(rec.status) && Date.now() - Date.parse(rec.createdAt) > 30 * 60 * 1000 ? 'ended' : rec.status,
    outcome: rec.report?.outcome || null,
    headline: rec.report?.headline || null,
    shortHeadline: rec.report?.shortHeadline || null,
    reference: rec.report?.referenceNumbers?.[0]?.value || null,
    durationSec: rec.durationSec,
  };
}

export function updateCall(id, patch) {
  const rec = getCall(id);
  if (!rec) return null;
  Object.assign(rec, patch);
  persist(rec);
  publish(rec);
  return rec;
}

export function addTranscript(id, role, text) {
  const rec = getCall(id);
  if (!rec || !text) return;
  const entry = { role, text, at: new Date().toISOString() };
  rec.transcript.push(entry);
  if (role === 'other') rec.lastOtherAt = entry.at;
  if (role === 'agent') rec.lastAgentAt = entry.at;
  persist(rec);
  publish(rec, { event: 'transcript', data: entry });
  return entry;
}

export function addTimeline(id, type, text) {
  const rec = getCall(id);
  if (!rec) return;
  const entry = { at: new Date().toISOString(), type, text };
  rec.timeline.push(entry);
  persist(rec);
  publish(rec, { event: 'timeline', data: entry });
}

export function addFlag(id, text) {
  const rec = getCall(id);
  if (!rec || !text) return;
  if (!rec.flags.includes(text)) rec.flags.push(text);
  addTimeline(id, 'flag', text);
}

export function subscribe(id, fn) {
  if (!listeners.has(id)) listeners.set(id, new Set());
  listeners.get(id).add(fn);
  return () => listeners.get(id)?.delete(fn);
}

/** Tell every open page about this call. `extra` adds a named SSE event. */
export function publish(rec, extra) {
  const set = listeners.get(rec.id);
  if (!set) return;
  const snapshot = JSON.stringify(rec);
  for (const fn of set) {
    try {
      fn({ event: 'update', data: snapshot });
      if (extra) fn({ event: extra.event, data: JSON.stringify(extra.data) });
    } catch {}
  }
}

export function persist(rec) {
  try {
    fs.mkdirSync(config.callsDir, { recursive: true });
    const { subscribers, ...clean } = rec;
    fs.writeFileSync(path.join(config.callsDir, `${rec.id}.json`), JSON.stringify(clean, null, 2));
  } catch (err) {
    console.warn('[store] could not persist call:', err.message);
  }
}

/** Forget every call in memory (used by the demo reset). */
export function clearCalls() {
  calls.clear();
}
