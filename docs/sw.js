/* Service worker da OnAir: guarda só os ficheiros da app. As emissões, os logótipos e o diretório vão sempre à rede.
   Ao mudar ficheiros, sobe a versão. O nome começa por "onair-" para não se misturar com outras apps do mesmo endereço. */
const VERSION="onair-v22";
const SHELL=["./","onair.js","leitor.js","portugal.js","conta.js","firebase-config.js","lib/hls.light.min.js","manifest.json","icons/onair.svg","icons/onair-180.png","icons/onair-192.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith("onair-")&&k!==VERSION)await caches.delete(k);
  await self.clients.claim();
})()));
const daCopia=new Set();
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin||/\.(apk|mobileconfig)|\/sw\.js/.test(e.request.url))return;
  const pagina=e.request.mode==="navigate", quem=pagina?e.resultingClientId:e.clientId;
  /* Rede primeiro, para as novidades chegarem logo; se a rede demorar, abre com a cópia guardada.
     Uma página que abriu da cópia vai buscar lá também o código, para serem os dois da mesma versão. */
  e.respondWith((async()=>{
    const c=await caches.open(VERSION), copia=await c.match(pagina?"./":e.request,{ignoreSearch:true});
    if(copia&&daCopia.has(quem))return copia;
    const parar=new AbortController(), t=copia&&setTimeout(()=>parar.abort(),pagina?2000:6000);
    try{
      const r=await fetch(e.request,{cache:"no-cache",signal:parar.signal});
      if(r.ok&&!copia&&!pagina)e.waitUntil(c.put(e.request,r.clone()));
      return r;
    }catch(x){if(copia&&pagina&&quem)daCopia.add(quem);return copia||Response.error()}
    finally{clearTimeout(t)}
  })());
});
