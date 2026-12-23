/* Conta da OnAir, para ter as favoritas em todos os aparelhos. É opcional.
   É a mesma do Norteo: cada conta tem um espaço só dela, households/RUMO…, com um código que só ela conhece; aqui só se mexe em files/onair. */
const SDK="https://www.gstatic.com/firebasejs/12.19.0/firebase-", SUFIXO="@rumo-gps.invalid";
let F=null, codigo="", largar=null, aCarregar=null;
const letras=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%32]).join("");
const carregar=()=>aCarregar||=(async()=>{
  const [c,A,U,D]=await Promise.all([import("./firebase-config.js"),...["app","auth","firestore"].map(n=>import(`${SDK}${n}.js`))]);
  /* o nome "onair" separa esta sessão das outras apps do mesmo endereço */
  const app=A.initializeApp(c.default,"onair"), auth=U.getAuth(app), db=D.getFirestore(app);
  if(self.FIREBASE_EMULATORS){U.connectAuthEmulator(auth,"http://127.0.0.1:9099",{disableWarnings:true});D.connectFirestoreEmulator(db,"127.0.0.1",8080)}
  auth.languageCode="pt";await auth.authStateReady();F={U,D,auth,db};
})().catch(e=>{aCarregar=null;throw e});

/* Aceita um e-mail ou só um nome, como no Norteo */
const comoEmail=q=>{q=q.trim();return q.includes("@")?q:q.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g,".")+SUFIXO};
export async function entrar(quem,senha,nova){
  await carregar();
  await F.U[nova?"createUserWithEmailAndPassword":"signInWithEmailAndPassword"](F.auth,comoEmail(quem),senha);
}
export async function recuperar(email){await carregar();await F.U.sendPasswordResetEmail(F.auth,email.trim())}

async function espaco(u){
  const {D,db}=F, eu=D.doc(db,"users",u.uid), s=await D.getDoc(eu);
  codigo=s.exists()&&s.get("code")||"";
  if(codigo&&!codigo.startsWith("RUMO")){codigo="";await F.U.signOut(F.auth);throw new Error("casa")}
  if(codigo)return;
  const c="RUMO"+letras(28);
  await D.setDoc(D.doc(db,"households",c),{created:D.serverTimestamp(),by:u.uid});
  await D.setDoc(D.doc(db,"households",c,"members",u.uid),{joined:D.serverTimestamp()});
  await D.setDoc(eu,{code:c,updated:D.serverTimestamp()});codigo=c;
}
const folha=()=>F.D.doc(F.db,"households",codigo,"files","onair");
/* Liga-se com a sessão que houver. Devolve {uid,nome}, ou null se for preciso entrar.
   dados(lista): as favoritas da conta, ou null se ainda não tem nenhumas; cair(): perdeu-se a ligação */
export async function ligar({dados,cair}){
  await carregar();const u=F.auth.currentUser;if(!u)return null;
  await espaco(u);desligar();
  largar=F.D.onSnapshot(folha(),{includeMetadataChanges:true},s=>{
    if(s.metadata.fromCache||s.metadata.hasPendingWrites)return; // só conta o que o servidor confirmou
    let l=null;try{l=s.exists()?JSON.parse(s.get("favoritas")):null}catch(e){}
    dados(Array.isArray(l)?l.filter(r=>r&&typeof r.id==="string"&&typeof r.n==="string"&&Array.isArray(r.u)&&r.u.every(x=>/^https?:/.test(x))):null);
  },()=>{desligar();cair()});
  return {uid:u.uid,nome:u.email.replace(SUFIXO,"")};
}
function desligar(){largar?.();largar=null}
export const ligado=()=>!!largar;
export const escrever=l=>F.D.setDoc(folha(),{id:"onair",file:"onair",favoritas:JSON.stringify(l),t:F.D.serverTimestamp()});
/* É preciso a atual: o Firebase só deixa mudar a quem acabou de provar quem é */
export async function mudarSenha(atual,nova){
  await carregar();const u=F.auth.currentUser;if(!u)throw new Error("rede");
  await F.U.reauthenticateWithCredential(u,F.U.EmailAuthProvider.credential(u.email,atual));
  await F.U.updatePassword(u,nova);
}
export async function sair(){await carregar();desligar();await F.U.signOut(F.auth)}
