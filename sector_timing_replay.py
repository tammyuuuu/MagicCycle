"""Test sector_timing/engine.py replay, restricted to the three adopted rules."""
from bisect import bisect_left
from typing import NamedTuple

import numpy as np
import pandas as pd

B = 2000

class Rule(NamedTuple):
    peak:int=60;look:int=20;depth:float=8;buy:int=16;up:float=2;sell:int=16;down:float=2;mode:str='first';exit:str='now';reentry:str='normal'

class Step(NamedTuple):
    buy:int=20;up:float=0;sell:int=20;down:float=0;floor:int=5;drop:float=0;recover:int=5;mode:str='first'

def key(r):
    if isinstance(r,str):return r
    return ('S_' if isinstance(r,Step) else 'R_')+'_'.join(map(str,r))


class Market:
    def __init__(self, data, rule, code, kind='fund'):
        self.df, self.kind, self.code = data, kind, code
        self.idx = data.index
        self.start = int(np.flatnonzero(data.openBuy)[0])
        self.first = self.idx[self.start]
        self.p, self.n, self.high, self.div = (data[c].to_numpy() for c in ('close', 'nav', 'high', 'div'))
        self.divday = np.flatnonzero(self.div).tolist()
        self.nobs = len(data)
        self.dates = self.idx.strftime('%Y-%m-%d').tolist()
        self.day = (self.idx - self.idx[0]).days.tolist() + [(self.idx[-1]+pd.offsets.BDay()-self.idx[0]).days]
        self.ma = {n: data.close.rolling(n).mean().to_numpy() for n in {rule.buy, rule.sell}}
        dip = (1 - data.close / data.close.rolling(rule.peak).max()).shift()
        self.dd = {(rule.peak, rule.look): dip.rolling(rule.look).max().to_numpy()}
        self.bits = indicators(data.close, rule)

    def schedule(self, rule):
        return (np.flatnonzero(self.bits.raw_entry).tolist(),
                np.flatnonzero(self.bits.exit_if_held).tolist(), [], [])

    def armed(self, rule, lo):
        if lo == 0 or not self.bits.cycle_active.iloc[lo-1]:
            return lo
        exits = self.schedule(rule)[1]
        ix = bisect_left(exits, lo)
        return exits[ix]+1 if ix < len(exits) else self.nobs

    def run(self,r,start,lag=1,settle=3,detail=False,strict=False,skip=(),init='cycle'):
        start=pd.Timestamp(start)
        assert self.first<=start<=self.idx[-1]
        lo=int(self.idx.searchsorted(start));N=self.nobs
        buy,sell,trim,extra=self.schedule(r)
        method=r.reentry if isinstance(r,Rule) else 'normal'
        h=int(''.join(k for k in method if k.isdigit()) or 0)
        last_exit=-99999;special=0;closed=0
        size=N-lo
        money=np.zeros(size); units=np.zeros(size); blocked=0
        cash=float(B);qty=0.;lots=[];pending=[];stage=0
        logs=[];posts=[];buy_n=sell_n=0;fees=divs=0.;last=N-lag
        low_cash=cash;dpos=bisect_left(self.divday,lo)
        level=lo-lag if init=='direct' or r=='hold' else self.armed(r,lo)
        dpos=bisect_left(self.divday,level+lag)
        def next_at(seq):
            p=bisect_left(seq,level)
            return seq[p] if p<len(seq) else N
        while level<last:
            trigger=next_at(buy) if stage!=1 else N
            fallback=next_at(extra) if stage==0 and level<=last_exit+h else N
            if fallback>last_exit+h:fallback=N
            j=min(trigger,fallback,next_at(sell) if stage else N,next_at(trim) if stage==1 else N)
            if r=='hold' and stage==0 and level<0:j=level
            i=j+lag
            dividend_i=self.divday[dpos] if dpos<len(self.divday) else N
            settle_i=pending[0][0] if pending else N
            i=min(i,dividend_i,settle_i)
            if i>=N:break
            px=float(self.n[i]);offset=i-lo
            if i==settle_i:
                cash=round(cash+pending.pop(0)[1],2)
            if i==dividend_i:
                amt=round(qty*self.div[i],2)
                cash=round(cash+amt,2);money[offset]+=amt;divs+=amt;dpos+=1
                if amt and detail:posts.append(dict(date=self.dates[i],units=qty,div_per=self.div[i],cash=amt))
            level=i-lag+1
            if i!=j+lag:continue
            txfee=0.;days=None;pl=None
            is_extra=(j==fallback and j<N)
            if stage!=1 and (r=='hold' or j==trigger or is_extra):
                if method.startswith('wait') and j-last_exit<=h:continue
                if is_extra:
                    if j<last_exit+lag:continue
                    anchor=self.high[last_exit] if np.isfinite(self.high[last_exit]) else self.p[last_exit]
                    if method.startswith('recover') and not self.p[j]>anchor:continue
                if any(u<=i<=v for u,v in skip):continue
                amount=round(min(cash,B-sum(q[2] for q in lots)),2)
                if pending or amount<10 or (strict and self.df.limited.iloc[i]):
                    blocked+=1;continue
                side='buy' if not stage else 'restore'
                shares=round(amount/px,2) if self.kind=='fund' else amount/px
                lots.append([shares,i+1,amount])
                qty+=shares;cash=round(cash-amount,2);low_cash=min(cash,low_cash)
                units[offset]+=shares;money[offset]-=amount
                stage=1;buy_n+=1;special+=int(is_extra)
            else:
                assert stage>0
                half=(stage==1 and self._is_buy(trim,j))
                shares=round(qty/2,2) if half and self.kind=='fund' else qty/2 if half else qty
                if half and self.kind=='fund' and min(shares,qty-shares)<1:continue
                side='trim' if half else 'sell'
                left=shares;cost=0.;ages=[]
                while left>1e-9:
                    lot=lots[0];part=min(left,lot[0])
                    age=self.day[i+1]-self.day[lot[1]]
                    ages.append(str(age))
                    rate=0 if not self.code else .015 if age<7 else .001 if self.code=='007818' and age<30 else 0
                    txfee+=part*px*rate
                    k=lot[2]*part/lot[0]
                    cost+=k;lot[2]-=k;lot[0]-=part;left-=part
                    if lot[0]<1e-9:lots.pop(0)
                txfee=round(txfee,2);fees+=txfee;days='/'.join(ages)
                amount=round(round(shares*px,2)-txfee,2)
                pl=amount-cost
                money[offset]+=amount;units[offset]-=shares
                pending.append((i+settle,amount));qty=qty-shares if half else 0.
                stage=.5 if half else 0;sell_n+=1
                if not half:last_exit=j;closed+=1
            if detail:
                u=v=dd=None
                if isinstance(r,Rule):
                    u=self.ma[r.buy][j]*(1+r.up/100);v=self.ma[r.sell][j]*(1-r.down/100)
                    dd=self.dd[r.peak,r.look][j]*100
                elif isinstance(r,Step):
                    u=self.ma[r.buy][j]*(1+r.up/100);v=self.ma[r.sell][j]*(1-r.down/100)
                elif r!='hold':u=self.ma[16][j]*1.02;v=self.ma[16][j]*.98
                logs.append(dict(signal=self.dates[j] if j>=0 and r!='hold' else '',date=self.dates[i],side=side,
                    close=self.p[j] if j>=0 and r!='hold' else None,upper=u,lower=v,prior_drop=dd,price=px,shares=shares,
                    amount=amount,fee=txfee,age=days,realized=pl,after=qty,pos=i,extra=is_extra))
        market=units.cumsum()*self.n[lo:]
        pnl=money.cumsum()+market
        equity=B+pnl;days=(self.idx[-1]-start).days;years=days/365.25
        mdd=100*(equity/np.maximum.accumulate(equity).clip(min=B)-1).min()
        profit=float(pnl[-1]);K=B-low_cash
        assert abs(profit+B-cash-sum(v for _,v in pending)-qty*self.n[-1])<1e-5
        row=dict(key=key(r),start=str(start.date()),end=self.dates[-1],sessions=size,
                cagr=100*((1+profit/B)**(1/years)-1),mdd=mdd,pnl=profit,total=profit/B*100,
                orders=buy_n+sell_n,buys=buy_n,sells=sell_n,fees=fees,blocked=blocked,dividends=divs,open=stage,
                usage=market.mean()/B*100,capital=K,annual_k=100*((1+profit/K)**(1/years)-1) if K else None,
                per_year=(buy_n+sell_n)/years,completed=closed,extra=special)
        if detail:return row,logs,posts,pnl
        return row

    @staticmethod
    def _is_buy(events,j):
        pos=bisect_left(events,j)
        return pos<len(events) and events[pos]==j


