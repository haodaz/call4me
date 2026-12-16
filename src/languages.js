/**
 * Languages a call can be spoken in (Twilio ConversationRelay language codes).
 *
 * Voice rules learned from Rehearsal Line's working phone line:
 *  - English and most languages: leave ttsProvider/voice out → Twilio's default
 *    (ElevenLabs) voice for that language.
 *  - Mandarin: Google's Chirp 3 HD voice with ttsLanguage cmn-CN.
 *  - Amazon voices in ConversationRelay use the "<Name>-Neural" form
 *    (e.g. Joanna-Neural), NOT "Polly.Joanna" — the latter is rejected (error 64112).
 */
export const CALL_LANGUAGES = [
  { code: 'en-US', name: 'English (US)' },
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'zh-CN', name: 'Chinese (Mandarin)', ttsProvider: 'Google', voice: 'cmn-CN-Chirp3-HD-Aoede', ttsLanguage: 'cmn-CN' },
  { code: 'es-ES', name: 'Spanish' },
  { code: 'ja-JP', name: 'Japanese' },
  { code: 'fr-FR', name: 'French' },
  { code: 'ko-KR', name: 'Korean' },
  { code: 'de-DE', name: 'German' },
];

export function findLanguage(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return null;
  return CALL_LANGUAGES.find((l) => l.code.toLowerCase() === c || l.code.split('-')[0].toLowerCase() === c) || null;
}

/** Attributes for the <ConversationRelay> tag for this language. */
export function relayAttrs(code) {
  const l = findLanguage(code) || CALL_LANGUAGES[0];
  const attrs = { language: l.code };
  if (l.ttsLanguage) attrs.ttsLanguage = l.ttsLanguage;
  if (l.ttsProvider) attrs.ttsProvider = l.ttsProvider;
  if (l.voice) attrs.voice = l.voice;
  return { ...attrs, name: l.name, code: l.code };
}

export function languageName(code) {
  return (findLanguage(code) || CALL_LANGUAGES[0]).name;
}
