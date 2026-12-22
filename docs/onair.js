import {PORTUGAL} from "./portugal.js";
import * as leitor from "./leitor.js";
const VERSAO="onair-v1";
const $=i=>document.getElementById(i);
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const ler=(k,d)=>{try{return JSON.parse(localStorage.getItem("onair:"+k))??d}catch(e){return d}};
const gravar=(k,v)=>{try{localStorage.setItem("onair:"+k,JSON.stringify(v))}catch(e){aviso("Não consegui guardar neste aparelho.")}};
const chave=t=>String(t).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
/* nome sem o que varia de lista para lista, para saber se é a mesma rádio */
const RUIDO=new Set("radio fm rtp rdp live online directo direto aac mp3 hd noticias".split(" "));
const miolo=n=>chave(n).replace(/\d+[.,]\d+/g," ").split(/[^a-z0-9]+/).filter(p=>p&&!RUIDO.has(p)).join(" ");

const grupos=PORTUGAL.map(([g,rs])=>[g,rs.filter(r=>leitor.nativo||!r.h)]);
const casa=grupos.flatMap(g=>g[1]), porId=new Map(casa.map(r=>[r.id,r]));
const atual=r=>porId.get(r.id)||r; // os endereços das portuguesas são sempre os da app, não os guardados
let favs=ler("favoritas",[]).map(atual), ouvidas=ler("ouvidas",[]).map(atual);
let agora=ouvidas[0]||null, fila=[], separador=ler("separador",favs.length?"favoritas":"portugal");
if(agora)leitor.continuar(agora);

/* ---------- Radio Browser: diretório livre com rádios de todo o mundo ---------- */
const SERVIDORES=["de1","de2","fi1","at1","nl1","all"].map(s=>`https://${s}.api.radio-browser.info/json/`);
let servidor=0;
async function pedir(caminho,q={},sinal){
  let erro;
  for(let i=0;i<SERVIDORES.length;i++){
    const n=(servidor+i)%SERVIDORES.length, corte=new AbortController(), t=setTimeout(()=>corte.abort(),7000);
    const cancelar=()=>corte.abort();sinal?.addEventListener("abort",cancelar);
    try{
      const r=await fetch(SERVIDORES[n]+caminho+"?"+new URLSearchParams(q),{signal:corte.signal,referrerPolicy:"no-referrer"});
      if(!r.ok)throw Error(r.status);
      const d=await r.json();servidor=n;return d;
    }catch(e){erro=e;if(sinal?.aborted||!navigator.onLine)throw e}
    finally{clearTimeout(t);sinal?.removeEventListener("abort",cancelar)}
  }
  throw erro;
}
const POR=60;
const daRede=d=>({id:d.stationuuid,n:d.name.trim().slice(0,80),u:[d.url_resolved||d.url],pais:d.countrycode,
  s:[nomePais(d.countrycode),(d.tags||"").split(",").filter(Boolean).slice(0,2).join(", ")].filter(Boolean).join(" · "),
  l:/^https:/.test(d.favicon)?d.favicon:""});
async function procurar(q,sinal,salto=0){
  const d=await pedir("stations/search",{hidebroken:true,...leitor.nativo?{}:{is_https:true},order:"clickcount",reverse:true,limit:POR,offset:salto,...q},sinal);
  const vistos=new Set();
  return Object.assign(d.filter(x=>x.name.trim()&&/^https?:/.test(x.url_resolved||x.url)).map(daRede).filter(r=>{const k=miolo(r.n)+r.pais;return !vistos.has(k)&&vistos.add(k)}),{mais:d.length===POR});
}
let regioes;try{regioes=new Intl.DisplayNames(["pt-PT"],{type:"region"})}catch(e){}
function nomePais(c){try{return c&&regioes?.of(c)||c||""}catch(e){return c||""}}

leitor.ligar({
  mudou(){pintarAgora()},
  async outros(r){
    const m=miolo(r.n);if(!m)return [];
    const d=await pedir("stations/search",{name:m.split(" ")[0],...r.pais?{countrycode:r.pais}:{},hidebroken:true,...leitor.nativo?{}:{is_https:true},order:"clickcount",reverse:true,limit:100});
    return d.filter(x=>miolo(x.name)===m).slice(0,4).map(x=>x.url_resolved||x.url);
  }
});

