import { config } from './config.js';

/** Thin Twilio REST client: the few calls Call 4 Me needs, in one place. */

function authHeader() {
  const { accountSid, authToken } = config.twilio;
  if (!accountSid || !authToken) throw new Error('Twilio credentials missing in .env.local (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN)');
  return 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64');
}

async function twilioPost(path, form) {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.twilio.accountSid}${path}`, {
    method: 'POST',
    headers: { authorization: authHeader(), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${payload?.message || JSON.stringify(payload).slice(0, 300)}`);
  return payload;
}

async function twilioGet(path) {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.twilio.accountSid}${path}`, {
    headers: { authorization: authHeader() },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${payload?.message || JSON.stringify(payload).slice(0, 300)}`);
  return payload;
}

/** Place an outbound call. Twilio fetches `url` (our /twiml) when the other side answers. */
export async function createCall({ to, from, url, statusCallback, timeout = 35 }) {
  if (!from) throw new Error('TWILIO_PHONE_NUMBER missing in .env.local — that is the number Call 4 Me dials from');
  const form = { To: to, From: from, Url: url, Timeout: String(timeout), MachineDetection: 'DetectMessageEnd' };
  if (statusCallback) {
    form.StatusCallback = statusCallback;
    form.StatusCallbackEvent = 'initiated ringing answered completed';
    form.StatusCallbackMethod = 'POST';
  }
  return twilioPost('/Calls.json', form);
}

/** Hang up a live call (the assistant said goodbye, or the person pressed Stop). */
export async function hangupCall(callSid) {
  if (!callSid) return null;
  return twilioPost(`/Calls/${callSid}.json`, { Status: 'completed' });
}

/** Find our Twilio number's record (needed to point its Voice URL at the demo hotline). */
export async function findIncomingNumber(phoneNumber) {
  const list = await twilioGet(`/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phoneNumber)}`);
  return list.incoming_phone_numbers?.[0] || null;
}

/** Point a number's inbound Voice URL at `voiceUrl`. */
export async function setVoiceUrl(sid, voiceUrl) {
  return twilioPost(`/IncomingPhoneNumbers/${sid}.json`, { VoiceUrl: voiceUrl, VoiceMethod: 'POST' });
}
