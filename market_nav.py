"""Public daily unit NAVs. The request is identical for every portfolio."""
from datetime import date, datetime, timedelta, timezone
import json
import math
from pathlib import Path
import re
import uuid

import requests

SOURCE = 'https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx'
CACHE = Path(__file__).resolve().parent / 'docs' / 'market_nav.json'
ZONE = timezone(timedelta(hours=8))


def parse_table(text, today):
    def field(name):
        match = re.search(r'(?:\{|,)\s*' + name + r'\s*:\s*', text)
        if not match:
            raise ValueError('missing market table field ' + name)
        return json.JSONDecoder().raw_decode(text, match.end())[0]

    dates = field('showday')[:2]
    if len(dates) != 2 or not dates[1] < dates[0] <= today:
        raise ValueError('invalid NAV dates')
    for day in dates:
        date.fromisoformat(day)
    rows = field('datas')
    if len(rows) != int(field('record')):
        raise ValueError('incomplete market table')
    funds, actions = {}, {}
    for row in rows:
        if len(row) < 6 or not re.fullmatch(r'\d{6}', row[0]):
            continue
        points = []
        for day, raw in [(dates[1], row[5]), (dates[0], row[3])]:
            try:
                nav = float(raw)
            except (TypeError, ValueError):
                continue
            if math.isfinite(nav) and nav > 0:
                points.append([day, nav])
        if points:
            funds[row[0]] = points
        if len(points) == 2 and len(row) >= 7:
            # A change in accumulated minus unit NAV signals a possible distribution or split.
            try:
                changed = (float(row[4]) - float(row[3])) - (float(row[6]) - float(row[5]))
                if abs(changed) > 0.00021:
                    actions[row[0]] = {dates[0]: '累计与单位净值差额变动'}
            except (ValueError, TypeError):
                pass
    if not funds:
        raise ValueError('no unit NAVs')
    return {'source': SOURCE, 'funds': funds, 'actions': actions}


def merge_quotes(prior, latest):
    old = prior.get('funds', {})
    fresh = latest['funds']
    def as_of(funds):
        return max((points[-1][0] for points in funds.values() if points), default='')
    if as_of(fresh) < as_of(old):
        raise ValueError('source NAV date regressed')
    funds = dict(old)
    for code, points in fresh.items():
        previous = old.get(code, [])
        if previous and points[-1][0] < previous[-1][0]:
            continue
        combined = dict(previous)
        combined.update(points)
        funds[code] = [list(pair) for pair in sorted(combined.items())[-2:]]
    actions = {}
    for code in prior.get('actions', {}).keys() | latest.get('actions', {}).keys():
        events = {**prior.get('actions', {}).get(code, {}), **latest.get('actions', {}).get(code, {})}
        kept = {d: events[d] for d, _ in funds.get(code, []) if d in events}
        if kept:
            actions[code] = kept
    return {**latest, 'funds': funds, 'actions': actions, 'asOf': as_of(funds)}


def update(cache=CACHE, *, force=False):
    now = datetime.now(ZONE)
    prior = json.loads(cache.read_text(encoding='utf8')) if cache.exists() else {'funds': {}}
    if not force and prior.get('checkedAt') and now - datetime.fromisoformat(prior['checkedAt']) < timedelta(minutes=45):
        return prior
    try:
        response = requests.get(SOURCE, params={'t': '1', 'lx': '1', 'page': '1,50000', 'onlySale': '0'},
                                headers={'Referer': 'https://fund.eastmoney.com/fund.html'}, timeout=20)
        response.raise_for_status()
        result = merge_quotes(prior, parse_table(response.text, now.date().isoformat()))
        result['checkedAt'] = now.isoformat()
        cache.parent.mkdir(parents=True, exist_ok=True)
        tmp = cache.with_name(f'{cache.name}.{uuid.uuid4().hex}.tmp')
        tmp.write_text(json.dumps(result, separators=(',', ':')), encoding='utf8')
        tmp.replace(cache)
        return result
    except (requests.RequestException, ValueError) as error:
        return {**prior, 'warning': '公开净值暂未刷新', 'errorType': type(error).__name__}


if __name__ == '__main__':
    snapshot = update(force=True)
    if snapshot.get('warning'):
        raise SystemExit('行情源不可用或日期回退，保留原快照')
    print(f"公开净值 {snapshot['asOf']}，共 {len(snapshot['funds'])} 个代码")
