#!/usr/bin/env python3
"""
Auto-updater for Karakol Climate Monitor (WMO 36948).
Zero external dependencies — pure Python 3 standard library.

Fetches raw 3-hourly synoptic observations from pogodaiklimat.ru/weather.php?id=36948,
aggregates them into exact UTC+6 meteorological days (matching pogodaiklimat's monitor
algorithm for Kyrgyzstan), and writes:
  - data/months/YYYY-MM.json
  - data/index.json

Usage:
  python3 scripts/update_data.py              # Update current month (+ prev month on days 1-3)
  python3 scripts/update_data.py --all        # Backfill 2026-09 .. current month
  python3 scripts/update_data.py --month 2026-11
"""
import argparse
import calendar
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

STATION_ID = '36948'
UTC_OFFSET = timezone(timedelta(hours=6))  # Asia/Bishkek (UTC+6)
START_YEAR = 2026
START_MONTH = 9

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
MONTHS_DIR = os.path.join(DATA_DIR, 'months')

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (compatible; KarakolClimateMonitor/1.0; +https://github.com/)',
    'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ru-RU,ru;q=0.9',
}


def fetch_html(url, timeout=25):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode('utf-8', errors='replace')


def parse_float(s):
    s = s.strip().replace('+', '').replace(',', '.')
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_weather_html(html, default_year):
    """
    Parses pogodaiklimat.ru/weather.php HTML into a list of synoptic observation dicts.
    Handles year rollover (e.g. Dec 31 -> Jan 1 in the 7-day rolling feed).
    """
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

    # Detect Dec->Jan rollover in a rolling 7-day feed
    months_seen = {x[0] for x in raw_items}
    has_rollover = (12 in months_seen and 1 in months_seen)

    obs = []
    for mm, dd, hr, c1 in raw_items:
        yr = default_year
        if has_rollover and mm == 12:
            yr = default_year - 1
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
            'Po': parse_float(c1[12]),
            'Tmin': parse_float(c1[13]),
            'Tmax': parse_float(c1[14]),
            'R': parse_float(c1[15]),
            'R24': parse_float(c1[16]),
            'S': parse_float(c1[17]),
        })
    return obs


def fetch_month_raw_obs(year, month, now_utc):
    """
    Fetches raw synoptic observations for (year, month) plus the tail of the previous
    month (last 2 days, needed for the 18:00/21:00 UTC boundary of day 1).
    """
    last_day = calendar.monthrange(year, month)[1]
    is_current = (year == now_utc.year and month == now_utc.month)
    now_local = now_utc.astimezone(UTC_OFFSET)
    is_current_local = (year == now_local.year and month == now_local.month)

    by_dt = {}

    def ingest(items):
        for o in items:
            by_dt[o['dt']] = o

    # 1. Main month archive query
    if is_current:
        fday = min(last_day, now_utc.day)
    else:
        fday = last_day
    if fday >= 1:
        url = (
            f'https://www.pogodaiklimat.ru/weather.php?id={STATION_ID}'
            f'&bday=1&fday={fday}&amonth={month}&ayear={year}&bot=2'
        )
        try:
            ingest(parse_weather_html(fetch_html(url), year))
        except Exception as e:
            print(f'  [warn] archive fetch failed ({year}-{month:02d}): {e}', file=sys.stderr)

    # 2. If current month (in UTC or Bishkek time), also fetch the rolling latest 7-day feed
    if is_current or is_current_local:
        url_latest = f'https://www.pogodaiklimat.ru/weather.php?id={STATION_ID}'
        try:
            ingest(parse_weather_html(fetch_html(url_latest), now_utc.year))
        except Exception as e:
            print(f'  [warn] latest feed fetch failed: {e}', file=sys.stderr)

    # 3. Previous month's last 2 days for day-1 18:00/21:00 UTC boundary
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    prev_last = calendar.monthrange(prev_year, prev_month)[1]
    url_prev = (
        f'https://www.pogodaiklimat.ru/weather.php?id={STATION_ID}'
        f'&bday={prev_last - 1}&fday={prev_last}&amonth={prev_month}&ayear={prev_year}&bot=2'
    )
    try:
        ingest(parse_weather_html(fetch_html(url_prev), prev_year))
    except Exception as e:
        print(f'  [warn] prev-tail fetch failed ({prev_year}-{prev_month:02d}): {e}', file=sys.stderr)

    return sorted(by_dt.values(), key=lambda x: x['dt'])