def indicators(close, r):
    # The selected paths in Market.flags and decision.run, with no fill lag.
    p = close.to_numpy()
    ma_buy = close.rolling(r.buy).mean().to_numpy()
    ma_sell = close.rolling(r.sell).mean().to_numpy()
    upper, lower = ma_buy * (1 + r.up/100), ma_sell * (1 - r.down/100)
    peak = close.rolling(r.peak).max()
    dip = (1 - close / peak).shift().rolling(r.look).max()
    weak = p <= lower
    previous = np.r_[False, weak[:-1]]
    sell = weak & previous if r.exit == 'two' else weak
    up = (p > upper) & ~weak
    i = np.arange(1, len(p)+1)
    state = np.maximum.accumulate(i*up) > np.maximum.accumulate(i*sell)
    first = up & ~np.r_[False, state[:-1]]
    signal = up if r.mode == 'daily' else first
    streak = i - np.maximum.accumulate(i*~weak)
    return pd.DataFrame(dict(ready=dip.notna(), ma_buy=ma_buy, ma_sell=ma_sell, upper=upper, lower=lower,
                            prior_drop_pct=dip * 100, above=up, first=first, weak_streak=streak,
                            cycle_active=state, raw_entry=signal & (dip >= r.depth/100),
                            exit_if_held=sell), index=close.index)
