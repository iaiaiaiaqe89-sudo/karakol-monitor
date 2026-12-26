import { reduced } from './util.js';

// Всё движение сайта в одном месте. Правило одно: новое состояние начинается с того, что сейчас на экране,
// поэтому любое действие можно перебить следующим, не дожидаясь конца.
export const EASE = 'cubic-bezier(.32,.72,0,1)';
export const calm = () => reduced.matches || document.hidden;
const root = document.documentElement, out = (t) => 1 - (1 - t) ** 4;
function tween(ms, draw, end) {
  let id = 0; const t0 = performance.now(), step = (n) => { const t = Math.min(1, Math.max(0, (n - t0) / ms)); draw(out(t)); if (t < 1) id = requestAnimationFrame(step); else if (end) end(); };
  draw(0); id = requestAnimationFrame(step); return () => cancelAnimationFrame(id);
}

// ---- переход между разделами: снимок старой страницы уходит, новая уже живая ----
let turnNow = null;
const main = document.querySelector('#main'), sheet = (on) => { main.style.viewTransitionName = on ? 'sheet' : ''; };
// rise: лист станции поднимается над рельефом, drop: уходит обратно вниз, next и prev: соседний раздел справа или слева
export function turn(kind, change) {
  if (!document.startViewTransition || calm()) return change();
  root.dataset.turn = kind; sheet(kind === 'drop'); const t = document.startViewTransition(async () => { await change(); sheet(kind === 'rise'); }); turnNow = t;
  const done = () => { if (turnNow === t) { turnNow = null; delete root.dataset.turn; sheet(false); } }; t.finished.then(done, done); t.ready.catch(() => {}); return t.updateCallbackDone;
}

