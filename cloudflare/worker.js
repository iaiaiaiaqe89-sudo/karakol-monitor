/**
 * Cloudflare Worker — Live Weather Proxy + Exact Cron Trigger
 * for Climate Monitor (41 WMO stations: Issyk-Kul, Chuy, Talas, Jambyl & Almaty).
 *
 * Free tier: 100,000 requests/day + exact Cron Triggers.
 *
 * Endpoints:
 *   GET /live?station=36948&month=12&year=2026  -> live aggregated daily + 3-hourly archive JSON
 *   GET /health                                 -> { ok: true, stations: 41 }
 *
 * Optional Secrets (Worker Settings -> Variables and Secrets):
 *   GH_TOKEN  — GitHub Personal Access Token (fine-grained: Actions Read & Write on karakol-monitor)
 *               Used ONLY by the Cron Trigger (every 3 hours at minute :10) to trigger GitHub Actions
 *               on an exact schedule so the historical archive never misses a beat.
 */

const STATION_UTC_OFFSET = {
  // Иссык-Куль (KG, UTC+6)
  '36948': 6, '36934': 6, '36927': 6, '36944': 6, '38356': 6, '36954': 6, '36982': 6,
  // Бишкек и Чуй (KG, UTC+6)
  '38353': 6, '36911': 6, '38355': 6, '38224': 6, '38228': 6, '36914': 6, '38486': 6, '38358': 6, '38359': 6,
  // Талас (KG, UTC+6)
  '38345': 6, '38342': 6,
  // Жамбыл (юг, KZ, UTC+5)
  '38341': 5, '38229': 5, '38344': 5, '38343': 5, '38218': 5, '38222': 5,
  // Алматы и область (KZ, UTC+5)
  '36870': 5, '36875': 5, '36869': 5, '36873': 5, '36879': 5, '36889': 5, '36885': 5,
  '36838': 5, '36877': 5, '36874': 5, '36894': 5, '36899': 5, '36907': 5, '36953': 5,
  '36905': 5, '36821': 5, '36819': 5,
};
const ALLOWED_STATIONS = new Set(Object.keys(STATION_UTC_OFFSET));

