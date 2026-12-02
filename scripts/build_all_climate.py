#!/usr/bin/env python3
"""
Builds data/stations/<id>/climate.json for all 41 Issyk-Kul, Chuy, Talas, Jambyl & Almaty stations from:
  - pogodaiklimat.ru/history/<id>.htm & <id>_2.htm (official monthly T & P chronicles)
  - NOAA NCEI WMO 1991-2020 Climatological Standard Normals (Kyrgyzstan & Kazakhstan CSVs)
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
    # Issyk-Kul Region (KG, UTC+6)
    {'id': '36948', 'name': 'Каракол', 'gen': 'Каракола', 'prep': 'Караколе', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.50, 'lon': 78.40, 'elevation': 1718, 'utcOffset': 6, 'founded': 1881, 'fallbackDiurnal': '36948', 'warmingProxy': '36934'},
    {'id': '36934', 'name': 'Чолпон-Ата', 'gen': 'Чолпон-Аты', 'prep': 'Чолпон-Ате', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.64, 'lon': 77.07, 'elevation': 1613, 'utcOffset': 6, 'founded': 1929, 'fallbackDiurnal': '36934', 'warmingProxy': '36934'},
    {'id': '36927', 'name': 'Балыкчы', 'gen': 'Балыкчы', 'prep': 'Балыкчы', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.46, 'lon': 76.18, 'elevation': 1660, 'utcOffset': 6, 'founded': 1931, 'fallbackDiurnal': '36927', 'warmingProxy': '36934'},
    {'id': '36944', 'name': 'Кызыл-Суу', 'gen': 'Кызыл-Суу', 'prep': 'Кызыл-Суу', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область', 'lat': 42.35, 'lon': 78.02, 'elevation': 1767, 'utcOffset': 6, 'founded': 1950, 'fallbackDiurnal': '36944', 'warmingProxy': '36934'},
    {'id': '38356', 'name': 'Тамчы', 'gen': 'Тамчы', 'prep': 'Тамчы', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область (аэропорт)', 'lat': 42.58, 'lon': 76.70, 'elevation': 1654, 'utcOffset': 6, 'founded': 2022, 'fallbackDiurnal': '36934', 'warmingProxy': '36934', 'shortRef': '36934'},
    {'id': '36954', 'name': 'Чон-Ашуу', 'gen': 'Чон-Ашуу', 'prep': 'Чон-Ашуу', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область (перевал)', 'lat': 42.42, 'lon': 78.95, 'elevation': 2800, 'utcOffset': 6, 'founded': 2024, 'fallbackDiurnal': '36982', 'warmingProxy': '36934', 'heightInterp': ('36948', '36982', 0.564)},
    {'id': '36982', 'name': 'Тянь-Шань', 'gen': 'Тянь-Шаня', 'prep': 'Тянь-Шане', 'group': 'Иссык-Куль', 'region': 'Иссык-Кульская область (высокогорье)', 'lat': 41.88, 'lon': 78.23, 'elevation': 3635, 'utcOffset': 6, 'founded': 1929, 'fallbackDiurnal': '36982', 'warmingProxy': '36934'},
    # Bishkek & Chuy Region (KG, UTC+6)
    {'id': '38353', 'name': 'Бишкек', 'gen': 'Бишкека', 'prep': 'Бишкеке', 'group': 'Бишкек и Чуй', 'region': 'г. Бишкек', 'lat': 42.85, 'lon': 74.53, 'elevation': 756, 'utcOffset': 6, 'founded': 1896, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '36911', 'name': 'Токмок', 'gen': 'Токмока', 'prep': 'Токмоке', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.83, 'lon': 75.28, 'elevation': 817, 'utcOffset': 6, 'founded': 1959, 'fallbackDiurnal': '36911', 'warmingProxy': '38353'},
    {'id': '38355', 'name': 'Байтик', 'gen': 'Байтика', 'prep': 'Байтике', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.67, 'lon': 74.57, 'elevation': 1579, 'utcOffset': 6, 'founded': 1914, 'fallbackDiurnal': '36948', 'warmingProxy': '38353'},
    {'id': '38224', 'name': 'Кара-Балта', 'gen': 'Кара-Балты', 'prep': 'Кара-Балте', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.82, 'lon': 73.85, 'elevation': 780, 'utcOffset': 6, 'founded': 1970, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '38228', 'name': 'Жаны-Жер', 'gen': 'Жаны-Жера', 'prep': 'Жаны-Жере', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 43.13, 'lon': 74.40, 'elevation': 602, 'utcOffset': 6, 'founded': 1959, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '36914', 'name': 'Иссык-Ата', 'gen': 'Иссык-Аты', 'prep': 'Иссык-Ате', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.60, 'lon': 74.90, 'elevation': 1775, 'utcOffset': 6, 'founded': 1959, 'fallbackDiurnal': '36948', 'warmingProxy': '38353'},
    {'id': '38486', 'name': 'Ала-Арча', 'gen': 'Ала-Арчи', 'prep': 'Ала-Арче', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область (Альплагерь)', 'lat': 42.57, 'lon': 74.48, 'elevation': 2145, 'utcOffset': 6, 'founded': 1926, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
    {'id': '38358', 'name': 'Суусамыр', 'gen': 'Суусамыра', 'prep': 'Суусамыре', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область', 'lat': 42.18, 'lon': 73.95, 'elevation': 2092, 'utcOffset': 6, 'founded': 1935, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
    {'id': '38359', 'name': 'Тоо-Ашуу', 'gen': 'Тоо-Ашуу', 'prep': 'Тоо-Ашуу', 'group': 'Бишкек и Чуй', 'region': 'Чуйская область (перевал)', 'lat': 42.36, 'lon': 73.81, 'elevation': 3225, 'utcOffset': 6, 'founded': 1953, 'fallbackDiurnal': '38358', 'warmingProxy': '38353'},
    # Talas Region (KG, UTC+6)
    {'id': '38345', 'name': 'Талас', 'gen': 'Таласа', 'prep': 'Таласе', 'group': 'Талас', 'region': 'Таласская область', 'lat': 42.52, 'lon': 72.22, 'elevation': 1217, 'utcOffset': 6, 'founded': 1930, 'fallbackDiurnal': '38345', 'warmingProxy': '38353'},
    {'id': '38342', 'name': 'Кызыл-Адыр', 'gen': 'Кызыл-Адыра', 'prep': 'Кызыл-Адыре', 'group': 'Талас', 'region': 'Таласская область', 'lat': 42.62, 'lon': 71.60, 'elevation': 922, 'utcOffset': 6, 'founded': 1961, 'fallbackDiurnal': '38345', 'warmingProxy': '38353'},
    # South Jambyl Region (KZ, UTC+5)
    {'id': '38341', 'name': 'Тараз', 'gen': 'Тараза', 'prep': 'Таразе', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 42.87, 'lon': 71.30, 'elevation': 651, 'utcOffset': 5, 'founded': 1870, 'fallbackDiurnal': '38341', 'warmingProxy': '38341'},
    {'id': '38229', 'name': 'Кордай', 'gen': 'Кордая', 'prep': 'Кордае', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 43.32, 'lon': 74.93, 'elevation': 1140, 'utcOffset': 5, 'founded': 1940, 'fallbackDiurnal': '38353', 'warmingProxy': '38353'},
    {'id': '38344', 'name': 'Мерке', 'gen': 'Мерке', 'prep': 'Мерке', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 42.88, 'lon': 73.17, 'elevation': 690, 'utcOffset': 5, 'founded': 1910, 'fallbackDiurnal': '38341', 'warmingProxy': '38341'},
    {'id': '38343', 'name': 'Кулан', 'gen': 'Кулана', 'prep': 'Кулане', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 42.92, 'lon': 72.73, 'elevation': 700, 'utcOffset': 5, 'founded': 1933, 'fallbackDiurnal': '38341', 'warmingProxy': '38341'},
    {'id': '38218', 'name': 'Акыртобе', 'gen': 'Акыртобе', 'prep': 'Акыртобе', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 42.99, 'lon': 72.10, 'elevation': 625, 'utcOffset': 5, 'founded': 1932, 'fallbackDiurnal': '38341', 'warmingProxy': '38341'},
    {'id': '38222', 'name': 'Толе Би (Шу)', 'gen': 'Толе Би', 'prep': 'Толе Би', 'group': 'Жамбыл (юг)', 'region': 'Жамбылская область, Казахстан', 'lat': 43.70, 'lon': 73.75, 'elevation': 455, 'utcOffset': 5, 'founded': 1950, 'fallbackDiurnal': '38341', 'warmingProxy': '38341'},
    # Almaty & Almaty Region (KZ, UTC+5)
    {'id': '36870', 'name': 'Алматы', 'gen': 'Алматы', 'prep': 'Алматы', 'group': 'Алматы и область', 'region': 'г. Алматы, Казахстан', 'lat': 43.24, 'lon': 76.93, 'elevation': 847, 'utcOffset': 5, 'founded': 1879, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36875', 'name': 'Каменское плато', 'gen': 'Каменского плато', 'prep': 'Каменском плато', 'group': 'Алматы и область', 'region': 'г. Алматы, Казахстан', 'lat': 43.18, 'lon': 76.97, 'elevation': 1316, 'utcOffset': 5, 'founded': 2016, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36869', 'name': 'Медеу', 'gen': 'Медеу', 'prep': 'Медеу', 'group': 'Алматы и область', 'region': 'г. Алматы (Заилийский Алатау)', 'lat': 43.17, 'lon': 77.04, 'elevation': 1472, 'utcOffset': 5, 'founded': 1931, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36873', 'name': 'Шымбулак', 'gen': 'Шымбулака', 'prep': 'Шымбулаке', 'group': 'Алматы и область', 'region': 'г. Алматы (Заилийский Алатау)', 'lat': 43.13, 'lon': 77.08, 'elevation': 2193, 'utcOffset': 5, 'founded': 1936, 'fallbackDiurnal': '36953', 'warmingProxy': '36870'},
    {'id': '36879', 'name': 'БАО', 'gen': 'Большого Алматинского озера', 'prep': 'БАО', 'group': 'Алматы и область', 'region': 'г. Алматы (Заилийский Алатау)', 'lat': 43.06, 'lon': 76.98, 'elevation': 2501, 'utcOffset': 5, 'founded': 1932, 'fallbackDiurnal': '36953', 'warmingProxy': '36870'},
    {'id': '36889', 'name': 'Мынжылкы', 'gen': 'Мынжылкы', 'prep': 'Мынжылкы', 'group': 'Алматы и область', 'region': 'г. Алматы (высокогорье)', 'lat': 43.02, 'lon': 77.04, 'elevation': 3017, 'utcOffset': 5, 'founded': 1936, 'fallbackDiurnal': '36982', 'warmingProxy': '36870'},
    {'id': '36885', 'name': 'Есик', 'gen': 'Есика', 'prep': 'Есике', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.37, 'lon': 77.43, 'elevation': 944, 'utcOffset': 5, 'founded': 1938, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36838', 'name': 'Конаев', 'gen': 'Конаева', 'prep': 'Конаеве', 'group': 'Алматы и область', 'region': 'Алматинская область (Капшагай)', 'lat': 43.85, 'lon': 77.02, 'elevation': 553, 'utcOffset': 5, 'founded': 2023, 'fallbackDiurnal': '36821', 'warmingProxy': '36870', 'shortRef': '36870', 'precipRef': '36821'},
    {'id': '36877', 'name': 'Узынагаш', 'gen': 'Узынагаша', 'prep': 'Узынагаше', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.37, 'lon': 76.32, 'elevation': 813, 'utcOffset': 5, 'founded': 1963, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36874', 'name': 'Мынбаево', 'gen': 'Мынбаево', 'prep': 'Мынбаево', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.50, 'lon': 76.27, 'elevation': 642, 'utcOffset': 5, 'founded': 1961, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36894', 'name': 'Шелек', 'gen': 'Шелека', 'prep': 'Шелеке', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.60, 'lon': 78.27, 'elevation': 606, 'utcOffset': 5, 'founded': 1933, 'fallbackDiurnal': '36870', 'warmingProxy': '36870'},
    {'id': '36899', 'name': 'Жаланаш', 'gen': 'Жаланаша', 'prep': 'Жаланаше', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.05, 'lon': 78.65, 'elevation': 1698, 'utcOffset': 5, 'founded': 1959, 'fallbackDiurnal': '36953', 'warmingProxy': '36870'},
    {'id': '36907', 'name': 'Кеген', 'gen': 'Кегена', 'prep': 'Кегене', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.02, 'lon': 79.22, 'elevation': 1844, 'utcOffset': 5, 'founded': 1930, 'fallbackDiurnal': '36953', 'warmingProxy': '36870'},
    {'id': '36953', 'name': 'Нарынкол', 'gen': 'Нарынкола', 'prep': 'Нарынколе', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 42.73, 'lon': 80.19, 'elevation': 1806, 'utcOffset': 5, 'founded': 1947, 'fallbackDiurnal': '36953', 'warmingProxy': '36870'},
    {'id': '36905', 'name': 'Кыргызсай', 'gen': 'Кыргызсая', 'prep': 'Кыргызсае', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 43.33, 'lon': 79.47, 'elevation': 1272, 'utcOffset': 5, 'founded': 1934, 'fallbackDiurnal': '36905', 'warmingProxy': '36870'},
    {'id': '36821', 'name': 'Баканас', 'gen': 'Баканаса', 'prep': 'Баканасе', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 44.81, 'lon': 76.25, 'elevation': 396, 'utcOffset': 5, 'founded': 1936, 'fallbackDiurnal': '36821', 'warmingProxy': '36870'},
    {'id': '36819', 'name': 'Айдарлы', 'gen': 'Айдарлы', 'prep': 'Айдарлы', 'group': 'Алматы и область', 'region': 'Алматинская область, Казахстан', 'lat': 44.19, 'lon': 75.83, 'elevation': 498, 'utcOffset': 5, 'founded': 1948, 'fallbackDiurnal': '36821', 'warmingProxy': '36870'},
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
                cap = max(220.0, p90 * 3.0)
                for y in out:
                    if out[y][m] is not None and (out[y][m] > cap or out[y][m] > 380.0):
                        out[y][m] = None
    return out


def parse_wmo_csv(path):
    if not os.path.exists(path):
        return None
    out = {}
    for line in open(path, encoding='utf-8', errors='replace'):
        parts = [p.strip() for p in line.split(',')]
        if len(parts) < 16:
            continue
        code, calc_name = parts[1], parts[2]
        if code == '5' and calc_name == 'Mean':
            try:
                out['tMean'] = [round(float(parts[4 + m]), 1) for m in range(12)]
            except ValueError:
                pass
        elif code == '3' and calc_name == 'Mean':
            try:
                out['tMax'] = [round(float(parts[4 + m]), 1) for m in range(12)]
            except ValueError:
                pass
        elif code == '4' and calc_name == 'Mean':
            try:
                out['tMin'] = [round(float(parts[4 + m]), 1) for m in range(12)]
            except ValueError:
                pass
        elif code == '1' and calc_name == 'Sum':
            try:
                out['precip'] = [round(float(parts[4 + m])) for m in range(12)]
            except ValueError:
                pass
    return out if out else None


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
    for sid in (
        '36948', '38353', '36934', '36911', '36927', '36944', '38358',
        '36870', '38341', '38345', '36982', '36953', '36821', '36905',
    ):
        gsod_cache[sid] = load_gsod_station(sid)
        if gsod_cache[sid]:
            print(f"GSOD {sid}: {gsod_cache[sid]['total_days']} days ({gsod_cache[sid]['years_span']})")

    # Warming deltas & reference histories for Issyk-Kul, Chuy, Jambyl, Almaty
    proxy_names = {
        '36934': 'Чолпон-Ата 36934',
        '38353': 'Бишкек 38353',
        '38341': 'Тараз 38341',
        '36870': 'Алматы 36870',
    }
    proxy_deltas = {}
    ref_hists_t = {}
    ref_hists_p = {}
    ref_t9120 = {}
    for pid in ('36934', '38353', '38341', '36870', '36948', '36982', '36821'):
        ht = parse_history_table(os.path.join(KG_DIR, f'hist_t_{pid}.html'), precip=False)
        hp = parse_history_table(os.path.join(KG_DIR, f'hist_p_{pid}.html'), precip=True)
        ref_hists_t[pid] = ht
        ref_hists_p[pid] = hp
        m61, _ = compute_period_mean(ht, 1961, 1990, fallback_all=False)
        m91, _ = compute_period_mean(ht, 1991, 2020, fallback_all=False)
        wmo_p = parse_wmo_csv(os.path.join(KG_DIR, f'wmo_{pid}.csv'))
        ref_t9120[pid] = wmo_p['tMean'] if (wmo_p and 'tMean' in wmo_p) else m91
        if all(v is not None for v in m61) and all(v is not None for v in m91):
            proxy_deltas[pid] = [round(b - a, 2) for a, b in zip(m61, m91)]
    # Fill Karakol 36948 1991-2020 estimate for height interpolation
    if any(v is None for v in ref_t9120['36948']):
        k61, _ = compute_period_mean(ref_hists_t['36948'], 1961, 1990, fallback_all=True)
        ref_t9120['36948'] = [round(k61[m] + proxy_deltas['36934'][m], 1) for m in range(12)]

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
        wmo_data = parse_wmo_csv(os.path.join(KG_DIR, f'wmo_{sid}.csv')) or {}
        wmo_t9120 = wmo_data.get('tMean')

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
        elif st.get('heightInterp'):
            low_id, high_id, w = st['heightInterp']
            t9120 = [round(ref_t9120[low_id][m] * (1 - w) + ref_t9120[high_id][m] * w, 1) for m in range(12)]
            label_9120 = '1991–2020* (высотная оценка Каракол–Тянь-Шань)'
        elif st.get('shortRef') and hist_t:
            ref_id = st['shortRef']
            ref_ht = ref_hists_t[ref_id]
            t9120 = []
            for m in range(12):
                diffs = [hist_t[y][m] - ref_ht[y][m] for y in hist_t if y in ref_ht and hist_t[y][m] is not None and ref_ht[y][m] is not None]
                avg_diff = sum(diffs) / len(diffs) if diffs else 0.0
                t9120.append(round(ref_t9120[ref_id][m] + avg_diff, 1))
            label_9120 = f'1991–2020* (приведение к {proxy_names[ref_id]})'
        else:
            base61, _ = compute_period_mean(hist_t, 1961, 1990, fallback_all=True)
            t9120 = [round(base61[m] + delta[m], 1) for m in range(12)]
            label_9120 = f'1991–2020* (оценка по тренду {proxy_names[st["warmingProxy"]]})'

        if n61 >= 15 and all(v is not None for v in t61_raw):
            t6190 = t61_raw
            label_6190 = f'1961–1990 (факт ст. {sid})'
        else:
            t6190 = [round(t9120[m] - delta[m], 1) for m in range(12)]
            label_6190 = '1961–1990* (расчёт от нормы ВМО)'

        # 2. Monthly precipitation normals (prefer 1991-2020 if >=12 yrs, else 1961-1990, else all available or heightInterp)
        p91_raw, pn91 = compute_period_mean(hist_p, 1991, 2020, fallback_all=False)
        p61_raw, pn61 = compute_period_mean(hist_p, 1961, 1990, fallback_all=False)
        p_all, pn_all = compute_period_mean(hist_p, 1880, 2025, fallback_all=True)

        if st.get('heightInterp') and pn_all < 5:
            low_id, high_id, w = st['heightInterp']
            p_low, _ = compute_period_mean(ref_hists_p[low_id], 1961, 1990, fallback_all=True)
            p_hi, _ = compute_period_mean(ref_hists_p[high_id], 1961, 1990, fallback_all=True)
            p6190 = [round((p_low[m] or 25) * (1 - w) + (p_hi[m] or 25) * w) for m in range(12)]
            p9120 = list(p6190)
        elif st.get('shortRef') and pn_all < 8:
            pref_id = st.get('precipRef', st['shortRef'])
            p_ref, _ = compute_period_mean(ref_hists_p[pref_id], 1961, 1990, fallback_all=True)
            p6190 = [round(p_ref[m] or 25) for m in range(12)]
            p9120 = list(p6190)
        else:
            p6190 = [round(p61_raw[m]) if (pn61 >= 12 and p61_raw[m] is not None) else round(p_all[m] or 25) for m in range(12)]
            if wmo_data.get('precip'):
                p9120 = wmo_data['precip']
            else:
                p9120 = [round(p91_raw[m]) if (pn91 >= 12 and p91_raw[m] is not None) else p6190[m] for m in range(12)]

        # 3. Diurnal Tmin/Tmax offsets & daily records
        own_gsod = gsod_cache.get(sid)
        diurnal_gsod = own_gsod or gsod_cache[st['fallbackDiurnal']]
        if wmo_data.get('tMin') and wmo_data.get('tMax'):
            tmin_9120 = wmo_data['tMin']
            tmax_9120 = wmo_data['tMax']
            min_off = [round(t9120[m] - tmin_9120[m], 2) for m in range(12)]
            max_off = [round(tmax_9120[m] - t9120[m], 2) for m in range(12)]
        else:
            min_off = diurnal_gsod['min_off']
            max_off = diurnal_gsod['max_off']
            tmin_9120 = [round(t9120[m] - min_off[m], 1) for m in range(12)]
            tmax_9120 = [round(t9120[m] + max_off[m], 1) for m in range(12)]

        tmin_6190 = [round(t6190[m] - min_off[m], 1) for m in range(12)]
        tmax_6190 = [round(t6190[m] + max_off[m], 1) for m in range(12)]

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
                'utcOffset': st['utcOffset'],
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