def aggregate_month(year, month, obs, now_utc):
    """
    Aggregates raw UTC synoptic observations into UTC+6 meteorological days:
      - Synoptic window for day D: [18:00 UTC D-1 .. 15:00 UTC D] (00:00..21:00 local)
      - Night Tmin: min(window T, Tmin reported at 03/06 UTC D)
      - Day Tmax:   max(window T, Tmax reported at 15/18 UTC D)
      - Precip R:   first non-null R at 03/06 UTC D + first non-null R at 15/18 UTC D
    """
    last_day = calendar.monthrange(year, month)[1]
    now_local = now_utc.astimezone(UTC_OFFSET)
    is_current_month = (year == now_local.year and month == now_local.month)
    max_day = min(last_day, now_local.day) if is_current_month else last_day

    days = []
    valid_avgs = []
    valid_mins = []
    valid_maxs = []
    total_precip = 0.0

    for day in range(1, max_day + 1):
        d0_utc = datetime(year, month, day, 0, tzinfo=timezone.utc)
        win_start = d0_utc - timedelta(hours=6)   # 18:00 UTC prev day = 00:00 local
        win_end = d0_utc + timedelta(hours=15)    # 15:00 UTC cur day  = 21:00 local

        sub = [o for o in obs if win_start <= o['dt'] <= win_end]
        ts = [o['T'] for o in sub if o['T'] is not None]

        same_day = [o for o in obs if o['dt'].year == year and o['dt'].month == month and o['dt'].day == day]
        tmins = list(ts) + [o['Tmin'] for o in same_day if o['dt'].hour in (3, 6) and o['Tmin'] is not None]
        tmaxs = list(ts) + [o['Tmax'] for o in same_day if o['dt'].hour in (15, 18) and o['Tmax'] is not None]

        r_night = [o['R'] for o in same_day if o['dt'].hour in (3, 6) and o['R'] is not None]
        r_day = [o['R'] for o in same_day if o['dt'].hour in (15, 18) and o['R'] is not None]
        r_sum = round((r_night[0] if r_night else 0.0) + (r_day[0] if r_day else 0.0), 1)

        snow_vals = [o['S'] for o in same_day if o['S'] is not None]
        snow = round(max(snow_vals), 1) if snow_vals else None

        is_partial = is_current_month and day == now_local.day and now_utc < win_end

        if not ts and not tmins and not tmaxs:
            days.append({
                'day': day,
                'tMin': None,
                'tMean': None,
                'tMax': None,
                'precip': None,
                'snow': snow,
                'obs': 0,
                'partial': is_partial,
            })
            continue

        t_min = round(min(tmins), 1) if tmins else None
        t_mean = round(sum(ts) / len(ts), 1) if ts else None
        t_max = round(max(tmaxs), 1) if tmaxs else None

        days.append({
            'day': day,
            'tMin': t_min,
            'tMean': t_mean,
            'tMax': t_max,
            'precip': r_sum,
            'snow': snow,
            'obs': len(ts),
            'partial': is_partial,
        })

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

    latest_obs = None
    month_obs = [o for o in obs if o['dt'].year == year and o['dt'].month == month]
    if month_obs:
        lo = month_obs[-1]
        lo_local = lo['dt'].astimezone(UTC_OFFSET)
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

    return {
        'station': STATION_ID,
        'year': year,
        'month': month,
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'summary': summary,
        'latestObs': latest_obs,
        'days': days,
    }


