export const MON = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
export const MON_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
export const DOW = ['вс','пн','вт','ср','чт','пт','сб'];
export const $ = (s, r = document) => r.querySelector(s);
export const has = (v) => v !== null && v !== undefined && !Number.isNaN(v);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const pad2 = (n) => String(n).padStart(2, '0');
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const NB = '\u00a0';
export function num(v, d = 1) { return has(v) ? Math.abs(v).toFixed(d).replace('.', ',') : '—'; }
export function deg(v, plus = false) {
  if (!has(v)) return '—';
  const r = Math.round(v * 10) / 10;
  return (r < 0 ? '−' : r > 0 && plus ? '+' : '') + num(r) + '°';
}
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Температурная шкала с жёсткой границей на 0°: ниже только холодные тона, выше зелёные и тёплые.
const COLD = [[-36, 0x3a1a63], [-26, 0x5b3aa6], [-17, 0x3f57cb], [-9, 0x2b82dc], [-3, 0x46a9ea], [0, 0x86cdf3]];
const WARM = [[0, 0x2fae7b], [7, 0x74b84a], [14, 0xc3b52f], [20, 0xeba028], [27, 0xe8702a], [34, 0xcf3a2c], [42, 0x8f1c2c]];
export function tRGB(t) {
  const S = t < 0 ? COLD : WARM;
  let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++;
  const [a, ca] = S[i], [b, cb] = S[i + 1], f = clamp((t - a) / (b - a), 0, 1);
  return [16, 8, 0].map((s) => Math.round(lerp((ca >> s) & 255, (cb >> s) & 255, f)));
}
export const tColor = (t) => has(t) ? `rgb(${tRGB(t).join(' ')})` : 'var(--mute)';
export const scaleStops = (lo, hi) => {
  const pts = [lo, hi, ...COLD.map((c) => c[0]), ...WARM.map((c) => c[0])].filter((t) => t >= lo && t <= hi && t !== 0);
  const out = [...new Set(pts)].sort((a, b) => a - b).map((t) => [t, tColor(t)]);
  if (lo < 0 && hi > 0) { const i = out.findIndex((o) => o[0] > 0); out.splice(i, 0, [0, tColor(-1e-6)], [0, tColor(0)]); }
  return out;
};

// Положение Солнца (NOAA, упрощённо): азимут от севера по часовой и высота, градусы
export function sun(date, lat = 42.4, lon = 76.2) {
  const r = Math.PI / 180, d = date / 864e5 + 2440587.5 - 2451545, g = (357.529 + .98560028 * d) * r;
  const q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * r - ra, p = lat * r;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(h));
  return { alt: alt / r, az: ((az / r) + 360) % 360 };
}

export const MON_SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
export const plural = (n, a, b, c) => { const x = Math.abs(n) % 100, y = x % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };
export const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
// Округление как в сборщике: половина вверх, до десятых
export const r1 = (v) => (has(v) ? Math.floor(v * 10 + .5 + 1e-9) / 10 : null);
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const DARK = lum([10, 24, 38]);
// Цвет цифр поверх температурной заливки: тот, у которого контраст выше
export const tInk = (t) => { if (!has(t)) return 'inherit'; const l = lum(tRGB(t)); return 1.05 / (l + .05) >= (l + .05) / (DARK + .05) ? '#fff' : '#0a1826'; };
// Мягкая заливка: цвет задаёт фон, цифры всегда одним цветом текста
export const tFill = (t) => (has(t) ? `--t:${tColor(t)}` : '');
// Глубокая шкала для белых цифр на карте и цветных цифр на светлом фоне: контраст с белым не ниже 4,5
const DCOLD = [[-36, 0x3a1a63], [-26, 0x5437a0], [-17, 0x3a50c4], [-9, 0x1f66c6], [-3, 0x1574bd], [0, 0x127cab]], DWARM = [[0, 0x17805a], [7, 0x4a7f22], [14, 0x857010], [20, 0xa8630a], [27, 0xc04c12], [34, 0xbb2f24], [42, 0x8f1c2c]];
const pick = (S, t) => { let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++; const [a, ca] = S[i], [b, cb] = S[i + 1], f = clamp((t - a) / (b - a), 0, 1); return [16, 8, 0].map((s) => Math.round(lerp((ca >> s) & 255, (cb >> s) & 255, f))); };
export const tDeep = (t) => (has(t) ? `rgb(${pick(t < 0 ? DCOLD : DWARM, t).join(' ')})` : 'var(--mute)');
const tPale = (t) => { const c = tRGB(t), n = lum([8, 17, 29]); let k = 0; while (k < 1 && (lum(c.map((v) => lerp(v, 255, k))) + .05) / (n + .05) < 6.5) k += .06; return `rgb(${c.map((v) => Math.round(lerp(v, 255, k))).join(' ')})`; };
// Число в цвет температуры для обеих тем
export const tNum = (t, s) => (has(t) ? `<span class="tn" style="--l:${tDeep(t)};--d:${tPale(t)}">${s}</span>` : '—');
export const ago = (utc) => { const m = Math.round((Date.now() - (typeof utc === 'number' ? utc : Date.parse(utc))) / 6e4); return m < 60 ? `${Math.max(m, 1)} мин назад` : m < 48 * 60 ? `${Math.round(m / 60)} ч назад` : `${Math.round(m / 1440)} дн. назад`; };
export function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export const WIND = { 'С': 180, 'ССВ': 202, 'СВ': 225, 'ВСВ': 247, 'В': 270, 'ВЮВ': 292, 'ЮВ': 315, 'ЮЮВ': 337, 'Ю': 0, 'ЮЮЗ': 22, 'ЮЗ': 45, 'ЗЮЗ': 67, 'З': 90, 'ЗСЗ': 112, 'СЗ': 135, 'ССЗ': 157 };
export const windText = (dir, v) => (!has(v) ? null : v === 0 || dir === 'штиль' ? 'Штиль' : `${dir ? dir + ' ' : ''}${num(v, v % 1 ? 1 : 0)}${NB}м/с`);
export function skyText(c, phen) {
  const p = [...new Set((phen || '').replace(/(небо (?:не )?видно) /, '$1, ').replace(/[{}]/g, ',').split(',').map((x) => x.trim()).filter(Boolean))].join(', '); if (p) return cap(p);
  if (!c || c === 'н/о') return null; if (/ясно|^0\//.test(c)) return 'Ясно';
  const m = /^(\d+)\//.exec(c); return m ? (+m[1] >= 9 ? 'Пасмурно' : +m[1] >= 5 ? 'Облачно' : 'Малооблачно') : cap(c.replace(/\[.*?\]|[{}]/g, '').trim() || 'нет данных');
}
