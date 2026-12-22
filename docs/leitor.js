/* Toca uma emissão em direto e não desiste à primeira: experimenta cada endereço, procura outros e volta a ligar se cair.
   No APK o som é do Android (window.AndroidRadio), para continuar com o ecrã apagado; no resto é um <audio>, com hls.js onde faz falta. */
export const nativo=window.AndroidRadio||null;
const aud=new Audio();aud.preload="none";
const apple=/Apple/.test(navigator.vendor);
const ehHls=u=>/\.m3u8(\?|$)/i.test(u);
const ESPERA=15000, PAUSAS=[1000,3000,8000,15000,30000];

let hls=null, radio=null, quer=false, lista=[], indice=0, procurou=false, tocou=false, voltas=0, vez=0, relogio=0;
let mudou=()=>{}, outros=async()=>[];
/* poupar dados: começa pela emissão mais leve que se conhecer. guardada(r): {u,b}, null se não há nenhuma, undefined se ainda não se procurou */
let poupa=false, leves={guardada:()=>null,procurar:async()=>null,estragada(){}}, procuradaEm=0;
export let leveAgora=0; // kbps da emissão leve que está a dar, ou 0
/* estados: "parada", "ligar", "tocar", "semrede", "erro", "toque" (o browser pede um toque),
   "pausa" (o telemóvel calou-a: chamada, outra app, auscultadores tirados) */
export let estado="parada";
const por=e=>{estado=e;mudou(e,radio)};
export const ligar=o=>{mudou=o.mudou;outros=o.outros;leves=o.leves};

/* cada endereço pode ter duas maneiras de tocar */
function maneiras(urls){
  const r=[];
  for(let u of urls){
    if(nativo){r.push([u,"nativo"]);continue}
    if(location.protocol==="https:")u=u.replace(/^http:/,"https:");
    if(!ehHls(u))r.push([u,"audio"]);
    else r.push(...(apple?["audio","hls"]:["hls","audio"]).map(m=>[u,m]));
  }
  return r.filter((x,i)=>r.findIndex(y=>y[0]===x[0]&&y[1]===x[1])===i);
}
function largar(){
  clearTimeout(relogio);tocou=false;
  if(hls){hls.destroy();hls=null}
}
function calar(){
  largar();
  if(nativo)nativo.parar();
  else{aud.pause();aud.removeAttribute("src");aud.load()}
}
let pedidoHls;
const biblioteca=()=>window.Hls?Promise.resolve():pedidoHls||=new Promise((ok,mal)=>{
  const s=document.createElement("script");s.src="lib/hls.light.min.js";s.onload=ok;
  s.onerror=()=>{pedidoHls=null;s.remove();mal()};document.head.append(s);
});

/* no iPhone: som contínuo, que o GPS pode baixar enquanto fala */
const sessao=nativo?null:navigator.audioSession;
export function tocar(r){try{if(sessao)sessao.type="playback"}catch(e){}radio=r;quer=true;voltas=0;recomecar()}
export function parar(){quer=false;vez++;calar();por("parada")}
export const alternar=()=>quer&&estado!=="erro"&&estado!=="toque"&&estado!=="pausa"?parar():radio&&tocar(radio);

