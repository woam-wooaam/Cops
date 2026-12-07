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
  $('endStats').innerHTML=html;
  const box=$('endBtns');box.innerHTML='';
  buttons.forEach(b=>{const e=document.createElement('button');e.className='go'+(b.alt?' alt':'');e.textContent=b.label;e.addEventListener('click',()=>{$('endOv').style.display='none';b.fn();});box.appendChild(e);});
  $('endOv').style.display='flex';
};
G.toMenu=function(){
  if(G.active&&G.active.stop)G.active.stop();
  G.active=null;G.playing=false;G.camFlip=false;G.closeOverlays();G.showGame(false);
  if(G.lobbyReset)G.lobbyReset();
  $('lanOv').style.display='none';$('soloOv').style.display='none';$('splitOv').style.display='none';$('menu').style.display='flex';
  const best=+G.store.get('patrolx_best',0)||0;$('hiTxt').textContent=best?`Record missions : ${String(best).padStart(7,'0')}`:'';
  if(G.Updater)G.Updater.check();
};
G.btn('btnMissions',()=>{$('menu').style.display='none';G.Missions.start();});
G.btn('btnLan',()=>G.Lobby.open());
$('optGfx').textContent='GRAPHISMES : '+(G.hi?'DÉTAILLÉS':'SIMPLES');$('optGfx').classList.toggle('on',G.hi);
$('optGfx').addEventListener('click',()=>{G.store.set('cops_gfx',G.hi?'lo':'hi');location.reload();});
const soloMap=G.mapPicker('soloMaps','cops_map_solo');
const upgOn=G.optToggle('optSolo');G.optToggle('optSplit');
G.btn('btnSolo',()=>{$('menu').style.display='none';$('soloOv').style.display='flex';
  const last=G.store.get('cops_diff','normal');document.querySelectorAll('#soloOv [data-d]').forEach(b=>b.style.outline=b.dataset.d===last?'3px solid #fff':'');});
document.querySelectorAll('#soloOv [data-d]').forEach(b=>G.btn(b.id,()=>{
  const d=b.dataset.d;G.store.set('cops_diff',d);$('soloOv').style.display='none';
  G.Assault.start('solo',G.store.get('cops_name','Pilote'),'Capitaine Orage',d,soloMap(),[G.loadout(0),null],{upg:upgOn()});}));
G.btn('btnSoloBack',()=>{$('soloOv').style.display='none';G.toMenu();});
G.loadoutPicker('soloLoad',0);G.loadoutPicker('lanLoad',0);G.loadoutPicker('splitLoad0',0,'J1 · BLEU');G.loadoutPicker('splitLoad1',1,'J2 · ROUGE');
const splitMap=G.mapPicker('splitMaps','cops_map_split');
G.btn('btnSplit',()=>{$('menu').style.display='none';$('splitOv').style.display='flex';});
G.btn('btnSplitGo',()=>{$('splitOv').style.display='none';G.Assault.start('local','J1','J2',null,splitMap(),[G.loadout(0),G.loadout(1)],{upg:upgOn()});});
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
  let dt=(now-last)/1000;last=now;dt=Math.min(dt,0.05);
  G.hudTick(dt);G.pollPads();G.perfTick(dt,!!G.active&&G.playing&&!paused);
  let scene=null;
  if(G.active){if(!paused)G.active.update(dt);scene=G.active.scene;}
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
}
})();
