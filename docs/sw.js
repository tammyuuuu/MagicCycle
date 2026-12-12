/* Generated release changes whenever exported content changes. */
const RELEASE = '6461b81c96215c49f211';
let installedFiles=0;
const CACHE = 'magiccycle-pwa-' + RELEASE;
const ROOT = new URL('./', self.location.href);
const PAGE = new URL('index.html', ROOT).href;
self.addEventListener('install', event => {
 event.waitUntil((async()=>{
  const response=await fetch(new URL('pwa-manifest.json?release='+RELEASE,ROOT),{cache:'no-store'});
  if(!response.ok)throw Error('Offline manifest unavailable');
  const manifest=await response.json();
  if(manifest.version!==RELEASE)throw Error('Deployment still publishing; retain previous version');
  const cache=await caches.open(CACHE);
  const previous=(await caches.keys()).filter(k=>k.startsWith('magiccycle-pwa-')&&k!==CACHE).reverse();
  async function matches(response,hash){
   const bytes=await response.clone().arrayBuffer();
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')===hash;
  }
  const essential=[],optional=[];
  for(const path of manifest.files){
   const heavy=path.startsWith('ocr/')||/^assets\/(account-data|fund-names|research|strategy-lab)\./.test(path);
   (heavy?optional:essential).push(path);
  }
  async function populate(files,deadline){for(const path of files){
   const lazyAsset=deadline!==undefined;
   if(lazyAsset&&Date.now()>=deadline)return;
   const request=new Request(new URL(path,ROOT),{cache:'reload'});
   let response;
   // Keep existing offline resources whenever their release hashes still match.
   if(path.startsWith('ocr/')||path.startsWith('icons/')||path.startsWith('assets/'))for(const name of previous){
    const saved=await (await caches.open(name)).match(request);
    if(saved&&await matches(saved,manifest.hashes[path])){response=saved;break;}
   }
   if(!response){
    const url=new URL(request.url);url.searchParams.set('release',RELEASE);
    const immutable=lazyAsset||/^assets\/[\w-]+\.[a-f0-9]{16}\.js$/.test(path);
    for(const source of immutable?[request.url,url.href]:[url.href,request.url]){
     const remaining=lazyAsset?deadline-Date.now():60000;
     if(remaining<=0)break;
     const abort=new AbortController();
     const timer=setTimeout(()=>abort.abort(),Math.min(remaining,lazyAsset?5000:60000));
     try{
      const result=await fetch(source,{signal:abort.signal,cache:source===url.href?'no-store':'default'});
      if(result.ok&&await matches(result,manifest.hashes[path])){response=result;break;}
     }catch{}finally{clearTimeout(timer);}
    }
    // Heavy modules are fetched on first use if a slow link cannot prefetch them.
    // The shell and its initial scripts are required before activation.
    if(!response&&lazyAsset)continue;
    if(!response)throw Error('Incomplete release: '+path);
   }
   await cache.put(request,response);installedFiles++;
  }}
  try{
   const core=essential.values(),jobs=await Promise.allSettled([populate(core),populate(core)]);
   for(const job of jobs)if(job.status==='rejected')throw job.reason;
   const connection=self.navigator.connection;
   if(!connection?.saveData&&!['slow-2g','2g','3g'].includes(connection?.effectiveType)){
    // Preload for offline use within a shared budget. A slow optional response
    // must not prevent the verified shell and ledger from going offline.
    const extras=optional.values(),deadline=Date.now()+10000;
    await Promise.allSettled([populate(extras,deadline),populate(extras,deadline)]);
   }
  }
  catch(error){await caches.delete(CACHE);throw error;}
  // Updates wait for the user's refresh action; first install activates normally.
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());
 if(event.data?.type==='GET_INSTALL_PROGRESS')event.ports[0]?.postMessage({files:installedFiles});
 if(event.data?.type==='GET_RELEASE')event.ports[0]?.postMessage({version:RELEASE});
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  // CacheStorage contains only public resources; never touch localStorage or IndexedDB.
  // Keep the preceding cache so open tabs can finish loading their immutable bundles.
  const keys=(await caches.keys()).filter(k=>k.startsWith('magiccycle-pwa-')&&k!==CACHE);
  for(const key of keys.slice(0,-1))await caches.delete(key);
  await self.clients.claim();
 })());
});
async function cachedResponse(request,navigation){
 const cache=await caches.open(CACHE),key=navigation?PAGE:request;
 let stored=await cache.match(key);
 if(!stored&&!navigation){
  for(const name of (await caches.keys()).filter(k=>k.startsWith('magiccycle-pwa-')).reverse()){
   stored=await (await caches.open(name)).match(key);if(stored)break;
  }
 }
 if(stored)return stored;
 const response=await fetch(request);
 if(response.ok){
  const hash=new URL(request.url).pathname.match(/\.([a-f0-9]{16})\.js$/)?.[1];
  if(hash){
   const bytes=await response.clone().arrayBuffer();
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   if(!digest.startsWith(hash))throw Error('Application module checksum mismatch');
  }
  await cache.put(key,response.clone());
 }
 return response;
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==ROOT.origin||!url.pathname.startsWith(ROOT.pathname))return;
 const navigation=request.mode==='navigate'&&(url.pathname===ROOT.pathname||url.pathname===new URL(PAGE).pathname);
 const relative=url.pathname.slice(ROOT.pathname.length);
 // Update checks and live quotes bypass the offline shell. A stale quote never becomes today's data.
 if(['sw.js','pwa-manifest.json','account_nav.json'].includes(relative))return;
 if(navigation||relative.startsWith('assets/')||relative.startsWith('ocr/')||relative.startsWith('icons/')||['pwa.js','manifest.webmanifest'].includes(relative))
  event.respondWith(cachedResponse(request,navigation));
});
