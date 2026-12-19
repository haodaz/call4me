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
    if (rep.outcome === 'done') lines.push("Done. It's handled.");
    else if (rep.outcome === 'no_answer') lines.push("They didn't pick up. That's on them, not you. Want me to try again later?");
    else lines.push(`I did what I could — here's where it stands: ${rep.headline}`);
    if (rep.needsYou?.length) lines.push("One small thing left for you, whenever you're ready.");
    if ((rec.durationSec || 0) > 90) lines.push('That was a long one. Thank you for letting me take it.');
    const text = lines.join(' ');
    chat.messages.push({ id: newMessageId(), role: 'assistant', text, at: new Date().toISOString(), toolCalls: [], cards: [], kind: 'call_note', callId });
    chat.history.push({ role: 'assistant', content: text });
    persist(chat);
  } catch (err) {
    console.warn('[chat] announceCallEnd failed:', err.message);
  }
}
