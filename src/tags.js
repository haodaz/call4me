/**
 * Control tags the caller model writes at the start of a reply. They steer the
 * phone (press keys, stay silent, hang up, flag something for the report) and
 * are never spoken aloud.
 *
 *   [PRESS:2]            press keypad digits (0-9 # * w)
 *   [WAIT]               say nothing this turn (hold music, menu already answered…)
 *   [FLAG: short note]   add a note to the post-call report
 *   [HANGUP]             end the call after this reply is spoken
 */
const TAG_RE = /^\[(PRESS:[0-9#*wW]+|WAIT|HANGUP|FLAG:[^\]\n]{1,240})\]$/i;

/**
 * Streaming tag filter. Feed model tokens with push(); it calls onText for
 * speakable text and onTag({ name, arg }) for control tags — holding back a
 * partial "[..." until it can tell a tag from ordinary brackets.
 */
export function createTagFilter({ onText, onTag }) {
  let buf = '';
  let started = false; // have we emitted any real text yet?

  const emit = (text) => {
    if (!text) return;
    if (!started) {
      text = text.replace(/^\s+/, '');
      if (!text) return;
      started = true;
    }
    onText(text);
  };

  const drain = () => {
    while (buf.length) {
      const idx = buf.indexOf('[');
      if (idx === -1) {
        emit(buf);
        buf = '';
        return;
      }
      if (idx > 0) {
        emit(buf.slice(0, idx));
        buf = buf.slice(idx);
      }
      const close = buf.indexOf(']');
      if (close === -1) {
        if (buf.length > 200) {
          emit('[');
          buf = buf.slice(1);
          continue;
        }
        return; // wait for the rest of a possible tag
      }
      const candidate = buf.slice(0, close + 1);
      const m = TAG_RE.exec(candidate);
      if (m) {
        buf = buf.slice(close + 1);
        const body = m[1];
        const upper = body.toUpperCase();
        if (upper.startsWith('PRESS:')) onTag({ name: 'PRESS', arg: body.slice(6).toLowerCase() });
        else if (upper.startsWith('FLAG:')) onTag({ name: 'FLAG', arg: body.slice(5).trim() });
        else onTag({ name: upper, arg: '' });
        continue;
      }
      emit('[');
      buf = buf.slice(1);
    }
  };

  return {
    push(token) {
      buf += token;
      drain();
    },
    flush() {
      if (buf) emit(buf);
      buf = '';
    },
  };
}

/** Remove control tags from a finished reply (for transcript/history). */
export function stripTags(text = '') {
  return text.replace(/\[(PRESS:[0-9#*wW]+|WAIT|HANGUP|FLAG:[^\]\n]{1,240})\]/gi, '').replace(/\s+/g, ' ').trim();
}

/** Pull tags out of a finished reply in one go. */
export function parseTags(text = '') {
  const tags = [];
  const rest = text.replace(/\[(PRESS:[0-9#*wW]+|WAIT|HANGUP|FLAG:[^\]\n]{1,240})\]/gi, (_, body) => {
    const upper = body.toUpperCase();
    if (upper.startsWith('PRESS:')) tags.push({ name: 'PRESS', arg: body.slice(6).toLowerCase() });
    else if (upper.startsWith('FLAG:')) tags.push({ name: 'FLAG', arg: body.slice(5).trim() });
    else tags.push({ name: upper, arg: '' });
    return ' ';
  });
  return { tags, text: rest.replace(/\s+/g, ' ').trim() };
}
