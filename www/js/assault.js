'use strict';
/* Mode « Assaut de secteur » : 1 contre 1 en réseau (hôte BLEU / invité ROUGE), en solo contre le robot,
   ou à 3 et 4 en réseau, chacun pour soi (cartes à territoires, dernier QG debout gagne).
   L'hôte (ou le solo) fait autorité et simule tout ; l'invité pilote son robot et reçoit l'état ~15 fois/s.
   La carte (G.Maps) fournit la géométrie, les entités et les règles :
   - classic : un tank dans la base adverse = victoire ; tourelles capturées en les détruisant ; avant-postes achetés.
   - gdd     : QG à points de structure ; avant-postes capturés par présence ; tourelles liées ; revenu/s ;
               surchauffe, missiles et mines limités, rechargés aux plateformes de maintenance. */
(function(){
const {$,R,TAU,M,box,basic,part,angLerp,angDiff,TEAM}=G;
const UNAME={tank:'CHAR BÉLIER',dread:'CHAR TITAN',gun:'HÉLICO',fort:'ZEPPELIN BLINDÉ'},
      USHORT={tank:'BÉLIER',dread:'TITAN',gun:'HÉLICO',fort:'ZEPPELIN'};
const UTN=['tank','dread','gun','fort'],UT={tank:0,dread:1,gun:2,fort:3};
const ST={tank:{hp:120,sp:7,r:2.2,range:26,cd:2.0,dmg:12,reward:6,air:0},
          dread:{hp:520,sp:4.5,r:3.6,range:30,cd:1.1,dmg:16,reward:20,air:0},
          gun:{hp:110,sp:16,r:1.8,range:28,cd:0.45,dmg:4,reward:8,air:7},
          fort:{hp:600,sp:6,r:4.5,range:42,cd:1.6,dmg:7,reward:20,air:11}};
const MAXU=8,SNAP=1/15,SEND=1/20,AMMO_M=4,AMMO_H=3,MAX_MINES=6;
/* équipes en jeu (TE) et côté de chaque base : sgn = +1 au sud, -1 au nord ; ofx = décalage en x (cartes à 3 et 4) */
let TE=[0,1];
const sgn=t=>G.sideOf(MAP,t).s,ofx=t=>G.sideOf(MAP,t).x,ffa=()=>TE.length>2,each=v=>[v,v,v,v];
let out=each(false),rank=[],gone=[],names=[],peerOf=[],lastRxA=[];  // éliminés, classement, déconnectés, pseudos, identifiants réseau
const others=t=>TE.filter(o=>o!==t&&!out[o]);
/* adversaires d'une équipe, de gauche à droite sur son écran : les boutons de voie deviennent un choix de cible */
function foeOrder(t){const s=sgn(t),x=ofx(t),z=MAP.hqZ*s;return TE.filter(o=>o!==t).map(o=>[o,Math.atan2((ofx(o)-x)*s,(z-MAP.hqZ*sgn(o))*s+1)]).sort((a,b)=>a[1]-b[1]).map(a=>a[0]);}
const hqDist=(o,x,z)=>Math.hypot(ofx(o)-x,MAP.hqZ*sgn(o)-z);
const nearFoe=(t,x,z)=>others(t).sort((a,b)=>hqDist(a,x,z)-hqDist(b,x,z))[0];
function foeFor(t,idx){const L=foeOrder(t),f=L[Math.min(idx||0,L.length-1)];return f===undefined||out[f]?nearFoe(t,ofx(t),MAP.hqZ*sgn(t)):f;}
const r1=v=>Math.round(v*10)/10,r2=v=>Math.round(v*100)/100;

let tutoHold=false;
/* animation de partie : médailles, ralenti final, super attaque, largages */
/* compteurs de la partie par équipe (progression et défis) : tenus par l'hôte ou en solo, envoyés aux invités */
let gs=[{},{},{},{}],awarded=false,liveT=0,cosL=[];
const stat=(t,k,n)=>{if(t>=0&&t<TE.length&&auth())gs[t][k]=(gs[t][k]||0)+(n===undefined?1:n);};
const myStats=()=>{if(!split())return gs[myTeam]||{};const o=Object.assign({},gs[0]);for(const k in gs[1])o[k]=(o[k]||0)+gs[1][k];return o;};
/* bilan de fin : une seule fois par partie */
function award(){
  if(awarded)return;awarded=true;const pos=ffa()?rank.indexOf(myTeam)+1:0;
  G.Prog.finish({mode:VAR,role,diff:diffKey,time:clock,win:VAR!=='surv'&&!split()&&winner===myTeam,rank:pos,n:TE.length},myStats());
}
let kc=[0,1,2,3].map(()=>({n:0,t:-9})),streak=each(0),slowT=0,endTok=0,endFocus=null,sup=each(0),drop=null,dropT=45,strikes=[],vfxL=[];
const DROP={shield:{name:'BOUCLIER',col:0x7fe8ff},dmg:{name:'DÉGÂTS ×2',col:0xff5a3a},orb:{name:'FRAPPE ORBITALE',col:0xffe060},inf:{name:'MUNITIONS ILLIMITÉES',col:0x4dff7a}};
const DROPK=Object.keys(DROP),SUPK=1/7;
/* carte vivante : barils explosifs, accélérateurs, téléporteurs, météo */
let live={barrels:[],pads:[],portals:[]},weather='clear',wx=null;
/* variantes : assault (QG), koth (roi de la colline), race (course en hovercar) */
let VAR='assault',hill={i:0,t:45,sc:[0,0],own:-1},race={prog:[0,0],t:0,laps:4,beep:4},surv={wave:0,q:[],spT:0,brk:0,lives:0};
const flipT=t=>sgn(t)<0&&VAR!=='surv'; // en Survie les deux joueurs sont alliés et regardent dans le même sens
const HILL_R=12,HILL_T=45; // didacticiel : le bot reste immobile tant que le joueur apprend
let MAP=G.Maps.secteur,COST=MAP.costs,frameN=0,moodT=0;
const gdd=()=>MAP.rules==='gdd';
const caches={};
let scene,city,fx,miniBg,reticle,pilots=[],turrets=[],outposts=[],hqs=[],units=[],bullets=[],mines=[];
let role=null,myTeam=0,state='off',clock=0,points=each(0);
let nextUnitId=1,nextMineId=1,events=[],snapT=0,sendT=0,incomeT=0,incomeT2=0,spawnSeq=each(0),respawnT=each(0),alertT=each(0),lastHp=100,lane=+G.store.get('cops_lane',1)||1;
let offNet=[],winner=-1,lastSnapAt=0,sid=0,netWait=null,lastRx=0,hqHurtT=each(-99),outHurtT=[],powers=[],reticles=[],lanes=[lane,1];
const cam2=new THREE.PerspectiveCamera(48,1,4,240),camT2=new THREE.Vector3();
const isLocal=pl=>role==='local'||role==='solo'&&pl===pilots[0]||pl===pilots[myTeam]&&role!=='solo';
const auth=()=>role!=='client';
const split=()=>role==='local';
/* Améliorations (option) : base 3 niveaux par type ; avant-poste niveau 2 puis spécialisation (perdue à la capture) */
let UPG=true,up=[0,1,2,3].map(()=>({tur:0,shop:0,maint:0,hq:0}));
const UPC=[25,45,70],OUP={lvl:30,spec:50};
const PADK={tank:'▲',dread:'▼',gun:'▶',fort:'◀'}; // croix directionnelle : achat (badges manette)
const BUP={tur:{name:'TOURELLES BLINDÉES',short:'TOURELLES'},shop:{name:'ATELIER',short:'ATELIER'},maint:{name:'MAINTENANCE',short:'MAINTEN.'},hq:{name:'BOUCLIER DU QG',short:'QG'}};
const SPEC={relay:{name:'RELAIS',col:0xffe060},factory:{name:'USINE',col:0xff8a2a},bastion:{name:'BASTION',col:0x7fe8ff}};
const costAt=(team,u,at)=>Math.round(COST[u]*(at&&at.where==='out'&&at.o.spec==='factory'?0.7:1));
const oneOf=(team,what)=>(what==='dread'||what==='fort')&&(units.some(u=>!u.dead&&u.team===team&&u.type===what)||spawnQ[team].some(q=>q.what===what));
/* file de sortie : les unités achetées sortent une à une du garage, de l'héliport ou de la trappe d'avant-poste */
let spawnQ=[[],[],[],[]],spawnReady={},queued=each(0);
/* hélicos : gardes d'un lieu (home = numéro d'avant-poste, -1 = base), 2 par base et 1 par avant-poste, hors limite d'unités */
const GUNCAP={base:2,out:1};
const homeOf=at=>at&&at.where==='out'?at.o.i:-1,gunCap=at=>homeOf(at)<0?GUNCAP.base:GUNCAP.out;
const gunsAt=(t,h)=>units.filter(u=>!u.dead&&u.team===t&&u.type==='gun'&&u.home===h).length+spawnQ[t].filter(q=>q.what==='gun'&&(q.o?q.o.i:-1)===h).length;
/* achat refusé : 'dread' / 'fort' (un seul par équipe), 'gunb' / 'guno' (assez d'hélicos ici), '' = permis */
const blocked=(t,what,at)=>oneOf(t,what)?what:what==='gun'&&at&&gunsAt(t,homeOf(at))>=gunCap(at)?(homeOf(at)<0?'gunb':'guno'):'';
const ulive=t=>units.filter(u=>!u.dead&&u.team===t&&u.type!=='gun').length;
const ucount=t=>ulive(t)+spawnQ[t].filter(q=>q.what!=='gun').length;
const inBase=(t,x,z,m)=>{m=m||0;const B=MAP.base,s=sgn(t),lo=s>0?B.zn:-B.zf,hi=s>0?B.zf:-B.zn;x-=ofx(t);return x>B.x0-m&&x<B.x1+m&&z>lo-m&&z<hi+m;};
const inAnyBase=(x,z,m)=>TE.some(t=>inBase(t,x,z,m));

/* ---------- construction d'une carte (une fois, puis mise en cache) ---------- */
function buildMap(map){
  const c={};
  c.scene=G.newScene(map.sky);c.scene.fog.far=125;
  c.city=G.createCity(c.scene,{minX:-map.XB,maxX:map.XB,minZ:-map.ZB,maxZ:map.ZB});
  scene=c.scene;city=c.city;MAP=map;TE=G.sidesOf(map).map((_,i)=>i);
  map.build(c.scene,c.city);
  c.city.trims(c.scene);c.merged=G.mergeStatic(c.scene,c.city);
  {const sun=c.scene.userData.sun;G.freezeStatic(c.scene,[...c.city.lifts.map(L=>L.mesh),...(map.rotors||[]),sun&&sun.target]);}
  c.fx=G.createFx(c.scene);c.fx.ground=(x,z)=>c.city.groundAt(x,z);
  c.pilots=TE.map(t=>new G.Pilot(c.scene,t));c.pilots.forEach((p,i)=>{p.kind='p';p.mesh=p.r.group;hpBar(p,3.4,6.9,TEAM[i].neon);p.bar.renderOrder=5;});
  c.reticles=[0,1].map(()=>{const r=new THREE.Mesh(new THREE.RingGeometry(1.8,2.3,4),M.yellow);r.rotation.x=-Math.PI/2;r.visible=false;c.scene.add(r);return r;});c.reticle=c.reticles[0];
  c.powers=(map.powerups||[]).map((p,i)=>makePower(i,p.x,p.z));
  c.turrets=map.turrets.map((p,i)=>makeTurret(i,p));
  c.outposts=map.outposts.map((p,i)=>makeOutpost(i,p.x,p.z));
  c.hqs=map.hq?TE.map(t=>makeHQ(t)):[];
  c.bays=TE.map(t=>makeBay(t));
  const MS=120/(2*Math.max(map.XB,map.ZB)+2),MOX=(120-2*map.XB*MS)/2,MOZ=(120-2*map.ZB*MS)/2;
  c.mm=(x,z)=>G.camFlip?{x:MOX+(map.XB-x)*MS,y:(map.ZB-z)*MS+MOZ}:{x:MOX+(x+map.XB)*MS,y:(z+map.ZB)*MS+MOZ};
  c.miniBg={};
  for(const flip of[false,true]){
    const was=G.camFlip;G.camFlip=flip;
    const cv=document.createElement('canvas');cv.width=cv.height=120;const g=cv.getContext('2d');
    g.fillStyle='#0a0f22';g.fillRect(0,0,120,120);
    if(map.miniExtra)map.miniExtra(g,c.mm);
    for(const t of c.city.terr){g.fillStyle=t.lift?'#4dff7a':t.h>4?'#3c4a7a':'#2e3a62';const a=c.mm(t.x0,t.z0),d=c.mm(t.x1,t.z1);g.fillRect(Math.min(a.x,d.x),Math.min(a.y,d.y),Math.abs(d.x-a.x),Math.abs(d.y-a.y));}
    g.fillStyle='#2b3760';for(const b of c.city.buildings)if(b.h>2){const a=c.mm(b.minX,b.minZ),d=c.mm(b.maxX,b.maxZ);g.fillRect(Math.min(a.x,d.x),Math.min(a.y,d.y),Math.abs(d.x-a.x),Math.abs(d.y-a.y));}
    c.miniBg[flip?1:0]=cv;G.camFlip=was;
  }
  G.shadowify(c.scene);G.applyOrder(c.scene);caches[map.id]=c;return c;
}
function useMap(map){
  const c=caches[map.id]||buildMap(map);
  MAP=map;COST=map.costs;TE=G.sidesOf(map).map((_,i)=>i);
  ({scene,city,fx,reticle,reticles,pilots,turrets,outposts,hqs,powers}=c);
  if(!c.live)c.live=buildLive(c);live=c.live;
}
const mm=(x,z,flip)=>{if(flip===undefined)return caches[MAP.id].mm(x,z);const w=G.camFlip;G.camFlip=flip;const r=caches[MAP.id].mm(x,z);G.camFlip=w;return r;};

const dsCache=new Map();
function ds(m){if(!dsCache.has(m)){const c=m.clone();c.side=THREE.DoubleSide;dsCache.set(m,c);}return dsCache.get(m);}
function hpBar(o,w,y,col){
  const g=new THREE.Group();g.position.y=y;
  // barre de vie cartoon : contour sombre épais, fond, remplissage coloré
  const bd=new THREE.Mesh(G.rbox(w+0.5,0.95,0.05,0.25,10),ds(basic(0x1a1430))),bg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.55),ds(basic(0x3a3450))),fg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.55),ds(col||M.green));
  bg.position.z=0.03;fg.position.z=0.05;bd.userData.noflash=bg.userData.noflash=fg.userData.noflash=true;g.add(bd,bg,fg);o.mesh.add(g);o.bar=g;o.barFg=fg;o.barW=w;
}
function setBar(o,v,show){
  if(!o.bar)return;o.bar.quaternion.copy(G.camera.quaternion);
  const s=Math.max(0.001,v===undefined?o.hp/o.maxHp:v);o.barFg.scale.x=s;o.barFg.position.x=-(1-s)*o.barW/2;
  o.bar.visible=show===undefined?(s<0.999&&o.hp>0):show;
}
const decalCache=new Map(),dcl=m=>{if(!decalCache.has(m))decalCache.set(m,G.decal(m.clone(),3));return decalCache.get(m);};
const ownerMat=o=>o<0?basic(0xd8d090):TEAM[o].neon,ownerRing=o=>dcl(ownerMat(o));
const tActive=t=>t.alive&&(t.link===undefined||t.owner>=0);

const rb=(w,h,d,e,mat,x,y,z,par)=>part(G.rbox(w,h,d,e),mat,x,y,z,par);
const cyl=(a,b,h,mat,x,y,z,par,n)=>part(new THREE.CylinderGeometry(a,b,h,n||14),mat,x,y,z,par);
function makeTurret(i,p){
  const t={kind:'t',i,pos:new THREE.Vector3(p.x,0,p.z),base:p.base,link:p.link,owner:p.team,hp:p.base?200:80,maxHp:p.base?200:80,alive:true,head:0,cd:R(0.5,2),burst:0,respawnT:0,r:p.base?2.2:1.7,flash:0,mesh:new THREE.Group(),dead:false,kick:0};
  const g=t.mesh,sc=p.base?1.25:1;g.userData.noCast=true; // ombre ronde au sol suffit : pas de 2e dessin dans la carte d ombres
  // socle arrondi, colonne, collier ; tourelle de base plus haute avec pieds
  rb(3.6*sc,0.8,3.6*sc,0.35,M.dark,0,0.4,0,g);rb(3.0*sc,0.3,3.0*sc,0.5,M.gray,0,0.9,0,g);
  const ph=p.base?2.4:1.1;cyl(0.95*sc,1.2*sc,ph,M.gray,0,1+ph/2,0,g);
  if(p.base)for(const a of[0,1,2,3])rb(0.5,ph+0.6,0.5,0.5,M.dark,Math.cos(a*Math.PI/2+0.78)*1.5,0.9+ph/2,Math.sin(a*Math.PI/2+0.78)*1.5,g);
  const hy=1.6+ph;t.headY=hy;
  const h=new THREE.Group();h.position.y=hy;g.add(h);t.headM=h;
  // tête en dôme trapu, bande aux couleurs du propriétaire, double canon à bouts lumineux, lampe de visée
  rb(2.5*sc,1.4*sc,2.5*sc,0.45,M.white,0,0.25,0,h);rb(2.6*sc,0.45,2.6*sc,0.5,M.dark,0,-0.3,0,h);
  const stripe=new THREE.Mesh(new THREE.TorusGeometry(1.25*sc,0.16,6,22),ownerMat(t.owner));stripe.rotation.x=Math.PI/2;stripe.position.y=0.1;h.add(stripe);
  const brl=new THREE.Group();brl.position.set(0,0.3,0.9*sc);h.add(brl);t.brl=brl;
  rb(1.4*sc,0.75*sc,0.9*sc,0.45,M.dark,0,0,0,brl);
  for(const sx of[-0.36,0.36]){const b=cyl(0.17*sc,0.2*sc,1.7*sc,M.gray,sx*sc,0,0.9*sc,brl,10);b.rotation.x=Math.PI/2;
    const mz=cyl(0.26*sc,0.26*sc,0.22,basic(0xffd070),sx*sc,0,1.75*sc,brl,12);mz.rotation.x=Math.PI/2;}
  part(new THREE.SphereGeometry(0.2*sc,10,8),basic(0xff5040),0,0.85*sc,0.75*sc,h);
  const ring=new THREE.Mesh(new THREE.RingGeometry(2.4*sc,3*sc,24),ownerRing(t.owner));ring.rotation.x=-Math.PI/2;ring.position.y=0.05;ring.userData.noflash=true;g.add(ring);
  // améliorations (cachées, affichées par upVis) : 1 blindage latéral + collier, 2 canon central + toit, 3 couronne dorée + antenne
  t.u1=[];t.u2=[];t.u3=[];
  for(const sx of[-1,1])t.u1.push(rb(0.35,1.2*sc,2.1*sc,0.45,M.dark,sx*1.38*sc,0.25,0,h));
  t.u1.push(rb(3.3*sc,0.35,3.3*sc,0.5,M.dark,0,1.15,0,g));
  {const b=cyl(0.21*sc,0.25*sc,2.2*sc,M.gray,0,0.6*sc,1.1*sc,brl,10);b.rotation.x=Math.PI/2;const mz=cyl(0.3*sc,0.3*sc,0.24,basic(0xffd070),0,0.6*sc,2.2*sc,brl,12);mz.rotation.x=Math.PI/2;t.u2.push(b,mz);}
  t.u2.push(rb(1.8*sc,0.32,1.4*sc,0.5,M.dark,0,1.0*sc,-0.35*sc,h));
  {const cr=new THREE.Mesh(new THREE.TorusGeometry(1.3*sc,0.14,6,22),basic(0xffd24a));cr.rotation.x=Math.PI/2;cr.position.y=1+ph*0.55;g.add(cr);
   t.u3.push(cr,cyl(0.06,0.06,1.8,M.gray,-0.85*sc,1.5*sc,-0.7*sc,h,5),part(new THREE.SphereGeometry(0.18,8,6),basic(0xffd24a),-0.85*sc,2.45*sc,-0.7*sc,h));}
  for(const m of[...t.u1,...t.u2,...t.u3]){m.visible=false;m.userData.noflash=m.material.type==='MeshBasicMaterial';}
  t.stripe=stripe;t.ring=ring;g.add(G.makeShadow(4.4*sc));hpBar(t,3,hy+2.6);
  t.gy=city.groundAt(p.x,p.z);g.position.set(p.x,t.gy,p.z);scene.add(g);G.optimize(g,t);return t;
}
function setOwner(t,o){if(t.owner===o)return;G.setFlash(t.mesh,false);t.owner=o;t.stripe.material=ownerMat(o);t.ring.material=ownerRing(o);}
function makeOutpost(i,x,z){
  const R0=gdd()?MAP.capR:9;
  const o={kind:'o',i,pos:new THREE.Vector3(x,0,z),owner:-1,hp:0,maxHp:300,r:3,zr:R0,mesh:new THREE.Group(),flash:0,dead:true,capT:-1,capP:0};
  const g=o.mesh;
  o.pad=new THREE.Mesh(new THREE.RingGeometry(R0-0.6,R0,40),ownerRing(-1));o.pad.rotation.x=-Math.PI/2;o.pad.position.y=0.06;o.pad.userData.noflash=true;g.add(o.pad);
  o.cross=new THREE.Mesh(new THREE.RingGeometry(2,3.2,4),ownerRing(-1));o.cross.rotation.x=-Math.PI/2;o.cross.position.y=0.07;o.cross.userData.noflash=true;g.add(o.cross);
  const b=new THREE.Group();g.add(b);o.bld=b;b.visible=gdd();
  o.lvl=0;o.spec='';o.baseMax=300;
  let top;
  if(gdd()){ // plateforme de maintenance : dalle ronde, pylône arrondi, collier aux couleurs, balise, projecteurs
    cyl(4.1,4.5,0.5,M.dark,0,0.25,0,b,20);cyl(3.4,3.4,0.12,M.gray,0,0.56,0,b,20);
    o.body=rb(2.8,1.5,2.8,0.4,M.gray,0,1.3,0,b);rb(1.3,4.4,1.3,0.45,M.white,0,4.1,0,b);
    for(const a of[0,1]){const arm=rb(4.6,0.4,0.5,0.5,M.dark,0,4.9,0,b);arm.rotation.y=a*Math.PI/2;}
    for(const[x,z]of[[2.2,0],[-2.2,0],[0,2.2],[0,-2.2]])part(new THREE.SphereGeometry(0.3,10,8),basic(0xfff0c0),x,4.6,z,b);
    o.lamp=rb(1.2,1.1,1.2,0.5,ownerMat(-1),0,7,0,b);o.lamp.userData.noflash=true;
    rb(1.5,0.3,1.5,0.5,M.dark,0,7.65,0,b);top=7.9;
    hpBar(o,5,10,M.yellow);
  }else{ // bunker : dôme arrondi, meurtrière, sacs de sable, mât radio et parabole
    for(let k=0;k<12;k++){const a=k/12*Math.PI*2;const sb=rb(1.5,0.8,0.9,0.5,M.eGold,Math.cos(a)*3.7,0.4,Math.sin(a)*3.7,b);sb.rotation.y=-a+Math.PI/2;}
    o.body=cyl(2.6,2.9,2.4,M.gray,0,1.2,0,b,20);
    const slit=new THREE.Mesh(new THREE.TorusGeometry(2.62,0.18,6,24),M.black);slit.rotation.x=Math.PI/2;slit.position.y=1.8;b.add(slit);
    part(new THREE.SphereGeometry(2.45,20,10,0,Math.PI*2,0,Math.PI/2),M.white,0,2.4,0,b);
    cyl(0.1,0.14,4.5,M.gray,0.9,6.2,0.6,b,6);const dish=part(new THREE.SphereGeometry(0.9,14,8,0,Math.PI*2,0,Math.PI/3),M.white,-0.9,4.9,0.2,b);dish.rotation.x=0.9;
    o.lamp=part(new THREE.SphereGeometry(0.45,12,8),ownerMat(-1),0.9,8.6,0.6,b);o.lamp.userData.noflash=true;top=5;
    hpBar(o,4,9.5);
  }
  o.pips=[0,1].map(k=>{const m=part(box(0.6,0.4,0.6),M.yellow,-0.4+k*0.8,top,gdd()?1.7:-1.6,b);m.userData.noflash=true;m.visible=false;return m;});
  o.hatchT=0;
  // améliorations visibles : niveau 2 = blindage ; niveau 3 = bâtiment de la spécialité (relais / usine / bastion)
  const hide=a=>{a.forEach(m=>{m.visible=false;if(m.material.type==='MeshBasicMaterial')m.userData.noflash=true;});return a;};
  const gl=c=>basic(c),SC=k=>SPEC[k].col;
  if(gdd()){ // plateforme : roof = 7.9, dalle r 4.1
    o.u2=hide([0,1,2,3].map(k=>{const a=k*Math.PI/2+Math.PI/4;const m=rb(1.1,2.2,1.1,0.4,M.dark,Math.cos(a)*2.3,1.6,Math.sin(a)*2.3,b);m.rotation.y=-a;return m;}));
    o.sp={relay:hide([(()=>{const m=new THREE.Mesh(new THREE.TorusGeometry(3.6,0.16,6,30),gl(SC('relay')));m.rotation.x=Math.PI/2;m.position.y=0.75;b.add(m);return m;})(),cyl(0.12,0.18,4.2,M.gray,0,10,0,b,6),part(new THREE.SphereGeometry(1.3,14,8,0,Math.PI*2,0,Math.PI/3),M.white,0,11.6,0,b),part(new THREE.SphereGeometry(0.35,10,8),gl(SC('relay')),0,12.3,0,b)]),
      factory:hide([cyl(0.5,0.6,4.5,M.gray,-3,2.7,1.2,b,10),cyl(0.5,0.6,3.6,M.gray,-3,2.3,-1.2,b,10),cyl(0.55,0.55,0.25,gl(SC('factory')),-3,5.05,1.2,b,10),cyl(0.55,0.55,0.25,gl(SC('factory')),-3,4.2,-1.2,b,10),rb(2,1.6,2.6,0.4,M.dark,3,1.3,0,b)]),
      bastion:hide([...[0,1,2,3,4,5,6,7].map(k=>{const a=k*Math.PI/4;const m=rb(2.6,1.6,0.6,0.3,M.gray,Math.cos(a)*4.3,0.8,Math.sin(a)*4.3,b);m.rotation.y=-a+Math.PI/2;return m;}),
        (()=>{const m=new THREE.Mesh(new THREE.TorusGeometry(4.3,0.12,6,32),gl(SC('bastion')));m.rotation.x=Math.PI/2;m.position.y=1.7;b.add(m);return m;})()])};
  }else{ // bunker : dôme r 2.45 (haut ≈ 4.85), sacs de sable r 3.7
    o.u2=hide([...[0,1,2,3,4,5].map(k=>{const a=k*Math.PI/3+0.3;const m=rb(1.4,1.9,0.35,0.3,M.dark,Math.cos(a)*2.95,1.15,Math.sin(a)*2.95,b);m.rotation.y=-a+Math.PI/2;return m;}),
      (()=>{const m=new THREE.Mesh(new THREE.TorusGeometry(2.5,0.22,6,24),M.dark);m.rotation.x=Math.PI/2;m.position.y=2.45;b.add(m);return m;})()]);
    o.sp={relay:hide([(()=>{const m=new THREE.Mesh(new THREE.TorusGeometry(2.1,0.16,6,26),gl(SC('relay')));m.rotation.x=Math.PI/2;m.position.y=3.5;b.add(m);return m;})(),cyl(0.12,0.18,4.6,M.gray,-0.6,6.9,-0.6,b,6),rb(1.6,0.12,0.12,0.5,M.gray,-0.6,8.4,-0.6,b),rb(1.1,0.12,0.12,0.5,M.gray,-0.6,7.6,-0.6,b),part(new THREE.SphereGeometry(0.32,10,8),gl(SC('relay')),-0.6,9.3,-0.6,b)]),
      factory:hide([cyl(0.42,0.5,3.4,M.gray,1.3,4.6,-1.0,b,10),cyl(0.36,0.44,2.8,M.gray,-1.2,4.3,-1.2,b,10),cyl(0.46,0.46,0.22,gl(SC('factory')),1.3,6.35,-1.0,b,10),cyl(0.4,0.4,0.22,gl(SC('factory')),-1.2,5.75,-1.2,b,10)]),
      bastion:hide([...[0,1,2,3,4,5,6,7,8,9].map(k=>{const a=k*Math.PI/5;const m=rb(2.0,1.3,0.7,0.3,M.gray,Math.cos(a)*3.75,1.45,Math.sin(a)*3.75,b);m.rotation.y=-a+Math.PI/2;return m;}),
        (()=>{const m=new THREE.Mesh(new THREE.TorusGeometry(3.75,0.12,6,32),gl(SC('bastion')));m.rotation.x=Math.PI/2;m.position.y=2.15;b.add(m);return m;})()])};
  }
  o.specM=new THREE.Mesh(new THREE.RingGeometry(3.6,4.2,6),dcl(basic(0xffffff)));o.specM.rotation.x=-Math.PI/2;o.specM.position.y=0.1;o.specM.visible=false;o.specM.userData.noflash=true;g.add(o.specM);
  o.gy=city.groundAt(x,z);g.position.set(x,o.gy,z);scene.add(g);G.optimize(g,o);return o;
}
function setOutpost(o,owner,hp){
  if(o.owner!==owner){if(fx&&state==='play'){fx.ring(o.pos.x,o.gy||0,o.pos.z,owner>=0?TEAM[owner].hex:0xffffff,o.zr*2);fx.puff(o.pos.x,(o.gy||0)+7,o.pos.z,2,owner>=0?TEAM[owner].hex:0xffffff,0.5,2,true);}G.setFlash(o.mesh,false);o.owner=owner;o.dead=owner<0;o.bld.visible=gdd()||owner>=0;
    const m=ownerRing(owner);o.pad.material=m;o.cross.material=m;o.lamp.material=ownerMat(owner);o.body.material=owner<0?M.gray:TEAM[owner].body;
    setOutLvl(o,owner>=0?1:0,'');
    for(const t of turrets)if(t.link===o.i){setOwner(t,owner);t.hp=t.maxHp;t.alive=true;t.respawnT=0;}}
  o.hp=hp;
}
function setOutLvl(o,lvl,spec){
  o.lvl=lvl;o.spec=spec;
  o.pips[0].visible=lvl>=2;o.pips[1].visible=lvl>=3;
  o.specM.visible=!!spec;if(spec)o.specM.material=dcl(basic(SPEC[spec].col));
  const mx=o.baseMax*(lvl>=2?1.5:1)*(spec==='bastion'?1.35:1);if(!gdd()&&o.owner>=0){o.hp=Math.min(mx,o.hp+(mx-o.maxHp));}o.maxHp=mx;
  for(const t of turrets)if(t.link===o.i){const m=lvl>=2?120:80;if(t.alive)t.hp=Math.min(m,t.hp+(m-t.maxHp));t.maxHp=m;t.boost=lvl>=2;}
}
function setBaseUp(team,k,lvl){
  up[team][k]=lvl;
  if(k==='tur')for(const t of turrets)if(t.base&&t.owner===team){const m=200*(1+0.25*lvl);if(t.alive)t.hp=Math.min(m,t.hp+(m-t.maxHp));t.maxHp=m;}
}
/* améliorations visibles sur les tourelles, avant-postes et QG (appelé toutes les 10 images : couvre LAN, reset, achats) */
function turLvl(t){if(t.base)return up[t.owner]?up[t.owner].tur:0;const o=t.link!==undefined&&outposts[t.link];return o&&o.owner===t.owner?(o.lvl>=3?2:o.lvl>=2?1:0):0;}
function upVis(){
  for(const t of turrets){if(!t.u1)continue;const l=turLvl(t);if(t.uL===l)continue;t.uL=l;t.u1.forEach(m=>m.visible=l>=1);t.u2.forEach(m=>m.visible=l>=2);t.u3.forEach(m=>m.visible=l>=3);}
  for(const o of outposts){if(!o.sp)continue;const k=o.lvl+'|'+o.spec;if(o.uK===k)continue;o.uK=k;o.u2.forEach(m=>m.visible=o.lvl>=2);for(const s in o.sp)o.sp[s].forEach(m=>m.visible=o.spec===s);}
  for(const h of hqs){if(!h.uv)continue;const u=up[h.team],k=u.shop+'|'+u.maint+'|'+u.hq;if(h.uK===k)continue;h.uK=k;
    for(const key of['shop','maint'])h.uv[key].forEach((a,i)=>a.forEach(m=>m.visible=u[key]>i));
    h.uv.hq.forEach((a,i)=>a.forEach(m=>m.visible=i===0?u.hq>0:u.hq>=i));h.shield.material.opacity=0.18+0.07*u.hq;}
}
function upgOptions(team){
  if(!UPG)return null;
  const p=pilots[team],at=canBuyAt(team,p);if(!at)return null;
  if(at.where==='base'){
    return Object.keys(BUP).filter(k=>k!=='hq'||gdd()).map(k=>{const l=up[team][k];return {k:'b:'+k,label:BUP[k].short,sub:`${l}/3`,cost:l<3?UPC[l]:0,max:l>=3};});
  }
  const o=at.o;
  if(o.lvl<2)return [{k:'o:lvl',label:'NIVEAU 2',sub:'1/3',cost:OUP.lvl,max:false}];
  if(o.lvl===2)return Object.keys(SPEC).map(k=>({k:'o:'+k,label:SPEC[k].name,sub:'NIV. 3',cost:OUP.spec,max:false}));
  return [{k:'o:done',label:SPEC[o.spec].name,sub:'3/3',cost:0,max:true}];
}
/* récapitulatif des améliorations déjà achetées, affiché quand le pilote est à sa base ou sur un de ses avant-postes */
function upgInfoHtml(team){
  if(!UPG)return '';const p=pilots[team],at=p.alive&&canBuyAt(team,p);if(!at)return '';
  const L=[],pc=v=>`${v>0?'+':'−'}${Math.abs(Math.round(v))} %`;
  if(at.where==='base'){const u=up[team];L.push('<b>QG · AMÉLIORATIONS</b>');
    if(u.tur)L.push(`Tourelles blindées ${u.tur}/3 : <i>PV ${pc(25*u.tur)}, réapparition ${pc(-20*u.tur)}</i>`);
    if(u.shop)L.push(`Atelier ${u.shop}/3 : <i>blindage des unités ${pc(20*u.shop)}</i>`);
    if(u.maint)L.push(`Maintenance ${u.maint}/3 : <i>réparation${gdd()?' et recharge':''} ${pc(50*u.maint)}</i>`);
    if(u.hq&&gdd())L.push(`Bouclier du QG ${u.hq}/3 : <i>dégâts subis ${pc(-15*u.hq)}</i>`);}
  else{const o=at.o;L.push(`<b>AVANT-POSTE · NIVEAU ${o.lvl>=2?o.lvl:1}</b>`);
    if(o.lvl>=2)L.push(`Niveau 2 : <i>${gdd()?'':'structure PV +50 %, '}tourelles liées PV +50 %, tir +33 %, réparation ×1,3</i>`);
    if(o.spec==='relay')L.push(`Relais : <i>revenu +1 point ${gdd()?'/ s':'/ 2 s'}</i>`);
    if(o.spec==='factory')L.push(`Usine : <i>prix des unités −30 %</i> (${MAP.units.map(k=>`${USHORT[k].toLowerCase()} ${costAt(team,k,at)}`).join(' · ')})`);
    if(o.spec==='bastion')L.push(`Bastion : <i>${gdd()?'capture ennemie 2× plus lente':'structure PV +35 %'}, réparation ×1,6</i>`);}
  if(L.length===1)L.push('<span class="no">Aucune amélioration achetée</span>');
  return L.join('<br>');
}
function showUpgInfo(el,team){const h=upgInfoHtml(team);if(el._h!==h){el._h=h;el.innerHTML=h;el.style.display=h?'block':'none';}}
/* revenu en points par seconde (mêmes règles que la boucle de revenu de l'hôte) */
function incomeRate(t){
  if(out[t])return 0;
  const own=outposts.filter(o=>o.owner===t).length,relay=outposts.filter(o=>o.owner===t&&o.spec==='relay').length;
  let v=gdd()?1+own+relay:(1+relay)/2+turrets.filter(q=>!q.base&&q.owner===t&&q.alive).length/5;
  if(t===1&&role==='solo')v*=diff.inc;return v;
}
const incomeTxt=t=>`+${String(Math.round(incomeRate(t)*10)/10).replace('.',',')}/s`;
function doUpgrade(team,k){
  if(!UPG)return false;
  const opts=upgOptions(team)||[],opt=opts.find(o=>o.k===k);
  if(!opt||opt.max){announce('nop',team);return false;}
  if(points[team]<opt.cost){announce('nop',team,'pts');return false;}
  points[team]-=opt.cost;stat(team,'upg');
  const[kind,key]=k.split(':');
  if(kind==='b'){setBaseUp(team,key,up[team][key]+1);announce('upg',team,`${BUP[key].name} NIVEAU ${up[team][key]}`);}
  else{const o=canBuyAt(team,pilots[team]).o;if(key==='lvl'){setOutLvl(o,2,'');announce('upg',team,'AVANT-POSTE NIVEAU 2');}else{setOutLvl(o,3,key);announce('upg',team,`AVANT-POSTE : ${SPEC[key].name}`);}}
  return true;
}
/* garage (unités au sol) et héliport (unités volantes) dans chaque base */
const bayPos=t=>{const B=MAP.base,s=sgn(t);const x=ofx(t);return {gx:x-11*s,gz:(B.zn+4.5)*s,dx:s,hx:x+11*s,hz:(B.zn+6)*s};};
function makeBay(t){
  const T=TEAM[t],P=bayPos(t),s=sgn(t),wall=G.lam([0x2c4470,0x6a3038,0x24603a,0x6a5420][t]),rnd=G.rng(1);
  city.add(P.gx,P.gz,10,7,4.6,rnd,{mat:wall});
  const g=new THREE.Group();g.position.set(P.gx,0,P.gz);scene.add(g);
  part(box(10.6,0.5,7.6),T.body,0,4.85,0,g);part(box(10.7,0.2,0.4),T.neon,0,4.6,3.6*s,g);
  const fx=5.02*s; // face de la porte, tournée vers le centre de la base
  part(box(0.1,3.8,5.4),M.black,fx,1.9,0,g);
  const door=new THREE.Group();door.position.set(fx+0.06*s,0,0);g.add(door);
  for(let k=0;k<5;k++)part(box(0.14,0.72,5.2),k%2?M.gray:M.white,0,0.4+k*0.76,0,door);
  for(const dz of[-3,3])part(box(0.3,4.2,0.3),M.yellow,fx+0.08*s,2.1,dz,g);
  for(const dz of[-1.6,1.6])part(new THREE.SphereGeometry(0.22,6,4),M.orange,fx+0.25*s,4.25,dz,g);
  // héliport : anneau, H, feux d'angle
  const h=new THREE.Group();h.position.set(P.hx,0,P.hz);scene.add(h);
  const pad=new THREE.Mesh(new THREE.CircleGeometry(4.3,20),dcl(G.lam(0x2a2a34)));pad.rotation.x=-Math.PI/2;pad.position.y=0.04;h.add(pad);
  const ring=new THREE.Mesh(new THREE.RingGeometry(3.6,4.1,24),dcl(T.neon));ring.rotation.x=-Math.PI/2;ring.position.y=0.05;h.add(ring);
  const hm=dcl(M.white);for(const[x,z,w,d]of[[-1.1,0,0.45,3],[1.1,0,0.45,3],[0,0,1.8,0.45]]){const b=new THREE.Mesh(new THREE.PlaneGeometry(w,d),hm);b.rotation.x=-Math.PI/2;b.position.set(x,0.06,z);h.add(b);}
  for(const a of[0,1,2,3]){const l=part(new THREE.SphereGeometry(0.22,6,4),M.red,Math.cos(a*Math.PI/2+0.78)*4.4,0.25,Math.sin(a*Math.PI/2+0.78)*4.4,h);}
  G.optimize(g);G.optimize(h); // pièces fixes du garage / de l'héliport fusionnées (la porte bouge en bloc)
  return {door,openT:0};
}
/* sorties d'un avant-poste : garage (unités au sol) ou héliport (unités volantes) */
const specOf=o=>MAP.outposts[o.i];
function hatchOf(o,air){const c=specOf(o);return air?c.pad:c.gar;}
/* effets d'apparition : porte de garage, trappe d'avant-poste, décollage d'héliport */
function spawnFx(u){
  if(u.team>=TE.length)return;
  const air=!!ST[u.type].air,P=bayPos(u.team);
  for(const o of outposts){const h=hatchOf(o,air);if(Math.hypot(u.pos.x-h.x,u.pos.z-h.z)<3){
    if(air){u.rise=u.riseMax=2.2;u.riseFrom=-ST[u.type].air+0.6;}else{o.hatchT=3;u.exitT=2.6;}return;}}
  if(air&&Math.hypot(u.pos.x-P.hx,u.pos.z-P.hz)<4){u.rise=u.riseMax=2.2;u.riseFrom=-ST[u.type].air+0.6;return;}
  if(!air&&Math.hypot(u.pos.x-P.gx,u.pos.z-P.gz)<5){const b=caches[MAP.id].bays[u.team];b.openT=3;u.exitT=2.4;}
}
function makeHQ(team){
  const s=sgn(team),d=MAP.hq;
  const h={kind:'h',team,pos:new THREE.Vector3(d.x+ofx(team),0,d.z*s),hp:d.hp,maxHp:d.hp,w:d.w,dd:d.d,r:6,flash:0,mesh:new THREE.Group(),dead:false,y:0};
  const g=h.mesh;
  h.core=part(box(4,2.2,0.4),TEAM[team].neon,0,5.5,-(d.d/2+0.25)*s,g);h.core.userData.noflash=true;
  h.shield=new THREE.Mesh(box(d.w+2.4,d.h+2,d.d+2.4),new THREE.MeshBasicMaterial({color:TEAM[team].hex,transparent:true,opacity:0.18,depthWrite:false}));h.shield.position.y=(d.h+2)/2;h.shield.userData.noflash=true;g.add(h.shield);
  // toit du QG (sur le bloc de hqDecor, haut = h+2,2 ; dôme en x=-w*0.18) : bouclier = anneaux autour du dôme, atelier + antennes de maintenance à droite
  const roof=d.h+2.2,dx=-d.w*0.18,uv={shop:[],maint:[],hq:[]};
  for(let k=0;k<3;k++){const hk=0.8+k*0.4;
    uv.shop.push([rb(1.1,hk,1.1,0.35,M.gray,0.5,roof+hk/2,(k-1)*1.3,g),part(box(0.8,0.16,0.8),basic(0xff8a2a),0.5,roof+hk+0.08,(k-1)*1.3,g)]);
    const mh=1.6+k*0.4;uv.maint.push([cyl(0.08,0.1,mh,M.gray,2.2+k*0.85,roof+mh/2,0,g,5),part(new THREE.SphereGeometry(0.5,12,6,0,Math.PI*2,0,Math.PI/3),M.white,2.2+k*0.85,roof+mh,0,g)]);
    const ri=new THREE.Mesh(new THREE.TorusGeometry(2.1-k*0.45,0.13,6,22),TEAM[team].neon);ri.rotation.x=Math.PI/2;ri.position.set(dx,roof+0.5+k*0.65,0);g.add(ri);uv.hq.push([ri]);}
  uv.hq.unshift([cyl(0.12,0.16,1.6,M.gray,dx,roof+2.4,0,g,8)]); // émetteur sur le dôme, visible dès le niveau 1
  for(const k in uv)uv[k].flat().forEach(m=>{m.visible=false;m.userData.noflash=true;});
  h.uv=uv;h.shieldOp=0.18;
  hpBar(h,10,d.h+3.5,TEAM[team].neon);
  g.position.copy(h.pos);scene.add(g);G.optimize(g,h);return h; // améliorations cachées + bouclier transparent : exclus de la fusion
}
const hqVulnerable=h=>!turrets.some(t=>t.base&&t.alive&&t.owner===h.team);
/* char glTF : caisse fixe + tourelle pivotante (renvoyée -> u.tur, orientée par u.aux) */
function modelTank(TM,hv,team,dark,rotY,scale,y){
  const mdl=new THREE.Group();mdl.rotation.y=rotY;mdl.scale.setScalar(scale);mdl.position.y=y;hv.add(mdl);
  const mat=TM.mats[team],T=TM.T;mdl.add(new THREE.Mesh(TM.hull,mat));
  const cap=new THREE.Mesh(TM.cap,dark);cap.rotation.x=-Math.PI/2;cap.position.set(T.x,T.y-0.01,T.z);mdl.add(cap); // bouche le trou sous la tourelle
  const tu=new THREE.Group();tu.position.set(T.x,0,T.z);mdl.add(tu);const tm=new THREE.Mesh(TM.tur,mat);tm.position.set(-T.x,0,-T.z);tu.add(tm);
  return tu;}
