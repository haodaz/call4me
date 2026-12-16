import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Config comes from two files in the project root, regardless of where node
// was started:
//   .env.local          — shared keys (here: a symlink to a shared env file outside this repo)
//   .env.call4me.local  — Call 4 Me's own settings (PORT, PUBLIC_BASE_URL, …); overrides the first
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ path: path.join(root, '.env.call4me.local'), override: true, quiet: true });
if (process.env.ENV_FILE) dotenv.config({ path: process.env.ENV_FILE, override: true, quiet: true });

const env = process.env;

export const rootDir = root;

export const config = {
  port: Number(env.PORT || 3300),
  publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
  userName: env.USER_NAME || 'the caller',
  llm: {
    provider: (env.LLM_PROVIDER || 'fireworks').toLowerCase(),
    fireworks: {
      apiKey: env.FIREWORKS_API_KEY || '',
      model: env.FIREWORKS_MODEL || 'accounts/fireworks/routers/nexus',
      baseUrl: (env.FIREWORKS_BASE_URL || 'https://api.fireworks.ai/inference/v1').replace(/\/+$/, ''),
    },
    anthropic: {
      apiKey: env.ANTHROPIC_API_KEY || '',
      model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      baseUrl: 'https://api.anthropic.com/v1',
    },
    openai: {
      apiKey: env.OPENAI_API_KEY || '',
      model: env.OPENAI_MODEL || 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    },
  },
  twilio: {
    accountSid: env.TWILIO_ACCOUNT_SID || '',
    authToken: env.TWILIO_AUTH_TOKEN || '',
    phoneNumber: env.TWILIO_PHONE_NUMBER || '',
  },
  // Default language a call is spoken and listened in (BCP-47, e.g. en-US, zh-CN).
  // Voices per language live in src/languages.js. A brief can override it per call.
  tts: {
    language: env.CALL_LANGUAGE || env.TTS_LANGUAGE || 'en-US',
  },
  demo: {
    hotlineNumber: env.DEMO_HOTLINE_NUMBER || env.TWILIO_PHONE_NUMBER || '',
    company: env.DEMO_COMPANY || 'Northstar Internet',
  },
  // Short "Mm-hm." sounds that cover the model's thinking time, only when the
  // other side is a person talking (never while a menu or hold music plays).
  filler: env.FILLER !== 'off',
  fillerDelayMs: Number(env.FILLER_DELAY_MS || 400),
  usageLog: path.join(root, env.USAGE_LOG || 'logs/usage.jsonl'),
  callsDir: path.join(root, env.CALLS_DIR || 'logs/calls'),
};

export function logUsage(entry) {
  try {
    fs.mkdirSync(path.dirname(config.usageLog), { recursive: true });
    fs.appendFileSync(config.usageLog, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch (err) {
    console.warn('[usage] could not write log:', err.message);
  }
}
