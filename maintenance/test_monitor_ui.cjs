const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const dir=path.resolve(__dirname,'../docs'),errors=[];
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),file=path.resolve(dir,'.'+url.pathname.replace('/MagicCycle','').replace(/\/$/,'/index.html'));
  if(!file.startsWith(dir+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
  res.setHeader('content-type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  for(const width of [375,1440]){
   const ctx=await browser.newContext({viewport:{width,height:850}}),page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/MagicCycle/');
   assert.equal(await page.locator('[data-category]').count(),6);
   await page.click('[data-category=industry]');
   assert.equal(await page.locator('#industryList [data-asset-symbol]').count(),5);
   assert.equal(await page.locator('#usList [data-asset-symbol]').count(),1);
   const cards=page.locator('.market-card');
   assert.deepEqual(await cards.evaluateAll(ns=>ns.map(n=>n.dataset.assetSymbol)),['510500','588000','513100','588170','515880','004433','561380','932056']);
   assert.deepEqual(await cards.evaluateAll(ns=>ns.map(n=>n.querySelectorAll('.state-step').length)),[3,3,5,4,3,3,0,0]);
   assert.equal(await cards.locator('.quote-col').count(),14);
   assert.equal(await cards.locator('.current-arrow').count(),6);
   const industry=cards.nth(3);await industry.locator('.state-step').first().click();
   assert.ok(await industry.locator('.state-explanation').textContent());
   await industry.locator('details>summary').first().click();assert.ok(await industry.locator('details').first().getAttribute('open')!==null);
   await page.click('[data-category=us]');await page.locator('#nasdaqAlternatives summary').click();
   const alternatives=page.locator('#nasdaqAlternatives details p');assert.equal(await alternatives.count(),3);
   assert.match(await alternatives.first().innerText(),/支付宝额度待确认.*微信额度待确认/);
   const market=()=>cards.evaluateAll(ns=>ns.map(n=>[n.dataset.marketStatus,n.querySelector('.current-reason')?.textContent]));
   const snapshot=await market(),totals=await page.locator('#marketSummary').innerText();
   await page.click('[data-category=exit]');
   const records=['支付宝','微信'].map((channel,i)=>({type:'holding',id:'h'+i,channel,code:'008701',name:'合成黄金',date:'2026-12-01',quantity:10+i,cost:20,value:18}));
   await page.evaluate(r=>{localStorage.setItem('xingxun_personal_v1',JSON.stringify({schema:'xingxun-personal-v1',records:r}));window.renderPersonalMonitor();},records);
   assert.equal(await page.locator('#exitPositions article').count(),2);
   await page.evaluate(()=>{const l=JSON.parse(localStorage.getItem('xingxun_personal_v1'));l.records.push({...l.records[0],date:'2026-12-02',quantity:0,value:0,cost:0,id:'closed'});localStorage.setItem('xingxun_personal_v1',JSON.stringify(l));window.renderPersonalMonitor();});
   assert.equal(await page.locator('#exitPositions article').count(),1);
   assert.equal(await page.locator('[data-category=exit]').isVisible(),true);
   await page.evaluate(()=>{
    const l=JSON.parse(localStorage.getItem('xingxun_personal_v1'));
    for(const [i,code] of ['008701','000015','000051'].entries())l.records.push({type:'holding',id:'z'+i,channel:'微信',code,name:'合成数据',date:'2026-12-02',quantity:0,cost:0,value:0});
    localStorage.setItem('xingxun_personal_v1',JSON.stringify(l));window.renderPersonalMonitor();
   });
   assert.equal(await page.locator('[data-category=exit]').isVisible(),false);
   await page.evaluate(()=>{localStorage.setItem('xingxun_personal_v1','invalid');window.renderPersonalMonitor();localStorage.removeItem('xingxun_personal_v1');});
   assert.equal(await page.locator('[data-category=exit]').isVisible(),true);
   assert.deepEqual(await market(),snapshot);assert.equal(await page.locator('#marketSummary').innerText(),totals);
   await page.click('[data-category=stock]');assert.ok(await page.locator('#stockList [data-asset-symbol]').count()>=4);
   await page.click('[data-category=investor]');
   await page.click('#topnav [data-page=lab]');await page.getByText('正式监测 · 研究复核',{exact:true}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.click('#topnav [data-page=plan]');await page.waitForFunction(()=>!!window.XingxunWorkspace);
   await page.click('#topnav [data-page=review]');await page.locator('#ledgerCases').waitFor({state:'attached'});
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:45000});
   await ctx.setOffline(true);await page.reload();await page.click('[data-category=industry]');
   assert.equal(await page.locator('#industryList .market-card').count(),5);
   await ctx.close();
   console.log('passed viewport',width);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
