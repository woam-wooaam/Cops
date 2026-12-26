'use strict';
/* Navigation des menus à la manette : croix / stick gauche pour choisir, A valider, B retour, Start reprendre.
   La surbrillance n'apparaît qu'après une action à la manette ; un toucher d'écran la masque. */
(function(){
const $=G.$;
const OVS=['endOv','netWait','pauseOv','lanOv','soloOv','shareOv','guideOv','nameOv','profOv','splitOv','menu'];
const SEL='button,input,summary,.room,.mapb,.ldb';
const BACK=['btnResume','btnSoloBack','btnShareBack','btnGuideBack','btnNameBack','btnProfBack','btnSplitBack','btnJoinCancel','btnHostCancel','btnLanBack'];
let cur=null,lastOv=null,mode=false,prev=[[],[]],held=null,repT=0;

// style.display (inline) d'abord : évite getComputedStyle à chaque image quand une manette est branchée (Shield)
function topOv(){for(const id of OVS){const e=$(id);if(!e)continue;const d=e.style.display;if(d?d!=='none':getComputedStyle(e).display!=='none')return e;}return null;}
function pads(){try{const ps=navigator.getGamepads?navigator.getGamepads():[];const l=[];for(const p of ps)if(p&&p.connected)l.push(p);return l;}catch(e){return [];}}
function visible(e){
  if(e.disabled||e.classList.contains('off'))return false;
  const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;
  const st=getComputedStyle(e);if(st.visibility==='hidden'||st.display==='none'||st.pointerEvents==='none')return false;
  const d=e.closest('details');if(d&&!d.open&&e.tagName!=='SUMMARY')return false;
  return true;
}
function items(ov){return [...ov.querySelectorAll(SEL)].filter(visible);}
function setCur(e){
  if(cur)cur.classList.remove('gpf');cur=e;
  if(e&&mode){e.classList.add('gpf');try{e.scrollIntoView({block:'nearest',inline:'nearest'});}catch(x){}}
}
function pickDefault(ov){
  const it=items(ov);
  const first=it.find(e=>e.classList.contains('mode'))||it.find(e=>e.classList.contains('room'))||it.find(e=>e.classList.contains('go')&&!e.classList.contains('alt')&&!/Back|Cancel|Quit/.test(e.id))||it[0];
  setCur(first||null);
}
function move(dx,dy){
  const ov=topOv();if(!ov)return;const it=items(ov);
  if(!cur||!it.includes(cur)){pickDefault(ov);return;}
  const a=cur.getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2;let best=null,bs=1e9;
  for(const e of it){if(e===cur)continue;
    const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    const along=(x-ax)*dx+(y-ay)*dy,across=Math.abs((x-ax)*dy)+Math.abs((y-ay)*dx);
    if(along<=4)continue;const sc=along+across*2.2+(across>along*2.5?(dy?1e5:1e9):0);if(sc<bs){bs=sc;best=e;}}
  if(best&&bs<1e9){setCur(best);tick();}
}
function tick(){if(G.audio&&G.audio.ctx&&!G.audio.muted)try{const c=G.audio.ctx,o=c.createOscillator(),g=c.createGain();o.frequency.value=660;g.gain.setValueAtTime(0.03,c.currentTime);g.gain.exponentialRampToValueAtTime(0.0001,c.currentTime+0.05);o.connect(g);g.connect(G.audio.master);o.start();o.stop(c.currentTime+0.06);}catch(e){}}
function activate(){
  if(!cur)return;const e=cur;G.initAudio();
  if(e.tagName==='INPUT'){e.focus();return;}
  lockUntil=performance.now()+400;
  e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'touch'}));
  e.click();
}
function back(){
  const ov=topOv();if(!ov)return;
  const ae=document.activeElement;if(ae&&ae.tagName==='INPUT'){ae.blur();return;}
  for(const id of BACK){const e=$(id);if(e&&ov.contains(e)&&visible(e)){setCur(e);activate();return;}}
  if(ov.id==='endOv'){const b=[...ov.querySelectorAll('#endBtns button')].pop();if(b){setCur(b);activate();}}
}
G.padUI={active:()=>!!topOv()||performance.now()<lockUntil};
let lockUntil=0;

addEventListener('pointerdown',e=>{if(e.isTrusted&&mode){mode=false;if(cur)cur.classList.remove('gpf');}},true);

let last=performance.now();
function loop(now){
  requestAnimationFrame(loop);
  const dt=Math.min(0.1,(now-last)/1000);last=now;
  // Sans manette : évite getComputedStyle() sur chaque overlay à chaque image.
  if(!mode&&!pads().length)return;
  const ov=topOv();
  if(ov!==lastOv){lastOv=ov;if(cur)cur.classList.remove('gpf');cur=null;if(ov&&mode)pickDefault(ov);}
  const ps=pads();
  if(!ov){ps.forEach((p,i)=>{if(i<2)prev[i]=p.buttons.map(b=>b.pressed);});held=null;return;}
  let dir=null;
  ps.slice(0,2).forEach((p,i)=>{
    const b=p.buttons.map(x=>x.pressed),pv=prev[i]||[],edge=k=>b[k]&&!pv[k];
    const ax=p.axes[0]||0,ay=p.axes[1]||0;
    if(b[12]||ay<-0.55)dir='u';else if(b[13]||ay>0.55)dir='d';else if(b[14]||ax<-0.55)dir='l';else if(b[15]||ax>0.55)dir='r';
    const any=b.some(Boolean)||Math.abs(ax)>0.55||Math.abs(ay)>0.55;
    if(any&&!mode){mode=true;if(cur&&items(ov).includes(cur))cur.classList.add('gpf');else pickDefault(ov);prev[i]=b;held=dir;repT=0.38;dir=null;return;}
    if(edge(0)){if(!cur)pickDefault(ov);else activate();}
    if(edge(1))back();
    if(ov.id==='guideOv'&&G.guideTab){if(edge(4))G.guideTab(-1);if(edge(5))G.guideTab(1);const sy=p.axes[3]||0;if(Math.abs(sy)>0.2)$('gdBody').scrollTop+=sy*dt*700;}
    if(edge(9)){if(ov.id==='pauseOv'){const r=$('btnResume');if(r){setCur(r);activate();}}else activate();}
    prev[i]=b;
  });
  if(cur&&!cur.isConnected){cur=null;if(mode)pickDefault(ov);}
  if(dir){
    if(dir!==held){held=dir;repT=0.38;go(dir);}
    else{repT-=dt;if(repT<=0){repT=0.13;go(dir);}}
  }else held=null;
}
function go(d){move(d==='l'?-1:d==='r'?1:0,d==='u'?-1:d==='d'?1:0);}
requestAnimationFrame(loop);
})();
