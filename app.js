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
const mondayOf = k => addDays(k, -((parse(k).getDay() + 6) % 7));
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const uid = () => Math.random().toString(36).slice(2, 9);
const now = () => Date.now();
const hash = s => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDay = (k, o) => parse(k).toLocaleDateString(undefined, o || { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + pad(m) : '') + (h < 12 ? 'am' : 'pm'); };
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = m => { m = Math.max(0, Math.min(1439, Math.round(m))); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };

/* ================= state ================= */
/* profiles: each person has their own data + sync on this device */
const PK = 'murmur.profiles';
const PCOLORS = ['#C9B6FF', '#F9A8D4', '#7DD3FC', '#86EFAC', '#FCD34D', '#FDBA74', '#F0ABFC', '#A5B4FC'];
let PR = null;
try { PR = JSON.parse(localStorage.getItem(PK) || 'null'); } catch (e) {}
if (!PR || !Array.isArray(PR.list) || !PR.list.length) PR = { list: [{ id: 'main', name: '', color: PCOLORS[0], file: 'murmur-planner.json' }], active: 'main' };
const saveP = () => { try { localStorage.setItem(PK, JSON.stringify(PR)); } catch (e) {} };
const lsOf = p => p.id === 'main' ? 'murmur.data.v1' : 'murmur.data.' + p.id;
const lscOf = p => p.id === 'main' ? 'murmur.sync.v1' : 'murmur.sync.' + p.id;
let ME = PR.list.find(p => p.id === PR.active) || PR.list[0];
const LS = lsOf(ME), LSC = lscOf(ME);
const defProfile = () => ({
  u: 0, name: '', sign: '', dob: '', btime: '', bcity: '', cycOn: false, cycStart: '', cycLen: 28, chal: null, chalsDone: 0, voice: 0,
  theme: 'dark', themeChosen: false, routines: [],
  g: { sleepMin: 7, sleepMax: 9, water: 8, glass: 250, bottle: 500, workouts: 3, steps: 7500 },
  hab: { sleep: ['Phone away 30 min before bed'], food: ['Veggies with lunch', 'Fruit instead of sweets'], move: ['Stretch 10 min'] },
  weekHabit: 'Deep work 25 min', supps: [], streaks: [], unit: 'kg', gymPlans: []
});
const blank = () => ({ days: {}, profile: defProfile(), lists: {}, notes: {}, goals: {} });
function normalise(o) {
  const b = blank();
  if (!o || typeof o !== 'object') return b;
  const p = Object.assign(defProfile(), o.profile || {});
  p.g = Object.assign(defProfile().g, (o.profile || {}).g || {});
  p.hab = Object.assign(defProfile().hab, (o.profile || {}).hab || {});
  return { days: o.days || {}, profile: p, lists: o.lists || {}, notes: o.notes || {}, goals: o.goals || {} };
}
let S = blank();
try { S = normalise(JSON.parse(localStorage.getItem(LS) || 'null')); } catch (e) {}
let cfg = {};
try { cfg = JSON.parse(localStorage.getItem(LSC) || '{}') || {}; } catch (e) {}
const saveCfg = () => { try { localStorage.setItem(LSC, JSON.stringify(cfg)); } catch (e) {} };

let cur = todayK(), tab = 'today', calYear = new Date().getFullYear(), weekOf = mondayOf(todayK());

const day = k => S.days[k] || { k, u: 0, tasks: [], rdone: {}, energy: 0, mood: 0, sleep: '', workout: false, chal: false, rest: false };
function putDay(k, d) { d.k = k; d.u = now(); d.rdone = d.rdone || {}; S.days[k] = d; changed(); }
function putProfile() { S.profile.u = now(); changed(); }
function putItem(col, it) { it.u = now(); S[col][it.id] = it; changed(); }
let saveT;
function changed() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }, 50); queueSync(); }
const G = () => S.profile.g;

const routinesFor = k => (S.profile.routines || []).filter(r => !r.from || r.from <= k);
function itemsFor(k) {
  const d = day(k);
  const rs = routinesFor(k).map(r => ({ id: r.id, t: r.t, time: r.time, dur: r.dur, done: !!(d.rdone || {})[r.id], r: true }));
  return [...rs, ...d.tasks];
}
const scorePlanned = k => { if (!S.days[k]) return -1; const it = itemsFor(k); if (!it.length) return -1; return it.filter(t => t.done).length / it.length; };

/* ================= undo ================= */
let undo = null, toastT;
function snapshot(label) { undo = JSON.stringify(S); toast(label, true); }
function toast(t, canUndo, long) {
  $('toastTx').textContent = t; $('toastUndo').hidden = !canUndo; $('toast').hidden = false; $('toast').classList.toggle('tipt', !!long);
  clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, long ? 10000 : 6500);
}
$('toastUndo').onclick = () => {
  if (!undo) return;
  const old = normalise(JSON.parse(undo)), t = now();
  for (const k of new Set([...Object.keys(S.days), ...Object.keys(old.days)])) {
    if (JSON.stringify(S.days[k]) === JSON.stringify(old.days[k])) continue;
    S.days[k] = old.days[k] ? Object.assign(old.days[k], { u: t }) : { k, u: t, tasks: [], rdone: {}, energy: 0, mood: 0, sleep: '' };
  }
  for (const col of ['lists', 'notes', 'goals']) for (const id of new Set([...Object.keys(S[col]), ...Object.keys(old[col])])) {
    if (JSON.stringify(S[col][id]) === JSON.stringify(old[col][id])) continue;
    S[col][id] = old[col][id] ? Object.assign(old[col][id], { u: t }) : Object.assign(S[col][id], { del: true, u: t });
  }
  S.profile = old.profile; S.profile.u = t;
  undo = null; $('toast').hidden = true; changed(); render();
};

/* ================= GitHub Gist sync ================= */
const FILE = ME.file || 'murmur-planner.json', API = 'https://api.github.com';
let syncing = false, again = false, syncT = null, lastSync = 0, syncErr = '';
const gh = (path, opt = {}) => fetch(API + path, Object.assign({}, opt, {
  headers: Object.assign({ Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json' }, opt.body ? { 'Content-Type': 'application/json' } : {}),
  cache: 'no-store'
})).then(async r => { if (!r.ok) { const e = new Error(r.status === 401 ? 'GitHub rejected the key' : 'GitHub error ' + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json(); });
function merge(a, b) {
  b = normalise(b);
  const out = { days: Object.assign({}, a.days), profile: a.profile, lists: Object.assign({}, a.lists), notes: Object.assign({}, a.notes), goals: Object.assign({}, a.goals) };
  for (const [k, d] of Object.entries(b.days)) if (!out.days[k] || (d.u || 0) > (out.days[k].u || 0)) out.days[k] = d;
  for (const col of ['lists', 'notes', 'goals']) for (const [id, it] of Object.entries(b[col])) if (!out[col][id] || (it.u || 0) > (out[col][id].u || 0)) out[col][id] = it;
  if ((b.profile.u || 0) > (a.profile.u || 0)) out.profile = b.profile;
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
    const mergedStr = JSON.stringify(merged);
    const changedLocal = mergedStr !== JSON.stringify(S);
    if (mergedStr !== JSON.stringify(remote)) await gh('/gists/' + cfg.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: mergedStr } } }) });
    S = merged; try { localStorage.setItem(LS, mergedStr); } catch (e) {}
    lastSync = now(); syncErr = ''; setSync('Synced', 'on');
    if (changedLocal && !typing()) render();
  } catch (e) {
    syncErr = navigator.onLine === false ? 'Offline — will sync when back online' : (e.message || 'Sync failed');
    setSync(navigator.onLine === false ? 'Offline' : 'Sync problem', 'err');
  } finally {
    syncing = false;
    if (tab === 'me') renderSync();
    if (again) { again = false; queueSync(300); }
  }
}
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'range', 'button'].includes(a.type))); };
function queueSync(ms = 1500) { if (!cfg.token) return; clearTimeout(syncT); syncT = setTimeout(sync, ms); }
function setSync(t, cls) { $('syncTx').textContent = t; $('syncChip').className = 'syncchip ' + (cls || ''); }
async function connect(token) {
  cfg = { token: token.trim() }; setSync('Connecting…', '');
  try {
    const me = await gh('/user'); cfg.login = me.login;
    cfg.gistId = await findOrCreateGist();
    saveCfg(); await sync(); toast('Connected. This device now shares your planner.');
  } catch (e) {
    syncErr = e.status === 401 ? 'That key didn\u2019t work. Check you copied all of it.' : e.status === 403 || e.status === 404 ? 'The key needs the \u201cgist\u201d permission.' : 'Couldn\u2019t reach GitHub. Check your connection.';
    cfg = {}; saveCfg(); setSync('This device only', '');
  }
  renderSync();
}
function disconnect() { cfg = {}; saveCfg(); setSync('This device only', ''); syncErr = ''; renderSync(); }
window.addEventListener('focus', () => queueSync(200));
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueSync(200); else if (cfg.token) sync(); });
window.addEventListener('online', () => queueSync(200));
setInterval(() => { if (!document.hidden) queueSync(0); }, 90000);
(function fromLink() {
  const m = location.hash.match(/^#connect=([A-Za-z0-9_]+)(?:~([A-Za-z0-9_.-]+)~(.*))?$/);
  if (!m) return;
  const token = m[1], file = m[2] || 'murmur-planner.json'; let name = ''; try { name = decodeURIComponent(m[3] || ''); } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search + '#me');
  let p = PR.list.find(x => (x.file || 'murmur-planner.json') === file);
  if (!p) { p = { id: uid(), name: name.slice(0, 30) || 'New profile', color: PCOLORS[PR.list.length % PCOLORS.length], file }; PR.list.push(p); }
  if (p.id !== ME.id) { PR.active = p.id; saveP(); try { localStorage.setItem(lscOf(p), JSON.stringify({ token })); } catch (e) {} location.reload(); return; }
  tab = 'me'; connect(token);
})();
if (cfg.token && !cfg.gistId) setTimeout(() => connect(cfg.token), 0);

/* ================= content ================= */
const THOUGHTS = ['Rest is part of the plan, not a break from it.','Small steps still move you forward.','Done is kinder than perfect.','You don\u2019t have to do it all today. Just the next thing.','Drink the water. Then decide.','Your pace is allowed to change with your energy.','A quiet morning is a good morning.','Progress hides in boring days.','Be the friend to yourself you are to others.','One page, one glass, one walk. It adds up.','Some days you bloom, some days you grow roots.','Make it easy to start, and starting gets easy.','Protect your sleep like it\u2019s a meeting with your future self.','You can begin again at any minute of the day.','Fewer things, done with care.','Notice what gives you energy. Do more of that.','The plan serves you, not the other way round.','Breathe out longer than you breathe in.','Not every day needs to be productive. Some just need to be gentle.','A walk fixes more than you think.','Tidy one corner and the whole room feels lighter.','Say no to one thing so you can say a full yes to another.','Your best is different every day, and that\u2019s fine.','Little wins are still wins.','Start where you are. Use what you have.','Consistency beats intensity.','The hardest part is the first five minutes.','Leave today a little better than you found it.','Calm is a skill. You\u2019re practising.','You are allowed to take up space in your own calendar.'];
const QUESTS = ['Take yourself on a solo coffee date, no phone.','Write a thank-you message to someone who helped you this year.','Walk a street you\u2019ve never walked before.','Cook something you\u2019ve never made.','Spend 10 minutes outside without headphones.','Call someone you haven\u2019t spoken to in a while.','Clear one drawer that bugs you.','Read 10 pages of a book before bed.','Try a new song, artist or genre.','Watch the sunset, start to finish.','Leave your phone in another room for an hour.','Write down three things that went well today.','Stretch for 5 minutes as soon as you wake up.','Buy yourself flowers.','Do one thing you\u2019ve been putting off for weeks.','Sketch something in front of you, badly. That\u2019s the point.','Make your bed like a hotel.','Try a new café or bakery.','Plan a tiny adventure for the weekend.','Delete 50 old photos or screenshots.','Learn five words in a new language.','Give a genuine compliment to a stranger.','Have a meal with no screen.','Unsubscribe from five emails you never read.','Take the stairs every time today.','Make tea and drink it slowly, doing nothing else.','Send a voice note instead of a text.','Go to bed 30 minutes earlier than usual.','Write a letter to yourself one year from now.','Donate one thing you don\u2019t use.','Try a 10-minute guided meditation.','Find a viewpoint and look at the city.','Make a playlist for your mood today.','Water your plants or buy one.','Learn one fact and tell someone about it.'];
const READ = ['A small thing you\u2019ve been putting off wants five minutes today. Give it that and it stops weighing on you.','Say yes to the plan, not to every request. Protect one quiet hour.','Someone will be gladder to hear from you than you think.','Finish before you start something new. Momentum is on your side.','Your best idea today arrives while you\u2019re moving. Take the walk.','Keep it simple: three things done well beat ten half-done.','A good day to tidy one corner \u2014 a drawer, an inbox, a bag.','Rest is part of the plan today, not a break from it.','Be brave with one ask you\u2019ve been holding back.','Little wins stack up. Tick one early and ride the feeling.','Trust your first instinct on a choice you\u2019ve been circling.','Make room for fun. Put something you enjoy on the list.','Energy peaks in the afternoon. Use it for your workout.','Say no to one thing so you can say a proper yes to another.','A conversation you\u2019ve been dreading goes better than you expect.','Your lucky moment: golden hour. Be outside for it.'];
const SIGNS = [
  ['Capricorn', '\u2651', [12, 22], 'Steady wins. One brick a day builds the wall.'], ['Aquarius', '\u2652', [1, 20], 'Your odd idea is the good one. Write it down.'],
  ['Pisces', '\u2653', [2, 19], 'Feel it, then let it float by. Water helps, literally.'], ['Aries', '\u2648', [3, 21], 'Start fast, then pace yourself. Not everything is a race.'],
  ['Taurus', '\u2649', [4, 20], 'One glass, one page, one walk. It adds up.'], ['Gemini', '\u264A', [5, 21], 'Pick two things, not ten. Curiosity loves focus too.'],
  ['Cancer', '\u264B', [6, 21], 'Home base first. A tidy nest calms the whole day.'], ['Leo', '\u264C', [7, 23], 'Shine, then rest. Even the sun sets.'],
  ['Virgo', '\u264D', [8, 23], 'Good enough is a gift today. Let the list breathe.'], ['Libra', '\u264E', [9, 23], 'Balance is a verb. Adjust as you go.'],
  ['Scorpio', '\u264F', [10, 23], 'Go deep on one thing and let the rest stay shallow.'], ['Sagittarius', '\u2650', [11, 22], 'Plan a small adventure. Your spirit needs the horizon.']
];
function signOf(dob) {
  if (!dob) return null; const [, m, d] = dob.split('-').map(Number);
  const order = [['Capricorn',1,1],['Aquarius',1,20],['Pisces',2,19],['Aries',3,21],['Taurus',4,20],['Gemini',5,21],['Cancer',6,21],['Leo',7,23],['Virgo',8,23],['Libra',9,23],['Scorpio',10,23],['Sagittarius',11,22],['Capricorn',12,22]];
  let name = 'Capricorn'; for (const [n, om, od] of order) if (m > om || (m === om && d >= od)) name = n;
  return SIGNS.find(x => x[0] === name);
}
const mySign = () => signOf(S.profile.dob) || SIGNS.find(x => x[0] === S.profile.sign) || null;

/* ================= cycle + coach ================= */
function cycle(k) {
  const p = S.profile; if (!p.cycOn || !p.cycStart) return null;
  const len = +p.cycLen || 28, diff = daysBetween(p.cycStart, k);
  const n = ((diff % len) + len) % len + 1;
  const ph = n <= 5 ? ['Period', 'Go gentle. Rest and light tasks count as wins.'] : n <= 13 ? ['Follicular', 'Energy often rises now. A good day for new or harder tasks.'] : n <= 16 ? ['Ovulation', 'Often a social, high-energy window.'] : ['Luteal', 'Energy can dip later in this phase. Keep evenings light.'];
  return { n, name: ph[0], tip: ph[1], low: n <= 5 || n >= len - 3 };
}
function streakDays() { let n = 0, k = todayK(); if (scorePlanned(k) !== 1) k = addDays(k, -1); while (scorePlanned(k) === 1) { n++; k = addDays(k, -1); } return n; }
let coachHide = null;
function coachMsg() {
  const d = day(cur), it = itemsFor(cur), open = it.filter(t => !t.done), c = cycle(cur), h = new Date().getHours(), isToday = cur === todayK();
  const low = d.rough || (d.energy && d.energy <= 2) || (d.sleep !== '' && +d.sleep < 6) || (c && c.low && !d.energy);
  let msg, acts = [];
  if (d.rough) { msg = open.length ? 'Minimum mode is on. Just \u201c' + open[0].t + '\u201d today, plus water and an early night. That\u2019s a full day.' : 'Minimum mode is on. Water, something warm to eat, early night. You\u2019re doing fine.'; }
  else if (!it.length) msg = 'Nothing planned yet. Tell me what\u2019s on and I\u2019ll lay it out for you.';
  else if (!open.length) { const s = streakDays(); msg = 'All done. That\u2019s a perfect day' + (s > 1 ? ' \u2014 ' + s + ' in a row!' : '!') + ' Go enjoy the rest of it.'; }
  else if (low && open.length > 2) { msg = 'You\u2019re running low today. Want me to keep your 2 most important tasks and move the rest to tomorrow?'; acts = [['Yes, lighten it', 'lighten'], ['Swap in a stretch', 'stretch'], ['Not now', 'dismiss']]; }
  else if (low) { msg = 'Low-energy day. Just \u201c' + open[0].t + '\u201d and call it a win.'; }
  else if (isToday && h >= 15 && (d.water || 0) < G().water / 2) msg = 'It\u2019s afternoon and you\u2019re under half your water. Grab a glass, then \u201c' + open[0].t + '\u201d.';
  else if (d.energy >= 4) msg = 'Good energy! Tackle \u201c' + open[0].t + '\u201d first while it lasts.';
  else if (isToday && h >= 20 && open.length) { msg = open.length + ' left and it\u2019s getting late. Move them to tomorrow?'; acts = [['Move to tomorrow', 'allLater'], ['Not now', 'dismiss']]; }
  else msg = (it.length - open.length) + ' done, ' + open.length + ' to go. Next up: \u201c' + open[0].t + '\u201d.';
  if (!d.energy && !d.rough && it.length && isToday) msg += ' A quick check-in helps me pace your day.';
  return { msg, acts: coachHide === cur ? [] : acts };
}
function renderCoach() {
  const c = coachMsg();
  $('coach').innerHTML = `<div class="who"><svg width="44" height="44" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="17" fill="#1A1233"/><circle cx="12" cy="15" r="2.3" fill="#FFD0DF"/><circle cx="22" cy="15" r="2.3" fill="#FFD0DF"/><path d="M11 21q6 5 12 0" stroke="#FFD0DF" stroke-width="2" fill="none" stroke-linecap="round"/></svg><div><strong>Pip, your coach</strong><p>${esc(c.msg)}</p></div></div>` +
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
  if (!mv.length) { toast('Only daily routines left \u2014 those stay put.'); return; }
  snapshot('Moved ' + mv.length + ' to tomorrow');
  const n = day(nx); n.tasks = [...n.tasks, ...mv]; d.tasks = d.tasks.filter(t => !mv.includes(t));
  putDay(nx, n); putDay(cur, d); render();
};

