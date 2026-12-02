const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('purchase_monitor.js','utf8');
const host={dataset:{fees:JSON.stringify({'022525':{period:'满30天'}})},querySelector(){return null;}};
const rows=['021000','019441','022525','161130','050025'].map(code=>({
 code,index:code==='050025'?'标普500':'纳指100',name:code,management_pct:.5,custody_pct:.1,service_pct:.2,
 purchase_status:'暂停申购',terms_as_of:'2026-12-02',quota:{direct_limit:'200',retail_limit:'500'}
}));
vm.runInNewContext(source,{window:{FUND_ACCESS_MONITOR:{rows}},document:{getElementById:id=>id==='nasdaqAlternatives'?host:null}});
for(const code of ['019441','022525','161130'])assert.ok(host.innerHTML.includes(code));
for(const forbidden of ['021000','050025','直销','代销','额度 500'])assert.ok(!host.innerHTML.includes(forbidden));
for(const required of ['支付宝额度待确认','微信额度待确认','综合年费率 0.80%','满30天','暂停申购'])assert.ok(host.innerHTML.includes(required));
assert.ok(!host.innerHTML.includes('<details open'));
console.log('Nasdaq alternatives, channel limits, fees and collapsed state passed');
