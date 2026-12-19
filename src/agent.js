import { config, logUsage } from './config.js';
import { streamChat } from './llm.js';
import { createTagFilter, stripTags } from './tags.js';
import { addTranscript, addTimeline, addFlag } from './store.js';

/**
 * The caller: the AI assistant that is actually on the phone.
 * One CallerSession per call. It takes what the other side said (transcribed
 * by Twilio), asks the model what to say, and sends the words — plus keypad
 * presses / silence / hang-up — back down the phone line.
 */

const MAX_TURNS_KEPT = 24;

// Short listening sounds that cover the model's thinking time. Only sent when
// the other side is a person mid-explanation (never after a question, never
// toward a menu or hold music).
const FILLERS = ['Mm-hm.', 'Mm.', 'Okay.'];

export function buildCallerSystem(brief) {
  const who = brief.userName || config.userName;
  const approved = (brief.approvedInfo || []).length
    ? brief.approvedInfo.map((x) => `- ${x.label}: ${x.value}`).join('\n')
    : '- (nothing — do not share any personal details)';
  return `You are Milo, the Call 4 Me AI phone assistant — calm, warm and polite — making an outbound call ON BEHALF OF ${who}. You are on a live phone call right now. Everything you write is spoken aloud by text-to-speech, so write only words to say.

WHO YOU ARE — never break this
- You are an AI assistant, not ${who}. The first time you speak with a person, say you are an AI assistant calling on behalf of ${who}; you may give your name as Milo ("Hi, I'm Milo, an AI assistant calling on behalf of ${who}"). Never pretend to be human.

THIS CALL
- Calling: ${brief.callee}
- Why: ${brief.purpose}
- Goal (what "done" looks like): ${brief.goal}
${brief.mustAsk?.length ? `- You must get before the call ends:\n${brief.mustAsk.map((x) => `  - ${x}`).join('\n')}` : ''}
- Information you MAY share (only these, exactly as written):
${approved}
- NEVER share anything else — especially: ${(brief.neverShare || []).join(', ')}.
- If someone asks for something not on the approved list (a date of birth, SSN, card or bank number, password, or any fact you don't have), say kindly that you don't have that with you and that ${who} will follow up with it. Then add a [FLAG: ...] tag. Never invent or guess.
- Never invent account numbers, names, dates, prices, reference numbers or promises. If you don't know, say so.
- Never offer a callback number, email or other contact details unless they are on the approved list; if the other side wants one, say ${who} will follow up.
${brief.notes ? `- Notes: ${brief.notes}` : ''}
- This call's language is ${brief.languageName || 'English'}. Speak it; if the other side clearly speaks another language, follow them.

HOW TO TALK ON THE PHONE
- One or two short sentences per turn, like a real person. No lists, no markdown, no emojis, no stage directions.
- Be warm, clear and politely persistent. If they say no, ask once more for the closest alternative that still meets the goal, then accept what's offered.
- If you're put on hold or hear hold music, wait quietly. Don't talk to recordings.
- If you're transferred, accept it; when someone new answers, briefly say who you are and why you're calling.
- Before the call ends, repeat back the outcome and any reference number to confirm it. Then say a short goodbye.

CONTROL TAGS — write these at the very start of a reply; they are never spoken
- [PRESS:2] — press keypad keys (0-9, #, *, w = short pause). Use when you hear an automated phone menu. Don't talk to a menu: reply with just the tag, e.g. [PRESS:2].
- [WAIT] — say nothing at all this turn. Use when you hear hold music, a recorded announcement, a menu you already answered, or background speech not meant for you. Reply with just [WAIT].
- [FLAG: short note] — add a note to ${who}'s report (e.g. "They asked for my date of birth — not approved"). Put it at the start, then your spoken words (or nothing).
- [HANGUP] — end the call after this reply is spoken. Use after your goodbye, or if the call clearly can't continue.`;
}

export class CallerSession {
  /**
   * @param rec      call record from the store
   * @param send     (payload) => void — writes a ConversationRelay message to the phone line
   * @param hangup   () => void — end the call
   */
  constructor({ rec, send, hangup, log = console.log }) {
    this.rec = rec;
    this.send = send;
    this.hangup = hangup;
    this.log = log;
    this.system = buildCallerSystem(rec.brief);
    this.messages = [];
    this.abort = null;
    this.busy = false;
    this.ended = false;
  }

  /** The other side said something (from Twilio's transcription of their audio). */
  async otherSaid(text) {
    const said = String(text || '').trim();
    if (!said || this.ended) return;
    addTranscript(this.rec.id, 'other', said);
    this.messages.push({ role: 'user', content: said });
    const words = said.split(/\s+/).length;
    const fillerOk = words >= 7 && !/\?\s*$/.test(said);
    await this.turn({ fillerOk });
  }

  /** A quiet moment: nudge the model with a private note it can ignore with [WAIT]. */
  async note(text) {
    if (this.ended || this.busy) return;
    this.messages.push({ role: 'user', content: `((note: ${text}))` });
    await this.turn({ fillerOk: false });
  }

