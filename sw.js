// 인터넷이 되면 최신 파일, 안 되면 저장해 둔 파일로 연다. 일지는 건드리지 않는다
// 같은 주소를 쓰는 다른 앱의 캐시는 지우지 않는다
const CACHE='farm-diary-v1',FILES=['./','style.css','app.js','remote.js','config.js','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('farm-diary-')&&x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();e.waitUntil(caches.open(CACHE).then(x=>x.put(e.request,c)))}return r})
    .catch(async()=>{const c=await caches.open(CACHE);return await c.match(e.request,{ignoreSearch:true})||(e.request.mode==='navigate'&&await c.match('./'))||Response.error()}));
});
