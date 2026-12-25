import {PORTUGAL} from "./portugal.js";
import * as leitor from "./leitor.js";
import * as conta from "./conta.js";
const VERSAO="onair-v23";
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
let agora=ouvidas[0]||null, fila=[];
const def=ler("definicoes",{});
let separador=def.inicio||ler("separador",favs.length?"favoritas":"portugal");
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
const daRede=d=>({id:d.stationuuid,n:d.name.trim().slice(0,80),u:[d.url_resolved||d.url],b:+d.bitrate||0,pais:d.countrycode,
  s:[nomePais(d.countrycode),(d.tags||"").split(",").filter(Boolean).slice(0,2).join(", ")].filter(Boolean).join(" · "),
  l:/^https:/.test(d.favicon)?d.favicon:""});
async function procurar(q,sinal,salto=0){
  const d=await pedir("stations/search",{hidebroken:true,...leitor.nativo?{}:{is_https:true},order:"clickcount",reverse:true,limit:POR,offset:salto,...q},sinal);
  const vistos=new Set();
  return Object.assign(d.filter(x=>x.name.trim()&&/^https?:/.test(x.url_resolved||x.url)).map(daRede).filter(r=>{const k=miolo(r.n)+r.pais;return !vistos.has(k)&&vistos.add(k)}),{mais:d.length===POR});
}
let regioes;try{regioes=new Intl.DisplayNames(["pt-PT"],{type:"region"})}catch(e){}
function nomePais(c){try{return c&&regioes?.of(c)||c||""}catch(e){return c||""}}

