const cacheName='relative-web-b42af18bfda4e990';
const core=['./','index.html','start.js','godot.js','build.json','city.jpg','credits.txt'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 await cache.addAll(core.map(path=>new Request(path,{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys()){
  if(key.startsWith('relative-web-')&&key!==cacheName)await caches.delete(key);
 }
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return;
 const path=url.pathname.slice(new URL(self.registration.scope).pathname.length);
 if(!['','index.html','city.jpg','build.json','start.js','credits.txt','godot.js','programs.bin','runtime.bin','godot.audio.worklet.js','godot.audio.position.worklet.js'].includes(path)&&!/^data\d\d\.bin$/.test(path))return;
 const respond=async()=>{
  const store=await caches.open(cacheName);
  const cached=await store.match(e.request,{ignoreSearch:true});
  if(cached)return cached;
  const r=await fetch(e.request,{cache:'reload'});
  if(r.ok){
   try{await store.put(e.request,r.clone());}catch{ /* 浏览器没有缓存空间时仍可继续这一局。 */ }
  }
  return r;
 };
 e.respondWith(respond());
});
