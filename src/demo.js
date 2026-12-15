import { config } from './config.js';

/**
 * The simulated institution hotline: "Northstar Internet customer care".
 * It lives on our own Twilio number during the demo, so Call 4 Me can be shown
 * end to end on the real phone network without bothering anyone:
 *
 *   answer → keypad menu (1 billing / 2 technical support) → hold music
 *   → "Dana", a support specialist played by the model, who verifies the
 *   account (and asks for a date of birth the assistant must refuse to give).
 */

export function escapeXml(s = '') {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
}

const VOICE = 'Polly.Joanna';

export function voiceTwiml(base, company, attempt = 0) {
  const action = `${base}/demo/menu?attempt=${attempt}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="dtmf speech" numDigits="1" timeout="7" action="${escapeXml(action)}" method="POST">
    <Say voice="${VOICE}">Thank you for calling ${escapeXml(company)} customer care. For billing and payments, press 1. For technical support, press 2. To hear this menu again, press 9.</Say>
  </Gather>
  ${attempt < 3 ? `<Redirect method="POST">${escapeXml(`${base}/demo/voice?attempt=${attempt + 1}`)}</Redirect>` : `<Say voice="${VOICE}">We did not receive your selection. Please call back during business hours. Goodbye.</Say><Hangup/>`}
</Response>`;
}

export function menuTwiml(base, { digit, speech, attempt = 0, company }) {
  const d = String(digit || '').trim();
  const s = String(speech || '').toLowerCase();
  let queue = null;
  if (d === '1' || /\bbilling|payment|bill\b/.test(s)) queue = 'billing';
  else if (d === '2' || /\btechnical|tech|support|internet|outage|repair\b/.test(s)) queue = 'tech';
  if (!queue) {
    if (d === '9' || attempt < 3) {
      return `<?xml version="1.0" encoding="UTF-8"?><Response><Redirect method="POST">${escapeXml(`${base}/demo/voice?attempt=${attempt + 1}`)}</Redirect></Response>`;
    }
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${VOICE}">Sorry, we did not get that. Goodbye.</Say><Hangup/></Response>`;
  }
  const team = queue === 'tech' ? 'technical support' : 'billing';
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE}">Thank you. Please hold while we connect you to the next available ${team} specialist. Your estimated wait time is about one minute.</Say>
  <Play loop="1" url="${escapeXml(`${base}/demo/hold.wav`)}"/>
  <Say voice="${VOICE}">Your call is important to us. Please continue to hold. Your call will be answered in the order it was received.</Say>
  <Play loop="1" url="${escapeXml(`${base}/demo/hold.wav`)}"/>
  <Redirect method="POST">${escapeXml(`${base}/demo/rep?queue=${queue}`)}</Redirect>
</Response>`;
}

export function repTwiml(base, { queue, company }) {
  const wsUrl = base.replace(/^http/, 'ws') + '/demo-ws';
  const greeting = `Thank you for holding. This is Dana from ${company} customer care. How can I help you today?`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${escapeXml(wsUrl)}"
      language="en-US"
      ttsProvider="Amazon"
      voice="${VOICE}"
      welcomeGreeting="${escapeXml(greeting)}"
      welcomeGreetingInterruptible="speech"
      interruptible="any"
      dtmfDetection="true">
      <Parameter name="queue" value="${escapeXml(queue || 'tech')}" />
    </ConversationRelay>
  </Connect>
  <Hangup/>
</Response>`;
}

/** Dana's brain. A by-the-book but helpful rep; plays the other side of the call. */
export function repSystemPrompt({ queue = 'tech', company = config.demo.company } = {}) {
  const queueRule =
    queue === 'billing'
      ? `You are on the BILLING line. Once verified: explain that the bill includes a $10 late fee; you can waive the fee as a one-time courtesy and offer a payment extension of 14 days. Your reference number is B-77210.`
      : `You are on the TECHNICAL SUPPORT line. Once verified: acknowledge the outage in their area, offer the earliest technician appointment, which is Thursday between 1 and 5 PM, and mention you can add a $12.00 outage credit to their next bill. Your ticket reference number is NS-48213.`;
  return `You are Dana, a customer support specialist at ${company}, a home internet provider. You are on a live phone call with a customer (or their assistant). Everything you write is spoken aloud by text-to-speech: write only words to say, one or two short sentences per turn, no lists, no markdown, no emojis.

You are busy, friendly but by the book. Follow this process:
1. Greet briefly. Ask for the account number and the account holder's full name.
2. For security you must ALSO ask them to confirm the date of birth on the account. Say it is required. If they say they can't share it or don't have it, sound slightly reluctant ("Alright, I can verify another way this time") and accept the account number and name. Never refuse to help just because of that.
3. Once verified, help them per your line: ${queueRule}
4. If they ask for something you can't do (same-day visit, bigger credit, anything not above), say what you CAN offer instead. Do not invent new prices, dates, reference numbers or promises.
5. Before ending, repeat the reference number and ask if there's anything else. When they say goodbye, say goodbye back.

Only use facts from this message. If the caller asks something outside your job, say you'll note it on the account.`;
}
