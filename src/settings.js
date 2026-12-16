import fs from 'node:fs';
import path from 'node:path';
import { config, rootDir } from './config.js';
import { normalizePhone, prettyPhone } from './brief.js';
import { CALL_LANGUAGES, findLanguage, languageName } from './languages.js';

/**
 * Settings the person can change from the web page.
 *
 * Values are saved to Call 4 Me's OWN env file (.env.call4me.local, chmod 600),
 * never to the shared key file. Secrets (the Twilio auth token) are write-only:
 * the page can set them but never reads them back — it only learns "set".
 */

const ownFile = path.join(rootDir, '.env.call4me.local');

function readOwnFile() {
  try {
    return fs.readFileSync(ownFile, 'utf8');
  } catch {
    return '';
  }
}

/** Update KEY=value lines in .env.call4me.local, keeping comments and other keys. */
function writeOwnValues(updates) {
  const existing = readOwnFile();
  const pending = new Map(Object.entries(updates));
  const out = existing ? existing.split(/\r?\n/) : [];
  const next = out.map((line) => {
    const m = /^\s*([A-Z0-9_]+)\s*=/.exec(line);
    if (m && pending.has(m[1])) {
      const v = pending.get(m[1]);
      pending.delete(m[1]);
      return `${m[1]}=${v}`;
    }
    return line;
  });
  if (pending.size) {
    if (next.length && next[next.length - 1] !== '') next.push('');
    for (const [k, v] of pending) next.push(`${k}=${v}`);
  }
  const text = next.join('\n').replace(/\n+$/, '') + '\n';
  fs.writeFileSync(ownFile, text, { mode: 0o600 });
  try {
    fs.chmodSync(ownFile, 0o600);
  } catch {}
}

const maskSid = (sid) => (sid ? `${sid.slice(0, 4)}…${sid.slice(-4)}` : '');

/** What the settings page is allowed to see. No secret ever leaves here. */
export function publicSettings() {
  const t = config.twilio;
  const connected = Boolean(t.accountSid && t.authToken && t.phoneNumber);
  const provider = config.llm.provider;
  return {
    userName: config.userName,
    llm: { provider, model: config.llm[provider]?.model || '' },
    twilio: {
      connected,
      accountSid: maskSid(t.accountSid),
      accountSidSet: Boolean(t.accountSid),
      authTokenSet: Boolean(t.authToken),
      phoneNumber: t.phoneNumber,
      phonePretty: t.phoneNumber ? prettyPhone(t.phoneNumber) : '',
    },
    publicBaseUrl: config.publicBaseUrl,
    callLanguage: config.tts.language,
    callLanguageName: languageName(config.tts.language),
    languages: CALL_LANGUAGES.map((l) => ({ code: l.code, name: l.name })),
    demo: {
      hotlineNumber: config.demo.hotlineNumber,
      hotlinePretty: config.demo.hotlineNumber ? prettyPhone(config.demo.hotlineNumber) : '',
      company: config.demo.company,
    },
  };
}

/** Validate and save. Empty secret fields mean "keep what is saved". */
export function saveSettings(input = {}) {
  const updates = {};
  const errors = [];

  if (input.userName !== undefined) {
    const name = String(input.userName).trim().slice(0, 60);
    if (!name) errors.push('Add your name — the assistant says who it is calling for.');
    else updates.USER_NAME = name;
  }

  if (input.twilioPhoneNumber !== undefined) {
    const raw = String(input.twilioPhoneNumber).trim();
    const phone = raw ? normalizePhone(raw) : '';
    if (!phone || !/^\+\d{8,15}$/.test(phone)) errors.push('The “calls from” number should look like +1 332 237 2143.');
    else updates.TWILIO_PHONE_NUMBER = phone;
  }

  if (input.twilioAccountSid !== undefined) {
    const sid = String(input.twilioAccountSid).trim();
    if (sid && !/^AC[0-9a-fA-F]{32}$/.test(sid)) errors.push('The Account SID should start with AC and be 34 characters long.');
    else if (sid) updates.TWILIO_ACCOUNT_SID = sid;
  }

  if (input.twilioAuthToken !== undefined) {
    const token = String(input.twilioAuthToken).trim();
    if (token && token.length < 20) errors.push('That auth token looks too short — copy it again from the Twilio console.');
    else if (token) updates.TWILIO_AUTH_TOKEN = token;
  }

  if (input.publicBaseUrl !== undefined) {
    const url = String(input.publicBaseUrl).trim().replace(/\/+$/, '');
    if (url && !/^https:\/\/[^\s]+$/.test(url)) errors.push('The public address should start with https:// (it is the tunnel to this computer).');
    else updates.PUBLIC_BASE_URL = url;
  }

  if (input.demoHotlineNumber !== undefined) {
    const raw = String(input.demoHotlineNumber).trim();
    const phone = raw ? normalizePhone(raw) : '';
    if (raw && !/^\+\d{8,15}$/.test(phone)) errors.push('The demo hotline number should look like +1 332 237 2143.');
    else updates.DEMO_HOTLINE_NUMBER = phone;
  }

  if (input.demoCompany !== undefined) {
    const company = String(input.demoCompany).trim().slice(0, 60);
    updates.DEMO_COMPANY = company;
  }

  if (input.callLanguage !== undefined) {
    const lang = findLanguage(String(input.callLanguage).trim());
    if (!lang) errors.push('Call language should be one of: ' + CALL_LANGUAGES.map((l) => l.code).join(', ') + '.');
    else updates.CALL_LANGUAGE = lang.code;
  }

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }

  writeOwnValues(updates);

  // Apply right away, no restart needed.
  if (updates.USER_NAME !== undefined) config.userName = updates.USER_NAME;
  if (updates.TWILIO_PHONE_NUMBER !== undefined) config.twilio.phoneNumber = updates.TWILIO_PHONE_NUMBER;
  if (updates.TWILIO_ACCOUNT_SID !== undefined) config.twilio.accountSid = updates.TWILIO_ACCOUNT_SID;
  if (updates.TWILIO_AUTH_TOKEN !== undefined) config.twilio.authToken = updates.TWILIO_AUTH_TOKEN;
  if (updates.PUBLIC_BASE_URL !== undefined) config.publicBaseUrl = updates.PUBLIC_BASE_URL;
  if (updates.DEMO_HOTLINE_NUMBER !== undefined) config.demo.hotlineNumber = updates.DEMO_HOTLINE_NUMBER || config.twilio.phoneNumber;
  if (updates.DEMO_COMPANY !== undefined) config.demo.company = updates.DEMO_COMPANY || 'Northstar Internet';
  if (updates.CALL_LANGUAGE !== undefined) config.tts.language = updates.CALL_LANGUAGE;

  return publicSettings();
}

/** Ask Twilio whether the saved credentials work. Returns a friendly result. */
export async function testTwilio() {
  const { accountSid, authToken } = config.twilio;
  if (!accountSid || !authToken) return { ok: false, error: 'Add your Twilio Account SID and auth token first.' };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}.json`, {
      headers: { authorization: 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64') },
      signal: AbortSignal.timeout(12000),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: payload?.message || `Twilio answered ${res.status}` };
    return { ok: true, accountName: payload.friendly_name || '', status: payload.status || '' };
  } catch (err) {
    return { ok: false, error: err.name === 'TimeoutError' ? 'Twilio did not answer in time.' : err.message };
  }
}
