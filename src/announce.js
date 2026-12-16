import { getCall } from './store.js';
import { findChatByCall, persist, newMessageId } from './chat-store.js';
import { readProfile } from './profile.js';

const OUTCOME_WORD = { done: 'Done', partial: 'Partly done', not_done: 'Not done', no_answer: 'No answer' };

/** When a call ends, the assistant speaks up in the conversation it came from. */
export function announceCallEnd(callId) {
  try {
    const rec = getCall(callId);
    const chat = findChatByCall(callId);
    if (!rec || !chat || !rec.report) return;
    const rep = rec.report;
    const lines = [];
    lines.push(`The call has ended — ${OUTCOME_WORD[rep.outcome] || rep.outcome || 'finished'}: ${rep.headline}`);
    if (rep.needsYou?.length) lines.push(`One thing needs you: ${rep.needsYou[0]}`);
    const learned = readProfile().followups.filter((f) => f.source === `call:${callId}` && f.status === 'open');
    if (learned.length) {
      lines.push(`I added ${learned.length === 1 ? 'a follow-up' : `${learned.length} follow-ups`} to Things to take care of: ${learned.map((f) => f.text).join(' ')}`);
    }
    lines.push('The full report is in the panel. Want me to follow up or make another call? Just say so.');
    const text = lines.join('\n\n');
    chat.messages.push({ id: newMessageId(), role: 'assistant', text, at: new Date().toISOString(), toolCalls: [], cards: [], kind: 'call_note', callId });
    chat.history.push({ role: 'assistant', content: text });
    persist(chat);
  } catch (err) {
    console.warn('[chat] announceCallEnd failed:', err.message);
  }
}