/* ================= coach tips per area ================= */
function last7(fn) { const out = []; for (let i = 0; i < 7; i++) { const k = addDays(cur, -i), d = S.days[k]; if (d) { const v = fn(d); if (v !== null && v !== undefined && v !== '') out.push(+v); } } return out; }
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function tipFor(area) {
  const g = G(), d = day(cur);
  if (area === 'sleep') {
    const a = avg(last7(x => x.sleep)); if (a === null) return 'Log last night\u2019s sleep on the dial. After a few nights I can spot your pattern.';
    if (a < g.sleepMin - 1) return 'You\u2019re averaging ' + a.toFixed(1) + 'h, well under your ' + g.sleepMin + 'h goal. Try moving bedtime 15 minutes earlier each night this week, and dim screens an hour before.';
    if (a < g.sleepMin) return 'Averaging ' + a.toFixed(1) + 'h \u2014 close! A fixed wake-up time, even at weekends, is the quickest way to close the gap.';
    return 'Averaging ' + a.toFixed(1) + 'h. Lovely. Keep your bed and wake times within an hour of each other to protect it.';
  }
  if (area === 'water') {
    const a = avg(last7(x => x.water || 0)); const w = d.water || 0;
    if (w >= g.water) return 'Goal reached today. Anything more is a bonus; don\u2019t force it before bed.';
    return 'You\u2019re at ' + w + ' of ' + g.water + ' glasses' + (a !== null ? ' (7-day average ' + a.toFixed(1) + ')' : '') + '. Tie a glass to something you already do: one with every meal, one after every bathroom break.';
  }
  const wk = weekWorkouts(cur);
  if (wk >= g.workouts) return 'Weekly goal done (' + wk + ' of ' + g.workouts + '). Extra days can be easy walks or stretching.';
  return wk + ' of ' + g.workouts + ' workouts this week. Short counts: a 5-minute workout on a busy day keeps the habit alive.';
}
document.addEventListener('click', e => { const b = e.target.closest('[data-tip]'); if (b) toast(tipFor(b.dataset.tip), false, true); });
function statusOf(el, val, goal, mid) {
  el.className = 'status'; if (val === null) { el.textContent = ''; el.hidden = true; return; } el.hidden = false;
  if (val >= goal) { el.classList.add('good'); el.textContent = 'On track'; }
  else if (val >= mid) { el.classList.add('mid'); el.textContent = 'Getting there'; }
  else { el.classList.add('low'); el.textContent = 'Needs love'; }
}

