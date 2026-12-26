#!/usr/bin/env python3
"""Сводка всей сети для сайта: data/network.json, data/stats.json и data/season.json. Только стандартная библиотека.

Вызывается сборщиком update_data.py после каждого обновления. Список станций берётся из папок
data/stations/*, поэтому новая станция (ВМО или АМС) появляется на рельефе, в списке, на карте
и в статистике сама: высота и место на панораме считаются один раз и хранятся в data/relief.json.
"""
import glob, json, math, os, struct, sys, urllib.request, zlib
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
ST = os.path.join(DATA, 'stations')
REGION = {'Бишкек и Чуй': 'Чуй и Бишкек', 'Жамбыл (юг)': 'Жамбыл', 'Алматы и область': 'Алматы'}
ISO = '%Y-%m-%dT%H:%MZ'
SLOTS = 17


def load(p, default=None):
    try:
        with open(p, encoding='utf-8') as f: return json.load(f)
    except (OSError, ValueError):
        return default


def save(p, doc, **kw):
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: json.dump(doc, f, ensure_ascii=False, **(kw or {'separators': (',', ':')}))
    os.replace(tmp, p)


def r1(v): return None if v is None else math.floor(v * 10 + .5) / 10
def mean(v): return sum(v) / len(v) if v else None


# ---------- место станции на панораме ----------
def png_rgb(b):
    """Минимальный декодер PNG 8 бит RGB/RGBA без чересстрочности."""
    pos, idat = 8, b''
    while pos < len(b):
        n, kind = struct.unpack('>I4s', b[pos:pos + 8]); body = b[pos + 8:pos + 8 + n]; pos += 12 + n
        if kind == b'IHDR': w, h, depth, ctype, _, _, inter = struct.unpack('>IIBBBBB', body)
        elif kind == b'IDAT': idat += body
    bpp = {2: 3, 6: 4}.get(ctype)
    if depth != 8 or inter or not bpp: raise ValueError('неподдерживаемый PNG')
    raw, rows, prev, st = zlib.decompress(idat), [], bytearray(w * bpp), w * bpp
    for y in range(h):
        f = raw[y * (st + 1)]; line = bytearray(raw[y * (st + 1) + 1:(y + 1) * (st + 1)])
        for i in range(st):
            a = line[i - bpp] if i >= bpp else 0; u = prev[i]; c = prev[i - bpp] if i >= bpp else 0
            if f == 1: line[i] = (line[i] + a) & 255
            elif f == 2: line[i] = (line[i] + u) & 255
            elif f == 3: line[i] = (line[i] + (a + u) // 2) & 255
            elif f == 4:
                p = a + u - c; pa, pu, pc = abs(p - a), abs(p - u), abs(p - c)
                line[i] = (line[i] + (a if pa <= pu and pa <= pc else u if pu <= pc else c)) & 255
        rows.append(line); prev = line
    return w, h, bpp, rows


_tiles = {}
def ground(lat, lon, z=8):
    """Высота точки и сглаженная высота вокруг неё, метры."""
    n = 2 ** z; x = (lon + 180) / 360 * n; y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    key = (z, int(x), int(y))
    if key not in _tiles:
        cached = os.path.join(ROOT, 'raw', 'dem', '%d_%d_%d.png' % key)
        if os.path.exists(cached): b = open(cached, 'rb').read()
        else:
            with urllib.request.urlopen('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % key, timeout=25) as r: b = r.read()
        _tiles[key] = png_rgb(b)
    w, h, bpp, rows = _tiles[key]; cx, cy = int((x % 1) * w), int((y % 1) * h)
    def at(i, j):
        i, j = min(max(i, 0), w - 1) * bpp, min(max(j, 0), h - 1); q = rows[j]
        return q[i] * 256 + q[i + 1] + q[i + 2] / 256 - 32768
    return at(cx, cy), mean([at(cx + i, cy + j) for i in range(-3, 4) for j in range(-3, 4)])


def project(c, lat, lon, h):
    d = (lat - c['la0']) / (c['la1'] - c['la0']); s = c['s0'] + (c['s1'] - c['s0']) * d
    u = 1 - (lon - c['lo0']) / (c['lo1'] - c['lo0']); q = max(0., 1 - d)
    y = c['b0'] - (c['b0'] - c['top']) * (1 - q ** c['p']) - max(h, 300) * c['ex'] * (1.15 - .15 * d)
    return round(.5 + (u - .5) * s, 4), round(y, 4)


def site(rel, st):
    k = '%s,%s' % (st['lat'], st['lon']); s = rel['sites'].get(st['id'])
    if s and s['at'] == k: return s
    try:
        e, h = ground(st['lat'], st['lon'])
    except Exception as err:                       # нет связи: поставим по паспортной высоте, уточним в другой раз
        print('  [warn] высота %s: %s' % (st['id'], err), file=sys.stderr)
        e = h = st.get('elevation') or 1500; x, y = project(rel['camera'], st['lat'], st['lon'], h)
        return dict(at='', x=x, y=y, elev=round(e / 10) * 10)
    x, y = project(rel['camera'], st['lat'], st['lon'], h)
    rel['sites'][st['id']] = s = dict(at=k, x=x, y=y, elev=round(e / 10) * 10); rel['_new'] = True
    return s


# ---------- проверка исходных сводок ----------
def check(it, season):
    """dry: месяцы, когда станция не передавала осадки (True, если не передаёт никогда); doubt: крайние значения, которым противоречат сроки."""
    st, n = it['st'], it['cl']['normals']; aws = st['id'].startswith('aws-'); n = (n.get('1991-2020') or n.get('1961-1990') or {}); arch, rain = {}, {}
    for f in sorted(glob.glob(os.path.join(it['dir'], 'archive', '*.json'))):
        k = os.path.basename(f)[:7]; arch[k] = (load(f) or {'rows': []})['rows']; rain[k] = sum(1 for x in arch[k] if x[12] is not None)
    if not any(rain.values()): it['dry'] = True
    else:                                          # в сухой месяц пустое поле значит «осадков не было», поэтому смотрим на норму
        it['dry'] = [k for k in rain if not rain[k] and len({x[0][:10] for x in arch[k]}) >= 20 and ((n.get('monthly') or {}).get('precip') or [0] * 12)[int(k[5:]) - 1] >= 12]
    it['doubt'], it['bad'], it['spike'] = {}, set(), set()
    if aws: return
    rows = sorted((datetime.strptime(x[0], '%Y-%m-%dT%H:%MZ'), x[6], x[7]) for k in arch for x in arch[k] if x[6] is not None); good = []
    for i, (u, v, td) in enumerate(rows):
        a = [rows[j][1] for j in (i - 1, i + 1) if 0 <= j < len(rows) and abs((rows[j][0] - u).total_seconds()) <= 4 * 3600]
        if (td is not None and v < td - 1 and a and min(a) - v > 6) or (len(a) == 2 and (min(a) - v > 14 or v - max(a) > 14)): it['bad'].add((u + timedelta(hours=6)).strftime('%Y-%m-%d')); it['spike'].add(u)
        else: good.append((u, v))
    for f in sorted(glob.glob(os.path.join(it['dir'], 'months', '*.json'))):
        k = os.path.basename(f)[:7]
        if k < season: continue
        for x in (load(f) or {'days': []})['days']:
            d = datetime.strptime('%s-%02d' % (k, x['day']), '%Y-%m-%d'); v = [q for u, q in good if d - timedelta(hours=9) <= u <= d + timedelta(hours=18)]
            if len(v) < 7: continue
            if x.get('tMin') is not None and min(v) - x['tMin'] > 9: it['doubt'][d.strftime('%Y-%m-%d')] = 'min'
            elif x.get('tMax') is not None and x['tMax'] - max(v) > 9: it['doubt'][d.strftime('%Y-%m-%d')] = 'max'


def dry(it, k): return it['dry'] is True or k in it['dry']


# ---------- статистика ----------
def percentile(q, t):
    v = t * 10
    if v <= q[0]: return 0
    if v >= q[-1]: return 100
    i = max(j for j in range(len(q)) if q[j] <= v); b = q[i + 1] if i + 1 < len(q) else q[i]
    return round((i + ((v - q[i]) / (b - q[i]) if b > q[i] else 0)) * 5, 1)


def previous_record(cl, ix, md, kind, year, doubt=None):
    """Рекорд даты без значения года year (None: действующий рекорд). То же правило в app/js/data.js, record."""
    g = (cl.get('dailyRecords') or {}).get(md) or {}; m = (ix.get('modernDailyRecords') or {}).get(md) or {}
    v, y = g.get(kind), g.get(kind + 'Year')
    for k in (kind + 'Prev', kind):
        x, xy = m.get(k), m.get(k + 'Year')
        if x is None or xy == year or (doubt or {}).get('%s-%s' % (xy, md)) == kind: continue
        if v is None or (x < v if kind == 'min' else x > v): v, y = x, xy
    return v, y


def stats(items, now):
    loc = now + timedelta(hours=6); ym = loc.strftime('%Y-%m')
    if loc.day < 3: ym = (loc.replace(day=1) - timedelta(days=1)).strftime('%Y-%m')
    season = '%d-09' % (loc.year if loc.month >= 9 else loc.year - 1); year, mon = map(int, ym.split('-')); months, records, unusual, daily, table = [], [], [], {}, {}
    for it in items:
        st, cl, ix, d = it['st'], it['cl'], it['ix'], it['dir']; n = cl['normals'].get('1991-2020') or cl['normals'].get('1961-1990'); aws = st['id'].startswith('aws-')
        for f in sorted(glob.glob(os.path.join(d, 'months', '*.json'))):
            doc = load(f) or {'days': []}
            for x in doc['days']:
                if x.get('tMean') is not None and not aws and not x.get('partial'): daily.setdefault('%s-%02d' % (os.path.basename(f)[:7], x['day']), {})[st['id']] = x['tMean']
            k = os.path.basename(f)[:7]
            if k >= season and doc['days']: table.setdefault(k, []).append(row(it, doc, k, n, aws))
            for x in doc['days'] if not aws and k >= season else []:        # побитые суточные рекорды
                md = '%s-%02d' % (k[5:], x['day']); cnt = ((cl.get('dailyRecords') or {}).get(md) or {}).get('n') or 0
                for kind, fld in (('min', 'tMin'), ('max', 'tMax')):
                    pv, py = previous_record(cl, ix, md, kind, int(k[:4]), it['doubt']); v = x.get(fld)
                    if it['doubt'].get('%s-%02d' % (k, x['day'])) == kind: continue
                    if v is not None and pv is not None and cnt >= 20 and (v < pv if kind == 'min' else v > pv):
                        records.append(dict(id=st['id'], date='%s-%02d' % (k, x['day']), kind=kind, v=v, prev=pv, prevYear=py))
        doc = load(os.path.join(d, 'months', ym + '.json'))
        if not doc or not doc['days']: continue
        an, s = [], doc['summary']
        for x in doc['days']:
            nm = n['daily']['tMean'].get('%02d-%02d' % (mon, x['day']))
            if x.get('tMean') is not None and nm is not None: an.append(r1(x['tMean'] - nm))
        if not aws and an and s.get('tMean') is not None:
            nt, np_ = n['monthly']['tMean'][mon - 1], n['monthly']['precip'][mon - 1]
            a = r1(s['tMean'] - nt) if s.get('complete') and nt is not None else r1(mean(an)); rank = None
            hist = {int(y): v[mon - 1] for y, v in (cl['history'].get('temp') or {}).items() if v[mon - 1] is not None and int(y) != year}
            if len(hist) >= 30 and nt is not None:
                est = nt + a; rank = dict(cold=1 + sum(v < est for v in hist.values()), warm=1 + sum(v > est for v in hist.values()), of=len(hist) + 1, since=min(hist))
            months.append(dict(id=st['id'], t=s['tMean'], an=a, days=s['daysCount'], p=None if dry(it, ym) else s.get('precip'), pn=np_, rank=rank))
        dist = load(os.path.join(d, 'dist.json'))
        full = [x for x in doc['days'] if x.get('tMean') is not None and not x.get('partial') and (x.get('obs') or 0) >= 7]
        if dist and full:
            x = full[-1]; q = dist['q'].get('%02d-%02d' % (mon, x['day']))
            if q: unusual.append(dict(id=st['id'], date='%s-%02d' % (ym, x['day']), t=x['tMean'], pct=percentile(q, x['tMean']), med=q[10] / 10, lo=q[2] / 10, hi=q[18] / 10, since=dist['from'], years=dist['years']))
    # Инверсия: горные станции северного склона против равнины к северу от хребтов
    north = [i['st'] for i in items if not i['st']['id'].startswith('aws-') and i['st']['lat'] > 42.3]
    low = [s['id'] for s in north if s['elevation'] < 900]; high = [s['id'] for s in north if s['elevation'] > 2100]
    start = season + '-01'; inv = []
    for k in sorted(daily):
        a = [daily[k][i] for i in low if i in daily[k]]; b = [daily[k][i] for i in high if i in daily[k]]
        if k >= start and len(a) >= max(3, len(low) * .6) and len(b) >= max(2, len(high) * .6): inv.append([k, r1(mean(a)), r1(mean(b))])
    # Ряд потепления: среднее отклонение станций от нормы 1961–1990
    ys = {}
    for it in items:
        n = it['cl']['normals'].get('1961-1990')
        if not n or it['st']['id'].startswith('aws-'): continue
        tm = {int(y): list(v) for y, v in (it['cl']['history'].get('temp') or {}).items()}
        for m in it['ix'].get('months', []):
            if m['complete'] and m['tMean'] is not None: tm.setdefault(m['year'], [None] * 12); tm[m['year']][m['month'] - 1] = m['tMean'] if tm[m['year']][m['month'] - 1] is None else tm[m['year']][m['month'] - 1]
        for y, v in tm.items():
            a = [t - q for t, q in zip(v, n['monthly']['tMean']) if t is not None and q is not None]
            if len(a) == 12 or (y == loc.year and len(a) == loc.month - 1 and a): ys.setdefault(y, []).append(mean(a))     # текущий год: сколько месяцев закончилось
    stripes = [[y, round(mean(v), 2), len(v)] for y, v in sorted(ys.items()) if len(v) >= 3]
    records.sort(key=lambda r: (r['date'], r['id']))
    return dict(generated=now.strftime(ISO), month=ym, season=season, months=months, table=table, records=records, unusual=unusual,
                inversion=dict(low=low, high=high, days=inv), stripes=dict(base='1961-1990', years=stripes, partial=loc.month - 1))



def row(it, doc, k, n, aws):
    """Строка таблицы «все станции за месяц»: те же правила, что на странице станции."""
    y, m = map(int, k.split('-')); s = doc['summary']
    def ab(kind, fld, fn):
        v = [(x[fld], x['day']) for x in doc['days'] if x.get(fld) is not None and it['doubt'].get('%s-%02d' % (k, x['day'])) != kind]
        return list(fn(v, key=lambda q: (q[0], -q[1] if fn is max else q[1]))) if v else [None, None]
    a = None
    if not aws and s.get('tMean') is not None:
        nt = n['monthly']['tMean'][m - 1]
        if s.get('complete') and nt is not None: a = r1(s['tMean'] - nt)
        else:
            v = [r1(x['tMean'] - n['daily']['tMean']['%02d-%02d' % (m, x['day'])]) for x in doc['days'] if x.get('tMean') is not None and n['daily']['tMean'].get('%02d-%02d' % (m, x['day'])) is not None]
            a = r1(mean(v))
    return [it['st']['id'], s.get('tMean'), a, s['daysCount'], None if dry(it, k) else s.get('precip'), None if aws else n['monthly']['precip'][m - 1]] + ab('min', 'tMin', min) + ab('max', 'tMax', max)


def season(items, now):
    """Сутки с 1 сентября, годовые отклонения и рекорды сегодняшней даты: из них сайт считает сводку любой области.
    Температуры и осадки в десятых долях. Идущие сутки не входят, поэтому файл меняется раз-два в день."""
    loc = now + timedelta(hours=6); y0 = loc.year if loc.month >= 9 else loc.year - 1; start = datetime(y0, 9, 1); md = loc.strftime('%m-%d'); st, last = {}, 0
    for it in items:
        cl, ix, sid = it['cl'], it['ix'], it['st']['id']; aws = sid.startswith('aws-'); n = cl['normals'].get('1991-2020') or cl['normals'].get('1961-1990'); d = {}
        for f in sorted(glob.glob(os.path.join(it['dir'], 'months', '*.json'))):
            k = os.path.basename(f)[:7]
            if k < start.strftime('%Y-%m'): continue
            for x in (load(f) or {'days': []})['days']:
                if x.get('tMean') is None or x.get('partial'): continue
                i = (datetime.strptime('%s-%02d' % (k, x['day']), '%Y-%m-%d') - start).days; nm = None if aws else n['daily']['tMean'].get('%s-%02d' % (k[5:], x['day']))
                q = '%s-%02d' % (k, x['day']); no = it['doubt'].get(q)
                d[i] = [None if q in it['bad'] else x['tMean'], None if no == 'min' else x.get('tMin'), None if no == 'max' else x.get('tMax'), None if dry(it, k) else x.get('precip'), nm, x.get('snow')]; last = max(last, i)
        o = {q: [None if i not in d or d[i][j] is None else int(math.floor(d[i][j] * (1 if q == 's' else 10) + .5)) for i in range(max(d) + 1)] if d else [] for j, q in enumerate(('t', 'lo', 'hi', 'p', 'n', 's'))}
        for q in ('n', 's', 'p'):
            if not any(v is not None for v in o[q]): del o[q]
        if not aws:
            b = cl['normals'].get('1961-1990'); tm = {int(y): list(v) for y, v in (cl['history'].get('temp') or {}).items()}; ys = {}
            for m in ix.get('months', []):
                if m['complete'] and m['tMean'] is not None:
                    v = tm.setdefault(m['year'], [None] * 12)
                    if v[m['month'] - 1] is None: v[m['month'] - 1] = m['tMean']
            for y, v in tm.items():
                a = [t - q for t, q in zip(v, b['monthly']['tMean']) if t is not None and q is not None] if b else []
                if len(a) == 12 or (y == loc.year and len(a) == loc.month - 1 and a): ys[y] = round(mean(a), 2)
            if ys: o['y0'] = min(ys); o['y'] = [ys.get(y) for y in range(min(ys), max(ys) + 1)]
            r = [previous_record(cl, ix, md, k, None, it['doubt']) for k in ('min', 'max')]
            if r[0][0] is not None and r[1][0] is not None and (((cl.get('dailyRecords') or {}).get(md) or {}).get('n') or 0) >= 10: o['day'] = [r[0][0], r[0][1], r[1][0], r[1][1], n['daily']['tMean'].get(md)]
        st[sid] = o
    return dict(start=start.strftime('%Y-%m-%d'), days=last + 1, today=md, partial=loc.month - 1, st=st)


def build(now=None):
    now = now or datetime.now(timezone.utc); rel = load(os.path.join(DATA, 'relief.json'))
    if not rel: raise RuntimeError('нет data/relief.json: запустите scripts/build_relief.py')
    cur = {s['id']: s for s in (load(os.path.join(DATA, 'aws', 'current.json')) or {'stations': []})['stations']}
    cat = {s['id']: s for s in (load(os.path.join(DATA, 'stations.json')) or {'stations': []})['stations']}
    base = now.replace(minute=0, second=0, microsecond=0, tzinfo=None); base -= timedelta(hours=base.hour % 3)
    slots = [base - timedelta(hours=3 * i) for i in range(SLOTS - 1, -1, -1)]; keys = sorted({s.strftime('%Y-%m') for s in slots})
    items, net = [], []; loc = now + timedelta(hours=6); season0 = '%d-09' % (loc.year if loc.month >= 9 else loc.year - 1)
    for d in sorted(glob.glob(os.path.join(ST, '*'))):
        cl, ix = load(os.path.join(d, 'climate.json')), load(os.path.join(d, 'index.json'))
        if not cl or not ix: continue
        st = cl['station']; aws = st['id'].startswith('aws-'); items.append(dict(st=st, cl=cl, ix=ix, dir=d)); s = site(rel, st); obs = []; check(items[-1], season0)
        for k in keys:
            for r in (load(os.path.join(d, 'archive', k + '.json')) or {'rows': []})['rows']:
                if r[6] is not None and datetime.strptime(r[0], ISO) not in items[-1]['spike']: obs.append((datetime.strptime(r[0], ISO), r[6]))
        ser = []
        for sl in slots:
            near = [(abs((a - sl).total_seconds()), v) for a, v in obs if abs((a - sl).total_seconds()) <= 5400]
            ser.append(min(near)[1] if near else None)
        lo = (cat.get(st['id']) or {}).get('latestObs') or ix.get('latestObs'); el = st.get('elevation')
        net.append(dict(id=st['id'], name=st['name'], type='aws' if aws else 'wmo', region=REGION.get(st['group'], st['group']), country='kz' if (st.get('utcOffset') or 6) == 5 else 'kg', lat=st['lat'], lon=st['lon'],
                        elev=el if el is not None else s['elev'], elevApprox=el is None, x=s['x'], y=s['y'], tz=st.get('utcOffset') or 6,
                        since=int(cl['historySpanT'][:4]) if not aws and (cl.get('historySpanT') or '')[:4].isdigit() else None, founded=st.get('founded'), years=len(cl['history'].get('temp') or {}), dist=os.path.exists(os.path.join(d, 'dist.json')),
                        full=st.get('fullName') if aws else None, count=(cur.get(st['id']) or {}).get('archiveCount'), last=lo and {k: lo.get(k) for k in ('utc', 'local', 'T', 'wdir', 'wspd', 'cloud', 'phen', 'Po', 'S')}, t=ser))
        for k in ('dry', 'doubt'):
            if items[-1][k]: net[-1][k] = items[-1][k]
        if net[-1]['last'] and st['id'] in cur: net[-1]['last'].update({k: cur[st['id']].get(k) for k in ('rh', 'precip', 'todayMin', 'todayMax')})
    if rel.pop('_new', None): save(os.path.join(DATA, 'relief.json'), rel, indent=1)
    save(os.path.join(DATA, 'network.json'), dict(generated=now.strftime(ISO), slots=[s.strftime(ISO) for s in slots], aspect=rel['aspect'], stations=net))
    s = stats(items, now); save(os.path.join(DATA, 'stats.json'), s)
    q, p = season(items, now), os.path.join(DATA, 'season.json')
    if q != load(p): save(p, q)
    off = [n['name'] for n in net if not (0 < n['x'] < 1 and 0 < n['y'] < 1)]
    print('Сводка сети: %d станций, рекордов с %s: %d, дней с инверсией: %d%s' % (len(net), s['season'], len(s['records']), sum(h > l for _, l, h in s['inversion']['days']), ', вне панорамы: ' + ', '.join(off) if off else ''))
    return net


if __name__ == '__main__':
    build()
