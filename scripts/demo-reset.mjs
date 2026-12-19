// Clean slate for the demo: clears calls, chats, reports and to-dos; keeps the
// hand-written About-you facts. Backs up to data/backup-<time>.json first.
//   npm run demo:reset
import { config } from '../src/config.js';

const base = `http://localhost:${config.port}`;
try {
  const res = await fetch(`${base}/api/demo/reset`, { method: 'POST' });
  if (res.ok) {
    const d = await res.json();
    console.log(`Demo reset ✓ — backup: ${d.backupFile} · cleared ${d.clearedChats} chat(s), ${d.clearedCalls} call(s) · kept ${d.facts} facts`);
    process.exit(0);
  }
} catch {}

const { resetDemoState } = await import('../src/demo-reset.js');
const d = resetDemoState();
console.log(`Demo reset ✓ (server not running) — backup: ${d.backupFile} · cleared ${d.clearedChats} chat(s), ${d.clearedCalls} call(s) · kept ${d.facts} facts`);
