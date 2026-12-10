'use strict';
/* Mise à jour : compare la version installée avec la dernière Release GitHub (tag build-N) et installe l'APK. */
(function(){
const {$}=G;
const REPO='woam-wooaam/cops';
const banner=$('updBanner'),txt=$('updTxt'),btn=$('btnUpd'),ver=$('verTxt');
let Up=null,info=null,pending=null,busy=false,lastCheck=0,base='';

async function init(){
  if(!G.Net.isNative){base='Version navigateur';ver.textContent=base;return;}
  Up=Capacitor.registerPlugin('Updater');
  try{info=await Up.getInfo();base='Version '+info.versionName;ver.textContent=base;}catch(e){ver.textContent='';return;}
  Up.addListener('progress',ev=>{if(busy)btn.textContent=ev.percent+' %';});
  check();
}
// force=true : appui sur la ligne « Version » du menu (pas de délai de 5 min, résultat affiché)
async function check(force){
  if(busy)return;if(pending){if(force)banner.style.display='flex';return;}
  const now=Date.now();if(!force&&(!Up||!info||now-lastCheck<5*60*1000))return;lastCheck=now;
  const say=(t,keep)=>{if(!force)return;ver.textContent=t;ver.classList.add('busy');if(!keep)setTimeout(()=>{ver.textContent=base;ver.classList.remove('busy');},4000);};
  say('Recherche de mise à jour…',true);
  try{
    const r=await fetch(`https://api.github.com/repos/${REPO}/releases/latest`,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});
    if(!r.ok){say('Impossible de vérifier (réseau)');return;}
    const j=await r.json(),m=/build-(\d+)/.exec(j.tag_name||'');if(!m){say('Impossible de vérifier');return;}
    const n=+m[1];
    if(!info){say(`Dernière version : 1.0.${n}`);return;}
    if(n<=info.versionCode){say(`À jour : 1.0.${info.versionCode} est la dernière version ✓`);return;}
    const asset=(j.assets||[]).find(a=>/\.apk$/i.test(a.name));if(!asset)return;
    pending={n,url:asset.browser_download_url,size:asset.size};
    txt.textContent=`Nouvelle version 1.0.${n} disponible (${(asset.size/1048576).toFixed(1)} Mo)`;
    btn.textContent='INSTALLER';banner.style.display='flex';say(`Nouvelle version 1.0.${n} disponible`);
  }catch(e){say('Impossible de vérifier (réseau)');}
}
async function install(){
  if(!pending||busy)return;
  busy=true;btn.textContent='0 %';
  try{
    if(!pending.ready){await Up.download({url:pending.url});pending.ready=true;}
    btn.textContent='INSTALLER';busy=false;
    const res=await Up.install();
    if(res.status==='permission')txt.textContent='Autorise « Cops » à installer des applis, puis touche à nouveau INSTALLER.';
    else txt.textContent='Confirme l\'installation dans la fenêtre Android.';
  }catch(e){busy=false;btn.textContent='RÉESSAYER';txt.textContent=(e&&e.message)||'Échec du téléchargement.';}
}
btn.addEventListener('click',install);
ver.addEventListener('click',()=>{G.initAudio&&G.initAudio();check(true);});
G.Updater={check};
init();
})();
