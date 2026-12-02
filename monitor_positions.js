/* Read-only personal overlay. Trade confirmation remains in the existing ledger. */
(() => {
  const feeDays={'008701':30,'000015':30,'000051':365,'007818':30,'006087':30};
  const routes={'008701':['微信','支付宝'],'000015':['微信'],'000051':['微信']};
  const tradeDay=(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
  const days=(from,to)=>Math.floor((Date.parse(to)-Date.parse(from))/86400000);
  const cents=n=>Math.round((n+Number.EPSILON)*100)/100;
  const money=n=>Number.isFinite(n)?n.toFixed(2):'待核实';
  const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'待核实';
  function rate(code,age){
    if(age<7)return .015;
    if(age>=(feeDays[code]||7))return 0;
    return ['000015','007818','006087'].includes(code)?.001:.005;
  }
  function open(d){
    const c=window.ASHARE_CALENDAR;
    if(!c||d<c.valid_from||d>c.valid_through)return null;
    return ![6,0].includes(new Date(d).getUTCDay())&&!c.closed_ranges.some(([a,b])=>a<=d&&d<=b);
  }
  function next(d){
    for(let i=0;i<16;i++,d=tradeDay(d,1)){const ok=open(d);if(ok===null)return null;if(ok)return d;}
    return null;
  }
  function fifo(records,p){
    let lots=[];
    for(const t of records.filter(t=>['trade','cycle','holding'].includes(t.type)).sort((a,b)=>a.date.localeCompare(b.date))){
      if(t.type==='cycle'||t.fullExit||(t.type==='holding'&&t.quantity===0)){lots=[];continue;}
      if(t.type!=='trade')continue;
      if(t.opening)lots=[];
      if(t.side==='dividend'&&t.dividendMode!=='reinvest')continue;
      if(!(t.quantity>0)||(t.channelTime&&!t.confirmedDate)){lots=null;continue;}
      if(!lots)continue;
      if(['buy','switchIn','dividend'].includes(t.side))lots.push({q:t.quantity,date:t.confirmedDate||t.date});
      else {
        let q=t.quantity;
        while(q>1e-8&&lots.length){
          const take=Math.min(q,lots[0].q);q-=take;lots[0].q-=take;
          if(lots[0].q<1e-8)lots.shift();
        }
        if(q>1e-8)lots=null;
      }
    }
    return lots&&Math.abs(lots.reduce((a,l)=>a+l.q,0)-p.quantity)<.005?lots:null;
  }
  function estimate(p,lots,nav,date){
    if(!['008701','000015','000051','007818','004433','006087','011609','012870','024418','023639'].includes(p.code))return null;
    if(!(p.quantity>0&&p.cost!=null&&nav>0&&date&&lots?.length))return null;
    const units=lots.reduce((a,l)=>a+l.q*(1-rate(p.code,days(l.date,date))),0);
    if(!(units>0)||lots.some(l=>l.date>date))return null;
    const net=cents(units*nav),pnl=cents(net-p.cost);
    return {fee:cents(p.quantity*nav-net),net,pnl,even:Math.ceil(p.cost/units*1e4)/1e4,
      target:Math.ceil((p.cost+1)/units*1e4)/1e4,
      label:pnl>=1?'盈利退出 · 人工确认赎回':pnl>=0?'已经回本 · 继续等待':pnl>=-1?'接近回本 · 关注':'等待回本'};
  }
  if(typeof module!=='undefined')module.exports={estimate,fifo,rate};
  if(typeof document==='undefined')return;
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  function render(records,positions){
    const box=document.querySelector('#exitPositions'),config=document.querySelector('#monitor-public');
    if(!box||!config)return;
    const data=JSON.parse(config.textContent);
    const now=new Date(),clock=new Date(now.getTime()+8*3600000).toISOString(),today=clock.slice(0,10);
    const apply=next(clock.slice(11,16)>='15:00'?tradeDay(today,1):today);
    const confirm=apply&&next(tradeDay(apply,1));
    let expected=clock.slice(11,16)>='15:00'?today:tradeDay(today,-1);
    for(let i=0;i<15&&open(expected)===false;i++)expected=tradeDay(expected,-1);
    const timely=d=>open(expected)===true&&d>=expected&&d<=today;
    if(!records){
      const raw=localStorage.getItem('xingxun_personal_v1');
      records=raw?JSON.parse(raw).records:[];
      const saved=JSON.parse(localStorage.getItem('xingxun_personal_v1_unit_nav')||'{}');
      const quotes=c=>{
        const map=new Map(saved[c]||[]);
        for(const r of records.filter(r=>r.type==='nav'&&r.code===c))map.set(r.date,r.price);
        if(data.latest[c])map.set(data.latest[c][0],data.latest[c][1]);
        return [...map].sort((a,b)=>a[0].localeCompare(b[0]));
      };
      positions=window.PersonalLedger.tracking(records,quotes).positions;
    }
    const costs=document.getElementById('holdingCosts');
    if(costs){
      costs.replaceChildren();
      for(const p of positions.filter(p=>!p.closed)){
        const group=records.filter(r=>r.code===p.code&&r.channel===p.channel);
        const lots=fifo(group,p),nav=data.latest[p.code]?.[1]??p.nav;
        const calc=estimate(p,lots,nav,confirm);
        const trades=group.filter(r=>r.type==='trade');
        const paid=trades.length&&trades.every(r=>Number.isFinite(r.fee))?money(trades.reduce((sum,r)=>sum+r.fee,0))+'元':'记录不全';
        const age=lots?.length?lots.map(l=>days(l.date,today)+'天').join('、'):'批次待核实';
        costs.append(el('p',(p.name||p.code)+' · '+p.channel+' · 持有 '+age+' · 已记录交易费用 '+paid+' · 预计赎回费 '+money(calc?.fee)+'元'));
      }
      costs.parentElement.hidden=!costs.childElementCount;
    }
    box.replaceChildren();
    const tab=document.querySelector('[data-category="exit"]');
    const matching=positions.filter(p=>routes[p.code]?.includes(p.channel));
    const allClosed=Object.entries(routes).every(([code,channels])=>channels.every(channel=>matching.some(p=>p.channel===channel&&p.code===code&&p.closed&&p.quantity===0)));
    tab.hidden=allClosed;
    if(allClosed&&tab.getAttribute('aria-pressed')==='true')selectTodayCategory(document.querySelector('[data-category="broad"]'));
    for(const p of matching.filter(p=>!p.closed)){
      const group=records.filter(r=>r.code===p.code&&r.channel===p.channel);
      const row=data.latest[p.code],nav=row?.[1]??p.nav??p.price,day=row?.[0]??p.navDate;
      let lots=fifo(group,p),approx=false;
      const anchor=group.filter(r=>r.type==='holding'&&r.stableFrom&&r.valuationSource).sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
      if(!lots&&anchor&&p.quantity>0&&!group.some(r=>r.type==='trade'&&r.date>anchor.date)){
        lots=[{q:p.quantity,date:anchor.stableFrom}];approx=true;
      }
      if(!lots&&p.code==='000051'&&p.quantity>0){
        const buys=group.filter(t=>t.type==='trade');
        const prices=data.exitPrices||[],cost=buys.reduce((a,t)=>a+(t.amount||0),0);
        if(buys.length&&buys.every(t=>t.side==='buy'&&t.amount>0&&t.channelTime)&&Math.abs(cost-p.cost)<.01){
          const inferred=buys.map(t=>{
            const i=prices.findIndex(([d])=>d>t.date||d===t.date&&t.channelTime.slice(11)<'15:00:00');
            if(i<0||!prices[i+1]||prices[0][0]>t.date)return null;
            return {q:t.amount/prices[i][1],date:prices[i+1][0]};
          });
          if(inferred.every(Boolean)){
            const sum=inferred.reduce((a,l)=>a+l.q,0);
            lots=inferred.map(l=>({...l,q:l.q*p.quantity/sum}));approx=true;
          }
        }
      }
      const calc=estimate(p,lots,nav,confirm);
      const node=el('article','');node.className='card exit-card';
      node.append(el('h2',(p.name||p.code)+' · '+p.channel));
      node.append(el('p','剩余本金 '+money(p.cost)+' 元 · 预计扣费后盈亏 '+money(calc?.pnl)+' 元'));
      const gap=calc?Math.max(0,cents(1-calc.pnl)):null;
      node.append(el('p','距离盈利1元退出还差 '+money(gap)+' 元'));
      const verified=timely(day)&&row?.[4]==='开放赎回'&&!data.errors[p.code]&&data.access?.[p.code]?.day===today&&data.access[p.code].terms[0].includes('赎回状态 开放赎回');
      node.append(el('strong',calc&&verified?(approx||p.wasEstimated?'估算 · ':'')+calc.label:'待核实 · 核对批次、净值及赎回费用'));
      const extra=el('details','');extra.append(el('summary','查看退出测算'));
      extra.append(el('p',p.code+' · 份额 '+(p.quantity??'待核实')+' · 参考净值 '+(nav??'待核实')+'（'+(day||'日期待核实')+'）'));
      if(lots?.length)extra.append(el('p',(approx?'估算批次：':'')+lots.map(l=>l.q.toFixed(2)+'份 · 已持有'+days(l.date,today)+'天 · 满免赎期 '+tradeDay(l.date,feeDays[p.code]||7)).join('；')));
      if(calc)extra.append(el('p','按 '+confirm+' 确认估算 · 费用 '+money(calc.fee)+' 元 · 净到账 '+money(calc.net)+' 元 · 回本净值 '+calc.even.toFixed(4)+' · 盈利1元净值 '+calc.target.toFixed(4)));
      extra.append(el('p','预计净到账门槛 '+money(p.cost==null?null:p.cost+1)+' 元，最终以渠道预览及成交确认为准。'));
      node.append(extra);box.append(node);
    }
    if(!box.children.length&&!allClosed)box.append(el('p','本机账本暂无可核算的退出池持仓，清仓状态待确认。'));
  }
  window.renderPersonalMonitor=(...args)=>{try{render(...args);}catch(e){const tab=document.querySelector('[data-category="exit"]');if(tab)tab.hidden=false;const b=document.querySelector('#exitPositions');if(b)b.textContent='本机账本暂不可用，请在我的持仓核对。';}};
  window.addEventListener('storage',()=>window.renderPersonalMonitor());
  document.addEventListener('DOMContentLoaded',()=>window.renderPersonalMonitor());
})();
