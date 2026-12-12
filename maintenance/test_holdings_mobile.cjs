const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const docs = path.resolve(__dirname, '../docs');
const key = 'xingxun_personal_v1';
const holding = '合成测试持仓';
const ledger = { schema: 'xingxun-personal-v1', records: [
  { type: 'holding', id: 'holding', channel: '合成渠道', code: '000001', name: holding,
    date: '2026-12-11', quantity: 100, value: 1234.5, reportedPnl: 234.5 },
  { type: 'equity', id: 'e1', date: '2025-01-02', value: 1000 },
  { type: 'equity', id: 'e2', date: '2025-02-02', value: 1100, flow: 0, flowFrom: '2025-01-02' },
  ...Array.from({ length: 1200 }, (_, i) => ({
    type: 'nav', id: 'nav-' + i, code: '000001',
    date: new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10), price: 10 + i / 1000
  }))
] };
const optional = /account-data\.|fund-names\.|research\.|market_nav\.json|\/ocr\//;
const script = /\/assets\/workspace\./;
const published = process.env.PAGES_TEST_URL;
const baseline = process.env.HOLDINGS_BASE_REF;
const requests = new Map();
let failureMode = '';
const content = new Map();

const server = http.createServer((req, res) => {
  const relative = new URL(req.url, 'http://localhost').pathname.slice('/MagicCycle/'.length) || 'index.html';
  requests.set(relative, (requests.get(relative) || 0) + 1);
  if (failureMode === 'stall-prefetch' && /^(ocr\/|assets\/(account-data|fund-names|research|strategy-lab)\.)/.test(relative)) {
    const timer = setTimeout(() => res.writeHead(503).end(), 60000);
    res.on('close', () => clearTimeout(timer));
    return;
  }
  if ((failureMode === 'optional' && /account-data\.|market_nav\.json|ledger-chart\./.test(relative))
    || (failureMode === 'runtime' && script.test('/' + relative))) {
    res.writeHead(503).end();
    return;
  }
  const file = path.join(docs, relative);
  if (!file.startsWith(docs + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  const isBaseline = baseline && req.headers['x-test-build'] === 'baseline' && relative === 'index.html';
  const cacheKey = isBaseline ? 'baseline' : file;
  if (!content.has(cacheKey)) {
    const asset = isBaseline ? execFileSync('git', ['show', baseline + ':docs/index.html'],
      { cwd: path.dirname(docs), maxBuffer: 4000000 }) : fs.readFileSync(file);
    content.set(cacheKey, gzipSync(asset));
  }
  const mime = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.json': 'application/json' };
  const payload = content.get(cacheKey);
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
    'Content-Encoding': 'gzip', 'Content-Length': payload.length,
    'Cache-Control': relative.startsWith('assets/') ? 'public, max-age=3600' : 'no-cache' });
  res.end(payload);
});

async function profile(browser, url, { seeded = true, weak = false, sw = 'block', before = false } = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 5'], serviceWorkers: sw,
    ...(before && { extraHTTPHeaders: { 'x-test-build': 'baseline' } }) });
  if (seeded) await ctx.addInitScript(({ key, raw }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, raw);
  }, { key, raw: JSON.stringify(ledger) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (weak) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 20000, connectionType: 'cellular3g'
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
  return { ctx, page, errors };
}

async function openHoldings(page, seeded = true) {
  await page.evaluate(() => {
    const rows = document.getElementById('ledgerPositions');
    const start = performance.now();
    const observer = new MutationObserver(() => {
      window.holdingsMs = Math.round(performance.now() - start);
      observer.disconnect();
    });
    observer.observe(rows, { childList: true });
    document.querySelector('[data-page=plan]').click();
  });
  await page.getByText(seeded ? holding : '暂无符合条件的持仓', { exact: true }).first().waitFor({ timeout: 25000 });
  assert.equal(await page.locator('#ledgerMetrics strong').first().innerText(), seeded ? '1,234.50' : '—');
  return page.evaluate(() => holdingsMs);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = published || 'http://127.0.0.1:' + server.address().port + '/MagicCycle/';
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    const metrics = {};
    if (baseline && !published) {
      const old = await profile(browser, url, { weak: true, before: true });
      metrics.baselineMs = await openHoldings(old.page);
      await old.ctx.close();
    }
    const first = await profile(browser, url, { seeded: false, weak: true });
    const initialRequests = [];
    first.page.on('request', req => initialRequests.push(req.url()));
    metrics.firstVisitMs = await openHoldings(first.page, false);
    await first.page.locator('#ledgerCurve [data-curve]').first().waitFor();
    assert.deepEqual(initialRequests.filter(url => optional.test(url)), []);
    assert.deepEqual(first.errors, []);
    await first.ctx.close();

    const cold = await profile(browser, url, { weak: true });
    metrics.coldCacheMs = await openHoldings(cold.page);
    const market = await cold.page.waitForFunction(allowFallback => {
      if (localStorage.getItem('xingxun_personal_v1_unit_nav_checked')) return 'updated';
      if (allowFallback && document.getElementById('ledgerMarketStatus').textContent.includes('沿用本机已有数据')) return 'local fallback';
    }, Boolean(published));
    metrics.marketRefresh = await market.jsonValue();
    await cold.page.waitForFunction(() => document.querySelector('#ledgerMetrics').textContent.includes('10.00%'));
    assert.deepEqual(cold.errors, []);
    if (metrics.baselineMs) assert.ok(metrics.coldCacheMs < metrics.baselineMs / 2, JSON.stringify(metrics));
    const marketPath = 'market_nav.json', downloads = requests.get(marketPath);
    await cold.page.reload({ waitUntil: 'domcontentloaded' });
    metrics.warmCacheMs = await openHoldings(cold.page);
    await cold.page.locator('#ledgerCurve [data-curve]').first().waitFor();
    if (!published) assert.equal(requests.get(marketPath), downloads);
    assert.deepEqual(await cold.page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), ledger);
    await cold.ctx.close();

    if (!published) {
      failureMode = 'optional';
      const partial = await profile(browser, url);
      await openHoldings(partial.page);
      await partial.page.locator('#ledgerMarketStatus').getByText(/沿用本机已有数据/).waitFor();
      const retry = partial.page.locator('#ledgerCurve').getByRole('button', { name: '重新加载' });
      await retry.waitFor();
      assert.deepEqual(partial.errors, []);
      failureMode = '';
      await retry.click();
      await partial.page.locator('#ledgerCurve [data-curve]').first().waitFor();
      await partial.ctx.close();

      failureMode = 'runtime';
      const failed = await profile(browser, url);
      await failed.page.locator('[data-page=plan]').click();
      const retryRuntime = failed.page.locator('#ledgerLoadStatus').getByRole('button', { name: '重新加载' });
      await retryRuntime.waitFor();
      failureMode = '';
      await retryRuntime.click();
      await failed.page.getByText(holding, { exact: true }).waitFor();
      await failed.ctx.close();
    }

    if (!published) failureMode = 'stall-prefetch';
    const offline = await profile(browser, url, { sw: 'allow' });
    await openHoldings(offline.page);
    await offline.page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: published ? 90000 : 20000 });
    await offline.ctx.setOffline(true);
    await offline.page.reload({ waitUntil: 'domcontentloaded' });
    metrics.offlineMs = await openHoldings(offline.page);
    await offline.page.locator('#ledgerCurve [data-curve]').first().waitFor();
    assert.deepEqual(offline.errors, []);
    console.log(JSON.stringify(metrics));
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
