/* Screenshots and OCR text remain in memory. Only checked records reach the merge preview. */
(() => {
  const dateOf=s=>{
    const dates=[...s.matchAll(/\b(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?/g)].map(m=>[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-'));
    return new Set(dates).size===1?dates[0]:'';
  };
  const codeOf=line=>line.match(/(?:基金代码|产品代码|证券代码)\s*[:：]?\s*(\d{6})(?![\d.])/)?.[1]||line.match(/^\s*(\d{6})\s*$/)?.[1]||'';
  function platformRows(lines,filename){
    const plain=lines.map(s=>s.replace(/\s/g,''));
    const heading=plain.join('\n');
    const code=filename.match(/^(\d{6})(?:[-_]\d+)?\./)?.[1]||'';
    const timestamp=s=>s.match(/(20\d{2}-\d{2}-\d{2})\s*([012]\d:[0-5]\d:[0-5]\d)/);
    const priceText=s=>s.match(/(?<![\d.,])[+−-]?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})元/)?.[1]?.replace(/,/g,'')||'';
    const fundName=s=>s.replace(/^[“”"'|:：·]+/,'').replace(/[“”"'|]+$/,'').replace(/详情$/,'');
    const isWx=/腾讯理财通|买入成功|取出成功|定投成功|分红到账|所有月份/.test(heading);
    if(/清仓记录详情/.test(heading)&&/金额\/份额/.test(heading)){
      const rows=[];
      for(let i=plain.findIndex(s=>s.includes('金额/份额'))+1;i<plain.length-1;i++){
        const cells=lines[i].split(/\s+/),action=cells[0];
        if(!['买入','卖出','转换'].includes(action))continue;
        const dates=lines[i+1].match(/(?<!\d)20\d{2}-\d{2}-\d{2}/g)||[];
        const direction=action==='转换'?(/转换自/.test(plain[i-1])?'switchIn':/转换至/.test(plain[i-1])?'switchOut':''):action==='买入'?'buy':'sell';
        if(!direction)continue;
        const q=lines[i+1].match(/(?<![\d.-])([\d,]+\.\d+)\s*份/);
        rows.push({type:'trade',channel:'支付宝',code,name:'',side:direction,date:dates.length===2?dates[1]:'',amount:/^[\d,]+\.\d{2}$/.test(cells.at(-1))?cells.at(-1).replace(/,/g,''):'',
          price:cells.length>=3&&/^\d+\.\d+$/.test(cells[1])?cells[1]:'',quantity:q?.[1]?.replace(/,/g,'')||''});
      }
      if(rows.length)return rows;
    }
    if(/交易记录|交易明细/.test(heading)&&!/清仓记录详情/.test(heading)){
      const starts=plain.flatMap((s,i)=>/^(买入|卖出|取出|定投|分红)(?!成功|到账|计划|方式|失败|到)/.test(s)&&s.length>2?[i]:[]);
      const rows=[];
      for(const [j,i] of starts.entries()){
        const block=plain.slice(i,starts[j+1]),first=block[0],kind=first.match(/^(买入|卖出|取出|定投|分红)/)[0];
        if(/失败|已撤单|已撤销|待确认|处理中/.test(block.join('')))continue;
        if(isWx&&!/成功|分红到账/.test(block.join('')))continue;
        if(!isWx&&!first.includes('基金'))continue;
        const when=timestamp(block.join('\n')),amount=priceText(first);
        const raw=first.slice(kind.length).replace(/^.*?基金[|丨]/,'').replace(/[+−-]?[\d,.]+元.*$/,'');
        let name=fundName(raw);
        if(!isWx)name=fundName(plain.find(s=>s.endsWith('详情')&&s.length>3)||name);
        rows.push({type:'trade',side:['取出','卖出'].includes(kind)?'sell':kind==='分红'?'dividend':'buy',channel:isWx?'微信':'支付宝',name,code,
          date:when?.[1]||'',channelTime:when?when[1]+' '+when[2]:'',amount,method:kind,dividendMode:kind==='分红'&&/再投/.test(block.join(''))?'reinvest':''});
      }
      if(rows.length||isWx&&starts.length)return rows;
    }
    if(/我的持有/.test(heading)&&/昨日收益|持有收益/.test(heading)){
      const rows=[];
      for(const line of lines){
        const m=line.match(/^(.+?)\s+([\d,]+\.\d{2})\s+([+−-][\d,]+\.\d{2})\s*$/);
        if(m&&/[\u4e00-\u9fff]/.test(m[1]))rows.push({type:'holding',channel:'支付宝',name:fundName(m[1].replace(/\s/g,'')),value:m[2].replace(/,/g,''),reportedPnl:m[3].replace('−','-'),date:''});
      }
      if(rows.length)return rows;
    }
    if(/持有资产|腾讯腾安/.test(heading)&&/持仓成本/.test(heading)){
      const a=plain.findIndex(s=>s.includes('持有资产')),k=plain.findIndex(s=>s.includes('持仓成本')&&s.includes('持仓收益'));
      const numbers=k>=0?lines[k+1]?.match(/[+−-]?[\d,]+\.\d{2}(?!\d)/g):null;
      return [{type:'holding',channel:'微信',code,name:plain.find(s=>s.endsWith('A详情')||s.endsWith('C详情'))?.replace(/详情$/,'')||'',
        value:/^[\d,]+\.\d{2}$/.test(plain[a+1])?plain[a+1].replace(/,/g,''):'',cost:numbers?.[0]?.replace(/,/g,'')||'',reportedPnl:numbers?.[1]?.replace('−','-')||'',date:''}];
    }
    if(/资产明细/.test(heading)&&/持有金额/.test(heading)){
      const rows=[];
      for(let i=1;i<plain.length-1;i++){
        if(!/^持有金额.*持仓收益/.test(plain[i]))continue;
        const numbers=lines[i+1].match(/[+−-]?[\d,]+\.\d{2}(?!\d)/g)||[];
        rows.push({type:'holding',channel:'微信',code:'',name:fundName(plain[i-1]),value:numbers[0]?.replace(/,/g,'')||'',
          reportedPnl:numbers.length===3?numbers[1].replace('−','-').replace(/,/g,''):'',date:''});
      }
      if(rows.length)return rows;
    }
    if(/资产详情/.test(heading)&&/持有收益/.test(heading)){
      const risk=plain.findIndex(s=>/\d{6}.*风险/.test(s)),amount=plain.findIndex(s=>/^金额\(元\)/.test(s));
      const k=plain.findIndex(s=>s.includes('昨日收益')&&s.includes('持有收益'));
      const returns=k<0?[]:lines[k+1]?.match(/[+−-][\d,]+\.\d{2}(?![\d%])/g)||[];
      return [{type:'holding',channel:'支付宝',code:(risk>=0?plain[risk].match(/\d{6}/)?.[0]:null)||code,name:risk>0?fundName(plain[risk-1]):'',
        value:amount>=0&&/^[\d,]+\.\d{2}$/.test(plain[amount+1])?plain[amount+1].replace(/,/g,''):'',reportedPnl:returns.length===2?returns[1].replace('−','-'):'',date:''}];
    }
    return null;
  }
  function parse(text,filename=''){
    const lines=text.normalize('NFKC').split(/\n/).map(s=>s.replace(/\s+(?=[\u3400-\u9fff])/g,'').trim()).filter(Boolean);
    const platform=platformRows(lines,filename);if(platform)return platform;
    const heading=lines.join(' '),channel=/支付宝/.test(heading)?'支付宝':/微信|理财通/.test(heading)?'微信':'';
    if(/清仓记录详情/.test(heading)){
      const dates=heading.match(/(20\d\d-\d\d-\d\d)\s*[.…·~至—-]+\s*(20\d\d-\d\d-\d\d)/);
      if(dates){
        const totals=heading.match(/清仓收益\s*\/\s*率\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*%/);
        const subscribed=heading.match(/申购金额\s*([\d.]+)\s*元/)?.[1];
        const rate=totals?.[2];
        const plausible=rate!=null&&(!Number(subscribed)||Math.abs(Number(totals[1])/Number(subscribed)*100-Number(rate))<0.05);
        const name=lines.find(line=>!line.includes('记录详情')&&line.endsWith('详情'))?.replace(/\s*详情$/,'').replace(/\s+([A-Z])$/,'$1').trim()||'';
        return [{type:'cycle',channel,code:filename.match(/^(\d{6})[-_]\d+\./)?.[1]||'',name,startDate:dates[1],date:dates[2],reportedPnl:totals?String(Number(totals[1])):'',returnPct:plausible?String(Number(rate)):''}];
      }
    }
    const marker=lines.flatMap((line,i)=>codeOf(line)?[i]:[]);
    const segments=marker.length>1?marker.map((v,i)=>lines.slice(i===0?0:v,marker[i+1]).join('\n')):[lines.join('\n')];
    return segments.map(s=>{
      const digits='([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]+)?)';
      const number=label=>{const m=s.match(new RegExp('(?:'+label+')\\s*(?:[（(](?:元|份)[)）])?\\s*[:：]?\\s*[¥￥]?\\s*'+digits+'(?![\\d.,]|\\s*[%万亿])'));return m?.[1]?.replace(/,/g,'')??'';};
      const closed=/已清仓|历史清仓/.test(s),holding=/持有金额|持仓市值|持有份额|持仓份额/.test(s);
      const confirmed=/已成交|确认成功|交易成功|买入成功|卖出成功|赎回成功|成交金额|确认份额|分红到账|红利再投成功/.test(s)&&!/待确认|确认中|已撤销|已撤单|失败/.test(s);
      const side=/分红到账|现金分红|红利再投/.test(s)?'dividend':/卖出|赎回|取出/.test(s)?'sell':/买入|申购|定投/.test(s)?'buy':'';
      const type=confirmed&&side&&!holding?'trade':(closed||holding)&&!confirmed?'holding':'';
      return {type,channel,side,dividendMode:/红利再投/.test(s)?'reinvest':side==='dividend'?'cash':'',cost:number('持仓成本|持有成本'),date:dateOf(s),code:s.split('\n').map(codeOf).find(Boolean)||'',
        name:s.match(/(?:产品名称|基金名称)\s*[:：]?\s*([^\n]+)/)?.[1]||'',
        quantity:number('持有份额|持仓份额|成交份额|确认份额|再投份额')||(closed&&type==='holding'?'0':''),
        amount:number('成交金额|确认金额|实付金额|实际到账|分红金额'),value:number('持有金额|持仓市值'),
        reportedPnl:s.match(/(?:持有盈亏|持仓盈亏|持仓收益|持有收益)\s*(?:[（(]元[）)])?\s*[:：]?\s*([+-]?[\d,]+(?:\.\d+)?)(?![\d.,]|\s*[%万亿])/)?.[1]?.replace(/,/g,'')||'',price:number('成交净值|确认净值|单位净值'),order:s.match(/(?:订单号|交易单号|流水号)\s*[:：]?\s*([A-Za-z0-9-]+)/)?.[1]||''};
    });
  }
  if(typeof module!=='undefined')module.exports={parse};
  if(typeof window==='undefined')return;
  const {esc,preview,status}=window.XingxunWorkspace, $=id=>document.getElementById(id);
  const base=new URL(document.querySelector('[data-ocr-base]')?.dataset.ocrBase||'./ocr/',document.baseURI);
  let library;
  function init(){
    if(!library)library=new Promise((res,rej)=>{
      const script=document.createElement('script');script.src=new URL('tesseract.min.js',base);script.onload=res;script.onerror=()=>rej(Error('识别组件加载失败'));document.head.append(script);
    }).catch(e=>{library=null;throw e;});return library;
  }
  let urls=[];
  function close(){urls.forEach(URL.revokeObjectURL);urls=[];$('ledgerScan').replaceChildren();$('ledgerScan').hidden=true;}
  window.addEventListener('ledger-committed',close);
  const labels={method:'交易方式',cost:'持仓总成本（元）',channelTime:'平台时间（含时分秒）',startDate:'持有起日',returnPct:'清仓收益率（%）',postPct:'清仓后涨跌幅（%）',date:'数据日期',channel:'渠道 / 账户',code:'产品代码（如有）',name:'产品名称',quantity:'份额',value:'持仓市值（元）',amount:'成交金额（元）',price:'单位净值',order:'渠道订单号',flowFrom:'资金流区间起日',flow:'期末外部净入金（元）',reportedPnl:'渠道列示盈亏（元）'};
  function addRow(section,d){
    const row=document.createElement('fieldset');row.innerHTML='<legend>待核对记录</legend><div class="ledger-fields"><label>记录类型<select name="type"><option value="">请选择</option><option value="cycle">已清仓持有周期</option><option value="equity">完整投资账户估值</option><option value="holding">持仓快照</option><option value="closed">已清仓快照</option><option value="buy">实际买入</option><option value="sell">实际卖出</option><option value="switchIn">转换入</option><option value="switchOut">转换出</option><option value="dividend">现金分红</option><option value="reinvest">红利再投</option></select></label>'+Object.entries(labels).map(([k,v])=>'<label>'+v+'<input name="'+k+'" '+(['flowFrom','date','startDate'].includes(k)?'type="date"':['flow','reportedPnl','returnPct','postPct'].includes(k)?'type="number" step="any"':['quantity','value','price','amount','cost'].includes(k)?'type="number" min="0" step="any"':'type="text"')+' value="'+esc(typeof d[k]==='string'&&d[k].startsWith('+')?d[k].slice(1):d[k])+'"></label>').join('')+'</div><label data-opening><input type="checkbox" name="opening"> 确认为从零持仓开始买入</label><label data-exit><input type="checkbox" name="fullExit"> 确认本笔为全部赎回</label><button class="link-button" type="button">移除此条</button>';
    const kind=row.querySelector('select');
    kind.value=d.type==='trade'?(d.dividendMode==='reinvest'?'reinvest':d.side):d.type==='holding'&&d.quantity==='0'?'closed':d.type||'';
    function update(){
      const trade=['buy','sell','switchIn','switchOut','dividend','reinvest'].includes(kind.value);
      row.querySelector('[name=cost]').parentElement.hidden=kind.value!=='holding';
      row.querySelector('[name=channelTime]').parentElement.hidden=!trade;
      row.querySelector('[name=method]').parentElement.hidden=!trade;
      row.querySelector('[data-exit]').hidden=kind.value!=='sell';
      for(const k of ['order','amount','value','quantity'])row.querySelector('[name="'+k+'"]').parentElement.hidden=k==='value'?trade:k==='quantity'?kind.value==='closed':!trade;
      const equity=kind.value==='equity';
      row.querySelector('[name=reportedPnl]').parentElement.hidden=equity||trade;
      for(const k of ['channel','code','name','price'])row.querySelector('[name="'+k+'"]').parentElement.hidden=equity;
      for(const k of ['flowFrom','flow'])row.querySelector('[name='+k+']').parentElement.hidden=!equity;
      row.querySelector('[name=value]').parentElement.firstChild.textContent=equity?'全账户期末总值（含现金，元）':'持仓市值（元）';
      if(equity)row.querySelector('[name=quantity]').parentElement.hidden=true;
      const cycle=kind.value==='cycle';
      for(const k of ['startDate','returnPct','postPct'])row.querySelector('[name='+k+']').parentElement.hidden=!cycle;
      if(cycle)for(const k of ['quantity','value','price'])row.querySelector('[name='+k+']').parentElement.hidden=true;
      row.querySelector('[data-opening]').hidden=kind.value!=='buy';
    }
    kind.onchange=update;update();row.querySelector('button').onclick=()=>row.remove();section.append(row);
  }
  async function readableImage(file){
    let bitmap,sourceUrl;
    if(typeof createImageBitmap==='function')bitmap=await createImageBitmap(file);
    else{
      bitmap=new Image();sourceUrl=URL.createObjectURL(file);bitmap.src=sourceUrl;
      try{await bitmap.decode();}finally{URL.revokeObjectURL(sourceUrl);}
    }
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1800/bitmap.width);
    canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;
    for(let y=0;y<canvas.height;y++){
      const line=y*canvas.width*4;
      let blue=0,samples=0;
      for(let x=0;x<canvas.width;x+=12){
        const i=line+x*4;samples++;
        if(data[i+2]>data[i]+65&&data[i+2]>data[i+1]+35)blue++;
      }
      const inverse=blue>samples*.55;
      for(let i=line;i<line+canvas.width*4;i+=4){
        const ink=Math.min(data[i],data[i+1],data[i+2]);
        const gray=Math.max(0,Math.min(255,inverse?(235-data[i])*2:(ink-150)*3));
        data[i]=data[i+1]=data[i+2]=gray;
      }
    }
    ctx.putImageData(pixels,0,0);return canvas;
  }
  function exactNameCode(name){
    const normal=s=>String(s||'').normalize('NFKC').replace(/\s/g,'');
    const matches=new Set();
    for(const [c,n] of Object.entries(window.WORKSPACE_DATA?.fund_names||{}))if(normal(n)===normal(name))matches.add(c);
    for(const r of window.XingxunWorkspace.load().records)if(/^\d{6}$/.test(r.code)&&normal(r.name)===normal(name))matches.add(r.code);
    return matches.size===1?[...matches][0]:'';
  }
  async function checkNumbers(rows,data,canvas,worker){
    const lines=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines));
    const text=l=>l.text.replace(/\s/g,'');
    async function cell(x1,x2,y1,y2){
      const sx=Math.max(0,Math.floor(canvas.width*x1)),sy=Math.max(0,Math.floor(y1));
      const width=Math.min(Math.ceil(canvas.width*x2)-sx,canvas.width-sx),height=Math.min(Math.ceil(y2)-sy,canvas.height-sy);
      if(height<3||width<3)return '';
      const crop=document.createElement('canvas');crop.width=width+24;crop.height=height+24;
      const ctx=crop.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,crop.width,crop.height);
      ctx.drawImage(canvas,sx,sy,width,height,12,12,width,height);
      const result=await worker.recognize(crop);
      const m=result.data.text.trim().match(/^(?:[^\d.,+−-]*)?([+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?:[^\d.,]*)$/);
      return m?m[1].replace(/,/g,'').replace('−','-'):'';
    }
    if(rows[0]?.type==='holding'&&rows[0].channel==='支付宝'&&lines.some(l=>text(l).includes('我的持有'))){
      for(const row of rows){
        const l=lines.find(l=>text(l).startsWith(row.name));
        if(!l)continue;
        const value=await cell(.48,.72,l.bbox.y0-4,l.bbox.y1+4),pnl=await cell(.76,.99,l.bbox.y0-4,l.bbox.y1+4);
        if(value)row.value=Number(value)===Number(row.value)?value:'';
        if(pnl&&Number(pnl)!==Number(row.reportedPnl))row.reportedPnl='';
      }
    }else if(rows[0]?.type==='holding'&&rows[0].channel==='支付宝'){
      const a=lines.find(l=>/^金额[（(]元/.test(text(l))),b=lines.find(l=>/昨日收益.*持有收益/.test(text(l)));
      if(a&&b&&b.bbox.y0>a.bbox.y1){
        const value=await cell(.15,.85,a.bbox.y1+1,b.bbox.y0-3);
        if(value)rows[0].value=value;
      }
    }else if(rows[0]?.type==='holding'&&rows[0].channel==='微信'){
      if(lines.some(l=>text(l).includes('持仓成本'))){
        const a=lines.find(l=>/持有资产/.test(text(l))),b=lines.find(l=>/^昨日/.test(text(l)));
        if(b){
          const top=a?a.bbox.y1+1:b.bbox.y0-3.5*(b.bbox.y1-b.bbox.y0);
          const value=await cell(.2,.8,top,b.bbox.y0-2);
          if(value)rows[0].value=value;
        }
        const r=rows[0];
        if(r.cost&&r.value&&r.reportedPnl&&Math.abs(Number(r.cost)+Number(r.reportedPnl)-Number(r.value))>.011)r.reportedPnl='';
        return;
      }
      const labels=lines.filter(l=>/^持有金额.*持仓收益/.test(text(l)));
      for(const [i,label] of labels.entries()){
        const row=rows[i];if(!row)continue;
        const h=label.bbox.y1-label.bbox.y0,top=label.bbox.y1+1,bottom=top+h*2.3;
        const value=await cell(.04,.35,top,bottom),pnl=await cell(.36,.66,top,bottom);
        if(value)row.value=value;
        if(pnl)row.reportedPnl=row.reportedPnl&&Number(row.reportedPnl)!==Number(pnl)?'':pnl;
      }
    }else if(rows.every(r=>r.type==='trade')&&!lines.some(l=>text(l).includes('金额/份额'))){
      const candidates=lines.filter(l=>/^(买入|卖出|取出|分红|定投)/.test(text(l))&&/元/.test(text(l)));
      // A skipped failed/pending order must never shift amounts onto another row.
      if(candidates.length!==rows.length)return;
      for(const [i,l] of candidates.entries()){
        const symbols=l.words.flatMap(w=>w.symbols||[]),unit=symbols.findLast(s=>s.text==='元');
        const edge=unit?.bbox.x0??l.bbox.x1-(l.bbox.y1-l.bbox.y0)*.92;
        const alternate=await cell(.65,edge/canvas.width,l.bbox.y0-5,l.bbox.y1+5);
        if(alternate){const n=Math.abs(Number(alternate));rows[i].amount=rows[i].amount&&Number(rows[i].amount)!==n?'':n.toFixed(2);}
      }
    }
  }
  async function scan(files){
    close();$('ledgerPreview').hidden=true;
    const box=$('ledgerScan');box.hidden=false;
    box.innerHTML='<h3>核对截图</h3><p data-progress role="status"></p><div data-list></div><div class="actions"><button class="btn" data-preview disabled>预览入账</button><button class="btn gray" data-close disabled>取消</button></div>';
    box.scrollIntoView();const list=box.querySelector('[data-list]'),progress=box.querySelector('[data-progress]');
    let worker,digitWorker;
    try{
      progress.textContent='正在加载本地中文识别模型…';
      await init();worker=await Tesseract.createWorker('chi_sim',1,{workerPath:new URL('worker.min.js',base).href,corePath:new URL('tesseract-core-lstm.wasm.js',base).href,langPath:base.href,workerBlobURL:false});
      digitWorker=await Tesseract.createWorker('eng',1,{workerPath:new URL('worker.min.js',base).href,corePath:new URL('tesseract-core-lstm.wasm.js',base).href,langPath:base.href,workerBlobURL:false});
      await digitWorker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789.,+-'});
      for(const [i,file] of files.entries()){
        progress.textContent='正在识别 '+(i+1)+' / '+files.length;
        const entry=document.createElement('section'),url=URL.createObjectURL(file);urls.push(url);
        entry.innerHTML='<h4>'+esc(file.name)+'</h4><details><summary>查看原图与识别文字</summary><img style="max-width:100%" alt="渠道原图"><pre></pre></details><div data-rows></div><button class="link-button" type="button">添加本图中的记录</button>';
        entry.querySelector('img').src=url;list.append(entry);
        const rows=entry.querySelector('[data-rows]');
        entry.querySelector('button').onclick=()=>addRow(rows,{});
        try{
          const canvas=await readableImage(file);
          await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
          const {data}=await worker.recognize(canvas,{},{text:true,blocks:true});entry.querySelector('pre').textContent=data.text;
          const drafts=parse(data.text,file.name);
          await checkNumbers(drafts,data,canvas,digitWorker);
          if(!drafts.length)rows.textContent='未读到已确认的成交，可展开原图核对。';
          for(const d of drafts){
            if(!d.code&&d.name)d.code=exactNameCode(d.name);
            if(!d.name&&d.code)d.name=window.WORKSPACE_DATA?.fund_names?.[d.code]||'';
            addRow(rows,d);
          }
        }catch(e){entry.querySelector('pre').textContent='识别失败，请对照原图填写';addRow(rows,{});}
      }
      progress.textContent='请逐条核对。列表截图可添加多条记录；缺失字段留空。';
      box.querySelector('[data-preview]').disabled=false;
    }catch(e){progress.textContent='本地识别未完成：'+(e?.message||String(e));}
    finally{if(worker)await worker.terminate();if(digitWorker)await digitWorker.terminate();box.querySelector('[data-close]').disabled=false;}
    box.querySelector('[data-close]').onclick=()=>{close();$('ledgerPreview').hidden=true;};
    box.oninput=()=>$('ledgerPreview').hidden=true;
    box.onclick=e=>{if(e.target.closest('[data-rows] button,section>button'))$('ledgerPreview').hidden=true;};
    box.querySelector('[data-preview]').onclick=async()=>{try{
      const records=[];
      for(const row of list.querySelectorAll('fieldset')){
        const get=k=>row.querySelector('[name="'+k+'"]').value.trim(),kind=get('type');
        if(!kind)throw Error('请为每条记录选择类型');
        if(kind==='cycle'){
          const name=get('name'),code=get('code')||(name?'名称/'+name:'');
          const r={type:'cycle',channel:get('channel'),code,startDate:get('startDate'),date:get('date'),source:row.closest('section').querySelector('h4').textContent};
          if(name)r.name=name;
          r.id='cycle-'+JSON.stringify([r.channel,name||code,r.startDate,r.date]);
          if(get('reportedPnl')!=='')r.reportedPnl=Number(get('reportedPnl'));
          if(get('returnPct')!=='')r.reportedReturn=Number(get('returnPct'))/100;
          if(get('postPct')!=='')r.postExitReturn=Number(get('postPct'))/100;
          records.push(r);continue;
        }
        if(kind==='equity'){
          if(!get('value'))throw Error('请核对全账户期末总值');
          records.push({type:'equity',id:'equity-'+get('date'),date:get('date'),value:Number(get('value')),...(get('flow')!==''?{flow:Number(get('flow')),flowFrom:get('flowFrom')}:{})});continue;
        }
        const holding=['holding','closed'].includes(kind),r={type:holding?'holding':'trade',date:get('date'),channel:get('channel'),code:get('code')||(get('name')?'名称/'+get('name'):'')};
        if(get('name'))r.name=get('name');
        if(!holding){if(get('method'))r.method=get('method');r.side=kind==='reinvest'?'dividend':kind;if(r.side==='dividend')r.dividendMode=kind==='reinvest'?'reinvest':'cash';if(kind==='sell'&&row.querySelector('[name=fullExit]').checked)r.fullExit=true;if(get('channelTime'))r.channelTime=get('channelTime');if(get('order'))r.order=get('order');if(kind==='buy'&&row.querySelector('[name=opening]').checked)r.opening=true;}
        for(const k of holding?['quantity','value','price','reportedPnl','cost']:['quantity','amount','price'])if(get(k)!=='')r[k]=Number(get(k));
        if(kind==='closed'){r.quantity=0;if(r.value>0)throw Error('已清仓市值应为零或留空');}
        const identity=holding?[r.type,r.channel,r.code,r.date]:r.order?['order',r.channel,r.order]:[r.type,r.channel,r.code,r.channelTime||r.date,r.side,r.quantity,r.amount];
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
        r.id='ocr-'+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
        r.source=row.closest('section').querySelector('h4').textContent;
        records.push(r);
      }
      if(!records.length)throw Error('请至少保留一条记录');
      preview({...PersonalLedger.empty(),records});
    }catch(e){progress.textContent=e.message;status(e.message);}};
  }
  $('ledgerShots').onchange=async e=>{const input=e.target,files=[...input.files];input.value='';if(!files.length)return;input.disabled=true;try{await scan(files);}catch(e){status(e.message);}finally{input.disabled=false;}};
})();

