#!/usr/bin/env python3
"""
Builds data/stations/<id>/climate.json for all 13 Issyk-Kul & Chuy stations from:
  - pogodaiklimat.ru/history/<id>.htm & <id>_2.htm (official monthly T & P chronicles)
  - NOAA NCEI WMO 1991-2020 Climatological Standard Normals (Kyrgyzstan CSVs)
  - NOAA GSOD daily station observations (diurnal Tmin/Tmax offsets & daily records)
  - NOAA GHCN-Daily KG000036948 (Karakol 1881-1991 daily precipitation records)
"""
import csv
import json
import math
import os
import re
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRATCH = os.environ.get('KARAKOL_RAW_DIR', os.path.join(ROOT, 'raw'))
KG_DIR = os.path.join(SCRATCH, 'kg_stations')
GSOD_MULTI = os.path.join(SCRATCH, 'gsod_multi')
OUT_BASE = os.path.join(ROOT, 'data', 'stations')

DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

STATIONS_META = [
    # Issyk-Kul Region
    {'id': '36948', 'name': 'Каракол', 'gen': 'Каракола', 'prep': 'Караколе', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.50, 'lon': 78.40, 'elevation': 1718, 'founded': 1881, 'fallbackDiurnal': '36948', 'warmingProxy': '36934'},
    {'id': '36934', 'name': 'Чолпон-Ата', 'gen': 'Чолпон-Аты', 'prep': 'Чолпон-Ате', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.64, 'lon': 77.07, 'elevation': 1613, 'founded': 1929, 'fallbackDiurnal': '36934', 'warmingProxy': '36934'},
    {'id': '36927', 'name': 'Балыкчы', 'gen': 'Балыкчы', 'prep': 'Балыкчы', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.46, 'lon': 76.18, 'elevation': 1660, 'founded': 1931, 'fallbackDiurnal': '36927', 'warmingProxy': '36934'},
    {'id': '36944', 'name': 'Кызыл-Суу', 'gen': 'Кызыл-Суу', 'prep': 'Кызыл-Суу', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.35, 'lon': 78.02, 'elevation': 1767, 'founded': 1950, 'fallbackDiurnal': '36944', 'warmingProxy': '36934'},
    # Bishkek & Chuy Region
    {'id': '38353', 'name': 'Бишкек', 'gen': 'Бишкека', 'prep': 'Бишкеке', 'group': 'Бишкек и Чуй', 'region': 'г. Бишкек', 'lat': 42.85, 'lon': 74.53, 'elevation': 756, 'founded': 1896, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '36911', 'name': 'Токмок', 'gen': 'Токмока', 'prep': 'Токмоке', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.83, 'lon': 75.28, 'elevation': 817, 'founded': 1959, 'fallbackDiurnal': '36911', 'warmingProxy': '38353'},
    {'id': '38355', 'name': 'Байтик', 'gen': 'Байтика', 'prep': 'Байтике', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.67, 'lon': 74.57, 'elevation': 1579, 'founded': 1914, 'fallbackDiurnal': '36948', 'warmingProxy': '38353'},
    {'id': '38224', 'name': 'Кара-Балта', 'gen': 'Кара-Балты', 'prep': 'Кара-Балте', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.82, 'lon': 73.85, 'elevation': 780, 'founded': 1970, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '38228', 'name': 'Жаны-Жер', 'gen': 'Жаны-Жера', 'prep': 'Жаны-Жере', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 43.13, 'lon': 74.40, 'elevation': 602, 'founded': 1959, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '36914', 'name': 'Иссык-Ата', 'gen': 'Иссык-Аты', 'prep': 'Иссык-Ате', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.60, 'lon': 74.90, 'elevation': 1775, 'founded': 1959, 'fallbackDiurnal': '36948', 'warmingProxy': '38353'},
    {'id': '38486', 'name': 'Ала-Арча', 'gen': 'Ала-Арчи', 'prep': 'Ала-Арче', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область (Альплагерь)', 'lat': 42.57, 'lon': 74.48, 'elevation': 2145, 'founded': 1926, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
    {'id': '38358', 'name': 'Суусамыр', 'gen': 'Суусамыра', 'prep': 'Суусамыре', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.18, 'lon': 73.95, 'elevation': 2092, 'founded': 1935, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
    {'id': '38359', 'name': 'Тоо-Ашуу', 'gen': 'Тоо-Ашуу', 'prep': 'Тоо-Ашуу', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область (перевал)', 'lat': 42.36, 'lon': 73.81, 'elevation': 3225, 'founded': 1953, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
]


def parse_history_table(path, precip=False):
    if not os.path.exists(path):
        return {}
    html = open(path, encoding='utf-8', errors='replace').read()
    tables = re.findall(r'<table[^>]*>(.*?)</table>', html, re.S)
    if len(tables) < 2:
        return {}
    yrs = [re.sub(r'<[^>]+>', '', r).strip() for r in re.findall(r'<tr[^>]*>(.*?)</tr>', tables[0], re.S)[1:]]
    vals = [
        [re.sub(r'<[^>]+>', '', c).strip() for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', r, re.S)]
        for r in re.findall(r'<tr[^>]*>(.*?)</tr>', tables[1], re.S)[1:]
    ]
    out = {}
    for y_s, row in zip(yrs, vals):
        try:
            y = int(y_s)
        except ValueError:
            continue
        parsed = []
        for x in row[:13]:
            try:
                v = float(x)
                if precip:
                    parsed.append(round(v, 1) if 0 <= v < 900 else None)
                else:
                    parsed.append(round(v, 1) if abs(v) < 900 else None)
            except ValueError:
                parsed.append(None)
        if len(parsed) >= 12:
            out[y] = parsed
    if precip and out:
        # Remove obvious SYNOP decode spikes (e.g. 737mm in Tokmok 2015 or 405mm in Cholpon-Ata 1992)
        for m in range(12):
            vals_m = sorted(out[y][m] for y in out if out[y][m] is not None)
            if len(vals_m) >= 10:
                p90 = vals_m[int(len(vals_m) * 0.90)]
                cap = max(160.0, p90 * 3.0)
                for y in out:
                    if out[y][m] is not None and (out[y][m] > cap or out[y][m] > 260.0):
                        out[y][m] = None
    return out


def parse_wmo_csv(path):
    if not os.path.exists(path):
        return None
    for line in open(path, encoding='utf-8', errors='replace'):
        parts = [p.strip() for p in line.split(',')]
        if len(parts) >= 17 and parts[2] == 'Mean' and parts[3] == '1':
            try:
                return [round(float(parts[4 + m]), 1) for m in range(12)]
            except ValueError:
                return None
    return None


def interpolate_daily_normals(monthly_12):
    cum = [0]
    for d in DAYS_IN_MONTH:
        cum.append(cum[-1] + d)
    mids = [(cum[m] + DAYS_IN_MONTH[m] / 2.0) / 365.0 for m in range(12)]

    eff = list(monthly_12)
    a0, a, b = 0.0, [], []
    # Smooth 4-harmonic Epstein fit (avoids 5th-harmonic edge wiggle on transition dates like Dec 1)
    for _ in range(30):
        a0 = sum(eff) / 12.0
        a, b = [], []
        for k in range(1, 5):
            ak = (2.0 / 12.0) * sum(eff[m] * math.cos(2 * math.pi * k * mids[m]) for m in range(12))
            bk = (2.0 / 12.0) * sum(eff[m] * math.sin(2 * math.pi * k * mids[m]) for m in range(12))
            corr = (math.pi * k / 12.0) / math.sin(math.pi * k / 12.0)
            a.append(ak * corr)
            b.append(bk * corr)
        for m in range(12):
            m_vals = []
            for d in range(DAYS_IN_MONTH[m]):
                t = (cum[m] + d + 0.5) / 365.0
                v = a0 + sum(a[k - 1] * math.cos(2 * math.pi * k * t) + b[k - 1] * math.sin(2 * math.pi * k * t) for k in range(1, 5))
                m_vals.append(v)
            eff[m] += (monthly_12[m] - sum(m_vals) / len(m_vals)) * 0.8

    daily = {}
    for m in range(12):
        for d in range(DAYS_IN_MONTH[m]):
            t = (cum[m] + d + 0.5) / 365.0
            v = a0 + sum(a[k - 1] * math.cos(2 * math.pi * k * t) + b[k - 1] * math.sin(2 * math.pi * k * t) for k in range(1, 5))
            daily[f'{m+1:02d}-{d+1:02d}'] = round(v, 1)
    daily['02-29'] = round((daily['02-28'] + daily['03-01']) / 2.0, 1)
    return daily


def load_gsod_station(sid):
    sdir = os.path.join(SCRATCH, 'gsod_36948') if sid == '36948' else os.path.join(GSOD_MULTI, sid)
    if not os.path.isdir(sdir):
        return None
    files = sorted(f for f in os.listdir(sdir) if f.endswith('.csv'))
    if not files:
        return None

    gsod_m = defaultdict(lambda: {'min_off': [], 'max_off': [], 'min': [], 'max': []})
    gsod_daily = defaultdict(list)
    years = set()
    total = 0

    for fn in files:
        with open(os.path.join(sdir, fn), encoding='utf-8', errors='replace') as f:
            for r in csv.DictReader(f):
                dt = r['DATE']
                y, m, dd = int(dt[:4]), int(dt[5:7]), int(dt[8:10])
                tavg = round((float(r['TEMP']) - 32) * 5 / 9, 1) if float(r['TEMP']) < 9000 else None
                tmax = round((float(r['MAX']) - 32) * 5 / 9, 1) if float(r['MAX']) < 9000 else None
                tmin = round((float(r['MIN']) - 32) * 5 / 9, 1) if float(r['MIN']) < 9000 else None
                # Filter impossible outliers (occasional GSOD synop decode spikes)
                if tmax is not None and (tmax > 48 or tmax < -45):
                    tmax = None
                if tmin is not None and (tmin > 35 or tmin < -55):
                    tmin = None
                if tavg is not None and (tavg > 45 or tavg < -50):
                    tavg = None
                if tavg is not None and tmin is not None and tmax is not None:
                    if tmin > tavg + 2 or tmax < tavg - 2 or (tmax - tmin) > 36:
                        continue
                years.add(y)
                total += 1
                if tavg is not None and tmin is not None and tmin <= tavg:
                    gsod_m[m]['min_off'].append(tavg - tmin)
                if tavg is not None and tmax is not None and tmax >= tavg:
                    gsod_m[m]['max_off'].append(tmax - tavg)
                if tmin is not None:
                    gsod_m[m]['min'].append((tmin, dt))
                if tmax is not None:
                    gsod_m[m]['max'].append((tmax, dt))
                gsod_daily[f'{m:02d}-{dd:02d}'].append((y, tmin, tavg, tmax))

    if total < 200:
        return None

    min_off = [round(sum(gsod_m[m]['min_off']) / max(1, len(gsod_m[m]['min_off'])), 2) for m in range(1, 13)]
    max_off = [round(sum(gsod_m[m]['max_off']) / max(1, len(gsod_m[m]['max_off'])), 2) for m in range(1, 13)]

    daily_records = {}
    for m in range(1, 13):
        days_cnt = 29 if m == 2 else DAYS_IN_MONTH[m - 1]
        for d in range(1, days_cnt + 1):
            key = f'{m:02d}-{d:02d}'
            arr = gsod_daily.get(key, [])
            mns = [(x[1], x[0]) for x in arr if x[1] is not None]
            mxs = [(x[3], x[0]) for x in arr if x[3] is not None]
            rec_min = min(mns) if mns else (None, None)
            rec_max = max(mxs) if mxs else (None, None)
            daily_records[key] = {
                'min': rec_min[0], 'minYear': rec_min[1],
                'max': rec_max[0], 'maxYear': rec_max[1],
                'n': len(arr),
            }

    return {
        'min_off': min_off,
        'max_off': max_off,
        'monthly_abs_min': [min(gsod_m[m]['min']) if gsod_m[m]['min'] else (None, '') for m in range(1, 13)],
        'monthly_abs_max': [max(gsod_m[m]['max']) if gsod_m[m]['max'] else (None, '') for m in range(1, 13)],
        'daily_records': daily_records,
        'years_span': f'{min(years)}–{max(years)}',
        'total_days': total,
    }


def compute_period_mean(hist, y1, y2, fallback_all=True):
    out = []
    counts = []
    for m in range(12):
        arr = [hist[y][m] for y in range(y1, y2 + 1) if y in hist and hist[y][m] is not None]
        if len(arr) < 10 and fallback_all:
            arr = [hist[y][m] for y in sorted(hist) if hist[y][m] is not None]
        out.append(round(sum(arr) / len(arr), 1) if arr else None)
        counts.append(len(arr))
    return out, min(counts) if counts else 0


def main():
    # Preload GSOD stations & reference histories
    gsod_cache = {}
    for sid in ('36948', '38353', '36934', '36911', '36927', '36944', '38358'):
        gsod_cache[sid] = load_gsod_station(sid)
        if gsod_cache[sid]:
            print(f"GSOD {sid}: {gsod_cache[sid]['total_days']} days ({gsod_cache[sid]['years_span']})")

    # Warming deltas from Cholpon-Ata (Issyk-Kul) and Bishkek (Chuy)
    proxy_deltas = {}
    for pid in ('36934', '38353'):
        ht = parse_history_table(os.path.join(KG_DIR, f'hist_t_{pid}.html'), precip=False)
        m61, _ = compute_period_mean(ht, 1961, 1990, fallback_all=False)
        m91, _ = compute_period_mean(ht, 1991, 2020, fallback_all=False)
        proxy_deltas[pid] = [round(b - a, 2) for a, b in zip(m61, m91)]

    # GHCN-Daily daily precip max for Karakol (36948)
    ghcn_max_karakol = defaultdict(lambda: (0.0, ''))
    ghcn_path = os.path.join(SCRATCH, 'ghcn_KG000036948.csv')
    if os.path.exists(ghcn_path):
        with open(ghcn_path, encoding='utf-8') as f:
            for r in csv.DictReader(f):
                p = r['PRCP'].strip()
                if p:
                    mm = round(int(p) / 10.0, 1)
                    m = int(r['DATE'][5:7])
                    if mm > ghcn_max_karakol[m][0]:
                        ghcn_max_karakol[m] = (mm, r['DATE'])

    for st in STATIONS_META:
        sid = st['id']
        hist_t = parse_history_table(os.path.join(KG_DIR, f'hist_t_{sid}.html'), precip=False)
        hist_p = parse_history_table(os.path.join(KG_DIR, f'hist_p_{sid}.html'), precip=True)
        wmo_t9120 = parse_wmo_csv(os.path.join(KG_DIR, f'wmo_{sid}.csv'))

        # 1. Monthly Tmean 1961-1990 & 1991-2020
        t61_raw, n61 = compute_period_mean(hist_t, 1961, 1990, fallback_all=False)
        t91_hist, n91 = compute_period_mean(hist_t, 1991, 2020, fallback_all=False)
        delta = proxy_deltas[st['warmingProxy']]

        if wmo_t9120 is not None:
            t9120 = wmo_t9120
            label_9120 = '1991–2020 (норма ВМО)'
        elif n91 >= 15 and all(v is not None for v in t91_hist):
            t9120 = t91_hist
            label_9120 = f'1991–2020 (летопись ст. {sid})'
        else:
            base61, _ = compute_period_mean(hist_t, 1961, 1990, fallback_all=True)
            t9120 = [round(base61[m] + delta[m], 1) for m in range(12)]
            proxy_name = 'Чолпон-Ата 36934' if st['warmingProxy'] == '36934' else 'Бишкек 38353'
            label_9120 = f'1991–2020* (оценка по тренду {proxy_name})'

        if n61 >= 15 and all(v is not None for v in t61_raw):
            t6190 = t61_raw
            label_6190 = f'1961–1990 (факт ст. {sid})'
        else:
            t6190 = [round(t9120[m] - delta[m], 1) for m in range(12)]
            label_6190 = '1961–1990* (расчёт от нормы ВМО)'

        # 2. Monthly precipitation normals (prefer 1991-2020 if >=15 yrs, else 1961-1990, else all available)
        p91_raw, pn91 = compute_period_mean(hist_p, 1991, 2020, fallback_all=False)
        p61_raw, pn61 = compute_period_mean(hist_p, 1961, 1990, fallback_all=False)
        p_all, _ = compute_period_mean(hist_p, 1880, 2025, fallback_all=True)

        p6190 = [round(p61_raw[m]) if (pn61 >= 12 and p61_raw[m] is not None) else round(p_all[m] or 25) for m in range(12)]
        p9120 = [round(p91_raw[m]) if (pn91 >= 12 and p91_raw[m] is not None) else p6190[m] for m in range(12)]

        # 3. Diurnal Tmin/Tmax offsets & daily records
        own_gsod = gsod_cache.get(sid)
        diurnal_gsod = own_gsod or gsod_cache[st['fallbackDiurnal']]
        min_off = diurnal_gsod['min_off']
        max_off = diurnal_gsod['max_off']

        tmin_6190 = [round(t6190[m] - min_off[m], 1) for m in range(12)]
        tmax_6190 = [round(t6190[m] + max_off[m], 1) for m in range(12)]
        tmin_9120 = [round(t9120[m] - min_off[m], 1) for m in range(12)]
        tmax_9120 = [round(t9120[m] + max_off[m], 1) for m in range(12)]

        daily_records = own_gsod['daily_records'] if own_gsod else {}

        # 4. Monthly records
        monthly_records = []
        for m in range(12):
            ts = [(hist_t[y][m], y) for y in sorted(hist_t) if hist_t[y][m] is not None]
            ps = [(hist_p[y][m], y) for y in sorted(hist_p) if hist_p[y][m] is not None]
            cold_t = min(ts) if ts else (None, None)
            warm_t = max(ts) if ts else (None, None)
            dry_p = min(ps) if ps else (None, None)
            wet_p = max(ps) if ps else (None, None)
            abs_min = own_gsod['monthly_abs_min'][m] if own_gsod else (None, '')
            abs_max = own_gsod['monthly_abs_max'][m] if own_gsod else (None, '')
            dmax_p = ghcn_max_karakol[m + 1] if sid == '36948' else (None, '')
            monthly_records.append({
                'month': m + 1,
                'coldestMonth': {'value': cold_t[0], 'year': cold_t[1]},
                'warmestMonth': {'value': warm_t[0], 'year': warm_t[1]},
                'driestMonth': {'value': dry_p[0], 'year': dry_p[1]},
                'wettestMonth': {'value': wet_p[0], 'year': wet_p[1]},
                'absMin': {'value': abs_min[0], 'date': abs_min[1]},
                'absMax': {'value': abs_max[0], 'date': abs_max[1]},
                'dailyMaxPrecip': {'value': dmax_p[0], 'date': dmax_p[1]},
            })

        t_yrs = sorted(hist_t)
        p_yrs = sorted(hist_p)
        climate = {
            'station': {
                'id': sid,
                'name': st['name'],
                'gen': st['gen'],
                'prep': st['prep'],
                'group': st['group'],
                'region': st['region'],
                'lat': st['lat'],
                'lon': st['lon'],
                'elevation': st['elevation'],
                'utcOffset': 6,
                'founded': st['founded'],
            },
            'hasWmo9120': wmo_t9120 is not None,
            'hasGsodRecords': own_gsod is not None,
            'gsodSpan': own_gsod['years_span'] if own_gsod else None,
            'historySpanT': f'{t_yrs[0]}–{t_yrs[-1]}' if t_yrs else None,
            'historySpanP': f'{p_yrs[0]}–{p_yrs[-1]}' if p_yrs else None,
            'normals': {
                '1961-1990': {
                    'label': label_6190,
                    'monthly': {
                        'tMin': tmin_6190, 'tMean': t6190, 'tMax': tmax_6190,
                        'precip': p6190,
                        'annualTMean': round(sum(t6190) / 12.0, 1),
                        'annualPrecip': sum(p6190),
                    },
                    'daily': {
                        'tMin': interpolate_daily_normals(tmin_6190),
                        'tMean': interpolate_daily_normals(t6190),
                        'tMax': interpolate_daily_normals(tmax_6190),
                    },
                },
                '1991-2020': {
                    'label': label_9120,
                    'monthly': {
                        'tMin': tmin_9120, 'tMean': t9120, 'tMax': tmax_9120,
                        'precip': p9120,
                        'annualTMean': round(sum(t9120) / 12.0, 1),
                        'annualPrecip': sum(p9120),
                    },
                    'daily': {
                        'tMin': interpolate_daily_normals(tmin_9120),
                        'tMean': interpolate_daily_normals(t9120),
                        'tMax': interpolate_daily_normals(tmax_9120),
                    },
                },
            },
            'dailyRecords': daily_records,
            'monthlyRecords': monthly_records,
            'history': {
                'temp': {str(y): hist_t[y][:12] for y in t_yrs},
                'precip': {str(y): hist_p[y][:12] for y in p_yrs},
            },
        }

        sdir = os.path.join(OUT_BASE, sid)
        os.makedirs(sdir, exist_ok=True)
        out_path = os.path.join(sdir, 'climate.json')
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(climate, f, ensure_ascii=False, separators=(',', ':'))
        print(f"  -> {sid} {st['name']:11s}: Nov 91-20={t9120[10]:+4.1f}° (61-90={t6190[10]:+4.1f}°), P={p9120[10]:2d}mm, gsod={'YES' if own_gsod else 'no '}, {os.path.getsize(out_path)//1024}KB")


if __name__ == '__main__':
    main()
