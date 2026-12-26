import { $, avg, plural, cap, clamp, deg, DOW, esc, has, MON, MON_GEN, MON_SHORT, NB, num, pad2, r1, scaleStops, skyText, tFill, tNum, tColor, windText, ago } from './util.js';
import * as data from './data.js';
import { capsules, small, spark } from './charts.js';
import { calm, EASE, enter, flip, leave, patch, swap, watch } from './motion.js';
import { archiveView } from './archive.js';
import { climateView, historyView } from './climate.js';

export let S = null; let seq = 0, lastTab = 'month';
const opt = { norm: true, rec: true, rain: true };
const root = () => $('#station');
export const curKey = () => S && S.key;

const fresh = (ix, key) => ix.months.find((q) => q.key === key) || [...ix.months].reverse().find((q) => q.daysCount >= 3) || ix.months[ix.months.length - 1];
export const ahead = (id, key) => data.base(id).then(({ index }) => data.month(id, fresh(index, key).key));
export async function openStation(s, key, tab) {
  const me = ++seq, box = root();
  if (S && S.s === s) { if (tab && tab !== S.tab) show(tab); if (key && key !== S.key) return setMonth(key); return; }
  S = null; box.innerHTML = `<div class="wrap st-head" id="stHead">${head(s)}</div><div id="stBody"></div>`; heat(s); const slow = setTimeout(() => { if (me === seq) $('#stBody').innerHTML = '<div class="wrap"><p class="wait">Загружаю наблюдения…</p></div>'; }, 260);
  try {
    const { climate, index } = await data.base(s.id); if (me !== seq) return;
    const m = fresh(index, key);
    S = { s, cl: climate, ix: index, key: m.key, period: localStorage.getItem('kg-norm') || '1991-2020', cm: m.month, sort: ['day', 1], day: null, tab: SEC.some((q) => q[0] === tab) ? tab : lastTab, dist: null, young: data.isYoung(s.id, climate) };
    await readMonth(); clearTimeout(slow); if (me !== seq) return; swap($('#stBody'), layout); url(); updateHead();
    data.dist(s.id).then((d) => { if (me === seq && d && S) { S.dist = d; pickDay(S.day); } });
    live(me);
  } catch (e) { clearTimeout(slow); if (me === seq) { console.error(e); $('#stBody').innerHTML = '<div class="wrap"><p class="wait">Данные станции не загрузились. Проверьте интернет и откройте страницу ещё раз.</p></div>'; } }
}
export function closeStation() { seq++; S = null; lastTab = 'month'; root().innerHTML = ''; }
async function live(me, force) {
  const last = S.ix.months[S.ix.months.length - 1].key; if (S.key !== last && !force) return false;
  const ok = await data.freshMonth(S.s.id, S.key, force).catch(() => false); if (!ok || me !== seq || !S) return ok;
  await readMonth(); if (me !== seq) return ok; again(); updateHead(); return ok;
}
export async function refreshStation(force) { return S ? live(seq, force) : false; }
async function readMonth() { S.doc = await data.month(S.s.id, S.key); S.days = data.enrich(S.s.id, S.cl, S.ix, S.doc, S.key, S.period); hours(); }
// Ход температуры внутри метеосуток (с 18 UTC накануне), догружается следом за месяцем
async function hours() {
  const me = S, key = S.key; let doc; try { doc = await data.archive(S.s.id, key); } catch (e) { return; } if (S !== me || S.key !== key) return; const m = new Map(), t0 = Date.parse(`${key}-01T00:00:00Z`) - 6 * 36e5;
  for (const o of doc.rows) { const h = Math.round((Date.parse(o[0]) - t0) / 36e5), d = Math.floor(h / 24) + 1, i = h - (d - 1) * 24; if (d < 1 || i > 21 || !has(o[6])) continue; if (!m.has(d)) m.set(d, Array(22).fill(null)); m.get(d)[i] = o[6]; } S.hours = m; curve();
}
function curve() { if (S && S.hours) for (const b of document.querySelectorAll('.dc')) { const tz = S.s.tz || 6, h = (i) => `${pad2((18 + tz + i) % 24)}:00`; spark(b, S.hours.get(+b.dataset.day) || [], { height: 112, labels: [[0, h(0)], [21, h(21)]], title: 'Ход температуры за сутки' }); } }
async function setMonth(key) {
  const me = seq, old = S.key; S.key = key;
  try { await readMonth(); } catch (e) { S.key = old; toast('Этот месяц не загрузился. Проверьте интернет и нажмите ещё раз.'); return; }
  if (me !== seq) return; S.day = null; S.cm = +key.slice(5); S.termDay = null; again(); url(); live(me);
}
function url() { history.replaceState(null, '', `#/station/${S.s.id}/${S.key}${S.tab === 'month' ? '' : `/${S.tab}`}`); }
export const toast = (t) => { const b = $('#toast'); b.textContent = t; b.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => b.classList.remove('on'), 3200); };

