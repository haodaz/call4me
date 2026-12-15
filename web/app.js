/* Call 4 Me — single-page app: compose → confirm brief → live call → report. */

const $ = (id) => document.getElementById(id);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtTime = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const prettyPhone = (v = '') => {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(v || '');
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : v || '';
};
const clock = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
};
const when = (iso) => {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

const state = { view: 'compose', brief: null, callId: null, rec: null, es: null, editing: false, timer: null, simulate: false };

// ------------------------------------------------------------------ views --

function show(view) {
  state.view = view;
  for (const v of ['compose', 'brief', 'live', 'report']) $(`view-${v}`).classList.toggle('hidden', v !== view);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------- compose --

async function loadHealth() {
  try {
    const h = await (await fetch('/healthz')).json();
    $('health').innerHTML = `
      <div><b>${esc(h.provider)}</b> · ${esc((h.model || '').split('/').pop())}</div>
      <div>Twilio ${h.twilioConfigured ? '<span class="pill">ready</span>' : '<span class="pill off">not set</span>'}
      ${h.demoHotline ? ` · demo hotline <b>${esc(h.demoHotline)}</b>` : ''}</div>`;
  } catch {
    $('health').textContent = '';
  }
}

async function loadRecent() {
  try {
    const { calls } = await (await fetch('/api/calls')).json();
    if (!calls?.length) return;
    $('recent').innerHTML = `<h3>Recent calls</h3>` + calls
      .map((c) => {
        const badge = c.outcome
          ? `<span class="badge ${esc(c.outcome)}">${outcomeLabel(c.outcome)}</span>`
          : `<span class="badge ${esc(c.status)}">${esc(c.status === 'failed' ? 'failed' : c.status === 'ended' ? 'ended' : 'in progress')}</span>`;
        return `<button class="recent-item" data-id="${esc(c.id)}">
          <div class="r-main">
            <div class="r-title">${esc(c.headline || c.purpose || c.callee || 'Call')}</div>
            <div class="r-sub">${esc(when(c.createdAt))} · ${esc(c.callee || '')} ${c.to ? '· ' + esc(prettyPhone(c.to)) : ''}</div>
          </div>${badge}</button>`;
      })
      .join('');
    for (const el of document.querySelectorAll('.recent-item')) {
      el.addEventListener('click', () => openCall(el.dataset.id));
    }
  } catch {}
}

const outcomeLabel = (o) => ({ done: 'Done', partial: 'Partly done', not_done: 'Not done', no_answer: 'No answer' }[o] || o);

$('btn-plan').addEventListener('click', plan);
$('request').addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') plan();
});
for (const chip of document.querySelectorAll('.chip')) {
  chip.addEventListener('click', () => {
    $('request').value = chip.dataset.example;
    $('request').focus();
  });
}

async function plan() {
  const request = $('request').value.trim();
  const to = $('to').value.trim();
  const err = $('compose-error');
  err.classList.add('hidden');
  if (!request) {
    err.textContent = 'Tell me a little about the call first.';
    err.classList.remove('hidden');
    return;
  }
  $('btn-plan').disabled = true;
  $('btn-plan').textContent = 'Planning…';
  try {
    const res = await fetch('/api/brief', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request, to }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not plan the call');
    state.brief = data.brief;
    state.editing = false;
    state.simulate = false;
    renderBrief();
    show('brief');
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  } finally {
    $('btn-plan').disabled = false;
    $('btn-plan').textContent = 'Plan my call →';
  }
}

// ------------------------------------------------------------------ brief --

