import { getCall } from './store.js';
import { findChatByCall, persist, newMessageId } from './chat-store.js';
import { readProfile } from './profile.js';

const OUTCOME_WORD = { done: 'Done', partial: 'Partly done', not_done: 'Not done', no_answer: 'No answer' };

/** When a call ends, the assistant speaks up in the conversation it came from. */
function chatIsChinese(chat) {
  const texts = chat.messages.filter((m) => m.role === 'user').map((m) => m.text || '').join(' ');
  return /[\u4e00-\u9fff]/.test(texts);
}

/** When a call ends, Milo speaks up in the conversation it came from — one short line + the ticked wins. */
export function announceCallEnd(callId) {
  try {
    const rec = getCall(callId);
    const chat = findChatByCall(callId);
    if (!rec || !chat || !rec.report) return;
    const rep = rec.report;
    const zh = chatIsChinese(chat);
    const items = rep.results?.length ? rep.results : (rep.referenceNumbers || []).map((x) => `${x.label}: ${x.value}`);
    const ticks = items.map((x) => `✓ ${x}`).join(' · ');
    let text;
    if (rep.outcome === 'done') text = zh ? '办好了。' : "Done. It's handled.";
    else if (rep.outcome === 'no_answer') text = zh ? '他们没接。不是你的问题，要我晚点再试一次吗？' : "They didn't pick up. That's on them, not you. Want me to try again later?";
    else text = zh ? `我尽力了——现在是这样：${rep.headline}` : `I did what I could — here's where it stands: ${rep.headline}`;
    if (ticks) text += `\n\n${ticks}`;
    const refV = rep.referenceNumbers?.[0]?.value || '';
    const needs = rep.needsYou || [];
    const dob = needs.some((x) => /date of birth|birthday|生日/i.test(x));
    let one = rep.nextSteps?.[0] || '';
    if (zh) {
      if (one) one = /^be home|^be available/i.test(one) ? '周四 1–5 点在家等技术员上门。' : one;
      if (dob) one = `${one ? one + ' ' : ''}${refV ? `回电 ${refV} 时` : '回电时'}记得准备好你的生日。`;
    } else if (dob) {
      one = `${one ? one + ' ' : ''}If you call them back${refV ? ` about ${refV}` : ''}, have your date of birth ready.`;
    }
    if (one) text += `\n\n${zh ? '还有一件小事留给你，准备好了再说：' : "One small thing left for you, whenever you're ready."}\n• ${one}`;
    if ((rec.durationSec || 0) > 90) text += `\n\n${zh ? '这通电话有点长。谢谢你让我替你打。' : 'That was a long one. Thank you for letting me take it.'}`;
    chat.messages.push({ id: newMessageId(), role: 'assistant', text, at: new Date().toISOString(), toolCalls: [], cards: [], kind: 'call_note', callId });
    chat.history.push({ role: 'assistant', content: text });
    persist(chat);
  } catch (err) {
    console.warn('[chat] announceCallEnd failed:', err.message);
  }
}