function head(s) {
  const l = s.last || {}, aws = s.type === 'aws', f = [['Ветер', windText(l.wdir, l.wspd)], ['Давление', has(l.Po) ? `${num(l.Po)}${NB}гПа` : null], ['Влажность', has(l.rh) ? `${num(l.rh, 0)}%` : null], ['Небо', aws ? null : skyText(l.cloud, l.phen)], ['Снег', has(l.S) ? `${l.S}${NB}см` : null], ['Сегодня', aws && has(l.todayMin) ? `${deg(l.todayMin)} … ${deg(l.todayMax)}` : null]].filter((x) => x[1]);
  const who = aws ? 'Автоматическая станция Кыргызгидромета' : `Станция ВМО ${s.id}`, more = [aws && s.full && s.full !== s.name ? s.full : null, s.founded ? `работает с ${s.founded} года` : null, s.since ? `ряд температур с ${s.since} года` : null].filter(Boolean).map(cap).join('. ');
  const d = data.change24(s), g = l.local ? /^(\d+)\.(\d+)\.(\d+)/.exec(l.local) : null; if (has(d)) f.push(['За сутки', deg(d, true)]);
  if (S && S.s === s && !S.young && g) { const md = `${g[2]}-${g[1]}`, D = data.norms(S.cl, S.period).daily, td = (data.loaded(s.id, `${g[3]}-${g[2]}`) || { days: [] }).days.find((x) => x.day === +g[1]), r = data.record(S.cl, S.ix, md, +g[3], td, s.doubt), dm = `${+g[1]} ${MON_GEN[g[2] - 1]}`; if (has(D.tMin[md]) && has(D.tMax[md])) f.push([`Норма ${dm}`, `${deg(D.tMin[md])} … ${deg(D.tMax[md])}`]); if (r.solid && has(r.min)) f.push(['Рекорд холода даты', `${deg(r.min)}, ${r.minYear}`]); if (r.solid && has(r.max)) f.push(['Рекорд тепла даты', `${deg(r.max, true)}, ${r.maxYear}`]); }
  return `<div class="st-n"><h1>${esc(s.name)}</h1><p>${who}, ${s.region}, ${s.elevApprox ? 'около ' : ''}${s.elev}${NB}м над морем, ${num(s.lat, 2)}°${NB}с.${NB}ш., ${num(s.lon, 2)}°${NB}в.${NB}д.${more ? ` ${more}.` : ''}</p></div>
  <figure class="spark" id="spark" data-own></figure><div class="st-now" id="stNow" data-roll>${nowHtml(s)}</div>
  <dl class="facts" data-roll style="--fn:${f.length}">${f.map(([k, v]) => `<div data-k="${k}"${/^(Норма|Рекорд)/.test(k) ? ' class="xt"' : ''}><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
function heat(s) {
  const b = $('#spark'); if (!b) return; if (s.silent) { b.innerHTML = ''; return; } const N = data.net.slots, tz = (s.tz || 6) * 36e5, at = (i) => { const d = new Date(Date.parse(N[i]) + tz); return `${d.getUTCDate()} ${MON_SHORT[d.getUTCMonth()]}, ${pad2(d.getUTCHours())}:00`; };
  spark(b, [...s.t, s.now], { height: 128, labels: [[0, at(0)], [N.length, 'сейчас']], title: 'Температура за последние двое суток' });
}
function nowHtml(s) { const l = s.last || {}, p = l.local ? `${+l.local.slice(0, 2)} ${MON_GEN[l.local.slice(3, 5) - 1]} в ${l.local.slice(11, 16)}` : ''; return `<strong style="--c:${tColor(s.silent ? null : s.now)}">${s.silent ? '—' : deg(s.now)}</strong><p>${s.silent ? `Молчит, последняя сводка ${p}` : `${p}, ${ago(data.obsTime(s))}`}</p>`; }
export function updateHead() { if (!S) return; const h = $('#stHead'); if (h) { patch(h, head(S.s)); heat(S.s); } }

const SEC = [['month', 'Месяц'], ['terms', 'Сроки'], ['climate', 'Климат'], ['history', 'Летопись']];
const VIEW = { month: () => monthView(), terms: () => archiveView(S), climate: () => climateView(S, setPeriod), history: () => historyView(S) };
const drawn = new Set();
// Перерисовать открытую вкладку, остальные обновятся, когда их откроют
function again() { if (!S || !$('#s-month')) return; drawn.clear(); drawn.add(S.tab); VIEW[S.tab](); }
export function redraw(id) { if (!S) return; if (S.tab === id) VIEW[id](); else drawn.delete(id); }
function layout() {
  $('#stBody').innerHTML = `<nav class="sec" aria-label="Разделы станции"><div class="wrap" role="tablist" data-th="station">${SEC.map(([k, n]) => `<button type="button" role="tab" id="t-${k}" aria-controls="s-${k}" data-go="${k}">${n}</button>`).join('')}<a class="sec-cmp" href="#/compare/${S.s.id}">Сравнить</a></div></nav>
  ${SEC.map(([k]) => `<section class="wrap pane" role="tabpanel" aria-labelledby="t-${k}" id="s-${k}" hidden></section>`).join('')}`;
  const nav = root().querySelector('.sec'); nav.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) show(b.dataset.go); });
  nav.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const i = (SEC.findIndex((q) => q[0] === S.tab) + d + SEC.length) % SEC.length; show(SEC[i][0]); $(`#t-${SEC[i][0]}`).focus({ preventScroll: true }); });
  drawn.clear(); const first = S.tab; S.tab = ''; show(first);
}
export function show(tab, jump) {
  if (!S || !VIEW[tab]) return; const i = (k) => SEC.findIndex((q) => q[0] === k), was = S.tab, p = $(`#s-${tab}`); S.tab = lastTab = tab;
  const o = was && was !== tab ? $(`#s-${was}`) : null, top = o ? o.offsetTop : 0, sy = scrollY, dir = i(tab) > i(was) ? 1 : -1;
  SEC.forEach(([k]) => { const q = $(`#s-${k}`), b = $(`#t-${k}`); q.getAnimations().forEach((a) => a.cancel()); q.classList.remove('is-out'); q.style.top = ''; q.hidden = k !== tab; b.setAttribute('aria-selected', k === tab); b.tabIndex = k === tab ? 0 : -1; });
  if (!drawn.has(tab)) { drawn.add(tab); p.replaceChildren(); VIEW[tab](); } url();
  const y = $('#stHead').getBoundingClientRect().bottom + scrollY - 40; if (was && (jump || scrollY > y)) scrollTo({ top: y, behavior: 'instant' });
  if (o && !calm()) { o.hidden = false; o.classList.add('is-out'); o.style.top = `${top + scrollY - sy}px`; leave(o, dir, () => { if (S && S.tab === was) return; o.hidden = true; o.classList.remove('is-out'); o.style.top = ''; }); enter(p, dir); }
}
function setPeriod(p) { S.period = p; localStorage.setItem('kg-norm', p); S.days = data.enrich(S.s.id, S.cl, S.ix, S.doc, S.key, p); again(); }
export const periodSeg = () => (S.s.type === 'aws' ? '' : `<div class="seg" role="group" data-th="norm" aria-label="Период нормы">${['1961-1990', '1991-2020'].filter((k) => S.cl.normals[k]).map((k) => `<button type="button" data-n="${k}" aria-pressed="${k === S.period}">${k.replace('-', '–')}${data.normSource(S.cl, k).est ? '*' : ''}</button>`).join('')}</div>`);
export const bindPeriod = (box) => box.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { if (b.dataset.n !== S.period) setPeriod(b.dataset.n); }; });
export function monthPicker(extra = '') {
  const all = S.ix.months, last = all.slice(-6), old = all.slice(0, -6), Y = +all[all.length - 1].key.slice(0, 4), name = (q) => cap(MON[q.month - 1]) + (q.year !== Y ? ` ${q.year}` : '');
  const i = all.findIndex((q) => q.key === S.key), st = (q, d, t) => `<button type="button" ${q ? `data-m="${q.key}"` : 'disabled'} aria-label="${t}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="${d}"/></svg></button>`, op = (a) => [...a].reverse().map((q) => `<option value="${q.key}" ${q.key === S.key ? 'selected' : ''}>${cap(MON[q.month - 1])} ${q.year}</option>`).join('');
  return `<div class="bar"><div class="mstep">${st(all[i - 1], 'M12.5 4.5 7 10l5.5 5.5', 'Предыдущий месяц')}<select data-old aria-label="Месяц">${op(all)}</select>${st(all[i + 1], 'M7.5 4.5 13 10l-5.5 5.5', 'Следующий месяц')}</div><div class="seg picks" data-th="months" role="group" aria-label="Месяц">${last.map((q) => `<button type="button" data-m="${q.key}" aria-pressed="${q.key === S.key}">${name(q)}</button>`).join('')}</div>${old.length ? `<label class="sel picks${old.some((q) => q.key === S.key) ? ' is-on' : ''}"><span class="vh">Более ранние месяцы</span><select data-old><option value="">Раньше</option>${op(old)}</select></label>` : ''}${extra}</div>`;
}
export function bindMonths(box) { box.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { if (b.dataset.m !== S.key) setMonth(b.dataset.m); }; }); box.querySelectorAll('[data-old]').forEach((o) => { o.onchange = () => o.value && setMonth(o.value); }); const on = box.querySelector('.picks [aria-pressed=true]'), p = on && on.parentNode; if (p && on.offsetLeft + on.offsetWidth > p.scrollLeft + p.clientWidth) p.scrollLeft = on.offsetLeft - p.clientWidth + on.offsetWidth + 40; }

