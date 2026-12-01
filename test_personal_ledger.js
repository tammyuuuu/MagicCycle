const test=require('node:test'),assert=require('node:assert/strict');
const L=require('./personal_ledger'),{parse}=require('./ledger_ocr');
const sample=require('./test_fixtures/personal-ledger.example.json');
const merge=records=>L.merge(L.empty(),{...L.empty(),records});
test('screenshot evidence survives confirmation, reimport and an export round trip',()=>{
  const observation={source:'example.png',status:'日期待核实',date:null};
  const file={...L.empty(),unpostedObservations:[observation]};
  const first=L.merge(L.empty(),file);
  assert.equal(first.evidenceAdded,1);
  const repeat=L.merge(first.ledger,{...file,unpostedObservations:[{date:null,source:observation.source,status:observation.status}]});
  assert.equal(repeat.evidenceAdded,0);
  assert.deepEqual(repeat.ledger.unpostedObservations,[observation]);
  assert.deepEqual(L.merge(L.empty(),repeat.ledger).ledger,repeat.ledger);
  assert.deepEqual(repeat.ledger.records,[]);
});
test('return segments stop at missing external flows and annualize only a full year',()=>{
  const eq=(date,value,flow,flowFrom)=>({type:'equity',date,value,flow,flowFrom});
  const runs=L.accountHistories([eq('2025-01-01',100),eq('2026-01-01',310,200,'2025-01-01'),
    eq('2026-02-01',200),eq('2026-03-01',170,-10,'2026-02-01')]);
  assert.equal(runs.length,2);
  assert.ok(Math.abs(runs[0].annualized-.1)<1e-12);
  assert.ok(Math.abs(runs[1].drawdown-.1)<1e-12);
  assert.equal(runs[1].annualized,null);
});
test('estimated NAV uses confirmed units and cycle cash totals without filling unknown dates',()=>{
  const cycle={id:'c',type:'cycle',code:'A',channel:'P',startDate:'2025-01-01',date:'2025-01-07',subscribed:100,redeemed:108,dividends:0,reportedPnl:8};
  const buy={type:'trade',channel:'P',code:'A',date:cycle.startDate,cycleId:'c',quantity:10,side:'buy',amount:100};
  const sell={...buy,side:'sell',amount:108,submittedDate:'2025-01-05',date:cycle.date};
  const nav=()=>[['2025-01-01',10],['2025-01-03',10.5],['2025-01-05',11],['2025-01-08',14]];
  const records=[cycle,buy,sell];
  const [estimate]=L.estimatedPeriods(records,nav);
  assert.deepEqual(estimate.points,[{date:buy.date,value:0},{date:'2025-01-03',value:5}]);
  assert.deepEqual(L.realizedHistory([...records,{...cycle,id:'c2',reportedPnl:-2}]),[{date:cycle.date,value:6}]);
  for(const bad of [{quantity:null},{channelTime:buy.date+' 09:00:00'},{quantity:11}]){
    assert.deepEqual(L.estimatedPeriods([cycle,{...buy,...bad},sell],nav),[]);
  }
});
test('lifetime product and channel statements replace their covered components',()=>{
  const cycle={type:'cycle',id:'c',channel:'A',code:'DEMO',date:'2025-01-10',startDate:'2025-01-01',reportedPnl:3};
  const zero={type:'holding',id:'z',channel:'A',code:'DEMO',date:'2025-01-11',quantity:0,cumulativePnl:5};
  const current={type:'holding',id:'h',channel:'B',code:'DEMO',date:'2025-01-11',value:40,reportedPnl:-1};
  const statement={type:'channelPnl',id:'s',channel:'A',date:'2025-01-11',reportedPnl:8,source:'渠道总览'};
  const file={...L.empty(),records:[cycle,zero,current],channelStatements:[statement]};
  const merged=L.merge(L.empty(),file).ledger;
  assert.equal(L.closedPnl(merged.records),5);
  assert.equal(L.coveredPnl(merged.records),7);
  assert.equal(L.merge(merged,file).duplicates.length,4);
  const later={...cycle,id:'later',date:'2025-02-01',startDate:'2025-01-20',reportedPnl:-2};
  assert.equal(L.closedPnl([...merged.records,later]),3);
  assert.equal(L.coveredPnl([...merged.records,later]),5);
});
test('interleaved snapshots and trades retain actual closure and cross-channel identity',()=>{
  const {ledger}=L.merge(L.empty(),sample);
  const positions=L.positions(ledger.records);
  assert.equal(positions.find(p=>p.code==='DEMO-A').quantity,500);
  assert.equal(positions.find(p=>p.code==='DEMO-B').closed,true);
  assert.equal(L.merge(ledger,sample).duplicates.length,sample.records.length);
});
test('end-of-period deposits and withdrawals do not create returns',()=>{
  const a={type:'equity',id:'a',date:'2025-01-01',value:100};
  const b={...a,id:'b',date:'2025-01-02',value:1100,flow:1000,flowFrom:a.date};
  const c={...a,id:'c',date:'2025-01-03',value:490,flow:-500,flowFrom:b.date};
  const h=L.history([a,b,c]);
  assert.equal(h.pnl,-110);assert.ok(Math.abs(h.drawdown-.1)<1e-12);
  assert.ok(Math.abs(h.rate+.1)<1e-12);
  assert.deepEqual(L.history([a,c]).curve,[]);
  assert.deepEqual(L.history([a,{...b,flow:null}]).curve,[]);
});
test('similar transactions require an explicit decision and notes follow the retained trade',()=>{
  const t={type:'trade',id:'original',date:'2025-01-03',channel:'微信',code:'DEMO',side:'buy',amount:300};
  const base=merge([t]).ledger;
  const incoming={...L.empty(),records:[{type:'note',id:'note',date:t.date,tradeId:'duplicate',reason:'回单'}, {...t,id:'duplicate',order:'order1'}]};
  assert.equal(L.merge(base,incoming).conflicts.length,1);
  const m=L.merge(base,incoming,new Map([[1,'replace']]));
  assert.equal(m.ledger.records.length,2);
  assert.equal(m.ledger.records[1].tradeId,'original');
  assert.equal(m.ledger.records[0].order,'order1');
  assert.equal(L.merge(base,incoming,new Map([[1,'additional']])).ledger.records.length,3);
});
test('invalid dates, negative quantities, unsupported notes and flows cannot be committed',()=>{
  const t=sample.records.find(r=>r.type==='trade');
  for(const row of [{...t,date:'2025-02-29'},{...t,quantity:-3},{type:'note',id:'n',date:t.date,tradeId:'missing'},{type:'equity',id:'v',date:t.date,value:20,flow:0}]){
    assert.throws(()=>merge([row]));
  }
});
test('OCR separates closed holdings, actual fills and pending orders',()=>{
  const [h]=parse('微 信 理 财 通\n已清仓\n000002\n2025-01-03');assert.equal(h.type,'holding');assert.equal(h.quantity,'0');assert.equal(h.channel,'微信');
  const [t]=parse('支付宝\n交易成功 申购\n000003\n确认金额 150.00\n2025年1月8日');assert.equal(t.type,'trade');assert.equal(t.side,'buy');assert.equal(t.amount,'150.00');
  const [pending]=parse('支付宝\n待确认 申购\n000003');assert.equal(pending.type,'');assert.equal(pending.amount,'');assert.equal(pending.date,'');
});


