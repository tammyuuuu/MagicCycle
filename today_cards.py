"""Presentation of market signals. This module has no access to the personal ledger."""
from html import escape
import re
from monitor_universe import ASSETS, RELEASE, read
import json

RULES={'588000':'MA16 ±2% · 每日独立判断','513100':'长期动量与过热控制','588170':'均线减仓与收复买回','515880':'MA16 ±2% 缓冲带','004433':'MA16 ±2% 缓冲带'}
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
    if code in ('510500','588000') or d.get('strategy_mode')=='sector_timing':
        return s.get('reason','策略数据待更新。')
    if status=='watch':
        target=d.get('target_exposure')
        if state:target=int(state['held'])
        if target==1:return '延续理论持仓，暂无新的交易信号。'
        if target==.5:return '保持减半后的理论仓位。'
        if target==0:return '策略当前空仓，等待进入条件。'
        return '暂未出现新的交易机会。'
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

def basis(code,s,state,asset,source):
    from asset_states import STATE_CATALOG
    from monitor_universe import RESEARCH, VERSION
    d=s['details'];m=s['metrics'];observe=d.get('observation_only')
    timing=d.get('strategy_mode')=='sector_timing'
    version=d.get('strategy_version')
    rule='band16' if code in ('004433','515880') and version==VERSION else version
    html='<details class="etf-basis"><summary>查看判断依据</summary>'
    if not observe:
        rows={str(r['window']):r for r in RESEARCH['experiments'] if r['asset']==asset and r['rule']==rule and r['source']==('NAV' if code=='004433' else 'ETF')}
        if timing:
            from sector_timing_strategy import RELEASE
            rows={r['window']:r for r in RELEASE['experiments'] if r['asset']==asset and r['rule']==version}
        def interval(year):
            r=rows.get(year)
            if not r:return '回测区间暂无'
            proxy=' · 950125 指数代理' if timing and r['source']=='950125' else ''
            return r['start']+' – '+r['end']+proxy
        html+='<div class="etf-period"><small aria-live="polite">'+interval('5')+'</small>'
        html+='<div class="curve-ranges" role="group" aria-label="历史回测区间">'
        for year in ('1','3','5'):
            pressed='true' if year=='5' else 'false'
            html+=f'<button type="button" data-years="{year}" data-period="{interval(year)}" aria-pressed="{pressed}" onclick="selectEtfPeriod(this)">近{year}年</button>'
        html+='</div></div>'
        for year in ('1','3','5'):
            r=rows.get(year,{})
            hidden='' if year=='5' else ' hidden'
            html+=f'<div data-window="{year}"{hidden}><dl class="strategy-stats">'
            for label,key in [('历史年化收益率','annual'),('最大回撤','drawdown')]:
                val=r.get(key);value=f'{val:.2f}%' if val is not None else '暂无'
                html+=f'<div><dt>{label}</dt><dd>{value}</dd></div>'
            if code=='588000' and r:
                html+=f"<div><dt>成交次数（买／卖）</dt><dd>{r['buys']}／{r['sells']}</dd></div>"
            html+='</dl></div>' 
        key=d.get('strategy_id') or ('us_equity' if code=='513100' else s.get('asset_type'))
        allowed=d.get('enabled_decisions') or ['buy','watch','exit']
        html+='<h3>买卖条件</h3><dl class="etf-rules">'
        for action,label,_,meaning in STATE_CATALOG.get(key,[]):
            if action in allowed:
                html+='<dt>'+escape(label)+'</dt><dd>'+escape(meaning)+'</dd>'
        html+='</dl>'
    fields={'510500':[('收盘','price',''),('MA16','ma16',''),('买入上沿','ma16_upper',''),('退出下沿','ma16_lower',''),
                        ('近60日最高收盘','high60',''),('此前20日最大回落','prior_pullback_pct','%'),
                        ('PE五年分位（参考）','valuation_percentile','%'),('PB五年分位（参考）','pb_percentile','%')],
            '588000':[('收盘','price',''),('MA16','ma16','')],
            '513100':[('收盘','price',''),('MA20','ma20',''),('12个月动量','momentum12_pct','%'),('相对MA60偏离','ma60_deviation_pct','%')],
            '588170':[('收盘','price',''),('MA20','ma20','')]}
    values=[(name,m.get(k),unit) for name,k,unit in fields.get(code,[])]
    if timing:
        p=d['parameters']
        values=[('含分红再投资净值指数' if code=='004433' else '前复权收盘',m['price'],''),
                (f"MA{p['buy']}（买入）",m['ma_buy'],''),(f"MA{p['sell']}（退出）",m['ma_sell'],''),
                ('买入上沿',m['upper'],''),('退出下沿',m['lower'],''),
                (f"此前{p['look']}日最大回落",m['prior_drop_pct'],'%'),
                ('模拟仓位',('持有' if d['target_exposure'] else '空仓')+' · '+d['theory_day'],'')]
        if code=='515880':values.append(('连续触及退出下沿',m['weak_streak'],'日'))
        if code=='588170':values.append(('模拟冷却剩余（含当前日）',d['simulated_cooldown'],'个交易日'))
    elif state:values=[('含分红净值指数' if code=='004433' else '收盘',state['value'],''),('MA16',state['ma'],'')]
    if not timing and code=='588170' and s['status']!='error':values.extend((k,v,'') for k,v in reclaim_levels(s))
    if not timing and state and not observe:values.append(('理论仓位','持有' if state['held'] else '空仓',''))
    if code=='510500':
        values.append(('理论仓位',{1:'持有',0:'空仓'}.get(d.get('theoretical_position')),''))
        values.append(('最近有效买点',d.get('last_entry_date'),''))
    if not timing and code=='588170':values.append(('理论仓位',{'1.0':'全仓','0.5':'半仓','0.0':'空仓'}.get(str(d.get('target_exposure'))),''))
    html+='<h3>当前判断数据</h3><dl class="etf-values">'
    formatted=[]
    for label,value,unit in values:
        text='暂无' if value is None else (f'{value:.4f}'.rstrip('0').rstrip('.') if isinstance(value,(int,float)) else str(value))+unit
        formatted.append('<div><dt>'+escape(label)+'</dt><dd>'+escape(text)+'</dd></div>')
    html+=''.join(formatted)+'</dl>'
    notes=[source,s.get('date') or '日期待核实']
    if code=='510500':
        notes.append('PE、PB仅供估值参考。历史模拟按510500前复权收盘发出信号，下一交易日按006087净值一次成交。初始预算2000元，年化和最大回撤沿用峰值本金口径，含空仓期及赎回费。')
    elif timing:
        notes.append('信号成立当日显示。历史模拟按下一交易日净值成交，延迟两日只作压力测试；独立预算2000元，年化按峰值本金计，最大回撤按含初始现金的逐日账户总资产计算。')
    elif not observe:notes.append('历史模拟，每笔10元。年化按峰值本金计，含空仓期；回撤按峰值本金加逐日盈亏计。')
    if code=='588000':notes.append('star50_daily_v4 · 2026年12月8日启用，此前为历史回放。')
    if not timing and code in ('515880','004433'):notes.append('历史筛选结果，尚待前瞻验证。')
    if observe:notes.append('仅观察，未启用交易策略。')
    return html+'<small>'+escape(' · '.join(notes))+'</small></details>'

