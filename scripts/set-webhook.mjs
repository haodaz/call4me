// Points the Twilio number's inbound Voice URL at Call 4 Me's simulated
// hotline (/demo/voice), so the number acts as "Northstar Internet customer
// care" during the demo. Nothing changes unless you pass --apply.
//
//   node scripts/set-webhook.mjs           # show the number's current Voice URL
//   node scripts/set-webhook.mjs --apply   # point it at PUBLIC_BASE_URL/demo/voice
import { config } from '../src/config.js';
import { findIncomingNumber, setVoiceUrl } from '../src/twilio.js';

const apply = process.argv.includes('--apply');
const number = config.demo.hotlineNumber;
if (!number) {
  console.error('No TWILIO_PHONE_NUMBER / DEMO_HOTLINE_NUMBER configured.');
  process.exit(1);
}
const rec = await findIncomingNumber(number);
if (!rec) {
  console.error(`No incoming number ${number} found on the Twilio account.`);
  process.exit(1);
}
console.log(`Number: ${rec.phone_number}  sid=${rec.sid}`);
console.log(`Current Voice URL: ${rec.voice_url || '(none)'}  [${rec.voice_method}]`);

const urlFlag = process.argv.indexOf('--url');
if (urlFlag > -1) {
  const target = process.argv[urlFlag + 1];
  if (!target) {
    console.error('Usage: node scripts/set-webhook.mjs --url https://…/twiml');
    process.exit(1);
  }
  const updated = await setVoiceUrl(rec.sid, target);
  console.log(`\nUpdated Voice URL -> ${updated.voice_url}  [${updated.voice_method}]`);
  process.exit(0);
}

if (!apply) {
  console.log('\nDry run. Add --apply to point it at the Call 4 Me hotline (or --url <url> to set a specific one).');
  process.exit(0);
}
if (!config.publicBaseUrl) {
  console.error('PUBLIC_BASE_URL is empty in .env.call4me.local — start the cloudflared tunnel and put its https URL there first.');
  process.exit(1);
}
const target = `${config.publicBaseUrl}/demo/voice`;
const updated = await setVoiceUrl(rec.sid, target);
console.log(`\nUpdated Voice URL -> ${updated.voice_url}  [${updated.voice_method}]`);
console.log(`To restore Rehearsal Line later: node scripts/set-webhook.mjs --url <old url>`);
