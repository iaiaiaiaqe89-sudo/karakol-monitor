import { clamp, deg, el, has, NB, num, scaleStops, tColor } from './util.js';
import { paint } from './motion.js';
export const small = (w) => w < 620;
const T0 = (t) => deg(t).replace(',0', '');
// Сетка всегда поверх заливок, а ноль поверх сетки: норма и размах не должны её закрывать
const grid = (lo, hi, st, x1, x2, Y) => { let g = ''; for (let t = Math.ceil(lo / st) * st; t <= hi; t += st) g += `<line data-k="g${t}" class="${t === 0 ? 'zero' : 'grid'}" x1="${x1}" x2="${x2}" y1="${Y(t)}" y2="${Y(t)}"/><text data-k="l${t}" x="${x1 - 8}" y="${Y(t) + 4}" text-anchor="end">${T0(t)}</text>`; return g; };

// Капсулы «минимум – максимум» с температурной заливкой; нормы, рекорды, осадки отдельной панелью
export function capsules(box, items, o = {}) {
  const W = box.clientWidth; if (!W) return null; const S = small(W), n = items.length, L = S ? 34 : 48, R = S ? 2 : 10, top = 14, TH = o.height || (S ? 270 : 360), RH = o.rain ? (S ? 60 : 84) : 0, H = top + TH + (RH ? RH + 34 : 0) + 30;
  const v = items.flatMap((d) => [d.lo, d.hi, d.mid, ...(o.norm ? [d.nLo, d.nHi] : []), ...(o.rec ? [d.recLo, d.recHi] : [])]).filter(has);
  if (!v.length) { box.innerHTML = '<p class="wait">Наблюдений пока нет.</p>'; return null; }
  const lo = Math.floor((Math.min(...v) - 1) / 5) * 5, hi = Math.ceil((Math.max(...v) + 1) / 5) * 5, bw = (W - L - R) / n, X = (i) => L + bw * (i + .5), Y = (t) => top + (hi - t) / (hi - lo) * TH, w = clamp(bw * .46, 4, o.wide || 15), id = `tg-${box.id}`;
  let g = '', mid = '';
  if (o.norm) { const a = items.map((d, i) => [X(i), d]).filter((q) => has(q[1].nLo) && has(q[1].nHi)); if (a.length > 1) { a[0][0] = L; a[a.length - 1][0] = W - R;
    g += `<path class="band" d="M${a.map(([x, d]) => `${x} ${Y(d.nHi)}`).join('L')}L${[...a].reverse().map(([x, d]) => `${x} ${Y(d.nLo)}`).join('L')}Z"/>`; mid = `<path class="nmean" d="M${a.map(([x, d]) => `${x} ${Y(d.nMid)}`).join('L')}"/>`; } }
  g += grid(lo, hi, hi - lo > 40 ? 10 : 5, L, W - R, Y) + mid;
  items.forEach((d, i) => { const x = X(i);
    const rec = (k, nu) => (o.rec && has(d[k]) ? `<line class="rec${nu ? ' nu' : ''}" data-k="${k}${i}" x1="${x - w / 2 - (nu ? 2 : 1)}" x2="${x + w / 2 + (nu ? 2 : 1)}" y1="${Y(d[k])}" y2="${Y(d[k])}"/>` : ''), recs = [['recHi', d.newHi], ['recLo', d.newLo]];
    g += recs.map(([k, nu]) => (nu ? '' : rec(k))).join('');
    if (has(d.lo) && has(d.hi)) { const a = Y(d.hi), b = Y(d.lo), h = Math.max(b - a, w); g += `<rect class="cap" data-k="c${i}" style="--i:${i}" x="${x - w / 2}" y="${(a + b) / 2 - h / 2}" width="${w}" height="${h}" rx="${w / 2}" fill="url(#${id})"/>`; }
    g += recs.map(([k, nu]) => (nu ? rec(k, true) : '')).join('');  // новый рекорд ложится поверх столбика
    if (has(d.mid)) g += has(d.lo) ? `<circle class="mean" data-k="m${i}" cx="${x}" cy="${Y(d.mid)}" r="${S ? 1.7 : 2.6}"/>` : `<circle data-k="m${i}" cx="${x}" cy="${Y(d.mid)}" r="${w / 2}" fill="${tColor(d.mid)}"/>`;
    if (!S || n < 14 || d.tick) g += `<text data-k="d${i}" x="${x}" y="${H - 8}" text-anchor="middle"${S && n === 12 ? ' style="font-size:11px"' : ''}>${d.label}</text>`; });
  if (RH) { const y0 = top + TH + 34 + RH, mx = Math.max(5, ...items.map((d) => d.rain || 0)); g += `<line class="grid" data-k="r0" x1="${L}" x2="${W - R}" y1="${y0}" y2="${y0}"/><text data-k="r1" x="${L - 8}" y="${y0 - RH + 4}" text-anchor="end">${num(mx, mx % 1 ? 1 : 0)}</text><text data-k="r2" x="${L - 8}" y="${y0 + 1}" text-anchor="end">мм</text>`;
    items.forEach((d, i) => { if (d.rain > 0) { const h = Math.max(2, d.rain / mx * RH); g += `<rect class="rain" data-k="p${i}" style="--i:${i}" x="${X(i) - w / 2}" y="${y0 - h}" width="${w}" height="${h}" rx="${Math.min(3, w / 3)}"/>`; } }); }
  const stops = scaleStops(lo, hi).map(([t, c]) => `<stop offset="${((hi - t) / (hi - lo)).toFixed(4)}" stop-color="${c}"/>`).reverse().join('');
  const svg = paint(box, `<svg width="${W}" height="${H}" role="img" aria-label="${o.title || ''}"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${top}" y2="${top + TH}">${stops}</linearGradient></defs><rect class="hover" y="${top}" height="${H - top - 26}" width="${bw}" rx="4"/>${g}</svg>`);
  const hv = svg.querySelector('.hover'), at = (e) => clamp(Math.floor((e.clientX - svg.getBoundingClientRect().left - L) / bw), 0, n - 1);
  const mark = (i) => { hv.style.transform = `translateX(${L + bw * i}px)`; hv.classList.add('on'); };
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { const i = at(e); mark(i); o.pick(i, 'hover'); } }); svg.addEventListener('click', (e) => { const i = at(e); mark(i); o.pick(i, 'tap'); });
  return mark;
}