test('periods enrich an overview, preserve partial coverage and link trades by confirmation date',()=>{
  const period={type:'cycle',id:'p',channel:'示例',name:'产品甲',code:'名称/产品甲',startDate:'2025-01-02',date:'2025-02-10',reportedPnl:2,source:'overview'};
  const base=L.merge(L.empty(),{...L.empty(),coverage:'partial',records:[period]}).ledger;
  const detail={...period,id:'detail',code:'DEMO',subscribed:100,source:'detail'};
  const trade={type:'trade',id:'conversion',channel:'示例',code:'DEMO',cycleId:'detail',side:'switchIn',submittedDate:'2025-01-01',date:'2025-01-02',source:'confirmation'};
  const m=L.merge(base,{...L.empty(),records:[trade,detail]});
  assert.equal(m.conflicts.length,0);assert.equal(m.ledger.coverage,'partial');
  assert.equal(m.ledger.records.length,2);assert.equal(m.ledger.records[1].cycleId,'p');
  assert.equal(m.ledger.records[0].source,'overview, detail');
  assert.ok(L.positions(m.ledger.records)[0].closed);
  assert.deepEqual(L.history(m.ledger.records),{curve:[]});
  assert.equal(L.merge(m.ledger,{...L.empty(),records:[trade,detail]}).duplicates.length,2);
});

