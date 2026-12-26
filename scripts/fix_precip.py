#!/usr/bin/env python3
"""Осадки по месяцам из архива сроков вместо летописи. Запускается вручную, только стандартная библиотека.

Летопись и монитор pogodaiklimat.ru с начала 2023 по октябрь 2026 показывают нули у станций, которые
перешли с сумм за 06 и 18 UTC на 03 и 15 UTC. В архиве сроков (weather.php) эти осадки есть.
Скрипт считает месяцы тем же правилом, что и сборщик (aggregate_month), и правит climate.json:
history.precip, месяцы-рекордсмены по осадкам и пояснение precipNote. Сроки кэшируются в raw/weather/.
Если ночью или днём осадки по явлениям шли, а сумм нет, месяц становится пропуском: половина осадков хуже,
чем честное «нет данных». Так молчат Бишкек (часть 2023–2024) и днём Тоо-Ашуу и Суусамыр (с 2023).

  python3 scripts/fix_precip.py --fetch 2020 2026          только скачать
  python3 scripts/fix_precip.py --write 2022 2026          скачать недостающее и записать
  ... --station 38353 --station 38345                      по умолчанию эти две
"""
import argparse, calendar, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_data as u

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'raw', 'weather')
NOW = datetime.now(timezone.utc)
FULL = .8          # доля суток, в которые пришла сводка со сроком суммы
LOST = .7          # доля полусуток с осадками по явлениям, но без суммы: выше неё станция сумм не передаёт
HALF = (((0, 3), (3, 6)), ((6, 9, 12, 15), (15, 18)))     # ночь и день: сроки явлений, сроки суммы
# Опечатки источника: станция, срок UTC → верная сумма и пояснение для сайта
FIX = {('38353', '2025-03-08T03'): (4.7, 'За 8 марта 2025 года в источнике 47 мм, принято 4,7 мм: у соседних станций было 1–2 мм.')}
# Ложные нули летописи до 2022 года: в архиве за эти месяцы сумм нет (станет пропуском) или они есть (посчитаем)
Z16, Z18, Z20 = [(2015, 12)] + [(2016, m) for m in range(1, 7)], [(2018, 8), (2018, 9)], [(2020, 9)]
ZERO = {'36914': Z16 + [(2017, 2)] + Z18 + Z20, '38359': Z16 + Z18 + [(2018, 11)] + Z20, '38358': Z18 + Z20}
WET = re.compile(r'дожд|снег|морос|ливн|крупа', re.I)
GEN = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
MON = 'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split()


def terms(sid, y, m):
    """Сроки месяца: из кэша или с сайта. Идущий месяц не кэшируется."""
    p = os.path.join(CACHE, f'{sid}-{y}-{m:02d}.json')
    rows = []
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f: rows = json.load(f)
    if not rows or len(rows[0]) < 7:
        last = calendar.monthrange(y, m)[1]
        obs = u.parse_weather_html(u.fetch_html(f'https://www.pogodaiklimat.ru/weather.php?id={sid}&bday=1&fday={last}&amonth={m}&ayear={y}&bot=2'), y)
        rows = [[o['dt'].strftime('%Y-%m-%dT%H'), o['T'], o['Tmin'], o['Tmax'], o['R'], o['S'], o['phen']] for o in obs]
        if rows and (y, m) < (NOW.year, NOW.month):
            os.makedirs(CACHE, exist_ok=True)
            with open(p, 'w', encoding='utf-8') as f: json.dump(rows, f, separators=(',', ':'))
        time.sleep(.3)
    for q in rows: q[4] = FIX.get((sid, q[0]), (q[4],))[0]
    empty = dict.fromkeys(('Td', 'rh', 'wspd', 'P', 'Po', 'R24'))
    return [dict(empty, wdir='', vis='', cloud='', dt=datetime.strptime(a, '%Y-%m-%dT%H').replace(tzinfo=timezone.utc), T=t, Tmin=n, Tmax=x, R=r, S=s, phen=w) for a, t, n, x, r, s, w in rows]


def month_sum(sid, y, m):
    """Сумма месяца тем же правилом, что у сборщика, или None, если сводок нет"""
    prev = datetime(y, m, 1, tzinfo=timezone.utc) - timedelta(days=1)
    obs = sorted(terms(sid, prev.year, prev.month)[-24:] + terms(sid, y, m), key=lambda o: o['dt'])
    if not any(o['dt'].month == m for o in obs): return None
    return u.aggregate_month(sid, y, m, obs, NOW)[0]['summary']['precip']


def partial(sid, months):
    """Месяцы, где суммы неполные: мало сводок или станция не передаёт ночные либо дневные суммы"""
    lost, out = [False, False], set()
    for y, m in months:
        own = [o for o in terms(sid, y, m) if o['dt'].month == m]; n = calendar.monthrange(y, m)[1]
        for i, (seen, due) in enumerate(HALF):
            days = lambda hours, ok: {o['dt'].day for o in own if o['dt'].hour in hours and ok(o)}
            wet, got = days(seen, lambda o: WET.search(o['phen'] or '')), days(due, lambda o: o['R'] is not None)
            if len(days(due, lambda o: o['T'] is not None)) < n * FULL: out.add((y, m)); continue
            if len(wet) >= 3: lost[i] = len(wet - got) >= len(wet) * LOST
            elif got: continue                     # осадков почти не было, но суммы приходят
            if lost[i]: out.add((y, m))
    return out


