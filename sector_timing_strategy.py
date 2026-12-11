"""Official close signals for the three frozen Test sector rules."""
from datetime import date
from functools import lru_cache
from pathlib import Path
import json
import math

import pandas as pd

from close_validation import previous_session
from sector_timing_replay import Market, Rule, indicators

ROOT = Path(__file__).with_name('monitor_release')
RELEASE = json.loads((ROOT/'sector_timing.json').read_text(encoding='utf8'))
SPECS = RELEASE['specs']
ACTIVE_FROM = RELEASE['active_from']
ASOF = RELEASE['asof']

BUY = {
    '588170': '此前10个交易日内至少一次较当时近20日最高收盘回落8%，首次收盘高于MA14的100.5%且未触及退出下沿时，空仓且资金可用可一次买入。清仓信号后5个交易日内的首破机会跳过。',
    '515880': '此前20个交易日内至少一次较当时近60日最高收盘回落8%，当日收盘高于MA16的102%时，空仓且资金可用可一次买入。每日重新检查全部条件。',
    '004433': '此前20个交易日内至少一次较当时近60日最高含分红再投资净值回落8%，当日含分红再投资净值高于MA16的102%时，空仓且资金可用可一次买入。每日重新检查全部条件。',
}
EXIT = {
    '588170': '收盘不高于MA8的98%时，当日给出退出条件，已有仓位全部退出。',
    '515880': '连续两日收盘各自不高于当日MA16的98%时，第二日给出退出条件，已有仓位全部退出；中途回升即清零。',
    '004433': '含分红再投资净值不高于MA16的98%时，当日给出退出条件，已有仓位全部退出。',
}
WATCH = '持有期间不加仓；空仓等待新条件，未到账资金不垫付。'


@lru_cache
def reference(code):
    asset = SPECS[code]['asset']
    return pd.read_csv(ROOT/f'{asset}_fund.csv.gz', index_col='date', parse_dates=True)


def frame(code, updates, expected):
    """Append verified same-source observations to the immutable Test history."""
    spec = SPECS[code]
    data = reference(code).copy()
    fund = {r[0]:r for r in updates.get(spec['fund'], []) if ASOF < r[0] <= expected}
    if code == '004433':
        # Test prepare.py aligns fund observations to equity trading sessions.
        calendar = set()
        cursor = date.fromisoformat(expected)
        while cursor.isoformat() > ASOF:
            calendar.add(cursor.isoformat())
            cursor = previous_session(cursor)
        closes = {d:None for d in fund if d in calendar}
    else:
        closes = {r[0]:float(r[1]) for r in updates.get(code, []) if ASOF < r[0] <= expected}
    last = ASOF
    for day, close in sorted(closes.items()):
        if previous_session(date.fromisoformat(day)).isoformat() != last:
            break
        r = fund.get(day)
        nav, div = (float(r[1]), float(r[2])) if r else (math.nan, 0.)
        if code == '004433':
            close = data.close.iloc[-1] * ((nav + div) / data.nav.iloc[-1])
        data.loc[pd.Timestamp(day)] = [close, math.nan, nav, div,
            bool(r and r[3] in ('开放申购', '限制大额申购')), bool(r and r[4]=='开放赎回'),
            bool(r and r[3]=='限制大额申购')]
        last = day
    return data


def replay(code, data, start=None, *, lag=1, kind='fund'):
    spec = SPECS[code]
    rule = Rule(**spec['params'])
    market = Market(data, rule, spec['fund'], kind)
    return market.run(rule, market.first if start is None else start, lag=lag,
                      init='direct' if start is None else 'cycle', detail=True)


def observation(code, data):
    rule = Rule(**SPECS[code]['params'])
    market = indicators(data.close, rule)
    # The Test account requires continuous executable NAVs. Its latest completed
    # valuation can lag the close; today's unshifted market flags are separate.
    tail = data.loc[data.index > ASOF]
    missing = tail.index[tail.nav.isna() | ~tail.openBuy.astype(bool) | ~tail.openSell.astype(bool)]
    executed = data.loc[data.index < missing[0]] if len(missing) else data
    metrics, fills, _, _ = replay(code, executed)
    position, last_exit, release, cursor = False, -999, -1, 0
    rows = []
    dates = data.index.strftime('%Y-%m-%d').tolist()
    wait = 5 if rule.reentry == 'wait5' else 0
    for i, (day, row) in enumerate(zip(dates, market.itertuples(index=False))):
        if cursor < len(fills) and fills[cursor]['date'] == day:
            position = fills[cursor]['side'] == 'buy'
            if not position:
                last_exit, release = i-1, i+3
            cursor += 1
        cool = max(0, wait + 1 - (i-last_exit)) if wait else 0
        eligible = row.raw_entry and not cool
        action = 'sell' if position and row.exit_if_held else 'buy' if not position and eligible and i+1>=release else 'none'
        rows.append((position, cool, eligible, action))
    market[['sim_held','cooldown','sim_eligible','sim_action']] = pd.DataFrame(rows, index=market.index)
    latest = market.iloc[-1]
    values = {k: (v.item() if hasattr(v, 'item') else v) for k, v in latest.to_dict().items()}
    values.update(day=dates[-1], value=float(data.close.iloc[-1]), theory_day=metrics['end'],
                  sessions=dates[-8:], last_sim_signal=fills[-1]['signal'] if fills else None,
                  new_exit=bool(latest.exit_if_held and not market.exit_if_held.iloc[-2]))
    return market, values


