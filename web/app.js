/* Call 4 Me — workbench: conversation with an AI agent that uses tools.
   Views: Home (launch) · Chat + app panel · Report · Call history · Settings · How it works. */

const $ = (id) => document.getElementById(id);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtTime = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
// Phone numbers on screen show only the last 4 digits (safe for screenshots and screen recordings).
const prettyPhone = (v = '') => {
  const digits = String(v || '').replace(/\D/g, '');
  if (digits.length < 7) return v || '';
  return `${String(v).trim().startsWith('+') ? '+' + digits.slice(0, digits.length - 10 > 0 ? digits.length - 10 : 1) + ' ' : ''}(•••) •••-${digits.slice(-4)}`;
};
const maskPhones = (s) => String(s).replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? prettyPhone(m) : m));
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '');
const when = (iso) => {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};
const dayLabel = (iso) => {
  const d = new Date(iso);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
const outcomeLabel = (o) => ({ done: 'Done', partial: 'Partly done', not_done: 'Not done', no_answer: 'No answer' }[o] || o);

const QUICK = [
  { label: "Internet's down", text: 'My home internet keeps dropping out.' },
  { label: 'Cancel a subscription', text: 'I want to cancel a subscription.' },
  { label: 'Ask for a refund', text: "I'd like to ask for a refund." },
  { label: 'My past calls', text: 'What calls did I make?' },
];

/** Milo — the Call 4 Me assistant. Its face is Flora, a little golden dragon. */
const MILO_PX = { neutral: 'img/milo/px-neutral.webp', smile: 'img/milo/px-smile.webp', worried: 'img/milo/px-worried.webp' };
function miloAvatar(cls = '', mood = 'neutral') {
  return `<span class="milo ${cls}" role="img" aria-label="Milo"><img src="${MILO_PX[mood] || MILO_PX.neutral}" alt="" /></span>`;
}
function moodForText(t = '') {
  if (/\b(error|failed|can't|couldn't|could not|sorry|offline|unavailable|not found)\b/i.test(t)) return 'worried';
  if (/\b(done|booked|handled|all set|confirmed|is ready|there's a plan|plan is ready)\b/i.test(t)) return 'smile';
  return 'neutral';
}
const MILO_LINES = [
  'Leave the hold music to me.',
  "I'll make that call for you.",
  "You don't have to explain more than that.",
  "Take a breath. I've got this one.",
  'I never say no to a good refund.',
];

function renderQuickPrompts() {
  const box = $('home-prompts') || $('home-prompts');
  if (!box) return;
  box.innerHTML = QUICK.map((q, i) => `<button class="chip" data-home-quick="${i}">${esc(q.label)}</button>`).join('');
}

const state = {
  route: 'home',
  chat: null,
  chatId: null,
  streaming: false,
  panel: { callId: null, rec: null, es: null, timer: null, open: false },
  report: { callId: null, rec: null, es: null },
  health: null,
};
let pendingSend = null;

// ------------------------------------------------------------- markdown ----

function md(text) {
  const inline = (s) =>
    esc(maskPhones(s))
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|\s)\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  const lines = String(text || '').split('\n');
  let html = '';
  let inList = false;
  let para = [];
  const flushPara = () => {
    if (para.length) {
      html += `<p>${para.map(inline).join('<br>')}</p>`;
      para = [];
    }
  };
  const closeList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = /^\s*[-•*]\s+(.*)$/.exec(line);
    if (m) {
      flushPara();
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${inline(m[1])}</li>`;
      continue;
    }
    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara();
  closeList();
  return html;
}

// ------------------------------------------------------- rail + mobile ----

const shell = $('shell');
const rail = $('rail');
if (localStorage.getItem('c4m.rail') === 'collapsed') shell.classList.add('collapsed');
$('railToggle').addEventListener('click', () => {
  shell.classList.toggle('collapsed');
  localStorage.setItem('c4m.rail', shell.classList.contains('collapsed') ? 'collapsed' : 'open');
});
function openRailMobile() {
  rail.classList.add('open');
  $('rail-overlay').classList.add('show');
}
function closeRailMobile() {
  rail.classList.remove('open');
  $('rail-overlay').classList.remove('show');
}
$('m-menu').addEventListener('click', openRailMobile);
$('rail-overlay').addEventListener('click', closeRailMobile);
rail.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeRailMobile();
});

async function loadHealth() {
  try {
    const h = await (await fetch('/healthz')).json();
    state.health = h;
    const ok = Boolean(h.twilioConfigured);
    $('rail-dot').className = 'sdot ' + (ok ? 'ok' : 'off');
    $('rail-status-text').textContent = ok ? 'Phone line ready' : 'Phone line not set';
    const status = $('home-status');
    if (status) {
      const brain = `${h.provider || ''}${h.model ? ' · ' + String(h.model).split('/').pop() : ''}`;
      status.innerHTML = ok
        ? `<div class="home-status-line">
            <span class="sdot ok"></span>
            <b>Phone service connected</b>
            <span>Calling from ${esc(prettyPhone(h.demoHotline || 'your number'))}${h.publicBaseUrl ? '' : ' · tunnel not set'} · Brain ${esc(brain)}</span>
          </div>`
        : `<div class="home-status-line warn">
            <span class="sdot off"></span>
            <b>Phone service isn't connected yet</b>
            <span>You can still try a free simulated call. Ask the AI to set Twilio up, or open <a href="#/settings">Settings</a>.</span>
          </div>`;
    }
  } catch {
    $('rail-dot').className = 'sdot';
    $('rail-status-text').textContent = 'Offline';
  }
}

async function loadRailChats() {
  try {
    const { chats } = await (await fetch('/api/chats')).json();
    const box = $('rail-recent');
    if (!chats?.length) {
      box.innerHTML = `<div class="rail-empty label">No conversations yet</div>`;
      return;
    }
    box.innerHTML = chats
      .slice(0, 14)
      .map(
        (c) => `<div class="rail-chat ${c.id === state.chatId ? 'active' : ''}">
          <a href="#/chat/${esc(c.id)}" class="rail-chat-link" title="${esc(c.title)}">${esc(c.title)}</a>
          <button class="rail-chat-del" data-del-chat="${esc(c.id)}" title="Delete conversation" aria-label="Delete conversation">×</button>
        </div>`
      )
      .join('');
  } catch {}
}

document.addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del-chat]');
  if (!del) return;
  e.preventDefault();
  // Two taps instead of a browser confirm box: first tap asks, second tap deletes.
  if (!del.classList.contains('confirming')) {
    del.classList.add('confirming');
    del.textContent = 'Delete?';
    setTimeout(() => {
      if (del.isConnected && del.classList.contains('confirming')) {
        del.classList.remove('confirming');
        del.textContent = '×';
      }
    }, 3000);
    return;
  }
  const id = del.dataset.delChat;
  await fetch(`/api/chats/${id}`, { method: 'DELETE' });
  if (state.chatId === id) {
    state.chat = null;
    state.chatId = null;
    location.hash = '#/';
  }
  loadRailChats();
  loadHome();
});

// ----------------------------------------------------------------- router --

const VIEWS = ['landing', 'home', 'chat', 'report', 'history', 'settings', 'profile', 'about'];

function showMain(route) {
  state.route = route;
  const landing = route === 'landing';
  for (const r of VIEWS) $(`view-${r}`).classList.toggle('hidden', r !== route);
  $('main').classList.toggle('chat-mode', route === 'chat');
  $('main').classList.toggle('home-mode', route === 'home');
  $('main').classList.toggle('landing-mode', landing);
  shell.classList.toggle('landing-mode', landing);
  document.body.classList.toggle('landing-mode', landing);
  for (const a of document.querySelectorAll('.rail-item')) a.classList.toggle('active', a.dataset.route === route);
  if (route !== 'chat') hidePanel(true);
  if (route !== 'chat') document.title = route === 'report' ? 'Call report · Call 4 Me' : "Call 4 Me — the calls you'd rather not make, made for you";
  window.scrollTo({ top: 0 });
}

function router() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [route, ...rest] = raw.split('/');
  const param = rest.join('/');
  closeRailMobile();

  if (route === 'chat' && param === 'new') {
    createNewChat();
    return;
  }
  if (route === 'chat' && param) {
    showMain('chat');
    loadChat(param);
    return;
  }
  if (route === 'call' && param) {
    showMain('report');
    loadReportPage(param);
    return;
  }
  state.chatId = null;
  if (!route) {
    showMain('landing');
  } else if (route === 'app') {
    showMain('home');
    loadHealth();
    loadHome();
  } else if (route === 'history') {
    showMain('history');
    loadHistory();
  } else if (route === 'settings') {
    showMain('settings');
    loadSettings();
  } else if (route === 'profile') {
    showMain('profile');
    loadProfile();
  } else if (route === 'about') {
    showMain('about');
  } else {
    location.hash = '#/';
  }
}
window.addEventListener('hashchange', router);

// ------------------------------------------------------------------- home --

async function createNewChat() {
  try {
    const res = await fetch('/api/chats', { method: 'POST' });
    const data = await res.json();
    location.replace(`#/chat/${data.id}`);
  } catch {
    location.hash = '#/app';
  }
}

async function startChatWith(text) {
  text = String(text || '').trim();
  if (!text) return;
  try {
    const res = await fetch('/api/chats', { method: 'POST' });
    const data = await res.json();
    pendingSend = text;
    if (location.hash === `#/chat/${data.id}`) loadChat(data.id);
    else location.hash = `#/chat/${data.id}`;
  } catch (e) {
    alert("Couldn't start a conversation: " + e.message);
  }
}

$('home-send').addEventListener('click', () => {
  const t = $('home-input').value.trim();
  if (t) startChatWith(t);
});
$('home-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('home-send').click();
  }
});
document.addEventListener('click', (e) => {
  const hp = e.target.closest('[data-home-quick]');
  if (hp) {
    const inp = $('home-input');
    inp.value = QUICK[Number(hp.dataset.homeQuick)].text;
    inp.focus();
    return;
  }
  const qc = e.target.closest('[data-quick]');
  if (qc) {
    const inp = $('chat-input');
    inp.value = QUICK[Number(qc.dataset.quick)].text;
    autoGrow();
    inp.focus();
    return;
  }
  const sc = e.target.closest('[data-scroll]');
  if (sc) {
    e.preventDefault();
    document.getElementById(sc.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});

function callItem(c) {
  const badge = c.outcome
    ? c.outcome === 'done'
      ? `<span class="badge done stamp"><img class="stamp-face" src="img/milo/px-smile.webp" alt="" />${esc(outcomeLabel(c.outcome))}</span>`
      : `<span class="badge ${esc(c.outcome)}">${esc(outcomeLabel(c.outcome))}</span>`
    : `<span class="badge ${esc(c.status)}">${esc(
        c.status === 'failed' ? 'failed' : c.status === 'ended' ? 'ended' : c.status === 'in_progress' ? 'in progress' : c.status
      )}</span>`;
  const brand = (c.callee || 'Call').split(/\s+/)[0];
  const title = c.shortHeadline ? `${brand} · ${c.shortHeadline}` : c.callee || c.purpose || 'Call';
  const sub = [when(c.createdAt), c.callee, c.to ? prettyPhone(c.to) : ''].filter(Boolean).join(' · ');
  const faceMood = c.outcome === 'done' ? 'smile' : c.outcome === 'no_answer' || c.outcome === 'not_done' ? 'worried' : 'neutral';
  return `<a class="recent-item quest-item" href="#/call/${esc(c.id)}">
    ${miloAvatar('quest-face', faceMood)}
    <div class="r-main">
      <div class="r-title">${esc(title)}${c.simulate ? '<span class="tag-sim">Practice</span>' : ''}</div>
      <div class="r-sub">${esc(sub)}</div>
    </div>
    ${c.durationSec ? `<span class="r-dur">${fmtTime(c.durationSec)}</span>` : ''}
    ${badge}
  </a>`;
}

async function loadHome() {
  loadRailChats();
  try {
    const [{ chats }, { calls }] = await Promise.all([fetch('/api/chats').then((r) => r.json()), fetch('/api/calls').then((r) => r.json())]);
    const chatBox = $('home-chats');
    chatBox.innerHTML = chats?.length
      ? chats
          .slice(0, 5)
          .map(
            (c) => `<a class="recent-item" href="#/chat/${esc(c.id)}">
              <div class="r-main"><div class="r-title">${esc(c.title)}</div><div class="r-sub">${esc(when(c.updatedAt))} · ${c.count} message${c.count === 1 ? '' : 's'}</div></div>
            </a>`
          )
          .join('')
      : `<div class="desk-empty">No conversations yet — ask for your first call above.</div>`;
    const last = calls?.[0];
    const lastLine = $('home-last');
    if (lastLine) {
      lastLine.innerHTML = last
        ? `<a href="#/call/${esc(last.id)}">Last call: ${esc((last.callee || 'Call').replace(/ customer care$/i, ''))}${last.reference ? ` · ticket ${esc(last.reference)}` : ''} →</a>`
        : '';
    }
    const callBox = $('home-recent');
    callBox.innerHTML = calls?.length ? calls.slice(0, 3).map(callItem).join('') : `<div class="desk-empty">No calls yet.</div>`;
  } catch {}
  loadHomeFollowups();
}

async function loadHomeFollowups() {
  const strip = $('home-followups');
  try {
    const { openFollowups } = await (await fetch('/api/profile')).json();
    if (!openFollowups?.length) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }
    strip.innerHTML = `<div class="followups-head">
        <img class="milo-bust xs" src="img/milo/face-neutral.webp" alt="" />
        <div><b>One small thing left for you, whenever you're ready.</b><span>${esc(maskPhones(openFollowups[0].text))}${openFollowups.length > 1 ? ` · +${openFollowups.length - 1} more` : ''}</span></div>
        <button class="ghost sm" id="home-ask-today">Let Milo help →</button>
      </div>`;
    strip.classList.remove('hidden');
    $('home-ask-today').addEventListener('click', () =>
      startChatWith('What should I take care of today? Look at what you know about me and my follow-ups, and suggest the calls worth making.')
    );
    return;
  } catch {
    strip.classList.add('hidden');
  }
}

// --------------------------------------------------------- about you ------

const KIND_LABEL = { person: 'You', preference: 'Preference', account: 'Account', situation: 'Situation', rule: 'Rule' };
const KIND_ORDER = ['person', 'account', 'rule', 'preference', 'situation'];

async function loadProfile() {
  const box = $('profile-body');
  box.innerHTML = `<div class="history-empty">Loading…</div>`;
  let data;
  try {
    data = await (await fetch('/api/profile')).json();
  } catch (e) {
    box.innerHTML = `<div class="history-empty"><b>Couldn't load</b>${esc(e.message)}</div>`;
    return;
  }
  const { profile } = data;
  const open = (profile.followups || []).filter((f) => f.status === 'open');
  const closed = (profile.followups || []).filter((f) => f.status !== 'open').slice(-5).reverse();
  const facts = [...(profile.facts || [])].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  const todoHtml = open.length
    ? open
        .map(
          (f) => `<div class="todo-row">
            <span class="todo-text">${esc(maskPhones(f.text))}</span>
            <span class="todo-btns">
              <button class="ghost sm" data-todo-done="${esc(f.id)}">Done</button>
              <button class="ghost sm subtle" data-todo-remove="${esc(f.id)}">Remove</button>
            </span>
          </div>`
        )
        .join('')
    : `<div class="desk-empty">Nothing pending. Ask the AI what it suggests, or just tell it what's going on in your week.</div>`;

  const closedHtml = closed.length
    ? `<details class="profile-closed"><summary>Recently closed (${closed.length})</summary>${closed
        .map((f) => `<div class="todo-row closed"><span class="todo-text">${esc(maskPhones(f.text))}</span><span class="kind-chip">${f.status === 'done' ? 'done' : 'dismissed'}</span></div>`)
        .join('')}</details>`
    : '';

  const factsHtml = facts.length
    ? facts
        .map(
          (f) => `<div class="fact-row">
            <span class="kind-chip k-${esc(f.kind)}">${esc(KIND_LABEL[f.kind] || f.kind)}</span>
            <span class="fact-text">${esc(maskPhones(f.text))}</span>
            <button class="row-x" data-fact-remove="${esc(f.id)}" title="Forget this" aria-label="Forget this">×</button>
          </div>`
        )
        .join('')
    : `<div class="desk-empty">Nothing yet. As you chat and make calls, the things worth remembering will show up here.</div>`;

  box.innerHTML = `
    <div class="profile-card">
      <h3>Add something to remember</h3>
      <form id="profile-add" class="profile-add" autocomplete="off">
        <select id="pa-type" aria-label="What kind of note">
          <option value="fact:person">About me</option>
          <option value="fact:preference">Preference</option>
          <option value="fact:account">Account</option>
          <option value="fact:rule">Rule (never share)</option>
          <option value="fact:situation">Situation</option>
          <option value="followup">To-do (follow-up)</option>
        </select>
        <input id="pa-text" maxlength="240" placeholder="e.g. Don't call before 10 AM — or — Call the landlord about the leak" />
        <button class="primary" type="submit">Add</button>
      </form>
    </div>
    <div class="profile-card">
      <h3>Things to take care of</h3>
      ${todoHtml}
      ${closedHtml}
    </div>
    <div class="profile-card">
      <h3>What I know about you</h3>
      ${factsHtml}
      <div class="profile-note">Kept on this computer only (logs/profile.json). The assistant uses this so you don't repeat yourself, and to suggest calls worth making.</div>
    </div>`;

  $('profile-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('pa-text').value.trim();
    if (!text) return;
    const [type, kind] = $('pa-type').value.split(':');
    await fetch('/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, kind, text }) });
    loadProfile();
  });
}

$('btn-ask-today').addEventListener('click', () =>
  startChatWith('What should I take care of today? Look at what you know about me and my follow-ups, and suggest the calls worth making.')
);

document.addEventListener('click', async (e) => {
  const fact = e.target.closest('[data-fact-remove]');
  const done = e.target.closest('[data-todo-done]');
  const remove = e.target.closest('[data-todo-remove]');
  if (fact) {
    await fetch(`/api/profile/facts/${fact.dataset.factRemove}`, { method: 'DELETE' });
    loadProfile();
  } else if (done) {
    await fetch(`/api/profile/followups/${done.dataset.todoDone}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'done' }) });
    loadProfile();
  } else if (remove) {
    await fetch(`/api/profile/followups/${remove.dataset.todoRemove}`, { method: 'DELETE' });
    loadProfile();
  }
});

// ------------------------------------------------------------------- chat --

function scrollBottom(force = false) {
  const sc = $('chat-scroll');
  if (!sc) return;
  if (force || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160) sc.scrollTop = sc.scrollHeight;
}

async function loadChat(id) {
  if (state.chat?.id !== id) {
    hidePanel(true);
    state.chat = null;
  }
  let chat;
  try {
    const res = await fetch(`/api/chats/${id}`);
    if (!res.ok) throw new Error('not found');
    chat = await res.json();
  } catch {
    location.hash = '#/';
    return;
  }
  state.chat = chat;
  state.chatId = id;
  $('chat-title').textContent = chat.title || 'New conversation';
  document.title = `${chat.title || 'New conversation'} · Call 4 Me`;
  renderMessages();
  loadRailChats();

  // If a call from this conversation is still going, reopen its panel (desktop) or offer the entry bar (phone).
  if (chat.activeCallId) {
    try {
      const r = await fetch(`/api/calls/${chat.activeCallId}`).then((x) => (x.ok ? x.json() : null));
      if (r && !['ended', 'failed'].includes(r.status)) {
        state.panel.callId = r.id;
        if (window.innerWidth > 960) {
          showPanel();
          loadPanelCall(r.id);
        } else {
          showPanelEntry(r.id, 'Call in progress — open panel');
        }
      }
    } catch {}
  }

  if (pendingSend) {
    const t = pendingSend;
    pendingSend = null;
    sendMessage(t);
  } else {
    $('chat-input').focus();
  }
}

const TOOL_ZH = {
  'Checked settings': '看了设置',
  'Updated settings': '更新了设置',
  'Tested Twilio connection': '测试了电话线路',
  'Looked up call history': '查了通话记录',
  'Opened a call': '打开了通话',
  'Drafted a call plan': '拟好了通话计划',
  'Started a simulated call': '开始了模拟通话',
  'Dialed the number': '拨出了号码',
  'Ended the call': '结束了通话',
  'Checked what I remember': '看了我记住的事',
  'Updated what I remember': '更新了我记住的事',
  'Suggested calls': '整理了建议通话',
};
const TOOL_SUM_ZH = {
  'Rehearsal with the simulated hotline': '用模拟热线演练',
};
function chatIsZh() {
  const msgs = state.chat?.messages || [];
  return /[\u4e00-\u9fff]/.test(msgs.filter((m) => m.role === 'user').map((m) => m.text || '').join(' '));
}
function toolPillHtml(t) {
  const zh = chatIsZh();
  const label = (zh && TOOL_ZH[t.label]) || t.label || t.name;
  const sum = maskPhones((zh && TOOL_SUM_ZH[t.summary]) || t.summary || '');
  return `<div class="tool-pill ${t.ok === false ? 'err' : 'ok'}">
    <span class="tool-ico">${t.ok === false ? '!' : '✓'}</span>
    <span class="tool-label">${esc(label)}</span>
    <span class="tool-sum">${esc(sum)}</span>
  </div>`;
}

function cardHtml(c) {
  if (!c) return '';
  if (c.kind === 'brief') return briefCardHtml(c);
  if (c.kind === 'suggestions') return suggestionCardHtml(c);
  return '';
}

function suggestionCardHtml(card) {
  const items = (card.items || [])
    .map(
      (s) => `<div class="scard-item">
        <div class="scard-main"><b>${esc(s.title)}</b><span>${esc(s.reason || '')}</span></div>
        <button class="ghost sm" data-suggest-plan="${esc(s.request || '')}">Plan this call →</button>
      </div>`
    )
    .join('');
  return `<div class="scard" data-card="suggestions">
    <div class="scard-head">
      <span class="scard-ico">✦</span>
      <div><b>Calls worth making</b><span>Based on what you've told me and your follow-ups — pick one and I'll draft the plan.</span></div>
    </div>
    <div class="scard-items">${items}</div>
  </div>`;
}

function messageEl(m) {
  if (m.role === 'user') {
    return `<div class="msg user"><div class="bubble">${esc(maskPhones(m.text))}</div></div>`;
  }
  let inner = '';
  if (Array.isArray(m.segments) && m.segments.length) {
    // Segments keep the real order: text, then a tool pill, then more text, then a card…
    inner = m.segments
      .map((s) => {
        if (s.type === 'text') return s.text ? `<div class="ai-text">${md(s.text)}</div>` : '';
        if (s.type === 'tool') return toolPillHtml(s);
        if (s.type === 'card') return cardHtml((m.cards || [])[s.index]);
        return '';
      })
      .join('');
  } else {
    const tools = (m.toolCalls || []).map(toolPillHtml).join('');
    const cards = (m.cards || []).map(cardHtml).join('');
    const text = m.text ? `<div class="ai-text">${md(m.text)}</div>` : '';
    inner = tools + text + cards;
  }
  if (!inner.trim()) return '';
  return `<div class="msg assistant">
    ${miloAvatar('', moodForText(m.text || ''))}
    <div class="ai-body"><div class="ai-name">Milo</div>${inner}</div>
  </div>`;
}

function renderMessages() {
  const box = $('chat-msgs');
  const chat = state.chat;
  if (!chat) {
    box.innerHTML = '';
    return;
  }
  if (!chat.messages.length) {
    box.innerHTML = `<div class="chat-empty">
      <img class="milo-free milo-empty" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" />
      <h2>Hi, I'm Milo.</h2>
      <p class="muted">Tell me what's going on — I'll take care of the call.</p>
      <div class="chips">
        ${QUICK.map((q, i) => `<button class="chip" data-quick="${i}">${esc(q.label)}</button>`).join('')}
      </div>
    </div>`;
    return;
  }
  box.innerHTML = chat.messages.map(messageEl).join('');
  scrollBottom(true);
}

function appendUserBubble(text) {
  if ($('chat-msgs').querySelector('.chat-empty')) $('chat-msgs').innerHTML = '';
  $('chat-msgs').insertAdjacentHTML('beforeend', messageEl({ role: 'user', text }));
  scrollBottom(true);
}

function addLiveAssistant() {
  if ($('chat-msgs').querySelector('.chat-empty')) $('chat-msgs').innerHTML = '';
  $('chat-msgs').insertAdjacentHTML(
    'beforeend',
    `<div class="msg assistant" id="live-msg">
      ${miloAvatar()}
      <div class="ai-body"><div class="ai-name">Milo</div><div class="ai-err"></div><div class="ai-thinking" aria-label="Milo is thinking"><span></span><span></span><span></span></div></div>
    </div>`
  );
  const el = $('live-msg');
  scrollBottom(true);
  return {
    el,
    bodyEl: el.querySelector('.ai-body'),
    errEl: el.querySelector('.ai-err'),
    curTextEl: null,
    curText: '',
    pills: new Map(),
  };
}

async function streamPost(url, body, handlers, signal) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error || msg;
    } catch {}
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = 'message';
      let data = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) continue;
      try {
        handlers[event]?.(JSON.parse(data));
      } catch (err) {
        console.error('[stream]', event, err);
      }
    }
  }
}

const ICON_SEND = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
const ICON_STOP = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`;

function setBusy(busy) {
  state.streaming = busy;
  const btn = $('btn-send');
  btn.classList.toggle('stop', busy);
  btn.innerHTML = busy ? ICON_STOP : ICON_SEND;
  btn.title = busy ? 'Stop' : 'Send';
  btn.setAttribute('aria-label', busy ? 'Stop' : 'Send');
  btn.disabled = false;
  $('chat-input').disabled = busy;
}

function liveInsertBeforeErr(live, html) {
  live.errEl.insertAdjacentHTML('beforebegin', html);
  return live.errEl.previousElementSibling;
}

function makeHandlers(live, { skipUser = false } = {}) {
  return {
    user: (d) => {
      if (skipUser) return;
      // Card actions add the person's line after Milo's live bubble exists: put it before.
      live.el.insertAdjacentHTML('beforebegin', messageEl({ role: 'user', text: d.message.text }));
    },
    delta: (d) => {
      if (!live.curTextEl) {
        live.curTextEl = document.createElement('div');
        live.curTextEl.className = 'ai-text';
        live.bodyEl.insertBefore(live.curTextEl, live.errEl);
        live.curText = '';
      }
      live.curText += d.text;
      live.curTextEl.innerHTML = md(live.curText);
      scrollBottom();
    },
    tool_start: (d) => {
      live.curTextEl = null;
      const pill = liveInsertBeforeErr(
        live,
        `<div class="tool-pill running" data-tool-id="${esc(d.id)}"><span class="tool-ico"><span class="spin"></span></span><span class="tool-label">${esc(d.name)}…</span><span class="tool-sum"></span></div>`
      );
      live.pills.set(d.id, pill);
      scrollBottom();
    },
    tool_end: (d) => {
      const pill = live.pills.get(d.id);
      if (!pill) return;
      pill.className = 'tool-pill ' + (d.ok === false ? 'err' : 'ok');
      pill.querySelector('.tool-ico').textContent = d.ok === false ? '!' : '✓';
      pill.querySelector('.tool-label').textContent = d.label || d.name;
      pill.querySelector('.tool-sum').textContent = d.summary || '';
      scrollBottom();
    },
    card: (d) => {
      if (d.card?.kind === 'brief' || d.card?.kind === 'suggestions') {
        live.curTextEl = null;
        liveInsertBeforeErr(live, cardHtml(d.card));
        scrollBottom(true);
      }
    },
    card_update: () => {},
    ui: (d) => {
      if (d.kind === 'call' && d.callId) openPanel(d.callId);
    },
    settings: () => loadHealth(),
    done: (d) => {
      if (d.chat) {
        state.chat = d.chat;
        $('chat-title').textContent = d.chat.title || 'New conversation';
        renderMessages();
      }
      loadRailChats();
    },
    error: (d) => {
      live.errEl.textContent = 'Something went wrong: ' + d.error;
    },
  };
}

async function refreshChatQuiet() {
  if (!state.chat) return;
  try {
    const res = await fetch(`/api/chats/${state.chat.id}`);
    if (!res.ok) return;
    const chat = await res.json();
    if (state.chat && chat.id === state.chat.id && !state.streaming) {
      state.chat = chat;
      renderMessages();
    }
  } catch {}
}

async function sendMessage(text) {
  text = String(text || '').trim();
  if (!text || state.streaming || !state.chat) return;
  setBusy(true);
  $('chat-input').value = '';
  autoGrow();
  appendUserBubble(text);
  const live = addLiveAssistant();
  state.abort = new AbortController();
  let stopped = false;
  try {
    await streamPost(`/api/chats/${state.chat.id}/messages`, { text }, makeHandlers(live, { skipUser: true }), state.abort.signal);
  } catch (e) {
    if (e.name === 'AbortError') stopped = true;
    else live.errEl.textContent = e.message;
  } finally {
    state.abort = null;
    setBusy(false);
    if (stopped) setTimeout(refreshChatQuiet, 1800);
    else if (state.chat) renderMessages();
    $('chat-input').focus();
  }
}

async function runCardAction(action) {
  if (state.streaming || !state.chat) return;
  setBusy(true);
  const live = addLiveAssistant();
  state.abort = new AbortController();
  let stopped = false;
  try {
    await streamPost(`/api/chats/${state.chat.id}/actions`, { action }, makeHandlers(live), state.abort.signal);
  } catch (e) {
    if (e.name === 'AbortError') stopped = true;
    else live.errEl.textContent = e.message;
  } finally {
    state.abort = null;
    setBusy(false);
    if (stopped) setTimeout(refreshChatQuiet, 1800);
    else if (state.chat) renderMessages();
  }
}

// composer
const chatInput = $('chat-input');
function autoGrow() {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(160, chatInput.scrollHeight) + 'px';
}
chatInput.addEventListener('input', autoGrow);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendMessage(chatInput.value);
  }
});
$('btn-send').addEventListener('click', () => {
  if (state.streaming) {
    state.abort?.abort();
    return;
  }
  sendMessage(chatInput.value);
});

// ------------------------------------------------------------ brief card --

function briefCardHtml(card) {
  const b = card.brief || {};
  const st = card.state || 'pending';
  const badge = { pending: 'Waiting for your OK', confirmed: 'Calling…', simulated: 'Practice call', cancelled: 'Not now' }[st] || '';
  const plain = (x) => (/anything not/i.test(x) ? "anything you didn't approve" : x);
  const approved = (b.approvedInfo || []).map((x) => `<span class="say"><b>${esc(x.label)}</b> ${esc(x.value)}</span>`).join('');
  const never = (b.neverShare || []).map(plain);
  const say =
    st === 'pending'
      ? "Here's what I'll say. Nothing goes out until you say yes."
      : st === 'cancelled'
        ? 'No problem — nothing was dialed.'
        : st === 'simulated'
          ? "Here's the plan — practicing on the practice line."
          : "Here's the plan — dialing now.";
  const actions =
    st === 'pending'
      ? `<div class="bcard-actions">
          <button class="primary" data-card-action="confirm">Call now</button>
          <button class="ghost" data-card-action="simulate">Try a simulation</button>
          <button class="ghost" data-card-action="edit">Edit</button>
        </div>`
      : '';
  const callActions =
    (st === 'confirmed' || st === 'simulated') && card.callId
      ? `<div class="bcard-actions"><button class="ghost" data-card-action="view-call" data-call-id="${esc(card.callId)}">Open call &amp; report →</button></div>`
      : '';
  const edit =
    st === 'pending'
      ? `<div class="bcard-edit hidden">
          <div class="two">
            <div><label>Who to call</label><input data-f="callee" value="${esc(b.callee || '')}" /></div>
            <div><label>Phone number (with country code)</label><input data-f="to" value="${esc(b.to || '')}" placeholder="+1 …" /></div>
          </div>
          <div><label>Why</label><input data-f="purpose" value="${esc(b.purpose || '')}" /></div>
          <div><label>Goal — what “done” looks like</label><textarea data-f="goal" rows="2">${esc(b.goal || '')}</textarea></div>
          <div><label>Must get before hanging up (one per line)</label><textarea data-f="mustAsk" rows="3">${esc((b.mustAsk || []).join('\n'))}</textarea></div>
          <div><label>May share — one per line as “Label: value”</label><textarea data-f="approvedInfo" rows="3">${esc((b.approvedInfo || []).map((x) => `${x.label}: ${x.value}`).join('\n'))}</textarea></div>
          <div><label>Never share (one per line)</label><textarea data-f="neverShare" rows="3">${esc((b.neverShare || []).join('\n'))}</textarea></div>
          <div><label>Opening line when a person answers</label><textarea data-f="opening" rows="2">${esc(b.opening || '')}</textarea></div>
          <div><label>Notes for the assistant</label><textarea data-f="notes" rows="2">${esc(b.notes || '')}</textarea></div>
          <div class="bcard-actions"><button class="primary" data-card-action="save-edit">Save changes</button></div>
        </div>`
      : '';
  return `<div class="bcard ${esc(st)}" data-card="brief">
    <div class="bcard-say">
      <img class="milo-free milo-card" src="img/milo/chibi.webp" alt="" />
      <span>${say}</span>
    </div>
    <div class="bcard-to">
      <span class="k">To</span>
      <b>${esc(b.callee || 'Call')}</b>
      <span class="brief-num">· ${b.to ? esc(prettyPhone(b.to)) : '<span class="warn">no number yet — edit to add one</span>'}${b.language && b.language !== 'en-US' ? ` · <span class="lang-tag">${esc(b.languageName || b.language)}</span>` : ''}</span>
      <span class="bcard-state ${esc(st)}">${esc(badge)}</span>
    </div>
    <div class="bcard-goal"><span class="k">Goal</span><span class="goal-1" title="${esc(b.goal || '')}">${esc(b.goalShort || b.goal || b.purpose || '')}</span></div>
    <div class="brief-section compact"><h4>May share — only this</h4>
      <div class="say-list">${approved || '<span class="muted">Nothing personal — it will only say why it is calling.</span>'}</div>
    </div>
    <div class="brief-section compact"><h4>Never share</h4>
      <div class="wont">${never.map((x) => `<span>${esc(x)}</span>`).join('') || '<span class="muted">—</span>'}</div>
    </div>
    ${actions}${callActions}
    <details class="bcard-more">
      <summary>More details</summary>
      <div class="brief-section"><h4>Why</h4><p>${esc(b.purpose || '')}</p></div>
      ${b.mustAsk?.length ? `<div class="brief-section"><h4>It will get these before hanging up</h4><ul>${b.mustAsk.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${b.opening ? `<div class="brief-section"><h4>When a person answers, it opens with</h4><div class="opening">“${esc(b.opening)}”</div></div>` : ''}
      ${b.notes ? `<div class="brief-section"><h4>Notes</h4><p class="muted">${esc(b.notes)}</p></div>` : ''}
      ${edit}
      ${st === 'pending' ? `<div class="bcard-actions"><button class="ghost subtle" data-card-action="cancel">Not now</button></div>` : ''}
    </details>
  </div>`;
}

document.addEventListener('click', (e) => {
  const sug = e.target.closest('[data-suggest-plan]');
  if (sug) {
    if (!state.streaming) sendMessage(`Yes, plan this call: ${sug.dataset.suggestPlan}`);
    return;
  }
  const btn = e.target.closest('[data-card-action]');
  if (!btn) return;
  const action = btn.dataset.cardAction;
  const cardEl = btn.closest('.bcard');
  if (action === 'edit') {
    const more = cardEl.querySelector('.bcard-more');
    if (more) more.open = true;
    const ed = cardEl.querySelector('.bcard-edit');
    ed?.classList.toggle('hidden');
    if (ed && !ed.classList.contains('hidden')) ed.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (action === 'save-edit') {
    saveBriefEdit(cardEl);
    return;
  }
  if (action === 'view-call') {
    const id = btn.dataset.callId;
    if (id) {
      state.panel.callId = id;
      showPanel();
      loadPanelCall(id);
    }
    return;
  }
  runCardAction(action);
});

async function saveBriefEdit(cardEl) {
  if (!state.chat || state.streaming) return;
  const get = (f) => cardEl.querySelector(`[data-f="${f}"]`)?.value ?? '';
  const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
  const brief = {
    callee: get('callee').trim(),
    to: get('to').trim(),
    purpose: get('purpose').trim(),
    goal: get('goal').trim(),
    mustAsk: lines(get('mustAsk')),
    approvedInfo: lines(get('approvedInfo')).map((line) => {
      const i = line.indexOf(':');
      return i > 0 ? { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() } : { label: 'Info', value: line };
    }),
    neverShare: lines(get('neverShare')),
    opening: get('opening').trim(),
    notes: get('notes').trim(),
  };
  try {
    const res = await fetch(`/api/chats/${state.chat.id}/brief`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ brief }) });
    const chat = await res.json();
    if (!res.ok) throw new Error(chat.error || 'Could not save');
    state.chat = chat;
    renderMessages();
  } catch (err) {
    alert(err.message);
  }
}

// ------------------------------------------------------------- app panel --

function showPanel() {
  state.panel.open = true;
  $('app-panel').classList.remove('hidden');
  $('panel-entry').classList.add('hidden');
  $('chat-wrap').classList.add('has-panel');
  if (window.innerWidth < 1440 && window.innerWidth > 960) shell.classList.add('collapsed');
}

function hidePanel(silent = false) {
  if (document.title.startsWith('On a call')) document.title = "Call 4 Me — the calls you'd rather not make, made for you";
  state.panel.open = false;
  closePanelStream();
  $('app-panel').classList.add('hidden');
  $('chat-wrap').classList.remove('has-panel');
  if (!silent) $('panel-entry').classList.add('hidden');
}

function closePanelStream() {
  if (state.panel.es) state.panel.es.close();
  state.panel.es = null;
  clearInterval(state.panel.timer);
  state.panel.timer = null;
}

function showPanelEntry(callId, text) {
  state.panel.callId = callId;
  $('panel-entry-text').textContent = text || 'Call in progress — open panel';
  $('panel-entry').classList.remove('hidden');
}
$('panel-entry-btn').addEventListener('click', () => {
  if (!state.panel.callId) return;
  showPanel();
  loadPanelCall(state.panel.callId);
});

function openPanel(callId) {
  state.panel.callId = callId;
  if (window.innerWidth <= 960) {
    // Phones: don't push a drawer up by itself — leave an entry bar above the composer.
    showPanelEntry(callId, 'Call in progress — open panel');
    return;
  }
  showPanel();
  loadPanelCall(callId);
}

$('panel-close').addEventListener('click', () => hidePanel());
$('btn-panel').addEventListener('click', () => {
  if (state.panel.open) {
    hidePanel();
    if (state.panel.callId) showPanelEntry(state.panel.callId, 'Open call panel');
  } else if (state.panel.callId) {
    showPanel();
    loadPanelCall(state.panel.callId);
  }
});

async function loadPanelCall(callId) {
  closePanelStream();
  state.panel.rec = null;
  $('panel-title').textContent = 'Call';
  $('panel-body').innerHTML = `<div class="panel-loading">Loading call…</div>`;
  let rec;
  try {
    const res = await fetch(`/api/calls/${callId}`);
    if (!res.ok) throw new Error('not found');
    rec = await res.json();
  } catch {
    $('panel-body').innerHTML = `<div class="panel-loading">That call could not be found.</div>`;
    return;
  }
  if (state.panel.callId !== callId) return;
  state.panel.rec = rec;
  renderPanel();
  const finished = ['ended', 'failed'].includes(rec.status) && rec.reportStatus === 'ready';
  if (finished && state.chat?.activeCallId === callId) refreshChatQuiet();
  if (!finished) {
    state.panel.es = new EventSource(`/api/calls/${callId}/events`);
    state.panel.es.addEventListener('update', (e) => {
      const r = JSON.parse(e.data);
      if (r.id !== state.panel.callId) return;
      state.panel.rec = r;
      if (state.panel.open) renderPanel();
      if (['ended', 'failed'].includes(r.status) && r.reportStatus === 'ready' && state.panel.es) {
        state.panel.es.close();
        state.panel.es = null;
        clearInterval(state.panel.timer);
        state.panel.timer = null;
        loadRailChats();
        // The assistant posts a note in the chat when a call ends — pick it up.
        if (state.chat?.activeCallId === callId) {
          refreshChatQuiet();
          setTimeout(refreshChatQuiet, 3500);
        }
      }
    });
  }
  state.panel.timer = setInterval(() => {
    const r = state.panel.rec;
    const el = $('panel-timer');
    if (!r || !el) return;
    const start = Date.parse(r.answeredAt || r.createdAt);
    const end = r.endedAt ? Date.parse(r.endedAt) : Date.now();
    const txt = fmtTime((end - start) / 1000);
    el.textContent = txt;
    const st = $('milo-live-state');
    if (st && /^On hold/.test(st.textContent || '')) st.textContent = `On hold ${txt}`;
    if (st && /^Talking to/.test(st.textContent || '') && !r.endedAt) {
      /* keep the name line as is */
    }
  }, 1000);
}

function transcriptItems(r) {
  return [
    ...(r.transcript || []).map((t) => ({ at: t.at, kind: 'msg', role: t.role, text: t.text })),
    ...(r.timeline || []).filter((t) => t.type === 'dtmf' || t.type === 'flag').map((t) => ({ at: t.at, kind: 'event', type: t.type, text: t.text })),
  ].sort((a, b) => (a.at < b.at ? -1 : 1));
}

function transcriptHtml(r) {
  return transcriptItems(r)
    .map((it) => {
      if (it.kind === 'event') return `<div class="chip-event ${esc(it.type)}">${it.type === 'dtmf' ? '⌨' : '⚑'} ${esc(it.text)}</div>`;
      const isAgent = it.role === 'agent';
      return `<div class="tline ${isAgent ? 'agent' : 'other'}">
        <div class="who">${isAgent ? 'Milo' : 'Other side'} · ${esc(clock(it.at))}</div>
        <div class="bubble">${esc(maskPhones(it.text))}</div></div>`;
    })
    .join('');
}

function reportCardHtml(r) {
  const rep = r.report;
  const b = r.brief || {};
  if (!rep) {
    return `<div class="report-card"><div class="muted">Writing your report…</div></div>`;
  }
  const done = rep.outcome === 'done';
  const face = done ? 'face-smile.webp' : rep.outcome === 'no_answer' ? 'face-worried.webp' : 'face-neutral.webp';
  const miloLine = done
    ? "Done. It's handled."
    : rep.outcome === 'no_answer'
      ? "They didn't pick up. That's on them, not you. Want me to try again later?"
      : "I did what I could. Here's where it stands.";
  const results = rep.results?.length ? rep.results : (rep.referenceNumbers || []).map((x) => `${x.label}: ${x.value}`);
  const refVal = rep.referenceNumbers?.[0]?.value || '';
  const loot = results
    .map((x) => {
      const copyable = refVal && x.includes(refVal);
      return `<li class="loot-row"><span class="loot-tick">✓</span><span class="loot-text">${esc(x)}</span>${copyable ? `<button class="copy-btn" data-copy="${esc(refVal)}" title="Copy">Copy</button>` : ''}</li>`;
    })
    .join('');
  const needs = rep.needsYou || [];
  const dob = needs.some((x) => /date of birth|birthday|生日/i.test(x));
  const forLines = [];
  if (rep.nextSteps?.[0]) forLines.push(rep.nextSteps[0]);
  if (dob) forLines.push(`If you call them back${refVal ? ` about ${refVal}` : ''}, have your date of birth ready.`);
  if (!forLines.length && needs.length) forLines.push(`If you call them back${refVal ? ` about ${refVal}` : ''}, they may ask for something I didn't have — be ready with it.`);
  const forYou = forLines;
  const won = results.some((x) => /credit|refund|\$/i.test(x)) || /credit|refund|\$/i.test(rep.headline || '');
  const refs = (rep.referenceNumbers || [])
    .map((x) => `<div class="ref"><div class="ref-label">${esc(x.label)}</div><div class="ref-value">${esc(x.value)}</div></div>`)
    .join('');
  return `<div class="report-card">
    ${done && won ? `<div class="loot-banner"><img class="dragon-free" src="img/milo/dragon-coins.webp" alt="" /></div>` : ''}
    <div class="report-milo">
      <img class="milo-free milo-report" src="img/milo/chibi.webp" alt="" />
      <div class="report-milo-line">${esc(miloLine)}</div>
    </div>
    ${loot ? `<ul class="loot">${loot}</ul>` : ''}
    ${forYou.length ? `<div class="for-you"><div class="for-you-label">For you</div>${forYou.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : ''}
    <details class="what-happened">
      <summary>What happened</summary>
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
          <h4>${needs.length ? 'They asked for something you didn’t share' : 'Anything that needs you'}</h4>
          ${rep.needsYou?.length ? `<ul>${rep.needsYou.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="muted">Nothing was asked that the assistant couldn’t handle.</div>`}
        </div>
      </div>
      <div class="report-meta">
        ${rep.whoSpoke ? `<span>Spoke with: <b>${esc(rep.whoSpoke)}</b></span>` : ''}
        <span>Length: <b>${fmtTime(r.durationSec || 0)}</b></span>
        <span>Called: <b>${esc(prettyPhone(r.to))}</b>${b.callee ? ` (${esc(b.callee)})` : ''}</span>
        <span>When: <b>${esc(when(r.createdAt))}</b></span>
        ${r.simulate ? `<span><b>Practice call</b> — no real phone line</span>` : ''}
        ${r.flags?.length ? `<span>Flagged live: <b>${esc(r.flags.join(' · '))}</b></span>` : ''}
      </div>
      <details class="transcript-box">
        <summary>Full transcript (${(r.transcript || []).length} lines)</summary>
        <div class="transcript">${transcriptHtml(r)}</div>
      </details>
    </details>
  </div>`;
}

function repName(r) {
  const lines = (r.transcript || []).filter((t) => t.role === 'other');
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /\b(?:this is|I'm|I am)\s+([A-Z][a-z]+)/.exec(lines[i].text || '');
    if (m && !/calling|northstar|sorry/i.test(m[1])) return m[1];
  }
  return '';
}

function miloLive(r, ended, waiting) {
  const flags = r.flags || [];
  const last = flags[flags.length - 1] || '';
  if (ended) {
    if (r.reportStatus === 'working') return { walk: 'idle', mood: 'neutral', line: 'Writing it up for you…', state: 'Wrapping up' };
    return { walk: 'idle', mood: 'neutral', line: 'All done.', state: 'Call ended' };
  }
  if (r.status === 'dialing' || r.status === 'ringing') return { walk: 'run', mood: 'smile', line: "Okay, I've got this. You can go make tea.", state: r.status === 'dialing' ? 'Dialing…' : 'Ringing…' };
  if (last && /birth|date of birth/i.test(last)) return { walk: 'idle', mood: 'worried', line: "They asked for your birthday. I didn't share it.", state: 'On the line' };
  if (last) return { walk: 'idle', mood: 'worried', line: "They asked for something you didn't approve. I didn't share it.", state: 'On the line' };
  if (waiting) return { walk: 'idle', mood: 'neutral', line: "Still on hold. I'm not going anywhere.", state: 'On hold' };
  const who = repName(r);
  return { walk: 'run', mood: 'smile', line: "I've got this.", state: who ? `Talking to ${who}` : 'On the line' };
}

function renderPanel() {
  const r = state.panel.rec;
  if (!r) return;
  const ended = ['ended', 'failed'].includes(r.status);
  const ready = r.reportStatus === 'ready' && r.report;
  const b = r.brief || {};
  $('panel-title').textContent = ready ? 'Call report' : ended ? 'Call ended' : r.simulate ? 'Simulated call' : 'Live call';
  const body = $('panel-body');
  if (ready) {
    document.title = 'Call report · Call 4 Me';
    body.innerHTML = reportCardHtml(r);
    body.scrollTop = 0;
    return;
  }
  const waiting = r.status === 'in_progress' && /^Waiting/i.test(r.statusDetail || '');
  let statusText = r.statusDetail || 'Dialing…';
  if (ended && r.reportStatus === 'working') statusText = 'Call ended — writing your report…';
  if (ended && r.reportStatus === 'failed') statusText = 'Call ended — report could not be written';
  const items = transcriptItems(r);
  const nearBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 120;
  const ml = miloLive(r, ended, waiting);
  const face = { neutral: 'face-neutral.webp', smile: 'face-smile.webp', worried: 'face-worried.webp' }[ml.mood];
  document.title = ended ? 'Call report · Call 4 Me' : 'On a call… · Call 4 Me';
  body.innerHTML = `<div class="plive">
    <div class="plive-top ${esc(ml.mood)}">
      <div class="milo-walk ${ml.walk}"></div>
      <div class="plive-main">
        <div class="live-status"><span class="dot ${ended ? 'ended' : waiting ? 'waiting' : ''}"></span><span id="milo-live-state">${esc(ml.state)}</span></div>
        <div class="milo-live-line">${esc(ml.line)}</div>
      </div>
      <div class="timer" id="panel-timer">${fmtTime(r.endedAt ? r.durationSec : (Date.now() - Date.parse(r.answeredAt || r.createdAt)) / 1000)}</div>
      ${ended ? '' : `<button class="danger sm" id="panel-hangup">End call</button>`}
    </div>
    <div class="transcript" id="panel-transcript">${
      items.length ? transcriptHtml(r) : `<div class="muted" style="text-align:center;margin:auto">${r.status === 'dialing' || r.status === 'ringing' ? 'Waiting for someone to pick up…' : 'Listening…'}</div>`
    }</div>
    <div class="live-foot muted">${r.simulate ? 'Practice call — no real phone line, no cost.' : 'Live transcript · Milo says it is an AI calling on your behalf · transcribed for your report'}</div>
  </div>`;
  if (nearBottom) {
    const tr = $('panel-transcript');
    if (tr) tr.scrollTop = tr.scrollHeight;
  }
}

$('panel-body').addEventListener('click', async (e) => {
  if (!e.target.closest('#panel-hangup')) return;
  const id = state.panel.callId;
  if (!id) return;
  e.target.disabled = true;
  try {
    await fetch(`/api/calls/${id}/hangup`, { method: 'POST' });
  } catch {}
});

// -------------------------------------------------------- full-page report --

async function loadReportPage(id) {
  closeReportStream();
  state.report.callId = id;
  state.report.rec = null;
  $('report-body').innerHTML = `<div class="report-card"><div class="muted">Loading…</div></div>`;
  let rec;
  try {
    const res = await fetch(`/api/calls/${id}`);
    if (!res.ok) throw new Error('not found');
    rec = await res.json();
  } catch {
    $('report-body').innerHTML = `<div class="report-card"><div class="muted">That call could not be found.</div></div>`;
    return;
  }
  state.report.rec = rec;
  $('report-body').innerHTML = reportCardHtml(rec);
  const back = $('btn-back-chat');
  if (rec.chatId) {
    back.href = `#/chat/${rec.chatId}`;
    back.classList.remove('hidden');
  } else {
    back.classList.add('hidden');
  }
  if (!(['ended', 'failed'].includes(rec.status) && rec.reportStatus === 'ready')) {
    state.report.es = new EventSource(`/api/calls/${id}/events`);
    state.report.es.addEventListener('update', (e) => {
      const r = JSON.parse(e.data);
      if (r.id !== state.report.callId) return;
      state.report.rec = r;
      $('report-body').innerHTML = reportCardHtml(r);
      if (['ended', 'failed'].includes(r.status) && r.reportStatus === 'ready') closeReportStream();
    });
  }
}
function closeReportStream() {
  if (state.report.es) state.report.es.close();
  state.report.es = null;
}
$('btn-ask-again').addEventListener('click', () => {
  const id = state.report.callId;
  if (id) startChatWith(`Call them again — use the plan from call ${id}.`);
});

// --------------------------------------------------------------- history --

async function loadHistory() {
  const box = $('history-list');
  box.innerHTML = `<div class="history-empty">Loading…</div>`;
  try {
    const { calls } = await (await fetch('/api/calls')).json();
    if (!calls?.length) {
      box.innerHTML = `<div class="history-empty quest-empty">
        <img class="dragon-coins" src="img/milo/dragon-coins.webp" alt="" />
        <b>No calls yet.</b>
        <span>Want to try a practice call?</span>
        <div><button class="primary" id="try-practice">Try a practice call</button></div>
      </div>`;
      $('try-practice')?.addEventListener('click', () => startChatWith('Let\'s do a practice call to Northstar Internet about my internet dropping out.'));
      return;
    }
    let html = '';
    let lastDay = '';
    for (const c of calls) {
      const d = dayLabel(c.createdAt);
      if (d !== lastDay) {
        html += `<div class="history-day">${esc(d)}</div>`;
        lastDay = d;
      }
      html += callItem(c);
    }
    box.innerHTML = html;
  } catch (e) {
    box.innerHTML = `<div class="history-empty"><b>Couldn't load calls</b>${esc(e.message)}</div>`;
  }
}

// -------------------------------------------------------------- settings --

async function loadSettings() {
  const msg = $('settings-msg');
  msg.textContent = '';
  msg.className = 'settings-msg';
  try {
    const s = await (await fetch('/api/settings')).json();
    const providerName = { fireworks: 'Fireworks Nexus', anthropic: 'Anthropic', openai: 'OpenAI' }[s.llm.provider] || s.llm.provider;
    const shortModel = (s.llm.model || '').split('/').pop();
    $('settings-status').innerHTML = `
      <div class="status-card">
        <div class="sc-label">Phone service · Twilio</div>
        <div class="sc-value"><span class="sdot ${s.twilio.connected ? 'ok' : 'off'}"></span>${s.twilio.connected ? 'Connected' : 'Not connected'}</div>
        <div class="sc-sub">${s.twilio.connected ? `Calling from ${esc(prettyPhone(s.twilio.phoneNumber || s.twilio.phonePretty))}` : 'Add your Account SID, auth token and number below.'}</div>
      </div>
      <div class="status-card">
        <div class="sc-label">Assistant's brain</div>
        <div class="sc-value"><span class="sdot ok"></span>${esc(providerName)}</div>
        <div class="sc-sub">Model: ${esc(shortModel)}</div>
      </div>
      <div class="status-card">
        <div class="sc-label">Public address</div>
        <div class="sc-value"><span class="sdot ${s.publicBaseUrl ? 'ok' : 'off'}"></span>${s.publicBaseUrl ? 'Tunnel ready' : 'Not set'}</div>
        <div class="sc-sub">${s.publicBaseUrl ? `<button type="button" class="linkish" id="sc-url" data-url="${esc(s.publicBaseUrl)}" title="${esc(s.publicBaseUrl)}">Show tunnel address</button>` : 'Real calls need an https tunnel to this computer.'}</div>
      </div>`;

    $('s-name').value = s.userName || '';
    $('s-sid').value = '';
    $('s-sid').placeholder = s.twilio.accountSidSet ? `${s.twilio.accountSid} — leave blank to keep` : 'AC…';
    $('h-sid').textContent = s.twilio.accountSidSet ? `Saved: ${s.twilio.accountSid}` : 'From the Twilio console home page.';
    $('s-token').value = '';
    $('s-token').placeholder = s.twilio.authTokenSet ? '•••••••• saved — leave blank to keep' : 'Paste your auth token';
    $('h-token').textContent = s.twilio.authTokenSet ? 'A token is saved. Type a new one only to replace it.' : 'Saved on this computer; never shown again.';
    $('s-phone').value = '';
    $('s-phone').placeholder = s.twilio.phoneNumber ? `${prettyPhone(s.twilio.phoneNumber)} — leave blank to keep` : '+1 332 237 2143';
    $('s-public').value = '';
    $('s-public').placeholder = s.publicBaseUrl ? 'Tunnel address saved — leave blank to keep' : 'https://your-tunnel.trycloudflare.com';
    $('s-hotline').value = '';
    $('s-hotline').placeholder = s.demo.hotlineNumber ? `${prettyPhone(s.demo.hotlineNumber)} — leave blank to keep` : 'Same as the number above';
    $('s-company').value = s.demo.company || '';
    const langSel = $('s-lang');
    if (langSel) {
      langSel.innerHTML = (s.languages || []).map((l) => `<option value="${esc(l.code)}">${esc(l.name)}</option>`).join('');
      langSel.value = s.callLanguage || 'en-US';
    }
  } catch (e) {
    msg.textContent = '';
    msg.textContent = "Couldn't load settings: " + e.message;
    msg.className = 'settings-msg err';
  }
}

$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('settings-msg');
  msg.textContent = 'Saving…';
  msg.className = 'settings-msg info';
  const payload = {
    userName: $('s-name').value.trim(),
    twilioAccountSid: $('s-sid').value.trim(),
    twilioAuthToken: $('s-token').value.trim(),
    twilioPhoneNumber: $('s-phone').value.trim() || undefined,
    publicBaseUrl: $('s-public').value.trim() || undefined,
    demoHotlineNumber: $('s-hotline').value.trim() || undefined,
    demoCompany: $('s-company').value.trim(),
    callLanguage: $('s-lang') ? $('s-lang').value : undefined,
  };
  try {
    const res = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save');
    await loadSettings();
    await loadHealth();
    msg.textContent = 'Saved — changes are live.';
    msg.className = 'settings-msg ok';
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'settings-msg err';
  }
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('#sc-url');
  if (!b) return;
  const url = b.dataset.url;
  b.textContent = b.textContent === url ? 'Show tunnel address' : url;
});

