/* Murmur — a daily planner you talk to.
   Data lives in this browser (localStorage) and, once connected,
   in a secret GitHub Gist on your account so every device shares it. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = k => { const [a, b, c] = k.split('-').map(Number); return new Date(a, b - 1, c); };
const addDays = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return key(d); };
const todayK = () => key(new Date());
const uid = () => Math.random().toString(36).slice(2, 9);
const now = () => Date.now();
const SIGNS = ['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces'];

/* ---------------- state ---------------- */
const LS = 'murmur.data.v1', LSC = 'murmur.sync.v1';
const blank = () => ({ days: {}, profile: { u: 0, name: '', sign: '', cycOn: false, cycStart: '', cycLen: 28, chal: null, voice: 0, theme: 'auto', routines: [] } });
let S = blank();
try { const o = JSON.parse(localStorage.getItem(LS) || 'null'); if (o && o.days) S = { days: o.days, profile: Object.assign(blank().profile, o.profile) }; } catch (e) {}
let cfg = {};
try { cfg = JSON.parse(localStorage.getItem(LSC) || '{}') || {}; } catch (e) {}
const saveCfg = () => { try { localStorage.setItem(LSC, JSON.stringify(cfg)); } catch (e) {} };

let cur = todayK(), tab = 'today', calYear = new Date().getFullYear();

const day = k => S.days[k] || { k, u: 0, tasks: [], rdone: {}, energy: 0, mood: 0, sleep: '', workout: false, chal: false, rest: false };
function putDay(k, d) { d.k = k; d.u = now(); d.rdone = d.rdone || {}; S.days[k] = d; changed(); }
function putProfile() { S.profile.u = now(); changed(); }
function changed() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} queueSync(); }

const routinesFor = k => (S.profile.routines || []).filter(r => !r.from || r.from <= k);
function itemsFor(k) {
  const d = day(k);
  const rs = routinesFor(k).map(r => ({ id: r.id, t: r.t, time: r.time, done: !!(d.rdone || {})[r.id], r: true }));
  return [...rs, ...d.tasks];
}
const scoreOf = k => { const it = itemsFor(k); if (!S.days[k] && !it.length) return -1; if (!it.length) return -1; return it.filter(t => t.done).length / it.length; };
const scorePlanned = k => { const d = S.days[k]; if (!d) return -1; const it = itemsFor(k); if (!it.length) return -1; return it.filter(t => t.done).length / it.length; };

/* ---------------- undo ---------------- */
let undo = null, toastT;
function snapshot(label, keys) {
  undo = { days: [...new Set(keys)].map(k => [k, S.days[k] ? JSON.stringify(S.days[k]) : null]), profile: JSON.stringify(S.profile) };
  toast(label, true);
}
function toast(t, canUndo) {
  $('toastTx').textContent = t; $('toastUndo').hidden = !canUndo; $('toast').hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 6500);
}
$('toastUndo').onclick = () => {
  if (!undo) return;
  for (const [k, v] of undo.days) { if (v) { S.days[k] = JSON.parse(v); S.days[k].u = now(); } else if (S.days[k]) { S.days[k] = { k, u: now(), tasks: [], rdone: {}, energy: 0, mood: 0, sleep: '' }; } }
  S.profile = JSON.parse(undo.profile); S.profile.u = now();
  undo = null; $('toast').hidden = true; changed(); render();
};

/* ---------------- GitHub Gist sync ---------------- */
const FILE = 'murmur-planner.json', API = 'https://api.github.com';
let syncing = false, again = false, syncT = null, lastSync = 0, syncErr = '';
const gh = (path, opt = {}) => fetch(API + path, Object.assign({}, opt, {
  headers: Object.assign({ Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json' }, opt.body ? { 'Content-Type': 'application/json' } : {}),
})).then(async r => { if (!r.ok) { const e = new Error(r.status === 401 ? 'GitHub rejected the token' : 'GitHub error ' + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json(); });

function merge(a, b) {
  const out = { days: Object.assign({}, a.days), profile: a.profile };
  for (const [k, d] of Object.entries(b.days || {})) if (!out.days[k] || (d.u || 0) > (out.days[k].u || 0)) out.days[k] = d;
  if (b.profile && (b.profile.u || 0) > (a.profile.u || 0)) out.profile = Object.assign(blank().profile, b.profile);
  return out;
}
async function readGist() {
  const g = await gh('/gists/' + cfg.gistId);
  const f = g.files && g.files[FILE];
  if (!f) return blank();
  let txt = f.content;
  if (f.truncated) txt = await fetch(f.raw_url).then(r => r.text());
  try { return JSON.parse(txt); } catch (e) { return blank(); }
}
async function findOrCreateGist() {
  for (let page = 1; page <= 5; page++) {
    const list = await gh('/gists?per_page=100&page=' + page);
    const hit = list.find(g => g.files && g.files[FILE]);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  const g = await gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'Murmur planner data (private, do not delete)', public: false, files: { [FILE]: { content: JSON.stringify(S) } } }) });
  return g.id;
}
async function sync() {
  if (!cfg.token || !cfg.gistId) return;
  if (syncing) { again = true; return; }
  syncing = true; setSync('Syncing…', '');
  try {
    const remote = await readGist();
    const merged = merge(S, remote);
    const changedLocal = JSON.stringify(merged) !== JSON.stringify(S);
    const remoteStr = JSON.stringify(remote), mergedStr = JSON.stringify(merged);
    if (mergedStr !== remoteStr) await gh('/gists/' + cfg.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: mergedStr } } }) });
    S = merged; try { localStorage.setItem(LS, mergedStr); } catch (e) {}
    lastSync = now(); syncErr = '';
    setSync('Synced', 'on');
    if (changedLocal) render();
  } catch (e) {
    syncErr = navigator.onLine === false ? 'Offline — will sync when back online' : (e.message || 'Sync failed');
    setSync(navigator.onLine === false ? 'Offline' : 'Sync problem', 'err');
  } finally {
    syncing = false;
    if (tab === 'me') renderMe();
    if (again) { again = false; queueSync(300); }
  }
}
function queueSync(ms = 1500) { if (!cfg.token) return; clearTimeout(syncT); syncT = setTimeout(sync, ms); }
function setSync(t, cls) { $('syncTx').textContent = t; $('syncChip').className = 'syncchip ' + (cls || ''); }
async function connect(token) {
  cfg = { token: token.trim() };
  setSync('Connecting…', '');
  try {
    const me = await gh('/user');
    cfg.login = me.login;
    cfg.gistId = await findOrCreateGist();
    saveCfg(); await sync(); toast('Connected. This device now shares your planner.');
  } catch (e) {
    const msg = e.status === 401 ? 'That token didn’t work. Check you copied all of it.' : e.status === 403 || e.status === 404 ? 'The token needs the “gist” permission.' : 'Couldn’t reach GitHub. Check your connection.';
    cfg = {}; saveCfg(); setSync('This device only', ''); syncErr = msg;
  }
  renderMe();
}
function disconnect() { cfg = {}; saveCfg(); setSync('This device only', ''); syncErr = ''; renderMe(); }
window.addEventListener('focus', () => queueSync(200));
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueSync(200); else if (cfg.token) sync(); });
window.addEventListener('online', () => queueSync(200));
setInterval(() => { if (!document.hidden) queueSync(0); }, 90000);