// Столбики по годам: отклонения от нормы (temp) или суммы (precip)
export function years(box, data, norm, kind, now, say) {
  const W = box.clientWidth, S = small(W), H = S ? 220 : 300, L = S ? 34 : 48, y0 = data[0][0], y1 = Math.max(now, data[data.length - 1][0]), bw = (W - L) / (y1 - y0 + 1), P = kind === 'precip'; let g = '';
  const mx = P ? Math.ceil(Math.max(...data.map((q) => q[1])) / 10) * 10 || 10 : Math.ceil(Math.max(1, ...data.map((q) => q[1] - norm))), mn = P ? 0 : Math.ceil(Math.max(1, ...data.map((q) => norm - q[1]))), k = P ? (H - 40) / mx : (H - 44) / (mx + mn), mid = P ? H - 28 : 8 + mx * k;
  g += `<line class="zero" x1="${L}" x2="${W}" y1="${mid}" y2="${mid}"/>` + (P ? `<text x="${L - 8}" y="16" text-anchor="end">${mx}</text><text x="${L - 8}" y="${mid + 1}" text-anchor="end">мм</text>` : `<text x="${L - 8}" y="${mid + 4}" text-anchor="end">0</text><text x="${L - 8}" y="14" text-anchor="end">+${mx}°</text><text x="${L - 8}" y="${H - 32}" text-anchor="end">−${mn}°</text>`);
  data.forEach(([y, t]) => { const d = P ? t : t - norm, h = Math.max(1.5, Math.abs(d) * k); g += `<rect data-y="${y}" data-k="y${y}" style="--i:${(y - y0) * 100 / (y1 - y0 + 1) | 0}" class="${P ? 'rain' : d < 0 ? 'neg' : 'pos'}${y === now ? ' me' : ''}" x="${L + (y - y0) * bw + bw * .1}" y="${!P && d < 0 ? mid : mid - h}" width="${bw * .8}" height="${h}" rx="${Math.min(2, bw / 4)}"/>`; });
  if (P && has(norm)) g += `<line class="normline" x1="${L}" x2="${W}" y1="${mid - norm * k}" y2="${mid - norm * k}"/>`;
  const st = (y1 - y0) / (S ? 4 : 8) > 15 ? 20 : 10; for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) { const x = L + (y - y0 + .5) * bw; if (x < W - 16) g += `<text data-k="x${y}" x="${x}" y="${H - 6}" text-anchor="middle">${y}</text>`; }
  paint(box, `<svg class="ybars" width="${W}" height="${H}" role="img" aria-label="Значения по годам">${g}</svg>`);
  const pick = (y) => { box.querySelectorAll('.on').forEach((r) => r.classList.remove('on')); const r = box.querySelector(`[data-y="${y}"]`); if (r) r.classList.add('on'); say(y); };
  const at = (e) => pick(clamp(y0 + Math.floor((e.clientX - box.getBoundingClientRect().left - L) / bw), y0, y1)), svg = box.firstChild;
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') at(e); }); svg.addEventListener('click', at); pick(data[data.length - 1][0]);
}

