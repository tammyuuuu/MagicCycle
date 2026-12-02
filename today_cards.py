"""Presentation of market signals. This module has no access to the personal ledger."""
from html import escape
import re
from monitor_universe import ASSETS, RELEASE, read
import json

RULES={'510500':'五年估值与趋势确认','588000':'缓冲带与七日入场窗口','513100':'长期动量与过热控制','588170':'均线减仓与收复买回','515880':'MA16 ±2% 缓冲带','004433':'MA16 ±2% 缓冲带'}
SHORT={'006087':'华泰柏瑞中证500联接C','011609':'易方达科创50联接C','012870':'易方达纳斯达克100联接C','024418':'华夏半导体材料设备联接C','007818':'国泰通信设备联接C','004433':'南方有色金属联接C','023639':'国泰电网设备联接C'}
LABEL={'add':'加仓','buy':'买入','watch':'观察','reduce':'减仓','exit':'退出'}

def pct(v):
    return f'{v:+.2f}%' if isinstance(v,(int,float)) else '涨跌待核实'

def free_period(terms):
    line=next((s for s in reversed(terms) if '赎回费率' in s),'')
    found=re.search(r'大于等于(\d+)(天|年)\s+0(?:\.0+)?%',line)
    return '满'+''.join(found.groups()) if found else '待核实'

def quote_col(heading,code,name,quote,fee,free=None):
    price=quote.get('price')
    return ('<div class="quote-col"><span class="quote-kicker">'+heading+' · '+escape(code)+'</span><div class="quote-name">'+escape(name)+'</div>'
            +'<div class="quote-numbers"><b>'+(f'{price:.4f}'.rstrip('0').rstrip('.') if price is not None else '待核实')+'</b><span>'+pct(quote.get('pct'))+'</span></div>'
            +'<small>综合年费率 '+(f'{fee:.2f}%' if fee is not None else '待核实')+'</small>'
            +('<small>免赎回费 '+free+'</small>' if free else '')+'<small>'+('净值 ' if free else '收盘 ')+escape(quote.get('day','日期待核实'))+'</small></div>')

def signal_text(code,s,state):
    d=s.get('details',{});status=s['status']
    if d.get('insufficient_history') or d.get('data_warning'):return '判断资料不足，暂时观察。'
    if status=='watch':
        target=d.get('target_exposure')
        if state:target=int(state['held'])
        if target==1:return '延续理论持仓，暂无新的交易信号。'
        if target==.5:return '保持减半后的理论仓位。'
        if target==0:return '策略当前空仓，等待进入条件。'
        return '暂未出现新的交易机会。'
    if code=='588000' and status=='buy':return '当前处于入场窗口，已有理论仓位继续持有。'
    if code=='513100' and status=='buy':return '新资金符合买入条件，已有仓位继续持有。'
    return {'buy':'进入条件成立，可以考虑买入。','add':'过热已经缓解，符合恢复仓位条件。','reduce':'减仓条件成立，考虑减少仓位。','exit':'退出条件成立，策略保持空仓。'}.get(status,s.get('reason',''))

def reclaim_levels(summary):
    from pathlib import Path
    import pandas as pd
    from industry_strategy import reclaim_frame
    # Use only a series reproducing the strategy's published close, MA and position.
    for source in ('tencent','qfq'):
        path=Path(__file__).with_name('data_cache')/f'etf_588170_{source}.csv'
        if not path.exists():continue
        bars=pd.read_csv(path,index_col='date',parse_dates=True).sort_index().loc[:summary['date']]
        if len(bars)<21 or bars.index[-1].date().isoformat()!=summary['date']:continue
        ma=summary['metrics'].get('ma20')
        if ma is None or abs(bars.close.iloc[-1]-summary['metrics']['price'])>.00005 or abs(bars.close.tail(20).mean()-ma)>.000051:continue
        held=reclaim_frame(bars).target
        if held.iloc[-1]!=summary['details'].get('target_exposure'):continue
        levels=[('此前五日最低收盘',bars.close.iloc[-6:-1].min())]
        if held.iloc[-1]==.5:
            trimmed=bars.loc[(held==.5)&(held.shift()==1)]
            if not trimmed.empty:levels.append(('最近减仓日收盘',trimmed.close.iloc[-1]))
        elif held.iloc[-1]==0:
            exits=bars.tail(6).loc[((held==0)&(held.shift()==.5)).tail(6)]
            if not exits.empty:levels.append(('退出日最高价',exits.high.iloc[-1]))
        return levels
    return []

