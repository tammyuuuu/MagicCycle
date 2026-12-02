"""Public display quotes and disclosed costs. No values here are strategy inputs."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timedelta,timezone
from pathlib import Path
import json,re
import requests
from bs4 import BeautifulSoup

ETF=('510500','588000','513100','588170','515880','512400','561380')
OTC=('006087','011609','012870','024418','007818','004433','023639')
ZONE=timezone(timedelta(hours=8))

def overview(code,day):
    for base in ('https://fundf10.eastmoney.com/','https://fund.eastmoney.com/f10/'):
        url=base+'jbgk_'+code+'.html'
        r=requests.get(url,timeout=12)
        if not r.ok:continue
        soup=BeautifulSoup(r.content.decode('utf8'),'html.parser')
        fields={t.get_text(strip=True):t.find_next_sibling('td').get_text(strip=True) for t in soup.select('th') if t.find_next_sibling('td')}
        parts=[]
        for k in ('管理费率','托管费率','销售服务费率'):
            raw=fields.get(k,'')
            m=re.match(r'(\d+(?:\.\d+)?)%',raw)
            if m:parts.append(float(m[1]))
            elif k=='销售服务费率' and raw.startswith('---'):parts.append(None)
            else:break
        if len(parts)==3 and code in soup.get_text():
            return dict(parts=parts,total=round(sum(x for x in parts if x is not None),4),url=url,day=day)
    raise ValueError('费用披露缺失')

def quote(code,today):
    if code in ETF:
        sym='sh'+code
        url='https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'
        r=requests.get(url,params={'param':f'{sym},day,,{today},12,'},timeout=15)
        r.raise_for_status()
        rows=r.json()['data'][sym]['day']
        pair=[x for x in rows if x[0]<=today][-2:]
        prev,latest=pair
        price=float(latest[2])
        return dict(price=price,day=latest[0],pct=100*(price/float(prev[2])-1),url=url)
    url='https://api.fund.eastmoney.com/f10/lsjz'
    r=requests.get(url,params=dict(fundCode=code,pageIndex=1,pageSize=5,endDate=today),headers={'Referer':'https://fundf10.eastmoney.com/'},timeout=15)
    r.raise_for_status()
    row=r.json()['Data']['LSJZList'][0]
    return dict(price=float(row['DWJZ']),day=row['FSRQ'],pct=float(row['JZZZL']) if row['JZZZL'] else None,url=url)

def refresh(directory):
    path=Path(directory)/'display_quotes.json'
    saved=json.loads(path.read_text(encoding='utf8')) if path.exists() else {}
    now=datetime.now(ZONE);day=now.date().isoformat()
    end=(now.date()-timedelta(days=now.hour<16)).isoformat()
    def task(code):
        item=saved.get(code,{}).copy()
        for field,get in [('quote',lambda:quote(code,end)),('fee',lambda:overview(code,day))]:
            if field=='fee' and code not in ETF:continue
            try:
                value=get()
                if field=='quote' and value['day']<item.get(field,{}).get('day',''):raise ValueError('日期倒退')
                item[field]=value
                item.pop(field+'_error',None)
            except (requests.RequestException,ValueError,KeyError,IndexError,TypeError):
                item[field+'_error']=day
        return code,item
    with ThreadPoolExecutor(max_workers=5) as pool:result=dict(pool.map(task,ETF+OTC))
    if 'signal_observations' in saved:result['signal_observations']=saved['signal_observations']
    path.write_text(json.dumps(result,ensure_ascii=False),encoding='utf8')
    return result

def observe_signals(directory, summaries, previous=()):
    """Retain adjacent published observations so a repeated permission is counted once."""
    from datetime import date
    from close_validation import previous_session
    path=Path(directory)/'display_quotes.json'
    data=json.loads(path.read_text(encoding='utf8')) if path.exists() else {}
    history=data.setdefault('signal_observations',{})
    for row in [*previous,*summaries]:
        if not row or row.get('symbol') not in ('510500','513100','588000'):continue
        day=row.get('date')
        details=row.get('details',{})
        if not day or details.get('data_warning') or details.get('insufficient_history') or row['status']=='error':continue
        values=history.setdefault(row['symbol'],{})
        values[day]=dict(status=row['status'],target=details.get('target_exposure'),version=details.get('strategy_version'))
        history[row['symbol']]=dict(sorted(values.items())[-3:])
    for values in history.values():
        for day,obs in values.items():
            try:prior=values.get(previous_session(date.fromisoformat(day)).isoformat())
            except ValueError:prior=None
            obs['transition']=bool(prior and prior['version']==obs['version'] and (
                (obs['status']=='buy' and prior['status'] not in ('buy','add') and obs['target'] is None) or
                (obs['status']=='exit' and prior['status']!='exit' and
                 (prior['target']==1 or obs['target'] is None and prior['status'] in ('buy','watch','add','reduce')))))
    path.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
