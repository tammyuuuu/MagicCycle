window.XINGXUN_ASSETS={"data":"./assets/account-data.8c5bd0c28bf29938.js","names":"./assets/fund-names.415a591ccf4583c8.js","runtime":"./assets/workspace.409a6cdcfe672a60.js","chart":"./assets/ledger-chart.d72a9cd434f65471.js","worker":"./assets/ledger-worker.ced3731d92204a8c.js","research":"./assets/research.21b35e3f4edf4768.js","lab":"./assets/strategy-lab.03a3d0684016fe29.js"};
/* Small first-screen router; public history loads only when a page needs it. */
(() => {
  const assets=window.XINGXUN_ASSETS,loads=new Map();let selected='today';
  for(const type of ['gesturestart','gesturechange','gestureend'])document.addEventListener(type,e=>e.preventDefault(),{passive:false});
  function script(url){
    if(!loads.has(url))loads.set(url,new Promise((resolve,reject)=>{
      const el=document.createElement('script');el.src=url;
      const fail=message=>{clearTimeout(timer);el.onload=el.onerror=null;el.remove();loads.delete(url);reject(Error(message));};
      const timer=setTimeout(()=>fail('页面资源加载超时，请检查网络后重试'),20000);
      el.onload=()=>{clearTimeout(timer);resolve();};
      el.onerror=()=>fail('页面资源暂未加载，请联网后重试');document.head.append(el);
    }));return loads.get(url);
  }
  let workspace;
  let labPromise,labReady=false,labAttempts=0;
  function loadLab(){
    if(labReady)return Promise.resolve();
    if(!labPromise)labPromise=(async()=>{
      if(labAttempts++>0)loads.delete(assets.research);
      await Promise.all([script(assets.lab),script(assets.research)]);
      for(const s of window.WORKSPACE_DATA.research.strategies)Object.assign(s,window.XINGXUN_RESEARCH_RUNS?.[s.id]||{});
      if(!window.StrategyLab.ready)window.StrategyLab.init(window.WORKSPACE_DATA);
      if(!window.StrategyLab.ready)throw Error('历史数据包没有可用曲线，请重新加载');
      labReady=true;
    })().catch(error=>{labPromise=null;throw error;});
    return labPromise;
  }
  function load(){
    if(!workspace)workspace=script(assets.runtime).then(()=>{
      if(!window.XingxunWorkspace)throw Error(document.getElementById('workspaceStatus').textContent||'账户初始化失败');
      return window.XingxunWorkspace;
    }).catch(error=>{workspace=null;throw error;});return workspace;
  }
  function show(name){
    document.body.classList.remove('scorecard-capture');
    for(const id of ['plan','review','lab'])document.getElementById('invest-'+id)?.classList.toggle('hidden',id!==name);
    document.getElementById('page-today')?.classList.toggle('hidden',name!=='today');
    document.querySelectorAll('#topnav a').forEach(a=>{const active=a.dataset.page===name;a.classList.toggle('active',active);a.setAttribute('aria-current',active?'page':'false');});
  }
  async function navigate(name){
    if(!['today','plan','review','lab'].includes(name))return;selected=name;show(name);
    document.getElementById('workspaceStatus').textContent='';
    const planStatus=document.getElementById('ledgerLoadStatus');planStatus.replaceChildren();
    if(name==='today'){if(window.XingxunWorkspace)window.XingxunWorkspace.navigate(name);return;}
    if(name==='lab'){
      const status=document.getElementById('workspaceStatus'),note=document.getElementById('labRangeNote');
      if(labReady){status.textContent='';if(window.XingxunWorkspace)await window.XingxunWorkspace.navigate(name);return;}
      status.textContent='正在加载历史数据…';note.textContent='正在读取历史数据，请稍候…';
      try{await loadLab();if(selected===name){status.textContent='';if(window.XingxunWorkspace)await window.XingxunWorkspace.navigate(name);}}
      catch(error){if(selected!==name)return;status.textContent=error.message;note.innerHTML='<span>历史数据暂未加载。</span> <button class="btn gray" type="button" data-retry-research>重新加载</button>';note.querySelector('button').onclick=()=>navigate(name);}
      return;
    }
    const status=name==='plan'?planStatus:document.getElementById('workspaceStatus');
    if(!window.XingxunWorkspace)status.textContent='正在读取本机账本…';
    try{const app=await load();if(selected!==name)return;status.textContent='';app.navigate(name);}
    catch(error){
      if(selected!==name)return;
      const retry=document.createElement('button');retry.type='button';retry.className='btn gray';
      retry.textContent='重新加载';retry.onclick=()=>navigate(name);
      status.replaceChildren(error.message+' ',retry);
    }
  }
  document.querySelectorAll('#topnav a').forEach(a=>{
    a.setAttribute('role','button');a.tabIndex=0;
    a.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();navigate(a.dataset.page);},true);
    a.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();a.click();}});
  });
  window.XingxunAssets={
    account:()=>script(assets.data),names:()=>script(assets.names),chart:()=>script(assets.chart),
    research:({retry=false}={})=>{if(retry)loads.delete(assets.research);return Promise.all([script(assets.lab),script(assets.research)]);}
  };
  window.XingxunLoader={navigate,load,get selected(){return selected;},get labReady(){return labReady;}};
})();
