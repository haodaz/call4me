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
  if (route !== 'chat') $('view-chat')?.classList.remove('newchat');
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
    showNewChat();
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

// Milo's card in the sidebar + nav badges: little real numbers from calls and to-dos.
async function loadStats() {
  try {
    const st = await (await fetch('/api/stats')).json();
    state.stats = st;
    const mins = Math.round((st.holdSec || 0) / 60);
    const fill = $('milo-bar-fill');
    const lab = $('milo-bar-label');
    if (fill) fill.style.width = `${Math.min(100, st.holdSec ? Math.max(6, (st.holdSec / 3600) * 100) : 0)}%`;
    if (lab) lab.textContent = st.holdSec ? `Hold music I sat through: ${mins || '<1'} min` : 'Ready when you are';
    const bc = $('nav-badge-calls');
    const bw = $('nav-badge-waiting');
    if (bc) bc.textContent = st.calls ? String(st.calls) : '';
    if (bw) bw.textContent = st.waiting ? String(st.waiting) : '';
  } catch {}
  return state.stats || {};
}
window.addEventListener('hashchange', loadStats);

// ------------------------------------------------------------------- home --

// New chat: a blank page to start one new call — small Milo, one line, one big input.
function showNewChat() {
  state.chatId = null;
  state.chat = null;
  showMain('chat');
  $('view-chat').classList.add('newchat');
  $('chat-title').textContent = 'New conversation';
  document.title = 'New conversation · Call 4 Me';
  $('chat-msgs').innerHTML = `<div class="newchat">
      <div class="newchat-milo">
        <span class="spark s1">✦</span><span class="spark s2">♥</span><span class="spark s3">✦</span><span class="spark s4">✧</span>
        <img class="milo-free milo-newchat" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" data-milo="emptyChat" data-milo-pop="below" />
      </div>
      <h2>Hi, it's me, Milo.</h2>
      <p class="muted">Tell me who to call and what you need. Nothing goes out until you say yes.</p>
      <div class="chips">${QUICK.map((q, i) => `<button class="chip" data-newchat-quick="${i}">${esc(q.label)}</button>`).join('')}</div>
    </div>`;
  wireMilo($('chat-msgs'));
  setBusy(false);
  $('chat-input').placeholder = 'Tell Milo what\'s going on…';
  $('chat-input').focus();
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
  const rp = e.target.closest('[data-reply]');
  if (rp) {
    if (!state.streaming) sendMessage(rp.dataset.reply);
    return;
  }
  const nq = e.target.closest('[data-newchat-quick]');
  if (nq) {
    const inp = $('chat-input');
    inp.value = QUICK[Number(nq.dataset.newchatQuick)].text;
    autoGrow();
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
  let calls = [];
  let openFollowups = [];
  let chats = [];
  let stats = {};
  try {
    const [cRes, pRes, chRes, sRes] = await Promise.all([
      fetch('/api/calls').then((r) => r.json()),
      fetch('/api/profile').then((r) => r.json()),
      fetch('/api/chats').then((r) => r.json()),
      fetch('/api/stats').then((r) => r.json()),
    ]);
    calls = cRes.calls || [];
    openFollowups = pRes.openFollowups || [];
    chats = chRes.chats || [];
    stats = sRes || {};
  } catch {}
  renderHomeGreeting(openFollowups.length, calls.length);
  renderToday(openFollowups, calls);
  renderStats(stats);
  renderCallCards($('home-cards'), calls.slice(0, 5), { empty: 'practice' });
  renderConvs(chats);
  // After a call result is in: Milo hops once and says the success line.
  const last = calls[0];
  if (last && last.outcome === 'done' && !sessionStorage.getItem(`milo-done-${last.id}`)) {
    sessionStorage.setItem(`milo-done-${last.id}`, '1');
    setTimeout(() => {
      const el = document.querySelector('#milo-hello [data-milo]');
      if (el && !document.hidden) miloReact(el, 'home', "Done. It's handled.");
    }, 700);
  }
}

function greetWord() {
  return { morning: 'Good morning.', afternoon: 'Good afternoon.', evening: 'Good evening.', night: 'Still up?' }[timeOfDay()] || 'Hi.';
}

function renderHomeGreeting(waiting, callsN) {
  const g = $('hero-greet');
  if (g) g.textContent = greetWord();
  const line = $('milo-hello-line');
  if (!line) return;
  const nw = ['', 'One thing is', 'Two things are', 'Three things are', 'Four things are'][waiting] || `${waiting} things are`;
  line.textContent = waiting > 0 ? `“${nw} waiting on you. Want to look?”` : callsN > 0 ? '“All clear. Who should I call next?”' : "“Who's ruining your day? I'll call them.”";
}

function deskNextLine(text) {
  if (/credit|refund|\$/i.test(text)) return 'Milo can call Northstar to check the credit';
  if (/technician|be home|visit|appointment/i.test(text)) return 'Milo can call to confirm the technician';
  if (/bill/i.test(text)) return 'Milo can call about the bill';
  return 'Milo can take care of this for you';
}

function renderToday(openFollowups, calls) {
  const box = $('today-card');
  if (!box) return;
  const n = openFollowups.length;
  const big = n ? `${n} ${n === 1 ? 'thing' : 'things'} waiting` : 'All clear';
  const first = n ? maskPhones(openFollowups[0].text) : calls.length ? 'Nothing on your plate. Nice.' : 'Tell Milo the call you keep putting off.';
  const next = openFollowups.find((f) => /credit|refund|\$|technician|bill/i.test(f.text));
  box.innerHTML = `
    <img class="today-art" src="img/milo/dragon-coins.webp" alt="" data-milo="home" data-milo-pop="below" />
    <div class="today-body">
      <div class="today-eyebrow">Today</div>
      <div class="today-big">${esc(big)}</div>
      <div class="today-small">${esc(first)}</div>
      ${next ? `<div class="today-next"><span>${esc(deskNextLine(next.text))}</span><button class="today-ask" data-desk-ask="${esc(next.text)}">Ask Milo</button></div>` : ''}
      <a class="today-btn" href="${n ? '#/profile' : '#/chat/new'}">${n ? 'Take a look' : 'Start a call'} <span aria-hidden="true">→</span></a>
    </div>`;
  wireMilo(box);
}

function renderStats(st) {
  const box = $('home-stats');
  if (!box) return;
  const calls = st.calls || 0;
  const sec = st.holdSec || 0;
  const hold = sec >= 60 ? `${Math.round(sec / 60)}<small>min</small>` : sec ? `${sec}<small>sec</small>` : '';
  const won = st.wonBack || 0;
  const ic = {
    calls: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
    hold: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    won: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.4-.9-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2.1-.6-2.5-1.5M12 6.5v1.5M12 16v1.5"/></svg>',
  };
  box.innerHTML = `
    <a class="stat-tile" href="#/history"><div class="stat-eyebrow">${ic.calls} Calls made</div>${calls ? `<div class="stat-num">${calls}</div><div class="stat-sub">${calls === 1 ? 'one call off your plate' : `${calls} calls off your plate`}</div>` : '<div class="stat-zero">No calls yet</div><div class="stat-sub">Your first one is on me.</div>'}</a>
    <div class="stat-tile"><div class="stat-eyebrow">${ic.hold} Hold time I sat through</div>${hold ? `<div class="stat-num">${hold}</div><div class="stat-sub">of hold music, so you didn't have to</div>` : '<div class="stat-zero">Nothing yet</div><div class="stat-sub">I don\'t mind the music.</div>'}</div>
    <div class="stat-tile"><div class="stat-eyebrow">${ic.won} Won back</div>${won ? `<div class="stat-num">$${won % 1 ? won.toFixed(2) : won}</div><div class="stat-sub">in credits and refunds</div>` : '<div class="stat-zero">$0 so far</div><div class="stat-sub">I love a good refund.</div>'}</div>`;
}

// A collectible call card (home strip + history grid): art by outcome, brand, what came of it, stars, Done stamp.
function callCardHtml(c) {
  const brand = (c.callee || 'Call').split(/\s+/)[0];
  const sub = (c.shortHeadline || c.headline || c.purpose || '').replace(new RegExp(`^${brand}\\s*[·:-]?\\s*`, 'i'), '');
  const money = (c.wonBack || 0) > 0;
  const fail = c.outcome === 'no_answer' || c.outcome === 'not_done' || c.status === 'failed';
  const art = money ? 'dragon-coins.webp' : fail ? 'face-worried.webp' : 'face-smile.webp';
  const tone = money ? 'gold' : fail ? 'dusk' : 'rose';
  const stars = c.stars ?? (c.outcome === 'done' ? 3 : c.outcome === 'partial' ? 2 : c.outcome ? 1 : 0);
  const stamp = c.outcome === 'done' ? 'Done' : c.outcome === 'partial' ? 'Partly' : c.outcome === 'no_answer' ? 'No answer' : c.outcome === 'not_done' ? 'Not yet' : c.status === 'in_progress' ? 'Live' : '';
  return `<a class="ccard tone-${tone}${money ? ' money' : ''}" href="#/call/${esc(c.id)}">
    <div class="ccard-in">
      <div class="ccard-art"><img src="img/milo/${art}" alt="" /></div>
      <div class="ccard-body">
        <div class="ccard-brand">${esc(brand)}${c.simulate ? '<span class="ccard-tag">Practice</span>' : ''}</div>
        <div class="ccard-sub">${esc(sub || 'Call')}</div>
        <div class="ccard-foot"><span class="ccard-stars">${'★'.repeat(stars)}<i>${'★'.repeat(Math.max(0, 3 - stars))}</i></span>${stamp ? `<span class="ccard-stamp s-${esc(c.outcome || c.status)}">${esc(stamp)}</span>` : ''}</div>
      </div>
      <div class="ccard-glare"></div>
    </div>
  </a>`;
}

function renderCallCards(box, calls, { empty } = {}) {
  if (!box) return;
  if (!calls.length) {
    box.innerHTML =
      empty === 'practice'
        ? `<button class="ccard ccard-try" id="try-practice-card"><div class="ccard-in"><div class="ccard-art"><img src="img/milo/chibi.webp" alt="" /></div><div class="ccard-body"><div class="ccard-brand">Try a practice call</div><div class="ccard-sub">Free. Nothing real is dialed.</div></div><div class="ccard-glare"></div></div></button>`
        : '';
    $('try-practice-card')?.addEventListener('click', () => startChatWith("Let's do a practice call to Northstar Internet about my internet dropping out."));
  } else {
    box.innerHTML = calls.map(callCardHtml).join('');
  }
  wireTilt(box);
}

// Cards lean toward the pointer and catch the light (HoloCard idea).
function wireTilt(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('.ccard').forEach((el) => {
    if (el.dataset.tilt) return;
    el.dataset.tilt = '1';
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--rx', `${((0.5 - y) * 12).toFixed(2)}deg`);
      el.style.setProperty('--ry', `${((x - 0.5) * 14).toFixed(2)}deg`);
      el.style.setProperty('--px', `${(x * 100).toFixed(1)}%`);
      el.style.setProperty('--py', `${(y * 100).toFixed(1)}%`);
      el.classList.add('on');
    });
    el.addEventListener('pointerleave', () => {
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
      el.classList.remove('on');
    });
  });
}

function renderConvs(chats) {
  const wrap = $('home-convs-wrap');
  const box = $('home-convs');
  if (!wrap || !box) return;
  const list = (chats || []).filter((c) => c.count > 0).slice(0, 2);
  wrap.hidden = !list.length;
  box.innerHTML = list
    .map((c) => `<a class="conv-card" href="#/chat/${esc(c.id)}"><div class="conv-title">${esc(maskPhones(c.title))}</div><div class="conv-sub">${esc(when(c.updatedAt))} · ${c.count} message${c.count === 1 ? '' : 's'}</div></a>`)
    .join('');
}

// kept for old callers
function renderDesk() {}

document.addEventListener('click', async (e) => {
  const done = e.target.closest('[data-desk-done]');
  if (done) {
    done.disabled = true;
    try {
      await fetch(`/api/profile/followups/${done.dataset.deskDone}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'done' }) });
    } catch {}
    loadHome();
    return;
  }
  const ask = e.target.closest('[data-desk-ask]');
  if (ask) {
    startChatWith(`Can you take care of this for me? ${ask.dataset.deskAsk}`);
  }
});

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
          (f) => `<div class="todo-row check-row">
            <button class="check-box" data-todo-done="${esc(f.id)}" aria-label="Mark done"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></button>
            <span class="todo-text">${esc(maskPhones(f.text))}</span>
            <button class="row-x" data-todo-remove="${esc(f.id)}" title="Remove" aria-label="Remove">×</button>
          </div>`
        )
        .join('')
    : `<div class="nb-empty">Nothing waiting. Nice.</div>`;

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
    <div class="nb-grid">
      <div class="notebook">
        <h3 class="nb-h">What I know about you</h3>
        <div class="nb-facts">${factsHtml}</div>
        <form id="profile-add" class="profile-add nb-add" autocomplete="off">
          <select id="pa-type" aria-label="What kind of note">
            <option value="fact:person">About me</option>
            <option value="fact:preference">Preference</option>
            <option value="fact:account">Account</option>
            <option value="fact:rule">Rule (never share)</option>
            <option value="fact:situation">Situation</option>
            <option value="followup">To-do</option>
          </select>
          <input id="pa-text" maxlength="240" placeholder="Something to remember…" />
          <button class="primary" type="submit">Add</button>
        </form>
        <img class="nb-milo" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" data-milo="about" data-milo-pop="above" />
      </div>
      <div class="waiting-card">
        <h3 class="nb-h">Waiting on you</h3>
        ${todoHtml}
        ${closedHtml}
      </div>
    </div>`;
  wireMilo(box);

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
    done.closest('.todo-row')?.classList.add('ticked');
    await new Promise((r) => setTimeout(r, 550));
    await fetch(`/api/profile/followups/${done.dataset.todoDone}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'done' }) });
    loadProfile();
    loadStats();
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
  $('view-chat').classList.remove('newchat');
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
  'Checked details': '确认了信息',
  'Offered replies': '给了快捷回复',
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