const GH_REPO = 'iaiaiaiaqe89-sudo/karakol-monitor';
const GH_WORKFLOW = 'update.yml';
const GH_AWS_WORKFLOW = 'aws.yml';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; KGClimateMonitor/2.0)',
  'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9',
};

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function stripTags(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseFloatOrNull(s) {
  const clean = (s || '').trim().replace('+', '').replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function pad2(n) { return String(n).padStart(2, '0'); }

function roundHalfUp1(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const s = v < 0 ? -1 : 1;
  return (s * Math.floor(Math.abs(v) * 10 + 0.5 + 1e-9)) / 10;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseWeatherHtml(html, defaultYear) {
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1]);
  if (tables.length < 2) return [];

  const t0Rows = [...tables[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].slice(1).map((m) => m[1]);
  const t1Rows = [...tables[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].slice(1).map((m) => m[1]);
  if (!t0Rows.length || t0Rows.length !== t1Rows.length) return [];

  const rawItems = [];
  for (let i = 0; i < t0Rows.length; i++) {
    const c0 = [...t0Rows[i].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => stripTags(m[1]));
    const c1 = [...t1Rows[i].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => stripTags(m[1]));
    if (c0.length < 2 || c1.length < 18 || !c0[1].includes('.')) continue;
    const hr = parseInt(c0[0], 10);
    const [dd, mm] = c0[1].split('.').map((x) => parseInt(x, 10));
    if (!Number.isFinite(hr) || !Number.isFinite(dd) || !Number.isFinite(mm)) continue;
    rawItems.push({ mm, dd, hr, c1 });
  }
  if (!rawItems.length) return [];

  const monthsSeen = new Set(rawItems.map((x) => x.mm));
  const hasRollover = monthsSeen.has(12) && monthsSeen.has(1);

  const out = [];
  for (const { mm, dd, hr, c1 } of rawItems) {
    const yr = (hasRollover && mm === 12) ? defaultYear - 1 : defaultYear;
    const ms = Date.UTC(yr, mm - 1, dd, hr, 0, 0);
    if (!Number.isFinite(ms)) continue;
    out.push({
      ms,
      yr, mm, dd, hr,
      T: parseFloatOrNull(c1[5]),
      Td: parseFloatOrNull(c1[6]),
      rh: parseFloatOrNull(c1[7]),
      wdir: c1[0] || '',
      wspd: parseFloatOrNull(c1[1]),
      vis: c1[2] || '',
      phen: c1[3] || '',
      cloud: c1[4] || '',
      Po: parseFloatOrNull(c1[12]),
      Tmin: parseFloatOrNull(c1[13]),
      Tmax: parseFloatOrNull(c1[14]),
      R: parseFloatOrNull(c1[15]),
      S: parseFloatOrNull(c1[17]),
    });
  }
  return out;
}

async function fetchHtml(url) {
  const resp = await fetch(url, { headers: FETCH_HEADERS });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.text();
}

function fmtLocal(ms, offsetHrs = 6) {
  const d = new Date(ms + offsetHrs * 3600 * 1000);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function fmtUtcIso(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}Z`;
}

function aggregateMonth(sid, year, month, obs, nowMs) {
  const offsetHrs = STATION_UTC_OFFSET[sid] ?? 6;
  const lastDay = daysInMonth(year, month);
  const nowMet = new Date(nowMs + 6 * 3600 * 1000); // Meteorological day boundary is 18:00 UTC across KG & KZ
  const isCurrentMonth = (year === nowMet.getUTCFullYear() && month === (nowMet.getUTCMonth() + 1));
  const maxDay = isCurrentMonth ? Math.min(lastDay, nowMet.getUTCDate()) : lastDay;

  const tByMs = new Map();
  for (const o of obs) {
    if (o.T !== null) tByMs.set(o.ms, o.T);
  }

  const days = [];
  const validAvgs = [];
  let minPair = null;
  let maxPair = null;
  let totalPrecip = 0;

  for (let day = 1; day <= maxDay; day++) {
    const d0Ms = Date.UTC(year, month - 1, day, 0, 0, 0);
    const winStart = d0Ms - 6 * 3600 * 1000;
    const winEnd = d0Ms + 15 * 3600 * 1000;

    const sub = obs.filter((o) => o.ms >= winStart && o.ms <= winEnd);
    const tsRaw = sub.map((o) => o.T).filter((v) => v !== null);

    let tsForMean = [];
    if (tsRaw.length > 8) {
      tsForMean = tsRaw;
    } else {
      for (let step = 0; step < 8; step++) {
        const slotMs = winStart + step * 3 * 3600 * 1000;
        if (tByMs.has(slotMs)) {
          tsForMean.push(tByMs.get(slotMs));
        } else {
          const p = tByMs.get(slotMs - 3 * 3600 * 1000);
          const n = tByMs.get(slotMs + 3 * 3600 * 1000);
          if (p !== undefined && n !== undefined) tsForMean.push((p + n) / 2);
        }
      }
    }

    const sameDay = obs.filter((o) => o.yr === year && o.mm === month && o.dd === day);
    const tmins = [...tsRaw, ...sameDay.filter((o) => (o.hr === 3 || o.hr === 6) && o.Tmin !== null).map((o) => o.Tmin)];
    const dayTmaxs = sameDay.filter((o) => (o.hr === 15 || o.hr === 18) && o.Tmax !== null).map((o) => o.Tmax);
    const tmaxs = [...tsRaw, ...dayTmaxs];
    const p18 = tByMs.get(winStart);
    const p15 = tByMs.get(d0Ms - 9 * 3600 * 1000);
    if (dayTmaxs.length && p18 !== undefined && p15 !== undefined && p18 > Math.max(...dayTmaxs)) {
      tmaxs.push(p15);
    }

    const rNight = sameDay.find((o) => (o.hr === 3 || o.hr === 6) && o.R !== null);
    const rDay = sameDay.find((o) => (o.hr === 15 || o.hr === 18) && o.R !== null);
    const rSum = roundHalfUp1((rNight ? rNight.R : 0) + (rDay ? rDay.R : 0));

    const snows = sameDay.map((o) => o.S).filter((v) => v !== null);
    const snow = snows.length ? roundHalfUp1(Math.max(...snows)) : null;
    const isPartial = isCurrentMonth && day === nowMet.getUTCDate() && nowMs < winEnd;

    if (!tsRaw.length && !tmins.length && !tmaxs.length) {
      days.push({ day, tMin: null, tMean: null, tMax: null, precip: null, snow, obs: 0, partial: isPartial });
      continue;
    }

    const tMin = tmins.length ? roundHalfUp1(Math.min(...tmins)) : null;
    const meanSrc = tsForMean.length ? tsForMean : tsRaw;
    const tMean = meanSrc.length ? roundHalfUp1(meanSrc.reduce((a, b) => a + b, 0) / meanSrc.length) : null;
    const tMax = tmaxs.length ? roundHalfUp1(Math.max(...tmaxs)) : null;

    days.push({ day, tMin, tMean, tMax, precip: rSum, snow, obs: tsRaw.length, partial: isPartial });
    if (tMean !== null) validAvgs.push(tMean);
    if (tMin !== null && (!minPair || tMin < minPair.value)) minPair = { value: tMin, day };
    if (tMax !== null && (!maxPair || tMax > maxPair.value)) maxPair = { value: tMax, day };
    totalPrecip += rSum;
  }

  const monthObs = obs.filter((o) => o.yr === year && o.mm === month);
  let latestObs = null;
  if (monthObs.length) {
    const lo = monthObs[monthObs.length - 1];
    latestObs = {
      utc: `${lo.yr}-${pad2(lo.mm)}-${pad2(lo.dd)} ${pad2(lo.hr)}:00 UTC`,
      local: fmtLocal(lo.ms, offsetHrs),
      T: lo.T, wdir: lo.wdir, wspd: lo.wspd, cloud: lo.cloud, phen: lo.phen, Po: lo.Po, S: lo.S,
    };
  }

  const daily = {
    station: sid,
    year,
    month,
    updatedUtc: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    updatedLocal: fmtLocal(nowMs, offsetHrs),
    summary: {
      daysCount: validAvgs.length,
      daysExpected: maxDay,
      daysInMonth: lastDay,
      tMean: validAvgs.length ? roundHalfUp1(validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length) : null,
      precip: roundHalfUp1(totalPrecip),
      absMin: minPair,
      absMax: maxPair,
      complete: !isCurrentMonth,
    },
    latestObs,
    days,
  };

  const archive = {
    station: sid,
    year,
    month,
    cols: ['utc', 'wdir', 'wspd', 'vis', 'phen', 'cloud', 'T', 'Td', 'rh', 'Po', 'Tmin', 'Tmax', 'R', 'S'],
    rows: monthObs.map((o) => [
      fmtUtcIso(o.ms), o.wdir, o.wspd, o.vis, o.phen, o.cloud,
      o.T, o.Td, o.rh, o.Po, o.Tmin, o.Tmax, o.R, o.S,
    ]),
  };

  return { daily, archive };
}

async function handleLive(url) {
  const sid = url.searchParams.get('station') || '36948';
  if (!ALLOWED_STATIONS.has(sid)) {
    return jsonResponse({ ok: false, error: 'Unsupported station' }, 400);
  }
  const nowMs = Date.now();
  const nowUtc = new Date(nowMs);
  const nowLocal = new Date(nowMs + 6 * 3600 * 1000);
  const year = parseInt(url.searchParams.get('year') || String(nowLocal.getUTCFullYear()), 10);
  const month = parseInt(url.searchParams.get('month') || String(nowLocal.getUTCMonth() + 1), 10);
  if (!(year >= 2026 && year <= 2035 && month >= 1 && month <= 12)) {
    return jsonResponse({ ok: false, error: 'Invalid month/year' }, 400);
  }

  const lastDay = daysInMonth(year, month);
  const isCurUtc = (year === nowUtc.getUTCFullYear() && month === nowUtc.getUTCMonth() + 1);
  const isCurLoc = (year === nowLocal.getUTCFullYear() && month === nowLocal.getUTCMonth() + 1);
  const fday = isCurUtc ? Math.min(lastDay, nowUtc.getUTCDate()) : lastDay;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevLast = daysInMonth(prevYear, prevMonth);

  const reqs = [
    fetchHtml(`https://www.pogodaiklimat.ru/weather.php?id=${sid}&bday=1&fday=${fday}&amonth=${month}&ayear=${year}&bot=2`).then((h) => parseWeatherHtml(h, year)).catch(() => []),
    fetchHtml(`https://www.pogodaiklimat.ru/weather.php?id=${sid}&bday=${prevLast - 1}&fday=${prevLast}&amonth=${prevMonth}&ayear=${prevYear}&bot=2`).then((h) => parseWeatherHtml(h, prevYear)).catch(() => []),
  ];
  if (isCurUtc || isCurLoc) {
    reqs.push(fetchHtml(`https://www.pogodaiklimat.ru/weather.php?id=${sid}`).then((h) => parseWeatherHtml(h, nowUtc.getUTCFullYear())).catch(() => []));
  }

  const parts = await Promise.all(reqs);
  const byMs = new Map();
  for (const list of parts) {
    for (const o of list) byMs.set(o.ms, o);
  }
  const obs = [...byMs.values()].sort((a, b) => a.ms - b.ms);
  const { daily, archive } = aggregateMonth(sid, year, month, obs, nowMs);
  return jsonResponse({ ok: true, daily, archive });
}

const ALL_STATION_IDS = Object.keys(STATION_UTC_OFFSET);

async function fetchLatestForStation(sid, defaultYear) {
  try {
    const html = await fetchHtml(`https://www.pogodaiklimat.ru/weather.php?id=${sid}`);
    const obs = parseWeatherHtml(html, defaultYear);
    if (!obs.length) return [sid, null];
    const lo = obs[obs.length - 1];
    const offsetHrs = STATION_UTC_OFFSET[sid] ?? 6;
    return [sid, {
      utc: `${lo.yr}-${pad2(lo.mm)}-${pad2(lo.dd)} ${pad2(lo.hr)}:00 UTC`,
      local: fmtLocal(lo.ms, offsetHrs),
      T: lo.T, wdir: lo.wdir, wspd: lo.wspd, cloud: lo.cloud, phen: lo.phen, Po: lo.Po, S: lo.S,
    }];
  } catch (_) {
    return [sid, null];
  }
}

async function handleLiveAll(url, request) {
  const batch = url.searchParams.get('batch') || 'all';
  const force = url.searchParams.get('force') === '1';
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://monitor-kg.cache/live-all/${batch}`);

  if (cache && !force) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  let ids = ALL_STATION_IDS;
  if (batch === '1') ids = ALL_STATION_IDS.slice(0, 21);
  else if (batch === '2') ids = ALL_STATION_IDS.slice(21);

  const nowMs = Date.now();
  const yr = new Date(nowMs).getUTCFullYear();
  const stations = {};

  // Fetch in chunks of 10 for speed without overwhelming upstream
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10);
    const res = await Promise.all(chunk.map((sid) => fetchLatestForStation(sid, yr)));
    for (const [sid, lo] of res) {
      if (lo) stations[sid] = lo;
    }
  }

  const resp = jsonResponse(
    { ok: true, batch, count: Object.keys(stations).length, updatedLocal: fmtLocal(nowMs, 6), stations },
    200,
    { 'Cache-Control': force ? 'no-store' : 'public, max-age=90' }
  );
  if (cache && Object.keys(stations).length > 0) {
    try { await cache.put(cacheKey, resp.clone()); } catch (_) { /* ignore */ }
  }
  return resp;
}