function rankText(est, y, m, done) {
  const a = data.series(S.cl, S.ix, m).filter((q) => q[0] !== y); if (a.length < 15 || !has(est)) return ''; const c = a.filter((q) => q[1] < est).length + 1, w = a.filter((q) => q[1] > est).length + 1, cold = c <= w, r = cold ? c : w, M = MON[m - 1], from = a[0][0], word = cold ? 'холодный' : 'тёплый';
  if (r > Math.max(5, a.length * .12)) return `С ${from} года ${M} бывал ${cold ? 'холоднее' : 'теплее'} ${r - 1} ${plural(r - 1, 'раз', 'раза', 'раз')} из ${a.length}.`;
  const t = r === 1 ? `самый ${word} ${M}` : `${r}-й самый ${word} ${M}`; return done ? `Это ${t} с ${from} года.` : `Если так закончится, это будет ${t} с ${from} года.`;
}
function monthView() {
  const box = $('#s-month'), { s, doc, cl } = S, sm = doc.summary, [y, m] = S.key.split('-').map(Number), n = data.norms(cl, S.period).monthly, young = S.young, M = cap(MON[m - 1]);
  const an = young ? null : sm.complete ? (has(n.tMean[m - 1]) ? r1(sm.tMean - n.tMean[m - 1]) : null) : r1(avg(S.days.map((d) => d.an).filter(has))), p = young ? null : n.precip[m - 1], pc = has(p) && p > 0 && has(sm.precip) ? Math.round(sm.precip / p * 100) : null; S.an = an;
  const title = !has(an) ? `${M} ${y}` : Math.abs(an) < .3 ? `${M} ${sm.complete ? 'уложился в норму' : 'идёт по норме'}` : `${M} ${sm.complete ? 'был' : 'идёт'} ${an > 0 ? 'теплее' : 'холоднее'} нормы на ${deg(Math.abs(an))}`;
  const est = sm.complete ? sm.tMean : has(an) && has(n.tMean[m - 1]) ? n.tMean[m - 1] + an : null, brk = S.days.filter((d) => d.rec.minNew || d.rec.maxNew).length;
  const lead = young ? `Станция на сайте недавно: накоплено ${cl.accumulatedDays} сут. Нормы появятся, когда наберётся ряд.` : [rankText(est, y, m, sm.complete), brk ? `Суточных рекордов за месяц: ${brk}. На графике новый рекорд отмечен чертой на конце столбика.` : ''].filter(Boolean).join(' ');
  const g = MON_GEN[m - 1], dry = data.isDry(s.id, S.key), bad = S.days.filter((d) => d.doubt), ext = (k, w, f) => { const a = S.days.filter((d) => has(d[k]) && d.doubt !== w).sort((x, y) => (x[k] - y[k]) * f || x.day - y.day)[0]; return a ? { value: a[k], day: a.day } : null; }, hi = ext('tMax', 'max', -1), lo = ext('tMin', 'min', 1), fig = [['Средняя', deg(sm.tMean, true), has(an) ? `${deg(an, true)} к норме ${sm.complete ? 'месяца' : 'этих дней'}` : `за ${sm.daysCount} сут.`], ['Осадки', dry ? '—' : has(sm.precip) ? `${num(sm.precip)}${NB}мм` : '—', dry ? 'станция их не передаёт' : pc !== null ? `${pc}% месячной нормы ${p}${NB}мм` : ''], ['Максимум', hi ? deg(hi.value, true) : '—', hi ? `${hi.day} ${g}` : ''], ['Минимум', lo ? deg(lo.value, true) : '—', lo ? `${lo.day} ${g}` : '']];
  patch(box, `${monthPicker()}<h2 class="mh">${title}</h2><p class="lead-p ml">${lead}</p>
  <dl class="figs" data-roll style="--n:4">${fig.map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}</dd><p>${c}</p></div>`).join('')}</dl>${bad.length ? `<p class="note doubt">${bad.map((d) => `${d.day} ${g} в сводке ${d.doubt === 'min' ? 'минимум' : 'максимум'} ${deg(d.doubt === 'min' ? d.tMin : d.tMax, true)}`).join(', ')}. Соседние сроки этому противоречат, похоже на ошибку передачи, поэтому в крайние значения месяца это не входит. В таблице отмечено знаком вопроса.</p>` : ''}
  <div class="tools"><div class="checks">${[['norm', 'Нормы'], ['rec', 'Рекорды дня'], ['rain', 'Осадки']].filter(([k]) => (k === 'rain' ? !dry : !young)).map(([k, t]) => `<label class="lg"><input type="checkbox" class="vh" data-k="${k}" ${opt[k] ? 'checked' : ''}><i class="sw-${k}"></i><span>${t}</span></label>`).join('')}</div>${periodSeg()}</div>${!young && data.normSource(cl, S.period).est ? `<p class="note star">* ${data.normSource(cl, S.period).text}</p>` : ''}
  <div class="mgrid"><div><figure class="chart" id="mc" data-own></figure><div class="day" id="dayCard" aria-live="polite" data-own></div><div id="mt" data-own></div></div><aside class="dayside" id="daySide" data-own></aside></div>`);
  bindMonths(box); bindPeriod(box); box.querySelectorAll('input[data-k]').forEach((b) => { b.onchange = () => { opt[b.dataset.k] = b.checked; b.toggleAttribute('checked', b.checked); chart(); }; });
  chart(); table(); if (!S.day) { const l = [...S.days].reverse().find((d) => has(d.tMean)); S.day = l ? l.day : 1; } pickDay(S.day);
}
let mark = null;
function chart() {
  const [y, m] = S.key.split('-').map(Number);
  mark = capsules($('#mc'), S.days.map((d) => ({ label: d.day, tick: d.day === 1 || d.day % 5 === 0, lo: d.doubt === 'min' ? Math.min(d.tMean, d.tMax) : d.tMin, mid: d.tMean, hi: d.doubt === 'max' ? Math.max(d.tMean, d.tMin) : d.tMax, nLo: d.nMin, nMid: d.nMean, nHi: d.nMax, recLo: d.rec.solid ? d.rec.min : null, recHi: d.rec.solid ? d.rec.max : null, newLo: d.rec.minNew, newHi: d.rec.maxNew, rain: d.precip })), { ...opt, rain: opt.rain && !data.isDry(S.s.id, S.key), title: `Суточный размах температуры и осадки, ${MON[m - 1]} ${y}`, pick: (i) => pickDay(i + 1) });
  if (mark && S.day) mark(S.day - 1);
}
const pctile = (d) => { const q = S.dist && S.dist.q[d.md]; if (!q || !has(d.tMean) || d.partial) return null; const v = d.tMean * 10; if (v <= q[0]) return 0; if (v >= q[20]) return 100; let i = 0; while (i < 19 && q[i + 1] <= v) i++; return (i + (v - q[i]) / (q[i + 1] - q[i] || 1)) * 5; };
function dayInfo(d, id) {
  const [y, m] = S.key.split('-').map(Number), r = d.rec, few = r.n ? `${r.n} ${plural(r.n, 'год', 'года', 'лет')}` : 'прошлые годы', it = (a, b, c = '') => `<div><dt>${a}</dt><dd>${b}</dd>${c ? `<p>${c}</p>` : ''}</div>`, k = pctile(d);
  const odd = k === null ? '' : `<p class="odd">${k <= 50 ? `Холоднее, чем в ${Math.min(99, Math.round(100 - k))}% таких дней` : `Теплее, чем в ${Math.min(99, Math.round(k))}% таких дней`} за ${S.dist.years} лет с ${S.dist.from} года</p>`;
  return `<h3>${d.day} ${MON_GEN[m - 1]}, ${DOW[new Date(y, m - 1, d.day).getDay()]}${d.partial ? ' <small>сутки ещё идут</small>' : ''}</h3><figure class="dc" id="${id}" data-day="${d.day}" data-own></figure><dl data-roll>${it('Минимум', deg(d.tMin, true), has(d.nMin) ? `норма ${deg(d.nMin, true)}` : '')}${it('Средняя', deg(d.tMean, true), has(d.an) ? `${deg(d.an, true)} к норме` : has(d.nMean) ? `норма ${deg(d.nMean, true)}` : '')}${it('Максимум', deg(d.tMax, true), has(d.nMax) ? `норма ${deg(d.nMax, true)}` : '')}${data.isDry(S.s.id, S.key) ? (d.snow ? it('Снег', `${d.snow}${NB}см`) : '') : it('Осадки', has(d.precip) ? (d.precip > 0 ? `${num(d.precip)}${NB}мм` : 'не было') : '—', d.snow ? `снег ${d.snow}${NB}см` : '')}${has(r.min) ? it(r.solid ? 'Рекорд холода' : `Минимум за ${few}`, deg(r.min, true), r.minNew ? `новый, прежний ${deg(r.minPrev, true)} в ${r.minPrevYear}` : `${r.minYear} год`) : ''}${has(r.max) ? it(r.solid ? 'Рекорд тепла' : `Максимум за ${few}`, deg(r.max, true), r.maxNew ? `новый, прежний ${deg(r.maxPrev, true)} в ${r.maxPrevYear}` : `${r.maxYear} год`) : ''}</dl>${odd}${S.s.type === 'wmo' && d.obs && d.obs < 8 ? `<p class="odd">Учтено сроков: ${d.obs} из 8</p>` : ''}${d.obs ? `<button type="button" class="link" data-terms="${d.day}">Все сроки этого дня</button>` : ''}`;
}
function bindTerms(b) { const t = b.querySelector('[data-terms]'); if (t) t.onclick = (e) => { e.stopPropagation(); S.termDay = +t.dataset.terms; drawn.delete('terms'); show('terms', true); }; }
let picked = 0;
export function pickDay(day) {
  if (!S || !day) return; S.day = day; const d = S.days[day - 1], fast = performance.now() - picked < 260; picked = performance.now(); for (const id of ['#dayCard', '#daySide']) { const b = $(id); if (b) { patch(b, dayInfo(d, `dc-${id.slice(1)}`), fast); bindTerms(b); } } curve();
  if (mark) mark(day - 1); document.querySelectorAll('.mt tr.on').forEach((r) => r.classList.remove('on')); const r = $(`.mt tr[data-d="${day}"]`); if (r) r.classList.add('on');
}

// ---- таблица месяца: размах каждого дня полоской на общей шкале, всё видно без прокрутки вбок ----
const COL = [['day', 'День', 'День'], ['tMin', 'Минимум', 'Мин'], ['bar', '', ''], ['tMax', 'Максимум', 'Макс'], ['tMean', 'Средняя', 'Сред'], ['an', 'К норме', 'Откл'], ['precip', 'Осадки, мм', 'Осад'], ['snow', 'Снег, см', 'Снег']];
const T = (v) => deg(v).replace('°', ''), sgn = (v) => deg(v, true).replace('°', '');
function table() {
  const [y, m] = S.key.split('-').map(Number), all = S.days.filter((d) => d.obs > 0 || d.day <= S.doc.summary.daysExpected), snow = all.some((d) => d.snow), dry = data.isDry(S.s.id, S.key), cols = COL.filter(([k]) => (k !== 'an' || !S.young) && (k !== 'precip' || !dry) && (k !== 'snow' || snow)), [sk, dir] = S.sort, mx = Math.max(5, ...all.map((d) => d.precip || 0)), ma = Math.max(3, ...all.map((d) => Math.abs(d.an || 0)));
  const v = all.flatMap((d) => [d.doubt === 'min' ? null : d.tMin, d.doubt === 'max' ? null : d.tMax]).filter(has), Q = '<sup class="q" title="Похоже на ошибку в сводке">?</sup>', mean = (t) => `<td class="m" data-k="tMean"><span style="${tFill(t)}">${T(t)}</span></td>`, lo = Math.min(...v) - .5, hi = Math.max(...v) + .5, X = (t) => clamp((t - lo) / (hi - lo) * 100, 0, 100), aws = S.s.type === 'aws', zero = lo < 0 && hi > 0 ? `<i class="z" style="left:${X(0).toFixed(1)}%"></i>` : '';
  const rows = sk === 'day' ? (dir > 0 ? all : [...all].reverse()) : [...all].sort((a, b) => (has(a[sk]) ? 0 : 1) - (has(b[sk]) ? 0 : 1) || (a[sk] - b[sk]) * dir || a.day - b.day);
  const bar = (a, b, c, nl, nh) => { let g = zero; if (has(nl) && has(nh)) g = `<i class="nb" style="left:${X(nl).toFixed(1)}%;width:${(X(nh) - X(nl)).toFixed(1)}%"></i>` + g; if (has(a) && has(b)) { const w = b - a || 1, st = scaleStops(a, b), gr = st.length > 1 ? `linear-gradient(90deg,${st.map(([t, q]) => `${q} ${((t - a) / w * 100).toFixed(1)}%`).join(',')})` : tColor(a); g += `<i class="cp" style="left:${X(a).toFixed(1)}%;width:${(X(b) - X(a)).toFixed(1)}%;background:${gr}"></i>${has(c) ? `<i class="md" style="left:${X(c).toFixed(1)}%"></i>` : ''}`; } return `<td class="b" data-k="bar"><div>${g}</div></td>`; };
  const an = (q) => (has(q) ? `<span class="${Math.abs(q) < .3 ? '' : q < 0 ? 'cold' : 'warm'}"><i style="--w:${(Math.min(Math.abs(q) / ma, 1) * 100).toFixed(0)}%"></i>${sgn(q)}</span>` : '—');
  const cell = { tMin: (d) => `<td data-k="tMin">${tNum(d.tMin, T(d.tMin))}${d.doubt === 'min' ? Q : ''}${d.rec.minNew ? '<sup title="Рекорд холода">▼</sup>' : ''}</td>`, bar: (d) => bar(d.doubt === 'min' ? Math.min(d.tMean, d.tMax) : d.tMin, d.doubt === 'max' ? Math.max(d.tMean, d.tMin) : d.tMax, d.tMean, d.nMin, d.nMax), tMax: (d) => `<td data-k="tMax">${tNum(d.tMax, T(d.tMax))}${d.doubt === 'max' ? Q : ''}${d.rec.maxNew ? '<sup title="Рекорд тепла">▲</sup>' : ''}</td>`, tMean: (d) => mean(d.tMean), an: (d) => `<td class="a" data-k="an">${an(d.an)}</td>`, precip: (d) => `<td class="p" data-k="precip"><span class="${d.precip > 0 ? 'wet' : ''}" style="--k:${Math.round((d.precip || 0) / mx * 100)}%">${has(d.precip) ? (d.precip > 0 ? num(d.precip) : '0') : '—'}</span></td>`, snow: (d) => `<td class="s" data-k="snow">${d.snow || ''}</td>` };
  const row = (d) => `<tr data-k="d${d.day}" data-d="${d.day}"${[0, 6].includes(new Date(y, m - 1, d.day).getDay()) ? ' class="we"' : ''}><th scope="row"><button type="button">${d.day}<span>${DOW[new Date(y, m - 1, d.day).getDay()]}</span>${d.partial ? '<i title="Сутки ещё идут"></i>' : !aws && d.obs && d.obs < 6 ? `<em title="Неполный набор сроков">${d.obs}/8</em>` : ''}</button></th>${cols.slice(1).map(([k]) => cell[k](d)).join('')}</tr>`;
  const A = (a, k) => r1(avg(a.filter((d) => !d.doubt || d.doubt !== { tMin: 'min', tMax: 'max' }[k]).map((d) => d[k]).filter(has))), sum = (name, a, cls, o = {}) => { const q = { tMin: A(a, 'tMin'), tMax: A(a, 'tMax'), tMean: o.tMean ?? A(a, 'tMean'), an: o.an !== undefined ? o.an : A(a, 'an') }, f = { tMin: () => `<td data-k="tMin">${tNum(q.tMin, T(q.tMin))}</td>`, bar: () => bar(q.tMin, q.tMax, q.tMean), tMax: () => `<td data-k="tMax">${tNum(q.tMax, T(q.tMax))}</td>`, tMean: () => mean(q.tMean), an: () => `<td class="a" data-k="an">${an(q.an)}</td>`, precip: () => `<td data-k="precip">${num(o.precip ?? r1(a.reduce((x, d) => x + (d.precip || 0), 0)))}</td>`, snow: () => `<td data-k="snow">${Math.max(0, ...a.map((d) => d.snow || 0)) || ''}</td>` }; return `<tr${cls ? ` class="${cls}" data-k="${cls}${name.split('–')[0]}"` : ''}><th scope="row">${name}</th>${cols.slice(1).map(([k]) => f[k]()).join('')}</tr>`; };
  const L = S.doc.summary.daysInMonth, dec = [[1, 10], [11, 20], [21, L]], dn = ['1–10', '11–20', `21–${L}`]; let body = '';
  rows.forEach((d, i) => { body += row(d); if (sk === 'day' && dir > 0) dec.forEach(([a, b], j) => { if (d.day === b || (i === rows.length - 1 && d.day >= a && d.day < b)) body += sum(dn[j], all.filter((x) => x.day >= a && x.day <= b), 'dec'); }); });
  const box = $('#mt'), sm = S.doc.summary, first = !box.firstChild; flip(box, 'tbody tr', () => patch(box, `<p class="cap-t">${S.young ? '' : 'Светлая лента за полосками показывает норму. '}Нажмите на заголовок, чтобы отсортировать, или на день, чтобы раскрыть его.</p><table class="mt${cols.length > 7 ? ' c8' : ''}"><thead><tr>${cols.map(([k, a, b]) => k === 'bar' ? `<th scope="col" class="c-bar"><div aria-hidden="true">${zero ? `<span style="left:${X(0).toFixed(1)}%">0°</span>` : ''}</div><span class="vh">Размах</span></th>` : `<th scope="col" class="c-${k}" aria-sort="${sk === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-s="${k}"><span class="w">${a}</span><span class="n">${b}</span></button></th>`).join('')}</tr></thead><tbody>${body}</tbody><tfoot>${sum('Месяц', all, '', { tMean: sm.tMean, an: S.an, precip: sm.precip })}</tfoot></table>`)); if (first) watch(box.querySelector('tbody'));
  box.querySelector('thead').onclick = ((e) => { const b = e.target.closest('[data-s]'); if (!b) return; const k = b.dataset.s; S.sort = S.sort[0] === k ? [k, -S.sort[1]] : [k, k === 'precip' || k === 'snow' || k === 'tMax' ? -1 : 1]; table(); pickDay(S.day); });
  box.querySelector('tbody').onclick = (e) => {
    const r = e.target.closest('tr[data-d]'); if (!r) return; const o = box.querySelector('.more:not(.bye)'), same = o && o.previousElementSibling === r; if (o) fold(o, false); pickDay(+r.dataset.d); if (same || innerWidth > 980) return;
    const x = document.createElement('tr'); x.className = 'more'; x.innerHTML = `<td colspan="${cols.length}"><div class="xp"><div class="day-in">${dayInfo(S.days[r.dataset.d - 1], 'dc-in')}</div></div></td>`; r.after(x); bindTerms(x); curve(); fold(x, true);
  };
}
// Раскрытый день разворачивается под своей строкой и сворачивается обратно
function fold(tr, open) {
  const x = tr.querySelector('.xp'), h = x.offsetHeight; if (calm()) { if (!open) tr.remove(); return; } if (!open) tr.classList.add('bye');
  const a = x.animate(open ? [{ height: 0, opacity: 0 }, { height: `${h}px`, opacity: 1 }] : [{ height: `${h}px`, opacity: 1 }, { height: 0, opacity: 0 }], { duration: open ? 380 : 260, easing: EASE, fill: open ? 'none' : 'forwards' }); if (!open) a.onfinish = () => tr.remove();
}
let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw && S && !root().hidden) { rw = innerWidth; again(); heat(S.s); } }, { passive: true });
export { small, pad2, clamp, MON_SHORT };
