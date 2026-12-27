'use strict';
/* Mise à jour depuis la dernière Release GitHub (tag build-N).
   En général seul le jeu change : il est téléchargé en silence puis utilisé au lancement suivant, ou tout de suite avec RELANCER.
   Installation classique de l'APK seulement si la partie Android a changé (fichier NATIVE) ou si cette version n'a pas démarré. */
(function(){
const {$}=G;
const REPO='woam-wooaam/cops',GAP=60000; // au plus une vérification par minute (GitHub : 60 par heure)
const banner=$('updBanner'),txt=$('updTxt'),btn=$('btnUpd'),ver=$('verTxt');
let Up=null,info=null,last=0,base='',busy=false,sayT=0;
let st=null; // {n, size, kind:'ready'|'web'|'apk', done, tries}

async function init(){
  if(!G.Net.isNative){base='Version navigateur';ver.textContent=base;return;}
  Up=Capacitor.registerPlugin('Updater');
  try{info=await Up.getInfo();base='Version '+info.versionName;ver.textContent=base;}catch(e){ver.textContent='';return;}
  // premier lancement d'une version arrivée sans installation : on le dit
  if(info.downloaded&&+G.store.get('cops_ver',0)!==info.versionCode)say(`Mis à jour : ${info.versionName} ✓`,false,12000);
  G.store.set('cops_ver',info.versionCode);
  Up.addListener('progress',ev=>{if(busy==='show'&&ev.percent>=0)btn.textContent=ev.percent+' %';});
  check();
}
const mo=n=>(n/1048576).toFixed(1).replace('.',',')+' Mo';
function show(){
  if(!st)return;const v='1.0.'+st.n;
  if(st.kind==='ready'){txt.textContent=`Version ${v} prête`;btn.textContent='RELANCER';}
  else if(st.kind==='web'){txt.textContent=`Nouvelle version ${v} (${mo(st.size)})`;btn.textContent='TÉLÉCHARGER';}
  else{txt.textContent=`Nouvelle version ${v} à installer (${mo(st.size)})`;btn.textContent='INSTALLER';}
  banner.style.display='flex';if(G.fitMenu)G.fitMenu();
}
function say(t,keep,ms){clearTimeout(sayT);ver.textContent=t;ver.classList.add('busy');
  if(!keep)sayT=setTimeout(()=>{ver.textContent=base;ver.classList.remove('busy');},ms||4000);}
// force=true : appui sur la ligne « Version » du menu (résultat affiché)
async function check(force){
  if(busy){if(force)say('Téléchargement en cours…');return;}
  const now=Date.now();if(!force&&(!info||now-last<GAP))return;last=now;
  const tell=force?say:()=>{};tell('Recherche de mise à jour…',true);
  if(!info)return web(tell);
  try{
    const r=await Up.check();if(busy)return;
    if(!r.available){tell(`À jour : ${info.versionName} est la dernière version ✓`);return;}
    if(!st||st.n!==r.latest||r.ready){banner.style.display='none';st={n:r.latest,size:r.size,kind:r.ready?'ready':r.quick?'web':'apk',tries:0};}
    tell(`Nouvelle version 1.0.${st.n} disponible`);
    if(st.kind==='web'&&!r.metered&&!st.tries)fetchWeb(false);else show(); // données mobiles : on demande avant de télécharger
  }catch(e){tell('Impossible de vérifier (réseau)');}
}
// dans un navigateur : simple information
async function web(tell){
  try{const r=await fetch(`https://api.github.com/repos/${REPO}/releases/latest`,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});
    const m=r.ok&&/^build-(\d+)$/.exec((await r.json()).tag_name||'');tell(m?`Dernière version : 1.0.${m[1]}`:'Impossible de vérifier (réseau)');
  }catch(e){tell('Impossible de vérifier (réseau)');}
}
// jeu seul. visible=false : en silence. Un échec laisse le bouton TÉLÉCHARGER, un second l'installation classique
async function fetchWeb(visible){
  busy=visible?'show':'quiet';if(visible)btn.textContent='0 %';
  try{const r=await Up.fetchWeb();busy=false;st.kind=r.state==='ready'?'ready':'apk';show();}
  catch(e){busy=false;if(++st.tries>1)st.kind='apk';show();if(visible)txt.textContent=(e&&e.message)||'Échec du téléchargement.';}
}
async function install(){
  busy='show';if(!st.done)btn.textContent='0 %';
  try{
    if(!st.done){await Up.download();st.done=true;}
    busy=false;btn.textContent='INSTALLER';
    const r=await Up.install();
    txt.textContent=r.status==='permission'?'Autorise « Cops » à installer des applis, puis touche à nouveau INSTALLER.':'Confirme l\'installation dans la fenêtre Android.';
  }catch(e){busy=false;st.done=false;btn.textContent='RÉESSAYER';txt.textContent=(e&&e.message)||'Échec du téléchargement.';}
}
btn.addEventListener('click',()=>{
  if(!st||busy)return;
  if(st.kind==='ready'){G.Shell.save();txt.textContent='Nouvelle version…';Up.apply().catch(()=>{st=null;last=0;check();});}
  else if(st.kind==='web')fetchWeb(true);else install();
});
ver.addEventListener('click',()=>{G.initAudio&&G.initAudio();check(true);});
G.Updater={check,get state(){return st;}};
init();
})();
