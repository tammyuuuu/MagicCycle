/* Read-only personal overlay. Trade confirmation remains in the existing ledger. */
(() => {
  const feeDays={'008701':30,'000015':30,'000051':365,'007818':30,'006087':30};
  const routes={'008701':['微信','支付宝'],'000015':['微信'],'000051':['微信']};
  const tradeDay=(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
  const days=(from,to)=>Math.floor((Date.parse(to)-Date.parse(from))/86400000);
  const cents=n=>Math.round((n+Number.EPSILON)*100)/100;
  const money=n=>Number.isFinite(n)?n.toFixed(2):'—';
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
      if(['buy','switchIn','dividend'].includes(t.side))lots.push({q:t.quantity,date:t.confirmedDate||t.date,estimatedDate:!t.confirmedDate});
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
  function estimate(p,lots,nav,date,feeFor=rate){
    if(!['008701','000015','000051','007818','004433','006087','011609','012870','024418','023639'].includes(p.code))return null;
    if(!(p.quantity>0&&p.cost!=null&&nav>0&&date&&lots?.length))return null;
    const units=lots.reduce((a,l)=>a+l.q*(1-feeFor(p.code,days(l.date,date),l)),0);
    if(!(units>0)||lots.some(l=>l.date>date))return null;
    return redemption(p,nav,units);
  }
  function redemption(p,nav,units){
    const net=cents(units*nav),pnl=cents(net-p.cost);
    return {net,pnl,fee:cents(p.quantity*nav-net),even:Math.ceil(p.cost/units*1e4)/1e4,
      label:pnl>0?'盈利退出':pnl===0?'已经回本':pnl>=-1?'接近回本':'继续等待'};
  }
  function sectorAdvice(flags, records, positions, pending){
    const codes=new Set(flags.codes);
    const current=positions.filter(p=>codes.has(p.code));
    const held=current.some(p=>!p.closed&&(p.quantity>0||p.value>0||p.cost>0));
    if(pending.some(r=>codes.has(r.code)))return ['watch','有在途交易或资金，等待确认和到账。'];
    if(held){
      return flags.exit_if_held?['exit','实际有持仓，今日达到退出条件，退出全部余仓。']:
        ['watch','实际有持仓，维持现有仓位，不补仓。'];
    }
    if(!current.length||current.some(p=>!p.closed))return [null,'实际仓位待核实。'];
    const sessions=flags.sessions;
    if(flags.codes.includes('588170')){
      // A confirmed full redemption starts the cool-off at its signal session.
      // A fund fills on the session after the signal and confirms one session after pricing.
      const exits=records.filter(r=>codes.has(r.code)&&r.type==='trade'&&r.confirmedDate&&
        ['sell','switchOut'].includes(r.side)&&(r.fullExit||current.some(p=>
          p.code===r.code&&p.channel===r.channel&&p.quantity===0&&p.date===r.confirmedDate)));
      const last=Math.max(-1,...exits.map(r=>{
        if(r.pricingDate)return sessions.indexOf(r.pricingDate)-1;
        return sessions.indexOf(r.confirmedDate)-(r.code==='588170'?1:2);
      }));
      const elapsed=sessions.length-1-last;
      if(last>=0&&elapsed>=0&&elapsed<=5)return ['watch','实际清仓冷却期内，继续等待新的首次突破。'];
    }
    return flags.entry_if_flat?['buy','实际空仓，今日符合一次买入条件，请核对可用资金。']:
      ['watch','实际空仓，等待新的入场条件。'];
  }
  if(typeof module!=='undefined')module.exports={estimate,fifo,rate,sectorAdvice};
  if(typeof document==='undefined')return;
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  function render(records,positions,pending=[],observations){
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
      const ledger=raw?JSON.parse(raw):{};
      observations=ledger.unpostedObservations||[];
      records=ledger.records||[];
      pending=observations.filter(r=>r.side==='sell'&&r.status?.startsWith('在途赎回'));
      const saved=JSON.parse(localStorage.getItem('xingxun_personal_v1_unit_nav')||'{}');
      const quotes=c=>{
        const map=new Map([...(data.exitNav?.[c]||[]),...(saved[c]||[])]);
        for(const r of records.filter(r=>r.type==='nav'&&r.code===c))map.set(r.date,r.price);
        if(data.latest[c])map.set(data.latest[c][0],data.latest[c][1]);
        return [...map].sort((a,b)=>a[0].localeCompare(b[0]));
      };
      positions=window.PersonalLedger.tracking(records,quotes).positions;
    }
    const inFlight=(observations||[]).filter(r=>/在途|待确认|未到账|待到账/.test(r.status||''));
    for(const node of document.querySelectorAll('[data-sector-account]')){
      const card=node.closest('.market-card');
      const valid=card.dataset.invalid!=='1'&&timely(card.dataset.marketDate);
      const [status,message]=valid?sectorAdvice(JSON.parse(node.dataset.sectorAccount),records,positions,[...pending,...inFlight]):[null,''];
      node.textContent=message;
      node.hidden=!message;
      card.dataset.accountEvent=status||'';
    }
    window.refreshMarketSummary?.();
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
      const row=data.latest[p.code];
      const prices=new Map([...(data.exitNav?.[p.code]||[]),...(p.code==='000051'?data.exitPrices||[]:[])]);
      for(const t of records)if(t.type==='nav'&&t.code===p.code&&t.price>0)prices.set(t.date,t.price);
      if(p.navDate&&p.nav>0)prices.set(p.navDate,p.nav);
      if(row)prices.set(row[0],row[1]);
      const sorted=[...prices].filter(([d,v])=>d<=today&&Number.isFinite(v)&&v>0).sort(([a],[b])=>a.localeCompare(b));
      const [day,nav]=sorted.at(-1)||[];
      const anchor=group.filter(t=>t.type==='holding').sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
      const unchanged=anchor&&!group.some(t=>['trade','cycle'].includes(t.type)&&t.date>(anchor.valuationDate||anchor.date));
      const anchorNav=anchor?.valuationDate&&prices.get(anchor.valuationDate);
      let q=p.quantity,approx=p.wasEstimated;
      if(unchanged&&anchor.quantity>0){q=anchor.quantity;approx=false;}
      else if(unchanged&&anchor.value>0&&anchorNav>0&&(!(q>0)||approx)){
        q=anchor.value/anchorNav;approx=true;
      }
      const estimatedShares=approx;
      const position={...p,quantity:q};
      let lots=fifo(group,position);
      if(lots?.some(l=>l.estimatedDate)){approx=true;}
      if(!lots&&q>0&&p.code==='000051'){
        const buys=group.filter(t=>t.type==='trade');
        const dates=data.exitPrices||[];
        if(buys.length&&buys.every(t=>t.side==='buy'&&t.amount>0&&t.channelTime)&&Math.abs(buys.reduce((sum,t)=>sum+t.amount,0)-p.cost)<.01){
          const inferred=buys.map(t=>{
            const day=t.channelTime.slice(0,10),i=dates.findIndex(([d])=>d>day||d===day&&t.channelTime.slice(11,16)<'15:00');
            if(day<dates[0]?.[0]||i<0||!dates[i+1])return null;
            return {q:t.amount/dates[i][1],date:dates[i+1][0]};
          });
          if(inferred.every(Boolean)){
            const sum=inferred.reduce((v,l)=>v+l.q,0);
            lots=inferred.map(l=>({...l,q:l.q*q/sum}));approx=true;
          }
        }
      }
      if(!lots&&unchanged&&anchor.stableFrom&&anchor.valuationSource&&q>0&&p.code!=='000051'){
        lots=[{q,date:anchor.stableFrom}];approx=true;
      }
      const issues=[];
      if(!(q>0))issues.push('缺实际份额或同一估值日的市值和单位净值');
      if(p.cost==null)issues.push('缺剩余本金或持仓收益');
      if(!nav)issues.push('缺基金单位净值');
      if(!lots)issues.push('缺完整成交确认批次');
      if(!confirm)issues.push('交易日历未覆盖预计赎回确认日');
      const terms=data.access?.[p.code]?.terms||[];
      const fees=terms.findLast(t=>t.includes('赎回费率'))||'';
      const tiers=[...new Set((fees.match(/[\d.]+%/g)||[]).map(v=>parseFloat(v)/100))];
      function publicRate(code,age){
        const rows=fees.split(/赎回费率\s*/).at(-1).matchAll(/([^\s]+)\s+([\d.]+)%/g);
        for(const [,interval,value] of rows){
          const applicable=interval.split('，').every(bound=>{
            const match=bound.match(/^(大于等于|小于等于|小于|大于)(\d+)(天|年)$/);
            if(!match)return false;
            const n=Number(match[2])*(match[3]==='年'?365:1);
            return {'大于等于':age>=n,'小于等于':age<=n,'小于':age<n,'大于':age>n}[match[1]];
          });
          if(applicable)return Number(value)/100;
        }
        return NaN;
      }
      const confirmedRate=unchanged&&anchor?.redemptionRateDate===today&&Number.isFinite(anchor.redemptionRate)&&anchor.redemptionRate>=0&&anchor.redemptionRate<=1?anchor.redemptionRate:null;
      const feeFor=confirmedRate===null?publicRate:()=>confirmedRate;
      const applicable=lots&&confirm&&lots.every(l=>Number.isFinite(feeFor(p.code,days(l.date,confirm))));
      let calc=applicable?estimate(position,lots,nav,confirm,feeFor):null;
      if(!calc&&confirmedRate!==null&&q>0&&nav>0&&p.cost!=null){
        const units=q*(1-confirmedRate);
        if(units>0)calc=redemption(position,nav,units);
      }
      if(!calc&&(!tiers.length||lots&&confirm&&!applicable))issues.push('缺匹配的公开赎回费率');
      const node=el('article','');node.className='card exit-card';
      node.append(el('h2',(p.name||'基金')+' · '+p.code+' · '+p.channel));
      if(pending.some(r=>r.channel===p.channel&&r.code===p.code)){
        node.append(el('strong','在途赎回 · 等待到账确认'));
        box.append(node);
        continue;
      }
      node.append(el('p','剩余本金 '+money(p.cost)+' 元'));
      const metrics=el('dl','');metrics.className='strategy-stats';
      function metric(label,value){
        const cell=el('div','');cell.append(el('dt',label),el('dd',value));metrics.append(cell);
      }
      metric('预计扣费后盈亏',money(calc?.pnl)+' 元');
      if(!calc||calc.pnl<=0)metric('距离回本',calc?money(Math.max(0,-calc.pnl))+' 元':'—');
      node.append(metrics);
      node.append(el('strong',calc?calc.label+(approx||confirmedRate===null?'（估算）':''):'继续等待'));
      if(!calc)node.append(el('small',issues.join('；')||'暂缺测算依据'));
      else if(calc.pnl>0)node.append(el('small','请核对渠道赎回预览，再人工确认。'));
      node.append(el('small','净值日期 '+(day||'缺失')+(day&&!timely(day)?' · 待更新':'')));
      const extra=el('details','');extra.append(el('summary','查看退出测算'));
      const fields=[
        [estimatedShares?'估算份额':'实际份额',q>0?(estimatedShares?q.toFixed(4):String(q))+' 份':'—'],
        ['当前净值',nav?.toFixed(4)],['回本参考净值',calc?.even.toFixed(4)],
        ['预计赎回费',money(calc?.fee)+' 元'],['预计净到账金额',money(calc?.net)+' 元']
      ];
      for(const [label,value] of fields)extra.append(el('div',label+'　'+(value||'—')));
      node.append(extra);box.append(node);
    }
    if(!box.children.length&&!allClosed)box.append(el('p','本机账本暂无可核算的退出池持仓，清仓状态待确认。'));
  }
  window.renderPersonalMonitor=(...args)=>{try{render(...args);}catch(e){const tab=document.querySelector('[data-category="exit"]');if(tab)tab.hidden=false;const b=document.querySelector('#exitPositions');if(b)b.textContent='本机账本暂不可用，请在我的持仓核对。';}};
  window.addEventListener('storage',()=>window.renderPersonalMonitor());
  document.addEventListener('DOMContentLoaded',()=>requestAnimationFrame(()=>setTimeout(()=>{
    if(!window.XingxunLoader||window.XingxunLoader.selected==='today')window.renderPersonalMonitor();
  },0)));
})();
