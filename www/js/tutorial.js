'use strict';
/* Didacticiel : partie Assaut solo sur Secteur 7, le Capitaine Orage reste immobile
   pendant que le joueur suit les étapes, puis il se réveille pour une vraie partie (facile). */
(function(){
const {$}=G;
const A=()=>G.Assault,D=()=>G.Assault.debug,me=()=>D().pilots[0];
const kind=()=>document.body.classList.contains('gp')?'pad':matchMedia('(pointer:coarse)').matches?'touch':'kb';
const dist=(a,x,z)=>Math.hypot(a.pos.x-x,a.pos.z-z);
let step=-1,timer=null,t0=0,fireT=0,start=null,doneT=0,prevSel=false;

// chaque étape : titre, consigne par type de commande (pad / touch / kb), condition de réussite
const STEPS=[
  {t:'SE DÉPLACER',pad:'Stick gauche pour te déplacer.',touch:'Pouce gauche (moitié gauche de l\'écran) pour te déplacer.',kb:'ZQSD ou flèches pour te déplacer.',
    ok:()=>dist(me(),start.x,start.z)>10},
  {t:'VISER ET TIRER',pad:'Stick droit pour viser : tu tires tout seul (ou gâchette droite).',touch:'Pouce droit pour viser : tu tires tant que tu vises (visée assistée).',kb:'Vise avec la souris, maintiens le clic gauche pour tirer.',
    ok:()=>fireT>1.2},
  {t:'MISSILES',pad:'Bouton A : salve de missiles à tête chercheuse.',touch:'Touche le bouton MISSILES : salve à tête chercheuse.',kb:'Espace : salve de missiles à tête chercheuse.',
    ok:()=>me().missCd>0.3},
  {t:'TRANSFORMATION',pad:'Bouton B : passe en hovercar. 2× plus rapide, mais plus fragile.',touch:'Bouton TRANSFORMER : passe en hovercar. 2× plus rapide, mais plus fragile.',kb:'Maj ou E : passe en hovercar. 2× plus rapide, mais plus fragile.',
    ok:()=>me().mode==='car'},
  {t:'TURBO',pad:'En hovercar, A lance le TURBO : une charge qui écrase les unités.',touch:'En hovercar, le bouton spécial lance le TURBO : une charge qui écrase les unités.',kb:'En hovercar, Espace lance le TURBO : une charge qui écrase les unités.',
    ok:()=>me().boostT>0,pre:()=>me().mode!=='car'?'Repasse d\'abord en hovercar.':''},
  {t:'MODE ROBOT',pad:'B pour redevenir robot : plus solide, avec missiles.',touch:'TRANSFORMER pour redevenir robot : plus solide, avec missiles.',kb:'Maj ou E pour redevenir robot : plus solide, avec missiles.',
    ok:()=>me().mode!=='car'},
  {t:'ACHETER UN TANK',pad:'Dans ta base, le panneau d\'achat s\'affiche en bas : croix ▲ pour un CHAR BÉLIER. Il part attaquer tout seul.',touch:'Dans ta base, le panneau d\'achat s\'affiche en bas : touche CHAR BÉLIER. Il part attaquer tout seul.',kb:'Dans ta base, le panneau d\'achat s\'affiche en bas : clique sur CHAR BÉLIER. Il part attaquer tout seul.',
    ok:()=>D().units.some(u=>u.team===0&&!u.dead)||D().spawnQ[0].length>0,
    pre:()=>$('buyPanel').classList.contains('show')?'':`Retourne dans ta base (zone de départ) : ${Math.round(dist(me(),0,D().map.spawnZ))} m.`},
  {t:'MINES',pad:'Bouton X : pose une mine derrière toi.',touch:'Bouton MINE : pose une mine derrière toi.',kb:'F : pose une mine derrière toi.',
    ok:()=>D().mines.some(m=>m.team===0),extra:'Missiles et mines sont limités : ils se rechargent dans ta base et tes avant-postes.'},
  {t:'CAPTURER UN AVANT-POSTE',all:'Va sur un avant-poste neutre et reste dans sa zone, sans ennemi dedans. Chaque avant-poste rapporte +1 point/s, soigne et recharge tes munitions.',
    ok:()=>D().outposts.some(o=>o.owner===0),
    pre:()=>{const os=D().outposts.filter(o=>o.owner!==0);if(!os.length)return '';const p=me(),o=os.reduce((a,b)=>dist(p,a.pos.x,a.pos.z)<dist(p,b.pos.x,b.pos.z)?a:b);
      const d=Math.round(dist(p,o.pos.x,o.pos.z));return d<o.zr?'Reste dans la zone…':`Le plus proche : ${d} m ${o.pos.x<p.pos.x?'à gauche':'à droite'}.`;}},
  {t:'À TOI DE JOUER !',all:'Objectif : détruire le QG rouge au fond de la carte. Tes tanks font tomber les tourelles de sa base, puis son bouclier disparaît. Le Capitaine Orage se réveille… Bonne chance !',
    ok:()=>false,last:true},
];

function txt(s){const k=kind();return s.all||s[k]||s.touch;}
function show(){
  const s=STEPS[step];if(!s)return;
  $('tutoN').textContent=s.last?'':`${step+1}/${STEPS.length-1}`;$('tutoT').textContent=s.t;
  const pre=s.pre?s.pre():'';
  $('tutoP').textContent=txt(s)+(s.extra?' '+s.extra:'');
  $('tutoH').textContent=pre;$('tutoH').style.display=pre?'block':'none';
  $('tutoSkip').style.display=s.last?'none':'';$('tutoSkip').dataset.pad=kind()==='pad'?'SEL':'';
}
function go(i){
  step=i;t0=performance.now();fireT=0;const s=STEPS[i];
  if(s&&s.last){A().release();G.store.set('cops_tuto','1');mark();G.sfx.buy&&G.sfx.buy();doneT=performance.now();G.say&&G.say('Le Capitaine Orage se réveille.');}
  else if(i>0){G.sfx.buy&&G.sfx.buy();G.message('BRAVO !',1.2,'#7dff8a');}
  show();
}
function tick(){
  const As=A();
  if(!As||As.state==='off'||G.active!==As||step<0){stop();return;}
  if(As.state!=='play'||!G.playing)return;
  const s=STEPS[step],p=me();
  if(!start)start={x:p.pos.x,z:p.pos.z};
  if(p.fire)fireT+=0.15;
  // Select (manette) pour passer l'étape
  let sel=false;try{for(const g of navigator.getGamepads?navigator.getGamepads():[])if(g&&g.buttons[8]&&g.buttons[8].pressed)sel=true;}catch(e){}
  if(sel&&!prevSel&&!s.last){prevSel=sel;go(step+1);return;}prevSel=sel;
  if(s.last){show();if(performance.now()-doneT>12000){$('tuto').style.display='none';step=-1;clearInterval(timer);timer=null;}return;}
  if(performance.now()-t0>700&&s.ok())go(step+1);else show();
}
function stop(){if(timer)clearInterval(timer);timer=null;step=-1;$('tuto').style.display='none';}
G.Tutorial={
  start(){
    $('menu').style.display='none';
    G.Assault.start('solo',G.store.get('cops_name','Pilote'),'Capitaine Orage','facile','secteur',[{pri:'mg',sec:'missile'},null],{upg:true,tuto:true});
    $('tuto').style.display='block';start=null;go(0);
    if(timer)clearInterval(timer);timer=setInterval(tick,150);
  },
  get step(){return step;},
  skip(){if(step>=0&&!STEPS[step].last)go(step+1);},
  stop,
};
G.btn('tutoSkip',()=>G.Tutorial.skip());
G.btn('btnTuto',()=>G.Tutorial.start());
const mark=()=>$('btnTuto').classList.toggle('on',G.store.get('cops_tuto','0')!=='1');mark();
})();
