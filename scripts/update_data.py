#!/usr/bin/env python3
"""
Multi-station auto-updater for Issyk-Kul & Chuy Climate Monitor (13 WMO stations).
Zero external dependencies — pure Python 3 standard library.

For each station, fetches raw 3-hourly synoptic observations from pogodaiklimat.ru,
computes exact UTC+6 meteorological days, saves:
  - data/stations/<id>/months/YYYY-MM.json   (daily monitor)
  - data/stations/<id>/archive/YYYY-MM.json  (compact 3-hourly synoptic archive)
  - data/stations/<id>/index.json            (station index + 2026+ modernDailyRecords)
and writes the master catalog:
  - data/stations.json

Usage:
  python3 scripts/update_data.py                # Update current month (+ prev on days 1-3) for all 13 stations
  python3 scripts/update_data.py --all          # Backfill 2026-09 .. current month for all 13 stations
  python3 scripts/update_data.py --station 36948 --month 2026-11
"""
import argparse
import calendar
import json
import math
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP


def round_half_up_1(val):
    if val is None:
        return None
    return float(Decimal(str(round(val, 6))).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))

UTC_OFFSET = timezone(timedelta(hours=6))  # Asia/Bishkek (UTC+6)
START_YEAR = 2026
START_MONTH = 9

STATIONS = [
    # Иссык-Куль (KG, UTC+6)
    {'id': '36948', 'name': 'Каракол', 'group': 'Иссык-Куль', 'lat': 42.50, 'lon': 78.40, 'elevation': 1718, 'utcOffset': 6},
    {'id': '36934', 'name': 'Чолпон-Ата', 'group': 'Иссык-Куль', 'lat': 42.64, 'lon': 77.07, 'elevation': 1613, 'utcOffset': 6},
    {'id': '36927', 'name': 'Балыкчы', 'group': 'Иссык-Куль', 'lat': 42.46, 'lon': 76.18, 'elevation': 1660, 'utcOffset': 6},
    {'id': '36944', 'name': 'Кызыл-Суу', 'group': 'Иссык-Куль', 'lat': 42.35, 'lon': 78.02, 'elevation': 1767, 'utcOffset': 6},
    {'id': '38356', 'name': 'Тамчы', 'group': 'Иссык-Куль', 'lat': 42.58, 'lon': 76.70, 'elevation': 1654, 'utcOffset': 6},
    {'id': '36954', 'name': 'Чон-Ашуу', 'group': 'Иссык-Куль', 'lat': 42.42, 'lon': 78.95, 'elevation': 2800, 'utcOffset': 6},
    {'id': '36982', 'name': 'Тянь-Шань', 'group': 'Иссык-Куль', 'lat': 41.88, 'lon': 78.23, 'elevation': 3635, 'utcOffset': 6},
    # Бишкек и Чуй (KG, UTC+6)
    {'id': '38353', 'name': 'Бишкек', 'group': 'Бишкек и Чуй', 'lat': 42.85, 'lon': 74.53, 'elevation': 756, 'utcOffset': 6},
    {'id': '36911', 'name': 'Токмок', 'group': 'Бишкек и Чуй', 'lat': 42.83, 'lon': 75.28, 'elevation': 817, 'utcOffset': 6},
    {'id': '38355', 'name': 'Байтик', 'group': 'Бишкек и Чуй', 'lat': 42.67, 'lon': 74.57, 'elevation': 1579, 'utcOffset': 6},
    {'id': '38224', 'name': 'Кара-Балта', 'group': 'Бишкек и Чуй', 'lat': 42.82, 'lon': 73.85, 'elevation': 780, 'utcOffset': 6},
    {'id': '38228', 'name': 'Жаны-Жер', 'group': 'Бишкек и Чуй', 'lat': 43.13, 'lon': 74.40, 'elevation': 602, 'utcOffset': 6},
    {'id': '36914', 'name': 'Иссык-Ата', 'group': 'Бишкек и Чуй', 'lat': 42.60, 'lon': 74.90, 'elevation': 1775, 'utcOffset': 6},
    {'id': '38486', 'name': 'Ала-Арча', 'group': 'Бишкек и Чуй', 'lat': 42.57, 'lon': 74.48, 'elevation': 2145, 'utcOffset': 6},
    {'id': '38358', 'name': 'Суусамыр', 'group': 'Бишкек и Чуй', 'lat': 42.18, 'lon': 73.95, 'elevation': 2092, 'utcOffset': 6},
    {'id': '38359', 'name': 'Тоо-Ашуу', 'group': 'Бишкек и Чуй', 'lat': 42.36, 'lon': 73.81, 'elevation': 3225, 'utcOffset': 6},
    # Талас (KG, UTC+6)
    {'id': '38345', 'name': 'Талас', 'group': 'Талас', 'lat': 42.52, 'lon': 72.22, 'elevation': 1217, 'utcOffset': 6},
    {'id': '38342', 'name': 'Кызыл-Адыр', 'group': 'Талас', 'lat': 42.62, 'lon': 71.60, 'elevation': 922, 'utcOffset': 6},
    # Жамбыл (юг, KZ, UTC+5)
    {'id': '38341', 'name': 'Тараз', 'group': 'Жамбыл (юг)', 'lat': 42.87, 'lon': 71.30, 'elevation': 651, 'utcOffset': 5},
    {'id': '38229', 'name': 'Кордай', 'group': 'Жамбыл (юг)', 'lat': 43.32, 'lon': 74.93, 'elevation': 1140, 'utcOffset': 5},
    {'id': '38344', 'name': 'Мерке', 'group': 'Жамбыл (юг)', 'lat': 42.88, 'lon': 73.17, 'elevation': 690, 'utcOffset': 5},
    {'id': '38343', 'name': 'Кулан', 'group': 'Жамбыл (юг)', 'lat': 42.92, 'lon': 72.73, 'elevation': 700, 'utcOffset': 5},
    {'id': '38218', 'name': 'Акыртобе', 'group': 'Жамбыл (юг)', 'lat': 42.99, 'lon': 72.10, 'elevation': 625, 'utcOffset': 5},
    {'id': '38222', 'name': 'Толе Би (Шу)', 'group': 'Жамбыл (юг)', 'lat': 43.70, 'lon': 73.75, 'elevation': 455, 'utcOffset': 5},
    # Алматы и область (KZ, UTC+5)
    {'id': '36870', 'name': 'Алматы', 'group': 'Алматы и область', 'lat': 43.24, 'lon': 76.93, 'elevation': 847, 'utcOffset': 5},
    {'id': '36875', 'name': 'Каменское плато', 'group': 'Алматы и область', 'lat': 43.18, 'lon': 76.97, 'elevation': 1316, 'utcOffset': 5},
    {'id': '36869', 'name': 'Медеу', 'group': 'Алматы и область', 'lat': 43.17, 'lon': 77.04, 'elevation': 1472, 'utcOffset': 5},
    {'id': '36873', 'name': 'Шымбулак', 'group': 'Алматы и область', 'lat': 43.13, 'lon': 77.08, 'elevation': 2193, 'utcOffset': 5},
    {'id': '36879', 'name': 'БАО', 'group': 'Алматы и область', 'lat': 43.06, 'lon': 76.98, 'elevation': 2501, 'utcOffset': 5},
    {'id': '36889', 'name': 'Мынжылкы', 'group': 'Алматы и область', 'lat': 43.02, 'lon': 77.04, 'elevation': 3017, 'utcOffset': 5},
    {'id': '36885', 'name': 'Есик', 'group': 'Алматы и область', 'lat': 43.37, 'lon': 77.43, 'elevation': 944, 'utcOffset': 5},
    {'id': '36838', 'name': 'Конаев', 'group': 'Алматы и область', 'lat': 43.85, 'lon': 77.02, 'elevation': 553, 'utcOffset': 5},
    {'id': '36877', 'name': 'Узынагаш', 'group': 'Алматы и область', 'lat': 43.37, 'lon': 76.32, 'elevation': 813, 'utcOffset': 5},
    {'id': '36874', 'name': 'Мынбаево', 'group': 'Алматы и область', 'lat': 43.50, 'lon': 76.27, 'elevation': 642, 'utcOffset': 5},
    {'id': '36894', 'name': 'Шелек', 'group': 'Алматы и область', 'lat': 43.60, 'lon': 78.27, 'elevation': 606, 'utcOffset': 5},
    {'id': '36899', 'name': 'Жаланаш', 'group': 'Алматы и область', 'lat': 43.05, 'lon': 78.65, 'elevation': 1698, 'utcOffset': 5},
    {'id': '36907', 'name': 'Кеген', 'group': 'Алматы и область', 'lat': 43.02, 'lon': 79.22, 'elevation': 1844, 'utcOffset': 5},
    {'id': '36953', 'name': 'Нарынкол', 'group': 'Алматы и область', 'lat': 42.73, 'lon': 80.19, 'elevation': 1806, 'utcOffset': 5},
    {'id': '36905', 'name': 'Кыргызсай', 'group': 'Алматы и область', 'lat': 43.33, 'lon': 79.47, 'elevation': 1272, 'utcOffset': 5},
    {'id': '36821', 'name': 'Баканас', 'group': 'Алматы и область', 'lat': 44.81, 'lon': 76.25, 'elevation': 396, 'utcOffset': 5},
    {'id': '36819', 'name': 'Айдарлы', 'group': 'Алматы и область', 'lat': 44.19, 'lon': 75.83, 'elevation': 498, 'utcOffset': 5},
]
STATION_MAP = {s['id']: s for s in STATIONS}


