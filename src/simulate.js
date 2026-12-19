import { createCall, updateCall, addTimeline, addTranscript, getCall } from './store.js';
import { CallerSession } from './agent.js';
import { streamChat } from './llm.js';
import { repSystemPrompt } from './demo.js';
import { buildReport } from './report.js';
import { learnFromCall } from './profile.js';
import { announceCallEnd } from './announce.js';
import { config, logUsage } from './config.js';

/**
 * A simulated call that never touches the phone network: the same caller
 * session and the same model-driven "Dana" rep, talking through a scripted
 * menu → short hold → rep. Used to test the whole loop for free and to let
 * the web page show a call when Twilio isn't configured.
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runSimulation({ brief, holdSeconds = 5, chatId = null }) {
  const rec = createCall({ brief, to: brief.to || 'simulated', from: 'simulated', simulate: true, chatId });
  updateCall(rec.id, { status: 'in_progress', statusDetail: 'Connected (simulated line)', answeredAt: new Date().toISOString() });
  addTimeline(rec.id, 'status', 'Simulated call — no phone line, no cost');

  const rep = { system: repSystemPrompt({ queue: 'tech', company: config.demo.company }), messages: [] };
  let finished = false;
  let repActive = false; // Dana only starts answering once she has greeted
  let digitsSeen = '';

  const session = new CallerSession({
    rec,
    send: (payload) => onAgentPayload(payload),
    hangup: () => finish('The assistant ended the call.'),
    log: () => {},
  });

  function onAgentPayload(p) {
    if (p.type === 'sendDigits') {
      digitsSeen += p.digits;
      // The "IVR" heard a key: go to hold, then the rep.
      setTimeout(async () => {
        if (finished) return;
        await session.otherSaid('Thank you. Please hold while we connect you to the next available technical support specialist. Your estimated wait time is about one minute.');
        setTimeout(async () => {
          if (finished) return;
          await session.otherSaid('Your call is important to us. Please continue to hold.');
        }, Math.max(1500, holdSeconds * 400));
        setTimeout(async () => {
          if (finished) return;
          repActive = true;
          await session.otherSaid('Thank you for holding. This is Dana from Northstar Internet customer care. How can I help you today?');
        }, Math.max(2500, holdSeconds * 1000));
      }, 500);
    }
  }

  async function finish(reason) {
    if (finished) return;
    finished = true;
    session.end();
    updateCall(rec.id, {
      status: 'ended',
      statusDetail: reason,
      endedAt: new Date().toISOString(),
      durationSec: Math.max(1, Math.round((Date.now() - new Date(rec.createdAt).getTime()) / 1000)),
    });
    addTimeline(rec.id, 'status', reason);
    await makeReport(rec.id);
    announceCallEnd(rec.id);
  }

  // The rep answers each completed caller turn (unless the caller hung up).
  async function repLoop() {
    let seen = 0;
    let lastLen = 0;
    let quietSince = Date.now();
    let nudges = 0;
    while (!finished) {
      await sleep(250);
      if (finished || !repActive) continue;
      if (rec.transcript.length !== lastLen) {
        lastLen = rec.transcript.length;
        quietSince = Date.now();
      }
      const agentLines = rec.transcript.filter((m) => m.role === 'agent');
      // The caller stayed silent after Dana spoke (e.g. Dana said "one moment"
      // and the caller politely waited): after a few quiet seconds Dana goes on,
      // as a real rep would.
      const lastIsRep = rec.transcript.length && rec.transcript[rec.transcript.length - 1].role !== 'agent';
      const stalled = lastIsRep && agentLines.length <= seen && !session.busy && Date.now() - quietSince > 3500 && nudges < 4;
      if (agentLines.length <= seen && !stalled) continue;
      // Wait for the caller to be quiet (turn finished, not mid-speech)
      await sleep(400);
      if (finished || session.busy) continue;
      if (stalled) nudges++;
      seen = agentLines.length;
      rep.messages = rec.transcript.slice(-20).map((m) => ({
        role: m.role === 'agent' ? 'user' : 'assistant',
        content: m.text,
      }));
      if (stalled) rep.messages.push({ role: 'user', content: '(The caller is waiting quietly on the line. Continue: finish what you were doing and say the next thing.)' });
      let reply;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await streamChat({ system: rep.system, messages: rep.messages, maxTokens: 400, temperature: 0.6 });
          reply = res.text.trim();
          logUsage({ stage: 'sim-rep', callId: rec.id, provider: res.provider, ...res.usage, ...res.timing });
          break;
        } catch (err) {
          console.error(`[sim-rep] attempt ${attempt} failed:`, err.message.slice(0, 120));
          reply = 'Sorry, could you say that again?';
        }
      }
      if (finished) break;
      if (/goodbye|have a (good|nice) day|take care/i.test(reply)) {
        await session.otherSaid(reply);
        setTimeout(() => finish('The other side said goodbye.'), 1500);
        break;
      }
      await session.otherSaid(reply);
    }
  }

  // The hotline answers with its menu.
  setTimeout(() => {
    if (finished) return;
    session.otherSaid('Thank you for calling Northstar Internet customer care. For billing and payments, press 1. For technical support, press 2. To hear this menu again, press 9.');
  }, 700);
  repLoop();

  // Hard stop so a stuck simulation never hangs the page.
  const maxMs = Math.max(150000, holdSeconds * 1000 + 150000);
  const guard = setTimeout(() => finish('Simulation timed out.'), maxMs);
  guard.unref?.();

  return { callId: rec.id };
}

/** Generate the post-call report for a finished call and store it. */
export async function makeReport(callId) {
  const rec = getCall(callId);
  if (!rec) return null;
  if (rec.report) return rec.report;
  updateCall(callId, { reportStatus: 'working' });
  try {
    const report = await buildReport({
      brief: rec.brief,
      transcript: rec.transcript,
      flags: rec.flags,
      meta: { id: rec.id, durationSec: rec.durationSec },
    });
    updateCall(callId, { report, reportStatus: 'ready' });
    // Remember what this call taught us (facts about the person + follow-ups) before announcing the end.
    await learnFromCall(getCall(callId)).catch(() => {});
    return report;
  } catch (err) {
    console.warn(`[report ${callId}] failed:`, err.message);
    updateCall(callId, { reportStatus: 'failed', error: `Report failed: ${err.message}` });
    return null;
  }
}
