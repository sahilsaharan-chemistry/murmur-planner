/* PhD planner: a day-by-day planner that works on its own (no AI, no account other than GitHub).
   - Saves on this device straight away, then to a file in your own secret GitHub gist (same sign-in as Murmur).
   - The plan itself comes from your private plan file; nothing personal is written in this code. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const diff = (a, b) => Math.round((a - b) / 864e5);
const dow = d => (d.getDay() + 6) % 7;
const DOWN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fmtLong = d => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const fmtShort = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const m2s = m => { const h = Math.floor(m / 60), mm = m % 60, h12 = ((h + 11) % 12) + 1; return h12 + ':' + pad(mm); };
const rng = (a, b) => b == null ? m2s(a) : m2s(a) + '–' + m2s(b);
const strip = x => String(x || '').replace(/<[^>]+>/g, '');
const obj = o => o && typeof o === 'object' && !Array.isArray(o) ? o : {};
const now = () => Date.now();
const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };

/* ================= storage: this device ================= */
const LSK = 'phd.planner.v1', LSC = 'phd.sync.v1', FILE = 'phd-planner.json', API = 'https://api.github.com';
const readLS = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const norm = x => { x = obj(x); return { v: 1, plan: x.plan && x.plan.data ? x.plan : null, set: x.set && typeof x.set === 'object' ? x.set : { u: 0 }, days: obj(x.days), weeks: obj(x.weeks), track: obj(x.track) }; };
let DB = norm(readLS(LSK));
let cfg = obj(readLS(LSC));
const saveCfg = () => { try { localStorage.setItem(LSC, JSON.stringify(cfg)); } catch (e) {} };
function persist() { try { localStorage.setItem(LSK, JSON.stringify(DB)); } catch (e) { setSync('This device is out of space', 'err'); } }
let pT = null;
function changed() {
  clearTimeout(pT); pT = setTimeout(persist, 250);
  if (cfg.token) { setSync('Saving…', ''); queueSync(1500); } else setSync('Saved on this device', '');
}

/* ================= plan + settings ================= */
let P = null, planU = -1, Y = 2027, START, END, W1, LAST, NDAYS, WMAX = 52;
const DEF = { voice: 0, commit: [], termStart: '', termEnd: '', event: '', weight: '', gym: '18:00', homeUntil: '', travel: '', gitaKept: [] };
let S = { ...DEF };
const REQ = ['weeks', 'wp', 'jan', 'sessions', 'dowSession', 'meals', 'breakfast', 'late', 'homeMeals', 'homeAlt', 'holidays', 'deload', 'sprint'];
const validPlan = x => x && typeof x === 'object' && REQ.every(k => k in x) && x.weeks[0];
function loadPlan() {
  P = DB.plan ? DB.plan.data : null; planU = DB.plan ? DB.plan.u || 0 : -1;
  if (!P) return false;
  Y = +P.year || 2027; START = new Date(Y, 0, 1); END = new Date(Y, 11, 31); LAST = iso(END); NDAYS = diff(END, START) + 1;
  W1 = add(START, (7 - dow(START)) % 7);
  WMAX = Math.max(...Object.keys(P.weeks).map(Number));
  return true;
}
function loadSet() { S = { ...DEF, ...obj(P && P.defaults), ...DB.set }; S.commit = (Array.isArray(S.commit) ? S.commit : []).map(c => ({ ...c })); }
const weekNo = d => d < W1 ? 0 : Math.min(WMAX, Math.floor(diff(d, W1) / 7) + 1);
const clamp = d => d < START ? START : d > END ? END : d;

let cur = null, curW = 0, view = 'today';

/* ================= plan logic ================= */
function phase(d) { const s = iso(d); const p = (P.phases || []).find(x => s <= x[0]); return p ? p[1] : ''; }
function dayType(d) {
  const s = iso(d), w = dow(d);
  if (s === iso(START)) return 'newyear';
  if (S.homeUntil && s <= S.homeUntil) return w === 6 ? 'home_sun' : w === 5 ? 'home_sat' : 'home';
  if (s === S.travel) return 'travel';
  if (P.holidays[s]) return 'holiday';
  if (w === 6) return 'sun';
  if (w === 5) return P.sprint.includes(s) ? 'sat_sprint' : 'sat';
  return 'lab';
}
const atHome = s => !!S.homeUntil && s <= S.homeUntil;
function tasks(d) {
  const s = iso(d); let t = {};
  if (P.jan[s]) t = { ...P.jan[s] };
  else { const it = (P.wp[weekNo(d)] || [])[dow(d)]; if (Array.isArray(it)) { t.dw = it[0]; t.lab = it[1]; } else if (it) t.sat = it; }
  if (P.holidays[s]) t.note = P.holidays[s] + ' — rest, or ≤2 h light lab.';
  if (s === Y + '-06-30') t.note = 'Mid-year: do the 6-month review on the Track view.';
  if (s === LAST) t.note = 'Last day of ' + Y + ': year review on the Track view, then set ' + (Y + 1) + ' targets.';
  return t;
}
const NORULE = ['RE', 'TR', 'BL', 'RU', 'RL', 'RP'];
function gymKey(d, typ) {
  const w = weekNo(d), x = dow(d);
  if (typ === 'newyear') return 'BL';
  if (typ === 'travel') return 'TR';
  if (x === 6) return 'RE';
  if ((P.retestWeeks || []).includes(w) && x < 3 && P.sessions.RU) return ['RU', 'RL', 'RP'][x];
  return P.dowSession[x];
}
function rule(w) {
  if (P.deload.includes(w)) return P.deloadRule || '';
  if ((P.retestWeeks || []).includes(w)) return P.retestRule || '';
  const r = (P.gymRules || []).find(x => w <= x[0]); return r ? r[1] : '';
}
function counter(d) {
  const s = iso(d);
  for (const c of P.countdowns || []) {
    const to = c.to === '@event' ? S.event : c.to; if (!to) continue;
    if (c.after && !(s > c.after)) continue;
    if (c.noEvent && S.event) continue;
    if (!(c.zero != null ? s <= to : s < to)) continue;
    const n = diff(parse(to), d), tx = n === 0 ? c.zero : n === 1 ? (c.one || c.many) : c.many;
    return String(tx).replace('{n}', n);
  }
  const n = diff(END, d); return n ? n + ' days left in ' + Y : 'Last day of ' + Y;
}
const R = (tm, l, k) => ({ tm, l, k });
function inRange(s) { return (!S.termStart || s >= S.termStart) && (!S.termEnd || s <= S.termEnd) && (!S.travel || s > S.travel); }
function schedule(d, typ, t, gl) {
  const gs = toMin(S.gym), ge = gs + 120, G = rng(gs, ge), dw = t.dw || '';
  const lab = t.lab && t.lab !== 'Off' ? t.lab : t.lab === 'Off' ? 'Off — or light lab (≤2 h)' : 'Experiments in your lab plan';
  const adv = P.advisor || 'your advisor';
  switch (typ) {
    case 'newyear': return [R('9:00', 'Wake — New Year, easy day', 'rest'), R('10:00–12:00', 'Setup (2 h max) — ' + dw, 'dw'), R('12:00–5:30', 'Family · rest · nothing else', 'rest'), R('6:00–7:00', 'Baseline — weight, waist, photos + easy full-body session', 'gym'), R('7:30', 'Dinner', 'meal'), R('9:00', 'Read the Plan and Setup views (30 min)', 'admin'), R('10:45', 'Sleep', 'rest')];
    case 'home': case 'home_sat': return [R('7:30', 'Wake · water · breakfast with family', 'meal'), R('8:30–12:00', 'Deep work 1 — ' + dw, 'dw'), R('12:00–1:00', 'Lunch', 'meal'), R('1:00–3:00', 'Deep work 2 — ' + (t.dw2 || 'Figures / SI'), 'dw'), R('3:00–3:30', 'Email: ' + adv + ' / co-authors (only window)', 'admin'), R('3:30–5:45', 'Family · free', 'rest'), R(G, 'Gym — ' + gl + ' (or home version)', 'gym'), R('8:15', 'Dinner with family', 'meal'), R('9:00–10:00', 'Free · or skim 1 paper', 'rest'), R('10:30', 'Screens off · sleep by 11:00', 'rest')];
    case 'home_sun': return [R('8:30', 'Wake · slow breakfast', 'meal'), /SEND/.test(dw) ? R('9:00–12:00', dw, 'key') : R('10:00–12:00', 'Free · family', 'rest'), R('12:00–6:00', 'Family · rest · no email', 'rest'), R('6:00–6:45', 'Walk 30–45 min (rest day)', 'gym'), R('8:00–8:20', 'Weekly review (Week view) + read Monday', 'admin'), R('10:30', 'Sleep', 'rest')];
    case 'travel': return [R('All day', 'Travel back — no work targets', 'rest'), R('Evening', "Unpack · 3 days of groceries · lay out tomorrow's lab plan", 'admin'), R('10:30', 'Sleep early — lab tomorrow', 'rest')];
    case 'holiday': return [R('8:00', 'Wake (no alarm)', 'rest'), R('9:30–11:30', 'Optional light lab or reading (≤2 h)', 'buffer'), R('12:00–5:30', 'Off', 'rest'), R(G, 'Gym — ' + gl, 'gym'), R(m2s(ge + 15), 'Dinner', 'meal'), R('10:45', 'Sleep', 'rest')];
    case 'sun': return [R('8:30', 'Wake · slow breakfast', 'meal'), R('10:00–12:00', 'Free · call home · walk', 'rest'), R('12:00–1:00', 'Groceries', 'admin'), R('1:00–3:00', 'Free', 'rest'), R('3:00–5:30', 'Batch cook — Mon–Wed lunch boxes + dinners', 'meal'), R('5:30–8:00', 'Free · no lab · no email', 'rest'), R('8:00–8:20', 'Weekly review (Week view) + read Monday', 'admin'), R('10:30', 'Sleep — early start Monday', 'rest')];
    case 'sat_sprint': return [R('8:00', 'Wake · breakfast', 'meal'), R('9:00–1:00', 'Sprint block — ' + dw, 'dw'), R('1:00–2:00', 'Lunch', 'meal'), R('2:00–3:30', 'Sprint block 2 — ' + (t.dw2 || 'finish the morning task'), 'dw'), R('3:30–5:30', 'Off · errands', 'rest'), R(G, 'Gym — ' + gl, 'gym'), R(m2s(ge + 15), 'Dinner (flexible meal)', 'meal'), R('11:00', 'Sleep', 'rest')];
    case 'sat': return [R('8:00', 'Wake (≤1 h later than weekdays)', 'rest'), R('8:30', 'Breakfast', 'meal'), R('9:30–12:30', 'Optional ≤3 h — ' + (t.sat || 'catch-up or rest'), 'buffer'), R('12:30–5:30', 'Off: errands, friends, rest', 'rest'), R(G, 'Gym — ' + gl, 'gym'), R(m2s(ge + 15), 'Dinner (flexible meal)', 'meal'), R('11:00', 'Sleep', 'rest')];
  }
  // lab weekday: base blocks, then fixed blocks from Setup cut into them
  const fri = dow(d) === 4;
  const cut = (blocks, ov) => {
    const out = [];
    for (const b of blocks) {
      if (b[1] == null) { if (!ov.some(c => b[0] >= c[0] && b[0] < c[1])) out.push(b); continue; }
      let pieces = [[b[0], b[1]]];
      for (const c of ov) pieces = pieces.flatMap(([a, z]) => (c[1] <= a || c[0] >= z) ? [[a, z]] : [[a, c[0]], [c[1], z]].filter(([x, y]) => y - x >= 20));
      pieces.forEach(([a, z]) => out.push([a, z, b[2], b[3]]));
    }
    return out.concat(ov);
  };
  let B = [[405, null, 'Wake · water · 10 min daylight', 'rest'], [435, null, 'Breakfast', 'meal'], [465, null, "Commute · read today's focus, write your top 3", 'buffer'],
    [510, 630, 'Deep work — ' + (dw || 'analysis / writing'), 'dw'], [630, 720, 'Lab — ' + lab, 'lab'], [720, 750, 'Email & admin (window 1)', 'admin'],
    [750, 795, 'Lunch (batch box) · short walk', 'meal'], [795, 975, 'Lab — continue / instruments / NMR', 'lab'], [975, 1005, 'Snack · process data · notebook entry', 'admin'],
    [1005, 1050, fri ? (t.wrap || "Weekly wrap — this week's new slides into the running deck · plan next week") : 'Buffer · email window 2 · plan tomorrow', fri ? (t.wrap ? 'key' : 'admin') : 'buffer'],
    [1260, 1320, 'Free (or 1 paper, light)', 'rest'], [1320, 1365, 'Wind-down · screens off 10:15', 'rest'], [1365, null, 'Sleep (7.5–8 h)', 'rest']];
  B = cut(B, [[gs - 30, gs, 'Travel to gym · pre-gym snack', 'buffer'], [gs, ge, 'Gym — ' + gl, 'gym'], [ge + 15, ge + 60, 'Dinner', 'meal']]);
  const s = iso(d);
  const C = inRange(s) ? (S.commit || []).filter(c => +c.dow === dow(d) && c.start && c.end && toMin(c.end) > toMin(c.start)).map(c => [toMin(c.start), toMin(c.end), esc(c.label || 'Fixed block'), 'teach']) : [];
  let out = cut(B, C);
  out.sort((a, b) => a[0] - b[0]);
  let dwMin = out.filter(b => b[3] === 'dw').reduce((n, b) => n + b[1] - b[0], 0), moved = '';
  if (C.length && dwMin < 90) {
    // fixed blocks take lab time first: move the lost deep work into the longest lab block
    const need = 120 - dwMin, L = out.filter(b => b[3] === 'lab' && b[1] - b[0] >= 60).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (L) {
      const take = (L[1] - L[0]) - need >= 30 ? need : L[1] - L[0];
      out = out.filter(b => b !== L);
      out.push([L[0], L[0] + take, 'Deep work (moved here by a fixed block) — ' + (dw || 'analysis / writing'), 'dw']);
      if (L[0] + take < L[1]) out.push([L[0] + take, L[1], L[2], 'lab']);
      out.sort((a, b) => a[0] - b[0]); dwMin += take; moved = rng(L[0], L[0] + take);
    }
  }
  const rows = out.map(b => R(rng(b[0], b[1]), b[2], b[3]));
  rows.dwShort = C.length && dwMin < 60; rows.moved = moved; rows.mins = out;
  return rows;
}

