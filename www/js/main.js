'use strict';
/* Menu, écrans communs et boucle principale. */
(function(){
const {$}=G;
let paused=false;
G.drawMiniPlayer=function(c,x,y,ang,color){
  c.save();c.translate(x,y);c.rotate(-ang+Math.PI);c.fillStyle=color;c.beginPath();c.moveTo(0,-4);c.lineTo(3,3);c.lineTo(-3,3);c.closePath();c.fill();c.restore();
};
G.closeOverlays=function(){['pauseOv','endOv'].forEach(id=>$(id).style.display='none');paused=false;};
G.pause=function(freeze,onQuit){
  paused=!!freeze;$('pauseOv').style.display='flex';G.resetSticks();
  $('pauseNote').textContent=freeze?'':'La partie continue pendant la pause.';
  if(freeze)G.music(false);
  G._onQuit=onQuit||G.toMenu;
};
G.btn('btnResume',()=>{$('pauseOv').style.display='none';if(paused){paused=false;G.music(true);}});
G.btn('btnQuit',()=>{$('pauseOv').style.display='none';paused=false;const f=G._onQuit;G._onQuit=null;(f||G.toMenu)();});
G.showEnd=function(title,win,html,buttons){
  G.playing=false;G.resetSticks();
  const t=$('endTitle');t.textContent=title;t.className='big '+(win?'win':'lose');
  $('endStats').innerHTML=html;$('endXp').innerHTML='';
  const box=$('endBtns');box.innerHTML='';
  buttons.forEach(b=>{const e=document.createElement('button');e.className='go'+(b.alt?' alt':'');e.textContent=b.label;e.addEventListener('click',()=>{$('endOv').style.display='none';b.fn();});box.appendChild(e);});
  $('endOv').style.display='flex';
};
/* menu principal sans défilement : le panneau est réduit pour tenir dans l'écran (petits téléphones) */
function fitMenu(){const ov=$('menu'),p=ov&&ov.querySelector('.panel');if(!p||ov.style.display==='none')return;
  p.style.transform='';const cs=getComputedStyle(ov),aw=ov.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),ah=ov.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);
  const s=Math.min(1,aw/p.offsetWidth,ah/p.offsetHeight);if(s<1)p.style.transform=`scale(${s.toFixed(3)})`;}
