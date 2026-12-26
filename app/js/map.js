import { $, deg, el, esc, has, lerp, NB, num, tDeep, windText, skyText, ago, clamp } from './util.js';
import { calm } from './motion.js';
import * as data from './data.js';

const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', BIG = new Set(['36948', '38353', '36870', '38345', '38341', '36934', '36927', '36982', '36821', '36953', 'aws-109', 'aws-20', 'aws-106', 'aws-111', 'aws-19']);
let L = null, map = null, canvas = null, tiles = null, layer = 'all', region = '', hover = null, hits = [], raf = 0, theme = '';
const dark = () => getComputedStyle(document.documentElement).colorScheme.includes('dark');
async function leaflet() {
  if (L) return L; const at = (f) => new URL(`../vendor/${f}`, import.meta.url).href;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: at('leaflet.css') }));
  await new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: at('leaflet.js'), onload: ok, onerror: no }))); L = window.L; return L;
}
export const warm = () => leaflet();
const list = () => data.net.stations.filter((s) => (layer === 'all' || s.type === layer) && (!region || s.region === region));
export async function openMap(regions) {
  const box = $('#map');
  if (!box.firstChild) {
    box.innerHTML = `<div class="map-bar"><div class="seg solid" role="group" data-th="net" aria-label="Сеть">${[['all', 'Все'], ['wmo', 'ВМО'], ['aws', 'АМС']].map(([k, n]) => `<button type="button" data-l="${k}" aria-pressed="${k === layer}">${n}</button>`).join('')}</div><label class="sel solid"><span class="vh">Область</span><select id="mapReg"><option value="">Вся сеть</option>${regions.map((r) => `<option>${r}</option>`).join('')}</select></label></div><div id="leaf"></div>`;
    box.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (!b) return; layer = b.dataset.l; box.querySelectorAll('[data-l]').forEach((x) => x.setAttribute('aria-pressed', x === b)); draw(); });
    $('#mapReg').addEventListener('change', (e) => { region = e.target.value; if (region && !list().length) { layer = 'all'; box.querySelectorAll('[data-l]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.l === 'all')); } fit(true); draw(); });
  }
  try { await leaflet(); } catch (e) { $('#leaf').innerHTML = '<p class="wait">Карта не загрузилась. Проверьте интернет и откройте её ещё раз.</p>'; return; }
  if (!map) create(); if (theme !== String(dark())) setTiles(); map.invalidateSize(false); draw();
}
function create() {
  map = L.map('leaf', { center: [42.6, 75.5], zoom: 7, minZoom: 5, maxZoom: 18, wheelPxPerZoomLevel: 140, wheelDebounceTime: 60, inertiaDeceleration: 3000, zoomControl: false }); if (matchMedia('(hover:hover)').matches) L.control.zoom({ position: 'bottomright', zoomInTitle: 'Приблизить', zoomOutTitle: 'Отдалить' }).addTo(map); setTiles(); fit(false);
  canvas = document.createElement('canvas'); canvas.className = 'leaflet-zoom-animated'; canvas.style.pointerEvents = 'none'; map.getPanes().markerPane.append(canvas);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  map.on('zoomanim', (e) => { const k = map.getZoomScale(e.zoom), o = map._latLngToNewLayerPoint(map.layerPointToLatLng(map.containerPointToLayerPoint([0, 0])), e.zoom, e.center); L.DomUtil.setTransform(canvas, o, k); });
  map.on('move viewreset resize zoomend moveend', draw);
  map.on('mousemove', (e) => { const h = hit(e.containerPoint), id = h && h.id; if (id !== hover) { hover = id; $('#leaf').style.cursor = h ? 'pointer' : ''; draw(); } });
  map.on('click', (e) => { const s = hit(e.containerPoint); if (s) popup(s); });
}
// Тёмная OSM: плитка перекрашивается один раз при загрузке, без постоянного CSS-фильтра. По три за кадр, чтобы пачка плиток не давала рывка
const jobs = []; const pump = () => { for (let n = 3; n && jobs.length; n--) jobs.shift()(); if (jobs.length) requestAnimationFrame(pump); };
function setTiles() {
  theme = String(dark()); const old = tiles; if (old) setTimeout(() => old.remove(), 700); const o = { maxZoom: 18, minZoom: 5, keepBuffer: 4, updateWhenZooming: false, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' };
  if (!dark()) tiles = L.tileLayer(TILE, o); else {
    const D = L.GridLayer.extend({ createTile(c, done) { const t = document.createElement('canvas'), z = this.getTileSize(), i = new Image(); t.width = z.x; t.height = z.y; i.crossOrigin = 'anonymous'; i.onload = () => { if (jobs.push(() => { const x = t.getContext('2d'); x.filter = 'invert(1) hue-rotate(192deg) brightness(.86) contrast(.95) saturate(.82)'; x.drawImage(i, 0, 0, z.x, z.y); done(null, t); }) === 1) requestAnimationFrame(pump); }; i.onerror = (e) => done(e, t); i.src = TILE.replace('{z}', c.z).replace('{x}', c.x).replace('{y}', c.y); return t; } }); tiles = new D(o);
  }
  tiles.addTo(map);
}
export function mapTheme() { if (map && theme !== String(dark())) { setTiles(); draw(); } }
function fit(anim) { const a = list(); if (!a.length) return; const box = L.latLngBounds(a.map((s) => [s.lat, s.lon])); if (!region && map.getSize().x < 600) { const c = [box.getCenter().lat, box.getCenter().lng + .6]; return anim && !calm() ? map.flyTo(c, 6, { duration: .9 }) : map.setView(c, 6, { animate: false }); } if (anim && !calm()) map.flyToBounds(box, { padding: [36, 48], maxZoom: 11, duration: .9 }); else map.fitBounds(box, { padding: [36, 48], maxZoom: 11, animate: false }); }
const hit = (p) => { for (let i = hits.length - 1; i >= 0; i--) { const b = hits[i]; if (p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3]) return b[4]; } return null; };
export function draw() { if (map && !raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
// Каждая метка помнит, насколько она видна, раскрыта в ярлык и подписана, и плавно идёт к новому состоянию
const mem = new Map(); let lastT = 0;
function paint() {
  const z = map.getSize(); if (!z.x || !canvas) return; const d = Math.min(devicePixelRatio || 1, 2), W = Math.round(z.x * d), H = Math.round(z.y * d); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; canvas.style.width = `${z.x}px`; canvas.style.height = `${z.y}px`; }
  L.DomUtil.setTransform(canvas, map.containerPointToLayerPoint([0, 0]), 1); const c = canvas.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, z.x, z.y); c.textAlign = 'center'; c.textBaseline = 'middle';
  const far = map.getZoom() < 9, D = dark(), F = '"Golos Text",system-ui,sans-serif', used = [], over = (b) => used.some((u) => !(b[2] < u[0] || b[0] > u[2] || b[3] < u[1] || b[1] > u[3]));
  const a = list().map((s) => { const p = map.latLngToContainerPoint([s.lat, s.lon]); return { s, x: p.x, y: p.y, r: s.id === hover ? -1 : BIG.has(s.id) ? 0 : s.silent ? 3 : s.type === 'wmo' ? 1 : 2 }; }).filter((q) => q.x > -60 && q.x < z.x + 60 && q.y > -40 && q.y < z.y + 40).sort((p, q) => p.r - q.r);
  for (const q of a) { c.font = `600 13px ${F}`; q.t = q.s.silent || !has(q.s.now) ? '—' : deg(q.s.now); q.w = Math.ceil(c.measureText(q.t).width) + 16; const b = [q.x - q.w / 2 - 1, q.y - 13, q.x + q.w / 2 + 1, q.y + 13]; q.pill = q.r < 0 || !over(b); if (q.pill) used.push(b); else used.push([q.x - 5, q.y - 5, q.x + 5, q.y + 5]); }
  for (const q of a) if (q.pill) { c.font = `500 12px ${F}`; q.nw = Math.ceil(c.measureText(q.s.name).width) + 10; const b = [q.x - q.nw / 2, q.y + 14, q.x + q.nw / 2, q.y + 30]; if (q.r < 0 || ((!far || BIG.has(q.s.id)) && !over(b))) { q.name = true; used.push(b); } }
  hits = []; const box = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); }, now = performance.now(), dt = Math.min(34, now - lastT), k = calm() ? 1 : 1 - Math.exp(-dt / 75), seen = new Set(a.map((q) => q.s.id)); lastT = now; let live = false;
  const A = [...a]; for (const [id, m] of mem) if (!seen.has(id) && m.v > .02) { const p = map.latLngToContainerPoint([m.q.s.lat, m.q.s.lon]); A.push({ ...m.q, x: p.x, y: p.y, gone: true }); }
  for (const q of A.reverse()) {
    let m = mem.get(q.s.id); if (!m) mem.set(q.s.id, m = { v: 0, p: q.pill ? 1 : 0, n: 0 }); if (!q.gone) m.q = q; const to = [q.gone ? 0 : 1, q.pill ? 1 : 0, q.name && !q.gone ? 1 : 0]; ['v', 'p', 'n'].forEach((n, i) => { m[n] += (to[i] - m[n]) * k; if (Math.abs(to[i] - m[n]) < .01) m[n] = to[i]; else live = true; });
    if (m.v < .02) { if (q.gone) mem.delete(q.s.id); continue; }
    const col = q.s.silent || !has(q.s.now) ? (D ? '#3a4b5e' : '#64788a') : tDeep(q.s.now), z = lerp(.5, 1, m.v), w = lerp(12, q.w, m.p) * z, h = lerp(12, 24, m.p) * z, r = Math.min(h / 2, q.s.type === 'aws' ? lerp(6, 6, m.p) : 12);
    c.globalAlpha = m.v; c.save(); if (m.p > .3) { c.shadowColor = 'rgb(4 14 30/.35)'; c.shadowBlur = q.r < 0 ? 12 : 5; c.shadowOffsetY = 1; } c.fillStyle = col; box(q.x - w / 2, q.y - h / 2, w, h, r); c.fill(); c.restore(); c.globalAlpha = m.v; c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke();
    if (m.p > .5) { c.globalAlpha = m.v * (m.p - .5) * 2; c.font = `600 13px ${F}`; c.fillStyle = '#fff'; c.fillText(q.t, q.x, q.y + .5); }
    if (m.n > .02) { c.globalAlpha = m.v * m.n; c.font = `500 12px ${F}`; c.lineWidth = 3.5; c.lineJoin = 'round'; c.strokeStyle = D ? 'rgb(8 17 29/.9)' : 'rgb(255 255 255/.92)'; c.strokeText(q.s.name, q.x, q.y + 22); c.fillStyle = D ? '#e8eff5' : '#0c1c2b'; c.fillText(q.s.name, q.x, q.y + 22); }
    c.globalAlpha = 1; if (!q.gone) hits.push(q.pill ? [q.x - q.w / 2 - 4, q.y - 18, q.x + q.w / 2 + 4, q.y + (q.name ? 30 : 18), q.s] : [q.x - 14, q.y - 14, q.x + 14, q.y + 14, q.s]);
  }
  if (live) draw();
}
function popup(s) {
  const l = s.last || {}, f = [['Ветер', windText(l.wdir, l.wspd)], ['Влажность', has(l.rh) ? `${num(l.rh, 0)}%` : null], ['Давление', has(l.Po) ? `${num(l.Po)}${NB}гПа` : null], ['Небо', s.type === 'wmo' ? skyText(l.cloud, l.phen) : null], ['Сегодня', has(l.todayMin) ? `${deg(l.todayMin)} … ${deg(l.todayMax)}` : null], ['Снег', has(l.S) ? `${l.S}${NB}см` : null]].filter((x) => x[1]);
  L.popup({ maxWidth: 280, minWidth: 220, offset: [0, -10] }).setLatLng([s.lat, s.lon]).setContent(el(`<div class="pop"><div class="pop-h"><h3>${esc(s.name)}</h3><b>${s.silent ? '—' : deg(s.now)}</b></div><p>${s.type === 'aws' ? 'АМС Кыргызгидромета' : `ВМО ${s.id}`}, ${s.elevApprox ? '≈' : ''}${s.elev}${NB}м. ${l.local ? `Сводка ${l.local.slice(0, 5)} в ${l.local.slice(11, 16)}` : ''}</p><dl>${f.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><a class="btn" href="#/station/${s.id}">Открыть станцию</a></div>`)).openOn(map);
}