def extremes(cl):
    """Самый сухой и самый мокрый месяц заново по всей летописи"""
    for r in cl['monthlyRecords']:
        v = [(a[r['month'] - 1], int(y)) for y, a in cl['history']['precip'].items() if len(a) >= r['month'] and a[r['month'] - 1] is not None]
        if v:
            lo, hi = min(v), max(v, key=lambda q: (q[0], -q[1]))
            for k, (x, y) in (('driestMonth', lo), ('wettestMonth', hi)):
                if (r[k]['value'], r[k]['year']) not in v or r[k]['value'] != x: r[k] = {'value': x, 'year': y}   # при равенстве год не меняем


def spans(months):
    """«февраль–август 2023, декабрь 2023 – апрель 2024» из списка месяцев"""
    runs = []
    for y, m in months:
        if runs and (y * 12 + m) - (runs[-1][1][0] * 12 + runs[-1][1][1]) == 1: runs[-1][1] = (y, m)
        else: runs.append([(y, m), (y, m)])
    one = lambda a, b: f'{MON[a[1] - 1]} {a[0]}' if a == b else f'{MON[a[1] - 1]}–{MON[b[1] - 1]} {b[0]}' if a[0] == b[0] else f'{MON[a[1] - 1]} {a[0]} – {MON[b[1] - 1]} {b[0]}'
    return ', '.join(one(*r) for r in runs)


def note(gaps, blank, found):
    t = f' Пропуск: {spans(gaps)}. В эти месяцы станция передавала не все суммы.' if gaps else ''
    if blank: t += f' Нули источника за {spans(blank)} тоже заменены пропуском.'
    if found: t += f' Посчитано по архиву вместо нуля: {spans(found)}.'
    return t


def main():
    a = argparse.ArgumentParser(); a.add_argument('y0', type=int); a.add_argument('y1', type=int)
    a.add_argument('--station', action='append'); a.add_argument('--fetch', action='store_true'); a.add_argument('--write', action='store_true')
    a = a.parse_args(); ids = a.station or ['38353', '38345']
    months = [(y, m) for y in range(a.y0, a.y1 + 1) for m in range(1, 13) if (y, m) < (NOW.year, NOW.month)]
    need = {(s, y, m) for s in ids for y, m in months} | {(s, a.y0 - 1, 12) for s in ids}
    with ThreadPoolExecutor(4) as ex: got = list(ex.map(lambda q: (q, len(terms(*q))), sorted(need)))
    print('месяцев со сроками: %d из %d' % (sum(n > 0 for _, n in got), len(got)))
    if a.fetch: return
    for s in ids:
        p = os.path.join(ROOT, 'data', 'stations', s, 'climate.json')
        with open(p, encoding='utf-8') as f: raw = f.read()
        cl = json.loads(raw); H = cl['history']['precip']
        gaps, bad = [], partial(s, months)
        with open(os.path.join(ROOT, 'data', 'stations', s, 'index.json'), encoding='utf-8') as f: own = min((q['year'], q['month']) for q in json.load(f)['months'])     # с этого месяца сводки собирает сайт
        for y in range(a.y0, a.y1 + 1):
            old = (H.get(str(y)) or [None] * 12)[:]; new = old[:]; out = []
            for m in range(1, 13):
                if (y, m) not in months: continue
                v, o = month_sum(s, y, m), old[m - 1]
                new[m - 1] = v if (y, m) not in bad else o if o and v is not None and o > v + 1 else None     # летопись полнее архива
                if new[m - 1] is None and (y, m) < own: gaps.append((y, m))
                out.append('%s→%s%s' % (o, new[m - 1], '' if (y, m) not in bad else ' (в архиве %s)' % v))
            H[str(y)] = new; print(s, y, ' | '.join(out))
        blank, found = [], []
        for y, m in ZERO.get(s, []):
            v = None if partial(s, [(y, m)]) else month_sum(s, y, m)
            print(s, f'{y}-{m:02d}', 'был ноль или пропуск:', H[str(y)][m - 1], '→', v); H[str(y)][m - 1] = v; (blank if v is None else found).append((y, m))
        if a.write:
            cl['precipNote'] = f'Осадки за {a.y0}–{a.y1} годы посчитаны по срокам из архива погоды: в летописи источника они потеряны.' + note(gaps, blank, found) + (f' С {GEN[own[1] - 1]} {own[0]} года показаны только ночные суммы: дневные станция не передаёт, поэтому месяцы занижены.' if months[-1] in bad else '') + ''.join(' ' + x for (i, d), (_, x) in FIX.items() if i == s and a.y0 <= int(d[:4]) <= a.y1)
            extremes(cl); cl['history']['precip'] = {k: H[k] for k in sorted(H, key=int)}
            with open(p, 'w', encoding='utf-8') as f: json.dump(cl, f, ensure_ascii=False, separators=(',', ':'))
            print(s, 'записано')


if __name__ == '__main__':
    main()
