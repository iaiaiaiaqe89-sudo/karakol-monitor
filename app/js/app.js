import { $, ago, deg, esc, has, MON_GEN, NB, reduced, tColor } from './util.js';
import * as data from './data.js';
import { Stage } from './stage.js';
import { ahead as aheadStation, openStation, closeStation, refreshStation, updateHead, toast, curKey } from './station.js';
import { ahead as aheadStats, facts, openStats, redrawStats } from './stats.js';
import { openCompare, themeCompare } from './compare.js';
import { calm, flip, patch, turn } from './motion.js';

const root = document.documentElement, dark = () => getComputedStyle(root).colorScheme.includes('dark');
// Старые ссылки вида ?station=36948&month=12&year=2026 продолжают работать
const old = new URLSearchParams(location.search); if (old.get('station') && !location.hash) { const y = +old.get('year'), m = +old.get('month'); history.replaceState(null, '', `${location.pathname}#/station/${old.get('station')}${y && m ? `/${y}-${String(m).padStart(2, '0')}` : ''}`); }
let net; try { net = await data.loadNetwork(); } catch (e) { $('#home').innerHTML = '<div class="wrap"><p class="wait">Данные сети не загрузились. Проверьте интернет и обновите страницу.</p></div>'; throw e; }
const stage = new Stage(net); window.__stage = stage;
const ORDER = ['Иссык-Куль', 'Чуй и Бишкек', 'Талас', 'Нарын', 'Джалал-Абад', 'Ош', 'Баткен', 'Алматы', 'Жамбыл'];
const regions = [...ORDER, ...net.stations.map((s) => s.region)].filter((r, i, a) => a.indexOf(r) === i && net.stations.some((s) => s.region === r));
const recent = () => { try { return JSON.parse(localStorage.getItem('kg-recent') || '[]').filter((i) => data.station(i)); } catch (e) { return []; } };
if (!recent().length && data.station(localStorage.getItem('kg-station'))) localStorage.setItem('kg-recent', JSON.stringify([localStorage.getItem('kg-station')]));

const quiet = (s) => { const d = /(\d+)\.(\d+)/.exec((s.last || {}).local || ''); return d ? `молчит с ${+d[1]} ${MON_GEN[d[2] - 1].slice(0, 3)}` : 'нет данных'; };
function row(s, extra) {
  return `<a class="row${s.silent ? ' is-silent' : ''}" href="#/station/${s.id}" data-k="${s.id}"><i style="background:${s.silent ? 'transparent' : tColor(s.now)}"></i><span class="row-n">${esc(s.name)}${s.type === 'aws' ? ' <small>АМС</small>' : ''}</span><span class="row-e">${extra ?? `${s.elevApprox ? '≈' : ''}${s.elev}${NB}м`}</span><b>${s.silent ? `<small>${quiet(s)}</small>` : deg(s.now)}</b></a>`;
}
let order = 'region', anom = null;
function list() {
  const A = net.stations, by = {
    region: () => regions.map((r) => [r, A.filter((s) => s.region === r).sort((a, b) => b.years - a.years || b.elev - a.elev)]),
    elev: () => [['', [...A].sort((a, b) => b.elev - a.elev)]], temp: () => [['', A.filter((s) => !s.silent && has(s.now)).sort((a, b) => b.now - a.now)]],
    an: () => [['', A.filter((s) => anom && anom.has(s.id)).sort((a, b) => anom.get(b.id) - anom.get(a.id))]] };
  const box = $('#dir'), html = by[order]().map(([r, a]) => `<section>${r ? `<h3>${r}</h3>` : ''}${a.map((s) => row(s, order === 'an' ? `${deg(anom.get(s.id), true)} к норме` : undefined)).join('')}</section>`).join(''), put = () => { box.className = `dir dir-${order}`; box.innerHTML = html; };
  if (box.firstChild && box.classList.contains(`dir-${order}`)) patch(box, html); else flip(box, '.row', put);
}
function home() {
  const rec = recent().slice(0, 4).map(data.station);
  $('#home').innerHTML = `<div class="facts-b" id="facts"></div>${rec.length ? `<div class="wrap recent"><h2>Вы смотрели</h2><div class="rec-l">${rec.map((s) => `<a href="#/station/${s.id}"><b style="--c:${tColor(s.silent ? null : s.now)}">${s.silent ? '—' : deg(s.now)}</b><span>${esc(s.name)}</span></a>`).join('')}</div></div>` : ''}
  <div class="wrap stations"><div class="head"><h2>${net.stations.length} станций</h2><div class="seg" role="group" data-th="order" aria-label="Порядок">${[['region', 'По областям', 'Области'], ['elev', 'По высоте', 'Высота'], ['temp', 'По температуре', 'Градусы'], ['an', 'По отклонению', 'К норме']].map(([k, n, m]) => `<button type="button" data-o="${k}" aria-pressed="${k === order}"><span class="w">${n}</span><span class="n">${m}</span></button>`).join('')}</div></div><div id="dir" data-roll></div></div>`;
  list(); const ready = facts($('#facts'));
  $('.stations .seg').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.o === order) return;
    if (b.dataset.o === 'an' && !anom) { try { anom = new Map((await data.file('stats.json')).months.map((m) => [m.id, m.an])); } catch (x) { return toast('Отклонения не загрузились. Проверьте интернет.'); } }
    order = b.dataset.o; b.parentNode.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); list();
  });
  return ready;
}
function fresh() { const w = Math.max(...net.stations.filter((s) => s.type === 'wmo').map(data.obsTime)), a = Math.max(...net.stations.filter((s) => s.type === 'aws').map(data.obsTime)); $('#fresh').textContent = `Последние сводки: ВМО ${ago(w)}, автоматические станции ${ago(a)}.`; }

