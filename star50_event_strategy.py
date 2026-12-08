"""科创50收盘状态和次日开盘执行。原策略独立回放，持仓与展示分别计算。"""
import numpy as np
import pandas as pd

from broad_signal_rules import price_band_positions
from research_sector_partial_exit import backtest_partial

ID = 'trend16_buffer2_daily'
VERSION = 'star50_daily_v4'
OLD_VERSION = 'star50_event7_v3'
ENABLED = '2026-12-08'


def frame(data):
    close = data.close
    ma = close.rolling(16).mean()
    buy = close.gt(ma * 1.02)
    weak = close.le(ma * .98)
    # NaN represents no instruction, independent of any previous position.
    position = pd.Series(np.select([buy, weak], [1., 0.], default=np.nan), index=data.index)
    return pd.DataFrame(dict(ready=ma.notna(), average=ma, percentile=np.nan,
                             entry_allowed=buy, weak=weak, position=position))


def legacy_frame(data):
    c = data.close
    ma = c.rolling(16).mean()
    raw = price_band_positions(c, 16, .02)
    event = raw.diff().fillna(raw).eq(1)
    session = pd.Series(np.arange(len(c)), index=c.index)
    age = session - session.where(event).ffill()
    next_day = (age+1).where(age.lt(7), 0).astype(int)
    entry = next_day.gt(0)
    weak = c.le(ma*.98)
    target = pd.Series(np.nan, index=c.index)
    target.loc[weak] = 0.
    target.loc[entry] = 1.
    return pd.DataFrame(dict(ready=ma.notna(),average=ma,percentile=np.nan,raw=raw,event=event,
                             next_day=next_day,entry_allowed=entry,weak=weak,
                             position=target.ffill().fillna(0.)),index=c.index)


def replay(data, start, version=VERSION):
    if version not in (VERSION, OLD_VERSION):
        raise ValueError('未知科创50版本')
    a = max(16, int(data.index.searchsorted(pd.Timestamp(start))))
    if a >= len(data):
        return None
    f = legacy_frame(data) if version == OLD_VERSION else frame(data)
    # The execution engine skips both sides on watch days (target 1, entry disabled).
    target, entry = f.position.fillna(1.), f.entry_allowed
    stats, curve, orders = backtest_partial(data,target,a,len(data),entry_allowed=entry,limit_pct=.20)
    days = (curve.index[-1]-curve.index[0]).days
    annual = float(100*((curve.equity.iloc[-1]/100000)**(365.25/days)-1)) if days else None
    return dict(start=str(curve.index[0].date()),end=str(curve.index[-1].date()),
                annual_pct=annual,annual_method='CAGR',max_drawdown_pct=-stats['max_drawdown_pct'],
                total_pct=stats['return_pct'],orders=len(orders),fees_yuan=stats['fees_yuan'],
                note='10万元固定本金，次日开盘、100份整数、单边滑点0.1%、佣金万一最低5元。'),curve,orders


def analyze(data,item,metrics,details):
    f = frame(data)
    r = f.iloc[-1]
    warning = details.get('data_warning')
    if warning or not r.ready:
        status, reason = 'watch', '行情更新受限，待最新收盘确认。' if warning else '不足16个交易日，先观察。'
    elif r.entry_allowed:
        status, reason = 'buy', '收盘高于MA16的102%，买入。'
    elif r.weak:
        status, reason = 'exit', '收盘低于或等于MA16的98%，退出。'
    else:
        status, reason = 'watch', '收盘高于MA16的98%且不高于102%，观察。'
    basis = [('每日独立判断', '收盘高于MA16的102%买入，低于或等于98%退出，其余观察。'),
             ('今日判断', reason)]
    details.update(strategy_mode='broad_individual',strategy_id=ID,strategy_version=VERSION,
                   activated_on=ENABLED,previous_version=OLD_VERSION,
                   target_exposure={'buy':1., 'exit':0.}.get(status),
                   insufficient_history=not bool(r.ready),legacy=None,enabled_decisions=['buy','watch','exit'],
                   parameters={'ma_window':16,'price_buffer':.02},
                   new_money_fraction=.5 if status=='buy' else 0.,strategy_options={},valuation_options={})
    metrics.update(ma16=float(r.average) if r.ready else None,valuation_percentile=None)
    return dict(symbol=item['code'],name=item['name'],asset_type='broad_etf',subtype=item.get('index'),
                date=str(data.index[-1].date()),status=status,action={'buy':'买入','watch':'观察','exit':'退出'}[status],
                reason=reason,risk_level='normal',metrics=metrics,details=details,decision_basis=basis,
                decision_conditions=[dict(condition=k,result=v,met=None) for k,v in basis])
