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
    lastEnriched: null,
    lastDoc: null,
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

  function positionGlider(containerId, gliderId, activeSelector) {
    const box = $(containerId);
    const glider = $(gliderId);
    if (!box || !glider) return;
    const active = box.querySelector(activeSelector);
    if (!active) return;
    glider.style.width = `${active.offsetWidth}px`;
    glider.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  }

  function updateAllGliders() {
    positionGlider('mainTabs', 'tabGlider', '.tab.active');
    positionGlider('normSeg', 'segGlider', '.seg-btn.active');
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

  /**
   * Combines historical NOAA GSOD daily records (1961, 1973-1997) with modern
   * accumulated station 36948 records (2026+) INCLUDING the currently viewed year —
   * just like pogodaiklimat.ru, so broken records move the red/blue diamonds onto the curve.
   * Also preserves the previous record (excluding current year) for tooltips and ▲/▼ badges.
   */
  function getEffectiveDailyRecord(md, viewingYear = null, currentDayItem = null) {
    const gsod = state.climate.dailyRecords[md] || { min: null, minYear: null, max: null, maxYear: null, n: 0 };
    const mod = (state.index.modernDailyRecords && state.index.modernDailyRecords[md]) || null;

    // 1. Prior record (all years except viewingYear)
    let prevMin = gsod.min, prevMinYear = gsod.minYear, prevMinSrc = 'GSOD';
    let prevMax = gsod.max, prevMaxYear = gsod.maxYear, prevMaxSrc = 'GSOD';

    if (mod) {
      if (mod.min !== null && mod.minYear !== viewingYear && (prevMin === null || mod.min < prevMin)) {
        prevMin = mod.min; prevMinYear = mod.minYear; prevMinSrc = 'ст. 36948';
      }
      if (mod.max !== null && mod.maxYear !== viewingYear && (prevMax === null || mod.max > prevMax)) {
        prevMax = mod.max; prevMaxYear = mod.maxYear; prevMaxSrc = 'ст. 36948';
      }
    }

    // 2. All-time record (including modernDailyRecords & current day's live reading)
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
      considerMin(mod.min, mod.minYear, 'ст. 36948');
      considerMax(mod.max, mod.maxYear, 'ст. 36948');
    }
    if (currentDayItem && viewingYear !== null) {
      considerMin(currentDayItem.tMin, viewingYear, 'ст. 36948');
      considerMax(currentDayItem.tMax, viewingYear, 'ст. 36948');
    }

    const brokenMaxThisYear = viewingYear !== null && currentDayItem && currentDayItem.tMax !== null
      && prevMax !== null && currentDayItem.tMax > prevMax;
    const brokenMinThisYear = viewingYear !== null && currentDayItem && currentDayItem.tMin !== null
      && prevMin !== null && currentDayItem.tMin < prevMin;

    return {
      min, minYear, minSrc,
      max, maxYear, maxSrc,
      prevMin, prevMinYear, prevMinSrc,
      prevMax, prevMaxYear, prevMaxSrc,
      brokenMaxThisYear, brokenMinThisYear,
    };
  }

  function computeMonthRank(monthNum, tMean, currentYear) {
    if (tMean === null || tMean === undefined) return null;
    const histT = state.climate.history.temp;
    const vals = [];
    for (const [yr, arr] of Object.entries(histT)) {
      const v = arr[monthNum - 1];
      if (v !== null && v !== undefined) vals.push({ year: Number(yr), val: v });
    }
    // Include other completed modern years (2026+) too
    for (const m of state.index.months) {
      if (m.month === monthNum && m.year !== currentYear && m.tMean !== null && m.daysCount >= 15) {
        vals.push({ year: m.year, val: m.tMean });
      }
    }
    const warmer = vals.filter((x) => x.val > tMean).length;
    const colder = vals.filter((x) => x.val < tMean).length;
    return {
      warmRank: warmer + 1,
      coldRank: colder + 1,
      total: vals.length + 1,
      isWarmRecord: warmer === 0,
      isColdRecord: colder === 0,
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
      badge.innerHTML = `<span class="live-dot"></span><span>${lo.local} · <strong>${fmtT(lo.T, true)}°C</strong>${wind}</span>`;
    }
    $('footerUpdated').textContent = `Обновлено: ${state.index.updatedLocal} (UTC+6)`;

    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      $('refreshBtn').hidden = false;
    }
  }

  function renderMonthControls() {
    const months = state.index.months;
    const pillsEl = $('monthPills');
    pillsEl.innerHTML = '';

    // Future-proof: show latest 6 months as quick pills (plus currently selected if older)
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

  function renderMonitor(doc) {
    const { year, month, days, summary } = doc;
    const mIdx = month - 1;
    const normSet = getNormSet();
    const normT = normSet.monthly.tMean[mIdx];
    const normP = normSet.monthly.precip[mIdx];
    const normDailyMin = normSet.daily.tMin;
    const normDailyMean = normSet.daily.tMean;
    const normDailyMax = normSet.daily.tMax;

    $('monitorTitle').textContent = `Погода в Караколе. ${MONTHS_NOM[mIdx]} ${year} г.`;
    $('chartTitle').textContent = `Ход температуры и осадков · ${MONTHS_NOM[mIdx]} ${year}`;

    const statusPart = summary.complete
      ? `Данные за ${summary.daysCount} из ${summary.daysInMonth} суток ${MONTHS_GEN[mIdx]} ${year} года`
      : `Оперативные данные за 1–${summary.daysExpected} ${MONTHS_GEN[mIdx]} ${year} г. (обновлено ${doc.updatedLocal})`;
    $('monitorSubtitle').textContent = `${statusPart} · Базовая норма: ${normSet.label}.`;

    // For an in-progress month, compute anomaly against the mean daily normal of the elapsed observed days
    // (just like pogodaiklimat.ru), since early/late month norms differ significantly in transition months.
    const observedNorms = [];
    const observedAnoms = [];
    for (const d of days) {
      if (d.tMean !== null) {
        const md = `${pad2(month)}-${pad2(d.day)}`;
        const nd = normDailyMean[md];
        if (nd !== undefined) {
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
      : (summary.tMean !== null ? Number((summary.tMean - normT).toFixed(1)) : null);
    const effectiveNormT = isPartialMonth ? periodNormT : normT;

    const precipPct = normP > 0 && summary.precip !== null ? Math.round((summary.precip / normP) * 100) : null;
    const rank = summary.complete ? computeMonthRank(month, summary.tMean, year) : null;

    // KPI Cards with staggered entrance & color top accent
    const kpiData = [
      {
        label: 'Средняя температура',
        val: summary.tMean !== null ? `${fmtT(summary.tMean, true)}°` : '—',
        cls: anomClass(monthAnom),
        accent: monthAnom > 1 ? '#cf2428' : (monthAnom < -1 ? '#1659c7' : '#0f7c44'),
        sub: monthAnom !== null
          ? `<span class="badge-anom ${badgeClass(monthAnom)}">${fmtAnom(monthAnom)}°</span> ${isPartialMonth ? 'от нормы дней' : 'от нормы'} (${fmtT(effectiveNormT, true)}°)`
          : `Норма: ${fmtT(effectiveNormT, true)}°`,
      },
      {
        label: 'Сумма осадков',
        val: summary.precip !== null ? `${summary.precip.toFixed(1)} мм` : '—',
        cls: '',
        accent: '#2576e8',
        sub: precipPct !== null ? `${precipPct}% от нормы (${normP} мм)` : `Норма: ${normP} мм`,
      },
      {
        label: 'Максимум месяца',
        val: summary.absMax ? `${fmtT(summary.absMax.value, true)}°` : '—',
        cls: 'c-red',
        accent: '#cf2428',
        sub: summary.absMax ? `${summary.absMax.day} ${MONTHS_GEN[mIdx]} ${year}` : 'Нет данных',
      },
      {
        label: 'Минимум месяца',
        val: summary.absMin ? `${fmtT(summary.absMin.value)}°` : '—',
        cls: 'c-blue',
        accent: '#1659c7',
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
      if (rank.isWarmRecord) {
        rankBadge = '<span class="record-tag">РЕКОРД ТЕПЛА</span>';
      } else if (rank.isColdRecord) {
        rankBadge = '<span class="record-tag">РЕКОРД ХОЛОДА</span>';
      } else if (rank.warmRank <= 10) {
        rankBadge = `<span class="rank-tag">${rank.warmRank}-й самый тёплый ${MONTHS_NOM[mIdx].toLowerCase()} с 1879 г.</span>`;
      } else if (rank.coldRank <= 10) {
        rankBadge = `<span class="rank-tag">${rank.coldRank}-й самый холодный ${MONTHS_NOM[mIdx].toLowerCase()} с 1879 г.</span>`;
      }
    }

    const p1 = isPartialMonth
      ? `Норма среднемесячной температуры ${MONTHS_GEN[mIdx]} (${state.normPeriod}): <span class="mono-num">${fmtT(normT, true)}°</span> `
        + `(норма за учтённые дни: <span class="mono-num">${fmtT(periodNormT, true)}°</span>). `
        + `Фактическая средняя за прошедшие дни: <span class="mono-num">${fmtT(summary.tMean, true)}°</span>. `
        + `Отклонение от нормы: <span class="mono-num ${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</span>.`
      : `Норма среднемесячной температуры ${MONTHS_GEN[mIdx]} (${state.normPeriod}): <span class="mono-num">${fmtT(normT, true)}°</span>. `
        + `Фактическая температура месяца по данным наблюдений: <span class="mono-num">${fmtT(summary.tMean, true)}°</span>. `
        + `Отклонение от нормы: <span class="mono-num ${anomClass(monthAnom)}">${fmtAnom(monthAnom)}°</span>.${rankBadge}`;

    const p2 = `Норма суммы осадков в ${MONTHS_PREP[mIdx]}: <span class="mono-num">${normP} мм</span>. `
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
      const beatsRecMax = rec.brokenMaxThisYear;
      const beatsRecMin = rec.brokenMinThisYear;
      return { ...d, md, nMin, nMean, nMax, rec, anom, beatsRecMax, beatsRecMin };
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

      const maxRecBadge = d.beatsRecMax
        ? `<span class="rec-mark rec-mark-hi" title="Новый максимум дня (прежний ${d.rec.prevMaxSrc} ${d.rec.prevMaxYear}: ${fmtT(d.rec.prevMax, true)}°)">▲</span>`
        : '';
      const minRecBadge = d.beatsRecMin
        ? `<span class="rec-mark rec-mark-lo" title="Новый минимум дня (прежний ${d.rec.prevMinSrc} ${d.rec.prevMinYear}: ${fmtT(d.rec.prevMin)}°)">▼</span>`
        : '';

      const precipStr = d.precip === null
        ? '—'
        : `<span class="precip-val ${d.precip > 0 ? 'has-rain' : ''}">${d.precip.toFixed(1)}</span>`;
      const snowStr = d.snow !== null && d.snow > 0
        ? `<span class="snow-chip" title="Высота снежного покрова: ${d.snow} см">❄ ${d.snow}</span>`
        : '';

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

      tr.addEventListener('mouseenter', () => highlightDay(d.day));
      tr.addEventListener('click', () => highlightDay(d.day));
      tbody.appendChild(tr);
    });

    tbody.onmouseleave = () => {
      $('chartTooltip').hidden = true;
      const g = document.getElementById('chartGuide');
      if (g) g.setAttribute('visibility', 'hidden');
      tbody.querySelectorAll('tr.row-active').forEach((r) => r.classList.remove('row-active'));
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
    $('notesList').innerHTML = `
      <li><strong>Источник данных.</strong> Оперативные суточные значения рассчитаны по синоптическим сводкам метеостанции Каракол (ВМО 36948, исторически Пржевальск, 42.50°N, 78.40°E, высота 1718 м) из архива <a href="https://www.pogodaiklimat.ru/weather.php?id=36948" target="_blank" rel="noopener">pogodaiklimat.ru</a>. Регулярные сводки накапливаются в репозитории с сентября 2026 года и сохраняются для будущих лет.</li>
      <li><strong>Расчёт метеорологических суток.</strong> Сутки в Караколе (UTC+6), как и в мониторе Бишкека, начинаются в 18:00 UTC (00:00 по местному времени). Средняя — по срокам 18:00 UTC предыдущего дня — 15:00 UTC текущего дня; минимум учитывает ночной <code>Tmin</code> (03/06 UTC), максимум — дневной <code>Tmax</code> (15/18 UTC), осадки — сумму 12-часовых измерений без дублирования.</li>
      <li><strong>График.</strong> Толстые линии — фактические минимум (синяя), средняя (зелёная) и максимум (красная) с мягкой заливкой суточной амплитуды; тонкие линии — суточный ход норм; ромбы — суточные рекорды по архиву NOAA GSOD (1961, 1973–1997) с автоматическим учётом новых рекордов станции 36948 начиная с 2026 года.</li>
      <li><strong>Нормы и рекорды.</strong> Основная норма <strong>1961–1990</strong> рассчитана по официальной летописи Каракола (1879–1997 — температура, 1881–1991 — осадки). Оценка <strong>1991–2020*</strong> получена прибавлением сдвига Иссык-Кульской котловины (1991–2020 к 1961–1990) по соседней ст. Чолпон-Ата (36934). Рекорды ${MONTHS_GEN[mIdx]} по летописи: самый тёплый — <strong>${fmtT(mRec.warmestMonth.value, true)}° (${mRec.warmestMonth.year})</strong>, самый холодный — <strong>${fmtT(mRec.coldestMonth.value)}° (${mRec.coldestMonth.year})</strong>, суточный максимум осадков (GHCN 1881–1991) — <strong>${mRec.dailyMaxPrecip.value} мм (${mRec.dailyMaxPrecip.date})</strong>.</li>
    `;
  }

  function highlightDay(day) {
    state.activeDay = day;
    document.querySelectorAll('#dailyTableBody tr').forEach((tr) => {
      tr.classList.toggle('row-active', Number(tr.dataset.day) === day);
    });
    const guide = document.getElementById('chartGuide');
    if (guide && guide._showDay) guide._showDay(day);
  }

  function renderTemperatureChart(enriched, doc) {
    const svg = $('tempChart');
    const tooltip = $('chartTooltip');
    svg.innerHTML = '';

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

    // Defs for subtle alpine chart gradients
    const defs = svgEl('defs');
    const bgGrad = svgEl('linearGradient', { id: 'chartBgGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
    bgGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#f4f9ff' }));
    bgGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#eaf3fc' }));
    defs.appendChild(bgGrad);

    const bandGrad = svgEl('linearGradient', { id: 'diurnalBand', x1: '0', y1: '0', x2: '0', y2: '1' });
    bandGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#cf2428', 'stop-opacity': '0.10' }));
    bandGrad.appendChild(svgEl('stop', { offset: '55%', 'stop-color': '#0f7c44', 'stop-opacity': '0.05' }));
    bandGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#1659c7', 'stop-opacity': '0.10' }));
    defs.appendChild(bandGrad);
    svg.appendChild(defs);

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
        const r = getEffectiveDailyRecord(md, doc.year, item || null);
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
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: tempH, fill: '#ffffff', rx: 4 }));

    for (let v = yMin; v <= yMax; v += 5) {
      const y = yOf(v);
      const isZero = v === 0;
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: isZero ? '#7c94b0' : '#e6eef7',
        'stroke-width': isZero ? 1.4 : 1,
        'stroke-dasharray': isZero ? '4,3' : null,
      }));
      svg.appendChild(svgEl('text', {
        x: pad.left - 8, y: y + 4,
        'text-anchor': 'end',
        fill: isZero ? '#0f1b2d' : '#60738b',
        'font-family': 'JetBrains Mono, monospace',
        'font-size': 11,
        'font-weight': isZero ? 700 : 500,
      }, `${v}°`));
    }

    const xAxisY = showPrecip ? (H - 9) : (tempBottom + 18);
    for (let d = 1; d <= daysTotal; d++) {
      const x = xOf(d);
      svg.appendChild(svgEl('line', {
        x1: x, y1: pad.top, x2: x, y2: tempBottom,
        stroke: '#f3f7fb', 'stroke-width': 1,
      }));
      svg.appendChild(svgEl('text', {
        x, y: xAxisY,
        'text-anchor': 'middle',
        fill: '#4b5f77',
        'font-family': 'JetBrains Mono, monospace',
        'font-size': 10.8,
        'font-weight': 500,
      }, String(d)));
    }

    svg.appendChild(svgEl('rect', {
      x: pad.left, y: pad.top, width: plotW, height: tempH,
      fill: 'none', stroke: '#c7d6e8', 'stroke-width': 1, rx: 4,
    }));

    // Subtle diurnal envelope ribbon (Tmax..Tmin) split at gaps
    let bandSeg = [];
    const flushBand = () => {
      if (bandSeg.length >= 2) {
        const top = bandSeg.map((p) => `${p.x.toFixed(1)},${p.yMax.toFixed(1)}`);
        const bot = [...bandSeg].reverse().map((p) => `${p.x.toFixed(1)},${p.yMin.toFixed(1)}`);
        svg.appendChild(svgEl('polygon', {
          points: top.concat(bot).join(' '),
          fill: 'url(#diurnalBand)',
          class: 'svg-pop',
          style: '--delay: 260ms',
        }));
      }
      bandSeg = [];
    };
    for (let d = 1; d <= daysTotal; d++) {
      const item = enriched.find((x) => x.day === d);
      if (item && item.tMax !== null && item.tMin !== null) {
        bandSeg.push({ x: xOf(d), yMax: yOf(item.tMax), yMin: yOf(item.tMin) });
      } else {
        flushBand();
      }
    }
    flushBand();

    function drawSeries(points, color, width, animate = false, delayMs = 0) {
      let seg = [];
      const flush = () => {
        if (seg.length >= 2) {
          let len = 0;
          for (let i = 1; i < seg.length; i++) {
            len += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]);
          }
          const pl = svgEl('polyline', {
            points: seg.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
            fill: 'none', stroke: color, 'stroke-width': width,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            class: animate ? 'svg-draw' : null,
            style: animate ? `--len:${Math.ceil(len + 10)};--delay:${delayMs}ms` : null,
          });
          svg.appendChild(pl);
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
      drawSeries(nMaxPts, '#f29b9b', 1.35);
      drawSeries(nMeanPts, '#5cd18c', 1.35);
      drawSeries(nMinPts, '#74b7fa', 1.35);
    }

    // 2. Actual daily lines (animated draw-in!)
    const maxPts = [], meanPts = [], minPts = [];
    for (let d = 1; d <= daysTotal; d++) {
      const item = enriched.find((x) => x.day === d);
      maxPts.push(item && item.tMax !== null ? [xOf(d), yOf(item.tMax)] : null);
      meanPts.push(item && item.tMean !== null ? [xOf(d), yOf(item.tMean)] : null);
      minPts.push(item && item.tMin !== null ? [xOf(d), yOf(item.tMin)] : null);
    }
    drawSeries(minPts, '#1659c7', 2.4, true, 40);
    drawSeries(meanPts, '#0f7c44', 2.8, true, 120);
    drawSeries(maxPts, '#cf2428', 2.4, true, 0);

    // 3. Daily records (diamonds drawn above lines — moved onto curve with crisp white ring when broken)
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
            fill: '#e02424',
            stroke: rec.brokenMaxThisYear ? '#ffffff' : null,
            'stroke-width': rec.brokenMaxThisYear ? 1.5 : null,
            class: 'svg-pop',
            style: `--delay:${120 + d * 12}ms`,
          }));
        }
        if (rec.min !== null) {
          const y = yOf(rec.min);
          const r = rec.brokenMinThisYear ? 4.6 : 3.6;
          svg.appendChild(svgEl('polygon', {
            points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`,
            fill: '#1659c7',
            stroke: rec.brokenMinThisYear ? '#ffffff' : null,
            'stroke-width': rec.brokenMinThisYear ? 1.5 : null,
            class: 'svg-pop',
            style: `--delay:${120 + d * 12}ms`,
          }));
        }
      }
    }

    // 4. Precipitation strip
    if (showPrecip) {
      const pTop = tempBottom + 14;
      const pH = H_PRECIP - 16;
      const pBottom = pTop + pH;
      const maxP = Math.max(5, ...enriched.map((d) => d.precip || 0));
      const pCeil = Math.ceil(maxP / 5) * 5;

      svg.appendChild(svgEl('rect', { x: pad.left, y: pTop, width: plotW, height: pH, fill: '#ffffff', stroke: '#c7d6e8', 'stroke-width': 1, rx: 4 }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pTop + 11, 'text-anchor': 'end', fill: '#60738b', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10 }, `${pCeil} мм`));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: pBottom - 1, 'text-anchor': 'end', fill: '#60738b', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10 }, '0'));

      const barW = Math.max(7, Math.min(18, (plotW / daysTotal) * 0.56));
      enriched.forEach((d) => {
        if (!d.precip || d.precip <= 0) return;
        const bh = Math.max(4, (d.precip / pCeil) * (pH - 14));
        const x = xOf(d.day) - barW / 2;
        const y = pBottom - bh;
        svg.appendChild(svgEl('rect', {
          x, y, width: barW, height: bh, rx: 3,
          fill: d.snow ? '#0284c7' : '#2576e8',
          class: 'svg-bar',
          style: `--delay:${180 + d.day * 15}ms`,
        }));
        svg.appendChild(svgEl('text', {
          x: xOf(d.day), y: y - 3, 'text-anchor': 'middle',
          fill: '#1e40af', 'font-family': 'JetBrains Mono, monospace', 'font-size': 9.8, 'font-weight': 700,
        }, d.precip.toFixed(1).replace(/\.0$/, '')));
      });
    }

    // 5. Interactive vertical crosshair + glow dots
    const guideGroup = svgEl('g', { id: 'chartGuide', visibility: 'hidden' });
    const guideLine = svgEl('line', {
      x1: 0, y1: pad.top, x2: 0, y2: showPrecip ? (H - 22) : tempBottom,
      stroke: '#134a7d', 'stroke-width': 1.25, 'stroke-dasharray': '3,3',
    });
    const dotMax = svgEl('circle', { r: 5, fill: '#cf2428', stroke: '#fff', 'stroke-width': 2 });
    const dotMean = svgEl('circle', { r: 5, fill: '#0f7c44', stroke: '#fff', 'stroke-width': 2 });
    const dotMin = svgEl('circle', { r: 5, fill: '#1659c7', stroke: '#fff', 'stroke-width': 2 });
    guideGroup.appendChild(guideLine);
    guideGroup.appendChild(dotMax);
    guideGroup.appendChild(dotMean);
    guideGroup.appendChild(dotMin);
    svg.appendChild(guideGroup);

    function showDayTooltip(day, pointerX = null, pointerY = null) {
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
        html += `<div class="tt-row"><span class="tt-muted">Максимум</span><span class="tt-val tt-red">${fmtT(item.tMax, true)}° <small class="tt-muted">(${fmtT(ns.tMax[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Средняя</span><span class="tt-val tt-green">${fmtT(item.tMean, true)}° <small class="tt-muted">(${fmtT(ns.tMean[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Минимум</span><span class="tt-val tt-blue">${fmtT(item.tMin, true)}° <small class="tt-muted">(${fmtT(ns.tMin[md], true)}°)</small></span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Отклонение</span><span class="tt-val">${fmtAnom(item.anom)}°</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Осадки</span><span class="tt-val">${item.precip !== null ? item.precip.toFixed(1) + ' мм' : '—'}${item.snow ? ` · ❄ ${item.snow} см` : ''}</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Сводки</span><span class="tt-val">${item.obs} / 8 сроков</span></div>`;
      } else if (item) {
        html += `<div class="tt-muted">Нет синоптических сводок за этот день</div>`;
      } else {
        html += `<div class="tt-muted">Норма дня: ${fmtT(ns.tMin[md])}° / ${fmtT(ns.tMean[md], true)}° / ${fmtT(ns.tMax[md], true)}°</div>`;
      }
      if (rec && (rec.max !== null || rec.min !== null)) {
        html += `<div class="tt-sep"></div>`;
        const maxExtra = rec.brokenMaxThisYear && rec.prevMax !== null
          ? ` <small class="tt-muted">(было ${fmtT(rec.prevMax, true)}° · ${rec.prevMaxYear})</small>`
          : '';
        const minExtra = rec.brokenMinThisYear && rec.prevMin !== null
          ? ` <small class="tt-muted">(было ${fmtT(rec.prevMin)}° · ${rec.prevMinYear})</small>`
          : '';
        html += `<div class="tt-row"><span class="tt-muted">Рекорд макс</span><span class="tt-val tt-red">${fmtT(rec.max, true)}° (${rec.maxYear}${rec.brokenMaxThisYear ? ' ★' : ''})${maxExtra}</span></div>`;
        html += `<div class="tt-row"><span class="tt-muted">Рекорд мин</span><span class="tt-val tt-blue">${fmtT(rec.min)}° (${rec.minYear}${rec.brokenMinThisYear ? ' ★' : ''})${minExtra}</span></div>`;
      }
      tooltip.innerHTML = html;
      tooltip.hidden = false;

      const wrap = $('tempChartWrap');
      const rect = svg.getBoundingClientRect();
      const px = pointerX !== null ? pointerX : (x / W) * rect.width;
      const py = pointerY !== null ? pointerY : 24;
      const ttW = tooltip.offsetWidth || 235;
      const left = Math.max(8, Math.min(wrap.clientWidth - ttW - 8, px + (px > rect.width * 0.58 ? -ttW - 14 : 16)));
      const top = Math.max(8, Math.min(Math.max(8, rect.height - tooltip.offsetHeight - 8), py));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }

    guideGroup._showDay = (d) => showDayTooltip(d);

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
    const hideTip = () => {
      tooltip.hidden = true;
      guideGroup.setAttribute('visibility', 'hidden');
      document.querySelectorAll('#dailyTableBody tr.row-active').forEach((tr) => tr.classList.remove('row-active'));
    };
    hit.addEventListener('mousemove', onMove);
    hit.addEventListener('touchstart', onMove, { passive: true });
    hit.addEventListener('touchmove', onMove, { passive: true });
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
    $('annualNormLabel').textContent = normSet.label;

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
          <td colspan="2" class="muted">Летопись 1879–1997</td>
        </tr>
      </tbody>
    `;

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
          <th>Месячный мин</th>
          <th>Месячный макс</th>
          <th>Суточный макс (GHCN)</th>
        </tr>
      </thead>
      <tbody>
        ${pRows}
        <tr class="row-year">
          <td>Год</td>
          <td>${m.annualPrecip}</td>
          <td colspan="2" class="muted">Ряд 1881–1991</td>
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
    const W = 880, H = 310;
    const pad = { top: 20, right: 50, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const yMin = -15, yMax = 30;
    const pMax = 70;
    const xOf = (i) => pad.left + ((i + 0.5) / 12) * plotW;
    const yT = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
    const yP = (v) => pad.top + plotH - (v / pMax) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#f4f9ff', rx: 12 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#fff', stroke: '#c7d6e8', rx: 4 }));

    for (let v = yMin; v <= yMax; v += 5) {
      const y = yT(v);
      svg.appendChild(svgEl('line', {
        x1: pad.left, y1: y, x2: pad.left + plotW, y2: y,
        stroke: v === 0 ? '#7c94b0' : '#e6eef7', 'stroke-width': v === 0 ? 1.3 : 1,
        'stroke-dasharray': v === 0 ? '4,3' : null,
      }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: '#60738b', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, `${v}°`));
    }

    for (let p = 0; p <= pMax; p += 10) {
      const y = yP(p);
      svg.appendChild(svgEl('text', { x: pad.left + plotW + 8, y: y + 4, 'text-anchor': 'start', fill: '#2576e8', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.2 }, `${p} мм`));
    }

    const bw = (plotW / 12) * 0.44;
    m.precip.forEach((val, i) => {
      const x = xOf(i) - bw / 2;
      const y = yP(val);
      svg.appendChild(svgEl('rect', {
        x, y, width: bw, height: pad.top + plotH - y, rx: 4,
        fill: '#bfdbfe', stroke: '#60a5fa', 'stroke-width': 0.8,
        class: 'svg-bar', style: `--delay:${i * 30}ms`,
      }));
      svg.appendChild(svgEl('text', { x: xOf(i), y: H - 10, 'text-anchor': 'middle', fill: '#33465d', 'font-size': 12, 'font-weight': 600 }, MONTHS_SHORT[i]));
    });

    const mkLine = (arr, color, w, delay) => {
      const pts = arr.map((v, i) => [xOf(i), yT(v)]);
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      svg.appendChild(svgEl('polyline', {
        points: pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
        fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        class: 'svg-draw', style: `--len:${Math.ceil(len + 10)};--delay:${delay}ms`,
      }));
      pts.forEach((p, i) => {
        svg.appendChild(svgEl('circle', {
          cx: p[0], cy: p[1], r: 3.8, fill: color, stroke: '#fff', 'stroke-width': 1.4,
          class: 'svg-pop', style: `--delay:${250 + i * 25}ms`,
        }));
      });
    };
    mkLine(m.tMin, '#1659c7', 2.3, 60);
    mkLine(m.tMean, '#0f7c44', 2.8, 120);
    mkLine(m.tMax, '#cf2428', 2.3, 0);

    const hideAnn = () => { tooltip.hidden = true; };
    for (let i = 0; i < 12; i++) {
      const hit = svgEl('rect', {
        x: pad.left + (i / 12) * plotW, y: pad.top, width: plotW / 12, height: plotH,
        fill: 'transparent', style: 'cursor: pointer;',
      });
      hit.addEventListener('mousemove', (ev) => {
        const rect = svg.getBoundingClientRect();
        tooltip.innerHTML = `
          <div class="tt-date">${MONTHS_NOM[i]}</div>
          <div class="tt-row"><span class="tt-muted">Средн. макс</span><span class="tt-val tt-red">${fmtT(m.tMax[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средняя</span><span class="tt-val tt-green">${fmtT(m.tMean[i], true)}°</span></div>
          <div class="tt-row"><span class="tt-muted">Средн. мин</span><span class="tt-val tt-blue">${fmtT(m.tMin[i])}°</span></div>
          <div class="tt-row"><span class="tt-muted">Осадки (норма)</span><span class="tt-val">${m.precip[i]} мм</span></div>
        `;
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

  /* ===================== TAB 3: CHRONICLE (DYNAMIC YEARS) ===================== */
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
    for (const m of state.index.months) {
      if (m.month === state.chronMonth && m.tMean !== null && m.daysCount >= 15) {
        points.push({ year: m.year, val: m.tMean, modern: true, complete: m.complete });
      }
    }
    points.sort((a, b) => a.year - b.year);

    const maxYr = Math.max(2026, ...state.index.months.map((m) => m.year));
    const normT = getNormSet().monthly.tMean[mIdx];
    $('chronTitle').textContent = `Летопись: ${MONTHS_NOM[mIdx].toLowerCase()} (1879–${maxYr})`;
    $('chronLead').textContent = `Среднемесячная температура за ${points.length} лет наблюдений (1879–1997 + автоматический архив с 2026 г.). Норма (${state.normPeriod}): ${fmtT(normT, true)}°.`;
    $('chronChartTitle').textContent = `Температура ${MONTHS_GEN[mIdx]} по годам`;
    $('chronStats').textContent = `${points.length} лет`;

    const sortedWarm = [...points].sort((a, b) => b.val - a.val).slice(0, 12);
    const sortedCold = [...points].sort((a, b) => a.val - b.val).slice(0, 12);
    const mkRank = (rows) => `
      <thead><tr><th>#</th><th>Год</th><th>Средняя T</th><th>Откл.</th></tr></thead>
      <tbody>
        ${rows.map((r, i) => {
          const an = Number((r.val - normT).toFixed(1));
          return `<tr class="${r.modern ? 'row-modern' : ''}">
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

    const svg = $('chronChart');
    const tooltip = $('chronTooltip');
    svg.innerHTML = '';
    const W = 880, H = 300;
    const pad = { top: 20, right: 22, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    const vals = points.map((p) => p.val);
    const yMin = Math.floor((Math.min(...vals, normT) - 1.5) / 2) * 2;
    const yMax = Math.ceil((Math.max(...vals, normT) + 1.5) / 2) * 2;
    const minYr = 1879;

    const xOf = (yr) => pad.left + ((yr - minYr) / Math.max(1, maxYr - minYr)) * plotW;
    const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#f4f9ff', rx: 12 }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#fff', stroke: '#c7d6e8', rx: 4 }));

    const gx1 = xOf(1998), gx2 = xOf(2025);
    svg.appendChild(svgEl('rect', { x: gx1, y: pad.top, width: Math.max(2, gx2 - gx1), height: plotH, fill: '#f1f5f9' }));
    svg.appendChild(svgEl('text', {
      x: (gx1 + gx2) / 2, y: pad.top + 16, 'text-anchor': 'middle',
      fill: '#94a3b8', 'font-size': 10, 'font-weight': 600,
    }, '1998–2025 нет сводок'));

    const step = (yMax - yMin) > 12 ? 2 : 1;
    for (let v = yMin; v <= yMax; v += step) {
      const y = yOf(v);
      svg.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: '#edf2f7' }));
      svg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: '#60738b', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, `${v}°`));
    }

    for (let yr = 1880; yr <= maxYr; yr += 20) {
      svg.appendChild(svgEl('text', { x: xOf(yr), y: H - 10, 'text-anchor': 'middle', fill: '#4b5f77', 'font-family': 'JetBrains Mono, monospace', 'font-size': 10.8 }, String(yr)));
    }

    const yNorm = yOf(normT);
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: yNorm, x2: pad.left + plotW, y2: yNorm,
      stroke: '#0f7c44', 'stroke-width': 1.6, 'stroke-dasharray': '5,4',
    }));

    const barW = Math.max(2.8, (plotW / (maxYr - minYr)) * 0.72);
    const hideCh = () => { tooltip.hidden = true; };
    points.forEach((p, idx) => {
      const x = xOf(p.year) - barW / 2;
      const yv = yOf(p.val);
      const top = Math.min(yv, yNorm);
      const h = Math.max(2.5, Math.abs(yv - yNorm));
      const color = p.modern ? '#f59e0b' : (p.val >= normT ? '#dc2626' : '#2563eb');
      const rect = svgEl('rect', {
        x, y: top, width: p.modern ? Math.max(barW + 2.5, 6.5) : barW, height: h,
        fill: color, opacity: p.modern ? 1 : 0.8, rx: 1.5, style: `cursor: pointer; --delay:${Math.min(450, idx * 3)}ms`,
        class: 'svg-pop',
      });
      rect.addEventListener('mousemove', (ev) => {
        const sRect = svg.getBoundingClientRect();
        const an = Number((p.val - normT).toFixed(1));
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
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        positionGlider('mainTabs', 'tabGlider', '.tab.active');
        document.querySelectorAll('.tab-panel').forEach((sec) => {
          const match = sec.id === `tab-${target}`;
          sec.hidden = !match;
          sec.classList.toggle('active', match);
        });
        if (target === 'climate') renderClimateTab();
        if (target === 'chronicle') renderChronicleTab();
      });
    });

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.norm === state.normPeriod);
      btn.addEventListener('click', () => {
        state.normPeriod = btn.dataset.norm;
        localStorage.setItem('karakol-norm', state.normPeriod);
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        positionGlider('normSeg', 'segGlider', '.seg-btn.active');
        if (state.lastDoc) renderMonitor(state.lastDoc);
        if (!$('tab-climate').hidden) renderClimateTab();
        if (!$('tab-chronicle').hidden) renderChronicleTab();
      });
    });

    window.addEventListener('resize', updateAllGliders);

    $('monthForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const key = `${$('selectYear').value}-${pad2($('selectMonth').value)}`;
      if (state.index.months.some((m) => m.key === key)) {
        selectMonthKey(key);
      } else {
        alert(`Данных станции 36948 за ${MONTHS_NOM[Number($('selectMonth').value) - 1]} ${$('selectYear').value} г. в архиве пока нет.`);
      }
    });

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

    $('refreshBtn').addEventListener('click', async () => {
      const btn = $('refreshBtn');
      const label = btn.querySelector('span');
      btn.disabled = true;
      btn.classList.add('spinning');
      label.textContent = 'Обновляю…';
      try {
        const resp = await fetch('/api/refresh', { method: 'POST' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.monthCache = {};
        state.index = await fetchJson('./data/index.json');
        renderTopBar();
        await selectMonthKey(state.currentKey, false);
        btn.classList.remove('spinning');
        label.textContent = 'Готово ✓';
        setTimeout(() => { label.textContent = 'Обновить'; btn.disabled = false; }, 1600);
      } catch (err) {
        btn.classList.remove('spinning');
        label.textContent = 'Ошибка';
        setTimeout(() => { label.textContent = 'Обновить'; btn.disabled = false; }, 2000);
      }
    });
  }

  async function init() {
    setupEvents();
    requestAnimationFrame(updateAllGliders);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(updateAllGliders);
    }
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
