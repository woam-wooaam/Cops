'use strict';
/* Mise à jour : compare la version installée avec la dernière Release GitHub (tag build-N) et installe l'APK. */
(function(){
const {$}=G;
const REPO='woam-wooaam/cops';
const banner=$('updBanner'),txt=$('updTxt'),btn=$('btnUpd'),ver=$('verTxt');
let Up=null,info=null,pending=null,busy=false,lastCheck=0;

async function init(){
  if(!G.Net.isNative){ver.textContent='Version navigateur';return;}
  Up=Capacitor.registerPlugin('Updater');
  try{info=await Up.getInfo();ver.textContent='Version '+info.versionName;}catch(e){ver.textContent='';return;}
  Up.addListener('progress',ev=>{if(busy)btn.textContent=ev.percent+' %';});
  check();
}
async function check(){
  if(!Up||!info||busy||pending)return;
  const now=Date.now();if(now-lastCheck<5*60*1000)return;lastCheck=now;
  try{
    const r=await fetch(`https://api.github.com/repos/${REPO}/releases/latest`,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});
    if(!r.ok)return;
    const j=await r.json(),m=/build-(\d+)/.exec(j.tag_name||'');if(!m)return;
    const n=+m[1];if(n<=info.versionCode)return;
    const asset=(j.assets||[]).find(a=>/\.apk$/i.test(a.name));if(!asset)return;
    pending={n,url:asset.browser_download_url,size:asset.size};
    txt.textContent=`Nouvelle version 1.0.${n} disponible (${(asset.size/1048576).toFixed(1)} Mo)`;
    btn.textContent='INSTALLER';banner.style.display='flex';
  }catch(e){}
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
G.Updater={check};
init();
})();
