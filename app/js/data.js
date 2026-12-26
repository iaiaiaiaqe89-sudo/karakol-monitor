import { avg, has, pad2, r1 } from './util.js';

const HOME = new URL('../../data/', import.meta.url).href;
const RAW = 'https://raw.githubusercontent.com/iaiaiaiaqe89-sudo/karakol-monitor/main/data/';
const TTL = 5 * 6e4;
export const bus = new EventTarget();
const say = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

function workerUrl() {
  const p = new URLSearchParams(location.search).get('worker');
  if (p && /^https:\/\/[a-z0-9.-]+/i.test(p)) { const u = p.replace(/\/+$/, ''); localStorage.setItem('kg-worker', u); return u; }
  return (localStorage.getItem('kg-worker') || 'https://monitor-kg.iaiaiaiaqe89.workers.dev').replace(/\/+$/, '');
}
const WORKER = workerUrl();
async function json(url, opt) { const r = await fetch(url, opt); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
const memo = new Map();
// Файл из data/: сначала рядом с сайтом, при сбое напрямую из репозитория
export function file(path) {
  if (!memo.has(path)) memo.set(path, json(HOME + path, { cache: 'no-cache' }).catch((e) => (/^404/.test(e.message) ? Promise.reject(e) : json(RAW + path))).catch((e) => { memo.delete(path); throw e; }));
  return memo.get(path);
}
const live = (path, force) => json(`${WORKER}/${path}${force ? `${path.includes('?') ? '&' : '?'}force=1&_=${Date.now()}` : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) }).then((r) => (r.ok ? r : null)).catch(() => null);

export let net = null;
const byId = new Map(), aws = new Map(), stamp = new Map();
export const station = (id) => byId.get(id);
export const isAws = (id) => id.startsWith('aws-');
export async function loadNetwork() {
  net = await file('network.json'); net.stations.forEach((s) => byId.set(s.id, s)); settle(); return net;
}
function settle() {
  const last = Date.parse(net.slots[net.slots.length - 1]);
  for (const s of net.stations) { s.now = s.last && has(s.last.T) ? s.last.T : null; const u = s.last && Date.parse(s.last.utc.replace(' UTC', 'Z').replace(' ', 'T')); s.silent = !u || last - u > 3 * 864e5; }
}
export const obsTime = (s) => (s.last ? Date.parse(s.last.utc.replace(' UTC', 'Z').replace(' ', 'T')) : 0);

let busy = null, lastAll = 0;
// Свежие сводки всей сети из воркера
export function refresh(force = false) {
  if (busy) return busy; if (!force && Date.now() - lastAll < TTL) return Promise.resolve(0);
  busy = Promise.all([live('live-all?batch=1', force), live('live-all?batch=2', force), live('aws', force)]).then(([a, b, c]) => {
    let n = 0; const put = (id, o) => { const s = byId.get(id); if (!s || !o || !has(o.T) || (s.last && o.utc < s.last.utc)) return; s.last = { ...(s.last || {}), ...o }; n++; };
    for (const r of [a, b]) if (r && r.stations) for (const [id, o] of Object.entries(r.stations)) put(id, o);
    if (c && c.stations) for (const o of c.stations) {
      aws.set(o.id, o); const s = byId.get(o.id), l = (s && s.last) || {}; const day = (l.local || '').slice(0, 10) === o.local.slice(0, 10);
      // У АМС поле utc в файлах сайта хранит время UTC, а воркер отдаёт местное (+6)
      put(o.id, { utc: awsUtc(o).replace('T', ' ').replace('Z', ' UTC'), local: o.local, T: o.T, wdir: o.wdir, wspd: o.wspd, rh: o.rh, precip: o.precip, todayMin: day && has(l.todayMin) ? Math.min(l.todayMin, o.T) : o.T, todayMax: day && has(l.todayMax) ? Math.max(l.todayMax, o.T) : o.T });
    }
    if (n) { lastAll = Date.now(); settle(); say('net'); } return n;
  }).finally(() => { busy = null; });
  return busy;
}
const awsUtc = (o) => new Date(Date.parse(o.iso.replace(' ', 'T') + 'Z') - 6 * 36e5).toISOString().slice(0, 16) + 'Z';

// Перемена за сутки: последнее показание против срока, ближайшего к тому же часу вчера
export function change24(s) {
  if (!s || s.silent || !has(s.now)) return null; const T = net.slots.map((x) => Date.parse(x)), t = obsTime(s) - 864e5, i = T.reduce((b, x, j) => (Math.abs(x - t) < Math.abs(T[b] - t) ? j : b), 0);
  return has(s.t[i]) && Math.abs(T[i] - t) < 2 * 36e5 ? r1(s.now - s.t[i]) : null;
}
export async function base(id) { const [climate, index] = await Promise.all([file(`stations/${id}/climate.json`), file(`stations/${id}/index.json`)]); return { climate, index }; }
// Откуда взята норма: из подписи в climate.json; звёздочка значит расчёт, а не наблюдения
export function normSource(cl, period) { const l = ((cl.normals || {})[period] || {}).label || '', est = l.includes('*'), t = (/\((.*)\)/.exec(l) || [])[1] || ''; return { est, text: est ? `Норма ${period.replace('-', '–')} расчётная: ${t.replace(/^расчёт /, '')}.` : /ВМО/.test(t) ? `Норма ${period.replace('-', '–')} официальная, ВМО.` : t ? `Норма ${period.replace('-', '–')} посчитана по наблюдениям самой станции.` : '' }; }
export const dist = async (id) => ((station(id) || {}).dist ? file(`stations/${id}/dist.json`).catch(() => null) : null);
const docs = new Map();
export async function month(id, key) { const k = `${id}/${key}`; if (!docs.has(k)) docs.set(k, await file(`stations/${id}/months/${key}.json`)); return docs.get(k); }
export async function archive(id, key) { const k = `a:${id}/${key}`; if (!docs.has(k)) { docs.set(k, await file(`stations/${id}/archive/${key}.json`)); if (isAws(id)) mergeAws(id, key); } return docs.get(k); }

// Живой месяц открытой станции. Возвращает true, если данные обновились
export async function freshMonth(id, key, force = false) {
  const k = `${id}/${key}`; if (!force && Date.now() - (stamp.get(k) || 0) < TTL) return false;
  if (isAws(id)) { if (!aws.has(id)) await refresh(); stamp.set(k, Date.now()); return mergeAws(id, key); }
  const [y, m] = key.split('-').map(Number), r = await live(`live?station=${id}&month=${m}&year=${y}`, force);
  if (!r || !r.daily || !r.daily.days.length) return false;
  const old = docs.get(k); if (old && r.daily.summary.daysCount < old.summary.daysCount) return false;
  stamp.set(k, Date.now()); docs.set(k, r.daily); if (r.archive && r.archive.rows.length) docs.set(`a:${k}`, r.archive);
  const s = byId.get(id), o = r.daily.latestObs; if (s && o && has(o.T) && (!s.last || o.utc >= s.last.utc)) { s.last = { ...s.last, ...o }; settle(); say('net'); }
  return true;
}
const dew = (t, rh) => { if (!has(t) || !has(rh) || rh <= 0 || rh > 100) return null; const g = Math.log(rh / 100) + 17.625 * t / (243.04 + t); return r1(243.04 * g / (17.625 - g)); };
// Свежее показание АМС дописывается в загруженные месяц и архив, пока его не собрал сборщик
function mergeAws(id, key) {
  const o = aws.get(id); if (!o || o.iso.slice(0, 7) !== key || !has(o.T)) return false; const utc = awsUtc(o), k = `${id}/${key}`; let hit = false;
  const a = docs.get(`a:${k}`); if (a && !a.rows.some((r) => r[0] === utc)) { a.rows.push([utc, o.wdir || '', o.wspd, o.vis ?? '', '', '', o.T, dew(o.T, o.rh), o.rh, null, null, null, o.precip, null]); a.rows.sort((x, y) => (x[0] < y[0] ? -1 : 1)); hit = true; }
  const d = docs.get(k); if (d && d.liveUtc !== utc && !(d.latestObs && Date.parse(d.latestObs.utc.replace(' UTC', 'Z').replace(' ', 'T')) >= Date.parse(utc))) {
    d.liveUtc = utc; const day = +o.iso.slice(8, 10); for (let i = d.days.length + 1; i <= day; i++) d.days.push({ day: i, tMin: null, tMean: null, tMax: null, precip: null, snow: null, obs: 0, partial: i === day });
    const x = d.days.find((q) => q.day === day), n = x.obs || 0; x.tMin = has(x.tMin) ? Math.min(x.tMin, o.T) : o.T; x.tMax = has(x.tMax) ? Math.max(x.tMax, o.T) : o.T; x.tMean = n && has(x.tMean) ? r1((x.tMean * n + o.T) / (n + 1)) : o.T; x.obs = n + 1; if (!has(x.precip)) x.precip = o.precip || 0;
    const v = d.days.filter((q) => has(q.tMean)), s = d.summary; s.daysCount = v.length; s.daysExpected = Math.max(s.daysExpected || day, day); s.tMean = r1(avg(v.map((q) => q.tMean)));
    if (!s.absMin || o.T < s.absMin.value) s.absMin = { value: o.T, day }; if (!s.absMax || o.T > s.absMax.value) s.absMax = { value: o.T, day }; hit = true;
  }
  return hit;
}

// Месяц, в котором станция не передавала осадки: пустое поле, а не «0 мм»
export const isDry = (id, key) => { const d = (station(id) || {}).dry; return d === true || (!!d && d.includes(key)); };
// Общие правила климата
export const norms = (cl, period) => cl.normals[period] || cl.normals['1991-2020'] || cl.normals['1961-1990'];
export const isYoung = (id, cl) => isAws(id) && (cl.accumulatedYears || 0) < 2;
// Рекорд даты. Побитый уступает место новому: min и max это действующие значения, minPrev и maxPrev прежние.
// day: сутки года year; без них берётся действующий рекорд. То же правило в scripts/network.py, previous_record
export function record(cl, ix, md, year, day, doubt = {}) {
  const g = (cl.dailyRecords || {})[md] || {}, m = (ix.modernDailyRecords || {})[md] || {}, out = { n: g.n || 0, solid: (g.n || 0) >= 10 };
  for (const [k, lt, now] of [['min', (a, b) => a < b, day && day.tMin], ['max', (a, b) => a > b, day && day.tMax]]) {
    let v = has(g[k]) ? g[k] : null, y = g[k + 'Year'];
    for (const q of [`${k}Prev`, k]) { const x = m[q], xy = m[`${q}Year`]; if (has(x) && !(day && xy === year) && (doubt || {})[`${xy}-${md}`] !== k && (v === null || lt(x, v))) { v = x; y = xy; } }
    const hit = has(now) && (doubt || {})[`${year}-${md}`] !== k && v !== null && lt(now, v);
    out[k] = hit ? now : v; out[k + 'Year'] = hit ? year : y; out[k + 'New'] = out.solid && hit; if (hit) { out[k + 'Prev'] = v; out[k + 'PrevYear'] = y; }
  }
  return out;
}
// Рекорды месяцев: летопись и всё, что сайт собрал сам. Где летописи нет, новое значение рекордом не считается
export function monthRecords(id, cl, ix) {
  if (isAws(id)) return cl.monthlyRecords;
  const D = (station(id) || {}).doubt || {}, M = Object.entries(ix.modernDailyRecords || {}), less = (a, b) => a < b, more = (a, b) => a > b;
  return cl.monthlyRecords.map((r) => {
    const o = { ...r }, take = (k, v, lt, at) => { if (has(v) && o[k] && has(o[k].value) && lt(v, o[k].value)) o[k] = { value: v, fresh: true, ...at }; };
    for (const [md, m] of M) {
      if (+md.slice(0, 2) !== r.month) continue;
      for (const [k, f, lt] of [['min', 'absMin', less], ['max', 'absMax', more]]) for (const q of [`${k}Prev`, k]) { const date = `${m[`${q}Year`]}-${md}`; if (D[date] !== k) take(f, m[q], lt, { date }); }
      take('dailyMaxPrecip', m.rain, more, { date: `${m.rainYear}-${md}` });
    }
    for (const q of ix.months) {
      if (q.month !== r.month) continue; const at = { year: q.year }, wet = !isDry(id, q.key);
      if (q.complete) { take('coldestMonth', q.tMean, less, at); take('warmestMonth', q.tMean, more, at); if (wet) take('driestMonth', q.precip, less, at); }
      if (wet) take('wettestMonth', q.precip, more, at);  // сумма осадков только растёт, поэтому рекорд виден и до конца месяца
    }
    return o;
  });
}
export const loaded = (id, key) => docs.get(`${id}/${key}`);
export function enrich(id, cl, ix, doc, key, period) {
  const [y, m] = key.split('-').map(Number), young = isYoung(id, cl), D = norms(cl, period).daily;
  return Array.from({ length: doc.summary.daysInMonth }, (_, i) => {
    const d = doc.days.find((x) => x.day === i + 1), md = `${pad2(m)}-${pad2(i + 1)}`, n = (k) => (young ? null : D[k][md] ?? null);
    const o = { day: i + 1, md, tMin: null, tMean: null, tMax: null, precip: null, snow: null, obs: 0, ...d, nMin: n('tMin'), nMean: n('tMean'), nMax: n('tMax'), doubt: ((station(id) || {}).doubt || {})[`${key}-${pad2(i + 1)}`] || null, rec: young ? { min: null, max: null } : record(cl, ix, md, y, d, (station(id) || {}).doubt) };
    if (isDry(id, key)) o.precip = null; o.an = has(o.tMean) && has(o.nMean) ? r1(o.tMean - o.nMean) : null; return o;
  });
}
// Все месячные значения станции: летопись плюс месяцы, собранные сайтом
export function series(cl, ix, m, kind = 'temp') {
  const o = new Map(); for (const [y, a] of Object.entries((cl.history || {})[kind] || {})) if (has(a[m - 1])) o.set(+y, a[m - 1]);
  const f = kind === 'temp' ? 'tMean' : 'precip', need = isAws(cl.station.id) ? 1 : 15;
  for (const q of ix.months) if (q.month === m && has(q[f]) && (kind === 'temp' || !isDry(cl.station.id, q.key)) && q.daysCount >= need && (kind === 'temp' || q.complete || !o.has(q.year))) o.set(q.year, q[f]);
  return [...o].sort((a, b) => a[0] - b[0]);
}