/* préchauffage GPU au lancement : compile les shaders et envoie les textures des unités, des robots (forme voiture)
   et des améliorations, pour éviter les saccades à leur première apparition (qui faisaient baisser la résolution) */
function warmUp(){
  const tmp=[],shown=[],fc=[],show=o=>{if(o&&!o.visible){o.visible=true;shown.push(o);}};
  for(const team of TE)for(const ty of UTN)tmp.push(makeUnit(-1,ty,team,0,0).mesh);
  for(const p of pilots)if(p.r)show(p.r.car);
  for(const t of turrets)[...(t.u1||[]),...(t.u2||[]),...(t.u3||[])].forEach(show);
  for(const o of outposts){(o.u2||[]).forEach(show);for(const k in o.sp||{})o.sp[k].forEach(show);}
  for(const h of hqs)if(h.uv)for(const k in h.uv)h.uv[k].flat().forEach(show);
  // effets : une explosion hors champ (loin de l'auditeur : muette) remplit les réserves recyclées et compile leurs shaders
  if(fx){fx.explode(5000,-50,5000,2.2);fx.sparks(5000,-50,5000,0xffffff);fx.ring(5000,-50,5000,0xffffff,4);if(fx.num)fx.num(5000,-50,5000,'0','#ffffff');}
  scene.traverse(o=>{if((o.isMesh||o.isSprite)&&o.frustumCulled){o.frustumCulled=false;fc.push(o);}});
  try{if(G.post)G.post.begin();G.renderer.render(scene,G.camera);if(G.post)G.post.end();}catch(e){console.warn('préchauffage',e);}
  if(fx)fx.clear();
  fc.forEach(o=>o.frustumCulled=true);shown.forEach(o=>o.visible=false);tmp.forEach(m=>scene.remove(m));
  if(G.perfWarm)G.perfWarm();
}
/* disque de flou du rotor d'hélico */
const discGeo=new THREE.RingGeometry(0.4,3.85,40),discMat=new THREE.MeshBasicMaterial({color:0xe8f0ff,transparent:true,opacity:0.13,depthWrite:false,side:THREE.DoubleSide});
function makeUnit(id,type,team,x,z){
  const s=ST[type],T=TEAM[team],u={kind:'u',id,type,team,pos:new THREE.Vector3(x,0,z),y:s.air,head:sgn(team)>0?Math.PI:0,aux:0,hp:s.hp,maxHp:s.hp,r:s.r,cd:R(0.5,1.5),wp:[],k:0,dead:false,flash:0,t:Math.random()*9,mesh:new THREE.Group(),rammable:!s.air,net:null};
  const g=u.mesh,dark=team?M.eDark:M.dark,glow=T.glow;
  const white=M.white;
  if(type==='tank'){ // char Bélier : coque dodue, bande blanche, jupe lumineuse, tourelle ronde à gros canon
    const hv=new THREE.Group();hv.position.y=0.7;g.add(hv);u.hov=hv;
    if(G.models.tank)u.tur=modelTank(G.models.tank,hv,team,dark,Math.PI/2,4.6,-0.4);
    else{
      rb(3.3,1.2,4.3,0.4,T.body,0,0.65,0,hv);rb(3.4,0.45,4.4,0.5,dark,0,0.15,0,hv);rb(3.35,0.25,1.2,0.5,white,0,1.05,-0.6,hv);
      const sk=cyl(1.9,2.1,0.16,glow,0,-0.05,0,hv,22);sk.scale.set(0.9,1,1.15);
      for(const sx of[-1,1]){rb(0.35,0.9,1.4,0.5,T.body,sx*1.6,1.05,-1.4,hv);part(G.rbox(0.45,0.2,0.08,0.5),basic(0xfff0c0),sx*0.9,0.8,2.15,hv);}
      const tu=new THREE.Group();tu.position.y=1.3;hv.add(tu);
      rb(1.8,1.0,1.9,0.45,white,0,0.3,0,tu);rb(1.9,0.25,2.0,0.5,dark,0,-0.1,0,tu);
      const b=cyl(0.24,0.28,2.3,M.gray,0,0.35,1.5,tu,12);b.rotation.x=Math.PI/2;const mz=cyl(0.36,0.36,0.3,dark,0,0.35,2.65,tu,14);mz.rotation.x=Math.PI/2;
      part(new THREE.SphereGeometry(0.16,8,6),M.red,0.45,0.85,0.5,tu);
      u.tur=tu;
    }
    g.add(G.makeShadow(6));hpBar(u,3,4.6);
  }else if(type==='dread'){ // char Titan : grosse forteresse flottante arrondie, deux tourelles, 4 réacteurs
    const hv=new THREE.Group();hv.position.y=1;g.add(hv);u.hov=hv;
    if(G.models.heavy){u.tur=modelTank(G.models.heavy,hv,team,dark,0,7.4,-0.6);u.hm=true;}
    else{
      rb(5.6,1.9,7.2,0.38,T.body,0,1.2,0,hv);rb(5.8,0.6,7.4,0.5,dark,0,0.3,0,hv);rb(3.6,1.1,3.2,0.4,white,0,2.4,-1.4,hv);
      rb(5.7,0.3,0.8,0.5,white,0,2.05,1.4,hv);
      for(const sx of[-1,1])for(const sz of[-1,1]){cyl(1.0,1.2,1.0,M.gray,sx*2.6,0.35,sz*3.0,hv,16);cyl(0.9,0.9,0.1,glow,sx*2.6,-0.2,sz*3.0,hv,16);}
      cyl(0.07,0.07,3,M.gray,-1.2,4.2,-2.2,hv,5);part(new THREE.SphereGeometry(0.18,8,6),M.red,-1.2,5.7,-2.2,hv);
      const tu=new THREE.Group();tu.position.set(0,2.7,0.8);hv.add(tu);
      rb(2.6,1.2,2.4,0.45,M.gray,0,0.3,0,tu);
      for(const sx of[-0.6,0.6]){const b=cyl(0.27,0.3,3.2,dark,sx,0.4,1.9,tu,12);b.rotation.x=Math.PI/2;const m=cyl(0.4,0.4,0.3,basic(0xffd070),sx,0.4,3.5,tu,14);m.rotation.x=Math.PI/2;}
      u.tur=tu;
    }
    g.add(G.makeShadow(10));hpBar(u,5,u.hm?5:7.2);
  }else if(type==='gun'){ // hélico : fuselage rond, grande verrière, poutre de queue, nacelles à roquettes
    const b=new THREE.Group();g.add(b);u.body=b;
    if(G.models.heli){const H=G.models.heli,m=new THREE.Group();m.scale.setScalar(0.82);b.add(m);m.add(new THREE.Mesh(H.geo,H.mats[team]));
      const tr=new THREE.Group();tr.position.set(0,0.86,-4.95);m.add(tr);for(const a of[0,1])part(box(0.05,1.02,0.15),M.gray,0,0,0,tr).rotation.x=a*Math.PI/2;u.trot=tr;
      // rotor : moyeu, 4 pales à bout de la couleur d'équipe, disque de flou
      const rot=new THREE.Group();rot.position.y=1.68;m.add(rot);cyl(0.26,0.32,0.22,dark,0,0,0,rot,12);cyl(0.12,0.12,0.4,M.gray,0,0.05,0,rot,8);
      for(let i=0;i<4;i++){const a=i*Math.PI/2,at=(w,h,l,mat,r)=>{part(box(w,h,l),mat,Math.sin(a)*r,0.04,Math.cos(a)*r,rot).rotation.y=a;};
        at(0.2,0.1,0.9,M.gray,0.55);at(0.42,0.06,3.0,dark,2.35);at(0.43,0.07,0.42,T.neon,3.66);}
      const disc=new THREE.Mesh(discGeo,discMat);disc.rotation.x=-Math.PI/2;disc.position.y=0.06;rot.add(disc);u.rot=rot;
      u.shadow=G.makeShadow(5);g.add(u.shadow);hpBar(u,3,3.2);
    }else{
    rb(2.1,1.7,3.8,0.42,T.body,0,0,0.2,b);rb(1.6,1.1,1.6,0.5,basic(team?0xffc0a0:0xb0f0ff),0,0.35,1.35,b);
    rb(2.15,0.3,2.0,0.5,white,0,-0.55,0,b);
    const tail=cyl(0.2,0.4,3.4,T.body,0,0.3,-2.6,b,10);tail.rotation.x=Math.PI/2;
    rb(0.18,1.2,0.9,0.5,white,0,0.8,-4.1,b);const tr=new THREE.Group();tr.position.set(0.18,0.7,-4.1);b.add(tr);part(box(0.05,1.5,0.2),M.gray,0,0,0,tr);u.trot=tr;
    for(const sx of[-1,1]){rb(1.4,0.18,0.6,0.5,dark,sx*1.3,-0.2,0.2,b);const pod=cyl(0.24,0.24,1.1,M.gray,sx*1.8,-0.4,0.3,b,10);pod.rotation.x=Math.PI/2;
      rb(0.15,0.15,2.4,0.6,M.gray,sx*0.7,-1.0,0.2,b);}
    cyl(0.14,0.14,0.55,M.gray,0,1.0,0.1,b,8);
    const rot=new THREE.Group();rot.position.y=1.3;b.add(rot);cyl(0.3,0.3,0.15,dark,0,0,0,rot,10);for(const a of[0,1,2])rb(6.6,0.08,0.45,0.6,M.gray,0,0,0,rot).rotation.y=a*Math.PI/3;u.rot=rot;
    u.shadow=G.makeShadow(4);g.add(u.shadow);hpBar(u,3,2.8);}
  }else{ // zeppelin : dirigeable dodu, nacelle, 4 rotors carénés
    const b=new THREE.Group();g.add(b);u.body=b;
    if(G.models.fort){const F=G.models.fort;b.add(new THREE.Mesh(F.geo,F.mats[team]));u.rot=new THREE.Group();b.add(u.rot);
      for(const sx of[-4.85,4.85])for(const sz of[-3,3]){const r=new THREE.Group();r.position.set(sx,0.5,sz);u.rot.add(r); // hélices : 3 pales et disque de flou
        cyl(0.2,0.24,0.2,dark,0,0,0,r,10);for(let i=0;i<3;i++){const a=i*TAU/3;part(box(0.3,0.06,1.05),M.gray,Math.sin(a)*0.68,0.02,Math.cos(a)*0.68,r).rotation.y=a;}
        const d=new THREE.Mesh(discGeo,discMat);d.rotation.x=-Math.PI/2;d.scale.setScalar(0.325);r.add(d);}
      u.shadow=G.makeShadow(12);g.add(u.shadow);hpBar(u,6,4.8);
    }else{
    rb(6.8,3.0,9.5,0.55,T.body,0,0.4,0,b);rb(6.9,0.5,9.6,0.6,white,0,0.0,0,b);
    rb(2.8,1.3,3.6,0.4,dark,0,-1.4,0.6,b);rb(2.9,0.4,0.6,0.5,glow,0,-1.15,2.4,b);
    for(const sx of[-1,1]){const fin=rb(0.3,1.8,1.8,0.5,T.body,sx*1.4,1.5,-5.0,b);fin.rotation.z=sx*0.5;}
    u.rot=new THREE.Group();b.add(u.rot);
    for(const sx of[-4.9,4.9])for(const sz of[-3,3]){const duct=new THREE.Mesh(new THREE.TorusGeometry(1.3,0.32,8,18),M.white);duct.rotation.x=Math.PI/2;duct.position.set(sx,0.4,sz);b.add(duct);
      rb(1.8,0.3,0.5,0.5,dark,sx*0.82,0.4,sz,b);
      const r=new THREE.Group();r.position.set(sx,0.4,sz);u.rot.add(r);rb(2.4,0.06,0.3,0.6,M.gray,0,0,0,r);rb(0.3,0.06,2.4,0.6,M.gray,0,0,0,r);}
    u.shadow=G.makeShadow(12);g.add(u.shadow);hpBar(u,6,4.2);}
  }
  g.position.set(x,u.y,z);scene.add(g);G.optimize(g,u);return u; // pas d'ombre calculée : ombre ronde (makeShadow), -1 dessin par pièce
}
function makeMine(id,team,x,z){
  const g=new THREE.Group();rb(2.0,0.5,2.0,0.5,M.dark,0,0.25,0,g);rb(1.3,0.2,1.3,0.6,M.gray,0,0.52,0,g);
  const l=part(new THREE.SphereGeometry(0.28,10,8),TEAM[team].neon,0,0.65,0,g);g.position.set(x,city.groundAt(x,z),z);scene.add(g);
  return {id,team,pos:new THREE.Vector3(x,0,z),arm:1,life:90,mesh:g,lamp:l};
}
const PW={rep:{name:'RÉPARATION',col:0x4dff7a},shield:{name:'BOUCLIER ANTI-ÉMEUTE',col:0x7fe8ff},power:{name:'SURPUISSANCE',col:0xff7a20},ammo:{name:'MUNITIONS',col:0xffe060}};
const PWK=Object.keys(PW);
function makePower(i,x,z){
  const gy=city.groundAt(x,z),g=new THREE.Group();g.position.set(x,gy,z);scene.add(g);
  const ring=new THREE.Mesh(new THREE.RingGeometry(2.2,2.6,20),dcl(basic(0x8890a8)));ring.rotation.x=-Math.PI/2;ring.position.y=0.06;g.add(ring);
  const icons={};
  for(const k of PWK){const ic=new THREE.Group();ic.position.y=1.8;ic.visible=false;g.add(ic);const m=basic(PW[k].col);
    if(k==='rep'){part(box(1.6,0.5,0.5),m,0,0,0,ic);part(box(0.5,1.6,0.5),m,0,0,0,ic);}
    else if(k==='shield'){part(box(1.4,1.6,0.35),m,0,0,0,ic);part(box(0.9,1,0.4),M.dark,0,0.05,0,ic);}
    else if(k==='power'){part(new THREE.OctahedronGeometry(0.9,0),m,0,0,0,ic);}
    else{part(box(0.5,1.2,0.5),m,-0.4,0,0,ic);part(box(0.5,1.2,0.5),m,0.4,0,0,ic);}
    icons[k]=ic;}
  return {i,pos:new THREE.Vector3(x,0,z),gy,type:'',t:0,mesh:g,icons,ring};
}
function setPower(w,type){if(w.type===type)return;if(!type&&w.type&&fx&&state==='play'){fx.ring(w.pos.x,w.gy||0,w.pos.z,PW[w.type].col,7);for(let i=0;i<6;i++)fx.spawn(w.pos.x,(w.gy||0)+1.8,w.pos.z,R(-5,5),R(5,10),R(-5,5),0.5,PW[w.type].col,0.6,true);}w.type=type;for(const k of PWK)w.icons[k].visible=k===type;w.ring.material=dcl(type?basic(PW[type].col):basic(0x8890a8));}
function applyPower(p,type){
  if(type==='rep')p.hp=Math.min(p.maxHp,p.hp+50);
  else if(type==='shield')p.shieldT=8;
  else if(type==='power')p.powerT=15;
  else if(type==='ammo'){p.ammoM=AMMO_M;p.ammoH=AMMO_H;p.missCd=0;}
}
function updatePowersHost(dt){
  for(const w of powers){
    if(!w.type){w.t-=dt;if(w.t<=0)setPower(w,PWK[(Math.random()*PWK.length)|0]);continue;}
    for(const p of pilots)if(p.alive&&Math.hypot(p.pos.x-w.pos.x,p.pos.z-w.pos.z)<2.8){
      applyPower(p,w.type);announce('pw',p.team,w.type);setPower(w,'');w.t=R(25,35);break;}
  }
}
function bulletMesh(kind,team){
  const tc=team<0||VAR==='surv'&&team>1?0xffe060:[0x8fe8ff,0xffb060,0xc8ff90,0xfff070][team];
  if(kind==='f')return new THREE.Mesh(G.rbox(1,1,1,0.6,8),basic(Math.random()<0.5?0xff8a2a:0xffd040));
  if(kind==='mo'){const g=new THREE.Group();rb(1,1,1,0.5,M.dark,0,0,0,g);part(new THREE.SphereGeometry(0.32,8,6),M.orange,0,0.5,0,g);return g;}
  if(kind==='to')return new THREE.Mesh(G.rbox(2,1.2,2,0.6,10),basic([0x7fd8ff,0xff7a3a,0x9aff6a,0xffd84a][team]||0xff7a3a));
  if(kind==='m'){const g=new THREE.Group();rb(0.5,0.5,1.5,0.55,M.white,0,0,0,g);rb(0.55,0.55,0.4,0.5,team===1?M.orange:M.cyan,0,0,0.65,g);part(new THREE.SphereGeometry(0.3,8,6),basic(0xffd070),0,0,-0.85,g);return g;}
  if(kind==='p'){const g=new THREE.Group();part(G.rbox(0.42,0.42,1.9,0.55,8),basic(0xffffff),0,0,0,g);part(G.rbox(0.7,0.7,2.4,0.6,8),basic(tc),0,0,-0.2,g);return g;}
  if(kind==='shell')return new THREE.Mesh(G.rbox(0.9,0.9,1.2,0.6,8),basic(0xffa040));
  return new THREE.Mesh(G.rbox(0.65,0.65,1.2,0.6,8),basic(team<0?0xffe060:[0x5ab0ff,0xff6a5a,0x7ae05a,0xffd040][team]||0xff6a5a));
}