def basis(code,s,state):
    m=s.get('metrics',{});p=m.get('price');d=s.get('details',{})
    method=d.get('strategy_presentation',{}).get('method')
    lines=([method] if method else [])+[f'{a}：{b}' for a,b in s.get('decision_basis',[])]
    def distance(label,value,target):
        if value and target:
            lines.append(f'{label} {target:.4f}，当前 {value:.4f}，相对阈值 {(value/target-1)*100:+.2f}%。')
    if state and d.get('observation_only'):
        distance('16日均线',state['value'],state['ma'])
    elif state or code=='588000':
        ma=state['ma'] if state else m.get('ma16')
        value=state['value'] if state else p
        if ma:
            distance('上沿',value,ma*1.02);distance('下沿',value,ma*.98)
        if ma and state and code in ('515880','004433'):lines.append(f'当前均线 {ma:.4f}，策略'+('理论持有。' if state['held'] else '理论空仓。'))
        if state and state.get('event'):lines.append('最近一次状态转换：'+' '.join(state['event']))
    if code=='510500':
        distance('MA120',p,m.get('ma120'))
        for label,key,limit in [('PE入场','valuation_percentile',60),('PE退出','valuation_percentile',30),('PB入场','pb_percentile',10)]:
            if m.get(key) is not None:lines.append(f'{label}阈值 {limit}%，当前分位与阈值相差 {m[key]-limit:+.2f} 个百分点。')
    if code in ('513100','588170'):
        distance('MA20',p,m.get('ma20'))
        if code=='513100' and m.get('ma60'):
            distance('过热界线',p,m['ma60']*1.15);distance('冷却界线',p,m['ma60']*1.05)
        elif code=='588170' and s['status']!='error':
            levels=reclaim_levels(s)
            for label,limit in levels:distance(label,p,limit)
            if not levels:lines.append('五日低点及历史信号日价格待核实。')
    if s.get('reason') and not any(s['reason'] in line for line in lines):lines.append(s['reason'])
    return ''.join('<li>'+escape(x)+'</li>' for x in lines if x)