/* ---------- tocar ---------- */
function ouvir(r,lista){
  if(lista)fila=lista;
  agora=r;ouvidas=[r,...ouvidas.filter(x=>x.id!==r.id)].slice(0,12);gravar("ouvidas",ouvidas);
  leitor.tocar(r);
  if(!r.id.startsWith("pt:"))pedir("url/"+encodeURIComponent(r.id)).catch(()=>{}); // o diretório pede que se conte cada audição
  pintarMostrador();
}
/* anterior e seguinte andam pelo mostrador */
function saltar(d){
  const l=noMostrador();if(!l.length)return;
  const i=l.findIndex(r=>r.id===agora?.id);
  ouvir(l[i<0?0:(i+d+l.length)%l.length]);
}
const alternar=()=>agora?leitor.alternar():saltar(1);

const DIZER={parada:"Parada",ligar:"A ligar…",tocar:"Em direto",semrede:"Sem internet. Volta a tocar quando houver rede.",erro:"Esta emissão não está a responder.",toque:"Toca em ▶ para ouvir",pausa:"Em pausa"};
function pintarAgora(){
  const e=leitor.estado, soa=e==="tocar"||e==="ligar"||e==="semrede";
  document.documentElement.dataset.estado=e;
  $("leitor").hidden=!agora;if(!agora)return;
  for(const x of ["l","c"]){
    $(x+"nome").textContent=agora.n;$(x+"estado").textContent=DIZER[e];
    if($(x+"logo").dataset.id!==agora.id){$(x+"logo").dataset.id=agora.id;$(x+"logo").replaceChildren(logo(agora))}
  }
  if($("cfav").firstChild?.dataset.fav!==agora.id)$("cfav").replaceChildren(coracao(agora));
  for(const b of ["tocar","mtocar"])$(b).setAttribute("aria-label",soa?"Parar":"Tocar");
  for(const b of document.querySelectorAll("[data-radio]")){const a=b.dataset.radio===agora.id;b.classList.toggle("atual",a);b.setAttribute("aria-current",a)}
  document.title=soa?agora.n+" · OnAir":"OnAir";
  if("mediaSession" in navigator&&!leitor.nativo){
    navigator.mediaSession.metadata=new MediaMetadata({title:agora.n,artist:agora.s||"OnAir",artwork:[{src:agora.l||new URL("icons/onair-512.png",location.href).href}]});
    navigator.mediaSession.playbackState=soa?"playing":"paused";
  }
}
const tocarDeNovo=()=>{if(agora&&leitor.estado!=="tocar")leitor.tocar(agora)};
if("mediaSession" in navigator)for(const [a,f] of [["play",tocarDeNovo],["pause",()=>leitor.parar()],["stop",()=>leitor.parar()],["previoustrack",()=>saltar(-1)],["nexttrack",()=>saltar(1)]])
  try{navigator.mediaSession.setActionHandler(a,f)}catch(e){}
Object.assign(leitor.comandos,{tocar:tocarDeNovo,parar:()=>leitor.parar(),anterior:()=>saltar(-1),seguinte:()=>saltar(1)});