/* ---------- requêtes communes ---------- */
function refOf(e){return e?(e.kind+(e.kind==='u'?e.id:e.kind==='p'||e.kind==='h'?e.team:e.i)):'';}
function entOf(ref){
  if(!ref)return null;const k=ref[0],n=+ref.slice(1);
  if(k==='u')return units.find(u=>u.id===n&&!u.dead)||null;
  if(k==='p'){const p=pilots[n];return p&&p.alive?p:null;}
  if(k==='t'){const t=turrets[n];return t&&tActive(t)?t:null;}
  if(k==='o'){const o=outposts[n];return o&&o.owner>=0&&!gdd()?o:null;}
  if(k==='h'){const h=hqs[n];return h&&h.hp>0?h:null;}
  return null;
}
function hostileTo(team){
  if(VAR==='surv'){const out=[];if(team===2){for(const p of humans())if(p.alive)out.push(p);for(const u of units)if(!u.dead&&u.team!==2)out.push(u);}else for(const u of units)if(!u.dead&&u.team===2)out.push(u);return out;}
  const out=[];for(const p of pilots)if(p.team!==team&&p.alive)out.push(p);
  for(const u of units)if(!u.dead&&u.team!==team)out.push(u);
  for(const t of turrets)if(tActive(t)&&t.owner!==team)out.push(t);
  if(!gdd()){for(const o of outposts)if(o.owner>=0&&o.owner!==team)out.push(o);}
  else if(VAR==='assault'){for(const h of hqs)if(h.team!==team&&h.hp>0&&hqVulnerable(h))out.push(h);}
  return out;
}
function solidsFor(team){
  const out=[];
  for(const u of units)if(!u.dead&&!ST[u.type].air){u.rammable=u.team!==team;out.push(u);}
  for(const t of turrets)if(t.alive){t.rammable=tActive(t)&&t.owner!==team;out.push(t);}
  if(!gdd())for(const o of outposts)if(o.owner>=0){o.rammable=o.owner!==team;out.push(o);}
  for(const k of live.barrels)if(k.alive){k.rammable=true;out.push(k);}
  for(const op of pilots)if(op.team!==team&&op.alive&&(VAR!=='surv'||humans().includes(op)))out.push({pos:op.pos,r:op.radius,dead:false,rammable:false});
  return out;
}
const radOf=e=>e.kind==='p'?e.radius:(typeof e.r==='number'?e.r:1.5);
function nearestIn(list,x,z,range){let best=null,bd=range;for(const e of list){const d=Math.hypot(e.pos.x-x,e.pos.z-z)-radOf(e)*0.5;if(d<bd){bd=d;best=e;}}return best;}
function canBuyAt(team,p){
  if(!p.alive||VAR==='race'||VAR==='surv')return null;
  if(inBase(team,p.pos.x,p.pos.z))return {where:'base'};
  for(const o of outposts)if(o.owner===team&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<o.zr)return {where:'out',o};
  return null;
}
function padAt(p){if(gdd())return null;for(const o of outposts)if(o.owner<0&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<o.zr)return o;return null;}

/* ---------- tirs ---------- */
function spawnBullet(b){
  b.mesh=bulletMesh(b.kind,b.team);b.mesh.position.set(b.x,b.y,b.z);scene.add(b.mesh);
  b.rad=b.rad||(b.kind==='shell'?0.7:b.kind==='p'?0.3:b.kind==='f'?0.9:b.kind==='to'?1.4:0.45);b.trail=0;b.dur=b.life;b.y0=b.y;if(b.kind==='to'&&!b.splash)b.splash=5;if(b.kind==='mo')b.g1=city.groundAt(b.x+b.vx*b.life,b.z+b.vz*b.life);bullets.push(b);
  if(role==='host'&&b.send)events.push(['b',r1(b.x),r1(b.y),r1(b.z),r1(b.vx),r1(b.vz),b.kind,b.team,r2(b.life),b.tgt||'']);
  const d=Math.hypot(b.x-G.listener.x,b.z-G.listener.z);
  if(d<50&&b.kind!=='p'&&b.kind!=='m'&&b.kind!=='f'&&b.kind!=='mo'&&b.kind!=='to')G.sfx.eshot(b.x,b.z);
}
function shoot(x,z,y,dx,dz,speed,dmg,kind,team){
  const l=Math.hypot(dx,dz)||1,ux=dx/l,uz=dz/l;
  spawnBullet({x:x+ux*2,y,z:z+uz*2,vx:ux*speed,vz:uz*speed,kind,team,dmg,life:kind==='shell'?1.4:1.25,send:true});
}
function aimTarget(p,range,cone){
  if(p.lock&&alive(p.lock)&&Math.hypot(p.lock.pos.x-p.pos.x,p.lock.pos.z-p.pos.z)<range)return p.lock;
  let best=null,bs=cone;for(const e of hostileTo(p.team)){const dx=e.pos.x-p.pos.x,dz=e.pos.z-p.pos.z,d=Math.hypot(dx,dz);if(d>range)continue;
    const da=Math.abs(angDiff(p.aimA,Math.atan2(dx,dz)))+d/300;if(da<bs){bs=da;best=e;}}
  return best;
}
function fireSecondary(p){
  if(gdd()&&!(p.infT>0)){if(p.ammoM<=0)return false;p.ammoM--;}
  const sec=p.sec||'missile';
  if(sec==='missile')return fireMissiles(p);
  if(sec==='mortar'){
    const t=aimTarget(p,38,0.6);let tx,tz;
    if(t){tx=t.pos.x;tz=t.pos.z;}else{tx=p.pos.x+Math.sin(p.aimA)*26;tz=p.pos.z+Math.cos(p.aimA)*26;}
    const dur=1;G.sfx.missile();
    spawnBullet({x:p.pos.x,y:4.5+(p.gy||0),z:p.pos.z,vx:(tx-p.pos.x)/dur,vz:(tz-p.pos.z)/dur,kind:'mo',team:p.team,dmg:85,splash:7,life:dur,src:1,send:true});
    return true;}
  const a=p.aimA;G.sfx.trans();
  spawnBullet({x:p.pos.x+Math.sin(a)*2.5,y:2.6+(p.gy||0),z:p.pos.z+Math.cos(a)*2.5,vx:Math.sin(a)*22,vz:Math.cos(a)*22,kind:'to',team:p.team,dmg:75,sdmg:75,splash:5,flat:true,life:2.6,src:1,send:true});
  return true;
}
const ZC=[0x9ff4ff,0xffb0a0,0xc8ffa0,0xffe890]; // éclair : couleur par équipe
function doZap(pl,x,y,z,ux,uz,dmg,range,host){
  const t=aimTarget(pl,range,0.5);let x2,y2,z2,cx=null,cz=null,c=null;
  if(t){x2=t.pos.x;y2=(t.y||0)+(t.gy||0)+1.6;z2=t.pos.z;
    c=nearestIn(hostileTo(pl.team).filter(e=>e!==t),x2,z2,10);
    if(host){hurt(t,dmg,pl.team,'p');if(c)hurt(c,dmg*0.5,pl.team,'p');}}
  else{x2=x+ux*range*0.7;y2=y;z2=z+uz*range*0.7;}
  const zc=ZC[pl.team];fx.zap(x,y,z,x2,y2,z2,zc);
  if(c){cx=c.pos.x;cz=c.pos.z;fx.zap(x2,y2,z2,cx,(c.y||0)+(c.gy||0)+1.6,cz,zc);}
  if(role==='host'&&(pl===pilots[0]||ffa()))events.push(['z',r1(x),r1(y),r1(z),r1(x2),r1(y2),r1(z2),cx===null?'':r1(cx),cz===null?'':r1(cz),pl.team]);
}
function fireMissiles(p){
  G.sfx.missile();
  const cand=hostileTo(p.team).filter(e=>Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)<G.MISS.range).sort((a,b)=>Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)-Math.hypot(b.pos.x-p.pos.x,b.pos.z-p.pos.z));
  for(let i=0;i<4;i++){const a=p.aimA+(i-1.5)*0.55,sp=22;
    spawnBullet({x:p.pos.x+Math.sin(a)*1.2,y:5+(p.gy||0),z:p.pos.z+Math.cos(a)*1.2,vx:Math.sin(a)*sp,vz:Math.cos(a)*sp,kind:'m',team:p.team,dmg:28,splash:6,life:G.MISS.life,tgt:cand.length?refOf(cand[i%cand.length]):'',src:1,send:true});}
  return true;
}
function dropMine(p){
  if(!gdd()||(p.ammoH<=0&&!(p.infT>0))||mines.filter(m=>m.team===p.team).length>=MAX_MINES)return false;
  if(!(p.infT>0))p.ammoH--;const m=makeMine(nextMineId++,p.team,p.pos.x-Math.sin(p.mode==='car'?p.carA:p.legA)*2.5,p.pos.z-Math.cos(p.mode==='car'?p.carA:p.legA)*2.5);
  mines.push(m);G.sfx.buy();return true;
}
function hqHit(b){
  for(const h of hqs){if(h.team===b.team||h.hp<=0)continue;
    if(Math.abs(b.x-h.pos.x)<h.w/2+1.2+b.rad&&Math.abs(b.z-h.pos.z)<h.dd/2+1.2+b.rad)return h;}
  return null;
}
/* relief : un projectile ne touche que ce qui est à sa hauteur (sol de la cible jusqu'à 16 m au-dessus) */
const vOk=(e,b)=>{const r=b.y-(e.gy||0);return r>-1.2&&r<16;};
function hitAll(b){
  const out=[];
  for(const p of pilots)if(p.alive&&p.team!==b.team&&!(VAR==='surv'&&b.team<2)&&vOk(p,b)&&Math.hypot(p.pos.x-b.x,p.pos.z-b.z)<p.radius-0.1+b.rad)out.push(p);
  for(const u of units)if(!u.dead&&u.team!==b.team&&vOk(u,b)&&Math.hypot(u.pos.x-b.x,u.pos.z-b.z)<u.r+b.rad)out.push(u);
  for(const t of turrets)if(tActive(t)&&t.owner!==b.team&&vOk(t,b)&&Math.hypot(t.pos.x-b.x,t.pos.z-b.z)<t.r+b.rad)out.push(t);
  return out;
}
function hitTest(b){
  for(const p of pilots)if(p.alive&&p.team!==b.team&&!(VAR==='surv'&&b.team<2)&&vOk(p,b)&&Math.hypot(p.pos.x-b.x,p.pos.z-b.z)<p.radius-0.1+b.rad)return p;
  for(const u of units)if(!u.dead&&u.team!==b.team&&vOk(u,b)&&Math.hypot(u.pos.x-b.x,u.pos.z-b.z)<u.r+b.rad)return u;
  for(const k of live.barrels)if(k.alive&&vOk(k,b)&&Math.hypot(k.pos.x-b.x,k.pos.z-b.z)<k.r+b.rad)return k;
  if(b.team>=0){
    for(const t of turrets)if(tActive(t)&&t.owner!==b.team&&vOk(t,b)&&Math.hypot(t.pos.x-b.x,t.pos.z-b.z)<t.r+b.rad)return t;
    if(!gdd())for(const o of outposts)if(o.owner>=0&&o.owner!==b.team&&vOk(o,b)&&Math.hypot(o.pos.x-b.x,o.pos.z-b.z)<o.r+b.rad)return o;
  }
  return null;
}
function updateBullets(dt){
  const host=auth();
  for(let i=bullets.length-1;i>=0;i--){
    const b=bullets[i];
    if(b.kind==='m'){
      let tg=entOf(b.tgt);if(!tg){const n=nearestIn(hostileTo(b.team),b.x,b.z,G.MISS.seek);b.tgt=refOf(n);tg=n;}
      const sp=Math.min(55,Math.hypot(b.vx,b.vz)+dt*60);let a=Math.atan2(b.vx,b.vz);
      if(tg)a=angLerp(a,Math.atan2(tg.pos.x-b.x,tg.pos.z-b.z),dt*5);
      b.vx=Math.sin(a)*sp;b.vz=Math.cos(a)*sp;b.y+=(3+city.groundAt(b.x,b.z)-b.y)*Math.min(1,dt*2);
      if((b.trail=(b.trail+1)%2)===0)fx.spawn(b.x,b.y,b.z,0,0.5,0,0.6,0xbbbbcc,0.4,false);
    }
    b.x+=b.vx*dt;b.z+=b.vz*dt;b.life-=dt;
    let done=false,hitE=null;
    if(b.kind==='mo'){const k=1-Math.max(0,b.life)/b.dur;b.y=b.y0*(1-k)+(0.5+b.g1)*k+18*k*(1-k);
      if(b.life<=0){if(host&&!b.cosmetic){boom(b.x,1+b.g1,b.z,2.4);splash(b.x,b.z,b.splash,b.dmg,b.team,false);}else fx.explode(b.x,1+b.g1,b.z,2.4);
        scene.remove(b.mesh);bullets[i]=bullets[bullets.length-1];bullets.pop();continue;}
      b.mesh.position.set(b.x,b.y,b.z);b.mesh.rotation.x+=dt*6;continue;}
    if(b.kind==='f'){const s=1+(b.dur-b.life)*5;b.mesh.scale.setScalar(s);}
    if(b.kind==='to'){b.mesh.rotation.y+=dt*8;if(Math.random()<0.5)fx.spawn(b.x,b.y,b.z,R(-1,1),R(0,1),R(-1,1),0.5,TEAM[b.team].hex,0.3,false);
      // détonation de proximité : explose dès qu'un ennemi entre dans le rayon d'explosion
      for(const e of hostileTo(b.team))if(vOk(e,b)&&Math.hypot(e.pos.x-b.x,e.pos.z-b.z)<b.splash+radOf(e)){done=true;break;}}
    if(b.life<=0)done=true;
    else if(b.team>=0&&hqs.length&&(hitE=hqHit(b))){done=true;
      if(hqVulnerable(hitE))fx.sparks(b.x,b.y,b.z,0xffffff);else{fx.sparks(b.x,b.y,b.z,TEAM[hitE.team].hex);hitE=null;}}
    else if(city.inBuilding(b.x,b.z,b.y)){done=true;fx.sparks(b.x,b.y,b.z,0xffe060);}
    else if(b.kind!=='to'&&(hitE=hitTest(b))){done=true;if(!b.splash&&b.kind!=='f')fx.sparks(b.x,b.y,b.z,0xffffff);}
    if(done){
      if(host&&!b.cosmetic){
        if(b.splash){boom(b.x,b.y,b.z,b.kind==='to'?2:1.2);splash(b.x,b.z,b.splash,b.sdmg||b.dmg,b.team,false,b.flat,b.src?'p':'');}
        else if(hitE)hurt(hitE,b.dmg,b.team,b.src?'p':'');
      }
      scene.remove(b.mesh);bullets[i]=bullets[bullets.length-1];bullets.pop();continue;}
    b.mesh.position.set(b.x,b.y,b.z);b.mesh.rotation.y=Math.atan2(b.vx,b.vz);
  }
}
function splash(x,z,rad,dmg,team,groundOnly,flat,how){
  for(const k of live.barrels)if(k.alive&&Math.hypot(k.pos.x-x,k.pos.z-z)<rad+k.r)hurtBarrel(k,dmg,team,how); // flat : dégâts pleins dans tout le rayon (torpille)
  for(const e of hostileTo(team)){if(groundOnly&&e.kind==='u'&&ST[e.type].air)continue;
    const d=Math.hypot(e.pos.x-x,e.pos.z-z);if(d<rad+radOf(e))hurt(e,flat?dmg:dmg*(1-Math.min(0.7,d/(rad+radOf(e)+2))),team,how);}
}
function boom(x,y,z,p){fx.explode(x,y,z,p);if(role==='host')events.push(['x',r1(x),r1(y),r1(z),p]);}

/* ---------- annonces ---------- */
function announce(code,team,extra){
  if(role==='host')events.push(['a',code,team,extra||'']);
  const mine=!split()&&team===myTeam,neutral=split(),tn=team>=0?TEAM[team].name:'',
    named=neutral||ffa()&&!mine,foe=ffa()?tn:'L\'ENNEMI'; // à 3 et 4 joueurs, on nomme l'équipe au lieu de « l'ennemi »
  const col=team>=0?TEAM[team].css:'#fff';
  let txt='',voice='',col2='';
  switch(code){
    case 'base':if(ffa()&&!mine)return;txt=neutral?`BASE ${tn} ATTAQUÉE !`:mine?'VOTRE BASE EST ATTAQUÉE !':'BASE ENNEMIE ATTAQUÉE';voice=`Base ${tn.toLowerCase()} attaquée`;G.sfx.alarm();break;
    case 'cap':txt=`TOURELLE CAPTURÉE PAR ${tn}`;voice=mine?'Tourelle capturée':'Tourelle perdue';G.sfx.capture();break;
    case 'out':txt=`AVANT-POSTE ${tn} ${gdd()?'CAPTURÉ':'CONSTRUIT'}`;voice=`Avant-poste ${gdd()?'capturé par':''} ${tn.toLowerCase()}`;G.sfx.capture();break;
    case 'outlost':txt=`AVANT-POSTE ${tn} DÉTRUIT`;voice=`Avant-poste ${tn.toLowerCase()} détruit`;break;
    case 'kill':txt=mine?'VOUS ÊTES DÉTRUIT':`PILOTE ${tn} DÉTRUIT`;voice=`Pilote ${tn.toLowerCase()} détruit`;break;
    case 'buy':if(!mine&&!neutral)return;txt=neutral?`${tn} : ${UNAME[extra]} DÉPLOYÉ`:`${UNAME[extra]} DÉPLOYÉ`;voice=`${UNAME[extra].toLowerCase()} déployé`;G.sfx.buy();break;
    case 'queue':if(!mine&&!neutral)return;txt=(neutral?tn+' : ':'')+`${UNAME[extra]} EN FILE DE SORTIE`;G.sfx.buy();break;
    case 'ebuy':if(mine||named)return;txt=`L'ENNEMI DÉPLOIE : ${UNAME[extra]}`;break;
    case 'nop':if(!mine&&!neutral)return;txt=(neutral?tn+' : ':'')+(extra==='max'?'LIMITE D\'UNITÉS ATTEINTE':extra==='ammo'?'PLUS DE MUNITIONS — RECHARGE À UNE PLATEFORME':extra==='pts'?'POINTS INSUFFISANTS':extra==='dread'?'UN SEUL CHAR TITAN À LA FOIS':extra==='fort'?'UN SEUL ZEPPELIN BLINDÉ À LA FOIS':extra==='gunb'?`${GUNCAP.base} HÉLICOS MAXIMUM PAR BASE`:extra==='guno'?`${GUNCAP.out} HÉLICO MAXIMUM PAR AVANT-POSTE`:'ACHAT IMPOSSIBLE');G.sfx.deny();break;
    case 'upg':if(ffa()&&!mine)return;txt=neutral?`${tn} : ${extra}`:mine?extra:`L'ENNEMI AMÉLIORE : ${extra}`;if(mine||neutral)G.sfx.capture();break;
    case 'pw':if(!mine&&!neutral)return;txt=(neutral?tn+' : ':'')+PW[extra].name;voice=PW[extra].name.toLowerCase();G.sfx.pick();break;
    case 'bturret':txt=named?`TOURELLE DE BASE ${tn} DÉTRUITE`:mine?'TOURELLE DE BASE PERDUE':'TOURELLE DE BASE ENNEMIE DÉTRUITE';break;
    case 'shield':txt=named?`QG ${tn} VULNÉRABLE !`:mine?'BOUCLIER DU QG TOMBÉ !':'QG ENNEMI VULNÉRABLE !';voice=mine?'Bouclier du Q G tombé':ffa()?`Q G ${tn.toLowerCase()} vulnérable`:'Q G ennemi vulnérable';G.sfx.alarm();break;
    case 'wave':{const n=+extra;txt=n%5===0?`VAGUE ${n} — ALERTE GOLIATH !`:`VAGUE ${n}`;col2=n%5===0?'#ff9ad8':'#8aff5a';voice=`Vague ${n}`;G.sfx.alarm();break;}
    case 'wavedone':txt=`VAGUE ${extra} REPOUSSÉE${(+extra)%3===0?' · +1 VIE':''}`;col2='#7dff8a';voice='Vague repoussée';G.sfx.capture();break;
    case 'boss':txt='LE GOLIATH DU GANG ARRIVE !';col2='#ff9ad8';voice='Goliath en approche';break;
    case 'life':txt=`${neutral||!mine?tn+' DÉTRUIT':'DÉTRUIT'} — RETOUR DANS 6 s · ${extra} VIE${+extra>1?'S':''} EN RÉSERVE`;break;
    case 'out':txt=`${neutral||!mine?tn:'TU ES'} HORS COMBAT : PLUS DE VIES`;break;
    case 'hill':txt='LA COLLINE SE DÉPLACE !';col2='#ffe060';voice='La colline se déplace';G.sfx.alarm();break;
    case 'hillcap':txt=neutral?`${tn} TIENT LA COLLINE`:mine?'VOUS TENEZ LA COLLINE':'L\'ENNEMI TIENT LA COLLINE';G.sfx.capture();break;
    case 'lap':{const n=+extra;if(mine||neutral){medal((neutral?tn+' · ':'')+(n>=race.laps?'DERNIER TOUR !':`TOUR ${n}`),neutral?col:'#ffe060');voice=n>=race.laps?'Dernier tour':`Tour ${n}`;}break;}
    case 'multi':{if(!mine&&!neutral)return;const n=+extra,w=n>=5?'CARNAGE !':['','','DOUBLE !','TRIPLE !','QUADRUPLE !'][n];medal((neutral?tn+' · ':'')+w,neutral?col:'#ffe060');voice=w.replace(' !','').toLowerCase();G.sfx.capture();break;}
    case 'streak':{const n=+extra;if(mine||neutral){medal((neutral?tn+' · ':'')+`SÉRIE ×${n}`,neutral?col:'#ff9a3a');voice=`Série de ${n}`;}else txt=`${foe} ENCHAÎNE ${n} ÉLIMINATIONS`;break;}
    case 'ram':if(!mine&&!neutral)return;medal((neutral?tn+' · ':'')+'ÉCRASÉ !',neutral?col:'#7fe8ff');break;
    case 'super':{const w=extra==='w'?'ONDE DE CHOC !':'FRAPPE LASER !';if(mine||neutral)medal((neutral?tn+' · ':'')+w,neutral?col:'#ffe060');else txt=`${foe} DÉCLENCHE : ${w.replace(' !','')}`;voice=w.replace(' !','').toLowerCase();break;}
    case 'drop':txt='LARGAGE EN APPROCHE !';voice='Largage en approche';col2='#ffe060';G.sfx.alarm();break;
    case 'dropgot':{const n=DROP[extra].name;if(mine||neutral)medal((neutral?tn+' · ':'')+n,'#'+DROP[extra].col.toString(16).padStart(6,'0'));else txt=`${foe} A RÉCUPÉRÉ : ${n}`;voice=n.toLowerCase();G.sfx.pick();break;}
    case 'orb':txt=named?`FRAPPE ORBITALE SUR ${tn} !`:mine?'FRAPPE ORBITALE SUR VOUS : BOUGEZ !':'FRAPPE ORBITALE LANCÉE !';break;
    case 'hqhit':txt=named?`IMPACT SUR LE QG ${tn} !`:mine?'UN TANK ENNEMI A FRAPPÉ VOTRE QG !':'IMPACT SUR LE QG ENNEMI !';voice=mine?'Impact sur notre Q G':ffa()?'':'Impact sur le Q G ennemi';break;
    case 'elim':txt=mine?'VOTRE QG EST DÉTRUIT : ÉLIMINÉ':`${tn} EST ÉLIMINÉ !`;voice=mine?'Vous êtes éliminé':`${tn.toLowerCase()} éliminé`;G.sfx.alarm();break;
    case 'gone':txt=`${tn} DÉCONNECTÉ — ${NET_WAIT} s POUR REVENIR`;break;
    case 'back':txt=`${tn} EST DE RETOUR`;break;
  }
  if(txt)G.message(txt,2.6,col2||col);
  if(voice)G.say(voice);
}

/* ---------- logique d'autorité ---------- */
/* chiffres de dégâts flottants (cumulés sur 0,25 s pour les tirs rapides) */
function showDmg(e,d){
  if(!(d>0.5)||!e.pos)return;
  for(let k=0;k<(split()?2:1);k++){const t=split()?k:myTeam;if(pilots[t]&&pilots[t].lock===e)reticles[k].userData.hit=0.16;}e.dmgAcc=(e.dmgAcc||0)+d;if(clock-(e.dmgT||-9)<0.25)return;
  const v=Math.round(e.dmgAcc);e.dmgAcc=0;e.dmgT=clock;if(v<1)return;
  const mine=e.kind==='p'?e.team===myTeam&&!split():(e.team===myTeam||e.owner===myTeam)&&!split();
  const h=e.kind==='p'?6:e.kind==='u'?(e.y||0)+4:e.kind==='h'?12:5;
  fx.num(e.pos.x,(e.gy||0)+h,e.pos.z,'-'+v,mine?'#ff6a6a':'#ffe060');
}
function hurt(e,d,by,how){
  if(e.kind==='k'){hurtBarrel(e,d,by,how);return;}
  if(how==='p'&&by>=0&&by<TE.length&&pilots[by].dmgT>0)d*=2;
  if((how==='p'||how==='ram')&&by>=0&&by<TE.length&&e.team!==by&&e.owner!==by&&state==='play')sup[by]=Math.min(100,sup[by]+d*SUPK);
  if(e.kind==='p'){
    if(!e.alive||e.inv>0)return;if(role==='solo'&&by===1)d*=diff.dmg;if(e.shieldT>0)d*=0.2;d*=(e.mode==='car'?1.25:1);e.hp-=d;showDmg(e,d);
    if(e.hp<=0){e.hp=0;e.alive=false;respawnT[e.team]=VAR==='surv'?survDeath(e.team):VAR==='race'?3:gdd()?7:5;streak[e.team]=0;boom(e.pos.x,2,e.pos.z,3.2);announce('kill',e.team);if(by>=0&&by<TE.length&&by!==e.team){points[by]+=25;sup[by]=Math.min(100,sup[by]+15);onKill(by,e,how);}}
    return;}
  if(e.kind==='u'){
    if(e.dead)return;e.hp-=d;flash(e);showDmg(e,d);
    if(e.hp<=0){e.dead=true;if(by>=0&&by<TE.length&&by!==e.team){points[by]+=ST[e.type].reward;onKill(by,e,how);if(VAR==='surv')surv.score+=e.boss?1500:ST[e.type].reward*10;}boom(e.pos.x,e.y+1,e.pos.z,e.type==='tank'||e.type==='gun'?2:3.4);scene.remove(e.mesh);}
    return;}
  if(e.kind==='t'){
    if(!tActive(e))return;e.hp-=d;flash(e);showDmg(e,d);
    if(e.hp<=0){
      if(by!==e.owner)stat(by,'tur');
      if(e.base||gdd()||e.link!==undefined){e.alive=false;e.hp=0;e.respawnT=e.base?(gdd()?60:40)*(1-0.2*up[e.owner].tur):30;if(by>=0)points[by]+=e.base?15:10;boom(e.pos.x,2,e.pos.z,2.2);
        if(e.base){announce('bturret',e.owner);const h=hqs[e.owner];if(h&&hqVulnerable(h))announce('shield',e.owner);}}
      else if(by>=0){setOwner(e,by);e.hp=e.maxHp;points[by]+=10;boom(e.pos.x,2,e.pos.z,1.8);announce('cap',by);}
      else e.hp=1;}
    return;}
  if(e.kind==='h'){
    if(e.hp<=0||VAR!=='assault')return;d*=1-0.15*up[e.team].hq;e.hp=Math.max(0,e.hp-d);flash(e);showDmg(e,d);hqHurtT[e.team]=clock;
    if(e.hp<=0){boom(e.pos.x,5,e.pos.z,5);if(ffa())eliminate(e.team,by);else finish(1-e.team,e);}
    return;}
  if(e.kind==='o'){
    if(e.owner<0||gdd())return;e.hp-=d;flash(e);showDmg(e,d);outHurtT[e.i]=clock;
    if(e.hp<=0){const was=e.owner;boom(e.pos.x,2,e.pos.z,3);setOutpost(e,-1,0);if(by>=0)points[by]+=15;announce('outlost',was);}
  }
}
function flash(e){if(e.flash<=0)G.setFlash(e.mesh,true);e.flash=0.07;}
/* à 3 ou 4 joueurs : route la plus courte jusqu'à la porte de l'adversaire visé, puis son QG */
function pathToFoe(foe,x,z){const X=ofx(foe),s=sgn(foe),gz=(MAP.front-1.5)*s;return (route(x,z,X,MAP.front*s)||[]).concat([{x:X,z:gz},{x:X,z:MAP.hqZ*s}]);}
function retarget(u){ // l'adversaire visé est éliminé : cap sur le plus proche
  const f=nearFoe(u.team,u.pos.x,u.pos.z);if(f===undefined)return;u.foe=f;if(!ST[u.type].air){u.wp=pathToFoe(f,u.pos.x,u.pos.z);u.k=0;}}
function pathFor(team,laneX,fromOutpost){
  const s=sgn(team),F=MAP.front,w=[];
  if(VAR==='koth'){const H=hillPos();const z0=fromOutpost?0:F*s;if(!fromOutpost)w.push({x:laneX,z:z0});return w.concat(route(laneX,fromOutpost?F*0.3*s:z0,H.x,H.z)||[],[{x:H.x+R(-4,4),z:H.z+R(-4,4)}]);}
  if(!fromOutpost)w.push({x:laneX,z:F*s});
  // passage latéral un peu en retrait des tourelles de base, puis entrée par la porte
  w.push({x:laneX,z:-(F-1.5)*s},{x:0,z:-(F-1.5)*s},{x:0,z:-MAP.hqZ*s});return w;
}
function buy(team,what,laneIdx){
  const p=pilots[team],at=canBuyAt(team,p);
  if(what==='outpost'){
    const pad=padAt(p);
    if(!pad||points[team]<COST.outpost){announce('nop',team);return;}
    points[team]-=COST.outpost;setOutpost(pad,team,pad.maxHp);announce('out',team);return;}
  if(!at||!(what in COST)||!(what in ST)||points[team]<costAt(team,what,at)){announce('nop',team);return;}
  if(what!=='gun'&&ucount(team)>=MAXU){announce('nop',team,'max');return;}
  {const no=blocked(team,what,at);if(no){announce('nop',team,no);return;}}
  spawnUnit(team,what,laneIdx,at);
}
function spawnUnit(team,what,laneIdx,at){
  if(blocked(team,what,at))return false;
  const cost=costAt(team,what,at);points[team]-=cost;stat(team,'buy');
  const air=!!ST[what].air,out=!!(at&&at.where==='out');
  spawnQ[team].push({what,cost,laneIdx,o:out?at.o:null,key:out?'o'+at.o.i:air?'h'+team:'g'+team});
  if(spawnQ[team].length>1||!exitClear(team,spawnQ[team][0]))announce('queue',team,what);
  return true;
}
function exitPos(team,q){const P=bayPos(team);if(q.o)return hatchOf(q.o,!!ST[q.what].air);return ST[q.what].air?{x:P.hx,z:P.hz}:{x:P.gx,z:P.gz};}
function exitClear(team,q){
  if((spawnReady[q.key]||0)>clock)return false;
  const e=exitPos(team,q),air=!!ST[q.what].air;
  return !units.some(u=>!u.dead&&!!ST[u.type].air===air&&Math.hypot(u.pos.x-e.x,u.pos.z-e.z)<(air?5:6.5));
}
/* une sortie par point de sortie à la fois, quand la place est libre */
function updateSpawnQ(){
  for(const team of TE){const Q=spawnQ[team],used=new Set();
    for(let i=0;i<Q.length;i++){const q=Q[i];
      if(q.o&&q.o.owner!==team){if(q.what==='gun'){points[team]+=q.cost;Q.splice(i,1);i--;continue;} // hélico de cet avant-poste : remboursé
        q.o=null;q.key=ST[q.what].air?'h'+team:'g'+team;} // avant-poste perdu : sortie par la base
      if(used.has(q.key))continue;used.add(q.key);
      if(!exitClear(team,q))continue;
      Q.splice(i,1);i--;spawnReady[q.key]=clock+(ST[q.what].air?2.2:2.8);
      deployUnit(team,q.what,q.laneIdx,q.o?{where:'out',o:q.o}:null);}}
  queued=spawnQ.map(q=>q.length);
}
function deployUnit(team,what,laneIdx,at){
  const s=sgn(team),out=!!(at&&at.where==='out');let x,z,laneX=MAP.lanes[laneIdx]!==undefined?MAP.lanes[laneIdx]:0;
  const P=bayPos(team),air=!!ST[what].air;
  const cs=out?specOf(at.o):null;
  if(out){const h=hatchOf(at.o,air);x=h.x;z=h.z;laneX=cs.lx;}else if(air){x=P.hx;z=P.hz;}else{x=P.gx;z=P.gz;}
  const u=makeUnit(nextUnitId++,what,team,x,z);u.hp=u.maxHp=ST[what].hp*(1+0.2*up[team].shop);u.home=homeOf(at);
  if(ffa())u.foe=foeFor(team,laneIdx);
  if(!air){u.wp=ffa()?pathToFoe(u.foe,out?cs.mouth.x:ofx(team),out?cs.mouth.z:MAP.front*s):pathFor(team,laneX,out);
    if(out){u.wp=[cs.gex,{x:cs.X(4),z:cs.Z},cs.mouth].concat(u.wp);u.head=Math.atan2(cs.gex.x-x,cs.gex.z-z);}
    if(!out){u.head=Math.atan2(P.dx,0);u.wp=[{x:ofx(team)-2*s,z:P.gz},{x:ofx(team),z:(MAP.base.zn-5)*s}].concat(u.wp);}}
  units.push(u);spawnFx(u);announce('buy',team,what);announce('ebuy',team,what);
}
/* ---------- unités bloquées ----------
   bloquée = veut avancer mais ne se rapproche plus de son prochain point de passage (unités au sol)
   ou ne bouge plus (unités volantes).  6 s : nouvel itinéraire par le graphe de routes ;
   12 s : petit décalage vers une place libre ; 20 s : replacée sur le nœud de route libre le plus proche. */
