(() => {
  const kinds={live:'持有收益',combined:'累计收益',closed:'清仓收益'};
  const ranges={month:'近1月',quarter:'近3月',year:'近1年',all:'全部'};
  const dayMs=86400000, iso=t=>new Date(t).toISOString().slice(0,10);
  const amount=v=>(v>0?'+':'')+v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  let kind='combined',range='all';
  function startOfRange(end,n){
    const d=new Date(end),day=d.getUTCDate();
    d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-n);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(day,last));return d.getTime();
  }
  function buttons(key,options,active){
    return Object.entries(options).map(([v,label])=>'<button type="button" data-'+key+'="'+v+'" aria-pressed="'+(v===active)+'">'+label+'</button>').join('');
  }
  window.renderLedgerCurve=(root,curves)=>{
    function draw(){
      root.innerHTML='<div class="ledger-tabs" role="group" aria-label="收益曲线口径">'+buttons('curve',kinds,kind)+'</div><div data-chart></div>'+
        '<div class="curve-ranges" role="group" aria-label="时间范围">'+buttons('range',ranges,range)+'</div>';
      for(const b of root.querySelectorAll('[data-curve]'))b.onclick=()=>{kind=b.dataset.curve;draw();};
      for(const b of root.querySelectorAll('[data-range]'))b.onclick=()=>{range=b.dataset.range;draw();};
      const host=root.querySelector('[data-chart]'),all=curves[kind];
      if(!all.length){host.textContent='暂无可核对的收益记录';return;}
      const end=Math.max(...Object.values(curves).filter(a=>a.length).map(a=>Date.parse(a.at(-1).date)));
      const start=range==='all'?Date.parse(all[0].date):startOfRange(end,{month:1,quarter:3,year:12}[range]);
      const data=all.filter(p=>Date.parse(p.date)>=start&&Date.parse(p.date)<=end);
      // The closed book changes only at a recorded settlement. Its level at the
      // window boundary is known when the preceding entry is fully covered.
      if(kind==='closed'){
        const prior=all.findLast(p=>Date.parse(p.date)<start);
        if(prior&&!prior.partial&&prior.value!=null&&data[0]?.date!==iso(start))data.unshift({...prior,date:iso(start)});
        const last=data.at(-1);
        if(last&&last.date<iso(end)&&!last.partial&&last.value!=null)data.push({...last,date:iso(end)});
      }
      const values=data.filter(p=>p.value!=null);
      if(!values.length){host.textContent='该时段暂无可核对的收益记录';return;}
      const width=360,left=55,right=350,top=12,bottom=146;
      const lo=Math.min(0,...values.map(p=>p.value)),hi=Math.max(0,...values.map(p=>p.value));
      const raw=Math.max(.01,(hi-lo)/4),power=10**Math.floor(Math.log10(raw));
      const step=([1,2,2.5,5,10].find(n=>n*power>=raw)||10)*power;
      const min=Math.floor(lo/step)*step,max=Math.max(min+step,Math.ceil(hi/step)*step);
      const x=t=>left+(right-left)*(t-start)/(end-start||1);
      const y=v=>bottom-(bottom-top)*(v-min)/(max-min);
      const pathPos=p=>x(Date.parse(p.date)).toFixed(2)+' '+y(p.value).toFixed(2);
      let grid='';
      for(let i=0;i<=Math.round((max-min)/step);i++){
        const value=Number((min+i*step).toFixed(8)),yy=y(value);
        grid+='<path d="M '+left+' '+yy+' H '+right+'" stroke="'+(value===0?'#9daabd':'#e5e9ee')+'" '+(value===0?'stroke-dasharray="4 3"':'')+'/>'+
          '<text x="'+(left-6)+'" y="'+(yy+3.5)+'" text-anchor="end">'+new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2,notation:Math.abs(value)>=100000?'compact':'standard'}).format(value)+'</text>';
      }
      const dates=[...new Set([start,start+Math.round((end-start)/dayMs/2)*dayMs,end])];
      for(const t of dates){
        const anchor=t===start?'start':t===end?'end':'middle',label=iso(t);
        grid+='<text x="'+x(t)+'" y="164" text-anchor="'+anchor+'">'+(end-start>366*dayMs?label.slice(0,7):label.slice(5))+'</text>';
      }
      const segments=[];let segment=[];
      for(const p of data){
        const prev=segment.at(-1);
        const delta=prev?(Date.parse(p.date)-Date.parse(prev.date))/dayMs:0;
        const continuous=kind==='closed'||delta<=1||delta===3&&new Date(prev.date).getUTCDay()===5;
        if(p.value==null||p.mixedDates||prev?.mixedDates||!continuous||prev&&(prev.partial!==p.partial||p.partial&&prev.scope!==p.scope)){
          if(segment.length)segments.push(segment);segment=[];
        }
        if(p.value!=null)segment.push(p);
      }
      if(segment.length)segments.push(segment);
      let strokes='',partialStrokes='',areas='';
      for(const s of segments){
        const first=s[0],last=s.at(-1),xx=x(Date.parse(first.date));
        if(s.length===1){strokes+='M '+(xx-1.4)+' '+y(first.value)+' h 2.8 ';continue;}
        let line='M '+pathPos(first);
        for(const p of s.slice(1))line+=kind==='closed'?' H '+x(Date.parse(p.date))+' V '+y(p.value):' L '+pathPos(p);
        if(first.partial)partialStrokes+=line+' ';
        else strokes+=line+' ';
        areas+=line+' V '+y(0)+' H '+xx+' Z ';
      }
      host.innerHTML='<div class="curve-readout"><small>累计盈亏（元）</small><strong></strong><small data-evidence></small></div>'+
        '<svg viewBox="0 0 '+width+' 172" tabindex="0" role="group" aria-label="'+kinds[kind]+'累计盈亏，横轴为日期。左右方向键切换记录">'+
        '<defs><linearGradient id="ledgerSlope" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#92b9ec" stop-opacity=".39"/><stop offset="1" stop-color="#c7ddf8" stop-opacity=".13"/></linearGradient></defs>'+
        '<g fill="#667688" font-size="11">'+grid+'</g><path d="'+areas+'" fill="url(#ledgerSlope)"/><path d="'+strokes+'" fill="none" stroke="#245086" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round"/>'+
        '<path d="'+partialStrokes+'" fill="none" stroke="#5479a5" stroke-width="1.35" stroke-dasharray="3 2"/>'+
        '<g data-pointer visibility="hidden"><path data-v stroke="#647e9a" stroke-dasharray="3 3"/><g data-marker><path data-h stroke="#647e9a" stroke-dasharray="3 3"/><circle r="3.4" fill="#245086" stroke="white" stroke-width="1.5"/></g></g></svg>'+
        (partialStrokes?'<small>虚线仅计入当日可核对的部分。</small>':'');
      const svg=host.querySelector('svg'),pointer=svg.querySelector('[data-pointer]'),marker=svg.querySelector('[data-marker]'),dot=marker.querySelector('circle');
      const byDate=new Map(data.map(p=>[p.date,p]));let selected=null;
      function inspect(date,show){
        selected=date;
        let p=byDate.get(date);
        if(!p&&kind==='closed'){
          const last=data.findLast(item=>item.date<date);
          if(last&&!last.partial)p=last;
        }
        host.querySelector('strong').textContent=p?.value!=null?amount(p.value):'—';
        host.querySelector('strong').className=p?.value>0?'return-up':p?.value<0?'return-down':'';
        const flags=[p?.partial?'部分覆盖':'',p?.estimate?'估算':'',p?.mixedDates?'跨日汇总':''].filter(Boolean);
        host.querySelector('[data-evidence]').textContent=date+' · '+(p?.value==null?'数据缺失':flags.join(' · ')||'已记录');
        pointer.setAttribute('visibility',show?'visible':'hidden');
        const xx=x(Date.parse(date));pointer.querySelector('[data-v]').setAttribute('d','M '+xx+' '+top+' V '+bottom);
        marker.setAttribute('visibility',show&&p?.value!=null?'visible':'hidden');
        if(p?.value!=null){
          const yy=y(p.value);marker.querySelector('[data-h]').setAttribute('d','M '+left+' '+yy+' H '+right);
          dot.setAttribute('cx',xx);dot.setAttribute('cy',yy);
        }
      }
      function pick(e){
        const matrix=svg.getScreenCTM();if(!matrix)return;
        const xx=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()).x;
        const fraction=Math.max(0,Math.min(1,(xx-left)/(right-left)));
        inspect(iso(start+Math.round(fraction*(end-start)/dayMs)*dayMs),true);
      }
      svg.onpointerdown=e=>{svg.setPointerCapture(e.pointerId);pick(e);};
      svg.onpointermove=e=>{if(e.buttons||e.pointerType==='mouse')pick(e);};
      svg.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();
        const next=e.key==='Home'?data[0]:e.key==='End'?data.at(-1):e.key==='ArrowLeft'?data.findLast(p=>p.date<selected):data.find(p=>p.date>selected);
        if(next)inspect(next.date,true);
      };
      inspect(data.at(-1).date,false);
    }
    draw();
  };
})();
