(() => {
  const L=window.PersonalLedger, $=id=>document.getElementById(id);
  const storageKey='xingxun_personal_v1', backupKey=storageKey+'_previous';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>v==null?'—':v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const units=v=>v==null?'未提供':v.toLocaleString('zh-CN',{maximumFractionDigits:8});
  function gain(v,format=money){
    if(v==null)return '—';
    return '<span class="'+(v>0?'return-up':v<0?'return-down':'')+'">'+(v>0?'+':'')+format(v)+'</span>';
  }
  const dayDesc=(a,b)=>(b.date||'').localeCompare(a.date||'');
  const normalizeName=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
  const publicNames=new Map();
  let indexedNames;
  function indexName(map,code,name){
    if(!/^\d{6}$/.test(code)||!name)return;
    const k=normalizeName(name);
    map.set(k,!map.has(k)||map.get(k)===code?code:null);
  }
  let accountNames=new Map();
  function codeFor(r){
    if(!r.code?.startsWith('名称/'))return r.code;
    const k=normalizeName(r.name||r.code.slice(3)),c=publicNames.get(k),local=accountNames.get(k);
    if(c===null||local===null||c&&local&&c!==local)return r.code;
    return c||local||r.code;
  }
  function periodOf(t,periods){
    return periods.find(p=>t.cycleId?p.id===t.cycleId:p.channel===t.channel&&codeFor(p)===codeFor(t)&&t.date>=p.startDate&&t.date<=p.date);
  }
  const pct=v=>v==null?'—':(v*100).toFixed(2)+'%';
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  let messageTimer;
  const status=v=>{clearTimeout(messageTimer);$('workspaceStatus').textContent=v;messageTimer=setTimeout(()=>{if($('workspaceStatus').textContent===v)$('workspaceStatus').textContent='';},8000);};
  let parsedRaw,parsedLedger;
  function load(){
    const raw=localStorage.getItem(storageKey);
    if(parsedRaw===raw&&parsedLedger)return parsedLedger;
    const m=raw===null?{ledger:L.empty()}:L.merge(L.empty(),JSON.parse(raw),new Map(),false);
    if(m.conflicts?.length||m.duplicates?.length)throw Error('本地账本有冲突，请保留原数据');
    parsedRaw=raw;parsedLedger=m.ledger;
    return parsedLedger;
  }
  function save(data){
    const old=localStorage.getItem(storageKey);
    const check=L.merge(L.empty(),data,new Map(),false);
    if(check.conflicts.length||check.duplicates.length)throw Error('账本标识冲突，请核对后保存');
    localStorage.setItem(backupKey,old??JSON.stringify(L.empty()));
    localStorage.setItem(storageKey,JSON.stringify(data));
    renderActive();status('已保存到此浏览器');
  }
  async function mutate(fn){
    const run=()=>fn(JSON.parse(JSON.stringify(load())));
    try{if(navigator.locks)await navigator.locks.request(storageKey,run);else run();}catch(e){status(e.message);}
  }
  function download(data,suffix,md=false){
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([md?data:JSON.stringify(data,null,2)],{type:md?'text/markdown;charset=utf-8':'application/json;charset=utf-8'}));
    a.href=url;a.download='xingxun-private-'+suffix+'-'+today()+(md?'.md':'.json');a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function preview(file,choices=new Map()){
    if($('ledgerPrefs').open)$('ledgerPrefs').close();
    const base=load(),m=L.merge(base,file,choices),box=$('ledgerPreview');
    const baseline=JSON.stringify(base);
    const differences=L.snapshotDifferences(m.ledger,m.changes,quotes);
    box.hidden=false;
    box.innerHTML='<h3>核对入账</h3><p>待写入 '+m.changes.length+' · 重复 '+m.duplicates.length+' · 冲突 '+m.conflicts.length+'</p>'+
      (m.evidenceAdded?'<small>另存 '+m.evidenceAdded+' 条未入账截图资料</small>':'')+
      (m.changes.some(r=>r.type==='nav')?'<details><summary>公开单位净值 · '+m.changes.filter(r=>r.type==='nav').length+' 条</summary><pre>'+esc(m.changes.filter(r=>r.type==='nav').map(r=>[r.code,r.date,r.price,r.action].filter(Boolean).join(' · ')).join('\n'))+'</pre></details>':'')+
      m.changes.filter(r=>r.type!=='nav').map(r=>'<details><summary>'+esc([r.date,L.label[r.type],r.name||r.code||'',r.amount??r.value??''].join(' · '))+'</summary><pre>'+esc(JSON.stringify(r,null,2))+'</pre></details>').join('')+
      m.questions.map(q=>'<div><details><summary>'+esc((q.similar?'疑似同笔成交':'记录冲突')+' · '+(q.r.name||q.r.code||q.r.id))+'</summary><small>本机 / 此次导入</small><pre>'+esc(JSON.stringify(q.old,null,2)+'\n'+JSON.stringify(q.r,null,2))+'</pre></details><select aria-label="合并方式" data-resolve="'+q.i+'"><option value="">请选择处理方式</option><option value="keep">保留已有记录</option>'+(q.canReplace?'<option value="replace">采用导入内容</option>':'')+(q.similar?'<option value="additional">确认是另一笔成交</option>':'')+'</select></div>').join('')+
      (differences.length?'<h4>截图与账本存在差异</h4>'+differences.map(({r,field,actual,estimate})=>'<small>'+esc([r.date,r.channel,r.name||r.code,field].join(' · '))+'：系统 '+units(estimate)+'，截图 '+units(actual)+'</small>').join('')+'<label><input type="checkbox" data-accept> 已核对，采用截图快照</label>':'')+
      '<div class="actions"><button class="btn" data-ok>确认入账</button><button class="btn gray" data-cancel>取消</button></div>';
    for(const select of box.querySelectorAll('[data-resolve]')){
      const index=Number(select.dataset.resolve);select.value=choices.get(index)||'';
      select.onchange=()=>{choices.set(index,select.value);preview(file,choices);};
    }
    const accept=box.querySelector('[data-accept]');
    const ready=()=>box.querySelector('[data-ok]').disabled=(!m.changes.length&&!m.evidenceAdded)||!!m.conflicts.length||!!accept&&!accept.checked;
    if(accept)accept.onchange=ready;
    ready();
    box.querySelector('[data-ok]').onclick=()=>mutate(current=>{
      if(JSON.stringify(current)!==baseline){preview(file);throw Error('账本已更新，请重新核对');}
      save(m.ledger);box.hidden=true;window.dispatchEvent(new Event('ledger-committed'));
    });
    box.querySelector('[data-cancel]').onclick=()=>{box.hidden=true;};
    box.scrollIntoView({block:'start'});
  }
  const navCacheKey=storageKey+'_unit_nav';
  let savedNav={};
  try{savedNav=JSON.parse(localStorage.getItem(navCacheKey)||'{}')||{};}catch{}
  let navActions={};
  try{navActions=JSON.parse(localStorage.getItem(navCacheKey+'_actions')||'{}')||{};}catch{}
  let marketTable={},marketActions={},historyDays=[],nextMarketRetry=0,pendingFetch=false;
  const marketCheckKey=navCacheKey+'_checked';
  const importedPrices=new Map(),quoteCache=new Map();
  function quotes(code){
    if(!quoteCache.has(code)){
      const points=new Map([...(window.WORKSPACE_DATA?.funds?.[code]?.nav||[]),...(window.ACCOUNT_NAV_SNAPSHOT?.funds?.[code]?.nav||[]),...(importedPrices.get(code)||[]),...(savedNav[code]||[])]);
      const actions=new Map((importedPrices.get(code)||[]).filter(p=>p[2]).map(p=>[p[0],p[2]]));
      quoteCache.set(code,[...points].filter(([day,p])=>L.validDate(day)&&Number.isFinite(p)&&p>0).sort(([a],[b])=>a.localeCompare(b))
        .map(([d,p])=>[d,p,actions.get(d)||navActions[code]?.[d]]));
    }
    return quoteCache.get(code);
  }
  function marketCodes(records){
    return [...new Set(records.filter(r=>['holding','trade','cycle'].includes(r.type)&&/^\d{6}$/.test(r.code)).map(r=>r.code))].sort();
  }
  function retainMarket(codes){
    let changed=false;
    for(const code of codes){
      if(!marketTable[code])continue;
      const entries=new Map(savedNav[code]||[]);
      let updated=false;
      for(const [d,p] of marketTable[code])if(L.validDate(d)&&Number.isFinite(p)&&p>0&&entries.get(d)!==p){
        entries.set(d,p);updated=true;
      }
      if(updated)savedNav[code]=[...entries].sort(([a],[b])=>a.localeCompare(b));
      for(const [day,action] of Object.entries(marketActions[code]||{})){
        if(navActions[code]?.[day]===action)continue;
        (navActions[code]??={})[day]=action;updated=true;
      }
      changed ||= updated;
    }
    if(changed){
      localStorage.setItem(navCacheKey,JSON.stringify(savedNav));
      localStorage.setItem(navCacheKey+'_actions',JSON.stringify(navActions));
    }
    return changed;
  }
  const daysKey=navCacheKey+'_history';
  async function fetchMarketJson(url){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
    try{
      const response=await fetch(url,{signal:abort.signal,credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('行情未更新');
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  async function restoreMarketDays(days){
    if(!Array.isArray(days)||location.hostname!=='127.0.0.1')return;
    const records=load().records.filter(r=>/^\d{6}$/.test(r.code)&&['holding','trade','cycle'].includes(r.type));
    if(!records.length)return;
    const products=[...new Set(records.map(r=>r.code))].sort().join(',');
    const first=records.reduce((day,r)=>day<r.date?day:r.date,records[0].date);
    let saved={};try{saved=JSON.parse(localStorage.getItem(daysKey)||'{}')||{};}catch{}
    for(const day of days){
      if(!L.validDate(day)||day<first||saved[day]===products)continue;
      let values;try{values=await fetchMarketJson('./market-days/'+day+'.json');}catch{break;}
      for(const code of products.split(',')){
        const nav=values[code]?.price??values[code];
        if(!Number.isFinite(nav)||nav<=0)continue;
        if(values[code]?.action)(navActions[code]??={})[day]=values[code].action;
        const points=new Map(savedNav[code]||[]);
        points.set(day,nav);savedNav[code]=[...points].sort(([a],[b])=>a.localeCompare(b));
      }
      localStorage.setItem(navCacheKey,JSON.stringify(savedNav));
      localStorage.setItem(navCacheKey+'_actions',JSON.stringify(navActions));
      saved[day]=products;localStorage.setItem(daysKey,JSON.stringify(saved));
    }
  }
  async function refreshMarket(){
    if(pendingFetch||Date.now()<nextMarketRetry||document.hidden||activePage()!=='plan')return;
    const codes=marketCodes(model().records);
    if(!codes.length)return;
    const signature=codes.join(',');
    let checked;try{checked=JSON.parse(localStorage.getItem(marketCheckKey)||'null');}catch{}
    const age=Date.now()-Number(checked?.at);
    if(checked?.codes===signature&&age>=0&&age<1800000)return;
    pendingFetch=true;
    try{
      const data=await fetchMarketJson('./market_nav.json');
      if(!data?.funds||typeof data.funds!=='object'||Array.isArray(data.funds))throw Error('行情格式无效');
      marketTable=data.funds;marketActions=data.actions||{};
      const current=marketCodes(model().records);
      let changed=false,stored=true;
      try{changed=retainMarket(current);}catch{changed=true;stored=false;}
      if(changed)refreshPrices();
      if(stored)try{localStorage.setItem(marketCheckKey,JSON.stringify({codes:current.join(','),at:Date.now()}));}catch{}
      $('ledgerMarketStatus').textContent='';
      historyDays=data.historyDays||[];
      if(historyDays.length){await restoreMarketDays(historyDays);refreshPrices();}
    }catch{
      nextMarketRetry=Date.now()+300000;
      $('ledgerMarketStatus').textContent='行情暂未更新，沿用本机已有数据。';
    }finally{pendingFetch=false;}
  }
  window.addEventListener('ledger-committed',async()=>{
    if(!historyDays.length)return;
    try{await restoreMarketDays(historyDays);refreshPrices();}catch{status('历史净值尚未补齐，沿用本机已保存的日期');}
  });
  const checkMarket=()=>refreshMarket().catch(()=>{});
  window.addEventListener('focus',checkMarket);
  window.addEventListener('online',()=>{nextMarketRetry=0;scheduleExtras();});
  setInterval(checkMarket,1800000);
  const observed=()=>window.XingxunSignals?.observed()||[];
  function signalFor(t,observations){
    const asset=window.PRODUCT_ASSETS?.products?.[t.code]?.asset;
    const symbol=t.signalCode||({'006087':'510500','011609':'588000','012870':'513100','024418':'588170','007818':'515880','004433':'004433'})[t.code]||({nasdaq100:'513100',sp500:'513500',csi500:'510500',csi300:'510300',gold:'518850'})[asset]||t.code;
    return observations.find(s=>s.date===(t.submittedDate||t.date)&&s.code===symbol)??null;
  }
  let caseKind='cycle',reviewState='all',reviewPlatform='',tradeLimit=12;
  let holdingTab='ledgerPositions',holdingPlatform='',listData=null;
  const sorts={ledgerPositions:['value','rate','pnl','buy','duration'],ledgerClosed:['date','rate','pnl','buy','duration'],ledgerTrades:['time','amount']};
  const sortLabels={value:'市值',rate:'收益率',pnl:'收益金额',buy:'买入时间',duration:'持有时长',date:'清仓时间',time:'交易时间',amount:'交易金额'};
  let savedSort={};
  try{savedSort=JSON.parse(localStorage.getItem(storageKey+'_sorts')||'{}')||{};}catch{}
  function rememberSort(key,value){
    savedSort[key]=value;
    try{localStorage.setItem(storageKey+'_sorts',JSON.stringify(savedSort));}catch{}
  }
  function setSortOptions(){
    const select=$('holdSort');
    select.replaceChildren(...sorts[holdingTab].flatMap(key=>['desc','asc'].map(dir=>new Option(sortLabels[key]+' '+(dir==='asc'?'↑':'↓'),key+'-'+dir))));
    if([...select.options].some(o=>o.value===savedSort[holdingTab]))select.value=savedSort[holdingTab];
  }
  function compareValues(x,y,dir){
    if(x==null||y==null)return Number(x==null)-Number(y==null);
    const diff=typeof x==='string'?x.localeCompare(y):x-y;
    return dir==='asc'?diff:-diff;
  }
  function sortList(items,tab){
    const [key,dir]=(savedSort[tab]||sorts[tab][0]+'-desc').split('-');
    return items.sort((a,b)=>compareValues(a[key],b[key],dir)||dayDesc(a,b));
  }
  function matchesHolding(r){
    const query=normalizeName($('holdQuery').value);
    return (!holdingPlatform||r.channel===holdingPlatform)&&(!query||normalizeName(r.name).includes(query)||normalizeName(codeFor(r)).includes(query));
  }
  const fields={reason:'买卖原因',evaluation:'决策评价',lesson:'经验教训',next:'改进方向'};
  const sideLabel={buy:'买入',sell:'卖出',switchIn:'转换入',switchOut:'转换出',dividend:'分红'};
  const title=t=>[t.date,t.type==='cycle'?'周期清仓':t.method||sideLabel[t.side],t.name||t.code].join(' · ');
  const amountText=v=>v==null?'待补':money(v)+' 元';
  function caseMetric(r,key){
    const cycle=r.type==='cycle';
    if(key==='buy')return cycle?r.startDate:['buy','switchIn'].includes(r.side)?r.date:null;
    if(key==='sell')return cycle||['sell','switchOut'].includes(r.side)?r.date:null;
    const pnl=r.reportedPnl??fillProfits.get(r.id);
    if(key==='pnl')return pnl;
    if(r.reportedReturn!=null)return r.reportedReturn;
    if(!cycle&&['sell','switchOut'].includes(r.side)&&r.amount!=null&&pnl!=null&&r.amount-pnl>0)return pnl/(r.amount-pnl);
    return null;
  }
  function cases(records){
    const from=$('reviewFrom').value,to=$('reviewTo').value;
    if(from&&to&&from>to)throw Error('开始日期须早于或等于结束日期');
    const periods=records.filter(r=>r.type==='cycle'),trades=records.filter(r=>r.type==='trade');
    const notes=new Map(records.filter(r=>r.type==='note').map(r=>[r.tradeId,r]));
    const observations=[...records.filter(r=>r.type==='signal'),...observed()];
    const linked=new Map(trades.map(t=>[t.id,periodOf(t,periods)]));
    const reviewed=id=>L.noteFields.some(k=>notes.get(id)?.[k]?.trim());
    const query=normalizeName($('caseQuery').value),[sort,dir]=$('caseSort').value.split('-');
    const output=(caseKind==='cycle'?periods:trades).filter(r=>(!reviewPlatform||r.channel===reviewPlatform)&&
      (reviewState==='all'||reviewed(r.id)===(reviewState==='reviewed'))&&(!from||r.date>=from)&&(!to||r.date<=to)&&
      (!query||normalizeName(r.name).includes(query)||normalizeName(codeFor(r)).includes(query)));
    output.sort((a,b)=>{
      const x=caseMetric(a,sort),y=caseMetric(b,sort);
      return compareValues(x,y,dir)||dayDesc(a,b);
    });
    const navCache=new Map();
    return output.map(r=>{
      const note=notes.get(r.id)??null;
      if(r.type==='cycle')return {kind:'cycle',cycle:r,trades:trades.filter(t=>linked.get(t.id)?.id===r.id),note};
      if(!navCache.has(r.code)){
        const prices=records.filter(p=>p.type==='holding'&&p.code===r.code&&(p.price>0||(p.quantity>0&&p.value>0))).map(p=>[p.date,p.price??p.value/p.quantity]);
        navCache.set(r.code,[...new Map([...prices,...quotes(r.code)])].sort((a,b)=>a[0].localeCompare(b[0])));
      }
      const nav=navCache.get(r.code),latest=nav.at(-1),base=r.price??(r.channelTime?null:nav.find(p=>p[0]===r.date)?.[1]);
      const performance=latest&&base&&latest[0]>r.date?{from:r.date,to:latest[0],startPrice:base,endPrice:latest[1],priceReturn:latest[1]/base-1}:null;
      return {kind:'trade',trade:r,cycle:linked.get(r.id)??null,signal:signalFor(r,observations),performance,note};
    });
  }
  function context(c){
    const p=c.cycle;
    const lines=[];
    if(p)lines.push(p.startDate+' 至 '+p.date+' · 已清仓','周期实际收益 '+amountText(p.reportedPnl)+'（'+pct(p.reportedReturn)+'） · 清仓后涨跌 '+pct(p.postExitReturn));
    if(c.kind==='cycle')lines.push('已关联 '+c.trades.length+' 条交易明细');
    else{
      lines.push('成交额 '+amountText(c.trade.amount)+' · 份额 '+units(c.trade.quantity));
      if(c.trade.channelTime)lines.push('平台记录 '+c.trade.channelTime);
      else if(c.trade.submittedDate)lines.push('交易日 '+c.trade.submittedDate+' · 确认日 '+c.trade.date);
      if(c.trade.counterparty)lines.push((c.trade.side==='switchIn'?'转换自 ':'转换至 ')+c.trade.counterparty);
      if(c.trade.reportedPnl!=null)lines.push('本笔实际收益 '+amountText(c.trade.reportedPnl));
      if(c.signal)lines.push('同日策略 · '+c.signal.action+' '+(c.signal.reason||''));
      if(c.performance)lines.push('至 '+c.performance.to+' 标的价格变动 '+pct(c.performance.priceReturn));
    }
    return lines;
  }
  function review(records){
    const root=$('ledgerCases');
    let list;try{list=cases(records);}catch(e){root.textContent=e.message;return;}
    root.innerHTML=list.map((c,i)=>{
      const r=c.trade||c.cycle;
      const transactions=c.kind==='cycle'&&c.trades.length?'<details><summary>周期内交易</summary>'+c.trades.map(t=>'<p>'+esc(title(t)+' · '+amountText(t.amount))+'</p>').join('')+'</details>':'';
      const completed=L.noteFields.some(k=>c.note?.[k]?.trim());
      const label=r.type==='cycle'?'持有周期':r.method||sideLabel[r.side];
      const interval=c.cycle?c.cycle.startDate+' — '+c.cycle.date:'';
      const timeline=c.kind==='cycle'?interval:[r.date+' · '+label,interval].filter(Boolean).join(' / ');
      const summary='<span><b>'+esc(r.name||r.code)+'</b><small>'+esc(timeline)+'</small><small>'+esc(r.channel)+' · '+(completed?'已复盘':'待复盘')+'</small></span>'+
        '<span class="case-money"><b>'+gain(caseMetric(r,'rate'),pct)+'</b><small>'+gain(caseMetric(r,'pnl'))+' 元</small></span>';
      return '<details class="case-row" tabindex="-1" data-review-id="'+esc(r.id)+'"><summary class="fund-summary">'+summary+'</summary><div class="case-body"><small>'+esc(r.channel+' · '+codeFor(r))+'</small><p>'+context(c).map(esc).join('<br>')+'</p>'+transactions+'<form class="case-edit" data-case="'+i+'">'+Object.entries(fields).map(([k,v])=>'<label>'+v+'<textarea rows="2" name="'+k+'">'+esc(c.note?.[k])+'</textarea></label>').join('')+'<button class="btn gray">保存复盘</button></form></div></details>';

    }).join('')||'<div class="card">当前范围内暂无案例</div>';
    root.querySelectorAll('form').forEach(form=>form.onsubmit=e=>{
      e.preventDefault();const c=list[+form.dataset.case], values=Object.fromEntries([...new FormData(form)].filter(([,v])=>v.trim()));
      mutate(d=>{
        const prior=d.records.find(r=>r.type==='note'&&r.tradeId===(c.trade||c.cycle).id);
        if(JSON.stringify(prior??null)!==JSON.stringify(c.note))throw Error('复盘已在其他页面更新，请重新打开');
        const note=L.validate({id:prior?.id??crypto.randomUUID(),type:'note',date:today(),tradeId:(c.trade||c.cycle).id,...values});
        d.records=d.records.filter(r=>r!==prior);d.records.push(note);save(d);
      });
    });
  }
  function reviewLink(id,label){
    return '<button type="button" class="link-button" data-open-case="'+esc(id)+'">'+label+'</button>';
  }
  let fillProfits=new Map();
  function tradeInfo(t){
    const dates=t.channelTime?'平台记录 '+t.channelTime+(t.confirmedDate?' · 确认 '+t.confirmedDate:''):(t.submittedDate?'交易 '+t.submittedDate+' · ':'')+'确认 '+t.date;
    return '<div class="trade-detail"><b>'+esc(t.method||sideLabel[t.side])+'</b> · '+amountText(t.amount)+'<small>'+esc(dates)+' · 份额 '+units(t.quantity)+' · 净值 '+units(t.price)+'</small>'
      +(t.conversionId?'<small>'+esc([t.pricingDate&&'净值日 '+t.pricingDate,t.fee!=null&&'手续费 '+money(t.fee)+' 元',t.refund!=null&&'退回 '+money(t.refund)+' 元',t.order&&'订单 '+t.order].filter(Boolean).join(' · '))+'</small>':'')
      +(t.displayedShares!=null?'<small>转换记录所示 '+units(t.displayedShares)+' 份</small>':'')
      +(t.counterparty?'<small>'+esc((t.side==='switchIn'?'转换自 ':'转换至 ')+t.counterparty)+'</small>':'')
      +(fillProfits.has(t.id)?'<small>本笔已实现 '+gain(fillProfits.get(t.id))+' 元</small>':'')+reviewLink(t.id,'逐笔复盘')+'</div>';
  }
  function fundRow(name,caption,values,details){
    return '<details class="fund-record"><summary class="fund-summary"><span><b>'+esc(name)+'</b><small>'+esc(caption)+'</small></span><span>'+values+'</span></summary><div class="fund-detail">'+details+'</div></details>';
  }
  function cycleInfo(c,trades){
    const hasCode=!c.code.startsWith('名称/');
    const interval=c.startDate?c.startDate+' 至 '+c.date:'清仓记录 · '+c.date;
    const metrics=(c.reportedPnl!=null?gain(c.reportedPnl)+' 元':'未提供')+' · 收益率 '+(c.reportedReturn!=null?gain(c.reportedReturn,pct):'未提供');
    const post=c.postExitReturn!=null?'清仓后涨跌 '+gain(c.postExitReturn,pct):'清仓后涨跌未提供';
    return '<section class="fund-period"><b>'+esc(interval)+'</b><small>'+esc(c.channel)+' · '+(hasCode?esc(c.code):'基金代码待补')+'</small><p>周期收益 '+metrics+'</p><small>'+post+'</small>'
      +(c.type==='cycle'?reviewLink(c.id,'持有周期复盘'):c.derived?reviewLink(c.tradeId,'清仓交易复盘'):'<small>仅有清仓记录，完整周期待补</small>')
      +(c.type==='cycle'&&(c.subscribed!=null||c.redeemed!=null)?'<small>申购 '+amountText(c.subscribed)+' · 赎回 '+amountText(c.redeemed)+'</small>':'')
      +(trades.length?'<details open><summary>交易明细（'+trades.length+'）</summary>'+trades.map(tradeInfo).join('')+'</details>':'<small>尚无关联交易明细</small>')+'</section>';
  }
  function renderClosed(records,coverage){
    const periods=records.filter(r=>r.type==='cycle');
    const others=L.positions(records,true,quotes).filter(p=>!periods.some(c=>c.channel===p.channel&&c.code===p.code&&(c.date===p.date||p.derived&&c.startDate<=p.date&&c.date>=p.date)));
    const all=[...periods,...others].sort(dayDesc);
    const visible=all.filter(matchesHolding);
    const cycles=visible.filter(r=>r.type==='cycle'||r.derived&&r.startDate),known=cycles.filter(r=>r.reportedPnl!=null);
    const products=new Set(visible.map(r=>JSON.stringify([r.channel,r.code])));
    const filtered=records.filter(r=>products.has(JSON.stringify([r.channel,r.code])));
    const sum=L.closedPnl(filtered,quotes);
    const winners=known.filter(c=>c.reportedPnl>0).length;
    $('closedStats').innerHTML=[['累计清仓收益（元）',gain(sum)],['清仓周期数',cycles.length],['盈利周期占比',known.length?pct(winners/known.length):'—']].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
    const scope=[coverage==='partial'?'部分账本':'已收录周期','有收益记录 '+known.length+' 期'];
    $('closedScope').textContent=scope.join(' · ');
    const grouped=new Map(),linked=new Map();
    for(const t of records.filter(r=>r.type==='trade').sort(dayDesc)){
      // For a legacy closure without a period ID, use the next closure of that account/product.
      const period=periodOf(t,periods)||all.findLast(c=>c.channel===t.channel&&c.code===t.code&&c.date>=t.date);
      if(!period||period.type==='cycle'&&!periodOf(t,[period]))continue;
      if(!linked.has(period))linked.set(period,[]);
      linked.get(period).push(t);
    }
    for(const c of visible){
      const key=JSON.stringify([c.channel,c.code]);
      if(!grouped.has(key))grouped.set(key,[]);
      grouped.get(key).push(c);
    }
    const funds=[...grouped.values()].map(items=>{
      const recent=items[0],product=filtered.filter(r=>r.channel===recent.channel&&r.code===recent.code);
      const statement=product.filter(r=>r.type==='holding'&&r.quantity===0&&r.cumulativePnl!=null).sort(dayDesc)[0];
      const pnl=statement?L.closedPnl(product,quotes):items.every(c=>c.reportedPnl!=null)?items.reduce((v,c)=>v+c.reportedPnl,0):null;
      const period=items.find(c=>c.startDate);
      return {items,recent,date:period?.date??null,buy:period?.startDate??null,duration:period?.days??(period?(Date.parse(period.date)-Date.parse(period.startDate))/86400000:null),pnl,rate:period?.reportedReturn,statement};
    });
    $('closedFunds').innerHTML=sortList(funds,'ledgerClosed').map(({items,recent,date,pnl,rate,statement})=>{
      const count=items.filter(c=>c.type==='cycle').length;
      const caption=[recent.channel,recent.code.startsWith('名称/')?'':recent.code,date,count>1?count+' 期':''].filter(Boolean).join(' · ');
      const values=(pnl!=null?gain(pnl):'')+(rate!=null?'<small>'+(items.length>1?'最近一期 ':'')+gain(rate,pct)+'</small>':'');
      const accountTotal=statement?'<p>'+esc(statement.date)+' 清仓状态下的产品累计收益 '+gain(statement.cumulativePnl)+' 元</p>':'';
      return fundRow(recent.name||recent.code,caption,values,accountTotal+items.map(c=>cycleInfo(c,linked.get(c)||[])).join(''));
    }).join('')||'暂无已清仓基金';
  }
  function currentLot(p,records,closures){
    const related=records.filter(r=>r.channel===p.channel&&r.code===p.code);
    const lastClose=closures.findLast(c=>c.channel===p.channel&&c.code===p.code)?.date;
    const anchor=related.filter(r=>r.type==='holding').sort(dayDesc)[0];
    let trades=related.filter(r=>r.type==='trade'&&!r.cycleId&&(!lastClose||r.date>lastClose)).sort((a,b)=>a.date.localeCompare(b.date));
    let buy=trades.findLast(t=>t.opening)?.date||anchor?.zeroFeeBuyFrom;
    if(!buy){
      const exit=trades.findLast(t=>['sell','switchOut'].includes(t.side));
      const buys=trades.filter(t=>(!exit||t.date>exit.date)&&['buy','switchIn'].includes(t.side));
      const coveredCost=buys.length&&buys.every(t=>t.amount!=null)&&p.cost!=null&&Math.abs(buys.reduce((sum,t)=>sum+t.amount,0)-p.cost)<.005;
      if(coveredCost||lastClose||anchor?.stableFrom&&trades.length===1&&trades[0].side==='switchIn')buy=(lastClose?trades.find(t=>['buy','switchIn'].includes(t.side)):buys[0])?.date;
    }
    const cutoff=buy||related.filter(r=>r.type==='holding'&&r.value>0&&(!lastClose||r.date>lastClose)).map(r=>r.date).sort()[0];
    trades=cutoff?trades.filter(t=>t.date>=cutoff).reverse():[];
    const duration=buy?(Date.parse(p.navDate||p.date)-Date.parse(buy))/86400000:null;
    return {...p,trades,buy,duration,pnl:p.reportedPnl,rate:p.reportedReturn??(p.cost>0&&p.reportedPnl!=null?p.reportedPnl/p.cost:null)};
  }
  function renderList(){
    if(!listData)return;
    const {records,active,coverage,closures}=listData;
    if(holdingTab==='ledgerClosed'){renderClosed(records,coverage);return;}
    if(holdingTab==='ledgerTrades'){
      const trades=sortList(records.filter(r=>r.type==='trade'&&matchesHolding(r)).map(t=>({...t,time:t.channelTime||t.date})),'ledgerTrades');
      $('ledgerTrades').innerHTML=trades.slice(0,tradeLimit).map(t=>fundRow(t.name||t.code,[t.date,t.method||sideLabel[t.side],t.channel,/^\d{6}$/.test(t.code)?t.code:''].filter(Boolean).join(' · '),t.amount!=null?money(t.amount)+' 元':'',esc(t.channel)+' · '+esc(t.code)+tradeInfo(t))).join('')||'暂无成交';
      if(trades.length>tradeLimit){
        const more=document.createElement('button');more.className='link-button';more.textContent='更多交易';
        more.onclick=()=>{tradeLimit+=12;renderList();};$('ledgerTrades').append(more);
      }
      return;
    }
    const lots=active.filter(matchesHolding).map(p=>currentLot(p,records,closures));
    const ordered=sortList(lots,'ledgerPositions'),root=$('ledgerPositions');
    root.innerHTML=ordered.map(p=>{
      const trades=p.trades;
      const quantity=p.quantity==null?'份额暂无法还原':p.unitSource?'估算份额 '+p.quantity.toFixed(4)+' · '+esc(p.unitSource)+'（'+p.unitDate+'）':'确认份额 '+units(p.quantity);
      const margin=p.unitError?' · 按市值取整误差约 ±'+p.unitError.toFixed(5)+' 份':'';
      const detail='<p>'+quantity+margin+(p.quantity>0&&p.value==null?' · 可用净值待补':'')+(p.cost!=null?' · 剩余成本 '+money(p.cost)+' 元':'')+(p.realized!=null?' · 跟踪期已实现 '+gain(p.realized)+' 元':'')+(p.reportedReturn!=null?' · 持有收益率 '+gain(p.reportedReturn,pct):'')+'</p>'+(p.unitSource&&p.valuationSource?'<small>'+esc(p.valuationSource)+'</small>':'')
        +(p.navDate?'<small>净值日 '+esc(p.navDate)+'</small>':'')
        +(trades.length?'<div data-lot-trades></div>':'');
      const caption=[/^\d{6}$/.test(p.code)?p.code:'',p.channel].filter(Boolean).join(' · ');
      const values='<b>'+money(p.value)+'</b><small>'+gain(p.pnl)+' 元 · '+gain(p.rate,pct)+'</small>';
      return fundRow(p.name||p.code,caption,values,(p.buy?'<small>本轮买入 '+p.buy+' · 已持有 '+p.duration+' 天</small>':'')+detail);
    }).join('')||'暂无符合条件的持仓';
    [...root.querySelectorAll('.fund-record')].forEach((row,i)=>row.addEventListener('toggle',()=>{
      const host=row.querySelector('[data-lot-trades]');
      if(row.open&&host&&!host.childElementCount)host.innerHTML=ordered[i].trades.map(tradeInfo).join('');
    }));
  }
  const activePage=()=>['plan','review'].find(id=>!$('invest-'+id).classList.contains('hidden'));
  let currentModel,paintedModel,chartedHistory,monitorModel,curveVisible=!window.IntersectionObserver,extrasQueued=false;
  let accountReady=false,accountPending=false,namesPending=false;
  const afterPaint=fn=>requestAnimationFrame(()=>setTimeout(fn,0));
  function model(){
    const ledger=load(),coverage=ledger.coverage;
    if(currentModel?.ledger===ledger)return currentModel;
    const names=window.WORKSPACE_DATA?.fund_names;
    if(names!==indexedNames){
      publicNames.clear();
      for(const [code,name] of Object.entries(names||{}))indexName(publicNames,code,name);
      indexedNames=names;
    }
    accountNames=new Map();for(const r of ledger.records)indexName(accountNames,r.code,r.name);
    const records=ledger.records.map(r=>{const code=codeFor(r);return code===r.code?r:{...r,code};});
    importedPrices.clear();quoteCache.clear();
    for(const r of records.filter(r=>r.type==='nav')){
      if(!importedPrices.has(r.code))importedPrices.set(r.code,[]);
      importedPrices.get(r.code).push([r.date,r.price,r.action]);
    }
    const tracked=L.tracking(records,quotes),positions=tracked.positions;
    const pending=(ledger.unpostedObservations||[]).filter(r=>r.side==='sell'&&r.status?.startsWith('在途赎回'));
    fillProfits=tracked.fills;
    const active=positions.filter(p=>!p.closed),known=active.every(p=>p.value!=null),sum=active.reduce((a,p)=>a+(p.value??0),0);
    const market=known&&positions.length&&(active.length||coverage!=='partial')?money(sum):'—';
    const floating=active.length&&active.every(p=>p.reportedPnl!=null)?active.reduce((n,p)=>n+p.reportedPnl,0):null;
    return currentModel={ledger,coverage,records,tracked,pending,active,known,sum,market,floating};
  }
  function paintMetrics(state){
    const {market,floating,coverage,pending}=state;
    const h=state.history?.summary||{},latestTotal=state.history?.curves.combined.at(-1);
    const total=latestTotal&&!latestTotal.partial?latestTotal.value:null;
    $('ledgerMetrics').innerHTML=[['持仓总市值（元）',market],['累计盈亏',gain(total)],['持有收益',gain(floating)],['区间收益率',gain(h.rate,pct)],['年化收益率',gain(h.annualized,pct)],['最大回撤',gain(h.drawdown==null?null:-h.drawdown,pct)]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
    $('holdingsScope').textContent=[coverage==='partial'?'部分账本':'',latestTotal?'数据截至 '+latestTotal.date:'',h.curve?'收益率区间 '+h.curve[0].date+' 至 '+h.curve.at(-1).date:''].filter(Boolean).join(' · ');
    for(const r of pending){
      const line=document.createElement('div');
      line.textContent=(r.name||r.code)+' · '+r.channel+' · 在途赎回'+(Number.isFinite(r.quantity)?' '+r.quantity+' 份':'')+'，等待到账确认';
      $('holdingsScope').append(line);
    }
  }
  function renderPlan(state){
    if(paintedModel===state)return;
    const {active,known,sum,records,coverage,tracked}=state;
    const row=(a,b)=>'<div class="ledger-line"><span>'+a+'</span><span>'+b+'</span></div>';
    paintMetrics(state);
    const groups=new Map();for(const p of active){const k=p.category||window.PRODUCT_ASSETS?.assets?.[window.PRODUCT_ASSETS?.products?.[p.code]?.asset]?.name||'未分类';groups.set(k,(groups.get(k)||0)+(p.value??0));}
    $('ledgerAllocation').innerHTML=known&&sum>0?[...groups].map(([k,v])=>row(esc(k),money(v)+' · '+pct(v/sum))).join(''):'持仓市值不足';
    listData={records,active,coverage,closures:tracked.closures};
    renderList();
    $('ledgerCurve').textContent='正在加载收益走势…';
    paintedModel=state;
  }
  function renderActive(updateBudgetFields=true){
    const page=activePage(),state=model();
    if(page==='plan')renderPlan(state);
    else if(page==='review'&&(updateBudgetFields||!$('ledgerCases').querySelector('.case-row[open]')))review(state.records);
    if(!updateBudgetFields)return;
    const {records}=state;
    const settings=records.find(r=>r.type==='settings');
    $('ledgerBudget').value=settings?.budget??'';
    $('ledgerTotal').value=settings?.assets??'';
    $('ledgerRatio').value=settings?.ratio!=null?Number((settings.ratio*100).toFixed(6)):'';
    scheduleExtras();
  }
  function refreshPrices(){
    currentModel=null;
    if(activePage())renderActive(false);
    scheduleExtras();
  }
  function calculateHistory(records){
    const workerUrl=window.XINGXUN_ASSETS?.worker;
    if(!records.length)return Promise.resolve({curves:L.profitCurves(records),summary:{}});
    if(!workerUrl||!window.Worker||location.protocol==='file:')return new Promise((resolve,reject)=>{
      const calculate=()=>{
        try{resolve({curves:L.profitCurves(records,quotes),summary:L.accountHistories(records).at(-1)??{}});}
        catch(error){reject(error);}
      };
      if(window.requestIdleCallback)requestIdleCallback(calculate,{timeout:1500});else setTimeout(calculate,100);
    });
    const relevant=records.filter(r=>['trade','holding','cycle','equity','channelPnl'].includes(r.type));
    const prices=new Map([...new Set(relevant.map(r=>r.code).filter(Boolean))].map(code=>[code,quotes(code)]));
    return new Promise((resolve,reject)=>{
      const worker=new Worker(workerUrl);
      const finish=()=>{clearTimeout(timer);worker.terminate();};
      const failure=()=>{finish();reject(Error('收益计算暂未完成'));};
      const timer=setTimeout(failure,20000);
      worker.onerror=worker.onmessageerror=failure;
      worker.onmessage=event=>{finish();resolve(event.data);};
      try{worker.postMessage({records:relevant,prices});}catch{failure();}
    });
  }
  function loadHistory(state){
    if(!state.historyJob)state.historyJob=calculateHistory(state.records).then(result=>{
      state.history=result;
      if(state===currentModel&&activePage()==='plan')paintMetrics(state);
      return result;
    }).catch(error=>{state.historyJob=null;throw error;});
    return state.historyJob;
  }
  function showHistory(state){
    if(state.chartJob||state.history&&chartedHistory===state.history)return;
    state.chartJob=Promise.all([loadHistory(state),window.XingxunAssets?.chart()]).then(([data])=>{
      if(state!==currentModel||activePage()!=='plan'||!curveVisible)return;
      window.renderLedgerCurve($('ledgerCurve'),data.curves);
      chartedHistory=data;
    }).catch(()=>{
      if(state!==currentModel||activePage()!=='plan')return;
      const retry=document.createElement('button');retry.type='button';retry.className='btn gray';retry.textContent='重新加载';
      retry.onclick=()=>showHistory(state);
      $('ledgerCurve').replaceChildren('收益走势暂不可用。 ',retry);
    }).finally(()=>{state.chartJob=null;});
  }
  if(window.IntersectionObserver)new IntersectionObserver(([entry])=>{
    curveVisible=entry.isIntersecting;
    if(curveVisible&&currentModel&&activePage()==='plan')showHistory(currentModel);
  },{rootMargin:'160px'}).observe($('ledgerCurve'));
  function scheduleExtras(){
    if(extrasQueued)return;
    extrasQueued=true;
    afterPaint(()=>{
      extrasQueued=false;
      const page=activePage(),state=currentModel;
      if(!state||!page)return;
      if(state!==monitorModel){
        window.renderPersonalMonitor?.(state.records,state.tracked.positions,state.pending,state.ledger.unpostedObservations||[]);
        monitorModel=state;
      }
      if(page==='plan'){
        if(curveVisible)showHistory(state);
        else loadHistory(state).catch(()=>{});
        checkMarket();
      }
      if(!window.XingxunAssets)return;
      if(!accountReady&&!accountPending&&marketCodes(state.records).length){
        accountPending=true;
        window.XingxunAssets.account().then(()=>{accountReady=true;refreshPrices();}).catch(()=>{}).finally(()=>{accountPending=false;});
      }
      if(!namesPending&&!window.WORKSPACE_DATA?.fund_names&&state.ledger.records.some(r=>r.code?.startsWith('名称/'))){
        namesPending=true;
        window.XingxunAssets.names().then(refreshPrices).catch(()=>{}).finally(()=>{namesPending=false;});
      }
    });
  }
  function navigate(name){
    for(const id of ['plan','review','lab'])$('invest-'+id).classList.toggle('hidden',id!==name);
    for(const id of ['page-today','sec-today'])$(id)?.classList.toggle('hidden',name!=='today');
    document.querySelectorAll('#topnav a').forEach(a=>a.classList.toggle('active',(a.dataset.t||a.dataset.page)===name));
    if(name==='lab'&&!window.StrategyLab?.ready&&window.StrategyLab)window.StrategyLab.init(window.WORKSPACE_DATA);
    if(name==='plan'||name==='review')renderActive();
    if(name==='today'&&currentModel){
      const {records,tracked,pending,ledger}=currentModel;
      window.renderPersonalMonitor?.(records,tracked.positions,pending,ledger.unpostedObservations||[]);
    }
  }
  $('ledgerFile').onchange=async e=>{try{$('ledgerPreview').hidden=true;if(e.target.files[0])previewImport(JSON.parse(await e.target.files[0].text()));}catch(err){status(err.message);}finally{e.target.value='';}};
  $('equityForm').onsubmit=e=>{
    e.preventDefault();const f=new FormData(e.target),date=f.get('date');
    try{preview({...L.empty(),records:[{type:'equity',id:'equity-'+date,date,value:Number(f.get('value')),...(f.get('flow')!==''?{flow:Number(f.get('flow')),flowFrom:f.get('flowFrom')}:{})}]});}catch(err){status(err.message);}
  };
  const prefs=$('ledgerPrefs');
  $('ledgerSettings').onclick=()=>prefs.showModal();
  $('prefsClose').onclick=()=>prefs.close();
  prefs.onclick=e=>{if(e.target===prefs){const r=prefs.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)prefs.close();}};
  function budgetInputs(){
    const assets=$('ledgerTotal').value,percent=$('ledgerRatio').value;
    if((assets==='')!==(percent===''))throw Error('按比例计算需要同时填写总金融资产和投资比例');
    if(assets==='')return {};
    return {assets:Number(assets),ratio:Number(percent)/100};
  }
  function updateBudget(){
    const a=$('ledgerTotal').value,p=$('ledgerRatio').value;
    if(a!==''&&p!=='')$('ledgerBudget').value=(Number(a)*Number(p)/100).toFixed(2);
  }
  for(const id of ['ledgerTotal','ledgerRatio'])$(id).oninput=updateBudget;
  $('ledgerBudget').oninput=()=>{$('ledgerTotal').value='';$('ledgerRatio').value='';};
  $('budgetForm').onsubmit=e=>{e.preventDefault();mutate(d=>{
    const old=d.records.find(r=>r.type==='settings');d.records=d.records.filter(r=>r!==old);
    d.records.push(L.validate({id:old?.id||crypto.randomUUID(),type:'settings',date:today(),budget:Number($('ledgerBudget').value),...budgetInputs()}));save(d);
  });};
  $('ledgerExport').onclick=()=>{try{const d=load(), seen=observed();
      const links=d.records.filter(r=>r.type==='trade').map(t=>signalFor(t,seen)).filter(Boolean);const prices=[];
      const codes=new Set(d.records.map(r=>r.code)),existing=new Set(d.records.filter(r=>r.type==='nav').map(r=>r.code+'|'+r.date));
      for(const [code,series] of Object.entries(savedNav))if(codes.has(code))for(const [date,price] of series){
        if(!existing.has(code+'|'+date))prices.push({type:'nav',id:'public-nav-'+code+'-'+date,code,date,price,...(navActions[code]?.[date]?{action:navActions[code][date]}:{})});
      }
      download(L.merge(d,{...L.empty(),records:[...links,...prices]}).ledger,'ledger');}catch(e){status(e.message);}};
  $('ledgerBackup').onclick=()=>{const raw=localStorage.getItem(backupKey);if(raw)download(JSON.parse(raw),'backup');else status('暂无修改前备份');};
  function legacyRecords(account,p,snapshots=[]){
    const records=[],channels=new Map(),unverified='旧账本 '+account+'（渠道待核）';
    for(const t of p.journal||p.entries||[]){
      if(t.status!=='confirmed'||!['买入','卖出','减仓'].includes(t.action))continue;
      const channel=t.productChannel||unverified;
      if(!channels.has(t.code))channels.set(t.code,new Set());
      channels.get(t.code).add(channel);
      records.push({type:'trade',id:'legacy-'+account+'-'+t.id,date:t.confirmedDate||t.date,channel,code:t.code,name:t.name,side:t.action==='买入'?'buy':'sell',amount:t.amount,quantity:t.quantity,fee:t.fee});
    }
    // Positions stored by v2 are post-replay balances, including confirmed reinvestment.
    const date=p.updatedAt&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date(p.updatedAt));
    if(date&&Array.isArray(p.positions)){
      const byCode=new Map(p.positions.map(x=>[x.code,x]));
      const codes=new Set([...byCode.keys(),...channels.keys(),...(p.opening?.positions||[]).map(x=>x.code)]);
      for(const code of codes){
        const source=channels.get(code);
        if(source?.size>1)continue;
        const position=byCode.get(code),quantity=position?.shares??0;
        records.push({type:'holding',id:'legacy-balance-'+account+'-'+code+'-'+date,date,channel:source?.values().next().value||unverified,code,name:position?.name,quantity});
      }
    }
    const latest=snapshots.slice().sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
    if(latest&&Number.isFinite(p.ratio)&&Number.isFinite(latest.total_assets)){
      records.push({type:'settings',id:'legacy-budget-'+account,date:latest.date,assets:latest.total_assets,ratio:p.ratio,budget:Math.round(latest.total_assets*p.ratio*100)/100});
    }
    return records;
  }
  function previewImport(data){
    if(data?.schema==='xingxun-ledger-v2'){
      if(data.mode!=='real'||data.profile?.mode!=='real'||data.profile.accountId!==data.accountId)throw Error('请选择旧版真实账户备份');
      preview({...L.empty(),records:legacyRecords(data.accountId,data.profile,data.snapshots)});
    }else preview(data);
  }
  $('ledgerLegacy').onclick=()=>{try{
    const records=[];for(const account of ['manual','strategy']){
      const raw=localStorage.getItem('xingxun_ledger_v2_real_'+account);if(!raw)continue;
      const snapshots=JSON.parse(localStorage.getItem('xingxun_snapshots_v2_real_'+account)||'[]');
      records.push(...legacyRecords(account,JSON.parse(raw),snapshots));
    }
    if(!records.length)throw Error('未找到可迁移的旧版真实账户记录');preview({...L.empty(),records});
  }catch(e){status(e.message);}};
  setSortOptions();
  $('holdSort').onchange=e=>{rememberSort(holdingTab,e.target.value);renderList();};
  $('holdQuery').oninput=()=>{tradeLimit=12;renderList();};
  document.querySelectorAll('[data-hold-platform]').forEach(button=>button.onclick=()=>{
    holdingPlatform=button.dataset.holdPlatform;tradeLimit=12;
    document.querySelectorAll('[data-hold-platform]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));renderList();
  });
  $('invest-plan').addEventListener('click',async event=>{
    const link=event.target.closest('[data-open-case]');if(!link)return;
    const id=link.dataset.openCase;
    $('reviewFrom').value=$('reviewTo').value='';
    caseKind=load().records.find(r=>r.id===id)?.type||'cycle';$('caseKind').value=caseKind;setReviewState('all');
    setPlatform('');$('caseQuery').value='';$('caseDates').textContent='全部时间';
    if(window.XingxunLoader)await window.XingxunLoader.navigate('review');else navigate('review');
    const card=[...$('ledgerCases').querySelectorAll('[data-review-id]')].find(el=>el.dataset.reviewId===id);
    if(card){card.querySelector('form').closest('details').open=true;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});}
  });
  const refreshReview=()=>review(model().records);
  function datesChanged(){
    $('caseDates').textContent=$('reviewFrom').value||$('reviewTo').value?'日期范围':'全部时间';refreshReview();
  }
  $('caseDates').onclick=()=>{
    const panel=$('caseDatePanel');panel.hidden=!panel.hidden;$('caseDates').setAttribute('aria-expanded',String(!panel.hidden));
  };
  $('reviewReset').onclick=()=>{$('reviewFrom').value=$('reviewTo').value='';datesChanged();};
  for(const id of ['reviewFrom','reviewTo'])$(id).onchange=datesChanged;
  function setPlatform(value){
    reviewPlatform=value;
    document.querySelectorAll('[data-platform]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.platform===value)));
  }
  document.querySelectorAll('[data-platform]').forEach(b=>b.onclick=()=>{setPlatform(b.dataset.platform);refreshReview();});
  if([...$('caseSort').options].some(o=>o.value===savedSort.review))$('caseSort').value=savedSort.review;
  $('caseQuery').oninput=refreshReview;$('caseSort').onchange=e=>{rememberSort('review',e.target.value);refreshReview();};
  const ledgerTabs=document.querySelectorAll('[data-ledger-tab]');
  ledgerTabs.forEach(tab=>tab.onclick=()=>{
    holdingTab=tab.dataset.ledgerTab;setSortOptions();
    ledgerTabs.forEach(b=>{const active=b===tab;$(b.dataset.ledgerTab).hidden=!active;b.setAttribute('aria-pressed',String(active));});
    renderList();
  });
  function setReviewState(state){
    reviewState=state;
    document.querySelectorAll('[data-review-state]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reviewState===state)));
  }
  document.querySelectorAll('[data-review-state]').forEach(b=>b.onclick=()=>{setReviewState(b.dataset.reviewState);refreshReview();});
  $('caseKind').onchange=e=>{caseKind=e.target.value;refreshReview();};
  function previewNotes(file){
    const base=load(),baseline=JSON.stringify(base);
    const m=L.reviewAdditions(base,file,today(),()=>crypto.randomUUID()),box=$('reviewPreview');
    box.hidden=false;
    box.innerHTML='<h3>核对复盘补充</h3><p>可补充 '+m.changes.length+' 个案例 · 保留已有内容 '+m.retained+' 项</p>'+m.changes.map(({target,added})=>'<details><summary>'+esc(title(target))+'</summary>'+Object.entries(added).map(([k,v])=>'<p>'+fields[k]+' · '+esc(v)+'</p>').join('')+'</details>').join('')+'<div class="actions"><button class="btn" data-apply>确认补充</button><button class="btn gray" data-close>关闭</button></div>';
    box.querySelector('[data-apply]').disabled=!m.changes.length;
    box.querySelector('[data-apply]').onclick=()=>mutate(current=>{
      if(JSON.stringify(current)!==baseline){previewNotes(file);throw Error('账本已更新，请重新核对');}
      save(m.ledger);box.hidden=true;
    });
    box.querySelector('[data-close]').onclick=()=>box.hidden=true;
    box.scrollIntoView({block:'nearest'});
  }
  $('reviewImport').onclick=()=>{document.querySelector('.review-export').open=false;$('reviewFile').click();};
  $('reviewFile').onchange=async e=>{
    $('reviewPreview').hidden=true;
    try{if(e.target.files[0])previewNotes(JSON.parse(await e.target.files[0].text()));}
    catch(err){status(err.message);}
    finally{e.target.value='';}
  };
  function report(md){
    document.querySelector('.review-export').open=false;
    try{const list=cases(model().records),range={from:$('reviewFrom').value||null,to:$('reviewTo').value||null};
      if(!md)return download({schema:'xingxun-review-v1',range,kind:caseKind,reviewState,cases:list.map(c=>({...c,recordId:(c.trade||c.cycle).id}))},'review');
      download(['# 星循投资复盘',(range.from||'起始')+' 至 '+(range.to||'至今'),...list.flatMap(c=>['## '+title(c.trade||c.cycle),...((c.trades||[]).map(t=>title(t)+' · '+amountText(t.amount))),...context(c),...Object.entries(fields).map(([k,v])=>v+'：'+(c.note?.[k]||'未填写'))])].join('\n\n'),'review',true);
    }catch(e){status(e.message);}
  }
  $('caseJson').onclick=()=>report(false);$('caseMd').onclick=()=>report(true);
  window.addEventListener('storage',event=>{
    if(event.key!==null&&event.key!==storageKey&&event.key!==navCacheKey&&event.key!==navCacheKey+'_actions')return;
    try{
      savedNav=JSON.parse(localStorage.getItem(navCacheKey)||'{}')||{};
      navActions=JSON.parse(localStorage.getItem(navCacheKey+'_actions')||'{}')||{};
      refreshPrices();
    }catch(error){status(error.message);}
  });
  window.XingxunWorkspace={navigate,preview,status,esc,load:()=>JSON.parse(JSON.stringify(load()))};
  if(!window.XingxunLoader)document.querySelectorAll('#topnav a').forEach(a=>{a.tabIndex=0;a.setAttribute('role','button');a.onclick=()=>navigate(a.dataset.t||a.dataset.page);a.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();a.click();}};});
})();

