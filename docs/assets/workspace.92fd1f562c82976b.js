/* Personal ledger v1. Records are independent of the research portfolios. */
(() => {
  const schema = 'xingxun-personal-v1';
  const empty = () => ({schema, records: []});
  const shapes = {
    nav: ['code','price','action'],
    channelPnl: ['valuationDate','valuationSource','channel','reportedPnl','source'],
    holding: ['valuationDate','valuationSource','stableFrom','zeroFeeBuyFrom','cost','dailyPnl','cumulativePnl','reportedReturn','source','channel','code','name','category','quantity','value','price','reportedPnl'],
    cycle: ['channel','code','name','startDate','reportedPnl','reportedReturn','postExitReturn','days','subscribed','redeemed','fees','dividends','fundReturn','benchmarkReturn','source'],
    trade: ['conversionId','refund','confirmedDate','pricingDate','reportedReturn','fullExit','dividendMode','channelTime','displayedShares','cycleId','submittedDate','source','method','counterparty','reportedPnl','channel','code','name','side','amount','quantity','price','fee','order','opening','signalCode'],
    equity: ['value','flow','flowFrom'],
    signal: ['code','action','reason','version'],
    note: ['tradeId','reason','evaluation','lesson','next'],
    settings: ['budget','assets','ratio']
  };
  const numeric = new Set(['refund','cost','dailyPnl','cumulativePnl','displayedShares','reportedReturn','postExitReturn','days','subscribed','redeemed','fees','dividends','fundReturn','benchmarkReturn','amount','quantity','price','value','flow','fee','budget','reportedPnl','assets','ratio']);
  const required = {
    nav:['code','price'],channelPnl:['channel','reportedPnl','source'],
    cycle:['channel','code','startDate'],holding:['channel','code'], trade:['channel','code','side'], equity:['value'],
    signal:['code','action'], note:['tradeId'], settings:['budget']
  };
  const validDate = d => typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  const label = {nav:'公开单位净值',channelPnl:'渠道累计收益',cycle:'持有周期',holding:'持仓快照',trade:'实际成交',equity:'账户估值',signal:'策略信号',note:'交易复盘',settings:'投资预算'};
  function validate(record) {
    const {type,id,date}=record??{};
    if (!Object.hasOwn(shapes,type)||typeof id!=='string'||!id.trim()||!validDate(date)) throw Error('记录类型、ID 或日期无效');
    const result={type,id,date};
    for(const field of Object.keys(record)) if(!['id','type','date',...shapes[type]].includes(field)) throw Error('未知字段 '+field);
    for(const field of shapes[type]){
      const v=record[field];
      if(v==null)continue;
      if(numeric.has(field)){
        if(!Number.isFinite(v)||(!['dailyPnl','cumulativePnl','flow','reportedPnl','reportedReturn','postExitReturn','fundReturn','benchmarkReturn'].includes(field)&&v<0)||(['price','amount'].includes(field)&&v===0))throw Error(id+' 数值无效 '+field);
      }else if(field==='opening'||field==='fullExit'){
        if(typeof v!=='boolean')throw Error('opening 需要布尔值');
      }else if(typeof v!=='string'||!v.trim())throw Error(id+' 文本字段无效 '+field);
      result[field]=typeof v==='string'?v.trim():v;
    }
    if(required[type].some(k=>result[k]==null))throw Error(id+' 缺少必要字段');
    for(const k of ['valuationDate','pricingDate','stableFrom','zeroFeeBuyFrom']){
      if(result[k]&&(!validDate(result[k])||result[k]>(result.valuationDate||result.confirmedDate||date)&&!(k==='pricingDate'&&result.channelTime&&isSwitch(result))))throw Error(id+' 估值或还原日期无效');
    }
    if((result.stableFrom||result.zeroFeeBuyFrom)&&!result.valuationSource)throw Error('历史还原需注明核对依据');
    if(type==='settings'&&(result.ratio>1||(result.assets==null)!==(result.ratio==null)||(result.assets!=null&&Math.abs(result.assets*result.ratio-result.budget)>.005001)))throw Error('预算与总资产及比例不一致');
    if(type==='equity'&&result.flow!=null&&(!validDate(result.flowFrom)||result.flowFrom>=date))throw Error('已确认的资金流须指定早于估值日的区间起日');
    if(type==='holding'&&result.quantity===0&&result.value>0)throw Error('零份额与正市值冲突');
    if(type==='holding'&&result.quantity==null&&result.value==null)throw Error('持仓需要市值或份额');
    if(type==='cycle'&&(!validDate(result.startDate)||result.startDate>date))throw Error('持有区间无效');
    if(type==='trade'){
      if(result.confirmedDate&&(!validDate(result.confirmedDate)||result.confirmedDate<(result.submittedDate||date)))throw Error('确认日期早于平台交易或申请日期');
      if(result.conversionId&&!isSwitch(result)||result.refund!=null&&result.side!=='switchOut')throw Error('转换关联或退款方向无效');
      if(result.fullExit&&!['sell','switchOut'].includes(result.side))throw Error('全额赎回标记仅适用于卖出');
      if(result.dividendMode&&(result.side!=='dividend'||!['cash','reinvest'].includes(result.dividendMode)))throw Error('分红方式无效');
      if(result.dividendMode==='cash'&&result.quantity>0)throw Error('现金分红不能增加份额');
      if(!['buy','sell','switchIn','switchOut','dividend'].includes(result.side))throw Error('交易方向无效');
      if(result.channelTime!=null&&(!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(result.channelTime)||result.channelTime.slice(0,10)!==date))throw Error('平台交易时间与日期不符');
      if(result.displayedShares!=null&&(!['switchIn','switchOut'].includes(result.side)||result.displayedShares<=0))throw Error('转换所示份额无效');
      if(result.submittedDate!=null&&(!validDate(result.submittedDate)||result.submittedDate>date))throw Error('交易与确认日期不一致');
      if(result.amount==null&&result.quantity==null&&result.displayedShares==null&&!(result.source&&result.submittedDate))throw Error('缺少交易明细依据');
      if(result.quantity===0&&result.side!=='dividend')throw Error('成交份额应大于零');
    }
    return result;
  }
  const isSwitch=r=>['switchIn','switchOut'].includes(r.side);
  function key(r){
    if(r.type==='cycle')return JSON.stringify(['cycle',r.channel,r.code,r.startDate,r.date]);
    if(r.type==='settings')return 'budget';
    if(r.type==='note')return JSON.stringify(['note',r.tradeId]);
    if(r.type==='trade')return JSON.stringify(r.order?(isSwitch(r)?['order',r.channel,r.order,r.side]:['order',r.channel,r.order]):['trade',r.id]);
    return JSON.stringify([r.type,r.channel,r.code,r.date,r.version]);
  }
  function merge(base, file, choices=new Map(), checkSimilar=true){
    if(file?.schema!==schema||!Array.isArray(file.records))throw Error('请选择星循个人账本 v1 JSON');
    const records=[...base.records], changes=[],duplicates=[],conflicts=[],questions=[];
    const ids=new Map(records.map(r=>[r.id,r])),keys=new Map(records.map(r=>[key(r),r])),aliases=new Map();
    const tradeGroup=r=>JSON.stringify([r.channel,r.code,r.date,r.side]);
    const trades=new Map();
    function indexTrade(r){
      if(r.type!=='trade')return;
      const k=tradeGroup(r);
      if(!trades.has(k))trades.set(k,[]);
      trades.get(k).push(r);
    }
    records.forEach(indexTrade);
    // Resolve transaction identities before importing notes referencing source IDs.
    const statements=file.channelStatements??[];
    if(!Array.isArray(statements)||statements.some(r=>r?.type!=='channelPnl'))throw Error('渠道累计收益摘要无效');
    const input=[...file.records,...statements].map((raw,i)=>({r:validate(raw),i})).sort((a,b)=>({cycle:-1,note:1}[a.r.type]||0)-({cycle:-1,note:1}[b.r.type]||0));
    for(const {r,i} of input){
      if(r.type==='note')r.tradeId=aliases.get(r.tradeId)||r.tradeId;
      if(r.type==='trade'&&r.cycleId)r.cycleId=aliases.get(r.cycleId)||r.cycleId;
      const sameId=ids.get(r.id);
      const sameKey=keys.get(key(r))||(r.type==='cycle'&&r.name&&records.find(p=>p.type==='cycle'&&p.channel===r.channel&&p.startDate===r.startDate&&p.date===r.date&&p.name===r.name&&(p.code.startsWith('名称/')||r.code.startsWith('名称/'))));
      if(sameId&&sameKey&&sameId!==sameKey)throw Error('ID 与业务标识指向不同记录 '+r.id);
      let old=sameId||sameKey,similar=false;
      if(!old&&checkSimilar&&r.type==='trade'){
        const group=trades.get(tradeGroup(r))||[];
        const timed=r.channelTime?group.filter(t=>t.channelTime===r.channelTime&&!(t.order&&r.order&&t.order!==r.order)):[];
        old=timed.length===1?timed[0]:group.find(t=>!(t.order&&r.order)&&!(t.channelTime&&r.channelTime&&t.channelTime!==r.channelTime)&&
          ((t.amount!=null&&t.amount===r.amount)||(t.quantity!=null&&t.quantity===r.quantity)));
        similar=!!old;
      }
      if(old){
        if(!similar&&JSON.stringify({...old,id:''})===JSON.stringify({...r,id:''})){
          aliases.set(r.id,old.id);duplicates.push(r);continue;
        }
        const sameReceipt=old.source&&old.source===r.source&&r.amount!=null&&r.quantity>0&&old.amount===r.amount&&old.quantity===r.quantity&&
          (trades.get(tradeGroup(r))||[]).filter(t=>t.amount===r.amount&&t.quantity===r.quantity).length===1;
        const sameFill=old.type==='trade'&&r.type==='trade'&&old.channel===r.channel&&old.code===r.code&&old.side===r.side&&old.date===r.date&&
          ((isSwitch(r)&&old.channelTime&&old.channelTime===r.channelTime&&old.counterparty&&old.counterparty===r.counterparty&&
            !(old.order&&r.order&&old.order!==r.order)&&(trades.get(tradeGroup(old))||[]).filter(t=>t.channelTime===r.channelTime&&t.counterparty===r.counterparty).length===1)||
            (sameId===old&&!similar)||(old.order&&old.order===r.order)||sameReceipt||(old.channelTime&&old.channelTime===r.channelTime&&
            !(old.order&&r.order&&old.order!==r.order)&&(old.amount===r.amount&&r.amount!=null||old.quantity===r.quantity&&r.quantity!=null)));
        if(sameFill||['holding','channelPnl'].includes(r.type)&&old.type===r.type&&sameKey===old){
          const facts=Object.keys(r).filter(k=>!['id','source'].includes(k)&&(!['method','name'].includes(k)||old[k]==null));
          if(facts.every(k=>old[k]==null||old[k]===r[k])){
            const extras=Object.fromEntries(facts.filter(k=>old[k]==null).map(k=>[k,r[k]]));
            aliases.set(r.id,old.id);
            if(!Object.keys(extras).length){duplicates.push(r);continue;}
            const sources=[...new Set([old.source,r.source].filter(Boolean).flatMap(s=>s.split(/,\s*/)))];
            const enriched=validate({...old,...extras,...(sources.length?{source:sources.join(', ')}:{})});
            records[records.indexOf(old)]=enriched;keys.delete(key(old));keys.set(key(enriched),enriched);ids.set(old.id,enriched);
            if(old.type==='trade'){
              const members=trades.get(tradeGroup(old));members.splice(members.indexOf(old),1);indexTrade(enriched);
            }
            changes.push(enriched);continue;
          }
        }
        // Allow a later detail page to fill blanks in an overview without losing its evidence.
        if(old.type==='cycle'&&r.type==='cycle'&&sameKey===old){
          const incoming={...r,id:old.id};
          if(old.code.startsWith('名称/')||r.code.startsWith('名称/')){
            incoming.code=old.code.startsWith('名称/')?r.code:old.code;
          }
          const disagree=Object.keys(incoming).some(k=>!['source','code'].includes(k)&&old[k]!=null&&old[k]!==incoming[k])
            ||(old.code!==incoming.code&&!old.code.startsWith('名称/'));
          if(!disagree){
            const enriched={...old,...incoming};
            const sources=[...new Set([old.source,r.source].filter(Boolean).flatMap(s=>s.split(/,\s*/)))];
            if(sources.length)enriched.source=sources.join(', ');
            const updated=validate(enriched);aliases.set(r.id,old.id);
            if(JSON.stringify(updated)===JSON.stringify(old)){duplicates.push(r);continue;}
            records[records.indexOf(old)]=updated;keys.delete(key(old));keys.set(key(updated),updated);ids.set(old.id,updated);changes.push(updated);continue;
          }
        }
        const canReplace=old.type===r.type&&(old.type==='trade'?(!old.order||!r.order||old.order===r.order):key(old)===key(r));
        const answer=choices.get(i);
        questions.push({i,old,r,similar,canReplace});
        if(answer==='keep'){aliases.set(r.id,old.id);continue;}
        if(answer==='replace'&&canReplace){
          const updated={...r,id:old.id};
          records[records.indexOf(old)]=updated;keys.delete(key(old));keys.set(key(updated),updated);ids.set(old.id,updated);
          if(old.type==='trade'){
            const group=trades.get(tradeGroup(old));group.splice(group.indexOf(old),1);indexTrade(updated);
          }
          aliases.set(r.id,old.id);changes.push(updated);continue;
        }
        if(!(answer==='additional'&&similar)){conflicts.push(r);aliases.set(r.id,old.id);continue;}
      }
      ids.set(r.id,r);keys.set(key(r),r);changes.push(r);records.push(r);indexTrade(r);
    }
    for(const r of changes)if(r.type==='note'&&!['trade','cycle'].includes(ids.get(r.tradeId)?.type))throw Error('复盘引用的交易不存在 '+r.tradeId);
    for(const t of records.filter(r=>r.type==='trade'&&r.cycleId)){
      const c=ids.get(t.cycleId);
      const sameProduct=c?.code===t.code||c?.code?.startsWith('名称/')&&c.name&&c.name===t.name;
      if(c?.type!=='cycle'||c.channel!==t.channel||!sameProduct||t.date<c.startDate||t.date>c.date)throw Error('交易与持有周期不符 '+t.id);
    }
    const partial=base.coverage==='partial'||file.coverage==='partial';
    // Screenshot fragments travel with the backup but do not enter balances or cases.
    const evidence=new Map();
    function addEvidence(rows){
      if(!Array.isArray(rows))throw Error('待核对资料格式无效');
      for(const row of rows){
        if(!row||typeof row.source!=='string'||!row.source.trim()||Object.values(row).some(v=>v!==null&&!['number','string','boolean'].includes(typeof v)))throw Error('待核对资料缺少来源或格式无效');
        const id=JSON.stringify(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)));
        evidence.set(id,row);
      }
    }
    addEvidence(base.unpostedObservations??[]);
    const priorEvidence=evidence.size;
    addEvidence(file.unpostedObservations??[]);
    const ledger={schema,records,...(partial?{coverage:'partial'}:{})};
    if(evidence.size)ledger.unpostedObservations=[...evidence.values()];
    return {ledger,changes,duplicates,conflicts,questions,evidenceAdded:evidence.size-priorEvidence};
  }
  function history(records){
    const points=records.filter(r=>r.type==='equity').sort((a,b)=>a.date.localeCompare(b.date));
    let factor=1, peak=1, drawdown=0, pnl=0;
    const curve=[];
    for(let i=0;i<points.length;i++){
      if(i){
        const a=points[i-1],b=points[i];
        if(a.value<=0||b.flow==null||b.flowFrom!==a.date||b.value-b.flow<0)return {curve:[]};
        factor*=(b.value-b.flow)/a.value;
        pnl+=b.value-a.value-b.flow;
        peak=Math.max(peak,factor); drawdown=Math.max(drawdown,1-factor/peak);
      }
      curve.push({date:points[i].date,rate:factor-1});
    }
    if(points.length<2)return {curve:[]};
    const days=(Date.parse(points.at(-1).date)-Date.parse(points[0].date))/86400000;
    const anniversary=new Date(points[0].date);
    anniversary.setUTCFullYear(anniversary.getUTCFullYear()+1);
    const annualized=Date.parse(points.at(-1).date)>=anniversary.getTime()?Math.expm1(Math.log(factor)*365/days):null;
    return {curve,pnl,rate:factor-1,drawdown,annualized:Number.isFinite(annualized)?annualized:null};
  }
  function realizedHistory(records){
    const days=new Map();
    for(const r of records)if(r.type==='cycle'&&r.reportedPnl!=null){
      days.set(r.date,(days.get(r.date)||0)+Math.round(r.reportedPnl*100));
    }
    let cents=0;
    return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,v])=>({date,value:(cents+=v)/100}));
  }
  function accountHistories(records){
    const dates=records.filter(r=>r.type==='equity').sort((a,b)=>a.date.localeCompare(b.date));
    const runs=[];
    let run=[];
    for(const point of dates){
      const prior=run.at(-1);
      if(prior&&(prior.value<=0||point.flow==null||point.flowFrom!==prior.date||point.value-point.flow<0)){
        if(run.length>1)runs.push(history(run));
        run=[];
      }
      run.push(point);
      if(prior&&run.length>1&&point.value===point.flow){
        runs.push(history(run));run=[point];
      }
    }
    if(run.length>1)runs.push(history(run));
    return runs;
  }
  // Replay a closed product only when the cycle's units, receipts and payments
  // reconcile. Quotes value the position on observed NAV dates; no order-time pricing.
  function estimatedPeriods(records,quotes){
    const trades=records.filter(r=>r.type==='trade');
    const result=[];
    for(const cycle of records.filter(r=>r.type==='cycle'&&r.subscribed>0&&r.redeemed!=null&&r.dividends!=null)){
      const related=trades.filter(t=>t.code===cycle.code&&t.channel===cycle.channel&&t.date>=cycle.startDate&&t.date<=cycle.date).sort((a,b)=>a.date.localeCompare(b.date));
      if(!related.length||related.some(t=>t.cycleId!==cycle.id||t.channelTime||t.amount==null||(t.side==='dividend'?t.quantity>0:!(t.quantity>0))))continue;
      const starts=t=>['buy','switchIn'].includes(t.side);
      const buys=related.filter(starts),sells=related.filter(t=>['sell','switchOut'].includes(t.side));
      if(buys[0]?.date!==cycle.startDate||sells.at(-1)?.date!==cycle.date)continue;
      const cents=n=>Math.round(n*100),sum=items=>items.reduce((s,t)=>s+cents(t.amount),0);
      // With one confirmed entry, the period statement gives the total paid including fees.
      if(buys.length!==1&&sum(buys)!==cents(cycle.subscribed)||sum(sells)!==cents(cycle.redeemed)||sum(related.filter(t=>t.side==='dividend'))!==cents(cycle.dividends))continue;
      let quantity=0,cash=0;
      const balances=[];
      for(const t of related){
        if(starts(t)){quantity+=t.quantity;cash-=buys.length===1?cycle.subscribed:t.amount;}
        else if(t.side==='dividend')cash+=t.amount;
        else{quantity-=t.quantity;cash+=t.amount;}
        balances.push({date:t.date,quantity,cash});
      }
      if(Math.abs(quantity)>1e-7||balances.some(p=>p.quantity< -1e-7))continue;
      const pending=related.filter(t=>t.submittedDate&&t.submittedDate<t.date);
      const points=[];
      let at=0;
      for(const [date,nav] of quotes(cycle.code)){
        if(date<cycle.startDate||date>=cycle.date||!(nav>0)||!Number.isFinite(nav)||pending.some(t=>date>=t.submittedDate&&date<t.date))continue;
        while(at+1<balances.length&&balances[at+1].date<=date)at++;
        const b=balances[at];
        if(b.quantity>0)points.push({date,value:Math.round((b.cash+b.quantity*nav)*100)/100});
      }
      if(points.length>=2)result.push({cycle,points});
    }
    return result;
  }
  const cashRound=n=>Math.round((n+Number.EPSILON)*100)/100;
  const sharesRound=n=>Math.round(n*1e8)/1e8;
  const eventRank={trade:0,cycle:1,holding:2};
  // Only derived working rows get inferred units. Import/export retains the original evidence.
  function valuationRows(records,prices){
    const nav=new Map(prices),rows=[],actions=prices.filter(([, ,action])=>action);
    for(const original of records){
      const r={...original};
      if(r.type==='trade'&&r.quantity==null&&!r.channelTime&&r.amount>0&&r.fee!=null&&['buy','sell'].includes(r.side)){
        const unit=r.price??nav.get(r.pricingDate);
        if(unit>0){
          const q=cashRound((r.side==='buy'?r.amount-r.fee:r.amount+r.fee)/unit);
          if(q>0){r.quantity=q;r.unitSource='成交金额、费用及计价净值';}
        }
      }
      if(r.type==='trade'&&r.confirmedDate)r.date=r.confirmedDate;
      else if(isSwitch(r)&&r.channelTime&&r.pricingDate>r.date)r.date=r.pricingDate;
      if(r.type!=='holding'){rows.push(r);continue;}
      // Observation dates may be later than the NAV on a platform screenshot.
      let undated=/未标估值日期/.test(r.source||'')&&!r.valuationDate;
      if(undated&&r.dailyPnl!=null&&r.value>0){
        const i=prices.findLastIndex(([d])=>d<r.date),latest=prices[i],previous=prices[i-1];
        if(previous&&latest&&!latest[2]&&Date.parse(r.date)-Date.parse(latest[0])<=4*86400000&&
          Math.abs(cashRound(r.value/latest[1]*(latest[1]-previous[1]))-r.dailyPnl)<=.010001){
          r.valuationDate=latest[0];r.valuationSource='按昨日收益和最近净值交叉核对';undated=false;
        }
      }
      r.date=r.valuationDate||r.date;
      const price=r.price??(!undated&&nav.get(r.date));
      if(r.value>0&&price>0){
        r.inferredQuantity=r.value/price;
        r.unitError=.005/price;
        r.unitSource='市值 ÷ 单位净值 '+price;
      }
      const cost=r.cost??(r.value!=null&&r.reportedPnl!=null?cashRound(r.value-r.reportedPnl):null);
      const from=r.zeroFeeBuyFrom||r.stableFrom;
      const related=from?records.filter(x=>x!==original&&(x.valuationDate||x.date)>=from&&(x.valuationDate||x.date)<=r.date):[];
      const noAction=from&&!actions.some(([d])=>d>=from&&d<=r.date);
      if(r.zeroFeeBuyFrom&&noAction&&related.length&&cost!=null&&price>0&&related.every(t=>t.type==='trade'&&t.side==='buy'&&t.channelTime&&t.amount>0)){
        // Explicitly audited domestic T+1, no subscription fee, complete NAV and order window.
        const lots=[];
        for(const t of related){
          const i=prices.findIndex(([d])=>d>t.date||d===t.date&&t.channelTime.slice(11)<'15:00:00');
          if(i<0||!prices[i+1]||prices[i+1][0]>r.date)break;
          lots.push({date:prices[i+1][0],quantity:t.quantity??cashRound(t.amount/prices[i][1]),amount:t.amount});
        }
        const amount=cashRound(lots.reduce((s,t)=>s+t.amount,0)),total=cashRound(lots.reduce((s,t)=>s+t.quantity,0));
        if(lots.length===related.length&&amount===cost&&cashRound(total*price)===r.value&&(r.quantity==null||Math.abs(r.quantity-total)<1e-8)){
          let q=0,basis=0;
          for(const lot of lots.sort((a,b)=>a.date.localeCompare(b.date))){
            q=cashRound(q+lot.quantity);basis=cashRound(basis+lot.amount);
            rows.push({type:'holding',channel:r.channel,code:r.code,date:lot.date,cost:basis,inferredQuantity:q,unitSource:'逐笔申购及计价净值',projection:true});
          }
          r.inferredQuantity=total;r.unitSource='逐笔申购及计价净值';
        }
      }else if(r.stableFrom&&r.stableFrom<r.date&&noAction&&!related.length&&cost!=null&&(r.quantity??r.inferredQuantity)>0){
        rows.push({type:'holding',channel:r.channel,code:r.code,date:r.stableFrom,cost,inferredQuantity:r.quantity??r.inferredQuantity,
          unitError:r.unitError,unitSource:'按期末份额回推无交易区间',projection:true});
      }
      rows.push(r);
    }
    for(const [date] of actions){
      if(!records.some(r=>(r.valuationDate||r.date)<=date))continue;
      if(rows.some(r=>r.date===date&&(r.type==='holding'||r.type==='trade'&&r.side==='dividend'&&
        (r.dividendMode==='cash'||r.dividendMode==='reinvest'&&r.quantity>0))))continue;
      rows.push({type:'actionGap',date,channel:records[0].channel,code:records[0].code});
    }
    return rows;
  }
  function tracking(records,quoteFor=()=>[],prepared=false){
    const groups=new Map(),positions=[],closures=[],series=[],fills=new Map();
    for(const r of records){
      if(!Object.hasOwn(eventRank,r.type)&&r.type!=='actionGap')continue;
      const key=JSON.stringify([r.channel,r.code]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    }
    for(const group of groups.values()){
      const {channel,code}=group[0],p={channel,code,quantity:null,cost:null,realized:null};
      const prices=quoteFor(code);
      const rows=prepared?group:valuationRows(group,prices);
      rows.sort((a,b)=>a.date.localeCompare(b.date)||(eventRank[a.type]??-1)-(eventRank[b.type]??-1)||Number(!!b.projection)-Number(!!a.projection)||(a.channelTime||'').localeCompare(b.channelTime||''));
      const days=new Map();
      for(const r of rows.filter(x=>x.type==='trade')){
        if(!days.has(r.date))days.set(r.date,[]);
        days.get(r.date).push(r);
      }
      const uncertainOrder=new Set([...days].filter(([,trades])=>
        trades.some(t=>['sell','switchOut'].includes(t.side))&&trades.some(t=>['buy','switchIn'].includes(t.side)||t.dividendMode==='reinvest')&&
        new Set(trades.map(t=>t.channelTime).filter(Boolean)).size!==trades.length).map(([day])=>day));
      let start=null,frames=[];
      function finish(until){
        if(start&&frames.length)series.push({channel,code,name:p.name,start,frames,until});
        frames=[];start=null;
      }
      for(const r of rows){
        const before=p.quantity,wasClosed=before===0;
        if(r.type==='actionGap'&&wasClosed)continue;
        p.name=r.name||p.name;p.category=r.category||p.category;p.date=r.date;
        if(r.type==='actionGap'){
          p.quantity=null;p.value=null;p.reportedPnl=null;p.dailyPnl=null;p.realizedMissing=true;p.unitSource=null;p.unitError=null;
        }else if(r.type==='cycle'){
          p.quantity=0;p.cost=0;p.value=0;p.reportedPnl=r.reportedPnl;
          p.unitSource=null;p.unitError=null;
          p.realized=r.reportedPnl??null;p.realizedMissing=false;p.reportedReturn=r.reportedReturn;
        }else if(r.type==='holding'){
          if(r.quantity!=null){
            p.quantity=r.quantity;p.unitSource=null;p.unitError=null;
          }else if(r.inferredQuantity>0&&(before==null||wasClosed||p.unitSource)&&
            !(p.unitSource==='成交金额、费用及计价净值'&&r.unitSource?.startsWith('市值')&&Math.abs(before-r.inferredQuantity)<=r.unitError)){
            p.quantity=r.inferredQuantity;p.unitSource=r.unitSource;p.unitError=r.unitError;p.unitDate=r.date;
            p.valuationSource=r.valuationSource;
          }
          const mismatch=before!=null&&r.quantity!=null&&Math.abs(before-r.quantity)>1e-8&&!p.wasEstimated;
          p.value=r.value??(p.quantity!=null&&r.price!=null?cashRound(p.quantity*r.price):null);
          const implied=p.value!=null&&r.reportedPnl!=null?p.value-r.reportedPnl:null;
          p.cost=r.cost??(implied!=null&&implied>=0?cashRound(implied):mismatch?null:p.cost);
          p.reportedPnl=r.reportedPnl??(p.value!=null&&p.cost!=null?cashRound(p.value-p.cost):null);
          p.reportedReturn=r.reportedReturn;p.dailyPnl=r.dailyPnl;
          if(mismatch){finish(r.date);p.realized=null;}
          if(p.quantity===0){p.cost=0;p.value=0;}
          if((p.quantity>0||p.value>0)&&p.cost!=null&&!start){start=r.date;p.realized=0;}
        }else{
          p.reportedPnl=null;p.reportedReturn=null;p.dailyPnl=null;p.value=null;
          let realized=null;
          if(['buy','switchIn'].includes(r.side)){
            if(wasClosed||(r.opening&&before==null)){p.quantity=0;p.cost=0;p.realized=0;p.realizedMissing=false;start=r.date;}
            p.quantity=p.quantity!=null&&r.quantity!=null?sharesRound(p.quantity+r.quantity):null;
            p.cost=p.cost!=null&&r.amount!=null?p.cost+r.amount:null;
          }else if(r.side==='dividend'){
            if(r.dividendMode==='reinvest'){
              p.quantity=before!=null&&r.quantity>0?sharesRound(before+r.quantity):null;
              p.cost=p.cost!=null&&r.amount!=null?p.cost+r.amount:null;
            }else if(r.dividendMode!=='cash'){p.quantity=null;p.cost=null;}
            realized=r.amount??null;
          }else{
            const sold=r.fullExit&&p.wasEstimated?before:r.quantity??(r.fullExit?before:null);
            const valid=before!=null&&sold!=null&&sold<=before+1e-8&&(!r.fullExit||Math.abs(sold-before)<1e-8);
            const basis=valid&&before>0&&p.cost!=null?p.cost*Math.min(sold/before,1):r.fullExit&&before==null?p.cost:null;
            p.quantity=valid?sharesRound(Math.max(0,before-sold)):r.fullExit&&before==null?0:null;
            realized=basis!=null&&r.amount!=null?r.amount-basis-(r.side==='switchOut'&&r.conversionId?(r.fee??0):0):null;
            p.cost=p.quantity===0?0:basis==null?null:p.cost-basis;
          }
          if(!['buy','switchIn'].includes(r.side)){
            if(uncertainOrder.has(r.date))realized=null;
            if(realized==null&&start)p.realizedMissing=true;
            if(realized!=null)fills.set(r.id,cashRound(realized));
            p.realized=p.realized!=null&&realized!=null?p.realized+realized:null;
          }
          if(uncertainOrder.has(r.date)){p.cost=null;p.realized=null;}
          if(p.quantity===0){p.value=0;p.reportedPnl=p.realized==null?null:cashRound(p.realized);}
          if(r.unitSource&&p.quantity>0){p.unitSource=r.unitSource;p.unitDate=r.date;p.unitError=null;}
          if(!p.quantity){p.unitSource=null;p.unitError=null;}
        }
        p.wasEstimated=!!p.unitSource;
        p.closed=p.quantity===0;
        if(start)frames.push({date:r.date,quantity:p.quantity,cost:p.cost,realized:p.realized,observed:r.type==='holding'?p.reportedPnl:null});
        if(p.closed){
          if(!wasClosed)closures.push({...p,startDate:start,derived:r.type==='trade',tradeId:r.type==='trade'?r.id:null});
          finish();
        }
      }
      finish();
      const latest=prices.at(-1);
      if(!p.closed&&p.quantity!=null&&latest&&(latest[0]>p.date||latest[0]===p.date&&p.value==null)){
        p.navDate=latest[0];p.nav=latest[1];p.value=cashRound(p.quantity*p.nav);
        p.reportedPnl=p.cost==null?null:cashRound(p.value-p.cost);
        p.reportedReturn=p.cost>0?p.reportedPnl/p.cost:null;
        const prev=prices.at(-2);
        const days=prev?(Date.parse(latest[0])-Date.parse(prev[0]))/86400000:null;
        const adjacent=days===1||days===3&&new Date(prev[0]).getUTCDay()===5;
        p.dailyPnl=adjacent&&prev[0]>=p.date?cashRound(p.quantity*(latest[1]-prev[1])):null;
      }
      positions.push(p);
    }
    return {positions,closures,series,fills};
  }
  function positions(records,closedHistory=false,quoteFor){
    const data=tracking(records,quoteFor);
    return closedHistory?data.closures:data.positions;
  }
  function snapshotDifferences(ledger,changes,quoteFor){
    const differences=[];
    for(const r of changes.filter(r=>r.type==='holding')){
      const prior=ledger.records.filter(t=>t.id!==r.id&&t.channel===r.channel&&t.code===r.code&&t.date<=r.date);
      const prices=quoteFor(r.code),day=r.valuationDate||r.date;
      const p=tracking(prior.filter(t=>(t.valuationDate||t.date)<=day),()=>prices.filter(([d])=>d<=day)).positions[0];
      const nav=prices.find(([d])=>d===day)?.[1]??r.price;
      const units=p?.quantity??r.quantity;
      const expected=units!=null&&nav!=null?cashRound(units*nav):null;
      for(const [field,actual,estimate,tolerance] of [['份额',r.quantity,p?.quantity,1e-8],['市值',r.value,expected,.005],['持有收益',r.reportedPnl,p?.cost!=null&&expected!=null?cashRound(expected-p.cost):null,.005]]){
        if(actual!=null&&estimate!=null&&Math.abs(actual-estimate)>tolerance)differences.push({r,field,actual,estimate});
      }
    }
    return differences;
  }
  function trackingCurve(series,prices){
    const points=new Map(),frames=series.frames;
    // A snapshot or fill is end-of-day evidence; only the final state for that date is valued.
    for(let i=0;i<frames.length;i++){
      const f=frames[i],next=frames[i+1]?.date;
      if(next===f.date||f.realized==null)continue;
      if(f.quantity===0){points.set(f.date,cashRound(f.realized));continue;}
      if(f.quantity==null||f.cost==null)continue;
      for(const [date,price] of prices){
        if(date>=f.date&&(!next||date<next)&&(!series.until||date<series.until))points.set(date,cashRound(f.realized+f.quantity*price-f.cost));
      }
      if(f.observed!=null)points.set(f.date,cashRound(f.realized+f.observed));
    }
    return [...points].sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}));
  }
  const noteFields=['reason','evaluation','lesson','next'];
  // A platform's product lifetime figure at a confirmed zero balance already covers
  // every completed period through that observation.
  function closedPnl(records,quoteFor,prepared=false){
    const groups=new Map();
    const periods=records.filter(r=>r.type==='cycle');
    const computed=tracking(records,quoteFor,prepared).closures.filter(p=>p.derived&&!periods.some(c=>c.channel===p.channel&&c.code===p.code&&c.startDate<=p.date&&c.date>=p.date));
    for(const r of [...records,...computed.map(p=>({...p,type:'cycle'}))]){
      if(r.type!=='cycle'&&!(r.type==='holding'&&r.quantity===0&&r.cumulativePnl!=null))continue;
      const k=JSON.stringify([r.channel,r.code]);
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(r);
    }
    let total=0,known=false;
    for(const group of groups.values()){
      const statement=group.filter(r=>r.type==='holding').sort((a,b)=>b.date.localeCompare(a.date))[0];
      if(statement){total+=statement.cumulativePnl;known=true;}
      for(const r of group)if(r.type==='cycle'&&r.reportedPnl!=null&&(!statement||r.date>statement.date)){total+=r.reportedPnl;known=true;}
    }
    return known?total:null;
  }
  function coveredPnl(records,quoteFor=()=>[]){
    const latest=profitCurves(records,quoteFor).combined.at(-1);
    return latest&&!latest.partial?latest.value:null;
  }
  function profitCurves(records,quoteFor=()=>[]){
    const rows=records.filter(r=>['trade','cycle','holding','channelPnl'].includes(r.type));
    const funds=new Map(),dates=new Set(),statements=new Map();
    const product=r=>JSON.stringify([r.channel,r.code]);
    for(const r of rows){
      const asOf=r.valuationDate||r.date;
      dates.add(asOf);
      if(r.type==='channelPnl'){
        if(!statements.has(r.channel))statements.set(r.channel,new Map());
        statements.get(r.channel).set(asOf,r.reportedPnl);
      }else{
        const key=product(r);
        if(!funds.has(key))funds.set(key,[]);
        funds.get(key).push(r);
      }
    }
    const estimates=new Map(estimatedPeriods(rows,quoteFor).map(({cycle,points})=>[cycle.id,new Map(points.map(p=>[p.date,p.value]))]));
    const timelines=[];
    for(const original of funds.values()){
      const {code,channel}=original[0],prices=quoteFor(code);
      const group=valuationRows(original,prices),events=new Set(group.map(r=>r.date));
      const periods=group.filter(r=>r.type==='cycle');
      for(const c of periods){
        events.add(c.startDate);
        for(const d of estimates.get(c.id)?.keys()||[])events.add(d);
      }
      const tracked=tracking(group,()=>[],true);
      for(const series of tracked.series){
        for(const point of trackingCurve(series,prices))events.add(point.date);
      }
      const current=tracked.positions[0];
      const lastClose=tracked.closures.at(-1)?.date;
      const timeline=new Map();let index=0;
      const ordered=[...group].sort((a,b)=>a.date.localeCompare(b.date));
      let priorRows=[],state=null,settled=null;
      for(const day of [...events].sort()){
        dates.add(day);
        const start=index;
        while(index<ordered.length&&ordered[index].date<=day)index++;
        if(index!==start){
          priorRows=ordered.slice(0,index);
          state=tracking(priorRows,()=>[],true).positions[0];settled=closedPnl(priorRows,()=>[],true);
        }
        const p=state,period=periods.find(c=>day>=c.startDate&&day<c.date);
        const active=!!period||!!p&&!p.closed;
        let floating=active&&!p?.closed?p?.reportedPnl:null,realized=active?p?.realized??0:0,estimate=false;
        if(active&&p?.quantity>0&&p.cost!=null){
          const mark=prices.findLast(([d])=>d<=day);
          if(mark&&(mark[0]>p.date||mark[0]===p.date&&p.value==null)){
            floating=cashRound(p.quantity*mark[1]-p.cost);estimate=true;
          }
        }
        if(active&&floating==null&&period){
          const total=estimates.get(period.id)?.get(day);
          if(total!=null){floating=total;realized=0;estimate=true;}
        }
        const unknownClosed=periods.some(c=>c.date<=day&&c.reportedPnl==null&&!priorRows.some(h=>h.type==='holding'&&h.quantity===0&&h.cumulativePnl!=null&&h.date>=c.date));
        timeline.set(day,{day,channel,active,live:!current.closed&&(!lastClose||day>lastClose),floating,realized,realizedMissing:active&&!!p?.realizedMissing,settled,unknownClosed,estimate});
      }
      timelines.push({timeline,state:null,key:product(original[0])});
    }
    const result={live:[],combined:[],closed:[]},offsets=new Map();
    for(const day of [...dates].sort()){
      let live=0,liveCount=0,liveMissing=0,liveEstimate=false,closed=0,closedCount=0,closedMissing=false;
      let changedLive=false,changedClosed=false,mixedDates=false;
      const channels=new Map(),liveGaps=[],closedGaps=[],combinedGaps=[];
      for(const fund of timelines){
        const update=fund.timeline.get(day),prior=fund.state;
        if(update){
          changedClosed ||= update.settled!==(prior?.settled??null)||update.unknownClosed!==!!prior?.unknownClosed;
          changedLive ||= update.live&&update.active;
          fund.state=update;
        }
        const v=fund.state;if(!v)continue;
        const c=channels.get(v.channel)||{amount:0,count:0,missing:false,estimate:false};
        if(v.settled!=null){closed+=v.settled;closedCount++;c.amount+=v.settled;c.count++;}
        closedMissing ||= v.unknownClosed;c.missing ||= v.unknownClosed;
        if(v.unknownClosed)closedGaps.push(fund.key);
        if(v.unknownClosed||v.active&&(v.floating==null||v.realizedMissing))combinedGaps.push(fund.key);
        if(v.active){
          mixedDates ||= v.floating!=null&&v.day<day;
          if(v.floating!=null){c.amount+=v.floating;c.count++;}else c.missing=true;
          c.amount+=v.realized;c.missing ||= v.realizedMissing;
          if(v.realized)c.count++;
          c.estimate ||= v.estimate;
          if(v.live){
            if(v.floating==null)liveGaps.push(fund.key);
            if(v.floating!=null){live+=v.floating;liveCount++;liveEstimate ||= v.estimate;}else liveMissing++;
          }
        }
        channels.set(v.channel,c);
      }
      let combined=0,count=0,missing=false,estimated=false;
      for(const name of new Set([...channels.keys(),...statements.keys()])){
        const c=channels.get(name)||{amount:0,count:0},value=statements.get(name)?.get(day);
        if(value!=null){
          offsets.set(name,c.missing?null:value-c.amount);
          combined+=value;count++;
        }else{
          combined+=c.amount+(offsets.get(name)??0);count+=c.count;
          missing ||= !!c.missing||offsets.has(name)&&offsets.get(name)==null;
          estimated ||= !!c.estimate;
        }
      }
      if(changedLive)result.live.push({date:day,value:liveCount?cashRound(live):null,partial:!!liveMissing,scope:liveGaps.join('|'),estimate:liveEstimate,mixedDates});
      if(changedClosed&&(closedCount||closedMissing))result.closed.push({date:day,value:closedCount?cashRound(closed):null,partial:closedMissing,scope:closedGaps.join('|')});
      if(count||missing)result.combined.push({date:day,value:count?cashRound(combined):null,partial:missing,scope:combinedGaps.join('|'),estimate:estimated,mixedDates});
    }
    return result;
  }
  function reviewAdditions(base,file,date,idFactory){
    if(file?.schema!=='xingxun-review-v1'||!Array.isArray(file.cases))throw Error('请选择星循导出的复盘 JSON');
    const targets=new Map(base.records.filter(r=>['cycle','trade'].includes(r.type)).map(r=>[r.id,r]));
    const notes=new Map(base.records.filter(r=>r.type==='note').map(r=>[r.tradeId,r]));
    const changes=[],seen=new Set();let retained=0;
    for(const item of file.cases){
      const origin=item?.trade||item?.cycle,id=item?.recordId??origin?.id;
      if(!targets.has(id)||seen.has(id)||origin&&origin.id!==id)throw Error('记录 ID 不存在、重复或不一致：'+String(id));
      seen.add(id);
      const note=item.note;
      if(note==null)continue;
      if(typeof note!=='object'||Array.isArray(note)||note.tradeId!=null&&note.tradeId!==id)throw Error('复盘内容与记录 ID 不符');
      const prior=notes.get(id),added={};
      for(const k of noteFields){
        if(note[k]==null)continue;
        if(typeof note[k]!=='string')throw Error('复盘字段须为文字');
        const v=note[k].trim();if(!v)continue;
        if(prior?.[k]){if(prior[k]!==v)retained++;continue;}
        added[k]=v;
      }
      if(Object.keys(added).length){
        const record=validate({...prior,type:'note',id:prior?.id??idFactory(),tradeId:id,date,...added});
        changes.push({record,added,target:targets.get(id)});
      }
    }
    const updates=new Map(changes.map(c=>[c.record.tradeId,c.record]));
    const records=base.records.map(r=>r.type==='note'&&updates.has(r.tradeId)?updates.get(r.tradeId):r);
    records.push(...changes.filter(c=>!notes.has(c.record.tradeId)).map(c=>c.record));
    return {ledger:{...base,records},changes,retained};
  }
  const api={reviewAdditions,noteFields,empty,merge,key,history,accountHistories,realizedHistory,estimatedPeriods,tracking,trackingCurve,profitCurves,snapshotDifferences,positions,closedPnl,coveredPnl,validate,label,validDate};
  if(typeof module!=='undefined')module.exports=api;
  if(typeof window!=='undefined')window.PersonalLedger=api;
})();


