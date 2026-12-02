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
    box.replaceChildren();
    document.querySelectorAll('.monitor-personal').forEach(n=>n.remove());
    const active=positions.filter(p=>!p.closed);
    const settings=records.filter(r=>r.type==='settings').sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
    const limit=Math.min(2000,settings?.budget??2000,(settings?.assets??Infinity)*.1);
    const missing=active.some(p=>p.cost==null);
    const used=active.reduce((a,p)=>a+(p.cost??0),0);
    const mapped={'001214':'006087','161130':'012870','021000':'012870'};
    const others=document.querySelector('#other-monitor-holdings');
    if(others){others.hidden=true;others.querySelector('div').replaceChildren();}
    for(const p of active){
      const exit=routes[p.code]?.includes(p.channel),code=mapped[p.code]||p.code;
      const target=document.querySelector('[data-product="'+CSS.escape(code)+'"]');
      if(!exit&&!target){
        if(others){others.hidden=false;others.querySelector('div').append(el('p',(p.name||p.code)+' · '+p.code+' · '+p.channel+' · 市值 '+money(p.value)+' 元，继续在我的持仓跟踪。'));}
        continue;
      }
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
      const market=p.quantity!=null&&nav>0?cents(p.quantity*nav):p.value;
      const pnl=market!=null&&p.cost!=null?cents(market-p.cost):null;
      const node=el(exit?'article':'details','');node.className=exit?'card':'monitor-personal';
      node.append(el(exit?'h2':'summary',(p.name||p.code)+' · '+p.channel));
      node.append(el('p',p.code+' · 市值 '+money(market)+' 元 · 剩余本金 '+money(p.cost)+' 元 · 份额 '+(p.quantity??'待核实')+(p.wasEstimated?'（估算）':'')));
      node.append(el('p','盈亏 '+money(pnl)+' 元 · '+pct(p.cost>0&&pnl!=null?100*pnl/p.cost:null)+' · 账本业务日 '+p.date+' · 净值日 '+(day||'待核实')));
      const buys=group.filter(r=>r.type==='trade'&&['buy','switchIn'].includes(r.side));
      node.append(el('p','已记录累计投入 '+(buys.length&&buys.every(t=>t.amount!=null)?money(buys.reduce((a,t)=>a+t.amount,0))+' 元':'待核实')+' · 单一行业集中持有可能放大本金亏损。'));
      if(lots?.length)node.append(el('p',(approx?'按账本与公开净值估计：':'')+lots.map(l=>l.q.toFixed(2)+'份 · 已持有'+days(l.date,today)+'天 · 满免赎期 '+tradeDay(l.date,feeDays[p.code]||7)).join('；')));
      else node.append(el('p','批次确认日或剩余份额未核齐，持有天数、免赎日及费用待确认。'));
      if(!calc&&lots?.length)node.append(el('p','该持仓赎回费待核实'));
      if(calc)node.append(el('p','按预计确认日 '+confirm+' 估算赎回费 '+money(calc.fee)+' 元 · 净到账 '+money(calc.net)+' 元'));
      if(exit){
        if(calc){
          node.append(el('p','回本净值 '+calc.even.toFixed(4)+' · 盈利1元净值 '+calc.target.toFixed(4)+' · 尚需上涨 '+pct(100*Math.max(0,calc.target/nav-1))));
          node.append(el('strong',timely(day)&&row?.[4]==='开放赎回'&&!data.errors[p.code]&&data.access?.[p.code]?.day===today&&data.access[p.code].terms[0].includes('赎回状态 开放赎回')?(approx||p.wasEstimated?'估算 · ':'')+calc.label+'（以渠道预览为准）':'参考情景 · 净值、可赎份额或确认条件待核实'));
        }else node.append(el('p','盈利退出净到账门槛 '+money(p.cost==null?null:p.cost+1)+' 元 · 等待完整凭证及渠道费用预览'));
        box.append(node);
      }else target.append(node);
    }
    if(!box.children.length)box.append(el('p','本机账本中没有匹配的未清仓持仓。'));
    for(const target of document.querySelectorAll('[data-product]')){
      const c=target.dataset.product,row=data.latest[c],s=data.states[c==='007818'?'515880':c];
      const held=active.some(p=>(mapped[p.code]||p.code)===c);
      let text=held?'账本有持仓':'账本未记录持仓';
      const offer=data.access?.[c],checked=offer?.day===today&&!data.errors['terms_'+c],available=checked&&offer.terms[0].includes('申购状态 开放申购');
      const observe=c==='023639';
      const applied=s?.event&&records.some(r=>r.type==='trade'&&r.code===c&&r.side==='buy'&&r.date>s.event[0]);
      const possible=s?.event&&next(tradeDay(s.event[0],1));
      if(observe)text+=' · 仅观察';
      else if(!row||!timely(row[0])||data.errors[c]||c==='007818'&&data.errors['515880']||s&&!timely(s.day))text+=' · 数据待更新，执行待核实';
      else if(s&&!s.held&&held)text+=' · 理论空仓，核对剩余仓位与赎回条件，不等待盈利';
      else if(!available||row[3]!=='开放申购')text+=' · '+(checked?offer.terms[0].split('赎回状态')[0]:'当日申购状态待核实')+'，核对个人额度';
      else if(s?.held&&held)text+=' · 连续持有不重复申购';
      else if(s?.held&&!held)text+=applied?' · 本轮已有买入记录，不重复申购':' · 本轮首次申购10元，先核对在途订单与渠道开放状态';
      if(s&&!observe)text+=' · 公布后下一可申请开放日按未知净值确认'+(possible?'，日历最早 '+possible:'，开放日待核实');
      if(!observe&&(missing||used+10>limit))text+=' · 剩余预算不足或成本待核实';
      const n=el('p',text+' · 渠道确认后手工操作');n.className='monitor-personal';target.append(n);
    }
  }
  window.renderPersonalMonitor=(...args)=>{try{render(...args);}catch(e){const b=document.querySelector('#exitPositions');if(b)b.textContent='本机账本暂不可用，请在我的持仓核对。';}};
  window.addEventListener('storage',()=>window.renderPersonalMonitor());
  document.addEventListener('DOMContentLoaded',()=>window.renderPersonalMonitor());
})();