let homeY = 0, first = true, was = '';
const TITLE = { home: 'Климатический монитор', map: 'Карта станций', stats: 'Сводка', compare: 'Сравнение станций' };
const LINE = ['home', 'map', 'stats', 'compare'], wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
let hop = 0;
const navTo = (name) => document.querySelectorAll('[data-nav]').forEach((a) => (a.dataset.nav === name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
const ahead = async (name, s, arg, key) => { if (s) await aheadStation(s.id, key); else if (name === 'stats') await aheadStats(); else if (name === 'map') await (await import('./map.js')).warm(); else if (name === 'compare') await Promise.all((arg ? arg.split(',').filter((i) => data.station(i)) : []).map((i) => data.base(i))); };
async function route() {
  const me = ++hop;
  let [, name = 'home', arg, sub, tab] = /^#\/(\w+)?\/?([\w,-]+)?\/?([\w-]+)?\/?([\w-]+)?/.exec(location.hash) || []; const s = name === 'station' && data.station(arg); if (!s && !(name in TITLE)) name = 'home';
  const from = was, a = LINE.indexOf(from), b = LINE.indexOf(name), go = () => show(name, s, arg, sub, tab); if (first || (from === name && !(s && openStation.id !== s.id))) return go();
  let kind = s ? (from === 'station' ? 'fade' : 'rise') : from === 'station' ? (name === 'home' && homeY < innerHeight * .5 ? 'drop' : name === 'home' ? 'prev' : 'next') : b > a ? 'next' : 'prev';
  // Главная всегда тёмная: в светлой теме новый раздел проявляется поверх неё, без сдвига и серой дымки
  if (!s && !dark() && (from === 'home' || name === 'home') && kind !== 'drop') kind = 'veil';
  // Сначала догружаем данные, старый раздел в это время живой. Снимок делается по готовому, на медленной сети раздел дорисуется сам
  navTo(name); await Promise.race([ahead(name, s, arg, sub).catch(() => {}), wait(350)]); if (me !== hop) return;
  return turn(kind, () => Promise.race([go(), wait(160)]));
}
async function show(name, s, arg, sub, tab) {
  if (was === 'home' && name !== 'home') homeY = scrollY; const from = was; was = name; document.body.dataset.route = name; document.body.classList.remove('down');
  for (const k of ['home', 'station', 'stats', 'compare', 'map']) $(`#${k}`).hidden = k !== name; if (name !== 'station') closeStation();
  navTo(name); document.title = s ? `${s.name}, климатический монитор` : TITLE[name];
  stage.off = !s && name !== 'home'; if (s && from !== 'home' && from !== 'station') stage.resize();
  let done; if (s) { stage.stop(); stage.t = stage.N; $('#clock').value = stage.N; if (from !== 'station' || openStation.id !== s.id) scrollTo(0, 0); openStation.id = s.id; stage.look(s.id); localStorage.setItem('kg-station', s.id); localStorage.setItem('kg-recent', JSON.stringify([s.id, ...recent().filter((i) => i !== s.id)].slice(0, 6))); done = openStation(s, sub, tab); }
  else if (name === 'home') { done = home(); stage.look(null); scrollTo(0, first ? 0 : homeY); stage.resize(); }
  else if (name === 'map') { scrollTo(0, 0); done = import('./map.js').then((m) => m.openMap(regions)); }
  else if (name === 'stats') { if (from !== 'stats') scrollTo(0, 0); else if (scrollY > innerHeight * .6) scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }); done = openStats(arg, sub, regions); } else if (name === 'compare') { if (from !== 'compare') scrollTo(0, 0); done = openCompare(arg, recent()); }
  first = false; onScroll(); await done;
}
addEventListener('hashchange', route);
let ly = 0; function onScroll() { const y = scrollY; if (was === 'map') document.body.classList.add('past'); else if (was === 'stats' || was === 'compare') document.body.classList.toggle('past', y > 24); if (was === 'station') { if (Math.abs(y - ly) > 6) { document.body.classList.toggle('down', y > ly && y > innerHeight * .5); ly = y; } } }
addEventListener('scroll', onScroll, { passive: true });
await route(); fresh();