function replyChipsHtml(replies) {
  return `<div class="reply-chips">${(replies || []).map((r) => `<button type="button" class="chip reply-chip" data-reply="${esc(r.send || r.label)}">${esc(r.label)}</button>`).join('')}</div>`;
}

function confirmCardHtml(card) {
  const items = (card.items || []).map((x) => `<span class="confirm-chip">${esc(maskPhones(x))}</span>`).join('');
  const q = card.question ? `<div class="ai-text ai-bubble confirm-q">${esc(card.question)}</div>` : '';
  return `${q}<div class="confirm-card" data-card="confirm">
    ${items ? `<div class="confirm-items">${items}</div>` : `<div class="confirm-head"><b>${esc(maskPhones(card.company || ''))}</b></div>`}
    ${replyChipsHtml(card.replies)}
  </div>`;
}

function choicesCardHtml(card) {
  return `<div class="choices-card" data-card="choices">${replyChipsHtml(card.replies)}</div>`;
}

function cardHtml(c) {
  if (!c) return '';
  if (c.kind === 'brief') return briefCardHtml(c);
  if (c.kind === 'suggestions') return suggestionCardHtml(c);
  if (c.kind === 'confirm') return confirmCardHtml(c);
  if (c.kind === 'choices') return choicesCardHtml(c);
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

// One idea per bubble: paragraphs (blank line between) become separate bubbles.
// A single paragraph with two sentences still becomes two bubbles: human beat, then the question.
function splitBubbles(text) {
  let parts = String(text || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && !/[✓•]/.test(parts[0]) && parts[0].length > 30) {
    const m = /^(.{10,80}?[。！？!?])\s*(\S[\s\S]{3,})$/.exec(parts[0]);
    if (m) parts = [m[1], m[2]];
  }
  // A tiny fragment ("从周一到现在？") joins the next sentence instead of floating alone.
  const merged = [];
  for (const p of parts) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && prev.length < 10 && !/[✓•]/.test(p)) merged[merged.length - 1] = `${prev}${p}`;
    else merged.push(p);
  }
  return merged;
}
function bubblesHtml(text) {
  const parts = splitBubbles(text);
  if (!parts.length) return '';
  return parts.map((p) => `<div class="ai-text ai-bubble">${md(p)}</div>`).join('');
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
        if (s.type === 'text') return bubblesHtml(s.text);
        if (s.type === 'tool') return toolPillHtml(s);
        if (s.type === 'card') return cardHtml((m.cards || [])[s.index]);
        return '';
      })
      .join('');
  } else {
    const tools = (m.toolCalls || []).map(toolPillHtml).join('');
    const cards = (m.cards || []).map(cardHtml).join('');
    const text = bubblesHtml(m.text);
    inner = tools + text + cards;
  }
  if (!inner.trim()) return '';
  const note = m.kind === 'call_note' ? ' call-note' : '';
  return `<div class="msg assistant${note}"${m.at ? ` data-at="${esc(m.at)}"` : ''}>
    ${miloAvatar('', moodForText(m.text || ''))}
    <div class="ai-body"><div class="ai-name">Milo</div>${inner}</div>
  </div>`;
}