const stuckLog=[];
function freeSpot(u,x,z,any){const p={x,z};if(city.collide(p,u.r,{air:!!ST[u.type].air})||Math.hypot(p.x-x,p.z-z)>0.01)return false;
  if(!ST[u.type].air&&Math.abs(city.groundAt(x,z)-(u.gy||0))>0.9&&!any)return false;
  return !units.some(o=>o!==u&&!o.dead&&!!ST[o.type].air===!!ST[u.type].air&&Math.hypot(o.pos.x-x,o.pos.z-z)<o.r+u.r+0.5);}
function route(px,pz,gx,gz){
  const {NODES,NEXT,DIST}=graph(),T=nearestNodes(gx,gz,1)[0][0];let S=-1,best=Infinity;
  for(const[i,d]of nearestNodes(px,pz,6)){if(city.liftAt(NODES[i].x,NODES[i].z)||!walkable(px,pz,NODES[i].x,NODES[i].z,0.2))continue;const c=d+DIST[i][T];if(c<best){best=c;S=i;}}
  if(S<0)return null;const out=[];let n=S,g=0;
  while(n>=0&&n!==T&&g++<80){out.push({x:NODES[n].x,z:NODES[n].z});n=NEXT[n][T];}
  out.push({x:NODES[T].x,z:NODES[T].z});return out;
}
function checkStuck(u,dt){
  if(u.exitT>0||u.rise>0)return;
  const air=!!ST[u.type].air,w=air?u.goal:u.wp[u.k];
  if(u.imp===undefined||!u.want||!w){u.imp=clock;u.sst=0;u.tk=w;u.bestD=w?Math.hypot(w.x-u.pos.x,w.z-u.pos.z):0;return;}
  if(air){u.chkT=(u.chkT||0)+dt;if(u.chkT>=2){u.chkT=0;if(u.cx===undefined||Math.hypot(u.pos.x-u.cx,u.pos.z-u.cz)>1.5){u.imp=clock;u.sst=0;}u.cx=u.pos.x;u.cz=u.pos.z;}}
  else{const d=Math.hypot(w.x-u.pos.x,w.z-u.pos.z);
    if(u.tk!==w){u.tk=w;u.bestD=d;u.imp=clock;u.sst=0;}else if(d<u.bestD-1.5){u.bestD=d;u.imp=clock;u.sst=0;}
    // surveillance longue : aucun rapprochement de la destination finale depuis 30 s -> point de passage abandonné
    const L=u.wp[u.wp.length-1],fd=Math.hypot(L.x-u.pos.x,L.z-u.pos.z);
    if(u.fL!==L||u.fimp===undefined){u.fL=L;u.fbest=fd;u.fimp=clock;}else if(fd<u.fbest-3){u.fbest=fd;u.fimp=clock;}
    if(clock-u.fimp>30&&u.k<u.wp.length-1){const r=route(u.pos.x,u.pos.z,L.x,L.z);if(r){u.wp=r.concat([L]);u.k=0;}else u.k++;u.fimp=clock;u.fbest=fd;u.imp=clock;u.sst=0;
      stuckLog.push({id:u.id,type:u.type,team:u.team,x:r1(u.pos.x),z:r1(u.pos.z),act:'point de passage abandonné',t:r1(clock)});return;}}
  const t=clock-u.imp,log=act=>{stuckLog.push({id:u.id,type:u.type,team:u.team,x:r1(u.pos.x),z:r1(u.pos.z),act,t:r1(clock)});if(stuckLog.length>40)stuckLog.shift();};
  const reroute=(x,z)=>{if(air||u.k>=u.wp.length)return false;const r=route(x,z,u.wp[u.k].x,u.wp[u.k].z);if(!r)return false;
    u.wp=r.concat(u.wp.slice(u.k));u.k=0;u.stuckT=0;u.tk=u.wp[0];u.bestD=Math.hypot(u.wp[0].x-u.pos.x,u.wp[0].z-u.pos.z);return true;};
  if(t>6&&u.sst<1){u.sst=1;log(reroute(u.pos.x,u.pos.z)?'itinéraire':'itinéraire introuvable');}
  else if(t>12&&u.sst<2){u.sst=2;let done=false;
    for(let k=0;k<16&&!done;k++){const a=Math.atan2(w.x-u.pos.x,w.z-u.pos.z)+(k%2?1:-1)*Math.ceil(k/2)*Math.PI/8,d=u.r+3;
      const x=u.pos.x+Math.sin(a)*d,z=u.pos.z+Math.cos(a)*d;if(freeSpot(u,x,z,false)){u.pos.x=x;u.pos.z=z;done=true;}}
    log(done?'décalage':'décalage impossible');}
  else if(t>20){const {NODES}=graph();let done=false;
    for(const[i]of nearestNodes(u.pos.x,u.pos.z,12)){const n=NODES[i];if(!freeSpot(u,n.x,n.z,true))continue;
      fx.explode(u.pos.x,(u.gy||0)+1,u.pos.z,0.4);u.pos.x=n.x;u.pos.z=n.z;u.gy=city.groundAt(n.x,n.z);reroute(n.x,n.z);done=true;break;}
    u.imp=clock;u.sst=0;log(done?'replacée':'replacement impossible');}
}
function updateUnitsHost(dt){
  for(const u of units){
    if(u.dead)continue;u.t+=dt;const s=ST[u.type];
    if(u.flash>0){u.flash-=dt;if(u.flash<=0)G.setFlash(u.mesh,false);}
    if(u.rise>0){u.rise-=dt;continue;}
    const foes=hostileTo(u.team);let tgt=nearestIn(foes,u.pos.x,u.pos.z,s.range);
    if(u.exitT>0){u.exitT-=dt;const w=u.wp[u.k];if(w){const want=Math.atan2(w.x-u.pos.x,w.z-u.pos.z);u.head=angLerp(u.head,want,dt*4);
      u.pos.x+=Math.sin(u.head)*s.sp*dt;u.pos.z+=Math.cos(u.head)*s.sp*dt;if(Math.hypot(w.x-u.pos.x,w.z-u.pos.z)<3)u.k++;}continue;}
    if(!s.air){
      let moving=true;u.want=false;
      if(VAR==='surv'&&u.team===2&&(u.rt=(u.rt||0)-dt)<=0){u.rt=R(2,3);const q=nearestIn(humans().filter(p=>p.alive),u.pos.x,u.pos.z,1e4);if(q){u.wp=(route(u.pos.x,u.pos.z,q.pos.x,q.pos.z)||[]).concat([{x:q.pos.x,z:q.pos.z}]);u.k=0;}}
      if(tgt&&(tgt.kind!=='p'||VAR==='surv')&&Math.hypot(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z)<s.range*(tgt.kind==='p'?0.55:0.75))moving=false;
      if(moving&&u.k<u.wp.length){u.want=true;
        const w=u.wp[u.k];let want=Math.atan2(w.x-u.pos.x,w.z-u.pos.z);
        if(Math.hypot(w.x-u.pos.x,w.z-u.pos.z)<4)u.k++;
        if(u.stuckT>0){u.stuckT-=dt;want=u.alt;}
        u.head=angLerp(u.head,want,dt*2);
        const ox=u.pos.x,oz=u.pos.z;u.pos.x+=Math.sin(u.head)*s.sp*dt;u.pos.z+=Math.cos(u.head)*s.sp*dt;
        city.collide(u.pos,u.r);
        city.settle(u.pos,ox,oz,u.r);
        for(const o of solidsFor(u.team)){if(o===u||o.dead)continue;const dx=u.pos.x-o.pos.x,dz=u.pos.z-o.pos.z,d=Math.hypot(dx,dz),m=o.r+u.r;if(d<m&&d>0.01){const k=o.kind==='u'?0.5:1;u.pos.x+=dx/d*(m-d)*k;u.pos.z+=dz/d*(m-d)*k;}}
        if(Math.hypot(u.pos.x-ox,u.pos.z-oz)<s.sp*dt*0.3&&!(u.stuckT>0)){u.stuckT=R(0.6,1.2);u.alt=u.head+(Math.random()<0.5?1:-1)*Math.PI/2;}
      }
      u.aux=tgt?angDiff(u.head,Math.atan2(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z)):angLerp(u.aux,0,dt*2);
      const eb=VAR==='surv'?undefined:others(u.team).find(o=>inBase(o,u.pos.x,u.pos.z)); // base adverse atteinte
      if(eb!==undefined){
        if(!gdd()){finish(u.team);return;}
        // règle du descriptif : le tank se jette sur le réacteur du QG
        const h=hqs[eb];u.dead=true;scene.remove(u.mesh);boom(u.pos.x,2,u.pos.z,3.6);stat(u.team,'hqh');announce('hqhit',eb);
        hurt(h,u.type==='dread'?480:200,u.team);if(state!=='play')return;continue;
      }
    }else{
      let gx,gz;
      if(u.type==='gun'){ // hélico de garde : patrouille devant sa base ou au-dessus de son avant-poste, abat en priorité les tanks qui s'en approchent
        const ho=u.home>=0?outposts[u.home]:null,gcx=ho?ho.pos.x:ofx(u.team),gcz=ho?ho.pos.z:(MAP.base.zn-4)*sgn(u.team),ph=u.id%2?Math.PI:0;
        const threats=foes.filter(e=>Math.hypot(e.pos.x-gcx,e.pos.z-gcz)<(ho?38:55)),ground=threats.filter(e=>e.kind==='u'&&!ST[e.type].air);
        const pick=nearestIn(ground.length?ground:threats,u.pos.x,u.pos.z,999);
        if(pick){const a=u.t*0.9;gx=pick.pos.x+Math.cos(a)*9;gz=pick.pos.z+Math.sin(a)*9;if(Math.hypot(pick.pos.x-u.pos.x,pick.pos.z-u.pos.z)<s.range)tgt=pick;}
        else{const a=clock*0.35+ph;gx=gcx+Math.cos(a)*16;gz=gcz+Math.sin(a)*9;if(tgt&&Math.hypot(tgt.pos.x-gcx,tgt.pos.z-gcz)>60)tgt=null;}}
      else{const a=u.t*0.15,fz=MAP.fortZ*sgn(u.team),fx0=ofx(u.team);gx=fx0+Math.cos(a)*14;gz=fz+Math.sin(a)*10;
        if(tgt&&Math.hypot(tgt.pos.x-fx0,tgt.pos.z-fz)<45){gx=(gx+tgt.pos.x)/2;gz=(gz+tgt.pos.z)/2;}}
      const mx=gx-u.pos.x,mz=gz-u.pos.z,ml=Math.hypot(mx,mz);u.want=ml>4;u.goal={x:gx,z:gz};
      if(ml>0.5){const sp=Math.min(s.sp,ml*1.5);u.pos.x+=mx/ml*sp*dt;u.pos.z+=mz/ml*sp*dt;}
      city.collide(u.pos,u.r,{air:true});
      const fa=tgt?Math.atan2(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z):(ml>1?Math.atan2(mx,mz):u.head);
      u.head=angLerp(u.head,fa,dt*3);
    }
    checkStuck(u,dt);
    u.cd-=dt;
    if(tgt&&u.cd<=0){
      const a=u.head+(s.air?0:u.aux),dx=tgt.pos.x-u.pos.x,dz=tgt.pos.z-u.pos.z;
      if(Math.abs(angDiff(a,Math.atan2(dx,dz)))<0.35){
        u.cd=s.cd*R(0.9,1.1);
        const gy=u.gy||0;
        if(u.type==='tank')shoot(u.pos.x+Math.sin(a)*1.6,u.pos.z+Math.cos(a)*1.6,2.1+gy,dx,dz,34,s.dmg,'shell',u.team);
        else if(u.type==='dread'){const side=u.hm?-0.2:(u.alt2=!u.alt2)?0.6:-0.6,fw=u.hm?3.6:2.6;shoot(u.pos.x+Math.cos(a)*side+Math.sin(a)*fw,u.pos.z-Math.sin(a)*side+Math.cos(a)*fw,3.3+gy,dx,dz,36,s.dmg,'shell',u.team);}
        else if(u.type==='gun')shoot(u.pos.x,u.pos.z,s.air-0.5+gy,dx,dz,48,s.dmg,'e',u.team);
        else{for(let k=-2;k<=2;k++){const b=Math.atan2(dx,dz)+k*0.12;shoot(u.pos.x,u.pos.z,s.air-1+gy,Math.sin(b),Math.cos(b),30,s.dmg,'e',u.team);}}
      }else u.cd=0.1;
    }
  }
  for(let i=units.length-1;i>=0;i--)if(units[i].dead)units.splice(i,1);
}
/* tourelle liée : un intrus dans l'enceinte de son avant-poste est toujours à portée, même au fond ;
   s'il est caché derrière le garage, la tourelle lui envoie un obus en cloche */
function inCompound(t,e){const r=t.link!==undefined&&MAP.outposts[t.link].rect;return !!r&&e.pos.x>r[0]-1&&e.pos.x<r[1]+1&&e.pos.z>r[2]-1&&e.pos.z<r[3]+1;}
function turretSees(t,e){const dx=e.pos.x-t.pos.x,dz=e.pos.z-t.pos.z,d=Math.hypot(dx,dz);for(let s=2;s<d-0.8;s+=0.8)if(city.inBuilding(t.pos.x+dx*s/d,t.pos.z+dz*s/d,2.2+t.gy))return false;return true;}
function updateTurretsHost(dt){
  for(const t of turrets){
    if(t.flash>0){t.flash-=dt;if(t.flash<=0)G.setFlash(t.mesh,false);}
    if(!t.alive){t.respawnT-=dt;if(t.respawnT<=0&&(t.link===undefined||t.owner>=0)){t.alive=true;t.hp=t.maxHp;}continue;}
    if(!tActive(t))continue;
    const range=t.owner<0?24:(t.base?36:32);
    const foes=t.owner<0?pilots.filter(p=>p.alive).concat(units.filter(u=>!u.dead)):hostileTo(t.owner).filter(e=>e.kind==='p'||e.kind==='u');
    const intr=t.owner<0?[]:foes.filter(e=>inCompound(t,e)),tg=nearestIn(intr.length?intr:foes,t.pos.x,t.pos.z,intr.length?60:range);
    if(!tg)continue;
    t.head=angLerp(t.head,Math.atan2(tg.pos.x-t.pos.x,tg.pos.z-t.pos.z),dt*3.5);
    t.cd-=dt;
    if(t.cd<=0&&intr.length&&!(tg.kind==='u'&&ST[tg.type].air)&&!turretSees(t,tg)){
      const dur=0.9;t.burst=0;t.cd=R(1.6,2.2);t.kick=1;
      spawnBullet({x:t.pos.x,y:3.4+t.gy,z:t.pos.z,vx:(tg.pos.x-t.pos.x)/dur,vz:(tg.pos.z-t.pos.z)/dur,kind:'mo',team:t.owner,dmg:t.boost?20:16,splash:3.5,life:dur,send:true});
      continue;}
    if(t.cd<=0){if(!(t.burst>0))t.burst=3;t.burst--;t.cd=t.burst>0?0.16:R(2,2.8);
      t.kick=1;shoot(t.pos.x,t.pos.z,2.2+t.gy,Math.sin(t.head),Math.cos(t.head),36,t.base?8:t.boost?8:6,'e',t.owner);}
  }
  for(const o of outposts)if(o.flash>0){o.flash-=dt;if(o.flash<=0)G.setFlash(o.mesh,false);}
  for(const h of hqs)if(h.flash>0){h.flash-=dt;if(h.flash<=0)G.setFlash(h.mesh,false);}
}
/* capture par présence (règles du descriptif) */
function updateCaptureHost(dt){
  for(const o of outposts){
    const inZone=t=>{const p=pilots[t];return p.alive&&Math.hypot(p.pos.x-o.pos.x,p.pos.z-o.pos.z)<o.zr;};
    const enemyNear=t=>{if(pilots.some(q=>q.team!==t&&q.alive&&Math.hypot(q.pos.x-o.pos.x,q.pos.z-o.pos.z)<o.zr))return true;
      return units.some(u=>!u.dead&&u.team!==t&&Math.hypot(u.pos.x-o.pos.x,u.pos.z-o.pos.z)<o.zr);};
    let capper=-1;
    for(const t of TE)if(inZone(t)&&o.owner!==t&&!enemyNear(t))capper=t;
    if(capper>=0){
      if(o.capT!==capper){o.capT=capper;o.capP=0;}
      o.capP+=dt/(o.owner<0?4:7*(o.spec==='bastion'?2:1));
      if(o.owner>=0&&o.owner!==capper)outHurtT[o.i]=clock;
      if(o.capP>=1){o.capP=0;o.capT=-1;setOutpost(o,capper,0);stat(capper,'cap');announce('out',capper);points[capper]+=10;}
    }else{o.capP=Math.max(0,o.capP-dt*0.4);if(o.capP<=0)o.capT=-1;}
  }
}
function updateMinesHost(dt){
  for(let i=mines.length-1;i>=0;i--){const m=mines[i];m.arm-=dt;m.life-=dt;
    let trig=m.life<=0;
    if(m.arm<=0&&!trig){
      if(VAR!=='surv'&&pilots.some(q=>q.team!==m.team&&q.alive&&Math.hypot(q.pos.x-m.pos.x,q.pos.z-m.pos.z)<3.2))trig=true;
      else trig=units.some(u=>!u.dead&&u.team!==m.team&&!ST[u.type].air&&Math.hypot(u.pos.x-m.pos.x,u.pos.z-m.pos.z)<u.r+2);}
    if(trig){boom(m.pos.x,1,m.pos.z,2.6);if(m.life>0)splash(m.pos.x,m.pos.z,7,95,m.team,true);scene.remove(m.mesh);mines.splice(i,1);}
  }
}
/* 3 et 4 joueurs : QG détruit (ou joueur parti) -> éliminé, il regarde la suite ; le dernier debout gagne */
function eliminate(t,by){
  if(out[t]||state!=='play')return;out[t]=true;rank.unshift(t);const h=hqs[t],p=pilots[t];h.hp=0;
  if(by>=0&&by<TE.length&&by!==t)points[by]+=100;
  if(p.alive){boom(p.pos.x,2,p.pos.z,3.2);p.alive=false;p.hp=0;}respawnT[t]=1e9;p.fire=false;p.net=null;spawnQ[t]=[];
  for(const u of units)if(!u.dead&&u.team===t){u.dead=true;boom(u.pos.x,u.y+1,u.pos.z,2);scene.remove(u.mesh);}
  for(const m of mines)if(m.team===t)m.life=0; // retirées au prochain pas (updateMinesHost peut être en train de les parcourir)
  for(const q of turrets)if(q.base&&q.owner===t){q.alive=false;q.hp=0;q.respawnT=1e9;}
  for(const o of outposts)if(o.owner===t){o.capT=-1;o.capP=0;setOutpost(o,-1,0);}
  announce('elim',t);G.shake=1.2;
  const left=TE.filter(q=>!out[q]);
  if(left.length<2){if(left.length)rank.unshift(left[0]);finish(left.length?left[0]:t,{pos:h.pos,team:t});return;}
  for(const u of units)if(!u.dead&&u.foe===t)retarget(u);
}
function finish(team,at){
  if(state!=='play')return;winner=team;state='end';
  if(role==='host')G.Net.send({t:'end',w:team,rk:rank,st:gs,h:at?at.team:-1,fx:at?[r1(at.pos.x),r1(at.pos.z)]:0});
  if(at)endSlow(at);else showEnd();
}
/* ralenti sur l'explosion du QG, puis l'écran de fin */
function endSlow(at){
  endFocus={x:at.pos.x,z:at.pos.z};slowT=2.6;G.shake=1.6;G.sfx.alarm();
  const tok=++endTok;setTimeout(()=>{if(tok===endTok&&state==='end')showEnd();},2600);
}
function onKill(by,e,how){
  if(by<0||by>=TE.length||state!=='play')return;
  const k=kc[by];k.n=clock-k.t<3?k.n+1:1;k.t=clock;
  stat(by,e.kind==='p'?'pk':'u');if(how==='p')stat(by,pilots[by].pri);if(how==='ram')stat(by,'ram');if(k.n===2)stat(by,'multi');
  {const c=pilots[by].cos;if(c&&c.k)vfx('k',r1(e.pos.x),r1(e.pos.z),c.k,by);}
  if(how==='ram')announce('ram',by);
  if(k.n>=2)announce('multi',by,k.n);
  streak[by]++;if(streak[by]%5===0)announce('streak',by,streak[by]);
}
function medal(txt,col){const el=$('medal');if(!el)return;el.textContent=txt;el.style.color=col||'#ffe060';el.classList.remove('pop');void el.offsetWidth;el.classList.add('pop');}

/* ---------- effets visuels partagés (hôte -> invité via l'événement 'f') ---------- */
function vfx(...a){runVfx(a);if(role==='host')events.push(['f',...a]);}
function beam(x1,y1,z1,x2,y2,z2,col,w,life){
  const L=Math.hypot(x2-x1,y2-y1,z2-z1),m=new THREE.Mesh(new THREE.BoxGeometry(w,w,L),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.9,depthWrite:false,blending:THREE.AdditiveBlending}));
  m.position.set((x1+x2)/2,(y1+y2)/2,(z1+z2)/2);m.lookAt(x2,y2,z2);scene.add(m);vfxL.push({m,t:life,life,w});return m;
}
function mark(x,z,col,t,r){
  const g=new THREE.Mesh(new THREE.RingGeometry(r*0.82,r,28),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.8,depthWrite:false,side:THREE.DoubleSide}));
  g.rotation.x=-Math.PI/2;g.position.set(x,city.groundAt(x,z)+0.2,z);scene.add(g);vfxL.push({m:g,t,life:t,mark:true});
}
function runVfx(a){
  const c=a[0];
  if(c==='L'){const[,x1,z1,x2,z2,t]=a,col=[0x6ad8ff,0xff5a4a,0x7dff5a,0xffd23a][t],y=2.6+city.groundAt(x1,z1);beam(x1,y,z1,x2,y,z2,col,2.6,0.9);beam(x1,y,z1,x2,y,z2,0xffffff,0.9,0.7);
    for(let i=0;i<10;i++){const k=i/9;fx.sparks(x1+(x2-x1)*k,y,z1+(z2-z1)*k,col);}G.sfx.zap();G.shake=Math.max(G.shake,0.9);}
  else if(c==='w'){const[,x,z,t]=a,col=[0x7fe8ff,0xff7a5a,0x9aff6a,0xffe060][t],y=city.groundAt(x,z);fx.ring(x,y,z,col,16);fx.ring(x,y,z,0xffffff,11);fx.explode(x,y+1,z,2.5);G.shake=Math.max(G.shake,1.2);}
  else if(c==='k'){const[,x,z,k,t]=a;G.Prog.killFx(fx,x,city.groundAt(x,z),z,k,TEAM[t].hex);}
  else if(c==='o'){const[,x,z]=a;mark(x,z,0xff3040,2,9);G.sfx.alarm();}
  else if(c==='O'){const[,x,z]=a,y=city.groundAt(x,z);beam(x,y,z,x,y+60,z,0xffe8a0,3,0.7);beam(x,y,z,x,y+60,z,0xffffff,1,0.5);}
}
function updateVfx(dt){
  for(let i=vfxL.length-1;i>=0;i--){const v=vfxL[i];v.t-=dt;const k=Math.max(0,v.t/v.life);
    if(v.mark){v.m.material.opacity=((clock*8|0)%2?0.9:0.35);v.m.scale.setScalar(1+(1-k)*0.15);}
    else{v.m.material.opacity=0.9*k;v.m.scale.x=v.m.scale.y=0.3+0.7*k;}
    if(v.t<=0){scene.remove(v.m);v.m.geometry.dispose();v.m.material.dispose();vfxL.splice(i,1);}}
}

/* ---------- super attaque : robot = frappe laser, hovercar = onde de choc ---------- */
function doSuper(p){
  const t=p.team;if(sup[t]<100||!p.alive)return;sup[t]=0;
  if(p.mode==='car'){
    vfx('w',r1(p.pos.x),r1(p.pos.z),t);
    for(const e of hostileTo(t)){const d=Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)-radOf(e);if(d<16)hurt(e,120*(1-Math.max(0,d)/32),t,'sup');}
    stat(t,'sup');announce('super',t,'w');
  }else{
    const a=p.aimA,x1=p.pos.x+Math.sin(a)*2,z1=p.pos.z+Math.cos(a)*2;let L=46;
    for(let s=2;s<46;s+=1.5){if(city.inBuilding(p.pos.x+Math.sin(a)*s,p.pos.z+Math.cos(a)*s,2.6+(p.gy||0))){L=s;break;}}
    const x2=p.pos.x+Math.sin(a)*L,z2=p.pos.z+Math.cos(a)*L;
    vfx('L',r1(x1),r1(z1),r1(x2),r1(z2),t);
    for(const e of hostileTo(t)){const ex=e.pos.x-x1,ez=e.pos.z-z1,k=Math.max(0,Math.min(L,ex*Math.sin(a)+ez*Math.cos(a)));
      if(Math.hypot(e.pos.x-(x1+Math.sin(a)*k),e.pos.z-(z1+Math.cos(a)*k))<2.8+radOf(e))hurt(e,160,t,'sup');}
    stat(t,'sup');announce('super',t,'L');
  }
}