/* ---------- peças ---------- */
function logo(r){
  const c=el("span","logo",miolo(r.n).split(" ").map(p=>p[0]).join("").slice(0,2).toUpperCase()||"♪");c.setAttribute("aria-hidden","true");
  if(r.l){const i=new Image();i.alt="";i.loading="lazy";i.decoding="async";i.referrerPolicy="no-referrer";i.onload=()=>c.classList.add("tem");i.onerror=()=>i.remove();i.src=r.l;c.append(i)}
  return c;
}
const ehFav=r=>favs.some(f=>f.id===r.id);
function coracao(r){
  const b=el("button","fav"), sim=ehFav(r);b.type="button";b.dataset.fav=r.id;
  b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.6 13a4.9 4.9 0 0 1 7-6.9l.4.4.4-.4a4.9 4.9 0 0 1 7 6.9z"/></svg>';
  b.setAttribute("aria-pressed",sim);b.setAttribute("aria-label","Favorita: "+r.n);
  b.onclick=()=>{
    favs=ehFav(r)?favs.filter(f=>f.id!==r.id):[...favs,r];gravar("favoritas",favs);
    for(const x of document.querySelectorAll("[data-fav]"))if(x.dataset.fav===r.id)x.setAttribute("aria-pressed",ehFav(r));
    pintarMostrador();
    if(separador==="favoritas")mostrar();
  };
  return b;
}
function cartao(r,lista){
  const d=el("div","radio"), b=el("button","abrir"), t=el("span","textos");
  b.type="button";b.dataset.radio=r.id;t.append(el("strong","",r.n),el("small","",r.s||""));b.append(logo(r),t);
  if(agora?.id===r.id){b.classList.add("atual");b.setAttribute("aria-current","true")}
  b.onclick=()=>tocarOuParar(r,lista);
  d.append(b,coracao(r));return d;
}
function seccao(titulo,rs){
  const s=el("section"), g=el("div","grelha");if(titulo)s.append(el("h2","",titulo));
  g.append(...rs.map(r=>cartao(r,rs)));s.append(g);return s;
}
/* capas grandes, para as rádios principais */
function prateleira(titulo,rs){
  const s=el("section"), f=el("div","fila");s.append(el("h2","",titulo),f);
  f.append(...rs.map(r=>{const b=el("button"), t=el("span","textos");b.type="button";b.dataset.radio=r.id;t.append(el("strong","",r.n));b.append(logo(r),t);
    b.classList.toggle("atual",agora?.id===r.id);b.onclick=()=>tocarOuParar(r,rs);return b}));
  return s;
}
const tocarOuParar=(r,lista)=>agora?.id===r.id&&leitor.estado!=="parada"?leitor.alternar():ouvir(r,lista);
const recado=(t,botao,f)=>{const d=el("div","recado");d.append(el("p","",t));if(botao){const b=el("button","cheio",botao);b.type="button";b.onclick=f;d.append(b)}return d};
let relAviso;function aviso(t){$("aviso").textContent=t;$("aviso").hidden=false;try{$("aviso").hidePopover();$("aviso").showPopover()}catch(e){}clearTimeout(relAviso);relAviso=setTimeout(()=>{$("aviso").hidden=true},5000)}

/* ---------- mostrador: as favoritas (ou as principais) numa escala; a agulha fica no meio ---------- */
function noMostrador(){
  const l=favs.length>1?favs:fila.length>1?fila.slice(0,40):grupos[0][1];
  return agora&&!l.some(r=>r.id===agora.id)?[agora,...l]:l;
}
let desenhado="";
function pintarMostrador(){
  const l=noMostrador(), k=l.map(r=>r.id).join();
  if(k!==desenhado){
    desenhado=k;
    $("escala").replaceChildren(...l.map(r=>{const b=el("button","",r.n);b.type="button";b.dataset.radio=r.id;b.onclick=()=>ouvir(r);return b}));
  }
  pintarAgora();
  const b=[...$("escala").children].find(x=>x.dataset.radio===agora?.id)||$("escala").firstChild;
  if(b)$("escala").scrollTo({left:b.offsetLeft+b.offsetWidth/2-$("escala").clientWidth/2,behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});
}
addEventListener("resize",pintarMostrador);

