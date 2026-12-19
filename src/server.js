import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config, rootDir, logUsage } from './config.js';
import { draftBrief, normalizePhone, prettyPhone } from './brief.js';
import { CallerSession } from './agent.js';
import { runSimulation, makeReport } from './simulate.js';
import { streamChat } from './llm.js';
import { createCall as twilioCreateCall, hangupCall } from './twilio.js';
import { voiceTwiml, menuTwiml, repTwiml, repSystemPrompt, escapeXml } from './demo.js';
import { createCall, getCall, listCalls, updateCall, addTimeline, subscribe } from './store.js';
import { publicSettings, saveSettings, testTwilio } from './settings.js';
import { createChat, getChat, listChats, deleteChat, persist } from './chat-store.js';
import { runAgentTurn, runCardAction, pushUserMessage } from './workbench.js';
import { readProfile, removeFact, removeFollowup, setFollowupStatus, addFacts, addFollowups } from './profile.js';
import { announceCallEnd } from './announce.js';
import { relayAttrs } from './languages.js';

const app = express();
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    if (req.path === '/healthz' || req.path === '/api/calls' || req.path.startsWith('/api/calls/')) return;
    console.log(`[http] ${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - started} ms)`);
  });
  next();
});
app.use(express.urlencoded({ extended: false }));
app.use(express.json({ limit: '200kb' }));

const webDir = path.join(rootDir, 'web');
app.use(express.static(webDir, { index: 'index.html' }));

function baseUrl(req) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host');
  return `${proto}://${host}`;
}

// ------------------------------------------------------------------ API ----

app.get('/healthz', (_req, res) =>
  res.json({
    ok: true,
    provider: config.llm.provider,
    model: config.llm[config.llm.provider]?.model,
    twilioConfigured: Boolean(config.twilio.accountSid && config.twilio.authToken && config.twilio.phoneNumber),
    publicBaseUrl: config.publicBaseUrl || null,
    demoHotline: config.demo.hotlineNumber ? prettyPhone(config.demo.hotlineNumber) : null,
  })
);

// Settings page: read (secrets masked) and save.
app.get('/api/settings', (_req, res) => res.json(publicSettings()));