/* ---------- carte vivante ---------- */
function buildLive(c){
  const L=MAP.lanes,zs=MAP.zs,near=v=>zs.reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a);
  const ok=(x,z)=>{const g=city.groundAt(x,z);if(city.inBuilding(x,z,g+1))return false;for(const[dx,dz]of[[2,0],[-2,0],[0,2],[0,-2]])if(Math.abs(city.groundAt(x+dx,z+dz)-g)>0.3||city.inBuilding(x+dx,z+dz,g+1))return false;
    if(city.lifts.some(l=>x>l.x0-6&&x<l.x1+6&&z>l.z0-6&&z<l.z1+6))return false;if(MAP.outposts.some(o=>Math.hypot(o.x-x,o.z-z)<12))return false;return !inAnyBase(x,z,6);};
  const used=[],free=(x,z,r)=>!used.some(u=>Math.hypot(u.x-x,u.z-z)<r);
  const portals=[],pads=[],barrels=[];
  // téléporteurs : 2 paires symétriques entre les voies extérieures (raccourci vers le flanc adverse)
  // toujours hors de la chaussée, sur un trottoir ou une place dégagée, loin des bases et des avant-postes
  const zA=near(MAP.ZB*0.38),x0=L[0],x1=L[L.length-1],onRoad=(x,z,m)=>L.some(l=>Math.abs(l-x)<m)||zs.some(l=>Math.abs(l-z)<m);
  const spot=(x,z)=>{ // place libre et plate de 4 m de rayon, reliée à la route la plus proche
    if(Math.abs(x)>MAP.XB-6||Math.abs(z)>MAP.ZB-6||onRoad(x,z,10.5)||!ok(x,z)||inAnyBase(x,z,14))return false;
    if(MAP.outposts.some(o=>o.rect&&x>o.rect[0]-5&&x<o.rect[1]+5&&z>o.rect[2]-5&&z<o.rect[3]+5||Math.hypot(o.x-x,o.z-z)<20))return false;
    if((MAP.powerups||[]).some(q=>Math.hypot(q.x-x,q.z-z)<7))return false;
    const g=city.groundAt(x,z),clear=(a,b,r)=>{const p={x:a,z:b};return !city.collide(p,r,{y:g})&&Math.hypot(p.x-a,p.z-b)<0.01;};
    if(g>0.5||!clear(x,z,3.8))return false;
    for(let k=0;k<8;k++)if(Math.abs(city.groundAt(x+Math.sin(k*0.785)*4,z+Math.cos(k*0.785)*4)-g)>0.2)return false;
    const lx=L.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a),lz=near(z),way=(tx,tz)=>{const d=Math.hypot(tx-x,tz-z);if(d>22)return false;for(let s=2;s<d;s+=2)if(!clear(x+(tx-x)*s/d,z+(tz-z)*s/d,1.7)||Math.abs(city.groundAt(x+(tx-x)*s/d,z+(tz-z)*s/d)-g)>0.9)return false;return true;};
    return way(lx,z)||way(x,lz);};
  /* meilleure place près de (px,pz), valable aussi pour ses copies symétriques ; in = limites permises */
  const best=(px,pz,syms,inside)=>{let b=null,bd=1e9;for(let x=-MAP.XB+6;x<=MAP.XB-6;x+=1.5)for(let z=-MAP.ZB+6;z<=MAP.ZB-6;z+=1.5){const d=Math.hypot(x-px,z-pz);if(d>=bd||!inside(x,z))continue;
    if(syms.every(([sx,sz])=>spot(x*sx,z*sz))){b=[x,z];bd=d;}}return b;};
  const addPortal=(p,to,col)=>{portals.push({x:p[0],z:p[1],to,col});used.push({x:p[0],z:p[1]});};
  if(ffa()){ // un par territoire, de la couleur du territoire d'arrivée : à 4, les coins opposés sont reliés ; à 3, une boucle
    const zone=t=>(x,z)=>MAP.zones.some(q=>q.t===t&&x>q.x0+8&&x<q.x1-8&&z>q.z0+8&&z<q.z1-8);
    const pts=TE.length===4?(p=>p&&[p,[-p[0],-p[1]],[-p[0],p[1]],[p[0],-p[1]]])(best(-MAP.XB*0.5,MAP.ZB*0.45,[[1,1],[-1,1],[1,-1],[-1,-1]],zone(0)))
      :((a,n)=>a&&n&&[a,n,[-a[0],a[1]]])(best(-MAP.XB*0.45,MAP.ZB*0.3,[[1,1],[-1,1]],zone(0)),best(0,-MAP.ZB*0.45,[[1,1]],zone(1)));
    const to=TE.length===4?[1,0,3,2]:[1,2,0];if(pts)pts.forEach((p,t)=>addPortal(p,to[t],TEAM[to[t]].hex));
  }else for(const[px,col]of[[x0,0xb070ff],[x1,0x3fe0c0]]){ // 2 joueurs : deux paires (violette, turquoise), de son côté vers le flanc adverse opposé
    const p=best(px,zA,[[1,1],[-1,-1]],(x,z)=>x*px>0&&z>MAP.ZB*0.12);if(!p)continue;const n=portals.length;addPortal(p,n+1,col);addPortal([-p[0],-p[1]],n,col);}
  // accélérateurs : voie centrale et rue transversale
  const z1=near(MAP.ZB*0.3),zc=near(0),xm=L[(L.length/2)|0];
  for(const[x,z]of[[xm,z1],[xm,-z1],[x0/2,zc],[x1/2,-zc]])if(ok(x,z)&&free(x,z,10)){pads.push({x,z});used.push({x,z});}
  // barils : bords de voies, 3 par moitié, symétrie centrale
  const cand=[];for(const x of L)for(let i=0;i+1<zs.length;i++){const zm=(zs[i]+zs[i+1])/2;if(zm<=4||zm>MAP.ZB*0.6)continue;for(const dx of[-3.2,3.2])cand.push([x+dx,zm+((i*7)%5)-2]);}
  cand.sort((a,b)=>((a[0]*13+a[1]*7)%17)-((b[0]*13+b[1]*7)%17));
  for(const[x,z]of cand){if(barrels.length>=6)break;if(ok(x,z)&&ok(-x,-z)&&free(x,z,9)&&free(-x,-z,9)){barrels.push({x,z},{x:-x,z:-z});used.push({x,z},{x:-x,z:-z});}}
  const S=c.scene;
  for(const o of portals){const g=new THREE.Group(),gy=city.groundAt(o.x,o.z);g.position.set(o.x,gy,o.z);S.add(g);
    const m=new THREE.MeshBasicMaterial({color:o.col,transparent:true,opacity:0.95,depthWrite:false,side:THREE.DoubleSide});
    const ring=new THREE.Mesh(new THREE.TorusGeometry(2.3,0.32,8,24),m);ring.position.y=2.6;g.add(ring);
    const disc=new THREE.Mesh(new THREE.CircleGeometry(2.1,24),new THREE.MeshBasicMaterial({color:new THREE.Color(o.col).multiplyScalar(0.6),transparent:true,opacity:0.45,depthWrite:false,side:THREE.DoubleSide}));disc.position.y=2.6;g.add(disc);
    const pad=new THREE.Mesh(new THREE.RingGeometry(2.4,3.2,24),m);pad.rotation.x=-Math.PI/2;pad.position.y=0.08;g.add(pad);
    o.mesh=g;o.ring=ring;o.disc=disc;o.gy=gy;}
  for(const o of pads){const g=new THREE.Group(),gy=city.groundAt(o.x,o.z);g.position.set(o.x,gy+0.07,o.z);S.add(g);
    const base=new THREE.Mesh(new THREE.CircleGeometry(3,20),dcl(basic(0x1c2a48)));base.rotation.x=-Math.PI/2;g.add(base);
    const m=new THREE.MeshBasicMaterial({color:0x4ff0ff,transparent:true,opacity:0.9,depthWrite:false});
    const ring=new THREE.Mesh(new THREE.RingGeometry(2.5,3,20),m);ring.rotation.x=-Math.PI/2;ring.position.y=0.02;g.add(ring);
    const chev=new THREE.Group();chev.position.y=0.04;g.add(chev);
    for(let i=-1;i<=1;i++){const sh=new THREE.Shape();sh.moveTo(-1.2,0);sh.lineTo(0,1);sh.lineTo(1.2,0);sh.lineTo(1.2,-0.5);sh.lineTo(0,0.5);sh.lineTo(-1.2,-0.5);
      const cm=new THREE.Mesh(new THREE.ShapeGeometry(sh),m);cm.rotation.x=-Math.PI/2;cm.position.z=-i*1.2;chev.add(cm);}
    G.applyOrder(g);if(gy>0.3)G.raise(g); // couche « sol » : sous les véhicules
    o.mesh=g;o.chev=chev;o.gy=gy;}
  for(const o of barrels){const g=new THREE.Group(),gy=city.groundAt(o.x,o.z);g.position.set(o.x,gy,o.z);S.add(g);
    part(new THREE.CylinderGeometry(0.95,0.95,2.1,12),G.lam(0xd8322a),0,1.05,0,g);part(new THREE.CylinderGeometry(0.98,0.98,0.22,12),M.yellow,0,0.55,0,g);part(new THREE.CylinderGeometry(0.98,0.98,0.22,12),M.yellow,0,1.55,0,g);
    part(new THREE.CylinderGeometry(0.4,0.4,0.15,8),M.dark,0.3,2.15,0.2,g);
    Object.assign(o,{kind:'k',mesh:g,gy,pos:new THREE.Vector3(o.x,0,o.z),r:1.2,hp:30,maxHp:30,alive:true,dead:false,respawnT:0,flash:0});}
  return {portals,pads,barrels};
}
function hurtBarrel(e,d,by,how){
  if(!e.alive)return;e.hp-=d;
  if(e.hp<=0){e.alive=false;e.dead=true;e.respawnT=40;e.mesh.visible=false;boom(e.pos.x,1.5+e.gy,e.pos.z,3.4);
    for(const q of pilots)if(q.alive&&Math.hypot(q.pos.x-e.pos.x,q.pos.z-e.pos.z)<9&&q.team!==by&&!(VAR==='surv'&&by<2))hurt(q,70*(1-Math.hypot(q.pos.x-e.pos.x,q.pos.z-e.pos.z)/18),by,how);
    for(const u of units)if(!u.dead&&u.team!==by&&!ST[u.type].air&&Math.hypot(u.pos.x-e.pos.x,u.pos.z-e.pos.z)<9+u.r)hurt(u,70,by,how);
    for(const b of live.barrels)if(b!==e&&b.alive&&Math.hypot(b.pos.x-e.pos.x,b.pos.z-e.pos.z)<9)setTimeout(()=>{if(state==='play')hurtBarrel(b,99,by,how);},180); // réaction en chaîne
  }
}
function updateLiveHost(dt){for(const b of live.barrels)if(!b.alive&&(b.respawnT-=dt)<=0&&!pilots.some(p=>Math.hypot(p.pos.x-b.pos.x,p.pos.z-b.pos.z)<4)){b.alive=true;b.dead=false;b.hp=b.maxHp;b.mesh.visible=true;}}
/* téléporteurs et accélérateurs : appliqués par celui qui pilote (hôte, invité ou écran partagé) */
function updateLivePilots(dt){
  for(const p of pilots){
    p.tpCd=(p.tpCd||0)-dt;p.padCd=(p.padCd||0)-dt;
    if(!p.alive)continue;const local=isLocal(p)&&!(role==='solo'&&p===pilots[1]);
    for(const o of live.pads)if(Math.hypot(p.pos.x-o.x,p.pos.z-o.z)<3&&p.padCd<=0){p.padCd=1.2;p.hopT=0.7;
      if(local&&p.mode==='car'){p.boostCd=0;p.boost();}else if(local)p.vel.multiplyScalar(1);fx.ring(o.x,o.gy+0.3,o.z,0x4ff0ff,5);}
    if(local&&p.tpCd<=0&&VAR!=='race')for(const o of live.portals)if(Math.hypot(p.pos.x-o.x,p.pos.z-o.z)<2.2){const d=live.portals[o.to];
      fx.ring(o.x,o.gy+1,o.z,o.col,6);const a=p.mode==='car'?p.carA:p.legA;p.pos.x=d.x+Math.sin(a)*3.5;p.pos.z=d.z+Math.cos(a)*3.5;p.gy=city.groundAt(p.pos.x,p.pos.z);
      if(!city.inBuilding(p.pos.x,p.pos.z,p.gy+1)){}else{p.pos.x=d.x;p.pos.z=d.z;}
      p.tpCd=2.5;fx.ring(d.x,d.gy+1,d.z,o.col,6);G.sfx.trans();if(p===pilots[myTeam]||split())G.shake=Math.max(G.shake,0.4);break;}
  }
}
/* météo tirée au sort à chaque partie (même tirage pour les deux joueurs en réseau) */
function setWeather(w){
  const S=scene,c=caches[MAP.id];
  const hemi=S.children.find(o=>o.isHemisphereLight),sun=S.userData.sun;
  if(!c.base)c.base={hemi:hemi.intensity,hc:hemi.color.getHex(),sun:sun.intensity,sc:sun.color.getHex(),fc:S.fog.color.getHex(),fn:S.fog.near,ff:S.fog.far,bg:S.background};
  const B=c.base;weather=w;
  hemi.intensity=B.hemi;hemi.color.setHex(B.hc);sun.intensity=B.sun;sun.color.setHex(B.sc);S.fog.color.setHex(B.fc);S.fog.near=B.fn;S.fog.far=B.ff;S.background=B.bg;
  if(wx){S.remove(wx.rain);wx.rain.geometry.dispose();wx=null;}
  if(w==='night'){hemi.intensity=B.hemi*0.42;hemi.color.setHex(0x7088ff);sun.intensity=B.sun*0.3;sun.color.setHex(0x8aa0ff);S.fog.color.setHex(0x0c1430);S.fog.near=45;S.fog.far=120;S.background=new THREE.Color(0x0c1430);}
  else if(w==='storm'){hemi.intensity=B.hemi*0.7;sun.intensity=B.sun*0.45;S.fog.color.setHex(0x5a6474);S.fog.near=30;S.fog.far=105;S.background=new THREE.Color(0x5a6474);
    const N=G.weak?140:320,pos=new Float32Array(N*6);for(let i=0;i<N;i++){const x=R(-45,45),y=R(0,40),z=R(-45,45);pos.set([x,y,z,x-0.35,y+2.4,z],i*6);}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    const rain=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0xdce8ff,transparent:true,opacity:0.7,depthWrite:false}));rain.frustumCulled=false;S.add(rain);
    wx={rain,N,boltT:R(5,10),flashT:0,hemi};}
}
function updateWeather(dt){
  if(!wx)return;const a=wx.rain.geometry.attributes.position,v=a.array,cx=G.camT.x,cz=G.camT.z;
  for(let i=0;i<wx.N;i++){const o=i*6;let y=v[o+1]-dt*55;if(y<0)y+=40;v[o+1]=y;v[o+4]=y+2.4;
    if(v[o]-cx>45){v[o]-=90;v[o+3]-=90;}else if(v[o]-cx<-45){v[o]+=90;v[o+3]+=90;}
    if(v[o+2]-cz>45){v[o+2]-=90;v[o+5]-=90;}else if(v[o+2]-cz<-45){v[o+2]+=90;v[o+5]+=90;}}
  a.needsUpdate=true;
  const B=caches[MAP.id].base;
  if((wx.boltT-=dt)<=0){wx.boltT=R(7,15);wx.flashT=0.35;setTimeout(()=>{if(state==='play'&&weather==='storm')G.sfx.boom(2.5,G.listener.x+R(-40,40),G.listener.z+R(-40,40));},R(200,900));}
  if(wx.flashT>0){wx.flashT-=dt;const f=wx.flashT>0.22||(wx.flashT<0.12&&wx.flashT>0.05);wx.hemi.intensity=B.hemi*(f?2.2:0.7);}
}

/* ---------- roi de la colline ---------- */
const nearZ=v=>MAP.zs.reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a);
function hillList(){
  const c=caches[MAP.id];if(c.hills)return c.hills;
  const okN=n=>!MAP.outposts.some(o=>Math.hypot(o.x-n.x,o.z-n.z)<16)&&!city.lifts.some(l=>n.x>l.x0-8&&n.x<l.x1+8&&n.z>l.z0-8&&n.z<l.z1+8)&&!inAnyBase(n.x,n.z,8)&&Math.abs(n.z)<MAP.ZB*0.5;
  const V=graph().NODES.filter(okN);
  const c0=V.length?V.reduce((a,b)=>Math.hypot(b.x,b.z)<Math.hypot(a.x,a.z)?b:a):{x:0,z:0};
  const pos=V.filter(n=>n.z>0&&!(n.x===c0.x&&n.z===c0.z)&&V.some(m=>m.x===-n.x&&m.z===-n.z)).sort((a,b)=>Math.abs(a.x)-Math.abs(b.x)||a.z-b.z);
  const L=[{x:c0.x,z:c0.z}];for(const n of pos.slice(0,2))L.push({x:n.x,z:n.z},{x:-n.x,z:-n.z});
  return c.hills=L;
}
function hillMesh(){
  const c=caches[MAP.id];if(c.hillM)return c.hillM;
  const g=new THREE.Group(),mk=(o)=>new THREE.MeshBasicMaterial(Object.assign({color:0xffffff,transparent:true,depthWrite:false,side:THREE.DoubleSide},o));
  const ring=new THREE.Mesh(new THREE.RingGeometry(HILL_R-0.8,HILL_R,40),mk({opacity:0.9}));ring.rotation.x=-Math.PI/2;ring.position.y=0.12;g.add(ring);
  const wall=new THREE.Mesh(new THREE.CylinderGeometry(HILL_R,HILL_R,5,40,1,true),mk({opacity:0.16,blending:THREE.AdditiveBlending}));wall.position.y=2.5;g.add(wall);
  const flag=new THREE.Group();g.add(flag);part(new THREE.CylinderGeometry(0.2,0.2,9,6),M.gray,0,4.5,0,flag);
  const cloth=new THREE.Mesh(new THREE.PlaneGeometry(3,1.8),mk({opacity:0.95}));cloth.position.set(1.6,8,0);flag.add(cloth);
  g.visible=false;scene.add(g);g.userData={ring,wall,cloth};return c.hillM=g;
}
const hillPos=()=>{const L=hillList();return L[hill.i%L.length];};
function retargetUnits(){const H=hillPos();for(const u of units)if(!u.dead&&!ST[u.type].air){u.wp=(route(u.pos.x,u.pos.z,H.x,H.z)||[]).concat([{x:H.x+R(-4,4),z:H.z+R(-4,4)}]);u.k=0;}}
function updateHillHost(dt){
  hill.t-=dt;if(hill.t<=0){hill.i=(hill.i+1)%hillList().length;hill.t=HILL_T;announce('hill',-1);retargetUnits();}
  const H=hillPos(),pr=[0,0];
  for(const p of pilots)if(p.alive&&Math.hypot(p.pos.x-H.x,p.pos.z-H.z)<HILL_R)pr[p.team]+=2;
  for(const u of units)if(!u.dead&&!ST[u.type].air&&Math.hypot(u.pos.x-H.x,u.pos.z-H.z)<HILL_R)pr[u.team]++;
  const own=pr[0]&&pr[1]?-2:pr[0]?0:pr[1]?1:-1;
  if(own>=0&&own!==hill.own)announce('hillcap',own);hill.own=own;
  if(own>=0){hill.sc[own]+=dt*(1+Math.min(1,(pr[own]-2)*0.25));if(hill.sc[own]>=100){hill.sc[own]=100;finish(own,{pos:{x:H.x,z:H.z},team:1-own});}}
}
function hillVis(){
  const g=hillMesh();g.visible=VAR==='koth';if(!g.visible)return;const H=hillPos();g.position.set(H.x,city.groundAt(H.x,H.z),H.z);
  const col=hill.own===-2?(((clock*6)|0)%2?0xffe060:0xffffff):hill.own>=0?TEAM[hill.own].hex:0xffffff;
  for(const k of['ring','wall','cloth'])g.userData[k].material.color.setHex(col);g.userData.wall.material.opacity=0.12+Math.sin(clock*3)*0.05;
}

/* ---------- course : 4 tours en hovercar, points de passage numérotés ---------- */
function track(){
  const c=caches[MAP.id];if(c.track)return c.track;
  const L=MAP.lanes,zT=nearZ(MAP.ZB*0.7),xm=L[(L.length/2)|0],x0=L[0],x1=L[L.length-1];
  const T=[{x:xm,z:zT},{x:x0,z:zT},{x:x0,z:-zT},{x:xm,z:-zT},{x:x1,z:-zT},{x:x1,z:zT}];
  T.forEach((o,i)=>{const n=T[(i+1)%T.length],pv=T[(i+T.length-1)%T.length],gy=city.groundAt(o.x,o.z),g=new THREE.Group();g.position.set(o.x,gy,o.z);
    g.rotation.y=Math.atan2(n.x-pv.x,n.z-pv.z)+Math.PI/2;
    const m=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.5,depthWrite:false});
    const arch=new THREE.Mesh(new THREE.TorusGeometry(7,0.45,6,28,Math.PI),m);g.add(arch);
    for(const sx of[-7,7])part(new THREE.CylinderGeometry(0.35,0.35,1,6),M.gray,sx,0.5,0,g);
    if(i===0){const fl=new THREE.Mesh(new THREE.PlaneGeometry(14,1.6),G.canvasMat?G.canvasMat:new THREE.MeshBasicMaterial({color:0xffffff}));fl.rotation.x=-Math.PI/2;fl.position.y=0.1;
      const cv=document.createElement('canvas');cv.width=128;cv.height=16;const x=cv.getContext('2d');for(let a=0;a<16;a++)for(let b=0;b<2;b++){x.fillStyle=(a+b)%2?'#111':'#fff';x.fillRect(a*8,b*8,8,8);}
      fl.material=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(cv)});g.add(fl);}
    g.visible=false;scene.add(g);o.g=g;o.m=m;});
  const arrows=[0,1].map(()=>{const a=new THREE.Group(),cone=new THREE.Mesh(new THREE.ConeGeometry(0.9,2.4,4),M.yellow);cone.rotation.x=Math.PI/2;a.add(cone);a.visible=false;scene.add(a);return a;});
  c.arrows=arrows;return c.track=T;
}
const nextCp=t=>track()[(race.prog[t]+1)%track().length];
function raceRank(t){const N=track().length,a=race.prog[t],b=race.prog[1-t];if(a!==b)return a>b?1:2;
  const n0=nextCp(t),n1=nextCp(1-t),d0=Math.hypot(pilots[t].pos.x-n0.x,pilots[t].pos.z-n0.z),d1=Math.hypot(pilots[1-t].pos.x-n1.x,pilots[1-t].pos.z-n1.z);return d0<=d1?1:2;}
function forceCar(p){if(p.mode!=='car'){p.mode='car';p.transT=0;p.carA=p.legA;}}
function raceSpot(p,t){const T=track(),N=T.length,a=T[race.prog[t]%N],b=T[(race.prog[t]+1)%N],h=Math.atan2(b.x-a.x,b.z-a.z),side=(t?1:-1)*3.5;
  p.pos.x=a.x+Math.cos(h)*side;p.pos.z=a.z-Math.sin(h)*side;p.legA=p.carA=p.aimA=h;p.vel.set(0,0,0);forceCar(p);}
function updateRaceHost(dt){
  if(race.t>0)return;const T=track(),N=T.length;
  for(const p of pilots){if(!p.alive)continue;const t=p.team,c=nextCp(t);
    if(Math.hypot(p.pos.x-c.x,p.pos.z-c.z)<10){race.prog[t]++;
      if(race.prog[t]>=race.laps*N){finish(t,{pos:{x:T[0].x,z:T[0].z},team:1-t});return;}
      if(race.prog[t]%N===0)announce('lap',t,Math.floor(race.prog[t]/N)+1);}}
}
function raceVis(dt){
  const T=track(),on=VAR==='race';for(const o of T)o.g.visible=on;const ar=caches[MAP.id].arrows;
  if(!on){ar.forEach(a=>a.visible=false);return;}
  const n0=(race.prog[0]+1)%T.length,n1=(race.prog[1]+1)%T.length;
  T.forEach((o,i)=>{const a=i===n0&&(split()||myTeam===0),b=i===n1&&(split()||myTeam===1);o.m.color.setHex(a&&b?0xffe060:a?TEAM[0].hex:b?TEAM[1].hex:0xffffff);o.m.opacity=a||b?0.95:0.35;});
  (split()?[0,1]:[myTeam]).forEach((t,k)=>{const p=pilots[t],a=ar[k],c=nextCp(t);a.visible=p.alive;a.position.set(p.pos.x,(p.gy||0)+8.5+Math.sin(clock*5)*0.3,p.pos.z);a.rotation.y=Math.atan2(c.x-p.pos.x,c.z-p.pos.z);});
  if(!split())ar[1].visible=false;
  if(race.t>0){const s=Math.ceil(race.t);if(s<race.beep&&s>0){race.beep=s;medal(String(s),'#fff');G.sfx.deny();}}
  else if(race.beep>0){race.beep=0;medal('GO !','#7dff8a');G.sfx.capture();}
}
function botRace(dt){
  const p=pilots[1];if(!p.alive||race.t>0)return;forceCar(p);
  const c=nextCp(1),w=wpCached(p,c.x,c.z),k={facile:0.78,normal:0.92,difficile:1}[diffKey]||0.92;
  let mx=w.x-p.pos.x,mz=w.z-p.pos.z;const l=Math.hypot(mx,mz)||1;mx=mx/l*k;mz=mz/l*k;
  bot.checkT-=dt;if(bot.checkT<=0){bot.checkT=0.8;if(Math.hypot(p.pos.x-bot.lastX,p.pos.z-bot.lastZ)<1.2&&!(bot.stuckT>0)){bot.stuckT=R(0.5,1.1);bot.stuckA=Math.random()*TAU;}bot.lastX=p.pos.x;bot.lastZ=p.pos.z;}
  if(bot.stuckT>0){bot.stuckT-=dt;mx=Math.sin(bot.stuckA);mz=Math.cos(bot.stuckA);}
  const ep=pilots[0],td=Math.hypot(ep.pos.x-p.pos.x,ep.pos.z-p.pos.z);let ax=0,az=0,fire=false;
  if(ep.alive&&td<26&&clearShot(p.pos.x,p.pos.z,ep.pos.x,ep.pos.z)){ax=(ep.pos.x-p.pos.x)/td;az=(ep.pos.z-p.pos.z)/td;fire=!p.hot;}
  if(p.boostCd<=0&&!(bot.stuckT>0)&&Math.random()<dt*(diffKey==='facile'?0.12:0.45))p.boost();
  if(p.ammoH>0&&ep.alive&&td<16&&race.prog[0]<=race.prog[1]&&Math.random()<dt*diff.miss*0.8)dropMine(p);
  if(sup[1]>=100&&ep.alive&&td<14)doSuper(p);
  p.control(dt,{mx,my:mz,ax,ay:az,fire},hostWorlds[1]);
}

/* ---------- survie : les joueurs (alliés) contre des vagues du gang (équipe 2) ---------- */
const humans=()=>role==='solo'?[pilots[0]]:pilots;
function survDeath(t){if(surv.lives>0){surv.lives--;announce('life',t,surv.lives);return 6;}announce('out',t);
  setTimeout(()=>{if(state==='play'&&VAR==='surv'&&humans().every(p=>!p.alive&&respawnT[p.team]>100))finish(-3,null);},400);return 1e9;}
function survSpot(p,t){const o=humans().find(q=>q!==p&&q.alive);const x=o?o.pos.x+R(-4,4):(t?5:-5),z=o?o.pos.z+R(-4,4):MAP.front;p.pos.set(x,0,z);p.gy=city.groundAt(x,z);p.inv=2.5;}
function survNext(){
  const n=++surv.wave,q=[];for(let i=0;i<2+n;i++)q.push('tank');for(let i=0;i<Math.floor(n/3);i++)q.push('dread');q.sort(()=>Math.random()-0.5);if(n%5===0)q.unshift('boss');
  surv.q=q;surv.spT=0.5;announce('wave',-1,n);
}
function survSpawn(ty){
  const H=humans().filter(p=>p.alive),N=graph().NODES.filter(n=>!inAnyBase(n.x,n.z,4)&&H.every(p=>Math.hypot(p.pos.x-n.x,p.pos.z-n.z)>55));
  const n=N.length?N[(Math.random()*N.length)|0]:{x:0,z:-MAP.front};const boss=ty==='boss',k=1+surv.wave*0.1;
  const u=makeUnit(nextUnitId++,boss?'dread':ty,2,n.x,n.z);u.hp=u.maxHp=Math.round(ST[u.type].hp*k*(boss?4:1));u.gy=city.groundAt(n.x,n.z);
  if(boss){u.boss=true;u.sz=1.45;}u.rt=0;units.push(u);fx.ring(n.x,u.gy+0.5,n.z,0x8aff5a,boss?14:7);if(boss)announce('boss',-1);
}
function updateSurvHost(dt){
  if(surv.brk>0){surv.brk-=dt;if(surv.brk<=0)survNext();return;}
  const alive=units.filter(u=>!u.dead&&u.team===2).length;
  if(surv.q.length){surv.spT-=dt;if(surv.spT<=0&&alive<14){surv.spT=0.8;survSpawn(surv.q.shift());}return;}
  if(surv.wave>0&&!alive){surv.score+=500*surv.wave;surv.brk=7;
    if(surv.wave%3===0&&surv.lives<5)surv.lives++;
    for(const p of humans()){if(p.alive){p.hp=Math.min(p.maxHp,p.hp+30);p.ammoM=AMMO_M;p.ammoH=AMMO_H;}else if(respawnT[p.team]>100&&surv.lives>0){surv.lives--;respawnT[p.team]=1;}}
    for(const p of humans())stat(p.team,'wave');announce('wavedone',-1,surv.wave);}
}

/* ---------- largages : une caisse tombe au centre de la carte toutes les 60 à 90 s ---------- */
function dropMesh(){
  const c=caches[MAP.id];if(c.drop)return c.drop;
  const g=new THREE.Group(),crate=new THREE.Group();g.add(crate);
  part(box(2.6,2.2,2.6),G.lam(0x5a4a2e),0,1.1,0,crate);part(box(2.7,0.35,2.7),M.yellow,0,1.6,0,crate);part(box(2.7,0.35,2.7),M.yellow,0,0.6,0,crate);
  const chute=new THREE.Mesh(new THREE.SphereGeometry(3.4,12,6,0,Math.PI*2,0,Math.PI/2),G.lam(0xff7a3a));chute.position.y=7;g.add(chute);
  for(const[dx,dz]of[[-1,-1],[1,-1],[-1,1],[1,1]]){const l=part(box(0.08,5,0.08),M.white,dx*1.5,4.4,dz*1.5,g);l.rotation.z=-dx*0.3;l.rotation.x=dz*0.3;}
  const col=new THREE.Mesh(new THREE.CylinderGeometry(1.2,1.2,60,10,1,true),new THREE.MeshBasicMaterial({color:0xffe060,transparent:true,opacity:0.25,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide}));
  col.position.y=30;g.add(col);g.visible=false;scene.add(g);
  c.drop=g;g.userData={crate,chute,col};return g;
}
function setDrop(d){
  const g=dropMesh();if(!d){g.visible=false;return;}
  g.visible=true;const gy=city.groundAt(d.x,d.z);g.position.set(d.x,gy+Math.max(0,d.t)/3*32,d.z);
  g.userData.chute.visible=d.t>0;g.userData.col.visible=true;g.userData.col.position.y=30-g.position.y+gy;
}
function pickDropSpot(){
  const N=graph().NODES.filter(n=>Math.abs(n.z)<MAP.ZB*0.35&&!inAnyBase(n.x,n.z,4));
  for(let k=0;k<20&&N.length;k++){const n=N[(Math.random()*N.length)|0],x=n.x+R(-3,3),z=n.z+R(-3,3);if(!city.inBuilding(x,z,city.groundAt(x,z)+1))return {x,z};}
  return N.length?{x:N[0].x,z:N[0].z}:{x:0,z:0};
}
function updateDropHost(dt){
  if(tutoHold)return;
  if(!drop){dropT-=dt;if(dropT<=0){const s=pickDropSpot();drop={x:s.x,z:s.z,t:3,type:DROPK[(Math.random()*DROPK.length)|0]};announce('drop',-1);}return;}
  if(drop.t>0){drop.t-=dt;if(drop.t<=0){drop.t=0;boom(drop.x,1,drop.z,1.2);}return;}
  for(const p of pilots)if(p.alive&&Math.hypot(p.pos.x-drop.x,p.pos.z-drop.z)<3.2){
    const ty=drop.type,t=p.team;stat(t,'drop');announce('dropgot',t,ty);vfx('w',r1(drop.x),r1(drop.z),t);
    if(ty==='shield')p.shieldT=10;else if(ty==='dmg')p.dmgT=10;else if(ty==='inf'){p.infT=10;p.ammoM=AMMO_M;p.ammoH=AMMO_H;}
    else{const L=VAR==='surv'?[]:pilots.filter(q=>q.team!==t&&q.alive),q=L.length?L[(Math.random()*L.length)|0]:{alive:false},f=VAR==='surv'?1-t:q.alive?q.team:nearFoe(t,p.pos.x,p.pos.z);let tx,tz;
      const us=units.filter(u=>!u.dead&&u.team!==t);
      if(q.alive){tx=q.pos.x;tz=q.pos.z;}else if(us.length){tx=us.reduce((a,u)=>a+u.pos.x,0)/us.length;tz=us.reduce((a,u)=>a+u.pos.z,0)/us.length;}
      else{tx=ofx(f);tz=MAP.spawnZ*sgn(f)*0.8;}
      for(let i=0;i<3;i++){const x=tx+R(-6,6),z=tz+R(-6,6);strikes.push({x,z,t:2+i*0.45,team:t});vfx('o',r1(x),r1(z));}
      if(VAR!=='surv')announce('orb',f);}
    drop=null;dropT=R(60,90);break;}
}
function updateStrikesHost(dt){
  for(let i=strikes.length-1;i>=0;i--){const s=strikes[i];s.t-=dt;if(s.t>0)continue;strikes.splice(i,1);
    vfx('O',r1(s.x),r1(s.z));boom(s.x,1+city.groundAt(s.x,s.z),s.z,4);splash(s.x,s.z,9,95,s.team,false,false,'sup');G.shake=Math.max(G.shake,1);}
}

/* ---------- robot adverse (solo) : « Capitaine Orage » ---------- */
const DIFF={facile:{name:'FACILE',err:0.3,react:0.6,buy:13,maxU:3,inc:0.6,miss:0.25,strafe:0.5,dmg:0.6,first:25,dread:false,wave:1},
            normal:{name:'NORMAL',err:0.14,react:0.35,buy:7,maxU:6,inc:1,miss:0.6,strafe:0.8,dmg:1,first:10,dread:true,wave:2},
            difficile:{name:'DIFFICILE',err:0.05,react:0.2,buy:4.5,maxU:8,inc:1.3,miss:1,strafe:1,dmg:1.15,first:4,dread:true,wave:3}};
