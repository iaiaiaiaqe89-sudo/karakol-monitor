import { $, clamp, deg, esc, has, tColor } from './util.js';
import * as data from './data.js';
import { calm } from './motion.js';

// Карта в шапке сводки и сравнения: рельеф сверху, станции точками. Камера переезжает к выбранной территории,
// рельеф и точки едут по одной кривой, поэтому не расходятся по дороге. Картинку собирает scripts/build_plan.py.
const LON0 = 66, LON1 = 83.5, LAT0 = 38.95, LAT1 = 45.9, merc = (f) => Math.log(Math.tan(Math.PI / 4 + f * Math.PI / 360)), M0 = merc(LAT0), M1 = merc(LAT1), IW = 1593, IH = 858.5;
const uv = (s) => [(s.lon - LON0) / (LON1 - LON0) * IW, (M1 - merc(s.lat)) / (M1 - M0) * IH], dark = () => getComputedStyle(document.documentElement).colorScheme.includes('dark');
const imgs = new Map();
export function relief(D = dark()) {
  if (!imgs.has(D)) { const i = new Image(); i.alt = ''; i.src = new URL(`../assets/plan-${D ? 'dark' : 'light'}${innerWidth * devicePixelRatio < 1300 ? '-s' : ''}.webp`, import.meta.url).href; imgs.set(D, i.decode().then(() => i.src, (e) => { imgs.delete(D); throw e; })); } return imgs.get(D);
}

