const CACHE='atm-shield-demo-v1.2.0';
const ASSETS=['./','./index.html','./styles.css','./data.js','./core.js','./db.js','./app.js?v=120','./ocr-parser.js?v=120','./ocr-ui.js?v=120','./document-engine.js?v=120','./ocr.css?v=120','./icon.svg','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('atm-shield-demo-')&&key!==CACHE).map(key=>caches.delete(key)))),self.clients.claim()])));
self.addEventListener('message',event=>{if(event.data==='SKIP_WAITING')self.skipWaiting();});
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put('./index.html',copy));}return response;}).catch(()=>caches.match(new URL('./index.html',self.registration.scope).href)));return;}
  event.respondWith(caches.open(CACHE).then(async cache=>{const cached=await cache.match(event.request);if(cached)return cached;const response=await fetch(event.request);if(response.ok&&url.href.startsWith(new URL('./vendor/ocr/',self.registration.scope).href))await cache.put(event.request,response.clone());return response;}));
});