// setup link: …/#connect=<token>  (the part after # never leaves the device)
(function fromLink() {
  const m = location.hash.match(/^#connect=([A-Za-z0-9_]+)$/);
  if (m) { history.replaceState(null, '', location.pathname + location.search); connect(m[1]); tab = 'me'; }
})();

/* ---------------- cycle + coach ---------------- */
function cycle(k) {
  const p = S.profile; if (!p.cycOn || !p.cycStart) return null;
  const len = +p.cycLen || 28, diff = Math.round((parse(k) - parse(p.cycStart)) / 864e5);
  const n = ((diff % len) + len) % len + 1;
  const ph = n <= 5 ? ['Period', 'Go gentle. Rest and light tasks count as wins.']
    : n <= 13 ? ['Follicular', 'Energy often rises now. A good day for new or harder tasks.']
    : n <= 16 ? ['Ovulation', 'Often a social, high-energy window.']
    : ['Luteal', 'Energy can dip later in this phase. Keep evenings light.'];
  return { n, name: ph[0], tip: ph[1], low: n <= 5 || n >= len - 3 };
}
function streak() {
  let n = 0, k = todayK();
  if (scorePlanned(k) !== 1) k = addDays(k, -1);
  while (scorePlanned(k) === 1) { n++; k = addDays(k, -1); }
  return n;
}
let coachHide = null;
function coachMsg() {
  const d = day(cur), it = itemsFor(cur), open = it.filter(t => !t.done), c = cycle(cur);
  const low = (d.energy && d.energy <= 2) || (d.sleep !== '' && +d.sleep < 6) || (c && c.low && !d.energy);
  const h = new Date().getHours();
  let msg, acts = [];
  if (!it.length) msg = 'Nothing planned yet. Tell me what’s on and I’ll lay it out for you.';
  else if (!open.length) { const s = streak(); msg = 'All done. That’s a perfect day' + (s > 1 ? ' — ' + s + ' in a row!' : '!') + ' Go enjoy the rest of it.'; }
  else if (low && open.length > 2) { msg = 'You’re running low today. Want me to keep your 2 most important tasks and move the rest to tomorrow?'; acts = [['Yes, lighten it', 'lighten'], ['Swap in a stretch', 'stretch'], ['Not now', 'dismiss']]; }
  else if (low) { msg = 'Low-energy day. Just “' + open[0].t + '” and call it a win.'; if (!d.workout) acts = [['Do a gentle stretch', 'stretch']]; }
  else if (d.energy >= 4) msg = 'Good energy! Tackle “' + open[0].t + '” first while it lasts.';
  else if (cur === todayK() && h >= 20 && open.length) { msg = open.length + ' left and it’s getting late. Move them to tomorrow?'; acts = [['Move to tomorrow', 'allLater'], ['Not now', 'dismiss']]; }
  else msg = (it.length - open.length) + ' done, ' + open.length + ' to go. Next up: “' + open[0].t + '”.';
  if (!d.energy && it.length && cur === todayK()) msg += ' A quick check-in helps me pace your day.';
  return { msg, acts: coachHide === cur ? [] : acts };
}
function renderCoach() {
  const c = coachMsg();
  $('coach').innerHTML = `<div class="who"><svg width="44" height="44" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="17" fill="#17151C"/><circle cx="12" cy="15" r="2.3" fill="#FBF4EC"/><circle cx="22" cy="15" r="2.3" fill="#FBF4EC"/><path d="M11 21q6 5 12 0" stroke="#FBF4EC" stroke-width="2" fill="none" stroke-linecap="round"/></svg><div><strong>Pip, your coach</strong><p>${esc(c.msg)}</p></div></div>` +
    (c.acts.length ? `<div class="row">${c.acts.map((a, i) => `<button class="btn ${i ? 'ghost' : ''}" data-coach="${a[1]}">${esc(a[0])}</button>`).join('')}</div>` : '');
}
$('coach').onclick = e => {
  const b = e.target.closest('[data-coach]'); if (!b) return;
  const a = b.dataset.coach, nx = addDays(cur, 1);
  if (a === 'dismiss') { coachHide = cur; renderCoach(); return; }
  if (a === 'stretch') { wkMode = 'soft'; resetWk(); go('move'); return; }
  const d = day(cur), open = d.tasks.filter(t => !t.done);
  const keep = a === 'lighten' ? new Set(itemsFor(cur).filter(t => !t.done).slice(0, 2).map(t => t.id)) : new Set();
  const mv = open.filter(t => !keep.has(t.id));
  if (!mv.length) { toast('Only daily routines left — those stay put.'); return; }
  snapshot('Moved ' + mv.length + ' to tomorrow', [cur, nx]);
  const n = day(nx); n.tasks = [...n.tasks, ...mv]; d.tasks = d.tasks.filter(t => !mv.includes(t));
  putDay(nx, n); putDay(cur, d); render();
};

/* ---------------- star reading ---------------- */
const READ = ['A small thing you’ve been putting off wants five minutes today. Give it that and it stops weighing on you.','Say yes to the plan, not to every request. Protect one quiet hour.','Someone will be gladder to hear from you than you think.','Finish before you start something new. Momentum is on your side.','Your best idea today arrives while you’re moving. Take the walk.','Keep it simple: three things done well beat ten half-done.','A good day to tidy one corner — a drawer, an inbox, a bag. Clear space, clear head.','Rest is part of the plan today, not a break from it.','Be brave with one ask you’ve been holding back.','Little wins stack up. Tick one early and ride the feeling.','Trust your first instinct on a choice you’ve been circling.','Make room for fun. Put something you enjoy on the list.','Drink the water, eat the real lunch. Future you says thanks.','Say no to one thing so you can say a proper yes to another.','Notice what gave you energy today and do more of it tomorrow.','A conversation you’ve been dreading goes better than you expect.'];
function star() {
  const s = S.profile.sign;
  if (!s) { $('starSign').textContent = 'What’s your sign?'; $('starText').textContent = 'Choose it in Me and a fresh reading appears here every day.'; return; }
  let h = 7; for (const ch of s + cur) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  $('starSign').textContent = s; $('starText').textContent = READ[h % READ.length];
}

/* ---------------- today ---------------- */
const fmtDay = (k, o) => parse(k).toLocaleDateString(undefined, o || { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + pad(m) : '') + (h < 12 ? 'am' : 'pm'); };
let editing = null;
function renderToday() {
  const t0 = todayK(), diff = Math.round((parse(cur) - parse(t0)) / 864e5);
  const h = new Date().getHours(), nm = S.profile.name ? ', ' + S.profile.name : '';
  $('hello').textContent = diff === 0 ? (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + nm
    : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : diff > 0 ? 'In ' + diff + ' days' : Math.abs(diff) + ' days ago';
  $('dayTitle').textContent = fmtDay(cur);
  $('goToday').hidden = diff === 0;
  // week strip
  const d0 = parse(cur), mon = addDays(cur, -((d0.getDay() + 6) % 7));
  let w = '';
  for (let i = 0; i < 7; i++) {
    const k = addDays(mon, i), dd = parse(k), sc = scorePlanned(k);
    w += `<button data-day="${k}" aria-pressed="${k === cur}" aria-label="${esc(fmtDay(k))}">${esc(dd.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3))}<b>${dd.getDate()}</b><i class="${sc < 0 ? '' : sc === 1 ? 'f' : 'p'}"></i></button>`;
  }
  $('week').innerHTML = w;
  // ring
  const it = itemsFor(cur), done = it.filter(t => t.done).length, pct = it.length ? done / it.length : 0;
  const C = 2 * Math.PI * 50; $('ringFg').style.strokeDasharray = C; $('ringFg').style.strokeDashoffset = C * (1 - pct);
  $('ringNum').textContent = it.length ? Math.round(pct * 100) + '%' : '0';
  $('ringSub').textContent = it.length ? done + ' of ' + it.length + ' done' : 'nothing yet';
  $('ring').setAttribute('aria-label', done + ' of ' + it.length + ' tasks done');
  // tasks
  $('planSub').textContent = it.length ? (it.length - done) + ' left' : '';
  const sorted = [...it].sort((a, b) => (a.done - b.done) || ((a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0));
  const grpOf = t => t.done ? 'Done' : !t.time ? 'Anytime' : +t.time.slice(0, 2) < 12 ? 'Morning' : +t.time.slice(0, 2) < 17 ? 'Afternoon' : 'Evening';
  const order = ['Morning', 'Afternoon', 'Evening', 'Anytime', 'Done'];
  let html = '';
  for (const g of order) {
    const ts = sorted.filter(t => grpOf(t) === g); if (!ts.length) continue;
    html += `<p class="grp">${g}</p>` + ts.map(t => taskRow(t)).join('');
  }
  $('tasks').innerHTML = html || `<div class="empty"><b>A blank page</b>Say or type your plan above, or add a task below.</div>`;
  if (editing) { const el = $('edit-' + editing); if (el) { el.focus(); el.select(); } }
  // check-in
  const d = day(cur);
  const sc = (id, val, labels, nums) => { $(id).innerHTML = labels.map((l, i) => `<button aria-pressed="${val === i + 1}" data-v="${i + 1}"><i>${nums[i]}</i>${esc(l)}</button>`).join(''); };
  sc('energy', d.energy, ['Drained', 'Low', 'Okay', 'Good', 'Buzzing'], ['1', '2', '3', '4', '5']);
  sc('mood', d.mood, ['Rough', 'Meh', 'Fine', 'Happy', 'Great'], ['1', '2', '3', '4', '5']);
  if (document.activeElement !== $('sleep')) $('sleep').value = d.sleep;
  $('ckSub').textContent = d.energy || d.mood || d.sleep !== '' ? 'Saved' : '';
  const c = cycle(cur); $('cycleLine').hidden = !c;
  if (c) $('cycleLine').innerHTML = `<b>Cycle day ${c.n} · ${esc(c.name)}.</b> ${esc(c.tip)}`;
  // quick
  const wkn = Object.values(S.days).filter(x => x.workout).length;
  $('qkWk').textContent = d.workout ? 'Done today ✓' : wkn ? wkn + ' done so far' : 'No equipment';
  const ch = S.profile.chal; $('qkCh').textContent = ch ? ch.name : 'Pick a habit';
  renderCoach(); star();
}
function taskRow(t) {
  const id = esc(t.id);
  const label = editing === t.id
    ? `<input class="edit" id="edit-${id}" value="${esc(t.t)}" data-edit="${id}" aria-label="Edit task">`
    : `<span class="t" data-startedit="${id}">${esc(t.t)}</span>`;
  return `<div class="task ${t.done ? 'done' : ''}">
   <button class="chk" role="checkbox" aria-checked="${!!t.done}" aria-label="Done: ${esc(t.t)}" data-tick="${id}" data-r="${t.r ? 1 : ''}">${t.done ? '<svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3 3 7-7" stroke="#17151C" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>' : ''}</button>
   ${label}
   ${t.r ? '<span class="tm" title="Repeats every day">Daily</span>' : ''}${t.time ? `<span class="tm">${esc(fmtTime(t.time))}</span>` : ''}
   ${!t.r && !t.done ? `<button class="mini" data-later="${id}" aria-label="Move to tomorrow" title="Move to tomorrow"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button>` : ''}
   <button class="mini" data-del="${id}" data-r="${t.r ? 1 : ''}" aria-label="Delete ${esc(t.t)}" title="${t.r ? 'Stop this daily routine' : 'Delete'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  </div>`;
}
function editDay(fn, label, extra) { if (label) snapshot(label, [cur, ...(extra || [])]); const d = day(cur); fn(d); putDay(cur, d); render(); }
$('tasks').addEventListener('click', e => {
  const b = e.target.closest('[data-tick],[data-del],[data-later],[data-startedit]'); if (!b) return;
  if (b.dataset.startedit) { editing = b.dataset.startedit; render(); return; }
  if (b.dataset.tick) { const id = b.dataset.tick; editDay(d => { if (b.dataset.r) { d.rdone = d.rdone || {}; d.rdone[id] = !d.rdone[id]; } else { const t = d.tasks.find(x => x.id === id); if (t) t.done = !t.done; } }); return; }
  if (b.dataset.del) {
    const id = b.dataset.del;
    if (b.dataset.r) { snapshot('Daily routine stopped', [cur]); S.profile.routines = S.profile.routines.filter(r => r.id !== id); putProfile(); render(); }
    else editDay(d => { d.tasks = d.tasks.filter(x => x.id !== id); }, 'Task deleted');
    return;
  }
  if (b.dataset.later) { const nx = addDays(cur, 1), id = b.dataset.later; editDay(d => { const t = d.tasks.find(x => x.id === id); d.tasks = d.tasks.filter(x => x !== t); const n = day(nx); n.tasks.push(t); putDay(nx, n); }, 'Moved to tomorrow', [nx]); }
});
function commitEdit(el) {
  const id = el.dataset.edit, v = el.value.trim(); editing = null;
  if (!v) { render(); return; }
  const r = S.profile.routines.find(x => x.id === id);
  if (r) { r.t = v; putProfile(); render(); return; }
  editDay(d => { const t = d.tasks.find(x => x.id === id); if (t) t.t = v; });
}
$('tasks').addEventListener('keydown', e => { if (e.target.dataset.edit) { if (e.key === 'Enter') commitEdit(e.target); if (e.key === 'Escape') { editing = null; render(); } } });
$('tasks').addEventListener('focusout', e => { if (e.target.dataset && e.target.dataset.edit && editing) commitEdit(e.target); });

$('addForm').onsubmit = e => {
  e.preventDefault(); const v = $('addIn').value.trim(); if (!v) return;
  editDay(d => d.tasks.push({ id: uid(), t: v, time: $('addTime').value || '', done: false }));
  $('addIn').value = ''; $('addTime').value = ''; $('addIn').focus();
};
for (const id of ['energy', 'mood']) $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; const v = +b.dataset.v; editDay(d => { d[id] = d[id] === v ? 0 : v; }); };
const setSleep = v => editDay(d => { d.sleep = v === '' ? '' : String(Math.max(0, Math.min(16, v))); });
$('sleep').onchange = () => setSleep($('sleep').value === '' ? '' : +$('sleep').value);
const stepSleep = n => { const v = day(cur).sleep; setSleep(v === '' ? 7 : +v + n); };
$('sleepUp').onclick = () => stepSleep(0.5);
$('sleepDn').onclick = () => stepSleep(-0.5);
$('week').onclick = e => { const b = e.target.closest('[data-day]'); if (b) { cur = b.dataset.day; editing = null; render(); } };
$('prev').onclick = () => { cur = addDays(cur, -1); editing = null; render(); };
$('next').onclick = () => { cur = addDays(cur, 1); editing = null; render(); };
$('goToday').onclick = () => { cur = todayK(); render(); };

/* ---------------- say it ---------------- */
const WD = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function whenTo(w) {
  w = w.toLowerCase().replace(/^(on|to|till|until|for)\s+/, '').trim();
  if (/^(tomorrow|tmrw|tmr)/.test(w)) return addDays(cur, 1);
  if (/^(today|tonight|later today)/.test(w)) return cur;
  if (/^next week/.test(w)) return addDays(cur, 7);
  const word = (/^[a-z]+/.exec(w) || [''])[0];
  const i = word.length >= 3 ? WD.findIndex(x => x.startsWith(word.slice(0, 3)) && (word.length <= 3 || x.startsWith(word.replace(/s$/, '')) || word.startsWith(x))) : -1;
  if (i >= 0) { const n = (i - parse(cur).getDay() + 7) % 7 || 7; return addDays(cur, n); }
  let m = w.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3})/) || w.match(/^([a-z]{3})[a-z]*\s+(\d{1,2})/);
  if (m) {
    let dd, mm; if (/^\d/.test(m[1])) { dd = +m[1]; mm = MONTHS.indexOf(m[2]); } else { mm = MONTHS.indexOf(m[1]); dd = +m[2]; }
    if (mm >= 0) { const y = parse(cur).getFullYear(); let k = key(new Date(y, mm, dd)); if (k < cur) k = key(new Date(y + 1, mm, dd)); return k; }
  }
  return null;
}
function timeIn(s) {
  const m = s.match(/\b(?:at\s+|@\s*)?(\d{1,2})(?::|\.)?(\d{2})?\s*(am|pm|a\.m\.|p\.m\.)(?=\s|$|[,.])|\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\b|\b(noon|midday|tonight|this evening|this morning)\b/i);
  if (!m) return ['', s];
  let hh, mi = 0;
  if (m[6]) { const w = m[6].toLowerCase(); hh = w === 'noon' || w === 'midday' ? 12 : w === 'this morning' ? 9 : 19; }
  else { hh = +(m[1] || m[4]); mi = +(m[2] || m[5] || 0); const ap = (m[3] || '').toLowerCase()[0]; if (ap === 'p' && hh < 12) hh += 12; if (ap === 'a' && hh === 12) hh = 0; if (!ap && hh < 7) hh += 12; }
  return [pad(Math.min(hh, 23)) + ':' + pad(Math.min(mi, 59)), s.replace(m[0], ' ').replace(/\s+/g, ' ').trim()];
}
const STOP = new Set(['the','did','done','finished','with','and','for','my','went','have','has','just','already','completed','all','some','that','this','was','got','i’ve',"i've",'off','out']);
const stem = w => w.replace(/(ing|ed|es|s)$/, '');
function match(items, s) {
  const words = s.toLowerCase().split(/[^a-z0-9À-ɏ]+/).filter(x => x.length > 2 && !STOP.has(x)).map(stem);
  let best = null, bs = 0;
  for (const t of items) {
    const tw = t.t.toLowerCase().split(/[^a-z0-9À-ɏ]+/).map(stem);
    const sc = words.filter(x => tw.some(y => y && (y === x || (x.length > 3 && (y.startsWith(x) || x.startsWith(y)))))).length;
    if (sc > bs) { bs = sc; best = t; }
  }
  return bs ? best : null;
}
function parseSay(text) {
  const items = itemsFor(cur), out = { done: [], add: [], move: [], routine: [] };
  const parts = text.split(/[,;]|\.(?=\s|$)|\b(?:and then|then|also|plus)\b|\band\b(?=\s+(?:i\s+)?(?:did|done|finished|move|push|add|call|buy|book|send|email|text|pay|clean|cook|go|pick|need|have to|gotta|remind))/i);
  for (let p of parts) {
    p = p.trim().replace(/^(?:and|so|ok|okay|um|uh)\s+/i, ''); if (!p) continue;
    // move X to <when>
    let m = p.match(/^(?:please\s+)?(?:move|push|postpone|shift|reschedule|bump|delay)\s+(.+?)\s+(?:to|till|until|for|on)\s+(.+)$/i);
    if (m) {
      const t = match(items.filter(x => !x.r), m[1]), to = whenTo(m[2]);
      if (t && to) { out.move.push({ id: t.id, date: to }); continue; }
      const fresh = to && match(out.add, m[1]);
      if (fresh) { fresh.date = to; continue; }
    }
    // every day / daily routine
    m = p.match(/^(?:add\s+)?(?:every\s*day|daily)[:\s]+(.+)$/i) || p.match(/^(?:add\s+)?(.+?)\s+(?:every\s*day|daily|each day)$/i);
    if (m) { const [time, rest] = timeIn(m[1]); if (rest) out.routine.push({ t: cap(rest), time }); continue; }
    // finished X
    m = p.match(/^(?:i\s+)?(?:(?:have|'ve|’ve)\s+)?(?:did|done|finished|completed|went|ticked|sent|called|made|cleaned|paid|bought|cooked|booked|emailed|texted|walked|ran|read|wrote|fed|watered|took|picked)\b/i) || p.match(/\b(?:is|are)?\s*(?:done|finished|complete|sorted|ticked off)$/i);
    if (m) { const t = match(items.filter(x => !x.done), p); if (t) { out.done.push(t); continue; } if (/^(?:i\s+)?(?:did|done|finished|completed)\b/i.test(p)) continue; }
    // add (optionally with time + day)
    let s2 = p.replace(/^(?:i\s+)?(?:need to|have to|gotta|got to|must|should|want to|remind me to|don't forget to|add|todo|to do|plan)\s+/i, '');
    let date = cur;
    const dm = s2.match(/\s+(?:on\s+|for\s+)?(tomorrow|tmrw|today|tonight|next week|(?:on\s+)?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?[a-z]{3,}|[a-z]{3,}\s+\d{1,2}(?:st|nd|rd|th)?)$/i);
    if (dm) { const w = whenTo(dm[1]); if (w) { date = w; s2 = s2.slice(0, dm.index); } if (/tonight/i.test(dm[1])) s2 += ' tonight'; }
    const [time, rest] = timeIn(s2);
    if (rest && rest.length > 1) out.add.push({ t: cap(rest), time, date });
  }
  return out;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function handleSay(text) {
  text = text.trim(); if (!text) return;
  const res = parseSay(text);
  if (!res.done.length && !res.add.length && !res.move.length && !res.routine.length) {
    $('sayMsg').textContent = 'I didn’t catch a task in that. Try “did the laundry” or “call mum at 6pm”.'; return;
  }
  snapshot('Plan updated', [cur, ...res.add.map(a => a.date), ...res.move.map(m => m.date)]);
  const d = day(cur);
  for (const t of res.done) { if (t.r) { d.rdone = d.rdone || {}; d.rdone[t.id] = true; } else { const x = d.tasks.find(y => y.id === t.id); if (x) x.done = true; } }
  for (const m of res.move) { if (m.date === cur) continue; const x = d.tasks.find(y => y.id === m.id); if (!x) continue; d.tasks = d.tasks.filter(y => y !== x); const n = day(m.date); n.tasks.push(x); putDay(m.date, n); }
  for (const a of res.add.filter(a => a.date === cur)) d.tasks.push({ id: uid(), t: a.t, time: a.time, done: false });
  putDay(cur, d);
  for (const a of res.add.filter(a => a.date !== cur)) { const n = day(a.date); n.tasks.push({ id: uid(), t: a.t, time: a.time, done: false }); putDay(a.date, n); }
  if (res.routine.length) { for (const r of res.routine) S.profile.routines.push({ id: uid(), t: r.t, time: r.time, from: cur }); putProfile(); }
  const bits = [];
  if (res.done.length) bits.push('ticked off ' + res.done.map(t => '“' + t.t + '”').join(', '));
  if (res.add.length) bits.push('added ' + res.add.length + (res.add.some(a => a.date !== cur) ? ' (some on other days)' : ''));
  if (res.move.length) bits.push('moved ' + res.move.length);
  if (res.routine.length) bits.push('set ' + res.routine.length + ' daily routine' + (res.routine.length > 1 ? 's' : ''));
  $('sayMsg').textContent = cap(bits.join(', ')) + '.';
  $('sayIn').value = ''; render();
}
$('sayForm').onsubmit = e => { e.preventDefault(); handleSay($('sayIn').value); };

// voice (Web Speech API: Chrome, Edge, Safari on Mac/iPhone/iPad)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, heard = '';
if (!SR) {
  $('mic').hidden = true;
  $('sayIn').placeholder = 'Type, or tap your keyboard’s mic to speak';
} else {
  $('mic').onclick = () => {
    if (listening) { try { rec.stop(); } catch (e) {} return; }
    rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
    heard = ''; let finalTx = '';
    rec.onstart = () => { listening = true; micUI(); $('sayMsg').textContent = 'Listening…'; };
    rec.onresult = ev => { let interim = ''; finalTx = ''; for (const r of ev.results) { if (r.isFinal) finalTx += r[0].transcript; else interim += r[0].transcript; } heard = (finalTx + ' ' + interim).trim(); $('sayIn').value = heard; };
    rec.onerror = ev => { $('sayMsg').textContent = ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'Microphone blocked. Allow it in your browser settings, or tap the keyboard mic.' : ev.error === 'no-speech' ? 'I didn’t hear anything. Try again?' : 'Voice didn’t work here. You can type instead.'; };
    rec.onend = () => { listening = false; micUI(); if (heard) { S.profile.voice = (S.profile.voice || 0) + 1; putProfile(); handleSay(heard); heard = ''; } };
    try { rec.start(); } catch (e) { $('sayMsg').textContent = 'Voice didn’t start. You can type instead.'; }
  };
}
function micUI() { $('mic').classList.toggle('on', listening); $('micLab').textContent = listening ? 'Tap to finish' : 'Just say it'; }

/* ---------------- calendar ---------------- */
function renderCal() {
  $('yLab').textContent = calYear;
  const ks = Object.keys(S.days).filter(k => k.startsWith(calYear + '-'));
  let tot = 0, dn = 0, perfect = 0, wk = 0;
  for (const k of ks) { const it = itemsFor(k); tot += it.length; dn += it.filter(t => t.done).length; if (it.length && it.every(t => t.done)) perfect++; if (S.days[k].workout) wk++; }
  $('yStats').innerHTML = [[dn, 'tasks done', 'var(--peach)'], [perfect, 'perfect days', 'var(--butter)'], [wk, 'workouts', 'var(--mint)'], [streak(), 'day streak now', 'var(--lil)']]
    .map(([n, l, c]) => `<div class="stat" style="background:${c}"><b>${n}</b><span>${l}</span></div>`).join('');
  const t0 = todayK(); let html = '';
  for (let m = 0; m < 12; m++) {
    const first = new Date(calYear, m, 1), days = new Date(calYear, m + 1, 0).getDate(), off = (first.getDay() + 6) % 7;
    let g = ['M','T','W','T','F','S','S'].map(x => `<span>${x}</span>`).join('') + '<i></i>'.repeat(off);
    for (let i = 1; i <= days; i++) {
      const k = calYear + '-' + pad(m + 1) + '-' + pad(i), s = scorePlanned(k);
      g += `<button data-go="${k}" class="${s < 0 ? 'l0' : s === 1 ? 'l3' : s >= .5 ? 'l2' : 'l1'} ${k === t0 ? 'today' : ''}" aria-label="${esc(fmtDay(k))}">${i}</button>`;
    }
    html += `<div class="card mon"><h3>${esc(first.toLocaleDateString(undefined, { month: 'long' }))}</h3><div class="mg">${g}</div></div>`;
  }
  $('months').innerHTML = html;
}
$('months').onclick = e => { const b = e.target.closest('[data-go]'); if (b) { cur = b.dataset.go; go('today'); } };
$('yPrev').onclick = () => { calYear--; renderCal(); };
$('yNext').onclick = () => { calYear++; renderCal(); };

/* ---------------- workout ---------------- */
const WK = { full: ['Jumping jacks', 'Squats', 'Push-ups (knees are fine)', 'Reverse lunges', 'Plank', 'Glute bridges'], soft: ['Neck and shoulder rolls', 'Cat-cow', 'Hip opener', 'Forward fold', 'Child’s pose', 'Lying spinal twist'] };
const TOTAL = 720, SEG = 120;
let wkMode = 'full', wkLeft = TOTAL, wkT = null, wkEnd = 0;
function resetWk() { clearInterval(wkT); wkT = null; wkLeft = TOTAL; renderMove(); }
function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .08; o.start(); o.stop(a.currentTime + .18); } catch (e) {} }
function tick() {
  const prevIdx = Math.floor((TOTAL - wkLeft) / SEG);
  wkLeft = Math.max(0, Math.round((wkEnd - now()) / 1000));
  if (Math.floor((TOTAL - wkLeft) / SEG) !== prevIdx) beep();
  if (wkLeft <= 0) { clearInterval(wkT); wkT = null; const k = todayK(), d = day(k); d.workout = true; putDay(k, d); toast('Workout done! Nice work.'); }
  renderMove();
}
$('wkGo').onclick = () => { if (wkT) { clearInterval(wkT); wkT = null; } else { if (wkLeft <= 0) wkLeft = TOTAL; wkEnd = now() + wkLeft * 1000; wkT = setInterval(tick, 250); } renderMove(); };
$('wkSkip').onclick = () => { const idx = Math.min(5, Math.floor((TOTAL - wkLeft) / SEG)); wkLeft = Math.max(1, TOTAL - (idx + 1) * SEG); wkEnd = now() + wkLeft * 1000; if (idx >= 5) { wkEnd = now(); tick(); } else renderMove(); };
$('wkReset').onclick = resetWk;
$('wkFull').onclick = () => { wkMode = 'full'; resetWk(); };
$('wkSoft').onclick = () => { wkMode = 'soft'; resetWk(); };
function renderMove() {
  const mv = WK[wkMode], idx = Math.min(5, Math.floor((TOTAL - wkLeft) / SEG)), going = wkLeft < TOTAL && wkLeft > 0;
  $('wkFull').setAttribute('aria-pressed', wkMode === 'full'); $('wkSoft').setAttribute('aria-pressed', wkMode === 'soft');
  $('clock').textContent = Math.floor(wkLeft / 60) + ':' + pad(wkLeft % 60);
  $('wkNow').textContent = wkLeft === 0 ? 'Done. Great work!' : going ? mv[idx] : '6 moves · 2 min each';
  const C = 2 * Math.PI * 88, segLeft = going ? (wkLeft - (5 - idx) * SEG) / SEG : wkLeft === 0 ? 0 : 1;
  $('wkRing').style.strokeDasharray = C; $('wkRing').style.strokeDashoffset = C * (1 - segLeft);
  $('wkGo').textContent = wkT ? 'Pause' : going ? 'Resume' : wkLeft === 0 ? 'Again' : 'Start';
  $('wkList').innerHTML = mv.map((m, i) => `<li class="${going && i === idx ? 'now' : (going && i < idx) || wkLeft === 0 ? 'past' : ''}"><span>${i + 1}. ${esc(m)}</span><span>2:00</span></li>`).join('');
  const n = Object.values(S.days).filter(d => d.workout).length;
  $('wkDone').textContent = (day(todayK()).workout ? 'Done today. ' : '') + (n ? 'Workouts finished: ' + n : '');
  renderChal();
}

/* ---------------- challenge ---------------- */
const CH = ['Move every day', 'Water before coffee', 'No phone in bed', '10 minutes outside', 'Read 10 pages', 'Sleep by 11pm'];
function renderChal() {
  const c = S.profile.chal, box = $('chal');
  if (!c) {
    box.innerHTML = `<p class="muted">Pick one small habit and keep it for 7 days. Rest days count too — streaks bend, they don’t break.</p>
     <div class="chips">${CH.map(n => `<button data-ch="${esc(n)}">${esc(n)}</button>`).join('')}</div>
     <form id="chForm" class="add" autocomplete="off"><label for="chIn" class="sr">Your own challenge</label><input id="chIn" placeholder="Or write your own"><button class="btn">Start</button></form>`;
    return;
  }
  const ks = Array.from({ length: 7 }, (_, i) => addDays(c.start, i)), t0 = todayK(), ti = ks.indexOf(t0);
  const cnt = ks.filter(k => day(k).chal || day(k).rest).length, over = t0 > ks[6];
  box.innerHTML = `<p class="lab" style="margin-top:0">${cnt === 7 ? 'Complete!' : over ? 'Finished with ' + cnt + ' of 7' : ti >= 0 ? 'Day ' + (ti + 1) + ' of 7' : 'Starts ' + esc(fmtDay(c.start))}</p>
   <h3 style="font-size:24px">${esc(c.name)}</h3>
   <div class="days7">${ks.map((k, i) => { const d = day(k); return `<div class="${d.chal ? 'ok' : d.rest ? 'rest' : ''} ${i === ti ? 'cur' : ''}"><b>${i + 1}</b>${d.chal ? 'Done' : d.rest ? 'Rest' : esc(parse(k).toLocaleDateString(undefined, { weekday: 'short' }))}</div>`; }).join('')}</div>
   ${ti >= 0 ? `<div class="row"><button class="btn hot" data-chday="chal">${day(t0).chal ? 'Done today ✓' : 'I did it today'}</button><button class="btn ghost" data-chday="rest">${day(t0).rest ? 'Rest day ✓' : 'Rest day'}</button></div>` : ''}
   <div class="row" style="margin-top:14px"><button class="btn ghost" data-chnew="1">${cnt === 7 || over ? 'Start a new challenge' : 'Change challenge'}</button></div>`;
}
$('chal').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ch) { S.profile.chal = { name: b.dataset.ch, start: todayK() }; putProfile(); render(); }
  if (b.dataset.chday) { const k = todayK(), d = day(k), f = b.dataset.chday; if (f === 'chal') { d.chal = !d.chal; if (d.chal) d.rest = false; } else { d.rest = !d.rest; if (d.rest) d.chal = false; } putDay(k, d); render(); }
  if (b.dataset.chnew) { S.profile.chal = null; putProfile(); render(); }
});
$('chal').addEventListener('submit', e => { e.preventDefault(); const v = $('chIn').value.trim(); if (v) { S.profile.chal = { name: v.slice(0, 60), start: todayK() }; putProfile(); render(); } });

/* ---------------- medals ---------------- */
function medals() {
  const ks = Object.keys(S.days).sort();
  let dn = 0, perf = 0, wk = 0;
  for (const k of ks) { const it = itemsFor(k); dn += it.filter(t => t.done).length; if (it.length >= 3 && it.every(t => t.done)) perf++; if (S.days[k].workout) wk++; }
  let best = 0, run = 0, prev = null;
  for (const k of ks.filter(k => S.days[k].energy)) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  let chals = 0; const c = S.profile.chal;
  if (c && Array.from({ length: 7 }, (_, i) => addDays(c.start, i)).every(k => day(k).chal || day(k).rest)) chals = 1;
  chals = Math.max(chals, S.profile.chalsDone || 0);
  const v = S.profile.voice || 0, rt = (S.profile.routines || []).length;
  return [
    ['First tick', 'Finish your first task', dn, 1, '#FF5A36'], ['Ten down', 'Finish 10 tasks', dn, 10, '#FF5A36'], ['Fifty strong', 'Finish 50 tasks', dn, 50, '#FF5A36'], ['Centurion', 'Finish 100 tasks', dn, 100, '#FF5A36'], ['Unstoppable', 'Finish 500 tasks', dn, 500, '#FF5A36'],
    ['Perfect day', 'Clear a day of 3+ tasks', perf, 1, '#C8B6FF'], ['Perfect ten', '10 perfect days', perf, 10, '#C8B6FF'],
    ['Checking in', '3 check-ins in a row', best, 3, '#FFE38A'], ['Self-aware', '7 check-ins in a row', best, 7, '#FFE38A'], ['In tune', '30 check-ins in a row', best, 30, '#FFE38A'],
    ['First sweat', 'Finish a 12-min workout', wk, 1, '#BDE8D2'], ['Ten sessions', '10 workouts', wk, 10, '#BDE8D2'], ['Fifty sessions', '50 workouts', wk, 50, '#BDE8D2'],
    ['Seven days', 'Complete a 7-day challenge', chals, 1, '#FFD3C4'], ['Creature of habit', 'Set up a daily routine', rt, 1, '#FFD3C4'], ['Said it', 'Plan by voice once', v, 1, '#E4DAFF'], ['Chatterbox', 'Plan by voice 25 times', v, 25, '#E4DAFF'],
  ];
}
function renderMedals() {
  const m = medals(), got = m.filter(x => x[2] >= x[3]).length;
  $('medalCount').textContent = got + ' of ' + m.length + ' earned';
  $('medals').innerHTML = m.map(([n, d, have, need, col]) => {
    const ok = have >= need;
    return `<div class="medal ${ok ? '' : 'off'}"><svg viewBox="0 0 72 72" aria-hidden="true"><path d="M24 4l7 18M48 4l-7 18" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="36" cy="44" r="24" fill="${ok ? col : 'none'}" stroke="currentColor" stroke-width="3" ${ok ? '' : 'stroke-dasharray="5 5"'}/>${ok ? '<path d="M36 31l4 8.5 9.2 1.2-6.8 6.3 1.8 9.1L36 51.6l-8.2 4.5 1.8-9.1-6.8-6.3 9.2-1.2z" fill="#17151C"/>' : ''}</svg><b>${esc(n)}</b><small>${esc(d)}</small>${ok ? '' : `<div class="pbar"><i style="width:${Math.min(100, have / need * 100)}%"></i></div>`}</div>`;
  }).join('');
}

/* ---------------- me ---------------- */
$('sign').innerHTML = '<option value="">Choose your sign</option>' + SIGNS.map(s => `<option>${s}</option>`).join('');
function renderMe() {
  const p = S.profile;
  if (document.activeElement !== $('name')) $('name').value = p.name || '';
  $('sign').value = p.sign || ''; $('cycOn').checked = !!p.cycOn; $('cycBox').hidden = !p.cycOn;
  if (document.activeElement !== $('cycStart')) $('cycStart').value = p.cycStart || '';
  if (document.activeElement !== $('cycLen')) $('cycLen').value = p.cycLen || 28;
  const th = p.theme === 'light' ? 'light' : p.theme === 'auto' && p.themeChosen ? 'auto' : 'dark';
  for (const b of $('themeSeg').children) b.setAttribute('aria-pressed', th === b.dataset.th);
  const sb = $('syncBody');
  if (cfg.token && cfg.gistId) {
    const ago = lastSync ? Math.max(0, Math.round((now() - lastSync) / 60000)) : null;
    sb.innerHTML = `<div class="ok-box">Connected to GitHub as @${esc(cfg.login || 'you')}</div>
     <p class="muted">${syncErr ? esc(syncErr) : ago === null ? 'Syncing…' : 'Last synced ' + (ago < 1 ? 'just now' : ago + ' min ago')}. Changes sync automatically whenever you open the app.</p>
     <p class="lab">Add your other devices</p>
     <ol class="steps"><li>Tap <b>Copy setup link</b> and send it to yourself (Notes, WhatsApp to yourself, AirDrop or email).</li><li>Open the link on your phone, iPad or laptop. It connects that device straight away.</li><li>On phone and iPad: Share → <b>Add to Home Screen</b> to open it like an app.</li></ol>
     <div class="row"><button class="btn hot" id="copyLink">Copy setup link</button><button class="btn ghost" id="syncNow">Sync now</button><button class="btn ghost" id="discon">Disconnect this device</button></div>
     <p class="note">The setup link contains your access key. Treat it like a password and don’t post it anywhere public.</p>`;
    $('copyLink').onclick = () => copy(location.origin + location.pathname + '#connect=' + cfg.token, 'Setup link copied. Open it on your other device.');
    $('syncNow').onclick = () => sync();
    $('discon').onclick = disconnect;
  } else {
    sb.innerHTML = `<p style="margin:0 0 6px">Your planner is saved on <b>this device only</b>. Connect your GitHub account once and your phone, laptop and iPad will all share the same plans.</p>
     <ol class="steps">
      <li><a href="https://github.com/settings/tokens/new?scopes=gist&description=Murmur%20planner" target="_blank" rel="noopener">Open this GitHub page</a> (sign in if asked).</li>
      <li>Set <b>Expiration</b> to <b>No expiration</b> (or a year), leave only <b>gist</b> ticked, then tap <b>Generate token</b>.</li>
      <li>Copy the token (starts with <code>ghp_</code>) and paste it below.</li>
     </ol>
     <form id="tokForm" class="add" autocomplete="off"><label for="tokIn" class="sr">GitHub token</label><input id="tokIn" placeholder="ghp_…" autocapitalize="off" spellcheck="false"><button class="btn hot">Connect</button></form>
     ${syncErr ? `<p class="note">${esc(syncErr)}</p>` : ''}
     <p class="muted" style="margin-top:12px">Your plans are stored in a secret gist on your own GitHub account — no other server involved. Anything already on this device is kept and merged.</p>`;
    $('tokForm').onsubmit = e => { e.preventDefault(); const v = $('tokIn').value.trim(); if (v) connect(v); };
  }
}
function copy(text, ok) {
  const done = () => { $('bkMsg').textContent = ''; toast(ok); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallback());
  else fallback();
  function fallback() { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) { prompt('Copy this:', text); } t.remove(); }
}
$('name').onchange = () => { S.profile.name = $('name').value.trim().slice(0, 40); putProfile(); };
$('sign').onchange = () => { S.profile.sign = $('sign').value; putProfile(); };
$('cycOn').onchange = () => { S.profile.cycOn = $('cycOn').checked; putProfile(); renderMe(); };
$('cycStart').onchange = () => { S.profile.cycStart = $('cycStart').value; putProfile(); };
$('cycLen').onchange = () => { const v = +$('cycLen').value; if (v >= 20 && v <= 45) { S.profile.cycLen = v; putProfile(); } };
$('themeSeg').onclick = e => { const b = e.target.closest('[data-th]'); if (!b) return; S.profile.theme = b.dataset.th; S.profile.themeChosen = true; putProfile(); applyTheme(); renderMe(); };
function applyTheme() {
  const p = S.profile, sys = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  const t = p.theme === 'light' ? 'light' : p.theme === 'auto' && p.themeChosen ? sys : 'dark';
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0E0C13' : '#FF5A36';
}
$('exportBtn').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
  a.download = 'murmur-backup-' + todayK() + '.json'; document.body.appendChild(a); a.click(); a.remove();
  $('bkMsg').textContent = 'Backup downloaded.';
};
$('importIn').onchange = async () => {
  const f = $('importIn').files[0]; if (!f) return;
  try { const o = JSON.parse(await f.text()); if (!o || !o.days) throw 0; S = merge(S, o); changed(); render(); $('bkMsg').textContent = 'Backup restored and merged.'; }
  catch (e) { $('bkMsg').textContent = 'That file isn’t a Murmur backup.'; }
  $('importIn').value = '';
};

/* ---------------- nav ---------------- */
const TABS = ['today', 'calendar', 'move', 'medals', 'me'];
function go(t) {
  tab = t;
  for (const b of document.querySelectorAll('.nav [data-tab]')) { if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  for (const v of TABS) $('v-' + v).hidden = v !== t;
  try { history.replaceState(null, '', '#' + t); } catch (e) {}
  render(); window.scrollTo(0, 0);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); });
function render() {
  applyTheme();
  if (tab === 'today') renderToday(); else if (tab === 'calendar') renderCal(); else if (tab === 'move') renderMove(); else if (tab === 'medals') renderMedals(); else renderMe();
}
// roll over to the new day if the app stays open past midnight
let lastDay = todayK();
setInterval(() => { const t = todayK(); if (t !== lastDay) { if (cur === lastDay) cur = t; lastDay = t; render(); } }, 60000);

const h = location.hash.slice(1);
go(TABS.includes(h) ? h : tab);
if (cfg.token && cfg.gistId) { setSync('Syncing…', ''); sync(); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
