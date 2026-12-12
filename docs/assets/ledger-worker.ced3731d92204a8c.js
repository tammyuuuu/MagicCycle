/* Personal ledger v1. Records are independent of the research portfolios. */
(() => {
  const schema = 'xingxun-personal-v1';
  const empty = () => ({schema, records: []});
  const shapes = {
    nav: ['code','price','action'],
    channelPnl: ['valuationDate','valuationSource','channel','reportedPnl','source'],
    holding: ['redemptionRate','redemptionRateDate','valuationDate','valuationSource','stableFrom','zeroFeeBuyFrom','cost','dailyPnl','cumulativePnl','reportedReturn','source','channel','code','name','category','quantity','value','price','reportedPnl'],
    cycle: ['channel','code','name','startDate','reportedPnl','reportedReturn','postExitReturn','days','subscribed','redeemed','fees','dividends','fundReturn','benchmarkReturn','source'],
    trade: ['conversionId','refund','confirmedDate','pricingDate','reportedReturn','fullExit','dividendMode','channelTime','displayedShares','cycleId','submittedDate','source','method','counterparty','reportedPnl','channel','code','name','side','amount','quantity','price','fee','order','opening','signalCode'],
    equity: ['value','flow','flowFrom'],
    signal: ['code','action','reason','version'],
    note: ['tradeId','reason','evaluation','lesson','next'],
    settings: ['budget','assets','ratio']
  };
  const numeric = new Set(['redemptionRate','refund','cost','dailyPnl','cumulativePnl','displayedShares','reportedReturn','postExitReturn','days','subscribed','redeemed','fees','dividends','fundReturn','benchmarkReturn','amount','quantity','price','value','flow','fee','budget','reportedPnl','assets','ratio']);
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
    if(result.confirmedDate&&!validDate(result.confirmedDate))throw Error('成交确认日期无效');
    if((result.redemptionRate!=null||result.redemptionRateDate!=null)&&
       (!(result.redemptionRate>=0&&result.redemptionRate<1)||result.redemptionRate==null||!validDate(result.redemptionRateDate)))throw Error('渠道赎回费率需为小数并注明核实日期');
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
        const settled=row.id&&ids.get(row.id);
        if(settled?.type==='trade'&&settled.side==='sell'&&settled.amount!=null&&settled.code===row.code&&settled.channel===row.channel)continue;
        const id=row.id||JSON.stringify(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)));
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
    const calendar=[...dates].sort();
    for(const [dayIndex,day] of calendar.entries()){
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
      const flat=timelines.some(f=>f.state)&&timelines.every(f=>!f.state||!f.state.active);
      if(flat)result.live.push({date:day,value:0,partial:false,scope:''});
      else if(changedLive)result.live.push({date:day,value:liveCount?cashRound(live):null,partial:!!liveMissing,scope:liveGaps.join('|'),estimate:liveEstimate,mixedDates});
      if(changedClosed&&(closedCount||closedMissing))result.closed.push({date:day,value:closedCount?cashRound(closed):null,partial:closedMissing,scope:closedGaps.join('|')});
      if(count||missing)result.combined.push({date:day,value:count?cashRound(combined):null,partial:missing,scope:combinedGaps.join('|'),estimate:estimated,mixedDates});
      if(flat&&calendar[dayIndex+1]){
        // Carry only the interval after an evidenced closure, up to the next ledger event.
        for(let t=Date.parse(day)+86400000;t<Date.parse(calendar[dayIndex+1]);t+=86400000){
          const date=new Date(t).toISOString().slice(0,10);
          result.live.push({date,value:0,partial:false,scope:''});
          if(count&&!missing)result.combined.push({date,value:cashRound(combined),partial:false,scope:''});
        }
      }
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
  else if(typeof self!=='undefined')self.PersonalLedger=api;
})();


// Same accounting code as the workspace, with data passed only within this browser.
self.onmessage=({data:{records,prices}})=>{
  const curves=self.PersonalLedger.profitCurves(records,code=>prices.get(code)||[]);
  self.postMessage({curves,summary:self.PersonalLedger.accountHistories(records).at(-1)??{}});
};