// After a call: bubble → dots → ticked list → dots → the one small thing.
function staggerNotes(box) {
  box.querySelectorAll('.msg.call-note').forEach((mEl) => {
    const at = Date.parse(mEl.dataset.at || '');
    if (!at || Date.now() - at > 20000) return;
    const bubbles = [...mEl.querySelectorAll('.ai-bubble')];
    bubbles.forEach((b, i) => {
      if (i === 0) return;
      b.classList.add('waiting');
      const dots = document.createElement('div');
      dots.className = 'typing-dots';
      dots.innerHTML = '<span></span><span></span><span></span>';
      b.parentElement.insertBefore(dots, b);
      setTimeout(() => {
        dots.remove();
        b.classList.remove('waiting');
      }, 650 + (i - 1) * 800);
    });
  });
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
      <img class="milo-free milo-empty" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" data-milo="emptyChat" />
      <h2>Hi, I'm Milo.</h2>
      <p class="muted">Tell me what's going on — I'll take care of the call.</p>
      <div class="chips">
        ${QUICK.map((q, i) => `<button class="chip" data-quick="${i}">${esc(q.label)}</button>`).join('')}
      </div>
    </div>`;
    return;
  }
  box.innerHTML = chat.messages.map(messageEl).join('');
  wireMilo(box);
  staggerNotes(box);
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
    parts: [],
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

// Live reply = a little stage: text types out letter by letter (~22 ms), a pause with dots before each
// new bubble and before a card, tool chips appear in order. Click Milo's reply to finish typing.
function makeStage(live) {
  const st = { segs: [], running: false, done: null, fast: false, pills: new Map(), pending: new Map() };
  const sleep = (ms) => new Promise((r) => setTimeout(r, st.fast ? 0 : ms));
  const dotsFor = async (ms = 650) => {
    const d = document.createElement('div');
    d.className = 'typing-dots';
    d.innerHTML = '<span></span><span></span><span></span>';
    live.bodyEl.insertBefore(d, live.errEl);
    scrollBottom();
    await sleep(ms);
    d.remove();
  };
  live.el.addEventListener('click', () => {
    st.fast = true;
  });
  let bubbles = 0;
  async function typeText(seg) {
    let el = null;
    let shown = 0; // chars of seg.full already placed in finished bubbles + current
    let bubbleStart = 0;
    const newBubble = async () => {
      if (bubbles > 0) await dotsFor();
      el = document.createElement('div');
      el.className = 'ai-text ai-bubble typing';
      live.bodyEl.insertBefore(el, live.errEl);
      bubbles++;
    };
    while (true) {
      const full = seg.full;
      if (shown < full.length) {
        const rest = full.slice(shown);
        const br = /^\n\s*\n/.exec(rest);
        if (br) {
          if (el) {
            el.innerHTML = md(full.slice(bubbleStart, shown).trim());
            el.classList.remove('typing');
          }
          el = null;
          shown += br[0].length;
          bubbleStart = shown;
          continue;
        }
        if (!el) {
          if (!rest.trim()) {
            shown = full.length;
            continue;
          }
          await newBubble();
        }
        const step = st.fast ? rest.length : Math.max(1, Math.ceil(rest.length / 120));
        let take = rest.slice(0, step);
        const cut = take.search(/\n\s*\n/);
        if (cut > 0) take = take.slice(0, cut);
        shown += take.length;
        el.textContent = full.slice(bubbleStart, shown).trimStart();
        scrollBottom();
        await sleep(22);
      } else if (seg.closed) {
        if (el) {
          el.innerHTML = md(full.slice(bubbleStart).trim());
          el.classList.remove('typing');
        }
        return;
      } else {
        await new Promise((r) => setTimeout(r, 40));
      }
    }
  }
  async function run() {
    if (st.running) return;
    st.running = true;
    while (st.segs.length) {
      const seg = st.segs[0];
      if (seg.type === 'text') await typeText(seg);
      else if (seg.type === 'pill') {
        const pill = liveInsertBeforeErr(
          live,
          `<div class="tool-pill running" data-tool-id="${esc(seg.id)}"><span class="tool-ico"><span class="spin"></span></span><span class="tool-label">${esc(seg.name)}…</span><span class="tool-sum"></span></div>`
        );
        st.pills.set(seg.id, pill);
        if (st.pending.has(seg.id)) finishPill(seg.id, st.pending.get(seg.id));
        scrollBottom();
      } else if (seg.type === 'card') {
        if (seg.card.kind === 'brief' || seg.card.kind === 'confirm') await dotsFor(seg.card.kind === 'brief' ? 750 : 600);
        liveInsertBeforeErr(live, cardHtml(seg.card));
        wireMilo(live.bodyEl);
        scrollBottom(true);
      }
      st.segs.shift();
    }
    st.running = false;
    if (st.done) {
      const fn = st.done;
      st.done = null;
      fn();
    }
  }
  function finishPill(id, d) {
    const pill = st.pills.get(id);
    if (!pill) {
      st.pending.set(id, d);
      return;
    }
    pill.className = 'tool-pill ' + (d.ok === false ? 'err' : 'ok');
    pill.querySelector('.tool-ico').textContent = d.ok === false ? '!' : '✓';
    const zh = chatIsZh();
    pill.querySelector('.tool-label').textContent = (zh && TOOL_ZH[d.label]) || d.label || d.name;
    pill.querySelector('.tool-sum').textContent = maskPhones((zh && TOOL_SUM_ZH[d.summary]) || d.summary || '');
  }
  const closeText = () => {
    const last = st.segs[st.segs.length - 1];
    if (last && last.type === 'text') last.closed = true;
  };
  return {
    text(t) {
      const last = st.segs[st.segs.length - 1];
      if (last && last.type === 'text' && !last.closed) last.full += t;
      else st.segs.push({ type: 'text', full: t, closed: false });
      // the first word of a reply removes the thinking dots
      live.bodyEl.querySelector('.ai-thinking')?.remove();
      run();
    },
    pill(id, name) {
      closeText();
      live.bodyEl.querySelector('.ai-thinking')?.remove();
      st.segs.push({ type: 'pill', id, name });
      run();
    },
    pillDone: finishPill,
    card(card) {
      closeText();
      live.bodyEl.querySelector('.ai-thinking')?.remove();
      st.segs.push({ type: 'card', card });
      run();
    },
    finish(fn) {
      closeText();
      if (!st.running && !st.segs.length) fn();
      else st.done = fn;
      run();
    },
  };
}

function makeHandlers(live, { skipUser = false } = {}) {
  const stage = makeStage(live);
  return {
    user: (d) => {
      if (skipUser) return;
      // Card actions add the person's line after Milo's live bubble exists: put it before.
      live.el.insertAdjacentHTML('beforebegin', messageEl({ role: 'user', text: d.message.text }));
    },
    delta: (d) => stage.text(d.text),
    tool_start: (d) => stage.pill(d.id, d.name),
    tool_end: (d) => stage.pillDone(d.id, d),
    card: (d) => {
      if (['brief', 'suggestions', 'confirm', 'choices'].includes(d.card?.kind)) stage.card(d.card);
    },
    card_update: () => {},
    ui: (d) => {
      if (d.kind === 'call' && d.callId) openPanel(d.callId);
    },
    settings: () => loadHealth(),
    done: (d) => {
      stage.finish(() => {
        if (d.chat) {
          state.chat = d.chat;
          $('chat-title').textContent = d.chat.title || 'New conversation';
          renderMessages();
        }
        loadRailChats();
        loadStats();
      });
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
  if (text && !state.streaming && !state.chat && $('view-chat').classList.contains('newchat')) {
    $('chat-input').value = '';
    startChatWith(text);
    return;
  }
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
  return `<div class="bcard quest ${esc(st)}" data-card="brief">
    <img class="milo-free milo-card" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" data-milo="card" data-milo-pop="above" />
    <div class="quest-head">
      <div class="quest-eyebrow">Quest</div>
      <div class="quest-title">Call ${esc((b.callee || 'them').split(/\s+/)[0])}</div>
      <div class="quest-say">${say}</div>
      <span class="bcard-state ${esc(st)}">${esc(badge)}</span>
    </div>
    <div class="bcard-to">
      <span class="k">To</span>
      <b>${esc(b.callee || 'Call')}</b>
      <span class="brief-num">· ${b.to ? esc(prettyPhone(b.to)) : '<span class="warn">no number yet — edit to add one</span>'}${b.language && b.language !== 'en-US' ? ` · <span class="lang-tag">${esc(b.languageName || b.language)}</span>` : ''}</span>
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
  state.panel.hopped = false;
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
  return `<div class="report-wrap">
    ${done && won ? `<div class="report-dragon-wrap"><img class="dragon-free report-dragon" data-milo="report" data-milo-pop="above" src="img/milo/dragon-coins.webp" alt="Milo the dragon lying on coins" /></div>` : ''}
    <div class="report-milo">
      <img class="milo-free milo-report" data-milo="report" data-milo-pop="above" src="img/milo/chibi.webp" alt="Milo, a little golden dragon" />
      <div class="report-milo-line">${esc(miloLine)}</div>
    </div>
    <div class="report-card">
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
    </div>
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
  if (last) {
    const who = repName(r);
    return { walk: 'idle', mood: 'worried', line: "Don't worry, I've got this.", state: who ? `Talking to ${who}` : 'On the line' };
  }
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
  $('panel-title').textContent = ready ? 'Call report' : ended ? 'Call ended' : r.simulate ? 'Practice call' : 'Live call';
  $('app-panel').classList.toggle('reward', !!ready);
  $('app-panel').classList.toggle('live', !ready);
  const body = $('panel-body');
  if (ready) {
    document.title = 'Call report · Call 4 Me';
    body.innerHTML = reportCardHtml(r);
    body.scrollTop = 0;
    wireMilo(body);
    const pf = $('panel-face');
    if (pf) pf.src = `img/milo/${r.report?.outcome === 'done' ? 'px-smile' : r.report?.outcome === 'no_answer' ? 'px-worried' : 'px-neutral'}.webp`;
    if (r.report?.outcome === 'done' && !state.panel.hopped) {
      state.panel.hopped = true;
      body.querySelector('.report-wrap')?.classList.add('reveal');
      const el = body.querySelector('.milo-report[data-milo]');
      if (el) setTimeout(() => miloReact(el, 'report', "Done. It's handled."), 350);
      const won = (r.report.results || []).concat(r.report.headline || '').map((x) => /\$\s?(\d+(?:\.\d{1,2})?)/.exec(x)).find(Boolean);
      if (won) setTimeout(() => flyChip(body.querySelector('.loot'), `+$${Number(won[1])} won back`), 900);
      setTimeout(loadStats, 1800);
    }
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
  const pf = $('panel-face');
  if (pf) pf.src = `img/milo/px-${ml.mood}.webp`;
  const flagLast = (r.flags || [])[(r.flags || []).length - 1] || '';
  const banner = flagLast
    ? `<div class="flag-banner"><img src="img/milo/px-worried.webp" alt="" /><span>${/birth/i.test(flagLast) ? "They asked for your birthday. I didn't share it." : "They asked for something you didn't approve. I didn't share it."}</span></div>`
    : '';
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
    ${banner}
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
  wireMilo($('report-body'));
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
      wireMilo($('report-body'));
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
      box.innerHTML = `<div class="history-scene">
        <div class="scene-art">
          <img class="dragon-free scene-dragon" data-milo="historyEmpty" data-milo-pop="above" src="img/milo/dragon-coins.webp" alt="Milo the dragon lying on coins" />
          <span class="coin c1"></span><span class="coin c2"></span><span class="coin c3"></span><span class="coin c4"></span><span class="coin c5"></span>
        </div>
        <div class="scene-text">
          <b>No calls yet.</b>
          <span>Want to try a practice call?</span>
          <div><button class="primary" id="try-practice">Try a practice call</button></div>
        </div>
      </div>`;
      wireMilo(box);
      $('try-practice')?.addEventListener('click', () => startChatWith("Let's do a practice call to Northstar Internet about my internet dropping out."));
      return;
    }
    const filters = [
      { k: 'all', label: 'All', f: () => true },
      { k: 'done', label: 'Done', f: (c) => c.outcome === 'done' },
      { k: 'needs', label: 'Needs you', f: (c) => (c.needsYou || 0) > 0 || (c.outcome && c.outcome !== 'done') },
      { k: 'practice', label: 'Practice', f: (c) => c.simulate },
    ];
    const cur = state.historyFilter || 'all';
    const draw = () => {
      const f = filters.find((x) => x.k === (state.historyFilter || 'all')) || filters[0];
      const list = calls.filter(f.f);
      box.innerHTML = `<div class="hist-filters">${filters
        .map((x) => `<button class="chip hist-chip${x.k === (state.historyFilter || 'all') ? ' on' : ''}" data-hist="${x.k}">${x.label}<span>${calls.filter(x.f).length}</span></button>`)
        .join('')}</div><div class="call-cards hist-grid">${list.map(callCardHtml).join('') || '<div class="history-empty">Nothing here yet.</div>'}</div>`;
      wireTilt(box);
    };
    state.historyFilter = cur;
    draw();
    box.onclick = (e) => {
      const b = e.target.closest('[data-hist]');
      if (!b) return;
      state.historyFilter = b.dataset.hist;
      draw();
    };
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

document.addEventListener('click', async (e) => {
  const fresh = e.target.closest('#btn-start-fresh');
  if (!fresh) return;
  fresh.disabled = true;
  fresh.textContent = 'Clearing…';
  try {
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    const d = await res.json();
    fresh.textContent = 'Start fresh';
    fresh.disabled = false;
    miloSays(`Fresh start — ${d.clearedCalls} call${d.clearedCalls === 1 ? '' : 's'} cleared.`);
    loadSettings();
    loadHealth();
  } catch {
    fresh.textContent = 'Start fresh';
    fresh.disabled = false;
  }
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
// ---- Milo reacts everywhere: one shared component for every [data-milo] image ----
const MILO_POOLS = {
  home: ['Leave the hold music to me.', "Who's ruining your day? I'll call them.", "I'll make that call for you.", "You don't have to explain more than that.", 'I never say no to a good refund.'],
  landing: ["I'll make that call for you.", 'Yes, even the scary ones.', 'Leave the hold music to me.'],
  emptyChat: ["Tell me what's going on. I'll take it from there.", "Start anywhere — I'll figure out the rest.", "I'm listening."],
  card: ["Say the word and I'll dial.", "I won't share your birthday. Promise.", "I'll be polite. Mostly."],
  report: ['Twelve dollars back. I counted it twice.', "Ticket's saved. You can relax.", 'Done. You can go make tea now.'],
  about: ['I only write down what you tell me.', 'Want me to forget something? Tap the ×.', "I've got a good memory for refunds."],
  settings: ["Only change these if something's off.", "Careful, that's my phone line."],
  historyEmpty: ['No calls yet. My gold is getting bored.', 'Give me a call to make. I love a quest.'],
  history: ["Every one of these, I talked so you didn't have to.", 'Look at all that gold.'],
};
const miloLastPick = new Map();
function miloPick(poolName) {
  let lines = MILO_POOLS[poolName] || MILO_POOLS.home;
  if (poolName === 'home') lines = [...MILO_TIME_LINES[timeOfDay()], ...lines];
  const last = miloLastPick.get(poolName);
  let i = Math.floor(Math.random() * lines.length);
  if (lines.length > 1 && i === last) i = (i + 1) % lines.length;
  miloLastPick.set(poolName, i);
  return lines[i];
}
function miloBubbleFor(el, text) {
  document.querySelectorAll('.milo-pop').forEach((n) => n.remove());
  const b = document.createElement('div');
  b.className = 'milo-pop';
  b.textContent = text;
  document.body.appendChild(b);
  const r = el.getBoundingClientRect();
  const bw = b.offsetWidth;
  const bh = b.offsetHeight;
  const mode = el.dataset.miloPop || 'side';
  let left;
  let top;
  if (mode === 'below') {
    b.classList.add('below');
    left = r.left + r.width / 2 - bw / 2;
    top = r.bottom + 8;
  } else if (mode === 'above') {
    b.classList.add('below');
    left = r.left + r.width / 2 - bw / 2;
    top = r.top - bh - 8;
  } else {
    left = r.right + 10;
    top = r.top + r.height * 0.2 - bh / 2;
    if (left + bw > innerWidth - 10) {
      left = r.left - bw - 10;
      b.classList.add('left');
    }
  }
  if (left < 8) left = 8;
  if (left + bw > innerWidth - 8) left = innerWidth - bw - 8;
  top = Math.max(8, Math.min(innerHeight - bh - 8, top));
  b.style.left = `${left}px`;
  b.style.top = `${top}px`;
  requestAnimationFrame(() => b.classList.add('show'));
  setTimeout(() => {
    b.classList.remove('show');
    setTimeout(() => b.remove(), 260);
  }, 3000);
}
// A little "+$12 won back" chip flies from the report to Milo's card in the sidebar.
function flyChip(fromEl, text) {
  const to = document.querySelector('.milo-profile');
  if (!fromEl || !to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = fromEl.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const chip = document.createElement('div');
  chip.className = 'fly-chip';
  chip.textContent = text;
  document.body.appendChild(chip);
  chip.style.left = `${a.left + a.width / 2 - chip.offsetWidth / 2}px`;
  chip.style.top = `${a.top + 10}px`;
  requestAnimationFrame(() => {
    chip.style.transform = `translate(${b.left + 60 - (a.left + a.width / 2)}px, ${b.top + 20 - (a.top + 10)}px) scale(.7)`;
    chip.style.opacity = '0.2';
  });
  setTimeout(() => {
    chip.remove();
    to.classList.add('got-coin');
    setTimeout(() => to.classList.remove('got-coin'), 700);
  }, 1100);
}

function miloHop(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('hop');
  void el.offsetWidth;
  el.classList.add('hop');
  setTimeout(() => el.classList.remove('hop'), 420);
}
function miloReact(el, poolName, text) {
  miloHop(el);
  miloBubbleFor(el, text || miloPick(poolName || el.dataset.milo));
}
function wireMilo(root = document) {
  root.querySelectorAll('[data-milo]').forEach((el) => {
    if (el.dataset.miloWired) return;
    el.dataset.miloWired = '1';
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Talk to Milo');
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (el.closest('#milo-hello')) {
        miloHop(el);
        toggleRadial();
        return;
      }
      miloReact(el);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        miloReact(el);
      }
    });
  });
}
// Radial menu (Gemiverse idea): round buttons fan out above Milo's head on the home hero.
const RADIAL = [
  { label: 'New call', icon: '<path d="M12 5v14M5 12h14"/>', go: () => (location.hash = '#/chat/new') },
  { label: 'My calls', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', go: () => (location.hash = '#/history') },
  { label: "What's waiting", icon: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>', go: () => (location.hash = '#/profile') },
  { label: 'Talk', icon: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', go: () => { const el = document.querySelector('#milo-hello [data-milo]'); if (el) miloBubbleFor(el, miloPick('home')); } },
];
function toggleRadial(force) {
  const box = $('milo-radial');
  if (!box) return;
  const open = force !== undefined ? force : box.hidden;
  if (!open) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const n = RADIAL.length;
  const radius = 108;
  const spread = Math.PI * 0.85;
  box.innerHTML = RADIAL.map((it, i) => {
    const a = -Math.PI / 2 - spread / 2 + (spread * i) / (n - 1);
    return `<button class="radial-btn" data-radial="${i}" style="left:${Math.cos(a) * radius}px;top:${Math.sin(a) * radius}px;animation-delay:${i * 45}ms" aria-label="${esc(it.label)}"><span class="radial-ic"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${it.icon}</svg></span><span class="radial-lab">${esc(it.label)}</span></button>`;
  }).join('');
  box.hidden = false;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-radial]');
  if (b) {
    e.stopPropagation();
    const it = RADIAL[Number(b.dataset.radial)];
    toggleRadial(false);
    it?.go();
    return;
  }
  if (!e.target.closest('#milo-radial')) toggleRadial(false);
});

// Idle nudge: after ~40 s without doing anything, Milo does one small action (no bubble).
let lastActivity = Date.now();
let nudged = false;
['pointerdown', 'keydown'].forEach((ev) =>
  document.addEventListener(
    ev,
    () => {
      lastActivity = Date.now();
      nudged = false;
    },
    true
  )
);
setInterval(() => {
  if (document.hidden || nudged) return;
  if (Date.now() - lastActivity < 40000) return;
  const els = [...document.querySelectorAll('[data-milo]')].filter((e) => e.offsetParent !== null);
  if (!els.length) return;
  const el = els[0];
  const typing = ['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName) && document.activeElement.value;
  const onCall = document.title.startsWith('On a call');
  if (typing || onCall || state.streaming) return;
  const home = !$('view-home').classList.contains('hidden') && el.closest('#view-home');
  if (home && Date.now() - lastActivity > 45000) {
    const idle = ['Counting coins…', 'Checking your list.', 'Still here.', 'Polishing my horns.'];
    miloReact(el, 'home', idle[Math.floor(Math.random() * idle.length)]);
  } else {
    el.classList.add('nudge');
    setTimeout(() => el.classList.remove('nudge'), 900);
  }
  nudged = true;
}, 5000);
let toastTimer = null;
function miloSays(text) {
  const t = $('milo-toast');
  if (!t) return;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}
wireMilo();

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
loadStats();
document.querySelectorAll('.land-cards').forEach(wireTilt);
