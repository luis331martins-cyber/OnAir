/* Service worker da OnAir: guarda só os ficheiros da app. As emissões, os logótipos e o diretório vão sempre à rede.
   Ao mudar ficheiros, sobe a versão. O nome começa por "onair-" para não se misturar com outras apps do mesmo endereço. */
const VERSION="onair-v10";
const SHELL=["./","onair.js","leitor.js","portugal.js","conta.js","firebase-config.js","lib/hls.light.min.js","manifest.json","icons/onair.svg","icons/onair-180.png","icons/onair-192.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith("onair-")&&k!==VERSION)await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin||/\.(apk|mobileconfig)|\/sw\.js/.test(e.request.url))return;
  const pagina=e.request.mode==="navigate";
  /* Rede primeiro, para página e código serem da mesma versão; cópia guardada se não houver rede */
  e.respondWith((async()=>{
    const c=await caches.open(VERSION);
    try{const r=await fetch(e.request,{cache:"no-cache"});if(r.ok)e.waitUntil(c.put(pagina?"./":e.request,r.clone()));return r}
    catch(x){return await c.match(pagina?"./":e.request,{ignoreSearch:true})||Response.error()}
  })());
});