/* As outras emissões da mesma rádio. As da lista portuguesa só se procuram em Portugal: também há uma RFM em França */
async function irmas(r){
  const m=miolo(r.n), pais=r.pais||(r.id.startsWith("pt:")?"PT":"");if(!m)return [];
  const d=await pedir("stations/search",{name:m.split(" ")[0],...pais?{countrycode:pais}:{},hidebroken:true,...leitor.nativo?{}:{is_https:true},order:"clickcount",reverse:true,limit:100});
  return d.filter(x=>miolo(x.name)===m).map(x=>({u:x.url_resolved||x.url,b:+x.bitrate||0}));
}
/* poupar dados: a emissão mais leve de cada rádio, guardada uma semana para não perguntar sempre */
const SEMANA=6048e5;
const guardarLeve=(r,g)=>{const l=ler("leves",{});for(const k in l)if(Date.now()-l[k].t>SEMANA)delete l[k];l[r.id]={...g,t:Date.now()};gravar("leves",l)};
const leves={
  guardada(r){const g=ler("leves",{})[r.id];return !g||Date.now()-g.t>SEMANA?undefined:g.u?g:null},
  async procurar(r){
    const l=await irmas(r), igual=u=>u.replace(/^https?:/,"").replace(/\/$/,"");
    const dela=l.find(x=>x.b&&r.u.some(u=>igual(u)===igual(x.u)))?.b||r.b||128;
    /* abaixo de 24 kbps já se ouve mal; e só vale a pena trocar se poupar pelo menos um quinto */
    const g=l.filter(x=>/^https?:/.test(x.u)&&x.b>=24&&x.b<=dela*.8).sort((a,b)=>a.b-b.b)[0]||null;
    guardarLeve(r,g||{});return g;
  },
  estragada(r){guardarLeve(r,{})}
};
leitor.ligar({mudou(){pintarAgora()},leves,outros:async r=>(await irmas(r)).slice(0,4).map(x=>x.u)});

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
  for(const x of ["l","c","k"]){
    $(x+"nome").textContent=agora.n;$(x+"estado").textContent=DIZER[e]+(e==="tocar"&&leitor.leveAgora?` · a poupar (${leitor.leveAgora} kbps)`:"");
    if($(x+"logo").dataset.id!==agora.id){$(x+"logo").dataset.id=agora.id;$(x+"logo").replaceChildren(logo(agora))}
  }
  if($("cfav").firstChild?.dataset.fav!==agora.id)$("cfav").replaceChildren(coracao(agora,true));
  for(const b of ["tocar","mtocar","ktocar"])$(b).setAttribute("aria-label",soa?"Parar":"Tocar");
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
const CORES=["#c2341f","#1f5fbf","#1b7a4b","#7a3fb0","#a8540a","#0f7285","#b0306a","#3d4a5c"];
function logo(r){
  const c=el("span","logo",miolo(r.n).split(" ").map(p=>p[0]).join("").slice(0,2).toUpperCase()||"♪");c.setAttribute("aria-hidden","true");
  /* sem logótipo: uma cor sempre igual para a mesma rádio */
  c.style.backgroundColor=CORES[[...r.n].reduce((s,x)=>s+x.codePointAt(0),0)%CORES.length];
  if(r.l){const i=new Image();i.alt="";i.loading="lazy";i.decoding="async";i.referrerPolicy="no-referrer";i.onload=()=>{c.classList.add("tem");c.style.backgroundColor=""};i.onerror=()=>i.remove();i.src=r.l;c.append(i)}
  return c;
}
const ehFav=r=>favs.some(f=>f.id===r.id);
/* n: a lista nova; daConta: veio de lá, não é preciso mandá-la de volta */
function mudarFavs(n,daConta){
  favs=n.map(atual);gravar("favoritas",favs);
  if(!daConta&&ler("conta",null)){gravar("porenviar",true);enviar()}
  for(const x of document.querySelectorAll("[data-fav]"))x.setAttribute("aria-pressed",favs.some(f=>f.id===x.dataset.fav));
  pintarMostrador();pintarCarro();if(separador==="favoritas")mostrar();
}
function coracao(r,grande){
  const b=el("button","fav"), sim=ehFav(r);b.type="button";b.dataset.fav=r.id;
  b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.6 13a4.9 4.9 0 0 1 7-6.9l.4.4.4-.4a4.9 4.9 0 0 1 7 6.9z"/></svg>';
  if(grande)b.append(el("span","por","Juntar às favoritas"),el("span","tirar","Nas favoritas"));
  b.setAttribute("aria-pressed",sim);b.setAttribute("aria-label","Favorita: "+r.n);
  b.onclick=()=>{
    const tinha=ehFav(r);mudarFavs(tinha?favs.filter(f=>f.id!==r.id):[...favs,r]);
    aviso(tinha?r.n+" saiu das favoritas.":r.n+" está nas favoritas.");
  };
  return b;
}
function cartao(r,lista){
  const d=el("div","radio"), b=el("button","abrir"), t=el("span","textos");
  b.type="button";b.dataset.radio=r.id;t.append(el("strong","",r.n));if(!r.id.startsWith("pt:")&&r.s)t.append(el("small","",r.s));b.append(logo(r),t);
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
  f.append(...rs.map(r=>{const c=el("div","capa"), b=el("button"), t=el("span","textos");b.type="button";b.dataset.radio=r.id;t.append(el("strong","",r.n));b.append(logo(r),t);
    b.classList.toggle("atual",agora?.id===r.id);b.onclick=()=>tocarOuParar(r,rs);c.append(b,coracao(r));return c}));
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
    if(favs.length>1){const d=el("div","ordenar"), b=el("button","","Ordenar");b.type="button";b.onclick=ordenar;d.append(b);p.push(d)}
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

/* ---------- modo carro: as favoritas em botões grandes ---------- */
function pintarCarro(){
  if(!$("carro").open)return;
  const l=favs.length?favs:grupos[0][1];
  $("kradios").replaceChildren(...l.map(r=>{const b=el("button");b.type="button";b.dataset.radio=r.id;b.append(logo(r),el("strong","",r.n));
    b.onclick=()=>{if(agora?.id!==r.id)ouvir(r,l);else tocarDeNovo()}; // tocar sem querer na que está a dar não a cala
    return b}));
  pintarAgora();
}
function abrirCarro(){if($("carro").open)return;$("carro").showModal();pintarCarro();$("kradios").querySelector(".atual")?.scrollIntoView({block:"nearest"})}
$("abrecarro").onclick=abrirCarro;$("abrecarro").hidden=!def.carro;
$("ktocar").onclick=alternar;$("kantes").onclick=()=>saltar(-1);$("kdepois").onclick=()=>saltar(1);

/* ---------- ordenar as favoritas: arrastar pelos três traços, ou setas do teclado ---------- */
function ordenar(){
  $("ordem").replaceChildren(...favs.map(r=>{
    const l=el("li"), t=el("span","textos"), b=el("button");l.dataset.id=r.id;t.append(el("strong","",r.n));b.type="button";b.setAttribute("aria-label","Mudar "+r.n+" de sítio. Usa as setas para cima e para baixo.");
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    b.onpointerdown=e=>levar(e,l,b);
    b.onkeydown=e=>{const v=e.key==="ArrowUp"?l.previousElementSibling:e.key==="ArrowDown"?l.nextElementSibling:null;if(!v)return;e.preventDefault();e.key==="ArrowUp"?l.after(v):l.before(v);l.scrollIntoView({block:"nearest"});guardarOrdem()};
    l.append(logo(r),t,b);return l;
  }));
  $("dordem").showModal();
}
function guardarOrdem(){
  const o=[...$("ordem").children].map(l=>l.dataset.id), s=r=>{const i=o.indexOf(r.id);return i<0?o.length:i};
  const n=[...favs].sort((a,b)=>s(a)-s(b));if(n.some((r,i)=>r!==favs[i]))mudarFavs(n);
}
function levar(e,l,b){
  if(e.button)return;
  e.preventDefault();b.setPointerCapture(e.pointerId);l.classList.add("leva");
  const lista=$("ordem"), pega=e.clientY-l.getBoundingClientRect().top;let y=e.clientY, vez=0;
  /* mexem-se as vizinhas e não a que vai na mão: tirá-la do sítio largava o dedo */
  const por=()=>{
    const c=lista.getBoundingClientRect(), topo=y-pega;
    if(y<c.top+40)lista.scrollTop-=7;else if(y>c.bottom-40)lista.scrollTop+=7;
    l.style.transform="";
    for(let v;(v=l.nextElementSibling)&&topo>l.getBoundingClientRect().top+v.offsetHeight/2;)l.before(v);
    for(let v;(v=l.previousElementSibling)&&topo<l.getBoundingClientRect().top-v.offsetHeight/2;)l.after(v);
    l.style.transform=`translateY(${topo-l.getBoundingClientRect().top}px)`;vez=requestAnimationFrame(por);
  };
  const largar=()=>{cancelAnimationFrame(vez);b.onpointermove=b.onpointerup=b.onpointercancel=null;l.style.transform="";l.classList.remove("leva");guardarOrdem()};
  b.onpointermove=e=>{y=e.clientY};b.onpointerup=b.onpointercancel=largar;por();
}

/* ---------- conta: as mesmas favoritas em todos os aparelhos ---------- */
const paraConta=()=>favs.map(({id,n,u,s,l,pais})=>({id,n,u,s,l,pais}));
async function enviar(){
  if(!conta.ligado()||!ler("porenviar",false))return;
  const l=JSON.stringify(paraConta());
  try{await conta.escrever(paraConta());if(l===JSON.stringify(paraConta()))gravar("porenviar",false)}catch(e){}
}
function daConta(l){
  const c=ler("conta",null);if(!c)return;
  if(ler("juntar",null)===c.uid){ /* acabou de entrar: junta as deste aparelho às da conta */
    localStorage.removeItem("onair:juntar");
    const n=[...l||[],...favs.filter(f=>!(l||[]).some(x=>x.id===f.id))];
    return mudarFavs(n,!!l&&n.length===l.length);
  }
  if(ler("porenviar",false))return enviar();
  if(l&&JSON.stringify(l.map(r=>r.id))!==JSON.stringify(favs.map(r=>r.id)))mudarFavs(l,true);
}
let aLigar=null;
const ligarConta=()=>aLigar||=(async()=>{
  /* dados() pode chegar antes de se saber o nome: espera por ele */
  let pronta;const espera=new Promise(ok=>{pronta=ok});
  const c=await conta.ligar({dados:l=>espera.then(()=>daConta(l)),cair:pintarConta});
  if(c){
    const ultima=ler("ultimaconta",null);
    if(!ler("conta",null)){
      /* outra pessoa neste aparelho: ficam só as favoritas da conta dela */
      if(ultima&&ultima!==c.uid){favs=[];gravar("favoritas",[]);gravar("porenviar",false)}
      gravar("juntar",c.uid);
    }
    gravar("conta",c);gravar("ultimaconta",c.uid);
  }else localStorage.removeItem("onair:conta");
  pronta();pintarConta();return c;
})().finally(()=>{aLigar=null});
function pintarConta(){
  const c=ler("conta",null);
  $("conta").hidden=!!c;for(const i of ["quemsou","botoesconta"])$(i).hidden=!c;
  if(c){$("inicial").textContent=c.nome[0].toUpperCase();$("contanome").textContent=c.nome;
    $("contasub").textContent=conta.ligado()?"As tuas favoritas estão guardadas na conta.":"Sem ligação à conta. As favoritas seguem quando houver rede."}
}
const PORQUE=[[/^casa$/,"Esse e-mail é da app Casa Martins. Usa outro, ou só um nome."],[/email-already/,"Já existe uma conta com esse nome. Se é tua, toca em Entrar."],
  [/weak-password/,"A palavra-passe tem de ter pelo menos 6 letras ou números."],[/invalid-email|missing-email/,"Escreve um e-mail, ou um nome só com letras e números."],
  [/too-many/,"Demasiadas tentativas. Espera uns minutos."],[/invalid|wrong|not-found|missing-password/,"O nome ou a palavra-passe não estão certos."]];
const porque=e=>PORQUE.find(([r])=>r.test(e.code||e.message))?.[1]||"Não consegui ligar. Vê se tens internet e tenta outra vez.";
let nova=false;
function modo(n){
  nova=n;$("ctitulo").textContent=n?"Criar conta":"Entrar na OnAir";$("cok").textContent=n?"Criar conta":"Entrar";
  for(const b of $("modos").children)b.setAttribute("aria-pressed",!!b.dataset.m===n);
  $("esqueci").hidden=n;$("csenha").autocomplete=n?"new-password":"current-password";$("csenha").placeholder=n?"Palavra-passe (6 ou mais)":"Palavra-passe";$("cerro").textContent="";
}
$("conta").onclick=()=>{modo(false);$("dconta").showModal()};
$("modos").onclick=e=>{const b=e.target.closest("button");if(b)modo(!!b.dataset.m)};
const ver=(b,sim)=>{b.setAttribute("aria-pressed",sim);b.previousElementSibling.type=sim?"text":"password"};
for(const b of document.querySelectorAll(".olho"))b.onclick=()=>ver(b,b.getAttribute("aria-pressed")!=="true");
for(const i of ["dconta","dsenha"])$(i).addEventListener("close",()=>{for(const b of $(i).querySelectorAll(".olho"))ver(b,false)});
$("fconta").onsubmit=async e=>{
  e.preventDefault();if($("cok").disabled)return;
  $("cok").disabled=true;$("cerro").textContent="Um momento…";
  try{
    await conta.entrar($("cnomeconta").value,$("csenha").value,nova);
    const c=await ligarConta();if(!c)throw new Error("rede");
    $("csenha").value="";$("dconta").close();$("definicoes").close();aviso(`Olá, ${c.nome}. As tuas favoritas ficam na conta.`);
  }catch(x){$("cerro").textContent=porque(x)}
  $("cok").disabled=false;
};
$("esqueci").onclick=async()=>{
  const q=$("cnomeconta").value;
  if(!q.includes("@")){$("cerro").textContent="Só dá para recuperar contas criadas com e-mail. Escreve-o em cima.";return}
  try{await conta.recuperar(q);$("cerro").textContent="Se houver conta com esse e-mail, chega lá uma mensagem para escolheres outra palavra-passe."}catch(x){$("cerro").textContent=porque(x)}
};
$("mudarsenha").onclick=()=>{$("fsenha").reset();$("squem").value=ler("conta",null)?.nome||"";$("serro").textContent="";$("dsenha").showModal()};
$("fsenha").onsubmit=async e=>{
  e.preventDefault();if($("sok").disabled)return;
  if($("snova").value!==$("soutra").value){$("serro").textContent="As duas palavras-passe novas não são iguais.";return}
  $("sok").disabled=true;$("serro").textContent="Um momento…";
  try{await conta.mudarSenha($("satual").value,$("snova").value);$("fsenha").reset();$("dsenha").close();aviso("Palavra-passe mudada. Serve também no Norteo.")}
  catch(x){$("serro").textContent=/invalid|wrong/.test(x.code||"")?"A palavra-passe de agora não está certa.":porque(x)}
  $("sok").disabled=false;
};
$("terminar").onclick=()=>$("dsair").showModal();
$("sair").onclick=async()=>{
  if($("sair").disabled)return;$("sair").disabled=true;
  await Promise.race([enviar(),new Promise(ok=>setTimeout(ok,3000))]);
  try{await conta.sair()}catch(x){aviso("Preciso de internet para terminar a sessão.");return}finally{$("sair").disabled=false}
  for(const k of ["conta","juntar"])localStorage.removeItem("onair:"+k);
  pintarConta();$("dsair").close();aviso("Sessão terminada. As favoritas continuam neste aparelho.");
};
const religar=()=>{if(ler("conta",null)&&!document.hidden)conta.ligado()?enviar():ligarConta().catch(()=>{})};
addEventListener("online",religar);document.addEventListener("visibilitychange",religar);
pintarConta();religar();

/* ---------- desligar sozinho ---------- */
let fim=0;
function verTempo(){
  if(fim&&Date.now()>=fim){fim=0;leitor.parar();aviso("Desliguei a rádio, como pediste.")}
  $("dormirt").textContent=fim?`Desliga daqui a ${Math.ceil((fim-Date.now())/60000)} min`:"Desligar sozinho";
  $("ddormirt").textContent=fim?Math.ceil((fim-Date.now())/60000)+" min":"Não";$("semtempo").hidden=!fim;
}
setInterval(verTempo,5000);verTempo();
$("dormir").onclick=$("ddormir").onclick=()=>$("tempos").showModal();
for(const b of document.querySelectorAll("[data-min]"))b.onclick=()=>{const m=+b.dataset.min;fim=m?Date.now()+m*60000:0;verTempo();$("tempos").close();aviso(m?`A rádio desliga-se daqui a ${m} minutos.`:"Já não se desliga sozinha.")};
for(const d of document.querySelectorAll("dialog"))d.onclick=e=>{if(e.target===d&&d.id!=="carro"||e.target.closest("[data-fechar]"))d.close()};

/* ---------- instalar, como no Norteo ---------- */
const UA=navigator.userAgent, SO=/iPhone|iPad|iPod/.test(UA)||(/Macintosh/.test(UA)&&navigator.maxTouchPoints>1)?"ios":/Android/.test(UA)?"android":"";
const instalada=matchMedia("(display-mode:standalone)").matches||navigator.standalone||leitor.nativo;
let convite=null;
$("instalar").hidden=$("dinstalar").hidden=!!instalada;
addEventListener("beforeinstallprompt",e=>{e.preventDefault();convite=e});
addEventListener("appinstalled",()=>{$("instalar").hidden=$("dinstalar").hidden=true;aviso("Instalada. Abre-a pelo ícone OnAir.")});
$("instalar").onclick=$("dinstalar").onclick=async()=>{
  if(!SO&&convite){const c=convite;convite=null;c.prompt();return}
  $("ios").hidden=SO!=="ios";$("android").hidden=SO!=="android";$("pc").hidden=!!SO;$("comoinstalar").showModal();
};

/* ---------- definições: ficam neste aparelho ---------- */
const nr=v=>v.replace("onair-v","");
delete def.cor;delete def.fundo; // escolhas que houve até à versão 19
const definir=(k,v)=>{def[k]=v;gravar("definicoes",def);aspeto()};
$("dinicio").value=def.inicio||"";$("dletras").checked=!!def.letras;$("dtocar").checked=!!def.tocar;$("dpoupar").checked=!!def.poupar;leitor.poupar(!!def.poupar,false);
const pintarTema=()=>{for(const b of $("temas").children)b.setAttribute("aria-pressed",b.dataset.t===(def.tema||""))};pintarTema();
$("temas").onclick=e=>{const b=e.target.closest("button");if(b){definir("tema",b.dataset.t);pintarTema()}};
$("dinicio").onchange=()=>definir("inicio",$("dinicio").value);
$("dletras").onchange=()=>definir("letras",$("dletras").checked);
$("dpoupar").onchange=async()=>{
  const sim=$("dpoupar").checked, r=agora;definir("poupar",sim);
  if(!sim||leitor.estado!=="tocar"){leitor.poupar(sim);return aviso(sim?"A poupar dados.":"Qualidade normal.")}
  await leitor.poupar(true);
  if(def.poupar&&agora===r){const g=leves.guardada(r);aviso(g?`${r.n}: a usar a emissão mais leve.`:g===null?`Não encontrei uma emissão mais leve da ${r.n}.`:"Não consegui procurar agora. Tento outra vez quando voltares a ligar a rádio.")};
};
$("dcarro").checked=!!def.carro;
$("dcarro").onchange=()=>{const s=$("dcarro").checked;definir("carro",s);$("abrecarro").hidden=!s;if(s){$("definicoes").close();abrirCarro()}};
$("dtocar").onchange=()=>definir("tocar",$("dtocar").checked);
$("dlimpar").onclick=()=>{ouvidas=[];gravar("ouvidas",[]);if(separador!=="mundo"&&separador!=="portugal")mostrar();aviso("Lista apagada. As favoritas ficaram.")};
$("definir").onclick=()=>{pintarConta();if(!$("datualizar").disabled)$("versao").textContent="Versão "+nr(VERSAO);$("definicoes").showModal();$("definicoes").scrollTop=0};

/* ---------- atualizar, como no Norteo ---------- */
async function publicada(){
  const r=await fetch("sw.js?"+Date.now(),{cache:"no-store"});if(!r.ok)throw new Error(r.status);
  const v=/VERSION="(onair-v\d+)"/.exec(await r.text())?.[1];if(!v)throw new Error("versao");return v;
}
/* Instala os ficheiros novos todos e só depois recarrega, para não misturar versões. Se estava a tocar, retoma. */
async function atualizar(){
  const r=await navigator.serviceWorker?.getRegistration();
  if(r){
    await r.update();const n=r.installing||r.waiting;
    if(n&&n.state!=="activated")await new Promise((ok,mal)=>{const t=setTimeout(()=>mal(new Error("tempo")),45000);const ve=()=>{if(n.state==="activated"){clearTimeout(t);ok()}else if(n.state==="redundant"){clearTimeout(t);mal(new Error("falhou"))}};n.addEventListener("statechange",ve);ve()});
  }
  if(["tocar","ligar","semrede"].includes(leitor.estado)){try{sessionStorage.setItem("onair:retomar","1")}catch(e){}leitor.parar()}
  location.reload();
}
async function porAtualizar(b,dizer){
  b.disabled=true;dizer("A atualizar…");
  try{await atualizar()}catch(e){dizer("Não consegui atualizar. Vê se tens rede e tenta outra vez.");b.disabled=false}
}
$("datualizar").onclick=async()=>{
  const b=$("datualizar"), dizer=t=>{$("versao").textContent=t};b.disabled=true;dizer("A procurar…");
  try{
    if(await publicada()===VERSAO){dizer(`Versão ${nr(VERSAO)}. Já tens a mais recente.`);b.disabled=false;return}
  }catch(e){dizer("Não consegui ver se há versão nova. Vê se tens rede.");b.disabled=false;return}
  porAtualizar(b,dizer);
};
/* O balão sai da roda dentada. "Agora não" cala-o para essa versão; fica o pontinho na roda. */
let vistoEm=0, calada="";
$("novidade").onclick=()=>{$("bdepois").hidden=true;porAtualizar($("novidade"),x=>{$("btexto").textContent=x}).then(()=>{$("bdepois").hidden=false})};
$("bdepois").onclick=async()=>{$("balao").hidden=true;try{calada=await publicada()}catch(e){}};
async function haNova(){
  if(document.hidden||Date.now()-vistoEm<15e3||$("novidade").disabled)return;
  vistoEm=Date.now();
  try{const v=await publicada(), ha=v!==VERSAO;$("definir").classList.toggle("nova",ha);$("balao").hidden=!ha||v===calada}catch(e){vistoEm=0}
}
setTimeout(haNova,2000);document.addEventListener("visibilitychange",haNova);addEventListener("pageshow",haNova);addEventListener("online",haNova);setInterval(haNova,6e4);
let retomar=false;try{retomar=!!sessionStorage.getItem("onair:retomar");sessionStorage.removeItem("onair:retomar")}catch(e){}

mostrar();pintarMostrador();if(def.carro)abrirCarro();
if((def.tocar||retomar)&&agora)leitor.tocar(agora);
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").then(r=>r.update()).catch(()=>{}); // guarda já a cópia mais nova
if(window.AndroidRadio&&AndroidRadio.pronta)AndroidRadio.pronta(); // a app Android tira o símbolo de abertura