let diffKey='normal',diff=DIFF.normal;
const graphs={};
function graph(){
  if(graphs[MAP.id])return graphs[MAP.id];
  const NODES=[],ADJ=[],NEXT=[],DIST=[],zs=MAP.zs,L=MAP.lanes;
  L.forEach(x=>zs.forEach(z=>NODES.push({x,z})));TE.forEach(t=>NODES.push({x:ofx(t),z:MAP.spawnZ*sgn(t)}));
  NODES.forEach(()=>ADJ.push([]));
  const idx=(x,z)=>NODES.findIndex(n=>n.x===x&&n.z===z);
  const link=(a,b)=>{const d=Math.hypot(NODES[a].x-NODES[b].x,NODES[a].z-NODES[b].z);ADJ[a].push([b,d]);ADJ[b].push([a,d]);};
  L.forEach(x=>{for(let i=0;i<zs.length-1;i++)link(idx(x,zs[i]),idx(x,zs[i+1]));});
  zs.forEach(z=>{for(let j=0;j<L.length-1;j++)link(idx(L[j],z),idx(L[j+1],z));});
  TE.forEach(t=>link(idx(ofx(t),MAP.front*sgn(t)),idx(ofx(t),MAP.spawnZ*sgn(t))));
  // avant-postes : entrée de l'allée (sur la voie) et bâtiment, reliés à la voie
  for(const o of MAP.outposts){if(!o.mouth)continue;
    let m=idx(o.mouth.x,o.mouth.z);if(m<0){NODES.push({x:o.mouth.x,z:o.mouth.z});ADJ.push([]);m=NODES.length-1;
      const same=NODES.map((n,i)=>[n,i]).filter(([n,i])=>i!==m&&n.x===o.mouth.x&&L.includes(n.x)&&zs.includes(n.z));
      const up=same.filter(([n])=>n.z>o.mouth.z).sort((a,b)=>a[0].z-b[0].z)[0],dn=same.filter(([n])=>n.z<o.mouth.z).sort((a,b)=>b[0].z-a[0].z)[0];
      if(up)link(m,up[1]);if(dn)link(m,dn[1]);}
    NODES.push({x:o.x,z:o.z});ADJ.push([]);link(m,NODES.length-1);}
  if(MAP.nav){ // rampes, ponts, ascenseurs : nœuds et liens propres à la carte (moitié + miroir)
    for(const[x,z]of MAP.nav.nodes)for(const s of[1,-1]){NODES.push({x:x*s,z:z*s});ADJ.push([]);}
    for(const[x1,z1,x2,z2]of MAP.nav.links)for(const s of[1,-1])link(idx(x1*s,z1*s),idx(x2*s,z2*s));}
  const n=NODES.length;for(let i=0;i<n;i++){NEXT.push(new Array(n).fill(-1));DIST.push(new Array(n).fill(Infinity));}
  for(let t=0;t<n;t++){
    const dist=new Array(n).fill(Infinity),prev=new Array(n).fill(-1),done=new Array(n).fill(false);dist[t]=0;
    for(let k=0;k<n;k++){let u=-1;for(let i=0;i<n;i++)if(!done[i]&&(u<0||dist[i]<dist[u]))u=i;if(u<0||dist[u]===Infinity)break;done[u]=true;
      for(const[v,w]of ADJ[u])if(dist[u]+w<dist[v]){dist[v]=dist[u]+w;prev[v]=u;}}
    for(let v=0;v<n;v++){NEXT[v][t]=prev[v];DIST[v][t]=dist[v];}
  }
  return graphs[MAP.id]={NODES,NEXT,DIST};
}
function nearestNodes(x,z,k){return graph().NODES.map((n,i)=>[i,Math.hypot(n.x-x,n.z-z)]).sort((a,b)=>a[1]-b[1]).slice(0,k);}
/* trajet direct praticable : ni bâtiment ni falaise (marche max 0,9 m tous les 1,5 m) ; les ascenseurs passent par le graphe */
function walkable(ax,az,bx,bz,clr){
  const n=Math.ceil(Math.hypot(bx-ax,bz-az)/1.5);let g=city.groundAt(ax,az);
  for(let i=1;i<=n;i++){const x=ax+(bx-ax)*i/n,z=az+(bz-az)*i/n;
    const h=city.groundAt(x,z);if(Math.abs(h-g)>0.9)return false;g=h;if(city.inBuilding(x,z,h+(clr||0.5)))return false;}
  return true;
}
function waypoint(px,pz,gx,gz){
  if(Math.hypot(gx-px,gz-pz)<20&&walkable(px,pz,gx,gz))return {x:gx,z:gz};
  const {NODES,NEXT,DIST}=graph();
  const T=nearestNodes(gx,gz,1)[0][0];
  const C=nearestNodes(px,pz,5);let S=-1,best=Infinity;
  for(const[i,d]of C){if(!walkable(px,pz,NODES[i].x,NODES[i].z))continue;const c=d+DIST[i][T];if(c<best){best=c;S=i;}}
  if(S<0)S=C[0][0];
  if(Math.hypot(NODES[S].x-px,NODES[S].z-pz)<6){if(S===T)return {x:gx,z:gz};return NODES[NEXT[S][T]];}
  return NODES[S];
}
const bot={};
function botReset(){Object.assign(bot,{state:'',goal:{x:0,z:-MAP.front+5},tgt:null,decT:0,errA:0,errT:0,transCd:2,buyT:diff.first,stuckT:0,stuckA:0,checkT:1,lastX:0,lastZ:-MAP.spawnZ,side:1,sideT:1,queue:[],mineT:0,order:null});}
const alive=e=>e&&(e.kind==='p'?e.alive:e.kind==='t'?tActive(e):e.kind==='o'?e.owner>=0:e.kind==='h'?e.hp>0:!e.dead);
const dist2=(a,x,z)=>Math.hypot(a.pos.x-x,a.pos.z-z);
function botThink(){
  const p=pilots[1],foes=hostileTo(1),hz=-MAP.spawnZ;
  /* trajet vers un avant-poste : l'enclos est clôturé sur 3 côtés, ouvert côté route (mouth).
     Derrière/à côté -> contourner par le coin avant ; devant hors axe -> l'entrée ; dans l'axe ou dedans -> le centre */
  const outGoal=o=>{const c=MAP.outposts[o.i],r=c&&c.rect;if(!r||!c.mouth)return {x:o.pos.x,z:o.pos.z};
    const px=p.pos.x,pz=p.pos.z,inZ=pz>r[2]+1&&pz<r[3]-1,inX=px>r[0]-1&&px<r[1]+1;
    if(inX&&inZ)return {x:o.pos.x,z:o.pos.z,fin:true};
    const front=c.side>0?px<r[0]+1:px>r[1]-1,edge=pz<c.Z?r[2]-5:r[3]+5;
    if(front)return inZ?{x:o.pos.x,z:o.pos.z,fin:true}:{x:c.mouth.x,z:c.mouth.z};
    if(pz>r[2]-4&&pz<r[3]+4)return {x:px,z:edge};             // derrière l'enclos : sortir de sa bande
    return {x:c.mouth.x,z:edge};};                             // à côté : rejoindre le coin avant
  const repair=()=>{let g={x:0,z:hz-2},bd=dist2(p,0,hz);for(const o of outposts)if(o.owner===1&&gdd()){const d=dist2(p,o.pos.x,o.pos.z);if(d<bd){bd=d;g={x:o.pos.x,z:o.pos.z};}}return g;};
  // Repli (survie) : sous 30-35 % de blindage, ou plus de munitions (règles du descriptif)
  const low=p.hp<p.maxHp*(gdd()?0.3:0.35)||(gdd()&&p.ammoM<=0&&p.ammoH<=0);
  if(low||(bot.state==='retreat'&&p.hp<p.maxHp*0.9)){bot.state='retreat';bot.goal=repair();bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,26);return;}
  // Roi de la colline : tenir la zone (après les achats)
  if(VAR==='koth'&&!((bot.order||bot.queue.length)&&!botAt()&&points[1]>=15)){const H=hillPos(),ep=pilots[0];bot.state='hill';
    bot.goal=ep.alive&&dist2(ep,H.x,H.z)<HILL_R*1.4?{x:ep.pos.x,z:ep.pos.z}:{x:H.x+(bot.side||1)*3,z:H.z};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,30);return;}
  // Défense : QG ou avant-poste menacé
  const threat=VAR==='koth'?[]:foes.filter(e=>(e.kind==='u'||e.kind==='p')&&Math.hypot(e.pos.x,e.pos.z-hz)<48);
  if(threat.length||clock-hqHurtT[1]<5){const t=threat.length?nearestIn(threat,p.pos.x,p.pos.z,999):null;bot.state='defend';bot.tgt=t;bot.goal=t?{x:t.pos.x,z:t.pos.z}:{x:0,z:hz+12};return;}
  if(gdd()){
    const att=outposts.find(o=>o.owner===1&&(clock-(outHurtT[o.i]||-99)<4||(o.capT===0&&o.capP>0)));
    if(att){bot.state='defend';bot.goal={x:att.pos.x,z:att.pos.z};bot.tgt=nearestIn(foes,att.pos.x,att.pos.z,22)||nearestIn(foes,p.pos.x,p.pos.z,28);return;}
  }
  // Engagement : en route vers un avant-poste (capture ou construction), ni la boutique ni les bonus ne l'en détournent (25 s max)
  if((bot.state==='expand'||bot.state==='outpost')&&clock-(bot.commitT||0)<25){
    const o=outposts[bot.outI];
    if(o&&(bot.state==='expand'?o.owner!==1:(o.owner<0&&points[1]>=COST.outpost))){bot.goal=outGoal(o);bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,30);return;}
  }
  // Achat : rejoindre la base ou l'avant-poste le plus proche
  if((bot.order||bot.queue.length)&&!botAt()){
    let g={x:0,z:hz},bd=dist2(p,0,hz);for(const o of outposts)if(o.owner===1){const d=dist2(p,o.pos.x,o.pos.z);if(d<bd){bd=d;g={x:o.pos.x,z:o.pos.z};}}
    bot.state='shop';bot.goal=g;bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,28);return;}
  // Duel
  const ep=pilots[0];
  if(ep.alive&&dist2(ep,p.pos.x,p.pos.z)<(gdd()?28:30)){bot.state='duel';bot.tgt=ep;bot.goal={x:ep.pos.x,z:ep.pos.z};return;}
  // Bonus proche (y compris sur un plateau, par l'ascenseur)
  const pw=powers.filter(w=>w.type&&dist2(w,p.pos.x,p.pos.z)<70).sort((a,b)=>dist2(a,p.pos.x,p.pos.z)-dist2(b,p.pos.x,p.pos.z))[0];
  if(bot.state!=='power')bot.pwT=clock;else if(clock-bot.pwT>25)bot.pwBan=clock+20;
  if(pw&&!(clock<bot.pwBan)&&(bot.state==='power'||Math.random()<0.3)){bot.state='power';bot.goal={x:pw.pos.x,z:pw.pos.z};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,26);return;}
  if(gdd()){
    // Expansion : avant-poste le plus proche non contrôlé (neutres d'abord)
    const cands=outposts.filter(o=>o.owner!==1).sort((a,b)=>(a.owner<0?0:40)+dist2(a,p.pos.x,p.pos.z)-((b.owner<0?0:40)+dist2(b,p.pos.x,p.pos.z)));
    if(cands.length&&(bot.state==='expand'||units.filter(u=>!u.dead&&u.team===1).length<2||Math.random()<0.7)){
      const o=cands[0];if(bot.state!=='expand')bot.commitT=clock;bot.state='expand';bot.outI=o.i;bot.goal=outGoal(o);bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,30);return;}
  }else{
    const pad=outposts.filter(o=>o.owner<0).sort((a,b)=>dist2(a,p.pos.x,p.pos.z)-dist2(b,p.pos.x,p.pos.z))[0];
    if(pad&&points[1]>=COST.outpost+10&&(bot.state==='outpost'||Math.random()<0.5)){if(bot.state!=='outpost')bot.commitT=clock;bot.state='outpost';bot.outI=pad.i;bot.goal=outGoal(pad);bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,28);return;}
    const caps=turrets.filter(t=>t.alive&&t.owner!==1&&!t.base&&t.link===undefined).sort((a,b)=>dist2(a,p.pos.x,p.pos.z)-dist2(b,p.pos.x,p.pos.z));
    if(caps.length&&dist2(caps[0],p.pos.x,p.pos.z)<95){bot.state='capture';bot.tgt=caps[0];bot.goal={x:caps[0].pos.x,z:caps[0].pos.z};return;}
  }
  // Pression / escorte : accompagner le tank le plus avancé et détruire les tourelles qui le bloquent
  const lead=units.filter(u=>!u.dead&&u.team===1&&!ST[u.type].air).sort((a,b)=>b.pos.z-a.pos.z)[0];
  bot.state='push';bot.goal=lead?{x:lead.pos.x,z:lead.pos.z-6}:{x:0,z:MAP.front-5};
  bot.tgt=(lead&&nearestIn(foes.filter(e=>e.kind==='t'||e.kind==='h'),lead.pos.x,lead.pos.z,34))||nearestIn(foes,p.pos.x,p.pos.z,34);
}
const botAt=()=>canBuyAt(1,pilots[1]);
/* le robot achète comme le joueur : il doit se trouver dans sa base ou sur un de ses avant-postes */
function botUpgrade(){
  if(!UPG||Math.random()>({facile:0.15,normal:0.35,difficile:0.6}[diffKey]))return;
  const at=botAt();if(!at)return;
  const pts=points[1],reserve=gdd()?15:20;
  if(at.where==='out'){const o=at.o;
    if(o.lvl<2&&pts>=OUP.lvl+reserve)doUpgrade(1,'o:lvl');
    else if(o.lvl===2&&pts>=OUP.spec+reserve){const fwd=outposts.filter(q=>q.owner===1).sort((x,y)=>y.pos.z-x.pos.z)[0];
      doUpgrade(1,'o:'+(Math.abs(o.pos.x)<10&&Math.abs(o.pos.z)<10?'bastion':o===fwd?'factory':'relay'));}
    return;}
  const order=['shop','tur','maint'].concat(gdd()?['hq']:[]).filter(k=>up[1][k]<3).sort((x,y)=>up[1][x]-up[1][y]);
  const k=order[0];if(k&&pts>=UPC[up[1][k]]+reserve)doUpgrade(1,'b:'+k);
}
function botBuy(dt){
  const at=botAt();
  if(bot.queue.length){if(!at)return;bot.qT=(bot.qT||0)-dt;if(bot.qT<=0){bot.qT=0.7;const[what,lane]=bot.queue.shift();
    if(points[1]>=costAt(1,what,at)&&(what==='gun'||ucount(1)<diff.maxU)&&!oneOf(1,what))spawnUnit(1,what,lane,at);}return;}
  if(bot.order){if(clock-bot.order.t>30)bot.order=null;else if(at){bot.queue=bot.order.list.map(w=>[w,bot.order.lane]);bot.order=null;}return;}
  if(at&&Math.random()<dt*0.5)botUpgrade();
  bot.buyT-=dt;if(bot.buyT>0)return;bot.buyT=diff.buy*R(0.8,1.25);
  const mine=units.filter(u=>!u.dead&&u.team===1);if(ucount(1)>=diff.maxU)return;
  const pts=points[1],air=mine.filter(u=>ST[u.type].air).length;
  const threat=units.some(u=>!u.dead&&u.team===0&&Math.hypot(u.pos.x,u.pos.z+MAP.spawnZ)<65)||(pilots[0].alive&&inBase(1,pilots[0].pos.x,pilots[0].pos.z,20));
  const score=MAP.lanes.map(x=>turrets.filter(t=>tActive(t)&&t.owner===0&&Math.abs(t.pos.x-x)<20).length+Math.random()*1.5);
  const lane=score.indexOf(Math.min(...score));
  let list;
  if(gdd()){
    // Production : vague équilibrée (ex. 2 tanks + 1 hélicoptère)
    list=threat&&air<2?['gun','tank']:diff.wave===1?['tank']:diff.wave===2?['tank','tank','gun']:['tank','tank','gun','tank'];
    if(gunsAt(1,-1)>=GUNCAP.base&&!outposts.some(o=>o.owner===1&&gunsAt(1,o.i)<GUNCAP.out))list=list.filter(w=>w!=='gun'); // hélicos au complet
    if(!list.length||(!mine.some(u=>!ST[u.type].air)&&pts>=COST.tank&&!(diffKey==='difficile'&&pts>COST.tank*1.6)))list=['tank']; // plus rien au sol : un char tout de suite
    if(diff.dread&&!oneOf(1,'dread')&&pts>=COST.dread+COST.tank&&Math.random()<0.3)list=['dread','tank'];
    if(pts<list.reduce((x,w)=>x+COST[w],0)){bot.buyT=1.5;return;}
  }else{
    let what=null;
    if(threat&&air<2)what=pts>=COST.fort&&Math.random()<0.4?'fort':pts>=COST.gun?'gun':null;
    else if(diff.dread&&pts>=COST.dread&&Math.random()<0.35)what='dread';
    else if(pts>=COST.tank&&!(diffKey==='difficile'&&pts<COST.dread&&Math.random()<0.3))what='tank';
    else if(pts>=COST.gun&&air<1&&Math.random()<0.3)what='gun';
    if(what&&oneOf(1,what))what=pts>=COST.tank?'tank':null;
    if(!what)return;list=[what];
  }
  bot.order={list,lane,t:clock};
}
const clampN=v=>v<-1?-1:v>1?1:v;
function clearShot(ax,az,bx,bz){const d=Math.hypot(bx-ax,bz-az),n=Math.ceil(d/2),y=3+city.groundAt(ax,az);for(let i=1;i<n;i++){const k=i/n;if(city.inBuilding(ax+(bx-ax)*k,az+(bz-az)*k,y))return false;}return true;}
/* itinéraire du robot recalculé au plus 5 fois par seconde (ou si la destination bouge) */
function wpCached(p,gx,gz){const c=bot.wpc;
  if(c&&clock-c.t<0.2&&Math.hypot(c.gx-gx,c.gz-gz)<2&&Math.hypot(c.px-p.pos.x,c.pz-p.pos.z)<3)return c.w;
  const w=waypoint(p.pos.x,p.pos.z,gx,gz);bot.wpc={t:clock,gx,gz,px:p.pos.x,pz:p.pos.z,w};return w;}
function botUpdate(dt){
  const p=pilots[1];
  if(VAR==='surv')return;
  if(VAR==='race'){botRace(dt);return;}
  if(!p.alive)return;
  botBuy(dt);
  bot.decT-=dt;if(bot.decT<=0){bot.decT=diff.react;botThink();}
  if(bot.tgt&&!alive(bot.tgt))bot.tgt=null;
  if(bot.state==='outpost'){const pad=padAt(p);if(pad&&points[1]>=COST.outpost)buy(1,'outpost');}
  const tg=bot.tgt,gx=bot.goal.x,gz=bot.goal.z,dist=Math.hypot(gx-p.pos.x,gz-p.pos.z);
  let mx=0,mz=0;
  const td=tg?Math.hypot(tg.pos.x-p.pos.x,tg.pos.z-p.pos.z):999;
  bot.losT=(bot.losT||0)-dt;if(bot.losT<=0){bot.losT=0.15;bot.los=tg?(tg.kind==='h'||clearShot(p.pos.x,p.pos.z,tg.pos.x,tg.pos.z)):false;}
  const holding=(bot.state==='shop'||bot.state==='expand'&&bot.goal.fin)&&dist<6; // étape de contournement : ne pas s'y arrêter
  if(tg&&td<30&&bot.los&&bot.state!=='retreat'&&!holding){
    const ux=(tg.pos.x-p.pos.x)/td,uz=(tg.pos.z-p.pos.z)/td,want=p.pri==='flame'?9:tg.kind==='t'?11:tg.kind==='h'?14:15,rad=clampN((td-want)/8);
    bot.sideT-=dt;if(bot.sideT<=0){bot.side*=-1;bot.sideT=R(1,2.6);}
    mx=ux*rad-uz*bot.side*diff.strafe*0.8;mz=uz*rad+ux*bot.side*diff.strafe*0.8;
  }else if(tg&&td<30&&!bot.los&&bot.state!=='retreat'&&!holding){const w=wpCached(p,tg.pos.x,tg.pos.z);mx=w.x-p.pos.x;mz=w.z-p.pos.z;
  }else if(dist>2.5){const w=wpCached(p,gx,gz);mx=w.x-p.pos.x;mz=w.z-p.pos.z;}
  {// ascenseur : s'arrêter dessus pour qu'il monte/descende, ou attendre à côté qu'il arrive
    const L=city.liftAt(p.pos.x,p.pos.z),tx=p.pos.x+mx,tz=p.pos.z+mz;
    if(L){if(L.h!==L.target||Math.abs(city.groundAt(tx,tz)-L.h)>0.9&&!city.liftAt(tx,tz))mx=mz=0;}
    else{const L2=city.liftAt(tx,tz)||city.lifts.find(l=>Math.hypot(tx-(l.x0+l.x1)/2,tz-(l.z0+l.z1)/2)<4);
      if(L2&&Math.abs(L2.h-(p.gy||0))>0.9&&Math.hypot(p.pos.x-(L2.x0+L2.x1)/2,p.pos.z-(L2.z0+L2.z1)/2)<8.5){mx=mz=0;}}}
  const ml=Math.hypot(mx,mz);if(ml>1){mx/=ml;mz/=ml;}
  bot.checkT-=dt;
  if(bot.checkT<=0){bot.checkT=0.8;if(Math.hypot(p.pos.x-bot.lastX,p.pos.z-bot.lastZ)<1.2&&ml>0.4&&!(bot.stuckT>0)){bot.stuckT=R(0.5,1.1);bot.stuckA=Math.random()*TAU;}bot.lastX=p.pos.x;bot.lastZ=p.pos.z;}
  if(bot.stuckT>0){bot.stuckT-=dt;mx=Math.sin(bot.stuckA);mz=Math.cos(bot.stuckA);}
  let ax=0,az=0,fire=false;
  if(tg&&td<36&&bot.los){
    bot.errT-=dt;if(bot.errT<=0){bot.errT=R(0.3,0.8);bot.errA=R(-1,1)*diff.err;}
    const a=Math.atan2(tg.pos.x-p.pos.x,tg.pos.z-p.pos.z)+bot.errA;ax=Math.sin(a);az=Math.cos(a);fire=!p.hot;
  }
  bot.transCd-=dt;
  const wantCar=(!tg||td>40)&&(dist>55||bot.state==='retreat');
  if(bot.transCd<=0&&wantCar!==(p.mode==='car')&&p.transform(fx))bot.transCd=3;
  if(p.mode==='mech'&&p.missCd<=0&&tg&&td<30&&Math.random()<diff.miss*dt*1.5&&(!gdd()||p.ammoM>0)){p.missCd=p.missMax;fireSecondary(p);}
  if(gdd()&&p.ammoH>0&&(bot.state==='defend'||bot.state==='expand')){bot.mineT-=dt;
    if(bot.mineT<=0&&units.some(u=>!u.dead&&u.team===0&&!ST[u.type].air&&dist2(u,p.pos.x,p.pos.z)<22)){bot.mineT=4;dropMine(p);}}
  if(p.mode==='car'&&!tg&&dist>60&&p.boostCd<=0&&diffKey!=='facile'&&Math.random()<dt*0.4)p.boost();
  p.control(dt,{mx,my:mz,ax,ay:az,fire},hostWorlds[1]);
}

/* ---------- interfaces pilotes ---------- */
function worldFor(team,host){
  return {
    collide:(p,r,pl)=>city.collide(p,r,{hover:!!(pl&&pl.mode==='car')}),
    settle:(p,ox,oz,r)=>city.settle(p,ox,oz,r),ground:(x,z)=>city.groundAt(x,z),
    solids:()=>solidsFor(team),
    targets:()=>hostileTo(team),
    fire:(pl,x,y,z,vx,vz,dmg,kind,life)=>{
      kind=kind||'p';
      if(kind==='zap')doZap(pl,x,y,z,vx,vz,dmg,life||24,host);
      else if(host)spawnBullet({x,y,z,vx,vz,kind,team,dmg,life:life||0.6,src:1,send:role==='host'&&(pl===pilots[0]||ffa())});
      else spawnBullet({x,y,z,vx,vz,kind,team,dmg,life:life||0.6,cosmetic:true});
      if(isLocal(pl)){if(kind!=='f')fx.spawn(x,y,z,0,0,0,0.9,kind==='zap'?0x9ff4ff:0xffe060,0.06,false);
        if(kind==='zap')G.sfx.zap();else if(kind==='f'){if(pl.gunSide>0)G.sfx.flame();}else if(pl.gunSide>0)G.sfx.shot();}
    },
    onRam:e=>{if(host)hurt(e,45,team,'ram');G.shake=Math.max(G.shake,0.7);fx.sparks(e.pos.x,2,e.pos.z,0xffe060);}
  };
}
let hostWorlds=[],clientWorld;
function smoothRemote(p,dt){
  const n=p.net;if(!n)return;
  n.x+=n.vx*dt;n.z+=n.vz*dt;const k=Math.hypot(n.x-p.pos.x,n.z-p.pos.z)>15?1:Math.min(1,dt*12);
  p.pos.x+=(n.x-p.pos.x)*k;p.pos.z+=(n.z-p.pos.z)*k;p.vel.x=n.vx;p.vel.z=n.vz;p.speed=Math.hypot(n.vx,n.vz);
  p.aimA=angLerp(p.aimA,n.a,dt*15);p.legA=angLerp(p.legA,n.l,dt*15);p.carA=angLerp(p.carA,n.c,dt*15);
  if(p.mode!==n.m){p.mode=n.m;p.transT=0.6;}
  if(role==='client')p.transT-=dt; // sinon l'animation de transformation reste figée (robot à 40 %)
  p.gy=city.groundAt(p.pos.x,p.pos.z);
}
/* ascenseurs : montent/descendent quand un robot ou une unité au sol s'y arrête ; appelés depuis l'autre niveau ; redescendent à vide */
function updateLifts(dt){
  if(!city.lifts.length)return;
  const ents=pilots.filter(p=>p.alive).concat(units.filter(u=>!u.dead&&!ST[u.type].air));
  for(const e of ents){e.mv=e._lx===undefined?0:Math.hypot(e.pos.x-e._lx,e.pos.z-e._lz)/Math.max(dt,1e-3);e._lx=e.pos.x;e._lz=e.pos.z;}
  for(const L of city.lifts){
    if(L.h!==L.target){const d=L.target-L.h,v=3.2*dt;L.h=Math.abs(d)<=v?L.target:L.h+Math.sign(d)*v;if(L.h===L.target)L.coolT=1.2;}
    else if(auth()){
      L.coolT-=dt;let rider=false,still=false,call=null;const cx=(L.x0+L.x1)/2,cz=(L.z0+L.z1)/2;
      for(const e of ents){
        if(e.pos.x>=L.x0&&e.pos.x<=L.x1&&e.pos.z>=L.z0&&e.pos.z<=L.z1){rider=true;if(e.mv<1.2)still=true;}
        else if(e.mv<1.2&&Math.hypot(e.pos.x-cx,e.pos.z-cz)<9.5){const g=city.groundAt(e.pos.x,e.pos.z);if(Math.abs(g-L.h)>0.9)call=g;}}
      if(rider){L.idleT=0;L.stopT=still?L.stopT+dt:0;if(L.stopT>0.5&&L.coolT<=0){L.stopT=0;L.target=L.h===L.h0?L.h1:L.h0;}}
      else{L.stopT=0;L.idleT+=dt;
        if(call!==null&&L.coolT<=0)L.target=Math.abs(call-L.h0)<Math.abs(call-L.h1)?L.h0:L.h1;
        else if(L.idleT>4&&L.h!==L.h0)L.target=L.h0;}
    }
    if(L.h!==L.target){L.sndT=(L.sndT||0)-dt;if(L.sndT<=0){L.sndT=0.28;G.sfx.lift((L.x0+L.x1)/2,(L.z0+L.z1)/2);}}
    if(L.mesh){L.mesh.position.y=L.h;L.lamp.material=basic(L.h!==L.target?0xffb040:0x4dff7a);}
  }
}

/* ---------- réseau ---------- */
function onMessage({from,msg}){
  if(state==='off')return;
  if(role==='host'){
    // reconnexion d'un invité (même partie) : nouvel identifiant réseau, on reprend
    if(msg.t==='rehello'){const t=ffa()?+msg.tm:1,ok=msg.sid===sid&&t>0&&TE.includes(t)&&!out[t]&&(ffa()||netWait);
      if(!ok){G.Net.kick(from);return;}
      const old=peerOf[t];peerOf[t]=from;if(old!==undefined&&old!==null&&old!==from)G.Net.kick(old);if(G.lobbyRepeer)G.lobbyRepeer(from,t);
      lastRxA[t]=clock;G.Net.send({t:'resume'},from);if(ffa()){if(gone[t]!==undefined){gone[t]=undefined;announce('back',t);}}else netResume();return;}
    const t=peerOf.indexOf(from);if(t<1)return;
    lastRxA[t]=clock;
    const p=pilots[t];
    if(msg.t==='p'){
      if(msg.s!==spawnSeq[t]||!p.alive)return;
      p.net={x:msg.x,z:msg.z,vx:msg.vx,vz:msg.vz,a:msg.a,l:msg.l,c:msg.c,m:msg.m?'car':'mech'};
      p.fire=!!msg.f;p.boostT=msg.b?0.1:0;p.boostId=msg.bi;
    }else if(msg.t==='act'){
      if(!p.alive)return;
      if(msg.a==='sp'){if(p.mode==='mech'&&p.missCd<=0){if(fireSecondary(p))p.missCd=(p.infT>0?p.missMax*0.4:p.missMax)-0.2;else announce('nop',t,'ammo');}}
      else if(msg.a==='sup')doSuper(p);
      else if(msg.a==='heavy'){if(!dropMine(p))announce('nop',t,'ammo');}
    }
    else if(msg.t==='buy')buy(t,msg.u,msg.l);
    else if(msg.t==='upg')doUpgrade(t,String(msg.k));
  }else{
    lastRx=clock;
    if(msg.t==='resume'){netResume();return;}
    if(netWait)return;
    if(msg.t==='s')applySnap(msg);
    else if(msg.t==='end'){winner=msg.w;if(msg.rk)rank=msg.rk;if(msg.st)gs=msg.st;state='end';if(msg.fx)endSlow({pos:{x:msg.fx[0],z:msg.fx[1]}});else showEnd();}
  }
}
/* 3 et 4 joueurs : un invité coupé ne bloque pas les autres ; son robot attend, puis il est éliminé après NET_WAIT s */
function dropPeer(t){
  if(state!=='play'||out[t]||gone[t]!==undefined)return;gone[t]=clock;const p=pilots[t];p.fire=false;if(p.net){p.net.vx=p.net.vz=0;}announce('gone',t);
}
/* coupure LAN : pause + reconnexion (60 s) au lieu de terminer la partie.
   Hôte : garde son serveur ouvert et attend l'invité. Invité : retente la connexion toutes les 2 s. */