def render_asset(s,data):
    from asset_states import render_rail
    code=s['symbol']
    a=next(v for v in ASSETS.values() if code in (v['otc'],v['exchange_etf'],v.get('index_code')))
    c=a['otc'];etf=a['exchange_etf'];name='纳斯达克100' if code=='513100' else a['asset']
    display=data.get('display',{});state=data['states'].get(code)
    details=s.get('details',{});observe=details.get('observation_only',False)
    terms_info=data.get('access',{}).get(c,{})
    terms=terms_info.get('terms') or a.get('terms') or []
    annual=next((t for t in terms if '管理费率' in t),'')
    fees=re.findall(r'(\d+(?:\.\d+)?)%',annual)
    annual_total=sum(map(float,fees)) if len(fees)==3 else None
    row=data['latest'].get(c,[])
    eq=display.get(etf,{});oq=display.get(c,{})
    quote=eq.get('quote',{})
    unit=oq.get('quote',{})
    if row and row[0]>unit.get('day',''):unit=dict(day=row[0],price=row[1])
    source='004433 含分红净值' if code=='004433' else (etf+' ETF收盘及日线行情' if etf else '932056 指数收盘')
    if etf:
        columns=quote_col('场内 ETF',etf,name+' ETF',quote,eq.get('fee',{}).get('total'))
        columns+=quote_col('场外联接',c,SHORT[c],unit,annual_total,free_period(terms))
    else:
        hist=data.get('updates',{}).get(code,[])
        price=state['value'];change=None
        if len(hist)>1 and hist[-1][0]==state['day']:change=100*(price/hist[-2][1]-1)
        columns=f'<div><span class="quote-kicker">市场指数 · 932056</span><div class="quote-numbers"><b>{price:.2f}</b><span>{pct(change)}</span></div><small>{state["day"]}</small></div><div><span class="quote-kicker">场外联接</span><p>暂无对应产品</p></div>'
    alert=[]
    access=next((t for t in terms if '申购状态' in t),'')
    for label in ['申购','赎回']:
        match=re.search(label+r'状态\s+(\S+)',access)
        if c and (not match or match[1]!='开放'+label):
            alert.append(label+'状态待核实' if not match else match[1])
    limit=re.search(r'日累计申购限额\s+([^\s]+)',' '.join(terms))
    if limit and limit[1]!='无限额' and '暂停申购' not in alert:alert.append('公开限额 '+limit[1])
    if c and (not row or not quote or not unit or unit.get('pct') is None or c in data.get('errors',{}) or oq.get('quote_error') or eq.get('quote_error')):alert.append('部分行情更新待核实')
    if c and ('terms_'+c in data.get('errors',{}) or not terms_info):alert.append('当日申赎条件待核实')
    if s.get('details',{}).get('data_warning'):alert.append('信号数据待更新')
    summary=signal_text(code,s,state)
    rail='<p class="observe-only">仅观察 · '+('位于均线上方' if state['value']>state['ma'] else '位于均线下方')+'</p>' if observe else ('<p>策略数据待更新</p>' if s['status']=='error' else render_rail({**s,'reason':summary},market=True))
    event=(state and state.get('event') and state['event'][0]==s.get('date')) or details.get('fresh_add') or details.get('fresh_reduce') or details.get('new_buy_event') or (code=='588170' and s['status'] in ('buy','reduce','exit'))
    previous=display.get('signal_observations',{}).get(code,{}).get(s.get('date'),{})
    if previous.get('version')==details.get('strategy_version') and previous.get('status')==s['status']:
        event=event or previous.get('transition')
    event_label=('buy' if details.get('new_buy_event') else s['status']) if event else ''
    meta=f'data-market-status="{s["status"]}" data-market-date="{s.get("date","")}" data-event="{event_label}" data-observe="{int(observe)}" data-invalid="{int(bool(details.get("insufficient_history") or details.get("data_warning") or code in data.get("errors",{}) or s["status"]=="error"))}"'
    body=f'<article class="card market-card" data-asset-symbol="{code}" {meta}><h2>{escape(name)}</h2><div class="market-pair">{columns}</div>'
    body+=f'<p class="market-alert" data-etf-day="{quote.get("day","")}" data-nav-day="{unit.get("day","")}" data-access-day="{terms_info.get("day","")}" data-otc="{c or ""}">'+escape(' · '.join(alert))+'</p>'+rail
    body+='<details><summary>查看判断依据</summary><p>'+escape(RULES.get(code,'趋势观察'))+' · '+source+' · '+s.get('date','日期待核实')+'</p><ul>'+basis(code,s,state)+'</ul>'
    if c:
        if not observe:body+='<p>收盘后确认市场信号；场外在下一可申请开放日按未知净值成交。支付宝、微信额度以渠道确认为准。</p>'
        body+='<p>'+escape(annual)+'。名义年费仅合计本产品披露项目；佣金、申赎费另计。</p>'
        body+='<p>'+escape(next((t for t in reversed(terms) if '赎回费率' in t),'赎回费率待核实'))+'</p>'
        fee=eq.get('fee',{})
        if fee:
            parts=['未列该项' if x is None else f'{x:.2f}%' for x in fee['parts']]
            body+='<p>ETF 管理 / 托管 / 销售服务：'+' / '.join(parts)+' · '+fee['day']+'</p>'
        body+=f'<p>行情：腾讯日线、天天基金单位净值。<a href="https://fundf10.eastmoney.com/jbgk_{etf}.html">场内费率</a> · <a href="https://fundf10.eastmoney.com/jjfl_{c}.html">场外条款</a></p>'
    else:body+='<p>来源：中证指数，中国海洋经济股票价格指数。</p>'
    alternatives=''
    if code=='513100':
        fees=read(RELEASE/'alternative_redemption.json',{})
        alternatives='<div id="nasdaqAlternatives" data-fees="'+escape(json.dumps(fees,ensure_ascii=False),quote=True)+'"></div>'
    return body+'</details>'+alternatives+'</article>'