def rebuild_index(now_utc):
    os.makedirs(MONTHS_DIR, exist_ok=True)
    months = []
    latest_obs_global = None
    modern_daily = {}  # 'MM-DD' -> {'min': v, 'minYear': y, 'max': v, 'maxYear': y}

    for fn in sorted(os.listdir(MONTHS_DIR)):
        if not fn.endswith('.json'):
            continue
        data = json.load(open(os.path.join(MONTHS_DIR, fn), encoding='utf-8'))
        s = data['summary']
        if s['daysCount'] == 0:
            continue
        yr = data['year']
        mo = data['month']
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

        # Accumulate modern (2026+) daily extremes for future years
        for d in data.get('days', []):
            if d.get('obs', 0) == 0:
                continue
            md = f"{mo:02d}-{d['day']:02d}"
            rec = modern_daily.setdefault(md, {'min': None, 'minYear': None, 'max': None, 'maxYear': None})
            tmin, tmax = d.get('tMin'), d.get('tMax')
            if tmin is not None and (rec['min'] is None or tmin < rec['min']):
                rec['min'] = tmin
                rec['minYear'] = yr
            if tmax is not None and (rec['max'] is None or tmax > rec['max']):
                rec['max'] = tmax
                rec['maxYear'] = yr

    now_local = now_utc.astimezone(UTC_OFFSET)
    index = {
        'station': STATION_ID,
        'updatedUtc': now_utc.strftime('%Y-%m-%dT%H:%M:%SZ'),
        'updatedLocal': now_local.strftime('%d.%m.%Y %H:%M'),
        'latestObs': latest_obs_global,
        'months': months,
        'modernDailyRecords': modern_daily,
    }
    with open(os.path.join(DATA_DIR, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, indent=2)
    return index


def iter_months(y1, m1, y2, m2):
    y, m = y1, m1
    while (y, m) <= (y2, m2):
        yield y, m
        m += 1
        if m > 12:
            m = 1
            y += 1


def main():
    parser = argparse.ArgumentParser(description='Update Karakol Climate Monitor JSON files.')
    parser.add_argument('--all', action='store_true', help='Backfill all months from 2026-09 to present')
    parser.add_argument('--month', type=str, help='Update specific month YYYY-MM')
    args = parser.parse_args()

    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(UTC_OFFSET)
    os.makedirs(MONTHS_DIR, exist_ok=True)

    targets = []
    if args.month:
        y, m = [int(x) for x in args.month.split('-')]
        targets.append((y, m))
    elif args.all:
        targets = list(iter_months(START_YEAR, START_MONTH, now_local.year, now_local.month))
    else:
        # Default scheduled mode: current month + previous month on days 1..3 (or if missing)
        py, pm = (now_local.year - 1, 12) if now_local.month == 1 else (now_local.year, now_local.month - 1)
        prev_file = os.path.join(MONTHS_DIR, f'{py}-{pm:02d}.json')
        if (py, pm) >= (START_YEAR, START_MONTH) and (now_local.day <= 3 or not os.path.exists(prev_file)):
            targets.append((py, pm))
        targets.append((now_local.year, now_local.month))

    for y, m in targets:
        print(f'Fetching {y}-{m:02d} ...')
        obs = fetch_month_raw_obs(y, m, now_utc)
        doc = aggregate_month(y, m, obs, now_utc)
        out_path = os.path.join(MONTHS_DIR, f'{y}-{m:02d}.json')
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump(doc, f, ensure_ascii=False, indent=2)
        s = doc['summary']
        print(f"  -> {out_path}: {s['daysCount']}/{s['daysExpected']} days, Tmean={s['tMean']}, R={s['precip']} mm")

    idx = rebuild_index(now_utc)
    print(f"Index updated: {len(idx['months'])} months available, updated {idx['updatedLocal']} (+06)")


if __name__ == '__main__':
    main()