G.fitMenu=fitMenu;addEventListener('resize',()=>requestAnimationFrame(fitMenu));addEventListener('orientationchange',()=>setTimeout(fitMenu,250));
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitMenu);setTimeout(fitMenu,0);setTimeout(fitMenu,800);
G.toMenu=function(){
  if(G.active&&G.active.stop)G.active.stop();
  G.active=null;G.playing=false;G.camFlip=false;G.closeOverlays();G.showGame(false);
  if(G.lobbyReset)G.lobbyReset();
  $('lanOv').style.display='none';$('shareOv').style.display='none';$('guideOv').style.display='none';$('nameOv').style.display='none';G.Prog.close();G.Prog.label();$('soloOv').style.display='none';$('splitOv').style.display='none';$('menu').style.display='flex';fitMenu();
  const best=+G.store.get('patrolx_best',0)||0;$('hiTxt').textContent=best?`Record missions : ${String(best).padStart(7,'0')}`:'';
  if(G.Updater)G.Updater.check();
};
G.btn('btnMissions',()=>{$('menu').style.display='none';G.Missions.start();});
// page Commandes et règles : onglets (LB/RB à la manette)
const gdTab=k=>{document.querySelectorAll('#gdTabs .gdTab').forEach(b=>b.classList.toggle('sel',b.dataset.t===k));document.querySelectorAll('#gdBody section').forEach(s=>s.hidden=s.dataset.t!==k);$('gdBody').scrollTop=0;};
document.querySelectorAll('#gdTabs .gdTab').forEach(b=>b.addEventListener('click',()=>gdTab(b.dataset.t)));
G.guideTab=d=>{const L=[...document.querySelectorAll('#gdTabs .gdTab')],i=L.findIndex(b=>b.classList.contains('sel'));gdTab(L[(i+d+L.length)%L.length].dataset.t);};
G.btn('btnGuide',()=>{$('menu').style.display='none';$('guideOv').style.display='flex';gdTab('cmd');});
G.btn('btnGuideBack',()=>{$('guideOv').style.display='none';G.toMenu();});
// pseudo
const nameOk=()=>{G.setName($('nameIn').value);$('nameIn').blur();$('nameOv').style.display='none';G.toMenu();};
G.btn('btnName',()=>{$('menu').style.display='none';$('nameOv').style.display='flex';$('nameIn').value=G.store.get('cops_name','Pilote');setTimeout(()=>{try{$('nameIn').focus();$('nameIn').select();}catch(e){}},60);});
G.btn('btnNameOk',nameOk);
G.btn('btnNameBack',()=>{$('nameIn').blur();$('nameOv').style.display='none';G.toMenu();});
$('nameIn').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();nameOk();}});
const APK_URL='https://github.com/woam-wooaam/Cops/releases/latest/download/cops.apk';
G.btn('btnShare',()=>{$('menu').style.display='none';$('shareOv').style.display='flex';$('shareUrl').textContent=APK_URL;});
G.btn('btnShareBack',()=>{$('shareOv').style.display='none';G.toMenu();});
G.btn('btnShareCopy',()=>{const done=()=>{$('btnShareCopy').textContent='LIEN COPIÉ ✓';setTimeout(()=>$('btnShareCopy').textContent='COPIER LE LIEN',2000);};
  if(navigator.share){navigator.share({title:'Cops — Patrol-X 2098',url:APK_URL}).catch(()=>{});return;}
  try{navigator.clipboard.writeText(APK_URL).then(done,()=>{});}catch(e){}});
G.btn('btnLan',()=>G.Lobby.open());G.btn('btnOnline',()=>G.Lobby.openOnline());
$('optGfx').textContent='GRAPHISMES : '+(G.hi?'DÉTAILLÉS':'SIMPLES');$('optGfx').classList.toggle('on',G.hi);
$('optGfx').addEventListener('click',()=>{G.store.set('cops_gfx',G.hi?'lo':'hi');location.reload();});
// compteur de performances (diagnostic) : i/s, temps CPU, résolution de rendu, appels de dessin
const fpsOn=()=>G.store.get('cops_fps','0')==='1',fpsLbl=()=>{$('optFps').textContent='COMPTEUR PERF : '+(fpsOn()?'OUI':'NON');$('optFps').classList.toggle('on',fpsOn());document.body.classList.toggle('perf',fpsOn());};
fpsLbl();$('optFps').addEventListener('click',()=>{G.store.set('cops_fps',fpsOn()?'0':'1');fpsLbl();});
const soloMap=G.mapPicker('soloMaps','cops_map_solo'),soloGame=G.gamePicker('soloGames','cops_game_solo');
const upgOn=()=>true; // améliorations toujours actives
G.btn('btnSolo',()=>{$('menu').style.display='none';$('soloOv').style.display='flex';
  const last=G.store.get('cops_diff','normal');document.querySelectorAll('#soloOv [data-d]').forEach(b=>b.style.outline=b.dataset.d===last?'3px solid #fff':'');});
document.querySelectorAll('#soloOv [data-d]').forEach(b=>G.btn(b.id,()=>{
  const d=b.dataset.d;G.store.set('cops_diff',d);$('soloOv').style.display='none';
  G.Assault.start('solo',G.store.get('cops_name','Pilote'),'Capitaine Orage',d,soloMap(),[G.loadout(0),null],{upg:upgOn(),game:soloGame()});}));
