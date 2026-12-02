const assert=require('node:assert/strict');
const {estimate,fifo,rate}=require('./monitor_positions');
const p={quantity:100,cost:1000,code:'000015'},lots=[{q:100,date:'2026-10-01'}];
for(const [nav,label] of [[9.9899,'继续等待'],[9.99,'接近回本'],[9.9999,'接近回本'],[10,'已经回本'],[10.0001,'盈利退出'],[10.0099,'盈利退出']]){
  assert.equal(estimate(p,lots,nav,'2026-12-01').label,label);
}
assert.equal(estimate(p,lots,10,'2026-12-01').even,10);
assert.equal(estimate(p,lots,10.0001,'2026-12-01',()=>.001).label,'接近回本');
assert.equal(rate('000015',29),.001);
assert.equal(rate('000015',30),0);
assert.equal(estimate(p,null,10,'2026-12-01'),null);
assert.deepEqual(fifo([{type:'trade',side:'buy',quantity:100,date:'2026-11-01'},{type:'trade',side:'sell',fullExit:true,date:'2026-11-15'}],{quantity:0}),[]);
