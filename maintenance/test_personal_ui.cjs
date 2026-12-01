const { chromium,webkit,devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const docs = path.resolve(__dirname, '../docs');
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!pathname.startsWith('/MagicCycle/')) { res.writeHead(404).end(); return; }
    const relative = pathname.slice('/MagicCycle/'.length) || 'index.html';
    const file = path.resolve(docs, relative);
    if (!file.startsWith(docs + path.sep) || !fs.existsSync(file)) {
      res.writeHead(404).end(); return;
    }
    const mime = {'.js':'text/javascript', '.html':'text/html; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.gz':'application/gzip'};
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  let browser;
  try {
    const mobile=process.env.OCR_BROWSER==='webkit';
    browser = mobile?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH});
    const page = await browser.newPage({...mobile?devices['iPhone 15']:{viewport:{width:375,height:812}},serviceWorkers:'allow'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    async function recognized(){
      await page.waitForFunction(()=>['ready','failed'].includes(document.querySelector('#ledgerScan')?.dataset.ocrState),null,{timeout:180000});
      assert.equal(await page.locator('#ledgerScan').getAttribute('data-ocr-state'),'ready',await page.locator('#ledgerScan [data-progress]').innerText());
    }
    const fixture = await browser.newPage({viewport:{width:720,height:480}});
    await fixture.setContent('<body style="font:32px Microsoft YaHei;line-height:1.7;padding:18px">支付宝<br>基金代码 000001<br>持仓市值 1020.00<br>持有份额 1000.00<br>2025-01-06</body>');
    const buffer = await fixture.screenshot();
    await fixture.setContent('<body style="font:32px Microsoft YaHei;line-height:1.7;padding:18px">微信理财通<br>已清仓<br>基金代码 000002<br>2025-01-08</body>');
    const closedImage=await fixture.screenshot();
    await fixture.close();
    const image = {name:'synthetic.png', mimeType:'image/png', buffer};
    // Exercise a fresh profile without a service worker, including the first
    // download, a silent connection, retry of the same selection and warm cache.
    const retryPage=await browser.newPage({serviceWorkers:'block'});
    await retryPage.goto('http://127.0.0.1:'+server.address().port+'/MagicCycle/');
    await retryPage.evaluate(()=>XingxunLoader.navigate('plan'));
    const scan=retryPage.locator('#ledgerScan');
    await retryPage.route('**/chi_sim.traineddata.gz',r=>r.fulfill({status:503,body:''}));
    await retryPage.locator('#ledgerShots').setInputFiles(image);
    await scan.locator('[data-retry]:visible').waitFor();
    assert.match(await scan.locator('[data-progress]').innerText(),/中文模型 HTTP 503/);
    assert.ok(await scan.locator('[data-preview]').isDisabled());
    await retryPage.unroute('**/chi_sim.traineddata.gz');
    await retryPage.clock.install();
    let stalled;
    const request=new Promise(resolve=>{stalled=resolve;});
    await retryPage.route('**/chi_sim.traineddata.gz',r=>stalled(r));
    await scan.locator('[data-retry]').click();
    const pendingRequest=await request;
    await retryPage.clock.fastForward(121000);
    await scan.locator('[data-retry]:visible').waitFor();
    assert.match(await scan.locator('[data-progress]').innerText(),/中文模型超时/);
    assert.ok(await scan.locator('[data-preview]').isDisabled());
    await pendingRequest.abort().catch(()=>{});
    await retryPage.unroute('**/chi_sim.traineddata.gz');
    await scan.locator('[data-retry]').click();
    await retryPage.locator('#ledgerScan[data-ocr-state=ready]').waitFor();
    assert.equal(await scan.locator('[name=code]').inputValue(),'000001');
    let resourceRequests=0;
    await retryPage.route('**/ocr/**',r=>{resourceRequests++;return r.abort();});
    await retryPage.locator('#ledgerShots').setInputFiles(image);
    await retryPage.locator('#ledgerScan[data-ocr-state=ready]').waitFor();
    assert.equal(resourceRequests,0);
    assert.equal(await retryPage.evaluate(()=>XingxunWorkspace.load().records.length),0);
    await retryPage.close();
    await page.goto(process.env.PAGES_TEST_URL || ('http://127.0.0.1:' + server.address().port + '/MagicCycle/'));
    await page.waitForFunction(()=>!!window.XingxunLoader);
    await page.locator('[data-page=plan]').click();
    await page.waitForFunction(() => window.XingxunWorkspace);
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    // Playwright's WebKit transport also blocks blob: worker scripts when its
    // offline flag is set. Refuse HTTP(S) instead so local Blob URLs still run.
    const noNetwork=route=>route.abort('internetdisconnected');
    if(mobile)await page.route(/^https?:/,noNetwork);else await page.context().setOffline(true);
    await page.locator('#ledgerShots').setInputFiles([image,image]);
    await recognized();
    const rows = page.locator('#ledgerScan fieldset');
    console.log('OCR', await page.locator('#ledgerScan [data-progress]').textContent(),await page.locator('#ledgerScan pre').allTextContents());
    assert.equal(await rows.count(),2);
    for (const row of await rows.all()) {
      assert.equal(await row.locator('[name=code]').inputValue(),'000001');
      await row.locator('select').selectOption('holding');
      for (const [key,v] of Object.entries({channel:'支付宝',date:'2025-01-06',quantity:'1000',value:'1020'})) await row.locator('[name='+key+']').fill(v);
    }
    await page.locator('[data-preview]').click();
    assert.equal(await page.evaluate(()=>XingxunWorkspace.load().records.length),0);
    await page.locator('[data-ok]').click();
    await page.waitForFunction(()=>XingxunWorkspace.load().records.length===1);
    await page.locator('#ledgerShots').setInputFiles([image,{...image,name:'closed.png',buffer:closedImage}]);
    await recognized();
    const closed=page.locator('#ledgerScan fieldset').nth(1);
    assert.equal(await closed.locator('[name=code]').inputValue(),'000002');
    await closed.locator('select').selectOption('closed');
    await closed.locator('[name=channel]').fill('微信');
    await closed.locator('[name=date]').fill('2025-01-08');
    // Keep the already confirmed fields for the repeated first screenshot.
    const first=page.locator('#ledgerScan fieldset').first();
    await first.locator('select').selectOption('holding');
    for(const [k,v] of Object.entries({channel:'支付宝',date:'2025-01-06',quantity:'1000',value:'1020'}))await first.locator('[name='+k+']').fill(v);
    await page.locator('[data-preview]').click();
    await page.locator('[data-ok]').click();
    await page.waitForFunction(()=>XingxunWorkspace.load().records.length===2);
    if(mobile)await page.unroute(/^https?:/,noNetwork);else await page.context().setOffline(false);
    const data={schema:'xingxun-personal-v1',records:[{type:'trade',id:'test',date:'2025-01-06',channel:'微信',code:'000001',side:'buy',amount:99,quantity:99,opening:true}]};
    await page.locator('#ledgerFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await page.locator('[data-ok]').click();
    await page.locator('[data-page=review]').click();
    await page.locator('#caseKind').selectOption('trade');
    await page.locator('#ledgerCases summary').click();
    await page.locator('[name=reason]').fill('合成测试');
    await page.getByRole('button',{name:'保存复盘'}).click();
    await page.waitForFunction(()=>XingxunWorkspace.load().records.some(r=>r.type==='note'&&r.reason==='合成测试'));
    await page.locator('.review-export summary').click();
    const exportStart=page.waitForEvent('download');await page.locator('#caseJson').click();
    const exported=JSON.parse(fs.readFileSync(await (await exportStart).path(),'utf8'));
    assert.equal(exported.cases[0].note.reason,'合成测试');
    await page.locator('#caseDates').click();
    await page.locator('#reviewFrom').fill('2025-02-01');
    await page.locator('#reviewFrom').dispatchEvent('change');
    assert.match(await page.locator('#ledgerCases').innerText(),/暂无案例/);
    await page.locator('#reviewFrom').fill('');
    await page.locator('#reviewFrom').dispatchEvent('change');
    await page.locator('[data-page=plan]').click();
    await page.locator('#ledgerSettings').click();
    const backupStart=page.waitForEvent('download');await page.locator('#ledgerExport').click();
    const backupPath=await (await backupStart).path();
    await page.locator('#prefsClose').click();
    const clean=await browser.newPage({serviceWorkers:'block'});
    await clean.goto(page.url());await clean.locator('[data-page=plan]').click();await clean.waitForFunction(()=>window.XingxunWorkspace);
    await clean.locator('#ledgerFile').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:fs.readFileSync(backupPath)});
    await clean.locator('[data-ok]').click();
    const exportedLedger=JSON.parse(fs.readFileSync(backupPath,'utf8'));
    await clean.waitForFunction(n=>XingxunWorkspace.load().records.length===n,exportedLedger.records.length);
    const byIdentity=ledger=>({...ledger,records:[...ledger.records].sort((a,b)=>a.id.localeCompare(b.id))});
    assert.deepEqual(byIdentity(await clean.evaluate(()=>XingxunWorkspace.load())),byIdentity(exportedLedger));
    await clean.close();
    for(const width of [320,375,1280]){
      await page.setViewportSize({width,height:812});
      for(const tab of ['today','plan','review','lab']){
        await page.locator('[data-page='+tab+']').click();
        if(tab==='lab')await page.waitForFunction(()=>window.StrategyLab?.ready);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),width+' '+tab);
      }
    }
    await page.getByText('独立模拟账户',{exact:true}).click();
    await page.locator('#paperCapital').fill('5000');
    await page.locator('#paperForm button').click();
    assert.match(await page.locator('#paperResult').innerText(),/模拟余额/);
    assert.deepEqual(await page.evaluate(()=>XingxunWorkspace.load().records.filter(r=>r.type!=='nav')),exportedLedger.records.filter(r=>r.type!=='nav'));
    assert.deepEqual(errors,[]);
    console.log('Batch OCR, incremental import, review and responsive navigation passed');
  } finally {if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

