"""科创50收盘状态和次日开盘执行。原策略独立回放，持仓与展示分别计算。"""
import numpy as np
import pandas as pd

from broad_signal_rules import price_band_positions
from research_sector_partial_exit import backtest_partial

ID = 'trend16_buffer2_event7'
VERSION = 'star50_event7_v3'
OLD_ID = 'trend16_buffer2'
OLD_VERSION = 'star50_buffer_v2'
ENABLED = '2026-11-29'


def frame(data):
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


def replay(data, start, version=VERSION, signals=None):
    f = frame(data) if signals is None else signals
    if version not in (VERSION, OLD_VERSION):
        raise ValueError('未知科创50版本')
    a = max(16, int(data.index.searchsorted(pd.Timestamp(start))))
    if a >= len(data):
        return None
    target, entry = (f.position, f.entry_allowed) if version == VERSION else (f.raw, f.raw.eq(1))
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
    day = int(r.next_day)
    warning = details.get('data_warning')
    if warning or not r.ready:
        status, reason = 'watch', '行情更新受限，待最新收盘确认。' if warning else '不足16个交易日，先观察。'
    elif day:
        status = 'buy'
        reason = f'下一交易日为观察期第{day}/7天，可买入；已有持仓继续持有。'
    elif r.weak:
        status, reason = 'exit', '观察期已满，当前收盘不高于MA16的98%，下一交易日退出。'
    else:
        status, reason = 'watch', '观察期外，当前未触发退出，已有策略仓位继续持有。' if r.position else '等待原策略产生新的买入事件。'
    basis = [('入场', '原策略从空仓转为买入，下一交易日起连续7日可买入。'),
             ('退出', '第7日收盘恢复判断，仅当最新收盘不高于MA16的98%时退出。'),
             ('当前状态', reason)]
    event_dates = f.index[f.event]
    tracking = {}
    if not warning and data.index[-1] >= pd.Timestamp(ENABLED):
        for version in (VERSION,OLD_VERSION):
            result = replay(data,ENABLED,version,f)
            if result:
                tracking[version] = result[0]
    details.update(strategy_mode='broad_individual',strategy_id=ID,strategy_version=VERSION,
                   activated_on=ENABLED,previous_version=OLD_VERSION,post_activation=tracking,
                   last_event_date=str(event_dates[-1].date()) if len(event_dates) else None,
                   new_buy_event=bool(r.event),next_window_day=day,
                   legacy_target=float(r.raw),target_exposure=None if warning or not r.ready else float(r.position),
                   insufficient_history=not bool(r.ready),legacy=None,enabled_decisions=['buy','watch','exit'],
                   parameters={'ma_window':16,'price_buffer':.02,'window_sessions':7},
                   new_money_fraction=.5 if status=='buy' else 0.,strategy_options={},valuation_options={})
    metrics.update(ma16=float(r.average) if r.ready else None,valuation_percentile=None)
    return dict(symbol=item['code'],name=item['name'],asset_type='broad_etf',subtype=item.get('index'),
                date=str(data.index[-1].date()),status=status,action={'buy':'买入','watch':'观察','exit':'退出'}[status],
                reason=reason,risk_level='normal',metrics=metrics,details=details,decision_basis=basis,
                decision_conditions=[dict(condition=k,result=v,met=None) for k,v in basis])
