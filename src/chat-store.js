import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, rootDir } from './config.js';

/**
 * Conversations of the workbench: one object per chat, kept in memory and
 * written to logs/chats/<id>.json so the sidebar history survives restarts.
 */

const chatsDir = path.join(rootDir, 'logs/chats');
const chats = new Map();

const newId = () => 'chat_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

export function createChat() {
  const now = new Date().toISOString();
  const chat = {
    id: newId(),
    title: 'New conversation',
    createdAt: now,
    updatedAt: now,
    messages: [], // { id, role: 'user'|'assistant', text, at, toolCalls: [], cards: [] }
    history: [], // model context (OpenAI message format)
    pendingBrief: null,
    activeCallId: null,
  };
  chats.set(chat.id, chat);
  persist(chat);
  return chat;
}

export function getChat(id) {
  if (chats.has(id)) return chats.get(id);
  const file = path.join(chatsDir, `${id}.json`);
  if (fs.existsSync(file)) {
    try {
      const chat = JSON.parse(fs.readFileSync(file, 'utf8'));
      chats.set(id, chat);
      return chat;
    } catch {
      return null;
    }
  }
  return null;
}

export function listChats() {
  const out = [];
  const seen = new Set();
  try {
    for (const f of fs.readdirSync(chatsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const chat = JSON.parse(fs.readFileSync(path.join(chatsDir, f), 'utf8'));
        if (chat?.id) {
          seen.add(chat.id);
          out.push(summary(chat));
        }
      } catch {}
    }
  } catch {}
  for (const chat of chats.values()) if (!seen.has(chat.id)) out.push(summary(chat));
  return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 60);
}

function summary(chat) {
  return { id: chat.id, title: chat.title, createdAt: chat.createdAt, updatedAt: chat.updatedAt, count: chat.messages.length };
}

export function deleteChat(id) {
  chats.delete(id);
  try {
    fs.rmSync(path.join(chatsDir, `${id}.json`), { force: true });
  } catch {}
}

export function persist(chat) {
  try {
    fs.mkdirSync(chatsDir, { recursive: true });
    chat.updatedAt = new Date().toISOString();
    fs.writeFileSync(path.join(chatsDir, `${chat.id}.json`), JSON.stringify(chat, null, 2));
  } catch (err) {
    console.warn('[chat-store] could not persist chat:', err.message);
  }
}

/** The conversation that started (or last looked at) this call, if any. */
export function findChatByCall(callId) {
  for (const chat of chats.values()) if (chat.activeCallId === callId) return chat;
  // Not in memory yet: check the files on disk.
  try {
    for (const f of fs.readdirSync(chatsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const chat = JSON.parse(fs.readFileSync(path.join(chatsDir, f), 'utf8'));
        if (chat?.activeCallId === callId) {
          chats.set(chat.id, chat);
          return chat;
        }
      } catch {}
    }
  } catch {}
  return null;
}

export function newMessageId() {
  return 'm_' + crypto.randomBytes(4).toString('hex');
}

export { config as _config };

/** Forget every chat in memory (used by the demo reset). */
export function clearChats() {
  chats.clear();
}