/* ---------- ecrãs ---------- */
const GENEROS=[["","Todas"],["pop","Pop"],["rock","Rock"],["news","Notícias"],["jazz","Jazz"],["classical","Clássica"],["electronic","Eletrónica"],["80s","Anos 80"],["hiphop","Hip hop"],["chillout","Calma"],["latin","Latina"],["sports","Desporto"]];
let pais=ler("pais",""), genero="", pedido=null;
const conteudo=$("conteudo");
function mostrar(){
  pedido?.abort();pedido=new AbortController();
  const q=$("q").value.trim();$("limpar").hidden=!q;
  $("titulo").textContent=$("titulinho").textContent={favoritas:"Favoritas",portugal:"Portugal",mundo:"Mundo",procurar:"Procurar"}[separador];
  for(const b of document.querySelectorAll("[data-sep]"))b.setAttribute("aria-pressed",b.dataset.sep===separador);
  $("filtros").hidden=separador!=="mundo";$("pbusca").hidden=separador!=="procurar";
  if(separador==="procurar"){
    if(q)return pesquisar(q);
    return conteudo.replaceChildren(ouvidas.length?seccao("Ouvidas há pouco",ouvidas):recado("Escreve o nome de uma rádio, de Portugal ou de outro país."));
  }
  if(separador==="favoritas"){
    const p=[];
    if(favs.length)p.push(seccao("",favs));
    else p.push(recado("Toca no coração de uma rádio para a teres aqui e no mostrador do leitor.","Ver as portuguesas",()=>ir("portugal")));
    const o=ouvidas.filter(r=>!ehFav(r));if(o.length)p.push(seccao("Ouvidas há pouco",o));
    return conteudo.replaceChildren(...p);
  }
  if(separador==="portugal"){
    conteudo.replaceChildren(...grupos.map(([g,rs],i)=>i?seccao(g,rs):prateleira(g,rs)));
    const ja=new Set(casa.map(r=>miolo(r.n)));
    return folhear(conteudo,"Mais rádios portuguesas",{countrycode:"PT"},r=>!ja.has(miolo(r.n)));
  }
  conteudo.replaceChildren();
  folhear(conteudo,"",{...pais?{countrycode:pais}:{},...genero?{tag:genero}:{}});
}
/* lista que vem da rede, com "Mostrar mais" */
async function folhear(onde,titulo,q,filtro=()=>true){
  const sinal=pedido.signal, s=seccao(titulo,[]), g=s.lastChild, pe=el("div","pe"), todas=[], vistas=new Set();onde.append(s,pe);
  const mais=async salto=>{
    pe.replaceChildren(el("p","espera","A procurar rádios…"));
    try{
      const l=await procurar(q,sinal,salto);if(sinal.aborted)return;
      const novas=l.filter(r=>filtro(r)&&!vistas.has(r.id)&&vistas.add(r.id));todas.push(...novas);
      g.append(...novas.map(r=>cartao(r,todas)));pe.replaceChildren();
      if(l.mais){const b=el("button","cheio","Mostrar mais");b.type="button";b.onclick=()=>mais(salto+POR);pe.append(b)}
      else if(!todas.length){if(onde.children.length>2){s.remove();pe.remove()}else pe.append(recado("Não encontrei nenhuma rádio assim."))}
    }catch(e){
      if(sinal.aborted)return;
      pe.replaceChildren(recado(navigator.onLine?"O diretório de rádios não respondeu.":"Sem internet.","Tentar outra vez",()=>mais(salto)));
    }
  };
  await mais(0);
}
function pesquisar(q){
  const k=chave(q), minhas=[...new Map([...favs,...casa].map(r=>[r.id,r])).values()].filter(r=>chave(r.n).includes(k));
  conteudo.replaceChildren();if(minhas.length)conteudo.append(seccao("",minhas));
  if(q.length<2)return;
  const s=pedido.signal, ja=new Set(minhas.map(r=>r.id)), nomes=new Set(minhas.map(r=>miolo(r.n)+r.pais));
  setTimeout(()=>{if(!s.aborted)folhear(conteudo,minhas.length?"No resto do mundo":"",{name:q},r=>!ja.has(r.id)&&!nomes.has(miolo(r.n)+r.pais))},350);
}
function ir(s){
  if(s===separador&&scrollY>0)return scrollTo({top:0,behavior:"smooth"}); // como no iPhone: tocar outra vez volta ao topo
  separador=s;gravar("separador",s);mostrar();scrollTo(0,0);if(s==="procurar"&&!$("q").value)$("q").focus();
}
const desceu=()=>$("barra").classList.toggle("desceu",scrollY>40);addEventListener("scroll",desceu,{passive:true});
for(const b of document.querySelectorAll("[data-sep]"))b.onclick=()=>ir(b.dataset.sep);
$("q").oninput=mostrar;$("limpar").onclick=()=>{$("q").value="";mostrar();$("q").focus()};
$("busca").onsubmit=e=>{e.preventDefault();$("q").blur()};