def render_asset(s,data):
    from asset_states import render_rail
    code=s['symbol']
    a=next(v for v in ASSETS.values() if code in (v['otc'],v['exchange_etf'],v.get('index_code')))
    c=a['otc'];etf=a['exchange_etf'];name='纳斯达克100' if code=='513100' else a['asset']
    display=data.get('display',{});state=data['states'].get(code)
    details=s.get('details',{});observe=details.get('observation_only',False)
    timing=details.get('strategy_mode')=='sector_timing'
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
    if code=='510500' or timing:
        event_label=s['status'] if ((s['status']=='buy' and details.get('new_buy_event')) or
                                    (s['status']=='exit' and details.get('new_exit_event'))) else ''
    else:
        event_label=('buy' if details.get('new_buy_event') else s['status']) if event else ''
    meta=f'data-market-status="{s["status"]}" data-market-date="{s.get("date","")}" data-event="{event_label}" data-observe="{int(observe)}" data-invalid="{int(bool(details.get("insufficient_history") or details.get("data_warning") or code in data.get("errors",{}) or s["status"]=="error"))}"'
    body=f'<article class="card market-card" data-asset-symbol="{code}" {meta}><h2>{escape(name)}</h2><div class="market-pair">{columns}</div>'
    body+=f'<p class="market-alert" data-etf-day="{quote.get("day","")}" data-nav-day="{unit.get("day","")}" data-access-day="{terms_info.get("day","")}" data-otc="{c or ""}">'+escape(' · '.join(alert))+'</p>'+rail
    if timing:
        flags={k:details[k] for k in ('entry_if_flat','exit_if_held','sessions')}
        flags['codes']=[etf,c]
        body+='<p class="current-reason" data-sector-account="'+escape(json.dumps(flags),quote=True)+'" hidden></p>'
    body+=basis(code,s,state,a['asset'],source)
    if c:
        fee=eq.get('fee',{})
        def annual_rate(value):
            return '待核实' if value is None else f'{value:.2f}%/年'
        def fee_source(url,day):
            return f'<small><a href="{escape(url,quote=True)}">天天基金</a> · {escape(day or "日期待核实")}</small>'
        body+='<details class="etf-fees"><summary>费率与赎回规则</summary>'
        body+=f'<section><h3>场内 ETF · {etf}</h3><div>综合费率：{annual_rate(fee.get("total"))}</div><div>佣金：以券商为准</div>'
        body+=fee_source(f'https://fundf10.eastmoney.com/jbgk_{etf}.html',fee.get('day'))+'</section>'
        body+=f'<section><h3>场外联接 · {c}</h3><div>综合费率：{annual_rate(annual_total)}</div>'
        subscription=escape(terms_info.get('flat_subscription','待核实'))
        body+=f'<div>申购费：{subscription}</div>'
        redemption=next((t.partition('赎回费率')[2].strip() for t in terms if '赎回费率' in t),'')
        tiers=re.findall(r'([^\s]+)\s+(\d+(?:\.\d+)?%)',redemption)
        if tiers and ' '.join(day+' '+rate for day,rate in tiers)==' '.join(redemption.split()):
            for day,rate in tiers:
                day=day.replace('大于等于','≥').replace('小于等于','≤').replace('小于','＜').replace('大于','＞')
                body+=f'<div>赎回费（{escape(day)}）：{escape(rate)}</div>'
        else:body+='<div>赎回费：待核实</div>'
        body+=fee_source(f'https://fundf10.eastmoney.com/jjfl_{c}.html',terms_info.get('day'))+'</section></details>'
    alternatives=''
    if code=='513100':
        fees=read(RELEASE/'alternative_redemption.json',{})
        alternatives='<div id="nasdaqAlternatives" data-fees="'+escape(json.dumps(fees,ensure_ascii=False),quote=True)+'"></div>'
    return body+alternatives+'</article>'
