import fs from 'node:fs';
import path from 'node:path';
import { rootDir } from './config.js';

/**
 * Clean slate for the demo: clears calls, chats, reports and "Things to take
 * care of", keeps the hand-written About-you facts (name, account, address,
 * customer care number, rules). Backs everything up to data/backup-<time>.json first.
 */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
function readDirJson(dir) {
  const out = [];
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
      } catch {}
    }
  } catch {}
  return out;
}

export function resetDemoState() {
  const logs = path.join(rootDir, 'logs');
  const chatsDir = path.join(logs, 'chats');
  const callsDir = path.join(logs, 'calls');
  const profileFile = path.join(logs, 'profile.json');

  const snapshot = {
    at: new Date().toISOString(),
    profile: readJson(profileFile),
    chats: readDirJson(chatsDir),
    calls: readDirJson(callsDir),
  };
  const dataDir = path.join(rootDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(dataDir, `backup-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(snapshot, null, 2), { mode: 0o600 });

  for (const dir of [chatsDir, callsDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.json')) fs.rmSync(path.join(dir, f), { force: true });
    }
  }

  const profile = snapshot.profile || { version: 1, facts: [], followups: [] };
  profile.facts = (profile.facts || []).filter((f) => f.source === 'manual');
  profile.followups = [];
  profile.updatedAt = new Date().toISOString();
  fs.writeFileSync(profileFile, JSON.stringify(profile, null, 2), { mode: 0o600 });

  return {
    backupFile: path.relative(rootDir, backupFile),
    clearedChats: snapshot.chats.length,
    clearedCalls: snapshot.calls.length,
    facts: profile.facts.length,
  };
}