// ---- замена содержимого целиком: старое гаснет на месте, новое выезжает с нужной стороны ----
export function swap(box, fill, dir = 0) {
  box.querySelectorAll(':scope>.gh').forEach((g) => g.remove()); if (calm() || !box.firstChild) { fill(); return; }
  const g = document.createElement('div'); g.className = 'gh'; g.inert = true; g.setAttribute('aria-hidden', 'true'); g.append(...box.childNodes); g.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id')); g.querySelectorAll('.pre').forEach(still);
  const y = scrollY; fill(); g.style.top = `${scrollY - y}px`; const now = [...box.children]; box.append(g);
  leave(g, dir, () => g.remove()); now.forEach((e) => enter(e, dir));
}
export const leave = (e, dir, end) => { const a = e.animate([{ opacity: 1 }, { opacity: 0, transform: `translateX(${-14 * dir}px)` }], { duration: 170, easing: 'ease-in', fill: 'forwards' }); a.onfinish = () => { end(); a.cancel(); }; return a; };
export const enter = (e, dir) => e.animate([{ opacity: 0, transform: `translateX(${26 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 60, easing: EASE, fill: 'backwards' });

// ---- обновление на месте: совпавшие элементы остаются теми же, и полоски, цвета, подложки доезжают сами ----
const key = (n) => (n.nodeType === 1 ? n.id || n.dataset.k || '' : ''), shape = (n) => (n.nodeType === 1 ? n.nodeName + (n.getAttribute('class') || '').replace(/\b(pre|go)\b/g, '').trim().split(' ')[0] : n.nodeType), skip = (n) => n.nodeType === 1 && n.classList.contains('gh');
const TEXT = 'h1,h2,h3,p,dd,dt,li,label,button,figcaption';
export function patch(box, html, quick) {
  if (!box.firstChild) { box.innerHTML = html; return; }
  box.querySelectorAll('.gh').forEach((g) => g.remove());
  const t = document.createElement('template'); t.innerHTML = html; if (quick || calm() || !box.offsetParent) { sync(box, t.content, null); return; } const fx = { text: new Map(), rows: new Set(), add: [], pos: new Map() }, tops = [...box.children].map((e) => [e, e.getBoundingClientRect().top]);
  // Где стояло то, что может исчезнуть: убранное гаснет на своём месте, а не пропадает
  for (const e of box.querySelectorAll('section,div,ol,ul,li,p,h2,h3,dl,a,nav')) if (e.offsetParent && !e.closest('table,svg')) fx.pos.set(e, [e.offsetLeft, e.offsetTop, e.getBoundingClientRect().width, e.offsetParent]);
  sync(box, t.content, fx);
  // Блоки ниже сдвигаются плавно, если выше стало больше или меньше строк
  for (const [e, y] of tops) if (e.isConnected) { const d = y - e.getBoundingClientRect().top; if (Math.abs(d) > 1 && Math.abs(d) < innerHeight) e.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 420, easing: EASE }); }
  for (const [e, g] of fx.text) if (e.isConnected) { if (g) { e.before(g); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).onfinish = () => g.remove(); } e.animate([{ opacity: 0 }, {}], { duration: 320, delay: 70, easing: 'ease-out', fill: 'backwards' }); }
  let i = 0; for (const r of fx.rows) if (r.isConnected) r.animate([{ opacity: .15 }, {}], { duration: 340, delay: Math.min(i++, 24) * 9, easing: 'ease-out', fill: 'backwards' });
  for (const e of fx.add) if (e.isConnected) e.animate([{ opacity: 0 }, {}], { duration: 380, delay: 60, easing: 'ease-out', fill: 'backwards' });
}
function sync(a, b, fx) {
  const A = [...a.childNodes].filter((n) => !skip(n)), keyed = new Map(A.filter(key).map((n) => [key(n), n])), used = new Set(); let i = 0, cur = A[0] || null;
  for (const n of [...b.childNodes]) {
    let o = null; const k = key(n); if (k) o = keyed.get(k) || null; else { while (i < A.length && (used.has(A[i]) || key(A[i]))) i++; o = A[i] || null; }
    if (o && (used.has(o) || shape(o) !== shape(n))) o = null; if (o) { used.add(o); if (!k) i++; }
    const put = o || n; if (!o) { mark(a, fx); if (fx && n.nodeType === 1 && !(a.closest && a.closest('tr'))) fx.add.push(n); }
    if (put !== cur) a.insertBefore(put, cur); else { cur = cur.nextSibling; while (cur && skip(cur)) cur = cur.nextSibling; }
    if (o) update(o, n, fx);
  }
  for (const n of A) if (!used.has(n) && n.parentNode === a) { mark(a, fx); if (!bye(n, fx)) n.remove(); }
}
function bye(n, fx) {
  const p = fx && n.nodeType === 1 && fx.pos.get(n); if (!p || n.parentElement.closest('.gh') || fx.text.has(n.parentElement)) return false; if (getComputedStyle(n.parentElement).position === 'static' && n.parentElement.contains(p[3])) return false;
  n.removeAttribute('id'); n.classList.add('gh'); n.inert = true; n.setAttribute('aria-hidden', 'true'); n.style.cssText += `;position:absolute;margin:0;left:${p[0]}px;top:${p[1]}px;width:${p[2] + 1}px;pointer-events:none`;
  n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).onfinish = () => n.remove(); return true;
}
function update(o, n, fx) {
  if (o.nodeType !== 1) { if (o.data !== n.data) { if (!fx || !roll(o, n.data)) { mark(o.parentElement, fx); stopRoll(o); o.data = n.data; } } return; }
  for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name) && !(name === 'style' && o.hasAttribute('data-th')) && name !== 'data-set') o.removeAttribute(name);
  if (o.nodeName === 'OPTION') o.selected = n.hasAttribute('selected'); if (o.nodeName === 'INPUT') o.checked = n.hasAttribute('checked');
  if (!o.hasAttribute('data-own')) sync(o, n, fx);
}
function mark(e, fx) {
  if (!fx || !e || !e.closest) return; const r = e.closest('tr'); if (r) { fx.rows.add(r); return; } const p = e.closest(TEXT); if (!p || fx.text.has(p) || p.closest('svg')) return;
  const g = p.cloneNode(true); g.className += ' gh'; g.removeAttribute('id'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.style.cssText += `;position:absolute;margin:0;left:${p.offsetLeft}px;top:${p.offsetTop}px;width:${Math.ceil(p.getBoundingClientRect().width) + 1}px;pointer-events:none`; fx.text.set(p, p.nodeName === 'BUTTON' || p.nodeName === 'LI' ? null : g);
}
// Крупные числа докручиваются до нового значения
const NUM = /^([+−]?)(\d+(?:,\d+)?)(\D*)$/, rolls = new WeakMap(), parse = (s) => { const m = NUM.exec(s.trim()); return m && { v: +m[2].replace(',', '.') * (m[1] === '−' ? -1 : 1), d: (m[2].split(',')[1] || '').length, plus: m[1] === '+', tail: m[3] }; };
const stopRoll = (n) => { const s = rolls.get(n); if (s) s(); rolls.delete(n); };
export function roll(node, to) {
  const p = node.parentElement; if (!p || !p.closest('[data-roll]') || p.closest('tr')) return false; const a = parse(node.data), b = parse(to); if (!a || !b || a.tail.trim() !== b.tail.trim() || calm()) return false; stopRoll(node);
  rolls.set(node, tween(620, (t) => { const v = a.v + (b.v - a.v) * t, r = Math.abs(v).toFixed(b.d); node.data = `${+r === 0 ? '' : v < 0 ? '−' : a.plus || b.plus ? '+' : ''}${r.replace('.', ',')}${b.tail}`; }, () => { node.data = to; rolls.delete(node); })); return true;
}

// ---- перестановка: строки едут на новые места, а не перескакивают ----
export function flip(box, sel, change) {
  if (calm()) return change(); const id = (e) => e.dataset.k || e.dataset.d || e.getAttribute('href'), H = innerHeight, was = new Map();
  for (const e of box.querySelectorAll(sel)) was.set(id(e), e.getBoundingClientRect());
  change(); let i = 0;
  for (const e of box.querySelectorAll(sel)) {
    const a = was.get(id(e)), r = e.getBoundingClientRect(); if (r.bottom < -60 || r.top > H + 60) { if (!a || a.bottom < 0 || a.top > H) continue; }
    if (!a) { e.animate([{ opacity: 0 }, {}], { duration: 300, delay: 80, fill: 'backwards' }); continue; } const lim = (v) => Math.max(-H, Math.min(H, v)), dx = a.left - r.left, dy = lim(a.top - r.top); if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    e.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 460, delay: Math.min(i++, 20) * 5, easing: EASE, fill: 'backwards' });
  }
}
// Блок меняет высоту плавно
export function grow(box, change) {
  if (calm()) return change(); const a = box.offsetHeight; change(); const b = box.offsetHeight; if (Math.abs(a - b) < 2) return;
  box.animate([{ height: `${a}px`, overflow: 'clip' }, { height: `${b}px`, overflow: 'clip' }], { duration: Math.min(620, 320 + Math.abs(b - a) * .25), easing: EASE });
}

// ---- подложка переключателей переезжает к выбранному пункту. Следит сама за любой группой с data-th ----
const last = new Map(), ON = '[aria-pressed=true],[aria-selected=true],[aria-current=page]'; let due = 0;
export function thumbs() {
  due = 0; for (const g of document.querySelectorAll('[data-th]')) {
    if (!g.offsetParent && getComputedStyle(g).position !== 'fixed') continue; const e = [...g.querySelectorAll(ON)].find((q) => q.offsetWidth), n = g.dataset.th; if (!e) { g.style.setProperty('--o', 0); continue; }
    const r = [e.offsetLeft, e.offsetWidth], was = last.get(n); if (!g.hasAttribute('data-set')) { const w = was && !calm() ? was : r; g.style.setProperty('--x', `${w[0]}px`); g.style.setProperty('--w', w[1]); void g.offsetWidth; g.setAttribute('data-set', ''); }
    g.style.setProperty('--x', `${r[0]}px`); g.style.setProperty('--w', r[1]); g.style.setProperty('--o', 1); last.set(n, r);
  }
}
const plan = () => { if (!due) due = requestAnimationFrame(thumbs); }, mo = new MutationObserver(plan);
for (const s of ['#main', '.top', '.tabs', '#search']) mo.observe(document.querySelector(s), { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current', 'hidden', 'open'] });
addEventListener('resize', plan, { passive: true }); document.fonts.ready.then(plan);

// ---- появление: график рисуется, когда до него долистали ----
// Сыграло один раз и снято, иначе браузер повторит рисование при каждом возврате на вкладку
const still = (q) => q.classList.remove('pre', 'go');
const io = new IntersectionObserver((a) => a.forEach((e) => { if (e.isIntersecting) { const q = e.target; q.classList.add('go'); io.unobserve(q); setTimeout(() => still(q), 2400); } }), { rootMargin: '0px 0px -8% 0px' });
export function watch(e) { if (!e || calm()) return; [...e.children].forEach((c, i) => c.style && c.style.setProperty('--i', Math.min(i, 30))); e.classList.add('pre'); io.observe(e); }

// ---- графики: столбики, линии и подписи перетекают из старого положения в новое ----
const GEO = { rect: ['x', 'y', 'width', 'height'], circle: ['cx', 'cy', 'r'], line: ['x1', 'x2', 'y1', 'y2'], text: ['x', 'y'], path: ['d'] }, runs = new WeakMap();
function read(svg) { const m = new Map(), c = {}; svg.querySelectorAll('rect,circle,line,text,path').forEach((e) => { if (e.closest('defs,.bye') || e.classList.contains('hover') || e.classList.contains('cross')) return; const n = e.nodeName + (e.getAttribute('class') || '').split(' ')[0]; c[n] = (c[n] || 0) + 1; m.set(e.dataset.k || n + c[n], e); }); return m; }
const pts = (d) => d.replace(/[MZ]/g, '').split('L').map((q) => q.trim().split(/[ ,]+/).map(Number)), sample = (a, m) => Array.from({ length: m }, (_, j) => { const u = m > 1 ? j / (m - 1) * (a.length - 1) : 0, i = Math.min(a.length - 2, Math.floor(u)), f = u - i; return a.length < 2 ? a[0] : [a[i][0] + (a[i + 1][0] - a[i][0]) * f, a[i][1] + (a[i + 1][1] - a[i][1]) * f]; });
function between(a, b) {
  if (!a || !b || a.lastIndexOf('M') > 0 || b.lastIndexOf('M') > 0) return null; const Z = b.includes('Z'), B = pts(b); let A = pts(a); if (A.some((q) => q.length !== 2) || B.some((q) => q.length !== 2)) return null;
  if (A.length !== B.length) A = Z ? [...sample(A.slice(0, A.length / 2), B.length / 2), ...sample(A.slice(A.length / 2), B.length / 2)] : sample(A, B.length); return (t) => `M${B.map((q, i) => `${(A[i][0] + (q[0] - A[i][0]) * t).toFixed(1)} ${(A[i][1] + (q[1] - A[i][1]) * t).toFixed(1)}`).join('L')}${Z ? 'Z' : ''}`;
}
export function paint(box, html) {
  const stop = runs.get(box), old = box.querySelector(':scope>svg'); if (stop) stop(); runs.delete(box); const was = old && !calm() && box.offsetParent ? read(old) : null, w = old && old.getAttribute('width');
  box.innerHTML = html; const svg = box.firstElementChild; if (!svg || svg.nodeName !== 'svg') return null; if (!was) { watch(svg); return svg; } if (w !== svg.getAttribute('width')) return svg;
  const jobs = [], end = []; read(svg).forEach((e, k) => {
    const o = was.get(k); if (!o || o.nodeName !== e.nodeName) { e.animate([{ opacity: 0 }, {}], { duration: 360, delay: 120, fill: 'backwards' }); return; } was.delete(k);
    for (const n of GEO[e.nodeName]) { const a = o.getAttribute(n), b = e.getAttribute(n); if (a === b || b === null) continue; if (n === 'd') { const f = between(a, b); if (f) { jobs.push((t) => e.setAttribute('d', f(t))); end.push(() => e.setAttribute('d', b)); } else e.animate([{ opacity: 0 }, {}], { duration: 360, fill: 'backwards' }); } else { const p = +a, q = +b; jobs.push((t) => e.setAttribute(n, (p + (q - p) * t).toFixed(2))); end.push(() => e.setAttribute(n, b)); } }
  });
  was.forEach((e) => { e.classList.add('bye'); svg.append(e); e.animate([{ opacity: 0 }], { duration: 200, fill: 'forwards' }).onfinish = () => e.remove(); });
  if (jobs.length) runs.set(box, tween(600, (t) => { for (const j of jobs) j(t); }, () => { for (const f of end) f(); runs.delete(box); })); return svg;
}
