#!/usr/bin/env python3
"""Распределение суточных средних по дням года из посуточной истории NOAA GSOD (raw/).

Разовая сборка: data/stations/<id>/dist.json. Для каждого дня берётся окно ±3 дня за все годы
и хранятся 21 квантиль (0, 5 … 100 %) в десятых долях градуса.
"""
import csv, glob, json, os
from collections import defaultdict
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    dirs = {os.path.basename(p): p for p in glob.glob(os.path.join(ROOT, 'raw', 'gsod_multi', '*'))}
    dirs['36948'] = os.path.join(ROOT, 'raw', 'gsod_36948')
    for sid, d in sorted(dirs.items()):
        days, years = defaultdict(list), set()
        for fn in sorted(glob.glob(os.path.join(d, '*.csv'))):
            for r in csv.DictReader(open(fn, encoding='utf-8', errors='replace')):
                t = float(r['TEMP'])
                if t > 9000: continue
                t = round((t - 32) * 5 / 9, 1)
                if not -50 <= t <= 45: continue
                days[r['DATE'][5:10]].append(t); years.add(int(r['DATE'][:4]))
        if not years or not os.path.isdir(os.path.join(ROOT, 'data', 'stations', sid)): continue
        out = {}
        for i in range(366):
            c = date(2024, 1, 1) + timedelta(i)
            v = sorted(t for k in range(-3, 4) for t in days.get((c + timedelta(k)).strftime('%m-%d'), []))
            if len(v) < 70: continue
            q = []
            for p in range(0, 101, 5):
                x = (len(v) - 1) * p / 100; a = int(x); b = min(a + 1, len(v) - 1)
                q.append(round((v[a] + (v[b] - v[a]) * (x - a)) * 10))
            out[c.strftime('%m-%d')] = q
        if len(out) < 360: print(sid, 'мало дней', len(out)); continue
        doc = dict(source='NOAA GSOD', from_=min(years), to=max(years), years=len(years), q=out)
        doc['from'] = doc.pop('from_')
        json.dump(doc, open(os.path.join(ROOT, 'data', 'stations', sid, 'dist.json'), 'w'), separators=(',', ':'))
        print(sid, min(years), max(years), len(years), 'лет', out['12-26'][0] / 10, out['12-26'][10] / 10, out['12-26'][20] / 10)


if __name__ == '__main__':
    main()