const AWS_COORD_FIX = {
  23: [39.893, 70.640],
  25: [40.257, 72.128],
  22: [39.969, 69.927],
  33: [40.916, 73.760],
};
const WIND_RU_SHORT = {
  'Северный': 'С', 'Северо-восточный': 'СВ', 'Восточный': 'В', 'Юго-восточный': 'ЮВ',
  'Южный': 'Ю', 'Юго-западный': 'ЮЗ', 'Западный': 'З', 'Северо-западный': 'СЗ',
};

function cleanAwsName(raw) {
  let s = (raw || '').trim();
  s = s.replace(/\s*\((CAE|NESA|Microstep)\)\s*/gi, '');
  s = s.replace(/^(АП\(Е\)\+МП|АП\(Е\)|АМС\s+ГП|АМС|СЛС)\s+/i, '');
  s = s.replace(/^р\.\s*[^-]+-\s*(с\.|уроч\.)\s*/i, '');
  return s.replace(/\s{2,}/g, ' ').trim() || raw;
}

async function handleAws(url) {
  const force = url.searchParams.get('force') === '1';
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://monitor-kg.cache/aws-meteo-kg');
  if (cache && !force) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const upstream = await fetch('https://www.meteo.kg/ru/csdn/current-weather-map', {
    headers: { 'User-Agent': FETCH_HEADERS['User-Agent'], 'Accept': 'application/json' },
  });
  if (!upstream.ok) throw new Error(`meteo.kg HTTP ${upstream.status}`);
  const raw = await upstream.json();
  const dataMap = (raw && raw.data) || {};
  const nowMs = Date.now();
  const cutoffMs = nowMs + 6 * 3600 * 1000 - 7 * 86400 * 1000;

  const stations = [];
  for (const item of Object.values(dataMap)) {
    if (!item || item.stationId == null) continue;
    const tVal = parseFloatOrNull(String(item.temperature ?? ''));
    if (tVal === null || tVal < -60 || tVal > 55) continue;
    let lat = Number(item.lat || 0);
    let lon = Number(item.long || 0);
    if ((lat < 38 || lon < 68) && AWS_COORD_FIX[item.stationId]) {
      [lat, lon] = AWS_COORD_FIX[item.stationId];
    }
    if (lat < 38 || lon < 68) continue;

    const dtRaw = String((item.date && item.date.date) || '').slice(0, 16);
    if (dtRaw.length < 16) continue;
    const obsMs = Date.parse(dtRaw.replace(' ', 'T') + 'Z');
    if (!Number.isFinite(obsMs) || obsMs < cutoffMs) continue;

    const rhRaw = parseFloatOrNull(String(item.humidity ?? ''));
    const rh = rhRaw !== null && rhRaw > 0 && rhRaw <= 100 ? Math.round(rhRaw) : null;
    const wspdRaw = parseFloatOrNull(String(item.windSpeed ?? ''));
    const wspd = wspdRaw !== null ? Number(wspdRaw.toFixed(1)) : null;
    const wdirRu = item.windDirectionNameRu || item.windDirection || '';
    const wdir = WIND_RU_SHORT[wdirRu] || (wdirRu ? wdirRu.slice(0, 3) : '');
    const precip = parseFloatOrNull(String(item.precipitation ?? ''));
    const vis = parseFloatOrNull(String(item.visibility ?? ''));
    const fullName = String(item.stationName || `АМС ${item.stationId}`).trim();
    const [ymd, hm] = dtRaw.split(' ');
    const [yy, mm, dd] = ymd.split('-');

    stations.push({
      id: `aws-${item.stationId}`,
      rawId: item.stationId,
      name: cleanAwsName(fullName),
      fullName,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      local: `${dd}.${mm}.${yy} ${hm}`,
      iso: dtRaw,
      T: Number(tVal.toFixed(1)),
      rh,
      wspd,
      wdir,
      wdeg: item.windDirectionDegree ?? null,
      precip,
      vis,
    });
  }
  stations.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const resp = jsonResponse(
    { ok: true, source: 'meteo.kg (ЦСДН Кыргызгидромет)', updatedLocal: fmtLocal(nowMs, 6), count: stations.length, stations },
    200,
    { 'Cache-Control': force ? 'no-store' : 'public, max-age=60' }
  );
  if (cache && stations.length > 0) {
    try { await cache.put(cacheKey, resp.clone()); } catch (_) { /* ignore */ }
  }
  return resp;
}