G.btn('btnSoloBack',()=>{$('soloOv').style.display='none';G.toMenu();});
G.loadoutPicker('soloLoad',0);G.loadoutPicker('lanLoad',0);G.loadoutPicker('splitLoad0',0,'J1 · BLEU');G.loadoutPicker('splitLoad1',1,'J2 · ROUGE');
const splitMap=G.mapPicker('splitMaps','cops_map_split'),splitGame=G.gamePicker('splitGames','cops_game_split');
G.btn('btnSplit',()=>{$('menu').style.display='none';$('splitOv').style.display='flex';});
G.btn('btnSplitGo',()=>{$('splitOv').style.display='none';G.Assault.start('local','J1','J2',null,splitMap(),[G.loadout(0),G.loadout(1)],{upg:upgOn(),game:splitGame()});});
G.btn('btnSplitBack',()=>{$('splitOv').style.display='none';G.toMenu();});
function fullscreen(){
  try{const d=document.documentElement;if(!G.Net.isNative&&d.requestFullscreen&&!document.fullscreenElement)d.requestFullscreen().catch(()=>{});}catch(e){}
  try{screen.orientation&&screen.orientation.lock&&screen.orientation.lock('landscape').catch(()=>{});}catch(e){}
}
$('menu').addEventListener('click',fullscreen,{once:true});

let last=performance.now(),orbit=0;
G.loadModels(()=>{G.Missions.prepare();G.toMenu();last=performance.now();requestAnimationFrame(frame);});
let frozenDrawn=false,shadowFrame=0;
function frame(now){
  requestAnimationFrame(frame);
  // Économie batterie : menu à ~30 i/s, pause figée = une seule image puis plus de rendu.
  if(!G.active&&now-last<30)return;
  if(G.active&&paused){if(frozenDrawn){last=now;return;}frozenDrawn=true;}else frozenDrawn=false;
  let dt=(now-last)/1000;last=now;const rawDt=dt;dt=Math.min(dt,0.05);
  G.hudTick(dt);G.pollPads();G.perfTick(dt,!!G.active&&G.playing&&!paused,G.lastCpu);
  const t0=performance.now();G.renderer.info.reset();
  let scene=null;
  if(G.active){if(!paused)G.active.update(dt);scene=G.active.scene;}
  const t1=performance.now();
  if(!scene)scene=G.Prog.scene(dt);
  if(!scene){
    scene=G.Missions.scene;orbit+=dt*0.06;
    G.camera.position.set(Math.sin(orbit)*70,55,Math.cos(orbit)*70);G.camera.lookAt(0,0,0);
  }
  G.sunFollow(scene,G.camT.x,G.camT.z,G.split);
  // Qualité réduite : ombres recalculées une image sur deux
  const sm=G.renderer.shadowMap;if(G.fxLow&&sm.enabled){sm.autoUpdate=false;if(shadowFrame^=1)sm.needsUpdate=true;}else sm.autoUpdate=true;
  if(G.post)G.post.begin();
  if(G.active&&G.active.render&&G.active.scene===scene)G.active.render();else G.renderer.render(scene,G.camera);
  if(G.post)G.post.end();
  G.lastCpu=performance.now()-t0;perfHud(rawDt,t1-t0,performance.now()-t1);
  if(!G.Shell.booted)G.Shell.ok(); // première image affichée : cette version démarre bien
}
let pN=0,pT=0,pU=0,pR=0,pMax=0;
function perfHud(dt,u,r){if(!document.body.classList.contains('perf'))return;pN++;pT+=dt;pU+=u;pR+=r;pMax=Math.max(pMax,dt);if(pT<0.5)return;
  const I=G.renderer.info.render,sz=G.renderer.getDrawingBufferSize(new THREE.Vector2());
  $('perfHud').textContent=`${Math.round(pN/pT)} i/s · pire ${Math.round(pMax*1000)} ms · jeu ${(pU/pN).toFixed(1)} ms · rendu ${(pR/pN).toFixed(1)} ms · ${sz.x}×${sz.y} (×${G.resScale}) · ${I.calls} appels · ${Math.round(I.triangles/1000)}k tri${G.fxLow?' · allégé':''}`;
  pN=pT=pU=pR=pMax=0;}
})();
