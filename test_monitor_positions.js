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

const {sectorAdvice}=require('./monitor_positions');
const dates=['2026-12-03','2026-12-04','2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11'];
const flat=[{code:'024418',closed:true,quantity:0}], half=[{code:'024418',closed:false,quantity:1}];
const flags={entry_if_flat:true,exit_if_held:false,codes:['588170','024418'],sessions:dates};
const signal=(f=flags,rows=[],p=flat,pending=[])=>sectorAdvice(f,rows,p,pending)[0];
assert.equal(signal(), 'buy');
assert.equal(signal(flags,[],[]), null);
assert.equal(signal(flags,[],half), 'watch');
assert.equal(signal(flags,[],flat,[{code:'024418'}]), 'watch');
const sell={code:'024418',type:'trade',side:'sell',confirmedDate:'2026-12-08',fullExit:true};
assert.equal(signal(flags,[sell]), 'watch');
assert.equal(signal(flags,[{...sell,confirmedDate:'2026-12-07'}]), 'buy');
const exit={...flags,entry_if_flat:false,exit_if_held:true};
assert.equal(signal(exit,[],half), 'exit');
assert.equal(signal(exit,[],flat), 'watch');
assert.equal(signal(exit,[],half,[{code:'024418'}]), 'watch');