const aLeve=()=>poupa&&leves.guardada(radio)||null;
/* Toca já a normal e troca quando a leve aparecer: esperar antes de tocar perdia o toque do dedo, que o iPhone exige */
async function procurarLeve(){
  const r=radio;if(!poupa||!r||leves.guardada(r)!==undefined)return;
  const g=await leves.procurar(r).catch(()=>null);
  if(g&&poupa&&quer&&radio===r&&estado==="tocar")recomecar();
}
export async function poupar(sim,jaTocar=true){
  poupa=sim;if(hls)hls.autoLevelCapping=sim?0:-1;
  if(!jaTocar||!quer||estado!=="tocar")return;
  if(!sim){if(leveAgora)recomecar()}
  else if(aLeve())recomecar();else await procurarLeve();
}
function recomecar(){lista=maneiras([...aLeve()?[aLeve().u]:[],...radio.u]);indice=0;procurou=false;por("ligar");tentar()}
async function tentar(){
  const v=++vez;largar();
  if(indice>=lista.length){
    if(!procurou){
      procurou=true;
      const novos=maneiras(await outros(radio).catch(()=>[]));
      if(v!==vez)return;
      lista.push(...novos.filter(n=>!lista.some(x=>x[0]===n[0]&&x[1]===n[1])));
      if(indice<lista.length)return tentar();
    }
    if(!navigator.onLine)return por("semrede");
    /* já tinha tocado: a ligação caiu, vale a pena insistir */
    if(voltas>0&&voltas<=PAUSAS.length){relogio=setTimeout(()=>{if(v===vez){voltas++;recomecar()}},PAUSAS[voltas-1]);return}
    calar();return por("erro");
  }
  const [u,modo]=lista[indice], g=aLeve();
  leveAgora=g&&u.replace(/^http:/,"https:")===g.u.replace(/^http:/,"https:")?g.b:0;
  relogio=setTimeout(()=>falhou(v),ESPERA);
  if(modo==="nativo"){nativo.tocar(v,u,radio.n,radio.s||"",radio.l||"");return}
  if(modo==="hls"){
    try{await biblioteca()}catch(e){return falhou(v)}
    if(v!==vez)return;
    if(!window.Hls.isSupported())return falhou(v);
    hls=new window.Hls({liveDurationInfinity:true,backBufferLength:10,maxBufferLength:30,...poupa?{startLevel:0}:{}});
    if(poupa)hls.autoLevelCapping=0;
    hls.on("hlsError",(_,d)=>{if(d.fatal)falhou(v)});
    hls.loadSource(u);hls.attachMedia(aud);
  }else aud.src=u;
  aud.play().catch(e=>{
    if(v!==vez)return;
    if(e.name==="NotAllowedError"){quer=false;vez++;calar();por("toque")}
    else if(e.name!=="AbortError")falhou(v);
  });
}
function falhou(v){
  if(v!==vez||!quer||estado==="pausa")return;
  if(tocou){ /* estava a tocar e caiu: começa outra vez pelo mesmo endereço */
    vez++;largar();voltas=Math.max(voltas,1);por(navigator.onLine?"ligar":"semrede");
    const w=vez;relogio=setTimeout(()=>{if(w===vez&&quer)tentar()},PAUSAS[0]);return;
  }
  if(leveAgora&&navigator.onLine&&lista[indice+1]?.[0]!==lista[indice][0])leves.estragada(radio);
  indice++;tentar();
}
function aTocar(){
  if(!quer)return;
  clearTimeout(relogio);tocou=true;if(estado!=="tocar")por("tocar");
  if(poupa&&procuradaEm!==vez){procuradaEm=vez;procurarLeve()}
  /* um minuto seguido sem cair: esquece as quedas anteriores */
  const v=vez;relogio=setTimeout(()=>{if(v===vez)voltas=1},60000);
}
function aEspera(v){
  if(v!==vez||!quer||!tocou)return;
  por("ligar");clearTimeout(relogio);relogio=setTimeout(()=>falhou(v),ESPERA);
}
aud.addEventListener("playing",aTocar);
aud.addEventListener("waiting",()=>aEspera(vez));
aud.addEventListener("ended",()=>falhou(vez));
aud.addEventListener("error",()=>{if(aud.getAttribute("src")&&!hls)falhou(vez)});
/* Pausa que veio do telemóvel: não larga a emissão, para o próprio telemóvel a poder retomar ("playing" outra vez).
   No iPhone sabe-se quando a interrupção acaba (chamada, voz do GPS); tirar os auscultadores não é interrupção e não retoma. */
let interrompida=false;
aud.addEventListener("pause",()=>{
  if(!quer||!tocou||aud.ended||aud.error||!aud.paused)return;
  clearTimeout(relogio);tocou=false;interrompida=sessao?.state==="interrupted";por("pausa");
});
sessao?.addEventListener?.("statechange",()=>{
  if(!quer||estado!=="pausa")return;
  if(sessao.state==="interrupted")interrompida=true;
  else if(sessao.state==="active"&&interrompida){interrompida=false;const v=vez;aud.play().catch(()=>{if(v===vez&&quer&&estado==="pausa")recomecar()})}
});
addEventListener("online",()=>{if(quer&&estado!=="tocar"&&estado!=="pausa"){voltas=Math.max(voltas,1);recomecar()}});

/* o que o serviço do Android conta; n é a tentativa a que diz respeito */
export const comandos={};
window.onairNativo=(que,n)=>{
  if(comandos[que])return comandos[que]();
  if(n!==vez)return;
  if(que==="tocou")aTocar();else if(que==="espera")aEspera(n);else if(que==="falhou")falhou(n);else if(que==="parou"&&quer)parar();
};
export const continuar=r=>{radio=r};
