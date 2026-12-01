#!/usr/bin/env python3
"""
Builds data/climate.json for Karakol (WMO 36948) from verified meteorological archives:
  1. pogodaiklimat.ru/history/36948.htm   — Monthly mean T (1879-1997, 118 yrs)
  2. pogodaiklimat.ru/history/36948_2.htm — Monthly precipitation (1881-1991, 110 yrs)
  3. pogodaiklimat.ru/history/36934.htm   — Neighboring Issyk-Kul station Cholpon-Ata
     (1929-2026) used solely for the optional 1991-2020 warming adjustment delta
  4. NOAA GSOD 369480-99999 (1961, 1973-1997, 3202 daily obs) — Station diurnal Tmin/Tmax
     offsets and daily absolute Tmin/Tmax records per calendar day
  5. NOAA GHCN-Daily KG000036948 (1881-1991, 37326 daily obs) — Daily precipitation records
"""
import csv
import json
import math
import os
import re
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRATCH = os.environ.get('KARAKOL_RAW_DIR', os.path.join(ROOT, 'raw'))
OUT_PATH = os.path.join(ROOT, 'data', 'climate.json')
DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def parse_history_table(path, precip=False):
    html = open(path, encoding='utf-8').read()
    tables = re.findall(r'<table[^>]*>(.*?)</table>', html, re.S)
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
                    parsed.append(round(v, 1) if v >= 0 else None)
                else:
                    parsed.append(round(v, 1) if abs(v) < 900 else None)
            except ValueError:
                parsed.append(None)
        if len(parsed) >= 12:
            out[y] = parsed
    return out


def interpolate_daily_normals(monthly_12):
    """
    Smooth Fourier harmonic interpolation of 12 monthly normals into 366 calendar days
    (including Feb 29), calibrated so each month's mean of daily values matches the
    monthly normal accurately (same principle as Epstein 1991 / pogodaiklimat.ru).
    """
    # Exact calendar mid-month fractions for a 365-day year
    cum = [0]
    for d in DAYS_IN_MONTH:
        cum.append(cum[-1] + d)
    mids = [(cum[m] + DAYS_IN_MONTH[m] / 2.0) / 365.0 for m in range(12)]

    # Solve 5-harmonic Fourier series via iterative mean-preserving adjustment
    eff = list(monthly_12)
    a0, a, b = 0.0, [], []
    for _ in range(30):
        a0 = sum(eff) / 12.0
        a, b = [], []
        for k in range(1, 6):
            ak = (2.0 / 12.0) * sum(eff[m] * math.cos(2 * math.pi * k * mids[m]) for m in range(12))
            bk = (2.0 / 12.0) * sum(eff[m] * math.sin(2 * math.pi * k * mids[m]) for m in range(12))
            corr = (math.pi * k / 12.0) / math.sin(math.pi * k / 12.0)
            a.append(ak * corr)
            b.append(bk * corr)

        for m in range(12):
            m_vals = []
            for d in range(DAYS_IN_MONTH[m]):
                t = (cum[m] + d + 0.5) / 365.0
                v = a0 + sum(a[k - 1] * math.cos(2 * math.pi * k * t) + b[k - 1] * math.sin(2 * math.pi * k * t) for k in range(1, 6))
                m_vals.append(v)
            eff[m] += (monthly_12[m] - sum(m_vals) / len(m_vals)) * 0.8

    daily = {}
    for m in range(12):
        for d in range(DAYS_IN_MONTH[m]):
            t = (cum[m] + d + 0.5) / 365.0
            v = a0 + sum(a[k - 1] * math.cos(2 * math.pi * k * t) + b[k - 1] * math.sin(2 * math.pi * k * t) for k in range(1, 6))
            daily[f'{m+1:02d}-{d+1:02d}'] = round(v, 1)
    # Leap day Feb 29 = midpoint between Feb 28 and Mar 1
    daily['02-29'] = round((daily['02-28'] + daily['03-01']) / 2.0, 1)
    return daily


