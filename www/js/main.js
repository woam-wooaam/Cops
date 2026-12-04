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
  $('lanOv').style.display='none';$('menu').style.display='flex';
  const best=+G.store.get('patrolx_best',0)||0;$('hiTxt').textContent=best?`Record missions : ${String(best).padStart(7,'0')}`:'';
  if(G.Updater)G.Updater.check();
};
G.btn('btnMissions',()=>{$('menu').style.display='none';G.Missions.start();});
G.btn('btnLan',()=>G.Lobby.open());
function fullscreen(){
  try{const d=document.documentElement;if(!G.Net.isNative&&d.requestFullscreen&&!document.fullscreenElement)d.requestFullscreen().catch(()=>{});}catch(e){}
  try{screen.orientation&&screen.orientation.lock&&screen.orientation.lock('landscape').catch(()=>{});}catch(e){}
}
$('menu').addEventListener('click',fullscreen,{once:true});

G.Missions.prepare();
G.toMenu();
let last=performance.now(),orbit=0;
function frame(now){
  requestAnimationFrame(frame);
  let dt=(now-last)/1000;last=now;dt=Math.min(dt,0.05);
  G.hudTick(dt);
  let scene=null;
  if(G.active){if(!paused)G.active.update(dt);scene=G.active.scene;}
  if(!scene){
    scene=G.Missions.scene;orbit+=dt*0.06;
    G.camera.position.set(Math.sin(orbit)*70,55,Math.cos(orbit)*70);G.camera.lookAt(0,0,0);
  }
  G.renderer.render(scene,G.camera);
}
requestAnimationFrame(frame);
})();
