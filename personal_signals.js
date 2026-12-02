/* Archive public daily observations even when only the reminders tab is opened. */
(() => {
  function signals(){
    const rows=(window.TODAY_STRATEGY_SUMMARIES||window.STRATEGY_SUMMARIES||[]).filter(s=>!s?.details?.observation_only&&s?.symbol&&s.action&&/^\d{4}-\d{2}-\d{2}$/.test(s.date));
    return rows.map(s=>({type:'signal',id:'signal-'+s.symbol+'-'+s.date,date:s.date,code:s.symbol,action:s.action,...(s.details?.strategy_version?{version:s.details.strategy_version}:{}),...(s.reason?{reason:s.reason}:{})}));
  }
  const signalKey='xingxun_observed_signals_v1';
  function archiveSignals(){
    const current=signals();
    if(!current.length)return;
    const known=new Map(JSON.parse(localStorage.getItem(signalKey)||'[]').map(s=>[s.id,s]));
    for(const s of current)known.set(s.id,s);
    localStorage.setItem(signalKey,JSON.stringify([...known.values()]));
  }
  function observed(){return [...JSON.parse(localStorage.getItem(signalKey)||'[]'),...signals()];}
  function capture(){try{archiveSignals();}catch{/* The current public signals remain readable without storage. */}}
  window.XingxunSignals={observed:()=>{try{return observed();}catch{return signals();}}};
  window.addEventListener('strategy-signals-updated',capture);
  capture();
})();