/* ================= day fields ================= */
const HAB = ['Sleep ≥ 7.5 h', 'Protein target hit', 'Water 3 L', 'Deep work done', 'Phone away in deep work', 'Notebook entry', 'Gym / walk', 'In bed by 10:45'];
$('habits').innerHTML = HAB.map((h, i) => `<label><input type="checkbox" id="h${i}">${esc(h)}</label>`).join('');
const DAYF = ['c1', 't1', 'c2', 't2', 'c3', 't3', 'nb', 'run', 'res', 'gnote', 'done', 'blocked', 'first', 'lost', 'energy', 'weight', 'protein', 'notes', ...HAB.map((_, i) => 'h' + i)];
const WEEKF = ['hit', 'why', 'dwh', 'exps', 'gyms', 'avgw', 'win', 'leak', 'change'];
const SETF = ['termStart', 'termEnd', 'event', 'homeUntil', 'travel'];
const META = ['date', 'updated', 'u'];
const val = el => el.type === 'checkbox' ? el.checked : el.value;
const put = (el, v) => { if (!el || document.activeElement === el) return; if (el.type === 'checkbox') el.checked = !!v; else if (el.value !== String(v ?? '')) el.value = v ?? ''; };
const filledRec = D => !!D && Object.keys(D).some(k => !META.includes(k) && k !== 'gita' && D[k] !== '' && D[k] !== false);
function fillDay() { const D = DB.days[iso(cur)] || {}; DAYF.forEach(k => put($(k), D[k])); }
function fillWeek() { const W = DB.weeks['w' + curW] || {}; WEEKF.forEach(k => put($(k), W[k])); }
function putDay(s, D) { DB.days[s] = { ...D, date: s, u: now() }; }

document.addEventListener('input', onEdit); document.addEventListener('change', onEdit);
function onEdit(e) {
  if (!P) return;
  const el = e.target, k = el.id;
  if (k === 'sayIn' || el.type === 'file' || k === 'ghTok') return;
  if (el.dataset.gx != null || el.dataset.gxx != null) { gymEdit(el, e.type); return; }
  if (DAYF.includes(k)) {
    const s = iso(cur); putDay(s, { ...(DB.days[s] || {}), [k]: val(el) }); changed();
    if (/^[cth]\d$/.test(k) || ['energy', 'lost'].includes(k)) { if (e.type === 'change') renderCoach(); renderRing(); renderStrip(); }
  } else if (WEEKF.includes(k)) { DB.weeks['w' + curW] = { ...(DB.weeks['w' + curW] || {}), w: curW, [k]: val(el), u: now() }; changed(); }
  else if (SETF.includes(k) || k === 'bw' || k === 'gymAt') { if (k === 'bw') S.weight = el.value; else if (k === 'gymAt') S.gym = el.value; else S[k] = el.value; saveSet(); }
  else if (el.dataset.ci != null) { const c = S.commit[+el.dataset.ci]; if (c) { c[el.dataset.f] = el.value; saveSet(); } }
  else if (el.dataset.tk) { const id = el.dataset.tk; DB.track[id] = { ...(DB.track[id] || {}), k: id, [el.dataset.f]: val(el), u: now() }; changed(); }
}
function saveSet() { DB.set = { ...S, commit: S.commit.map(c => ({ ...c })), u: now() }; changed(); renderTargets(); }

