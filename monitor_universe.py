"""Personal monitoring universe and pinned Test results, independent of the legacy research registry."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
import json
import re
import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
RELEASE = ROOT / 'monitor_release'
RESEARCH = json.loads((RELEASE / 'research.json').read_text(encoding='utf8'))
ASSETS = {a['asset']: a for a in RESEARCH['assets']}
LEGACY = {'510500','588000','513100','588170'}
INDUSTRIES = ('通信设备','有色金属','电网设备','海洋经济')
ZONE = timezone(timedelta(hours=8))
VERSION = 'band16-20261202.1'

def read(path, default):
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else default

def get_rows(code, since, today):
    if code in ('515880','561380'):
        symbol='sh'+code
        response=requests.get('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get',params={'param':f'{symbol},day,{since},{today},640,qfq'},timeout=18)
        response.raise_for_status()
        item=response.json()['data'][symbol]
        return [[row[0],float(row[2])] for row in item.get('qfqday',item.get('day',[]))]
    if code=='932056':
        response=requests.get('https://www.csindex.com.cn/csindex-home/perf/index-perf',params=dict(indexCode=code,startDate=since.replace('-',''),endDate=today.replace('-','')),timeout=18)
        response.raise_for_status()
        return [[str(pd.Timestamp(row['tradeDate']).date()),float(row['close'])] for row in response.json()['data']]
    result=[]
    for page in range(1,100):
        response=requests.get('https://api.fund.eastmoney.com/f10/lsjz',params=dict(fundCode=code,pageIndex=page,pageSize=200,startDate=since,endDate=today),headers={'Referer':'https://fundf10.eastmoney.com/'},timeout=18)
        response.raise_for_status()
        payload=response.json()
        data=payload['Data']
        for row in data['LSJZList']:
            div=row.get('FHFCZ')
            if row.get('FHSP') and not div:
                raise ValueError('未识别的折算或分红')
            result.append([row['FSRQ'],float(row['DWJZ']),float(div or 0),row['SGZT'],row['SHZT']])
        if len(result)>=payload['TotalCount']:return result
    raise ValueError('净值分页不完整')

def band(rows, nav=False):
    value=pd.Series([float(r[1]) for r in rows],index=[r[0] for r in rows])
    if nav:
        div=pd.Series([float(r[2] or 0) for r in rows],index=value.index)
        value=((value+div)/value.shift()).fillna(1).cumprod()
    avg=value.rolling(16).mean()
    held=False
    event=None
    for day,px in value.items():
        before=held
        if px>avg[day]*1.02:held=True
        elif px<=avg[day]*.98:held=False
        if before!=held:event=[day,'进入' if held else '退出']
    return dict(held=held,event=event,day=value.index[-1],value=value.iloc[-1],ma=avg.iloc[-1])

def current_terms(code,day):
    from bs4 import BeautifulSoup
    for host,path in [('fundf10.eastmoney.com','/'),('fund.eastmoney.com','/f10/')]:
        url=f'https://{host}{path}jjfl_{code}.html'
        try:
            response=requests.get(url,timeout=10)
            response.raise_for_status()
            tables=BeautifulSoup(response.content.decode('utf8'),'html.parser').select('.txt_in table')
            text=[t.get_text(' ',strip=True) for t in tables]
            if len(text)>=5 and '申购状态' in text[0] and '赎回状态' in text[0]:
                return dict(day=day,url=url,terms=text)
        except (requests.RequestException,UnicodeError):
            continue
    return None

def snapshot(out,refresh):
    seed=read(RELEASE/'seed.json',{})
    path=Path(out)/'monitor_snapshot.json'
    prior=read(path,{})
    dates=prior.get('updates',{})
    now=datetime.now(ZONE)
    today=now.date().isoformat()
    errors={}
    def update(code):
        existing=dates.get(code,[])
        last=(existing or seed[code])[-1][0]
        try:
            rows=get_rows(code,(pd.Timestamp(last)-pd.Timedelta(days=7)).date().isoformat(),today)
            rows=[r for r in rows if r[0]<today or now.hour>=16]
            if not rows: raise ValueError('无新增可核对行情')
            for row in rows:
                if not 0<float(row[1]) or row[0]>today:raise ValueError('行情无效')
            return sorted({r[0]:r for r in existing+rows}.values())
        except Exception as exc:
            errors[code]=type(exc).__name__
            return existing
    if refresh:
        with ThreadPoolExecutor(max_workers=4) as pool:dates=dict(zip(seed,pool.map(update,seed)))
    access=dict(prior.get('access',{}))
    if refresh:
        codes=[c for c in seed if len(seed[c][-1])==5]
        with ThreadPoolExecutor(max_workers=3) as pool:
            for c,found in zip(codes,pool.map(lambda c:current_terms(c,today),codes)):
                if found:access[c]=found
                else:errors['terms_'+c]='当天销售状态待核实'
    histories={c:sorted({r[0]:r for r in rows+dates.get(c,[])}.values()) for c,rows in seed.items()}
    calendar={r[0] for r in histories['515880']}
    history=[r for r in histories['004433'] if r[0] in calendar]
    states={c:band(history if c=='004433' else histories[c],c=='004433') for c in ('004433','515880','561380','932056')}
    journal=prior.get('journal',[])
    if refresh:
        for c in ('515880','004433'):
            s=states[c]
            if c in errors or s['day']<'2026-12-02' or (now.date()-pd.Timestamp(s['day']).date()).days>1:continue
            if not any(j['code']==c and j['day']==s['day'] for j in journal):
                journal.append(dict(code=c,version=VERSION,observed=now.isoformat(),**s))
    result=dict(access=access,exitPrices=[r[:2] for r in histories['000051'][-750:]],updates=dates,latest={c:r[-1] for c,r in histories.items()},states=states,journal=journal,errors=errors if refresh else prior.get('errors',{}))
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding='utf8')
    tmp.replace(path)
    return result

def table(headers,rows):
    def cells(row,tag):return ''.join(f'<{tag}>{escape(str(x)) if x is not None else "—"}</{tag}>' for x in row)
    return '<div style="overflow-x:auto"><table><thead><tr>'+cells(headers,'th')+'</tr></thead><tbody>'+''.join('<tr>'+cells(row,'td')+'</tr>' for row in rows)+'</tbody></table></div>'

def research_details():
    parts=[]
    for name in ASSETS:
        rows=[r for r in RESEARCH['experiments'] if r['asset']==name]
        if not rows:continue
        parts.append('<details><summary>'+escape(name)+'</summary>'+table(['年','规则','开始','截止','投入年化%','净盈亏元','最大回撤%','峰值本金元','利用率%','买/卖','预算收益%'],(
            [r['window'],r['rule'],r['start'],r['end'],round(r['annual'],2) if r['annual'] is not None else None,round(r['pnl'],2),round(r['drawdown'],2) if r['drawdown'] is not None else None,round(r['capital'],2),round(r['utilization'],2),f"{r['buys']}/{r['sells']}",round(r['pnl']/20,3)] for r in rows))+'</details>')
    for title,key in [('胜率、持仓周期与组合回撤','supplement'),('相关性与错峰','correlations')]:
        lines=RESEARCH[key].splitlines();body=[]
        while lines:
            line=lines.pop(0)
            if line.startswith('|'):
                rows=[]
                while lines and lines[0].startswith('|'):rows.append(lines.pop(0))
                body.append(table(line.strip('|').split('|'),[r.strip('|').split('|') for r in rows[1:]]))
            elif line.strip():body.append('<p>'+escape(line.strip('# '))+'</p>')
        parts.append('<details><summary>'+title+'</summary>'+''.join(body)+'</details>')
    return '<section class="card"><h2>正式监测 · 研究复核</h2><p>Test 2026-12-02.2 · 2026-12-02 导入 · 行情截至12月1日。历史模拟，新增策略等待前瞻验证。科创50自11月29日启用。</p><p>每笔10元，预算2000元。投入年化以净现金占用峰值为本金，含空仓时间；预算收益按盈亏÷2000。短样本期限留空。</p>'+''.join(parts)+'</section>'

def product_info(a,data):
    c=a['otc'];row=data['latest'].get(c)
    if not row:return '<p>暂无核实的场外联接产品。</p>'
    access=data.get('access',{}).get(c,{})
    terms=[access['url'],*access['terms']] if access else a.get('terms') or []
    checked=access.get('day','2026-12-02 研究快照')
    annual=next((x for x in terms if '管理费率' in x),'')
    total=sum(map(float,re.findall(r'([\d.]+)%',annual)))
    source='004433自身含分红净值' if c=='004433' else str(a['exchange_etf'])+' ETF行情'
    return (f'<div data-product="{c}"><p>监测ETF {a["exchange_etf"]} · 信号源 {source}</p><p>{escape(a["product"])} {c} · 单位净值 {row[1]}（{row[0]}）</p>'
        f'<p>公开申赎状态（{row[0]}）{escape(str(row[3]))} / {escape(str(row[4]))}。支付宝、微信当日额度与截止时间待确认。</p>'
        f'<details><summary>费率、限购与执行条件</summary><p>销售条款 {checked} · 名义年费合计 {total:.2f}%</p>'+''.join('<p>'+escape(t)+'</p>' for t in terms[1:])+'</details></div>')

def sector_summaries(data):
    rows=[]
    for name in INDUSTRIES:
        a=ASSETS[name]
        code=a['otc'] if name=='有色金属' else a['exchange_etf'] or '932056'
        state=data['states'][code]
        observe=name in ('海洋经济','电网设备')
        event=state['event']
        invalid=code in data['errors']
        status='watch'
        if not invalid and not observe and event and event[0]==state['day']:
            status='buy' if state['held'] else 'exit'
        rows.append(dict(symbol=code,name=name,date=state['day'],asset_type='monitor_band',
            action=dict(buy='买入',exit='退出',watch='观察')[status],status=status,
            reason='行情刷新失败，沿用历史观测' if invalid else '仅观察趋势' if observe else '理论持有' if state['held'] else '理论空仓',
            metrics=dict(price=state['value']),details=dict(strategy_version=VERSION,observation_only=observe)))
    return rows

def additions(data):
    from asset_states import render_rail
    cards=[]
    for summary in sector_summaries(data):
        name=summary['name']
        a=ASSETS[name];code=a['otc'] if name=='有色金属' else a['exchange_etf'] or '932056'
        s=data['states'][code];observe=name in ('电网设备','海洋经济')
        reason=summary['reason']
        event=s['event']
        status='watch' if observe or not event or event[0]!=s['day'] else ('buy' if s['held'] else 'exit')
        rail='' if observe else render_rail(summary)
        info=product_info(a,data)
        cards.append(f'<article class="card" data-asset-symbol="{code}"><h2>{name} <span class="muted">{code}</span></h2><p>{s["day"]} · {"含分红指数" if name=="有色金属" else "收盘"} {s["value"]:.4f} · MA16 {s["ma"]:.4f}</p>{rail}<p>{reason} · '+('研究观察' if observe else VERSION+' · 历史筛选，前瞻记录中。最近转换 '+(' '.join(event) if event else '暂无'))+'</p>'+info+'</article>')
    return ''.join(cards)

def loaded(directory=None):
    folder=Path(directory or ROOT/'docs')
    data=read(folder/'monitor_snapshot.json',None)
    if data:return data
    # Local previews can use the pinned public observations without network access.
    seed=read(RELEASE/'seed.json',{})
    return dict(exitPrices=[r[:2] for r in seed['000051'][-750:]],latest={c:r[-1] for c,r in seed.items()},states={c:band(seed[c],c=='004433') for c in ('004433','515880','561380','932056')},errors={},journal=[])