/* países: os do diretório; sem rede ficam os mais prováveis */
function porPaises(l){
  $("pais").replaceChildren(new Option("Todos os países",""),...l.map(c=>new Option(nomePais(c),c)).sort((a,b)=>a.text.localeCompare(b.text,"pt")));
  $("pais").value=pais;if($("pais").selectedIndex<0){$("pais").append(new Option(nomePais(pais),pais));$("pais").value=pais}
}
porPaises("PT BR ES FR GB DE IT US AO MZ CV CH LU BE NL IE".split(" "));
let temPaises=false;
$("pais").onfocus=()=>{if(temPaises)return;temPaises=true;pedir("countries",{hidebroken:true}).then(d=>porPaises([...new Set(d.map(x=>x.iso_3166_1).filter(c=>/^[A-Z]{2}$/.test(c)))])).catch(()=>{temPaises=false})};
$("pais").onchange=()=>{pais=$("pais").value;gravar("pais",pais);mostrar()};
$("generos").append(...GENEROS.map(([v,t])=>{const b=el("button","",t);b.type="button";b.setAttribute("aria-pressed",v===genero);
  b.onclick=()=>{genero=v;for(const x of $("generos").children)x.setAttribute("aria-pressed",x===b);mostrar()};return b}));

/* leitor grande: abre com um toque, fecha puxando para baixo */
$("abrirleitor").onclick=()=>{$("grande").showModal();pintarMostrador()};
let puxao=null;
$("grande").addEventListener("touchstart",e=>{puxao=e.touches.length===1&&!e.target.closest("#escala")?e.touches[0].clientY:null},{passive:true});
$("grande").addEventListener("touchmove",e=>{if(puxao!=null)$("grande").style.transform=`translateY(${Math.max(0,e.touches[0].clientY-puxao)}px)`},{passive:true});
for(const f of ["touchend","touchcancel"])$("grande").addEventListener(f,e=>{if(puxao==null)return;const d=e.changedTouches[0].clientY-puxao;puxao=null;$("grande").style.transform="";if(f==="touchend"&&d>110)$("grande").close()});
$("mtocar").onclick=alternar;$("mdepois").onclick=()=>saltar(1);
$("tocar").onclick=alternar;$("antes").onclick=()=>saltar(-1);$("depois").onclick=()=>saltar(1);

/* ---------- desligar sozinho ---------- */
let fim=0;
function verTempo(){
  if(fim&&Date.now()>=fim){fim=0;leitor.parar();aviso("Desliguei a rádio, como pediste.")}
  $("dormirt").textContent=fim?`Desliga daqui a ${Math.ceil((fim-Date.now())/60000)} min`:"Desligar sozinho";
  $("semtempo").hidden=!fim;
}
setInterval(verTempo,5000);verTempo();
$("dormir").onclick=()=>$("tempos").showModal();
for(const b of document.querySelectorAll("[data-min]"))b.onclick=()=>{const m=+b.dataset.min;fim=m?Date.now()+m*60000:0;verTempo();$("tempos").close();aviso(m?`A rádio desliga-se daqui a ${m} minutos.`:"Já não se desliga sozinha.")};
for(const d of document.querySelectorAll("dialog"))d.onclick=e=>{if(e.target===d||e.target.closest("[data-fechar]"))d.close()};

/* ---------- instalar, como no Rumo ---------- */
const UA=navigator.userAgent, SO=/iPhone|iPad|iPod/.test(UA)||(/Macintosh/.test(UA)&&navigator.maxTouchPoints>1)?"ios":/Android/.test(UA)?"android":"";
const instalada=matchMedia("(display-mode:standalone)").matches||navigator.standalone||leitor.nativo;
let convite=null;
$("instalar").hidden=!!instalada;
addEventListener("beforeinstallprompt",e=>{e.preventDefault();convite=e});
addEventListener("appinstalled",()=>{$("instalar").hidden=true;aviso("Instalada. Abre-a pelo ícone OnAir.")});
$("instalar").onclick=async()=>{
  if(!SO&&convite){const c=convite;convite=null;c.prompt();return}
  $("ios").hidden=SO!=="ios";$("android").hidden=SO!=="android";$("pc").hidden=!!SO;$("comoinstalar").showModal();
};
$("versao").textContent=VERSAO.replace("onair-v","Versão ");

mostrar();pintarMostrador();
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
