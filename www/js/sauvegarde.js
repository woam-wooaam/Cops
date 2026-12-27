'use strict';
/* Premier fichier chargé. Dans l'appli Android (objet CopsShell, voir UpdaterPlugin.java) :
   1. signale une erreur survenue pendant le démarrage, pour revenir aussitôt au jeu d'origine ;
   2. garde une copie des réglages et de la progression, remise en place si la mémoire de la page est vide. */
window.CopsBoot=(function(){
const N=window.CopsShell||null;
const B={booted:false,failed:false,
  ok(){B.booted=true;if(N&&!B.failed)try{N.bootOk();}catch(e){}},
  fail(){if(B.booted||B.failed)return;B.failed=true;if(N)try{N.bootFail();}catch(e){}},
  restore(){if(!N)return;try{
    if(localStorage.length)return;
    const o=JSON.parse(N.loadStore()||'{}');for(const k in o)localStorage.setItem(k,o[k]);}catch(e){}},
  save(){if(!N)return;try{
    if(!localStorage.length)return; // rien d'utile : ne pas écraser une bonne copie
    const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);o[k]=localStorage.getItem(k);}
    N.saveStore(JSON.stringify(o));}catch(e){}}};
// erreur de code, ou fichier .js absent (les images et les avertissements de mise en page ne comptent pas)
addEventListener('error',e=>{const t=e.target;if(t&&t!==window){if(t.tagName==='SCRIPT')B.fail();}else if(!/ResizeObserver/.test(e.message||''))B.fail();},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden)B.save();});
B.restore();
return B;
})();
