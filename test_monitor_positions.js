const assert=require('node:assert/strict');
const {estimate,fifo,rate}=require('./monitor_positions');
const p={quantity:100,cost:1000,code:'000015'},lots=[{q:100,date:'2026-10-01'}];
for(const [nav,label] of [[9.99,'接近回本'],[10,'已经回本'],[10.0099,'盈利退出'],[10.01,'盈利退出']]){
  assert.ok(estimate(p,lots,nav,'2026-12-01').label.startsWith(nav===10.0099?'已经回本':label));
}
assert.equal(estimate(p,lots,10,'2026-12-01').target,10.01);
assert.equal(rate('000015',29),.001);
assert.equal(rate('000015',30),0);
assert.equal(estimate(p,null,10,'2026-12-01'),null);
assert.deepEqual(fifo([{type:'trade',side:'buy',quantity:100,date:'2026-11-01'},{type:'trade',side:'sell',fullExit:true,date:'2026-11-15'}],{quantity:0}),[]);