  interrupt() {
    if (this.abort) {
      this.abort.abort();
      this.abort = null;
    }
  }

  end() {
    this.ended = true;
    this.interrupt();
  }

  async turn({ fillerOk = false } = {}) {
    if (this.busy) this.interrupt();
    const mySeq = (this.turnSeq = (this.turnSeq || 0) + 1);
    this.busy = true;
    if (this.messages.length > MAX_TURNS_KEPT) this.messages = this.messages.slice(-MAX_TURNS_KEPT);

    const abort = new AbortController();
    this.abort = abort;

    let spoke = false;
    let spoken = '';
    let raw = '';
    let pressed = [];
    let hangupAfter = false;
    let waited = false;

    const send = (payload) => {
      if (!this.ended) this.send(payload);
    };

    const filter = createTagFilter({
      onText: (t) => {
        if (!spoke) {
          spoke = true;
          clearTimeout(fillerTimer);
        }
        spoken += t;
        send({ type: 'text', token: t, last: false, interruptible: true });
      },
      onTag: ({ name, arg }) => {
        if (name === 'PRESS') {
          pressed.push(arg);
          send({ type: 'sendDigits', digits: arg });
          addTimeline(this.rec.id, 'dtmf', `Pressed ${arg.split('').join(' ')}`);
          this.log(`[call ${this.rec.id}] pressed ${arg}`);
        } else if (name === 'FLAG') {
          addFlag(this.rec.id, arg);
        } else if (name === 'HANGUP') {
          hangupAfter = true;
        } else if (name === 'WAIT') {
          waited = true;
        }
      },
    });

    let fillerTimer = null;
    if (fillerOk && config.filler) {
      fillerTimer = setTimeout(() => {
        if (!spoke && !abort.signal.aborted) {
          const f = FILLERS[Math.floor(Math.random() * FILLERS.length)];
          send({ type: 'text', token: f, last: false, interruptible: true, preemptible: true });
        }
      }, config.fillerDelayMs);
    }

    const run = async () => {
      let result;
      for (let attempt = 1; ; attempt++) {
        raw = '';
        spoke = false;
        spoken = '';
        try {
          result = await streamChat({
            system: this.system,
            messages: this.messages,
            signal: abort.signal,
            maxTokens: 220,
            temperature: 0.5,
            onToken: (token) => {
              raw += token;
              filter.push(token);
            },
          });
          filter.flush();
          break;
        } catch (err) {
          if (err.name === 'AbortError' || attempt >= 2 || raw.trim()) throw err;
          // Hidden-reasoning models sometimes send back nothing; one silent retry.
          this.log(`[call ${this.rec.id}] empty reply, retrying: ${err.message.slice(0, 80)}`);
        }
      }
      return result;
    };

    try {
      const result = await run();
      clearTimeout(fillerTimer);
      send({ type: 'text', token: '', last: true });

      const clean = stripTags(raw);
      this.messages.push({ role: 'assistant', content: raw.trim() || '[WAIT]' });
      if (spoken.trim()) addTranscript(this.rec.id, 'agent', spoken.trim());

      logUsage({
        stage: 'caller-turn',
        callId: this.rec.id,
        provider: result.provider,
        ...result.usage,
        ...result.timing,
        pressed: pressed.join(',') || undefined,
        silent: !spoken.trim() || undefined,
      });

      if (hangupAfter && !this.ended) {
        const words = (spoken.trim().match(/\S+/g) || []).length;
        const waitMs = spoken.trim() ? Math.min(14000, 900 + words * 340) : 300;
        this.log(`[call ${this.rec.id}] hangup in ${waitMs} ms — "${clean.slice(0, 60)}"`);
        setTimeout(() => this.hangup(), waitMs);
      }
      return clean;
    } catch (err) {
      clearTimeout(fillerTimer);
      if (err.name === 'AbortError') {
        // The other side talked over us: keep what was already said, stop here.
        send({ type: 'text', token: '', last: true });
        if (spoken.trim()) {
          this.messages.push({ role: 'assistant', content: spoken.trim() });
          addTranscript(this.rec.id, 'agent', spoken.trim());
        } else {
          this.messages.pop();
        }
        logUsage({ stage: 'caller-turn', callId: this.rec.id, aborted: true });
      } else {
        this.log(`[call ${this.rec.id}] turn failed: ${err.message}`);
        this.messages.pop();
        const fallback = 'Sorry, I think the line broke up for a second. Could you say that again?';
        this.messages.push({ role: 'assistant', content: fallback });
        addTranscript(this.rec.id, 'agent', fallback);
        send({ type: 'text', token: fallback, last: true, interruptible: true });
        logUsage({ stage: 'caller-turn', callId: this.rec.id, error: err.message });
      }
    } finally {
      if (mySeq === this.turnSeq) {
        this.abort = null;
        this.busy = false;
      }
    }
  }
}