/* ================= TODAY ================= */
let editing = null;
function renderToday() {
  const t0 = todayK(), diff = daysBetween(t0, cur), d = day(cur);
  const h = new Date().getHours(), nm = profName() ? ', ' + profName() : '';
  $('hello').textContent = diff === 0 ? (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + nm : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : diff > 0 ? 'In ' + diff + ' days' : Math.abs(diff) + ' days ago';
  $('dayTitle').textContent = fmtDay(cur);
  $('goToday').hidden = diff === 0;
  document.body.classList.toggle('min', !!d.rough);
  renderWrapBanner();
  $('minimumBox').hidden = !d.rough; $('roughBtn').setAttribute('aria-pressed', !!d.rough); $('roughBtn').textContent = d.rough ? 'Minimum mode on' : 'Rough day?';
  const mon = mondayOf(cur); let w = '';
  for (let i = 0; i < 7; i++) {
    const k = addDays(mon, i), dd = parse(k), sc = scorePlanned(k);
    w += `<button data-day="${k}" aria-pressed="${k === cur}" aria-label="${esc(fmtDay(k))}">${esc(dd.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3))}<b>${dd.getDate()}</b><i class="${sc < 0 ? '' : sc === 1 ? 'f' : 'p'}"></i></button>`;
  }
  $('weekStrip').innerHTML = w;
  const it = itemsFor(cur), done = it.filter(t => t.done).length, pct = it.length ? done / it.length : 0;
  const C = 2 * Math.PI * 50; $('ringFg').style.strokeDasharray = C; $('ringFg').style.strokeDashoffset = C * (1 - pct);
  $('ringNum').textContent = it.length ? Math.round(pct * 100) + '%' : '0';
  $('ringSub').textContent = it.length ? done + ' of ' + it.length + ' done' : 'nothing yet';
  $('ring').setAttribute('aria-label', done + ' of ' + it.length + ' tasks done');
  $('planSub').textContent = it.length ? (it.length - done) + ' left' : '';
  const sorted = [...it].sort((a, b) => (a.done - b.done) || ((a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0));
  const grpOf = t => t.done ? 'Done' : !t.time ? 'Anytime' : +t.time.slice(0, 2) < 12 ? 'Morning' : +t.time.slice(0, 2) < 17 ? 'Afternoon' : 'Evening';
  let html = '';
  for (const g of ['Morning', 'Afternoon', 'Evening', 'Anytime', 'Done']) { const ts = sorted.filter(t => grpOf(t) === g); if (ts.length) html += `<p class="grp">${g}</p>` + ts.map(taskRow).join(''); }
  $('tasks').innerHTML = html || `<div class="empty"><b>A blank page</b>Say or type your plan above, or add a task below.</div>`;
  if (editing) { const el = $('edit-' + editing); if (el) { el.focus(); el.select(); } }
  const sc = (id, val, labels) => { $(id).innerHTML = labels.map((l, i) => `<button aria-pressed="${val === i + 1}" data-v="${i + 1}"><i>${i + 1}</i>${esc(l)}</button>`).join(''); };
  sc('energy', d.energy, ['Drained', 'Low', 'Okay', 'Good', 'Buzzing']);
  sc('mood', d.mood, ['Rough', 'Meh', 'Fine', 'Happy', 'Great']);
  $('ckSub').textContent = d.energy || d.mood ? 'Saved' : '';
  const c = cycle(cur); $('cycleLine').hidden = !c;
  if (c) $('cycleLine').innerHTML = `<b>Cycle day ${c.n} · ${esc(c.name)}.</b> ${esc(c.tip)}`;
  renderCoach(); renderSleep(); renderWater(); renderMoveCard(); renderHabitWeek(); renderSupps(); renderStreaks(); renderSmall();
}
function taskRow(t) {
  const id = esc(t.id);
  const label = editing === t.id ? `<input class="edit" id="edit-${id}" value="${esc(t.t)}" data-edit="${id}" aria-label="Edit task">` : `<span class="t" data-startedit="${id}">${esc(t.t)}</span>`;
  return `<div class="task ${t.done ? 'done' : ''}">
   <button class="chk" role="checkbox" aria-checked="${!!t.done}" aria-label="Done: ${esc(t.t)}" data-tick="${id}" data-r="${t.r ? 1 : ''}">${t.done ? '<svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3 3 7-7" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>' : ''}</button>
   ${label}${t.r ? '<span class="tm" title="Repeats every day">Daily</span>' : ''}${t.ext ? '<span class="tm">Calendar</span>' : ''}${t.time ? `<span class="tm">${esc(fmtTime(t.time))}</span>` : ''}
   ${!t.r && !t.done ? `<button class="mini" data-later="${id}" aria-label="Move to tomorrow" title="Move to tomorrow"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg></button>` : ''}
   <button class="mini" data-del="${id}" data-r="${t.r ? 1 : ''}" aria-label="Delete ${esc(t.t)}" title="${t.r ? 'Stop this daily routine' : 'Delete'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
}
function editDay(fn, label, k) { k = k || cur; if (label) snapshot(label); const d = day(k); fn(d); putDay(k, d); render(); }
$('tasks').addEventListener('click', e => {
  const b = e.target.closest('[data-tick],[data-del],[data-later],[data-startedit]'); if (!b) return;
  if (b.dataset.startedit) { editing = b.dataset.startedit; render(); return; }
  if (b.dataset.tick) { const id = b.dataset.tick; editDay(d => { if (b.dataset.r) { d.rdone = d.rdone || {}; d.rdone[id] = !d.rdone[id]; } else { const t = d.tasks.find(x => x.id === id); if (t) t.done = !t.done; } }); return; }
  if (b.dataset.del) { const id = b.dataset.del;
    if (b.dataset.r) { snapshot('Daily routine stopped'); S.profile.routines = S.profile.routines.filter(r => r.id !== id); putProfile(); render(); }
    else editDay(d => { d.tasks = d.tasks.filter(x => x.id !== id); }, 'Task deleted'); return; }
  if (b.dataset.later) { const nx = addDays(cur, 1), id = b.dataset.later; editDay(d => { const t = d.tasks.find(x => x.id === id); d.tasks = d.tasks.filter(x => x !== t); const n = day(nx); n.tasks.push(t); putDay(nx, n); }, 'Moved to tomorrow'); }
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
$('addForm').onsubmit = e => { e.preventDefault(); const v = $('addIn').value.trim(); if (!v) return; editDay(d => d.tasks.push({ id: uid(), t: v, time: $('addTime').value || '', done: false })); $('addIn').value = ''; $('addTime').value = ''; $('addIn').focus(); };
for (const id of ['energy', 'mood']) $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; const v = +b.dataset.v; editDay(d => { d[id] = d[id] === v ? 0 : v; }); };
$('weekStrip').onclick = e => { const b = e.target.closest('[data-day]'); if (b) { cur = b.dataset.day; editing = null; render(); } };
$('prev').onclick = () => { cur = addDays(cur, -1); editing = null; render(); };
$('next').onclick = () => { cur = addDays(cur, 1); editing = null; render(); };
$('goToday').onclick = () => { cur = todayK(); render(); };
$('roughBtn').onclick = () => editDay(d => { d.rough = !d.rough; });
$('roughOff').onclick = () => editDay(d => { d.rough = false; });

/* habits (sleep / food / move) */
function habitList(area, boxId) {
  const d = day(cur), hd = d.hd || {};
  $(boxId).innerHTML = (S.profile.hab[area] || []).filter(Boolean).map(h => { const k = area + ':' + h; return `<label class="hab"><input type="checkbox" data-hab="${esc(k)}" ${hd[k] ? 'checked' : ''}><span class="box"></span><span class="ht">${esc(h)}</span></label>`; }).join('');
}
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.hab; if (k) editDay(d => { d.hd = d.hd || {}; d.hd[k] = e.target.checked; }); });

/* sleep dial */
const CX = 120, CY = 130, R = 96;
const angOf = h => Math.PI * (1 - h / 12);
const pt = (a, r) => [CX + r * Math.cos(a), CY - r * Math.sin(a)];
(function ticks() { let s = ''; for (let i = 0; i <= 48; i++) { const a = Math.PI * (1 - i / 48), [x1, y1] = pt(a, R - 4), [x2, y2] = pt(a, R + (i % 4 ? 6 : 12)); s += `<line class="dial-tick" data-i="${i}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`; } $('dialTicks').innerHTML = s; })();
function sleepWord(h) { const g = G(); return h < 5 ? 'poor' : h < g.sleepMin ? 'fair' : h <= g.sleepMax ? 'good' : 'long'; }
function drawDial(h) {
  const a = angOf(h), [kx, ky] = pt(a, R - 30);
  $('dialKnob').setAttribute('cx', kx.toFixed(1)); $('dialKnob').setAttribute('cy', ky.toFixed(1));
  const [sx, sy] = pt(Math.PI, R - 12), [ex, ey] = pt(a, R - 12);
  $('dialArc').setAttribute('d', h > 0 ? `M${CX} ${CY} L${sx.toFixed(1)} ${sy.toFixed(1)} A${R - 12} ${R - 12} 0 0 1 ${ex.toFixed(1)} ${ey.toFixed(1)} Z` : '');
  for (const t of $('dialTicks').children) t.classList.toggle('on', +t.dataset.i <= h * 4);
  $('dialSvg').setAttribute('aria-valuenow', h); $('dialSvg').setAttribute('aria-valuetext', h + ' hours');
  $('sleepNum').textContent = h ? (Number.isInteger(h) ? h : h.toFixed(h * 4 % 2 ? 2 : 1).replace(/0$/, '')) : '–';
}
function renderSleep() {
  const d = day(cur), g = G(), h = d.sleep === '' || d.sleep === undefined ? 0 : +d.sleep;
  if (!dialDrag) drawDial(h);
  $('sleepGoal').textContent = 'Goal: ' + g.sleepMin + ' to ' + g.sleepMax + ' hours';
  $('sleepTimes').textContent = d.bed && d.wake ? d.bed + ' to ' + d.wake + ' · ' + sleepWord(h) : h ? h + 'h · ' + sleepWord(h) : 'Drag the dial to log last night';
  if (document.activeElement !== $('bedIn')) $('bedIn').value = d.bed || '';
  if (document.activeElement !== $('wakeIn')) $('wakeIn').value = d.wake || '';
  const a = avg(last7(x => x.sleep)); statusOf($('sleepStatus'), a, g.sleepMin, g.sleepMin - 1);
  habitList('sleep', 'sleepHabits');
}
let dialDrag = false, dialVal = 0;
function dialFromEvent(e) {
  const r = $('dialSvg').getBoundingClientRect(), sx = 240 / r.width;
  const x = (e.clientX - r.left) * sx - CX, y = CY - (e.clientY - r.top) * sx;
  let a = Math.atan2(Math.max(y, 0), x); if (y < 0) a = x < 0 ? Math.PI : 0;
  return Math.round((1 - a / Math.PI) * 12 * 4) / 4;
}
$('dialSvg').addEventListener('pointerdown', e => { dialDrag = true; $('dialSvg').setPointerCapture(e.pointerId); dialVal = dialFromEvent(e); drawDial(dialVal); });
$('dialSvg').addEventListener('pointermove', e => { if (!dialDrag) return; dialVal = dialFromEvent(e); drawDial(dialVal); });
$('dialSvg').addEventListener('pointerup', () => { if (!dialDrag) return; dialDrag = false; editDay(d => { d.sleep = String(dialVal); d.bed = ''; d.wake = ''; }); });
$('dialSvg').addEventListener('keydown', e => { const d = day(cur), v = d.sleep === '' ? 7 : +d.sleep; let n = null; if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = v + 0.25; if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = v - 0.25; if (n !== null) { e.preventDefault(); editDay(x => { x.sleep = String(Math.max(0, Math.min(12, n))); }); $('dialSvg').focus(); } });
$('exactBtn').onclick = () => { $('exactBox').hidden = !$('exactBox').hidden; };
function exactChange() { const b = $('bedIn').value, w = $('wakeIn').value; editDay(d => { d.bed = b; d.wake = w; if (b && w) d.sleep = String(Math.round(((toMin(w) - toMin(b) + 1440) % 1440) / 15) / 4); }); }
$('bedIn').onchange = exactChange; $('wakeIn').onchange = exactChange;

/* water */
function renderWater() {
  const d = day(cur), g = G(), w = Math.round((d.water || 0) * 10) / 10, frac = Math.min(1, w / g.water);
  $('wGlasses').textContent = w; $('wGoal').textContent = g.water;
  $('wLitres').textContent = (w * g.glass / 1000).toFixed(2).replace(/\.?0+$/, '') + ' of ' + (g.water * g.glass / 1000).toFixed(2).replace(/\.?0+$/, '') + ' L';
  $('waterG').style.transform = `translateY(${(127 - frac * 118 - 10).toFixed(1)}px)`;
  $('wDashes').innerHTML = Array.from({ length: g.water }, (_, i) => `<i class="${i < Math.floor(w) ? 'on' : ''}"></i>`).join('');
  $('addBottle').textContent = '+ bottle ' + (g.bottle / 1000).toString().replace(/^0/, '0') + ' L';
  $('undoWater').disabled = !(d.wlog && d.wlog.length);
  const a = avg(last7(x => x.water || 0)); statusOf($('waterStatus'), a === null ? null : a, g.water, g.water * 0.6);
  habitList('food', 'foodHabits');
}
const addWater = n => editDay(d => { d.water = Math.round(((d.water || 0) + n) * 100) / 100; d.wlog = [...(d.wlog || []), n]; });
$('addGlass').onclick = () => addWater(1);
$('addBottle').onclick = () => addWater(G().bottle / G().glass);
$('undoWater').onclick = () => editDay(d => { const l = d.wlog || []; const n = l.pop() || 0; d.wlog = l; d.water = Math.max(0, Math.round(((d.water || 0) - n) * 100) / 100); });

/* move card */
function weekWorkouts(k) { const m = mondayOf(k); let n = 0; for (let i = 0; i < 7; i++) if (day(addDays(m, i)).workout) n++; return n; }
function renderMoveCard() {
  const d = day(cur), g = G(), wk = weekWorkouts(cur);
  $('moveGoal').textContent = 'Goal: ' + g.workouts + ' workouts a week · ' + g.steps.toLocaleString() + ' steps a day · ' + wk + ' done this week';
  const s = $('slideIn'), box = $('slideBox');
  if (document.activeElement !== s) { s.value = d.workout ? 100 : 0; box.style.setProperty('--p', (d.workout ? 100 : 0) + '%'); }
  box.classList.toggle('done', !!d.workout); $('slideTx').textContent = d.workout ? 'Done ✓' : 'Workout';
  $('slideLab').textContent = d.workout ? 'Slide back to undo' : 'Slide when you\u2019ve done your workout';
  if (document.activeElement !== $('stepsIn')) $('stepsIn').value = d.steps || '';
  statusOf($('moveStatus'), wk, g.workouts, Math.ceil(g.workouts / 2));
  habitList('move', 'moveHabits');
}
$('slideIn').addEventListener('input', () => $('slideBox').style.setProperty('--p', $('slideIn').value + '%'));
$('slideIn').addEventListener('change', () => {
  const v = +$('slideIn').value, d = day(cur);
  if (!d.workout && v >= 90) { editDay(x => { x.workout = true; }); toast('Workout logged. Nice!'); }
  else if (d.workout && v <= 30) editDay(x => { x.workout = false; });
  else renderMoveCard();
  $('slideIn').blur();
});
$('stepsIn').onchange = () => editDay(d => { d.steps = Math.max(0, parseInt($('stepsIn').value) || 0); });

/* habit of the week */
function renderHabitWeek() {
  const m = mondayOf(cur), name = S.profile.weekHabit || 'Deep work 25 min';
  let n = 0, dots = '';
  for (let i = 0; i < 7; i++) { const k = addDays(m, i), on = !!day(k).habit; if (on) n++; dots += `<i class="${on ? 'on' : ''} ${k === cur ? 'now' : ''}" title="${esc(fmtDay(k, { weekday: 'long' }))}"></i>`; }
  const did = !!day(cur).habit;
  $('habitBox').innerHTML = `<label for="whIn" class="sr">Habit of the week</label><input id="whIn" value="${esc(name)}" list="whList"><datalist id="whList">${['Deep work 25 min', 'Read 20 minutes', 'No phone first hour', 'Walk after lunch', 'Journal 5 minutes', 'Meditate 10 minutes', 'In bed by 11'].map(x => `<option value="${x}">`).join('')}</datalist>
   <div class="habweek" style="margin-top:12px"><b>${n}</b><span class="muted">/ 7 days this week</span></div><div class="dots7">${dots}</div>
   <button class="btn ${did ? 'ghost' : 'hot'}" id="whDo">${did ? 'Done today ✓' : 'I did it today'}</button>`;
  $('whIn').onchange = () => { S.profile.weekHabit = $('whIn').value.trim().slice(0, 60) || 'Deep work 25 min'; putProfile(); };
  $('whDo').onclick = () => editDay(d => { d.habit = !d.habit; });
}
/* supplements */
const PILL = c => `<svg class="pillsvg" viewBox="0 0 34 20" aria-hidden="true"><rect x="1" y="1" width="32" height="18" rx="9" fill="${c}" stroke="rgba(0,0,0,.2)"/><path d="M17 1v18" stroke="rgba(0,0,0,.2)"/><rect x="17" y="1" width="16" height="18" rx="9" fill="#fff" opacity=".55"/></svg>`;
const PCOL = ['#F9A8D4', '#A78BFA', '#7DD3FC', '#FCD34D', '#86EFAC', '#FDA4AF'];
function renderSupps() {
  const d = day(cur), taken = d.supp || {}, ss = S.profile.supps || [];
  $('suppBox').innerHTML = (ss.length ? `<div class="supps">${ss.map((s, i) => `<button class="supp" data-supp="${esc(s.id)}" aria-pressed="${!!taken[s.id]}">${PILL(PCOL[i % PCOL.length])}${esc(s.name)}${taken[s.id] ? '<small>Taken</small>' : ''}<span class="x" data-suppdel="${esc(s.id)}" role="button" aria-label="Remove ${esc(s.name)}">×</span></button>`).join('')}</div>` : '<p class="muted" style="margin-bottom:10px">Add vitamins or meds you take daily, then tap to mark them taken.</p>') +
    `<form class="add" id="suppForm" autocomplete="off" style="margin-top:0"><label for="suppIn" class="sr">Add supplement</label><input id="suppIn" placeholder="e.g. Vitamin D, Iron, Omega-3"><button class="btn ghost">Add</button></form>`;
  $('suppForm').onsubmit = e => { e.preventDefault(); const v = $('suppIn').value.trim(); if (!v) return; S.profile.supps = [...ss, { id: uid(), name: v.slice(0, 30) }]; putProfile(); render(); };
}
$('suppBox').addEventListener('click', e => {
  const del = e.target.closest('[data-suppdel]'); if (del) { e.stopPropagation(); snapshot('Supplement removed'); S.profile.supps = S.profile.supps.filter(s => s.id !== del.dataset.suppdel); putProfile(); render(); return; }
  const b = e.target.closest('[data-supp]'); if (b) editDay(d => { d.supp = d.supp || {}; d.supp[b.dataset.supp] = !d.supp[b.dataset.supp]; });
});
/* streaks */
const MILES = [3, 7, 14, 30, 60, 100, 180, 365];
function renderStreaks() {
  const st = S.profile.streaks || [];
  $('streakBox').innerHTML = st.map(s => {
    const n = Math.max(0, daysBetween(s.start, todayK())), next = MILES.find(m => m > n);
    return `<div class="streak"><b>${n}</b><div><strong>${esc(s.name)}</strong><small>${n === 1 ? 'day' : 'days'}${next ? ' · next medal at ' + next : ''}</small></div><button class="btn ghost sm" data-sreset="${esc(s.id)}">Slipped</button><button class="mini" data-sdel="${esc(s.id)}" aria-label="Remove ${esc(s.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  }).join('') + (st.length ? '' : '<p class="muted">Track days without something: sugar, alcohol, smoking, late-night scrolling.</p>') +
    `<div class="chips" style="margin:12px 0 0">${['Sugar-free', 'No alcohol', 'No smoking', 'No scrolling in bed'].filter(x => !st.some(s => s.name === x)).map(x => `<button data-sadd="${x}">+ ${x}</button>`).join('')}<button data-sadd="">+ Other</button></div>`;
}
$('streakBox').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.sadd !== undefined) {
    const add = name => { S.profile.streaks = [...(S.profile.streaks || []), { id: uid(), name, start: todayK() }]; putProfile(); render(); };
    if (b.dataset.sadd) add(b.dataset.sadd); else modal('New streak', `<label>What are you going without?<input id="mIn" placeholder="e.g. Fast food"></label>`, [['Start', () => { const v = $('mIn').value.trim(); if (v) add(v.slice(0, 40)); }]]);
  }
  if (b.dataset.sreset) { snapshot('Streak reset. Day 0 is a fresh start.'); const s = S.profile.streaks.find(x => x.id === b.dataset.sreset); if (s) { s.start = todayK(); putProfile(); render(); } }
  if (b.dataset.sdel) { snapshot('Streak removed'); S.profile.streaks = S.profile.streaks.filter(x => x.id !== b.dataset.sdel); putProfile(); render(); }
});
/* thought, stars, quest, calm */
function renderSmall() {
  $('thought').textContent = THOUGHTS[hash('t' + cur) % THOUGHTS.length];
  const s = mySign();
  if (!s) { $('starSign').textContent = 'Add your birthday'; $('starText').textContent = 'See your sign come alive, with a fresh reading every day.'; $('starLink').textContent = 'Add birthday →'; }
  else { $('starSign').textContent = s[1] + '\uFE0E ' + s[0]; $('starText').textContent = READ[hash(s[0] + cur) % READ.length]; $('starLink').textContent = 'Open your stars →'; }
  const d = day(cur), qi = (hash('q' + cur) + (d.qoff || 0)) % QUESTS.length;
  $('questTx').textContent = QUESTS[qi];
  $('questDone').textContent = d.quest ? 'Done ✓' : 'Done'; $('questDone').className = 'btn ' + (d.quest ? 'hot' : '');
  $('calmStatus').hidden = !d.calm; $('calmStatus').textContent = 'Done today'; $('calmStatus').className = 'status good';
}
$('questDone').onclick = () => { const was = day(cur).quest; editDay(d => { d.quest = !d.quest; }); if (!was) toast('Side quest complete!'); };
$('questNext').onclick = () => editDay(d => { d.qoff = (d.qoff || 0) + 1; d.quest = false; });
let bT = null;
$('breathe').onclick = () => {
  const ov = $('breath'), c = $('bcircle'); ov.hidden = false; let step = 0; const steps = ['Breathe in', 'Hold', 'Breathe out', 'Hold'], total = 16;
  const run = () => {
    if (step >= total) { clearInterval(bT); ov.hidden = true; editDay(d => { d.calm = true; }); toast('One calm minute done.'); return; }
    const ph = step % 4; $('bword').textContent = steps[ph]; $('bleft').textContent = Math.ceil((total - step) / 4) + ' rounds left';
    if (ph === 0) c.classList.add('big'); if (ph === 2) c.classList.remove('big'); step++;
  };
  run(); bT = setInterval(run, 4000); $('bstop').focus();
};
$('bstop').onclick = () => { clearInterval(bT); $('breath').hidden = true; $('bcircle').classList.remove('big'); };

/* ================= say it ================= */
const WD = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5 };
const num = w => NUMW[w.toLowerCase()] ?? parseFloat(w);
function whenTo(w) {
  w = w.toLowerCase().replace(/^(on|to|till|until|for)\s+/, '').trim();
  if (/^(tomorrow|tmrw|tmr)/.test(w)) return addDays(cur, 1);
  if (/^(today|tonight|later today)/.test(w)) return cur;
  if (/^next week/.test(w)) return addDays(cur, 7);
  const word = (/^[a-z]+/.exec(w) || [''])[0];
  const i = word.length >= 3 ? WD.findIndex(x => x.startsWith(word.slice(0, 3)) && (word.length <= 3 || x.startsWith(word.replace(/s$/, '')) || word.startsWith(x))) : -1;
  if (i >= 0) { const n = (i - parse(cur).getDay() + 7) % 7 || 7; return addDays(cur, n); }
  const m = w.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3})/) || w.match(/^([a-z]{3})[a-z]*\s+(\d{1,2})/);
  if (m) { let dd, mm; if (/^\d/.test(m[1])) { dd = +m[1]; mm = MONTHS.indexOf(m[2]); } else { mm = MONTHS.indexOf(m[1]); dd = +m[2]; }
    if (mm >= 0) { const y = parse(cur).getFullYear(); let k = key(new Date(y, mm, dd)); if (k < cur) k = key(new Date(y + 1, mm, dd)); return k; } }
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
const STOP = new Set(['the','did','done','finished','with','and','for','my','went','have','has','just','already','completed','all','some','that','this','was','got',"i've",'off','out']);
const stem = w => w.replace(/(ing|ed|es|s)$/, '');
function match(items, s) {
  const words = s.toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/).filter(x => x.length > 2 && !STOP.has(x)).map(stem);
  let best = null, bs = 0;
  for (const t of items) { const tw = t.t.toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/).map(stem);
    const sc = words.filter(x => tw.some(y => y && (y === x || (x.length > 3 && (y.startsWith(x) || x.startsWith(y)))))).length; if (sc > bs) { bs = sc; best = t; } }
  return bs ? best : null;
}
function parseSay(text) {
  const items = itemsFor(cur), out = { done: [], add: [], move: [], routine: [], water: 0, sleep: null, steps: null, workout: false };
  const parts = text.split(/[,;]|\.(?=\s|$)|\b(?:and then|then|also|plus)\b|\band\b(?=\s+(?:i\s+)?(?:did|done|finished|move|push|add|call|buy|book|send|email|text|pay|clean|cook|go|pick|need|have to|gotta|remind|drank|had|slept|walked))/i);
  for (let p of parts) {
    p = p.trim().replace(/^(?:and|so|ok|okay|um|uh)\s+/i, ''); if (!p) continue;
    let m = p.match(/^(?:i\s+)?(?:drank|had|drink)\s+(\w+)\s+(?:more\s+)?(glass(?:es)?|bottles?|litres?|liters?|l)\b(?:\s+of\s+water)?/i);
    if (m) { const n = num(m[1]); if (!isNaN(n)) { const u = m[2].toLowerCase(); out.water += /bottle/.test(u) ? n * G().bottle / G().glass : /^l/.test(u) ? n * 1000 / G().glass : n; continue; } }
    m = p.match(/^(?:i\s+)?slept\s+(?:for\s+)?(\d+(?:\.\d+)?|\w+)\s*(?:and a half\s*)?(?:h|hrs?|hours?)/i);
    if (m) { let n = num(m[1]); if (/and a half/i.test(p)) n += 0.5; if (!isNaN(n)) { out.sleep = Math.min(12, n); continue; } }
    m = p.match(/(\d[\d,.]*)\s*(k)?\s*steps/i);
    if (m) { out.steps = Math.round(parseFloat(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1)); continue; }
    if (/^(?:i\s+)?(?:did|done|finished|went to)\s+(?:my\s+|a\s+|the\s+)?(?:workout|gym|training|exercise)\b/i.test(p) && !match(items.filter(x => !x.done), p)) { out.workout = true; continue; }
    m = p.match(/^(?:please\s+)?(?:move|push|postpone|shift|reschedule|bump|delay)\s+(.+?)\s+(?:to|till|until|for|on)\s+(.+)$/i);
    if (m) { const t = match(items.filter(x => !x.r), m[1]), to = whenTo(m[2]);
      if (t && to) { out.move.push({ id: t.id, date: to }); continue; }
      const fresh = to && match(out.add, m[1]); if (fresh) { fresh.date = to; continue; } }
    m = p.match(/^(?:add\s+)?(?:every\s*day|daily)[:\s]+(.+)$/i) || p.match(/^(?:add\s+)?(.+?)\s+(?:every\s*day|daily|each day)$/i);
    if (m) { const [time, rest] = timeIn(m[1]); if (rest) out.routine.push({ t: cap(rest), time }); continue; }
    m = p.match(/^(?:i\s+)?(?:(?:have|'ve|\u2019ve)\s+)?(?:did|done|finished|completed|went|ticked|sent|called|made|cleaned|paid|bought|cooked|booked|emailed|texted|walked|ran|read|wrote|fed|watered|took|picked)\b/i) || p.match(/\b(?:is|are)?\s*(?:done|finished|complete|sorted|ticked off)$/i);
    if (m) { const t = match(items.filter(x => !x.done), p); if (t) { out.done.push(t); continue; } if (/^(?:i\s+)?(?:did|done|finished|completed)\b/i.test(p)) continue; }
    let s2 = p.replace(/^(?:i\s+)?(?:need to|have to|gotta|got to|must|should|want to|remind me to|don't forget to|add|todo|to do|plan)\s+/i, ''), date = cur;
    const dm = s2.match(/\s+(?:on\s+|for\s+)?(tomorrow|tmrw|today|tonight|next week|(?:on\s+)?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?[a-z]{3,}|[a-z]{3,}\s+\d{1,2}(?:st|nd|rd|th)?)$/i);
    if (dm) { const w = whenTo(dm[1]); if (w) { date = w; s2 = s2.slice(0, dm.index); } if (/tonight/i.test(dm[1])) s2 += ' tonight'; }
    const [time, rest] = timeIn(s2);
    if (rest && rest.length > 1) out.add.push({ t: cap(rest), time, date });
  }
  return out;
}
function handleSay(text) {
  text = text.trim(); if (!text) return;
  const res = parseSay(text);
  if (!res.done.length && !res.add.length && !res.move.length && !res.routine.length && !res.water && res.sleep === null && res.steps === null && !res.workout) {
    $('sayMsg').textContent = 'I didn\u2019t catch that. Try \u201cdid the laundry\u201d, \u201cdrank 2 glasses\u201d or \u201ccall mum at 6pm\u201d.'; return;
  }
  snapshot('Plan updated');
  const d = day(cur);
  for (const t of res.done) { if (t.r) { d.rdone = d.rdone || {}; d.rdone[t.id] = true; } else { const x = d.tasks.find(y => y.id === t.id); if (x) x.done = true; } }
  for (const m of res.move) { if (m.date === cur) continue; const x = d.tasks.find(y => y.id === m.id); if (!x) continue; d.tasks = d.tasks.filter(y => y !== x); const n = day(m.date); n.tasks.push(x); putDay(m.date, n); }
  for (const a of res.add.filter(a => a.date === cur)) d.tasks.push({ id: uid(), t: a.t, time: a.time, done: false });
  if (res.water) { d.water = Math.round(((d.water || 0) + res.water) * 100) / 100; d.wlog = [...(d.wlog || []), res.water]; }
  if (res.sleep !== null) d.sleep = String(res.sleep);
  if (res.steps !== null) d.steps = res.steps;
  if (res.workout) d.workout = true;
  putDay(cur, d);
  for (const a of res.add.filter(a => a.date !== cur)) { const n = day(a.date); n.tasks.push({ id: uid(), t: a.t, time: a.time, done: false }); putDay(a.date, n); }
  if (res.routine.length) { for (const r of res.routine) S.profile.routines.push({ id: uid(), t: r.t, time: r.time, from: cur }); putProfile(); }
  const bits = [];
  if (res.done.length) bits.push('ticked off ' + res.done.map(t => '\u201c' + t.t + '\u201d').join(', '));
  if (res.add.length) bits.push('added ' + res.add.length + (res.add.some(a => a.date !== cur) ? ' (some on other days)' : ''));
  if (res.move.length) bits.push('moved ' + res.move.length);
  if (res.routine.length) bits.push('set ' + res.routine.length + ' daily routine' + (res.routine.length > 1 ? 's' : ''));
  if (res.water) bits.push('logged ' + (Math.round(res.water * 10) / 10) + ' glass' + (res.water === 1 ? '' : 'es') + ' of water');
  if (res.sleep !== null) bits.push('logged ' + res.sleep + 'h sleep');
  if (res.steps !== null) bits.push('logged ' + res.steps.toLocaleString() + ' steps');
  if (res.workout) bits.push('logged your workout');
  $('sayMsg').textContent = cap(bits.join(', ')) + '.';
  $('sayIn').value = ''; render();
}
$('sayForm').onsubmit = e => { e.preventDefault(); handleSay($('sayIn').value); };
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, heard = '';
if (!SR) { $('mic').hidden = true; $('sayIn').placeholder = 'Type, or tap your keyboard\u2019s mic to speak'; }
else $('mic').onclick = () => {
  if (listening) { try { rec.stop(); } catch (e) {} return; }
  rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false; heard = '';
  rec.onstart = () => { listening = true; micUI(); $('sayMsg').textContent = 'Listening\u2026'; };
  rec.onresult = ev => { let f = '', i = ''; for (const r of ev.results) { if (r.isFinal) f += r[0].transcript; else i += r[0].transcript; } heard = (f + ' ' + i).trim(); $('sayIn').value = heard; };
  rec.onerror = ev => { $('sayMsg').textContent = ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'Microphone blocked. Allow it in your browser settings, or tap the keyboard mic.' : ev.error === 'no-speech' ? 'I didn\u2019t hear anything. Try again?' : 'Voice didn\u2019t work here. You can type instead.'; };
  rec.onend = () => { listening = false; micUI(); if (heard) { S.profile.voice = (S.profile.voice || 0) + 1; putProfile(); handleSay(heard); heard = ''; } };
  try { rec.start(); } catch (e) { $('sayMsg').textContent = 'Voice didn\u2019t start. You can type instead.'; }
};
function micUI() { $('mic').classList.toggle('on', listening); $('micLab').textContent = listening ? 'Tap to finish' : 'Just say it'; }

/* ================= modal ================= */
let mPrev = null;
function modal(title, body, acts) {
  mPrev = document.activeElement;
  $('mTitle').textContent = title; $('mBody').innerHTML = body;
  $('mActs').innerHTML = acts.map((a, i) => `<button class="btn ${a[2] || (i === acts.length - 1 ? 'hot' : 'ghost')}" data-m="${i}">${esc(a[0])}</button>`).join('') ;
  $('mActs').insertAdjacentHTML('afterbegin', '<button class="btn ghost" data-m="x">Cancel</button>');
  $('modal').hidden = false;
  $('mActs').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; if (b.dataset.m !== 'x') { if (acts[+b.dataset.m][1]() === false) return; } closeModal(); };
  const f = $('mBody').querySelector('input,textarea,select'); if (f) setTimeout(() => f.focus(), 30);
  $('mBody').onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const last = $('mActs').querySelector('[data-m]:last-child'); last && last.click(); } };
}
function closeModal() { $('modal').hidden = true; if (mPrev && mPrev.focus) mPrev.focus(); }
$('modal').addEventListener('click', e => { if (e.target === $('modal')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });

/* ================= WEEK ================= */
const H0 = 6, H1 = 24, PX = 52;
function renderWeek() {
  const t0 = todayK(), days = Array.from({ length: 7 }, (_, i) => addDays(weekOf, i));
  $('wkTitle').textContent = parse(days[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' – ' + parse(days[6]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  $('wToday').hidden = weekOf === mondayOf(t0);
  let html = '<div class="hd"></div>' + days.map(k => `<div class="hd ${k === t0 ? 'today' : ''}">${esc(parse(k).toLocaleDateString(undefined, { weekday: 'short' }))}<b>${parse(k).getDate()}</b></div>`).join('');
  html += `<div class="hrs">${Array.from({ length: H1 - H0 }, (_, i) => `<div>${i ? fmtTime(pad(H0 + i) + ':00') : ''}</div>`).join('')}</div>`;
  let any = '';
  days.forEach((k, ci) => {
    const its = itemsFor(k);
    let evs = '';
    for (const t of its) {
      if (!t.time) { any += `<div><b>${esc(parse(k).toLocaleDateString(undefined, { weekday: 'short' }))}</b>${esc(t.t)}</div>`; continue; }
      const st = toMin(t.time), dur = t.dur || 60, top = Math.max(0, (st - H0 * 60) / 60 * PX), hgt = Math.max(22, dur / 60 * PX - 3);
      if (st < H0 * 60 - 30) continue;
      evs += `<div class="ev ${t.done ? 'done' : ''} ${t.r ? 'r' : ''} ${t.ext ? 'ext' : ''}" data-ev="${esc(t.id)}" data-k="${k}" data-r="${t.r ? 1 : ''}" style="top:${top}px;height:${hgt}px" tabindex="0" role="button" aria-label="${esc(t.t)} at ${esc(fmtTime(t.time))}">${esc(t.t)}<small>${esc(fmtTime(t.time))}</small></div>`;
    }
    let nowl = '';
    if (k === t0) { const n = new Date(), m = n.getHours() * 60 + n.getMinutes(); if (m >= H0 * 60) nowl = `<div class="nowline" style="top:${(m - H0 * 60) / 60 * PX}px"></div>`; }
    html += `<div class="colday ${k === t0 ? 'today' : ''}" data-col="${ci}" data-k="${k}" style="grid-column:${ci + 2};height:${(H1 - H0) * PX}px">${evs}${nowl}</div>`;
  });
  $('wg').innerHTML = html;
  $('wAny').innerHTML = any || '<p class="muted">Tasks without a time show here.</p>';
}
function findTask(k, id) { const d = day(k); return d.tasks.find(t => t.id === id); }
function openTask(k, id, isR) {
  const t = isR ? S.profile.routines.find(r => r.id === id) : findTask(k, id); if (!t) return;
  const durs = [15, 30, 45, 60, 90, 120, 180];
  modal(isR ? 'Daily routine' : 'Edit task', `<label>Task<input id="mT" value="${esc(t.t)}"></label>
   <div class="mrow"><label>Date<input type="date" id="mD" value="${k}" ${isR ? 'disabled' : ''}></label><label>Time<input type="time" id="mTm" value="${esc(t.time || '')}"></label><label>Length<select id="mDur">${durs.map(d => `<option value="${d}" ${(t.dur || 60) === d ? 'selected' : ''}>${d < 60 ? d + ' min' : d / 60 + ' h'}</option>`).join('')}</select></label></div>`,
   [['Delete', () => { snapshot(isR ? 'Routine stopped' : 'Task deleted'); if (isR) { S.profile.routines = S.profile.routines.filter(r => r.id !== id); putProfile(); } else { const d = day(k); d.tasks = d.tasks.filter(x => x.id !== id); putDay(k, d); } render(); }, 'ghost'],
    ['Save', () => { const v = $('mT').value.trim(); if (!v) return false; const tm = $('mTm').value, du = +$('mDur').value, nk = $('mD').value || k;
      if (isR) { Object.assign(t, { t: v, time: tm, dur: du }); putProfile(); }
      else { const d = day(k); const x = d.tasks.find(y => y.id === id); Object.assign(x, { t: v, time: tm, dur: du }); if (nk !== k) { d.tasks = d.tasks.filter(y => y !== x); const n = day(nk); n.tasks.push(x); putDay(nk, n); } putDay(k, d); }
      render(); }]]);
}
function newAt(k, time) {
  modal('New task · ' + fmtDay(k, { weekday: 'short', day: 'numeric', month: 'short' }), `<label>Task<input id="mT" placeholder="What's happening?"></label>
   <div class="mrow"><label>Time<input type="time" id="mTm" value="${time}"></label><label>Length<select id="mDur">${[15, 30, 45, 60, 90, 120].map(d => `<option value="${d}" ${d === 60 ? 'selected' : ''}>${d < 60 ? d + ' min' : d / 60 + ' h'}</option>`).join('')}</select></label><label>Repeat<select id="mRep"><option value="">Once</option><option value="d">Every day</option></select></label></div>`,
   [['Add', () => { const v = $('mT').value.trim(); if (!v) return false;
     if ($('mRep').value === 'd') { S.profile.routines.push({ id: uid(), t: v, time: $('mTm').value, dur: +$('mDur').value, from: k }); putProfile(); }
     else { const d = day(k); d.tasks.push({ id: uid(), t: v, time: $('mTm').value, dur: +$('mDur').value, done: false }); putDay(k, d); }
     render(); }]]);
}
let drag = null;
$('wg').addEventListener('pointerdown', e => {
  const ev = e.target.closest('.ev'); if (!ev) return;
  const r = ev.getBoundingClientRect(), col = ev.parentElement;
  drag = { ev, id: ev.dataset.ev, k: ev.dataset.k, r: !!ev.dataset.r, x0: e.clientX, y0: e.clientY, top0: parseFloat(ev.style.top), colW: col.getBoundingClientRect().width, ci: +col.dataset.col, moved: false, pid: e.pointerId };
});
window.addEventListener('pointermove', e => {
  if (!drag) return; const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  if (!drag.moved) { drag.moved = true; drag.ev.classList.add('drag'); try { drag.ev.setPointerCapture(drag.pid); } catch (x) {} }
  e.preventDefault();
  const snapY = Math.round(dy / (PX / 4)) * (PX / 4), dc = drag.r ? 0 : Math.max(-drag.ci, Math.min(6 - drag.ci, Math.round(dx / drag.colW)));
  drag.dc = dc; drag.dy = snapY;
  drag.ev.style.transform = `translate(${dc * drag.colW}px,${snapY}px)`;
}, { passive: false });
window.addEventListener('pointerup', () => {
  if (!drag) return; const g = drag; drag = null;
  if (!g.moved) { openTask(g.k, g.id, g.r); return; }
  const newMin = H0 * 60 + (g.top0 + (g.dy || 0)) / PX * 60, tm = fromMin(Math.round(newMin / 15) * 15), nk = addDays(g.k, g.dc || 0);
  snapshot('Moved to ' + fmtTime(tm) + (nk !== g.k ? ', ' + fmtDay(nk, { weekday: 'short' }) : ''));
  if (g.r) { const r = S.profile.routines.find(x => x.id === g.id); if (r) { r.time = tm; putProfile(); } }
  else { const d = day(g.k), t = d.tasks.find(x => x.id === g.id); if (t) { t.time = tm; if (nk !== g.k) { d.tasks = d.tasks.filter(x => x !== t); const n = day(nk); n.tasks.push(t); putDay(nk, n); } putDay(g.k, d); } }
  render();
});
$('wg').addEventListener('click', e => {
  if (e.target.closest('.ev')) return;
  const col = e.target.closest('.colday'); if (!col) return;
  const y = e.clientY - col.getBoundingClientRect().top, m = H0 * 60 + Math.floor(y / (PX / 2)) * 30;
  newAt(col.dataset.k, fromMin(m));
});
$('wg').addEventListener('keydown', e => { const ev = e.target.closest('.ev'); if (ev && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(ev.dataset.k, ev.dataset.ev, !!ev.dataset.r); } });
$('wPrev').onclick = () => { weekOf = addDays(weekOf, -7); renderWeek(); };
$('wNext').onclick = () => { weekOf = addDays(weekOf, 7); renderWeek(); };
$('wToday').onclick = () => { weekOf = mondayOf(todayK()); renderWeek(); };

/* ICS */
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
const icsEsc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
$('icsOut').onclick = () => {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Murmur//Planner//EN', 'CALSCALE:GREGORIAN'], stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const dt = (k, t) => k.replace(/-/g, '') + (t ? 'T' + t.replace(':', '') + '00' : '');
  let n = 0;
  for (const [k, d] of Object.entries(S.days)) for (const t of d.tasks || []) {
    if (t.ext) continue; n++;
    L.push('BEGIN:VEVENT', 'UID:' + t.id + '-' + k + '@murmur', 'DTSTAMP:' + stamp, 'SUMMARY:' + icsEsc(t.t));
    if (t.time) { const e = toMin(t.time) + (t.dur || 60); L.push('DTSTART:' + dt(k, t.time), 'DTEND:' + (e >= 1440 ? dt(addDays(k, 1), fromMin(e - 1440)) : dt(k, fromMin(e)))); }
    else L.push('DTSTART;VALUE=DATE:' + dt(k), 'DTEND;VALUE=DATE:' + dt(addDays(k, 1)));
    L.push('END:VEVENT');
  }
  for (const r of S.profile.routines || []) { if (!r.time) continue; n++; const k = r.from || todayK(), e = toMin(r.time) + (r.dur || 30);
    L.push('BEGIN:VEVENT', 'UID:' + r.id + '@murmur', 'DTSTAMP:' + stamp, 'SUMMARY:' + icsEsc(r.t), 'DTSTART:' + dt(k, r.time), 'DTEND:' + dt(k, fromMin(Math.min(e, 1439))), 'RRULE:FREQ=DAILY', 'END:VEVENT'); }
  L.push('END:VCALENDAR');
  download('murmur-plan.ics', L.join('\r\n'), 'text/calendar');
  $('icsMsg').textContent = n + ' events exported. Open the file to add them to your calendar.';
};
$('icsIn').onchange = async () => {
  const f = $('icsIn').files[0]; if (!f) return;
  const txt = (await f.text()).replace(/\r?\n[ \t]/g, '');
  const evs = txt.split('BEGIN:VEVENT').slice(1).map(b => b.split('END:VEVENT')[0]);
  const get = (b, k) => { const m = b.match(new RegExp('^' + k + '(;[^:]*)?:(.*)$', 'm')); return m ? { p: m[1] || '', v: m[2].trim() } : null; };
  const toLocal = v => { const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/); if (!m) return null;
    if (!m[4]) return { k: m[1] + '-' + m[2] + '-' + m[3], t: '' };
    const d = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
    return { k: key(d), t: pad(d.getHours()) + ':' + pad(d.getMinutes()), d }; };
  const lo = addDays(todayK(), -60), hi = addDays(todayK(), 400);
  let added = 0, skipped = 0; snapshot('Calendar imported');
  const touched = {};
  for (const b of evs) {
    const s = get(b, 'SUMMARY'), st = get(b, 'DTSTART'), en = get(b, 'DTEND'), u = get(b, 'UID'); if (!s || !st) continue;
    const a = toLocal(st.v); if (!a || a.k < lo || a.k > hi) { skipped++; continue; }
    const d = touched[a.k] || (touched[a.k] = day(a.k)), id = 'ics' + hash((u ? u.v : '') + st.v + s.v).toString(36);
    if (d.tasks.some(t => t.id === id)) continue;
    let dur = 60; if (en && a.t) { const b2 = toLocal(en.v); if (b2 && b2.d) dur = Math.max(15, Math.min(720, Math.round((b2.d - a.d) / 60000))); }
    d.tasks.push({ id, t: s.v.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').slice(0, 140), time: a.t, dur, done: false, ext: true }); added++;
  }
  for (const [k, d] of Object.entries(touched)) putDay(k, d);
  $('icsMsg').textContent = added + ' events imported' + (skipped ? ' (' + skipped + ' older or far-future events skipped)' : '') + '.';
  $('icsIn').value = ''; render();
};

/* ================= LISTS & NOTES ================= */
const DEF_LISTS = [['inbox', 'Inbox'], ['groceries', 'Groceries'], ['home', 'Home'], ['ideas', 'Ideas']];
function allLists() {
  const out = {}; DEF_LISTS.forEach(([id, name], i) => { out[id] = { id, name, items: [], u: 0, o: i }; });
  for (const [id, l] of Object.entries(S.lists)) out[id] = l;
  return Object.values(out).filter(l => !l.del).sort((a, b) => (a.o ?? 99) - (b.o ?? 99) || (a.c || 0) - (b.c || 0));
}
let curList = 'inbox', lnMode = 'lists', curNote = null;
function renderLists() {
  for (const b of $('lnSeg').children) b.setAttribute('aria-pressed', b.dataset.ln === lnMode);
  $('listsPane').hidden = lnMode !== 'lists'; $('notesPane').hidden = lnMode !== 'notes';
  if (lnMode === 'notes') return renderNotes();
  const ls = allLists(); if (!ls.find(l => l.id === curList)) curList = (ls[0] || {}).id;
  $('listTabs').innerHTML = ls.map(l => `<button data-list="${esc(l.id)}" aria-pressed="${l.id === curList}">${esc(l.name)}${l.items.filter(i => !i.done).length ? ' · ' + l.items.filter(i => !i.done).length : ''}</button>`).join('') + '<button class="addl" data-list="+">+ New list</button>';
  const l = ls.find(x => x.id === curList);
  if (!l) { $('liItems').innerHTML = ''; return; }
  $('liIn').placeholder = 'Add to ' + l.name;
  const items = [...l.items].sort((a, b) => a.done - b.done);
  $('liItems').innerHTML = items.length ? items.map(i => `<div class="task ${i.done ? 'done' : ''}"><button class="chk" role="checkbox" aria-checked="${!!i.done}" aria-label="${esc(i.t)}" data-li="${esc(i.id)}">${i.done ? '<svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3 3 7-7" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>' : ''}</button><span class="t">${esc(i.t)}</span><button class="mini" data-lidel="${esc(i.id)}" aria-label="Delete ${esc(i.t)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('') : '<div class="empty"><b>Empty list</b>Add the first thing above.</div>';
}
const listObj = id => { const l = allLists().find(x => x.id === id); return l ? JSON.parse(JSON.stringify(l)) : null; };
$('lnSeg').onclick = e => { const b = e.target.closest('[data-ln]'); if (b) { lnMode = b.dataset.ln; renderLists(); } };
$('listTabs').onclick = e => {
  const b = e.target.closest('[data-list]'); if (!b) return;
  if (b.dataset.list === '+') return modal('New list', '<label>Name<input id="mIn" placeholder="e.g. Packing, Books, Gifts"></label>', [['Create', () => { const v = $('mIn').value.trim(); if (!v) return false; const id = uid(); putItem('lists', { id, name: v.slice(0, 30), items: [], o: 50, c: now() }); curList = id; renderLists(); }]]);
  curList = b.dataset.list; renderLists();
};
$('liForm').onsubmit = e => { e.preventDefault(); const v = $('liIn').value.trim(), l = listObj(curList); if (!v || !l) return; l.items.push({ id: uid(), t: v.slice(0, 200), done: false }); putItem('lists', l); $('liIn').value = ''; renderLists(); $('liIn').focus(); };
$('liItems').onclick = e => {
  const l = listObj(curList); if (!l) return;
  const t = e.target.closest('[data-li]'); if (t) { const i = l.items.find(x => x.id === t.dataset.li); i.done = !i.done; putItem('lists', l); renderLists(); return; }
  const d = e.target.closest('[data-lidel]'); if (d) { snapshot('Item deleted'); l.items = l.items.filter(x => x.id !== d.dataset.lidel); putItem('lists', l); renderLists(); }
};
$('liClear').onclick = () => { const l = listObj(curList); if (!l || !l.items.some(i => i.done)) return; snapshot('Ticked items cleared'); l.items = l.items.filter(i => !i.done); putItem('lists', l); renderLists(); };
$('liDel').onclick = () => { const l = listObj(curList); if (!l) return; snapshot('List deleted'); l.del = true; putItem('lists', l); renderLists(); };
function notesSorted() { const q = $('noteSearch').value.trim().toLowerCase(); return Object.values(S.notes).filter(n => !n.del && (!q || (n.title + ' ' + n.body).toLowerCase().includes(q))).sort((a, b) => b.u - a.u); }
function renderNotes() {
  const ns = notesSorted();
  if (!curNote || !S.notes[curNote] || S.notes[curNote].del) curNote = ns[0] ? ns[0].id : null;
  $('noteList').innerHTML = ns.length ? ns.map(n => `<button class="nitem" data-note="${esc(n.id)}" aria-current="${n.id === curNote}"><b>${esc(n.title || 'Untitled')}</b><small>${esc((n.body || '').slice(0, 80) || 'No text')}</small></button>`).join('') : '<p class="muted" style="margin-top:12px">No notes yet.</p>';
  $('noteEd').hidden = !curNote;
  if (curNote) { const n = S.notes[curNote];
    if (document.activeElement !== $('noteTitle')) $('noteTitle').value = n.title || '';
    if (document.activeElement !== $('noteBody')) $('noteBody').value = n.body || '';
    $('noteMeta').textContent = 'Edited ' + new Date(n.u).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
}
$('noteNew').onclick = () => { const id = uid(); putItem('notes', { id, title: '', body: '' }); curNote = id; $('noteSearch').value = ''; renderNotes(); $('noteTitle').focus(); };
$('noteList').onclick = e => { const b = e.target.closest('[data-note]'); if (b) { curNote = b.dataset.note; renderNotes(); if (matchMedia('(max-width:800px)').matches) $('noteEd').scrollIntoView({ behavior: 'smooth' }); } };
$('noteSearch').oninput = renderNotes;
let noteT;
function noteInput() { if (!curNote) return; const n = Object.assign({}, S.notes[curNote], { title: $('noteTitle').value, body: $('noteBody').value }); n.u = now(); S.notes[curNote] = n; clearTimeout(noteT); noteT = setTimeout(() => { changed(); const it = $('noteList').querySelector(`[data-note="${CSS.escape(curNote)}"]`); if (it) it.innerHTML = `<b>${esc(n.title || 'Untitled')}</b><small>${esc((n.body || '').slice(0, 80) || 'No text')}</small>`; }, 500); }
$('noteTitle').oninput = noteInput; $('noteBody').oninput = noteInput;
$('noteDel').onclick = () => { if (!curNote) return; snapshot('Note deleted'); const n = Object.assign({}, S.notes[curNote], { del: true }); putItem('notes', n); curNote = null; renderNotes(); };

/* ================= GOALS ================= */
function goalPct(g) { const ms = g.ms || []; return ms.length ? Math.round(ms.filter(m => m.done).length / ms.length * 100) : (g.pct || 0); }
function renderGoals() {
  const gs = Object.values(S.goals).filter(g => !g.del).sort((a, b) => (goalPct(a) === 100) - (goalPct(b) === 100) || (a.c || 0) - (b.c || 0));
  $('goalCount').textContent = gs.filter(g => goalPct(g) === 100).length + ' of ' + gs.length + ' reached';
  $('goalList').innerHTML = gs.length ? gs.map(g => { const p = goalPct(g), ms = g.ms || [];
    return `<article class="card glass goal" data-goal="${esc(g.id)}">
     <div class="row between" style="align-items:flex-start;flex-wrap:nowrap"><h3>${esc(g.title)}</h3><span class="pct">${p}%</span></div>
     ${g.why ? `<p class="muted">${esc(g.why)}</p>` : ''}
     <div class="gbar"><i style="width:${p}%"></i></div>
     ${ms.length ? ms.map(m => `<div class="ms ${m.done ? 'done' : ''}"><button class="chk" role="checkbox" aria-checked="${!!m.done}" aria-label="${esc(m.t)}" data-ms="${esc(m.id)}">${m.done ? '<svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3 3 7-7" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>' : ''}</button><span class="t">${esc(m.t)}</span><button class="mini" data-msdel="${esc(m.id)}" aria-label="Remove step"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')
       : `<label class="lab" for="gp-${esc(g.id)}">Progress</label><input type="range" id="gp-${esc(g.id)}" data-gpct="1" min="0" max="100" step="5" value="${p}" style="padding:0;border:0;background:none;min-height:30px">`}
     <form class="add" data-msform="1" autocomplete="off"><label class="sr" for="ms-${esc(g.id)}">Add a step</label><input id="ms-${esc(g.id)}" placeholder="Add a step towards it"><button class="btn ghost">Add</button></form>
     <div class="row between" style="margin-top:8px"><button class="link" data-gedit="1">Edit</button><button class="link" data-gdel="1">Delete goal</button></div></article>`; }).join('')
    : '<div class="card glass empty"><b>What do you want this year to be about?</b>Add a goal above, then break it into small steps.</div>';
}
const goalObj = id => JSON.parse(JSON.stringify(S.goals[id]));
$('goalForm').onsubmit = e => { e.preventDefault(); const v = $('goalIn').value.trim(); if (!v) return; putItem('goals', { id: uid(), title: v.slice(0, 100), why: '', ms: [], pct: 0, c: now() }); $('goalIn').value = ''; renderGoals(); };
$('goalList').addEventListener('click', e => {
  const card = e.target.closest('[data-goal]'); if (!card) return; const g = goalObj(card.dataset.goal);
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ms) { const m = g.ms.find(x => x.id === b.dataset.ms); m.done = !m.done; putItem('goals', g); renderGoals(); if (goalPct(g) === 100) toast('Goal reached: ' + g.title + '!'); }
  if (b.dataset.msdel) { g.ms = g.ms.filter(x => x.id !== b.dataset.msdel); putItem('goals', g); renderGoals(); }
  if (b.dataset.gdel) { snapshot('Goal deleted'); g.del = true; putItem('goals', g); renderGoals(); }
  if (b.dataset.gedit) modal('Edit goal', `<label>Goal<input id="mT" value="${esc(g.title)}"></label><label>Why it matters (optional)<textarea id="mW" rows="3">${esc(g.why || '')}</textarea></label>`, [['Save', () => { const v = $('mT').value.trim(); if (!v) return false; g.title = v.slice(0, 100); g.why = $('mW').value.trim().slice(0, 300); putItem('goals', g); renderGoals(); }]]);
});
$('goalList').addEventListener('submit', e => { e.preventDefault(); const card = e.target.closest('[data-goal]'), inp = e.target.querySelector('input'), v = inp.value.trim(); if (!v) return; const g = goalObj(card.dataset.goal); g.ms = [...(g.ms || []), { id: uid(), t: v.slice(0, 140), done: false }]; putItem('goals', g); renderGoals(); const ni = $('ms-' + g.id); if (ni) ni.focus(); });
$('goalList').addEventListener('change', e => { if (!e.target.dataset.gpct) return; const g = goalObj(e.target.closest('[data-goal]').dataset.goal); g.pct = +e.target.value; putItem('goals', g); renderGoals(); });

/* ================= YEAR & INSIGHTS ================= */
function renderCal() {
  $('yLab').textContent = calYear;
  const ks = Object.keys(S.days).filter(k => k.startsWith(calYear + '-'));
  let dn = 0, perfect = 0, wk = 0;
  for (const k of ks) { const it = itemsFor(k); dn += it.filter(t => t.done).length; if (it.length && it.every(t => t.done)) perfect++; if (S.days[k].workout) wk++; }
  $('yStats').innerHTML = [[dn, 'tasks done', 'var(--peach)'], [perfect, 'perfect days', 'var(--butter)'], [wk, 'workouts', 'var(--mint)'], [streakDays(), 'day streak now', 'var(--lil)']].map(([n, l, c]) => `<div class="stat" style="background:${c}"><b>${n}</b><span>${l}</span></div>`).join('');
  const t0 = todayK(), start = addDays(mondayOf(t0), -77); let heat = '';
  for (let i = 0; i < 84; i++) { const k = addDays(start, i), e = k > t0 ? 0 : (S.days[k] || {}).energy || 0; heat += `<i class="${e ? 'e' + e : ''}" title="${esc(fmtDay(k, { day: 'numeric', month: 'short' }))}${e ? ': energy ' + e : ''}"></i>`; }
  $('heat').innerHTML = heat;
  const l7 = Array.from({ length: 7 }, (_, i) => S.days[addDays(t0, -i)]).filter(Boolean);
  const a = f => { const v = l7.map(f).filter(x => x !== '' && x !== undefined && x !== null && !isNaN(x)).map(Number); return v.length ? (v.reduce((x, y) => x + y, 0) / v.length) : null; };
  const sl = a(d => d.sleep), wa = a(d => d.water || 0), en = a(d => d.energy || null), mo = a(d => d.mood || null);
  $('minis').innerHTML = [[sl === null ? '–' : sl.toFixed(1) + 'h', 'avg sleep, 7 days'], [wa === null ? '–' : wa.toFixed(1), 'avg glasses of water'], [en === null ? '–' : en.toFixed(1), 'avg energy (1–5)'], [mo === null ? '–' : mo.toFixed(1), 'avg mood (1–5)'], [weekWorkouts(t0) + '/' + G().workouts, 'workouts this week']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
  let html = '';
  for (let m = 0; m < 12; m++) {
    const first = new Date(calYear, m, 1), days = new Date(calYear, m + 1, 0).getDate(), off = (first.getDay() + 6) % 7;
    let g = ['M','T','W','T','F','S','S'].map(x => `<span>${x}</span>`).join('') + '<i></i>'.repeat(off);
    for (let i = 1; i <= days; i++) { const k = calYear + '-' + pad(m + 1) + '-' + pad(i), s = scorePlanned(k); g += `<button data-go="${k}" class="${s < 0 ? 'l0' : s === 1 ? 'l3' : s >= .5 ? 'l2' : 'l1'} ${k === t0 ? 'today' : ''}" aria-label="${esc(fmtDay(k))}">${i}</button>`; }
    html += `<div class="card mon"><h3>${esc(first.toLocaleDateString(undefined, { month: 'long' }))}</h3><div class="mg">${g}</div></div>`;
  }
  $('months').innerHTML = html;
}
$('months').onclick = e => { const b = e.target.closest('[data-go]'); if (b) { cur = b.dataset.go; go('today'); } };
$('yPrev').onclick = () => { calYear--; renderCal(); };
$('yNext').onclick = () => { calYear++; renderCal(); };

/* ================= WORKOUT ================= */
const WK = { full: ['Jumping jacks', 'Squats', 'Push-ups (knees are fine)', 'Reverse lunges', 'Plank', 'Glute bridges', 'Mountain climbers', 'Side lunges', 'Superman hold', 'Wall sit'],
  soft: ['Neck and shoulder rolls', 'Cat-cow', 'Hip opener', 'Forward fold', 'Child\u2019s pose', 'Lying spinal twist', 'Figure-four stretch', 'Chest opener', 'Side bend', 'Legs up the wall'] };
let wkMode = 'full', wkLen = 12, wkT = null, wkEnd = 0;
const plan = () => { const n = wkLen === 5 ? 5 : wkLen === 12 ? 6 : 10; return { n, seg: wkLen * 60 / n, moves: WK[wkMode].slice(0, n) }; };
let wkLeft = 720;
function resetWk() { clearInterval(wkT); wkT = null; wkLeft = wkLen * 60; renderMove(); }
function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .08; o.start(); o.stop(a.currentTime + .18); } catch (e) {} }
function tick() {
  const P = plan(), T = wkLen * 60, prevIdx = Math.floor((T - wkLeft) / P.seg);
  wkLeft = Math.max(0, Math.round((wkEnd - now()) / 1000));
  if (Math.floor((T - wkLeft) / P.seg) !== prevIdx) beep();
  if (wkLeft <= 0) { clearInterval(wkT); wkT = null; const k = todayK(), d = day(k); d.workout = true; putDay(k, d); toast('Workout done! Nice work.'); }
  renderMove();
}
$('wkGo').onclick = () => { if (wkT) { clearInterval(wkT); wkT = null; } else { if (wkLeft <= 0) wkLeft = wkLen * 60; wkEnd = now() + wkLeft * 1000; wkT = setInterval(tick, 250); } renderMove(); };
$('wkSkip').onclick = () => { const P = plan(), T = wkLen * 60, idx = Math.min(P.n - 1, Math.floor((T - wkLeft) / P.seg)); wkLeft = Math.max(1, Math.round(T - (idx + 1) * P.seg)); wkEnd = now() + wkLeft * 1000; if (idx >= P.n - 1) { wkEnd = now(); tick(); } else renderMove(); };
$('wkReset').onclick = resetWk;
$('wkFull').onclick = () => { wkMode = 'full'; resetWk(); };
$('wkSoft').onclick = () => { wkMode = 'soft'; resetWk(); };
$('wkLen').onclick = e => { const b = e.target.closest('[data-len]'); if (b) { wkLen = +b.dataset.len; resetWk(); } };
function renderMove() {
  const P = plan(), T = wkLen * 60, idx = Math.min(P.n - 1, Math.floor((T - wkLeft) / P.seg)), going = wkLeft < T && wkLeft > 0;
  $('wkFull').setAttribute('aria-pressed', wkMode === 'full'); $('wkSoft').setAttribute('aria-pressed', wkMode === 'soft');
  for (const b of $('wkLen').children) b.setAttribute('aria-pressed', +b.dataset.len === wkLen);
  $('clock').textContent = Math.floor(wkLeft / 60) + ':' + pad(wkLeft % 60);
  $('wkNow').textContent = wkLeft === 0 ? 'Done. Great work!' : going ? P.moves[idx] : P.n + ' moves · ' + (P.seg >= 60 ? P.seg / 60 + ' min' : P.seg + ' s') + ' each';
  const C = 2 * Math.PI * 88, segLeft = going ? (wkLeft - (P.n - 1 - idx) * P.seg) / P.seg : wkLeft === 0 ? 0 : 1;
  $('wkRing').style.strokeDasharray = C; $('wkRing').style.strokeDashoffset = C * (1 - segLeft);
  $('wkGo').textContent = wkT ? 'Pause' : going ? 'Resume' : wkLeft === 0 ? 'Again' : 'Start';
  const sl = P.seg >= 60 ? Math.floor(P.seg / 60) + ':' + pad(P.seg % 60) : '0:' + pad(P.seg);
  $('wkList').innerHTML = P.moves.map((m, i) => `<li class="${going && i === idx ? 'now' : (going && i < idx) || wkLeft === 0 ? 'past' : ''}"><span>${i + 1}. ${esc(m)}</span><span>${sl}</span></li>`).join('');
  const n = Object.values(S.days).filter(d => d.workout).length;
  $('wkDone').textContent = (day(todayK()).workout ? 'Done today. ' : '') + (n ? 'Workouts logged: ' + n : '');
  renderChal();
}
const CH = ['Move every day', 'Water before coffee', 'No phone in bed', '10 minutes outside', 'Read 10 pages', 'Sleep by 11pm'];
function renderChal() {
  const c = S.profile.chal, box = $('chal');
  if (!c) { box.innerHTML = `<p class="muted">Pick one small habit and keep it for 7 days. Rest days count too \u2014 streaks bend, they don\u2019t break.</p><div class="chips" style="margin-top:14px">${CH.map(n => `<button data-ch="${esc(n)}">${esc(n)}</button>`).join('')}</div><form id="chForm" class="add" autocomplete="off"><label for="chIn" class="sr">Your own challenge</label><input id="chIn" placeholder="Or write your own"><button class="btn">Start</button></form>`; return; }
  const ks = Array.from({ length: 7 }, (_, i) => addDays(c.start, i)), t0 = todayK(), ti = ks.indexOf(t0);
  const cnt = ks.filter(k => day(k).chal || day(k).rest).length, over = t0 > ks[6];
  box.innerHTML = `<p class="lab" style="margin-top:0">${cnt === 7 ? 'Complete!' : over ? 'Finished with ' + cnt + ' of 7' : ti >= 0 ? 'Day ' + (ti + 1) + ' of 7' : 'Starts ' + esc(fmtDay(c.start))}</p><h3 style="font-size:24px">${esc(c.name)}</h3>
   <div class="days7">${ks.map((k, i) => { const d = day(k); return `<div class="${d.chal ? 'ok' : d.rest ? 'rest' : ''} ${i === ti ? 'cur' : ''}"><b>${i + 1}</b>${d.chal ? 'Done' : d.rest ? 'Rest' : esc(parse(k).toLocaleDateString(undefined, { weekday: 'short' }))}</div>`; }).join('')}</div>
   ${ti >= 0 ? `<div class="row"><button class="btn hot" data-chday="chal">${day(t0).chal ? 'Done today ✓' : 'I did it today'}</button><button class="btn ghost" data-chday="rest">${day(t0).rest ? 'Rest day ✓' : 'Rest day'}</button></div>` : ''}
   <div class="row" style="margin-top:14px"><button class="btn ghost" data-chnew="1">${cnt === 7 || over ? 'Start a new challenge' : 'Change challenge'}</button></div>`;
}
$('chal').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ch) { S.profile.chal = { name: b.dataset.ch, start: todayK() }; putProfile(); render(); }
  if (b.dataset.chday) { const k = todayK(), d = day(k), f = b.dataset.chday; if (f === 'chal') { d.chal = !d.chal; if (d.chal) d.rest = false; } else { d.rest = !d.rest; if (d.rest) d.chal = false; } putDay(k, d);
    const c = S.profile.chal; if (c && Array.from({ length: 7 }, (_, i) => addDays(c.start, i)).every(x => day(x).chal || day(x).rest)) { S.profile.chalsDone = (S.profile.chalsDone || 0) + 1; putProfile(); toast('Challenge complete!'); } render(); }
  if (b.dataset.chnew) { S.profile.chal = null; putProfile(); render(); }
});
$('chal').addEventListener('submit', e => { e.preventDefault(); const v = $('chIn').value.trim(); if (v) { S.profile.chal = { name: v.slice(0, 60), start: todayK() }; putProfile(); render(); } });

/* ================= STARS ================= */
function renderStars() {
  const p = S.profile, s = signOf(p.dob);
  $('starForm').hidden = !!s && !starEdit; $('starResult').hidden = !s || starEdit;
  if (document.activeElement !== $('dob')) $('dob').value = p.dob || '';
  if (document.activeElement !== $('btime')) $('btime').value = p.btime || '';
  if (document.activeElement !== $('bcity')) $('bcity').value = p.bcity || '';
  if (!s || starEdit) return;
  const t = todayK();
  $('glyph').innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><text x="50" y="72" text-anchor="middle" font-size="74" fill="currentColor" stroke="none" font-family="Segoe UI Symbol,Apple Symbols,Noto Sans Symbols2,sans-serif">${s[1]}\uFE0E</text></svg>`;
  $('srSign').textContent = s[0];
  $('srDates').textContent = 'Born ' + parse(p.dob).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) + (p.btime ? ' at ' + fmtTime(p.btime) : '') + (p.bcity ? ' in ' + p.bcity : '');
  $('srDay').textContent = fmtDay(t) + ' · today';
  $('srToday').textContent = READ[hash(s[0] + t) % READ.length];
  $('srFor').textContent = 'Thought for ' + s[0];
  $('srThought').textContent = s[3];
}
let starEdit = false;
$('showSign').onclick = () => { if (!$('dob').value) { $('dob').focus(); return; } Object.assign(S.profile, { dob: $('dob').value, btime: $('btime').value, bcity: $('bcity').value.trim().slice(0, 60) }); S.profile.sign = (signOf(S.profile.dob) || [''])[0]; starEdit = false; putProfile(); renderStars(); };
$('changeBday').onclick = () => { starEdit = true; renderStars(); };

/* ================= MEDALS ================= */
function medals() {
  const ks = Object.keys(S.days).sort(), g = G();
  let dn = 0, perf = 0, wk = 0, hyd = 0, rested = 0, calm = 0, quest = 0, habit7 = 0;
  for (const k of ks) { const d = S.days[k], it = itemsFor(k); dn += it.filter(t => t.done).length; if (it.length >= 3 && it.every(t => t.done)) perf++; if (d.workout) wk++; if ((d.water || 0) >= g.water) hyd++; if (d.sleep !== '' && d.sleep !== undefined && +d.sleep >= g.sleepMin && +d.sleep <= g.sleepMax + 1) rested++; if (d.calm) calm++; if (d.quest) quest++; }
  const mons = new Set(ks.map(mondayOf)); for (const m of mons) { let n = 0; for (let i = 0; i < 7; i++) if (day(addDays(m, i)).habit) n++; if (n === 7) habit7++; }
  let best = 0, run = 0, prev = null; for (const k of ks.filter(k => S.days[k].energy)) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  const v = S.profile.voice || 0, rt = (S.profile.routines || []).length, chals = S.profile.chalsDone || 0;
  const sMax = Math.max(0, ...(S.profile.streaks || []).map(s => daysBetween(s.start, todayK())));
  const gs = gymStats(), gymN = gs.sessions, prs = gs.prs, liftTot = gs.kgTotal;
  const notes = Object.values(S.notes).filter(n => !n.del).length, goalsDone = Object.values(S.goals).filter(x => !x.del && goalPct(x) === 100).length;
  return [
    ['First tick', 'Finish your first task', dn, 1, '#F9A8D4'], ['Ten down', 'Finish 10 tasks', dn, 10, '#F9A8D4'], ['Fifty strong', 'Finish 50 tasks', dn, 50, '#F9A8D4'], ['Centurion', 'Finish 100 tasks', dn, 100, '#F9A8D4'], ['Unstoppable', 'Finish 500 tasks', dn, 500, '#F9A8D4'],
    ['Perfect day', 'Clear a day of 3+ tasks', perf, 1, '#C9B6FF'], ['Perfect ten', '10 perfect days', perf, 10, '#C9B6FF'],
    ['Hydrated', 'Hit your water goal', hyd, 1, '#7DD3FC'], ['Water week', 'Water goal on 7 days', hyd, 7, '#7DD3FC'],
    ['Well rested', 'Sleep in your goal range 7 nights', rested, 7, '#A78BFA'], ['Dream team', '30 good nights', rested, 30, '#A78BFA'],
    ['Checking in', '3 check-ins in a row', best, 3, '#FFE38A'], ['Self-aware', '7 check-ins in a row', best, 7, '#FFE38A'], ['In tune', '30 check-ins in a row', best, 30, '#FFE38A'],
    ['First sweat', 'Log a workout', wk, 1, '#86EFAC'], ['Ten sessions', '10 workouts', wk, 10, '#86EFAC'], ['Fifty sessions', '50 workouts', wk, 50, '#86EFAC'],
    ['Seven days', 'Complete a 7-day challenge', chals, 1, '#FFD0DF'], ['Full week', 'Habit of the week, 7 of 7', habit7, 1, '#FFD0DF'], ['Creature of habit', 'Set up a daily routine', rt, 1, '#FFD0DF'],
    ['Going strong', 'A 7-day streak', sMax, 7, '#FCD34D'], ['One month clean', 'A 30-day streak', sMax, 30, '#FCD34D'],
    ['Breather', '5 calm minutes', calm, 5, '#C4B5FD'], ['Adventurer', '5 side quests', quest, 5, '#FDA4AF'],
    ['Note taker', 'Write 5 notes', notes, 5, '#E9D5FF'], ['Goal getter', 'Reach a goal', goalsDone, 1, '#F0ABFC'],
    ['First lift', 'Log a gym session', gymN, 1, '#FDBA74'], ['Gym regular', '20 gym sessions', gymN, 20, '#FDBA74'], ['New PR', 'Beat a personal best', prs, 1, '#FDBA74'], ['PR machine', '10 personal bests', prs, 10, '#FDBA74'], ['Heavy lifter', 'Lift 10,000 kg in total', Math.round(liftTot), 10000, '#FDBA74'],
    ['Said it', 'Plan by voice once', v, 1, '#DDD6FE'], ['Chatterbox', 'Plan by voice 25 times', v, 25, '#DDD6FE'],
  ];
}
function renderMedals() {
  const m = medals(), got = m.filter(x => x[2] >= x[3]).length;
  $('medalCount').textContent = got + ' of ' + m.length + ' earned';
  $('medals').innerHTML = m.map(([n, d, have, need, col]) => { const ok = have >= need;
    return `<div class="medal ${ok ? '' : 'off'}"><svg viewBox="0 0 72 72" aria-hidden="true"><path d="M24 4l7 18M48 4l-7 18" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="36" cy="44" r="24" fill="${ok ? col : 'none'}" stroke="currentColor" stroke-width="3" ${ok ? '' : 'stroke-dasharray="5 5"'}/>${ok ? '<path d="M36 31l4 8.5 9.2 1.2-6.8 6.3 1.8 9.1L36 51.6l-8.2 4.5 1.8-9.1-6.8-6.3 9.2-1.2z" fill="#1A1233"/>' : ''}</svg><b>${esc(n)}</b><small>${esc(d)}</small>${ok ? '' : `<div class="pbar"><i style="width:${Math.min(100, have / need * 100)}%"></i></div>`}</div>`; }).join('');
}

/* ================= ME ================= */
function renderMe() {
  const p = S.profile, g = p.g;
  if (document.activeElement !== $('name')) $('name').value = p.name || ME.name || '';
  $('cycOn').checked = !!p.cycOn; $('cycBox').hidden = !p.cycOn;
  if (document.activeElement !== $('cycStart')) $('cycStart').value = p.cycStart || '';
  if (document.activeElement !== $('cycLen')) $('cycLen').value = p.cycLen || 28;
  $('skinGrid').innerHTML = skinBtns(); renderIntroSeg();
  const GF = { gSleepMin: 'sleepMin', gSleepMax: 'sleepMax', gWater: 'water', gGlass: 'glass', gBottle: 'bottle', gWorkouts: 'workouts', gSteps: 'steps' };
  for (const [id, k] of Object.entries(GF)) if (document.activeElement !== $(id)) $(id).value = g[k];
  for (const [id, a] of [['hSleep', 'sleep'], ['hFood', 'food'], ['hMove', 'move']]) if (document.activeElement !== $(id)) $(id).value = (p.hab[a] || []).join('\n');
  for (const b of $('unitSeg').children) b.setAttribute('aria-pressed', (p.unit || 'kg') === b.dataset.unit);
  renderProfiles();
  renderSync();
}
for (const [id, k, lo, hi] of [['gSleepMin', 'sleepMin', 3, 12], ['gSleepMax', 'sleepMax', 4, 14], ['gWater', 'water', 1, 20], ['gGlass', 'glass', 100, 600], ['gBottle', 'bottle', 200, 2000], ['gWorkouts', 'workouts', 0, 14], ['gSteps', 'steps', 0, 50000]])
  $(id).onchange = () => { const v = parseFloat($(id).value); if (!isNaN(v)) { S.profile.g[k] = Math.max(lo, Math.min(hi, v)); putProfile(); } renderMe(); };
for (const [id, a] of [['hSleep', 'sleep'], ['hFood', 'food'], ['hMove', 'move']]) $(id).onchange = () => { S.profile.hab[a] = $(id).value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8); putProfile(); };
function renderSync() {
  const sb = $('syncBody');
  if (cfg.token && cfg.gistId) {
    const ago = lastSync ? Math.max(0, Math.round((now() - lastSync) / 60000)) : null;
    sb.innerHTML = `<div class="ok-box">Connected to GitHub as @${esc(cfg.login || 'you')}</div>
     <p class="muted">${syncErr ? esc(syncErr) : ago === null ? 'Syncing\u2026' : 'Last synced ' + (ago < 1 ? 'just now' : ago + ' min ago')}. Changes sync automatically.</p>
     <p class="lab">Add your other devices</p>
     <ol class="steps"><li>Tap <b>Copy setup link</b> and send it to yourself (Notes, WhatsApp, AirDrop or email).</li><li>Open the link on your phone, iPad or laptop. It connects straight away.</li><li>On phone and iPad: Share → <b>Add to Home Screen</b>.</li></ol>
     <div class="row"><button class="btn hot" id="copyLink">Copy setup link</button><button class="btn ghost" id="syncNow">Sync now</button><button class="btn ghost" id="discon">Disconnect this device</button></div>
     <p class="note">The setup link contains your access key. Treat it like a password.</p>`;
    $('copyLink').onclick = () => copy(location.origin + location.pathname + '#connect=' + cfg.token + '~' + FILE + '~' + encodeURIComponent(profName()), 'Setup link copied. Open it on your other device.');
    $('syncNow').onclick = () => sync(); $('discon').onclick = disconnect;
  } else {
    sb.innerHTML = `<p style="margin:0 0 6px">Your planner is saved on <b>this device only</b>. Connect your GitHub account once and your phone, laptop and iPad will share the same plans.</p>
     <ol class="steps"><li><a href="https://github.com/settings/tokens/new?scopes=gist&description=Murmur%20planner" target="_blank" rel="noopener">Open this GitHub page</a> (sign in if asked).</li><li>Set <b>Expiration</b> to <b>No expiration</b> (or a year), leave only <b>gist</b> ticked, then tap <b>Generate token</b>.</li><li>Copy the key (starts with <code>ghp_</code>) and paste it below.</li></ol>
     <form id="tokForm" class="add" autocomplete="off"><label for="tokIn" class="sr">GitHub key</label><input id="tokIn" placeholder="ghp_…" autocapitalize="off" spellcheck="false"><button class="btn hot">Connect</button></form>
     ${syncErr ? `<p class="note">${esc(syncErr)}</p>` : ''}
     <p class="muted" style="margin-top:12px">Your plans are stored in a secret gist on your own GitHub account. Anything already on this device is kept and merged.</p>`;
    $('tokForm').onsubmit = e => { e.preventDefault(); const v = $('tokIn').value.trim(); if (v) connect(v); };
  }
}
function copy(text, ok) {
  const fallback = () => { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast(ok); } catch (e) { prompt('Copy this:', text); } t.remove(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(ok), fallback); else fallback();
}
$('name').onchange = () => { S.profile.name = $('name').value.trim().slice(0, 40); ME.name = S.profile.name.slice(0, 30); saveP(); putProfile(); renderProfChip(); };
$('cycOn').onchange = () => { S.profile.cycOn = $('cycOn').checked; putProfile(); renderMe(); };
$('cycStart').onchange = () => { S.profile.cycStart = $('cycStart').value; putProfile(); };
$('cycLen').onchange = () => { const v = +$('cycLen').value; if (v >= 20 && v <= 45) { S.profile.cycLen = v; putProfile(); } };
$('exportBtn').onclick = () => { download('murmur-backup-' + todayK() + '.json', JSON.stringify(S, null, 1), 'application/json'); $('bkMsg').textContent = 'Backup downloaded.'; };
$('importIn').onchange = async () => {
  const f = $('importIn').files[0]; if (!f) return;
  try { const o = JSON.parse(await f.text()); if (!o || !o.days) throw 0; S = merge(S, o); changed(); render(); $('bkMsg').textContent = 'Backup restored and merged.'; }
  catch (e) { $('bkMsg').textContent = 'That file isn\u2019t a Murmur backup.'; }
  $('importIn').value = '';
};

/* ================= PROFILES ================= */
function profName() { return (ME.id === PR.active ? (S.profile.name || ME.name) : ME.name) || 'Me'; }
const initial = n => (n || 'Me').trim().charAt(0).toUpperCase() || 'M';
function paintAv(el, p, name) { el.style.background = p.color || PCOLORS[0]; el.textContent = initial(name || p.name); }
function renderProfChip() {
  paintAv($('profAv'), ME, profName()); $('profName').textContent = profName();
  paintAv($('heroAv'), ME, profName());
  $('heroAv').hidden = PR.list.length < 2;
}
function switchTo(id) { if (id === ME.id) return; PR.active = id; saveP(); try { history.replaceState(null, '', location.pathname + '#today'); } catch (e) {} location.reload(); }
function renderProfiles() {
  $('profList').innerHTML = PR.list.map(p => {
    const on = p.id === ME.id, nm = on ? profName() : (p.name || 'Me');
    let synced = false; try { synced = !!(JSON.parse(localStorage.getItem(lscOf(p)) || '{}') || {}).gistId; } catch (e) {}
    return `<div class="prof ${on ? 'on' : ''}"><span class="av" style="background:${esc(p.color)}">${esc(initial(nm))}</span><div><b>${esc(nm)}</b><small>${on ? 'Using now' : 'On this device'}${synced ? ' · synced' : ''}</small></div>
     ${on ? `<button class="btn ghost sm" data-pren="${esc(p.id)}">Edit</button>` : `<button class="btn sm" data-psw="${esc(p.id)}">Switch</button><button class="mini" data-pdel="${esc(p.id)}" aria-label="Remove ${esc(nm)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`}</div>`;
  }).join('');
}
const colorPicker = sel => `<div class="colors" id="mCols">${PCOLORS.map(c => `<button type="button" data-col="${c}" aria-pressed="${c === sel}" style="background:${c}" aria-label="Colour"></button>`).join('')}</div>`;
function bindCols() { $('mCols').onclick = e => { const b = e.target.closest('[data-col]'); if (!b) return; for (const x of $('mCols').children) x.setAttribute('aria-pressed', x === b); }; }
const pickedCol = () => { const b = $('mCols').querySelector('[aria-pressed=true]'); return b ? b.dataset.col : PCOLORS[0]; };
function addPerson() {
  const col = PCOLORS[PR.list.length % PCOLORS.length];
  modal('Add a person', `<label>Name<input id="mIn" placeholder="e.g. Priya"></label><p class="lab" style="margin:4px 0 0">Colour</p>${colorPicker(col)}<p class="muted">They get their own empty planner on this device. You can switch any time.</p>`,
    [['Add and switch', () => { const v = $('mIn').value.trim(); if (!v) return false; const id = uid(); PR.list.push({ id, name: v.slice(0, 30), color: pickedCol(), file: 'murmur-planner-' + id + '.json' }); saveP(); switchTo(id); }]]);
  bindCols();
}
function profilePicker() {
  modal('Who’s planning?', `<div class="pickp">${PR.list.map(p => { const nm = p.id === ME.id ? profName() : (p.name || 'Me'); return `<button data-pick="${esc(p.id)}" aria-current="${p.id === ME.id}"><span class="av" style="background:${esc(p.color)}">${esc(initial(nm))}</span>${esc(nm)}</button>`; }).join('')}</div>`,
    [['+ Add person', () => { setTimeout(addPerson, 10); }]]);
  $('mBody').onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { closeModal(); switchTo(b.dataset.pick); } };
}
$('profChip').onclick = profilePicker; $('heroAv').onclick = profilePicker;
$('profAdd').onclick = addPerson;
$('profList').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.psw) switchTo(b.dataset.psw);
  if (b.dataset.pren) { modal('Edit profile', `<label>Name<input id="mIn" value="${esc(profName())}"></label><p class="lab" style="margin:4px 0 0">Colour</p>${colorPicker(ME.color)}`, [['Save', () => { const v = $('mIn').value.trim(); if (!v) return false; ME.name = v.slice(0, 30); ME.color = pickedCol(); saveP(); S.profile.name = ME.name; putProfile(); render(); renderProfChip(); }]]); bindCols(); }
  if (b.dataset.pdel) { const p = PR.list.find(x => x.id === b.dataset.pdel); if (!p) return;
    modal('Remove ' + (p.name || 'profile') + '?', `<p>This deletes ${esc(p.name || 'this person')}’s planner from this device. If they synced to GitHub, their copy there is kept and they can reconnect later.</p>`,
      [['Remove', () => { try { localStorage.removeItem(lsOf(p)); localStorage.removeItem(lscOf(p)); } catch (x) {} PR.list = PR.list.filter(x => x !== p); saveP(); renderProfiles(); renderProfChip(); }]]); }
};
$('shareApp').onclick = async () => {
  const url = location.origin + location.pathname, text = 'Try Murmur, a daily planner you can talk to. It’s free and your data stays yours: ' + url;
  if (navigator.share) { try { await navigator.share({ title: 'Murmur planner', text: 'Try Murmur, a daily planner you can talk to.', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copy(text, 'App link copied. Send it to them — they get their own private planner.');
};

/* ================= GYM ================= */
const COMMON_EX = ['Bench press', 'Incline dumbbell press', 'Chest fly', 'Push-up', 'Overhead press', 'Lateral raise', 'Rear delt fly', 'Pull-up', 'Lat pulldown', 'Seated cable row', 'Barbell row', 'Deadlift', 'Romanian deadlift', 'Squat', 'Leg press', 'Lunges', 'Bulgarian split squat', 'Hip thrust', 'Leg curl', 'Leg extension', 'Calf raise', 'Bicep curl', 'Hammer curl', 'Tricep pushdown', 'Skull crusher', 'Dips', 'Plank', 'Cable crunch'];
let gDay = todayK(), gMetric = 'top', gProg = '';
const unit = () => S.profile.unit === 'lb' ? 'lb' : 'kg';
const toD = kg => kg === '' || kg === null || kg === undefined ? '' : unit() === 'lb' ? Math.round(kg * 2.20462 * 2) / 2 : Math.round(kg * 100) / 100;
const fromD = v => v === '' || isNaN(v) ? '' : unit() === 'lb' ? Math.round(v / 2.20462 * 1000) / 1000 : +v;
const fmtW = kg => { const v = toD(kg); return v === '' ? '–' : (Math.round(v * 100) / 100).toString(); };
const exKey = n => String(n || '').trim().toLowerCase();
const validSets = sets => (sets || []).filter(x => +x.r > 0);
const topW = sets => Math.max(0, ...validSets(sets).map(x => +x.w || 0));
const orm = sets => Math.max(0, ...validSets(sets).map(x => (+x.w || 0) * (1 + (+x.r) / 30)));
const vol = sets => validSets(sets).reduce((a, x) => a + (+x.r) * (+x.w || 0), 0);
function gymHistory(name) {
  const k0 = exKey(name), out = [];
  for (const k of Object.keys(S.days).sort()) for (const e of S.days[k].gym || []) if (exKey(e.n) === k0 && validSets(e.sets).length) out.push({ k, sets: e.sets });
  return out;
}
function lastFor(name, before) { const h = gymHistory(name).filter(x => x.k < before); return h[h.length - 1] || null; }
function allExNames() {
  const seen = new Map();
  for (const k of Object.keys(S.days).sort()) for (const e of S.days[k].gym || []) if (validSets(e.sets).length) seen.set(exKey(e.n), { n: e.n, k });
  return [...seen.values()].sort((a, b) => b.k.localeCompare(a.k)).map(x => x.n);
}
function gymStats(fromK, toK) {
  let sessions = 0, prs = 0, kgTotal = 0; const best = {}, prList = [], exCount = {};
  for (const k of Object.keys(S.days).sort()) {
    const g = S.days[k].gym || []; let any = false;
    for (const e of g) { const v = validSets(e.sets); if (!v.length) continue; any = true; const t = topW(e.sets), key = exKey(e.n); const inR = (!fromK || k >= fromK) && (!toK || k <= toK);
      if (best[key] !== undefined && t > best[key] && inR) { prs++; prList.push({ n: e.n, w: t, k }); }
      if (best[key] === undefined || t > best[key]) best[key] = t;
      if (inR) { kgTotal += vol(e.sets); exCount[e.n] = (exCount[e.n] || 0) + 1; } }
    if (any && (!fromK || k >= fromK) && (!toK || k <= toK)) sessions++;
  }
  return { sessions, prs, kgTotal, prList, exCount };
}
function setsSummary(sets) { const v = validSets(sets); if (!v.length) return ''; return v.map(x => x.r + '×' + fmtW(+x.w)).join(', ') + ' ' + unit(); }
function renderGym() {
  const t0 = todayK(), d = day(gDay), g = d.gym || [], diff = daysBetween(t0, gDay);
  $('gymTitle').textContent = diff === 0 ? 'Gym · today' : 'Gym · ' + fmtDay(gDay, { weekday: 'short', day: 'numeric', month: 'short' });
  $('gToday').hidden = diff === 0;
  const m0 = gDay.slice(0, 8) + '01', mEnd = addDays(key(new Date(parse(gDay).getFullYear(), parse(gDay).getMonth() + 1, 1)), -1);
  const ms = gymStats(m0, mEnd), wk = gymStats(mondayOf(gDay), addDays(mondayOf(gDay), 6));
  const fav = Object.entries(ms.exCount).sort((a, b) => b[1] - a[1])[0];
  $('gStats').innerHTML = [[wk.sessions, 'sessions this week'], [ms.sessions, 'sessions this month'], [Math.round(toD(ms.kgTotal)).toLocaleString(), unit() + ' lifted this month'], [ms.prs, 'personal bests this month'], [fav ? esc(fav[0]) : '–', 'most trained']].map(([n, l], i) => `<div><b style="${i === 4 ? 'font-size:26px;font-family:Familjen Grotesk,sans-serif;font-weight:700;line-height:1.2' : ''}">${n}</b><span>${l}</span></div>`).join('');
  $('gExList').innerHTML = [...new Set([...allExNames(), ...COMMON_EX])].map(n => `<option value="${esc(n)}">`).join('');
  const plans = S.profile.gymPlans || [];
  $('gPlansBar').innerHTML = plans.map(p => `<button data-plan="${esc(p.id)}">Start ${esc(p.name)}</button>`).join('') + (plans.length ? '<button class="addl" data-plan="edit">Edit plans</button>' : '');
  $('gPlansBar').hidden = !plans.length;
  $('gSession').innerHTML = g.length ? g.map(exBlock).join('') : `<div class="empty"><b>No exercises yet</b>Add one below${plans.length ? ' or start a plan' : ''}. Last time’s weights fill in automatically.</div>`;
  const tv = g.reduce((a, e) => a + vol(e.sets), 0);
  $('gVol').textContent = tv ? 'Session volume: ' + Math.round(toD(tv)).toLocaleString() + ' ' + unit() : '';
  $('gSessSub').textContent = g.length ? g.length + ' exercise' + (g.length > 1 ? 's' : '') : '';
  $('gSavePlan').hidden = !g.length;
  renderGymProgress(); renderGymCompare();
}
function exBlock(e) {
  const last = lastFor(e.n, gDay), id = esc(e.id), ls = last ? last.sets : [];
  const rows = e.sets.map((x, i) => { const l = ls[i]; const up = l && +x.w > +l.w && +x.r > 0 ? ' <span class="up">▲</span>' : '';
    return `<tr class="${x.d ? 'ok' : ''}"><td class="n">${i + 1}</td><td class="lt">${l && +l.r ? esc(l.r + ' × ' + fmtW(+l.w)) : '–'}${up}</td>
     <td><label class="sr" for="r-${id}-${i}">Set ${i + 1} reps</label><input id="r-${id}-${i}" inputmode="numeric" data-f="r" data-i="${i}" value="${esc(x.r)}" placeholder="reps"></td>
     <td><label class="sr" for="w-${id}-${i}">Set ${i + 1} weight</label><input id="w-${id}-${i}" inputmode="decimal" data-f="w" data-i="${i}" value="${esc(toD(x.w))}" placeholder="${unit()}"></td>
     <td><button class="setok" data-ok="${i}" aria-pressed="${!!x.d}" aria-label="Set ${i + 1} done">${x.d ? '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5l3 3 7-7" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>' : ''}</button></td>
     <td><button class="mini" data-sdel="${i}" aria-label="Remove set ${i + 1}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></td></tr>`; }).join('');
  const v = vol(e.sets);
  return `<div class="exb" data-ex="${id}"><header><h3>${esc(e.n)}</h3><button class="link" data-prog="${esc(e.n)}">Progress</button><button class="mini" data-exdel="1" aria-label="Remove ${esc(e.n)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
   <p class="last">${last ? 'Last time · ' + esc(fmtDay(last.k, { weekday: 'short', day: 'numeric', month: 'short' })) + ': ' + esc(setsSummary(last.sets)) : 'First time logging this. Enter reps and weight for each set.'}</p>
   <div style="overflow-x:auto"><table class="sets"><thead><tr><th>Set</th><th>Last time</th><th>Reps</th><th>Weight (${unit()})</th><th>Done</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
   <div class="foot"><button class="btn ghost sm" data-addset="1">+ Add set</button>${last && !validSets(e.sets).length ? '<button class="btn ghost sm" data-fill="1">Fill from last time</button>' : ''}<span class="muted" data-vol>${v ? 'Volume ' + Math.round(toD(v)).toLocaleString() + ' ' + unit() : ''}</span></div></div>`;
}
function editGym(fn, rerender = true) {
  const d = day(gDay); d.gym = JSON.parse(JSON.stringify(d.gym || [])); fn(d);
  if ((d.gym || []).some(e => validSets(e.sets).length)) d.workout = true;
  putDay(gDay, d); if (rerender) renderGym();
}
$('gAddForm').onsubmit = e => {
  e.preventDefault(); const v = $('gAddIn').value.trim(); if (!v) return;
  const known = [...allExNames(), ...COMMON_EX].find(n => exKey(n) === exKey(v)), name = known || cap(v.slice(0, 50));
  const last = lastFor(name, gDay);
  editGym(d => d.gym.push({ id: uid(), n: name, sets: last ? last.sets.filter(x => +x.r > 0).map(x => ({ r: x.r, w: x.w, d: false })) : [{ r: '', w: '', d: false }, { r: '', w: '', d: false }, { r: '', w: '', d: false }] }));
  $('gAddIn').value = ''; gProg = name;
  renderGymProgress();
};
$('gSession').addEventListener('change', e => {
  const inp = e.target; if (!inp.dataset.f) return;
  const blk = inp.closest('[data-ex]'), i = +inp.dataset.i, f = inp.dataset.f;
  let v = inp.value.trim().replace(',', '.'); v = v === '' ? '' : f === 'r' ? Math.max(0, Math.min(999, parseInt(v) || 0)) : fromD(Math.max(0, parseFloat(v) || 0));
  editGym(d => { const ex = d.gym.find(x => x.id === blk.dataset.ex); if (ex && ex.sets[i]) ex.sets[i][f] = v; }, false);
  const ex = day(gDay).gym.find(x => x.id === blk.dataset.ex), vv = vol(ex.sets);
  blk.querySelector('[data-vol]').textContent = vv ? 'Volume ' + Math.round(toD(vv)).toLocaleString() + ' ' + unit() : '';
  const tv = day(gDay).gym.reduce((a, x) => a + vol(x.sets), 0); $('gVol').textContent = tv ? 'Session volume: ' + Math.round(toD(tv)).toLocaleString() + ' ' + unit() : '';
});
$('gSession').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.f) { e.preventDefault(); const all = [...$('gSession').querySelectorAll('input[data-f]')], i = all.indexOf(e.target); if (all[i + 1]) all[i + 1].focus(); else e.target.blur(); } });
$('gSession').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const blk = b.closest('[data-ex]'), id = blk && blk.dataset.ex;
  if (b.dataset.prog) { gProg = b.dataset.prog; renderGymProgress(); if (matchMedia('(max-width:1000px)').matches) $('gChart').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (b.dataset.ok !== undefined) { const i = +b.dataset.ok; editGym(d => { const s = d.gym.find(x => x.id === id).sets[i]; s.d = !s.d; }); return; }
  if (b.dataset.sdel !== undefined) { const i = +b.dataset.sdel; editGym(d => { d.gym.find(x => x.id === id).sets.splice(i, 1); }); return; }
  if (b.dataset.addset) { editGym(d => { const ex = d.gym.find(x => x.id === id), l = ex.sets[ex.sets.length - 1]; ex.sets.push({ r: l ? l.r : '', w: l ? l.w : '', d: false }); });
    const nb = $('gSession').querySelector(`[data-ex="${CSS.escape(id)}"] tbody tr:last-child input`); if (nb) nb.focus(); return; }
  if (b.dataset.fill) { const ex = day(gDay).gym.find(x => x.id === id), last = lastFor(ex.n, gDay); if (last) editGym(d => { d.gym.find(x => x.id === id).sets = last.sets.filter(x => +x.r > 0).map(x => ({ r: x.r, w: x.w, d: false })); }); return; }
  if (b.dataset.exdel) { snapshot('Exercise removed'); editGym(d => { d.gym = d.gym.filter(x => x.id !== id); }); }
});
$('gPlansBar').onclick = e => {
  const b = e.target.closest('[data-plan]'); if (!b) return;
  if (b.dataset.plan === 'edit') {
    const ps = S.profile.gymPlans || [];
    modal('Your plans', ps.map(p => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--line)"><div><b>${esc(p.name)}</b><br><small class="muted">${esc(p.ex.join(', '))}</small></div><button class="btn ghost sm" data-pdx="${esc(p.id)}">Delete</button></div>`).join(''), [['Done', () => {}]]);
    $('mBody').onclick = ev => { const x = ev.target.closest('[data-pdx]'); if (!x) return; S.profile.gymPlans = S.profile.gymPlans.filter(p => p.id !== x.dataset.pdx); putProfile(); x.closest('.row').remove(); renderGym(); };
    return;
  }
  const p = (S.profile.gymPlans || []).find(x => x.id === b.dataset.plan); if (!p) return;
  editGym(d => { for (const n of p.ex) { if (d.gym.some(x => exKey(x.n) === exKey(n))) continue; const last = lastFor(n, gDay); d.gym.push({ id: uid(), n, sets: last ? last.sets.filter(x => +x.r > 0).map(x => ({ r: x.r, w: x.w, d: false })) : [{ r: '', w: '', d: false }, { r: '', w: '', d: false }, { r: '', w: '', d: false }] }); } });
  toast(p.name + ' started. Last time’s weights are filled in.');
};
$('gSavePlan').onclick = () => {
  const g = day(gDay).gym || []; if (!g.length) return;
  modal('Save as a plan', `<label>Plan name<input id="mIn" placeholder="e.g. Push day, Leg day"></label><p class="muted">${esc(g.map(e => e.n).join(', '))}</p>`,
    [['Save', () => { const v = $('mIn').value.trim(); if (!v) return false; S.profile.gymPlans = [...(S.profile.gymPlans || []), { id: uid(), name: v.slice(0, 30), ex: g.map(e => e.n) }]; putProfile(); renderGym(); toast('Plan saved. Start it next time with one tap.'); }]]);
};
$('gPrev').onclick = () => { gDay = addDays(gDay, -1); renderGym(); };
$('gNext').onclick = () => { gDay = addDays(gDay, 1); renderGym(); };
$('gToday').onclick = () => { gDay = todayK(); renderGym(); };
$('gProgEx').onchange = () => { gProg = $('gProgEx').value; renderGymProgress(); };
$('gMetric').onclick = e => { const b = e.target.closest('[data-gm]'); if (!b) return; gMetric = b.dataset.gm; renderGymProgress(); };
function renderGymProgress() {
  const names = allExNames();
  if (!gProg || !names.some(n => exKey(n) === exKey(gProg))) gProg = names[0] || '';
  $('gProgEx').innerHTML = names.length ? names.map(n => `<option ${exKey(n) === exKey(gProg) ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option>Log a set to see progress</option>';
  $('gProgEx').disabled = !names.length;
  for (const b of $('gMetric').children) b.setAttribute('aria-pressed', b.dataset.gm === gMetric);
  const h = gProg ? gymHistory(gProg) : [];
  if (!h.length) { $('gChart').innerHTML = '<p class="muted" style="padding:40px 0;text-align:center">Your progress chart appears after your first logged set.</p>'; $('gHist').innerHTML = ''; return; }
  const f = gMetric === 'orm' ? orm : gMetric === 'vol' ? vol : topW;
  const pts = h.slice(-20).map(x => ({ k: x.k, v: toD(f(x.sets)) }));
  const W = Math.max(260, $('gChart').clientWidth || 320), H = 190, pl = 40, pr = 12, pt = 14, pb = 26;
  const vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || Math.max(1, hi * 0.1);
  const x = i => pl + (pts.length === 1 ? (W - pl - pr) / 2 : i * (W - pl - pr) / (pts.length - 1)), y = v => pt + (1 - (v - (lo - span * 0.15)) / (span * 1.3)) * (H - pt - pb);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
  const area = line + ` L${x(pts.length - 1).toFixed(1)} ${H - pb} L${x(0).toFixed(1)} ${H - pb} Z`;
  const ticks = [lo, (lo + hi) / 2, hi].filter((v, i, a) => a.indexOf(v) === i);
  const lab = i => parse(pts[i].k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const li = pts.length > 1 ? [0, pts.length - 1] : [0];
  $('gChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(gProg)} progress"><defs><linearGradient id="gGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EC4899" stop-opacity=".35"/><stop offset="1" stop-color="#8B5CF6" stop-opacity="0"/></linearGradient></defs>
   ${ticks.map(v => `<line class="ax" x1="${pl}" x2="${W - pr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${pl - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v)}</text>`).join('')}
   <path class="ar" d="${area}"/><path class="ln" d="${line}"/>${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4"><title>${esc(lab(i))}: ${Math.round(p.v * 10) / 10} ${unit()}</title></circle>`).join('')}
   ${li.map(i => `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 && pts.length > 1 ? 'start' : i === pts.length - 1 && pts.length > 1 ? 'end' : 'middle'}">${esc(lab(i))}</text>`).join('')}</svg>`;
  let best = -1; const rows = h.map(s => { const t = topW(s.sets), isPr = best >= 0 && t > best; best = Math.max(best, t); return { k: s.k, sets: s.sets, t, isPr }; }).slice(-6).reverse();
  const first = toD(topW(h[0].sets)), now = toD(topW(h[h.length - 1].sets)), diff = Math.round((now - first) * 10) / 10;
  $('gHist').innerHTML = `<p class="muted" style="margin:4px 0 8px">${h.length} session${h.length > 1 ? 's' : ''} logged · top set ${diff > 0 ? 'up ' + diff + ' ' + unit() + ' since you started' : diff < 0 ? 'down ' + Math.abs(diff) + ' ' + unit() + ' since you started' : 'steady since you started'}</p>
   <table class="ghist"><thead><tr><th>Date</th><th>Sets</th><th>Top</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fmtDay(r.k, { day: 'numeric', month: 'short' }))}</td><td>${esc(setsSummary(r.sets))}</td><td>${fmtW(r.t)}${r.isPr ? '<span class="pr">PR</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
}
let gResT; window.addEventListener('resize', () => { clearTimeout(gResT); gResT = setTimeout(() => { if (tab === 'gym') renderGymProgress(); }, 200); });
function renderGymCompare() {
  const m = mondayOf(gDay), lm = addDays(m, -7), tops = (a, b) => { const o = {}; for (let i = 0; i < 7; i++) { const k = addDays(a, i); for (const e of day(k).gym || []) { const t = topW(e.sets); if (t > 0) { const kk = exKey(e.n); o[kk] = { n: e.n, t: Math.max(t, (o[kk] || {}).t || 0) }; } } } return o; };
  const tw = tops(m), lw = tops(lm), keys = [...new Set([...Object.keys(tw), ...Object.keys(lw)])];
  $('gCompare').innerHTML = keys.length ? `<div class="cmp" style="font-size:12px;color:var(--mute);font-weight:700"><b style="font-weight:700">Exercise</b><span style="min-width:64px;text-align:right">Last wk</span><span style="min-width:64px;text-align:right">This wk</span><span class="d" style="color:var(--mute)">Change</span></div>` + keys.map(k => {
    const a = lw[k], b = tw[k], n = (b || a).n, dlt = a && b ? Math.round((toD(b.t) - toD(a.t)) * 10) / 10 : null;
    return `<div class="cmp"><b>${esc(n)}</b><span style="min-width:64px;text-align:right">${a ? fmtW(a.t) : '–'}</span><span style="min-width:64px;text-align:right">${b ? fmtW(b.t) : '–'}</span><span class="d ${dlt === null ? 'eq' : dlt > 0 ? 'up' : dlt < 0 ? 'dn' : 'eq'}">${dlt === null ? (b ? 'new' : 'not yet') : (dlt > 0 ? '+' : '') + dlt + ' ' + unit()}</span></div>`; }).join('')
    : '<p class="muted">Log sessions this week and last week to compare your top weights.</p>';
}
$('unitSeg').onclick = e => { const b = e.target.closest('[data-unit]'); if (!b) return; S.profile.unit = b.dataset.unit; putProfile(); renderMe(); };

/* ================= MONTHLY WRAP ================= */
const monthName = (y, m) => new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long' });
function wrapData(y, m) {
  const pre = y + '-' + pad(m + 1) + '-', ks = Object.keys(S.days).filter(k => k.startsWith(pre)).sort(), g = G();
  const r = { y, m, name: monthName(y, m), days: ks.length, done: 0, total: 0, perfect: 0, wdDone: [0, 0, 0, 0, 0, 0, 0], bestDay: null, bestDone: 0, sleep: [], sleepIn: 0, bestSleep: null, water: 0, waterHit: 0, workouts: 0, moods: [], energies: [], happiest: null, quests: 0, calm: 0, habit: 0, supp: 0, words: {} };
  for (const k of ks) {
    const d = S.days[k], it = itemsFor(k), dn = it.filter(t => t.done).length, wd = (parse(k).getDay() + 6) % 7;
    r.done += dn; r.total += it.length; r.wdDone[wd] += dn; if (it.length >= 3 && dn === it.length) r.perfect++;
    if (dn > r.bestDone) { r.bestDone = dn; r.bestDay = k; }
    for (const t of it) if (t.done && !t.r) { const w = t.t.trim().toLowerCase(); r.words[w] = (r.words[w] || 0) + 1; }
    for (const t of it) if (t.done && t.r) { const w = t.t.trim().toLowerCase(); r.words[w] = (r.words[w] || 0) + 1; }
    if (d.sleep !== '' && d.sleep !== undefined && !isNaN(+d.sleep) && +d.sleep > 0) { r.sleep.push(+d.sleep); if (+d.sleep >= g.sleepMin && +d.sleep <= g.sleepMax) r.sleepIn++; if (!r.bestSleep || Math.abs(+d.sleep - (g.sleepMin + g.sleepMax) / 2) < Math.abs(r.bestSleep.h - (g.sleepMin + g.sleepMax) / 2)) r.bestSleep = { k, h: +d.sleep }; }
    r.water += d.water || 0; if ((d.water || 0) >= g.water) r.waterHit++;
    if (d.workout) r.workouts++;
    if (d.mood) { r.moods.push(d.mood); if (!r.happiest || d.mood > r.happiest.v) r.happiest = { k, v: d.mood }; }
    if (d.energy) r.energies.push(d.energy);
    if (d.quest) r.quests++; if (d.calm) r.calm++; if (d.habit) r.habit++;
    if (d.supp && Object.values(d.supp).some(Boolean)) r.supp++;
  }
  const end = addDays(key(new Date(y, m + 1, 1)), -1);
  r.gym = gymStats(pre + '01', end);
  r.top = Object.entries(r.words).sort((a, b) => b[1] - a[1]).slice(0, 3);
  r.avgSleep = r.sleep.length ? avg(r.sleep) : null; r.avgMood = r.moods.length ? avg(r.moods) : null; r.avgEnergy = r.energies.length ? avg(r.energies) : null;
  r.litres = r.water * g.glass / 1000;
  return r;
}
const WD_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const BG = ['linear-gradient(160deg,#1DB954,#0E7A3A 45%,#4C1D95)', 'linear-gradient(160deg,#7C3AED,#C026D3 60%,#F472B6)', 'linear-gradient(160deg,#1E3A8A,#4338CA 50%,#7C3AED)', 'linear-gradient(160deg,#0EA5E9,#2563EB 55%,#7C3AED)', 'linear-gradient(160deg,#F97316,#EC4899 55%,#7C3AED)', 'linear-gradient(160deg,#F59E0B,#EF4444 50%,#BE185D)', 'linear-gradient(160deg,#10B981,#0891B2 50%,#4338CA)', 'linear-gradient(160deg,#EC4899,#8B5CF6 60%,#312E81)', 'linear-gradient(160deg,#111827,#4C1D95 50%,#DB2777)'];
function wrapSlides(r) {
  const S2 = [], nm = profName(), g = G(), blob = c => `<div class="blob" style="width:260px;height:260px;right:-80px;top:-60px;background:${c}"></div><div class="blob" style="width:200px;height:200px;left:-70px;bottom:-50px;background:${c}"></div>`;
  S2.push(`${blob('rgba(255,255,255,.25)')}<p class="k">Murmur Wrapped</p><h2>${esc(nm)}, your ${esc(r.name)} is wrapped.</h2><p>${r.days ? r.days + ' days of plans, check-ins and wins. Let’s look back.' : 'Not much logged this month yet. Start today and next month’s wrap will be full.'}</p>`);
  if (r.total) { const mx = Math.max(1, ...r.wdDone), bw = r.wdDone.indexOf(Math.max(...r.wdDone));
    S2.push(`${blob('rgba(255,255,255,.18)')}<p class="k">You got things done</p><div class="huge">${r.done}</div><p>tasks ticked off out of ${r.total}.${r.perfect ? ' ' + r.perfect + ' perfect day' + (r.perfect > 1 ? 's' : '') + ' where you cleared everything.' : ''}</p><p><b>${WD_LONG[bw]}s</b> were your power days.</p>
      <div class="bars7">${r.wdDone.map((v, i) => `<div><i style="height:${Math.max(6, v / mx * 100)}%;${i === bw ? 'background:#FFE38A' : ''}"></i>${WD_LONG[i].slice(0, 1)}</div>`).join('')}</div>`); }
  if (r.top.length) S2.push(`<p class="k">On repeat</p><h2>Your top ${r.top.length === 1 ? 'task' : r.top.length + ' tasks'}</h2><div class="list">${r.top.map(([w, n], i) => `<div><span>${i + 1}</span>${esc(cap(w))} <small style="opacity:.8;font-weight:500">· ${n}×</small></div>`).join('')}</div>`);
  if (r.avgSleep !== null) S2.push(`${blob('rgba(167,139,250,.4)')}<p class="k">Sleep</p><div class="huge">${r.avgSleep.toFixed(1)}h</div><p>average a night across ${r.sleep.length} logged nights.</p><p>${r.sleepIn} night${r.sleepIn === 1 ? '' : 's'} in your ${g.sleepMin}–${g.sleepMax}h sweet spot.${r.avgSleep < g.sleepMin ? ' Next month: aim for 15 minutes earlier.' : ' Your body thanks you.'}</p>`);
  if (r.water) S2.push(`${blob('rgba(125,211,252,.4)')}<p class="k">Water</p><div class="huge">${r.litres.toFixed(1)}L</div><p>That’s about ${Math.round(r.litres / 0.5)} bottles. You hit your water goal on ${r.waterHit} day${r.waterHit === 1 ? '' : 's'}.</p>`);
  if (r.workouts || r.gym.sessions) { const kg = Math.round(r.gym.kgTotal), cars = kg / 1500;
    S2.push(`${blob('rgba(255,255,255,.2)')}<p class="k">Moving</p><div class="huge">${r.workouts}</div><p>workout${r.workouts === 1 ? '' : 's'} logged${r.gym.sessions ? ', ' + r.gym.sessions + ' of them in the gym' : ''}.</p>${kg ? `<p>You lifted <b>${Math.round(toD(kg)).toLocaleString()} ${unit()}</b> in total${cars >= 0.5 ? ' — about ' + (cars >= 10 ? Math.round(cars) : cars.toFixed(1)) + ' cars’ worth' : ''}.</p>` : ''}`); }
  if (r.gym.prList.length) { const best = {}; for (const p of r.gym.prList) if (!best[exKey(p.n)] || p.w > best[exKey(p.n)].w) best[exKey(p.n)] = p; const list = Object.values(best).sort((a, b) => b.w - a.w).slice(0, 4);
    S2.push(`<p class="k">New personal bests</p><h2>${r.gym.prList.length} PR${r.gym.prList.length > 1 ? 's' : ''} this month</h2><div class="list">${list.map(p => `<div><span>${fmtW(p.w)}</span>${esc(unit())} · ${esc(p.n)}</div>`).join('')}</div><p style="margin-top:10px">Stronger than last month. That’s the whole game.</p>`); }
  if (r.avgMood !== null) { const w = ['', 'rough', 'meh', 'fine', 'happy', 'great'][Math.round(r.avgMood)];
    S2.push(`${blob('rgba(253,224,71,.35)')}<p class="k">How it felt</p><h2>Mostly ${w}.</h2><p>Average mood ${r.avgMood.toFixed(1)} out of 5${r.avgEnergy !== null ? ', energy ' + r.avgEnergy.toFixed(1) : ''}.</p>${r.happiest ? `<p>Your happiest day: <b>${esc(fmtDay(r.happiest.k, { weekday: 'long', day: 'numeric', month: 'long' }))}</b>.</p>` : ''}`); }
  const little = [[r.habit, 'days of ' + (S.profile.weekHabit || 'your habit')], [r.quests, 'side quests'], [r.calm, 'calm minutes'], [r.supp, 'days of supplements']].filter(x => x[0]);
  if (little.length) S2.push(`<p class="k">The little things</p><h2>They add up.</h2><div class="grid2">${little.map(([n, l]) => `<div><b>${n}</b><span>${esc(l)}</span></div>`).join('')}</div>`);
  const sum = [[r.done, 'tasks done'], [r.avgSleep !== null ? r.avgSleep.toFixed(1) + 'h' : '–', 'avg sleep'], [r.litres ? r.litres.toFixed(1) + 'L' : '–', 'water'], [r.workouts, 'workouts'], [r.gym.prList.length, 'PRs'], [r.perfect, 'perfect days']];
  S2.push(`${blob('rgba(255,255,255,.18)')}<p class="k">${esc(nm)} · ${esc(r.name)} ${r.y}</p><h2>That’s a wrap.</h2><div class="grid2">${sum.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div><button class="wbtn" id="wCopy">Copy my summary</button>`);
  return { slides: S2, text: `My ${r.name} on Murmur: ${sum.map(([n, l]) => n + ' ' + l).join(', ')}.` };
}
let wIdx = 0, wT = null, wCur = null;
function openWrap(y, m) {
  wCur = wrapSlides(wrapData(y, m)); wIdx = 0; $('wrapOv').hidden = false;
  $('wBars').innerHTML = wCur.slides.map(() => '<i><b></b></i>').join(''); showSlide(); $('wClose').focus();
}
function showSlide() {
  clearTimeout(wT); const n = wCur.slides.length;
  if (wIdx >= n) { closeWrap(); return; } if (wIdx < 0) wIdx = 0;
  [...$('wBars').children].forEach((b, i) => { b.className = i < wIdx ? 'done' : i === wIdx ? 'now' : ''; const bb = b.firstChild; bb.style.animation = 'none'; void bb.offsetWidth; bb.style.animation = ''; });
  const el = $('wSlide'); el.style.background = BG[wIdx % BG.length]; el.innerHTML = wCur.slides[wIdx];
  const c = $('wCopy'); if (c) c.onclick = ev => { ev.stopPropagation(); copy(wCur.text, 'Summary copied. Share it anywhere.'); };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (wIdx < n - 1 && !reduce) wT = setTimeout(() => { wIdx++; showSlide(); }, 6000);
}
function closeWrap() { clearTimeout(wT); $('wrapOv').hidden = true; }
$('wNextS').onclick = () => { wIdx++; showSlide(); };
$('wPrevS').onclick = () => { wIdx--; showSlide(); };
$('wClose').onclick = closeWrap;
document.addEventListener('keydown', e => { if ($('wrapOv').hidden) return; if (e.key === 'ArrowRight') { wIdx++; showSlide(); } if (e.key === 'ArrowLeft') { wIdx--; showSlide(); } if (e.key === 'Escape') closeWrap(); });
function wrapReady() {
  const n = new Date(), t = todayK(), lastDay = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  if (n.getDate() === lastDay) return [n.getFullYear(), n.getMonth()];
  if (n.getDate() <= 7) { const p = new Date(n.getFullYear(), n.getMonth() - 1, 1); if (Object.keys(S.days).some(k => k.startsWith(p.getFullYear() + '-' + pad(p.getMonth() + 1) + '-'))) return [p.getFullYear(), p.getMonth()]; }
  return null;
}
function renderWrapBanner() {
  const w = wrapReady(); $('wrapBan').hidden = !w || cur !== todayK();
  if (w) { $('wrapBanTx').textContent = 'Your ' + monthName(w[0], w[1]) + ', wrapped'; $('wrapBan').onclick = () => openWrap(w[0], w[1]); }
}
function renderWrapList() {
  const n = new Date(), out = [];
  for (let i = 0; i < 12; i++) { const d = new Date(n.getFullYear(), n.getMonth() - i, 1), y = d.getFullYear(), m = d.getMonth(), pre = y + '-' + pad(m + 1) + '-';
    const has = Object.keys(S.days).filter(k => k.startsWith(pre)).length; if (!has && i > 0) continue;
    const lastDay = new Date(y, m + 1, 0).getDate(), ready = i > 0 || n.getDate() === lastDay;
    out.push(`<button class="wcard" data-wy="${y}" data-wm="${m}" style="background:${BG[(m + 1) % BG.length]}"><small>${y}</small><div><b>${esc(monthName(y, m))}</b><br><span>${ready ? 'Wrapped · ' + has + ' days' : 'Unlocks on the ' + lastDay + (lastDay === 31 ? 'st' : 'th') + ' · tap for a preview'}</span></div></button>`); }
  $('wrapList').innerHTML = out.join('');
}
$('wrapList').onclick = e => { const b = e.target.closest('[data-wy]'); if (b) openWrap(+b.dataset.wy, +b.dataset.wm); };


/* ================= COLOUR STYLES ================= */
const SKINS = [
  { id: 'lavender', name: 'Lavender haze', base: 'light', sw: 'linear-gradient(160deg,#CDB0D6,#8D6A9F)', orb: '#FBE9F3', ibg: '#5B3E66', halo: 'rgba(255,222,196,.5)', meta: '#AE8BBE' },
  { id: 'plum', name: 'Plum & champagne', base: 'dark', sw: 'linear-gradient(160deg,#6C4974,#38213F)', orb: '#F3D3A8', ibg: '#4B3054', halo: 'rgba(255,220,180,.5)', meta: '#4C3056' },
  { id: 'violet', name: 'Violet night', base: 'dark', sw: 'linear-gradient(160deg,#3B1F7A,#130B2E)', orb: '#EC4899', ibg: '#1A0F3A', halo: 'rgba(236,72,153,.4)', meta: '#140B24' },
  { id: 'midnight', name: 'Midnight & silver', base: 'dark', sw: 'linear-gradient(160deg,#1D2C5C,#0A1129)', orb: '#C7D2FE', ibg: '#0F1A3A', halo: 'rgba(199,210,254,.45)', meta: '#111B3E' },
  { id: 'graphite', name: 'Graphite & mint', base: 'dark', sw: 'linear-gradient(160deg,#2B2E31,#111213)', orb: '#7EE0B8', ibg: '#1A1C1E', halo: 'rgba(126,224,184,.35)', meta: '#1B1D1F' },
  { id: 'rose', name: 'Rose & blush', base: 'light', sw: 'linear-gradient(160deg,#FCEAF1,#ECB9CE)', orb: '#E56C9B', ibg: '#7A3A57', halo: 'rgba(255,200,220,.5)', meta: '#F4D0DE' },
  { id: 'forest', name: 'Forest & gold', base: 'dark', sw: 'linear-gradient(160deg,#203B2B,#0B160F)', orb: '#E3C16F', ibg: '#132219', halo: 'rgba(227,193,111,.4)', meta: '#142319' },
  { id: 'champagne', name: 'Champagne & caramel', base: 'light', sw: 'linear-gradient(160deg,#F9EFE1,#E2C49E)', orb: '#C98F52', ibg: '#6B4A2E', halo: 'rgba(255,225,180,.5)', meta: '#EEDAC0' },
];
const skinOf = () => SKINS.find(x => x.id === S.profile.skin) || SKINS[0];
function applyTheme() {
  const k = skinOf(), r = document.documentElement;
  r.dataset.skin = k.id; r.dataset.theme = k.base;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = k.meta;
}
const skinBtns = () => SKINS.map(k => `<button class="skin" data-skin="${k.id}" aria-pressed="${skinOf().id === k.id}"><i style="background:${k.sw};--o:${k.orb}"></i>${esc(k.name)}</button>`).join('');
function setSkin(id) { S.profile.skin = id; putProfile(); applyTheme(); for (const g of ['skinGrid', 'onbSkins']) for (const b of $(g).children) b.setAttribute('aria-pressed', b.dataset.skin === id); }
$('skinGrid').onclick = e => { const b = e.target.closest('[data-skin]'); if (b) setSkin(b.dataset.skin); };

/* ================= OPENING ANIMATION ================= */
const IK = 'murmur.intro';
const introCfg = () => { try { return JSON.parse(localStorage.getItem(IK) || '{}') || {}; } catch (e) { return {}; } };
const saveIntro = c => { try { localStorage.setItem(IK, JSON.stringify(c)); } catch (e) {} };
const WHEEL = [['Today', 'today', 120], ['Week', 'week', 60], ['Gym', 'gym', 0], ['Goals', 'goals', 300], ['Lists', 'lists', 240], ['Wrap', 'wrap', 180]];
const IWORDS = ['Groceries', 'Reply to emails', 'Walk', 'Yoga, 20 minutes', 'Invoices', 'Call mum', 'Read 10 pages', 'drink water', 'Post reel', 'meditate', 'Kitchen shelves', 'Move money to savings', 'Edit the gallery', 'Declutter the flat', 'Plan the week', 'Gym', 'Morning pages', 'Weekend away', 'No-spend day', 'Stretch', 'Learn 5 words', 'Birthday gift', 'Water the plants', 'Run 5K', 'Client call', 'Cook at home', 'vitamins', 'Bedtime by 11', 'Journal', 'Make a list'];
let introRAF = 0, introT0 = 0, introDone = false;
function introWords() {
  const mine = []; for (const k of Object.keys(S.days).sort().reverse().slice(0, 30)) for (const t of S.days[k].tasks || []) if (mine.length < 40) mine.push(t.t);
  const all = [...new Set([...mine, ...IWORDS])]; return all.slice(0, 64);
}
function startIntro(force) {
  const c = introCfg(), mode = c.mode || 'day', t = todayK();
  if (!force && (mode === 'off' || (mode === 'day' && c.last === t))) return false;
  saveIntro(Object.assign(c, { last: t }));
  const k = skinOf(), ov = $('intro'); ov.style.setProperty('--ibg', k.ibg); ov.style.setProperty('--ihalo', k.halo); ov.classList.remove('out'); ov.hidden = false;
  $('iWheel').hidden = true; $('iWheel').classList.remove('on'); $('iText').hidden = true; $('iText').classList.remove('on'); $('iSkip').hidden = false;
  // wheel lines + labels
  let ln = ''; for (const a of [30, 90, 150, 210, 270, 330]) { const r = a * Math.PI / 180; ln += `<line x1="${200 + 70 * Math.cos(r)}" y1="${200 - 70 * Math.sin(r)}" x2="${200 + 196 * Math.cos(r)}" y2="${200 - 196 * Math.sin(r)}"/>`; }
  $('iLines').innerHTML = ln;
  $('iLabels').innerHTML = WHEEL.map(([l, tb, a]) => { const r = a * Math.PI / 180; return `<button data-itab="${tb}" style="left:${50 + 33 * Math.cos(r)}%;top:${50 - 33 * Math.sin(r)}%">${l}</button>`; }).join('');
  const cv = $('introCv'), ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
  let W, H; const size = () => { W = ov.clientWidth; H = ov.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); window.addEventListener('resize', size);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cx = () => W / 2, cy = () => H * 0.42, R = () => Math.min(W, H) * 0.3;
  const words = introWords().map((t, i) => ({ t, x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * 0.25, vy: (Math.random() - .5) * 0.15, s: 11 + Math.random() * 16, serif: Math.random() < .55, it: Math.random() < .5, ph: Math.random() * 6.28 }));
  const parts = Array.from({ length: 420 }, (_, i) => ({ a: Math.random() * 6.28, rr: 0.75 + Math.random() * 0.55, w: 0.6 + Math.random() * 1.4, sp: 0.8 + Math.random() * 1.6, h: Math.random() * 360 }));
  let bokeh = [];
  const T1 = 1700, T2 = 3500, T3 = 4900, T4 = 5900, T5 = 6700;
  introDone = false; introT0 = performance.now(); if (reduce) introT0 -= T5 + 100;
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const [br, bg, bb] = rgb(k.ibg);
  let shown = false, last = introT0;
  const frame = now => {
    const t = now - introT0, dt = Math.min(50, now - last); last = now;
    const X = cx(), Y = cy(), RR = R();
    if (t < T1) { ctx.fillStyle = k.ibg; ctx.fillRect(0, 0, W, H); }
    else { ctx.fillStyle = `rgba(${br},${bg},${bb},${t < T4 ? 0.16 : 0.3})`; ctx.fillRect(0, 0, W, H); }
    if (t < T2) {
      const p = Math.max(0, (t - T1) / (T2 - T1)), ease = p * p * (3 - 2 * p);
      for (const w of words) {
        if (t < T1) { w.x += w.vx * dt; w.y += w.vy * dt; }
        let x = w.x, y = w.y, a = Math.min(1, t / 700) * (0.55 + 0.45 * Math.sin(w.ph + t / 900));
        if (p > 0) { const ang0 = Math.atan2(w.y - Y, w.x - X) + ease * 5.5, r0 = Math.hypot(w.x - X, w.y - Y), r = r0 + (RR - r0) * ease; x = X + r * Math.cos(ang0); y = Y + r * Math.sin(ang0); a *= 1 - ease * 0.85; }
        ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = '#FFF4EE';
        ctx.font = `${w.it ? 'italic ' : ''}${w.serif ? 600 : 500} ${w.s * (1 - (p * 0.6))}px ${w.serif ? 'Fraunces, Georgia, serif' : 'Inter, sans-serif'}`;
        ctx.fillText(w.t, x, y);
      }
      ctx.globalAlpha = 1;
    }
    if (t > T1 + 400 && t < T4 + 300) {
      const p = Math.min(1, (t - T1 - 400) / (T3 - T1)), shrink = t > T3 ? 1 - Math.min(1, (t - T3) / (T4 - T3)) * 0.82 : 1, irid = Math.min(1, Math.max(0, (t - T2 + 600) / 1200));
      ctx.lineCap = 'round';
      for (const q of parts) {
        q.a += q.sp * dt * 0.0016 * (1 + p * 1.5);
        const r = RR * q.rr * shrink * (0.9 + 0.1 * Math.sin(q.h + t / 400)), len = 0.12 + p * 0.25;
        ctx.strokeStyle = irid > 0 ? `hsla(${195 + (q.h * 0.4 + t / 14) % 150},${60 + irid * 20}%,${86 - irid * 4}%,${0.35 + irid * 0.4})` : 'rgba(255,240,245,.45)';
        ctx.lineWidth = q.w * (1 + irid * 1.2);
        ctx.beginPath(); ctx.arc(X, Y, Math.max(1, r), q.a, q.a + len); ctx.stroke();
      }
    }
    if (t > T3 + 500) {
      const p = Math.min(1, (t - T3 - 500) / 900), orbR = RR * (0.15 + p * 0.85);
      const g = ctx.createRadialGradient(X, Y, 0, X, Y, orbR * 1.6);
      g.addColorStop(0, `rgba(255,244,236,${0.55 * p + 0.2})`); g.addColorStop(0.45, `rgba(255,226,214,${0.25 * p})`); g.addColorStop(1, 'rgba(255,220,200,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, orbR * 1.6, 0, 6.28); ctx.fill();
      if (t > T4 && !bokeh.length) bokeh = Array.from({ length: 160 }, () => ({ a: Math.random() * 6.28, z: 0.15 + Math.random() * 0.4, v: 0.4 + Math.random() * 1, s: 1 + Math.random() * 3 }));
    }
    if (bokeh.length) {
      for (const b of bokeh) {
        const d = Math.min(Math.max(W, H), (t - T4) * b.v * 0.35 * (1 / b.z) * 0.2 + 20) ;
        const x = X + Math.cos(b.a) * d, y = Y + Math.sin(b.a) * d * 0.8, s = b.s * (1 + d / 120);
        const al = Math.max(0, 0.75 - d / (Math.max(W, H) * 0.9));
        const g = ctx.createRadialGradient(x, y, 0, x, y, s); g.addColorStop(0, `rgba(255,236,210,${al})`); g.addColorStop(1, 'rgba(255,236,210,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s, 0, 6.28); ctx.fill();
        if (d >= Math.max(W, H) * 0.9) { b.a = Math.random() * 6.28; b.v = 0.2 + Math.random() * 0.4; b.s = 1 + Math.random() * 2.5; b.z = 0.3 + Math.random(); }
      }
    }
    if (t >= T5 && !shown) { shown = true; showWheel(); }
    if (!introDone) introRAF = requestAnimationFrame(frame);
  };
  cancelAnimationFrame(introRAF); introRAF = requestAnimationFrame(frame);
  ov.onclick = e => { if (e.target.closest('button')) return; if (!shown) { introT0 = performance.now() - T5 + 200; bokeh = []; } };
  function showWheel() { $('iSkip').hidden = true; $('iWheel').hidden = false; $('iText').hidden = false; requestAnimationFrame(() => { $('iWheel').classList.add('on'); setTimeout(() => { $('iText').classList.add('on'); $('iEnter').focus({ preventScroll: true }); }, 500); }); }
  $('iSkip').onclick = () => { introT0 = performance.now() - T5 - 50; bokeh = []; };
  return true;
}
function endIntro(toTab) {
  const ov = $('intro'); ov.classList.add('out');
  setTimeout(() => { introDone = true; cancelAnimationFrame(introRAF); ov.hidden = true; ov.classList.remove('out'); if (toTab) go(toTab); maybeOnboard(); }, 650);
}
$('iEnter').onclick = () => endIntro(null);
$('iLabels').onclick = e => { const b = e.target.closest('[data-itab]'); if (b) endIntro(b.dataset.itab); };
document.addEventListener('keydown', e => { if (!$('intro').hidden && e.key === 'Escape') endIntro(null); });
function renderIntroSeg() { const m = introCfg().mode || 'day'; for (const b of $('introSeg').children) b.setAttribute('aria-pressed', b.dataset.intro === m); }
$('introSeg').onclick = e => { const b = e.target.closest('[data-intro]'); if (!b) return; saveIntro(Object.assign(introCfg(), { mode: b.dataset.intro })); renderIntroSeg(); };
$('playIntro').onclick = () => startIntro(true);

/* ================= PLAN YOUR YEAR ================= */
const GOAL_SUGG = ['Run a 10K', 'Read 24 books', 'Save an emergency fund', 'Get stronger in the gym', 'Learn a new language', 'Travel somewhere new', 'Start a side project', 'A routine that sticks'];
const HABIT_SUGG = ['Drink 8 glasses of water', 'Stretch 10 minutes', 'Meditate 5 minutes', 'Walk 8,000 steps', 'Read 10 pages', 'No phone after 22:00', 'Cook at home', 'Journal 5 minutes', 'Evening skincare', 'In bed by 11'];
let onbG = new Set(), onbH = new Set(), onbGx = [], onbHx = [];
function openOnboard() {
  onbG = new Set(); onbH = new Set(); onbGx = []; onbHx = [];
  $('onbSkins').innerHTML = skinBtns(); renderOnbChips(); $('onb').hidden = false; $('onb').scrollTop = 0;
}
function renderOnbChips() {
  $('onbGoals').innerHTML = [...GOAL_SUGG, ...onbGx].map(g => `<button data-og="${esc(g)}" aria-pressed="${onbG.has(g)}">${esc(g)}</button>`).join('');
  $('onbHabits').innerHTML = [...HABIT_SUGG, ...onbHx].map(g => `<button data-oh="${esc(g)}" aria-pressed="${onbH.has(g)}">${esc(g)}</button>`).join('');
  $('onbGo').textContent = onbG.size || onbH.size ? 'Start my year (' + onbG.size + ' goal' + (onbG.size === 1 ? '' : 's') + ', ' + onbH.size + ' habit' + (onbH.size === 1 ? '' : 's') + ')' : 'Start my year';
}
$('onbSkins').onclick = e => { const b = e.target.closest('[data-skin]'); if (b) setSkin(b.dataset.skin); };
$('onbGoals').onclick = e => { const b = e.target.closest('[data-og]'); if (!b) return; const v = b.dataset.og; onbG.has(v) ? onbG.delete(v) : onbG.add(v); renderOnbChips(); };
$('onbHabits').onclick = e => { const b = e.target.closest('[data-oh]'); if (!b) return; const v = b.dataset.oh; onbH.has(v) ? onbH.delete(v) : onbH.add(v); renderOnbChips(); };
$('onbGoalForm').onsubmit = e => { e.preventDefault(); const v = $('onbGoalIn').value.trim().slice(0, 100); if (!v) return; onbGx.push(v); onbG.add(v); $('onbGoalIn').value = ''; renderOnbChips(); };
$('onbHabitForm').onsubmit = e => { e.preventDefault(); const v = $('onbHabitIn').value.trim().slice(0, 80); if (!v) return; onbHx.push(v); onbH.add(v); $('onbHabitIn').value = ''; renderOnbChips(); };
$('onbGo').onclick = () => {
  const have = new Set(Object.values(S.goals).filter(g => !g.del).map(g => g.title.toLowerCase()));
  for (const g of onbG) if (!have.has(g.toLowerCase())) putItem('goals', { id: uid(), title: g, why: '', ms: [], pct: 0, c: now() });
  const rh = new Set((S.profile.routines || []).map(r => r.t.toLowerCase()));
  for (const h of onbH) if (!rh.has(h.toLowerCase())) S.profile.routines.push({ id: uid(), t: h, time: '', from: todayK() });
  S.profile.onboarded = true; putProfile();
  $('onb').hidden = true; go('today');
  toast(onbG.size || onbH.size ? 'Your year is set. Goals are in Goals, habits show up every day.' : 'All set. Add goals and habits any time.');
};
$('onbLater').onclick = () => { S.profile.onboarded = true; putProfile(); $('onb').hidden = true; render(); };
$('planAgain').onclick = openOnboard;
function maybeOnboard() {
  const fresh = !S.profile.onboarded && !Object.keys(S.days).length && !Object.values(S.goals).length && !(S.profile.routines || []).length;
  if (fresh && !cfg.token) openOnboard();
}

/* ================= nav ================= */
const TABS = ['today', 'week', 'gym', 'lists', 'goals', 'calendar', 'move', 'stars', 'medals', 'wrap', 'me'];
function go(t) {
  tab = t;
  for (const b of document.querySelectorAll('.nav [data-tab]')) { if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (['calendar', 'move', 'stars', 'medals', 'goals', 'wrap'].includes(t) && matchMedia('(max-width:899px)').matches) document.querySelector('.nav [data-tab="me"]').setAttribute('aria-current', 'page');
  for (const v of TABS) $('v-' + v).hidden = v !== t;
  try { history.replaceState(null, '', '#' + t); } catch (e) {}
  render(); window.scrollTo(0, 0);
  if (t === 'week') { const wrap = document.querySelector('.wgwrap'); if (wrap) wrap.scrollTop = Math.max(0, (new Date().getHours() - H0 - 1) * PX); }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b && !e.target.closest('[data-tip]')) go(b.dataset.tab); });
function render() {
  applyTheme(); renderProfChip();
  if (tab !== 'today') document.body.classList.remove('min');
  ({ today: renderToday, week: renderWeek, gym: renderGym, wrap: renderWrapList, lists: renderLists, goals: renderGoals, calendar: renderCal, move: renderMove, stars: renderStars, medals: renderMedals, me: renderMe })[tab]();
}
let lastDay = todayK();
setInterval(() => { const t = todayK(); if (t !== lastDay) { if (cur === lastDay) cur = t; lastDay = t; render(); } else if (tab === 'week') { const nl = document.querySelector('.nowline'); if (nl) { const n = new Date(); nl.style.top = ((n.getHours() * 60 + n.getMinutes() - H0 * 60) / 60 * PX) + 'px'; } } }, 60000);

wkLeft = wkLen * 60;
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TABS.includes(h) && h !== tab) go(h); });
const h0 = location.hash.slice(1);
go(TABS.includes(h0) ? h0 : tab);
if (cfg.token && cfg.gistId) { setSync('Syncing…', ''); sync(); }
if (!startIntro(false)) maybeOnboard();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