const NET_WAIT=60;
function onPeerLeft(){netLost();}
function netLost(){
  if(state!=='play'||netWait)return;
  netWait={t:0,retry:0.5};$('netWait').style.display='flex';G.say('Connexion perdue');
  if(role==='client')G.Net.close();
}
function netTick(dt){
  const w=netWait;w.t+=dt;const left=Math.max(0,Math.ceil(NET_WAIT-w.t));
  $('netWaitTxt').textContent=(role==='host'?'En attente de l\'adversaire… ':'Reconnexion à l\'hôte… ')+left+' s';
  if(role==='client'&&(w.retry-=dt)<=0){w.retry=2;if(G.Lobby&&G.Lobby.rejoin)G.Lobby.rejoin(sid,myTeam);}
  if(w.t>=NET_WAIT){netWait=null;$('netWait').style.display='none';state='end';winner=-2;G.say('Adversaire déconnecté');showEnd();}
}
function netResume(){if(!netWait)return;netWait=null;$('netWait').style.display='none';lastSnapAt=lastRx=clock;lastRxA=each(clock);G.say('Reconnecté');}
G.btn('btnNetQuit',()=>{$('netWait').style.display='none';netWait=null;leave();});
let snapN=0;
function packSnap(){
  const ev=events;events=[];
  return {st:(snapN=(snapN+1)%15)===0?gs:undefined,t:'s',pts:points.map(Math.floor),q:queued,ou:out.map(o=>o?1:0),
    pl:pilots.map((p,i)=>[r1(p.pos.x),r1(p.pos.z),r1(p.vel.x),r1(p.vel.z),p.mode==='car'?1:0,r2(p.aimA),r2(p.legA),r2(p.carA),Math.ceil(p.hp),p.alive?1:0,spawnSeq[i],p.boostT>0?1:0,Math.ceil(respawnT[i]),p.ammoM,p.ammoH,Math.max(0,Math.ceil(p.shieldT)),Math.max(0,Math.ceil(p.powerT)),Math.floor(sup[i]),Math.max(0,Math.ceil(p.dmgT||0)),Math.max(0,Math.ceil(p.infT||0))]),dr:drop?[r1(drop.x),r1(drop.z),r2(drop.t),drop.type]:0,bk:live.barrels.map(b=>b.alive?1:0),kh:VAR==='koth'?[hill.i,r1(hill.t),r1(hill.sc[0]),r1(hill.sc[1]),hill.own]:0,rc:VAR==='race'?[race.prog[0],race.prog[1],r2(race.t)]:0,sv:VAR==='surv'?[surv.wave,surv.lives,surv.q.length,Math.ceil(surv.brk),surv.score]:0,
    u:units.filter(u=>!u.dead).map(u=>[u.id,UT[u.type],u.team,r1(u.pos.x),r1(u.pos.z),r2(u.head),r2(u.aux),Math.ceil(u.hp),Math.ceil(u.maxHp),u.sz||1].concat(u.type==='gun'?[u.home===undefined?-1:u.home]:[])),
    tu:turrets.map(t=>[t.owner,Math.ceil(t.hp),r2(t.head),t.alive?1:0,t.maxHp]),
    op:outposts.map(o=>[o.owner,Math.ceil(o.hp),o.capT,Math.round(o.capP*100),o.lvl,o.spec]),up:up.map(u=>[u.tur,u.shop,u.maint,u.hq]),
    hq:hqs.map(h=>Math.ceil(h.hp)),
    mi:mines.map(m=>[m.id,m.team,r1(m.pos.x),r1(m.pos.z)]),pw:powers.map(w=>w.type),li:city.lifts.map(l=>[r2(l.h),l.target]),ev};
}
function applySnap(m){
  lastSnapAt=clock;points=m.pts;if(m.q)queued=m.q;
  if(m.ou)out=m.ou.map(Boolean);
  if(m.st)gs=m.st;
  m.pl.forEach((a,i)=>{if(i===myTeam)return;const p0=pilots[i];
    if(!p0.net||a[10]!==p0.seq){p0.seq=a[10];p0.pos.set(a[0],0,a[1]);}
    p0.net={x:a[0],z:a[1],vx:a[2],vz:a[3],m:a[4]?'car':'mech',a:a[5],l:a[6],c:a[7]};if(a[8]<p0.hp&&p0.alive)showDmg(p0,p0.hp-a[8]);p0.hp=a[8];p0.alive=!!a[9];p0.boostT=a[11]?0.1:0;p0.shieldT=a[15]||0;p0.powerT=a[16]||0;sup[i]=a[17]||0;p0.dmgT=a[18]||0;p0.infT=a[19]||0;});
  const b=m.pl[myTeam],me=pilots[myTeam];
  respawnT[myTeam]=b[12];me.ammoM=b[13];me.ammoH=b[14];me.shieldT=b[15]||0;me.powerT=b[16]||0;sup[myTeam]=b[17]||0;me.dmgT=b[18]||0;me.infT=b[19]||0;drop=m.dr?{x:m.dr[0],z:m.dr[1],t:m.dr[2],type:m.dr[3]}:null;if(m.kh){if(m.kh[0]!==hill.i&&state==='play')announce('hill',-1);hill.i=m.kh[0];hill.t=m.kh[1];hill.sc=[m.kh[2],m.kh[3]];hill.own=m.kh[4];}
  if(m.rc){if(m.rc[1]>race.prog[1]&&m.rc[1]%track().length===0&&m.rc[1]<race.laps*track().length)announce('lap',1,Math.floor(m.rc[1]/track().length)+1);race.prog=[m.rc[0],m.rc[1]];if(Math.abs(race.t-m.rc[2])>0.3)race.t=m.rc[2];}
  if(m.sv){surv.wave=m.sv[0];surv.lives=m.sv[1];surv.qn=m.sv[2];surv.brk=m.sv[3];surv.score=m.sv[4];}
  (m.bk||[]).forEach((a,i)=>{const b=live.barrels[i];if(b){b.alive=!!a;b.dead=!a;b.mesh.visible=!!a;}});
  if(b[10]!==spawnSeq[myTeam]){spawnSeq[myTeam]=b[10];me.reset(b[0],b[1],sgn(myTeam)>0?Math.PI:0);if(VAR==='race'){const c=nextCp(1);me.legA=me.carA=me.aimA=Math.atan2(c.x-b[0],c.z-b[1]);forceCar(me);}me.heatOn=gdd();lastHp=me.hp;G.camT.set(b[0],0,b[1]);}
  else{me.alive=!!b[9];if(b[8]<me.hp&&me.alive)showDmg(me,me.hp-b[8]);me.hp=b[8];if(me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;}
  const seen=new Set();
  for(const r of m.u){
    const[id,ty,team,x,z,h,aux,hp,mx]=r;seen.add(id);
    let u=units.find(q=>q.id===id);
    if(!u){u=makeUnit(id,UTN[ty],team,x,z);u.head=h;units.push(u);spawnFx(u);}
    if(r[9]&&r[9]!==1)u.sz=r[9];if(r[10]!==undefined)u.home=r[10];
    if(hp<u.hp){flash(u);showDmg(u,u.hp-hp);}
    u.net={x,z,h,aux};u.hp=hp;if(mx)u.maxHp=mx;
  }
  for(let i=units.length-1;i>=0;i--)if(!seen.has(units[i].id)){scene.remove(units[i].mesh);units[i].dead=true;units.splice(i,1);}
  m.tu.forEach((r,i)=>{const t=turrets[i];if(r[1]<t.hp&&r[0]===t.owner){flash(t);showDmg(t,t.hp-r[1]);}setOwner(t,r[0]);t.hp=r[1];t.head=r[2];t.alive=!!r[3];if(r[4])t.maxHp=r[4];});
  m.op.forEach((r,i)=>{const o=outposts[i];if(r[0]===o.owner&&r[1]<o.hp)flash(o);setOutpost(o,r[0],r[1]);o.capT=r[2];o.capP=r[3]/100;if(r[4]!==undefined&&(r[4]!==o.lvl||r[5]!==o.spec)){const hp=o.hp;setOutLvl(o,r[4],r[5]||'');o.hp=hp;}});
  if(m.up)m.up.forEach((a,t)=>{up[t]={tur:a[0],shop:a[1],maint:a[2],hq:a[3]};});
  (m.hq||[]).forEach((hp,i)=>{const h=hqs[i];if(!h)return;if(hp<h.hp)flash(h);h.hp=hp;});
  const ms=new Set();
  for(const[id,team,x,z]of m.mi||[]){ms.add(id);if(!mines.find(q=>q.id===id))mines.push(makeMine(id,team,x,z));}
  for(let i=mines.length-1;i>=0;i--)if(!ms.has(mines[i].id)){scene.remove(mines[i].mesh);mines.splice(i,1);}
  (m.pw||[]).forEach((t,i)=>{if(powers[i])setPower(powers[i],t);});
  (m.li||[]).forEach((a,i)=>{const L=city.lifts[i];if(L){L.h=a[0];L.target=a[1];}});
  for(const e of m.ev){
    if(e[0]==='b'){if(e[7]===myTeam&&(e[6]==='p'||e[6]==='f'))continue;spawnBullet({x:e[1],y:e[2],z:e[3],vx:e[4],vz:e[5],kind:e[6],team:e[7],life:e[8],tgt:e[9],cosmetic:true});}
    else if(e[0]==='x')fx.explode(e[1],e[2],e[3],e[4]);
    else if(e[0]==='z'){if(e[9]===myTeam)continue;const c=ZC[e[9]];fx.zap(e[1],e[2],e[3],e[4],e[5],e[6],c);if(e[7]!=='')fx.zap(e[4],e[5],e[6],e[7],2,e[8],c);}
    else if(e[0]==='a')announce(e[1],e[2],e[3]);
    else if(e[0]==='f')runVfx(e.slice(1));
  }
}
function sendState(){
  const p=pilots[myTeam];if(!p.alive){G.Net.send({t:'hb'});return;} // signe de vie pendant la réapparition (détection de coupure côté hôte)
  G.Net.send({t:'p',x:r1(p.pos.x),z:r1(p.pos.z),vx:r1(p.vel.x),vz:r1(p.vel.z),a:r2(p.aimA),l:r2(p.legA),c:r2(p.carA),m:p.mode==='car'?1:0,f:p.fire?1:0,b:p.boostT>0?1:0,bi:p.boostId,s:spawnSeq[myTeam]});
}

/* ---------- interface ---------- */
const buyEl=$('buyPanel'),ptsEl=$('ptsTxt');
let buyShown=null,tabs=['units','units'];
/* ---------- interface d'écran partagé (une colonne par joueur) ---------- */
const SP=[];
(function buildSplitHud(){
  const root=$('splitHud');
  for(const i of[0,1]){
    const d=document.createElement('div');d.className='sp sp'+i;
    d.innerHTML=`<div class="spTop"><div class="spBars"><div class="spName" style="color:${TEAM[i].css}">J${i+1} · ${TEAM[i].name}</div><div class="bar"><i class="spHp"></i></div><div class="bar heat spHeatW"><i class="spHeat"></i></div><div class="spPts">PTS <b class="spPtsV">0</b><i class="spInc"></i> · <span class="spU"></span></div></div><canvas class="spMini" width="120" height="120"></canvas></div>
      <div class="spObj"></div><div class="spUpg"></div><div class="spDmg"></div>
      <div class="spBtns"><button class="act spS" data-pad="A">MISSILES</button><button class="act spM" data-pad="B">TRANS-<br>FORMER</button><button class="act spH" data-pad="X">MINE</button><button class="act spX sup" data-pad="LT">SUPER</button></div>
      <div class="spBuy"><button class="tabb" data-pad="Y">AMÉL. ▸</button><div class="upg"></div><div class="lanes">${[0,1,2].map(l=>`<button class="ln" data-l="${l}"${l===0?' data-pad="LB"':l===2?' data-pad="RB"':''}>${['G','C','D'][l]}</button>`).join('')}</div>${['tank','dread','gun','fort'].map(u=>`<button class="bt" data-u="${u}" data-pad="${PADK[u]}">${USHORT[u]}<i></i></button>`).join('')}<button class="bt spOut" data-u="outpost" data-pad="▲">AVANT-POSTE<i>30</i></button></div>`;
    root.appendChild(d);
    const q=c=>d.querySelector(c),on=(el,fn)=>el.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();G.initAudio();fn();});
    const h={root:d,hp:q('.spHp'),heatW:q('.spHeatW'),heat:q('.spHeat'),pts:q('.spPtsV'),inc:q('.spInc'),u:q('.spU'),obj:q('.spObj'),upg:q('.spUpg'),mini:q('.spMini'),dmg:q('.spDmg'),s:q('.spS'),m:q('.spM'),h:q('.spH'),x:q('.spX'),buy:q('.spBuy'),shown:null,last:{}};
    on(h.s,()=>G.act('special',i));on(h.m,()=>G.act('transform',i));on(h.h,()=>G.act('heavy',i));on(h.x,()=>G.act('super',i));
    d.querySelectorAll('.spBuy [data-u]').forEach(b=>on(b,()=>doBuy(b.dataset.u,i)));
    d.querySelectorAll('.spBuy [data-l]').forEach(b=>on(b,()=>{lanes[i]=+b.dataset.l;}));
    on(q('.spBuy .tabb'),()=>G.act('tab',i));
    q('.spBuy .upg').addEventListener('pointerdown',e=>{const b=e.target.closest('[data-g]');if(!b)return;e.preventDefault();e.stopPropagation();G.initAudio();upgClick(b.dataset.g,i);});
    SP.push(h);
  }
})();
function setText(el,t){if(el.textContent!==t)el.textContent=t;}
function setupBuyPanel(){
  const sel='[data-u]';
  const conf=b=>{const u=b.dataset.u;const ok=u in COST&&(u==='outpost'?!gdd():MAP.units.includes(u));b.style.display=ok?'':'none';const i=b.querySelector('i');if(i&&ok)i.textContent=COST[u];};
  buyEl.querySelectorAll(sel).forEach(conf);SP.forEach(h=>h.buy.querySelectorAll(sel).forEach(conf));
}
$('upgRow').addEventListener('pointerdown',e=>{const b=e.target.closest('[data-g]');if(!b)return;e.preventDefault();e.stopPropagation();G.initAudio();upgClick(b.dataset.g,0);});
G.btn('bTab',()=>G.act('tab',0));
function upgClick(k,who){
  if(state!=='play')return;const team=split()?who:myTeam;
  if(auth())doUpgrade(team,k);else G.Net.send({t:'upg',k});
}
function renderUpg(container,tabBtn,team){
  const opts=upgOptions(team)||[],pts=points[team];
  const key=opts.map(o=>o.k+o.sub+o.cost+(pts>=o.cost)+o.max).join('|');
  if(container._key!==key){container._key=key;
    container.innerHTML=opts.length?opts.map((o,i)=>`<button class="ug${o.max?' max':pts<o.cost?' off':''}" data-g="${o.k}" data-pad="${['▲','▶','▼','◀'][i]||''}">${o.label}<small>${o.sub}</small><i>${o.max?'MAX':o.cost}</i></button>`).join(''):'<span class="note" style="margin:auto 6px">Rien à améliorer ici</span>';}
  const t=tabs[split()?team:0]==='upg'?'◂ UNI-<br>TÉS':'AMÉLIO-<br>RER ▸';if(tabBtn&&tabBtn.innerHTML!==t)tabBtn.innerHTML=t;
}
function buyMode(team){const p=pilots[team];return canBuyAt(team,p)?'units':(p.alive&&padAt(p))?'pad':'';}
/* à 3 et 4 joueurs, G / C / D désignent l'adversaire visé (nom et couleur) au lieu de la voie */
function laneButtons(){
  const L=ffa()?foeOrder(myTeam):null;
  buyEl.querySelectorAll('[data-l]').forEach(b=>{const i=+b.dataset.l,f=L&&L[i];
    b.style.display=L&&f===undefined?'none':'';setText(b,L?(f===undefined?'':TEAM[f].name):['◀ G','C','D ▶'][i]);
    b.style.boxShadow=L&&f!==undefined?`inset 0 0 0 3px ${TEAM[f].css}`:'';b.classList.toggle('off',!!L&&f!==undefined&&out[f]);});
  buyEl.classList.toggle('ffa',!!L);
  if(L&&(L[lane]===undefined||out[L[lane]])){const k=L.findIndex(f=>!out[f]);if(k>=0)lane=k;}
}
function markBuy(container,team,ln){
  const pts=points[team],at=canBuyAt(team,pilots[team]);
  container.querySelectorAll('[data-u]').forEach(b=>{const u=b.dataset.u,c=u in COST?(u==='outpost'?COST[u]:costAt(team,u,at)):999;b.classList.toggle('off',pts<c||!!blocked(team,u,at));
    const i=b.querySelector('i'),tx=u==='gun'&&at?`${c} · ${gunsAt(team,homeOf(at))}/${gunCap(at)}`:String(c);if(i&&u in COST&&i.textContent!==tx)i.textContent=tx;});
  container.querySelectorAll('[data-l]').forEach(b=>b.classList.toggle('sel',+b.dataset.l===ln));
}
function refreshBuy(){
  const cls=(m,t)=>(m?' show '+m:'')+(UPG?'':' noupg')+(m==='units'&&UPG&&t==='upg'?' tabUpg':'');
  if(split()){SP.forEach((h,i)=>{const m=buyMode(i),c='spBuy'+cls(m,tabs[i]);if(c!==h.shown){h.shown=c;h.buy.className=c;}
    if(m){markBuy(h.buy,i,lanes[i]);if(UPG&&tabs[i]==='upg')renderUpg(h.buy.querySelector('.upg'),h.buy.querySelector('.tabb'),i);else renderUpg({},h.buy.querySelector('.tabb'),i);}});return;}
  const mode=buyMode(myTeam),c=cls(mode,tabs[0]).trim();
  if(c!==buyShown){buyShown=c;buyEl.className=c;}
  if(mode){laneButtons();markBuy(buyEl,myTeam,lane);if(UPG&&tabs[0]==='upg')renderUpg($('upgRow'),$('bTab'),myTeam);else renderUpg({},$('bTab'),myTeam);}
}
buyEl.querySelectorAll('[data-u]').forEach(b=>G.btn(b.id,()=>doBuy(b.dataset.u,0)));
buyEl.querySelectorAll('[data-l]').forEach(b=>G.btn(b.id,()=>{if(b.classList.contains('off'))return;lane=+b.dataset.l;if(!ffa())G.store.set('cops_lane',lane);refreshBuy();}));
function doBuy(u,who){
  if(state!=='play')return;
  const team=split()?who:myTeam,ln=split()?lanes[who]:lane;
  if(!buyMode(team))return;
  if(points[team]<(u==='outpost'?COST[u]:costAt(team,u,canBuyAt(team,pilots[team])))){G.sfx.deny();G.message((split()?TEAM[team].name+' : ':'')+'POINTS INSUFFISANTS',1.4,'#ff8a8a');return;}
  {const no=blocked(team,u,canBuyAt(team,pilots[team]));if(no){announce('nop',team,no);return;}}
  if(auth())buy(team,u,ln);else G.Net.send({t:'buy',u,l:ln});
}
function drawMini(canvas,flip,me){
  const c=canvas.getContext('2d'),M2=(x,z)=>mm(x,z,flip);c.drawImage(caches[MAP.id].miniBg[flip?1:0],0,0);
  if(VAR==='assault')for(const q of MAP.zones||[{t:0,x0:-MAP.XB,x1:MAP.XB,z0:0,z1:MAP.ZB},{t:1,x0:-MAP.XB,x1:MAP.XB,z0:-MAP.ZB,z1:0}]){ // territoires
    const a=M2(q.x0,q.z0),b=M2(q.x1,q.z1);c.globalAlpha=out[q.t]?0.06:0.22;c.fillStyle=TEAM[q.t].css;c.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));c.globalAlpha=1;}
  for(const t of TE){if(out[t])continue;const B=MAP.base,s=sgn(t),ox=ofx(t),a=M2(ox+B.x0,(s>0?B.zn:-B.zf)),b=M2(ox+B.x1,(s>0?B.zf:-B.zn));c.strokeStyle=TEAM[t].css;c.lineWidth=1.5;c.strokeRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));}
  for(const t of turrets){if(!t.alive)continue;const q=M2(t.pos.x,t.pos.z);c.fillStyle=!tActive(t)?'#666':t.owner<0?'#d8d090':TEAM[t.owner].css;c.fillRect(q.x-1.5,q.y-1.5,3,3);}
  const blink=(clock*4|0)%2;
  for(const o of outposts){const q=M2(o.pos.x,o.pos.z);c.strokeStyle=o.capT>=0&&blink?TEAM[o.capT].css:o.owner<0?'#d8d090':TEAM[o.owner].css;c.lineWidth=1;c.strokeRect(q.x-3.5,q.y-3.5,7,7);if(o.owner>=0){c.fillStyle=TEAM[o.owner].css;c.fillRect(q.x-2,q.y-2,4,4);}}
  for(const w of powers)if(w.type&&blink){const q=M2(w.pos.x,w.pos.z);c.fillStyle='#'+PW[w.type].col.toString(16).padStart(6,'0');c.fillRect(q.x-1.5,q.y-1.5,3,3);}
  if(VAR==='koth'){const H=hillPos(),q=M2(H.x,H.z);c.strokeStyle=hill.own>=0?TEAM[hill.own].css:'#fff';c.lineWidth=2;c.beginPath();c.arc(q.x,q.y,5,0,6.3);c.stroke();}
  if(VAR==='race'){const T=track();c.strokeStyle='rgba(255,224,96,.7)';c.lineWidth=1.5;c.beginPath();T.concat([T[0]]).forEach((o,i)=>{const q=M2(o.x,o.z);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y);});c.stroke();}
  for(const o of live.portals){if(VAR==='race')break;const q=M2(o.x,o.z);c.fillStyle='#'+o.col.toString(16).padStart(6,'0');c.beginPath();c.arc(q.x,q.y,2.5,0,6.3);c.fill();}
  if(drop){const q=M2(drop.x,drop.z);c.fillStyle=blink?'#ffe060':'#fff';c.fillRect(q.x-3,q.y-3,6,6);}
  for(const u of units){if(u.dead)continue;const q=M2(u.pos.x,u.pos.z),s=u.type==='dread'||u.type==='fort'?4:2.5;c.fillStyle=TEAM[u.team].css;c.fillRect(q.x-s/2,q.y-s/2,s,s);}
  for(const p of pilots){if(!p.alive)continue;const q=M2(p.pos.x,p.pos.z);G.drawMiniPlayer(c,q.x,q.y,(p.mode==='car'?p.carA:p.legA)+(flip?Math.PI:0),p.team===me?'#fff':TEAM[p.team].css);}
}
function objective(team){
  const me=pilots[team];
  if(out[team]){const w=watched();return `ÉLIMINÉ — TU REGARDES ${w?names[w.team]||TEAM[w.team].name:''}`;}
  if(!me.alive)return `RÉAPPARITION DANS ${Math.max(1,Math.ceil(respawnT[team]))}…`;
  if(VAR==='koth'){const H=hillPos(),inz=Math.hypot(me.pos.x-H.x,me.pos.z-H.z)<HILL_R;return `COLLINE ${Math.floor(hill.sc[0])} – ${Math.floor(hill.sc[1])} · ${inz?(hill.own===-2?'ZONE CONTESTÉE':hill.own===team?'TU TIENS LA ZONE':'CAPTURE…'):'REJOINS LA ZONE'} · DÉPLACEMENT ${Math.ceil(hill.t)}s`;}
  if(VAR==='surv'){const n=units.filter(u=>!u.dead&&u.team===2).length+(role==='client'?surv.qn||0:surv.q.length);return surv.brk>0&&surv.wave?`VAGUE ${surv.wave} REPOUSSÉE · SUIVANTE DANS ${Math.ceil(surv.brk)} s · VIES ${surv.lives}`:surv.wave?`VAGUE ${surv.wave} · ${n} ENNEMI${n>1?'S':''} · VIES ${surv.lives} · SCORE ${surv.score}`:'PRÉPAREZ-VOUS…';}
  if(VAR==='race'){const N=track().length;if(race.t>0)return 'DÉPART IMMINENT…';return `TOUR ${Math.min(race.laps,Math.floor(race.prog[team]/N)+1)}/${race.laps} · ${raceRank(team)===1?'1er':'2e'} · PASSAGE ${(race.prog[team]%N)+1}/${N}`;}
  let buff='';if(me.shieldT>0)buff+=`BOUCLIER ${Math.ceil(me.shieldT)}s · `;if(me.powerT>0)buff+=`SURPUISSANCE ${Math.ceil(me.powerT)}s · `;if(me.dmgT>0)buff+=`DÉGÂTS ×2 ${Math.ceil(me.dmgT)}s · `;if(me.infT>0)buff+=`MUNITIONS ∞ ${Math.ceil(me.infT)}s · `;
  if(gdd()){
    const o=outposts.find(o=>Math.hypot(o.pos.x-me.pos.x,o.pos.z-me.pos.z)<o.zr);
    if(o&&o.owner!==team)return buff+(o.capT===team?`CAPTURE : ${Math.round(o.capP*100)} %`:'ZONE CONTESTÉE');
    if(ffa()){const L=others(team),v=L.find(t=>hqVulnerable(hqs[t]));return buff+(v!==undefined?`QG ${TEAM[v].name} VULNÉRABLE !`:`DÉTRUIS LES QG ADVERSES · ${L.length} RESTANT${L.length>1?'S':''}`);}
    return buff+(hqVulnerable(hqs[1-team])?`QG ${TEAM[1-team].name} VULNÉRABLE !`:`DÉTRUIS LE QG ${TEAM[1-team].name}`);
  }
  return buff+`AMÈNE UN TANK DANS LA BASE ${TEAM[1-team].name}`;
}
/* joueur éliminé : la caméra suit un pilote encore en jeu */
let watchT=-1;
function watched(){if(watchT<0||out[watchT]||!pilots[watchT]){const k=TE.find(t=>!out[t]);watchT=k===undefined?-1:k;}return watchT<0?null:pilots[watchT];}
/* barres de QG à 3 et 4 joueurs : une par joueur, avec son pseudo */
function hqBarsN(){
  const el=$('hqBarsN');el.style.display=ffa()?'flex':'none';if(!ffa()){el._k='';return;}
  const k=TE.map(t=>names[t]).join('|');if(el._k!==k){el._k=k;el.innerHTML='';TE.forEach(t=>{const d=document.createElement('div'),n=document.createElement('span'),b=document.createElement('div'),i=document.createElement('i');
    n.textContent=(t===myTeam?'★ ':'')+(names[t]||TEAM[t].name);n.style.color=TEAM[t].css;b.className='bar';i.style.background=TEAM[t].css;b.appendChild(i);d.append(n,b);el.appendChild(d);});}
  TE.forEach((t,j)=>{const d=el.children[j];d.classList.toggle('out',out[t]);d.lastChild.firstChild.style.width=(hqs[t].hp/hqs[t].maxHp*100).toFixed(1)+'%';});
}
const secLabel=p=>(G.SEC[p.sec]||G.SEC.missile).name+(gdd()?` ×${p.ammoM}`:'');
function hudSplit(){
  SP.forEach((h,i)=>showUpgInfo(h.upg,i));
  SP.forEach((h,i)=>{
    const p=pilots[i];
    h.hp.style.width=(Math.max(0,p.hp)/p.maxHp*100).toFixed(0)+'%';h.hp.parentNode.classList.toggle('low',p.hp<30);
    h.heatW.style.display=p.heatOn?'block':'none';if(p.heatOn){h.heat.style.width=(p.heat*100).toFixed(0)+'%';h.heatW.classList.toggle('hot',p.hot);}
    setText(h.pts,String(Math.floor(points[i])));setText(h.inc,incomeTxt(i));setText(h.u,`${ulive(i)}/${MAXU} unités${queued[i]?' +'+queued[i]:''}`);
    setText(h.obj,objective(i));
    setText(h.s,p.mode==='car'?'TURBO':secLabel(p));
    h.s.style.setProperty('--p',(p.mode==='car'?1-Math.max(0,p.boostCd)/3:1-Math.max(0,p.missCd)/(p.missMax||5)).toFixed(2));
    h.m.style.setProperty('--p',(1-Math.max(0,p.transT)/0.6).toFixed(2));
    h.x.style.setProperty('--p',(sup[i]/100).toFixed(2));h.x.classList.toggle('full',sup[i]>=100&&p.alive);
    h.h.style.display=gdd()?'flex':'none';if(gdd())setText(h.h,`MINE ×${p.ammoH}`);
    if(p.hp<(h.lastHp||100)-0.5){h.dmg.style.opacity=0.85;setTimeout(()=>h.dmg.style.opacity=0,120);}h.lastHp=p.hp;
    drawMini(h.mini,flipT(i),i);
  });
}
function showEnd(){award();endScreen();G.Prog.renderEnd();}
function endScreen(){
  G.playing=false;G.music(false);G.resetSticks();buyEl.className='';buyShown=null;SP.forEach(h=>{h.shown=null;h.buy.className='spBuy';});
  const pts=points[myTeam];
  if(winner===-2){G.showEnd('ADVERSAIRE DÉCONNECTÉ',false,'La partie est interrompue.',[{label:'MENU',fn:()=>leave()}]);return;}
  if(VAR==='surv'){const k='cops_surv_'+(role==='solo'?'solo':'duo'),b=+G.store.get(k,0)||0,rec=surv.wave>b;if(rec)G.store.set(k,surv.wave);
    const again=()=>Assault.start(role,myName,oppName,diffKey,MAP.id,loads,{upg:UPG,game:VAR});
    const btns=role==='solo'||role==='local'?[{label:'↻ REJOUER',fn:again},{label:'MENU',fn:()=>leave(),alt:true}]:role==='host'?[{label:'↻ REJOUER',fn:rematch},{label:'MENU',fn:()=>leave(),alt:true}]:[{label:'MENU',fn:()=>leave(),alt:true}];
    G.showEnd('FIN DE LA SURVIE',rec,`Vague atteinte : <b>${surv.wave}</b>${rec?' — <b style="color:#ffe060">NOUVEAU RECORD</b>':` (record : ${b})`}<br>Score : <b>${surv.score}</b> · carte : <b>${MAP.name}</b>${role==='client'?'<br><span style="color:#9fd8ff">En attente de l\'hôte…</span>':''}`,btns);
    G.say('Fin de la survie');return;}
  if(ffa()){const win=winner===myTeam,pos=rank.indexOf(myTeam)+1;
    const li=rank.map((t,i)=>{const d=document.createElement('span');d.textContent=names[t]||TEAM[t].name;return `${i+1}. <b style="color:${TEAM[t].css}">${d.innerHTML}</b>`;}).join(' &nbsp; ');
    G.showEnd(win?'VICTOIRE':'DÉFAITE',win,`${win?'Ton QG est le dernier debout !':pos?`Tu finis ${pos}e sur ${TE.length}.`:''}<br>${li}<br>Carte : <b>${MAP.name}</b>${role==='client'?'<br><span style="color:#9fd8ff">En attente d\'une revanche de l\'hôte…</span>':''}`,
      (role==='host'?[{label:'↻ REVANCHE',fn:rematch}]:[]).concat([{label:'MENU',fn:()=>leave(),alt:true}]));
    G.say(win?'Victoire':'Défaite');return;}
  const win=split()||winner===myTeam;
  const again=()=>Assault.start(role,myName,oppName,diffKey,MAP.id,loads,{upg:UPG,game:VAR});
  const btns=role==='solo'||role==='local'?[{label:'↻ REJOUER',fn:again},{label:'MENU',fn:()=>leave(),alt:true}]
    :role==='host'?[{label:'↻ REVANCHE',fn:rematch},{label:'MENU',fn:()=>leave(),alt:true}]
    :[{label:'MENU',fn:()=>leave(),alt:true}];
  const how=VAR==='koth'?`L'équipe ${TEAM[winner].name.toLowerCase()} a tenu la colline.`:VAR==='race'?`L'équipe ${TEAM[winner].name.toLowerCase()} a franchi la ligne en premier.`:gdd()?`Le QG ${TEAM[1-winner].name.toLowerCase()} a été détruit.`:split()?`Un tank ${TEAM[winner].name.toLowerCase()} a pénétré la base ${TEAM[1-winner].name.toLowerCase()}.`:`Un ${win?'de vos tanks':'tank ennemi'} a pénétré la base ${TEAM[1-winner].name.toLowerCase()}.`;
  const title=split()?`VICTOIRE ${TEAM[winner].name}`:win?'VICTOIRE':'DÉFAITE';
  G.showEnd(title,win,`${how}<br>Carte : <b>${MAP.name}</b>${split()?'':` · points restants : <b>${pts}</b>`}${role==='client'?'<br><span style="color:#9fd8ff">En attente d\'une revanche de l\'hôte…</span>':''}`,btns);
  G.say(split()?`Victoire ${TEAM[winner].name.toLowerCase()}`:win?'Victoire':'Défaite');
}
/* revanche : le salon relance avec les joueurs encore connectés (la carte suit leur nombre) */
function rematch(){G.closeOverlays();if(!G.Lobby.launch({map:MAP.id,game:VAR})){G.message('PLUS PERSONNE DANS LE SALON',2.5,'#ff8a8a');leave();}}
function leave(){const net=role==='host'||role==='client';Assault.stop();if(net)G.Net.close();G.toMenu();}
const hqEls=[$('hq0'),$('hq1')];

