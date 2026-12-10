"""T16_2_8 from MagicCycle-Actions-Test, comparison/compare.py (2026-12-10)."""
import numpy as np
import pandas as pd

from valuation_data import PB_SOURCE, PB_SOURCE_URL, SOURCE, SOURCE_URL, normalize_pb_history, summarize

STRATEGY_ID = 'trend16_pullback8'
STRATEGY_VERSION = 'csi500_t16_2_8_v5'
TITLE = '回落 8% 后首次突破 MA16 上沿'
ENTRY = '此前20个交易日内，至少一次收盘较当时近60日最高收盘回落8%；随后首次收盘高于MA16的102%时，下一交易日一次买入。'
EXIT = '收盘不高于MA16的98%时，下一交易日退出已有持仓，并重新等待入场条件。'
WATCH = '已有仓位持有至退出条件出现。错过首次买点则继续空仓，等待下一轮完整条件。'
PARAMETERS = dict(peak_window=60, pullback_lookback=20, min_pullback_pct=8,
                  ma_window=16, price_buffer=.02, valuation_years=5, pb_valuation_years=5,
                  fixed_valuation_years=True, valuation_lag=1, signal_execution='next_session')


def frame(data):
    close = data.close
    peak = close.rolling(PARAMETERS['peak_window']).max()
    prior_dd = 100 * (1 - close / peak).shift().rolling(PARAMETERS['pullback_lookback']).max()
    ma = close.rolling(PARAMETERS['ma_window']).mean()
    upper, lower = ma * (1 + PARAMETERS['price_buffer']), ma * (1 - PARAMETERS['price_buffer'])
    up = close > upper
    down = close <= lower
    # The first upper break consumes the cycle even if the pullback gate fails.
    state = pd.Series(np.select([up, down], [1., 0.], default=np.nan), index=close.index).ffill().fillna(0)
    first = state.diff().eq(1)
    pullback_ok = prior_dd.ge(PARAMETERS['min_pullback_pct'])
    enter = first & pullback_ok
    instruction = pd.Series(np.select([down, enter], [-1, 1], default=0), index=close.index)
    position = instruction.replace(0, np.nan).ffill().eq(1).astype(int)
    return pd.DataFrame(dict(ready=prior_dd.notna(), average=ma, peak=peak, upper=upper, lower=lower,
                             prior_dd=prior_dd, pullback_ok=pullback_ok, first=first, cycle_open=state.eq(1),
                             instruction=instruction, position=position))


def analyze(data, item, metrics, details, holding=None):
    f = frame(data)
    row = f.iloc[-1]
    ready = bool(row.ready) and not details.get('data_warning')
    last_entry = f.index[f.instruction.eq(1)]
    entry_date = last_entry[-1].date().isoformat() if len(last_entry) else None
    new_buy = ready and row.instruction == 1
    new_exit = ready and row.instruction == -1 and f.position.iloc[-2] == 1
    status = 'watch'
    if not ready:
        reason = '判断资料不足，暂时观察。'
    elif row.instruction == -1 and (holding is True or (holding is None and new_exit)):
        status = 'exit'
        reason = '收盘已触及或跌破下沿，下一交易日退出已有持仓。空仓继续等待。'
    elif new_buy and holding is not True:
        status = 'buy'
        reason = '回落与首次突破条件均满足。空仓可在下一交易日一次买入，已有持仓继续持有。'
    elif holding is True:
        reason = '维持已有持仓，等待退出条件。'
    elif row.position:
        reason = f'本轮理论持有，首次买点为{entry_date}。实际空仓继续等待下一轮，不追买。'
    elif row.cycle_open:
        reason = '本轮首次突破时未满足回落条件，继续等待价格触及下沿后开启下一轮。'
    else:
        reason = '等待此前20个交易日内出现至少8%回落，并首次收盘突破MA16上沿。'

    pe = pd.DataFrame(item.get('valuation_history') or [], columns=['date', 'pe'])
    pe['date'] = pd.to_datetime(pe.date, errors='coerce')
    pe['pe'] = pd.to_numeric(pe.pe, errors='coerce')
    pe = pe[pe.pe.between(0, float('inf'), inclusive='neither')].dropna(subset=['date'])
    pb = normalize_pb_history(item.get('pb_valuation_history') or []).rename(columns={'pb': 'pe'})
    peval = pbval = None
    if len(data) > 1:
        as_of = data.index[-2]
        if not pe.empty:
            peval = summarize(pe, as_of, 5)
            peval.update(source=SOURCE, source_url=SOURCE_URL)
        if not pb.empty:
            pbval = summarize(pb, as_of, 5)
            pbval.update(metric='PB', source=PB_SOURCE, source_url=PB_SOURCE_URL)
    metrics.update(valuation_percentile=(peval or {}).get('percentile'),
                   pb_percentile=(pbval or {}).get('percentile'))
    for key, value in dict(ma16=row.average, high60=row.peak, ma16_upper=row.upper,
                           ma16_lower=row.lower, prior_pullback_pct=row.prior_dd).items():
        metrics[key] = float(value) if pd.notna(value) else None

    checks = [('买入条件', ENTRY), ('退出条件', EXIT), ('持有与等待', WATCH)]
    for label, key, unit in [('MA16', 'ma16', ''), ('买入上沿', 'ma16_upper', ''),
                             ('退出下沿', 'ma16_lower', ''), ('近60日最高收盘', 'high60', ''),
                             ('此前20日最大回落', 'prior_pullback_pct', '%'),
                             ('PE五年分位（参考）', 'valuation_percentile', '%'),
                             ('PB五年分位（参考）', 'pb_percentile', '%')]:
        value = metrics[key]
        checks.append((label, f'{value:.4f}'.rstrip('0').rstrip('.') + unit if value is not None else '暂无'))
    checks.append(('理论仓位', ('持有' if row.position else '空仓') if ready else '待核实'))
    if holding is not None:
        checks.append(('实际仓位', '持有' if holding else '空仓'))
    details.update(strategy_mode='broad_individual', strategy_id=STRATEGY_ID, strategy_version=STRATEGY_VERSION,
                   legacy=None, enabled_decisions=['buy', 'watch', 'exit'], insufficient_history=not bool(row.ready),
                   valuation=peval, pb_valuation=pbval, pb_data_warning=item.get('pb_data_warning'),
                   parameters=dict(PARAMETERS), strategy_options={}, valuation_options={},
                   theoretical_position=int(row.position) if ready else None,
                   holding=holding, last_entry_date=entry_date, new_buy_event=bool(new_buy),
                   new_exit_event=bool(new_exit), new_money_fraction=1. if status == 'buy' else 0.)
    return dict(symbol=item['code'], name=item['name'], asset_type='broad_etf', subtype=item.get('index'),
                date=data.index[-1].date().isoformat(), status=status,
                action={'buy': '买入', 'exit': '退出', 'watch': '观察'}[status], reason=reason,
                risk_level='normal', metrics=metrics, details=details, decision_basis=checks,
                decision_conditions=[dict(condition=k, result=v, met=None) for k, v in checks])