async function triggerWorkflow(env, workflowFile) {
  if (!env || !env.GH_TOKEN) {
    console.error('[cron] GH_TOKEN secret is missing!');
    return;
  }
  const resp = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/${workflowFile}/dispatches`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.GH_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'KGClimateMonitor-Worker',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  const body = await resp.text().catch(() => '');
  console.log(`[cron] dispatch ${workflowFile} -> HTTP ${resp.status}`, body.slice(0, 300));
}

async function triggerScheduledUpdates(env) {
  if (!env || !env.GH_TOKEN) {
    console.error('[cron] GH_TOKEN secret is missing in Worker env!');
    return;
  }
  const now = new Date();
  const h = now.getUTCHours();
  const m = now.getUTCMinutes();
  // Every 3 hours on the first half-hour slot -> run full 41 WMO + 34 AWS update;
  // every other 30-min slot -> run fast 4-second AWS collector (aws.yml)
  if (h % 3 === 0 && m < 30) {
    await triggerWorkflow(env, GH_WORKFLOW);
  } else {
    await triggerWorkflow(env, GH_AWS_WORKFLOW);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, stations: ALLOWED_STATIONS.size, hasToken: Boolean(env && env.GH_TOKEN) });
    }
    if (url.pathname === '/live') {
      try {
        return await handleLive(url);
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err) }, 502);
      }
    }
    if (url.pathname === '/live-all') {
      try {
        return await handleLiveAll(url, request);
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err) }, 502);
      }
    }
    if (url.pathname === '/aws') {
      try {
        return await handleAws(url);
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err) }, 502);
      }
    }
    return jsonResponse({ ok: false, error: 'Use /live?station=36948, /live-all?batch=1, or /aws' }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(triggerScheduledUpdates(env));
  },
};