// Живые данные: сразу после открытия, при возвращении во вкладку и раз в 10 минут
data.bus.addEventListener('net', () => { stage.renew(); if (was === 'home') { list(); } updateHead(); fresh(); if (was === 'stats') redrawStats(true); if (was === 'map') import('./map.js').then((m) => m.draw()); });
const pull = async (force) => { const n = await data.refresh(force); await refreshStation(force); fresh(); return n; };
pull(); setInterval(() => { if (!document.hidden) pull(); else fresh(); }, 6e5); let seen = Date.now(); addEventListener('visibilitychange', () => { if (document.hidden) seen = Date.now(); else { if (Date.now() - seen > 6e4) stage.renew(); fresh(); if (Date.now() - seen > 5 * 6e4) pull(); } });
$('#refresh').addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; patch(b, 'Обновляю…'); const n = await pull(true); b.disabled = false; patch(b, 'Обновить сейчас'); toast(n ? 'Данные обновлены' : 'Живые данные сейчас недоступны, показаны последние собранные'); });

// Единственная заставка: сутки света проходят над сетью и останавливаются на текущей минуте
if (!reduced.matches && was === 'home' && !location.search.includes('still')) { const t0 = stage.N - 8; stage.t = t0; $('#clock').value = t0; stage.touch(); setTimeout(() => { if (stage.t === t0 && was === 'home') stage.play(t0, 11000); }, 500); }

let spin = 0; $('#theme').addEventListener('click', () => { const n = dark() ? 'light' : 'dark'; localStorage.setItem('kg-theme', n); $('#theme svg').style.rotate = `${spin += 180}deg`; turn('theme', () => { root.dataset.theme = n; themed(); }); });
const themed = () => { stage.axKey = ''; stage.touch(); if (was === 'map') import('./map.js').then((m) => m.mapTheme()); else if (was === 'stats') redrawStats(); else if (was === 'compare') themeCompare(); else if (was === 'station') import('./station.js').then((m) => m.redraw('history')); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!root.dataset.theme) themed(); });

const dlg = $('#search'), q = $('#q'), key = (t) => t.toLowerCase().replaceAll('ё', 'е'); let type = '';
function find() {
  const v = key(q.value.trim()), pool = net.stations.filter((s) => !type || s.type === type), nm = pool.filter((s) => key(s.name).includes(v)), more = pool.filter((s) => !nm.includes(s) && key(`${s.region} ${s.id} ${s.full || ''}`).includes(v)), sort = (a) => a.sort((x, y) => key(y.name).startsWith(v) - key(x.name).startsWith(v) || y.years - x.years);
  const hit = [...sort(nm), ...sort(more)]; const html = hit.length ? hit.map((s) => row(s, v || type ? undefined : s.region)).join('') : '<p>Такой станции нет. Попробуйте название соседнего города или номер ВМО.</p>', box = $('#found'); box.scrollTop = 0; if (dlg.open) flip(box, '.row', () => patch(box, html, true)); else box.innerHTML = html;
}
const open = () => { q.value = ''; find(); dlg.showModal(); q.focus(); };
$('#openSearch').addEventListener('click', open); q.addEventListener('input', find); $('#qType').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; $('#qType').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); find(); });
dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('.row')) dlg.close(); });
q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const a = $('#found .row'); if (a) { location.hash = a.hash; dlg.close(); } } });
addEventListener('keydown', (e) => { if (e.key === '/' && !dlg.open && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); open(); } });
// Станция, на которую навели или нажали, начинает грузиться до отпускания пальца
let warm = 0; const heat = (e) => { const a = e.target.closest && e.target.closest('a[href^="#/station/"],.pin'), id = a && (a.dataset.id || a.getAttribute('href').split('/')[2]); if (id && data.station(id)) data.base(id).catch(() => {}); };
addEventListener('pointerdown', heat, { passive: true }); addEventListener('pointerover', (e) => { clearTimeout(warm); if (e.pointerType === 'mouse') warm = setTimeout(() => heat(e), 90); }, { passive: true });
if (!(navigator.connection || {}).saveData) setTimeout(() => { data.file('season.json').catch(() => {}); import('./map.js').then((m) => m.warm()).catch(() => {}); }, 3500);
if ('serviceWorker' in navigator && !/^(localhost|127\.)/.test(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
export { curKey };
