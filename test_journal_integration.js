const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(){
 const nodes=new Map(),storage=new Map(),handlers={},defaults={journalDate:'2026-01-02',journalCode:'000015',journalName:'债',journalType:'broad_etf',journalAction:'买入',journalAmount:'1000',journalQuantity:'',journalPrice:'',journalTradeStatus:'submitted',journalFee:'',journalConfirmDate:'',journalResolvedDate:'',journalReason:'',journalNote:'',journalSellPercent:'',journalFilter:''};
 function element(id){if(!nodes.has(id))nodes.set(id,{value:defaults[id]||'',textContent:'',innerHTML:'',disabled:false,addEventListener:(n,f)=>{handlers[id+':'+n]=f;},reset(){for(const [k,v] of Object.entries(defaults))element(k).value=v;},classList:{toggle(){}},querySelectorAll(sel){if(id!=='journalList')return [];if(!['[data-journal-edit]','[data-journal-delete]'].includes(sel))return [];const mode=sel.includes('-edit')?'Edit':'Delete',rows=ctx.XingxunStore.journal();return rows.map(row=>{const key='button'+mode+row.id;if(!nodes.has(key))nodes.set(key,{dataset:{['journal'+mode]:row.id}});return nodes.get(key);});}});return nodes.get(id);}
 const ctx={Intl,Date,console,crypto:require('node:crypto').webcrypto,Event:class{constructor(type){this.type=type;}},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:element},confirm:()=>true,dispatchEvent(){}};ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(fs.readFileSync('portfolio_store.js','utf8'),ctx);ctx.XingxunStore.initializeLedger({date:'2026-01-01',cash:2000,positions:[]});vm.runInContext(fs.readFileSync('archive/legacy_ui/investment_tools.js','utf8'),ctx);
 function submit(){element('journalDate').value='2026-01-02';handlers['diaryForm:submit']({preventDefault(){}});}
 return {ctx,S:ctx.XingxunStore,element,submit,nodes,storage};
}
test('journal submit, edit confirmation and delete update same authoritative ledger',()=>{const {S,element,submit,nodes}=setup();submit();assert.equal(S.journal().length,1);assert.equal(S.profile().positions.length,0);assert.equal(S.profile().frozenCash,1000);const id=S.journal()[0].id;nodes.get('buttonEdit'+id).onclick();element('journalTradeStatus').value='confirmed';element('journalConfirmDate').value='2026-01-05';element('journalQuantity').value='999';element('journalFee').value='1';submit();assert.equal(S.journal().length,1);assert.equal(S.profile().positions[0].shares,999);assert.equal(S.profile().frozenCash,0);nodes.get('buttonDelete'+id).onclick();assert.equal(S.profile().poolCash,2000);assert.equal(S.profile().positions.length,0);});
test('invalid confirmation leaves both diary and ledger unchanged',()=>{const {S,element,submit}=setup();element('journalTradeStatus').value='confirmed';element('journalConfirmDate').value='2026-01-05';submit();assert.equal(S.journal().length,0);assert.equal(S.profile().poolCash,2000);assert.match(element('journalStatus').textContent,/份额/);});
test('workspace loads the personal ledger before its UI and keeps strategy accounting separate',()=>{
 const text=fs.readFileSync('correlation_data.py','utf8').split('def static_investment_scripts')[0];
 assert.ok(text.includes("'personal_ledger.js'"));
 assert.ok(text.indexOf("'personal_ledger.js'")<text.indexOf("'ledger_ui.js'"));
 assert.ok(!text.includes("'investment_workspace.js'"));
 assert.ok(!text.includes("'investment_tools.js'"));
});
