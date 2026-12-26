import { $, clamp, lerp, smooth, deg, has, tColor, sun, reduced, MON_GEN, NB, pad2, esc } from './util.js';
import { Relief, sky } from './relief.js';

const MAIN = ['36948', '38353', '36870', '36821', '36889', '36982', '38345', '36934', '38341', 'aws-111', 'aws-8', '38359', 'aws-29', '38358', 'aws-106', 'aws-19', '36953', '38222', '36927', '38224', 'aws-12', 'aws-132', '36905', '36838'];
const css = (n) => `rgb(${n.map((v) => Math.round(v * 255)).join(' ')})`;

export class Stage {
  constructor(net) {
    this.net = net; this.st = net.stations; this.byId = new Map(this.st.map((s) => [s.id, s]));
    this.N = net.slots.length; this.t = this.N; this.p = 0; this.focus = null; this.cam = null; this.rest = null;
    this.stage = $('#stage'); this.box = $('#pins'); this.axes = $('#axes');
    this.relief = new Relief($('#relief')); this.setNow(); $('#clock').max = this.N; $('#clock').value = this.N;
    this.makePins(); this.bind(); this.resize();
    this.relief.load().then(() => { this.stage.classList.add('is-lit'); this.touch(); }).catch(() => this.stage.classList.add('no-gl'));
  }
  // Последнее деление шкалы: текущая минута, а не последний срок
  setNow() { const s = this.net.slots.map((x) => Date.parse(x)), last = s[s.length - 1]; this.slots = [...s, clamp(Date.now(), last + 6e5, last + 6 * 36e5)]; }
  renew() { this.setNow(); this.dom = null; this.axKey = this.hk = ''; this.pins.forEach((q) => { q.w = 0; }); this.shade(); this.touch(); }
  // Температура станции в дробный момент шкалы
  at(s, t = this.t) {
    if (s.silent) return null;
    if (t >= this.N - .01) return s.now;
    const v = (i) => (i === this.N ? s.now : s.t[i]);
    const i = Math.floor(t), a = v(i), b = v(Math.min(i + 1, this.N));
    return has(a) && has(b) ? lerp(a, b, t - i) : has(a) ? a : has(b) ? b : null;
  }
  time(t = this.t) { const i = Math.min(Math.floor(t), this.N - 1); return lerp(this.slots[i], this.slots[i + 1], t - i); }
  makePins() {
    const f = document.createDocumentFragment();
    this.pins = this.st.map((s) => {
      const a = document.createElement('a'); a.className = 'pin'; a.href = `#/station/${s.id}`; a.tabIndex = -1; a.dataset.id = s.id;
      a.innerHTML = `<i></i><span><b></b><em>${esc(s.name)}</em></span>`; f.append(a);
      const pr = MAIN.indexOf(s.id);
      return { s, el: a, dot: a.firstChild, lab: a.lastChild, val: a.querySelector('b'), prio: pr < 0 ? 99 + this.st.indexOf(s) : pr, w: 0, v: undefined, on: undefined };
    });
    this.box.append(f);
  }
  bind() {
    addEventListener('resize', () => this.resize(), { passive: true });
    addEventListener('scroll', () => this.scroll(), { passive: true });
    const clock = $('#clock'); let raf = 0;
    clock.addEventListener('input', () => { this.stop(); this.t = +clock.value; this.touch(); });
    $('#play').addEventListener('click', () => (this.playing ? this.stop() : this.play(this.t >= this.N - .05 ? 0 : this.t, 13000)));
    this.gestures();
  }
  // ---- камера: панораму можно вести, бросать и приближать ----
  gestures() {
    const el = this.stage, pts = new Map(); let g = null;
    const mouse = (e) => e.pointerType === 'mouse', free = () => this.p < .1, at = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const begin = () => { const v = [...pts.values()], c = { ...this.cam }; g = v.length > 1 ? { two: true, c, d: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) || 1, m: { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 }, moved: true } : { c, s: { ...v[0] }, h: [], moved: false }; };
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!free() || e.button || e.target.closest('.time,.zoom')) return; this.halt(); pts.set(e.pointerId, at(e)); if (pts.size < 3) begin(); if (g.two) for (const id of pts.keys()) el.setPointerCapture(id);
    });
    el.addEventListener('pointermove', (e) => {
      if (!g || !pts.has(e.pointerId)) return; const q = at(e); pts.set(e.pointerId, q);
      if (g.two) { const v = [...pts.values()]; if (v.length < 2) return; const z = clamp(g.c.z * Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) / g.d, .9, 3.4), k = z / g.c.z, m = { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 }; this.cam = { z, x: m.x - (g.m.x - g.c.x) * k, y: m.y - (g.m.y - g.c.y) * k }; el.classList.add('is-drag'); return this.touch(); }
      const dx = q.x - g.s.x, dy = q.y - g.s.y, both = mouse(e) || this.zoomed();
      if (!g.moved) { if (both ? Math.hypot(dx, dy) < 5 : Math.abs(dx) < 8) return; g.moved = true; g.s = { ...q }; g.c = { ...this.cam }; el.setPointerCapture(e.pointerId); el.classList.add('is-drag'); return; }
      g.h.push([e.timeStamp, q.x, q.y]); if (g.h.length > 6) g.h.shift();
      const b = this.bounds(), soft = (v, lo, hi, size) => (v > hi ? hi + (v - hi) * size * .5 / (size + (v - hi) * .5) : v < lo ? lo - (lo - v) * size * .5 / (size + (lo - v) * .5) : v);
      this.cam.x = soft(g.c.x + q.x - g.s.x, b.x0, b.x1, this.w * .5); if (both) this.cam.y = soft(g.c.y + q.y - g.s.y, b.y0, b.y1, this.h * .4); this.touch();
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId) || !g) return; if (pts.size) return begin(); const m = g; g = null; if (!m.moved) { if (el.classList.contains('is-drag')) this.glide(0, 0); return; }
      const h = (m.h || []).filter((q) => e.timeStamp - q[0] < 90), a = h[0], b = h[h.length - 1], dt = a && b && b[0] > a[0] ? (b[0] - a[0]) / 1000 : 0; this.quiet = performance.now() + 60; this.glide(dt ? (b[1] - a[1]) / dt : 0, dt && (mouse(e) || this.zoomed()) ? (b[2] - a[2]) / dt : 0);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    // В тесноте тап достаётся ближайшей точке, а не той, что лежит сверху; подпись тоже нажимается
    el.addEventListener('click', (e) => {
      if (performance.now() < (this.quiet || 0)) return e.preventDefault(); if (e.metaKey || e.ctrlKey || e.target.closest('.time,.zoom')) return; const m = at(e); let best = null, bd = 24;
      for (const q of this.pins) { if (!q.on) continue; let d = Math.hypot(q.x - m.x, q.y - m.y); if (q.side && q.w && Math.abs(m.y - q.y) <= q.h / 2 + 3 && (q.side === 'r' ? m.x >= q.x && m.x <= q.x + 12 + q.w : m.x <= q.x && m.x >= q.x - 12 - q.w)) d = Math.min(d, 11); if (d < bd) { bd = d; best = q; } }
      if (e.target.closest('.pin')) e.preventDefault(); if (best) location.hash = `#/station/${best.s.id}`;
    }, true);
    el.addEventListener('dblclick', (e) => { if (free() && !e.target.closest('.time,.zoom,.pin')) this.zoom(this.cam.z > 2.4 ? 1 : this.cam.z * 1.8, at(e)); });
    // Щипок на тачпаде приходит как wheel с ctrl; горизонтальный свайп ведёт панораму, вертикальный листает страницу
    el.addEventListener('wheel', (e) => {
      if (!free()) return;
      if (e.ctrlKey) { e.preventDefault(); this.halt(); this.scaleAt(clamp(this.cam.z * Math.exp(-e.deltaY * .012), 1, 3), at(e)); this.touch(); }
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) { e.preventDefault(); this.halt(); const b = this.bounds(); this.cam.x = clamp(this.cam.x - e.deltaX, b.x0, b.x1); this.touch(); }
    }, { passive: false });
    $('#zoomIn').addEventListener('click', () => this.zoom(this.cam.z * 1.6)); $('#zoomOut').addEventListener('click', () => this.zoom(this.cam.z / 1.6));
    $('#zoomAll').addEventListener('click', () => this.fly(this.homeCam()));
  }
  zoomed() { return this.cam.z > 1.04 && !this.focus; }
  bounds(z = this.cam.z) {
    const H = this.home, W = H.w * z, h = H.h * z, low = this.focus ? this.h * .43 : this.h - this.lift;
    return { x0: this.w - W, x1: 0, y0: low - h, y1: Math.max(low - h + this.h * (this.small ? .1 : .16), this.h * .1) };
  }
  clampCam(c) { const b = this.bounds(c.z); return { z: c.z, x: clamp(c.x, b.x0, b.x1), y: clamp(c.y, b.y0, b.y1) }; }
  homeCam() { const H = this.home; return { z: 1, x: this.w * .5 - H.w * (this.small ? .40 : .485), y: this.h - H.h - this.lift + (this.small ? 0 : this.h * .03) }; }
  nearCam(s) { const z = this.small ? 1.7 : 2, H = this.home, f = this.focus; this.focus = s; const c = this.clampCam({ z, x: (this.small ? .5 : .62) * this.w - s.x * H.w * z, y: (this.small ? .27 : .26) * this.h - s.y * H.h * z }); this.focus = f; return c; }
  scaleAt(z, m) { const k = z / this.cam.z; this.cam = this.clampCam({ z, x: m.x - (m.x - this.cam.x) * k, y: m.y - (m.y - this.cam.y) * k }); }
  zoom(z, m = { x: this.w / 2, y: this.h * .6 }) { z = clamp(z, 1, 3); const k = z / this.cam.z; this.fly(this.clampCam({ z, x: m.x - (m.x - this.cam.x) * k, y: m.y - (m.y - this.cam.y) * k })); }
  halt() { cancelAnimationFrame(this.move); this.move = 0; }
  settle() { this.move = 0; this.stage.classList.remove('is-drag'); this.place(); this.touch(); }
  // Перелёт: критически затухающая пружина, прерывается касанием
  fly(to) {
    this.halt(); if (reduced.matches) { this.cam = to; return this.settle(); } const a = { ...this.cam }; let s = 0, v = 0, last = performance.now(); const k = 58;
    const step = (n) => { const d = clamp((n - last) / 1000, 0, .032); last = n; v += (k * (1 - s) - 2 * Math.sqrt(k) * v) * d; s += v * d; const end = s > .9985; if (end) s = 1;
      this.cam = { z: lerp(a.z, to.z, s), x: lerp(a.x, to.x, s), y: lerp(a.y, to.y, s) }; if (end) this.settle(); else { this.move = requestAnimationFrame(step); this.touch(); } };
    this.move = requestAnimationFrame(step);
  }
  // Бросок: скорость пальца гаснет, за краем мягко возвращает пружина
  glide(vx, vy) {
    this.halt(); if (reduced.matches) { this.cam = this.clampCam({ ...this.cam, z: clamp(this.cam.z, 1, 3) }); return this.settle(); }
    const z = clamp(this.cam.z, 1, 3); if (z !== this.cam.z) return this.zoom(z); let last = performance.now(); const b = this.bounds();
    const ax = (p, v, lo, hi, d) => { const e = p < lo ? lo : p > hi ? hi : null; v = e === null ? v * Math.exp(-3.4 * d) : v + (-150 * (p - e) - 24.5 * v) * d; return [p + v * d, v]; };
    const step = (n) => { const d = clamp((n - last) / 1000, 0, .032); last = n; [this.cam.x, vx] = ax(this.cam.x, vx, b.x0, b.x1, d); [this.cam.y, vy] = ax(this.cam.y, vy, b.y0, b.y1, d);
      const out = this.cam.x < b.x0 - .5 || this.cam.x > b.x1 + .5 || this.cam.y < b.y0 - .5 || this.cam.y > b.y1 + .5; if (!out && Math.hypot(vx, vy) < 9) this.settle(); else { this.move = requestAnimationFrame(step); this.touch(); } };
    this.move = requestAnimationFrame(step);
  }
  resize() {
    const r = this.stage.getBoundingClientRect(); if (!r.width) return; this.w = r.width; this.h = r.height; const w = this.w, h = this.h, A = this.net.aspect;
    this.small = w < 760; this.lift = this.small ? 112 : 0; const ih = Math.max(w * 1.28 / A, h * (this.small ? .66 : .84)), iw = ih * A, prev = this.home; this.home = { w: iw, h: ih };
    if (!this.cam || !prev) this.cam = this.homeCam(); else { const k = iw / prev.w; this.cam = this.clampCam({ z: this.cam.z, x: w / 2 - (this.was.w / 2 - this.cam.x) * k, y: h - (this.was.h - this.cam.y) * k }); if (this.rest) this.rest = this.homeCam(); }
    if (this.focus) this.cam = this.nearCam(this.focus); this.was = { w, h };
    this.plot = this.small ? { l: 60, r: 18, t: h * .30, b: 176 } : { l: Math.max(72, (w - 1240) / 2 + 40), r: Math.max(60, (w - 1240) / 2), t: h * .27, b: 128 };
    this.pins.forEach((p) => { p.w = 0; }); this.axKey = ''; this.shade(); this.scroll(); this.touch();
  }
  scroll() {
    if (this.off) return;
    const p = this.focus ? 0 : clamp(scrollY / (innerHeight * 1.05), 0, 1);
    if (p !== this.p) { this.p = p; this.touch(); }
    document.body.classList.toggle('past', this.focus ? scrollY > innerHeight * .34 : p > .36);
  }
  // На странице станции камера подлетает к ней, по возвращении встаёт туда, где её оставили
  look(id) {
    const s = id ? this.byId.get(id) : null; if (s && !this.focus) this.rest = { ...this.cam }; const back = !s && this.focus; this.focus = s; this.stage.classList.toggle('is-near', !!s);
    this.pins.forEach((q) => q.el.classList.toggle('is-me', q.s === s)); this.scroll(); if (s) this.fly(this.nearCam(s)); else if (back) { this.fly(this.clampCam(this.rest || this.homeCam())); this.rest = null; }
  }
  rect() { const c = this.cam; return { x: c.x, y: c.y, w: this.home.w * c.z, h: this.home.h * c.z }; }
  touch() { if (!this.raf && !this.off) this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(); }); }
  domain() {
    if (!this.dom) { const v = this.st.filter((s) => !s.silent).flatMap((s) => [...s.t, s.now]).filter(has); this.dom = [Math.floor((Math.min(...v) - 1) / 5) * 5, Math.ceil((Math.max(...v) + 1) / 5) * 5]; }
    return this.dom;
  }
  px(t) { const [a, b] = this.domain(), P = this.plot; return P.l + (t - a) / (b - a) * (this.w - P.l - P.r); }
  py(e) { const P = this.plot; return this.h - P.b - (e - 200) / 3700 * (this.h - P.t - P.b); }
  frame() {
    const date = new Date(this.time()), sn = sun(date), r = this.rect(), p = this.p, fade = smooth(clamp((p - .12) / .5, 0, 1));
    this.box.dataset.view = p < .1 ? 'land' : p > .9 ? 'section' : 'move';
    if (fade < 1) this.relief.draw(this.w, this.h, r, sn, date.getMonth());
    this.relief.c.style.opacity = 1 - fade;
    this.box.classList.toggle('is-day', sn.alt > 10);
    for (const q of this.pins) {
      const t = this.at(q.s), k = smooth(clamp((p - .10 - (q.s.elev / 4000) * .22) / .55, 0, 1));
      let x = r.x + q.s.x * r.w, y = r.y + q.s.y * r.h; if (k > 0 && has(t)) { x = lerp(x, this.px(t), k); y = lerp(y, this.py(q.s.elev), k); }
      const hide = !has(t) && (p > .1 || q.s.silent); const on = !hide && x > -40 && x < this.w + 40;
      if (on !== q.on) { q.el.style.visibility = on ? 'visible' : 'hidden'; q.on = on; }
      if (on) { q.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; q.x = x; q.y = y; }
      const v = has(t) ? Math.round(t * 10) / 10 : null; if (v !== q.v) { q.v = v; q.val.textContent = deg(v); q.dot.style.background = tColor(v); }
    }
    this.drawAxes(smooth(clamp((p - .5) / .4, 0, 1)));
    const Z = this.zoomed(); if (Z !== this.zd) { this.zd = Z; this.stage.classList.toggle('is-zoom', Z); }
    const L = $('#lead'), B = $('#leadB'), o = (1 - smooth(clamp(p / .22, 0, 1))) * (1 - clamp((this.cam.z - 1) / .35, 0, 1)), b = smooth(clamp((p - .6) / .3, 0, 1));
    L.style.opacity = o; L.style.visibility = o ? 'visible' : 'hidden'; B.style.opacity = b; B.style.visibility = b ? 'visible' : 'hidden';
    clearTimeout(this.late); if (!this.placed || performance.now() - this.placed > 90) this.place(); else this.late = setTimeout(() => this.place(), 110);
    this.head(date);
  }
  // Подписи без наложений: сначала крупные и крайние станции, остальные видны точкой
  place() {
    this.placed = performance.now(); const land = this.p < .5, used = [], v = this.pins.filter((q) => q.on && has(q.v));
    if (!v.length) return; const by = [...v].sort((a, b) => a.v - b.v), ends = new Set([by[0], by[by.length - 1]]);
    if (!v[0].w) v.forEach((q) => { q.w = q.lab.offsetWidth; q.h = q.lab.offsetHeight; });
    const hit = (b, me) => used.some((u) => u.q !== me && !(b[2] < u[0] || b[0] > u[2] || b[3] < u[1] || b[1] > u[3]));
    v.forEach((q) => { const b = [q.x - 5, q.y - 5, q.x + 5, q.y + 5]; b.q = q; used.push(b); });
    const top = land ? (this.small ? this.h * .36 : 0) : 0, rank = (q) => (q.s === this.focus ? -2 : ends.has(q) ? -1 : q.prio);
    v.sort((a, b) => rank(a) - rank(b)).forEach((q) => {
      let ok = ''; if (q.y > top && !(this.focus && q.s === this.focus)) for (const side of ['r', 'l']) {
        const x = side === 'r' ? q.x + 9 : q.x - 9 - q.w, b = [x - 3, q.y - q.h / 2 - 1, x + q.w + 3, q.y + q.h / 2 + 1];
        if (b[0] > 6 && b[2] < this.w - 6 && b[3] < (this.focus ? this.h * .39 : this.h - (this.small ? 150 : 84)) && !hit(b, q)) { b.q = null; used.push(b); ok = side; break; }
      }
      if (q.side !== ok) { q.side = ok; q.el.dataset.side = ok; }
    });
  }
  drawAxes(o) {
    this.axes.style.opacity = o; if (!o) return; const key = `${this.w}|${this.h}|${Math.round(this.t * 8)}`; if (key === this.axKey) return; this.axKey = key;
    const [a, b] = this.domain(), P = this.plot, R = this.w - P.r, B = this.h - P.b; let s = '';
    for (const e of [500, 1000, 1500, 2000, 2500, 3000, 3500]) { if (this.small && e % 1000) continue; const y = this.py(e); s += `<line x1="${P.l}" x2="${R}" y1="${y}" y2="${y}"/><text x="${P.l - 10}" y="${y + 4}" text-anchor="end">${e}${e === 3500 || (this.small && e === 3000) ? ' м' : ''}</text>`; }
    for (let t = a; t <= b; t += this.small ? 10 : 5) s += `<text x="${this.px(t)}" y="${B + 24}" text-anchor="middle">${deg(t).replace(',0', '')}</text>`;
    if (a < 0 && b > 0) s += `<line class="zero" x1="${this.px(0)}" x2="${this.px(0)}" y1="${P.t - 10}" y2="${B + 6}"/>`;
    const low = this.st.filter((q) => q.elev < 900 && q.lat > 42.7).map((q) => this.at(q)).filter(has);
    if (low.length) { const m = low.reduce((x, y) => x + y, 0) / low.length, end = 3400; let e1 = end, t1 = m - 6.5 * (end - .65e3) / 1000; if (t1 < a) { e1 = 650 + (m - a) / 6.5 * 1000; t1 = a; }
      s += `<line class="lapse" x1="${this.px(m)}" y1="${this.py(650)}" x2="${this.px(t1)}" y2="${this.py(e1)}"/>`; }
    this.axes.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`); this.axes.innerHTML = s;
  }
  head(date) {
    const key = Math.round(this.t * 4); if (key === this.hk) return; this.hk = key;
    const L = new Date(+date + 6 * 36e5), now = this.t >= this.N - .01;
    $('#clockOut').textContent = now ? 'Сейчас' : `${L.getUTCDate()} ${MON_GEN[L.getUTCMonth()]}, ${pad2(L.getUTCHours())}:00`;
    const v = this.st.map((s) => ({ s, t: this.at(s) })).filter((o) => has(o.t)); if (!v.length) return;
    const north = v.filter((o) => o.s.lat > 42.3), low = north.filter((o) => o.s.elev < 900), high = north.filter((o) => o.s.elev > 2100), avg = (a) => a.reduce((x, y) => x + y.t, 0) / a.length;
    const lo = low.reduce((a, b) => (b.t < a.t ? b : a)), hi = high.reduce((a, b) => (b.t > a.t ? b : a)), diff = avg(high) - avg(low);
    const min = v.reduce((a, b) => (b.t < a.t ? b : a)), max = v.reduce((a, b) => (b.t > a.t ? b : a)), E = (o) => `${o.s.name}, ${o.s.elev}${NB}м`;
    const inv = diff > 0, set = (q, x) => { const e = $(q); if (e.textContent !== x) e.textContent = x; };
    set('#leadTitle', inv ? 'В горах теплее, чем в степи' : `От ${deg(min.t)} до ${deg(max.t)}`);
    set('#leadText', inv ? `${E(hi)}: ${deg(hi.t)}. ${E(lo)}: ${deg(lo.t)}. Холодный воздух стёк в низины и застоялся.` : `Холоднее всего ${E(min)}, теплее всего ${E(max)}.`);
    set('#secTitle', inv ? 'Холод осел внизу' : 'Чем выше, тем холоднее');
    set('#secText', inv ? `Обычно каждый километр вверх отнимает 6,5°, это пунктир. Сейчас станции выше 2100${NB}м в среднем на ${deg(diff)} теплее равнинных к северу от хребтов.` : `Обычно каждый километр вверх отнимает 6,5°, это пунктир. Станции правее него теплее, чем положено на их высоте.`);
  }
  // Полоса времени, окрашенная настоящим светом этих суток
  shade() {
    const c = $('#daylight'), w = Math.max(60, c.clientWidth | 0); c.width = w; c.height = 1; const x = c.getContext('2d');
    for (let i = 0; i < w; i++) { const s = sky(sun(new Date(this.time(i / (w - 1) * this.N * .9999))).alt); x.fillStyle = css(s.hor); x.fillRect(i, 0, 1, 1); }
  }
  play(from, ms) {
    this.playing = true; $('#time').classList.add('is-on'); $('#play').setAttribute('aria-label', 'Остановить'); const t0 = performance.now(), dur = ms * (this.N - from) / this.N, clock = $('#clock');
    const step = (n) => { if (!this.playing) return; const k = clamp((n - t0) / dur, 0, 1); this.t = lerp(from, this.N, k < 1 ? k - .06 * Math.sin(2 * Math.PI * k) : 1); clock.value = this.t; this.touch(); if (k < 1) requestAnimationFrame(step); else { this.stop(); this.place(); } };
    requestAnimationFrame(step);
  }
  stop() { this.playing = false; $('#time').classList.remove('is-on'); $('#play').setAttribute('aria-label', 'Проиграть двое суток'); this.touch(); }
}