export class Plan {
  constructor(box) {
    this.box = box; box.innerHTML = '<div class="plan-v"><div class="plan-r"><img alt=""></div><div class="plan-d"></div></div><p class="plan-n"></p>'; this.view = box.firstChild; this.cv = $('img', box); this.note = box.lastChild; this.o = null;
    this.dots = new Map(data.net.stations.map((s) => { const a = document.createElement('a'); a.className = 'pd'; a.href = `#/station/${s.id}`; a.tabIndex = -1; a.innerHTML = `<i></i><span><b></b><em>${esc(s.name)}</em></span>`; $('.plan-d', box).append(a); return [s.id, { a, i: a.firstChild, b: $('b', a), p: uv(s), s }]; }));
    this.tint(); new ResizeObserver(() => this.fit(false)).observe(box);
  }
  async tint() {
    const D = dark(); if (this.theme === D) return; this.theme = D; let src; try { src = await relief(D); } catch (e) { this.theme = null; return; } if (this.theme !== D) return;
    this.cv.src = src; if (this.view.classList.contains('is-lit')) return; this.view.classList.add('is-lit'); if (!calm()) this.cv.animate([{ opacity: 0 }, {}], { duration: 700, easing: 'ease-out' });
  }
  // o: ids территории, color(s) цвет точки, labs подписанные станции [id, текст], note пояснение
  set(o) {
    const first = !this.o, same = this.o && this.o.ids.join() === o.ids.join(); this.o = o; const on = new Set(o.ids), L = new Map(o.labs);
    for (const [id, d] of this.dots) { const c = o.color(d.s); d.a.classList.toggle('off', !on.has(id)); d.a.classList.toggle('lab', L.has(id)); d.a.classList.toggle('no', !c); d.i.style.background = c || ''; const t = L.get(id) ?? (d.s.silent ? '—' : deg(d.s.now)); if (d.b.textContent !== t) d.b.textContent = t; }
    this.note.textContent = o.note || ''; if (!same) this.fit(!first); this.tint();
  }
  fit(move) {
    if (!this.o) return; const W = this.view.clientWidth, H = this.view.clientHeight; if (!W) return; const S = W < 560 || innerWidth <= 700, P = this.o.ids.map((i) => this.dots.get(i).p), X = P.map((p) => p[0]), Y = P.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
    const l = W * (S ? .1 : this.o.left || (W < 760 ? .27 : .2)), r = W * (S ? .1 : .14), t = S ? 78 : 88, b = S ? 70 : innerWidth > 1150 ? 52 : 104, off = S ? 38 : H * .08, kMin = Math.max(W / IW, (H * .86 - off) / IH), k0 = Math.max(kMin, Math.min((W - l - r) / Math.max(x1 - x0, 60), (H - t - b) / Math.max(y1 - y0, 40), S ? 1.15 : 1.7));
    const at = (k, dx, dy) => [k, clamp(l + (W - l - r) / 2 - (x0 + x1) / 2 * k + dx, W - IW * k, 0), clamp(Math.max(t + (H - t - b) / 2 - (y0 + y1) / 2 * k, t - y0 * k) + dy, H * .86 - IH * k, off)];
    // Свои точки не должны попадать под заголовок: если задевают, ищем ближайшее положение карты, где текст свободен
    const T = this.text(), under = (x, y, m) => T.some((q) => x > q[0] - m && x < q[2] + m && y > q[1] - m && y < q[3] + m), miss = ([k, tx, ty]) => P.reduce((n, p) => { const x = tx + p[0] * k, y = ty + p[1] * k; return n + (under(x, y, 9) ? 1 : 0) + (x < 12 || x > W - 12 || y < 64 || y > H - 12 ? .9 : 0); }, 0);
    let best = at(k0, 0, 0), cost = miss(best) * 1e4; if (cost) for (const f of [1, .92, .84, .76, .68]) { const k = Math.max(kMin, k0 * f); for (let i = -10; i <= 10; i++) for (let j = -7; j <= 7; j++) { const c = at(k, i * W * .03, j * 10), v = miss(c) * 1e4 + Math.abs(i) * W * .03 + Math.abs(j) * 10 + (k0 - k) / k0 * 500; if (v < cost) { cost = v; best = c; } } if (k === kMin) break; }
    const [k, tx, ty] = best;
    this.view.classList.toggle('still', !move); this.cv.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) scale(${k.toFixed(4)})`;
    for (const d of this.dots.values()) { const x = tx + d.p[0] * k, y = ty + d.p[1] * k; d.a.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; d.x = x; d.y = y; d.a.dataset.side = x > W * .66 ? 'l' : 'r'; d.a.style.setProperty('--ly', '0px'); d.a.classList.toggle('un', under(x, y, 5)); } this.label(W, T); if (!move) { void this.view.offsetWidth; this.view.classList.remove('still'); }
  }
  // Строки заголовка и пояснения в координатах карты
  text() {
    const v = this.view.getBoundingClientRect(), r = document.createRange(); return [...this.box.closest('.hero').querySelectorAll('h1,.hero-p')].flatMap((e) => { r.selectNodeContents(e); return [...r.getClientRects()].map((c) => [c.left - v.left, c.top - v.top + 4, c.right - v.left, c.bottom - v.top - 4]); });
  }
  // Подписи не должны ложиться друг на друга и на соседние подписанные точки: пробуем обе стороны, потом выше и ниже
  label(W, T) {
    const L = this.o.labs.map(([id]) => this.dots.get(id)).filter(Boolean).sort((a, b) => a.x - b.x), used = L.map((d) => [d.x - 8, d.y - 8, d.x + 8, d.y + 8, d]).concat(T);
    for (const d of L) {
      const w = Math.max(d.s.name.length * 7, 50), first = d.a.dataset.side, other = first === 'l' ? 'r' : 'l'; const box = (side, dy) => (side === 'r' ? [d.x + 11, d.y - 17 + dy, d.x + 13 + w, d.y + 17 + dy] : [d.x - 13 - w, d.y - 17 + dy, d.x - 11, d.y + 17 + dy]);
      const [side, dy] = [[first, 0], [other, 0], [first, -17], [first, 17], [other, -17], [other, 17]].find(([s, y]) => { const q = box(s, y); return q[0] > 4 && q[2] < W - 4 && !used.some((u) => u[4] !== d && !(q[2] < u[0] || q[0] > u[2] || q[3] < u[1] || q[1] > u[3])); }) || [first, 0]; d.a.dataset.side = side; d.a.style.setProperty('--ly', `${dy}px`); used.push([...box(side, dy), d]);
    }
  }
}
export const tempColor = (s) => (s.silent || !has(s.now) ? null : tColor(s.now));