test('review import supplements only empty fields, ignores source changes and is idempotent',()=>{
 const base=L.merge(L.empty(),sample).ledger,original=structuredClone(base);
 const trade=base.records.find(r=>r.type==='trade'&&!base.records.some(n=>n.type==='note'&&n.tradeId===r.id));
 const file={schema:'xingxun-review-v1',cases:[{recordId:trade.id,trade:{...trade,amount:999999},note:{lesson:'记录依据'}}]};
 const first=L.reviewAdditions(base,file,'2025-02-01',()=>'test-note');
 assert.deepEqual(base,original);
 assert.deepEqual(first.ledger.records.filter(r=>r.type!=='note'),base.records.filter(r=>r.type!=='note'));
 assert.equal(L.reviewAdditions(first.ledger,file,'2025-02-02',()=>'unused').changes.length,0);
 file.cases[0].note={lesson:'覆盖',next:'定期复核'};
 const second=L.reviewAdditions(first.ledger,file,'2025-02-02',()=>'unused');
 assert.equal(second.retained,1);assert.equal(second.changes[0].record.lesson,'记录依据');
 assert.throws(()=>L.reviewAdditions(base,{...file,cases:[...file.cases,{recordId:'missing',note:{reason:'无对应记录'}}]},'2025-02-02',()=>'unused'));
});
test('daily NAV, partial redemption, dividends, full exit and reopening retain one gain per lot',()=>{
  const trade=(id,date,side,amount,quantity,extra={})=>({type:'trade',id,date,side,amount,quantity,channel:'演示',code:'DEMO',...extra});
  const buys=[trade('b','2025-03-03','buy',100,100,{opening:true}),trade('b2','2025-03-04','buy',200,100)];
  const nav=()=>[['2025-03-04',1.6],['2025-03-05',2],['2025-03-06',2.1]];
  const sell=trade('s','2025-03-05','sell',100,50);
  let rows=[...buys,sell],state=L.tracking(rows,nav),p=state.positions[0];
  assert.deepEqual([p.quantity,p.cost,p.realized,p.value,p.reportedPnl],[150,225,25,315,90]);
  assert.equal(state.fills.get('s'),25);
  assert.equal(L.coveredPnl(rows,nav),115);
  let curves=L.profitCurves(rows,nav);
  assert.equal(curves.live.at(-1).value,90);assert.equal(curves.combined.at(-1).value,115);
  rows.push(trade('d','2025-03-07','dividend',8,undefined,{dividendMode:'cash'}));
  rows.push(trade('r','2025-03-08','dividend',15,10,{dividendMode:'reinvest'}));
  rows.push(trade('final','2025-03-09','sell',320,160,{fullExit:true}));
  state=L.tracking(rows,nav);assert.equal(state.positions[0].quantity,0);
  assert.equal(state.fills.get('final'),80);assert.equal(L.closedPnl(rows),128);
  curves=L.profitCurves(rows,nav);assert.equal(curves.closed.at(-1).value,128);assert.equal(curves.combined.at(-1).value,128);
  assert.ok(curves.combined.some(p=>p.date==='2025-03-05'&&p.value===100));
  const file={...L.empty(),records:rows.map(r=>L.validate(r))};
  const once=L.merge(L.empty(),file);assert.equal(L.merge(once.ledger,file).changes.length,0);
  rows.push(trade('new','2025-03-10','buy',10,5));
  assert.equal(L.tracking(rows,()=>[['2025-03-11',3]]).positions[0].reportedPnl,5);
  assert.equal(L.coveredPnl(rows,()=>[['2025-03-11',3]]),133);
  assert.equal(L.history(rows).rate,undefined);
});
test('absent units, absent NAV, or a later screenshot never fabricate a trade',()=>{
  const h={type:'holding',id:'h',date:'2025-02-01',channel:'P',code:'EX',quantity:10,value:100,reportedPnl:20};
  const newer={...h,id:'next',date:'2025-02-02',quantity:9,value:94,reportedPnl:15};
  const q=()=>[['2025-02-02',11]];
  assert.equal(L.snapshotDifferences({records:[h,newer]},[newer],q).length,3);
  assert.equal(L.tracking([{...h,quantity:undefined}],q).positions[0].value,100);
  const partialTrade={type:'trade',id:'b',channel:'P',code:'EX',date:'2025-02-03',side:'buy',quantity:2,amount:20};
  assert.equal(L.tracking([h,partialTrade],q).positions[0].value,null);
  assert.equal(L.tracking([h,{...partialTrade,quantity:undefined}],q).positions[0].quantity,null);
  assert.deepEqual(L.accountHistories([h,partialTrade]),[]);
});

