// Quick check that the brain answers and keys are loaded. Prints no secrets.
import { config, logUsage } from '../src/config.js';
import { streamChat } from '../src/llm.js';

const which = config.llm.provider;
const model = config.llm[which]?.model;
console.log(`provider=${which} model=${model}`);
if (!config.llm[which]?.apiKey) {
  console.error(`No API key for ${which}. Check .env.local / .env.call4me.local`);
  process.exit(1);
}
if (!config.twilio.accountSid) console.log('Twilio: not configured yet');

try {
  const res = await streamChat({
    system: 'You are a phone assistant. Reply in one short spoken sentence.',
    messages: [{ role: 'user', content: 'Say hello and confirm you are ready.' }],
    maxTokens: 60,
  });
  console.log(`reply (${res.timing.firstTokenMs} ms first token, ${res.timing.totalMs} ms total): ${res.text.trim()}`);
  console.log(`tokens in=${res.usage.inputTokens} out=${res.usage.outputTokens}`);
  logUsage({ stage: 'smoke', provider: res.provider, ...res.usage, ...res.timing });
} catch (err) {
  console.error('FAILED:', err.message);
  process.exit(1);
}