def state(code, updates, expected, errors):
    data = frame(code, updates, expected)
    _, result = observation(code, data)
    result['valid'] = bool(result['ready'] and code not in errors and result['day'] == expected)
    return result


def backtests(code):
    selected = SPECS[code]['selected']
    return {r['window']:dict(start=r['start'], end=r['end'], annual_pct=r['annual'], annual_method='CAGR',
                             max_drawdown_pct=-r['drawdown'], total_pct=round(r['pnl']/20,9),
                             orders=r['buys']+r['sells'], source=r['source'],
                             period_label=r['start']+' — '+r['end']+(' · 950125 指数代理' if r['source']=='950125' else ''))
            for r in RELEASE['experiments'] if r['rule']==selected}


def summary(code, s, *, holding=None, pending=False, last_exit_signal=None):
    spec = SPECS[code]
    current = s['valid'] and s['day'] >= ACTIVE_FROM
    cool = 0
    if code == '588170' and last_exit_signal in s['sessions']:
        cool = max(0, 6 - (len(s['sessions'])-1 - s['sessions'].index(last_exit_signal)))
    buy = current and s['raw_entry'] and not cool and holding is not True and not pending
    exit_ = current and s['exit_if_held'] and not pending and (holding is True or (holding is None and s['new_exit']))
    status = 'exit' if exit_ else 'buy' if buy else 'watch'
    if not s['valid']:
        reason = '当日信号行情待核实，继续观察。'
    elif not current:
        reason = '显示生效前的研究快照，等待新交易日的正式信号。'
    elif pending:
        reason = '有在途交易或资金，等待确认和到账。'
    elif exit_:
        reason = '今日达到退出条件，已有持仓可全部退出，空仓继续等待。'
    elif buy:
        reason = '今日达到入场条件。空仓且资金可用可一次买入，已有持仓继续持有。'
    elif holding:
        reason = '维持已有持仓，等待新的退出条件，不加仓。'
    elif cool:
        reason = f'实际清仓后仍在冷却期（含今日{cool}个交易日）。'
    elif code == '515880' and s['weak_streak'] == 1:
        reason = '首日收盘触及退出下沿，等待第二个交易日确认。'
    else:
        reason = '等待新入场条件；已有持仓继续持有，不加仓。'
    prices = {k:s[k] for k in ('ma_buy','ma_sell','upper','lower','prior_drop_pct','weak_streak')}
    prices['price'] = s['value']
    basis = [('买入', BUY[code]),('退出', EXIT[code]),('观察',WATCH)]
    from strategy_presentation import attach
    return attach(dict(symbol=code, name=spec['name'], date=s['day'], asset_type='sector_etf',
                status=status, action={'buy':'买入','watch':'观察','exit':'退出'}[status], reason=reason, metrics=prices,
                details=dict(strategy_mode='sector_timing', strategy_id=spec['selected'], strategy_version=spec['selected'],
                             parameters=spec['params'], activated_on=ACTIVE_FROM, holding=holding,
                             observation_only=False, enabled_decisions=['buy','watch','exit'],
                             legacy=None, data_warning=None if s['valid'] else reason,
                             entry_if_flat=bool(current and s['raw_entry']), exit_if_held=bool(current and s['exit_if_held']),
                             new_buy_event=bool(buy), new_exit_event=bool(exit_ and s['new_exit']),
                             target_exposure=int(s['sim_held']), theory_day=s['theory_day'],
                             simulated_cooldown=s['cooldown'], actual_cooldown=cool, sessions=s['sessions']),
                decision_basis=basis, decision_conditions=[dict(condition=k,result=v,met=None) for k,v in basis]))