test('observed balances and channel totals reprice together after the effective NAV date',()=>{
  const group={channel:'测试',code:'ABC'},date='2025-03-04',valuationDate='2025-03-03';
  const holding={...group,type:'holding',id:'h',date,valuationDate,value:100,reportedPnl:10};
  const total={type:'channelPnl',id:'c',date,valuationDate,channel:group.channel,source:'同批快照',reportedPnl:14};
  const nav=()=>[[valuationDate,2],[date,2.1]];
  const rows=[holding,total],p=L.tracking(rows,nav).positions[0];
  assert.equal(p.quantity,50);assert.equal(p.value,105);assert.ok(p.unitSource);assert.equal(holding.quantity,undefined);
  assert.deepEqual(L.profitCurves(rows,nav).combined.map(p=>p.value),[14,19]);
  const merged=L.merge(L.merge(L.empty(),{...L.empty(),records:rows}).ledger,{...L.empty(),records:[{...holding,quantity:49.999}]});
  const corrected=L.tracking(merged.ledger.records,nav).positions[0];
  assert.equal(corrected.quantity,49.999);assert.equal(corrected.unitSource,null);
  const ex=()=>[[valuationDate,2],[date,1.8,'每份派息']];
  assert.equal(L.tracking(rows,ex).positions[0].value,null);
});
test('dated receipt and actual fee reconstruct shares, a conversion source quantity cannot',()=>{
  const base={type:'trade',channel:'测试',code:'X',opening:true,date:'2025-03-04',pricingDate:'2025-03-03',amount:100.5,fee:.5};
  const nav=()=>[['2025-03-03',2],['2025-03-04',2.1]];
  const buy={...base,id:'b',side:'buy'},p=L.tracking([buy],nav).positions[0];
  assert.equal(p.quantity,50);assert.ok(p.unitSource);
  assert.equal(L.tracking([{...buy,side:'switchIn',displayedShares:70}],nav).positions[0].quantity,null);
  assert.equal(L.tracking([{...buy,fee:undefined}],nav).positions[0].quantity,null);
});
test('a conversion receipt separates both confirmed legs and books the fee once',()=>{
  const receipt=['支付宝 记录详情','转出基金 示例甲','申请转出份额 51份','确认转出份额 50份','单位净值 2.0000(01-06)','转出金额 100.00元',
    '转入基金 示例乙','确认转入份额 49份','单位净值 2.0000(01-06)','转入金额 98.00元','手续费 0.50元','退回金额 1.50元','订单号 TEST-17','申请时间 2025-01-05 10:12:13'].join('\n');
  const drafts=parse(receipt);
  assert.deepEqual(drafts.map(r=>[r.side,r.name,r.quantity,r.price,r.amount,r.fee,r.refund,r.order,r.date]),[
    ['switchOut','示例甲','50','2.0000','100.00','0.50','1.50','TEST-17','2025-01-05'],
    ['switchIn','示例乙','49','2.0000','98.00','','','TEST-17','2025-01-05']]);
  const legs=drafts.map((r,i)=>({type:'trade',id:r.side,side:r.side,channel:r.channel,date:r.date,code:'sample'+i,order:r.order,
    conversionId:'test-pair',channelTime:r.channelTime,pricingDate:'2025-01-06',amount:+r.amount,quantity:+r.quantity,...(i?{}:{fee:+r.fee,refund:+r.refund})}));
  const snapshot={type:'holding',id:'start',channel:'支付宝',code:'sample0',date:'2025-01-02',quantity:100,cost:120,value:120};
  const result=merge([snapshot,...legs]);assert.equal(result.conflicts.length,0);
  assert.equal(L.merge(result.ledger,{...L.empty(),records:legs}).duplicates.length,2);
  assert.equal(L.tracking(result.ledger.records).fills.get('switchOut'),39.5);
  assert.deepEqual(parse(receipt.replace('记录详情','转换失败')),[]);
});
test('holding and trade candidates stay separate by channel, time and direction',()=>{
  const {matches}=require('./ledger_ocr'),d={type:'trade',side:'buy',name:'示例基金',channel:'微信',date:'2025-01-03',amount:'20.00'};
  const base={...d,code:'sample',amount:20};
  const options=[{...base,id:'first'},{...base,id:'second'},{...base,id:'other-account',channel:'支付宝'},{...base,id:'other-direction',side:'sell'}];
  const found=matches(d,options);assert.equal(found.exact,false);assert.deepEqual(found.items.map(r=>r.id),['first','second']);
  const single=matches({...d,channelTime:'2025-01-03 11:00:00'},options.slice(0,2).map((r,i)=>({...r,channelTime:'2025-01-03 '+(i?'12':'11')+':00:00'})));
  assert.equal(single.exact,true);assert.equal(single.items[0].id,'first');
});