// Линии нескольких рядов с подписями у концов. series: [{name,color,values}]
export function lines(box, series, labels, o = {}) {
  const W = box.clientWidth, S = small(W), H = o.height || (S ? 260 : 360), L = S ? 36 : 48, R = o.right ?? (S ? 78 : 130), T = 12, B = 30, n = labels.length, v = [...series.flatMap((s) => s.values), ...(o.extent || [])].filter(has); if (!v.length) { box.innerHTML = '<p class="wait">Наблюдений пока нет.</p>'; return; }
  const lo = Math.floor((Math.min(...v) - 1) / 5) * 5, hi = Math.ceil((Math.max(...v) + 1) / 5) * 5, X = (i) => L + (W - L - R) * i / Math.max(1, n - 1), Y = (t) => T + (hi - t) / (hi - lo) * (H - T - B); let g = o.under ? o.under(X, Y) : '';
  g += grid(lo, hi, hi - lo > 40 ? 10 : 5, L, W - R, Y);
  const step = Math.ceil(n / (S ? 5 : 12)); labels.forEach((l, i) => { if (o.tick ? o.tick(i) : i % step === 0) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${l}</text>`; });
  const ends = []; series.forEach((s) => { let d = '', pen = false, last = -1; s.values.forEach((t, i) => { if (has(t)) { d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(t).toFixed(1)}`; pen = true; last = i; } else pen = false; }); g += `<path class="line" data-k="s${s.id || s.name}" pathLength="1" d="${d}" style="stroke:${s.color}"/>`; if (last >= 0) ends.push({ s, x: X(last), y: Y(s.values[last]), ly: Y(s.values[last]) }); });
  ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + 16);
  const ex = Math.max(...ends.map((e) => e.x)) + 10; for (const e of ends) g += `<circle data-k="e${e.s.id || e.s.name}" cx="${e.x}" cy="${e.y}" r="4" style="fill:${e.s.color}" class="dot"/><text class="end" data-k="n${e.s.id || e.s.name}" x="${ex}" y="${e.ly + 4}">${e.s.name}</text>`;
  const svg = paint(box, `<svg width="${W}" height="${H}" role="img" aria-label="${o.title || ''}">${g}<line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}"/></svg>`); if (!o.pick) return;
  const c = svg.querySelector('.cross'), at = (e) => { const i = clamp(Math.round((e.clientX - svg.getBoundingClientRect().left - L) / ((W - L - R) / Math.max(1, n - 1))), 0, n - 1); c.style.transform = `translateX(${X(i)}px)`; c.classList.add('on'); o.pick(i); };
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') at(e); }); svg.addEventListener('click', at);
}
// Ход температуры за сутки или двое: одна линия своего цвета, крайние значения подписаны прямо на ней
export function spark(box, v, o = {}) {
  const W = box.clientWidth, H = o.height || 96, n = v.length, ok = v.filter(has); if (!W || ok.length < 3) { box.innerHTML = ''; return; } const lo = Math.min(...ok), hi = Math.max(...ok), w = Math.max(hi - lo, 3), T = 20, B = o.labels ? 38 : 20, X = (i) => 6 + (W - 12) * i / (n - 1), Y = (t) => T + (hi - t) / w * (H - T - B), id = `sg-${box.id}`;
  const p = v.map((t, i) => (has(t) ? [X(i), Y(t)] : null)).filter(Boolean), at = (t, up) => { const i = v.indexOf(t), x = X(i); return `<circle class="sd" data-k="d${up}" cx="${x}" cy="${Y(t)}" r="3.5" fill="${tColor(t)}"/><text class="sv" data-k="v${up}" x="${clamp(x, 18, W - 18)}" y="${Y(t) + (up ? -9 : 18)}" text-anchor="middle">${deg(t)}</text>`; };
  const st = scaleStops(lo - .01, hi + .01).map(([t, c]) => `<stop offset="${clamp((hi - t) / (hi - lo || 1), 0, 1).toFixed(4)}" stop-color="${c}"/>`).reverse().join(''), zero = lo < 0 && hi > 0 ? `<line class="zero" data-k="z" x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}"/>` : '';
  paint(box, `<svg class="spk" width="${W}" height="${H}" role="img" aria-label="${o.title || ''}"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${Y(hi)}" y2="${Y(lo) + .01}">${st}</linearGradient></defs>${zero}<path class="line" data-k="s" pathLength="1" d="M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}" style="stroke:url(#${id})"/>${at(hi, 1)}${lo < hi ? at(lo, 0) : ''}${(o.labels || []).map(([i, t], j) => `<text data-k="t${j}" x="${X(i)}" y="${H - 4}" text-anchor="${i <= 0 ? 'start' : i >= n - 1 ? 'end' : 'middle'}">${t}</text>`).join('')}</svg>`);
}
export { el, NB };