$('btn-test-twilio').addEventListener('click', async () => {
  const msg = $('settings-msg');
  msg.textContent = 'Asking Twilio…';
  msg.className = 'settings-msg info';
  try {
    const res = await fetch('/api/settings/test-twilio', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      msg.textContent = `Twilio answered: account ${data.status || 'active'}. Save first if you just typed new details.`;
      msg.className = 'settings-msg ok';
    } else {
      msg.textContent = `Twilio says no: ${data.error}`;
      msg.className = 'settings-msg err';
    }
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'settings-msg err';
  }
});

// ------------------------------------------------------------------ boot --

// Milo says hi (rotates a little), and answers when you click her.
function miloGreeting() {
  const line = $('milo-hello-line');
  const sub = $('milo-hello-sub');
  if (!line || !sub) return;
  const first = !sessionStorage.getItem('milo-met');
  sessionStorage.setItem('milo-met', '1');
  if (!first) {
    line.textContent = 'Hi again.';
    sub.textContent = 'Anything weighing on you today?';
  }
}
const MILO_TIME_LINES = {
  morning: ['Morning. Coffee first, calls second?', "Morning. What's on your plate today?"],
  afternoon: ['Afternoon. Want to clear one call off the list?', 'Good afternoon. Anything weighing on you?'],
  evening: ['Evening. Anything I can take off your plate?', "Long day? Let's make one call easier."],
  night: ['Still up? I can take that call off your plate tomorrow.', "Late night. Tell me what's on your mind — I'll call in the morning."],
};
function timeOfDay() {
  const h = new Date().getHours();
  return h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'night';
}
function miloIdleLoop() {
  const delay = 20000 + Math.random() * 20000;
  setTimeout(() => {
    const chibi = document.querySelector('#milo-hello .flora-hero');
    if (chibi && !document.hidden && !document.getElementById('view-home').classList.contains('hidden')) {
      chibi.classList.add('hop');
      setTimeout(() => chibi.classList.remove('hop'), 900);
    }
    miloIdleLoop();
  }, delay);
}
let toastTimer = null;
function miloSays(text) {
  const t = $('milo-toast');
  if (!t) return;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}
let lineIdx = 0;
$('milo-hello')?.addEventListener('click', () => {
  const pool = lineIdx % 2 === 0 ? MILO_LINES : MILO_TIME_LINES[timeOfDay()];
  miloSays(pool[Math.floor(lineIdx / 2) % pool.length]);
  lineIdx++;
});
miloGreeting();
miloIdleLoop();

// Copy buttons (ticket numbers on the report)
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  const val = btn.dataset.copy;
  btn.textContent = 'Copied ✓';
  btn.classList.add('copied');
  miloSays(`Copied ${val}.`);
  setTimeout(() => {
    btn.textContent = 'Copy';
    btn.classList.remove('copied');
  }, 1800);
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(val);
    else throw new Error('no clipboard');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = val;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
});

renderQuickPrompts();
router();
loadHealth();
