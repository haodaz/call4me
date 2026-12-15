// Run a full simulated call from the command line (no Twilio, no cost):
// brief -> simulated Northstar Internet menu/hold/rep -> transcript -> report.
//
//   node scripts/simulate-call.mjs "my internet has been down since Monday…"
import { draftBrief } from '../src/brief.js';
import { runSimulation } from '../src/simulate.js';
import { getCall } from '../src/store.js';

const request =
  process.argv.slice(2).join(' ') ||
  'My internet has been down since Monday. Call Northstar Internet at +1 332 237 2143, get a repair appointment and a credit for the days it was out. My account number is 4471-2290 and my name is Elodie. Don\'t give my date of birth.';

console.log('--- drafting brief ---');
const brief = await draftBrief({ request });
console.log(JSON.stringify(brief, null, 2));

console.log('\n--- simulated call ---');
const { callId } = await runSimulation({ brief, holdSeconds: 4 });

let printed = 0;
const done = new Promise((resolve) => {
  const iv = setInterval(() => {
    const rec = getCall(callId);
    for (; printed < rec.transcript.length; printed++) {
      const m = rec.transcript[printed];
      console.log(`${m.role === 'agent' ? 'AI   ' : 'OTHER'} | ${m.text}`);
    }
    for (const t of rec.timeline) {
      if (t.type === 'dtmf' && !t._shown) {
        t._shown = true;
        console.log(`PHONE| [${t.text}]`);
      }
    }
    if (['ended', 'failed'].includes(rec.status) && rec.reportStatus !== 'working' && rec.reportStatus !== 'none') {
      clearInterval(iv);
      resolve(rec);
    }
  }, 300);
});
const rec = await done;

console.log('\n--- flags ---');
console.log(rec.flags.length ? rec.flags.join('\n') : '(none)');
console.log('\n--- report ---');
console.log(JSON.stringify(rec.report, null, 2));
console.log(`\n(${rec.durationSec}s, ${rec.transcript.length} transcript lines)`);
