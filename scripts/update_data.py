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
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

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
                rows.append([dt_raw, t_val, round(rh) if rh is not None else None, wspd, wdeg, precip])
                rows.sort(key=lambda r: r[0])

        today_prefix = now_local.strftime('%Y-%m-%d')
        today_ts = [r[1] for r in rows if r[0].startswith(today_prefix) and r[1] is not None]

        stations_out.append({
            'id': f'aws-{st_id}',
            'rawId': st_id,
            'name': short_name,
            'fullName': full_name,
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
    cur_doc = {
        'source': 'meteo.kg (ЦСДН Кыргызгидромет)',
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'count': len(stations_out),
        'stations': stations_out,
    }
    with open(os.path.join(AWS_DIR, 'current.json'), 'w', encoding='utf-8') as f:
        json.dump(cur_doc, f, ensure_ascii=False, separators=(',', ':'))
    with open(hist_path, 'w', encoding='utf-8') as f:
        json.dump(hist_doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f'AWS meteo.kg updated: {len(stations_out)} active stations (archive {ym_key}).')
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
        tmaxs = list(ts_raw) + [o['Tmax'] for o in same_day if o['dt'].hour in (15, 18) and o['Tmax'] is not None]

        r_night = [o['R'] for o in same_day if o['dt'].hour in (3, 6) and o['R'] is not None]
        r_day = [o['R'] for o in same_day if o['dt'].hour in (15, 18) and o['R'] is not None]
        r_sum = round((r_night[0] if r_night else 0.0) + (r_day[0] if r_day else 0.0), 1)

        snow_vals = [o['S'] for o in same_day if o['S'] is not None]
        snow = round(max(snow_vals), 1) if snow_vals else None
        is_partial = is_current_month and day == now_met.day and now_utc < win_end

        if not ts_raw and not tmins and not tmaxs:
            days.append({'day': day, 'tMin': None, 'tMean': None, 'tMax': None, 'precip': None, 'snow': snow, 'obs': 0, 'partial': is_partial})
            continue

        t_min = round(min(tmins), 1) if tmins else None
        t_mean = round(sum(ts_for_mean) / len(ts_for_mean), 1) if ts_for_mean else (round(sum(ts_raw) / len(ts_raw), 1) if ts_raw else None)
        t_max = round(max(tmaxs), 1) if tmaxs else None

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
        'tMean': round(sum(valid_avgs) / len(valid_avgs), 1) if valid_avgs else None,
        'precip': round(total_precip, 1),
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
            if tmin is not None and (rec['min'] is None or tmin < rec['min']):
                rec['min'], rec['minYear'] = tmin, yr
            if tmax is not None and (rec['max'] is None or tmax > rec['max']):
                rec['max'], rec['maxYear'] = tmax, yr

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


if __name__ == '__main__':
    main()