def station_tz(sid):
    off = STATION_MAP.get(sid, {}).get('utcOffset', 6)
    return timezone(timedelta(hours=off))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
STATIONS_DIR = os.path.join(DATA_DIR, 'stations')
AWS_DIR = os.path.join(DATA_DIR, 'aws')

# Known coordinates for the 4 meteo.kg CSDN stations that return 0,0 in API
AWS_COORD_FIX = {
    23: (39.893, 70.640),  # Коргон (Баткенская обл.)
    25: (40.257, 72.128),  # Кызыл-Кия
    22: (39.969, 69.927),  # Маргун (Лейлекский р-н)
    33: (40.916, 73.760),  # Салам-Алик (Узгенский р-н)
}

WIND_RU_SHORT = {
    'Северный': 'С', 'Северо-восточный': 'СВ', 'Восточный': 'В', 'Юго-восточный': 'ЮВ',
    'Южный': 'Ю', 'Юго-западный': 'ЮЗ', 'Западный': 'З', 'Северо-западный': 'СЗ',
}

DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def deg_to_compass(deg):
    if deg is None:
        return ''
    try:
        d = float(deg) % 360.0
    except (TypeError, ValueError):
        return ''
    dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ']
    return dirs[int((d + 22.5) // 45) % 8]


def calc_dewpoint(t, rh):
    if t is None or rh is None or rh <= 0 or rh > 100:
        return None
    a, b = 17.625, 243.04
    gamma = math.log(rh / 100.0) + (a * t) / (b + t)
    return round((b * gamma) / (a - gamma), 1)


def classify_aws_region(raw_id, lat, lon):
    if raw_id in (18, 2):
        return ('Чуй и Бишкек', 'Чуйская область · АМС meteo.kg')
    if raw_id in (102, 43, 47, 104, 35, 46):
        return ('Иссык-Куль', 'Иссык-Кульская область · АМС meteo.kg')
    if raw_id in (68,):
        return ('Талас', 'Таласская область · АМС meteo.kg')
    if raw_id in (109, 106, 111, 132, 26, 28, 45):
        return ('Нарын', 'Нарынская область · АМС meteo.kg')
    if raw_id in (142, 130, 19):
        return ('Джалал-Абад', 'Джалал-Абадская область · АМС meteo.kg')
    if raw_id in (20, 8, 29, 30, 31, 33):
        return ('Ош', 'Ошская область · АМС meteo.kg')
    if raw_id in (12, 138, 9, 24, 23, 25, 22, 32, 21):
        return ('Баткен', 'Баткенская область · АМС meteo.kg')
    if lat >= 42.0 and lon >= 76.0:
        return ('Иссык-Куль', 'Иссык-Кульская область · АМС meteo.kg')
    if lat >= 42.3 and lon >= 73.2:
        return ('Чуй и Бишкек', 'Чуйская область · АМС meteo.kg')
    if lat >= 42.0:
        return ('Талас', 'Таласская область · АМС meteo.kg')
    if lon >= 74.2:
        return ('Нарын', 'Нарынская область · АМС meteo.kg')
    if lat >= 41.0:
        return ('Джалал-Абад', 'Джалал-Абадская область · АМС meteo.kg')
    if lon >= 72.0:
        return ('Ош', 'Ошская область · АМС meteo.kg')
    return ('Баткен', 'Баткенская область · АМС meteo.kg')


def rebuild_aws_station_files(st_info, all_hist_docs, now_utc):
    """Build standard monitor months/, archive/, index.json, and live self-accumulating climate.json for one AWS station."""
    sid = st_info['id']        # e.g. 'aws-106'
    raw_key = str(st_info['rawId'])
    now_local = now_utc.astimezone(UTC_OFFSET)

    # Gather all archived rows for this AWS station across all months/years
    by_ym = {}
    for ym, hdoc in sorted(all_hist_docs.items()):
        s_entry = (hdoc.get('stations') or {}).get(raw_key)
        if not s_entry or not s_entry.get('rows'):
            continue
        by_ym[ym] = s_entry['rows']

    if not by_ym:
        return 0

    sdir = os.path.join(STATIONS_DIR, sid)
    mdir = os.path.join(sdir, 'months')
    adir = os.path.join(sdir, 'archive')
    os.makedirs(mdir, exist_ok=True)
    os.makedirs(adir, exist_ok=True)

    # Accumulators for self-updating dynamic climate
    hist_temp = {}     # year -> [12 floats or None]
    hist_precip = {}   # year -> [12 floats or None]
    m_daily_mins = {m: [] for m in range(1, 13)}
    m_daily_maxs = {m: [] for m in range(1, 13)}
    m_abs_min = {m: (None, '') for m in range(1, 13)}
    m_abs_max = {m: (None, '') for m in range(1, 13)}
    md_acc = {}        # 'MM-DD' -> {'mins': [], 'means': [], 'maxs': [], 'recMin': (v,y), 'recMax': (v,y)}
    total_obs_days = 0
    first_ym = None
    last_ym = None

    for ym, raw_rows in sorted(by_ym.items()):
        try:
            yr, mo = [int(x) for x in ym.split('-')]
        except ValueError:
            continue
        if first_ym is None:
            first_ym = ym
        last_ym = ym
        last_day = calendar.monthrange(yr, mo)[1]
        is_current_month = (yr == now_local.year and mo == now_local.month)
        max_day = min(last_day, now_local.day) if is_current_month else last_day

        # Normalize rows: [dt_local_str, T, rh, wspd, wdeg_or_dir, precip, (optional vis)]
        parsed_rows = []
        by_day = {}
        for r in raw_rows:
            if not r or len(r) < 2:
                continue
            dt_s = r[0]
            try:
                dt_loc = datetime.strptime(dt_s[:16], '%Y-%m-%d %H:%M').replace(tzinfo=UTC_OFFSET)
            except ValueError:
                continue
            dt_utc = dt_loc.astimezone(timezone.utc)
            t_val = r[1]
            rh = r[2] if len(r) > 2 else None
            wspd = r[3] if len(r) > 3 else None
            wraw = r[4] if len(r) > 4 else None
            wdir = wraw if isinstance(wraw, str) else deg_to_compass(wraw)
            precip = r[5] if len(r) > 5 else None
            vis = r[6] if len(r) > 6 else ''
            td = calc_dewpoint(t_val, rh)
            item = {
                'dt_loc': dt_loc, 'dt_utc': dt_utc, 'T': t_val, 'Td': td, 'rh': rh,
                'wspd': wspd, 'wdir': wdir, 'precip': precip, 'vis': str(vis) if vis not in (None, '') else '',
            }
            parsed_rows.append(item)
            if dt_loc.year == yr and dt_loc.month == mo:
                by_day.setdefault(dt_loc.day, []).append(item)

        parsed_rows.sort(key=lambda x: x['dt_loc'])

        days = []
        valid_avgs, valid_mins, valid_maxs = [], [], []
        total_precip = 0.0
        for day in range(1, max_day + 1):
            sub = by_day.get(day, [])
            ts = [o['T'] for o in sub if o['T'] is not None]
            ps = [o['precip'] for o in sub if o['precip'] is not None and o['precip'] >= 0]
            is_partial = is_current_month and day == now_local.day

            if not ts:
                days.append({'day': day, 'tMin': None, 'tMean': None, 'tMax': None, 'precip': None, 'snow': None, 'obs': 0, 'partial': is_partial})
                continue

            t_min = round(min(ts), 1)
            t_mean = round(sum(ts) / len(ts), 1)
            t_max = round(max(ts), 1)
            r_sum = round(sum(ps), 1) if ps else 0.0
            days.append({'day': day, 'tMin': t_min, 'tMean': t_mean, 'tMax': t_max, 'precip': r_sum, 'snow': None, 'obs': len(ts), 'partial': is_partial})

            valid_avgs.append(t_mean)
            valid_mins.append((t_min, day))
            valid_maxs.append((t_max, day))
            total_precip += r_sum
            total_obs_days += 1

            # Feed self-accumulating climate
            m_daily_mins[mo].append(t_min)
            m_daily_maxs[mo].append(t_max)
            dt_iso = f'{yr}-{mo:02d}-{day:02d}'
            if m_abs_min[mo][0] is None or t_min < m_abs_min[mo][0]:
                m_abs_min[mo] = (t_min, dt_iso)
            if m_abs_max[mo][0] is None or t_max > m_abs_max[mo][0]:
                m_abs_max[mo] = (t_max, dt_iso)

            md = f'{mo:02d}-{day:02d}'
            acc = md_acc.setdefault(md, {'mins': [], 'means': [], 'maxs': [], 'recMin': (None, None), 'recMax': (None, None)})
            acc['mins'].append(t_min)
            acc['means'].append(t_mean)
            acc['maxs'].append(t_max)
            if acc['recMin'][0] is None or t_min < acc['recMin'][0]:
                acc['recMin'] = (t_min, yr)
            if acc['recMax'][0] is None or t_max > acc['recMax'][0]:
                acc['recMax'] = (t_max, yr)

        month_tmean = round(sum(valid_avgs) / len(valid_avgs), 1) if valid_avgs else None
        month_precip = round(total_precip, 1)
        if month_tmean is not None:
            hist_temp.setdefault(yr, [None] * 12)[mo - 1] = month_tmean
            hist_precip.setdefault(yr, [None] * 12)[mo - 1] = month_precip

        latest_obs = None
        if parsed_rows:
            lo = parsed_rows[-1]
            latest_obs = {
                'utc': lo['dt_utc'].strftime('%Y-%m-%d %H:%M UTC'),
                'local': lo['dt_loc'].strftime('%d.%m.%Y %H:%M'),
                'T': lo['T'], 'wdir': lo['wdir'], 'wspd': lo['wspd'],
                'cloud': '', 'phen': '', 'Po': None, 'S': None,
            }

        daily_doc = {
            'station': sid, 'year': yr, 'month': mo,
            'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
            'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
            'summary': {
                'daysCount': len(valid_avgs), 'daysExpected': max_day, 'daysInMonth': last_day,
                'tMean': month_tmean, 'precip': month_precip,
                'absMin': {'value': min(valid_mins)[0], 'day': min(valid_mins)[1]} if valid_mins else None,
                'absMax': {'value': max(valid_maxs)[0], 'day': max(valid_maxs)[1]} if valid_maxs else None,
                'complete': not is_current_month,
            },
            'latestObs': latest_obs,
            'days': days,
        }
        arch_doc = {
            'station': sid, 'year': yr, 'month': mo,
            'cols': ['utc', 'wdir', 'wspd', 'vis', 'phen', 'cloud', 'T', 'Td', 'rh', 'Po', 'Tmin', 'Tmax', 'R', 'S'],
            'rows': [
                [
                    o['dt_utc'].strftime('%Y-%m-%dT%H:%MZ'),
                    o['wdir'], o['wspd'], o['vis'], '', '',
                    o['T'], o['Td'], o['rh'], None, None, None, o['precip'], None,
                ]
                for o in parsed_rows
            ],
        }
        with open(os.path.join(mdir, f'{yr}-{mo:02d}.json'), 'w', encoding='utf-8') as f:
            json.dump(daily_doc, f, ensure_ascii=False, separators=(',', ':'))
        with open(os.path.join(adir, f'{yr}-{mo:02d}.json'), 'w', encoding='utf-8') as f:
            json.dump(arch_doc, f, ensure_ascii=False, separators=(',', ':'))

    # Rebuild standard station index.json
    rebuild_station_index(sid, now_utc)

    # Build dynamic self-accumulating climate.json
    tmean_12, tmin_12, tmax_12, precip_12 = [], [], [], []
    monthly_records = []
    for m in range(1, 13):
        ts_m = [(hist_temp[y][m - 1], y) for y in sorted(hist_temp) if hist_temp[y][m - 1] is not None]
        ps_m = [(hist_precip[y][m - 1], y) for y in sorted(hist_precip) if hist_precip[y][m - 1] is not None]
        tm_val = round(sum(v for v, _ in ts_m) / len(ts_m), 1) if ts_m else None
        tn_val = round(sum(m_daily_mins[m]) / len(m_daily_mins[m]), 1) if m_daily_mins[m] else None
        tx_val = round(sum(m_daily_maxs[m]) / len(m_daily_maxs[m]), 1) if m_daily_maxs[m] else None
        pr_val = round(sum(v for v, _ in ps_m) / len(ps_m), 1) if ps_m else None

        tmean_12.append(tm_val)
        tmin_12.append(tn_val)
        tmax_12.append(tx_val)
        precip_12.append(pr_val)

        cold_t = min(ts_m) if ts_m else (None, None)
        warm_t = max(ts_m) if ts_m else (None, None)
        dry_p = min(ps_m) if ps_m else (None, None)
        wet_p = max(ps_m) if ps_m else (None, None)
        monthly_records.append({
            'month': m,
            'coldestMonth': {'value': cold_t[0], 'year': cold_t[1]},
            'warmestMonth': {'value': warm_t[0], 'year': warm_t[1]},
            'driestMonth': {'value': dry_p[0], 'year': dry_p[1]},
            'wettestMonth': {'value': wet_p[0], 'year': wet_p[1]},
            'absMin': {'value': m_abs_min[m][0], 'date': m_abs_min[m][1]},
            'absMax': {'value': m_abs_max[m][0], 'date': m_abs_max[m][1]},
            'dailyMaxPrecip': {'value': None, 'date': ''},
        })

    # Daily empirical reference: observed MM-DD average if present, else observed month mean, else None
    daily_min, daily_mean, daily_max, daily_records = {}, {}, {}, {}
    for m in range(1, 13):
        days_cnt = 29 if m == 2 else DAYS_IN_MONTH[m - 1]
        for d in range(1, days_cnt + 1):
            md = f'{m:02d}-{d:02d}'
            acc = md_acc.get(md)
            if acc and acc['means']:
                daily_min[md] = round(sum(acc['mins']) / len(acc['mins']), 1)
                daily_mean[md] = round(sum(acc['means']) / len(acc['means']), 1)
                daily_max[md] = round(sum(acc['maxs']) / len(acc['maxs']), 1)
                daily_records[md] = {
                    'min': acc['recMin'][0], 'minYear': acc['recMin'][1],
                    'max': acc['recMax'][0], 'maxYear': acc['recMax'][1],
                    'n': len(acc['means']),
                }
            elif tmean_12[m - 1] is not None:
                daily_min[md] = tmin_12[m - 1]
                daily_mean[md] = tmean_12[m - 1]
                daily_max[md] = tmax_12[m - 1]

    obs_t_months = [v for v in tmean_12 if v is not None]
    obs_p_months = [v for v in precip_12 if v is not None]
    annual_t = round(sum(obs_t_months) / len(obs_t_months), 1) if obs_t_months else None
    annual_p = round(sum(obs_p_months), 1) if obs_p_months else None

    yrs_list = sorted(hist_temp.keys())
    span_str = f'{yrs_list[0]}–{yrs_list[-1]}' if len(yrs_list) > 1 else (str(yrs_list[0]) if yrs_list else '2026')
    first_disp = f'{first_ym[5:7]}.{first_ym[:4]}' if first_ym else '12.2026'
    dyn_label = f'Накопленный климат АМС (с {first_disp} · {total_obs_days} сут.)'

    norm_obj = {
        'label': dyn_label,
        'monthly': {
            'tMin': tmin_12, 'tMean': tmean_12, 'tMax': tmax_12, 'precip': precip_12,
            'annualTMean': annual_t, 'annualPrecip': annual_p,
        },
        'daily': {'tMin': daily_min, 'tMean': daily_mean, 'tMax': daily_max},
    }

    climate_doc = {
        'station': {
            'id': sid,
            'rawId': st_info['rawId'],
            'name': st_info['name'],
            'fullName': st_info['fullName'],
            'gen': st_info['name'],
            'prep': st_info['name'],
            'group': st_info['group'],
            'region': st_info['region'],
            'lat': st_info['lat'],
            'lon': st_info['lon'],
            'elevation': None,
            'utcOffset': 6,
            'founded': None,
            'isAws': True,
        },
        'isAws': True,
        'isDynamicClimate': True,
        'accumulatedDays': total_obs_days,
        'accumulatedMonths': len(obs_t_months),
        'accumulatedYears': len(yrs_list),
        'startedYm': first_ym,
        'hasWmo9120': False,
        'hasGsodRecords': False,
        'gsodSpan': None,
        'historySpanT': span_str,
        'historySpanP': span_str,
        'normals': {
            '1961-1990': norm_obj,
            '1991-2020': norm_obj,
        },
        'dailyRecords': daily_records,
        'monthlyRecords': monthly_records,
        'history': {
            'temp': {str(y): hist_temp[y] for y in yrs_list},
            'precip': {str(y): hist_precip[y] for y in sorted(hist_precip.keys())},
        },
    }
    with open(os.path.join(sdir, 'climate.json'), 'w', encoding='utf-8') as f:
        json.dump(climate_doc, f, ensure_ascii=False, separators=(',', ':'))
    return total_obs_days


def clean_aws_name(raw):
    s = (raw or '').strip()
    s = re.sub(r'\s*\((CAE|NESA|Microstep)\)\s*', '', s, flags=re.I)
    s = re.sub(r'^(АП\(Е\)\+МП|АП\(Е\)|АМС\s+ГП|АМС|СЛС)\s+', '', s, flags=re.I)
    s = re.sub(r'^р\.\s*[^-]+-\s*(с\.|уроч\.)\s*', '', s, flags=re.I)
    s = re.sub(r'\s{2,}', ' ', s).strip()
    return s or raw


def update_aws_meteo_kg(now_utc):
    """Fetch live Kyrgyzhydromet CSDN AWS network (meteo.kg) & accumulate monthly archive."""
    url = 'https://www.meteo.kg/ru/csdn/current-weather-map'
    req = urllib.request.Request(url, headers={
        'User-Agent': HEADERS['User-Agent'],
        'Accept': 'application/json',
    })
    raw_json = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw_json = json.loads(resp.read().decode('utf-8', errors='replace'))
            break
        except Exception as e:
            if attempt == 2:
                print(f'  [warn] meteo.kg AWS fetch failed: {e}', file=sys.stderr)
                return None
            time.sleep(1.5 * (attempt + 1))

    data_map = (raw_json or {}).get('data') or {}
    if not isinstance(data_map, dict):
        return None

    now_local = now_utc.astimezone(UTC_OFFSET)
    cutoff = now_local - timedelta(days=7)

    hist_dir = os.path.join(AWS_DIR, 'history')
    os.makedirs(hist_dir, exist_ok=True)
    ym_key = now_local.strftime('%Y-%m')
    hist_path = os.path.join(hist_dir, f'{ym_key}.json')
    if os.path.exists(hist_path):
        try:
            hist_doc = json.load(open(hist_path, encoding='utf-8'))
        except Exception:
            hist_doc = {'month': ym_key, 'stations': {}}
    else:
        hist_doc = {'month': ym_key, 'stations': {}}

    stations_out = []
    for _, item in data_map.items():
        if not isinstance(item, dict):
            continue
        st_id = item.get('stationId')
        if st_id is None:
            continue
        t_val = parse_float(str(item.get('temperature'))) if item.get('temperature') is not None else None
        if t_val is None or t_val < -60 or t_val > 55:
            continue
        t_val = round(t_val, 1)

        lat = float(item.get('lat') or 0)
        lon = float(item.get('long') or 0)
        if (lat < 38 or lon < 68) and st_id in AWS_COORD_FIX:
            lat, lon = AWS_COORD_FIX[st_id]
        if lat < 38 or lon < 68:
            continue

        dt_raw = ((item.get('date') or {}).get('date') or '')[:16]
        if len(dt_raw) < 16:
            continue
        try:
            dt_obs = datetime.strptime(dt_raw, '%Y-%m-%d %H:%M').replace(tzinfo=UTC_OFFSET)
        except ValueError:
            continue
        if dt_obs < cutoff:
            continue

        rh = parse_float(str(item.get('humidity'))) if item.get('humidity') is not None else None
        if rh is not None and (rh <= 0 or rh > 100):
            rh = None
        wspd = parse_float(str(item.get('windSpeed'))) if item.get('windSpeed') is not None else None
        if wspd is not None:
            wspd = round(wspd, 1)
        wdir_ru = item.get('windDirectionNameRu') or item.get('windDirection') or ''
        wdir = WIND_RU_SHORT.get(wdir_ru, wdir_ru[:3] if wdir_ru else '')
        wdeg = item.get('windDirectionDegree')
        precip = parse_float(str(item.get('precipitation'))) if item.get('precipitation') is not None else None
        vis = parse_float(str(item.get('visibility'))) if item.get('visibility') is not None else None

        full_name = (item.get('stationName') or f'АМС {st_id}').strip()
        short_name = clean_aws_name(full_name)
        dt_disp = dt_obs.strftime('%d.%m.%Y %H:%M')

        # Accumulate into monthly archive (deduplicated by timestamp)
        sid_key = str(st_id)
        s_hist = hist_doc['stations'].setdefault(sid_key, {'name': full_name, 'short': short_name, 'lat': round(lat, 4), 'lon': round(lon, 4), 'rows': []})
        s_hist['name'] = full_name
        s_hist['short'] = short_name
        rows = s_hist['rows']
        if not rows or rows[-1][0] != dt_raw:
            if not any(r[0] == dt_raw for r in rows[-12:]):
                rows.append([dt_raw, t_val, round(rh) if rh is not None else None, wspd, wdir or deg_to_compass(wdeg), precip, vis])
                rows.sort(key=lambda r: r[0])

        today_prefix = now_local.strftime('%Y-%m-%d')
        today_ts = [r[1] for r in rows if r[0].startswith(today_prefix) and r[1] is not None]
        grp, reg_label = classify_aws_region(st_id, lat, lon)

        stations_out.append({
            'id': f'aws-{st_id}',
            'rawId': st_id,
            'name': short_name,
            'fullName': full_name,
            'group': grp,
            'region': reg_label,
            'lat': round(lat, 4),
            'lon': round(lon, 4),
            'local': dt_disp,
            'iso': dt_raw,
            'T': t_val,
            'rh': round(rh) if rh is not None else None,
            'wspd': wspd,
            'wdir': wdir,
            'wdeg': wdeg,
            'precip': precip,
            'vis': vis,
            'archiveCount': len(rows),
            'todayMin': min(today_ts) if today_ts else t_val,
            'todayMax': max(today_ts) if today_ts else t_val,
        })

    stations_out.sort(key=lambda x: x['name'])
    os.makedirs(AWS_DIR, exist_ok=True)
    with open(hist_path, 'w', encoding='utf-8') as f:
        json.dump(hist_doc, f, ensure_ascii=False, separators=(',', ':'))

    # Load all accumulated AWS history files across months/years and rebuild full station monitor + live climate
    all_hist_docs = {}
    for fn in sorted(os.listdir(hist_dir)):
        if fn.endswith('.json'):
            try:
                all_hist_docs[fn[:-5]] = json.load(open(os.path.join(hist_dir, fn), encoding='utf-8'))
            except Exception:
                pass
    for st_info in stations_out:
        st_info['daysCount'] = rebuild_aws_station_files(st_info, all_hist_docs, now_utc)

    cur_doc = {
        'source': 'meteo.kg (ЦСДН Кыргызгидромет)',
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'count': len(stations_out),
        'stations': stations_out,
    }
    with open(os.path.join(AWS_DIR, 'current.json'), 'w', encoding='utf-8') as f:
        json.dump(cur_doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f'AWS meteo.kg updated: {len(stations_out)} active stations (archive {ym_key}, monitor & live climate rebuilt).')
    return cur_doc

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (compatible; KGClimateMonitor/2.0; +https://github.com/)',
    'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ru-RU,ru;q=0.9',
}


def fetch_html(url, timeout=22, retries=3):
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode('utf-8', errors='replace')
        except Exception as e:
            last_err = e
            if attempt + 1 < retries:
                time.sleep(1.5 * (attempt + 1))
    raise last_err


def parse_float(s):
    s = s.strip().replace('+', '').replace(',', '.')
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_weather_html(html, default_year):
    tables = re.findall(r'<table[^>]*>(.*?)</table>', html, re.S)
    if len(tables) < 2:
        return []
    t0_rows = re.findall(r'<tr[^>]*>(.*?)</tr>', tables[0], re.S)[1:]
    t1_rows = re.findall(r'<tr[^>]*>(.*?)</tr>', tables[1], re.S)[1:]
    if not t0_rows or len(t0_rows) != len(t1_rows):
        return []

    raw_items = []
    for r0, r1 in zip(t0_rows, t1_rows):
        c0 = [' '.join(re.sub(r'<[^>]+>', ' ', c).split()) for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', r0, re.S)]
        c1 = [' '.join(re.sub(r'<[^>]+>', ' ', c).split()) for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', r1, re.S)]
        if len(c0) < 2 or len(c1) < 18 or '.' not in c0[1]:
            continue
        try:
            hr = int(c0[0])
            dd, mm = [int(x) for x in c0[1].split('.')[:2]]
        except ValueError:
            continue
        raw_items.append((mm, dd, hr, c1))

    if not raw_items:
        return []

    months_seen = {x[0] for x in raw_items}
    has_rollover = (12 in months_seen and 1 in months_seen)

    obs = []
    for mm, dd, hr, c1 in raw_items:
        yr = default_year - 1 if (has_rollover and mm == 12) else default_year
        try:
            dt = datetime(yr, mm, dd, hr, tzinfo=timezone.utc)
        except ValueError:
            continue
        obs.append({
            'dt': dt,
            'T': parse_float(c1[5]),
            'Td': parse_float(c1[6]),
            'rh': parse_float(c1[7]),
            'wdir': c1[0],
            'wspd': parse_float(c1[1]),
            'vis': c1[2],
            'phen': c1[3],
            'cloud': c1[4],
            'P': parse_float(c1[11]),
            'Po': parse_float(c1[12]),
            'Tmin': parse_float(c1[13]),
            'Tmax': parse_float(c1[14]),
            'R': parse_float(c1[15]),
            'R24': parse_float(c1[16]),
            'S': parse_float(c1[17]),
        })
    return obs


def fetch_month_raw_obs(sid, year, month, now_utc):
    last_day = calendar.monthrange(year, month)[1]
    is_current = (year == now_utc.year and month == now_utc.month)
    now_local = now_utc.astimezone(station_tz(sid))
    is_current_local = (year == now_local.year and month == now_local.month)

    by_dt = {}

    def ingest(items):
        for o in items:
            by_dt[o['dt']] = o

    fday = min(last_day, now_utc.day) if is_current else last_day
    if fday >= 1:
        url = f'https://www.pogodaiklimat.ru/weather.php?id={sid}&bday=1&fday={fday}&amonth={month}&ayear={year}&bot=2'
        try:
            ingest(parse_weather_html(fetch_html(url), year))
        except Exception as e:
            print(f'  [warn] {sid} {year}-{month:02d}: {e}', file=sys.stderr)

    if is_current or is_current_local:
        try:
            ingest(parse_weather_html(fetch_html(f'https://www.pogodaiklimat.ru/weather.php?id={sid}'), now_utc.year))
        except Exception as e:
            print(f'  [warn] {sid} latest: {e}', file=sys.stderr)

    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    prev_last = calendar.monthrange(prev_year, prev_month)[1]
    url_prev = f'https://www.pogodaiklimat.ru/weather.php?id={sid}&bday={prev_last - 1}&fday={prev_last}&amonth={prev_month}&ayear={prev_year}&bot=2'
    try:
        ingest(parse_weather_html(fetch_html(url_prev), prev_year))
    except Exception:
        pass

    return sorted(by_dt.values(), key=lambda x: x['dt'])


def aggregate_month(sid, year, month, obs, now_utc):
    last_day = calendar.monthrange(year, month)[1]
    st_tz = station_tz(sid)
    now_met = now_utc.astimezone(UTC_OFFSET)  # Meteorological day boundary is 18:00 UTC (UTC+6) across both KG & KZ
    now_local = now_utc.astimezone(st_tz)
    is_current_month = (year == now_met.year and month == now_met.month)
    max_day = min(last_day, now_met.day) if is_current_month else last_day

    days = []
    valid_avgs, valid_mins, valid_maxs = [], [], []
    total_precip = 0.0

    # Lookup map of all raw T readings by UTC timestamp for single 3-hour gap interpolation
    t_by_dt = {o['dt']: o['T'] for o in obs if o['T'] is not None}

    for day in range(1, max_day + 1):
        d0_utc = datetime(year, month, day, 0, tzinfo=timezone.utc)
        win_start = d0_utc - timedelta(hours=6)
        win_end = d0_utc + timedelta(hours=15)

        sub = [o for o in obs if win_start <= o['dt'] <= win_end]
        ts_raw = [o['T'] for o in sub if o['T'] is not None]

        # Standard WMO/Roshydromet single-term gap interpolation for 3-hourly stations;
        # hourly airport stations (e.g. 38356 Tamchy, >8 obs/day) average all hourly readings directly.
        if len(ts_raw) > 8:
            ts_for_mean = ts_raw
        else:
            ts_for_mean = []
            for step in range(8):
                slot_dt = win_start + timedelta(hours=step * 3)
                if slot_dt in t_by_dt:
                    ts_for_mean.append(t_by_dt[slot_dt])
                else:
                    prev_t = t_by_dt.get(slot_dt - timedelta(hours=3))
                    next_t = t_by_dt.get(slot_dt + timedelta(hours=3))
                    if prev_t is not None and next_t is not None:
                        ts_for_mean.append((prev_t + next_t) / 2.0)

        same_day = [o for o in obs if o['dt'].year == year and o['dt'].month == month and o['dt'].day == day]
        tmins = list(ts_raw) + [o['Tmin'] for o in same_day if o['dt'].hour in (3, 6) and o['Tmin'] is not None]
        day_tmaxs = [o['Tmax'] for o in same_day if o['dt'].hour in (15, 18) and o['Tmax'] is not None]
        tmaxs = list(ts_raw) + day_tmaxs
        # If nocturnal temp at start of meteorological day (prev 18:00 UTC) exceeded daytime Tmax
        # (sharp cold front overnight), true 24h max occurred at thermometer reset (prev 15:00 UTC).
        p18_t = t_by_dt.get(win_start)
        p15_t = t_by_dt.get(d0_utc - timedelta(hours=9))
        if day_tmaxs and p18_t is not None and p15_t is not None and p18_t > max(day_tmaxs):
            tmaxs.append(p15_t)

        r_night = [o['R'] for o in same_day if o['dt'].hour in (3, 6) and o['R'] is not None]
        r_day = [o['R'] for o in same_day if o['dt'].hour in (15, 18) and o['R'] is not None]
        r_sum = round_half_up_1((r_night[0] if r_night else 0.0) + (r_day[0] if r_day else 0.0))

        snow_vals = [o['S'] for o in same_day if o['S'] is not None]
        snow = round_half_up_1(max(snow_vals)) if snow_vals else None
        is_partial = is_current_month and day == now_met.day and now_utc < win_end

        if not ts_raw and not tmins and not tmaxs:
            days.append({'day': day, 'tMin': None, 'tMean': None, 'tMax': None, 'precip': None, 'snow': snow, 'obs': 0, 'partial': is_partial})
            continue

        t_min = round_half_up_1(min(tmins)) if tmins else None
        t_mean = round_half_up_1(sum(ts_for_mean) / len(ts_for_mean)) if ts_for_mean else (round_half_up_1(sum(ts_raw) / len(ts_raw)) if ts_raw else None)
        t_max = round_half_up_1(max(tmaxs)) if tmaxs else None

        days.append({'day': day, 'tMin': t_min, 'tMean': t_mean, 'tMax': t_max, 'precip': r_sum, 'snow': snow, 'obs': len(ts_raw), 'partial': is_partial})
        if t_mean is not None:
            valid_avgs.append(t_mean)
        if t_min is not None:
            valid_mins.append((t_min, day))
        if t_max is not None:
            valid_maxs.append((t_max, day))
        total_precip += r_sum

    summary = {
        'daysCount': len(valid_avgs),
        'daysExpected': max_day,
        'daysInMonth': last_day,
        'tMean': round_half_up_1(sum(valid_avgs) / len(valid_avgs)) if valid_avgs else None,
        'precip': round_half_up_1(total_precip),
        'absMin': {'value': min(valid_mins)[0], 'day': min(valid_mins)[1]} if valid_mins else None,
        'absMax': {'value': max(valid_maxs)[0], 'day': max(valid_maxs)[1]} if valid_maxs else None,
        'complete': not is_current_month,
    }

    month_obs = [o for o in obs if o['dt'].year == year and o['dt'].month == month]
    latest_obs = None
    if month_obs:
        lo = month_obs[-1]
        lo_local = lo['dt'].astimezone(st_tz)
        latest_obs = {
            'utc': lo['dt'].strftime('%Y-%m-%d %H:%M UTC'),
            'local': lo_local.strftime('%d.%m.%Y %H:%M'),
            'T': lo['T'],
            'wdir': lo['wdir'],
            'wspd': lo['wspd'],
            'cloud': lo['cloud'],
            'phen': lo['phen'],
            'Po': lo['Po'],
            'S': lo['S'],
        }

    # Compact 3-hourly archive rows for the "Архив" tab
    # Columns: [utcIso, wdir, wspd, vis, phen, cloud, T, Td, rh, Po, Tmin, Tmax, R, S]
    archive_rows = [
        [
            o['dt'].strftime('%Y-%m-%dT%H:%MZ'),
            o['wdir'], o['wspd'], o['vis'], o['phen'], o['cloud'],
            o['T'], o['Td'], o['rh'], o['Po'], o['Tmin'], o['Tmax'], o['R'], o['S'],
        ]
        for o in month_obs
    ]

    daily_doc = {
        'station': sid,
        'year': year,
        'month': month,
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'summary': summary,
        'latestObs': latest_obs,
        'days': days,
    }
    archive_doc = {
        'station': sid,
        'year': year,
        'month': month,
        'cols': ['utc', 'wdir', 'wspd', 'vis', 'phen', 'cloud', 'T', 'Td', 'rh', 'Po', 'Tmin', 'Tmax', 'R', 'S'],
        'rows': archive_rows,
    }
    return daily_doc, archive_doc


def rebuild_station_index(sid, now_utc):
    sdir = os.path.join(STATIONS_DIR, sid)
    mdir = os.path.join(sdir, 'months')
    os.makedirs(mdir, exist_ok=True)
    months = []
    latest_obs_global = None
    modern_daily = {}

    for fn in sorted(os.listdir(mdir)):
        if not fn.endswith('.json'):
            continue
        data = json.load(open(os.path.join(mdir, fn), encoding='utf-8'))
        s = data['summary']
        if s['daysCount'] == 0:
            continue
        yr, mo = data['year'], data['month']
        months.append({
            'key': f'{yr}-{mo:02d}',
            'year': yr,
            'month': mo,
            'daysCount': s['daysCount'],
            'daysInMonth': s['daysInMonth'],
            'tMean': s['tMean'],
            'precip': s['precip'],
            'complete': s['complete'],
        })
        if data.get('latestObs'):
            latest_obs_global = data['latestObs']

        for d in data.get('days', []):
            if d.get('obs', 0) == 0:
                continue
            md = f"{mo:02d}-{d['day']:02d}"
            rec = modern_daily.setdefault(md, {'min': None, 'minYear': None, 'max': None, 'maxYear': None})
            tmin, tmax = d.get('tMin'), d.get('tMax')
            # Файлы идут по годам, поэтому вытесненное значение и есть прежний рекорд
            if tmin is not None and (rec['min'] is None or tmin < rec['min']):
                if rec['min'] is not None:
                    rec['minPrev'], rec['minPrevYear'] = rec['min'], rec['minYear']
                rec['min'], rec['minYear'] = tmin, yr
            if tmax is not None and (rec['max'] is None or tmax > rec['max']):
                if rec['max'] is not None:
                    rec['maxPrev'], rec['maxPrevYear'] = rec['max'], rec['maxYear']
                rec['max'], rec['maxYear'] = tmax, yr
            if d.get('precip') and d['precip'] > rec.get('rain', 0):
                rec['rain'], rec['rainYear'] = d['precip'], yr

    now_local = now_utc.astimezone(station_tz(sid))
    idx = {
        'station': sid,
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'latestObs': latest_obs_global,
        'months': months,
        'modernDailyRecords': modern_daily,
    }
    with open(os.path.join(sdir, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    return idx


def rebuild_master_catalog(now_utc):
    now_local = now_utc.astimezone(UTC_OFFSET)
    items = []
    for st in STATIONS:
        sid = st['id']
        idx_path = os.path.join(STATIONS_DIR, sid, 'index.json')
        idx = json.load(open(idx_path, encoding='utf-8')) if os.path.exists(idx_path) else {}
        items.append({
            'id': sid,
            'name': st['name'],
            'group': st['group'],
            'lat': st['lat'],
            'lon': st['lon'],
            'elevation': st['elevation'],
            'utcOffset': st['utcOffset'],
            'latestObs': idx.get('latestObs'),
            'monthsCount': len(idx.get('months', [])),
        })
    cat = {
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'stations': items,
    }
    with open(os.path.join(DATA_DIR, 'stations.json'), 'w', encoding='utf-8') as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)
    return cat


def iter_months(y1, m1, y2, m2):
    y, m = y1, m1
    while (y, m) <= (y2, m2):
        yield y, m
        m += 1
        if m > 12:
            m = 1
            y += 1


def update_one_station(sid, targets, now_utc):
    sdir = os.path.join(STATIONS_DIR, sid)
    mdir = os.path.join(sdir, 'months')
    adir = os.path.join(sdir, 'archive')
    os.makedirs(mdir, exist_ok=True)
    os.makedirs(adir, exist_ok=True)
    logs = []
    for y, m in targets:
        obs = fetch_month_raw_obs(sid, y, m, now_utc)
        daily_doc, arch_doc = aggregate_month(sid, y, m, obs, now_utc)
        m_path = os.path.join(mdir, f'{y}-{m:02d}.json')
        a_path = os.path.join(adir, f'{y}-{m:02d}.json')
        # Protect existing good data against transient remote outages
        if len(arch_doc['rows']) == 0 and os.path.exists(m_path):
            logs.append(f'{y}-{m:02d}:kept-existing')
            continue
        with open(m_path, 'w', encoding='utf-8') as f:
            json.dump(daily_doc, f, ensure_ascii=False, separators=(',', ':'))
        with open(a_path, 'w', encoding='utf-8') as f:
            json.dump(arch_doc, f, ensure_ascii=False, separators=(',', ':'))
        s = daily_doc['summary']
        logs.append(f"{y}-{m:02d}:{s['daysCount']}d/{len(arch_doc['rows'])}obs")
    rebuild_station_index(sid, now_utc)
    return f"  {sid}: {', '.join(logs)}"


def refresh_network(now_utc):
    """Сводка сети для главной страницы. Её сбой не должен мешать сбору наблюдений."""
    try:
        import network
        network.build(now_utc)
    except Exception as e:
        print(f'  [warn] сводка сети не обновлена: {e}', file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description='Update Issyk-Kul & Chuy Climate Monitor.')
    parser.add_argument('--all', action='store_true', help='Backfill 2026-09 .. present for all stations')
    parser.add_argument('--station', type=str, help='Single station WMO ID (e.g. 36948)')
    parser.add_argument('--month', type=str, help='Specific month YYYY-MM')
    parser.add_argument('--aws-only', action='store_true', help='Only update meteo.kg CSDN AWS layer & archive')
    args = parser.parse_args()

    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(UTC_OFFSET)

    if args.aws_only:
        update_aws_meteo_kg(now_utc)
        refresh_network(now_utc)
        return

    station_ids = [args.station] if args.station else [s['id'] for s in STATIONS]

    def targets_for(sid):
        if args.month:
            y, m = [int(x) for x in args.month.split('-')]
            return [(y, m)]
        if args.all:
            return list(iter_months(START_YEAR, START_MONTH, now_local.year, now_local.month))
        py, pm = (now_local.year - 1, 12) if now_local.month == 1 else (now_local.year, now_local.month - 1)
        prev_file = os.path.join(STATIONS_DIR, sid, 'months', f'{py}-{pm:02d}.json')
        res = []
        if (py, pm) >= (START_YEAR, START_MONTH) and (now_local.day <= 3 or not os.path.exists(prev_file)):
            res.append((py, pm))
        res.append((now_local.year, now_local.month))
        return res

    print(f'Updating {len(station_ids)} stations at {now_local.strftime("%d.%m.%Y %H:%M")} (+06)...')
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(update_one_station, sid, targets_for(sid), now_utc) for sid in station_ids]
        for fut in futs:
            print(fut.result())

    cat = rebuild_master_catalog(now_utc)
    print(f"Master catalog updated: {len(cat['stations'])} stations.")
    if not args.station and not args.month:
        update_aws_meteo_kg(now_utc)
    refresh_network(now_utc)


if __name__ == '__main__':
    main()
