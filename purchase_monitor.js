/* Public channel monitoring is independent of ETF signals and formal strategy approval. */
(function(){
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function quota(value){
  if(value==null)return null;const s=String(value).trim();
  if(/无代销|无直销|暂停|不可|关闭/.test(s))return 0;
  if(/^(不限|无限额|不限额)$/.test(s))return Infinity;
  const m=s.replace(/,/g,'').match(/^(\d+(?:\.\d+)?)\s*(亿|万)?(?:元)?$/);return m?Number(m[1])*({'亿':1e8,'万':1e4}[m[2]]||1):null;
 }
 function executionJudge({row:r,snapshot,day,strategy,needed,planRow}){
  const asset=window.ProductAssets?.assetOf(r.code,window.XingxunStore?.profile()),matching=window.ProductAssets?!!(asset&&window.ProductAssets.weights(strategy||{weights:{}})[asset]&&window.ProductAssets.selected(asset,window.XingxunStore?.profile())===r.code):!!strategy?.weights?.[r.code],group=r.index==='纳指100'?'161130':'050025',groupMatch=!!strategy?.weights?.[group];
  const selected=matching?'当前资产已选择该实际产品':window.ProductAssets?.mapping(r.code,window.XingxunStore?.profile())&&groupMatch?'资产归属已核实，但未选为当前交易产品':groupMatch?'同指数类别，但产品/份额不同，未验证为替代基金':'不属于当前选定策略';
  const current=snapshot?.updated_at?.slice(0,10)===day&&r.quota?.source_date===day;
  const limits=current?[quota(r.quota.direct_limit),quota(r.quota.retail_limit)]:[null,null];
  const known=limits.filter(v=>v!==null),enough=needed>0&&known.some(v=>v>=needed);
  const navAge=(Date.parse(day)-Date.parse(r.nav_date))/86400000,navOK=Number.isFinite(r.unit_nav)&&r.unit_nav>0&&navAge>=0&&navAge<=7;
  const channel=!current?'待核实：无今日公开额度':known.length===0?'待核实：额度格式不明确':needed<=0?'已取得公开额度；当前策略无此指数的申购目标':needed>0&&!enough?(known.length===2?'公开渠道额度均不足本次参考金额':'已知额度不足；其他渠道待核实'):'公开额度可覆盖参考金额，个人渠道仍待核实';
  if(/暂停申购/.test(r.purchase_status||r.nav_purchase_status||''))return {label:'暂停申购',channel:'暂停申购',selected,reason:'披露申购状态为暂停申购。'};
  if(!current||!navOK)return {label:'待核实',channel,selected,reason:'暂不判断当前可买性。'};
  if(needed>0&&known.length===2&&!enough)return {label:'额度不足',channel,selected,reason:'每个渠道的公开日额度都不足'+needed.toFixed(2)+'元，不合并渠道额度。'};
  if(!matching)return {label:'观察',channel,selected,reason:groupMatch?'指数类别相近不等于同一产品；不自动替换当前策略的基金。':'该基金不在当前选定的研究策略中。'};
  if(strategy.simulation_validation!=='passed')return {label:'观察',channel,selected,reason:'选定策略仅为条件性研究，尚未获得模拟执行验收。'};
  if(!planRow?.executable||planRow.action!=='买入')return {label:'观察',channel,selected,reason:'当前没有此基金的有效模拟申购计划。'};
  const verification=r.channel_confirmation;
  if(!enough||!verification?.verified||verification.date!==day||!verification.evidence)return {label:'待核实',channel,selected,reason:'公开公告不能替代个人渠道确认；缺少当日可买证据。'};
  if(r.fee_verified_date!==day||!Number.isFinite(r.buy_pct))return {label:'待核实',channel,selected,reason:'缺少当日核实的费用信息。'};
  return {label:'符合模拟计划',channel,selected,reason:'同一基金、已验收模拟策略、有效计划与当日渠道证据均满足；仍非实盘建议。'};
 }
 function opportunity(signal,day){
  const age=(Date.parse(day)-Date.parse(signal?.date))/86400000;
  if(!signal||signal.details?.strategy_mode!=='us_monthly_trend'||!Number.isFinite(age)||age<0||age>7||signal.details.insufficient_history)
   return {label:'买点待核实',rank:2,reason:'暂不判断当前买点。'};
  const buy=['buy','add'].includes(signal.status)&&['buy','add'].includes(signal.details.new_money_action);
  return {label:buy?'可考虑买入':'暂不买入',rank:buy?0:1,reason:signal.reason||'按现有美股趋势与热度策略判断。',date:signal.date};
 }
 function judge(input){
  const symbol=input.row.index==='纳指100'?'513100':'513500';
  const signal=input.signal||(window.STRATEGY_SUMMARIES||[]).find(s=>s?.symbol===symbol);
  return {...executionJudge(input),opportunity:opportunity(signal,input.day)};
 }
 window.PurchaseMonitorPolicy={quota,judge,opportunity};
 const priority={'符合模拟计划':0,'观察':1,'待核实':2,'额度不足':3};
 function recommendationOrder(a,b){return (a.result.opportunity?.rank??2)-(b.result.opportunity?.rank??2)||(priority[a.result.label]??4)-(priority[b.result.label]??4)||Number(b.matching)-Number(a.matching);}
 window.PurchaseMonitorPolicy.recommendationOrder=recommendationOrder;
 function statusOf(row){
  const text=row.purchase_status||row.nav_purchase_status||'状态缺失';
  return {text:/�/.test(text)?'状态缺失':text,date:row.terms_as_of||row.nav_date};
 }
 function tradeLabel(result){return result.opportunity.rank===0?'买入':result.opportunity.rank===1&&/退出|减仓/.test(result.opportunity.reason)?(/退出/.test(result.opportunity.reason)?'卖出':'减仓'):'观察';}
 function feeLines(row,peers){
  const fields=[['management_pct','管理费'],['custody_pct','托管费'],['service_pct','销售服务费']];
  return fields.filter(([key])=>Number.isFinite(row[key])&&!(peers.length>1&&peers.every(p=>Number.isFinite(p[key])&&p[key]===row[key]))).map(([key,label])=>`<div><dt>${label}</dt><dd>${row[key]}% / 年</dd></div>`).join('');
 }
 window.PurchaseMonitorPolicy.statusOf=statusOf;
 window.PurchaseMonitorPolicy.tradeLabel=tradeLabel;
 window.PurchaseMonitorPolicy.feeLines=feeLines;
 function render(){
  const host=document.getElementById('nasdaqAlternatives');
  if(!host)return;
  const rows=window.FUND_ACCESS_MONITOR?.rows||[];
  const peers=['019441','022525','161130'].map(code=>rows.find(r=>r.code===code&&r.index==='纳指100')).filter(Boolean);
  const redemption=JSON.parse(host.dataset.fees||'{}');
  const opened=host.querySelector('details')?.open;
  host.innerHTML='<details '+(opened?'open':'')+'><summary>纳指备选基金</summary>'+peers.map(r=>{
   const parts=[r.management_pct,r.custody_pct,r.service_pct];
   const fee=parts.every(Number.isFinite)?parts.reduce((a,b)=>a+b,0).toFixed(2)+'%':'待核实';
   return '<p><b>'+esc(r.name)+' '+esc(r.code)+'</b><br>综合年费率 '+fee+' · '+esc(r.purchase_status||r.nav_purchase_status||'申购状态待确认')+'（'+esc(r.terms_as_of||r.nav_date||'日期待核实')+'）<br>支付宝额度待确认 · 微信额度待确认<br>免赎回费期限 '+esc(redemption[r.code]?.period||'待核实')+'</p>';
  }).join('')+'</details>';
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render);else render();

 window.renderPurchaseMonitor=render;
})();