/* ================= render: today ================= */
function greet() { const h = new Date().getHours(); return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function renderDay() {
  const d = cur, s = iso(d), w = weekNo(d), typ = dayType(d), t = tasks(d);
  const gk = gymKey(d, typ), [gname, gex] = P.sessions[gk] || ['Rest', []];
  const deload = P.deload.includes(w) && !NORULE.includes(gk);
  const gl = gname + (deload ? ' · deload' : '');
  $('pick').value = s; $('pick').min = iso(START); $('pick').max = LAST;
  $('prev').disabled = s === iso(START); $('next').disabled = s === LAST;
  $('dtitle').textContent = fmtLong(d).replace(', ' + Y, '');
  const where = { home: 'Home', home_sat: 'Home', home_sun: 'Home', newyear: 'Home', travel: 'Travel', sun: 'Weekend', sat: 'Weekend', sat_sprint: 'Weekend', holiday: 'Holiday' }[typ] || 'Lab day';
  const ph = phase(d);
  $('dmeta').innerHTML = `<span class="pc">Week ${w}</span><span>Day ${diff(d, START) + 1} of ${NDAYS}</span>${ph ? `<span class="pc">${esc(ph)}</span>` : ''}<span>${where}</span>`;
  $('dscript').textContent = counter(d);
  $('dsub').textContent = greet() + ' · ' + syncTx;
  $('wtarget').innerHTML = P.weeks[w] ? `<b>This week:</b> ${P.weeks[w][1]}` : '';
  const t0 = today0(), before = t0 < START, n0 = diff(START, t0);
  $('dnote').textContent = before && s === iso(START) ? (n0 === 1 ? 'The plan starts tomorrow.' : 'The plan starts in ' + n0 + ' days.') + ' Everything you fill in here is saved.' : '';
  const rows = schedule(d, typ, t, gl);
  const nd = new Date(), nowM = nd.getHours() * 60 + nd.getMinutes(), isToday = iso(nd) === s;
  let nowTxt = '';
  if (isToday && rows.mins) { const i = rows.mins.findIndex(m => m[1] != null ? nowM < m[1] : nowM < m[0]); if (i >= 0) nowTxt = (nowM >= rows.mins[i][0] ? 'Now: ' : 'Next: ') + rows[i].tm + ' · ' + strip(rows[i].l); }
  if (!nowTxt) { const r = rows.find(r => r.k === 'dw') || rows.find(r => r.k === 'key') || rows[0]; nowTxt = r ? r.tm + ' · ' + strip(r.l) : ''; }
  $('schedNow').textContent = nowTxt;
  $('sched').innerHTML = rows.map((r, i) => { const m = rows.mins && rows.mins[i]; const on = isToday && m && m[1] != null && nowM >= m[0] && nowM < m[1]; return `<li data-k="${r.k}"${on ? ' class="now"' : ''}><span class="t">${esc(r.tm)}</span><span class="k"></span><span class="l">${r.l}</span></li>`; }).join('');
  const inTerm = inRange(s) && typ === 'lab';
  $('schedNote').textContent = rows.moved ? `A fixed block covers part of the morning, so deep work moves to ${rows.moved} and lab time shrinks instead.` : rows.dwShort ? "Today's fixed blocks take most of the deep-work slot. Protect 90 minutes somewhere else today." :
    (inTerm && !(S.commit || []).length ? 'Teaching and meeting times are not set yet. Add them in Setup when you know them, and every day updates.' : '');
  const f = [];
  if (t.wrap) f.push(`<div class="p-key">${t.wrap}</div>`);
  if (typ === 'sat') f.push(`<div><b>Optional:</b> ${t.sat || 'catch-up or rest'}</div>`);
  else if (typ === 'sun' || typ === 'home_sun') f.push(`<div>${t.dw || 'Rest is part of the plan. No lab, no email.'}</div>`);
  else if (typ === 'travel') f.push('<div>Travel. No targets.</div>');
  else {
    if (t.dw) f.push(`<div><b>${typ === 'newyear' ? 'Setup' : 'Deep work'}:</b> ${t.dw}</div>`);
    if (t.dw2) f.push(`<div><b>Block 2:</b> ${t.dw2}</div>`);
    if (t.lab && !typ.startsWith('home') && typ !== 'sat_sprint') f.push(`<div><b>Lab:</b> ${t.lab}</div>`);
  }
  if (t.note) f.push(`<div class="p-key">${t.note}</div>`);
  $('focus').innerHTML = f.join('');
  const sunday = typ === 'sun' || typ === 'home_sun';
  $('top3').hidden = sunday || typ === 'travel'; $('sunBox').hidden = !sunday;
  const home = atHome(s);
  $('labCard').hidden = sunday || typ === 'travel';
  $('labTitle').textContent = home ? 'Writing log' : 'Lab plan';
  $('nb').previousElementSibling.textContent = home ? 'Sections done' : 'Notebook #';
  $('run').previousElementSibling.textContent = home ? 'Figures done' : 'Run / sample';
  $('res').previousElementSibling.textContent = home ? 'Sent / waiting on' : 'Result (a number)';
  $('nb').placeholder = home ? '' : (P.nbPrefix || '');
  const label = ['RE', 'TR'].includes(gk) ? 'Today' : gk === 'BL' ? 'Baseline' : 'Gym ' + rng(toMin(S.gym), toMin(S.gym) + 120);
  $('gymTitle').textContent = label + ' · ' + gl;
  $('gymList').innerHTML = gex.map(x => `<li>${x}</li>`).join('');
  $('gymRule').textContent = NORULE.includes(gk) ? '' : rule(w);
  $('gymHome').textContent = home && P.homeAlt[gk] ? 'No gym at home? ' + P.homeAlt[gk] : '';
  $('gymLog').hidden = ['TR'].includes(gk);
  const gs_ = gymStats(DB.days[s]); $('gymSum').textContent = gs_.sets ? `Logged ${gs_.sets} set${gs_.sets > 1 ? 's' : ''} · ${Math.round(gs_.vol).toLocaleString()} kg moved` : (gk === 'RE' ? 'Rest day. Lifting anyway? Log it.' : 'No sets logged yet.');
  let M;
  if (home) M = [['', P.homeMeals]];
  else if (typ === 'travel') M = [['', 'Travel day: pack 2 protein snacks (yogurt, nuts, eggs, bars). Buy eggs, yogurt, milk, fruit, rice tonight.']];
  else { const [b, l, sn, dn] = P.meals[dow(d)]; M = [['B', P.breakfast[b]], ['L', l], ['S', '4:30 · ' + sn], ['D', dn], ['+', P.late]]; }
  $('meals').innerHTML = M.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('');
  $('notes').placeholder = 'Anything worth remembering: results, ideas, what ' + (P.advisor || 'your advisor') + ' said…';
  renderTargets(); fillDay(); renderCoach(); renderRing(); renderGita();
}
function renderRing() {
  const D = DB.days[iso(cur)] || {}, tops = !$('top3').hidden;
  const done = (tops ? ['c1', 'c2', 'c3'].filter(k => D[k]).length : 0) + HAB.filter((_, i) => D['h' + i]).length, tot = (tops ? 3 : 0) + HAB.length;
  $('ringNum').textContent = done; $('ringSub').textContent = 'of ' + tot + ' done';
  $('ringFg').style.strokeDashoffset = String(314.16 * (1 - done / tot));
  $('ring').setAttribute('aria-label', done + ' of ' + tot + ' tasks and habits done');
}
function renderTargets() {
  const bw = parseFloat(S.weight);
  $('tgt').textContent = bw > 0 ? `Your targets: about ${Math.round(bw * 36 / 50) * 50} kcal · ${Math.round(bw * 1.8)} g protein · 3 L water. Meals: A = meat/egg, veg swap in ( ).` : 'Add your body weight in Setup to see your calorie and protein targets. Meals: A = meat/egg, veg swap in ( ).';
  $('targets').textContent = bw > 0 ? `Start at about ${Math.round(bw * 36 / 50) * 50} kcal and ${Math.round(bw * 1.8)} g protein a day, ${Math.round(bw * 0.9)} g fat, carbs for the rest. Aim for +0.2–0.3 kg a week on the 7-day average; adjust by 150 kcal every 2 weeks if you're off.` : 'Weigh yourself on 3 mornings, then enter the average.';
}

/* ================= render: week ================= */
const weekStart = w => w === 0 ? START : add(W1, 7 * (w - 1));
function renderWeek() {
  const w = curW, a = weekStart(w), z = w === 0 ? add(W1, -1) : (w === WMAX ? END : add(a, 6));
  $('wprev').disabled = w === 0; $('wnext').disabled = w === WMAX;
  const W = P.weeks[w] || ['', '', ''];
  $('wtitle').textContent = `Week ${w} · ${W[0]}`;
  $('wtgt').innerHTML = `<b>Target:</b> ${W[1]} <span class="muted">· gym: ${esc(W[2])}</span>`;
  const nx = P.weeks[w + 1]; $('wnextT').innerHTML = nx ? `<b>Next week (${esc(nx[0])}):</b> ${nx[1]}` : '';
  const li = [];
  for (let d = new Date(a); d <= z; d = add(d, 1)) {
    const s = iso(d), D = DB.days[s] || {}, t = tasks(d);
    const top = ['c1', 'c2', 'c3'].filter(k => D[k]).length, hab = HAB.filter((_, i) => D['h' + i]).length;
    const what = t.wrap || t.dw || t.sat || '';
    li.push(`<li><button class="p-lnk" data-go="${s}">${esc(fmtShort(d))}</button><span class="muted">${what}</span><span class="p-ind">${filledRec(D) ? `<span class="pill">Top 3: ${top}/3</span><span class="pill">Habits ${hab}/8</span>` : '<span class="muted">not filled</span>'}</span></li>`);
  }
  $('wdays').innerHTML = li.join('');
  fillWeek();
}

/* ================= render: plan ================= */
function renderPlan() {
  $('planTitle').textContent = Y + ' · ' + WMAX + ' weekly targets';
  $('planIntro').textContent = P.planIntro || 'Status comes from each weekly review.';
  $('plist').innerHTML = Object.keys(P.weeks).map(Number).sort((a, b) => a - b).map(w => {
    const h = (DB.weeks['w' + w] || {}).hit; const c = h === 'yes' ? 'ok' : h === 'partly' ? 'part' : h === 'no' ? 'no' : '';
    return `<li><button class="p-lnk" data-week="${w}">W${w}</button><span>${P.weeks[w][1]}<br><span class="muted">${esc(P.weeks[w][0])} · gym: ${esc(P.weeks[w][2])}</span></span><span class="pill ${c}">${h ? esc(h) : '—'}</span></li>`;
  }).join('');
  $('doneCard').hidden = !P.doneHTML; $('doneBody').innerHTML = P.doneHTML || '';
  $('mlist').innerHTML = (P.milestones || []).map(([a, b]) => `<li><span class="muted">${esc(a === '@event' ? (S.event ? fmtShort(parse(S.event)) : P.eventMonth || 'Date to set') : a)}</span><span>${b}</span></li>`).join('');
  $('rulesCard').hidden = !(P.rules || []).length; $('rules').innerHTML = (P.rules || []).map(r => `<li>${r}</li>`).join('');
}

/* ================= render: track ================= */
const BF = [['w', '7-day avg kg', 'number'], ['waist', 'Waist cm', 'number'], ['bench', 'Bench', 'text'], ['squat', 'Squat', 'text'], ['row', 'Row', 'text'], ['ohp', 'OHP', 'text'], ['photos', 'Photos', 'checkbox']];
const PF = [['journal', 'Journal', 'text'], ['sub', 'Submitted', 'date'], ['ms', 'Manuscript #', 'text'], ['pre', 'Preprint', 'checkbox'], ['rev', 'Reviews in', 'date'], ['dec', 'Response / decision', 'text']];
function bodyRows() {
  if (Array.isArray(P.body)) return P.body;
  const r = [['base', 'Baseline Jan 1–3']];
  for (let m = 0; m < 12; m++) { let d = new Date(Y, m + 1, 0); while (d.getDay() !== 0) d = add(d, -1); r.push([String(m + 1), fmtShort(d)]); }
  return r;
}
function buildTrack() {
  const cell = (id, f, type, lab) => `<td><input type="${type}" id="tk-${id}-${f}" data-tk="${id}" data-f="${f}" aria-label="${esc(lab)}"${type === 'number' ? ' step="0.1" inputmode="decimal"' : ''}></td>`;
  $('trackIntro').textContent = P.trackIntro || 'Body check-ins, papers and your milestones.';
  $('tbody').innerHTML = `<tr><th>When</th>${BF.map(f => `<th>${f[1]}</th>`).join('')}</tr>` + bodyRows().map(([k, n]) => `<tr><td class="name">${esc(n)}</td>${BF.map(f => cell('body-' + k, f[0], f[2], n + ' ' + f[1])).join('')}</tr>`).join('');
  const pap = P.papers || []; $('papCard').hidden = !pap.length;
  $('tpap').innerHTML = `<tr><th>Paper</th>${PF.map(f => `<th>${f[1]}</th>`).join('')}</tr>` + pap.map(([k, n]) => `<tr><td class="name">${esc(n)}</td>${PF.map(f => cell('paper-' + k, f[0], f[2], n + ' ' + f[1])).join('')}</tr>`).join('');
  $('tlists').innerHTML = (P.lists || []).map(L => `<div class="card glass p-mb"><div class="card-h"><h2>${esc(L.title)}</h2></div><div class="p-list">${L.items.map(([k, n, dte]) => `<label><input type="checkbox" id="tk-${esc(L.id)}-${esc(k)}" data-tk="${esc(L.id)}" data-f="${esc(k)}">${esc(n)}<span class="muted">${esc(dte)}</span></label>`).join('')}</div></div>`).join('');
}
function fillTrack() { document.querySelectorAll('[data-tk]').forEach(el => put(el, (DB.track[el.dataset.tk] || {})[el.dataset.f])); }

/* ================= render: progress ================= */
function renderProgress() {
  const keys = Object.keys(DB.days).filter(s => s >= iso(START) && s <= LAST).sort();
  const filled = keys.filter(s => filledRec(DB.days[s]));
  if (!filled.length) { $('prog').innerHTML = '<div class="p-empty">Nothing filled in yet. Once you start ticking habits and writing your evening review, your streak, habits, time lost and weight trend show up here.</div>' + yearHTML() + medalsHTML(filled); return; }
  let streak = 0;
  for (let d = clamp(today0()); d >= START && filled.includes(iso(d)); d = add(d, -1)) streak++;
  const t3 = filled.reduce((n, s) => n + ['c1', 'c2', 'c3'].filter(k => DB.days[s][k]).length, 0);
  const lost = filled.reduce((n, s) => n + (parseFloat(DB.days[s].lost) || 0), 0);
  const gym = filled.filter(s => DB.days[s].h6).length;
  const hab = HAB.map((h, i) => [h, Math.round(100 * filled.filter(s => DB.days[s]['h' + i]).length / filled.length)]);
  const wk = {}; filled.forEach(s => { const w = weekNo(parse(s)); wk[w] = (wk[w] || 0) + (parseFloat(DB.days[s].lost) || 0); });
  const wmax = Math.max(60, ...Object.values(wk));
  const stat = (n, l, c) => `<div class="stat" style="background:${c}"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
  const bar = (l, p, txt) => `<div class="p-bar"><span>${esc(l)}</span><span class="tr"><span class="fl" style="width:${p}%"></span></span><span>${esc(txt)}</span></div>`;
  $('prog').innerHTML = `<div class="stats">${stat(filled.length, 'days filled in', '#F6D7AE')}${stat(streak, 'day streak', '#F2B979')}${stat(Math.round(100 * t3 / (3 * filled.length)) + '%', 'top-3 tasks done', '#EBD9C3')}${stat(gym, 'gym or walk days', '#E3C79F')}${stat(Math.round(lost / 60 * 10) / 10 + ' h', 'time lost, total', '#F4E4CF')}</div>
  <div class="p-pgrid"><div class="card glass"><div class="card-h"><h2>Habits · share of filled days</h2></div><div class="p-bars">${hab.map(([h, p]) => bar(h, p, p + '%')).join('')}</div></div>
  <div class="col"><div class="card glass"><div class="card-h"><h2>Time lost per week (min)</h2></div><div class="p-bars">${Object.keys(wk).map(Number).sort((a, b) => a - b).map(w => bar('Week ' + w, Math.round(100 * wk[w] / wmax), Math.round(wk[w]))).join('')}</div></div>
  <div class="card glass"><div class="card-h"><h2>Morning weight</h2></div><svg id="wchart" role="img" aria-label="Weight trend"></svg><p class="muted" id="wnote"></p></div></div></div>` + yearHTML() + medalsHTML(filled);
  drawW();
}
function drawW() {
  const svg = $('wchart'); if (!svg) return;
  const pts = Object.keys(DB.days).sort().filter(s => parseFloat(DB.days[s].weight) > 0).map(s => [diff(parse(s), START), parseFloat(DB.days[s].weight)]);
  if (pts.length < 2) { svg.innerHTML = ''; svg.style.height = '0px'; $('wnote').textContent = 'Log your weight on at least 2 mornings to see the trend.'; return; }
  svg.style.height = '180px';
  const W = svg.clientWidth || 400, H = 180, p = 30, xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - 0.5, y1 = Math.max(...ys) + 0.5;
  const X = x => p + (W - 2 * p) * (x - x0) / Math.max(1, x1 - x0), Yp = y => H - p - (H - 2 * p) * (y - y0) / (y1 - y0);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<polyline fill="none" stroke="var(--hot)" stroke-width="2.5" points="${pts.map(q => X(q[0]).toFixed(1) + ',' + Yp(q[1]).toFixed(1)).join(' ')}"/>` + pts.map(q => `<circle cx="${X(q[0]).toFixed(1)}" cy="${Yp(q[1]).toFixed(1)}" r="3" fill="var(--hot)"/>`).join('') +
    `<text x="${p}" y="16" fill="var(--mute)" font-size="13">${esc(ys[0])} kg</text><text x="${W - p}" y="16" fill="var(--hotd)" font-size="13" text-anchor="end">${esc(ys[ys.length - 1])} kg</text>`;
  const ch = ys[ys.length - 1] - ys[0]; $('wnote').textContent = `${ch >= 0 ? '+' : ''}${ch.toFixed(1)} kg since ${fmtShort(add(START, pts[0][0]))}.`;
}
new ResizeObserver(() => { if (view === 'progress') drawW(); }).observe(document.body);

/* ================= year calendar + medals ================= */
const msDays = () => new Set((P.coachMilestones || []).map(m => m[0]));
function dayScore(k) { const D = DB.days[k]; if (!filledRec(D)) return -1; return (['c1', 'c2', 'c3'].filter(x => D[x]).length / 3 + HAB.filter((_, i) => D['h' + i]).length / 8) / 2; }
function yearHTML() {
  const td = iso(new Date()), MS = msDays(); let h = '';
  for (let m = 0; m < 12; m++) {
    const first = new Date(Y, m, 1), nd = new Date(Y, m + 1, 0).getDate(), off = dow(first);
    let g = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('') + '<i></i>'.repeat(off);
    for (let i = 1; i <= nd; i++) {
      const k = Y + '-' + pad(m + 1) + '-' + pad(i), sc = dayScore(k), cl = sc < 0 ? 'l0' : sc >= .67 ? 'l3' : sc >= .34 ? 'l2' : 'l1';
      g += `<button type="button" data-go="${k}" class="${cl}${MS.has(k) ? ' p-ms' : ''}${k === td ? ' today' : ''}" aria-label="${esc(fmtLong(parse(k)))}${MS.has(k) ? ', milestone' : ''}">${i}</button>`;
    }
    h += `<div class="mon card"><h3>${first.toLocaleDateString('en-US', { month: 'long' })}</h3><div class="mg">${g}</div></div>`;
  }
  return `<h2 class="sect">Your ${Y}</h2><p class="muted p-sect">Brighter days = more of the top 3 and habits done. A dot marks a milestone. Tap a day to open it.</p><div class="months p-sect">${h}</div>`;
}
const COL = { sky: '#F6D7AE', dw: '#E8A050', gym: '#C9A46A', teach: '#D87838', pink: '#F2B979' };
function medalsHTML(filled) {
  let best = 0, run = 0, prev = null; for (const k of filled) { run = prev && iso(add(parse(prev), 1)) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  const cnt = f => filled.filter(k => f(DB.days[k])).length, T = (a, b) => !!(DB.track[a] || {})[b];
  const gym = cnt(D => D.h6), dw = cnt(D => D.h3), top = cnt(D => D.c1 && D.c2 && D.c3), wt = cnt(D => parseFloat(D.weight) > 0);
  const M = [['First page', 'Fill in your first day', filled.length, 1, 'sky'], ['One week', '7-day streak', best, 7, 'sky'], ['One month', '30-day streak', best, 30, 'sky'],
    ['Said it', 'Update by voice', +S.voice || 0, 1, 'sky'], ['Deep worker', 'Deep work on 20 days', dw, 20, 'dw'], ['Clean sweep', 'Top 3 all done on 10 days', top, 10, 'dw'],
    ['Ten sessions', 'Gym on 10 days', gym, 10, 'gym'], ['Fifty sessions', 'Gym on 50 days', gym, 50, 'gym'], ['Hundred sessions', 'Gym on 100 days', gym, 100, 'gym'], ['On the scale', 'Weight logged on 30 days', wt, 30, 'gym'],
    ...(P.medals || []).map(([n, d, a, b, c]) => [n, d, T(a, b) ? 1 : 0, 1, c])];
  const got = M.filter(m => m[2] >= m[3]).length;
  return `<h2 class="sect">Medals · ${got} of ${M.length}</h2><div class="medals">${M.map(([n, d, have, need, c]) => { const ok = have >= need; return `<div class="medal${ok ? '' : ' off'}"><svg viewBox="0 0 72 72" aria-hidden="true"><path d="M24 4l7 18M48 4l-7 18" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="36" cy="44" r="24" fill="${ok ? COL[c] || COL.sky : 'none'}" stroke="currentColor" stroke-width="3" ${ok ? '' : 'stroke-dasharray="5 5"'}/>${ok ? '<path d="M36 31l4 8.5 9.2 1.2-6.8 6.3 1.8 9.1L36 51.6l-8.2 4.5 1.8-9.1-6.8-6.3 9.2-1.2z" fill="#1A1233"/>' : ''}</svg><b>${esc(n)}</b><small>${esc(d)}${ok ? ' · earned' : ''}</small>${ok || need <= 1 ? '' : `<div class="pbar"><i style="width:${Math.min(100, have / need * 100)}%"></i></div>`}</div>`; }).join('')}</div>`;
}
$('prog').addEventListener('click', e => { const k = e.target.closest('[data-go]')?.dataset.go; if (k) { cur = parse(k); curW = weekNo(cur); show('today'); } });

/* ================= gym log: every set's weight and reps ================= */
const NSET = 4;
const EXRE = /^(.*?)\s+(\d+)\s*×\s*(.+)$/;
function exList(gk) {
  const ex = (P.sessions[gk] || ['', []])[1];
  const one = t => { const m = t.match(EXRE); return m && !/^(?:warm|same|write|work up)/i.test(t) ? { n: m[1].replace(/^[^:]{1,12}:\s*/, '').trim(), plan: m[2] + ' × ' + m[3] } : null; };
  return ex.flatMap(x => { const parts = strip(x).split(/\s+·\s+/).map(one); return parts.every(Boolean) ? parts : [{ text: x }]; });
}
const setsOf = a => (Array.isArray(a) ? a : []).filter(x => Array.isArray(x) && (x[0] || x[1]));
const extras = D => Array.isArray(D && D.gxx) ? D.gxx : [];
function gymStats(D) {
  D = D || {}; let sets = 0, vol = 0;
  for (const a of [...Object.values(obj(D.gx)), ...extras(D).map(e => e.s)]) for (const x of setsOf(a)) { sets++; vol += (parseFloat(x[0]) || 0) * (parseFloat(x[1]) || 0); }
  return { sets, vol };
}
function setsFor(D, name) {
  const g = obj(D && D.gx)[name]; if (setsOf(g).length) return g;
  const lc = name.trim().toLowerCase(), e = extras(D).find(e => (e.n || '').trim().toLowerCase() === lc);
  return e ? e.s : null;
}
function lastFor(name, before) {
  if (!name.trim()) return null;
  for (const k of Object.keys(DB.days).filter(k => k < before).sort().reverse()) { const a = setsFor(DB.days[k], name); if (setsOf(a).length) return { k, a }; }
  return null;
}
function exCard(kind, key, name, plan, arr, last) {
  arr = Array.isArray(arr) ? arr : [];
  const n = Math.max(NSET, arr.length), lab = esc(name || 'exercise');
  const rows = Array.from({ length: n }, (_, i) => {
    const x = arr[i] || ['', ''], l = last ? last.a[i] || [] : [];
    return `<div class="p-set"><span class="p-sn">Set ${i + 1}</span><input data-${kind}="${esc(key)}" data-set="${i}" data-f="0" inputmode="decimal" aria-label="${lab} set ${i + 1} weight in kg" placeholder="${esc(l[0] || 'kg')}" value="${esc(x[0])}"><span class="p-u">kg ×</span><input data-${kind}="${esc(key)}" data-set="${i}" data-f="1" inputmode="numeric" aria-label="${lab} set ${i + 1} reps" placeholder="${esc(l[1] || 'reps')}" value="${esc(x[1])}"><span class="p-u">reps</span></div>`;
  }).join('');
  const lastTxt = last ? `Last time, ${fmtShort(parse(last.k))}: ${setsOf(last.a).map(x => (x[0] || '–') + ' × ' + (x[1] || '–')).join(', ')}` : (kind === 'gx' || name ? 'First time logging this one.' : 'Name it, then log the sets.');
  const head = kind === 'gx' ? `<h2>${esc(name)}</h2><span class="pill">${esc(plan)}</span>`
    : `<label class="sr" for="gxn${key}">Exercise name</label><input class="p-exn" id="gxn${key}" data-gxx="${key}" data-f="n" placeholder="Exercise name" value="${esc(name)}"><button class="btn x" type="button" data-gdel="${key}" aria-label="Remove this exercise">×</button>`;
  return `<div class="card glass p-ex"><div class="card-h">${head}</div><p class="muted p-last">${esc(lastTxt)}</p>${rows}${last ? `<div class="row p-copy"><button class="btn ghost sm" type="button" data-gcopy="${kind}" data-key="${esc(key)}">Same as last time</button></div>` : ''}</div>`;
}
function renderGym() {
  const d = cur, s = iso(d), typ = dayType(d), gk = gymKey(d, typ), [gname] = P.sessions[gk] || ['Rest', []];
  const w = weekNo(d), deload = P.deload.includes(w) && !NORULE.includes(gk);
  $('gprev').disabled = s === iso(START); $('gnext').disabled = s === LAST;
  $('gEye').textContent = 'The gym · week ' + w;
  $('gTitle').textContent = gname + (deload ? ' · deload' : '');
  $('gDate').textContent = fmtLong(d).replace(', ' + Y, '');
  $('gRule').textContent = NORULE.includes(gk) ? '' : rule(w);
  const D = DB.days[s] || {}, L = exList(gk), also = L.filter(x => x.text);
  $('gEx').innerHTML = L.filter(x => x.n).map(x => exCard('gx', x.n, x.n, x.plan, obj(D.gx)[x.n], lastFor(x.n, s))).join('');
  $('gAlsoCard').hidden = !also.length; $('gAlso').innerHTML = also.map(x => `<li>${x.text}</li>`).join('');
  $('gExtra').innerHTML = extras(D).map((e, i) => exCard('gxx', i, e.n || '', '', e.s, lastFor(e.n || '', s))).join('');
  put($('gnote'), D.gnote);
  renderGymSide();
}
function renderGymSide() {
  const ks = Object.keys(DB.days).filter(k => gymStats(DB.days[k]).sets).sort().reverse();
  $('gHist').innerHTML = ks.length ? ks.slice(0, 10).map(k => { const st = gymStats(DB.days[k]), dd = parse(k); const [nm] = P.sessions[gymKey(dd, dayType(dd))] || ['']; return `<li><button class="p-lnk" data-ggo="${k}">${esc(fmtShort(dd))}</button><span>${esc(nm)}</span><span class="p-ind"><span class="pill">${st.sets} sets</span><span class="pill">${Math.round(st.vol).toLocaleString()} kg</span></span></li>`; }).join('') : '<li><span></span><span class="muted">Your logged sessions show up here.</span></li>';
  const best = {};
  for (const k of ks) {
    const D = DB.days[k], all = [...Object.entries(obj(D.gx)), ...extras(D).filter(e => (e.n || '').trim()).map(e => [e.n.trim(), e.s])];
    for (const [n, a] of all) for (const x of setsOf(a)) { const wt = parseFloat(x[0]) || 0, r = parseInt(x[1]) || 0; if (!wt) continue; const b = best[n]; if (!b || wt > b.w || (wt === b.w && r > b.r)) best[n] = { w: wt, r, k }; }
  }
  const names = Object.keys(best).sort((a, b) => a.localeCompare(b));
  $('gBest').innerHTML = names.length ? `<div class="p-scroll"><table><tr><th>Exercise</th><th>Best set</th><th>When</th></tr>${names.map(n => `<tr><td class="name">${esc(n)}</td><td>${esc(best[n].w)} kg × ${esc(best[n].r || '–')}</td><td><button class="p-lnk" data-ggo="${best[n].k}">${esc(fmtShort(parse(best[n].k)))}</button></td></tr>`).join('')}</table></div>` : '<p class="muted">Your heaviest set for each exercise shows up here.</p>';
}
function gymEdit(el, type) {
  const s = iso(cur), D = { ...(DB.days[s] || {}) }, f = el.dataset.f;
  const fill = a => { a = (Array.isArray(a) ? a : []).map(x => [...x]); while (a.length < NSET) a.push(['', '']); return a; };
  if (el.dataset.gx != null) { const gx = { ...obj(D.gx) }, a = fill(gx[el.dataset.gx]); a[+el.dataset.set][+f] = el.value.trim(); gx[el.dataset.gx] = a; D.gx = gx; }
  else { const xx = extras(D).map(e => ({ n: e.n || '', s: fill(e.s) })), i = +el.dataset.gxx; if (!xx[i]) return; if (f === 'n') xx[i].n = el.value; else xx[i].s[+el.dataset.set][+f] = el.value.trim(); D.gxx = xx; }
  if (f !== 'n' && el.value.trim() && !D.h6) D.h6 = true;     // logging a set ticks the gym habit
  putDay(s, D); changed();
  if (type === 'change') renderGymSide();
}
const LALIAS = { ohp: 'overhead press', overhead: 'overhead press', rdl: 'romanian deadlift', romanian: 'romanian deadlift', lat: 'pulldown', curls: 'curl', 'pull up': 'pull-up', 'pullup': 'pull-up', 'pull-ups': 'pull-up', lateral: 'lateral raise' };
function logSets(s, list) {
  const d = parse(s), names = exList(gymKey(d, dayType(d))).filter(x => x.n).map(x => x.n);
  const D = { ...(DB.days[s] || {}) }, gx = { ...obj(D.gx) }, xx = extras(D).map(e => ({ n: e.n || '', s: (e.s || []).map(x => [...x]) }));
  const pick = lift => { if (!lift) return names[0] || null; const l = (LALIAS[lift] || lift).replace(/s$/, ''); return names.find(n => n.toLowerCase().includes(l)) || null; };
  const putIn = (a, w, r) => { a = (Array.isArray(a) ? a : []).map(x => [...x]); const i = a.findIndex(x => !x[0] && !x[1]); if (i >= 0) a[i] = [w, r]; else a.push([w, r]); return a; };
  let n = 0;
  for (const it of list) {
    const nm = pick(it.lift);
    if (nm) gx[nm] = putIn(gx[nm], it.w, it.r);
    else { const label = it.lift ? it.lift[0].toUpperCase() + it.lift.slice(1) : 'Exercise'; let e = xx.find(e => e.n.trim().toLowerCase() === label.toLowerCase()); if (!e) { e = { n: label, s: [] }; xx.push(e); } e.s = putIn(e.s, it.w, it.r); }
    n++;
  }
  D.gx = gx; if (xx.length) D.gxx = xx; D.h6 = true;
  putDay(s, D);
  return n;
}
$('v-gym').addEventListener('click', e => {
  const s = iso(cur);
  const go_ = e.target.closest('[data-ggo]'); if (go_) { cur = parse(go_.dataset.ggo); curW = weekNo(cur); renderGym(); window.scrollTo(0, 0); return; }
  const cp = e.target.closest('[data-gcopy]');
  if (cp) {
    const kind = cp.dataset.gcopy, key = cp.dataset.key, D = { ...(DB.days[s] || {}) };
    const name = kind === 'gx' ? key : (extras(D)[+key] || {}).n || '', last = lastFor(name, s); if (!last) return;
    const merge_ = a => { a = (Array.isArray(a) ? a : []).map(x => [...x]); last.a.forEach((x, i) => { if (!a[i] || (!a[i][0] && !a[i][1])) a[i] = [x[0] || '', x[1] || '']; }); return a; };
    if (kind === 'gx') D.gx = { ...obj(D.gx), [key]: merge_(obj(D.gx)[key]) };
    else D.gxx = extras(D).map((x, i) => i === +key ? { n: x.n, s: merge_(x.s) } : x);
    if (!D.h6) D.h6 = true;
    putDay(s, D); changed(); renderGym(); return;
  }
  const del = e.target.closest('[data-gdel]');
  if (del) {
    const D = { ...(DB.days[s] || {}) }, i = +del.dataset.gdel, x = extras(D)[i];
    if (x && setsOf(x.s).length && !confirm('Remove ' + (x.n || 'this exercise') + ' and its sets?')) return;
    D.gxx = extras(D).filter((_, j) => j !== i); putDay(s, D); changed(); renderGym(); return;
  }
  if (e.target.closest('#gAdd')) {
    const D = { ...(DB.days[s] || {}) }; D.gxx = [...extras(D), { n: '', s: [] }]; putDay(s, D); changed(); renderGym();
    const ins = $('gExtra').querySelectorAll('.p-exn'); if (ins.length) ins[ins.length - 1].focus();
  }
});

/* ================= Gita: a verse for how you feel ================= */
const GITA = window.GITA || { verses: {}, feelings: [] };
const FEEL = Object.fromEntries(GITA.feelings.map(f => [f[0], f]));
const ALLV = Object.keys(GITA.verses), SPK = { K: 'Krishna', A: 'Arjuna', S: 'Sanjaya' };
let gitaPick = false;
function pickVerse(f, not) {
  const L = FEEL[f] ? FEEL[f][2] : ALLV;
  if (L.length < 2) return L[0];
  if (FEEL[f] && L.includes(not)) return L[(L.indexOf(not) + 1) % L.length]; // "Another verse" walks through the list
  let v; do v = L[Math.floor(Math.random() * L.length)]; while (v === not);
  return v;
}
const kept = () => (Array.isArray(S.gitaKept) ? S.gitaKept : []).filter(v => GITA.verses[v]);
function setGita(f, v) { const s = iso(cur); putDay(s, { ...(DB.days[s] || {}), gita: { f, v } }); changed(); gitaPick = false; renderGita(); }
function renderGita() {
  if (!$('gitaCard')) return;
  const g = obj((DB.days[iso(cur)] || {}).gita), V = GITA.verses[g.v], K = kept(), showChips = !V || gitaPick;
  $('gFeels').hidden = !showChips; $('gIntro').hidden = !!V && !gitaPick;
  $('gFeels').innerHTML = showChips ? [['any', 'Surprise me'], ...GITA.feelings].map(([id, l]) => `<button type="button" class="p-feel${id === 'any' ? ' any' : ''}${g.f === id && V ? ' on' : ''}" data-feel="${id}" aria-pressed="${g.f === id && !!V}">${esc(l)}</button>`).join('') : '';
  if (V) {
    const isK = K.includes(g.v), lab = FEEL[g.f] ? 'For \u201c' + FEEL[g.f][1].toLowerCase() + '\u201d' : g.f === 'kept' ? 'From your kept verses' : 'A verse for today';
    $('gVerse').innerHTML = `<figure class="p-verse"><p class="p-eyebrow">${esc(lab)}</p><blockquote>\u201c${esc(V[1])}\u201d</blockquote>` +
      `<figcaption>${esc(SPK[V[0]] || '')} \u00b7 Bhagavad Gita ${esc(g.v)}</figcaption></figure><p class="p-vtoday"><b>Today:</b> ${esc(V[2])}</p>` +
      `<div class="row p-grow"><button class="btn" type="button" data-gact="next">Another verse</button><button class="btn ghost${isK ? ' on' : ''}" type="button" data-gact="keep" aria-pressed="${isK}">${isK ? '\u2665 Kept' : '\u2661 Keep'}</button>${gitaPick ? '' : '<button class="p-gch" type="button" id="gChange">Change feeling</button>'}</div>`;
  } else $('gVerse').innerHTML = '';
  $('gKeptBox').hidden = !K.length;
  $('gKeptSum').textContent = 'Kept verses (' + K.length + ')';
  $('gKept').innerHTML = K.map(v => `<li><button type="button" class="p-kv" data-gshow="${esc(v)}"><b>${esc(v)}</b> ${esc(GITA.verses[v][1].slice(0, 90))}${GITA.verses[v][1].length > 90 ? '\u2026' : ''}</button><button type="button" class="p-kx" data-gdrop="${esc(v)}" aria-label="Remove verse ${esc(v)}">\u00d7</button></li>`).join('');
}
$('gitaCard').onclick = e => {
  const t = e.target, g = obj((DB.days[iso(cur)] || {}).gita);
  const f = t.closest('[data-feel]'); if (f) { const id = f.dataset.feel; setGita(id, pickVerse(id, g.v)); return; }
  if (t.closest('#gChange')) { gitaPick = true; renderGita(); return; }
  const a = t.closest('[data-gact]')?.dataset.gact;
  if (a === 'next') { setGita(g.f === 'kept' ? 'any' : g.f, pickVerse(g.f, g.v)); return; }
  if (a === 'keep' && g.v) { const K = kept(); S.gitaKept = K.includes(g.v) ? K.filter(v => v !== g.v) : [...K, g.v]; saveSet(); renderGita(); return; }
  const sh = t.closest('[data-gshow]'); if (sh) { setGita('kept', sh.dataset.gshow); $('gitaCard').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const dr = t.closest('[data-gdrop]'); if (dr) { S.gitaKept = kept().filter(v => v !== dr.dataset.gdrop); saveSet(); renderGita(); }
};

/* ================= coach ================= */
function renderCoach() {
  const s = iso(cur), D = DB.days[s] || {}, typ = dayType(cur), t = tasks(cur), L = [], A = [];
  const tops = [1, 2, 3].filter(i => D['t' + i]), open = tops.filter(i => !D['c' + i]);
  const en = +D.energy || 0, lost = +D.lost || 0, MS = P.coachMilestones || [];
  const msDone = m => !!(DB.track[m[2]] || {})[m[3]];
  if (today0() < START && s === iso(START)) L.push('Day 1 is coming. Keep it light: the setup task, then the baseline weigh-in.');
  if (typ === 'sun' || typ === 'home_sun') { L.push('Sunday: no lab, no email. Cook, then 20 minutes of weekly review.'); A.push(['Open the weekly review', 'week']); }
  else if (typ === 'lab' || typ.startsWith('home') || typ === 'sat_sprint') {
    if (!tops.length && t.dw) { L.push('No top 3 yet. The first one should be today\u2019s deep-work task.'); A.push(['Use today\u2019s focus', 'fill']); }
    else if (tops.length && !open.length) L.push('Top 3 done. Anything else today is a bonus.');
  }
  if (en && en <= 2) { L.push('Low-energy day. Protect two things, deep work and gym, and move the rest.'); if (open.filter(i => i > 1).length && s < LAST) A.push(['Move tasks 2–3 to tomorrow', 'lighten']); }
  else if (en >= 4 && open.length) L.push('Good energy: do \u201c' + D['t' + open[0]] + '\u201d first, while it lasts.');
  if (lost >= 60) L.push(lost + ' minutes lost today. Write what took it under Blocked, then set tomorrow\u2019s first task.');
  const overdue = MS.find(m => m[0] < s && diff(cur, parse(m[0])) <= 21 && !msDone(m));
  const next = MS.find(m => m[0] >= s && !msDone(m));
  if (overdue) { L.push('\u201c' + overdue[1] + '\u201d was due ' + fmtShort(parse(overdue[0])) + '. If it\u2019s done, tick it on Track; if not, take it to ' + (P.advisor || 'your advisor') + ' this week.'); A.push(['Open Track', 'track']); }
  else if (next && diff(parse(next[0]), cur) <= 28) { const n = diff(parse(next[0]), cur); L.push((n ? n + (n === 1 ? ' day' : ' days') + ' to ' : 'Today: ') + next[1] + '.'); }
  if (!L.length) L.push('Say what you did, or tap Just say it, and I\u2019ll fill in the page.');
  renderStrip();
  $('coach').innerHTML = `<div class="who"><svg width="44" height="44" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="17" fill="#1A1233"/><circle cx="12" cy="15" r="2.3" fill="#FFD0DF"/><circle cx="22" cy="15" r="2.3" fill="#FFD0DF"/><path d="M11 21q6 5 12 0" stroke="#FFD0DF" stroke-width="2" fill="none" stroke-linecap="round"/></svg><div><b>Coach</b>${L.slice(0, 3).map(x => `<p>${esc(x)}</p>`).join('')}</div></div>` +
    (A.length ? `<div class="row">${A.slice(0, 2).map(([l, a], i) => `<button class="btn${i ? ' ghost' : ''}" type="button" data-coach="${a}">${esc(l)}</button>`).join('')}</div>` : '');
}
$('coach').onclick = e => {
  const a = e.target.closest('[data-coach]')?.dataset.coach; if (!a) return;
  if (a === 'week') { curW = weekNo(cur); show('week'); return; }
  if (a === 'track') { show('track'); return; }
  const s = iso(cur);
  if (a === 'fill') { const t = tasks(cur); const p = blankPatch(); p.set.t1 = strip(t.dw).slice(0, 300); if (t.lab && t.lab !== 'Off' && !atHome(s)) p.set.t2 = strip(t.lab).slice(0, 300); sayMsg(applyPatch(p)); }
  if (a === 'lighten') { const D = DB.days[s] || {}; const p = blankPatch(); p.move = [2, 3].filter(i => D['t' + i] && !D['c' + i]).map(i => ({ slot: i, date: iso(add(cur, 1)) })); sayMsg(applyPatch(p)); }
};
function renderStrip() {
  const s = iso(cur), mon = add(cur, -dow(cur)); let ws = '';
  for (let i = 0; i < 7; i++) {
    const x = add(mon, i), k = iso(x), inY = k >= iso(START) && k <= LAST, sc = inY ? dayScore(k) : -1;
    ws += `<button type="button" data-day="${k}" aria-pressed="${k === s}" aria-label="${esc(fmtLong(x))}"${inY ? '' : ' disabled'}>${DOWN[i]}<b>${x.getDate()}</b><i class="${sc < 0 ? '' : sc >= .67 ? 'f' : 'p'}"></i></button>`;
  }
  $('wstrip').innerHTML = ws;
}
$('wstrip').onclick = e => { const k = e.target.closest('[data-day]')?.dataset.day; if (k) go(parse(k)); };

/* ================= say it: voice or typing → planner changes (runs on this device, no AI) ================= */
const NICE = { c1: 'task 1 done', c2: 'task 2 done', c3: 'task 3 done', t1: 'task 1', t2: 'task 2', t3: 'task 3', nb: 'notebook #', run: 'run', res: 'result', gnote: 'gym notes', first: 'first task tomorrow', lost: 'time lost', energy: 'energy', weight: 'weight', protein: 'protein', done: 'done today', blocked: 'blocked', notes: 'notes', ...Object.fromEntries(HAB.map((h, i) => ['h' + i, h.toLowerCase()])) };
const okDate = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && x >= iso(START) && x <= LAST && iso(parse(x)) === x;
const WDN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const NUMW = { one: 1, two: 2, three: 3, first: 1, second: 2, third: 3 };
const num = x => NUMW[x] || +x;
function whenTo(w) {
  w = String(w || '').toLowerCase();
  if (/tomorrow/.test(w)) return iso(add(cur, 1));
  if (/today|tonight/.test(w)) return iso(cur);
  if (/next week/.test(w)) return iso(add(cur, 7 - dow(cur)));
  const i = WDN.findIndex(x => w.startsWith(x.slice(0, 3)));
  if (i >= 0) { const n = (i - cur.getDay() + 7) % 7 || 7; return iso(add(cur, n)); }
  return null;
}
const blankPatch = () => ({ set: {}, append: {}, move: [], add: [], gx: [], gita: '' });
const LIFT = /\b(bench|incline|squat|split squat|row|ohp|overhead|shoulder press|press|deadlift|rdl|romanian|leg press|leg curl|curls?|pull[- ]?ups?|pulldown|lat|hip thrust|lunge|lateral|raise|fly|dip|triceps?|biceps?|calf)\b/;
const words = s => new Set(String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 4));
const DAYW = '(today|tonight|tomorrow|next week|mon\\w*|tue\\w*|wed\\w*|thu\\w*|fri\\w*|sat\\w*|sun\\w*)';
const TN = '(?:#|number\\s+)?([123]|one|two|three)';
// "feeling anxious", "I'm so overwhelmed": pick a Gita verse for that feeling
const FEELW = [[/anxious|nervous|worried|stressed|tense|panick?(?:y|ing)/, 'anxious'], [/overwhelmed|swamped|drowning|burn(?:ed|t) out|burnout/, 'overwhelmed'], [/scared|afraid|frightened|terrified|fearful/, 'fail'],
  [/sad|upset|heartbroken|depressed|miserable|crying/, 'sad'], [/angry|annoyed|frustrated|irritated|furious|pissed/, 'angry'], [/hurt|offended|insulted|betrayed|disrespected/, 'hurt'],
  [/lost|confused|unsure|directionless/, 'lost'], [/unmotivated|demotivated|lazy|tired|sluggish|drained/, 'unmotivated'], [/insecure|not good enough|like a failure|useless|stupid|dumb|like an? (?:imposter|impostor|fraud)/, 'doubt'],
  [/jealous|envious|behind (?:everyone|others)/, 'compare'], [/distracted|unfocused|scattered|restless/, 'focus'], [/tempted/, 'tempted'], [/lonely|isolated|homesick/, 'lonely'],
  [/guilty|ashamed/, 'guilty'], [/hopeless|defeated|like giving up|like quitting/, 'hopeless'], [/proud/, 'proud'], [/grateful|thankful|blessed/, 'grateful'], [/calm|peaceful|at peace/, 'steady']];
const FEELSOFT = [[/down|low|blue/, 'sad'], [/alone/, 'lonely'], [/mad/, 'angry']]; // only after "feel", so "I'm low on solvent" is left alone
const FEELPRE = '\\s+(?:(?:so|really|very|super|quite|pretty|extremely|too|kinda|a bit|a little|kind of|sort of|rather|totally)\\s+)*';
function feelingIn(t) {
  if (/\benergy\b/.test(t)) return '';
  for (const [cue, L] of [['\\b(?:feel|feels|feeling|felt)', [...FEELW, ...FEELSOFT]], ["\\b(?:i\\s*'?m|i am|im)", FEELW]]) {
    const m = t.match(new RegExp(cue + FEELPRE + '(.*)$')); if (!m) continue;
    const f = L.find(([re]) => new RegExp('^(?:' + re.source + ')\\b').test(m[1])); if (f) return f[1];
  }
  return '';
}
function localParse(text) {
  const p = blankPatch(), D = DB.days[iso(cur)] || {}, done = [], blocked = [], notes = []; let lastLift = '';
  const nbRe = P.nbPrefix ? new RegExp(P.nbPrefix.replace(/-+$/, '').split('-').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[-\\s]?') + '[-\\s]?(\\d+)', 'i') : null;
  const neg = (t, at) => /(?:didn'?t|did not|no|not|skipped|skip|missed|never|without|forgot)\s+(?:\S+\s+){0,2}$/.test(t.slice(Math.max(0, at - 26), at));
  const HABR = [[/slept\s+(?:about\s+|around\s+)?(\d+(?:\.\d+)?)/, 0], [/protein (?:target|goal)|hit (?:my )?protein/, 1], [/\bwater\b|\bdrank\b/, 2], [/deep[ -]?work/, 3], [/phone (?:away|in (?:my |the )?bag)/, 4], [/notebook (?:entry|done|written|updated)/, 5], [/\bgym\b|work(?:ed)? ?out|\blifted\b|\btrained\b|\bwalk(?:ed)?\b/, 6], [/\bbed by\b|\bin bed (?:by|at|before)\b/, 7]];
  const SELF = /\b(?:walked|lifted|trained|worked out|drank|phone (?:away|in)|bed by|in bed|notebook (?:entry|done|written|updated)|protein (?:target|goal)|hit (?:my )?protein)\b/;
  const CUE = /\b(?:done|did|finished|completed|complete|hit|yes|went|got|kept|ok|okay|checked|ticked)\b|✓/;
  const clauses = String(text).split(/\s*(?:[;\n]|,(?!\d)|\.(?=\s|$))\s*/).map(c => c.trim()).filter(Boolean);
  for (const raw of clauses) {
    const t = raw.toLowerCase(); let m, hit = false, plan = false;
    if ((m = t.match(new RegExp('^(?:please\\s+)?(?:move|push|shift|postpone)\\s+(?:task\\s+)?' + TN + '\\s+to\\s+' + DAYW)))) { const d = whenTo(m[2]); if (d && okDate(d)) { p.move.push({ slot: num(m[1]), date: d }); plan = true; } }
    if (!plan && (m = raw.match(new RegExp('^(?:please\\s+)?(?:add|remind me to|to ?do:?)\\s+(?:a\\s+)?(?:task\\s+(?:to\\s+)?)?(.+?)(?:\\s+(?:to|for|on)\\s+' + DAYW + ')?$', 'i')))) { const d = m[2] ? whenTo(m[2]) : iso(cur); if (d && okDate(d) && m[1].trim()) { p.add.push({ text: m[1].trim().slice(0, 160), date: d }); plan = true; } }
    if (!plan && (m = raw.match(new RegExp('^(?:set\\s+)?(?:top[- ]?3\\s+)?task\\s+' + TN + '\\s*(?:is|=|:|to)\\s+(.+)$', 'i'))) && !/^(?:done|finished|complete)\b/i.test(m[2])) { p.set['t' + num(m[1].toLowerCase())] = m[2].trim().slice(0, 300); plan = true; }
    if (!plan && (m = raw.match(/^(?:first (?:task )?(?:for )?tomorrow|tomorrow'?s? first(?: task)?)\s*(?:is|:|=|-)?\s*(.+)$/i))) { p.set.first = m[1].trim().slice(0, 300); plan = true; }
    if (!plan) for (const i of [1, 2, 3]) {
      const w = '(?:#|number\\s+)?(?:' + i + '|' + ['one', 'two', 'three'][i - 1] + ')\\b';
      if (new RegExp('(?:did|done|finished|completed|ticked)\\s+(?:with\\s+)?(?:task\\s+' + w + '|#' + i + '\\b)').test(t) || new RegExp('task\\s+' + w + '\\s+(?:is\\s+)?(?:done|finished|complete)').test(t)) { p.set['c' + i] = true; plan = true; }
    }
    if ((m = t.match(/(?:weigh(?:t|ed|ing|s)?|bw|scale)\D{0,14}(\d{2,3}(?:\.\d+)?)\s*(kg|kilos?|lbs?|pounds)?/))) { let v = parseFloat(m[1]); if (/^(?:lb|pound)/.test(m[2] || '')) v /= 2.20462; if (v > 30 && v < 250) { p.set.weight = String(Math.round(v * 10) / 10); hit = true; } }
    if ((m = t.match(/(\d{2,3})\s*g(?:rams?)?\s*(?:of\s+)?protein/) || t.match(/protein\D{0,12}(\d{2,3})\b/))) { p.set.protein = m[1]; hit = true; }
    if ((m = t.match(/(?:lost|wasted)\s+(?:about\s+|around\s+|like\s+)?(\d+(?:\.\d+)?)\s*(h|hours?|hrs?|m|min|mins|minutes)?/))) { const add_ = Math.round(parseFloat(m[1]) * (/^h/.test(m[2] || '') ? 60 : 1)); p.set.lost = String((parseFloat(p.set.lost ?? D.lost) || 0) + add_); hit = true; }
    if ((m = t.match(/energy\D{0,10}\b([1-5])\b/))) { p.set.energy = m[1]; hit = true; }
    else if ((m = t.match(/energy (?:is |was |feels? )?(very low|low|ok|okay|fine|good|high|great)/))) { p.set.energy = String({ 'very low': 1, low: 2, ok: 3, okay: 3, fine: 3, good: 4, high: 4, great: 5 }[m[1]]); hit = true; }
    if (nbRe && (m = raw.match(nbRe))) { p.set.nb = P.nbPrefix + m[1]; hit = true; }
    else if ((m = t.match(/notebook\s*(?:#|number|no\.?|page)?\s*(\d+)\b/))) { p.set.nb = (P.nbPrefix || '') + m[1]; hit = true; }
    if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)\s*(?:of\s+)?(yield|fe|faradaic efficiency|ee|conversion|mass balance|selectivity)/) || t.match(/(yield|fe|ee|conversion|mass balance|selectivity)\s+(?:of|was|is|=)?\s*(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)/))) { p.set.res = /^\d/.test(m[1]) ? m[1] + ' % ' + m[2] : m[2] + ' % ' + m[1]; hit = true; }
    { // gym sets: "bench 60 kg x 8", then "62.5 x 6" for the same lift
      const lm = t.match(LIFT); if (lm) lastLift = lm[1];
      const sets = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(kg|kilos?|lbs?|pounds)?\s*(?:x|×|for|times|by)\s*(\d{1,2})\b(?!\s*(?:min|%|h\b))/g)].filter(x => x[2] || lastLift);
      for (const x of sets) { let w = parseFloat(x[1]); if (/^(?:lb|pound)/.test(x[2] || '')) w = Math.round(w / 2.20462 * 2) / 2; p.gx.push({ lift: lastLift || '', w: String(w), r: x[3] }); }
      if (sets.length) { p.set.h6 = true; hit = true; }
    }
    for (const [re, i] of HABR) {
      const mm = t.match(re); if (!mm) continue;
      const at = mm.index;
      if (i === 0) { p.set.h0 = parseFloat(mm[1]) >= 7.5; hit = true; continue; }
      if (neg(t, at)) { p.set['h' + i] = false; hit = true; continue; }
      if (SELF.test(t) || CUE.test(t) || t.split(/\s+/).length <= 3 || (i === 6 && /\bwent\b|\bgo(?:ne)?\b/.test(t))) { p.set['h' + i] = true; hit = true; }
    }
    // finishing something that matches a top-3 task ticks it
    if (/^(?:i\s+)?(?:did|done|finished|completed|wrote|sent|submitted)\b/.test(t)) {
      const ws = words(t);
      for (const i of [1, 2, 3]) { const tw = words(p.set['t' + i] ?? D['t' + i]); if (!tw.size) continue; const ov = [...tw].filter(w => ws.has(w)).length; if (ov >= 2 || (ov >= 1 && tw.size <= 2)) { p.set['c' + i] = true; plan = true; } }
    }
    const feel = feelingIn(t); if (feel) { p.gita = feel; if (!hit && !plan) continue; }
    if (plan && !hit) continue;
    if (/\b(?:blocked|stuck|couldn'?t|could not|can'?t|failed|fails|failing|broke|broken|down|waiting (?:on|for)|no (?:time|access)|problem|issue|contaminated|leak(?:ed|ing)?)\b/.test(t)) blocked.push(raw);
    else if (/^(?:i\s+)?(?:did|finished|completed|wrote|ran|made|sent|submitted|set up|started|analy[sz]ed|took|measured|ordered|read|met|cleaned|purified|isolated|characteri[sz]ed|prepared|synthesi[sz]ed|ran|recorded|collected|drafted|fixed|updated|presented|talked|emailed)\b/.test(t)) done.push(raw);
    else if (!hit) notes.push(raw);
  }
  if (done.length) p.append.done = done.join('; ');
  if (blocked.length) p.append.blocked = blocked.join('; ');
  if (notes.length) p.append.notes = notes.join('. ');
  return p;
}
let undoSnap = null, undoT = null;
const sayMsg = t => { $('sayMsg').textContent = t; };
function placeTask(k, txt) {
  const X = { ...(DB.days[k] || {}) }, i = [1, 2, 3].find(j => !X['t' + j]);
  if (i) { X['t' + i] = txt; X['c' + i] = false; } else X.notes = (X.notes ? X.notes.replace(/\s*$/, '') + '\n' : '') + 'To do: ' + txt;
  putDay(k, X);
}
function applyPatch(p) {
  const s = iso(cur), keys = [...new Set([s, ...p.move.map(m => m.date), ...p.add.map(a => a.date)])];
  undoSnap = keys.map(k => [k, DB.days[k] ? JSON.stringify(DB.days[k]) : null]);
  const D = { ...(DB.days[s] || {}) };
  Object.assign(D, p.set);
  for (const [k, v] of Object.entries(p.append)) D[k] = D[k] ? String(D[k]).replace(/\s*$/, '') + '\n' + v : v;
  putDay(s, D);
  let moved = 0, added = 0;
  for (const m of p.move) { if (m.date === s) continue; const txt = DB.days[s]['t' + m.slot]; if (!txt) continue; placeTask(m.date, txt); putDay(s, { ...DB.days[s], ['t' + m.slot]: '', ['c' + m.slot]: false }); moved++; }
  for (const a of p.add) { placeTask(a.date, a.text); added++; }
  const logged = p.gx.length ? logSets(s, p.gx) : 0;
  if (p.gita && FEEL[p.gita]) { const old = obj(DB.days[s].gita); putDay(s, { ...DB.days[s], gita: { f: p.gita, v: pickVerse(p.gita, old.f === p.gita ? old.v : '') } }); }
  changed();
  const ch = [...new Set([...Object.keys(p.set), ...Object.keys(p.append)])].map(k => NICE[k] || k);
  const bits = []; if (ch.length) bits.push('Updated ' + ch.join(', ')); if (moved) bits.push('moved ' + moved + ' task' + (moved > 1 ? 's' : '')); if (added) bits.push('added ' + added + ' task' + (added > 1 ? 's' : '')); if (logged) bits.push('logged ' + logged + ' set' + (logged > 1 ? 's' : '') + ' in Gym'); if (p.gita && FEEL[p.gita]) bits.push('a Gita verse for \u201c' + FEEL[p.gita][1].toLowerCase() + '\u201d is below');
  fillDay(); renderCoach(); renderRing(); renderGita();
  $('undo').hidden = false; clearTimeout(undoT); undoT = setTimeout(() => { $('undo').hidden = true; }, 15000);
  const msg = bits.join(' · ') || 'Nothing changed';
  return msg[0].toUpperCase() + msg.slice(1) + '.';
}
$('undo').onclick = () => {
  if (!undoSnap) return;
  for (const [k, v] of undoSnap) putDay(k, v ? JSON.parse(v) : {});
  changed(); undoSnap = null; $('undo').hidden = true; sayMsg('Undone.'); fillDay(); renderCoach(); renderRing(); renderGita();
};
function handleSay(text) {
  text = String(text || '').trim(); if (!text || !P) return;
  const p = localParse(text);
  if (!Object.keys(p.set).length && !Object.keys(p.append).length && !p.move.length && !p.add.length && !p.gx.length && !p.gita) { sayMsg('I couldn\u2019t find anything to update in that. Try "gym done, weight 71.2, lost 30 min".'); return; }
  $('sayIn').value = '';
  sayMsg(applyPatch(p));
}
$('sayForm').onsubmit = e => { e.preventDefault(); handleSay($('sayIn').value); };
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, heard = '';
function micUI() { $('mic').classList.toggle('on', listening); $('micLab').textContent = listening ? 'Tap to finish' : 'Just say it'; }
if (!SR) $('mic').hidden = true;
else $('mic').onclick = () => {
  if (listening) { try { rec.stop(); } catch (e) {} return; }
  rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false; heard = '';
  rec.onstart = () => { listening = true; micUI(); sayMsg('Listening\u2026'); };
  rec.onresult = ev => { let f = '', i = ''; for (const r of ev.results) { if (r.isFinal) f += r[0].transcript; else i += r[0].transcript; } heard = (f + ' ' + i).trim(); $('sayIn').value = heard; };
  rec.onerror = ev => { sayMsg(ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'Microphone blocked. Allow it in your browser settings, or use your keyboard\u2019s mic.' : ev.error === 'no-speech' ? 'I didn\u2019t hear anything. Try again, or type it.' : 'Voice stopped. You can type instead.'); };
  rec.onend = () => { listening = false; micUI(); if (heard) { S.voice = (+S.voice || 0) + 1; saveSet(); handleSay(heard); heard = ''; } };
  try { rec.start(); } catch (e) { sayMsg('Voice didn\u2019t start. You can type instead.'); }
};
function sayHint() {
  const nb = (P.nbPrefix || 'NB-') + '21';
  $('sayHint').textContent = (SR ? 'Tap Just say it, or type. ' : 'Type, or use your keyboard\u2019s mic. ') + `Try: "deep work done, bench 60 kg x 8, 62.5 x 6, weight 71.2, lost 30 min on my phone, ${nb} gave 82 % yield, move task 3 to tomorrow". Say "feeling anxious" for a Gita verse.`;
}

/* ================= setup ================= */
function renderCommit() {
  const c = S.commit || [];
  $('cms').innerHTML = c.length ? c.map((x, i) => `<div class="p-cm"><select data-ci="${i}" data-f="dow" aria-label="Day">${DOWN.slice(0, 5).map((n, j) => `<option value="${j}"${+x.dow === j ? ' selected' : ''}>${n}</option>`).join('')}</select><input type="time" data-ci="${i}" data-f="start" aria-label="Start" value="${esc(x.start || '')}"><input type="time" data-ci="${i}" data-f="end" aria-label="End" value="${esc(x.end || '')}"><input class="lbl" data-ci="${i}" data-f="label" aria-label="What" placeholder="Teaching" value="${esc(x.label || '')}"><button class="btn x" type="button" data-del="${i}" aria-label="Remove">×</button></div>`).join('') : '<p class="muted">None yet. Example: Tue 1:00–3:00 PM Teaching.</p>';
}
function fillSet() {
  SETF.forEach(k => put($(k), S[k])); put($('bw'), S.weight); put($('gymAt'), S.gym);
  $('eventLab').textContent = P.eventLabel || 'Big event date';
  if (!document.activeElement?.dataset?.ci) renderCommit();
  renderTargets(); renderSyncUI();
  $('planInfo').textContent = `${P.title || 'Your plan'} · ${WMAX} weeks · loaded ${new Date(DB.plan.u).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}. Load a new file only if I send you an updated plan; your entries stay.`;
}
$('addc').onclick = () => { S.commit = [...(S.commit || []), { dow: 1, start: '13:00', end: '15:00', label: 'Teaching' }]; renderCommit(); saveSet(); };
$('cms').onclick = e => { const i = e.target.dataset?.del; if (i == null) return; S.commit = S.commit.filter((_, j) => j !== +i); renderCommit(); saveSet(); };
$('backup').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(DB)], { type: 'application/json' }));
  a.download = 'phd-planner-backup-' + iso(new Date()) + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
async function importFile(file, out) {
  const say = (t, ok) => { out.textContent = t; out.className = 'p-msg' + (ok ? ' ok' : ''); };
  if (!file) return;
  let x; try { x = JSON.parse(await file.text()); } catch (e) { say('That file isn\u2019t a plan file. Pick the .json file from our chat.'); return; }
  if (x && x.plan && x.plan.data && validPlan(x.plan.data)) { DB = merge(DB, norm(x)).out; say('Backup restored.', true); }
  else if (validPlan(x)) { DB.plan = { u: now(), data: x }; say('Plan loaded.' + (cfg.token ? ' Saving it to your gist…' : ''), true); }
  else { say('That file isn\u2019t a plan file. Pick the .json file from our chat.'); return; }
  persist(); queueSync(200); boot();
}
$('wFile').onchange = e => importFile(e.target.files[0], $('wMsg'));
$('sFile').onchange = e => importFile(e.target.files[0], $('sMsg'));

/* ================= GitHub gist sync (same sign-in as Murmur) ================= */
let syncing = false, again = false, syncT = null, lastSync = 0, syncErr = '', syncTx = 'This device only';
const gh = (path, opt = {}) => fetch(API + path, Object.assign({}, opt, {
  headers: Object.assign({ Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json' }, opt.body ? { 'Content-Type': 'application/json' } : {}),
  cache: 'no-store'
})).then(async r => { if (!r.ok) { const e = new Error(r.status === 401 ? 'GitHub rejected the key' : 'GitHub error ' + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json(); });
function merge(a, b) {
  if (!b) return { out: a, up: true, down: false };
  const out = { v: 1, plan: a.plan, set: a.set, days: {}, weeks: {}, track: {} };
  let up = false, down = false;
  const pick = (x, y) => { const ux = x ? x.u || 0 : -1, uy = y ? y.u || 0 : -1; if (uy > ux) { down = true; return y; } if (ux > uy) up = true; return x; };
  out.plan = pick(a.plan, b.plan); out.set = pick(a.set, b.set);
  for (const c of ['days', 'weeks', 'track']) for (const k of new Set([...Object.keys(a[c]), ...Object.keys(b[c])])) out[c][k] = pick(a[c][k], b[c][k]);
  return { out, up, down };
}
async function readRemote() {
  const g = await gh('/gists/' + cfg.gistId);
  const f = g.files && g.files[FILE]; if (!f) return null;
  let txt = f.content; if (f.truncated) txt = await fetch(f.raw_url, { cache: 'no-store' }).then(r => r.text());
  try { return norm(JSON.parse(txt)); } catch (e) { return null; }
}
async function sync() {
  if (!cfg.token || !cfg.gistId) return;
  if (syncing) { again = true; return; }
  syncing = true; setSync('Syncing…', '');
  try {
    const remote = await readRemote();
    const m = merge(DB, remote);
    if (m.up) await gh('/gists/' + cfg.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: JSON.stringify(m.out) } } }) });
    const fin = merge(DB, m.out); DB = fin.out; persist();     // keeps anything typed while the request was out
    if (fin.up) again = true;
    lastSync = now(); syncErr = ''; setSync('Synced', 'on');
    if (fin.down) fromRemote();
    else if (!P && view === 'welcome') $('wMsg').textContent = 'Connected. Now tap Load my plan file and pick my-plan-2027.json.';
  } catch (e) {
    syncErr = navigator.onLine === false ? 'Offline. It will sync when you\u2019re back online.' : e.status === 401 ? 'GitHub rejected the key. Connect again with a new key.' : e.status === 404 ? 'Your gist wasn\u2019t found, or the key lacks the \u201cgist\u201d permission.' : (e.message || 'Sync failed');
    setSync(navigator.onLine === false ? 'Offline' : 'Sync problem', 'err');
  } finally {
    syncing = false;
    if (view === 'setup' || view === 'welcome') renderSyncUI();
    if (again) { again = false; queueSync(300); }
  }
}
function fromRemote() {
  if (!P || (DB.plan && (DB.plan.u || 0) !== planU)) { boot(); return; }
  loadSet(); render();
}
function queueSync(ms = 1500) { if (!cfg.token) return; clearTimeout(syncT); syncT = setTimeout(sync, ms); }
function setSync(t, cls) { syncTx = t; $('syncTx').textContent = t; $('syncChip').className = 'syncchip ' + (cls || ''); if (P) $('dsub').textContent = greet() + ' · ' + t; }
async function findGist() {
  let murmur = null;
  for (let page = 1; page <= 5; page++) {
    const list = await gh('/gists?per_page=100&page=' + page);
    const hit = list.find(g => g.files && g.files[FILE]); if (hit) return hit.id;
    if (!murmur) murmur = list.find(g => g.files && g.files['murmur-planner.json']);
    if (list.length < 100) break;
  }
  if (murmur) return murmur.id;   // keep everything in one secret gist, next to Murmur's file
  const g = await gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'PhD planner data (private, do not delete)', public: false, files: { [FILE]: { content: JSON.stringify(DB) } } }) });
  return g.id;
}
async function connect(token, from) {
  cfg = { token: String(token || '').trim(), from: from || 'key' }; syncErr = ''; setSync('Connecting…', ''); renderSyncUI();
  try {
    const me = await gh('/user'); cfg.login = me.login;
    cfg.gistId = await findGist();
    saveCfg(); await sync();
  } catch (e) {
    syncErr = e.status === 401 ? 'That key didn\u2019t work. Check you copied all of it.' : e.status === 403 || e.status === 404 ? 'The key needs the \u201cgist\u201d permission.' : 'Couldn\u2019t reach GitHub. Check your connection.';
    cfg = from === 'murmur' ? { off: false } : {}; saveCfg(); setSync('This device only', '');
  }
  renderSyncUI();
}
function disconnect() { cfg = { off: true }; saveCfg(); clearTimeout(syncT); setSync('This device only', ''); syncErr = ''; renderSyncUI(); }
const murmurCfg = () => obj(readLS('murmur.sync.v1'));
function renderSyncUI() {
  const mc = murmurCfg(), when = lastSync ? new Date(lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  let h = '<div class="p-gh">';
  if (cfg.token) {
    h += `<p>${cfg.login ? `Connected to GitHub as <b>${esc(cfg.login)}</b>` : 'Connecting to GitHub…'}${cfg.from === 'murmur' ? ', using Murmur\u2019s sign-in on this device' : ''}. Your plan and entries are saved in your secret gist${cfg.gistId ? ` (<a class="link" href="https://gist.github.com/${esc(cfg.gistId)}" target="_blank" rel="noopener">open it</a>)` : ''} in the file ${FILE}.</p>`;
    h += `<p class="muted">${esc(syncTx)}${when ? ' · last synced ' + when : ''}</p>`;
    if (syncErr) h += `<p class="p-msg">${esc(syncErr)}</p>`;
    h += '<div class="row"><button class="btn hot" type="button" data-sync="now">Sync now</button><button class="btn ghost" type="button" data-sync="off">Disconnect this device</button></div>';
  } else {
    h += '<p>Connect GitHub to keep your plan and entries on every device. Until then they stay on this device only.</p>';
    if (mc.token) h += `<p>Murmur on this device is signed in to GitHub${mc.login ? ' as <b>' + esc(mc.login) + '</b>' : ''}.</p><div class="row"><button class="btn hot" type="button" data-sync="murmur">Use my Murmur sign-in</button></div><p class="muted" style="margin-top:14px">Or use a separate key:</p>`;
    else h += '<p class="muted">Tip: if Murmur on this device is connected to GitHub, this page uses the same sign-in by itself. Or connect here:</p>';
    h += `<ol class="p-steps"><li><a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=PhD%20planner" target="_blank" rel="noopener">Open GitHub's key page</a> (sign in if asked). The \u201cgist\u201d box is already ticked.</li><li>Scroll down, tap <b>Generate token</b> and copy it.</li><li>Paste it here and tap Connect.</li></ol>
      <form class="row" data-form="key" autocomplete="off"><label class="sr" for="ghTok">GitHub key</label><input id="ghTok" type="password" placeholder="ghp_…" style="flex:1 1 220px"><button class="btn hot" type="submit">Connect</button></form>`;
    if (syncErr) h += `<p class="p-msg">${esc(syncErr)}</p>`;
  }
  h += '</div>';
  for (const id of ['syncBody', 'wGh']) $(id).innerHTML = h;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sync]'); if (!b) return;
  const a = b.dataset.sync;
  if (a === 'now') sync();
  if (a === 'off') disconnect();
  if (a === 'murmur') { const mc = murmurCfg(); if (mc.token) connect(mc.token, 'murmur'); }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form=key]'); if (!f) return;
  e.preventDefault(); const v = f.querySelector('input').value.trim(); if (v) connect(v, 'key');
});
window.addEventListener('focus', () => queueSync(200));
document.addEventListener('visibilitychange', () => { if (document.hidden) { persist(); if (cfg.token) sync(); } else queueSync(200); });
window.addEventListener('pagehide', persist);
window.addEventListener('online', () => queueSync(200));
setInterval(() => { if (!document.hidden) queueSync(0); }, 90000);
window.addEventListener('storage', e => {
  if (e.key === LSK && e.newValue) { const m = merge(DB, norm(readLS(LSK))); DB = m.out; if (m.down) fromRemote(); }
});

