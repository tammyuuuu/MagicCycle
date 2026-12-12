// Same accounting code as the workspace, with data passed only within this browser.
self.onmessage=({data:{records,prices}})=>{
  const curves=self.PersonalLedger.profitCurves(records,code=>prices.get(code)||[]);
  self.postMessage({curves,summary:self.PersonalLedger.accountHistories(records).at(-1)??{}});
};
