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

  const state = {
    climate: null,
    index: null,
    monthCache: {},
    currentKey: null,
    normPeriod: localStorage.getItem('karakol-norm') || '1961-1990',
    chronMonth: 11,
    activeDay: null,
    showNormals: true,
    showRecords: true,
    showPrecip: true,
  };

  const $ = (id) => document.getElementById(id);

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

  async function fetchJson(url) {
    const sep = url.includes('?') ? '&' : '?';
    const resp = await fetch(`${url}${sep}_=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    return resp.json();
  }

  async function loadMonth(key) {
    if (!state.monthCache[key]) {
      state.monthCache[key] = await fetchJson(`./data/months/${key}.json`);
    }
    return state.monthCache[key];
  }

  function getNormSet() {
    return state.climate.normals[state.normPeriod] || state.climate.normals['1961-1990'];
  }

  function computeMonthRank(monthNum, tMean) {
    if (tMean === null || tMean === undefined) return null;
    const histT = state.climate.history.temp;
    const vals = [];
    for (const [yr, arr] of Object.entries(histT)) {
      const v = arr[monthNum - 1];
      if (v !== null && v !== undefined) vals.push({ year: Number(yr), val: v });
    }
    const warmer = vals.filter((x) => x.val > tMean).length;
    const colder = vals.filter((x) => x.val < tMean).length;
    const total = vals.length + 1;
    return {
      warmRank: warmer + 1,
      coldRank: colder + 1,
      total,
      isWarmRecord: warmer === 0,
      isColdRecord: colder === 0,
      warmestHist: vals.reduce((a, b) => (b.val > a.val ? b : a), vals[0]),
      coldestHist: vals.reduce((a, b) => (b.val < a.val ? b : a), vals[0]),
    };
  }

  function chooseInitialKey(months) {
    const params = new URLSearchParams(location.search);
    const pm = Number(params.get('month'));
    const py = Number(params.get('year'));
    if (pm >= 1 && pm <= 12 && py >= 2026) {
      const want = `${py}-${pad2(pm)}`;
      if (months.some((m) => m.key === want)) return want;
    }
    // Prefer latest month with at least 3 days of observations (so on Dec 1-2 we open Nov 2026,
    // and once a new month has >= 3 days it opens automatically on the current active month)
    for (let i = months.length - 1; i >= 0; i--) {
      if (months[i].daysCount >= 3) return months[i].key;
    }
    return months[months.length - 1].key;
  }

  function renderTopBar() {
    const lo = state.index.latestObs;
    const badge = $('liveBadge');
    if (lo && lo.T !== null) {
      badge.hidden = false;
      const wind = lo.wspd !== null ? ` · ${lo.wdir} ${lo.wspd} м/с` : '';
      badge.innerHTML = `<span class="live-dot"></span><span>Каракол ${lo.local}: <strong>${fmtT(lo.T, true)}°C</strong>${wind}</span>`;
    }
    $('footerUpdated').textContent = `Последнее обновление данных: ${state.index.updatedLocal} (UTC+6)`;

    // Show manual live-refresh button when served by local serve.js
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      $('refreshBtn').hidden = false;
    }
  }

  function renderMonthControls() {
    const months = state.index.months;
    const pillsEl = $('monthPills');
    pillsEl.innerHTML = '';
    for (const m of months) {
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

  function renderMonitor(doc) {
    const { year, month, days, summary } = doc;
    const mIdx = month - 1;
    const normSet = getNormSet();
    const normT = normSet.monthly.tMean[mIdx];
    const normP = normSet.monthly.precip[mIdx];
    const normDailyMin = normSet.daily.tMin;
    const normDailyMean = normSet.daily.tMean;
    const normDailyMax = normSet.daily.tMax;
    const dailyRecs = state.climate.dailyRecords;

    // Titles
    $('monitorTitle').textContent = `Погода в Караколе. Температура воздуха и осадки. ${MONTHS_NOM[mIdx]} ${year} г.`;
    $('chartTitle').textContent = `График хода температуры воздуха. ${MONTHS_NOM[mIdx]} ${year} г.`;

    const statusPart = summary.complete
      ? `Данные за ${summary.daysCount} из ${summary.daysInMonth} суток ${MONTHS_GEN[mIdx]} ${year} года`
      : `Оперативные данные за 1–${summary.daysExpected} ${MONTHS_GEN[mIdx]} ${year} г. (обновлено ${doc.updatedLocal})`;
    $('monitorSubtitle').textContent = `${statusPart}. Базовая норма: ${normSet.label}.`;

    // Monthly anomaly
    const monthAnom = summary.tMean !== null ? Number((summary.tMean - normT).toFixed(1)) : null;
    const precipPct = normP > 0 && summary.precip !== null ? Math.round((summary.precip / normP) * 100) : null;
    const rank = summary.complete ? computeMonthRank(month, summary.tMean) : null;

    // KPI Grid
    const kpiHtml = [
      {
        label: 'Средняя температура',
        val: summary.tMean !== null ? `${fmtT(summary.tMean, true)}°` : '—',
        cls: anomClass(monthAnom),
        sub: monthAnom !== null
          ? `<span class="badge-anom ${badgeClass(monthAnom)}">${fmtAnom(monthAnom)}°</span> от нормы (${fmtT(normT, true)}°)`
          : `Норма: ${fmtT(normT, true)}°`,
      },
      {
        label: 'Сумма осадков',
        val: summary.precip !== null ? `${summary.precip.toFixed(1)} мм` : '—',
        cls: '',
        sub: precipPct !== null ? `${precipPct}% от нормы (${normP} мм)` : `Норма: ${normP} мм`,
      },
      {
        label: 'Максимум месяца',
        val: summary.absMax ? `${fmtT(summary.absMax.value, true)}°` : '—',
        cls: 'c-red',
        sub: summary.absMax ? `${summary.absMax.day} ${MONTHS_GEN[mIdx]}` : 'Нет данных',
      },
      {
        label: 'Минимум месяца',
        val: summary.absMin ? `${fmtT(summary.absMin.value)}°` : '—',
        cls: 'c-blue',
        sub: summary.absMin ? `${summary.absMin.day} ${MONTHS_GEN[mIdx]}` : 'Нет данных',
      },
    ].map((k) => `
      <div class="kpi">
        <div class="kpi-label">${k.label}</div>
        <div class="kpi-val ${k.cls}">${k.val}</div>
        <div class="kpi-sub">${k.sub}</div>
      </div>
    `).join('');
    $('kpiGrid').innerHTML = kpiHtml;

    // Pogodaiklimat-style summary prose
    let rankBadge = '';
    if (rank) {
      if (rank.isWarmRecord) {
        rankBadge = '<span class="record-tag">РЕКОРД ТЕПЛА!</span>';
      } else if (rank.isColdRecord) {
        rankBadge = '<span class="record-tag">РЕКОРД ХОЛОДА!</span>';
      } else if (rank.warmRank <= 10) {
        rankBadge = `<span class="rank-tag">${rank.warmRank}-й самый тёплый ${MONTHS_NOM[mIdx].toLowerCase()} с 1879 г.</span>`;
      } else if (rank.coldRank <= 10) {
        rankBadge = `<span class="rank-tag">${rank.coldRank}-й самый холодный ${MONTHS_NOM[mIdx].toLowerCase()} с 1879 г.</span>`;
      }
    }

    const p1 = `Норма среднемесячной температуры ${MONTHS_GEN[mIdx]} (${state.normPeriod}): <strong>${fmtT(normT, true)}°</strong>. `
      + `Фактическая температура месяца по данным наблюдений: <strong>${fmtT(summary.tMean, true)}°</strong>. `
      + `Отклонение от нормы: <strong class="${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</strong>.${rankBadge}`;

    const p2 = `Норма суммы осадков в ${MONTHS_PREP[mIdx]}: <strong>${normP} мм</strong>. `
      + `Выпало осадков: <strong>${summary.precip !== null ? summary.precip.toFixed(1) : '—'} мм</strong>. `
      + (precipPct !== null ? `Эта сумма составляет <strong>${precipPct}%</strong> от нормы.` : '');

    const p3 = (summary.absMin && summary.absMax)
      ? `Самая низкая температура воздуха (<strong class="c-blue">${fmtT(summary.absMin.value)}°</strong>) была <strong>${summary.absMin.day} ${MONTHS_GEN[mIdx]}</strong>. `
        + `Самая высокая температура воздуха (<strong class="c-red">${fmtT(summary.absMax.value, true)}°</strong>) была <strong>${summary.absMax.day} ${MONTHS_GEN[mIdx]}</strong>.`
      : 'Наблюдения за текущий месяц накапливаются.';

    $('summaryProse').innerHTML = `<p>${p1}</p><p>${p2}</p><p>${p3}</p>`;

    // Daily table
    $('tableMeta').textContent = `Суток с данными: ${summary.daysCount} из ${summary.daysExpected}`;
    const tbody = $('dailyTableBody');
    tbody.innerHTML = '';

    const enriched = days.map((d) => {
      const md = `${pad2(month)}-${pad2(d.day)}`;
      const nMin = normDailyMin[md];
      const nMean = normDailyMean[md];
      const nMax = normDailyMax[md];
      const rec = dailyRecs[md] || { min: null, minYear: null, max: null, maxYear: null, n: 0 };
      const anom = d.tMean !== null && nMean !== undefined ? Number((d.tMean - nMean).toFixed(1)) : null;
      const beatsGsodMax = d.tMax !== null && rec.max !== null && d.tMax > rec.max;
      const beatsGsodMin = d.tMin !== null && rec.min !== null && d.tMin < rec.min;
      return { ...d, md, nMin, nMean, nMax, rec, anom, beatsGsodMax, beatsGsodMin };
    });

    enriched.forEach((d) => {
      const tr = document.createElement('tr');
      tr.dataset.day = String(d.day);
      if (d.obs === 0) tr.className = 'row-missing';
      const dow = DOW_SHORT[new Date(year, month - 1, d.day).getDay()];

      const obsHint = d.partial
        ? `<span class="day-obs" title="Сутки ещё не завершены (${d.obs}/8 сроков)">идут</span>`
        : (d.obs > 0 && d.obs < 6
          ? `<span class="day-obs" title="Неполный набор синоптических сводок: ${d.obs} из 8 сроков">${d.obs}/8</span>`
          : '');

      const maxRecBadge = d.beatsGsodMax
        ? `<span class="rec-mark rec-mark-hi" title="Выше максимума NOAA GSOD (1961–1997) для этого дня: ${fmtT(d.rec.max, true)}° (${d.rec.maxYear})">▲</span>`
        : '';
      const minRecBadge = d.beatsGsodMin
        ? `<span class="rec-mark rec-mark-lo" title="Ниже минимума NOAA GSOD (1961–1997) для этого дня: ${fmtT(d.rec.min)}° (${d.rec.minYear})">▼</span>`
        : '';

      const precipStr = d.precip === null
        ? '—'
        : `<span class="precip-val ${d.precip > 0 ? 'has-rain' : ''}">${d.precip.toFixed(1)}</span>`;
      const snowStr = d.snow !== null && d.snow > 0
        ? `<span class="snow-chip" title="Высота снежного покрова: ${d.snow} см">❄ ${d.snow}</span>`
        : '';

      tr.innerHTML = `
        <td class="day-cell">${d.day}<span class="day-dow">${dow}</span>${obsHint}</td>
        <td class="c-blue">${fmtT(d.tMin)}${minRecBadge}</td>
        <td class="c-green">${fmtT(d.tMean)}</td>
        <td class="c-red">${fmtT(d.tMax)}${maxRecBadge}</td>
        <td class="${anomClass(d.anom)}">${fmtAnom(d.anom)}</td>
        <td>${precipStr}${snowStr}</td>
      `;

      tr.addEventListener('mouseenter', () => highlightDay(d.day, enriched, doc));
      tr.addEventListener('click', () => highlightDay(d.day, enriched, doc));
      tbody.appendChild(tr);
    });
    tbody.onmouseleave = () => {
      $('chartTooltip').hidden = true;
      const g = document.getElementById('chartGuide');
      if (g) g.setAttribute('visibility', 'hidden');
      tbody.querySelectorAll('tr.row-active').forEach((r) => r.classList.remove('row-active'));
    };

    // Footer averages row
    const validMins = enriched.filter((d) => d.tMin !== null).map((d) => d.tMin);
    const validMaxs = enriched.filter((d) => d.tMax !== null).map((d) => d.tMax);
    const avgMin = validMins.length ? (validMins.reduce((a, b) => a + b, 0) / validMins.length) : null;
    const avgMax = validMaxs.length ? (validMaxs.reduce((a, b) => a + b, 0) / validMaxs.length) : null;
    $('dailyTableFoot').innerHTML = `
      <tr>
        <td>Итого / ср.</td>
        <td class="c-blue">${fmtT(avgMin)}</td>
        <td class="c-green">${fmtT(summary.tMean)}</td>
        <td class="c-red">${fmtT(avgMax)}</td>
        <td class="${anomClass(monthAnom)}">${fmtAnom(monthAnom)}</td>
        <td>${summary.precip !== null ? summary.precip.toFixed(1) : '—'}</td>
      </tr>
    `;

    // Render SVG Chart
    state.lastEnriched = enriched;
    state.lastDoc = doc;
    renderTemperatureChart(enriched, doc);

    // Methodology notes
    const mRec = state.climate.monthlyRecords[mIdx];
    $('notesList').innerHTML = `
      <li><strong>Источник данных.</strong> Оперативные суточные значения рассчитаны по синоптическим сводкам метеостанции Каракол (ВМО 36948, исторически Пржевальск, широта 42.50°, долгота 78.40°, высота 1718 м) из архива <a href="https://www.pogodaiklimat.ru/weather.php?id=36948" target="_blank" rel="noopener">pogodaiklimat.ru</a>. Регулярная передача сводок станции в международный обмен возобновилась в конце августа 2026 года.</li>
      <li><strong>Пояснения по расчёту среднесуточных значений.</strong> Значения приведены за метеорологические сутки, которые в Караколе (UTC+6), как и в Бишкеке, начинаются в 18:00 UTC (00:00 по местному времени). Среднесуточная температура — среднее по срокам 18:00 UTC предыдущего дня — 15:00 UTC текущего дня; минимум учитывает ночной <code>Tmin</code> (03/06 UTC), максимум — дневной <code>Tmax</code> (15/18 UTC), осадки — сумму ночных и дневных 12-часовых измерений без дублирования.</li>
      <li><strong>Пояснения к графику.</strong> Фактические минимальная, средняя и максимальная температуры показаны сплошными линиями синего, зелёного и красного цветов; тонкие линии — сглаженный суточный ход климатических норм; ромбы — суточные максимумы и минимумы по инструментальному архиву NOAA GSOD (ст. 369480, 1961, 1973–1997 гг.).</li>
      <li><strong>Пояснения по нормам и рекордам.</strong> Основная норма <strong>1961–1990 гг.</strong> вычислена напрямую по официальной летописи станции Каракол (1879–1997 гг. — температура, 1881–1991 гг. — осадки). Поскольку в 1997–2026 гг. станция 36948 не передавала данные в международные архивы, альтернативная оценка <strong>1991–2020*</strong> получена прибавлением точного климатического сдвига Иссык-Кульской котловины за 1991–2020 vs 1961–1990 гг. по соседней станции Чолпон-Ата (36934). Рекорды ${MONTHS_GEN[mIdx]} по летописи 1879–1997 гг.: самый тёплый — <strong>${fmtT(mRec.warmestMonth.value, true)}° (${mRec.warmestMonth.year})</strong>, самый холодный — <strong>${fmtT(mRec.coldestMonth.value)}° (${mRec.coldestMonth.year})</strong>, суточный максимум осадков (GHCN 1881–1991) — <strong>${mRec.dailyMaxPrecip.value} мм (${mRec.dailyMaxPrecip.date})</strong>.</li>
    `;
  }

  function highlightDay(day, enriched, doc) {
    state.activeDay = day;
    document.querySelectorAll('#dailyTableBody tr').forEach((tr) => {
      tr.classList.toggle('row-active', Number(tr.dataset.day) === day);
    });
    const guide = document.getElementById('chartGuide');
    if (guide && guide._showDay) {
      guide._showDay(day);
    }
  }

  function renderTemperatureChart(enriched, doc) {
    const svg = $('tempChart');
    const tooltip = $('chartTooltip');
    svg.innerHTML = '';

    const daysTotal = doc.summary.daysInMonth;
    const showPrecip = state.showPrecip;
    const W = 860;
    const H_TEMP = 330;
    const H_PRECIP = showPrecip ? 74 : 0;
    const H = H_TEMP + H_PRECIP + 26;
    const pad = { top: 18, right: 20, bottom: 26, left: 46 };
    const plotW = W - pad.left - pad.right;
    const tempBottom = H_TEMP - 18;
    const tempH = tempBottom - pad.top;

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    // Compute Y domain across all visible series
    const yVals = [];
    for (let d = 1; d <= daysTotal; d++) {
      const md = `${pad2(doc.month)}-${pad2(d)}`;
      const item = enriched.find((x) => x.day === d);
      if (item) {
        if (item.tMin !== null) yVals.push(item.tMin);
        if (item.tMean !== null) yVals.push(item.tMean);
        if (item.tMax !== null) yVals.push(item.tMax);
      }
      if (state.showNormals) {
        const ns = getNormSet().daily;
        yVals.push(ns.tMin[md], ns.tMean[md], ns.tMax[md]);
      }
      if (state.showRecords) {
        const r = state.climate.dailyRecords[md];
        if (r && r.min !== null) yVals.push(r.min);
        if (r && r.max !== null) yVals.push(r.max);
      }
    }

    const rawMin = Math.min(...yVals, -5);
    const rawMax = Math.max(...yVals, 10);
    const yMin = Math.floor((rawMin - 2) / 5) * 5;
    const yMax = Math.ceil((rawMax + 2) / 5) * 5;

    const xOf = (day) => pad.left + ((day - 1) / Math.max(1, daysTotal - 1)) * plotW;
    const yOf = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * tempH;

    // Background (classic pogodaiklimat pale sky tint)
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#f0f8fd', rx: 8 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: tempH, fill: '#ffffff' }));

    // Horizontal grid lines every 5°C
    for (let v = yMin; v <= yMax; v += 5) {
      const y = yOf(v);
      const isZero = v === 0;
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: isZero ? '#7b95b3' : '#dde7f0',
        'stroke-width': isZero ? 1.4 : 1,
        'stroke-dasharray': isZero ? null : null,
      }));
      svg.appendChild(svgEl('text', {
        x: pad.left - 8, y: y + 4,
        'text-anchor': 'end',
        fill: isZero ? '#162231' : '#53677d',
        'font-size': 11.5,
        'font-weight': isZero ? 700 : 500,
      }, String(v)));
    }

    // Vertical faint day grid + X axis ticks
    const xAxisY = showPrecip ? (H - 10) : (tempBottom + 18);
    for (let d = 1; d <= daysTotal; d++) {
      const x = xOf(d);
      svg.appendChild(svgEl('line', {
        x1: x, y1: pad.top, x2: x, y2: tempBottom,
        stroke: '#f1f5f9', 'stroke-width': 1,
      }));
      svg.appendChild(svgEl('text', {
        x, y: xAxisY,
        'text-anchor': 'middle',
        fill: '#41556b',
        'font-size': 11,
        'font-weight': 500,
      }, String(d)));
    }

    // Border around temp plot
    svg.appendChild(svgEl('rect', {
      x: pad.left, y: pad.top, width: plotW, height: tempH,
      fill: 'none', stroke: '#b8c8db', 'stroke-width': 1,
    }));

    // Helper to draw polylines breaking on null gaps
    function drawSeries(points, color, width, dash = null) {
      let seg = [];
      const flush = () => {
        if (seg.length >= 2) {
          svg.appendChild(svgEl('polyline', {
            points: seg.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
            fill: 'none', stroke: color, 'stroke-width': width,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'stroke-dasharray': dash,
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

    // 1. Thin daily normals
    if (state.showNormals) {
      const ns = getNormSet().daily;
      const nMaxPts = [], nMeanPts = [], nMinPts = [];
      for (let d = 1; d <= daysTotal; d++) {
        const md = `${pad2(doc.month)}-${pad2(d)}`;
        nMaxPts.push([xOf(d), yOf(ns.tMax[md])]);
        nMeanPts.push([xOf(d), yOf(ns.tMean[md])]);
        nMinPts.push([xOf(d), yOf(ns.tMin[md])]);
      }
      drawSeries(nMaxPts, '#f29595', 1.35);
      drawSeries(nMeanPts, '#5bd18c', 1.35);
      drawSeries(nMinPts, '#6fb3fa', 1.35);
    }

    // 2. Daily GSOD records (red & blue diamonds — iconic pogodaiklimat look)
    if (state.showRecords) {
      for (let d = 1; d <= daysTotal; d++) {
        const md = `${pad2(doc.month)}-${pad2(d)}`;
        const rec = state.climate.dailyRecords[md];
        if (!rec) continue;
        const x = xOf(d);
        if (rec.max !== null) {
          const y = yOf(rec.max);
          svg.appendChild(svgEl('polygon', {
            points: `${x},${y - 3.6} ${x + 3.6},${y} ${x},${y + 3.6} ${x - 3.6},${y}`,
            fill: '#e02424',
          }));
        }
        if (rec.min !== null) {
          const y = yOf(rec.min);
          svg.appendChild(svgEl('polygon', {
            points: `${x},${y - 3.6} ${x + 3.6},${y} ${x},${y + 3.6} ${x - 3.6},${y}`,
            fill: '#1e5fd6',
          }));
        }
      }
    }

    // 3. Actual daily lines (thick red/green/blue)
    const maxPts = [], meanPts = [], minPts = [];
    for (let d = 1; d <= daysTotal; d++) {
      const item = enriched.find((x) => x.day === d);
      maxPts.push(item && item.tMax !== null ? [xOf(d), yOf(item.tMax)] : null);
      meanPts.push(item && item.tMean !== null ? [xOf(d), yOf(item.tMean)] : null);
      minPts.push(item && item.tMin !== null ? [xOf(d), yOf(item.tMin)] : null);
    }
    drawSeries(minPts, '#1557b0', 2.3);
    drawSeries(meanPts, '#147a3d', 2.6);
    drawSeries(maxPts, '#c92020', 2.3);

    // 4. Precipitation strip below temperature chart
    if (showPrecip) {
      const pTop = tempBottom + 14;
      const pH = H_PRECIP - 16;
      const pBottom = pTop + pH;
      const maxP = Math.max(5, ...enriched.map((d) => d.precip || 0));
      const pCeil = Math.ceil(maxP / 5) * 5;

      svg.appendChild(svgEl('rect', { x: pad.left, y: pTop, width: plotW, height: pH, fill: '#ffffff', stroke: '#b8c8db', 'stroke-width': 1 }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pTop + 10, 'text-anchor': 'end', fill: '#53677d', 'font-size': 10.5 }, `${pCeil} мм`));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pBottom, 'text-anchor': 'end', fill: '#53677d', 'font-size': 10.5 }, '0'));

      const barW = Math.max(6, Math.min(18, (plotW / daysTotal) * 0.56));
      enriched.forEach((d) => {
        if (!d.precip || d.precip <= 0) return;
        const bh = Math.max(3, (d.precip / pCeil) * (pH - 12));
        const x = xOf(d.day) - barW / 2;
        const y = pBottom - bh;
        svg.appendChild(svgEl('rect', {
          x, y, width: barW, height: bh, rx: 2,
          fill: d.snow ? '#0284c7' : '#2b7de9', opacity: 0.82,
        }));
        svg.appendChild(svgEl('text', {
          x: xOf(d.day), y: y - 3, 'text-anchor': 'middle',
          fill: '#1e40af', 'font-size': 10, 'font-weight': 700,
        }, d.precip.toFixed(1).replace(/\.0$/, '')));
      });
    }

    // 5. Interactive vertical guide line + dots
    const guideGroup = svgEl('g', { id: 'chartGuide', visibility: 'hidden' });
    const guideLine = svgEl('line', {
      x1: 0, y1: pad.top, x2: 0, y2: showPrecip ? (H - 22) : tempBottom,
      stroke: '#1a4d7c', 'stroke-width': 1.2, 'stroke-dasharray': '3,3',
    });
    const dotMax = svgEl('circle', { r: 4.5, fill: '#c92020', stroke: '#fff', 'stroke-width': 1.5 });
    const dotMean = svgEl('circle', { r: 4.5, fill: '#147a3d', stroke: '#fff', 'stroke-width': 1.5 });
    const dotMin = svgEl('circle', { r: 4.5, fill: '#1557b0', stroke: '#fff', 'stroke-width': 1.5 });
    guideGroup.appendChild(guideLine);
    guideGroup.appendChild(dotMax);
    guideGroup.appendChild(dotMean);
    guideGroup.appendChild(dotMin);
    svg.appendChild(guideGroup);

    function showDayTooltip(day, pointerX = null, pointerY = null) {
      const md = `${pad2(doc.month)}-${pad2(day)}`;
      const item = enriched.find((x) => x.day === day);
      const ns = getNormSet().daily;
      const rec = state.climate.dailyRecords[md];
      const x = xOf(day);

      guideGroup.setAttribute('visibility', 'visible');
      guideLine.setAttribute('x1', x);
      guideLine.setAttribute('x2', x);

      const setDot = (el, val) => {
        if (val !== null && val !== undefined) {
          el.setAttribute('cx', x);
          el.setAttribute('cy', yOf(val));
          el.setAttribute('visibility', 'visible');
        } else {
          el.setAttribute('visibility', 'hidden');
        }
      };
      setDot(dotMax, item ? item.tMax : null);
      setDot(dotMean, item ? item.tMean : null);
      setDot(dotMin, item ? item.tMin : null);

      const dow = DOW_SHORT[new Date(doc.year, doc.month - 1, day).getDay()];
      let html = `<div class="tt-date">${day} ${MONTHS_GEN[doc.month - 1]} ${doc.year} (${dow})</div>`;
      if (item && item.obs > 0) {
        html += `<div class="tt-row"><span class="tt-muted">Максимум:</span><span class="tt-red">${fmtT(item.tMax, true)}° <small class="tt-muted">(норма ${fmtT(ns.tMax[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Средняя:</span><span class="tt-green">${fmtT(item.tMean, true)}° <small class="tt-muted">(норма ${fmtT(ns.tMean[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Минимум:</span><span class="tt-blue">${fmtT(item.tMin, true)}° <small class="tt-muted">(норма ${fmtT(ns.tMin[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Отклонение:</span><span>${fmtAnom(item.anom)}°</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Осадки:</span><span>${item.precip !== null ? item.precip.toFixed(1) + ' мм' : '—'}${item.snow ? ` · снег ${item.snow} см` : ''}</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Сроков сводок:</span><span>${item.obs} из 8</span></div>`;
      } else if (item) {
        html += `<div class="tt-muted">Нет синоптических сводок за этот день</div>`;
      } else {
        html += `<div class="tt-muted">Норма дня: ${fmtT(ns.tMin[md])}° / ${fmtT(ns.tMean[md], true)}° / ${fmtT(ns.tMax[md], true)}°</div>`;
      }
      if (rec && (rec.max !== null || rec.min !== null)) {
        html += `<div class="tt-sep"></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Рекорд макс (GSOD):</span><span class="tt-red">${fmtT(rec.max, true)}° (${rec.maxYear})</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Рекорд мин (GSOD):</span><span class="tt-blue">${fmtT(rec.min)}° (${rec.minYear})</span></div>`;
      }
      tooltip.innerHTML = html;
      tooltip.hidden = false;

      const wrap = $('tempChartWrap');
      const rect = svg.getBoundingClientRect();
      const px = pointerX !== null ? pointerX : (x / W) * rect.width;
      const py = pointerY !== null ? pointerY : 26;
      const ttW = tooltip.offsetWidth || 230;
      const left = Math.max(8, Math.min(wrap.clientWidth - ttW - 8, px + (px > rect.width * 0.62 ? -ttW - 14 : 16)));
      const top = Math.max(8, Math.min(rect.height - tooltip.offsetHeight - 8, py));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }

    guideGroup._showDay = (d) => showDayTooltip(d);

    // Transparent hit area for smooth pointer tracking
    const hit = svgEl('rect', {
      x: pad.left, y: pad.top, width: plotW, height: H - pad.top - 10,
      fill: 'transparent', style: 'cursor: crosshair;',
    });
    const onMove = (ev) => {
      const rect = svg.getBoundingClientRect();
      const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
      const relX = ((clientX - rect.left) / rect.width) * W;
      const frac = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
      const day = Math.round(frac * (daysTotal - 1)) + 1;
      showDayTooltip(day, clientX - rect.left, clientY - rect.top - 20);
      document.querySelectorAll('#dailyTableBody tr').forEach((tr) => {
        tr.classList.toggle('row-active', Number(tr.dataset.day) === day);
      });
    };
    hit.addEventListener('mousemove', onMove);
    hit.addEventListener('touchstart', onMove, { passive: true });
    hit.addEventListener('touchmove', onMove, { passive: true });
    const hideTip = () => {
      tooltip.hidden = true;
      guideGroup.setAttribute('visibility', 'hidden');
      document.querySelectorAll('#dailyTableBody tr.row-active').forEach((tr) => tr.classList.remove('row-active'));
    };
    hit.addEventListener('mouseleave', hideTip);
    svg.addEventListener('mouseleave', hideTip);
    $('tempChartWrap').onmouseleave = hideTip;
    svg.appendChild(hit);
  }

  /* ===================== TAB 2: CLIMATE REFERENCE ===================== */
  function renderClimateTab() {
    const normSet = getNormSet();
    const m = normSet.monthly;
    const recs = state.climate.monthlyRecords;
    $('annualNormLabel').textContent = `Базовый период: ${normSet.label}`;

    // Temperature table
    const tRows = MONTHS_NOM.map((name, i) => {
      const r = recs[i];
      return `<tr>
        <td>${name}</td>
        <td class="c-blue">${fmtT(r.absMin.value)}<span class="yr-sub">${r.absMin.date}</span></td>
        <td class="c-blue">${fmtT(m.tMin[i])}</td>
        <td class="c-green">${fmtT(m.tMean[i], true)}</td>
        <td class="c-red">${fmtT(m.tMax[i], true)}</td>
        <td class="c-red">${fmtT(r.absMax.value, true)}<span class="yr-sub">${r.absMax.date}</span></td>
        <td>${fmtT(r.coldestMonth.value)} (${r.coldestMonth.year})</td>
        <td>${fmtT(r.warmestMonth.value, true)} (${r.warmestMonth.year})</td>
      </tr>`;
    }).join('');

    const yrAbsMin = recs.reduce((a, b) => (b.absMin.value < a.absMin.value ? b : a)).absMin;
    const yrAbsMax = recs.reduce((a, b) => (b.absMax.value > a.absMax.value ? b : a)).absMax;
    const avgMinYr = m.tMin.reduce((a, b) => a + b, 0) / 12;
    const avgMaxYr = m.tMax.reduce((a, b) => a + b, 0) / 12;

    $('climateTempTable').innerHTML = `
      <thead>
        <tr>
          <th>Месяц</th>
          <th>Абс. мин (GSOD)</th>
          <th>Средн. мин</th>
          <th>Средняя</th>
          <th>Средн. макс</th>
          <th>Абс. макс (GSOD)</th>
          <th>Холодный мес.</th>
          <th>Тёплый мес.</th>
        </tr>
      </thead>
      <tbody>
        ${tRows}
        <tr class="row-year">
          <td>Год</td>
          <td class="c-blue">${fmtT(yrAbsMin.value)}<span class="yr-sub">${yrAbsMin.date}</span></td>
          <td class="c-blue">${fmtT(avgMinYr)}</td>
          <td class="c-green">${fmtT(m.annualTMean, true)}</td>
          <td class="c-red">${fmtT(avgMaxYr, true)}</td>
          <td class="c-red">${fmtT(yrAbsMax.value, true)}<span class="yr-sub">${yrAbsMax.date}</span></td>
          <td colspan="2" class="muted">Летопись 1879–1997 гг.</td>
        </tr>
      </tbody>
    `;

    // Precipitation table
    const pRows = MONTHS_NOM.map((name, i) => {
      const r = recs[i];
      return `<tr>
        <td>${name}</td>
        <td><strong>${m.precip[i]}</strong></td>
        <td>${r.driestMonth.value} <span class="muted">(${r.driestMonth.year})</span></td>
        <td>${r.wettestMonth.value} <span class="muted">(${r.wettestMonth.year})</span></td>
        <td><strong>${r.dailyMaxPrecip.value}</strong> <span class="muted">(${r.dailyMaxPrecip.date})</span></td>
      </tr>`;
    }).join('');

    const yrDMax = recs.reduce((a, b) => (b.dailyMaxPrecip.value > a.dailyMaxPrecip.value ? b : a)).dailyMaxPrecip;
    $('climatePrecipTable').innerHTML = `
      <thead>
        <tr>
          <th>Месяц</th>
          <th>Норма (1961–1990)</th>
          <th>Месячный минимум</th>
          <th>Месячный максимум</th>
          <th>Суточный максимум (GHCN)</th>
        </tr>
      </thead>
      <tbody>
        ${pRows}
        <tr class="row-year">
          <td>Год</td>
          <td>${m.annualPrecip}</td>
          <td colspan="2" class="muted">Ряд 1881–1991 гг.</td>
          <td>${yrDMax.value} <span class="muted">(${yrDMax.date})</span></td>
        </tr>
      </tbody>
    `;

    renderAnnualChart();
  }

  function renderAnnualChart() {
    const svg = $('annualChart');
    const tooltip = $('annualTooltip');
    svg.innerHTML = '';

    const m = getNormSet().monthly;
    const W = 860, H = 300;
    const pad = { top: 20, right: 48, bottom: 32, left: 44 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const yMin = -15, yMax = 30;
    const pMax = 70;
    const xOf = (i) => pad.left + ((i + 0.5) / 12) * plotW;
    const yT = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
    const yP = (v) => pad.top + plotH - (v / pMax) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#f8fbff', rx: 8 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#fff', stroke: '#cbd5e1' }));

    for (let v = yMin; v <= yMax; v += 5) {
      const y = yT(v);
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: v === 0 ? '#64748b' : '#e2e8f0', 'stroke-width': v === 0 ? 1.3 : 1,
      }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: '#475569', 'font-size': 11 }, `${v}°`));
    }

    for (let p = 0; p <= pMax; p += 10) {
      const y = yP(p);
      svg.appendChild(svgEl('text', { x: pad.left + plotW + 8, y: y + 4, 'text-anchor': 'start', fill: '#2b7de9', 'font-size': 10.5 }, `${p} мм`));
    }

    // Precipitation bars
    const bw = (plotW / 12) * 0.45;
    m.precip.forEach((val, i) => {
      const x = xOf(i) - bw / 2;
      const y = yP(val);
      svg.appendChild(svgEl('rect', { x, y, width: bw, height: pad.top + plotH - y, rx: 3, fill: '#bfdbfe', stroke: '#60a5fa', 'stroke-width': 0.8 }));
      svg.appendChild(svgEl('text', { x: xOf(i), y: H - 10, 'text-anchor': 'middle', fill: '#334155', 'font-size': 12, 'font-weight': 600 }, MONTHS_SHORT[i]));
    });

    // Temp curves
    const mkLine = (arr, color, w) => {
      const pts = arr.map((v, i) => `${xOf(i).toFixed(1)},${yT(v).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      arr.forEach((v, i) => {
        svg.appendChild(svgEl('circle', { cx: xOf(i), cy: yT(v), r: 3.5, fill: color, stroke: '#fff', 'stroke-width': 1 }));
      });
    };
    mkLine(m.tMin, '#1557b0', 2.2);
    mkLine(m.tMean, '#147a3d', 2.6);
    mkLine(m.tMax, '#c92020', 2.2);

    // Hover columns
    for (let i = 0; i < 12; i++) {
      const hit = svgEl('rect', {
        x: pad.left + (i / 12) * plotW, y: pad.top, width: plotW / 12, height: plotH,
        fill: 'transparent', style: 'cursor: pointer;',
      });
      hit.addEventListener('mousemove', (ev) => {
        const rect = svg.getBoundingClientRect();
        tooltip.innerHTML = `
          <div class="tt-date">${MONTHS_NOM[i]}</div>
          <div class="tt-row"><span class="tt-muted">Средн. макс:</span><span class="tt-red">${fmtT(m.tMax[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средняя:</span><span class="tt-green">${fmtT(m.tMean[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средн. мин:</span><span class="tt-blue">${fmtT(m.tMin[i])}°</span></div>
          <div class="tt-row"><span class="tt-muted">Норма осадков:</span><span>${m.precip[i]} мм</span></div>
        `;
        tooltip.hidden = false;
        const px = ev.clientX - rect.left;
        const ttW = tooltip.offsetWidth || 200;
        tooltip.style.left = `${Math.max(8, Math.min($('annualChartWrap').clientWidth - ttW - 8, px + (px > rect.width * 0.6 ? -ttW - 14 : 14)))}px`;
        tooltip.style.top = `14px`;
      });
      hit.addEventListener('mouseleave', () => { tooltip.hidden = true; });
      svg.appendChild(hit);
    }
  }

  /* ===================== TAB 3: CHRONICLE 1879-2026 ===================== */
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

    const mIdx = state.chronMonth - 1;
    const histT = state.climate.history.temp;
    const points = [];
    for (const [yr, arr] of Object.entries(histT)) {
      const v = arr[mIdx];
      if (v !== null && v !== undefined) points.push({ year: Number(yr), val: v, modern: false });
    }
    // Append any completed 2026+ months from index.json!
    for (const m of state.index.months) {
      if (m.month === state.chronMonth && m.tMean !== null && m.daysCount >= 15) {
        points.push({ year: m.year, val: m.tMean, modern: true, complete: m.complete });
      }
    }
    points.sort((a, b) => a.year - b.year);

    const normT = getNormSet().monthly.tMean[mIdx];
    $('chronTitle').textContent = `Летопись: ${MONTHS_NOM[mIdx].toLowerCase()} в Караколе (1879–2026)`;
    $('chronLead').textContent = `Среднемесячная температура воздуха за ${points.length} лет наблюдений (1879–1997 из летописи pogodaiklimat.ru + современные данные 2026 г.). Норма (${state.normPeriod}): ${fmtT(normT, true)}°.`;
    $('chronChartTitle').textContent = `Температура ${MONTHS_GEN[mIdx]} по годам`;
    $('chronStats').textContent = `Всего лет: ${points.length}`;

    // Rankings tables
    const sortedWarm = [...points].sort((a, b) => b.val - a.val).slice(0, 12);
    const sortedCold = [...points].sort((a, b) => a.val - b.val).slice(0, 12);
    const mkRank = (rows) => `
      <thead><tr><th>#</th><th>Год</th><th>Средняя T</th><th>Откл. от нормы</th></tr></thead>
      <tbody>
        ${rows.map((r, i) => {
          const an = Number((r.val - normT).toFixed(1));
          return `<tr class="${r.modern ? 'row-2026' : ''}">
            <td>${i + 1}</td>
            <td>${r.year}${r.modern ? ' ★' : ''}</td>
            <td class="${an >= 0 ? 'c-red' : 'c-blue'}">${fmtT(r.val, true)}°</td>
            <td class="${anomClass(an)}">${fmtAnom(an)}°</td>
          </tr>`;
        }).join('')}
      </tbody>
    `;
    $('rankWarmTable').innerHTML = mkRank(sortedWarm);
    $('rankColdTable').innerHTML = mkRank(sortedCold);

    // SVG Chronicle bar/anomaly chart
    const svg = $('chronChart');
    const tooltip = $('chronTooltip');
    svg.innerHTML = '';
    const W = 860, H = 290;
    const pad = { top: 20, right: 20, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const vals = points.map((p) => p.val);
    const yMin = Math.floor((Math.min(...vals, normT) - 1.5) / 2) * 2;
    const yMax = Math.ceil((Math.max(...vals, normT) + 1.5) / 2) * 2;
    const minYr = 1879, maxYr = Math.max(2026, ...points.map((p) => p.year));

    const xOf = (yr) => pad.left + ((yr - minYr) / (maxYr - minYr)) * plotW;
    const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#f8fbff', rx: 8 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#fff', stroke: '#cbd5e1' }));

    // Shade 1998-2025 international reporting gap
    const gx1 = xOf(1998), gx2 = xOf(2025);
    svg.appendChild(svgEl('rect', { x: gx1, y: pad.top, width: Math.max(2, gx2 - gx1), height: plotH, fill: '#f1f5f9' }));
    svg.appendChild(svgEl('text', {
      x: (gx1 + gx2) / 2, y: pad.top + 16, 'text-anchor': 'middle',
      fill: '#94a3b8', 'font-size': 10,
    }, '1998–2025 нет данных'));

    const step = (yMax - yMin) > 12 ? 2 : 1;
    for (let v = yMin; v <= yMax; v += step) {
      const y = yOf(v);
      svg.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: '#edf2f7' }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: '#475569', 'font-size': 11 }, `${v}°`));
    }

    for (let yr = 1880; yr <= maxYr; yr += 20) {
      const x = xOf(yr);
      svg.appendChild(svgEl('text', { x, y: H - 10, 'text-anchor': 'middle', fill: '#475569', 'font-size': 11 }, String(yr)));
    }

    // Norm line
    const yNorm = yOf(normT);
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: yNorm, x2: pad.left + plotW, y2: yNorm,
      stroke: '#147a3d', 'stroke-width': 1.6, 'stroke-dasharray': '5,4',
    }));

    // Bars relative to norm
    const barW = Math.max(2.6, (plotW / (maxYr - minYr)) * 0.72);
    points.forEach((p) => {
      const x = xOf(p.year) - barW / 2;
      const yv = yOf(p.val);
      const top = Math.min(yv, yNorm);
      const h = Math.max(2, Math.abs(yv - yNorm));
      const color = p.modern ? '#f59e0b' : (p.val >= normT ? '#dc2626' : '#2563eb');
      const rect = svgEl('rect', {
        x, y: top, width: p.modern ? Math.max(barW + 2, 6) : barW, height: h,
        fill: color, opacity: p.modern ? 1 : 0.78, rx: 1, style: 'cursor: pointer;',
      });
      rect.addEventListener('mousemove', (ev) => {
        const sRect = svg.getBoundingClientRect();
        const an = Number((p.val - normT).toFixed(1));
        tooltip.innerHTML = `
          <div class="tt-date">${MONTHS_NOM[mIdx]} ${p.year} г.${p.modern ? ' (текущий ряд)' : ''}</div>
          <div class="tt-row"><span class="tt-muted">Средняя T:</span><span><strong>${fmtT(p.val, true)}°</strong></span></div>
          <div class="tt-row"><span class="tt-muted">Откл. от нормы:</span><span>${fmtAnom(an)}°</span></div>
        `;
        tooltip.hidden = false;
        const px = ev.clientX - sRect.left;
        const ttW = tooltip.offsetWidth || 190;
        tooltip.style.left = `${Math.max(8, Math.min($('chronChartWrap').clientWidth - ttW - 8, px + (px > sRect.width * 0.65 ? -ttW - 12 : 12)))}px`;
        tooltip.style.top = `14px`;
      });
      rect.addEventListener('mouseleave', () => { tooltip.hidden = true; });
      svg.appendChild(rect);
    });
  }

  /* ===================== NAVIGATION & EVENTS ===================== */
  async function selectMonthKey(key, pushUrl = true) {
    state.currentKey = key;
    const [y, m] = key.split('-').map(Number);
    state.chronMonth = m;
    renderMonthControls();
    if (pushUrl) {
      const url = new URL(location.href);
      url.searchParams.set('month', String(m));
      url.searchParams.set('year', String(y));
      history.replaceState(null, '', url.toString());
    }
    const doc = await loadMonth(key);
    renderMonitor(doc);
  }

  function setupEvents() {
    // Tabs
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.tab-panel').forEach((sec) => {
          const match = sec.id === `tab-${target}`;
          sec.hidden = !match;
          sec.classList.toggle('active', match);
        });
        if (target === 'climate') renderClimateTab();
        if (target === 'chronicle') renderChronicleTab();
      });
    });

    // Norm switcher
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.norm === state.normPeriod);
      btn.addEventListener('click', () => {
        state.normPeriod = btn.dataset.norm;
        localStorage.setItem('karakol-norm', state.normPeriod);
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (state.lastDoc) renderMonitor(state.lastDoc);
        if (!$('tab-climate').hidden) renderClimateTab();
        if (!$('tab-chronicle').hidden) renderChronicleTab();
      });
    });

    // Month dropdown form
    $('monthForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const key = `${$('selectYear').value}-${pad2($('selectMonth').value)}`;
      if (state.index.months.some((m) => m.key === key)) {
        selectMonthKey(key);
      } else {
        alert(`Данных станции 36948 за ${MONTHS_NOM[Number($('selectMonth').value) - 1]} ${$('selectYear').value} г. в архиве пока нет.`);
      }
    });

    // Chart layer toggles
    $('toggleNormals').addEventListener('change', (e) => {
      state.showNormals = e.target.checked;
      if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc);
    });
    $('toggleRecords').addEventListener('change', (e) => {
      state.showRecords = e.target.checked;
      if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc);
    });
    $('togglePrecip').addEventListener('change', (e) => {
      state.showPrecip = e.target.checked;
      if (state.lastEnriched) renderTemperatureChart(state.lastEnriched, state.lastDoc);
    });

    // Local manual live-refresh button (only visible on localhost)
    $('refreshBtn').addEventListener('click', async () => {
      const btn = $('refreshBtn');
      btn.disabled = true;
      btn.textContent = 'Обновляю…';
      try {
        const resp = await fetch('/api/refresh', { method: 'POST' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.monthCache = {};
        state.index = await fetchJson('./data/index.json');
        renderTopBar();
        await selectMonthKey(state.currentKey, false);
        btn.textContent = 'Готово ✓';
        setTimeout(() => { btn.textContent = 'Обновить'; btn.disabled = false; }, 1600);
      } catch (err) {
        btn.textContent = 'Ошибка';
        setTimeout(() => { btn.textContent = 'Обновить'; btn.disabled = false; }, 2000);
      }
    });
  }

  async function init() {
    setupEvents();
    try {
      const [climate, index] = await Promise.all([
        fetchJson('./data/climate.json'),
        fetchJson('./data/index.json'),
      ]);
      state.climate = climate;
      state.index = index;
      renderTopBar();
      const startKey = chooseInitialKey(index.months);
      await selectMonthKey(startKey, false);
    } catch (err) {
      $('monitorTitle').textContent = 'Не удалось загрузить данные монитора';
      $('monitorSubtitle').textContent = String(err);
    }
  }

  init();
})();