/* ================= navigation ================= */
const VIEWS = ['today', 'week', 'gym', 'plan', 'track', 'progress', 'setup'];
function render() {
  if (!P) return;
  if (view === 'today') renderDay(); if (view === 'week') renderWeek(); if (view === 'gym') renderGym(); if (view === 'plan') renderPlan();
  if (view === 'progress') renderProgress(); if (view === 'track') fillTrack(); if (view === 'setup') fillSet();
}
function show(v) {
  if (!P) v = 'welcome';
  view = v;
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.v === v ? 'page' : 'false'));
  document.querySelectorAll('.view').forEach(s => { s.hidden = s.id !== 'v-' + v; });
  document.querySelector('.side').hidden = !P;
  if (v === 'welcome') renderSyncUI(); else render();
  if (P && location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
  window.scrollTo(0, 0);
}
document.querySelector('.side').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) show(v); });
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v) && v !== view) show(v); });
const go = d => { cur = clamp(d); curW = weekNo(cur); renderDay(); };
$('prev').onclick = () => go(add(cur, -1)); $('next').onclick = () => go(add(cur, 1));
$('tod').onclick = () => go(today0());
$('pick').onchange = e => { if (e.target.value) go(parse(e.target.value)); };
$('toWeek').onclick = () => { curW = weekNo(cur); show('week'); };
$('toGym').onclick = () => show('gym');
const gGo = d => { cur = clamp(d); curW = weekNo(cur); renderGym(); };
$('gprev').onclick = () => gGo(add(cur, -1)); $('gnext').onclick = () => gGo(add(cur, 1)); $('gtod').onclick = () => gGo(today0());
$('wprev').onclick = () => { curW = Math.max(0, curW - 1); renderWeek(); };
$('wnext').onclick = () => { curW = Math.min(WMAX, curW + 1); renderWeek(); };
$('wthis').onclick = () => { curW = weekNo(clamp(today0())); renderWeek(); };
$('wdays').onclick = e => { const s = e.target.dataset?.go; if (s) { cur = parse(s); show('today'); } };
$('plist').onclick = e => { const w = e.target.dataset?.week; if (w != null) { curW = +w; show('week'); } };
addEventListener('keydown', e => { if (view !== 'today' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return; if (e.key === 'ArrowLeft' && !$('prev').disabled) $('prev').click(); if (e.key === 'ArrowRight' && !$('next').disabled) $('next').click(); });
const sb = $('schedBox'), stog = () => { $('schedTog').textContent = sb.open ? 'Hide' : 'Show the whole day'; };
sb.addEventListener('toggle', stog);
if (matchMedia('(max-width: 820px)').matches) sb.open = false;
stog();

/* ================= start ================= */
function boot() {
  if (loadPlan()) {
    loadSet(); buildTrack(); sayHint();
    if (!cur || cur < START || cur > END) { cur = clamp(today0()); curW = weekNo(cur); }
    const v0 = location.hash.slice(1);
    show(VIEWS.includes(v0) ? v0 : VIEWS.includes(view) ? view : 'today');
  } else {
    show('welcome');
    if (cfg.token) $('wMsg').textContent = 'Looking for your plan in your gist\u2026';
  }
}
boot();
// connect with Murmur's GitHub sign-in by itself, unless this device was disconnected here on purpose
if (!cfg.token && !cfg.off) { const mc = murmurCfg(); if (mc.token) connect(mc.token, 'murmur'); }
else if (cfg.token && !cfg.gistId) connect(cfg.token, cfg.from);
else if (cfg.token) sync();
else setSync(P ? 'Saved on this device' : 'This device only', '');
})();