def main():
    hist_t = parse_history_table(os.path.join(SCRATCH, 'karakol_history_t.html'), precip=False)
    hist_p = parse_history_table(os.path.join(SCRATCH, 'karakol_history_p.html'), precip=True)
    cholpon_t = parse_history_table(os.path.join(SCRATCH, 'cholponata_history_t.html'), precip=False)

    # 1. Official 1961-1990 monthly Tmean & Prcp normals (Karakol 36948)
    tmean_6190 = []
    prcp_6190 = []
    for m in range(12):
        ts = [hist_t[y][m] for y in range(1961, 1991) if y in hist_t and hist_t[y][m] is not None]
        ps = [hist_p[y][m] for y in range(1961, 1991) if y in hist_p and hist_p[y][m] is not None]
        tmean_6190.append(round(sum(ts) / len(ts), 1))
        prcp_6190.append(round(sum(ps) / len(ps)))

    # 2. Estimated 1991-2020 monthly Tmean using Issyk-Kul basin shift (Cholpon-Ata 36934)
    warming_delta = []
    tmean_9120 = []
    for m in range(12):
        c61 = [cholpon_t[y][m] for y in range(1961, 1991) if y in cholpon_t and cholpon_t[y][m] is not None]
        c91 = [cholpon_t[y][m] for y in range(1991, 2021) if y in cholpon_t and cholpon_t[y][m] is not None]
        delta = (sum(c91) / len(c91)) - (sum(c61) / len(c61))
        warming_delta.append(round(delta, 2))
        tmean_9120.append(round(tmean_6190[m] + delta, 1))

    # 3. Parse NOAA GSOD 369480 (1961, 1973-1997) for diurnal offsets & daily records
    gsod_dir = os.path.join(SCRATCH, 'gsod_36948')
    gsod_m = defaultdict(lambda: {'min_off': [], 'max_off': [], 'min': [], 'max': []})
    gsod_daily = defaultdict(list)  # 'MM-DD' -> [(year, tmin, tavg, tmax)]
    gsod_years = set()
    gsod_total = 0

    for fn in sorted(os.listdir(gsod_dir)):
        if not fn.endswith('.csv'):
            continue
        with open(os.path.join(gsod_dir, fn), encoding='utf-8') as f:
            for r in csv.DictReader(f):
                dt = r['DATE']
                y, m, dd = int(dt[:4]), int(dt[5:7]), int(dt[8:10])
                gsod_years.add(y)
                gsod_total += 1
                tavg = round((float(r['TEMP']) - 32) * 5 / 9, 1) if float(r['TEMP']) < 9000 else None
                tmax = round((float(r['MAX']) - 32) * 5 / 9, 1) if float(r['MAX']) < 9000 else None
                tmin = round((float(r['MIN']) - 32) * 5 / 9, 1) if float(r['MIN']) < 9000 else None
                if tavg is not None and tmin is not None and tmin <= tavg:
                    gsod_m[m]['min_off'].append(tavg - tmin)
                if tavg is not None and tmax is not None and tmax >= tavg:
                    gsod_m[m]['max_off'].append(tmax - tavg)
                if tmin is not None:
                    gsod_m[m]['min'].append((tmin, dt))
                if tmax is not None:
                    gsod_m[m]['max'].append((tmax, dt))
                gsod_daily[f'{m:02d}-{dd:02d}'].append((y, tmin, tavg, tmax))

    # Monthly mean Tmin and Tmax normals derived from exact Tmean + station diurnal offsets
    min_off_12 = [round(sum(gsod_m[m]['min_off']) / len(gsod_m[m]['min_off']), 2) for m in range(1, 13)]
    max_off_12 = [round(sum(gsod_m[m]['max_off']) / len(gsod_m[m]['max_off']), 2) for m in range(1, 13)]

    tmin_6190 = [round(tmean_6190[m] - min_off_12[m], 1) for m in range(12)]
    tmax_6190 = [round(tmean_6190[m] + max_off_12[m], 1) for m in range(12)]
    tmin_9120 = [round(tmean_9120[m] - min_off_12[m], 1) for m in range(12)]
    tmax_9120 = [round(tmean_9120[m] + max_off_12[m], 1) for m in range(12)]

    # 4. Daily records (per MM-DD) from GSOD 369480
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

    # 5. GHCN-Daily (1881-1991) daily max precipitation by month
    ghcn_max_m = defaultdict(lambda: (0.0, ''))
    with open(os.path.join(SCRATCH, 'ghcn_KG000036948.csv'), encoding='utf-8') as f:
        for r in csv.DictReader(f):
            p = r['PRCP'].strip()
            if p:
                mm = round(int(p) / 10.0, 1)
                m = int(r['DATE'][5:7])
                if mm > ghcn_max_m[m][0]:
                    ghcn_max_m[m] = (mm, r['DATE'])

    # 6. Monthly records (1879-1997 T, 1881-1991 P, GSOD 1961-1997 abs daily T)
    monthly_records = []
    for m in range(12):
        ts = [(hist_t[y][m], y) for y in sorted(hist_t) if hist_t[y][m] is not None]
        ps = [(hist_p[y][m], y) for y in sorted(hist_p) if hist_p[y][m] is not None]
        cold_t = min(ts)
        warm_t = max(ts)
        dry_p = min(ps)
        wet_p = max(ps)
        abs_min = min(gsod_m[m + 1]['min'])
        abs_max = max(gsod_m[m + 1]['max'])
        dmax_p, dmax_p_dt = ghcn_max_m[m + 1]
        monthly_records.append({
            'month': m + 1,
            'coldestMonth': {'value': cold_t[0], 'year': cold_t[1]},
            'warmestMonth': {'value': warm_t[0], 'year': warm_t[1]},
            'driestMonth': {'value': dry_p[0], 'year': dry_p[1]},
            'wettestMonth': {'value': wet_p[0], 'year': wet_p[1]},
            'absMin': {'value': abs_min[0], 'date': abs_min[1]},
            'absMax': {'value': abs_max[0], 'date': abs_max[1]},
            'dailyMaxPrecip': {'value': dmax_p, 'date': dmax_p_dt},
        })

    # 7. Compact historical monthly chronicle (for rankings & historical charts)
    history_t_compact = {str(y): hist_t[y][:12] for y in sorted(hist_t)}
    history_p_compact = {str(y): hist_p[y][:12] for y in sorted(hist_p)}

    climate = {
        'station': {
            'id': '36948',
            'name': 'Каракол',
            'historicalName': 'Пржевальск',
            'region': 'Иссык-Кульская область, Кыргызстан',
            'lat': 42.50,
            'lon': 78.40,
            'elevation': 1718,
            'utcOffset': 6,
            'founded': 1881,
        },
        'sources': {
            'monthlyTemp': 'Погода и климат (history/36948.htm), 1879–1997 гг. (118 лет)',
            'monthlyPrecip': 'Погода и климат (history/36948_2.htm), 1881–1991 гг. (110 лет)',
            'dailyTempRecords': f'NOAA GSOD (ст. 369480-99999), 1961, 1973–1997 гг. ({gsod_total} сут.)',
            'dailyPrecipRecords': 'NOAA GHCN-Daily (KG000036948), 1881–1991 гг. (37 326 сут.)',
            'warmingAdjustment': 'Погода и климат (ст. Чолпон-Ата 36934, Иссык-Кульская котловина): сдвиг 1991–2020 к 1961–1990',
        },
        'normals': {
            '1961-1990': {
                'label': '1961–1990 (факт ст. 36948)',
                'monthly': {
                    'tMin': tmin_6190,
                    'tMean': tmean_6190,
                    'tMax': tmax_6190,
                    'precip': prcp_6190,
                    'annualTMean': round(sum(tmean_6190) / 12.0, 1),
                    'annualPrecip': sum(prcp_6190),
                },
                'daily': {
                    'tMin': interpolate_daily_normals(tmin_6190),
                    'tMean': interpolate_daily_normals(tmean_6190),
                    'tMax': interpolate_daily_normals(tmax_6190),
                },
            },
            '1991-2020': {
                'label': '1991–2020 (оценка по тренду Иссык-Куля)',
                'warmingDelta': warming_delta,
                'monthly': {
                    'tMin': tmin_9120,
                    'tMean': tmean_9120,
                    'tMax': tmax_9120,
                    'precip': prcp_6190,
                    'annualTMean': round(sum(tmean_9120) / 12.0, 1),
                    'annualPrecip': sum(prcp_6190),
                },
                'daily': {
                    'tMin': interpolate_daily_normals(tmin_9120),
                    'tMean': interpolate_daily_normals(tmean_9120),
                    'tMax': interpolate_daily_normals(tmax_9120),
                },
            },
        },
        'dailyRecords': daily_records,
        'monthlyRecords': monthly_records,
        'history': {
            'temp': history_t_compact,
            'precip': history_p_compact,
        },
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, 'w', encoding='utf-8') as f:
        json.dump(climate, f, ensure_ascii=False, separators=(',', ':'))

    print('Wrote', OUT_PATH, f'({os.path.getsize(OUT_PATH):,} bytes)')
    print('1961-1990 Tmean:', tmean_6190, 'Annual:', climate['normals']['1961-1990']['monthly']['annualTMean'])
    print('1991-2020 Tmean:', tmean_9120, 'Annual:', climate['normals']['1991-2020']['monthly']['annualTMean'])
    print('1961-1990 Prcp :', prcp_6190, 'Annual:', climate['normals']['1961-1990']['monthly']['annualPrecip'])
    print('Nov daily Tmean (1961-1990):', [climate['normals']['1961-1990']['daily']['tMean'][f'11-{d:02d}'] for d in range(1, 31)])
    print('Nov daily avg:', round(sum(climate['normals']['1961-1990']['daily']['tMean'][f'11-{d:02d}'] for d in range(1, 31)) / 30, 2))


if __name__ == '__main__':
    main()
