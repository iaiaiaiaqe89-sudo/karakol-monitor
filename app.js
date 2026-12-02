(() => {
  'use strict';

  const MONTHS_NOM = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  const MONTHS_GEN = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];
  const MONTHS_PREP = [
    'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
    'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'
  ];
  const MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const DOW_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

  // Compass direction to rotation angle (arrow pointing WHERE wind blows, or standard FROM vector)
  const WIND_DEG = {
    'С': 180, 'ССВ': 202, 'СВ': 225, 'ВСВ': 247,
    'В': 270, 'ВЮВ': 292, 'ЮВ': 315, 'ЮЮВ': 337,
    'Ю': 0, 'ЮЮЗ': 22, 'ЮЗ': 45, 'ЗЮЗ': 67,
    'З': 90, 'ЗСЗ': 112, 'СЗ': 135, 'ССЗ': 157,
  };

  const state = {
    catalog: null,
    awsData: null,
    stationId: null,
    climateCache: {},
    indexCache: {},
    monthCache: {},
    archiveCache: {},
    liveFetchedAt: {},
    mergedAwsObs: {},
    climate: null,
    index: null,
    currentKey: null,
    viewMode: 'station', // 'station' | 'map'
    currentTab: 'monitor',
    normPeriod: localStorage.getItem('kg-norm') || '1991-2020',
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    chronMonth: 11,
    archiveDay: 'all',
    archiveTz: 'local',
    archiveDesc: false,
    showNormals: true,
    showRecords: true,
    showPrecip: true,
    lastEnriched: null,
    lastDoc: null,
    lastArchive: null,
    mapLayer: 'all', // 'all' | 'wmo' | 'aws'
    modalFilter: 'all', // 'all' | 'wmo' | 'aws'
    mapRegion: 'all',
    mapInstance: null,
    mapTileLayers: [],
    mapCanvas: null,
    mapHitBoxes: [],
    mapHoverId: null,
    mapRafId: 0,
  };

  const REGION_GROUPS = [
    { key: 'Иссык-Куль', label: 'Иссык-Кульская область', short: 'Иссык-Куль' },
    { key: 'Бишкек и Чуй', label: 'Бишкек и Чуйская область', short: 'Бишкек и Чуй' },
    { key: 'Талас', label: 'Таласская область', short: 'Талас' },
    { key: 'Жамбыл (юг)', label: 'Жамбылская область (юг), Казахстан', short: 'Жамбыл (юг)' },
    { key: 'Алматы и область', label: 'Алматы и Алматинская область, Казахстан', short: 'Алматы и обл.' },
  ];
  const MAP_REGION_BOUNDS = {
    'Иссык-Куль': [[41.75, 76.0], [42.90, 79.15]],
    'Бишкек и Чуй': [[42.05, 73.65], [43.25, 75.45]],
    'Талас': [[42.30, 71.0], [42.75, 72.45]],
    'Жамбыл (юг)': [[42.75, 71.1], [43.80, 75.1]],
    'Алматы и область': [[42.65, 75.7], [44.95, 80.35]],
    'Юг и Нарын': [[39.40, 69.5], [42.05, 76.6]],
  };
  const MAJOR_MAP_IDS = new Set(['36948', '38353', '36870', '38345', '38341', '36934', '36927', '36982', '36821', '36953', 'aws-109', 'aws-20', 'aws-106', 'aws-111', 'aws-19']);

  const $ = (id) => document.getElementById(id);

  function isDark() { return state.theme === 'dark'; }

  function chartPalette() {
    if (isDark()) {
      return {
        bgTop: '#131921', bgBot: '#10151c', plot: '#0d1218',
        border: '#252f3d', grid: '#1c2430', zero: '#4b5c73',
        vgrid: '#151c26', axisText: '#8494a7', zeroText: '#edf2f7',
        red: '#f87171', green: '#34d399', blue: '#60a5fa',
        normRed: 'rgba(248, 113, 113, 0.42)', normGreen: 'rgba(52, 211, 153, 0.42)', normBlue: 'rgba(96, 165, 250, 0.42)',
        bandTop: '#f87171', bandMid: '#34d399', bandBot: '#60a5fa', bandOp: '0.14',
        precip: '#38bdf8', precipSnow: '#7dd3fc', precipText: '#93c5fd',
        gapFill: '#161e29', gapText: '#64748b',
        guide: '#58a6ff', dotStroke: '#0d1218',
        barBg: '#1e3a5f', barStroke: '#38bdf8',
      };
    }
    return {
      bgTop: '#f8fafc', bgBot: '#f3f6fa', plot: '#ffffff',
      border: '#d5dde7', grid: '#ebf0f5', zero: '#8596aa',
      vgrid: '#f4f7fa', axisText: '#64748b', zeroText: '#0d1520',
      red: '#dc2626', green: '#15803d', blue: '#1d4ed8',
      normRed: '#fca5a5', normGreen: '#6ee7b7', normBlue: '#93c5fd',
      bandTop: '#dc2626', bandMid: '#15803d', bandBot: '#1d4ed8', bandOp: '0.09',
      precip: '#2563eb', precipSnow: '#0284c7', precipText: '#1e40af',
      gapFill: '#f1f5f9', gapText: '#94a3b8',
      guide: '#13538a', dotStroke: '#ffffff',
      barBg: '#bfdbfe', barStroke: '#60a5fa',
    };
  }

  function fmtT(v, showPlus = false) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    const fixed = Number(v).toFixed(1);
    if (showPlus && v > 0) return `+${fixed}`;
    return fixed;
  }

  function fmtAnom(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    const fixed = Number(v).toFixed(1);
    return v > 0 ? `+${fixed}` : fixed;
  }

  function anomClass(v) {
    if (v === null || v === undefined) return 'c-muted';
    if (v > 1.0) return 'c-red';
    if (v < -1.0) return 'c-blue';
    return 'c-green';
  }

  function badgeClass(v) {
    if (v === null || v === undefined) return 'badge-green';
    if (v > 1.0) return 'badge-red';
    if (v < -1.0) return 'badge-blue';
    return 'badge-green';
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) el.setAttribute(k, String(v));
    }
    if (text !== null) el.textContent = text;
    return el;
  }

  // Sharp chromatic freezing break at 0.0°C:
  // Any T < 0°C stays strictly in cool violet -> indigo -> royal blue -> icy sky blue.
  // Any T >= 0°C jumps cleanly into fresh emerald green -> meadow -> lime -> amber -> orange -> crimson.
  const TEMP_STOPS_NEG = [
    [-24, [76, 29, 149]],   // #4c1d95 полярный фиолет
    [-16, [49, 46, 129]],   // #312e81 арктический индиго
    [-10, [30, 64, 175]],   // #1e40af крепкий мороз
    [ -4, [37, 99, 235]],   // #2563eb мороз (синий)
    [  0, [2, 132, 199]],   // #0284c7 лёгкий минус (ледяной голубой)
  ];
  const TEMP_STOPS_POS = [
    [  0, [16, 185, 129]],  // #10b981 слабый плюс (свежий изумруд)
    [  5, [22, 163, 74]],   // #16a34a прохладно-свежо (зелёный)
    [ 11, [101, 163, 13]],  // #65a30d приятно тепло (салатовый)
    [ 17, [202, 138, 4]],   // #ca8a04 тепло (янтарь)
    [ 23, [234, 88, 12]],   // #ea580c жарко (оранжевый)
    [ 30, [220, 38, 38]],   // #dc2626 зной (алый)
    [ 37, [153, 27, 27]],   // #991b1b экстремальная жара
  ];

  function interpStops(t, stops) {
    if (t <= stops[0][0]) return stops[0][1];
    const last = stops[stops.length - 1];
    if (t >= last[0]) return last[1];
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, c0] = stops[i];
      const [t1, c1] = stops[i + 1];
      if (t >= t0 && t <= t1) {
        const f = (t - t0) / (t1 - t0);
        return [
          Math.round(c0[0] + (c1[0] - c0[0]) * f),
          Math.round(c0[1] + (c1[1] - c0[1]) * f),
          Math.round(c0[2] + (c1[2] - c0[2]) * f),
        ];
      }
    }
    return stops[stops.length - 1][1];
  }

  function tempRgb(t) {
    if (t === null || t === undefined || Number.isNaN(t)) return [100, 116, 139];
    return t < 0 ? interpStops(t, TEMP_STOPS_NEG) : interpStops(t, TEMP_STOPS_POS);
  }

  function tempPillBg(t) {
    const [r, g, b] = tempRgb(t);
    return `rgb(${r},${g},${b})`;
  }

  function tempTextColor(t) {
    if (t === null || t === undefined || Number.isNaN(t)) return 'var(--muted)';
    let [r, g, b] = tempRgb(t);
    if (isDark()) {
      // Lift dark blues/purples so they stay bright & crisp on Midnight Alpine backgrounds
      r = Math.round(r + (255 - r) * 0.36);
      g = Math.round(g + (255 - g) * 0.36);
      b = Math.round(b + (255 - b) * 0.36);
    } else {
      // Slightly deepen warm yellows for WCAG contrast on light cards
      r = Math.round(r * 0.86);
      g = Math.round(g * 0.86);
      b = Math.round(b * 0.86);
    }
    return `rgb(${r},${g},${b})`;
  }

  function tempSoftBadgeStyle(t) {
    if (t === null || t === undefined || Number.isNaN(t)) return '';
    const [r, g, b] = tempRgb(t);
    const alpha = isDark() ? 0.22 : 0.14;
    return `background:rgba(${r},${g},${b},${alpha});color:${tempTextColor(t)}`;
  }

  let tipVisible = false;
  let activeTableRow = null;
  let stationReqSeq = 0;

  function positionIndicator(containerId, indicatorId, activeSel, padLeft = 0) {
    const box = $(containerId);
    const ind = $(indicatorId);
    if (!box || !ind) return;
    const act = box.querySelector(activeSel);
    if (!act || !act.offsetWidth) return;
    ind.style.width = `${act.offsetWidth}px`;
    ind.style.transform = `translate3d(${act.offsetLeft - padLeft}px, 0, 0)`;
  }

  function updateIndicators() {
    positionIndicator('modeSwitch', 'modeGlider', '.mode-btn.active', 2);
    positionIndicator('mainTabs', 'subtabInk', '.subtab.active', 0);
  }

  function applyTheme(next) {
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('kg-theme', next);
    const meta = $('metaThemeColor');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#0b0f14' : '#f4f6f9');
    if (state.climate && state.index) renderHeroAndStations();
    if (state.lastEnriched && state.lastDoc) renderTemperatureChart(state.lastEnriched, state.lastDoc);
    if (state.mapInstance) {
      updateMapTiles();
      scheduleCanvasPinsDraw();
    }
    if (!$('tab-archive').hidden && state.lastArchive) renderArchiveTab(state.lastArchive);
    if (!$('tab-climate').hidden) renderAnnualChart();
    if (!$('tab-chronicle').hidden) renderChronicleTab();
  }

  const GH_REPO = 'iaiaiaiaqe89-sudo/karakol-monitor';
  // Optional Cloudflare Worker URL for <1s direct live refresh from pogodaiklimat.ru
  // (can also be set once via ?worker=https://your-worker.workers.dev)
  const DEFAULT_LIVE_WORKER = 'https://monitor-kg.iaiaiaiaqe89.workers.dev';
  let latestGitRef = 'main';

  function getLiveWorkerUrl() {
    const p = new URLSearchParams(location.search).get('worker');
    if (p && /^https:\/\/[a-z0-9.-]+/i.test(p)) {
      const clean = p.replace(/\/+$/, '');
      localStorage.setItem('kg-worker', clean);
      return clean;
    }
    return (localStorage.getItem('kg-worker') || DEFAULT_LIVE_WORKER || '').replace(/\/+$/, '');
  }

  async function resolveLatestCommitSha() {
    try {
      const r = await fetch(`https://api.github.com/repos/${GH_REPO}/commits/main?_=${Date.now()}`, {
        headers: { Accept: 'application/vnd.github.sha' },
        cache: 'no-store',
      });
      if (r.ok) {
        const sha = (await r.text()).trim();
        if (/^[0-9a-f]{40}$/i.test(sha)) {
          latestGitRef = sha;
          return sha;
        }
      }
    } catch (_) { /* ignore */ }
    return latestGitRef;
  }

  async function fetchJson(url, preferRemote = false) {
    const sep = url.includes('?') ? '&' : '?';
    if (preferRemote && !(location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      const cleanRel = url.replace(/^\.\//, '');
      try {
        const r = await fetch(`https://raw.githubusercontent.com/${GH_REPO}/${latestGitRef}/${cleanRel}`, { cache: 'no-store' });
        if (r.ok) return r.json();
      } catch (_) { /* fall back to Pages origin */ }
    }
    const resp = await fetch(`${url}${sep}_=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    return resp.json();
  }

  let toastTimer = null;
  function showToast(msg, ms = 2600) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  async function loadStationBase(sid, preferRemote = false) {
    if (!state.climateCache[sid]) {
      state.climateCache[sid] = await fetchJson(`./data/stations/${sid}/climate.json`, preferRemote);
    }
    if (!state.indexCache[sid] || preferRemote) {
      state.indexCache[sid] = await fetchJson(`./data/stations/${sid}/index.json`, preferRemote);
    }
    state.climate = state.climateCache[sid];
    state.index = state.indexCache[sid];
    // Overlay fresher live latestObs already held in memory from Worker
    if (sid.startsWith('aws-')) {
      const liveAws = state.awsData && Array.isArray(state.awsData.stations)
        ? state.awsData.stations.find((s) => s.id === sid)
        : null;
      if (liveAws && liveAws.iso) {
        const curUtc = (state.index.latestObs && state.index.latestObs.utc) || '';
        if ((liveAws.iso + ' UTC') > curUtc) {
          state.index.latestObs = {
            utc: liveAws.iso + ' UTC', local: liveAws.local,
            T: liveAws.T, wdir: liveAws.wdir, wspd: liveAws.wspd, cloud: '', phen: '', Po: null, S: null,
          };
          state.index.updatedLocal = state.awsData.updatedLocal || liveAws.local;
        }
      }
    } else if (state.catalog && Array.isArray(state.catalog.stations)) {
      const catItem = state.catalog.stations.find((s) => s.id === sid);
      const curUtc = (state.index.latestObs && state.index.latestObs.utc) || '';
      if (catItem && catItem.latestObs && catItem.latestObs.utc && catItem.latestObs.utc > curUtc) {
        state.index.latestObs = catItem.latestObs;
      }
    }
  }

  async function loadMonth(sid, key, preferRemote = false) {
    const ck = `${sid}/${key}`;
    if (!state.monthCache[ck] || preferRemote) {
      state.monthCache[ck] = await fetchJson(`./data/stations/${sid}/months/${key}.json`, preferRemote);
    }
    return state.monthCache[ck];
  }

  async function loadArchive(sid, key, preferRemote = false) {
    const ck = `${sid}/${key}`;
    if (!state.archiveCache[ck] || preferRemote) {
      state.archiveCache[ck] = await fetchJson(`./data/stations/${sid}/archive/${key}.json`, preferRemote);
    }
    return state.archiveCache[ck];
  }

  function getNormSet() {
    return state.climate.normals[state.normPeriod] || state.climate.normals['1991-2020'] || state.climate.normals['1961-1990'];
  }

  function getEffectiveDailyRecord(md, viewingYear = null, currentDayItem = null) {
    const gsod = (state.climate.dailyRecords && state.climate.dailyRecords[md]) || { min: null, minYear: null, max: null, maxYear: null };
    const mod = (state.index.modernDailyRecords && state.index.modernDailyRecords[md]) || null;

    let prevMin = gsod.min, prevMinYear = gsod.minYear, prevMinSrc = 'GSOD';
    let prevMax = gsod.max, prevMaxYear = gsod.maxYear, prevMaxSrc = 'GSOD';

    if (mod) {
      if (mod.min !== null && mod.minYear !== viewingYear && (prevMin === null || mod.min < prevMin)) {
        prevMin = mod.min; prevMinYear = mod.minYear; prevMinSrc = `ст. ${state.stationId}`;
      }
      if (mod.max !== null && mod.maxYear !== viewingYear && (prevMax === null || mod.max > prevMax)) {
        prevMax = mod.max; prevMaxYear = mod.maxYear; prevMaxSrc = `ст. ${state.stationId}`;
      }
    }

    let min = prevMin, minYear = prevMinYear, minSrc = prevMinSrc;
    let max = prevMax, maxYear = prevMaxYear, maxSrc = prevMaxSrc;

    const considerMin = (val, yr, src) => {
      if (val !== null && val !== undefined && (min === null || val < min)) {
        min = val; minYear = yr; minSrc = src;
      }
    };
    const considerMax = (val, yr, src) => {
      if (val !== null && val !== undefined && (max === null || val > max)) {
        max = val; maxYear = yr; maxSrc = src;
      }
    };

    if (mod) {
      considerMin(mod.min, mod.minYear, `ст. ${state.stationId}`);
      considerMax(mod.max, mod.maxYear, `ст. ${state.stationId}`);
    }
    if (currentDayItem && viewingYear !== null) {
      considerMin(currentDayItem.tMin, viewingYear, `ст. ${state.stationId}`);
      considerMax(currentDayItem.tMax, viewingYear, `ст. ${state.stationId}`);
    }

    const brokenMaxThisYear = viewingYear !== null && currentDayItem && currentDayItem.tMax !== null
      && prevMax !== null && currentDayItem.tMax > prevMax;
    const brokenMinThisYear = viewingYear !== null && currentDayItem && currentDayItem.tMin !== null
      && prevMin !== null && currentDayItem.tMin < prevMin;

    return {
      min, minYear, minSrc, max, maxYear, maxSrc,
      prevMin, prevMinYear, prevMinSrc, prevMax, prevMaxYear, prevMaxSrc,
      brokenMaxThisYear, brokenMinThisYear,
    };
  }

  function computeMonthRank(monthNum, tMean, currentYear) {
    if (tMean === null || tMean === undefined) return null;
    const histT = state.climate.history.temp || {};
    const vals = [];
    for (const [yr, arr] of Object.entries(histT)) {
      const v = arr[monthNum - 1];
      if (v !== null && v !== undefined && Number(yr) !== currentYear) {
        vals.push({ year: Number(yr), val: v });
      }
    }
    for (const m of state.index.months) {
      if (m.month === monthNum && m.year !== currentYear && m.tMean !== null && m.daysCount >= 15) {
        if (!vals.some((x) => x.year === m.year)) vals.push({ year: m.year, val: m.tMean });
      }
    }
    if (vals.length < 15) return null;
    const minYr = Math.min(...vals.map((x) => x.year));
    const warmer = vals.filter((x) => x.val > tMean).length;
    const colder = vals.filter((x) => x.val < tMean).length;
    return {
      warmRank: warmer + 1,
      coldRank: colder + 1,
      minYr,
      isWarmRecord: warmer === 0,
      isColdRecord: colder === 0,
    };
  }

  function hasStationId(sid) {
    if (!sid) return false;
    if (state.catalog && state.catalog.stations.some((s) => s.id === sid)) return true;
    if (state.awsData && Array.isArray(state.awsData.stations) && state.awsData.stations.some((s) => s.id === sid)) return true;
    return false;
  }

  function chooseInitialStation() {
    const params = new URLSearchParams(location.search);
    const ps = params.get('station');
    if (hasStationId(ps)) return ps;
    const saved = localStorage.getItem('kg-station');
    if (hasStationId(saved)) return saved;
    return '36948';
  }

  function chooseInitialKey(months) {
    const params = new URLSearchParams(location.search);
    const pm = Number(params.get('month'));
    const py = Number(params.get('year'));
    if (pm >= 1 && pm <= 12 && py >= 2026) {
      const want = `${py}-${pad2(pm)}`;
      if (months.some((m) => m.key === want)) return want;
    }
    if (state.currentKey && months.some((m) => m.key === state.currentKey)) {
      return state.currentKey;
    }
    for (let i = months.length - 1; i >= 0; i--) {
      if (months[i].daysCount >= 3) return months[i].key;
    }
    return months[months.length - 1].key;
  }

  function syncUrl() {
    if (!state.stationId || !state.currentKey) return;
    const [y, m] = state.currentKey.split('-').map(Number);
    const url = new URL(location.href);
    url.searchParams.set('station', state.stationId);
    url.searchParams.set('month', String(m));
    url.searchParams.set('year', String(y));
    history.replaceState(null, '', url.toString());
  }

  /* ===================== HEADER & STATION PICKER ===================== */
  function renderHeroAndStations() {
    const st = state.climate.station;
    const isAws = Boolean(st.isAws || state.climate.isAws);
    const tzOff = st.utcOffset || 6;
    const countrySuffix = st.region.includes('Казахстан') || st.region.includes('Кыргызстан') || isAws
      ? ''
      : (tzOff === 5 ? ' · Казахстан' : ' · Кыргызстан');
    document.title = `Климатический монитор · ${st.name} (${isAws ? 'АМС meteo.kg' : 'ВМО ' + st.id})`;

    $('topbarStationId').textContent = isAws ? 'АМС' : st.id;
    $('topbarStationName').textContent = st.name;
    const lo = state.index.latestObs;
    const topTemp = $('topbarStationTemp');
    if (lo && lo.T !== null) {
      topTemp.textContent = `${fmtT(lo.T, true)}°`;
      topTemp.style.color = tempTextColor(lo.T);
    } else {
      topTemp.textContent = '';
    }

    const wmoTag = $('heroStationId');
    wmoTag.textContent = isAws ? `АМС #${st.rawId || st.id}` : `ВМО ${st.id}`;
    wmoTag.classList.toggle('is-aws', isAws);
    $('heroRegion').textContent = `${st.region}${countrySuffix}`;
    $('heroTitle').textContent = st.name;

    const coordParts = [`<span>${st.lat.toFixed(2)}° N, ${st.lon.toFixed(2)}° E</span>`];
    if (st.elevation !== null && st.elevation !== undefined) {
      coordParts.push('<span class="sep-dot">·</span>', `<span>${st.elevation} м н.у.м.</span>`);
    }
    if (st.founded) {
      coordParts.push('<span class="sep-dot">·</span>', `<span>осн. ${st.founded}</span>`);
    } else if (isAws) {
      const startYm = state.climate.startedYm || '2026-12';
      coordParts.push('<span class="sep-dot">·</span>', `<span>архив с ${startYm.slice(5, 7)}.${startYm.slice(0, 4)}</span>`);
      if (st.fullName && st.fullName !== st.name) {
        coordParts.push('<span class="sep-dot">·</span>', `<span>${st.fullName}</span>`);
      }
    }
    $('heroCoords').innerHTML = coordParts.join('');

    const normBox = $('normSwitchBox');
    const accumPill = $('awsAccumPill');
    if (normBox) normBox.hidden = isAws;
    if (accumPill) {
      accumPill.hidden = !isAws;
      if (isAws) {
        const dCnt = state.climate.accumulatedDays || 0;
        const mCnt = state.climate.accumulatedMonths || 0;
        accumPill.textContent = `Живой климат · ${dCnt} сут. / ${mCnt} мес.`;
      }
    }

    const badge = $('liveBadge');
    if (lo && lo.T !== null) {
      badge.hidden = false;
      const shortDt = lo.local.replace(/\.\d{4}\s+/, ' ');
      const wind = lo.wspd !== null ? ` · ${lo.wdir ? lo.wdir + ' ' : ''}${lo.wspd} м/с` : '';
      badge.innerHTML = `<span class="live-dot"></span><span>${shortDt} · <strong style="color:${tempTextColor(lo.T)}">${fmtT(lo.T, true)}°C</strong>${wind}</span>`;
    } else {
      badge.hidden = true;
    }

    $('refreshBtn').hidden = false;
    if (isAws) {
      $('footerSourceLink').href = 'https://www.meteo.kg/ru/';
      $('footerSourceLink').textContent = `meteo.kg (АМС #${st.rawId || st.id})`;
    } else {
      $('footerSourceLink').href = `https://www.pogodaiklimat.ru/weather.php?id=${st.id}`;
      $('footerSourceLink').textContent = `pogodaiklimat.ru (ст. ${st.id})`;
    }
    $('footerUpdated').textContent = `Обновлено: ${state.index.updatedLocal} (UTC+${tzOff})`;
  }

  function renderStationModalList(query = '') {
    const body = $('stationModalBody');
    body.innerHTML = '';
    const q = query.trim().toLowerCase();
    const flt = state.modalFilter || 'all';
    let totalShown = 0;

    if (flt === 'all' || flt === 'wmo') {
      REGION_GROUPS.forEach((grp) => {
        const items = state.catalog.stations.filter((s) => {
          if (s.group !== grp.key) return false;
          if (!q) return true;
          return s.name.toLowerCase().includes(q)
            || s.id.includes(q)
            || grp.label.toLowerCase().includes(q);
        });
        if (!items.length) return;
        totalShown += items.length;

        const h = document.createElement('div');
        h.className = 'st-group-title';
        h.textContent = `${grp.label} (${items.length})`;
        body.appendChild(h);

        const grid = document.createElement('div');
        grid.className = 'st-grid';
        items.forEach((s) => {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'st-card' + (s.id === state.stationId ? ' active' : '');
          const t = s.latestObs && s.latestObs.T !== null ? s.latestObs.T : null;
          card.innerHTML = `
            <div>
              <div class="st-card-name">${s.name}</div>
              <div class="st-card-meta">ВМО ${s.id} · ${s.elevation} м</div>
            </div>
            <div class="st-card-temp" style="color:${tempTextColor(t)}">${t !== null ? fmtT(t, true) + '°' : '—'}</div>
          `;
          card.addEventListener('click', async () => {
            closeStationModal();
            await selectStation(s.id);
            if (state.viewMode !== 'station') switchViewMode('station');
          });
          grid.appendChild(card);
        });
        body.appendChild(grid);
      });
    }

    if ((flt === 'all' || flt === 'aws') && state.awsData && Array.isArray(state.awsData.stations)) {
      const awsItems = state.awsData.stations.filter((s) => {
        if (!q) return true;
        return s.name.toLowerCase().includes(q)
          || (s.fullName && s.fullName.toLowerCase().includes(q))
          || (s.group && s.group.toLowerCase().includes(q))
          || String(s.rawId).includes(q)
          || 'амс'.includes(q);
      });
      if (awsItems.length) {
        totalShown += awsItems.length;
        const h = document.createElement('div');
        h.className = 'st-group-title';
        h.textContent = `АМС Кыргызгидромета · meteo.kg (${awsItems.length})`;
        body.appendChild(h);

        const grid = document.createElement('div');
        grid.className = 'st-grid';
        awsItems.forEach((s) => {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'st-card is-aws' + (s.id === state.stationId ? ' active' : '');
          card.innerHTML = `
            <div>
              <div class="st-card-name">${s.name}</div>
              <div class="st-card-meta">АМС · ${s.group || 'Кыргызстан'}${s.archiveCount ? ` · ${s.archiveCount} зам.` : ''}</div>
            </div>
            <div class="st-card-temp" style="color:${tempTextColor(s.T)}">${s.T !== null ? fmtT(s.T, true) + '°' : '—'}</div>
          `;
          card.addEventListener('click', async () => {
            closeStationModal();
            await selectStation(s.id);
            if (state.viewMode !== 'station') switchViewMode('station');
          });
          grid.appendChild(card);
        });
        body.appendChild(grid);
      }
    }

    if (totalShown === 0) {
      body.innerHTML = '<div class="muted" style="padding:20px 4px;text-align:center">Станции не найдены. Попробуйте другое название или код.</div>';
    }
  }

  function openStationModal() {
    const inp = $('stationSearchInput');
    if (inp) inp.value = '';
    const sub = $('stationModalSub');
    const wmoN = state.catalog ? state.catalog.stations.length : 0;
    const awsN = state.awsData && state.awsData.stations ? state.awsData.stations.length : 0;
    if (sub) sub.textContent = `${wmoN} станций ВМО и ${awsN} АМС Кыргызгидромета (meteo.kg)`;
    renderStationModalList('');
    $('stationModal').hidden = false;
    $('stationPickerBtn').setAttribute('aria-expanded', 'true');
  }

  function closeStationModal() {
    $('stationModal').hidden = true;
    $('stationPickerBtn').setAttribute('aria-expanded', 'false');
  }

  /* ===================== FULL-FOCUS MAP (WMO + AWS METEO.KG) ===================== */
  function buildMapPopupEl(s) {
    const t = s.latestObs && s.latestObs.T !== null ? s.latestObs.T : null;
    const lo = s.latestObs;
    const wind = lo && lo.wspd !== null ? `${lo.wdir || ''} ${lo.wspd} м/с`.trim() : '';
    const dtShort = lo && lo.local ? lo.local.replace(/\.\d{4}\s+/, ' ') : '';
    const tzLabel = `UTC+${s.utcOffset || 6}`;

    const popupEl = document.createElement('div');
    popupEl.innerHTML = `
      <div class="mp-head">
        <span class="mp-name">${s.name}</span>
        <span class="mp-temp" style="color:${tempTextColor(t)}">${t !== null ? fmtT(t, true) + '°C' : '—'}</span>
      </div>
      <div class="mp-meta">ВМО ${s.id} · ${s.elevation} м · ${s.group}</div>
      <div class="mp-obs">${dtShort ? `${dtShort} (${tzLabel})` : 'Нет свежей сводки'}${wind ? ` · ${wind}` : ''}</div>
      <button type="button" class="mp-btn">Открыть монитор →</button>
    `;
    const btn = popupEl.querySelector('.mp-btn');
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Загружаю…';
      try {
        await selectStation(s.id);
        if (state.mapInstance) state.mapInstance.closePopup();
        switchViewMode('station');
        await switchTab('monitor');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Открыть монитор →';
        showToast('Не удалось загрузить станцию');
      }
    });
    return popupEl;
  }

  function buildAwsPopupEl(s) {
    const dtShort = s.local ? s.local.replace(/\.\d{4}\s+/, ' ') : '';
    const windStr = s.wspd !== null && s.wspd !== undefined
      ? (s.wspd === 0 ? 'штиль' : `${s.wdir ? s.wdir + ' ' : ''}${s.wspd} м/с`)
      : '—';
    const rhStr = s.rh !== null && s.rh !== undefined ? `${s.rh}%` : '—';
    const prStr = s.precip !== null && s.precip !== undefined ? `${s.precip} мм` : '—';
    const rangeStr = (s.todayMin !== undefined && s.todayMax !== undefined)
      ? `${fmtT(s.todayMin, true)}° … ${fmtT(s.todayMax, true)}°`
      : '—';

    const popupEl = document.createElement('div');
    popupEl.innerHTML = `
      <div class="mp-head">
        <span class="mp-name">${s.name}</span>
        <span class="mp-temp" style="color:${tempTextColor(s.T)}">${fmtT(s.T, true)}°C</span>
      </div>
      <div class="mp-meta">АМС meteo.kg · ${s.lat.toFixed(2)}°N, ${s.lon.toFixed(2)}°E</div>
      <div class="mp-obs">${s.fullName !== s.name ? `<div>${s.fullName}</div>` : ''}${dtShort} (UTC+6)</div>
      <div class="mp-grid">
        <div class="mp-stat"><span>Ветер</span><strong>${windStr}</strong></div>
        <div class="mp-stat"><span>Влажность</span><strong>${rhStr}</strong></div>
        <div class="mp-stat"><span>Осадки</span><strong>${prStr}</strong></div>
        <div class="mp-stat"><span>Сегодня</span><strong>${rangeStr}</strong></div>
      </div>
      <div class="mp-aws-note" style="margin-bottom:9px">АМС Кыргызгидромета${s.archiveCount ? ` · в архиве сайта: ${s.archiveCount} зам.` : ' · живые данные'}</div>
      <button type="button" class="mp-btn">Открыть монитор →</button>
    `;
    const btn = popupEl.querySelector('.mp-btn');
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Загружаю…';
      try {
        await selectStation(s.id);
        if (state.mapInstance) state.mapInstance.closePopup();
        switchViewMode('station');
        await switchTab('monitor');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Открыть монитор →';
        showToast('Архив этой АМС пока не собран');
      }
    });
    return popupEl;
  }

  function createDarkOsmLayer() {
    const DarkOsm = L.GridLayer.extend({
      createTile(coords, done) {
        const tile = document.createElement('canvas');
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          const ctx = tile.getContext('2d');
          if ('filter' in ctx) {
            ctx.filter = 'invert(100%) hue-rotate(192deg) brightness(86%) contrast(95%) saturate(82%)';
          }
          ctx.drawImage(img, 0, 0, size.x, size.y);
          done(null, tile);
        };
        img.onerror = (err) => done(err, tile);
        img.src = `https://tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
        return tile;
      },
    });
    return new DarkOsm({
      maxZoom: 18,
      minZoom: 5,
      keepBuffer: 4,
      updateWhenZooming: false,
      attribution: '&copy; OpenStreetMap',
    });
  }

  function updateMapTiles() {
    if (!state.mapInstance || typeof L === 'undefined') return;
    state.mapTileLayers.forEach((l) => state.mapInstance.removeLayer(l));
    state.mapTileLayers = [];

    if (isDark()) {
      // Rich OpenStreetMap tiles pre-rendered to dark ONCE on load (0% live CSS filter cost!)
      const darkOsm = createDarkOsmLayer().addTo(state.mapInstance);
      state.mapTileLayers = [darkOsm];
    } else {
      const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        minZoom: 5,
        keepBuffer: 4,
        updateWhenZooming: false,
        attribution: '&copy; OpenStreetMap',
      }).addTo(state.mapInstance);
      state.mapTileLayers = [osm];
    }
  }

  function updateMapLayerCounts() {
    const wmoCnt = state.catalog ? state.catalog.stations.length : 0;
    const awsCnt = state.awsData && state.awsData.stations ? state.awsData.stations.length : 0;
    const bAll = $('layerAllBtn');
    const bWmo = $('layerWmoBtn');
    const bAws = $('layerAwsBtn');
    if (bAll) bAll.textContent = `Все (${wmoCnt + awsCnt})`;
    if (bWmo) bWmo.textContent = `ВМО (${wmoCnt})`;
    if (bAws) bAws.textContent = `АМС meteo.kg (${awsCnt})`;
  }

  function renderMapFilters() {
    const box = $('mapRegionFilters');
    if (!box || !state.catalog) return;
    box.innerHTML = '';

    const opts = [
      { key: 'all', label: 'Вся сеть' },
      { key: 'Иссык-Куль', label: 'Иссык-Куль' },
      { key: 'Бишкек и Чуй', label: 'Чуй и Бишкек' },
      { key: 'Талас', label: 'Талас' },
      { key: 'Жамбыл (юг)', label: 'Жамбыл' },
      { key: 'Алматы и область', label: 'Алматы' },
      { key: 'Юг и Нарын', label: 'Юг и Нарын (АМС)' },
    ];

    opts.forEach((o) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-chip' + (state.mapRegion === o.key ? ' active' : '');
      btn.textContent = o.label;
      btn.addEventListener('click', () => {
        state.mapRegion = o.key;
        if (o.key === 'Юг и Нарын' && state.mapLayer === 'wmo') {
          state.mapLayer = 'all';
          document.querySelectorAll('.layer-btn').forEach((b) => b.classList.toggle('active', b.dataset.layer === 'all'));
        }
        renderMapFilters();
        renderMapMarkers(true);
      });
      box.appendChild(btn);
    });
  }

  function drawRoundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function collectVisibleMapItems() {
    const items = [];
    const showWmo = state.mapLayer === 'all' || state.mapLayer === 'wmo';
    const showAws = state.mapLayer === 'all' || state.mapLayer === 'aws';

    if (showWmo && state.catalog) {
      for (const s of state.catalog.stations) {
        if (typeof s.lat !== 'number' || typeof s.lon !== 'number') continue;
        const t = s.latestObs && s.latestObs.T !== null ? s.latestObs.T : null;
        const active = s.id === state.stationId;
        const major = MAJOR_MAP_IDS.has(s.id);
        const prio = active ? 4 : (major ? 3 : 2);
        items.push({ id: s.id, kind: 'wmo', name: s.name, lat: s.lat, lon: s.lon, t, active, major, prio, raw: s });
      }
    }
    if (showAws && state.awsData && Array.isArray(state.awsData.stations)) {
      for (const s of state.awsData.stations) {
        if (typeof s.lat !== 'number' || typeof s.lon !== 'number') continue;
        const major = MAJOR_MAP_IDS.has(s.id);
        const prio = major ? 2.5 : 1;
        items.push({ id: s.id, kind: 'aws', name: s.name, lat: s.lat, lon: s.lon, t: s.T, active: false, major, prio, raw: s });
      }
    }
    // Sort ascending by priority so highest-priority pins draw LAST (on top!)
    items.sort((a, b) => {
      const ha = a.id === state.mapHoverId ? 10 : a.prio;
      const hb = b.id === state.mapHoverId ? 10 : b.prio;
      return ha - hb;
    });
    return items;
  }

  function scheduleCanvasPinsDraw() {
    if (!state.mapInstance || !state.mapCanvas) return;
    if (state.mapRafId) return;
    state.mapRafId = requestAnimationFrame(() => {
      state.mapRafId = 0;
      drawCanvasPins();
    });
  }

  function drawCanvasPins() {
    const map = state.mapInstance;
    const canvas = state.mapCanvas;
    if (!map || !canvas) return;

    const size = map.getSize();
    if (!size.x || !size.y) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(size.x * dpr);
    const ch = Math.round(size.y * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }

    const ctx = canvas.getContext('2d');
    // Reset any zoomanim scale transform and pin canvas 1:1 to viewport inside markerPane
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setTransform(canvas, topLeft, 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    const zoom = map.getZoom();
    const compactFar = zoom < 8.6;
    const dark = isDark();
    const items = collectVisibleMapItems();
    const hitBoxes = [];

    // Pre-project visible items & decide label visibility using top-down collision avoidance
    const projected = [];
    for (const item of items) {
      const pt = map.latLngToContainerPoint([item.lat, item.lon]);
      if (pt.x < -64 || pt.x > size.x + 64 || pt.y < -36 || pt.y > size.y + 44) continue;
      projected.push({ ...item, x: pt.x, y: pt.y });
    }

    // Top-down collision boxes for crisp, zero-overlap labels
    const labelAllowed = new Set();
    const usedBoxes = [];
    const collides = (b) => usedBoxes.some((u) => !(b.x2 < u.x1 || b.x1 > u.x2 || b.y2 < u.y1 || b.y1 > u.y2));

    for (let i = projected.length - 1; i >= 0; i--) {
      const p = projected[i];
      const hovered = p.id === state.mapHoverId;
      const isBig = p.active || p.major || hovered || !compactFar;
      const pillW = isBig ? 46 : 38;
      const pillH = isBig ? 21 : 17;
      const pillBox = { x1: p.x - pillW / 2 - 2, y1: p.y - pillH / 2 - 2, x2: p.x + pillW / 2 + 2, y2: p.y + pillH / 2 + 2 };

      if (hovered || p.active || p.major || !compactFar) {
        const lblW = Math.min(115, p.name.length * 6.3 + 10);
        const lblBox = { x1: p.x - lblW / 2, y1: p.y + pillH / 2 + 1, x2: p.x + lblW / 2, y2: p.y + pillH / 2 + 16 };
        if (hovered || p.active || !collides(lblBox)) {
          labelAllowed.add(p.id);
          usedBoxes.push(lblBox);
        }
      }
      usedBoxes.push(pillBox);
    }

    // Draw all pins in painter's order (highest priority on top)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of projected) {
      const hovered = p.id === state.mapHoverId;
      const isBig = p.active || p.major || hovered || !compactFar;
      const tText = p.t !== null ? `${fmtT(p.t, true)}°` : '—';

      ctx.font = `700 ${isBig ? 11.2 : 9.8}px "JetBrains Mono", ui-monospace, monospace`;
      const tw = ctx.measureText(tText).width;
      const padX = isBig ? 7.5 : 5.5;
      const pillW = Math.max(isBig ? 38 : 31, Math.ceil(tw + padX * 2));
      const pillH = isBig ? 21 : 17;
      const px = Math.round(p.x - pillW / 2);
      const py = Math.round(p.y - pillH / 2);
      const rad = p.kind === 'aws' ? 5 : pillH / 2;

      // Subtle shadow for crisp legibility over map terrain
      ctx.save();
      ctx.fillStyle = tempPillBg(p.t);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
      ctx.shadowBlur = hovered ? 10 : 5;
      ctx.shadowOffsetY = 2;
      drawRoundRectPath(ctx, px, py, pillW, pillH, rad);
      ctx.fill();
      ctx.restore();

      // Border (dashed for AWS meteo.kg, solid white for WMO, accent ring for active/hover)
      ctx.save();
      if (p.active || hovered) {
        ctx.strokeStyle = dark ? '#ffffff' : '#0d1520';
        ctx.lineWidth = 2.4;
        drawRoundRectPath(ctx, px - 1.5, py - 1.5, pillW + 3, pillH + 3, rad + 1.5);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = isBig ? 1.5 : 1.1;
      if (p.kind === 'aws') ctx.setLineDash([3.5, 2.2]);
      drawRoundRectPath(ctx, px, py, pillW, pillH, rad);
      ctx.stroke();
      ctx.restore();

      // Temperature text
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tText, p.x, p.y + 0.5);

      // Station name pill beneath (collision-free!)
      if (labelAllowed.has(p.id)) {
        ctx.font = '700 10.2px "Onest", -apple-system, sans-serif';
        const nw = ctx.measureText(p.name).width;
        const lw = Math.ceil(nw + 10);
        const lh = 15;
        const lx = Math.round(p.x - lw / 2);
        const ly = Math.round(py + pillH + 2);
        ctx.fillStyle = dark ? 'rgba(13, 18, 25, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        drawRoundRectPath(ctx, lx, ly, lw, lh, 4);
        ctx.fill();
        ctx.fillStyle = dark ? '#edf2f7' : '#0d1520';
        ctx.fillText(p.name, p.x, ly + lh / 2 + 0.4);
      }

      hitBoxes.push({ x1: px - 4, y1: py - 4, x2: px + pillW + 4, y2: py + pillH + (labelAllowed.has(p.id) ? 18 : 4), item: p });
    }

    state.mapHitBoxes = hitBoxes;
  }

  function hitTestMapPoint(pt) {
    const boxes = state.mapHitBoxes;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (pt.x >= b.x1 && pt.x <= b.x2 && pt.y >= b.y1 && pt.y <= b.y2) return b.item;
    }
    return null;
  }

  function renderMapMarkers(fitBounds = false) {
    if (!state.mapInstance || !state.catalog || typeof L === 'undefined') return;
    updateMapLayerCounts();

    if (fitBounds) {
      const preset = MAP_REGION_BOUNDS[state.mapRegion];
      if (preset) {
        state.mapInstance.fitBounds(preset, { padding: [30, 30], maxZoom: 11, animate: true, duration: 0.45 });
      } else {
        const items = collectVisibleMapItems();
        if (items.length) {
          state.mapInstance.fitBounds(L.latLngBounds(items.map((x) => [x.lat, x.lon])), { padding: [34, 34], maxZoom: 11, animate: true, duration: 0.45 });
        }
      }
    }

    scheduleCanvasPinsDraw();

    const upd = $('mapUpdatedLabel');
    if (upd) {
      const parts = [];
      if (state.catalog.updatedLocal) parts.push(`ВМО ${state.catalog.updatedLocal.replace(/\.\d{4}\s+/, ' ')}`);
      if (state.awsData && state.awsData.updatedLocal) parts.push(`АМС ${state.awsData.updatedLocal.replace(/\.\d{4}\s+/, ' ')}`);
      upd.textContent = parts.join(' · ');
    }
  }

  function renderMapView() {
    renderMapFilters();
    updateMapLayerCounts();
    const el = $('stationsMap');
    if (!el) return;
    if (typeof L === 'undefined') {
      el.innerHTML = '<div class="muted" style="padding:36px;text-align:center">Не удалось загрузить библиотеку карты Leaflet. Проверьте подключение к интернету.</div>';
      return;
    }

    const firstInit = !state.mapInstance;
    if (firstInit) {
      const map = L.map('stationsMap', {
        center: [42.6, 75.5],
        zoom: 7,
        zoomSnap: 1,
        zoomDelta: 1,
        wheelPxPerZoomLevel: 140,
        wheelDebounceTime: 90,
        zoomAnimation: true,
        fadeAnimation: true,
        inertia: true,
        inertiaDeceleration: 3000,
        zoomControl: true,
        scrollWheelZoom: true,
        preferCanvas: true,
      });
      state.mapInstance = map;
      updateMapTiles();

      // Single Retina Canvas overlay inside markerPane (above tiles, strictly BELOW popups!)
      const canvas = document.createElement('canvas');
      canvas.className = 'wx-canvas-pins leaflet-zoom-animated';
      map.getPanes().markerPane.appendChild(canvas);
      state.mapCanvas = canvas;

      // Smoothly scale canvas during Leaflet's native zoom animation, then redraw crisp Retina on zoomend
      map.on('zoomanim', (ev) => {
        const scale = map.getZoomScale(ev.zoom);
        const curTopLeft = map.containerPointToLayerPoint([0, 0]);
        const offset = map._latLngToNewLayerPoint(map.layerPointToLatLng(curTopLeft), ev.zoom, ev.center);
        L.DomUtil.setTransform(canvas, offset, scale);
      });
      map.on('move viewreset resize zoomend moveend', scheduleCanvasPinsDraw);
      map.on('mousemove', (ev) => {
        const hit = hitTestMapPoint(ev.containerPoint);
        const nextId = hit ? hit.id : null;
        if (nextId !== state.mapHoverId) {
          state.mapHoverId = nextId;
          el.classList.toggle('is-pin-hover', Boolean(hit));
          scheduleCanvasPinsDraw();
        }
      });
      map.on('mouseout', () => {
        if (state.mapHoverId !== null) {
          state.mapHoverId = null;
          el.classList.remove('is-pin-hover');
          scheduleCanvasPinsDraw();
        }
      });
      map.on('click', (ev) => {
        const hit = hitTestMapPoint(ev.containerPoint);
        if (!hit) return;
        const content = hit.kind === 'aws' ? buildAwsPopupEl(hit.raw) : buildMapPopupEl(hit.raw);
        L.popup({ maxWidth: 270, closeButton: true, offset: [0, -14] })
          .setLatLng([hit.lat, hit.lon])
          .setContent(content)
          .openOn(map);
      });
    }

    renderMapMarkers(firstInit);
    setTimeout(() => {
      if (state.mapInstance) {
        state.mapInstance.invalidateSize(false);
        if (firstInit) renderMapMarkers(true);
        else scheduleCanvasPinsDraw();
      }
    }, 60);
  }

  function renderMonthControls() {
    const months = state.index.months;
    const pillsEl = $('monthPills');
    pillsEl.innerHTML = '';

    const recent = months.slice(-6);
    if (!recent.some((m) => m.key === state.currentKey)) {
      const curObj = months.find((m) => m.key === state.currentKey);
      if (curObj) recent.unshift(curObj);
    }

    for (const m of recent) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'month-pill' + (m.key === state.currentKey ? ' active' : '');
      const liveDot = !m.complete ? '<span class="pill-dot" title="Текущий месяц"></span>' : '';
      btn.innerHTML = `${MONTHS_SHORT[m.month - 1]} ${m.year}${liveDot}`;
      btn.addEventListener('click', () => selectMonthKey(m.key));
      pillsEl.appendChild(btn);
    }

    const selM = $('selectMonth');
    const selY = $('selectYear');
    const [cy, cm] = state.currentKey.split('-').map(Number);

    if (!selM.options.length) {
      MONTHS_NOM.forEach((name, idx) => {
        const opt = document.createElement('option');
        opt.value = idx + 1;
        opt.textContent = name;
        selM.appendChild(opt);
      });
    }
    const years = [...new Set(months.map((m) => m.year))].sort();
    selY.innerHTML = '';
    years.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      selY.appendChild(opt);
    });
    selM.value = String(cm);
    selY.value = String(cy);
  }

  /* ===================== TAB 1: MONTHLY MONITOR ===================== */
  function renderMonitor(doc) {
    const { year, month, days, summary } = doc;
    const st = state.climate.station;
    const mIdx = month - 1;
    const normSet = getNormSet();
    const normT = normSet.monthly.tMean[mIdx];
    const normP = normSet.monthly.precip[mIdx];
    const normDailyMin = normSet.daily.tMin;
    const normDailyMean = normSet.daily.tMean;
    const normDailyMax = normSet.daily.tMax;

    const isAws = Boolean(st.isAws || state.climate.isAws);
    $('monitorTitle').textContent = isAws
      ? `Погода · ${st.name}. ${MONTHS_NOM[mIdx]} ${year} г.`
      : `Погода в ${st.prep}. ${MONTHS_NOM[mIdx]} ${year} г.`;
    $('chartTitle').textContent = `Ход температуры и осадков · ${MONTHS_NOM[mIdx]} ${year}`;
    $('notesStationPill').textContent = isAws ? `АМС #${st.rawId || st.id}` : `ВМО ${st.id}`;

    const statusPart = summary.complete
      ? `Данные за ${summary.daysCount} из ${summary.daysInMonth} суток ${MONTHS_GEN[mIdx]} ${year} года`
      : `Оперативные данные за 1–${summary.daysExpected} ${MONTHS_GEN[mIdx]} ${year} г. (обновлено ${doc.updatedLocal})`;
    $('monitorSubtitle').textContent = `${statusPart} · Базовая норма: ${normSet.label}.`;

    const observedNorms = [];
    const observedAnoms = [];
    for (const d of days) {
      if (d.tMean !== null) {
        const md = `${pad2(month)}-${pad2(d.day)}`;
        const nd = normDailyMean[md];
        if (nd !== undefined && nd !== null) {
          observedNorms.push(nd);
          observedAnoms.push(d.tMean - nd);
        }
      }
    }
    const isPartialMonth = !summary.complete;
    const periodNormT = observedNorms.length
      ? Number((observedNorms.reduce((a, b) => a + b, 0) / observedNorms.length).toFixed(1))
      : normT;
    const monthAnom = isPartialMonth
      ? (observedAnoms.length ? Number((observedAnoms.reduce((a, b) => a + b, 0) / observedAnoms.length).toFixed(1)) : null)
      : (summary.tMean !== null && normT !== null ? Number((summary.tMean - normT).toFixed(1)) : null);
    const effectiveNormT = isPartialMonth ? periodNormT : normT;

    const precipPct = normP !== null && normP > 0 && summary.precip !== null ? Math.round((summary.precip / normP) * 100) : null;
    const rank = (!isAws && summary.complete) ? computeMonthRank(month, summary.tMean, year) : null;

    const pal = chartPalette();
    const kpiData = [
      {
        label: 'Средняя температура',
        val: summary.tMean !== null ? `${fmtT(summary.tMean, true)}°` : '—',
        cls: anomClass(monthAnom),
        accent: monthAnom > 1 ? pal.red : (monthAnom < -1 ? pal.blue : pal.green),
        sub: monthAnom !== null
          ? `<span class="badge-anom ${badgeClass(monthAnom)}">${fmtAnom(monthAnom)}°</span> ${isPartialMonth ? 'от нормы дней' : 'от нормы'} (${fmtT(effectiveNormT, true)}°)`
          : `Норма: ${fmtT(effectiveNormT, true)}°`,
      },
      {
        label: 'Сумма осадков',
        val: summary.precip !== null ? `${summary.precip.toFixed(1)} мм` : '—',
        cls: '',
        accent: pal.precip,
        sub: precipPct !== null ? `${precipPct}% от нормы (${normP} мм)` : (normP !== null ? `Средняя: ${normP} мм` : 'Накопление осадков'),
      },
      {
        label: 'Максимум месяца',
        val: summary.absMax ? `${fmtT(summary.absMax.value, true)}°` : '—',
        cls: 'c-red',
        accent: pal.red,
        sub: summary.absMax ? `${summary.absMax.day} ${MONTHS_GEN[mIdx]} ${year}` : 'Нет данных',
      },
      {
        label: 'Минимум месяца',
        val: summary.absMin ? `${fmtT(summary.absMin.value)}°` : '—',
        cls: 'c-blue',
        accent: pal.blue,
        sub: summary.absMin ? `${summary.absMin.day} ${MONTHS_GEN[mIdx]} ${year}` : 'Нет данных',
      },
    ];

    $('kpiGrid').innerHTML = kpiData.map((k, idx) => `
      <div class="kpi" style="--i:${idx}; --accent:${k.accent}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-val ${k.cls}">${k.val}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>
    `).join('');

    let rankBadge = '';
    if (rank) {
      if (rank.isWarmRecord) rankBadge = '<span class="record-tag">РЕКОРД ТЕПЛА</span>';
      else if (rank.isColdRecord) rankBadge = '<span class="record-tag">РЕКОРД ХОЛОДА</span>';
      else if (rank.warmRank <= 10) rankBadge = `<span class="rank-tag">${rank.warmRank}-й самый тёплый ${MONTHS_NOM[mIdx].toLowerCase()} с ${rank.minYr} г.</span>`;
      else if (rank.coldRank <= 10) rankBadge = `<span class="rank-tag">${rank.coldRank}-й самый холодный ${MONTHS_NOM[mIdx].toLowerCase()} с ${rank.minYr} г.</span>`;
    }

    const p1 = isAws
      ? `Накопленная средняя ${MONTHS_GEN[mIdx]} по данным этой АМС: <span class="mono-num">${fmtT(normT, true)}°</span> `
        + `(накоплено: <strong>${state.climate.accumulatedDays || 1} сут.</strong>). `
        + `Фактическая средняя за текущие дни: <span class="mono-num">${fmtT(summary.tMean, true)}°</span>`
        + (monthAnom !== null ? `. Отклонение от накопленной средней: <span class="mono-num ${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</span>.` : '.')
      : (isPartialMonth
        ? `Норма среднемесячной температуры ${MONTHS_GEN[mIdx]} (${state.normPeriod}): <span class="mono-num">${fmtT(normT, true)}°</span> `
          + `(норма за учтённые дни: <span class="mono-num">${fmtT(periodNormT, true)}°</span>). `
          + `Фактическая средняя за прошедшие дни: <span class="mono-num">${fmtT(summary.tMean, true)}°</span>. `
          + `Отклонение от нормы: <span class="mono-num ${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</span>.`
        : `Норма среднемесячной температуры ${MONTHS_GEN[mIdx]} (${state.normPeriod}): <span class="mono-num">${fmtT(normT, true)}°</span>. `
          + `Фактическая температура месяца по данным наблюдений: <span class="mono-num">${fmtT(summary.tMean, true)}°</span>. `
          + `Отклонение от нормы: <span class="mono-num ${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</span>.${rankBadge}`);

    const p2 = isAws
      ? `Выпало осадков по датчику АМС: <span class="mono-num">${summary.precip !== null ? summary.precip.toFixed(1) : '—'} мм</span>.`
      : `Норма суммы осадков в ${MONTHS_PREP[mIdx]}: <span class="mono-num">${normP} мм</span>. `
        + `Выпало осадков: <span class="mono-num">${summary.precip !== null ? summary.precip.toFixed(1) : '—'} мм</span>. `
        + (precipPct !== null ? `Эта сумма составляет <span class="mono-num">${precipPct}%</span> от нормы.` : '');

    const p3 = (summary.absMin && summary.absMax)
      ? `Самая низкая температура воздуха (<span class="mono-num c-blue">${fmtT(summary.absMin.value)}°</span>) была <strong>${summary.absMin.day} ${MONTHS_GEN[mIdx]}</strong>. `
        + `Самая высокая температура воздуха (<span class="mono-num c-red">${fmtT(summary.absMax.value, true)}°</span>) была <strong>${summary.absMax.day} ${MONTHS_GEN[mIdx]}</strong>.`
      : 'Наблюдения за текущий месяц накапливаются.';

    $('summaryProse').innerHTML = `<p>${p1}</p><p>${p2}</p><p>${p3}</p>`;

    // Daily table
    $('tableMeta').textContent = `${summary.daysCount} / ${summary.daysExpected} сут.`;
    const tbody = $('dailyTableBody');
    tbody.innerHTML = '';

    const enriched = days.map((d) => {
      const md = `${pad2(month)}-${pad2(d.day)}`;
      const nMin = normDailyMin[md];
      const nMean = normDailyMean[md];
      const nMax = normDailyMax[md];
      const rec = getEffectiveDailyRecord(md, year, d);
      const anom = d.tMean !== null && nMean !== undefined ? Number((d.tMean - nMean).toFixed(1)) : null;
      return { ...d, md, nMin, nMean, nMax, rec, anom, beatsRecMax: rec.brokenMaxThisYear, beatsRecMin: rec.brokenMinThisYear };
    });

    enriched.forEach((d) => {
      const tr = document.createElement('tr');
      tr.dataset.day = String(d.day);
      if (d.obs === 0) tr.className = 'row-missing';
      const dow = DOW_SHORT[new Date(year, month - 1, d.day).getDay()];

      const obsHint = d.partial
        ? `<span class="day-obs" title="Сутки ещё не завершены (${d.obs} зам.)">идут</span>`
        : (!isAws && d.obs > 0 && d.obs < 6
          ? `<span class="day-obs" title="Неполный набор сводок: ${d.obs} из 8">${d.obs}/8</span>`
          : '');

      const maxRecBadge = d.beatsRecMax
        ? `<span class="rec-mark rec-mark-hi" title="Новый максимум дня (прежний ${d.rec.prevMaxSrc} ${d.rec.prevMaxYear}: ${fmtT(d.rec.prevMax, true)}°)">▲</span>`
        : '';
      const minRecBadge = d.beatsRecMin
        ? `<span class="rec-mark rec-mark-lo" title="Новый минимум дня (прежний ${d.rec.prevMinSrc} ${d.rec.prevMinYear}: ${fmtT(d.rec.prevMin)}°)">▼</span>`
        : '';

      const precipStr = d.precip === null ? '—' : `<span class="precip-val ${d.precip > 0 ? 'has-rain' : ''}">${d.precip.toFixed(1)}</span>`;
      const snowStr = d.snow !== null && d.snow > 0 ? `<span class="snow-chip" title="Высота снега: ${d.snow} см">❄ ${d.snow}</span>` : '';

      let anomHtml = '<span class="c-muted">—</span>';
      if (d.anom !== null) {
        const wPct = Math.min(50, Math.round((Math.abs(d.anom) / 10) * 50));
        const barCls = d.anom > 1.0 ? 'anom-bar-pos' : (d.anom < -1.0 ? 'anom-bar-neg' : 'anom-bar-neu');
        const barSide = d.anom >= 0 ? 'left:50%' : 'right:50%';
        anomHtml = `
          <span class="anom-cell">
            <span class="anom-bar-track" aria-hidden="true">
              <span class="anom-bar-fill ${barCls}" style="${barSide};width:${wPct}%"></span>
            </span>
            <span class="${anomClass(d.anom)}">${fmtAnom(d.anom)}</span>
          </span>`;
      }

      tr.innerHTML = `
        <td class="day-cell"><span class="day-num">${d.day}</span><span class="day-dow">${dow}</span>${obsHint}</td>
        <td class="c-blue">${fmtT(d.tMin)}${minRecBadge}</td>
        <td class="c-green">${fmtT(d.tMean)}</td>
        <td class="c-red">${fmtT(d.tMax)}${maxRecBadge}</td>
        <td>${anomHtml}</td>
        <td>${precipStr}${snowStr}</td>
      `;

      tr.addEventListener('mouseenter', (ev) => {
        if (window.innerWidth > 760) highlightDay(d.day, false);
      });
      tr.addEventListener('click', () => {
        const useDocked = window.innerWidth <= 760;
        highlightDay(d.day, useDocked);
        if (useDocked) {
          const card = $('mobileDayCard');
          if (card && !card.hidden) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
      tbody.appendChild(tr);
    });

    tbody.onmouseleave = () => {
      if (window.innerWidth > 760) dismissAllChartTips(false);
    };

    const validMins = enriched.filter((d) => d.tMin !== null).map((d) => d.tMin);
    const validMaxs = enriched.filter((d) => d.tMax !== null).map((d) => d.tMax);
    const avgMin = validMins.length ? (validMins.reduce((a, b) => a + b, 0) / validMins.length) : null;
    const avgMax = validMaxs.length ? (validMaxs.reduce((a, b) => a + b, 0) / validMaxs.length) : null;
    $('dailyTableFoot').innerHTML = `
      <tr>
        <td class="day-cell">Итого / ср.</td>
        <td class="c-blue">${fmtT(avgMin)}</td>
        <td class="c-green">${fmtT(summary.tMean)}</td>
        <td class="c-red">${fmtT(avgMax)}</td>
        <td class="${anomClass(monthAnom)}">${fmtAnom(monthAnom)}</td>
        <td>${summary.precip !== null ? summary.precip.toFixed(1) : '—'}</td>
      </tr>
    `;

    state.lastEnriched = enriched;
    state.lastDoc = doc;
    renderTemperatureChart(enriched, doc);

    const mRec = state.climate.monthlyRecords[mIdx];
    const gsodInfo = state.climate.hasGsodRecords
      ? `NOAA GSOD (${state.climate.gsodSpan} гг.) + накопление с 2026 г.`
      : `накопление по сводкам станции с 2026 г.`;
    const recText = mRec && mRec.warmestMonth.value !== null
      ? `Рекорды ${MONTHS_GEN[mIdx]} по летописи (${state.climate.historySpanT}): самый тёплый — <strong>${fmtT(mRec.warmestMonth.value, true)}° (${mRec.warmestMonth.year})</strong>, самый холодный — <strong>${fmtT(mRec.coldestMonth.value)}° (${mRec.coldestMonth.year})</strong>.`
      : '';

    const tzOff = st.utcOffset || 6;
    const metBoundaryTxt = tzOff === 5 ? '23:00 по Алматы (UTC+5)' : '00:00 по Бишкеку (UTC+6)';
    if (isAws) {
      $('notesList').innerHTML = `
        <li><strong>Автоматическая станция Кыргызгидромета.</strong> Данные поступают напрямую с сети ЦСДН <a href="https://www.meteo.kg/ru/" target="_blank" rel="noopener">meteo.kg</a> (${st.fullName || st.name}, ${st.lat.toFixed(2)}°N, ${st.lon.toFixed(2)}°E). Наш скрипт автоматически собирает и сохраняет замеры каждые 3 часа в GitHub.</li>
        <li><strong>Живой самонакапливающийся климат.</strong> У новых АМС нет многолетней советской летописи, поэтому климат строится из реальных накопленных наблюдений (сейчас: <strong>${state.climate.accumulatedDays || 1} сут.</strong>, ${state.climate.accumulatedMonths || 1} из 12 мес.). В первый день средняя месяца равна средней этого дня, за первый год складывается климат года, а за несколько лет формируются полноценные многолетние средние и рекорды.</li>
        <li><strong>Точка росы и ветер.</strong> Температура точки росы (<code>Td</code>) в архиве рассчитывается автоматически по формуле Магнуса из показаний температуры и влажности датчика АМС.</li>
      `;
    } else {
      $('notesList').innerHTML = `
        <li><strong>Источник данных.</strong> Оперативные значения рассчитаны по синоптическим сводкам метеостанции <strong>${st.name}</strong> (ВМО ${st.id}, ${st.lat.toFixed(2)}°N, ${st.lon.toFixed(2)}°E, ${st.elevation} м) с <a href="https://www.pogodaiklimat.ru/weather.php?id=${st.id}" target="_blank" rel="noopener">pogodaiklimat.ru</a>. Автообновление работает каждые 3 часа, архив сохраняется в GitHub начиная с сентября 2026 года.</li>
        <li><strong>Метеорологические сутки.</strong> Начинаются в 18:00 UTC (${metBoundaryTxt}). Средняя — по срокам 18:00 UTC пред. дня — 15:00 UTC; минимум включает ночной <code>Tmin</code> (03/06 UTC), максимум — дневной <code>Tmax</code> (15/18 UTC). Для текущего месяца отклонение считается по норме уже прошедших суток.</li>
        <li><strong>Нормы и суточные рекорды.</strong> Норма 1991–2020: ${state.climate.normals['1991-2020'].label}; норма 1961–1990: ${state.climate.normals['1961-1990'].label}. Суточные рекорды (ромбы на графике): ${gsodInfo}. ${recText}</li>
      `;
    }
  }

  function setActiveTableRow(day) {
    if (activeTableRow) {
      if (Number(activeTableRow.dataset.day) === day) return;
      activeTableRow.classList.remove('row-active');
      activeTableRow = null;
    }
    if (day !== null && day !== undefined) {
      const row = document.querySelector(`#dailyTableBody tr[data-day="${day}"]`);
      if (row) {
        row.classList.add('row-active');
        activeTableRow = row;
      }
    }
  }

  function dismissAllChartTips(clearDocked = true) {
    if (!tipVisible && !clearDocked) return;
    const t1 = $('chartTooltip'); if (t1 && !t1.hidden) t1.hidden = true;
    const t2 = $('annualTooltip'); if (t2 && !t2.hidden) t2.hidden = true;
    const t3 = $('chronTooltip'); if (t3 && !t3.hidden) t3.hidden = true;
    if (clearDocked) {
      const card = $('mobileDayCard'); if (card && !card.hidden) card.hidden = true;
      const g = document.getElementById('chartGuide');
      if (g) g.setAttribute('visibility', 'hidden');
      setActiveTableRow(null);
      tipVisible = false;
    } else {
      const card = $('mobileDayCard');
      tipVisible = Boolean(card && !card.hidden);
    }
  }

  function highlightDay(day, docked = false) {
    setActiveTableRow(day);
    const guide = document.getElementById('chartGuide');
    if (guide && guide._showDay) guide._showDay(day, docked);
  }

  function renderTemperatureChart(enriched, doc) {
    const svg = $('tempChart');
    const tooltip = $('chartTooltip');
    svg.innerHTML = '';

    const pal = chartPalette();
    const daysTotal = doc.summary.daysInMonth;
    const showPrecip = state.showPrecip;
    const W = 880;
    const H_TEMP = 340;
    const H_PRECIP = showPrecip ? 78 : 0;
    const H = H_TEMP + H_PRECIP + 26;
    const pad = { top: 20, right: 20, bottom: 26, left: 46 };
    const plotW = W - pad.left - pad.right;
    const tempBottom = H_TEMP - 18;
    const tempH = tempBottom - pad.top;

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const defs = svgEl('defs');
    const bgGrad = svgEl('linearGradient', { id: 'chartBgGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
    bgGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': pal.bgTop }));
    bgGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': pal.bgBot }));
    defs.appendChild(bgGrad);

    const bandGrad = svgEl('linearGradient', { id: 'diurnalBand', x1: '0', y1: '0', x2: '0', y2: '1' });
    bandGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': pal.bandTop, 'stop-opacity': pal.bandOp }));
    bandGrad.appendChild(svgEl('stop', { offset: '55%', 'stop-color': pal.bandMid, 'stop-opacity': '0.06' }));
    bandGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': pal.bandBot, 'stop-opacity': pal.bandOp }));
    defs.appendChild(bandGrad);
    svg.appendChild(defs);

    const yVals = [];
    for (let d = 1; d <= daysTotal; d++) {
      const md = `${pad2(doc.month)}-${pad2(d)}`;
      const item = enriched.find((x) => x.day === d) || null;
      if (item) {
        if (item.tMin !== null) yVals.push(item.tMin);
        if (item.tMean !== null) yVals.push(item.tMean);
        if (item.tMax !== null) yVals.push(item.tMax);
      }
      if (state.showNormals) {
        const ns = getNormSet().daily;
        if (ns.tMin[md] !== undefined && ns.tMin[md] !== null) yVals.push(ns.tMin[md]);
        if (ns.tMean[md] !== undefined && ns.tMean[md] !== null) yVals.push(ns.tMean[md]);
        if (ns.tMax[md] !== undefined && ns.tMax[md] !== null) yVals.push(ns.tMax[md]);
      }
      if (state.showRecords) {
        const r = getEffectiveDailyRecord(md, doc.year, item);
        if (r.min !== null) yVals.push(r.min);
        if (r.max !== null) yVals.push(r.max);
      }
    }

    const rawMin = Math.min(...yVals, -5);
    const rawMax = Math.max(...yVals, 10);
    const yMin = Math.floor((rawMin - 2) / 5) * 5;
    const yMax = Math.ceil((rawMax + 2) / 5) * 5;

    const xOf = (day) => pad.left + ((day - 1) / Math.max(1, daysTotal - 1)) * plotW;
    const yOf = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * tempH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#chartBgGrad)', rx: 12 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: tempH, fill: pal.plot, rx: 4 }));

    for (let v = yMin; v <= yMax; v += 5) {
      const y = yOf(v);
      const isZero = v === 0;
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: isZero ? pal.zero : pal.grid,
        'stroke-width': isZero ? 1.4 : 1,
        'stroke-dasharray': isZero ? '4,3' : null,
      }));
      svg.appendChild(svgEl('text', {
        x: pad.left - 8, y: y + 4, 'text-anchor': 'end',
        fill: isZero ? pal.zeroText : pal.axisText,
        'font-family': 'JetBrains Mono, monospace', 'font-size': 11, 'font-weight': isZero ? 700 : 500,
      }, `${v}°`));
    }

    const xAxisY = showPrecip ? (H - 9) : (tempBottom + 18);
    for (let d = 1; d <= daysTotal; d++) {
      const x = xOf(d);
      svg.appendChild(svgEl('line', { x1: x, y1: pad.top, x2: x, y2: tempBottom, stroke: pal.vgrid, 'stroke-width': 1 }));
      svg.appendChild(svgEl('text', {
        x, y: xAxisY, 'text-anchor': 'middle', fill: pal.axisText,
        'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8, 'font-weight': 500,
      }, String(d)));
    }

    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: tempH, fill: 'none', stroke: pal.border, 'stroke-width': 1, rx: 4 }));

    // Diurnal envelope
    let bandSeg = [];
    const flushBand = () => {
      if (bandSeg.length >= 2) {
        const top = bandSeg.map((p) => `${p.x.toFixed(1)},${p.yMax.toFixed(1)}`);
        const bot = [...bandSeg].reverse().map((p) => `${p.x.toFixed(1)},${p.yMin.toFixed(1)}`);
        svg.appendChild(svgEl('polygon', { points: top.concat(bot).join(' '), fill: 'url(#diurnalBand)', class: 'svg-pop', style: '--delay: 240ms' }));
      }
      bandSeg = [];
    };
    for (let d = 1; d <= daysTotal; d++) {
      const item = enriched.find((x) => x.day === d);
      if (item && item.tMax !== null && item.tMin !== null) bandSeg.push({ x: xOf(d), yMax: yOf(item.tMax), yMin: yOf(item.tMin) });
      else flushBand();
    }
    flushBand();

    function drawSeries(points, color, width, animate = false, delayMs = 0) {
      let seg = [];
      const flush = () => {
        if (seg.length >= 2) {
          let len = 0;
          for (let i = 1; i < seg.length; i++) len += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]);
          svg.appendChild(svgEl('polyline', {
            points: seg.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
            fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            class: animate ? 'svg-draw' : null,
            style: animate ? `--len:${Math.ceil(len + 10)};--delay:${delayMs}ms` : null,
          }));
        } else if (seg.length === 1) {
          svg.appendChild(svgEl('circle', { cx: seg[0][0], cy: seg[0][1], r: width + 1, fill: color }));
        }
        seg = [];
      };
      for (const p of points) {
        if (p === null) flush();
        else seg.push(p);
      }
      flush();
    }

    if (state.showNormals) {
      const ns = getNormSet().daily;
      const nMaxPts = [], nMeanPts = [], nMinPts = [];
      for (let d = 1; d <= daysTotal; d++) {
        const md = `${pad2(doc.month)}-${pad2(d)}`;
        nMaxPts.push(ns.tMax[md] !== undefined && ns.tMax[md] !== null ? [xOf(d), yOf(ns.tMax[md])] : null);
        nMeanPts.push(ns.tMean[md] !== undefined && ns.tMean[md] !== null ? [xOf(d), yOf(ns.tMean[md])] : null);
        nMinPts.push(ns.tMin[md] !== undefined && ns.tMin[md] !== null ? [xOf(d), yOf(ns.tMin[md])] : null);
      }
      drawSeries(nMaxPts, pal.normRed, 1.35);
      drawSeries(nMeanPts, pal.normGreen, 1.35);
      drawSeries(nMinPts, pal.normBlue, 1.35);
    }

    const maxPts = [], meanPts = [], minPts = [];
    for (let d = 1; d <= daysTotal; d++) {
      const item = enriched.find((x) => x.day === d);
      maxPts.push(item && item.tMax !== null ? [xOf(d), yOf(item.tMax)] : null);
      meanPts.push(item && item.tMean !== null ? [xOf(d), yOf(item.tMean)] : null);
      minPts.push(item && item.tMin !== null ? [xOf(d), yOf(item.tMin)] : null);
    }
    drawSeries(minPts, pal.blue, 2.4, true, 40);
    drawSeries(meanPts, pal.green, 2.8, true, 110);
    drawSeries(maxPts, pal.red, 2.4, true, 0);

    if (state.showRecords) {
      for (let d = 1; d <= daysTotal; d++) {
        const md = `${pad2(doc.month)}-${pad2(d)}`;
        const item = enriched.find((x) => x.day === d) || null;
        const rec = getEffectiveDailyRecord(md, doc.year, item);
        const x = xOf(d);
        if (rec.max !== null) {
          const y = yOf(rec.max);
          const r = rec.brokenMaxThisYear ? 4.6 : 3.6;
          svg.appendChild(svgEl('polygon', {
            points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`,
            fill: pal.red,
            stroke: rec.brokenMaxThisYear ? pal.dotStroke : null,
            'stroke-width': rec.brokenMaxThisYear ? 1.5 : null,
          }));
        }
        if (rec.min !== null) {
          const y = yOf(rec.min);
          const r = rec.brokenMinThisYear ? 4.6 : 3.6;
          svg.appendChild(svgEl('polygon', {
            points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`,
            fill: pal.blue,
            stroke: rec.brokenMinThisYear ? pal.dotStroke : null,
            'stroke-width': rec.brokenMinThisYear ? 1.5 : null,
          }));
        }
      }
    }

    if (showPrecip) {
      const pTop = tempBottom + 14;
      const pH = H_PRECIP - 16;
      const pBottom = pTop + pH;
      const maxP = Math.max(5, ...enriched.map((d) => d.precip || 0));
      const pCeil = Math.ceil(maxP / 5) * 5;

      svg.appendChild(svgEl('rect', { x: pad.left, y: pTop, width: plotW, height: pH, fill: pal.plot, stroke: pal.border, 'stroke-width': 1, rx: 4 }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pTop + 11, 'text-anchor': 'end', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10 }, `${pCeil} мм`));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pBottom - 1, 'text-anchor': 'end', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10 }, '0'));

      const barW = Math.max(7, Math.min(18, (plotW / daysTotal) * 0.56));
      enriched.forEach((d) => {
        if (!d.precip || d.precip <= 0) return;
        const bh = Math.max(4, (d.precip / pCeil) * (pH - 14));
        const x = xOf(d.day) - barW / 2;
        const y = pBottom - bh;
        svg.appendChild(svgEl('rect', {
          x, y, width: barW, height: bh, rx: 3,
          fill: d.snow ? pal.precipSnow : pal.precip,
          class: 'svg-bar', style: `--delay:${160 + d.day * 14}ms`,
        }));
        svg.appendChild(svgEl('text', {
          x: xOf(d.day), y: y - 3, 'text-anchor': 'middle',
          fill: pal.precipText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.8, 'font-weight': 700,
        }, d.precip.toFixed(1).replace(/\.0$/, '')));
      });
    }

    const guideGroup = svgEl('g', { id: 'chartGuide', visibility: 'hidden' });
    const guideLine = svgEl('line', {
      x1: 0, y1: pad.top, x2: 0, y2: showPrecip ? (H - 22) : tempBottom,
      stroke: pal.guide, 'stroke-width': 1.25, 'stroke-dasharray': '3,3',
    });
    const dotMax = svgEl('circle', { r: 5, fill: pal.red, stroke: pal.dotStroke, 'stroke-width': 2 });
    const dotMean = svgEl('circle', { r: 5, fill: pal.green, stroke: pal.dotStroke, 'stroke-width': 2 });
    const dotMin = svgEl('circle', { r: 5, fill: pal.blue, stroke: pal.dotStroke, 'stroke-width': 2 });
    guideGroup.appendChild(guideLine);
    guideGroup.appendChild(dotMax);
    guideGroup.appendChild(dotMean);
    guideGroup.appendChild(dotMin);
    svg.appendChild(guideGroup);

    function showDayTooltip(day, pointerX = null, pointerY = null, docked = false) {
      const md = `${pad2(doc.month)}-${pad2(day)}`;
      const item = enriched.find((x) => x.day === day) || null;
      const ns = getNormSet().daily;
      const rec = getEffectiveDailyRecord(md, doc.year, item);
      const x = xOf(day);

      guideGroup.setAttribute('visibility', 'visible');
      guideLine.setAttribute('x1', x);
      guideLine.setAttribute('x2', x);

      const setDot = (el, val) => {
        if (val !== null && val !== undefined) {
          el.setAttribute('cx', x); el.setAttribute('cy', yOf(val)); el.setAttribute('visibility', 'visible');
        } else {
          el.setAttribute('visibility', 'hidden');
        }
      };
      setDot(dotMax, item ? item.tMax : null);
      setDot(dotMean, item ? item.tMean : null);
      setDot(dotMin, item ? item.tMin : null);

      const dow = DOW_SHORT[new Date(doc.year, doc.month - 1, day).getDay()];
      const card = $('mobileDayCard');

      // Mobile / touch mode: render clean docked inspector below the chart (never covers the curves!)
      if (docked || window.innerWidth <= 760) {
        tooltip.hidden = true;
        if (!card) return;
        let body = '';
        if (item && item.obs > 0) {
          body = `
            <div class="di-grid">
              <div class="di-metric"><div class="di-metric-lbl">Мин</div><div class="di-metric-val c-blue">${fmtT(item.tMin)}°</div></div>
              <div class="di-metric"><div class="di-metric-lbl">Средняя</div><div class="di-metric-val c-green">${fmtT(item.tMean, true)}°</div></div>
              <div class="di-metric"><div class="di-metric-lbl">Макс</div><div class="di-metric-val c-red">${fmtT(item.tMax, true)}°</div></div>
            </div>
            <div class="di-meta">
              <span>Откл.: <strong class="${anomClass(item.anom)}">${fmtAnom(item.anom)}°</strong> (норма ${fmtT(ns.tMean[md], true)}°)</span>
              <span>Осадки: <strong>${item.precip !== null ? item.precip.toFixed(1) + ' мм' : '—'}</strong>${item.snow ? ` · ❄ ${item.snow} см` : ''}</span>
              ${rec && rec.max !== null ? `<span>Рекорды: <span class="c-blue">${fmtT(rec.min)}° (${rec.minYear})</span> / <span class="c-red">${fmtT(rec.max, true)}° (${rec.maxYear})</span></span>` : ''}
            </div>
          `;
        } else {
          body = `<div class="muted">Нет синоптических сводок · Норма дня: ${fmtT(ns.tMin[md])}° / ${fmtT(ns.tMean[md], true)}° / ${fmtT(ns.tMax[md], true)}°</div>`;
        }
        card.innerHTML = `
          <div class="di-head">
            <div class="di-title">${day} ${MONTHS_GEN[doc.month - 1]} ${doc.year} (${dow})</div>
            <button type="button" class="di-close" aria-label="Закрыть">✕</button>
          </div>
          ${body}
        `;
        card.querySelector('.di-close').addEventListener('click', () => dismissAllChartTips(true));
        card.hidden = false;
        tipVisible = true;
        return;
      }

      if (card) card.hidden = true;

      let html = `<div class="tt-date">${day} ${MONTHS_GEN[doc.month - 1]} ${doc.year} (${dow})</div>`;
      if (item && item.obs > 0) {
        html += `<div class="tt-row"><span class="tt-muted">Максимум</span><span class="tt-val tt-red">${fmtT(item.tMax, true)}° <small class="tt-muted">(${fmtT(ns.tMax[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Средняя</span><span class="tt-val tt-green">${fmtT(item.tMean, true)}° <small class="tt-muted">(${fmtT(ns.tMean[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Минимум</span><span class="tt-val tt-blue">${fmtT(item.tMin, true)}° <small class="tt-muted">(${fmtT(ns.tMin[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Отклонение</span><span class="tt-val">${fmtAnom(item.anom)}°</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Осадки</span><span class="tt-val">${item.precip !== null ? item.precip.toFixed(1) + ' мм' : '—'}${item.snow ? ` · ❄ ${item.snow} см` : ''}</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Сводки</span><span class="tt-val">${item.obs > 8 ? `${item.obs} сроков` : `${item.obs} / 8 сроков`}</span></div>`;
      } else if (item) {
        html += `<div class="tt-muted">Нет синоптических сводок за этот день</div>`;
      } else {
        html += `<div class="tt-muted">Норма: ${fmtT(ns.tMin[md])}° / ${fmtT(ns.tMean[md], true)}° / ${fmtT(ns.tMax[md], true)}°</div>`;
      }
      if (rec && (rec.max !== null || rec.min !== null)) {
        html += `<div class="tt-sep"></div>`;
        const maxExtra = rec.brokenMaxThisYear && rec.prevMax !== null ? `<br><small class="tt-muted">было ${fmtT(rec.prevMax, true)}° (${rec.prevMaxYear})</small>` : '';
        const minExtra = rec.brokenMinThisYear && rec.prevMin !== null ? `<br><small class="tt-muted">было ${fmtT(rec.prevMin)}° (${rec.prevMinYear})</small>` : '';
        html += `<div class="tt-row"><span class="tt-muted">Рекорд макс</span><span class="tt-val tt-red">${fmtT(rec.max, true)}° (${rec.maxYear}${rec.brokenMaxThisYear ? ' ★' : ''})${maxExtra}</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Рекорд мин</span><span class="tt-val tt-blue">${fmtT(rec.min)}° (${rec.minYear}${rec.brokenMinThisYear ? ' ★' : ''})${minExtra}</span></div>`;
      }
      tooltip.innerHTML = html;
      tooltip.hidden = false;
      tipVisible = true;

      const wrap = $('tempChartWrap');
      const rect = cachedSvgRect || svg.getBoundingClientRect();
      const px = pointerX !== null ? pointerX : (x / W) * rect.width;
      const py = pointerY !== null ? pointerY : 24;
      const ttW = tooltip.offsetWidth || 235;
      const left = Math.max(8, Math.min(wrap.clientWidth - ttW - 8, px + (px > rect.width * 0.58 ? -ttW - 14 : 16)));
      const top = Math.max(8, Math.min(Math.max(8, rect.height - tooltip.offsetHeight - 8), py));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }

    guideGroup._showDay = (d, docked = false) => showDayTooltip(d, null, null, docked);

    let cachedSvgRect = null;
    let lastHoverDay = null;
    const hit = svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: H - pad.top - 10, fill: 'transparent', style: 'cursor: crosshair;' });
    const dayFromClientX = (clientX) => {
      const rect = cachedSvgRect || svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
      return { day: Math.round(frac * (daysTotal - 1)) + 1, rect };
    };

    hit.addEventListener('pointerenter', () => { cachedSvgRect = svg.getBoundingClientRect(); }, { passive: true });
    // Desktop mouse hover only — narrow/mobile viewports NEVER open cards on move or scroll!
    hit.addEventListener('pointermove', (ev) => {
      if (ev.pointerType !== 'mouse' || window.innerWidth <= 760) return;
      const { day, rect } = dayFromClientX(ev.clientX);
      if (day !== lastHoverDay) {
        lastHoverDay = day;
        setActiveTableRow(day);
      }
      showDayTooltip(day, ev.clientX - rect.left, ev.clientY - rect.top - 20, false);
    });

    // Deliberate tap only (movement < 10px and no page scroll) -> clean docked card below chart
    let tapStart = null;
    let lastTappedDay = null;
    hit.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && window.innerWidth > 760) return;
      cachedSvgRect = svg.getBoundingClientRect();
      tapStart = { x: ev.clientX, y: ev.clientY, scrollY: window.scrollY };
    }, { passive: true });
    hit.addEventListener('pointerup', (ev) => {
      if (!tapStart) return;
      const dist = Math.hypot(ev.clientX - tapStart.x, ev.clientY - tapStart.y);
      const scrolled = Math.abs(window.scrollY - tapStart.scrollY);
      tapStart = null;
      if (dist > 10 || scrolled > 4) return; // user was scrolling — ignore!
      const { day } = dayFromClientX(ev.clientX);
      const card = $('mobileDayCard');
      if (card && !card.hidden && lastTappedDay === day) {
        dismissAllChartTips(true);
        lastTappedDay = null;
      } else {
        lastTappedDay = day;
        highlightDay(day, true);
      }
    }, { passive: true });
    hit.addEventListener('pointercancel', () => { tapStart = null; }, { passive: true });

    const hideHoverTip = () => {
      cachedSvgRect = null;
      lastHoverDay = null;
      tooltip.hidden = true;
      const card = $('mobileDayCard');
      if (!card || card.hidden) {
        guideGroup.setAttribute('visibility', 'hidden');
        setActiveTableRow(null);
        tipVisible = false;
      }
    };
    hit.addEventListener('mouseleave', hideHoverTip);
    svg.addEventListener('mouseleave', hideHoverTip);
    $('tempChartWrap').onmouseleave = hideHoverTip;
    svg.appendChild(hit);
  }

  /* ===================== TAB 2: 3-HOURLY SYNOPTIC ARCHIVE ===================== */
  function wxIcon(cloud, phen) {
    const p = (phen || '').toLowerCase();
    const c = (cloud || '').toLowerCase();
    if (p.includes('гроз')) return '⛈';
    if (p.includes('снег') || p.includes('метел') || p.includes('крупа')) return '❄️';
    if (p.includes('дожд') || p.includes('лив') || p.includes('морос')) return '🌧';
    if (p.includes('туман') || p.includes('дымк') || p.includes('мгла')) return '🌫';
    if (c.includes('ясно') || c.startsWith('0/')) return '☀️';
    if (c.startsWith('10/') || c.startsWith('9/') || c.startsWith('8/')) return '☁️';
    return '⛅';
  }

  function renderArchiveTab(archDoc) {
    state.lastArchive = archDoc;
    const st = state.climate.station;
    const tzOff = st.utcOffset || 6;
    const { year, month, rows } = archDoc;
    const mIdx = month - 1;

    const isAws = Boolean(st.isAws || state.climate.isAws);
    const tzLocalBtn = $('archiveTzLocalBtn');
    if (tzLocalBtn) tzLocalBtn.textContent = tzOff === 5 ? 'Алматы +5' : 'Бишкек +6';

    $('archiveTitle').textContent = isAws
      ? `Архив АМС · ${st.name}. ${MONTHS_NOM[mIdx]} ${year} г.`
      : `Архив погоды в ${st.prep}. ${MONTHS_NOM[mIdx]} ${year} г.`;
    const freqLabel = rows.length > 350 ? 'Часовые' : '3-часовые';
    $('archiveSubtitle').textContent = isAws
      ? `Накопленные автоматические замеры АМС Кыргызгидромета (meteo.kg, #${st.rawId || st.id}) — температура, точка росы Td, влажность, ветер и осадки.`
      : `${freqLabel} синоптические сводки станции ВМО ${st.id} — температура, ветер, облачность, явления, давление и осадки.`;

    // Build day list in selected TZ
    const parsed = rows.map((r) => {
      const dtUtc = new Date(r[0]);
      const dtLocal = new Date(dtUtc.getTime() + tzOff * 3600 * 1000);
      return {
        dtUtc, dtLocal,
        wdir: r[1], wspd: r[2], vis: r[3], phen: r[4], cloud: r[5],
        T: r[6], Td: r[7], rh: r[8], Po: r[9], Tmin: r[10], Tmax: r[11], R: r[12], S: r[13],
      };
    });

    // Populate day selector
    const sel = $('archiveDayFilter');
    const prevVal = state.archiveDay;
    const daysSet = [...new Set(parsed.map((o) => {
      const d = state.archiveTz === 'local' ? o.dtLocal : o.dtUtc;
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }))].sort();

    sel.innerHTML = `<option value="all">Весь месяц (${rows.length} сводок)</option>`;
    daysSet.forEach((ds) => {
      const [yy, mm, dd] = ds.split('-').map(Number);
      const opt = document.createElement('option');
      opt.value = ds;
      opt.textContent = `${dd} ${MONTHS_GEN[mm - 1]} ${yy}`;
      sel.appendChild(opt);
    });
    if (prevVal === 'all' || daysSet.includes(prevVal)) sel.value = prevVal;
    else { state.archiveDay = 'all'; sel.value = 'all'; }

    // Archive KPIs
    const ts = parsed.map((o) => o.T).filter((v) => v !== null);
    const winds = parsed.map((o) => o.wspd).filter((v) => v !== null);
    const press = parsed.map((o) => o.Po).filter((v) => v !== null);
    const snows = parsed.map((o) => o.S).filter((v) => v !== null);
    const pal = chartPalette();

    const archKpis = [
      { label: 'Сводок за месяц', val: String(parsed.length), cls: '', accent: pal.guide, sub: `Метеостанция ${st.id}` },
      { label: 'Макс. ветер', val: winds.length ? `${Math.max(...winds)} м/с` : '—', cls: '', accent: pal.precip, sub: winds.length ? `Средний: ${(winds.reduce((a, b) => a + b, 0) / winds.length).toFixed(1)} м/с` : 'Нет данных' },
      { label: 'Давление Po', val: press.length ? `${Math.round(press.reduce((a, b) => a + b, 0) / press.length)} гПа` : '—', cls: '', accent: pal.green, sub: press.length ? `${Math.min(...press).toFixed(0)} … ${Math.max(...press).toFixed(0)} гПа` : 'Нет данных' },
      { label: 'Снежный покров', val: snows.length ? `${Math.max(...snows)} см` : '0 см', cls: snows.length ? 'c-blue' : 'c-muted', accent: pal.blue, sub: ts.length ? `Диапазон T: ${fmtT(Math.min(...ts))}° … ${fmtT(Math.max(...ts), true)}°` : '' },
    ];
    $('archiveKpiGrid').innerHTML = archKpis.map((k, idx) => `
      <div class="kpi" style="--i:${idx}; --accent:${k.accent}">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-val ${k.cls}">${k.val}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>
    `).join('');

    let filtered = parsed;
    if (state.archiveDay !== 'all') {
      filtered = parsed.filter((o) => {
        const d = state.archiveTz === 'local' ? o.dtLocal : o.dtUtc;
        return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` === state.archiveDay;
      });
    }
    if (state.archiveDesc) filtered = [...filtered].reverse();

    $('archiveMeta').textContent = `Показано: ${filtered.length}`;
    const tbody = $('archiveTableBody');
    tbody.innerHTML = filtered.map((o) => {
      const d = state.archiveTz === 'local' ? o.dtLocal : o.dtUtc;
      const dateStr = `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
      const tHtml = o.T !== null ? `<span class="t-pill" style="${tempSoftBadgeStyle(o.T)}">${fmtT(o.T, true)}</span>` : '—';

      const deg = WIND_DEG[o.wdir];
      const arrow = deg !== undefined ? `<span class="wind-arrow" style="transform:rotate(${deg}deg)">↑</span>` : '';
      const windStr = o.wdir === 'штиль' || o.wspd === 0
        ? '<span class="c-muted">штиль</span>'
        : `${arrow}${o.wdir || ''} ${o.wspd !== null ? o.wspd : ''}`;

      const ico = wxIcon(o.cloud, o.phen);
      const cleanCloud = (o.cloud || '—').replace(/\[.*?\]/g, '').replace(/[{}]/g, '').trim() || '—';
      const cleanPhen = (o.phen || '').replace(/[{}]/g, '').trim();
      const phenBadge = cleanPhen ? `<span class="arch-phen">${cleanPhen}</span>` : '';

      const mm = (o.Tmin !== null || o.Tmax !== null)
        ? `${o.Tmin !== null ? `<span class="c-blue">${fmtT(o.Tmin)}</span>` : ''}${o.Tmin !== null && o.Tmax !== null ? ' / ' : ''}${o.Tmax !== null ? `<span class="c-red">${fmtT(o.Tmax, true)}</span>` : ''}`
        : '<span class="c-muted">—</span>';

      const rHtml = o.R !== null ? `<span class="precip-val has-rain">${o.R.toFixed(1)}</span>` : '<span class="c-muted">—</span>';
      const sHtml = o.S !== null ? `<span class="snow-chip">❄ ${o.S}</span>` : '<span class="c-muted">—</span>';

      return `<tr>
        <td class="sticky-col">${dateStr}</td>
        <td class="wind-cell">${windStr}</td>
        <td>${tHtml}</td>
        <td class="c-muted">${o.Td !== null ? fmtT(o.Td, true) : '—'}</td>
        <td class="c-muted">${o.rh !== null ? Math.round(o.rh) + '%' : '—'}</td>
        <td class="arch-cloud"><i class="arch-wx-ico">${ico}</i>${cleanCloud}${phenBadge}</td>
        <td class="c-muted">${o.Po !== null ? o.Po.toFixed(1) : '—'}</td>
        <td>${mm}</td>
        <td>${rHtml}</td>
        <td>${sHtml}</td>
      </tr>`;
    }).join('');
  }

  /* ===================== TAB 3: CLIMATE REFERENCE ===================== */
  function renderClimateTab() {
    const st = state.climate.station;
    const isAws = Boolean(st.isAws || state.climate.isAws);
    const normSet = getNormSet();
    const m = normSet.monthly;
    const recs = state.climate.monthlyRecords;

    $('climateTitle').textContent = isAws
      ? `Живой климат АМС · ${st.name}`
      : `Климат ${st.gen} (ВМО ${st.id})`;
    $('climateLead').textContent = isAws
      ? `Самонакапливающийся климат автоматической станции ${st.fullName || st.name} (${st.region}). Собрано ${state.climate.accumulatedDays || 0} сут. (${state.climate.accumulatedMonths || 0} из 12 мес., ряд ${state.climate.historySpanT || '2026'}). С каждым новым днём и годом средние и экстремумы автоматически уточняются.`
      : `Многолетние нормы и экстремумы станции ${st.name} (${st.region}, ${st.elevation} м): летопись температур ${state.climate.historySpanT || '—'}, осадков ${state.climate.historySpanP || '—'}${state.climate.hasGsodRecords ? `, суточные экстремумы NOAA GSOD (${state.climate.gsodSpan})` : ''}.`;
    $('annualNormLabel').textContent = normSet.label;
    $('climTempMeta').textContent = isAws ? `Накопление (${state.climate.accumulatedMonths || 0} из 12 мес.)` : 'Нормы и экстремумы';
    $('climPrecipMeta').textContent = isAws ? `Ряд ${state.climate.historySpanP || '2026'}` : `Летопись ${state.climate.historySpanP || '—'}`;

    const tRows = MONTHS_NOM.map((name, i) => {
      const r = recs[i];
      const hasM = m.tMean[i] !== null && m.tMean[i] !== undefined;
      return `<tr class="${hasM ? '' : 'row-missing'}">
        <td>${name}</td>
        <td class="${r.absMin.value !== null ? 'c-blue' : 'c-muted'}">${r.absMin.value !== null ? fmtT(r.absMin.value) : '—'}${r.absMin.date ? `<span class="yr-sub">${r.absMin.date}</span>` : ''}</td>
        <td class="${m.tMin[i] !== null ? 'c-blue' : 'c-muted'}">${fmtT(m.tMin[i])}</td>
        <td class="${hasM ? 'c-green' : 'c-muted'}">${fmtT(m.tMean[i], true)}</td>
        <td class="${m.tMax[i] !== null ? 'c-red' : 'c-muted'}">${fmtT(m.tMax[i], true)}</td>
        <td class="${r.absMax.value !== null ? 'c-red' : 'c-muted'}">${r.absMax.value !== null ? fmtT(r.absMax.value, true) : '—'}${r.absMax.date ? `<span class="yr-sub">${r.absMax.date}</span>` : ''}</td>
        <td>${r.coldestMonth.value !== null ? `${fmtT(r.coldestMonth.value)} (${r.coldestMonth.year})` : '—'}</td>
        <td>${r.warmestMonth.value !== null ? `${fmtT(r.warmestMonth.value, true)} (${r.warmestMonth.year})` : '—'}</td>
      </tr>`;
    }).join('');

    const validAbsMin = recs.filter((r) => r.absMin.value !== null);
    const validAbsMax = recs.filter((r) => r.absMax.value !== null);
    const yrAbsMin = validAbsMin.length ? validAbsMin.reduce((a, b) => (b.absMin.value < a.absMin.value ? b : a)).absMin : null;
    const yrAbsMax = validAbsMax.length ? validAbsMax.reduce((a, b) => (b.absMax.value > a.absMax.value ? b : a)).absMax : null;
    const vMinArr = m.tMin.filter((v) => v !== null && v !== undefined);
    const vMaxArr = m.tMax.filter((v) => v !== null && v !== undefined);
    const avgMinYr = vMinArr.length ? (vMinArr.reduce((a, b) => a + b, 0) / vMinArr.length) : null;
    const avgMaxYr = vMaxArr.length ? (vMaxArr.reduce((a, b) => a + b, 0) / vMaxArr.length) : null;
    const yearRowLbl = isAws && (state.climate.accumulatedMonths || 0) < 12
      ? `Ср. (${state.climate.accumulatedMonths || 0} мес.)`
      : 'Год';

    $('climateTempTable').innerHTML = `
      <thead>
        <tr>
          <th>Месяц</th>
          <th>Абс. мин</th>
          <th>Средн. мин</th>
          <th>Средняя</th>
          <th>Средн. макс</th>
          <th>Абс. макс</th>
          <th>Холодный мес.</th>
          <th>Тёплый мес.</th>
        </tr>
      </thead>
      <tbody>
        ${tRows}
        <tr class="row-year">
          <td>${yearRowLbl}</td>
          <td class="c-blue">${yrAbsMin ? `${fmtT(yrAbsMin.value)}<span class="yr-sub">${yrAbsMin.date}</span>` : '—'}</td>
          <td class="c-blue">${fmtT(avgMinYr)}</td>
          <td class="c-green">${fmtT(m.annualTMean, true)}</td>
          <td class="c-red">${fmtT(avgMaxYr, true)}</td>
          <td class="c-red">${yrAbsMax ? `${fmtT(yrAbsMax.value, true)}<span class="yr-sub">${yrAbsMax.date}</span>` : '—'}</td>
          <td colspan="2" class="muted">${isAws ? `АМС с ${state.climate.historySpanT || '2026'}` : `Летопись ${state.climate.historySpanT || ''}`}</td>
        </tr>
      </tbody>
    `;

    const hasDailyP = recs.some((r) => r.dailyMaxPrecip && r.dailyMaxPrecip.value !== null);
    const pRows = MONTHS_NOM.map((name, i) => {
      const r = recs[i];
      const hasP = m.precip[i] !== null && m.precip[i] !== undefined;
      return `<tr class="${hasP ? '' : 'row-missing'}">
        <td>${name}</td>
        <td>${hasP ? `<strong>${m.precip[i]}</strong>` : '—'}</td>
        <td>${r.driestMonth.value !== null ? `${r.driestMonth.value} <span class="muted">(${r.driestMonth.year})</span>` : '—'}</td>
        <td>${r.wettestMonth.value !== null ? `${r.wettestMonth.value} <span class="muted">(${r.wettestMonth.year})</span>` : '—'}</td>
        ${hasDailyP ? `<td><strong>${r.dailyMaxPrecip.value ?? '—'}</strong> <span class="muted">(${r.dailyMaxPrecip.date})</span></td>` : ''}
      </tr>`;
    }).join('');

    const yrDMax = hasDailyP ? recs.reduce((a, b) => ((b.dailyMaxPrecip.value || 0) > (a.dailyMaxPrecip.value || 0) ? b : a)).dailyMaxPrecip : null;
    $('climatePrecipTable').innerHTML = `
      <thead>
        <tr>
          <th>Месяц</th>
          <th>${isAws ? 'Средн. сумма' : `Норма (${state.normPeriod})`}</th>
          <th>Месячный мин</th>
          <th>Месячный макс</th>
          ${hasDailyP ? '<th>Суточный макс (GHCN)</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${pRows}
        <tr class="row-year">
          <td>${yearRowLbl}</td>
          <td>${m.annualPrecip !== null && m.annualPrecip !== undefined ? m.annualPrecip : '—'}</td>
          <td colspan="2" class="muted">Ряд ${state.climate.historySpanP || '—'}</td>
          ${hasDailyP ? `<td>${yrDMax.value} <span class="muted">(${yrDMax.date})</span></td>` : ''}
        </tr>
      </tbody>
    `;

    renderAnnualChart();
  }

  function renderAnnualChart() {
    const svg = $('annualChart');
    const tooltip = $('annualTooltip');
    svg.innerHTML = '';

    const pal = chartPalette();
    const m = getNormSet().monthly;
    const W = 880, H = 310;
    const pad = { top: 20, right: 52, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const allT = [...m.tMin, ...m.tMean, ...m.tMax].filter((v) => v !== null && v !== undefined);
    const allP = m.precip.filter((v) => v !== null && v !== undefined);
    const yMin = Math.floor((Math.min(...allT, -10) - 3) / 5) * 5;
    const yMax = Math.ceil((Math.max(...allT, 20) + 3) / 5) * 5;
    const pMax = Math.max(40, Math.ceil((Math.max(...allP, 0) + 10) / 10) * 10);

    const xOf = (i) => pad.left + ((i + 0.5) / 12) * plotW;
    const yT = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
    const yP = (v) => pad.top + plotH - (v / pMax) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: pal.bgTop, rx: 12 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: pal.plot, stroke: pal.border, rx: 4 }));

    for (let v = yMin; v <= yMax; v += 5) {
      const y = yT(v);
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: v === 0 ? pal.zero : pal.grid, 'stroke-width': v === 0 ? 1.3 : 1,
        'stroke-dasharray': v === 0 ? '4,3' : null,
      }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, `${v}°`));
    }

    const pStep = pMax > 80 ? 20 : 10;
    for (let p = 0; p <= pMax; p += pStep) {
      svg.appendChild(svgEl('text', { x: pad.left + plotW + 8, y: yP(p) + 4, 'text-anchor': 'start', fill: pal.precip, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.2 }, `${p} мм`));
    }

    const bw = (plotW / 12) * 0.44;
    m.precip.forEach((val, i) => {
      if (val !== null && val !== undefined && val > 0) {
        const x = xOf(i) - bw / 2;
        const y = yP(val);
        svg.appendChild(svgEl('rect', {
          x, y, width: bw, height: Math.max(2, pad.top + plotH - y), rx: 4,
          fill: pal.barBg, stroke: pal.barStroke, 'stroke-width': 0.8,
          class: 'svg-bar', style: `--delay:${i * 22}ms`,
        }));
      }
      svg.appendChild(svgEl('text', { x: xOf(i), y: H - 10, 'text-anchor': 'middle', fill: pal.axisText, 'font-size': 12, 'font-weight': 600 }, MONTHS_SHORT[i]));
    });

    const mkLine = (arr, color, w, delay) => {
      let seg = [];
      const flush = () => {
        if (seg.length >= 2) {
          let len = 0;
          for (let i = 1; i < seg.length; i++) len += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]);
          svg.appendChild(svgEl('polyline', {
            points: seg.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
            fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            class: 'svg-draw', style: `--len:${Math.ceil(len + 10)};--delay:${delay}ms`,
          }));
        }
        seg = [];
      };
      arr.forEach((v, i) => {
        if (v === null || v === undefined) { flush(); return; }
        const pt = [xOf(i), yT(v)];
        seg.push(pt);
        svg.appendChild(svgEl('circle', {
          cx: pt[0], cy: pt[1], r: 4, fill: color, stroke: pal.dotStroke, 'stroke-width': 1.4,
        }));
      });
      flush();
    };
    mkLine(m.tMin, pal.blue, 2.3, 60);
    mkLine(m.tMean, pal.green, 2.8, 110);
    mkLine(m.tMax, pal.red, 2.3, 0);

    const hideAnn = () => { tooltip.hidden = true; };
    for (let i = 0; i < 12; i++) {
      const hit = svgEl('rect', { x: pad.left + (i / 12) * plotW, y: pad.top, width: plotW / 12, height: plotH, fill: 'transparent', style: 'cursor: pointer;' });
      hit.addEventListener('pointermove', (ev) => {
        if (ev.pointerType !== 'mouse') return;
        const rect = svg.getBoundingClientRect();
        const hasM = m.tMean[i] !== null && m.tMean[i] !== undefined;
        tooltip.innerHTML = hasM ? `
          <div class="tt-date">${MONTHS_NOM[i]}</div>
          <div class="tt-row"><span class="tt-muted">Средн. макс</span><span class="tt-val tt-red">${fmtT(m.tMax[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средняя</span><span class="tt-val tt-green">${fmtT(m.tMean[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средн. мин</span><span class="tt-val tt-blue">${fmtT(m.tMin[i])}°</span></div>
          <div class="tt-row"><span class="tt-muted">Осадки</span><span class="tt-val">${m.precip[i] !== null ? m.precip[i] + ' мм' : '—'}</span></div>
        ` : `<div class="tt-date">${MONTHS_NOM[i]}</div><div class="tt-muted">Наблюдений за этот месяц пока нет</div>`;
        tooltip.hidden = false;
        const px = ev.clientX - rect.left;
        const ttW = tooltip.offsetWidth || 210;
        tooltip.style.left = `${Math.max(8, Math.min($('annualChartWrap').clientWidth - ttW - 8, px + (px > rect.width * 0.6 ? -ttW - 14 : 14)))}px`;
        tooltip.style.top = `14px`;
      });
      hit.addEventListener('mouseleave', hideAnn);
      svg.appendChild(hit);
    }
    $('annualChartWrap').onmouseleave = hideAnn;
  }

  /* ===================== TAB 4: HISTORICAL CHRONICLE ===================== */
  function renderChronicleTab() {
    const sel = $('chronMonthSelect');
    if (!sel.options.length) {
      MONTHS_NOM.forEach((name, idx) => {
        const opt = document.createElement('option');
        opt.value = idx + 1;
        opt.textContent = name;
        sel.appendChild(opt);
      });
      sel.addEventListener('change', () => {
        state.chronMonth = Number(sel.value);
        renderChronicleTab();
      });
    }
    sel.value = String(state.chronMonth);

    const st = state.climate.station;
    const isAws = Boolean(st.isAws || state.climate.isAws);
    const mIdx = state.chronMonth - 1;
    const histT = state.climate.history.temp || {};
    const byYear = {};
    for (const [yr, arr] of Object.entries(histT)) {
      const v = arr[mIdx];
      if (v !== null && v !== undefined) byYear[Number(yr)] = { year: Number(yr), val: v, modern: isAws };
    }
    const minDays = isAws ? 1 : 15;
    for (const m of state.index.months) {
      if (m.month === state.chronMonth && m.tMean !== null && m.daysCount >= minDays) {
        byYear[m.year] = { year: m.year, val: m.tMean, modern: true };
      }
    }
    const points = Object.values(byYear).sort((a, b) => a.year - b.year);
    const minYr = points.length ? points[0].year : 2026;
    const maxYr = points.length ? Math.max(2026, ...points.map((p) => p.year)) : 2026;
    const normT = getNormSet().monthly.tMean[mIdx];

    $('chronTitle').textContent = isAws
      ? `Летопись АМС · ${st.name}: ${MONTHS_NOM[mIdx].toLowerCase()}`
      : `Летопись ${st.gen}: ${MONTHS_NOM[mIdx].toLowerCase()} (${minYr}–${maxYr})`;
    $('chronLead').textContent = points.length
      ? `Среднемесячная температура за ${points.length} ${points.length === 1 ? 'год' : 'лет'} наблюдений.${normT !== null && normT !== undefined ? ` Базовая средняя: ${fmtT(normT, true)}°.` : ''}`
      : `Наблюдений за ${MONTHS_NOM[mIdx].toLowerCase()} у этой станции пока нет — данные появятся с наступлением месяца.`;
    $('chronChartTitle').textContent = `Температура ${MONTHS_GEN[mIdx]} по годам`;
    $('chronStats').textContent = `${points.length} ${points.length === 1 ? 'год' : 'лет'}`;

    const sortedWarm = [...points].sort((a, b) => b.val - a.val).slice(0, 12);
    const sortedCold = [...points].sort((a, b) => a.val - b.val).slice(0, 12);
    const mkRank = (rows) => {
      if (!rows.length) {
        return `<tbody><tr><td class="muted" style="padding:16px">Пока нет данных за ${MONTHS_NOM[mIdx].toLowerCase()}</td></tr></tbody>`;
      }
      return `
        <thead><tr><th>#</th><th>Год</th><th>Средняя T</th><th>Откл.</th></tr></thead>
        <tbody>
          ${rows.map((r, i) => {
            const an = normT !== null && normT !== undefined ? Number((r.val - normT).toFixed(1)) : null;
            return `<tr class="${r.modern ? 'row-modern' : ''}">
              <td>${i + 1}</td>
              <td>${r.year}${r.modern ? ' ★' : ''}</td>
              <td class="${an !== null ? (an >= 0 ? 'c-red' : 'c-blue') : ''}">${fmtT(r.val, true)}°</td>
              <td class="${anomClass(an)}">${fmtAnom(an)}°</td>
            </tr>`;
          }).join('')}
        </tbody>
      `;
    };
    $('rankWarmTable').innerHTML = mkRank(sortedWarm);
    $('rankColdTable').innerHTML = mkRank(sortedCold);

    const svg = $('chronChart');
    const tooltip = $('chronTooltip');
    svg.innerHTML = '';
    const pal = chartPalette();
    const W = 880, H = 300;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    if (!points.length) {
      svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: pal.bgTop, rx: 12 }));
      svg.appendChild(svgEl('text', {
        x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: pal.axisText,
        'font-family': 'Onest, sans-serif', 'font-size': 14, 'font-weight': 600,
      }, `Летопись за ${MONTHS_NOM[mIdx].toLowerCase()} начнёт наполняться с приходом этого месяца`));
      return;
    }

    const pad = { top: 20, right: 22, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const vals = points.map((p) => p.val);
    const refBase = normT !== null && normT !== undefined ? normT : vals[0];
    const yMin = Math.floor((Math.min(...vals, refBase) - 2) / 2) * 2;
    const yMax = Math.ceil((Math.max(...vals, refBase) + 2) / 2) * 2;
    const span = Math.max(4, maxYr - minYr);

    const xOf = (yr) => points.length === 1 ? (pad.left + plotW / 2) : (pad.left + ((yr - minYr) / span) * plotW);
    const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: pal.bgTop, rx: 12 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: pal.plot, stroke: pal.border, rx: 4 }));

    const step = (yMax - yMin) > 12 ? 2 : 1;
    for (let v = yMin; v <= yMax; v += step) {
      const y = yOf(v);
      svg.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: pal.grid }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, `${v}°`));
    }

    if (points.length === 1) {
      svg.appendChild(svgEl('text', { x: xOf(points[0].year), y: H - 10, 'text-anchor': 'middle', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 11 }, String(points[0].year)));
    } else {
      const tickStep = span > 80 ? 20 : (span > 40 ? 10 : (span > 12 ? 5 : 1));
      const firstTick = Math.ceil(minYr / tickStep) * tickStep;
      for (let yr = firstTick; yr <= maxYr; yr += tickStep) {
        svg.appendChild(svgEl('text', { x: xOf(yr), y: H - 10, 'text-anchor': 'middle', fill: pal.axisText, 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, String(yr)));
      }
    }

    const yNorm = yOf(refBase);
    svg.appendChild(svgEl('line', { x1: pad.left, y1: yNorm, x2: pad.left + plotW, y2: yNorm, stroke: pal.green, 'stroke-width': 1.6, 'stroke-dasharray': '5,4' }));

    const barW = points.length === 1 ? 26 : Math.max(2.8, Math.min(18, (plotW / span) * 0.72));
    const hideCh = () => { tooltip.hidden = true; };
    points.forEach((p, idx) => {
      const x = xOf(p.year) - barW / 2;
      const yv = yOf(p.val);
      const top = Math.min(yv, yNorm);
      const h = Math.max(4, Math.abs(yv - yNorm));
      const color = p.modern ? '#f59e0b' : (p.val >= refBase ? pal.red : pal.blue);
      const rect = svgEl('rect', {
        x, y: top, width: p.modern && points.length > 1 ? Math.max(barW + 2, 6) : barW, height: h,
        fill: color, opacity: p.modern ? 1 : 0.84, rx: 2,
        style: `cursor: pointer; --delay:${Math.min(420, idx * 3)}ms`,
        class: 'svg-pop',
      });
      rect.addEventListener('pointermove', (ev) => {
        if (ev.pointerType !== 'mouse') return;
        const sRect = svg.getBoundingClientRect();
        const an = normT !== null && normT !== undefined ? Number((p.val - normT).toFixed(1)) : null;
        tooltip.innerHTML = `
          <div class="tt-date">${MONTHS_NOM[mIdx]} ${p.year} г.${p.modern ? ' ★' : ''}</div>
          <div class="tt-row"><span class="tt-muted">Средняя T</span><span class="tt-val"><strong>${fmtT(p.val, true)}°</strong></span></div>
          <div class="tt-row"><span class="tt-muted">Откл. от нормы</span><span class="tt-val">${fmtAnom(an)}°</span></div>
        `;
        tooltip.hidden = false;
        const px = ev.clientX - sRect.left;
        const ttW = tooltip.offsetWidth || 195;
        tooltip.style.left = `${Math.max(8, Math.min($('chronChartWrap').clientWidth - ttW - 8, px + (px > sRect.width * 0.65 ? -ttW - 12 : 12)))}px`;
        tooltip.style.top = `14px`;
      });
      rect.addEventListener('mouseleave', hideCh);
      svg.appendChild(rect);
    });
    $('chronChartWrap').onmouseleave = hideCh;
  }

  /* ===================== LIVE MULTI-STATION + AWS REFRESH ===================== */
  async function loadAwsStatic(preferRemote = false) {
    try {
      state.awsData = await fetchJson('./data/aws/current.json', preferRemote);
      updateMapLayerCounts();
      if (state.mapInstance) renderMapMarkers(false);
    } catch (_) { /* optional layer */ }
  }

  function calcDewpointJs(t, rh) {
    if (t === null || t === undefined || rh === null || rh === undefined || rh <= 0 || rh > 100) return null;
    const a = 17.625, b = 243.04;
    const g = Math.log(rh / 100) + (a * t) / (b + t);
    return Number(((b * g) / (a - g)).toFixed(1));
  }

  function mergeLiveAwsIntoCurrent(liveAws) {
    if (!liveAws || !liveAws.iso || !state.stationId || state.stationId !== liveAws.id) return false;
    const dtMatch = liveAws.iso.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
    if (!dtMatch) return false;
    const [, ys, ms, ds, hs, mins] = dtMatch;
    const yr = Number(ys), mo = Number(ms), day = Number(ds);
    const key = `${ys}-${ms}`;
    if (state.currentKey !== key) return false;

    // Convert Bishkek local time (+06) to UTC ISO string matching archive format
    const locMs = Date.UTC(yr, mo - 1, day, Number(hs), Number(mins));
    const utcDt = new Date(locMs - 6 * 3600 * 1000);
    const utcIso = `${utcDt.getUTCFullYear()}-${pad2(utcDt.getUTCMonth() + 1)}-${pad2(utcDt.getUTCDate())}T${pad2(utcDt.getUTCHours())}:${pad2(utcDt.getUTCMinutes())}Z`;

    const ck = `${state.stationId}/${key}`;
    let changed = false;

    const arch = state.archiveCache[ck];
    if (arch && Array.isArray(arch.rows) && !arch.rows.some((r) => r[0] === utcIso)) {
      const td = calcDewpointJs(liveAws.T, liveAws.rh);
      arch.rows.push([utcIso, liveAws.wdir || '', liveAws.wspd, liveAws.vis ?? '', '', '', liveAws.T, td, liveAws.rh, null, null, null, liveAws.precip, null]);
      arch.rows.sort((a, b) => (a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0)));
      changed = true;
    }

    const doc = state.monthCache[ck];
    const obsTag = `${ck}@${utcIso}`;
    const alreadyInStatic = Boolean(doc && doc.latestObs && doc.latestObs.utc && (liveAws.iso + ' UTC') <= doc.latestObs.utc);
    if (doc && Array.isArray(doc.days) && !state.mergedAwsObs[obsTag] && !alreadyInStatic) {
      state.mergedAwsObs[obsTag] = true;
      let dayObj = doc.days.find((d) => d.day === day);
      if (!dayObj) {
        for (let dNum = doc.days.length + 1; dNum <= day; dNum++) {
          doc.days.push({ day: dNum, tMin: null, tMean: null, tMax: null, precip: null, snow: null, obs: 0, partial: dNum === day });
        }
        dayObj = doc.days.find((d) => d.day === day);
      }
      if (dayObj && liveAws.T !== null) {
        const prevObs = dayObj.obs || 0;
        dayObj.tMin = dayObj.tMin === null ? liveAws.T : Math.min(dayObj.tMin, liveAws.T);
        dayObj.tMax = dayObj.tMax === null ? liveAws.T : Math.max(dayObj.tMax, liveAws.T);
        dayObj.tMean = prevObs === 0 ? liveAws.T : Number((((dayObj.tMean * prevObs) + liveAws.T) / (prevObs + 1)).toFixed(1));
        dayObj.obs = prevObs + 1;
        if (dayObj.precip === null) dayObj.precip = liveAws.precip || 0;
        doc.updatedLocal = state.awsData && state.awsData.updatedLocal ? state.awsData.updatedLocal : liveAws.local;
        const validDays = doc.days.filter((d) => d.tMean !== null);
        doc.summary.daysCount = validDays.length;
        doc.summary.daysExpected = Math.max(doc.summary.daysExpected || day, day);
        if (validDays.length) {
          doc.summary.tMean = Number((validDays.reduce((s, d) => s + d.tMean, 0) / validDays.length).toFixed(1));
        }
        if (!doc.summary.absMin || liveAws.T < doc.summary.absMin.value) doc.summary.absMin = { value: liveAws.T, day };
        if (!doc.summary.absMax || liveAws.T > doc.summary.absMax.value) doc.summary.absMax = { value: liveAws.T, day };
        changed = true;
      }
    }
    return changed;
  }

  function applyCachedLiveAwsToCurrent() {
    if (!state.stationId || !state.stationId.startsWith('aws-') || !state.awsData || !Array.isArray(state.awsData.stations)) return false;
    const curAws = state.awsData.stations.find((s) => s.id === state.stationId);
    return curAws ? mergeLiveAwsIntoCurrent(curAws) : false;
  }

  const LIVE_MONTH_TTL_MS = 5 * 60 * 1000;
  const liveInFlight = new Map();

  async function autoRefreshWmoMonth(sid, key, force = false) {
    const workerUrl = getLiveWorkerUrl();
    if (!workerUrl || !sid || sid.startsWith('aws-') || !key) return null;
    const ck = `${sid}/${key}`;
    if (!force && state.liveFetchedAt[ck] && (Date.now() - state.liveFetchedAt[ck]) < LIVE_MONTH_TTL_MS) {
      return null;
    }
    if (!force && liveInFlight.has(ck)) return liveInFlight.get(ck);

    const [yr, mo] = key.split('-').map(Number);
    const qs = force ? `&_=${Date.now()}` : '';
    const p = fetch(`${workerUrl}/live?station=${sid}&month=${mo}&year=${yr}${qs}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((liveRes) => {
        if (!liveRes || !liveRes.ok || !liveRes.daily) return null;
        state.monthCache[ck] = liveRes.daily;
        if (liveRes.archive) state.archiveCache[ck] = liveRes.archive;
        state.liveFetchedAt[ck] = Date.now();
        if (liveRes.daily.latestObs) {
          if (state.indexCache[sid]) {
            state.indexCache[sid].latestObs = liveRes.daily.latestObs;
            state.indexCache[sid].updatedLocal = liveRes.daily.updatedLocal;
          }
          if (state.catalog && Array.isArray(state.catalog.stations)) {
            const catItem = state.catalog.stations.find((s) => s.id === sid);
            if (catItem) catItem.latestObs = liveRes.daily.latestObs;
          }
        }
        if (state.stationId === sid && state.currentKey === key) {
          renderHeroAndStations();
          renderMonitor(liveRes.daily);
          if (state.currentTab === 'archive' && liveRes.archive) {
            renderArchiveTab(liveRes.archive);
          }
          if (state.mapInstance) renderMapMarkers(false);
        }
        return liveRes;
      })
      .catch(() => null)
      .finally(() => { liveInFlight.delete(ck); });

    liveInFlight.set(ck, p);
    return p;
  }

  async function refreshAllStationsLive(force = false) {
    const workerUrl = getLiveWorkerUrl();
    if (!workerUrl || !state.catalog) return 0;
    const qs = force ? `&force=1&_=${Date.now()}` : '';
    const awsQs = force ? `?force=1&_=${Date.now()}` : '';
    try {
      const [r1, r2, rAws] = await Promise.all([
        fetch(`${workerUrl}/live-all?batch=1${qs}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`${workerUrl}/live-all?batch=2${qs}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`${workerUrl}/aws${awsQs}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      const merged = {};
      let latestUpd = null;
      for (const res of [r1, r2]) {
        if (res && res.ok && res.stations) {
          Object.assign(merged, res.stations);
          if (res.updatedLocal) latestUpd = res.updatedLocal;
        }
      }
      const updatedCount = Object.keys(merged).length;
      if (updatedCount) {
        for (const s of state.catalog.stations) {
          if (merged[s.id]) s.latestObs = merged[s.id];
        }
        if (latestUpd) state.catalog.updatedLocal = latestUpd;
        if (state.stationId && merged[state.stationId] && state.index) {
          state.index.latestObs = merged[state.stationId];
        }
      }
      if (rAws && rAws.ok && Array.isArray(rAws.stations) && rAws.stations.length) {
        // Preserve local archive counts when overlaying fresh live meteo.kg readings
        const prevById = new Map(((state.awsData && state.awsData.stations) || []).map((x) => [x.id, x]));
        rAws.stations.forEach((s) => {
          const prev = prevById.get(s.id);
          if (prev) {
            if (prev.archiveCount) s.archiveCount = prev.archiveCount;
            if (prev.todayMin !== undefined) s.todayMin = Math.min(prev.todayMin, s.T);
            if (prev.todayMax !== undefined) s.todayMax = Math.max(prev.todayMax, s.T);
          }
        });
        state.awsData = rAws;
        if (state.stationId && state.stationId.startsWith('aws-')) {
          const curAws = rAws.stations.find((s) => s.id === state.stationId);
          if (curAws) {
            if (state.index) {
              state.index.latestObs = {
                utc: curAws.iso + ' UTC', local: curAws.local,
                T: curAws.T, wdir: curAws.wdir, wspd: curAws.wspd, cloud: '', phen: '', Po: null, S: null,
              };
              state.index.updatedLocal = rAws.updatedLocal || curAws.local;
            }
            mergeLiveAwsIntoCurrent(curAws);
          }
        }
      }
      if (state.climate && state.index) renderHeroAndStations();
      if (state.stationId && state.stationId.startsWith('aws-')) {
        const ck = `${state.stationId}/${state.currentKey}`;
        if (state.monthCache[ck] && state.currentTab === 'monitor') renderMonitor(state.monthCache[ck]);
        if (state.archiveCache[ck] && state.currentTab === 'archive') renderArchiveTab(state.archiveCache[ck]);
      }
      if (state.mapInstance) renderMapMarkers(false);
      else updateMapLayerCounts();
      return updatedCount + (rAws && rAws.count ? rAws.count : 0);
    } catch (_) {
      return 0;
    }
  }

  /* ===================== NAVIGATION & ORCHESTRATION ===================== */
  function switchViewMode(mode) {
    state.viewMode = mode;
    document.querySelectorAll('.mode-btn').forEach((b) => {
      const act = b.dataset.mode === mode;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    $('view-station').hidden = (mode !== 'station');
    $('view-map').hidden = (mode !== 'map');
    $('stationPickerBtn').hidden = (mode !== 'station');
    updateIndicators();
    if (mode === 'map') {
      renderMapView();
    } else {
      requestAnimationFrame(updateIndicators);
    }
  }

  async function selectStation(sid, pushUrl = true) {
    const seq = ++stationReqSeq;
    state.stationId = sid;
    localStorage.setItem('kg-station', sid);
    await loadStationBase(sid);
    if (seq !== stationReqSeq) return;
    renderHeroAndStations();
    const key = chooseInitialKey(state.index.months);
    await selectMonthKey(key, pushUrl);
    if (seq !== stationReqSeq) return;
    if (state.currentTab === 'climate') renderClimateTab();
    if (state.currentTab === 'chronicle') renderChronicleTab();
  }

  async function selectMonthKey(key, pushUrl = true) {
    dismissAllChartTips(true);
    const sid = state.stationId;
    state.currentKey = key;
    state.archiveDay = 'all';
    const [, m] = key.split('-').map(Number);
    state.chronMonth = m;
    renderMonthControls();
    if (pushUrl) syncUrl();

    const doc = await loadMonth(sid, key);
    if (state.stationId !== sid || state.currentKey !== key) return;
    if (sid.startsWith('aws-')) applyCachedLiveAwsToCurrent();
    renderMonitor(doc);
    if (state.currentTab === 'archive') {
      const arch = await loadArchive(sid, key);
      if (state.stationId !== sid || state.currentKey !== key) return;
      if (sid.startsWith('aws-')) applyCachedLiveAwsToCurrent();
      renderArchiveTab(arch);
    }
    // Automatically fetch fresh live daily + 3-hourly archive from Worker for the active WMO month
    const latestKey = state.index && state.index.months && state.index.months.length
      ? state.index.months[state.index.months.length - 1].key
      : null;
    if (!sid.startsWith('aws-') && key === latestKey) {
      autoRefreshWmoMonth(sid, key, false);
    }
  }

  async function switchTab(target) {
    state.currentTab = target;
    document.querySelectorAll('.subtab').forEach((b) => {
      const active = b.dataset.tab === target;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    updateIndicators();

    $('sharedMonthBar').hidden = !(target === 'monitor' || target === 'archive');
    document.querySelectorAll('.tab-panel').forEach((sec) => {
      const match = sec.id === `tab-${target}`;
      sec.hidden = !match;
      sec.classList.toggle('active', match);
    });

    if (target === 'archive') {
      const sid = state.stationId;
      const key = state.currentKey;
      const arch = await loadArchive(sid, key);
      if (state.stationId !== sid || state.currentKey !== key) return;
      if (sid.startsWith('aws-')) applyCachedLiveAwsToCurrent();
      renderArchiveTab(arch);
      const latestKey = state.index && state.index.months && state.index.months.length
        ? state.index.months[state.index.months.length - 1].key
        : null;
      if (!sid.startsWith('aws-') && key === latestKey) {
        autoRefreshWmoMonth(sid, key, false);
      }
    } else if (target === 'climate') {
      renderClimateTab();
    } else if (target === 'chronicle') {
      renderChronicleTab();
    }
  }

  function setupEvents() {
    $('brandHome').addEventListener('click', (e) => {
      e.preventDefault();
      switchViewMode('station');
      switchTab('monitor');
    });
    $('themeBtn').addEventListener('click', () => applyTheme(isDark() ? 'light' : 'dark'));
    $('stationPickerBtn').addEventListener('click', openStationModal);
    $('stationModalClose').addEventListener('click', closeStationModal);
    $('stationSearchInput').addEventListener('input', (e) => renderStationModalList(e.target.value));
    document.querySelectorAll('.mflt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modalFilter = btn.dataset.mflt;
        document.querySelectorAll('.mflt-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderStationModalList($('stationSearchInput').value);
      });
    });
    $('stationModal').addEventListener('click', (e) => { if (e.target === $('stationModal')) closeStationModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('stationModal').hidden) closeStationModal(); });

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchViewMode(btn.dataset.mode));
    });

    document.querySelectorAll('.subtab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.layer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mapLayer = btn.dataset.layer;
        document.querySelectorAll('.layer-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderMapMarkers(false);
      });
    });

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.norm === state.normPeriod);
      btn.addEventListener('click', () => {
        state.normPeriod = btn.dataset.norm;
        localStorage.setItem('kg-norm', state.normPeriod);
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (state.lastDoc) renderMonitor(state.lastDoc);
        if (state.currentTab === 'climate') renderClimateTab();
        if (state.currentTab === 'chronicle') renderChronicleTab();
      });
    });

    window.addEventListener('resize', updateIndicators, { passive: true });
    window.addEventListener('scroll', () => dismissAllChartTips(false), { passive: true });
    document.addEventListener('pointerdown', (ev) => {
      if (!ev.target.closest('#tempChartWrap, #mobileDayCard, #dailyTableBody, #annualChartWrap, #chronChartWrap')) {
        dismissAllChartTips(true);
      }
    }, { passive: true });

    const onMonthDropdownChange = () => {
      const key = `${$('selectYear').value}-${pad2($('selectMonth').value)}`;
      if (state.index.months.some((m) => m.key === key)) {
        selectMonthKey(key);
      } else {
        showToast(`Нет данных за ${MONTHS_NOM[Number($('selectMonth').value) - 1]} ${$('selectYear').value} г.`);
        const [cy, cm] = state.currentKey.split('-').map(Number);
        $('selectMonth').value = String(cm);
        $('selectYear').value = String(cy);
      }
    };
    $('selectMonth').addEventListener('change', onMonthDropdownChange);
    $('selectYear').addEventListener('change', onMonthDropdownChange);

    // Chart toggles
    $('toggleNormals').addEventListener('change', (e) => { state.showNormals = e.target.checked; if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc); });
    $('toggleRecords').addEventListener('change', (e) => { state.showRecords = e.target.checked; if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc); });
    $('togglePrecip').addEventListener('change', (e) => { state.showPrecip = e.target.checked; if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc); });

    // Archive controls
    $('archiveDayFilter').addEventListener('change', (e) => {
      state.archiveDay = e.target.value;
      if (state.lastArchive) renderArchiveTab(state.lastArchive);
    });
    document.querySelectorAll('.arch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.archiveTz = btn.dataset.tz;
        document.querySelectorAll('.arch-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (state.lastArchive) renderArchiveTab(state.lastArchive);
      });
    });
    $('archiveOrderBtn').addEventListener('click', () => {
      state.archiveDesc = !state.archiveDesc;
      $('archiveOrderBtn').textContent = state.archiveDesc ? 'Сначала новые ↓' : 'С 1-го числа ↑';
      if (state.lastArchive) renderArchiveTab(state.lastArchive);
    });

    // Universal refresh button (live scrape on localhost; cache-busted raw GitHub fetch on GitHub Pages)
    $('refreshBtn').addEventListener('click', async () => {
      const btn = $('refreshBtn');
      const label = btn.querySelector('.btn-refresh-label');
      const isLocal = (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
      btn.disabled = true;
      btn.classList.add('spinning');
      if (label) label.textContent = 'Обновляю…';
      try {
        const workerUrl = getLiveWorkerUrl();
        const key = state.currentKey || chooseInitialKey(state.index.months);
        const [yr, mo] = key.split('-').map(Number);

        if (workerUrl) {
          const isCurAws = state.stationId.startsWith('aws-');
          if (isCurAws) {
            const allCount = await refreshAllStationsLive(true);
            const liveAws = state.awsData && state.awsData.stations.find((s) => s.id === state.stationId);
            if (liveAws && state.index) {
              state.index.latestObs = {
                utc: liveAws.iso + ' UTC', local: liveAws.local,
                T: liveAws.T, wdir: liveAws.wdir, wspd: liveAws.wspd, cloud: '', phen: '', Po: null, S: null,
              };
              state.index.updatedLocal = state.awsData.updatedLocal || liveAws.local;
            }
            renderHeroAndStations();
            if (state.mapInstance) renderMapMarkers(false);
            btn.classList.remove('spinning');
            if (label) label.textContent = 'Готово ✓';
            showToast(`Обновлено вживую · ${liveAws ? liveAws.local.replace(/\.\d{4}\s+/, ' ') : ''} · ${allCount} ст.`);
            setTimeout(() => { if (label) label.textContent = 'Обновить'; btn.disabled = false; }, 1400);
            return;
          }
          // Parallel: live daily+archive for current station + live snapshot for ALL 75 stations!
          const [liveRes, allCount] = await Promise.all([
            fetch(`${workerUrl}/live?station=${state.stationId}&month=${mo}&year=${yr}&_=${Date.now()}`, { cache: 'no-store' })
              .then(async (r) => {
                if (!r.ok) throw new Error(`Worker HTTP ${r.status}`);
                return r.json();
              }),
            refreshAllStationsLive(true),
          ]);
          if (!liveRes.ok || !liveRes.daily) throw new Error(liveRes.error || 'Worker error');
          const ck = `${state.stationId}/${key}`;
          state.monthCache[ck] = liveRes.daily;
          state.archiveCache[ck] = liveRes.archive;
          state.liveFetchedAt[ck] = Date.now();
          if (liveRes.daily.latestObs) {
            state.index.latestObs = liveRes.daily.latestObs;
            state.index.updatedLocal = liveRes.daily.updatedLocal;
            const catItem = state.catalog.stations.find((s) => s.id === state.stationId);
            if (catItem) catItem.latestObs = liveRes.daily.latestObs;
          }
          renderHeroAndStations();
          renderMonthControls();
          renderMonitor(liveRes.daily);
          if (state.currentTab === 'archive') renderArchiveTab(liveRes.archive);
          if (state.mapInstance) renderMapMarkers(false);
          const shortNext = (liveRes.daily.latestObs ? liveRes.daily.latestObs.local : liveRes.daily.updatedLocal).replace(/\.\d{4}\s+/, ' ');
          btn.classList.remove('spinning');
          if (label) label.textContent = 'Готово ✓';
          const extra = allCount > 1 ? ` · все ${allCount} ст.` : '';
          showToast(`Обновлено вживую · ${shortNext}${extra}`);
          setTimeout(() => { if (label) label.textContent = 'Обновить'; btn.disabled = false; }, 1400);
          return;
        } else if (isLocal) {
          const resp = await fetch('/api/refresh', { method: 'POST' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        } else {
          await resolveLatestCommitSha();
        }
        const prevLocal = state.index && state.index.latestObs ? state.index.latestObs.local : '';
        state.indexCache = {};
        state.monthCache = {};
        state.archiveCache = {};
        state.catalog = await fetchJson('./data/stations.json', !isLocal);
        await loadAwsStatic(!isLocal);
        await loadStationBase(state.stationId, !isLocal);
        renderHeroAndStations();
        const doc = await loadMonth(state.stationId, key, !isLocal);
        renderMonthControls();
        renderMonitor(doc);
        if (state.currentTab === 'archive') {
          const arch = await loadArchive(state.stationId, key, !isLocal);
          renderArchiveTab(arch);
        }
        const nextLocal = state.index && state.index.latestObs ? state.index.latestObs.local : '';
        btn.classList.remove('spinning');
        if (label) label.textContent = 'Готово ✓';
        const shortNext = nextLocal.replace(/\.\d{4}\s+/, ' ');
        if (nextLocal && nextLocal !== prevLocal) {
          showToast(`Данные обновлены · сводка ${shortNext}`);
        } else {
          showToast(`Данные актуальны · сводка ${shortNext || state.index.updatedLocal}`);
        }
        setTimeout(() => { if (label) label.textContent = 'Обновить'; btn.disabled = false; }, 1400);
      } catch (err) {
        btn.classList.remove('spinning');
        if (label) label.textContent = 'Ошибка';
        showToast('Не удалось загрузить обновление');
        setTimeout(() => { if (label) label.textContent = 'Обновить'; btn.disabled = false; }, 1800);
      }
    });
  }

  async function init() {
    setupEvents();
    requestAnimationFrame(updateIndicators);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(updateIndicators);
    }
    try {
      const [cat] = await Promise.all([
        fetchJson('./data/stations.json'),
        loadAwsStatic(false),
      ]);
      state.catalog = cat;
      updateMapLayerCounts();
      const startSid = chooseInitialStation();
      await selectStation(startSid, false);
      // Silently refresh live temperatures for ALL 41 WMO + 34 AWS meteo.kg stations on page open
      refreshAllStationsLive(false);

      let lastVisibleRefresh = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (Date.now() - lastVisibleRefresh < 10 * 60 * 1000) return;
        lastVisibleRefresh = Date.now();
        refreshAllStationsLive(false);
        if (state.stationId && !state.stationId.startsWith('aws-') && state.currentKey) {
          const latestKey = state.index && state.index.months && state.index.months.length
            ? state.index.months[state.index.months.length - 1].key
            : null;
          if (state.currentKey === latestKey) autoRefreshWmoMonth(state.stationId, state.currentKey, false);
        }
      });
    } catch (err) {
      $('monitorTitle').textContent = 'Не удалось загрузить данные монитора';
      $('monitorSubtitle').textContent = String(err);
    }
  }

  init();
})();