/* ---------- boucle ---------- */
let myName='',oppName='',loads=[null,null];
const Assault=G.Assault={
  get scene(){return scene;},
  get state(){return state;},
  get map(){return MAP;},
  start(r,me,opp,dk,mapId,ld,opts){
    useMap(G.Maps[mapId]||G.Maps.secteur);
    role=r;myTeam=r==='client'?((opts&&opts.tm)||1):0;myName=me||'';oppName=opp||'';loads=ld||[];
    G.TEAM[2].name=ffa()?'VERT':'GANG';out=each(false);rank=[];gone=[];watchT=-1;lastRxA=each(0);names=(opts&&opts.names)||[];if(TE.length<=myTeam)myTeam=1;
    units.forEach(u=>scene.remove(u.mesh));units=[];bullets.forEach(b=>scene.remove(b.mesh));bullets=[];mines.forEach(m=>scene.remove(m.mesh));mines=[];fx.clear();
    turrets.forEach((t,i)=>{G.setFlash(t.mesh,false);setOwner(t,MAP.turrets[i].team);t.hp=t.maxHp;t.alive=true;t.respawnT=0;t.head=MAP.turrets[i].team>=0&&sgn(MAP.turrets[i].team)<0?0:Math.PI;t.flash=0;});
    outposts.forEach(o=>{setOutpost(o,-1,0);o.flash=0;o.capT=-1;o.capP=0;});
    hqs.forEach(h=>{h.hp=h.maxHp;h.flash=0;G.setFlash(h.mesh,false);});
    city.lifts.forEach(L=>{L.h=L.target=L.h0;L.stopT=L.idleT=L.coolT=0;});
    spawnQ=[[],[],[],[]];spawnReady={};queued=each(0);stuckLog.length=0;
    powers.forEach(w=>{setPower(w,'');w.t=R(4,10);});
    UPG=true;tabs=['units','units']; // améliorations toujours actives
    for(const t of TE)for(const k of Object.keys(BUP))setBaseUp(t,k,0);
    turrets.forEach(t=>{if(t.base)t.maxHp=200;else if(t.link!==undefined){t.maxHp=80;t.boost=false;}t.hp=t.maxHp;});
    points=each(gdd()?30:40);nextUnitId=1;nextMineId=1;events=[];snapT=sendT=incomeT=incomeT2=0;spawnSeq=each(0);respawnT=each(0);alertT=each(0);clock=0;winner=-1;lastSnapAt=0;lastRx=0;netWait=null;sid=(opts&&opts.sid)||0;tutoHold=!!(opts&&opts.tuto);VAR=!ffa()&&['koth','race','surv'].includes(opts&&opts.game)?opts.game:'assault';surv={wave:0,q:[],spT:0,brk:4,lives:role==='solo'?2:4,score:0};hill={i:0,t:HILL_T,sc:[0,0],own:-1};race={prog:[0,0],t:VAR==='race'?4:0,laps:4,beep:4};
    turrets.forEach(t=>{const off=VAR==='race'||VAR==='surv';t.mesh.visible=!off;if(off){t.alive=false;t.respawnT=1e9;}});live.portals.forEach(o=>o.mesh.visible=VAR!=='race');
    live.barrels.forEach(b=>{b.alive=true;b.dead=false;b.hp=b.maxHp;b.mesh.visible=true;b.respawnT=0;});pilots.forEach(p=>{p.hopT=0;p.tpCd=p.padCd=0;});
    {const rr=sid?((sid*9301+49297)%233280)/233280:Math.random(),w=(opts&&opts.tuto)?'clear':(opts&&opts.weather)||(rr<0.6?'clear':rr<0.8?'night':'storm');setWeather(w);}
    gs=[{},{},{},{}];awarded=false;liveT=0;cosL=(opts&&opts.cos)||[];
    pilots.forEach((p,i)=>G.Prog.dress(p,i===myTeam||(r==='local'&&i===0)?G.Prog.cos():cosL[i]));
    kc=[0,1,2,3].map(()=>({n:0,t:-9}));streak=each(0);slowT=0;endTok++;endFocus=null;sup=each(0);drop=null;dropT=45;strikes=[];vfxL.forEach(v=>scene.remove(v.m));vfxL=[];$('netWait').style.display='none';hqHurtT=each(-99);outHurtT=[];
    pilots.forEach((p,t)=>{p.reset(ofx(t),MAP.spawnZ*sgn(t),sgn(t)>0?Math.PI:0);p.net=null;p.seq=undefined;});
    if(r==='solo')loads[1]={pri:['mg','flame','zap'][(Math.random()*3)|0],sec:['missile','mortar','torp'][(Math.random()*3)|0]};
    pilots.forEach((p,i)=>{const L=loads[i]||{pri:'mg',sec:'missile'};p.pri=L.pri;p.sec=L.sec;p.missMax=(G.SEC[p.sec]||G.SEC.missile).cd;p.ammoM=AMMO_M;p.ammoH=AMMO_H;p.refT=0;p.heatOn=false;p.dmgT=p.infT=0;});
    if(VAR==='race'){track();pilots.forEach((p,t)=>raceSpot(p,t));}
    if(VAR==='surv'){if(G.models.tank)void G.models.tank.mats[2];if(G.models.heavy)void G.models.heavy.mats[2];pilots.forEach((p,t)=>{p.pos.set(t?5:-5,0,MAP.front);p.legA=p.aimA=Math.PI;});
      if(role==='solo'){const b=pilots[1];b.alive=false;b.hp=0;respawnT[1]=1e9;b.r.group.visible=false;}}
    else pilots[1].r.group.visible=true;
    pilots[myTeam].heatOn=gdd();if(r==='solo'||r==='local')pilots[1].heatOn=gdd();
    lastHp=100;G.camFlip=flipT(myTeam);const me0=pilots[myTeam];G.camT.set(me0.pos.x,0,me0.pos.z);camT2.set(pilots[1].pos.x,0,pilots[1].pos.z);
    hostWorlds=TE.map(t=>worldFor(t,true));clientWorld=worldFor(myTeam,false);
    offNet.forEach(f=>f());offNet=[];
    if(r==='solo'){diffKey=DIFF[dk]?dk:'normal';diff=DIFF[diffKey];botReset();}
    else if(r!=='local')offNet=[G.Net.on('message',onMessage),G.Net.on('peerLeft',ev=>{if(role==='client'){onPeerLeft();return;}const t=peerOf.indexOf(ev.id);if(t>0){if(ffa())dropPeer(t);else onPeerLeft();}})];
    state='play';G.active=Assault;G.playing=true;G.showGame(true);G.setTheme(MAP.id);G.music(true);
    G.split=split();lane=ffa()?Math.min(1,TE.length-2):+G.store.get('cops_lane',1)||0;lanes=[lane,1];
    warmUp();
    $('hud').classList.toggle('split',split());document.body.classList.toggle('split',split());$('splitHud').style.display=split()?'block':'none';
    ['btnSpecial','btnMode','btnSuper'].forEach(id=>$(id).style.display=split()?'none':'flex');
    $('ghL').style.display=$('ghR').style.display='none';
    $('ptsWrap').style.display=split()?'none':'block';
    setupBuyPanel();
    $('btnHeavy').style.display=gdd()&&!split()?'flex':'none';$('hqBars').style.display=!ffa()&&(gdd()||VAR!=='assault')?'block':'none';hqBarsN();laneButtons();
    if(VAR==='surv')$('hqBars').style.display='none';
    {const sp=document.querySelectorAll('#hqBars span'),w=VAR==='koth'?'COLLINE ':VAR==='race'?'COURSE ':'QG ';sp[0].textContent=w+'BLEU';sp[1].textContent=w+'ROUGE';}
    $('ptsWrap').style.display=split()||VAR==='race'||VAR==='surv'?'none':'block';$('btnMode').style.opacity=VAR==='race'?0.35:1;
    if(VAR!=='assault')setTimeout(()=>{if(state==='play')G.message(VAR==='koth'?'ROI DE LA COLLINE : TIENS LA ZONE (100 PTS)':VAR==='surv'?(role==='solo'?'SURVIE : TIENS LE PLUS LONGTEMPS POSSIBLE':'SURVIE : ENSEMBLE CONTRE LE GANG'):`COURSE : ${race.laps} TOURS EN HOVERCAR`,3,'#ffe060');},VAR==='race'?200:2800);
    G.message(split()?`${MAP.name} — J1 BLEU contre J2 ROUGE`:ffa()?`${MAP.name} — CHACUN POUR SOI`:`${MAP.name} — ÉQUIPE ${TEAM[myTeam].name}`,3,split()?'#fff':TEAM[myTeam].css);
    if(weather!=='clear')setTimeout(()=>{if(state==='play')G.message(weather==='night'?'OPÉRATION DE NUIT':'ALERTE TEMPÊTE',2.4,'#9fd8ff');},5400);
    if(r==='solo'&&tutoHold){setTimeout(()=>{if(state==='play')G.message('DIDACTICIEL',2.5,'#ffe060');},2600);G.say('Didacticiel. Suis les consignes.');}
    else if(r==='solo'&&VAR==='assault'){setTimeout(()=>{if(state==='play')G.message(`CAPITAINE ORAGE · ${diff.name}`,2.5,TEAM[1].css);},2600);G.say('Capitaine Orage entre en scène.');}else G.say('Assaut de secteur. Bonne chance.');
  },
  /* identifiants réseau des invités, dans l'ordre des équipes (1, 2, 3) */
  setPeers(ids){peerOf=[null,...ids];},
  release(){tutoHold=false;},get tutoHold(){return tutoHold;},
  get debug(){return {TE,get gs(){return gs;},ucount,gunsAt,get out(){return out;},get rank(){return rank;},get gone(){return gone;},foeOrder,eliminate,pathToFoe,get myTeam(){return myTeam;},makeUnit,setDrop,get surv(){return surv;},survSpawn,get hill(){return hill;},get race(){return race;},track,hillList,get VAR(){return VAR;},live,get weather(){return weather;},setWeather,get sup(){return sup;},get drop(){return drop;},set dropT(v){dropT=v;},strikes,doSuper,netLost,get netWait(){return netWait;},fx,fireSecondary,up,setBaseUp,setOutLvl,setOutpost,city,merged:caches[MAP.id]&&caches[MAP.id].merged,stuckLog,spawnQ,bullets,units,turrets,outposts,pilots,points,role,buy,hurt,bot,hqs,mines,powers,map:MAP,step:dt=>Assault.update(dt)};},
  stop(){if(state==='play'&&!awarded&&!tutoHold){if(out[myTeam])award();else{awarded=true;G.Prog.keep(myStats());}} // éliminé puis parti : ses gains sont comptés
    state='off';endTok++;slowT=0;$('btnSuper').style.display='none';netWait=null;$('netWait').style.display='none';[$('upgInfo'),...SP.map(h=>h.upg)].forEach(el=>{el._h=null;el.style.display='none';});G.playing=false;G.music(false);offNet.forEach(f=>f());offNet=[];G.camFlip=false;G.split=false;buyEl.className='';buyShown=null;
    $('hqBarsN').style.display='none';$('ptsWrap').style.display='none';$('hud').classList.remove('split');document.body.classList.remove('split');$('splitHud').style.display='none';G.renderer.setScissorTest(false);},
  action(a,who){
    if(a==='pause'||(a==='hidden'&&(role==='solo'||role==='local'))){if(state==='play')G.pause(role==='solo'||role==='local',leave);return;}
    if(state!=='play')return;
    const team=split()?(who||0):myTeam,p=pilots[team];
    if(a==='tab'){if(UPG){const i=split()?team:0;tabs[i]=tabs[i]==='upg'?'units':'upg';}return;}
    if(a.startsWith('buy:')&&UPG&&tabs[split()?team:0]==='upg'){const opts=upgOptions(team)||[],o=opts[['tank','gun','dread','fort'].indexOf(a.slice(4))];if(o&&!o.max)upgClick(o.k,team);return;}
    if(a.startsWith('lane:')){if(split())lanes[team]=(lanes[team]+3+(+a.slice(5)))%3;else if(ffa()){const L=foeOrder(myTeam),n=L.length,d=+a.slice(5);for(let k=0;k<n;k++){lane=(lane+n+d)%n;if(!out[L[lane]])break;}}else{lane=(lane+3+(+a.slice(5)))%3;G.store.set('cops_lane',lane);}return;}
    if(a.startsWith('buy:')){let u=a.slice(4);if(padAt(p)&&!canBuyAt(team,p))u='outpost'; // sur un emplacement libre : n'importe quelle direction construit l'avant-poste
      else if(!MAP.units.includes(u))return;doBuy(u,team);return;}
    if(!p.alive)return;
    if(a==='transform'){if(VAR!=='race')p.transform(fx);}
    else if(a==='super'){if(sup[team]<100)return;if(auth())doSuper(p);else{sup[team]=0;G.Net.send({t:'act',a:'sup'});}}
    else if(a==='special'){
      if(p.mode==='car'){p.boost();return;}
      if(p.missCd>0)return;
      if(gdd()&&p.ammoM<=0&&!(p.infT>0)){announce('nop',team,'ammo');return;}
      p.missCd=p.infT>0?p.missMax*0.4:p.missMax;
      if(auth())fireSecondary(p);else{G.sfx.missile();G.Net.send({t:'act',a:'sp'});}
    }else if(a==='heavy'&&gdd()){
      if(p.ammoH<=0&&!(p.infT>0)){announce('nop',team,'ammo');return;}
      if(auth()){if(!dropMine(p))announce('nop',team,'ammo');}else{G.sfx.buy();G.Net.send({t:'act',a:'heavy'});}
    }
  },
  render(){
    const R2=G.renderer;
    if(!split()){R2.render(scene,G.camera);return;}
    const w=innerWidth,h=innerHeight;
    [G.camera,cam2].forEach((c,i)=>{c.aspect=(w/2)/h;c.fov=58;c.updateProjectionMatrix();G.view(i*w/2,0,w/2,h);
      for(const t of turrets.concat(pilots))if(t.bar)t.bar.quaternion.copy(c.quaternion);for(const u of units)if(u.bar)u.bar.quaternion.copy(c.quaternion);
      for(const o of outposts)if(o.bar)o.bar.quaternion.copy(c.quaternion);for(const q of hqs)q.bar.quaternion.copy(c.quaternion);
      R2.render(scene,c);});
    G.viewReset();
  },
  update(dt){
    if(state==='off')return;
    if(slowT>0){slowT-=dt;dt*=0.3;}
    if(state==='play'&&race.t>0)race.t-=dt;
    clock+=dt;fx.update(dt);if(MAP.tick)MAP.tick(dt);updateVfx(dt);
    if(state!=='play'){if(endFocus&&state==='end'){if(Math.random()<dt*12)fx.explode(endFocus.x+R(-7,7),R(2,10),endFocus.z+R(-7,7),R(1.5,3.2));if(!split())G.followCam(endFocus.x,endFocus.z,dt*0.5,false);}return;}
    if(netWait){netTick(dt);return;} // partie en pause pendant la reconnexion
    const host=auth(),me=pilots[myTeam];
    if(split()){
      for(const i of[0,1]){const p=pilots[i];if(p.alive&&!(VAR==='race'&&race.t>0))p.control(dt,G.readPlayer(i,flipT(i)),hostWorlds[i]);}
    }else{
      const inp=G.readInput(me.pos.x,me.pos.z);
      if(me.alive&&!(VAR==='race'&&race.t>0))me.control(dt,inp,host?hostWorlds[0]:clientWorld);
    }
    if(role==='host'||role==='client')for(const p of pilots)if(p!==me)smoothRemote(p,dt);
    if(host){
      if(role==='solo'&&!tutoHold)botUpdate(dt);
      else if(role==='host')for(let t=1;t<pilots.length;t++){const p1=pilots[t];
        p1.inv-=dt;p1.missCd-=dt;p1.transT-=dt;p1.shieldT-=dt;p1.powerT-=dt;if(!p1.alive)continue;p1.gun(dt,hostWorlds[t]);
        if(p1.boostT>0)for(const s of solidsFor(t)){const k='r'+t+'_'+p1.boostId;if(s.rammable&&!s.dead&&s.rammed!==k&&Math.hypot(s.pos.x-p1.pos.x,s.pos.z-p1.pos.z)<s.r+p1.radius+0.4){s.rammed=k;hurt(s,45,t,'ram');}}}
      updateDropHost(dt);updateStrikesHost(dt);updateLiveHost(dt);
      for(const t of TE){const p=pilots[t];p.dmgT=(p.dmgT||0)-dt;p.infT=(p.infT||0)-dt;
        if(!p.alive){respawnT[t]-=dt;if(respawnT[t]<=0){spawnSeq[t]++;p.reset(ofx(t),MAP.spawnZ*sgn(t),sgn(t)>0?Math.PI:0);if(VAR==='race')raceSpot(p,t);else if(VAR==='surv')survSpot(p,t);p.net=null;p.ammoM=AMMO_M;p.ammoH=AMMO_H;p.heatOn=t===myTeam||role==='solo'||role==='local'?gdd():false;
          if(t===1&&role==='solo'){const bt=bot.buyT,q=bot.queue,od=bot.order;botReset();bot.buyT=bt;bot.queue=q;bot.order=od;}
          if(t===myTeam){lastHp=100;G.camT.set(p.pos.x,0,p.pos.z);}if(t===1&&split())camT2.set(p.pos.x,0,p.pos.z);}}
        else{const at=canBuyAt(t,p);
          if(at){const mt=at.where==='base'?1+0.5*up[t].maint:(at.o.spec==='bastion'?1.6:at.o.lvl>=2?1.3:1);
            p.hp=Math.min(p.maxHp,p.hp+(at.where==='base'?12:8)*mt*dt);
            if(gdd()){p.refT+=dt*mt;if(p.refT>=(at.where==='base'?2:3.5)){p.refT=0;if(p.ammoM<AMMO_M)p.ammoM++;else if(p.ammoH<AMMO_H)p.ammoH++;}}}}
        alertT[t]-=dt;
        if(VAR!=='surv'&&alertT[t]<=0&&!out[t]&&(pilots.some(q=>q.team!==t&&q.alive&&inBase(t,q.pos.x,q.pos.z,12))||units.some(u=>!u.dead&&u.team!==t&&inBase(t,u.pos.x,u.pos.z,14)))){alertT[t]=12;announce('base',t);}
      }
      if(!split()){if(me.alive&&me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;}
      updateSpawnQ();updateUnitsHost(dt);if(state!=='play')return;
      updateTurretsHost(dt);updatePowersHost(dt);
      if(VAR==='koth')updateHillHost(dt);else if(VAR==='race')updateRaceHost(dt);else if(VAR==='surv')updateSurvHost(dt);if(state!=='play')return;
      if(gdd()){if(VAR!=='race'&&VAR!=='surv')updateCaptureHost(dt);updateMinesHost(dt);if(state!=='play')return;
        incomeT+=dt;if(incomeT>=1){incomeT-=1;for(const t of TE){if(out[t])continue;const n=1+outposts.filter(o=>o.owner===t).length+outposts.filter(o=>o.owner===t&&o.spec==='relay').length;points[t]+=t===1&&role==='solo'?n*diff.inc:n;}}}
      else{
        incomeT+=dt;if(incomeT>=2){incomeT-=2;for(const t of TE){if(out[t])continue;const n=1+outposts.filter(o=>o.owner===t&&o.spec==='relay').length;points[t]+=t===1&&role==='solo'?n*diff.inc:n;}}
        incomeT2+=dt;if(incomeT2>=5){incomeT2-=5;for(const t of turrets)if(!t.base&&t.owner>=0&&t.alive)points[t.owner]++;}}
      if(role==='host'){snapT+=dt;if(snapT>=SNAP){snapT=0;if(ffa())G.Net.send(packSnap());else G.Net.send(packSnap(),peerOf[1]);}}
    }else{
      for(const u of units){if(!u.net)continue;const k=Math.min(1,dt*10);u.pos.x+=(u.net.x-u.pos.x)*k;u.pos.z+=(u.net.z-u.pos.z)*k;u.head=angLerp(u.head,u.net.h,dt*10);u.aux=angLerp(u.aux,u.net.aux,dt*10);
        if(u.flash>0){u.flash-=dt;if(u.flash<=0)G.setFlash(u.mesh,false);}}
      for(const t of turrets)if(t.flash>0){t.flash-=dt;if(t.flash<=0)G.setFlash(t.mesh,false);}
      for(const o of outposts)if(o.flash>0){o.flash-=dt;if(o.flash<=0)G.setFlash(o.mesh,false);}
      for(const h of hqs)if(h.flash>0){h.flash-=dt;if(h.flash<=0)G.setFlash(h.mesh,false);}
      sendT+=dt;if(sendT>=SEND){sendT=0;sendState();}
    }
    // poses et rendu
    updateLifts(dt);
    updateLivePilots(dt);updateWeather(dt);hillVis();raceVis(dt);
    if(VAR==='race')for(const p of pilots)if(p.alive)forceCar(p);
    for(const p of pilots){if(!p.alive&&p.gy)p.gy=0;p.pose(dt,fx,clock);if(p.hopT>0){p.hopT-=dt;p.mesh.position.y+=Math.sin(Math.max(0,p.hopT)/0.7*Math.PI)*2.6;}setBar(p,undefined,p.alive);}
    for(const o of live.portals){o.ring.rotation.z+=dt*2;o.disc.material.opacity=0.35+Math.sin(clock*4)*0.15;}
    for(const o of live.pads){const k=(clock*2)%1;o.chev.children.forEach((c,i)=>c.material.opacity=0.4+0.6*(((k*3+i)%3)<1?1:0));}
    for(const u of units){
      if(u.dead)continue;u.t+=host?0:dt;
      {const g=city.groundAt(u.pos.x,u.pos.z);u.gy=u.gy===undefined||!ST[u.type].air?g:u.gy+(g-u.gy)*Math.min(1,dt*2);}
      if(u.tur)u.tur.rotation.y=u.aux;
      if(u.rot){if(u.type==='fort')u.rot.children.forEach(r=>r.rotation.y+=dt*14);else u.rot.rotation.y+=dt*25;}
      if(u.trot)u.trot.rotation.x+=dt*30;
      if(u.hov){u.hov.position.y=(u.type==='dread'?1:0.7)+Math.sin(u.t*3)*0.12;u.hov.rotation.z=Math.sin(u.t*1.7)*0.03;}
      if(u.body){u.body.position.y=Math.sin(u.t*2)*0.3;u.shadow.position.y=-u.y+0.06;}
      if(!host&&u.rise>0)u.rise-=dt;
      const ro=u.rise>0?u.riseFrom*(u.rise/u.riseMax):0;
      u.mesh.rotation.y=u.head;u.mesh.position.set(u.pos.x,u.gy+u.y+ro,u.pos.z);setBar(u);
      if((u.age=(u.age||0)+dt)<0.6){const k=u.age/0.6,sc=1+Math.sin(k*Math.PI*2.5)*(1-k)*0.35;u.mesh.scale.set(sc*(u.sz||1),(2-sc)*(u.sz||1),sc*(u.sz||1));}else if(u.mesh.scale.x!==(u.sz||1))u.mesh.scale.setScalar(u.sz||1); // apparition élastique
    }
    for(const t of turrets){const act=tActive(t);t.headM.visible=t.alive;if(t.kick>0){t.kick=Math.max(0,t.kick-dt*7);t.brl.position.z=(t.base?1.12:0.9)-t.kick*0.4;}t.headM.rotation.y=t.head;t.headM.position.y=act?t.headY:t.headY-0.5;setBar(t,undefined,act&&t.hp<t.maxHp);}
    for(const o of outposts){o.lamp.visible=o.capT>=0&&o.capP>0?((clock*6)|0)%2===0:true;if(gdd())setBar(o,o.capP,o.capT>=0&&o.capP>0);else setBar(o);if(gdd()&&o.capT>=0)o.barFg.material=ds(TEAM[o.capT].neon);}
    for(const h of hqs){const v=hqVulnerable(h);h.shield.visible=!v;setBar(h,undefined,true);h.core.visible=h.hp>0&&((clock*(v?6:1.5))|0)%2===0;}
    for(const m of mines)m.lamp.visible=((clock*3)|0)%2===0;
    setDrop(drop);if(drop&&caches[MAP.id].drop)caches[MAP.id].drop.userData.crate.rotation.y+=dt*(drop.t>0?1.5:0.6);
    for(const b of caches[MAP.id].bays){if(b.openT>0)b.openT-=dt;const k=b.openT>0.6?Math.min(1,(3-b.openT)*2.5):Math.max(0,b.openT/0.6);b.door.position.y=k*3.6;}
    for(const o of outposts){const d=specOf(o).door;if(!d)continue;if(o.hatchT>0)o.hatchT-=dt;const k=o.hatchT>0.6?Math.min(1,(3-o.hatchT)*2.5):Math.max(0,o.hatchT/0.6);d.position.y=(specOf(o).h||0)+k*4.2;}
    if((frameN=(frameN+1)%10)===0){upVis();}if(frameN===0)for(const o of [...outposts,...powers,...turrets])if(o.gy>0.3)G.raise(o.mesh);
    for(const w of powers)if(w.type){const ic=w.icons[w.type];ic.rotation.y+=dt*2.5;ic.position.y=1.8+Math.sin(clock*3+w.i)*0.3;}
    updateBullets(dt);
    const views=split()?[0,1]:[myTeam];
    views.forEach((t,k)=>{const p=pilots[t],rt=reticles[k];
      const hk=rt.userData.hit||0;if(hk>0)rt.userData.hit=hk-dt;rt.material=hk>0?M.white:M.yellow;
      if(p.lock&&p.alive){const L=p.lock;rt.visible=true;rt.position.set(L.pos.x,(L.y||0)+(L.gy||0)+0.15,L.pos.z);rt.rotation.z+=dt*4;const s=Math.min(4,radOf(L)/1.6)*(1+Math.max(0,hk)*2.5);rt.scale.set(s,s,1);}else rt.visible=false;});
    if(!split())reticles[1].visible=false;
    const seen=out[myTeam]&&watched()||me; // éliminé : la caméra suit un adversaire
    for(const t of TE)if(out[t]&&Math.random()<dt*4)fx.spawn(hqs[t].pos.x+R(-4,4),7,hqs[t].pos.z+R(-2,2),R(-1,1),5,R(-1,1),1.4,0x3a3440,1.6,false); // QG détruit : fumée
    G.listener.x=seen.pos.x;G.listener.z=seen.pos.z;
    const look=p=>{const car=p.mode==='car';return [p.pos.x+(car?p.vel.x*0.3:Math.sin(p.aimA)*3),p.pos.z+(car?p.vel.z*0.3:Math.cos(p.aimA)*3)];};
    if(split()){
      city.occlusion(0,0,[{x:pilots[0].pos.x,z:pilots[0].pos.z,flip:false},{x:pilots[1].pos.x,z:pilots[1].pos.z,flip:flipT(1)}]);
      const off={y:G.camOff.y+6,z:G.camOff.z+4};G.shake*=Math.exp(-6*dt);
      const a=look(pilots[0]),b=look(pilots[1]);G.follow(G.camera,G.camT,a[0],a[1],dt,false,false,off,pilots[0].gy);G.follow(cam2,camT2,b[0],b[1],dt,false,flipT(1),off,pilots[1].gy);
      hudSplit();
    }else{
      city.occlusion(seen.pos.x,seen.pos.z);
      const a=look(seen);G.followCam(a[0],a[1],dt,false,seen.gy);
      G.hudPilot(me,`${TEAM[myTeam].name} · ${ulive(myTeam)}/${MAXU} UNITÉS${queued[myTeam]?` · ${queued[myTeam]} EN FILE`:''}`,objective(myTeam));
      if(me.mode==='mech'){const t=secLabel(me);if(G.hud.special.textContent!==t)G.hud.special.textContent=t;}
      {const sb=$('btnSuper');sb.style.setProperty('--p',(sup[myTeam]/100).toFixed(2));sb.classList.toggle('full',sup[myTeam]>=100&&me.alive);}
      if(gdd()){const ht=`MINE ×${me.ammoH}`;if($('btnHeavy').textContent!==ht)$('btnHeavy').textContent=ht;}
      ptsEl.textContent=Math.floor(points[myTeam]);setText($('incTxt'),incomeTxt(myTeam));
      drawMini($('mini'),G.camFlip,myTeam);showUpgInfo($('upgInfo'),myTeam);
    }
    if(VAR==='koth')hqEls.forEach((e,i)=>{e.style.width=hill.sc[i].toFixed(1)+'%';});
    else if(VAR==='race')hqEls.forEach((e,i)=>{e.style.width=(Math.min(1,race.prog[i]/(race.laps*track().length))*100).toFixed(1)+'%';});
    else if(ffa())hqBarsN();
    else if(gdd())hqs.forEach((h,i)=>{hqEls[i].style.width=(h.hp/h.maxHp*100).toFixed(1)+'%';});
    if((moodT-=dt)<=0){moodT=0.5;// intensité de la musique : ennemis proches, blindage faible, base attaquée
      let m=0.35;for(const p of split()?pilots:[me]){if(!p.alive)continue;
        const near=hostileTo(p.team).filter(e=>(e.kind==='p'||e.kind==='u')&&Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)<38).length;
        m=Math.max(m,near?Math.min(1,0.5+near*0.2):0.35);if(p.hp<p.maxHp*0.35)m=1;}
      if(alertT[myTeam]>9||clock-hqHurtT[myTeam]<6)m=Math.max(m,0.8);G.musicMood(m);}
    refreshBuy();G.musicTick();
    if((liveT-=dt)<=0){liveT=1;if(!tutoHold)G.Prog.live(myStats());}
    if(role==='client'&&clock-lastSnapAt>6&&lastSnapAt>0)netLost(); // plus d'état reçu de l'hôte (6 s : tolère les ralentissements)
    if(role==='host')for(let t=1;t<TE.length;t++){ // plus de nouvelles d'un invité
      if(!ffa()){if(clock-lastRxA[1]>6)netLost();}
      else if(gone[t]!==undefined){if(clock-gone[t]>NET_WAIT){eliminate(t,-1);if(state!=='play')return;}}
      else if(clock-lastRxA[t]>6)dropPeer(t);}
  }
};
})();