function renderBrief() {
  const b = state.brief;
  const body = $('brief-body');
  if (state.editing) {
    body.innerHTML = `<div class="brief-card"><div class="brief-edit">
      <div class="two">
        <div><label>Who to call</label><input id="e-callee" value="${esc(b.callee)}" /></div>
        <div><label>Phone number (with country code)</label><input id="e-to" value="${esc(b.to)}" placeholder="+1 …" /></div>
      </div>
      <div><label>Why</label><input id="e-purpose" value="${esc(b.purpose)}" /></div>
      <div><label>Goal — what “done” looks like</label><textarea id="e-goal" rows="2">${esc(b.goal)}</textarea></div>
      <div><label>Must get before hanging up (one per line)</label><textarea id="e-must" rows="3">${esc((b.mustAsk || []).join('\n'))}</textarea></div>
      <div><label>May share — one per line as “Label: value”</label><textarea id="e-approved" rows="3">${esc((b.approvedInfo || []).map((x) => `${x.label}: ${x.value}`).join('\n'))}</textarea></div>
      <div><label>Never share (one per line)</label><textarea id="e-never" rows="3">${esc((b.neverShare || []).join('\n'))}</textarea></div>
      <div><label>Opening line when a person answers</label><textarea id="e-opening" rows="2">${esc(b.opening)}</textarea></div>
      <div><label>Notes for the assistant</label><textarea id="e-notes" rows="2">${esc(b.notes)}</textarea></div>
    </div></div>`;
    $('btn-edit').textContent = 'Done editing';
    return;
  }
  $('btn-edit').textContent = 'Edit details';
  const approved = (b.approvedInfo || b.approvedInfo || []).map(
    (x) => `<span class="say"><b>${esc(x.label)}</b> ${esc(x.value)}</span>`
  );
  body.innerHTML = `<div class="brief-card">
    <div class="brief-top">
      <div class="brief-avatar">AI</div>
      <div>
        <div class="brief-callee">${esc(b.callee)}</div>
        <div class="brief-num">${b.to ? esc(prettyPhone(b.to)) : '<span style="color:var(--red)">no number yet — add one</span>'}</div>
      </div>
    </div>
    <div class="brief-section"><h4>Why</h4><p>${esc(b.purpose)}</p></div>
    <div class="brief-section"><h4>Goal — what done looks like</h4><p>${esc(b.goal)}</p></div>
    ${b.mustAsk?.length ? `<div class="brief-section"><h4>It will get these before hanging up</h4><ul>${b.mustAsk.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="brief-section"><h4>It may share — only this</h4>
      <div class="say-list">${approved.length ? approved.join('') : '<span class="muted">Nothing personal — it will only say why it is calling.</span>'}</div>
    </div>
    <div class="brief-section"><h4>It will never share</h4>
      <div class="wont">${(b.neverShare || []).map((x) => `<span>${esc(x)}</span>`).join('')}</div>
    </div>
    ${b.opening ? `<div class="brief-section"><h4>When a person answers, it opens with</h4><div class="opening">“${esc(b.opening)}”</div></div>` : ''}
    ${b.notes ? `<div class="brief-section"><h4>Notes</h4><p class="muted">${esc(b.notes)}</p></div>` : ''}
  </div>`;
}

$('btn-edit').addEventListener('click', () => {
  if (state.editing) {
    const b = state.brief;
    b.callee = $('e-callee').value.trim() || b.callee;
    b.to = $('e-to').value.trim();
    b.purpose = $('e-purpose').value.trim();
    b.goal = $('e-goal').value.trim();
    b.mustAsk = $('e-must').value.split('\n').map((s) => s.trim()).filter(Boolean);
    b.approvedInfo = $('e-approved').value.split('\n').map((s) => s.trim()).filter(Boolean).map((line) => {
      const i = line.indexOf(':');
      return i > 0 ? { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() } : { label: 'Info', value: line };
    });
    b.neverShare = $('e-never').value.split('\n').map((s) => s.trim()).filter(Boolean);
    b.opening = $('e-opening').value.trim();
    b.notes = $('e-notes').value.trim();
  }
  state.editing = !state.editing;
  renderBrief();
});

$('btn-back').addEventListener('click', () => show('compose'));
$('btn-dial').addEventListener('click', () => dial(false));
$('btn-simulate').addEventListener('click', () => dial(true));

async function dial(simulate) {
  const err = $('brief-error');
  err.classList.add('hidden');
  if (!simulate && !state.brief.to) {
    err.textContent = 'Add a phone number (Edit details), or try a simulated call first.';
    err.classList.remove('hidden');
    return;
  }
  const btn = simulate ? $('btn-simulate') : $('btn-dial');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = simulate ? 'Starting…' : 'Dialing…';
  try {
    const res = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief: state.brief, simulate }),
    });
    const data = await res.json();
    if (!res.ok && !data.id) throw new Error(data.error || 'Could not place the call');
    state.simulate = simulate;
    await openCall(data.id);
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ------------------------------------------------------------- live call --

function closeStream() {
  if (state.es) state.es.close();
  state.es = null;
  clearInterval(state.timer);
  state.timer = null;
}

async function openCall(id) {
  closeStream();
  state.callId = id;
  state.rec = null;
  state.simulate = false;
  const res = await fetch(`/api/calls/${id}`);
  if (!res.ok) return;
  state.rec = await res.json();
  if (state.rec.report && state.rec.reportStatus === 'ready' && ['ended', 'failed'].includes(state.rec.status)) {
    show('report');
    renderReport();
    return;
  }
  show('live');
  renderLive();
  state.es = new EventSource(`/api/calls/${id}/events`);
  state.es.addEventListener('update', (e) => applyRec(JSON.parse(e.data)));
  state.timer = setInterval(tickTimer, 1000);
}

function applyRec(rec) {
  if (rec.id !== state.callId) return;
  state.rec = rec;
  const done = ['ended', 'failed'].includes(rec.status);
  if (state.view === 'live') {
    if (done && rec.reportStatus === 'ready' && rec.report) {
      show('report');
      renderReport();
    } else {
      renderLive();
    }
  } else if (state.view === 'report') {
    renderReport();
  }
}

function tickTimer() {
  const r = state.rec;
  if (!r) return;
  const el = $('live-timer');
  if (!el) return;
  const start = Date.parse(r.answeredAt || r.createdAt);
  const end = r.endedAt ? Date.parse(r.endedAt) : Date.now();
  el.textContent = fmtTime((end - start) / 1000);
}

function renderLive() {
  const r = state.rec;
  if (!r) return;
  const b = r.brief || {};
  const ended = ['ended', 'failed'].includes(r.status);
  const waiting = r.status === 'in_progress' && /^Waiting/i.test(r.statusDetail || '');

  let statusText = r.statusDetail || 'Dialing…';
  if (ended && r.reportStatus === 'working') statusText = 'Call ended — writing your report…';
  if (ended && r.reportStatus === 'failed') statusText = 'Call ended — report could not be written';
  $('live-status').textContent = statusText;
  $('live-to').textContent = `${b.callee || 'Calling'} · ${r.simulate ? 'simulated line' : prettyPhone(r.to)}`;
  $('live-goal').textContent = b.goal || b.purpose || '';
  $('live-dot').className = 'dot' + (ended ? ' ended' : waiting ? ' waiting' : '');
  $('btn-hangup').classList.toggle('hidden', ended);
  $('hold-banner').classList.toggle('hidden', !waiting);
  $('live-foot').textContent = r.simulate
    ? 'Simulated call — no real phone line, no cost. Same assistant, same menu, hold and rep.'
    : 'Live transcript · the assistant introduces itself as an AI calling on your behalf · call is transcribed for your report';
  tickTimer();

  // transcript + key events, in time order
  const items = [
    ...(r.transcript || []).map((t) => ({ at: t.at, kind: 'msg', role: t.role, text: t.text })),
    ...(r.timeline || []).filter((t) => t.type === 'dtmf' || t.type === 'flag').map((t) => ({ at: t.at, kind: 'event', type: t.type, text: t.text })),
  ].sort((a, b2) => (a.at < b2.at ? -1 : 1));

  const box = $('live-transcript');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML =
    items.length === 0
      ? `<div class="muted" style="text-align:center;margin:auto">${r.status === 'dialing' || r.status === 'ringing' ? 'Waiting for someone to pick up…' : 'Listening…'}</div>`
      : items
          .map((it) => {
            if (it.kind === 'event') {
              const icon = it.type === 'dtmf' ? '⌨' : '⚑';
              return `<div class="chip-event ${esc(it.type)}">${icon} ${esc(it.text)}</div>`;
            }
            const isAgent = it.role === 'agent';
            return `<div class="tline ${isAgent ? 'agent' : 'other'}">
              <div class="who">${isAgent ? 'Call 4 Me · AI assistant' : 'Other side'} · ${esc(clock(it.at))}</div>
              <div class="bubble">${esc(it.text)}</div></div>`;
          })
          .join('');
  if (nearBottom || items.length <= 2) box.scrollTop = box.scrollHeight;
}

$('btn-hangup').addEventListener('click', async () => {
  if (!state.callId) return;
  $('btn-hangup').disabled = true;
  try {
    await fetch(`/api/calls/${state.callId}/hangup`, { method: 'POST' });
  } catch {}
  $('btn-hangup').disabled = false;
});

// ---------------------------------------------------------------- report --

function renderReport() {
  const r = state.rec;
  if (!r) return;
  const rep = r.report;
  const b = r.brief || {};
  const body = $('report-body');
  if (!rep) {
    body.innerHTML = `<div class="report-card"><div class="muted">Writing your report…</div></div>`;
    return;
  }
  const refs = (rep.referenceNumbers || [])
    .map((x) => `<div class="ref"><div class="ref-label">${esc(x.label)}</div><div class="ref-value">${esc(x.value)}</div></div>`)
    .join('');
  body.innerHTML = `<div class="report-card">
    <span class="outcome ${esc(rep.outcome)}">${esc(outcomeLabel(rep.outcome))}</span>
    <div class="report-headline">${esc(rep.headline)}</div>
    <p class="report-summary">${esc(rep.summary)}</p>
    ${refs ? `<div class="refs">${refs}</div>` : ''}
    <div class="report-grid">
      <div class="panel">
        <h4>What you need to do next</h4>
        ${rep.nextSteps?.length ? `<ul>${rep.nextSteps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="muted">Nothing — this one is done.</div>`}
      </div>
      <div class="panel ${rep.needsYou?.length ? 'needs' : ''}">
        <h4>${rep.needsYou?.length ? 'They asked for something you didn’t approve' : 'Anything that needs you'}</h4>
        ${rep.needsYou?.length ? `<ul>${rep.needsYou.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="muted">Nothing was asked that the assistant couldn’t handle.</div>`}
      </div>
    </div>
    <div class="report-meta">
      ${rep.whoSpoke ? `<span>Spoke with: <b>${esc(rep.whoSpoke)}</b></span>` : ''}
      <span>Length: <b>${fmtTime(r.durationSec || 0)}</b></span>
      <span>Called: <b>${esc(prettyPhone(r.to))}</b>${b.callee ? ` (${esc(b.callee)})` : ''}</span>
      ${r.simulate ? `<span><b>Simulated call</b> — no real phone line</span>` : ''}
      ${r.flags?.length ? `<span>Flagged live: <b>${esc(r.flags.join(' · '))}</b></span>` : ''}
    </div>
    <details class="transcript-box">
      <summary>Full transcript (${(r.transcript || []).length} lines)</summary>
      <div class="transcript">${renderTranscript(r)}</div>
    </details>
  </div>`;
}

function renderTranscript(r) {
  const items = [
    ...(r.transcript || []).map((t) => ({ at: t.at, kind: 'msg', role: t.role, text: t.text })),
    ...(r.timeline || []).filter((t) => t.type === 'dtmf' || t.type === 'flag').map((t) => ({ at: t.at, kind: 'event', type: t.type, text: t.text })),
  ].sort((a, b2) => (a.at < b2.at ? -1 : 1));
  return items
    .map((it) => {
      if (it.kind === 'event') return `<div class="chip-event ${esc(it.type)}">${it.type === 'dtmf' ? '⌨' : '⚑'} ${esc(it.text)}</div>`;
      const isAgent = it.role === 'agent';
      return `<div class="tline ${isAgent ? 'agent' : 'other'}">
        <div class="who">${isAgent ? 'Call 4 Me · AI assistant' : 'Other side'} · ${esc(clock(it.at))}</div>
        <div class="bubble">${esc(it.text)}</div></div>`;
    })
    .join('');
}

$('btn-new').addEventListener('click', () => {
  closeStream();
  state.brief = null;
  state.callId = null;
  state.rec = null;
  $('request').value = '';
  $('to').value = '';
  show('compose');
  loadRecent();
});

$('btn-again').addEventListener('click', () => {
  closeStream();
  if (state.rec?.brief) {
    state.brief = { ...state.rec.brief, to: state.rec.brief.to || state.rec.to };
    state.editing = false;
    renderBrief();
    show('brief');
  }
});

// ------------------------------------------------------------------ boot --

loadHealth();
loadRecent();