(() => {
  const kinds={live:'持有收益',combined:'累计收益',closed:'清仓收益'};
  const ranges={month:'近1月',quarter:'近3月',year:'近1年',all:'全部'};
  const dayMs=86400000, iso=t=>new Date(t).toISOString().slice(0,10);
  const amount=v=>(v>0?'+':'')+v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  let kind='combined',range='all';
  function startOfRange(end,n){
    const d=new Date(end),day=d.getUTCDate();
    d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-n);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(day,last));return d.getTime();
  }
  function buttons(key,options,active){
    return Object.entries(options).map(([v,label])=>'<button type="button" data-'+key+'="'+v+'" aria-pressed="'+(v===active)+'">'+label+'</button>').join('');
  }
  window.renderLedgerCurve=(root,curves)=>{
    function draw(){
      root.innerHTML='<div class="ledger-tabs" role="group" aria-label="收益曲线口径">'+buttons('curve',kinds,kind)+'</div><div data-chart></div>'+
        '<div class="curve-ranges" role="group" aria-label="时间范围">'+buttons('range',ranges,range)+'</div>';
      for(const b of root.querySelectorAll('[data-curve]'))b.onclick=()=>{kind=b.dataset.curve;draw();};
      for(const b of root.querySelectorAll('[data-range]'))b.onclick=()=>{range=b.dataset.range;draw();};
      const host=root.querySelector('[data-chart]'),all=curves[kind];
      if(!all.length){host.textContent='暂无可核对的收益记录';return;}
      const end=Math.max(...Object.values(curves).filter(a=>a.length).map(a=>Date.parse(a.at(-1).date)));
      const start=range==='all'?Date.parse(all[0].date):startOfRange(end,{month:1,quarter:3,year:12}[range]);
      const data=all.filter(p=>Date.parse(p.date)>=start&&Date.parse(p.date)<=end);
      // The closed book changes only at a recorded settlement. Its level at the
      // window boundary is known when the preceding entry is fully covered.
      if(kind==='closed'){
        const prior=all.findLast(p=>Date.parse(p.date)<start);
        if(prior&&!prior.partial&&prior.value!=null&&data[0]?.date!==iso(start))data.unshift({...prior,date:iso(start)});
        const last=data.at(-1);
        if(last&&last.date<iso(end)&&!last.partial&&last.value!=null)data.push({...last,date:iso(end)});
      }
      const values=data.filter(p=>p.value!=null);
      if(!values.length){host.textContent='该时段暂无可核对的收益记录';return;}
      const width=360,left=55,right=350,top=12,bottom=146;
      const lo=Math.min(0,...values.map(p=>p.value)),hi=Math.max(0,...values.map(p=>p.value));
      const raw=Math.max(.01,(hi-lo)/4),power=10**Math.floor(Math.log10(raw));
      const step=([1,2,2.5,5,10].find(n=>n*power>=raw)||10)*power;
      const min=Math.floor(lo/step)*step,max=Math.max(min+step,Math.ceil(hi/step)*step);
      const x=t=>left+(right-left)*(t-start)/(end-start||1);
      const y=v=>bottom-(bottom-top)*(v-min)/(max-min);
      const pathPos=p=>x(Date.parse(p.date)).toFixed(2)+' '+y(p.value).toFixed(2);
      let grid='';
      for(let i=0;i<=Math.round((max-min)/step);i++){
        const value=Number((min+i*step).toFixed(8)),yy=y(value);
        grid+='<path d="M '+left+' '+yy+' H '+right+'" stroke="'+(value===0?'#9daabd':'#e5e9ee')+'" '+(value===0?'stroke-dasharray="4 3"':'')+'/>'+
          '<text x="'+(left-6)+'" y="'+(yy+3.5)+'" text-anchor="end">'+new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2,notation:Math.abs(value)>=100000?'compact':'standard'}).format(value)+'</text>';
      }
      const dates=[...new Set([start,start+Math.round((end-start)/dayMs/2)*dayMs,end])];
      for(const t of dates){
        const anchor=t===start?'start':t===end?'end':'middle',label=iso(t);
        grid+='<text x="'+x(t)+'" y="164" text-anchor="'+anchor+'">'+(end-start>366*dayMs?label.slice(0,7):label.slice(5))+'</text>';
      }
      const segments=[];let segment=[];
      for(const p of data){
        const prev=segment.at(-1);
        const delta=prev?(Date.parse(p.date)-Date.parse(prev.date))/dayMs:0;
        const continuous=kind==='closed'||delta<=1||delta===3&&new Date(prev.date).getUTCDay()===5;
        if(p.value==null||p.mixedDates||prev?.mixedDates||!continuous||prev&&(prev.partial!==p.partial||p.partial&&prev.scope!==p.scope)){
          if(segment.length)segments.push(segment);segment=[];
        }
        if(p.value!=null)segment.push(p);
      }
      if(segment.length)segments.push(segment);
      let strokes='',partialStrokes='',areas='';
      for(const s of segments){
        const first=s[0],last=s.at(-1),xx=x(Date.parse(first.date));
        if(s.length===1){strokes+='M '+(xx-1.4)+' '+y(first.value)+' h 2.8 ';continue;}
        let line='M '+pathPos(first);
        for(const p of s.slice(1))line+=kind==='closed'?' H '+x(Date.parse(p.date))+' V '+y(p.value):' L '+pathPos(p);
        if(first.partial)partialStrokes+=line+' ';
        else strokes+=line+' ';
        areas+=line+' V '+y(0)+' H '+xx+' Z ';
      }
      host.innerHTML='<div class="curve-readout"><small>累计盈亏（元）</small><strong></strong><small data-evidence></small></div>'+
        '<svg viewBox="0 0 '+width+' 172" tabindex="0" role="group" aria-label="'+kinds[kind]+'累计盈亏，横轴为日期。左右方向键切换记录">'+
        '<defs><linearGradient id="ledgerSlope" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#92b9ec" stop-opacity=".39"/><stop offset="1" stop-color="#c7ddf8" stop-opacity=".13"/></linearGradient></defs>'+
        '<g fill="#667688" font-size="11">'+grid+'</g><path d="'+areas+'" fill="url(#ledgerSlope)"/><path d="'+strokes+'" fill="none" stroke="#245086" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round"/>'+
        '<path d="'+partialStrokes+'" fill="none" stroke="#5479a5" stroke-width="1.35" stroke-dasharray="3 2"/>'+
        '<g data-pointer visibility="hidden"><path data-v stroke="#647e9a" stroke-dasharray="3 3"/><g data-marker><path data-h stroke="#647e9a" stroke-dasharray="3 3"/><circle r="3.4" fill="#245086" stroke="white" stroke-width="1.5"/></g></g></svg>'+
        (partialStrokes?'<small>虚线仅计入当日可核对的部分。</small>':'');
      const svg=host.querySelector('svg'),pointer=svg.querySelector('[data-pointer]'),marker=svg.querySelector('[data-marker]'),dot=marker.querySelector('circle');
      const byDate=new Map(data.map(p=>[p.date,p]));let selected=null;
      function inspect(date,show){
        selected=date;
        let p=byDate.get(date);
        if(!p&&kind==='closed'){
          const last=data.findLast(item=>item.date<date);
          if(last&&!last.partial)p=last;
        }
        host.querySelector('strong').textContent=p?.value!=null?amount(p.value):'—';
        host.querySelector('strong').className=p?.value>0?'return-up':p?.value<0?'return-down':'';
        const flags=[p?.partial?'部分覆盖':'',p?.estimate?'估算':'',p?.mixedDates?'跨日汇总':''].filter(Boolean);
        host.querySelector('[data-evidence]').textContent=date+' · '+(p?.value==null?'数据缺失':flags.join(' · ')||'已记录');
        pointer.setAttribute('visibility',show?'visible':'hidden');
        const xx=x(Date.parse(date));pointer.querySelector('[data-v]').setAttribute('d','M '+xx+' '+top+' V '+bottom);
        marker.setAttribute('visibility',show&&p?.value!=null?'visible':'hidden');
        if(p?.value!=null){
          const yy=y(p.value);marker.querySelector('[data-h]').setAttribute('d','M '+left+' '+yy+' H '+right);
          dot.setAttribute('cx',xx);dot.setAttribute('cy',yy);
        }
      }
      function pick(e){
        const matrix=svg.getScreenCTM();if(!matrix)return;
        const xx=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()).x;
        const fraction=Math.max(0,Math.min(1,(xx-left)/(right-left)));
        inspect(iso(start+Math.round(fraction*(end-start)/dayMs)*dayMs),true);
      }
      svg.onpointerdown=e=>{svg.setPointerCapture(e.pointerId);pick(e);};
      svg.onpointermove=e=>{if(e.buttons||e.pointerType==='mouse')pick(e);};
      svg.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();
        const next=e.key==='Home'?data[0]:e.key==='End'?data.at(-1):e.key==='ArrowLeft'?data.findLast(p=>p.date<selected):data.find(p=>p.date>selected);
        if(next)inspect(next.date,true);
      };
      inspect(data.at(-1).date,false);
    }
    draw();
  };
})();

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
  function indexName(map,code,name){
    if(!/^\d{6}$/.test(code)||!name)return;
    const k=normalizeName(name);
    map.set(k,!map.has(k)||map.get(k)===code?code:null);
  }
  for(const [code,name] of Object.entries(window.WORKSPACE_DATA?.fund_names||{}))indexName(publicNames,code,name);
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
  function load(){
    const raw=localStorage.getItem(storageKey);
    if(raw===null)return L.empty();
    const m=L.merge(L.empty(),JSON.parse(raw),new Map(),false);
    if(m.conflicts.length||m.duplicates.length)throw Error('本地账本有冲突，请保留原数据');
    return m.ledger;
  }
  function save(data){
    const old=localStorage.getItem(storageKey);
    const check=L.merge(L.empty(),data,new Map(),false);
    if(check.conflicts.length||check.duplicates.length)throw Error('账本标识冲突，请核对后保存');
    localStorage.setItem(backupKey,old??JSON.stringify(L.empty()));
    localStorage.setItem(storageKey,JSON.stringify(data));
    render();status('已保存到此浏览器');
  }
  async function mutate(fn){
    const run=()=>fn(load());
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
  let marketTable={},historyDays=[],lastFetch=0,pendingFetch=false;
  const importedPrices=new Map(),quoteCache=new Map();
  function quotes(code){
    if(!quoteCache.has(code)){
      const points=new Map([...(window.WORKSPACE_DATA?.funds?.[code]?.nav||[]),...(window.ACCOUNT_NAV_SNAPSHOT?.funds?.[code]?.nav||[]),...(importedPrices.get(code)||[]),...(savedNav[code]||[]),...(marketTable[code]||[])]);
      const actions=new Map((importedPrices.get(code)||[]).filter(p=>p[2]).map(p=>[p[0],p[2]]));
      quoteCache.set(code,[...points].filter(([day,p])=>L.validDate(day)&&Number.isFinite(p)&&p>0).sort(([a],[b])=>a.localeCompare(b))
        .map(([d,p])=>[d,p,actions.get(d)||navActions[code]?.[d]]));
    }
    return quoteCache.get(code);
  }
  function retainMarket(records){
    let changed=false;
    for(const code of new Set(records.map(r=>r.code).filter(c=>/^\d{6}$/.test(c)))){
      if(!marketTable[code])continue;
      const entries=new Map(savedNav[code]||[]);
      for(const [d,p] of marketTable[code])if(L.validDate(d)&&Number.isFinite(p)&&p>0&&entries.get(d)!==p){
        entries.set(d,p);changed=true;
      }
      savedNav[code]=[...entries].sort(([a],[b])=>a.localeCompare(b));
    }
    if(changed)try{localStorage.setItem(navCacheKey,JSON.stringify(savedNav));}catch{status('浏览器行情缓存已满，可导出账本保存本次净值');}
  }
  const daysKey=navCacheKey+'_history';
  async function restoreMarketDays(days){
    if(!Array.isArray(days)||location.hostname!=='127.0.0.1')return;
    const records=load().records.filter(r=>/^\d{6}$/.test(r.code)&&['holding','trade','cycle'].includes(r.type));
    if(!records.length)return;
    const products=[...new Set(records.map(r=>r.code))].sort().join(',');
    const first=records.reduce((day,r)=>day<r.date?day:r.date,records[0].date);
    let saved={};try{saved=JSON.parse(localStorage.getItem(daysKey)||'{}')||{};}catch{}
    for(const day of days){
      if(!L.validDate(day)||day<first||saved[day]===products)continue;
      const response=await fetch('./market-days/'+day+'.json',{credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)continue;
      const values=await response.json();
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
    if(pendingFetch||Date.now()-lastFetch<1800000||document.hidden)return;
    pendingFetch=true;lastFetch=Date.now();
    try{
      const response=await fetch('./market_nav.json',{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('行情未更新');
      const data=await response.json();
      if(!data?.funds||typeof data.funds!=='object')throw Error('行情格式无效');
      marketTable=data.funds;quoteCache.clear();
      for(const {code} of load().records){
        if(data.actions?.[code])Object.assign(navActions[code]??={},data.actions[code]);
      }
      localStorage.setItem(navCacheKey+'_actions',JSON.stringify(navActions));
      retainMarket(load().records);
      historyDays=data.historyDays||[];await restoreMarketDays(historyDays);quoteCache.clear();
      if(!$('invest-plan').classList.contains('hidden'))render(true);
    }catch{lastFetch=Date.now()-1500000;}finally{pendingFetch=false;}
  }
  window.addEventListener('ledger-committed',async()=>{
    if(!historyDays.length)return;
    try{await restoreMarketDays(historyDays);quoteCache.clear();if(!$('invest-plan').classList.contains('hidden'))render(true);}catch{status('历史净值尚未补齐，沿用本机已保存的日期');}
  });
  window.addEventListener('focus',refreshMarket);
  setInterval(refreshMarket,1800000);
  const observed=()=>window.XingxunSignals?.observed()||[];
  function signalFor(t,observations){
    const asset=window.PRODUCT_ASSETS?.products?.[t.code]?.asset;
    const symbol=t.signalCode||({nasdaq100:'513100',sp500:'513500',csi500:'510500',csi300:'510300',gold:'518850'})[asset]||t.code;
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
    $('ledgerPositions').innerHTML=sortList(lots,'ledgerPositions').map(p=>{
      const trades=p.trades;
      const quantity=p.quantity==null?'份额暂无法还原':p.unitSource?'估算份额 '+p.quantity.toFixed(4)+' · '+esc(p.unitSource)+'（'+p.unitDate+'）':'确认份额 '+units(p.quantity);
      const margin=p.unitError?' · 按市值取整误差约 ±'+p.unitError.toFixed(5)+' 份':'';
      const detail='<p>'+quantity+margin+(p.quantity>0&&p.value==null?' · 可用净值待补':'')+(p.cost!=null?' · 剩余成本 '+money(p.cost)+' 元':'')+(p.realized!=null?' · 跟踪期已实现 '+gain(p.realized)+' 元':'')+(p.reportedReturn!=null?' · 持有收益率 '+gain(p.reportedReturn,pct):'')+'</p>'+(p.unitSource&&p.valuationSource?'<small>'+esc(p.valuationSource)+'</small>':'')
        +trades.map(tradeInfo).join('');
      const caption=[/^\d{6}$/.test(p.code)?p.code:'',p.channel].filter(Boolean).join(' · ');
      const values='<b>'+money(p.value)+'</b><small>'+gain(p.pnl)+' 元 · '+gain(p.rate,pct)+'</small>';
      return fundRow(p.name||p.code,caption,values,(p.buy?'<small>本轮买入 '+p.buy+' · 已持有 '+p.duration+' 天</small>':'')+detail);
    }).join('')||'暂无符合条件的持仓';
  }
  const renderHistory=curves=>window.renderLedgerCurve($('ledgerCurve'),curves);
  function render(pricesOnly=false){
    const ledger=load(),coverage=ledger.coverage;
    accountNames=new Map();for(const r of ledger.records)indexName(accountNames,r.code,r.name);
    const records=ledger.records.map(r=>{const code=codeFor(r);return code===r.code?r:{...r,code};});
    importedPrices.clear();quoteCache.clear();
    for(const r of records.filter(r=>r.type==='nav')){
      if(!importedPrices.has(r.code))importedPrices.set(r.code,[]);
      importedPrices.get(r.code).push([r.date,r.price,r.action]);
    }
    retainMarket(records);
    const runs=L.accountHistories(records),h=runs.at(-1)??{},tracked=L.tracking(records,quotes),positions=tracked.positions;
    fillProfits=tracked.fills;
    const curves=L.profitCurves(records,quotes),latestTotal=curves.combined.at(-1);
    const active=positions.filter(p=>!p.closed),known=active.every(p=>p.value!=null),sum=active.reduce((a,p)=>a+(p.value??0),0);
    const market=known&&positions.length&&(active.length||coverage!=='partial')?money(sum):'—';
    const total=latestTotal&&!latestTotal.partial?latestTotal.value:null;
    const floating=active.length&&active.every(p=>p.reportedPnl!=null)?active.reduce((n,p)=>n+p.reportedPnl,0):null;
    $('ledgerMetrics').innerHTML=[['持仓总市值（元）',market],['累计盈亏',gain(total)],['持有收益',gain(floating)],['区间收益率',gain(h.rate,pct)],['年化收益率',gain(h.annualized,pct)],['最大回撤',gain(h.drawdown==null?null:-h.drawdown,pct)]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('');
    const row=(a,b)=>'<div class="ledger-line"><span>'+a+'</span><span>'+b+'</span></div>';
    $('holdingsScope').textContent=[coverage==='partial'?'部分账本':'',latestTotal?'数据截至 '+latestTotal.date:'',h.curve?'收益率区间 '+h.curve[0].date+' 至 '+h.curve.at(-1).date:''].filter(Boolean).join(' · ');
    const groups=new Map();for(const p of active){const k=p.category||window.PRODUCT_ASSETS?.assets?.[window.PRODUCT_ASSETS?.products?.[p.code]?.asset]?.name||'未分类';groups.set(k,(groups.get(k)||0)+(p.value??0));}
    $('ledgerAllocation').innerHTML=known&&sum>0?[...groups].map(([k,v])=>row(esc(k),money(v)+' · '+pct(v/sum))).join(''):'持仓市值不足';
    listData={records,active,coverage,closures:tracked.closures};
    renderList();
    renderHistory(curves);
    if(pricesOnly)return;
    const settings=records.find(r=>r.type==='settings');
    $('ledgerBudget').value=settings?.budget??'';
    $('ledgerTotal').value=settings?.assets??'';
    $('ledgerRatio').value=settings?.ratio!=null?Number((settings.ratio*100).toFixed(6)):'';
    review(records);
  }
  function navigate(name){
    for(const id of ['plan','review','lab'])$('invest-'+id).classList.toggle('hidden',id!==name);
    for(const id of ['page-today','sec-today'])$(id)?.classList.toggle('hidden',name!=='today');
    document.querySelectorAll('#topnav a').forEach(a=>a.classList.toggle('active',(a.dataset.t||a.dataset.page)===name));
    if(name==='lab'&&!window.StrategyLab?.ready&&window.StrategyLab)window.StrategyLab.init(window.WORKSPACE_DATA);
    if(name==='plan'||name==='review'){try{render();if(name==='plan')refreshMarket();}catch(e){status(e.message);}}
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
  const refreshReview=()=>review(load().records);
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
  document.querySelectorAll('[data-review-state]').forEach(b=>b.onclick=()=>{setReviewState(b.dataset.reviewState);review(load().records);});
  $('caseKind').onchange=e=>{caseKind=e.target.value;review(load().records);};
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
    try{const list=cases(load().records),range={from:$('reviewFrom').value||null,to:$('reviewTo').value||null};
      if(!md)return download({schema:'xingxun-review-v1',range,kind:caseKind,reviewState,cases:list.map(c=>({...c,recordId:(c.trade||c.cycle).id}))},'review');
      download(['# 星循投资复盘',(range.from||'起始')+' 至 '+(range.to||'至今'),...list.flatMap(c=>['## '+title(c.trade||c.cycle),...((c.trades||[]).map(t=>title(t)+' · '+amountText(t.amount))),...context(c),...Object.entries(fields).map(([k,v])=>v+'：'+(c.note?.[k]||'未填写'))])].join('\n\n'),'review',true);
    }catch(e){status(e.message);}
  }
  $('caseJson').onclick=()=>report(false);$('caseMd').onclick=()=>report(true);
  window.XingxunWorkspace={navigate,preview,status,esc,load};
  if(!window.XingxunLoader)document.querySelectorAll('#topnav a').forEach(a=>{a.tabIndex=0;a.setAttribute('role','button');a.onclick=()=>navigate(a.dataset.t||a.dataset.page);a.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();a.click();}};});
})();


/* Screenshots and OCR text remain in memory. Only checked records reach the merge preview. */
(() => {
  const dateOf=s=>{
    const dates=[...s.matchAll(/\b(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?/g)].map(m=>[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-'));
    return new Set(dates).size===1?dates[0]:'';
  };
  const codeOf=line=>line.match(/(?:基金代码|产品代码|证券代码)\s*[:：]?\s*(\d{6})(?![\d.])/)?.[1]||line.match(/^\s*(\d{6})\s*$/)?.[1]||'';
  function platformRows(lines,filename){
    const plain=lines.map(s=>s.replace(/\s/g,''));
    const heading=plain.join('\n');
    const code=filename.match(/^(\d{6})(?:[-_]\d+)?\./)?.[1]||'';
    const timestamp=s=>s.match(/(20\d{2}-\d{2}-\d{2})\s*([012]\d:[0-5]\d:[0-5]\d)/);
    const priceText=s=>s.match(/(?<![\d.,])[+−-]?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})元/)?.[1]?.replace(/,/g,'')||'';
    const fundName=s=>s.replace(/^[“”"'|:：·]+/,'').replace(/[“”"'|]+$/,'').replace(/详情$/,'');
    function labelValue(rows,label){
      const i=rows.findIndex(s=>s.startsWith(label));
      if(i<0)return '';
      const value=rows[i].slice(label.length).replace(/^[:：]/,'');
      if(value)return value;
      const next=rows[i+1]||'';
      return /^(?:确认|申请|单位净值|转[出入](?:基金|金额)|手续费|退回金额|订单号|到账状态)/.test(next)?'':next;
    }
    const readNumber=(rows,label)=>labelValue(rows,label).match(/^[^\d+-]*([0-9]+(?:,[0-9]{3})*(?:\.\d+)?)(?![\d.,])(?:元|份|\(|$)/)?.[1]?.replace(/,/g,'')||'';
    if(plain.some(s=>s.startsWith('转出基金'))&&plain.some(s=>s.startsWith('转入基金'))){
      if(/已撤销|转换失败|待确认|确认中/.test(heading))return [];
      const out=plain.findIndex(s=>s.startsWith('转出基金')),into=plain.findIndex(s=>s.startsWith('转入基金'));
      if(into<=out)return [];
      const order=labelValue(plain,'订单号').match(/^[A-Za-z0-9-]+$/)?.[0]||'';
      const when=timestamp(labelValue(plain,'申请时间')),date=when?.[1]||'';
      const channel=/余额宝|支付宝/.test(heading)?'支付宝':/理财通|零钱通|微信/.test(heading)?'微信':'';
      return ['出','入'].map((dir,i)=>{
        const section=i?plain.slice(into):plain.slice(out,into);
        const nav=labelValue(section,'单位净值');
        return {type:'trade',receipt:'conversion',side:i?'switchIn':'switchOut',channel,order,
          date,channelTime:when?date+' '+when[2]:'',submittedDate:date,
          name:labelValue(section,'转'+dir+'基金'),counterparty:labelValue(plain,i?'转出基金':'转入基金'),
          quantity:readNumber(section,'确认转'+dir+'份额'),price:nav.match(/^(\d+\.\d+)(?=\(|$)/)?.[1]||'',
          amount:readNumber(section,'转'+dir+'金额'),fee:i?'':readNumber(plain,'手续费')||readNumber(plain,'转换手续费'),
          refund:i?'':readNumber(plain,'退回金额'),navDay:nav.match(/\((\d{2}-\d{2})\)/)?.[1]||''};
      });
    }
    const isWx=/腾讯理财通|买入成功|取出成功|定投成功|分红到账|所有月份/.test(heading);
    if(/(?:交易|记录|买入|卖出|赎回|取出)详情/.test(heading)&&!/清仓记录详情/.test(heading)&&/确认份额|成交份额|确认金额|成交金额|到账金额/.test(heading)){
      if(/撤单|已撤销|失败|待确认|确认中|处理中/.test(heading))return [];
      const first=(...keys)=>keys.map(k=>labelValue(plain,k)).find(Boolean)||'';
      const num=(...keys)=>keys.map(k=>readNumber(plain,k)).find(Boolean)||'';
      const side=/卖出|赎回|取出/.test(heading)?'sell':/买入|申购|定投/.test(heading)?'buy':'';
      if(side){
        const when=timestamp(first('申请时间','交易时间'));
        const confirmed=dateOf(first('确认日期','确认时间','成交时间'));
        const submitted=dateOf(first('申请时间','交易时间'))||when?.[1]||'';
        return [{type:'trade',side,channel:/支付宝|余额宝/.test(heading)?'支付宝':/微信|零钱通|理财通/.test(heading)?'微信':'',
          name:first('基金名称','产品名称','买入基金','卖出基金','赎回基金'),code:first('基金代码','产品代码').match(/^\d{6}$/)?.[0]||code,
          date:confirmed||submitted,confirmedDate:confirmed,submittedDate:submitted,channelTime:!confirmed&&when?when[1]+' '+when[2]:'',
          amount:num('确认金额','成交金额','实际到账','到账金额'),quantity:num('确认份额','成交份额'),price:num('确认净值','单位净值','成交净值'),
          fee:num('手续费','交易费用'),order:first('订单号','交易单号','流水号')}];
      }
    }
    if(/清仓记录详情/.test(heading)&&/金额\/份额/.test(heading)){
      const rows=[];
      for(let i=plain.findIndex(s=>s.includes('金额/份额'))+1;i<plain.length-1;i++){
        const cells=lines[i].split(/\s+/),action=cells[0];
        if(!['买入','卖出','转换'].includes(action))continue;
        const dates=lines[i+1].match(/(?<!\d)20\d{2}-\d{2}-\d{2}/g)||[];
        const direction=action==='转换'?(/转换自/.test(plain[i-1])?'switchIn':/转换至/.test(plain[i-1])?'switchOut':''):action==='买入'?'buy':'sell';
        if(!direction)continue;
        const q=lines[i+1].match(/(?<![\d.-])([\d,]+\.\d+)\s*份/);
        rows.push({type:'trade',channel:'支付宝',code,name:'',side:direction,date:dates.length===2?dates[1]:'',amount:/^[\d,]+\.\d{2}$/.test(cells.at(-1))?cells.at(-1).replace(/,/g,''):'',
          price:cells.length>=3&&/^\d+\.\d+$/.test(cells[1])?cells[1]:'',quantity:q?.[1]?.replace(/,/g,'')||''});
      }
      if(rows.length)return rows;
    }
    if(/清仓分析/.test(heading)&&/清仓明细/.test(heading)){
      const rows=[];
      for(let i=1;i<lines.length;i++){
        const dates=plain[i-1].match(/20\d\d-\d\d-\d\d/g);
        const m=lines[i].match(/^(.+?)\s+([+−-]?[\d,]+\.\d{2})\s+([+−-]?[\d.]+)%\s+([+−-]?[\d.]+)%/);
        if(dates?.length!==2||!m)continue;
        rows.push({type:'cycle',receipt:'closedList',channel:'支付宝',name:fundName(m[1].replace(/\s/g,'')),startDate:dates[0],date:dates[1],
          reportedPnl:m[2].replace(/[,]/g,'').replace('−','-'),returnPct:m[3].replace('−','-'),postPct:m[4].replace('−','-')});
      }
      return rows;
    }
    if(/交易记录|交易明细/.test(heading)&&!/清仓记录详情/.test(heading)){
      const starts=plain.flatMap((s,i)=>/^(转换|买入|卖出|取出|定投|分红)(?!成功|到账|计划|方式|失败|到)/.test(s)&&s.length>2?[i]:[]);
      const rows=[];
      for(const [j,i] of starts.entries()){
        const block=plain.slice(i,starts[j+1]),first=block[0],kind=first.match(/^(转换|买入|卖出|取出|定投|分红)/)[0];
        if(/失败|已撤单|已撤销|待确认|处理中/.test(block.join('')))continue;
        if(isWx&&!/成功|分红到账/.test(block.join('')))continue;
        if(!isWx&&!first.includes('基金'))continue;
        const when=timestamp(block.join('\n')),amount=priceText(first);
        if(kind==='转换'){
          const title=fundName(plain.find(s=>s.endsWith('详情')&&s.length>3)||'');
          const parts=first.split(/(?:->|→|至)/);
          if(!when||parts.length!==2)continue;
          const from=fundName(parts[0].replace(/^.*?基金[|丨]/,''));
          const into=fundName(parts[1].replace(/[\d,.]+份.*$/,'')||block[1]||'');
          if(!from||!into||![from,into].includes(title))continue;
          rows.push({type:'trade',side:title===into?'switchIn':'switchOut',receipt:'conversionList',channel:'支付宝',name:title,code,
            counterparty:title===into?from:into,displayedShares:first.match(/([\d,]+\.\d+)份/)?.[1]?.replace(/,/g,'')||'',
            date:when[1],channelTime:when[1]+' '+when[2]});
          continue;
        }
        const raw=first.slice(kind.length).replace(/^.*?基金[|丨]/,'').replace(/[+−-]?[\d,.]+元.*$/,'');
        let name=fundName(raw);
        if(!isWx)name=fundName(plain.find(s=>s.endsWith('详情')&&s.length>3)||name);
        rows.push({type:'trade',side:['取出','卖出'].includes(kind)?'sell':kind==='分红'?'dividend':'buy',channel:isWx?'微信':'支付宝',name,code,
          date:when?.[1]||'',channelTime:when?when[1]+' '+when[2]:'',amount,method:kind,dividendMode:kind==='分红'&&/再投/.test(block.join(''))?'reinvest':''});
      }
      if(rows.length||isWx&&starts.length)return rows;
    }
    if(/我的持有/.test(heading)&&/昨日收益|持有收益/.test(heading)){
      const rows=[];
      for(const line of lines){
        const m=line.match(/^(.+?)\s+([\d,]+\.\d{2})\s+([+−-][\d,]+\.\d{2})\s*$/);
        if(m&&/[\u4e00-\u9fff]/.test(m[1]))rows.push({type:'holding',channel:'支付宝',name:fundName(m[1].replace(/\s/g,'')),value:m[2].replace(/,/g,''),reportedPnl:m[3].replace('−','-'),date:''});
      }
      if(rows.length)return rows;
    }
    if(/持有资产|腾讯腾安/.test(heading)&&/持仓成本/.test(heading)){
      const a=plain.findIndex(s=>s.includes('持有资产')),k=plain.findIndex(s=>s.includes('持仓成本')&&s.includes('持仓收益'));
      const numbers=k>=0?lines[k+1]?.match(/[+−-]?[\d,]+\.\d{2}(?!\d)/g):null;
      return [{type:'holding',channel:'微信',code,name:plain.find(s=>s.endsWith('A详情')||s.endsWith('C详情'))?.replace(/详情$/,'')||'',
        value:/^[\d,]+\.\d{2}$/.test(plain[a+1])?plain[a+1].replace(/,/g,''):'',cost:numbers?.[0]?.replace(/,/g,'')||'',reportedPnl:numbers?.[1]?.replace('−','-')||'',date:''}];
    }
    if(/资产明细/.test(heading)&&/持有金额/.test(heading)){
      const rows=[];
      for(let i=1;i<plain.length-1;i++){
        if(!/^持有金额.*持仓收益/.test(plain[i]))continue;
        const numbers=lines[i+1].match(/[+−-]?[\d,]+\.\d{2}(?!\d)/g)||[];
        rows.push({type:'holding',channel:'微信',code:'',name:fundName(plain[i-1]),value:numbers[0]?.replace(/,/g,'')||'',
          reportedPnl:numbers.length===3?numbers[1].replace('−','-').replace(/,/g,''):'',date:''});
      }
      if(rows.length)return rows;
    }
    if(/资产详情/.test(heading)&&/持有收益/.test(heading)){
      const risk=plain.findIndex(s=>/\d{6}.*风险/.test(s)),amount=plain.findIndex(s=>/^金额\(元\)/.test(s));
      const k=plain.findIndex(s=>s.includes('昨日收益')&&s.includes('持有收益'));
      const returns=k<0?[]:lines[k+1]?.match(/[+−-][\d,]+\.\d{2}(?![\d%])/g)||[];
      return [{type:'holding',channel:'支付宝',code:(risk>=0?plain[risk].match(/\d{6}/)?.[0]:null)||code,name:risk>0?fundName(plain[risk-1]):'',
        value:amount>=0&&/^[\d,]+\.\d{2}$/.test(plain[amount+1])?plain[amount+1].replace(/,/g,''):'',reportedPnl:returns.length===2?returns[1].replace('−','-'):'',date:''}];
    }
    return null;
  }
  function parse(text,filename=''){
    const lines=text.normalize('NFKC').split(/\n/).map(s=>s.replace(/\s+(?=[\u3400-\u9fff])/g,'').trim()).filter(Boolean);
    const platform=platformRows(lines,filename);if(platform)return platform;
    const heading=lines.join(' '),channel=/支付宝/.test(heading)?'支付宝':/微信|理财通/.test(heading)?'微信':'';
    if(/清仓记录详情/.test(heading)){
      const dates=heading.match(/(20\d\d-\d\d-\d\d)(?:\s*[.…·~至—-]+\s*|\s+)(20\d\d-\d\d-\d\d)/);
      if(dates){
        const totals=heading.match(/清仓收益\s*\/\s*率\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*%/);
        const subscribed=heading.match(/申购金额\s*([\d.]+)\s*元/)?.[1];
        const rate=totals?.[2];
        const plausible=rate!=null&&(!Number(subscribed)||Math.abs(Number(totals[1])/Number(subscribed)*100-Number(rate))<0.05);
        const name=lines.find(line=>!line.includes('记录详情')&&line.endsWith('详情'))?.replace(/\s*详情$/,'').replace(/\s+([A-Z])$/,'$1').trim()||'';
        return [{type:'cycle',channel:channel||'支付宝',code:filename.match(/^(\d{6})[-_]\d+\./)?.[1]||'',name,startDate:dates[1],date:dates[2],reportedPnl:totals?String(Number(totals[1])):'',returnPct:plausible?String(Number(rate)):''}];
      }
    }
    const marker=lines.flatMap((line,i)=>codeOf(line)?[i]:[]);
    const segments=marker.length>1?marker.map((v,i)=>lines.slice(i===0?0:v,marker[i+1]).join('\n')):[lines.join('\n')];
    return segments.map(s=>{
      const digits='([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]+)?)';
      const number=label=>{const m=s.match(new RegExp('(?:'+label+')\\s*(?:[（(](?:元|份)[)）])?\\s*[:：]?\\s*[¥￥]?\\s*'+digits+'(?![\\d.,]|\\s*[%万亿])'));return m?.[1]?.replace(/,/g,'')??'';};
      const closed=/已清仓|历史清仓/.test(s),holding=/持有金额|持仓市值|持有份额|持仓份额/.test(s);
      const confirmed=/已成交|确认成功|交易成功|买入成功|卖出成功|赎回成功|成交金额|确认份额|分红到账|红利再投成功/.test(s)&&!/待确认|确认中|已撤销|已撤单|失败/.test(s);
      const side=/分红到账|现金分红|红利再投/.test(s)?'dividend':/卖出|赎回|取出/.test(s)?'sell':/买入|申购|定投/.test(s)?'buy':'';
      const type=confirmed&&side&&!holding?'trade':(closed||holding)&&!confirmed?'holding':'';
      return {type,channel,side,dividendMode:/红利再投/.test(s)?'reinvest':side==='dividend'?'cash':'',cost:number('持仓成本|持有成本'),date:dateOf(s),code:s.split('\n').map(codeOf).find(Boolean)||'',
        name:s.match(/(?:产品名称|基金名称)\s*[:：]?\s*([^\n]+)/)?.[1]||'',
        quantity:number('持有份额|持仓份额|成交份额|确认份额|再投份额')||(closed&&type==='holding'?'0':''),
        amount:number('成交金额|确认金额|实付金额|实际到账|分红金额'),value:number('持有金额|持仓市值'),
        reportedPnl:s.match(/(?:持有盈亏|持仓盈亏|持仓收益|持有收益)\s*(?:[（(]元[）)])?\s*[:：]?\s*([+-]?[\d,]+(?:\.\d+)?)(?![\d.,]|\s*[%万亿])/)?.[1]?.replace(/,/g,'')||'',price:number('成交净值|确认净值|单位净值'),order:s.match(/(?:订单号|交易单号|流水号)\s*[:：]?\s*([A-Za-z0-9-]+)/)?.[1]||''};
    });
  }
  const normalName=v=>String(v||'').normalize('NFKC').replace(/\s/g,'').toUpperCase();
  function sameFund(a,b){
    if(a.code&&b.code&&/^\d{6}$/.test(a.code)&&/^\d{6}$/.test(b.code))return a.code===b.code;
    return !!a.name&&normalName(a.name)===normalName(b.name||b.code?.replace(/^名称\//,''));
  }
  function matches(d,records){
    const compatible=records.filter(r=>r.type===d.type&&(!d.channel||d.channel===r.channel)&&
      (d.type!=='trade'||r.side===d.side&&!(d.order&&r.order&&d.order!==r.order)));
    if(d.order&&d.channel){
      const items=compatible.filter(r=>r.order===d.order&&(!d.code&&!d.name||sameFund(d,r)));
      if(items.length)return {items,exact:items.length===1};
    }
    const group=compatible.filter(r=>sameFund(d,r));
    const eq=(r,k)=>d[k]!=null&&d[k]!==''&&r[k]!=null&&Number(d[k])===r[k];
    const exact=group.filter(r=>{
      if(!d.channel||!d.date||r.date!==d.date)return false;
      if(d.type==='cycle')return r.startDate===d.startDate;
      if(d.type==='holding')return true;
      if(d.type!=='trade')return false;
      if(r.channelTime&&d.channelTime)return r.channelTime===d.channelTime;
      return eq(r,'amount')||eq(r,'quantity');
    });
    if(exact.length)return {items:exact,exact:exact.length===1};
    if(d.type==='cycle'&&d.channel&&d.date){
      const plausible=compatible.filter(r=>r.date===d.date&&eq(r,'reportedPnl')&&(!d.code||sameFund(r,d)));
      if(plausible.length)return {items:plausible,exact:false};
    }
    if(!group.length&&d.type==='trade'&&!d.code){
      const evidence=compatible.filter(r=>d.date&&r.date===d.date&&
        (d.channelTime&&d.channelTime===r.channelTime||eq(r,'amount')&&eq(r,'quantity')));
      if(evidence.length)return {items:evidence,exact:false};
    }
    return {items:group.filter(r=>{
      if(d.type==='trade')return (d.date===r.date||d.date===r.submittedDate||d.submittedDate===r.date||!d.date&&d.timeHint&&r.channelTime?.slice(4)===d.timeHint.slice(4))&&
        !(d.channelTime&&r.channelTime&&d.channelTime!==r.channelTime);
      if(d.type==='holding')return !d.date&&eq(r,'value');
      return d.type==='cycle'&&(r.startDate===d.startDate||r.date===d.date);
    }),exact:false};
  }
  if(typeof module!=='undefined')module.exports={parse,matches};
  if(typeof window==='undefined')return;
  const {esc,preview,status}=window.XingxunWorkspace, $=id=>document.getElementById(id);
  const base=new URL(document.querySelector('[data-ocr-base]')?.dataset.ocrBase||'./ocr/',document.baseURI);
  const resources={
    worker:{file:"worker.min.js",label:"Worker 脚本",size:111162,hash:"38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842"},
    core:{file:"tesseract-core-lstm.js",label:"WASM 加载器",size:124747,hash:"48a3ee8e00924cb8c7f0cc0d099b1318fea120af56b3ee8fb3a70dd2311806c2"},
    wasm:{file:"tesseract-core-lstm.wasm",label:"WASM 引擎",size:2871085,hash:"220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b"},
    chi_sim:{file:'chi_sim.traineddata.gz',label:'中文模型',size:1718768,hash:'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c'},
    eng:{file:'eng.traineddata.gz',label:'数字校验模型',size:1961173,hash:'5bb8fe0a952a20e45644291951782a2c3712eab4f64c33f20ec18bb6d787e470'}
  };
  let active,urls=[];
  function close(){
    active?.abort();active=null;urls.forEach(URL.revokeObjectURL);urls=[];
    $('ledgerScan').replaceChildren();$('ledgerScan').hidden=true;
  }
  // The same deadline covers a silent worker, a stalled download and a blocked cache read.
  function bounded(signal,label,operation,ms=90000){
    return new Promise((resolve,reject)=>{
      const cancel=()=>finish(reject,new DOMException('已取消','AbortError'));
      const timer=setTimeout(()=>finish(reject,Error(label+'超时（'+ms/1000+' 秒）。请保持页面在前台后重试。')),ms);
      function finish(done,value){clearTimeout(timer);signal.removeEventListener('abort',cancel);done(value);}
      if(signal.aborted){cancel();return;}
      signal.addEventListener('abort',cancel,{once:true});
      Promise.resolve().then(operation).then(v=>finish(resolve,v),e=>finish(reject,e));
    });
  }
  async function readResource(id,signal,show,refresh=false){
    const {label,size,hash,file}=resources[id],url=new URL(file,base).href;
    show('读取'+label);
    // The service worker persists the verified public files. A content-keyed
    // CacheStorage entry also supports a first visit without a controlling SW.
    const key=url+'?sha256='+hash;
    let cache,hit;
    if(window.caches)try{
      cache=await bounded(signal,'打开模型缓存',()=>caches.open('xingxun-ocr-models-v1'),3000);
      if(!refresh)hit=await bounded(signal,'读取模型缓存',async()=>{
        const pinned=await cache.match(key);
        if(pinned)return pinned;
        // An offline WebKit page can still read its release cache directly.
        for(const name of (await caches.keys()).filter(k=>k.startsWith('magiccycle-pwa-')).reverse()){
          const entry=await (await caches.open(name)).match(url);
          if(entry)return entry;
        }
      },3000);
    }catch{}
    let response;
    try{response=hit||await fetch(refresh?key:url,{signal,credentials:'same-origin',cache:refresh?'reload':'default'});}
    catch(e){throw Error(file+' 读取失败：'+(e.message||e));}
    if(!response.ok)throw Error(label+' HTTP '+response.status+' · '+file);
    const bytes=new Uint8Array(size);let received=0;
    function append(chunk){
      if(received+chunk.length>size)throw Error(label+'大小异常，请刷新版本后重试');
      bytes.set(chunk,received);received+=chunk.length;
      show((hit?'读取缓存 · ':'读取')+label+' '+(received/1048576).toFixed(2)+' / '+(size/1048576).toFixed(2)+' MB',received/size);
    }
    if(response.body?.getReader){
      const reader=response.body.getReader();
      try{for(;;){const {done,value}=await reader.read();if(done)break;append(value);}}
      finally{reader.releaseLock();}
    }else append(new Uint8Array(await response.arrayBuffer()));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    if(received!==size||Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==hash){
      if(hit&&!refresh&&!signal.aborted)return readResource(id,signal,show,true);
      throw Error(label+'文件不完整或版本不匹配，请联网重试');
    }
    if(cache&&!hit)try{await bounded(signal,'保存模型缓存',()=>cache.put(key,new Response(bytes.slice())),3000);}catch{}
    return bytes;
  }
  // Pinned Tesseract 6 worker messages. Owning the native Worker lets Safari
  // cancel a job even before the engine or its language model has initialized.
  async function openEngine(lang,signal,show){
    if(typeof Worker!=='function'||typeof WebAssembly!=='object')throw Error('当前浏览器缺少 Worker 或 WebAssembly 支持，请用新版 Safari 打开');
    const name=resources[lang].label;
    const read=id=>bounded(signal,'读取'+resources[id].label,()=>readResource(id,signal,show),120000);
    const script=await read('worker'),loader=await read('core'),wasm=await read('wasm');
    // WebKit may bypass the page's offline cache for Worker scripts and
    // importScripts. This worker executes only hash-verified, same-origin bytes.
    const bindWasm=`
      const bundledCore=self.TesseractCore;
      self.addEventListener('message',event=>{
        let bytes=event.data.payload.options.wasmBinary;
        self.TesseractCore=options=>{
          const instance=bundledCore({...options,wasmBinary:bytes});
          bytes=null;
          return instance;
        };
      },{once:true});
    `;
    const workerUrl=URL.createObjectURL(new Blob([loader,'\n;',bindWasm,'\n;',script],{type:'application/javascript'}));
    let worker;
    try{worker=new Worker(workerUrl);}catch(e){URL.revokeObjectURL(workerUrl);throw Error('Worker 无法启动：'+e.message);}
    let sequence=0,pending,failure;
    const stop=()=>{worker.terminate();URL.revokeObjectURL(workerUrl);signal.removeEventListener('abort',stop);};
    signal.addEventListener('abort',stop,{once:true});
    worker.onerror=e=>{e.preventDefault();failure=Error('Worker / WASM：'+(e.message||'脚本未载入或引擎已中止'));pending?.reject(failure);};
    worker.onmessageerror=()=>{failure=Error('Worker 返回的数据无法读取');pending?.reject(failure);};
    worker.onmessage=({data:m})=>{
      if(!pending||m.jobId!==pending.id||signal.aborted)return;
      if(m.status==='resolve')pending.resolve(m.data);
      else if(m.status==='reject')pending.reject(Error(pending.label+'失败：'+String(m.data)));
      else if(m.status==='progress'&&Number.isFinite(m.data?.progress)){
        const n=Math.max(0,Math.min(1,m.data.progress));
        const stage={'loading tesseract core':'载入 WASM 加载器','initializing tesseract':'编译并启动 WASM'}[m.data.status]||pending.label;
        show(stage+' '+Math.round(n*100)+'%',n);
      }
    };
    async function call(action,payload,label,transfer=[]){
      show(label);if(failure)throw failure;
      try{return await bounded(signal,label,()=>new Promise((resolve,reject)=>{
        const id=String(++sequence);pending={id,label,resolve,reject};
        worker.postMessage({workerId:'local-ocr',jobId:id,action,payload},transfer);
      }));}finally{pending=null;}
    }
    try{
      await call('load',{options:{lstmOnly:true,corePath:new URL('tesseract-core-lstm.js',base).href,wasmBinary:wasm}},'启动 Worker 和 WASM',[wasm.buffer]);
      const bytes=await read(lang);
      await call('loadLanguage',{langs:[{code:lang,data:bytes}],options:{cacheMethod:'none',lstmOnly:true,langPath:base.href}},'解压'+name,[bytes.buffer]);
      await call('initialize',{langs:lang,oem:1,config:{}},'初始化'+name+'识别');
      const params=lang==='chi_sim'?{tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'}:{tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789.,+-:()/'};
      await call('setParameters',{params},'配置'+name+'识别');
      return {stop,async recognize(canvas,label,blocks=false){
        const image=await bounded(signal,'读取截图像素',async()=>{
          const blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('截图像素无法读取')),'image/png'));
          return new Uint8Array(await blob.arrayBuffer());
        });
        return call('recognize',{image,options:{},output:{text:true,blocks}},label,[image.buffer]);
      }};
    }catch(e){stop();throw e;}
  }
  window.addEventListener('ledger-committed',close);
  const labels={displayedShares:'列表所示份额',counterparty:'转换对方基金',confirmedDate:'确认日期',submittedDate:'申请日期',date:'记录日期',name:'基金名称',code:'基金代码',channel:'平台',amount:'金额（元）',quantity:'份额',price:'单位净值',value:'持仓市值（元）',reportedPnl:'渠道盈亏（元）',cost:'持仓成本（元）',startDate:'持有起日',returnPct:'清仓收益率（%）',postPct:'清仓后涨跌幅（%）',method:'交易方式',channelTime:'平台时间',pricingDate:'净值日期',fee:'手续费（元）',refund:'退回金额（元）',order:'订单号',flowFrom:'资金流区间起日',flow:'期末净入金（元）'};
  const kinds={holding:'持仓快照',closed:'已清仓快照',cycle:'已清仓周期',buy:'买入',sell:'卖出',switchIn:'转换入',switchOut:'转换出',dividend:'现金分红',reinvest:'红利再投',equity:'账户估值'};
  function addRow(section,d,records){
    const row=document.createElement('fieldset');row.className='ocr-record';
    row.innerHTML='<legend></legend><label>记录类型<select name="type"><option value="">请选择</option>'+Object.entries(kinds).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label><div data-match></div><div class="ledger-fields" data-facts></div><details data-more><summary>更多凭证字段</summary><div class="ledger-fields"></div></details><label data-opening><input type="checkbox" name="opening"> 确认为从零持仓开始买入</label><label data-exit><input type="checkbox" name="fullExit"> 确认本笔为全部赎回</label><button class="link-button" type="button" data-remove>移除此条</button>';
    const kind=row.querySelector('[name=type]');
    const matchBox=row.querySelector('[data-match]'),more=row.querySelector('[data-more]'),facts=row.querySelector('[data-facts]');
    const initial=d.type==='trade'?(d.dividendMode==='reinvest'?'reinvest':d.side):d.type==='holding'&&String(d.quantity)==='0'?'closed':d.type||'';
    kind.value=initial;
    const conversion=d.receipt==='conversion';row.dataset.receipt=d.receipt||'';
    if(conversion){kind.disabled=true;row.querySelector('[data-remove]').hidden=true;}
    let selected=null;
    if(d.receipt==='conversionList'){
      const note=document.createElement('small');note.textContent='列表所示份额单独保留，两端确认份额可由转换详情补全。';row.querySelector('legend').after(note);
    }
    const controls={};
    for(const [k,title] of Object.entries(labels)){
      const label=document.createElement('label'),input=document.createElement('input');
      input.name=k;
      if(['date','pricingDate','startDate','confirmedDate','submittedDate','flowFrom'].includes(k))input.type='date';
      else if(['amount','quantity','displayedShares','price','fee','refund','value','cost','reportedPnl','returnPct','postPct','flow'].includes(k)){input.type='number';input.step='any';}
      label.append(title,input);controls[k]=label;
    }
    function display(values){
      const v=kind.value,trade=['buy','sell','switchIn','switchOut','dividend','reinvest'].includes(v);
      const common=['channel','name','code','date'];
      const fields=trade?[...common,...(v==='switchIn'||v==='switchOut'?['counterparty','displayedShares']:[]),'amount','quantity','price','confirmedDate','submittedDate','channelTime','pricingDate','fee','order','method',...(v==='switchOut'?['refund']:[])]:v==='cycle'?[...common,'startDate','reportedPnl','returnPct','postPct']:v==='equity'?['date','value','flowFrom','flow']:[...common,'value','reportedPnl','cost','quantity','price'];
      const required=new Set(v==='equity'?['date','value']:['date','channel',...(!values.name&&!values.code?['name']:[]),...(v==='cycle'?['startDate']:[]),...(!values.amount&&!values.quantity&&!values.displayedShares&&trade?['amount']:[])]);
      for(const [k,label] of Object.entries(controls)){
        const input=label.lastChild,val=values[k]??'';
        input.value=typeof val==='string'&&val.startsWith('+')?val.slice(1):val;
        if(!fields.includes(k)){label.remove();continue;}
        const missing=(required.has(k)||conversion&&['quantity','price','amount','order','pricingDate'].includes(k))&&input.value==='';
        label.classList.toggle('ocr-needed',missing);
        const secondary=['method','submittedDate','channelTime','order','counterparty','displayedShares'].includes(k);
        (missing||input.value!==''&&!secondary||required.has(k)?facts:more.querySelector('div')).append(label);
      }
      row.querySelector('legend').textContent=[kinds[v]||'核对记录',values.name||values.code].filter(Boolean).join(' · ');
      more.hidden=!more.querySelector('input');
      row.querySelector('[data-opening]').hidden=v!=='buy';row.querySelector('[data-exit]').hidden=v!=='sell';
    }
    const candidates=matches(d,records);
    function choose(r){
      selected=r||null;row.dataset.match=r?.id||'';
      const values={...d};
      if(r){
        for(const k of Object.keys(labels))if((values[k]==null||values[k]==='')&&r[k]!=null)values[k]=r[k];
        if(r.reportedReturn!=null&&!values.returnPct)values.returnPct=+(r.reportedReturn*100).toFixed(6);
        if(r.postExitReturn!=null&&!values.postPct)values.postPct=+(r.postExitReturn*100).toFixed(6);
      }
      display(values);
      let notice=row.querySelector('[data-existing]');
      if(notice)notice.remove();
      const different=r&&Object.keys(labels).filter(k=>!['method','code'].includes(k)&&d[k]!=null&&d[k]!==''&&r[k]!=null&&String(d[k])!==String(r[k])&&!(typeof r[k]==='number'&&Number(d[k])===r[k]));
      if(different?.length){
        notice=document.createElement('small');notice.dataset.existing='';
        notice.textContent='保留账本已有值 · '+different.map(k=>labels[k]+' '+r[k]+'（截图 '+d[k]+'）').join('、');matchBox.after(notice);
      }
    }
    function option(label,value){return new Option(label,value);}
    if(candidates.exact){
      choose(candidates.items[0]);matchBox.textContent='已匹配账本 · 确认后补全空缺字段';
    }else if(candidates.items.length){
      const picker=document.createElement('select');picker.setAttribute('aria-label','选择匹配的账本记录');
      picker.append(option('请选择已有记录或新增',''),...candidates.items.map(r=>option([r.channel,r.name||r.code,r.channelTime||r.date,r.amount??r.value??r.startDate,r.order].filter(Boolean).join(' · '),r.id)),option('作为新记录','+'));
      picker.onchange=()=>{row.dataset.unresolved=picker.value?'':'1';choose(candidates.items.find(r=>r.id===picker.value));};
      matchBox.append('可能对应多次记录，请核对',picker);row.dataset.unresolved='1';choose(null);
    }else{
      choose(null);
      // A truncated name can narrow the search but can never select a fund.
      const stem=normalName(d.name).replace(/[…。.…]+$/,'');
      if(!d.code&&stem.length>=2){
        const funds=new Map();
        for(const r of records){
          if(!r.code||!r.name||!r.channel||d.channel&&d.channel!==r.channel||!normalName(r.name).includes(stem))continue;
          funds.set(JSON.stringify([r.channel,r.code]),r);
        }
        if(funds.size){
          const picker=document.createElement('select');picker.setAttribute('aria-label','基金候选');
          picker.append(option('请选择基金或保留原名称',''),...[...funds].map(([key,r])=>option([r.channel,r.name,r.code].join(' · '),key)),option('保留原名称','+'));
          row.dataset.unresolved='1';
          picker.onchange=()=>{
            row.dataset.unresolved=picker.value?'':'1';
            const fund=funds.get(picker.value);
            if(fund){row.remove();addRow(section,{...d,channel:fund.channel,name:fund.name,code:fund.code},records);}
          };matchBox.append(picker);
        }
      }
    }
    if(d.type==='trade'&&!selected?.cycleId){
      const cycles=records.filter(c=>c.type==='cycle'&&c.channel===d.channel&&sameFund(d,c)&&d.date>=c.startDate&&d.date<=c.date);
      if(cycles.length===1){
        const note=document.createElement('small');note.textContent='持有周期 '+cycles[0].startDate+' 至 '+cycles[0].date;row.querySelector('legend').after(note);
      }else if(cycles.length>1){
        const picker=document.createElement('select');picker.name='cycleId';picker.setAttribute('aria-label','匹配持有周期');
        picker.append(option('请选择持有周期',''),...cycles.map(c=>option(c.startDate+' 至 '+c.date,c.id)),option('暂不关联','+'));matchBox.after(picker);
      }
    }
    kind.onchange=()=>{const current=Object.fromEntries(Object.keys(labels).map(k=>[k,controls[k].lastChild.value]));row.dataset.match='';row.dataset.unresolved='';matchBox.replaceChildren();display(current);};
    row.oninput=e=>{
      if(!e.target.name||e.target===kind)return;
      if(selected&&['code','name','channel','date','channelTime','order'].includes(e.target.name)&&selected[e.target.name]&&e.target.value!==String(selected[e.target.name])){
        row.dataset.match='';selected=null;matchBox.textContent='标识已修改，预览时重新核对';
      }
      e.target.parentElement.classList.remove('ocr-needed');
    };
    row.querySelector('[data-remove]').onclick=()=>row.remove();
    section.append(row);
  }
  async function readableImage(file){
    let bitmap,sourceUrl;
    if(typeof createImageBitmap==='function')try{bitmap=await createImageBitmap(file);}catch{}
    if(!bitmap){
      bitmap=new Image();sourceUrl=URL.createObjectURL(file);bitmap.src=sourceUrl;
      try{await bitmap.decode();}catch{throw Error('图片解码失败，请选择可打开的 PNG 或 JPEG 截图');}finally{URL.revokeObjectURL(sourceUrl);}
    }
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1800/bitmap.width,8192/bitmap.height,Math.sqrt(4000000/(bitmap.width*bitmap.height)));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx){bitmap.close?.();throw Error('截图处理内存不足，请单张重试');}
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;
    for(let y=0;y<canvas.height;y++){
      const line=y*canvas.width*4;
      let blue=0,samples=0;
      for(let x=0;x<canvas.width;x+=12){
        const i=line+x*4;samples++;
        if(data[i+2]>data[i]+65&&data[i+2]>data[i+1]+35)blue++;
      }
      const inverse=blue>samples*.55;
      for(let i=line;i<line+canvas.width*4;i+=4){
        const ink=Math.min(data[i],data[i+1],data[i+2]);
        const gray=Math.max(0,Math.min(255,inverse?(235-data[i])*2:(ink-150)*3));
        data[i]=data[i+1]=data[i+2]=gray;
      }
    }
    ctx.putImageData(pixels,0,0);return canvas;
  }
  function exactNameCode(name){
    const normal=s=>String(s||'').normalize('NFKC').replace(/\s/g,'');
    const matches=new Set();
    for(const [c,n] of Object.entries(window.WORKSPACE_DATA?.fund_names||{}))if(normal(n)===normal(name))matches.add(c);
    for(const r of window.XingxunWorkspace.load().records)if(/^\d{6}$/.test(r.code)&&normal(r.name)===normal(name))matches.add(r.code);
    return matches.size===1?[...matches][0]:'';
  }
  async function checkNumbers(rows,lines,canvas,getCanvas,recognize){
    const text=l=>l.text.replace(/\s/g,'');
    async function cell(x1,x2,y1,y2,raw=false){
      const sx=Math.max(0,Math.floor(canvas.width*x1)),sy=Math.max(0,Math.floor(y1));
      const width=Math.min(Math.ceil(canvas.width*x2)-sx,canvas.width-sx),height=Math.min(Math.ceil(y2)-sy,canvas.height-sy);
      if(height<3||width<3)return '';
      const crop=document.createElement('canvas');crop.width=width+24;crop.height=height+24;
      try{
        const ctx=crop.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,crop.width,crop.height);
        ctx.drawImage(await getCanvas(),sx,sy,width,height,12,12,width,height);
        const result=await recognize(crop);
        if(raw)return result.text.trim().replace(/\s+/g,'');
        const m=result.text.trim().match(/^(?:[^\d.,+−-]*)?([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?:[^\d.,]*)$/);
        return m?m[1].replace(/,/g,'').replace('−','-'):'';
      }finally{crop.width=crop.height=1;}
    }
    if(rows[0]?.receipt==='closedList'){
      const ranges=lines.filter(l=>(text(l).match(/20\d\d-\d\d-\d\d/g)||[]).length===2);
      for(const r of rows){
        const line=ranges.find(l=>text(l).includes(r.startDate)&&text(l).includes(r.date));
        if(!line)continue;
        const raw=await cell(0,Math.min(1,line.bbox.x1/canvas.width+.02),line.bbox.y0-3,line.bbox.y1+3,true);
        const dates=raw.match(/20\d\d-\d\d-\d\d/g);
        if(dates?.length===2){
          if(r.startDate!==dates[0])r.startDate='';
          if(r.date!==dates[1])r.date='';
        }
      }
      return;
    }
    if(rows[0]?.receipt==='conversion'){
      const right=l=>cell(.33,1,l.bbox.y0-4,l.bbox.y1+4,true);
      const when=lines.find(l=>text(l).startsWith('申请时间')),orderLine=lines.find(l=>text(l).startsWith('订单号'));
      const order=orderLine?await right(orderLine):'';
      const digits=when?await right(when):'';
      const stamp=digits.match(/^(20\d\d-\d\d-\d\d)(\d\d:\d\d:\d\d)$/);
      for(const r of rows){
        if(order&&r.order&&order!==r.order)r.order='';
        // A date disagreement is only resolved when independent evidence agrees.
        if(stamp&&(!r.channelTime||r.channelTime===stamp[1]+' '+stamp[2]||
            r.order.startsWith(stamp[1].replaceAll('-',''))&&r.channelTime.slice(4)===stamp[1].slice(4)+' '+stamp[2])){
          r.date=r.submittedDate=stamp[1];r.channelTime=stamp[1]+' '+stamp[2];
        }else if((stamp&&r.date!==stamp[1])||/^20\d{6}/.test(r.order)&&!r.order.startsWith(r.date.replaceAll('-',''))){
          r.timeHint=r.channelTime;r.date=r.submittedDate=r.channelTime='';
        }
      }
      const navLines=lines.filter(l=>text(l).startsWith('单位净值'));
      if(navLines.length===2)for(const [i,line] of navLines.entries()){
        const r=rows[i],value=(await right(line)).match(/^(\d+\.\d+)\((\d\d-\d\d)\)$/);
        if(value&&Number(value[1])===Number(r.price))r.navDay=value[2];
      }
      return;
    }
    if(rows[0]?.type==='holding'&&rows[0].channel==='支付宝'&&lines.some(l=>text(l).includes('我的持有'))){
      for(const row of rows){
        const l=lines.find(l=>text(l).startsWith(row.name));
        if(!l)continue;
        const value=await cell(.48,.72,l.bbox.y0-4,l.bbox.y1+4),pnl=await cell(.76,.99,l.bbox.y0-4,l.bbox.y1+4);
        if(value)row.value=Number(value)===Number(row.value)?value:'';
        if(pnl&&Number(pnl)!==Number(row.reportedPnl))row.reportedPnl='';
      }
    }else if(rows[0]?.type==='holding'&&rows[0].channel==='支付宝'){
      const a=lines.find(l=>/^金额[（(]元/.test(text(l))),b=lines.find(l=>/昨日收益.*持有收益/.test(text(l)));
      if(a&&b&&b.bbox.y0>a.bbox.y1){
        const value=await cell(.15,.85,a.bbox.y1+1,b.bbox.y0-3);
        if(value)rows[0].value=value;
      }
    }else if(rows[0]?.type==='holding'&&rows[0].channel==='微信'){
      if(lines.some(l=>text(l).includes('持仓成本'))){
        const a=lines.find(l=>/持有资产/.test(text(l))),b=lines.find(l=>/^昨日/.test(text(l)));
        if(b){
          const top=a?a.bbox.y1+1:b.bbox.y0-3.5*(b.bbox.y1-b.bbox.y0);
          const value=await cell(.2,.8,top,b.bbox.y0-2);
          if(value)rows[0].value=value;
        }
        const r=rows[0];
        if(r.cost&&r.value&&r.reportedPnl&&Math.abs(Number(r.cost)+Number(r.reportedPnl)-Number(r.value))>.011)r.reportedPnl='';
        return;
      }
      const labels=lines.filter(l=>/^持有金额.*持仓收益/.test(text(l)));
      for(const [i,label] of labels.entries()){
        const row=rows[i];if(!row)continue;
        const h=label.bbox.y1-label.bbox.y0,top=label.bbox.y1+1,bottom=top+h*2.3;
        const value=await cell(.04,.35,top,bottom),pnl=await cell(.36,.66,top,bottom);
        if(value)row.value=value;
        if(pnl)row.reportedPnl=row.reportedPnl&&Number(row.reportedPnl)!==Number(pnl)?'':pnl;
      }
    }else if(rows.every(r=>r.type==='trade')&&!lines.some(l=>text(l).includes('金额/份额'))){
      const candidates=lines.filter(l=>/^(买入|卖出|取出|分红|定投)/.test(text(l))&&/元/.test(text(l)));
      // A skipped failed/pending order must never shift amounts onto another row.
      if(candidates.length!==rows.length)return;
      for(const [i,l] of candidates.entries()){
        const symbols=l.words.flatMap(w=>w.symbols||[]),unit=symbols.findLast(s=>s.text==='元');
        const edge=unit?.bbox.x0??l.bbox.x1-(l.bbox.y1-l.bbox.y0)*.92;
        const alternate=await cell(.65,edge/canvas.width,l.bbox.y0-5,l.bbox.y1+5);
        if(alternate){const n=Math.abs(Number(alternate));rows[i].amount=rows[i].amount&&Number(rows[i].amount)!==n?'':n.toFixed(2);}
      }
    }
  }
  async function scan(files){
    close();$('ledgerPreview').hidden=true;
    const box=$('ledgerScan');box.hidden=false;
    const controller=new AbortController(),{signal}=controller;active=controller;
    box.dataset.ocrState='running';
    box.innerHTML='<h3>核对截图</h3><p data-progress role="status"></p><progress data-meter max="1" aria-label="当前步骤进度"></progress><div data-list></div><div class="actions"><button class="btn" data-preview disabled>预览入账</button><button class="btn gray" data-retry hidden>重试</button><button class="btn gray" data-close>取消</button></div>';
    box.scrollIntoView();const list=box.querySelector('[data-list]'),progress=box.querySelector('[data-progress]'),meter=box.querySelector('[data-meter]');
    const previewButton=box.querySelector('[data-preview]');
    let ready=false,engine;
    function show(label,fraction){
      if(signal.aborted)return;
      progress.textContent=label;
      if(Number.isFinite(fraction))meter.value=fraction;else meter.removeAttribute('value');
    }
    box.querySelector('[data-close]').onclick=()=>{close();$('ledgerPreview').hidden=true;};
    box.querySelector('[data-retry]').onclick=()=>scan(files);
    try{
      engine=await openEngine('chi_sim',signal,show);
      const pages=[];
      for(const [i,file] of files.entries()){
        const step='截图 '+(i+1)+' / '+files.length;
        show(step+' · 读取图片');
        const canvas=await bounded(signal,'解码截图',()=>readableImage(file));
        try{
          const data=await engine.recognize(canvas,step+' · 文字识别',true);
          const drafts=parse(data.text,file.name);
          const lines=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)).map(l=>({
            text:l.text,bbox:l.bbox,words:l.words.map(w=>({symbols:(w.symbols||[]).filter(s=>s.text==='元').map(s=>({text:s.text,bbox:s.bbox}))}))
          }));
          pages.push({file,text:data.text,drafts,lines,width:canvas.width,height:canvas.height});
        }finally{canvas.width=canvas.height=1;}
      }
      // Release the Chinese WASM heap before opening the digit engine, and only
      // decode the current image again if this layout has numeric cells to verify.
      engine.stop();engine=null;
      for(const [i,page] of pages.entries()){
        let canvas;
        const getCanvas=async()=>canvas||=await bounded(signal,'解码金额截图',()=>readableImage(page.file));
        try{
          await checkNumbers(page.drafts,page.lines,page,getCanvas,async crop=>{
            if(!engine)engine=await openEngine('eng',signal,show);
            return engine.recognize(crop,'截图 '+(i+1)+' / '+files.length+' · 金额校验');
          });
        }finally{if(canvas)canvas.width=canvas.height=1;}
      }
      if(signal.aborted)return;
      const account=window.XingxunWorkspace.load().records;
      for(const {file,text,drafts} of pages){
        if(drafts[0]?.receipt==='conversion'){
          // A second leg in the ledger can corroborate a misread year only
          // with matching order date, clock and both fund identities.
          for(const d of drafts.filter(x=>!x.date&&x.timeHint&&x.order)){
            const options=account.filter(r=>r.type==='trade'&&r.channel===d.channel&&r.side===d.side&&sameFund(d,r)&&
              normalName(r.counterparty)===normalName(d.counterparty)&&r.channelTime?.slice(4)===d.timeHint.slice(4)&&
              d.order.startsWith(r.date.replaceAll('-','')));
            if(options.length===1)for(const leg of drafts){
              leg.date=leg.submittedDate=options[0].date;leg.channelTime=options[0].channelTime;
            }
          }
          for(const d of drafts){
            if(!d.date||!d.navDay)continue;
            const date=d.date.slice(0,4)+'-'+d.navDay;
            const gap=Date.parse(date)-Date.parse(d.date);
            if(Number.isFinite(gap)&&new Date(date).toISOString().slice(0,10)===date&&gap>=0&&gap<=14*86400000)d.pricingDate=date;
          }
        }
        const entry=document.createElement('section'),url=URL.createObjectURL(file);urls.push(url);
        entry.innerHTML='<h4>'+esc(file.name)+'</h4><details><summary>查看原图与识别文字</summary><img loading="lazy" style="max-width:100%" alt="渠道原图"><pre></pre></details><div data-rows></div><button class="link-button" type="button">添加本图中的记录</button>';
        entry.querySelector('img').src=url;entry.querySelector('pre').textContent=text;list.append(entry);
        const rows=entry.querySelector('[data-rows]');
        const type=drafts[0];
        const title=type?.receipt==='conversion'?'基金转换':type?.type==='cycle'?'清仓分析':type?.type==='holding'?'持仓快照':type?.type==='trade'?(drafts.length>1?'交易明细':'交易记录'):'';
        if(title)entry.querySelector('h4').textContent=title+' · '+file.name;
        entry.dataset.filename=file.name;

        entry.querySelector('button').onclick=()=>addRow(rows,{},account);
        if(!drafts.some(d=>d.type))rows.textContent=/收益分析/.test(text)?'收益汇总未列成交或清仓日期，可展开查看原文。':'未读到可入账记录，可展开原图核对。';
        for(const d of drafts){
          if(!d.type)continue;
          if(!d.code&&d.name)d.code=exactNameCode(d.name);
          if(!d.name&&d.code)d.name=window.WORKSPACE_DATA?.fund_names?.[d.code]||'';
          addRow(rows,d,account);
        }
      }
      show('已完成 '+files.length+' 张截图，请逐条核对后预览。',1);
      ready=true;box.dataset.ocrState='ready';previewButton.disabled=false;
    }catch(e){
      if(signal.aborted)return;
      const phase=progress.textContent;controller.abort();
      box.dataset.ocrState='failed';list.replaceChildren();box.querySelector('[data-retry]').hidden=false;
      progress.textContent='本地识别失败 · '+phase+'。'+(e?.message||String(e))+(navigator.onLine?'':'（当前离线）');
    }finally{engine?.stop();if(active===controller)meter.hidden=true;}
    box.oninput=()=>$('ledgerPreview').hidden=true;
    box.onclick=e=>{if(e.target.closest('[data-rows] button,section>button'))$('ledgerPreview').hidden=true;};
    previewButton.onclick=async()=>{if(!ready||signal.aborted)return;try{
      const records=[],account=window.XingxunWorkspace.load().records;
      const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
      function add(record,existing){
        if(!existing){records.push(record);return;}
        // Retain the original ID, notes and populated fields. Ignore empty OCR
        // output. Any disagreement remains visible in the row before confirmation.
        const extras=Object.fromEntries(Object.entries(record).filter(([k,v])=>!['id','source'].includes(k)&&existing[k]==null&&v!=null));
        const sources=[...new Set([existing.source,record.source].filter(Boolean).flatMap(s=>s.split(/,\s*/)))];
        records.push({...existing,...extras,...(Object.keys(extras).length&&sources.length?{source:sources.join(', ')}:{})});
      }
      for(const row of list.querySelectorAll('fieldset')){
        const get=k=>row.querySelector('[name="'+k+'"]')?.value.trim()||'',kind=get('type');
        if(row.dataset.unresolved)throw Error('请先选择可能对应的账本记录，或确认作为新增');
        const old=account.find(r=>r.id===row.dataset.match);
        if(row.dataset.match&&!old)throw Error('匹配的记录已变更，请重新识别');
        if(row.querySelector('[name=cycleId]')&&!get('cycleId'))throw Error('请选择持有周期或暂不关联');
        if(!get('date'))throw Error('请核对标出的记录日期');
        if(!kind)throw Error('请为每条记录选择类型');
        if(kind==='cycle'){
          const name=get('name'),code=get('code')||(name?'名称/'+name:'');
          const r={type:'cycle',channel:get('channel'),code,startDate:get('startDate'),date:get('date'),source:row.closest('section').dataset.filename};
          if(name)r.name=name;
          r.id='cycle-'+JSON.stringify([r.channel,name||code,r.startDate,r.date]);
          if(get('reportedPnl')!=='')r.reportedPnl=Number(get('reportedPnl'));
          if(get('returnPct')!=='')r.reportedReturn=Number(get('returnPct'))/100;
          if(get('postPct')!=='')r.postExitReturn=Number(get('postPct'))/100;
          add(r,old);continue;
        }
        if(kind==='equity'){
          if(!get('value'))throw Error('请核对全账户期末总值');
          records.push({type:'equity',id:'equity-'+get('date'),date:get('date'),value:Number(get('value')),...(get('flow')!==''?{flow:Number(get('flow')),flowFrom:get('flowFrom')}:{})});continue;
        }
        const holding=['holding','closed'].includes(kind),r={type:holding?'holding':'trade',date:get('date'),channel:get('channel'),code:get('code')||(get('name')?'名称/'+get('name'):'')};
        if(get('name'))r.name=get('name');
        if(!holding){if(get('method'))r.method=get('method');r.side=kind==='reinvest'?'dividend':kind;if(r.side==='dividend')r.dividendMode=kind==='reinvest'?'reinvest':'cash';if(kind==='sell'&&row.querySelector('[name=fullExit]').checked)r.fullExit=true;if(get('channelTime'))r.channelTime=get('channelTime');if(get('order'))r.order=get('order');if(kind==='buy'&&row.querySelector('[name=opening]').checked)r.opening=true;}
        for(const k of holding?['quantity','value','price','reportedPnl','cost']:['quantity','amount','price','refund','fee'])if(get(k)!=='')r[k]=Number(get(k));
        if(kind==='closed'){r.quantity=0;if(r.value>0)throw Error('已清仓市值应为零或留空');}
        if(!r.channel)throw Error('请确认平台');
        if(!r.code)throw Error('请确认基金名称或代码');
        if(!holding&&get('confirmedDate'))r.confirmedDate=get('confirmedDate');
        if(!holding&&get('submittedDate'))r.submittedDate=get('submittedDate');
        if(!holding&&get('counterparty'))r.counterparty=get('counterparty');
        if(!holding&&get('displayedShares'))r.displayedShares=Number(get('displayedShares'));
        if(!holding&&get('pricingDate'))r.pricingDate=get('pricingDate');
        if(row.dataset.receipt==='conversion'){
          const group=row.closest('[data-rows]');
          const legs=[...group.querySelectorAll('fieldset[data-receipt=conversion]')];
          const sibling=legs.find(f=>f!==row),other=k=>sibling?.querySelector('[name="'+k+'"]')?.value.trim()||'';
          if(!sibling||r.channel!==other('channel')||get('order')!==other('order'))throw Error('请核对转换两端的平台和订单号');
          if(!r.amount&&!r.quantity)throw Error('请核对转换确认份额或金额');
          r.counterparty=other('name')||other('code');
          if(!r.counterparty)throw Error('请核对转换对方基金');
          const pair=legs.map(f=>['type','name','date','quantity','amount'].map(k=>f.querySelector('[name="'+k+'"]')?.value||''));
          const prior=new Set(legs.map(f=>account.find(x=>x.id===f.dataset.match)?.conversionId).filter(Boolean));
          if(prior.size>1)throw Error('两端指向不同的已有转换，请重新核对');
          r.conversionId=[...prior][0]||'conversion-'+await digest(JSON.stringify([r.channel,r.order||pair]));
          if(r.channelTime)r.submittedDate=r.channelTime.slice(0,10);
        }
        if(!holding&&!old?.cycleId){
          const cycles=account.filter(c=>c.type==='cycle'&&c.channel===r.channel&&sameFund(c,r)&&r.date>=c.startDate&&r.date<=c.date);
          const c=cycles.length===1?cycles[0]:cycles.find(c=>c.id===get('cycleId'));
          if(c){r.cycleId=c.id;if(!/^\d{6}$/.test(r.code))r.code=c.code;}
        }
        const identity=holding?[r.type,r.channel,r.code,r.date]:r.order?['order',r.channel,r.order,...(['switchIn','switchOut'].includes(r.side)?[r.side]:[])]:[r.type,r.channel,r.code,r.channelTime||r.date,r.side,r.quantity,r.amount];
        r.id='ocr-'+await digest(JSON.stringify(identity));
        r.source=row.closest('section').dataset.filename;
        add(r,old);
      }
      if(!records.length)throw Error('请至少保留一条记录');
      if(!signal.aborted)preview({...PersonalLedger.empty(),records});
    }catch(e){progress.textContent=e.message;status(e.message);}};
  }
  $('ledgerShots').onchange=e=>{const input=e.target,files=[...input.files];input.value='';if(files.length)scan(files).catch(e=>status(e.message));};
})();