app.post('/api/settings', (req, res) => {
  try {
    res.json(saveSettings(req.body || {}));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Demo reset: clean slate for recording (keeps the hand-written About-you facts).
app.post('/api/demo/reset', async (_req, res) => {
  try {
    const { resetDemoState } = await import('./demo-reset.js');
    const { clearCalls } = await import('./store.js');
    const { clearChats } = await import('./chat-store.js');
    const out = resetDemoState();
    clearCalls();
    clearChats();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings/test-twilio', async (_req, res) => {
  res.json(await testTwilio());
});

// What the assistant remembers about the person ("About you" page).
app.get('/api/profile', (_req, res) => {
  const profile = readProfile();
  res.json({ profile, openFollowups: profile.followups.filter((f) => f.status === 'open') });
});

app.delete('/api/profile/facts/:id', (req, res) => {
  removeFact(req.params.id);
  res.json({ profile: readProfile() });
});

app.delete('/api/profile/followups/:id', (req, res) => {
  removeFollowup(req.params.id);
  res.json({ profile: readProfile() });
});

app.post('/api/profile/followups/:id/status', (req, res) => {
  setFollowupStatus([req.params.id], req.body?.status === 'dismissed' ? 'dismissed' : 'done');
  res.json({ profile: readProfile() });
});

// The person adds something to remember themselves (from the About you page).
app.post('/api/profile', (req, res) => {
  const { type, kind, text } = req.body || {};
  const t = String(text || '').trim();
  if (!t) return res.status(400).json({ error: 'Write something to remember first.' });
  if (type === 'followup') addFollowups([{ text: t }], 'manual');
  else addFacts([{ kind: ['person', 'preference', 'account', 'situation', 'rule'].includes(kind) ? kind : 'person', text: t }], 'manual');
  res.json({ profile: readProfile() });
});

// ------------------------------------------------ workbench conversations ----

function startSSE(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  return (event, data) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };
}

function chatCtx(req, chat, emit) {
  return { chat, emit, baseUrl: baseUrl(req), finishCall };
}

app.get('/api/chats', (_req, res) => res.json({ chats: listChats() }));

app.post('/api/chats', (_req, res) => {
  const chat = createChat();
  res.json({ id: chat.id, chat });
});

app.get('/api/chats/:id', (req, res) => {
  const chat = getChat(req.params.id);
  if (!chat) return res.status(404).json({ error: 'No such conversation' });
  res.json(chat);
});

app.delete('/api/chats/:id', (req, res) => {
  deleteChat(req.params.id);
  res.json({ ok: true });
});

// Edit the pending brief from the confirmation card.
app.patch('/api/chats/:id/brief', (req, res) => {
  const chat = getChat(req.params.id);
  if (!chat) return res.status(404).json({ error: 'No such conversation' });
  const card = [...chat.messages].reverse().flatMap((m) => m.cards || []).find((c) => c.kind === 'brief');
  const b = { ...(chat.pendingBrief || {}), ...(req.body?.brief || {}) };
  chat.pendingBrief = b;
  if (card) card.brief = b;
  persist(chat);
  res.json(chat);
});

// Send a message to the agent; streams text deltas, tool calls and cards over SSE.
app.post('/api/chats/:id/messages', async (req, res) => {
  const chat = getChat(req.params.id);
  if (!chat) return res.status(404).json({ error: 'No such conversation' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  const emit = startSSE(res);
  try {
    const userMsg = pushUserMessage(chat, text);
    emit('user', { message: userMsg });
    await runAgentTurn(chat, chatCtx(req, chat, emit));
    emit('done', { chat });
  } catch (err) {
    console.error('[chat] turn failed:', err.message);
    emit('error', { error: err.message });
    emit('done', { chat });
  }
  res.end();
});

// The person clicked a button on the brief card: confirm / simulate / cancel.
app.post('/api/chats/:id/actions', async (req, res) => {
  const chat = getChat(req.params.id);
  if (!chat) return res.status(404).json({ error: 'No such conversation' });
  const action = String(req.body?.action || '');
  if (!['confirm', 'simulate', 'cancel'].includes(action)) return res.status(400).json({ error: 'Unknown action' });
  const emit = startSSE(res);
  try {
    await runCardAction(chat, action, chatCtx(req, chat, emit));
    emit('done', { chat });
  } catch (err) {
    console.error('[chat action] failed:', err.message);
    emit('error', { error: err.message });
    emit('done', { chat });
  }
  res.end();
});

// Step 1: plain-language request -> call brief (nothing is dialed yet).
app.post('/api/brief', async (req, res) => {
  try {
    const { request, to, name } = req.body || {};
    if (!request || !String(request).trim()) return res.status(400).json({ error: 'Describe the call you need made.' });
    const brief = await draftBrief({ request: String(request), to: normalizePhone(to || ''), name });
    res.json({ brief });
  } catch (err) {
    console.error('[brief]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Step 2: the person confirmed the brief -> place the call.
app.post('/api/calls', async (req, res) => {
  try {
    const { brief, simulate } = req.body || {};
    if (!brief || !brief.goal) return res.status(400).json({ error: 'Missing call brief.' });
    const to = normalizePhone(brief.to);
    if (!simulate && !to) return res.status(400).json({ error: 'Add a phone number to call (with country code, e.g. +13322372143).' });

    if (simulate) {
      const { callId } = await runSimulation({ brief: { ...brief, to: to || '' } });
      return res.json({ id: callId, simulate: true });
    }

    const base = baseUrl(req);
    if (!/^https:\/\//.test(base)) {
      return res.status(400).json({ error: 'PUBLIC_BASE_URL must be a public https address (e.g. your cloudflared tunnel) before real calls can be placed.' });
    }

    const rec = createCall({ brief: { ...brief, to }, to, from: config.twilio.phoneNumber });
    updateCall(rec.id, { status: 'dialing', statusDetail: 'Dialing…' });
    addTimeline(rec.id, 'status', `Dialing ${prettyPhone(to)}`);

    try {
      const call = await twilioCreateCall({
        to,
        from: config.twilio.phoneNumber,
        url: `${base}/twiml?callId=${encodeURIComponent(rec.id)}`,
        statusCallback: `${base}/status?callId=${encodeURIComponent(rec.id)}`,
      });
      updateCall(rec.id, { twilioSid: call.sid });
      console.log(`[call ${rec.id}] placed via Twilio — sid=${call.sid} to=${prettyPhone(to)}`);
      res.json({ id: rec.id });
    } catch (err) {
      console.error(`[call ${rec.id}] Twilio error:`, err.message);
      updateCall(rec.id, { status: 'failed', statusDetail: 'Could not place the call', error: err.message });
      addTimeline(rec.id, 'status', `Call failed: ${err.message}`);
      res.status(502).json({ error: err.message, id: rec.id });
    }
  } catch (err) {
    console.error('[calls]', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calls', (_req, res) => res.json({ calls: listCalls() }));

// Little numbers for Milo's card and the home desk.
app.get('/api/stats', (_req, res) => {
  const calls = listCalls().filter((c) => c.status === 'ended' || c.outcome);
  const p = readProfile();
  res.json({
    calls: calls.length,
    holdSec: calls.reduce((a, c) => a + (c.holdSec || 0), 0),
    wonBack: calls.reduce((a, c) => a + (c.wonBack || 0), 0),
    waiting: (p.followups || []).filter((f) => f.status === 'open').length,
  });
});

app.get('/api/calls/:id', (req, res) => {
  const rec = getCall(req.params.id);
  if (!rec) return res.status(404).json({ error: 'No such call' });
  res.json(rec);
});

// Live updates for the call page (Server-Sent Events).
app.get('/api/calls/:id/events', (req, res) => {
  const rec = getCall(req.params.id);
  if (!rec) return res.status(404).end();
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${data}\n\n`);
  send('update', JSON.stringify(rec));
  const off = subscribe(rec.id, ({ event, data }) => send(event, data));
  const ping = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => {
    clearInterval(ping);
    off();
  });
});

// The person pressed "End call".
app.post('/api/calls/:id/hangup', async (req, res) => {
  const rec = getCall(req.params.id);
  if (!rec) return res.status(404).json({ error: 'No such call' });
  try {
    if (rec.twilioSid) await hangupCall(rec.twilioSid).catch((e) => console.warn('[hangup]', e.message));
    await finishCall(rec.id, 'You ended the call.');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Twilio status callback (call lifecycle).
app.post('/status', (req, res) => {
  res.sendStatus(204);
  const callId = req.query.callId;
  const rec = getCall(callId);
  if (!rec) return;
  const st = req.body?.CallStatus;
  console.log(`[call ${callId}] twilio status=${st}`);
  if (st === 'initiated') updateCall(callId, { status: 'dialing', statusDetail: 'Dialing…' });
  else if (st === 'ringing') updateCall(callId, { status: 'ringing', statusDetail: 'Ringing…' });
  else if (st === 'answered' || st === 'in-progress') {
    if (rec.status !== 'in_progress' && rec.status !== 'ended') {
      updateCall(callId, { status: 'in_progress', answeredAt: rec.answeredAt || new Date().toISOString(), statusDetail: 'On the line' });
    }
  } else if (st === 'completed' || st === 'busy' || st === 'no-answer' || st === 'failed' || st === 'canceled') {
    const reason =
      st === 'busy' ? 'The line was busy.' :
      st === 'no-answer' ? 'Nobody answered.' :
      st === 'failed' ? 'The call failed.' :
      st === 'canceled' ? 'The call was canceled.' :
      'The other side hung up.';
    finishCall(callId, reason);
  }
});

// ------------------------------------------------------------- TwiML ----

// Outbound call answered -> connect the callee to our AI caller.
app.all('/twiml', (req, res) => {
  const callId = req.query.callId;
  const rec = getCall(callId);
  if (!rec) {
    res.type('text/xml').send('<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, something went wrong. Goodbye.</Say><Hangup/></Response>');
    return;
  }
  const wsUrl = baseUrl(req).replace(/^http/, 'ws') + '/ws';
  // No welcomeGreeting on purpose: the assistant listens first (menu, "hello?")
  // and answers what it hears, like a polite caller would.
  // Language of this call: the brief's language (e.g. zh-CN), else the default setting.
  const lang = relayAttrs(rec.brief?.language || config.tts.language);
  const voiceAttrs = [
    lang.ttsLanguage ? `ttsLanguage="${escapeXml(lang.ttsLanguage)}"` : '',
    lang.ttsProvider ? `ttsProvider="${escapeXml(lang.ttsProvider)}"` : '',
    lang.voice ? `voice="${escapeXml(lang.voice)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${escapeXml(wsUrl)}"
      language="${escapeXml(lang.language)}"
      ${voiceAttrs}
      interruptible="any"
      dtmfDetection="true">
      <Parameter name="callId" value="${escapeXml(callId)}" />
    </ConversationRelay>
  </Connect>
  <Hangup/>
</Response>`;
  console.log(`[call ${callId}] twiml language=${lang.language}${lang.voice ? ` voice=${lang.voice} (${lang.ttsProvider})` : ' (default voice)'}`);
  res.type('text/xml').send(xml);
});

// --- Simulated institution hotline (Northstar Internet) ---
app.all('/demo/voice', (req, res) => {
  const attempt = Number(req.query.attempt || 0);
  res.type('text/xml').send(voiceTwiml(baseUrl(req), config.demo.company, attempt));
});

app.all('/demo/menu', (req, res) => {
  const attempt = Number(req.query.attempt || 0);
  const src = req.method === 'POST' ? req.body || {} : req.query;
  res.type('text/xml').send(
    menuTwiml(baseUrl(req), {
      digit: src.Digits,
      speech: src.SpeechResult,
      attempt,
      company: config.demo.company,
    })
  );
});

app.all('/demo/rep', (req, res) => {
  const queue = req.query.queue || req.body?.queue || 'tech';
  res.type('text/xml').send(repTwiml(baseUrl(req), { queue, company: config.demo.company }));
});

// Hold music for the demo hotline (generated by scripts/make-hold-music.mjs).
app.get('/demo/hold.wav', (_req, res) => res.type('audio/wav').sendFile(path.join(webDir, 'hold.wav')));

// --------------------------------------------------------- WebSockets ----

const server = http.createServer(app);

// Two WebSocket endpoints share this HTTP server (/ws = our AI caller on the
// outbound call, /demo-ws = the simulated rep). They must NOT each attach their
// own `upgrade` listener with a `path` option: ws answers a mismatched path with
// an HTTP 400 on the same socket, which corrupts the connection the other
// server just upgraded. So both run with `noServer` and we route the upgrade.
const wss = new WebSocketServer({ noServer: true });
wss.on('connection', (ws) => {
  console.log('[ws] connection opened');
  let session = null;
  let callId = null;
  let firstSilenceTimer = null;
  let tick = null;
  let noteCount = 0;
  let lastNoteAt = 0;

  const send = (payload) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  };

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type === 'setup') {
      callId = msg.customParameters?.callId;
      const rec = getCall(callId);
      if (!rec) {
        console.error('[ws] setup for unknown call', callId);
        send({ type: 'end' });
        return;
      }
      console.log(`[call ${callId}] connected — ${rec.brief?.purpose}`);
      if (rec.status !== 'ended') {
        updateCall(callId, { status: 'in_progress', answeredAt: rec.answeredAt || new Date().toISOString(), statusDetail: 'On the line' });
      }
      session = new CallerSession({ rec, send, hangup: () => endFromAssistant(callId), log: console.log });

      // Nobody spoke after connecting: give the model a nudge (it may [WAIT]).
      firstSilenceTimer = setTimeout(() => {
        if (!session || session.ended || session.busy) return;
        const r = getCall(callId);
        if (r && r.transcript.length === 0) {
          lastNoteAt = Date.now();
          session.note('The line just connected and nobody has spoken yet. If the other side is waiting for you to speak first, give your opening now: say you are an AI assistant calling on behalf of ' + (r.brief?.userName || config.userName) + ', and why you are calling. If you hear a menu or a recording, respond to that instead. If you hear only silence, say a brief hello.');
        }
      }, 12000);

      // Watchdog: keep the page's status honest (on hold / waiting) and let the
      // model decide whether a long silence deserves a check-in.
      tick = setInterval(() => {
        const r = getCall(callId);
        if (!r || r.status !== 'in_progress' || !session || session.ended) return;
        const now = Date.now();
        const lastOther = Date.parse(r.lastOtherAt || r.answeredAt || r.createdAt);
        const lastAgent = r.lastAgentAt ? Date.parse(r.lastAgentAt) : 0;
        const silence = now - Math.max(lastOther, lastAgent);
        const waiting = !session.busy && now - lastOther > 9000 && silence > 9000;
        const label = waiting ? 'Waiting on the line…' : 'On the line';
        if (r.statusDetail !== label) updateCall(callId, { statusDetail: label });
        if (!session.busy && silence > 18000 && now - lastNoteAt > 22000 && noteCount < 10) {
          lastNoteAt = now;
          noteCount++;
          session.note(`It has been about ${Math.round(silence / 1000)} seconds since the other side last spoke. If you are on hold or waiting, reply [WAIT]. If you expected an answer and the line has gone very quiet, you may ask whether they are still there.`);
        }
      }, 3000);
      return;
    }

    if (!session) return;

    switch (msg.type) {
      case 'prompt': {
        if (msg.last === false) break; // partial transcript; wait for the final one
        const said = (msg.voicePrompt || '').trim();
        if (!said) break;
        await session.otherSaid(said);
        break;
      }
      case 'interrupt': {
        session.interrupt();
        break;
      }
      case 'dtmf':
        console.log(`[call ${callId}] dtmf from other side: ${msg.digit}`);
        break;
      case 'error':
        console.error(`[call ${callId}] twilio error`, msg);
        break;
    }
  });

  ws.on('close', (code) => {
    console.log(`[ws] closed (${code}) callId=${callId}`);
    clearTimeout(firstSilenceTimer);
    clearInterval(tick);
    if (session) session.end();
    if (callId) {
      const r = getCall(callId);
      if (r && r.status !== 'ended' && r.status !== 'failed') finishCall(callId, 'The other side hung up.');
      else if (r && r.status === 'failed') finishCall(callId, r.statusDetail || 'The call did not connect.');
    }
  });
});

async function endFromAssistant(callId) {
  const rec = getCall(callId);
  if (!rec) return;
  if (rec.twilioSid) await hangupCall(rec.twilioSid).catch((e) => console.warn('[hangup]', e.message));
  await finishCall(callId, 'The assistant ended the call.');
}

// 2) The simulated institution's support rep ("Dana") on the demo hotline.
const demoWss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/ws') wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  else if (pathname === '/demo-ws') demoWss.handleUpgrade(req, socket, head, (ws) => demoWss.emit('connection', ws, req));
  else socket.destroy();
});
demoWss.on('connection', (ws) => {
  let system = repSystemPrompt({ queue: 'tech', company: config.demo.company });
  let messages = [];
  let abort = null;
  let busy = false;
  const send = (payload) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  };

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type === 'setup') {
      const queue = msg.customParameters?.queue || 'tech';
      system = repSystemPrompt({ queue, company: config.demo.company });
      console.log(`[demo-rep] call ${msg.callSid} — queue=${queue}`);
      return;
    }
    if (msg.type === 'interrupt') {
      if (abort) abort.abort();
      return;
    }
    if (msg.type === 'prompt') {
      if (msg.last === false) return;
      const said = (msg.voicePrompt || '').trim();
      if (!said) return;
      messages.push({ role: 'user', content: said });
      if (messages.length > 20) messages = messages.slice(-20);
      if (busy && abort) abort.abort();
      busy = true;
      const ac = new AbortController();
      abort = ac;

      let spoke = false;
      const fillerTimer = setTimeout(() => {
        if (!spoke && !ac.signal.aborted) send({ type: 'text', token: 'Mm-hm.', last: false, interruptible: true, preemptible: true });
      }, config.fillerDelayMs);

      let text = '';
      try {
        let res;
        for (let attempt = 1; ; attempt++) {
          text = '';
          try {
            res = await streamChat({
              system,
              messages,
              signal: ac.signal,
              maxTokens: 400,
              temperature: 0.6,
              onToken: (t) => {
                if (!spoke) {
                  spoke = true;
                  clearTimeout(fillerTimer);
                }
                text += t;
                send({ type: 'text', token: t, last: false, interruptible: true });
              },
            });
            break;
          } catch (err) {
            if (err.name === 'AbortError' || attempt >= 3 || text.trim()) throw err;
          }
        }
        clearTimeout(fillerTimer);
        send({ type: 'text', token: '', last: true });
        messages.push({ role: 'assistant', content: res.text });
        logUsage({ stage: 'demo-rep', callSid: msg.callSid, provider: res.provider, ...res.usage, ...res.timing });
      } catch (err) {
        clearTimeout(fillerTimer);
        if (err.name === 'AbortError') {
          if (text.trim()) messages.push({ role: 'assistant', content: text });
          else messages.pop();
          send({ type: 'text', token: '', last: true });
        } else {
          console.error('[demo-rep] turn failed:', err.message);
          messages.pop();
          send({ type: 'text', token: 'Sorry, could you repeat that?', last: true });
        }
      } finally {
        if (abort === ac) {
          abort = null;
          busy = false;
        }
      }
    }
  });
});

// ------------------------------------------------------- call lifecycle ----

async function finishCall(callId, reason) {
  const rec = getCall(callId);
  if (!rec || rec.status === 'ended') return;
  const now = new Date();
  const answered = rec.answeredAt ? Date.parse(rec.answeredAt) : null;
  const durationSec = answered ? Math.max(0, Math.round((now.getTime() - answered) / 1000)) : 0;
  const neverConnected = !answered || rec.status === 'dialing' || rec.status === 'ringing' || rec.status === 'failed';
  updateCall(callId, {
    status: neverConnected && !answered ? 'failed' : 'ended',
    statusDetail: reason,
    endedAt: now.toISOString(),
    durationSec,
    reportStatus: 'working',
  });
  addTimeline(callId, 'status', reason);
  console.log(`[call ${callId}] finished — ${reason} (${durationSec}s)`);
  if (rec.transcript.length > 0) {
    await makeReport(callId);
    announceCallEnd(callId);
  } else {
    updateCall(callId, {
      report: {
        outcome: 'no_answer',
        headline: reason,
        summary: 'The call ended before anyone spoke.',
        referenceNumbers: [],
        nextSteps: [],
        needsYou: [],
        whoSpoke: '',
        generatedAt: new Date().toISOString(),
      },
      reportStatus: 'ready',
    });
    announceCallEnd(callId);
  }
}

server.listen(config.port, () => {
  console.log(`Call 4 Me listening on http://localhost:${config.port}`);
  console.log(`  Brain:   ${config.llm.provider} (${config.llm[config.llm.provider]?.model})`);
  console.log(`  Twilio:  ${config.twilio.accountSid ? 'configured' : 'NOT configured — simulated calls only'}`);
  console.log(`  Public:  ${config.publicBaseUrl || '(not set — real calls need PUBLIC_BASE_URL)'}`);
  console.log(`  Hotline: ${config.demo.hotlineNumber || '(none)'} — simulated ${config.demo.company} customer care`);
});
