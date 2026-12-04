'use strict';
/* Mode « Assaut de secteur » 1 contre 1 : en réseau local (hôte BLEU / invité ROUGE) ou en solo contre le robot.
   L'hôte (ou le solo) fait autorité et simule tout ; l'invité pilote son robot et reçoit l'état ~15 fois/s.
   La carte (G.Maps) fournit la géométrie, les entités et les règles :
   - classic : un tank dans la base adverse = victoire ; tourelles capturées en les détruisant ; avant-postes achetés.
   - gdd     : QG à points de structure ; avant-postes capturés par présence ; tourelles liées ; revenu/s ;
               surchauffe, missiles et mines limités, rechargés aux plateformes de maintenance. */
(function(){
const {$,R,TAU,M,box,basic,part,angLerp,angDiff,TEAM}=G;
const UNAME={tank:'HOVERTANK',dread:'DREADNOUGHT',gun:'GUNSHIP',fort:'FORTERESSE VOLANTE'};
const UTN=['tank','dread','gun','fort'],UT={tank:0,dread:1,gun:2,fort:3};
const ST={tank:{hp:120,sp:7,r:2.2,range:26,cd:2.0,dmg:12,reward:6,air:0},
          dread:{hp:520,sp:4.5,r:3.6,range:30,cd:1.1,dmg:16,reward:20,air:0},
          gun:{hp:110,sp:16,r:1.8,range:28,cd:0.45,dmg:4,reward:8,air:7},
          fort:{hp:600,sp:6,r:4.5,range:42,cd:1.6,dmg:7,reward:20,air:11}};
const MAXU=8,SNAP=1/15,SEND=1/20,AMMO_M=4,AMMO_H=3,MAX_MINES=6;
const sgn=t=>t===0?1:-1;
const r1=v=>Math.round(v*10)/10,r2=v=>Math.round(v*100)/100;

let MAP=G.Maps.secteur,COST=MAP.costs;
const gdd=()=>MAP.rules==='gdd';
const caches={};
let scene,city,fx,miniBg,reticle,pilots=[],turrets=[],outposts=[],hqs=[],units=[],bullets=[],mines=[];
let role=null,myTeam=0,state='off',clock=0,points=[0,0];
let nextUnitId=1,nextMineId=1,events=[],snapT=0,sendT=0,incomeT=0,incomeT2=0,spawnSeq=[0,0],respawnT=[0,0],alertT=[0,0],lastHp=100,lane=+G.store.get('cops_lane',1)||1;
let offNet=[],winner=-1,lastSnapAt=0,peerId=null,hqHurtT=[-99,-99],outHurtT=[];
const auth=()=>role!=='client';
const inBase=(t,x,z,m)=>{m=m||0;const B=MAP.base,s=sgn(t),lo=s>0?B.zn:-B.zf,hi=s>0?B.zf:-B.zn;return x>B.x0-m&&x<B.x1+m&&z>lo-m&&z<hi+m;};

/* ---------- construction d'une carte (une fois, puis mise en cache) ---------- */
function buildMap(map){
  const c={};
  c.scene=G.newScene(map.sky);c.scene.fog.far=125;
  c.city=G.createCity(c.scene,{minX:-map.XB,maxX:map.XB,minZ:-map.ZB,maxZ:map.ZB});
  scene=c.scene;city=c.city;MAP=map;
  map.build(c.scene,c.city);
  c.fx=G.createFx(c.scene);
  c.pilots=[new G.Pilot(c.scene,0),new G.Pilot(c.scene,1)];c.pilots.forEach(p=>p.kind='p');
  c.reticle=new THREE.Mesh(new THREE.RingGeometry(1.8,2.3,4),M.yellow);c.reticle.rotation.x=-Math.PI/2;c.reticle.visible=false;c.scene.add(c.reticle);
  c.turrets=map.turrets.map((p,i)=>makeTurret(i,p));
  c.outposts=map.outposts.map((p,i)=>makeOutpost(i,p.x,p.z));
  c.hqs=map.hq?[0,1].map(t=>makeHQ(t)):[];
  const MS=120/(2*map.ZB+2),MOX=(120-2*map.XB*MS)/2;
  c.mm=(x,z)=>G.camFlip?{x:MOX+(map.XB-x)*MS,y:(map.ZB-z)*MS+1}:{x:MOX+(x+map.XB)*MS,y:(z+map.ZB)*MS+1};
  c.miniBg={};
  for(const flip of[false,true]){
    const was=G.camFlip;G.camFlip=flip;
    const cv=document.createElement('canvas');cv.width=cv.height=120;const g=cv.getContext('2d');
    g.fillStyle='#0a0f22';g.fillRect(0,0,120,120);
    if(map.miniExtra)map.miniExtra(g,c.mm);
    g.fillStyle='#2b3760';for(const b of c.city.buildings)if(b.h>2){const a=c.mm(b.minX,b.minZ),d=c.mm(b.maxX,b.maxZ);g.fillRect(Math.min(a.x,d.x),Math.min(a.y,d.y),Math.abs(d.x-a.x),Math.abs(d.y-a.y));}
    c.miniBg[flip?1:0]=cv;G.camFlip=was;
  }
  caches[map.id]=c;return c;
}
function useMap(map){
  const c=caches[map.id]||buildMap(map);
  MAP=map;COST=map.costs;
  ({scene,city,fx,reticle,pilots,turrets,outposts,hqs}=c);
}
const mm=(x,z)=>caches[MAP.id].mm(x,z);

function hpBar(o,w,y,col){
  const g=new THREE.Group();g.position.y=y;
  const bg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.5),M.black),fg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.5),col||M.green);
  fg.position.z=0.01;bg.userData.noflash=fg.userData.noflash=true;g.add(bg,fg);o.mesh.add(g);o.bar=g;o.barFg=fg;o.barW=w;
}
function setBar(o,v,show){
  if(!o.bar)return;o.bar.quaternion.copy(G.camera.quaternion);
  const s=Math.max(0.001,v===undefined?o.hp/o.maxHp:v);o.barFg.scale.x=s;o.barFg.position.x=-(1-s)*o.barW/2;
  o.bar.visible=show===undefined?(s<0.999&&o.hp>0):show;
}
const ownerMat=o=>o<0?basic(0xd8d090):TEAM[o].neon;
const tActive=t=>t.alive&&(t.link===undefined||t.owner>=0);

function makeTurret(i,p){
  const t={kind:'t',i,pos:new THREE.Vector3(p.x,0,p.z),base:p.base,link:p.link,owner:p.team,hp:p.base?200:80,maxHp:p.base?200:80,alive:true,head:0,cd:R(0.5,2),burst:0,respawnT:0,r:p.base?2.2:1.7,flash:0,mesh:new THREE.Group(),dead:false};
  const g=t.mesh,sc=p.base?1.3:1;
  part(new THREE.CylinderGeometry(1.3*sc,1.7*sc,1.6,6),M.dark,0,0.8,0,g);
  const h=new THREE.Group();h.position.y=2.2;g.add(h);t.headM=h;
  part(box(1.6*sc,1.2,1.6*sc),M.gray,0,0,0,h);part(box(0.3,0.3,1.8*sc),M.dark,-0.4,0,1.2*sc,h);part(box(0.3,0.3,1.8*sc),M.dark,0.4,0,1.2*sc,h);
  const stripe=part(box(1.7*sc,0.25,1.7*sc),ownerMat(t.owner),0,0.7,0,h);
  const ring=new THREE.Mesh(new THREE.RingGeometry(2.4*sc,3*sc,16),ownerMat(t.owner));ring.rotation.x=-Math.PI/2;ring.position.y=0.05;ring.userData.noflash=true;g.add(ring);
  t.ownerMeshes=[stripe,ring];g.add(G.makeShadow(4*sc));hpBar(t,3,4.6);
  g.position.copy(t.pos);scene.add(g);return t;
}
function setOwner(t,o){if(t.owner===o)return;G.setFlash(t.mesh,false);t.owner=o;t.ownerMeshes.forEach(m=>m.material=ownerMat(o));}
function makeOutpost(i,x,z){
  const R0=gdd()?MAP.capR:9;
  const o={kind:'o',i,pos:new THREE.Vector3(x,0,z),owner:-1,hp:0,maxHp:300,r:3,zr:R0,mesh:new THREE.Group(),flash:0,dead:true,capT:-1,capP:0};
  const g=o.mesh;
  o.pad=new THREE.Mesh(new THREE.RingGeometry(R0-0.6,R0,40),ownerMat(-1));o.pad.rotation.x=-Math.PI/2;o.pad.position.y=0.06;o.pad.userData.noflash=true;g.add(o.pad);
  o.cross=new THREE.Mesh(new THREE.RingGeometry(2,3.2,4),ownerMat(-1));o.cross.rotation.x=-Math.PI/2;o.cross.position.y=0.07;o.cross.userData.noflash=true;g.add(o.cross);
  const b=new THREE.Group();g.add(b);o.bld=b;b.visible=false;
  if(gdd()){ // balise de capture : mât + plateforme de maintenance
    o.body=part(box(3,2,3),M.gray,0,1,0,b);part(box(0.4,7,0.4),M.gray,0,5,0,b);
    o.lamp=part(box(1.6,0.9,0.2),ownerMat(-1),0.9,7.6,0,b);o.lamp.userData.noflash=true;
    hpBar(o,5,10,M.yellow);
  }else{
    o.body=part(box(5,4,5),M.gray,0,2,0,b);part(box(5.2,0.4,5.2),M.dark,0,4.2,0,b);part(box(0.3,4,0.3),M.gray,1.6,6.2,1.6,b);
    o.lamp=part(box(0.8,0.8,0.8),ownerMat(-1),1.6,8.4,1.6,b);o.lamp.userData.noflash=true;hpBar(o,4,7);
  }
  g.position.copy(o.pos);scene.add(g);return o;
}
function setOutpost(o,owner,hp){
  if(o.owner!==owner){G.setFlash(o.mesh,false);o.owner=owner;o.dead=owner<0;o.bld.visible=owner>=0;
    const m=ownerMat(owner);o.pad.material=m;o.cross.material=m;o.lamp.material=m;if(owner>=0)o.body.material=owner?M.rBody:M.blue;
    if(gdd())for(const t of turrets)if(t.link===o.i){setOwner(t,owner);t.hp=t.maxHp;t.alive=true;t.respawnT=0;}}
  o.hp=hp;
}
function makeHQ(team){
  const s=sgn(team),d=MAP.hq;
  const h={kind:'h',team,pos:new THREE.Vector3(d.x,0,d.z*s),hp:d.hp,maxHp:d.hp,w:d.w,dd:d.d,r:6,flash:0,mesh:new THREE.Group(),dead:false,y:0};
  const g=h.mesh;
  h.core=part(box(4,2.2,0.4),TEAM[team].neon,0,5.5,-(d.d/2+0.25)*s,g);h.core.userData.noflash=true;
  h.shield=new THREE.Mesh(box(d.w+2.4,d.h+2,d.d+2.4),new THREE.MeshBasicMaterial({color:TEAM[team].hex,transparent:true,opacity:0.18,depthWrite:false}));h.shield.position.y=(d.h+2)/2;h.shield.userData.noflash=true;g.add(h.shield);
  hpBar(h,10,d.h+3.5,TEAM[team].neon);
  g.position.copy(h.pos);scene.add(g);return h;
}
const hqVulnerable=h=>!turrets.some(t=>t.base&&t.alive&&t.owner===h.team);
function makeUnit(id,type,team,x,z){
  const s=ST[type],T=TEAM[team],u={kind:'u',id,type,team,pos:new THREE.Vector3(x,0,z),y:s.air,head:team===0?Math.PI:0,aux:0,hp:s.hp,maxHp:s.hp,r:s.r,cd:R(0.5,1.5),wp:[],k:0,dead:false,flash:0,t:Math.random()*9,mesh:new THREE.Group(),rammable:!s.air,net:null};
  const g=u.mesh,dark=team?M.eDark:M.dark;
  if(type==='tank'){
    part(box(3,1.2,4.2),T.body,0,1.1,0,g);part(box(3.6,0.5,4.6),dark,0,0.55,0,g);part(box(3.05,0.2,0.6),T.neon,0,1.75,1.9,g);
    for(const sx of[-1.5,1.5])part(box(0.5,0.12,3.4),T.glow,sx,0.25,0,g);
    const tu=new THREE.Group();tu.position.y=2.1;g.add(tu);part(box(1.8,0.8,2),dark,0,0,0,tu);part(box(0.35,0.35,2.4),M.gray,0,0,1.8,tu);u.tur=tu;
    g.add(G.makeShadow(6));hpBar(u,3,4.4);
  }else if(type==='dread'){
    part(box(5,2,7),T.body,0,1.6,0,g);part(box(5.8,0.9,7.6),dark,0,0.6,0,g);part(box(5.1,0.3,1),T.neon,0,2.7,3,g);part(box(3,1,3),dark,0,3.1,-1.6,g);
    const tu=new THREE.Group();tu.position.y=3.3;g.add(tu);part(box(2.6,1.2,2.6),M.gray,0,0,0.6,tu);part(box(0.45,0.45,3.4),M.dark,-0.6,0,2.6,tu);part(box(0.45,0.45,3.4),M.dark,0.6,0,2.6,tu);u.tur=tu;
    g.add(G.makeShadow(10));hpBar(u,5,6.5);
  }else if(type==='gun'){
    const b=new THREE.Group();g.add(b);u.body=b;
    part(box(1.6,1.2,3.4),T.body,0,0,0,b);part(box(1.2,0.5,1),T.glow,0,0.3,1.4,b);part(box(0.4,0.4,3),dark,0,0.2,-2.8,b);part(box(1.2,0.8,0.2),T.neon,0,0.5,-4.2,b);
    part(box(3,0.2,0.5),dark,0,-0.3,0.2,b);
    const rot=new THREE.Group();rot.position.y=0.9;b.add(rot);part(box(6,0.08,0.35),M.gray,0,0,0,rot);part(box(0.35,0.08,6),M.gray,0,0,0,rot);u.rot=rot;
    u.shadow=G.makeShadow(4);g.add(u.shadow);hpBar(u,3,2.4);
  }else{
    const b=new THREE.Group();g.add(b);u.body=b;
    part(box(8,2,10),T.body,0,0,0,b);part(box(6,1.2,6),dark,0,1.4,-1,b);part(box(8.2,0.3,1),T.neon,0,0.9,4.6,b);part(box(2.4,0.8,1),T.glow,0,1.6,2.2,b);
    u.rot=new THREE.Group();b.add(u.rot);
    for(const sx of[-5,5])for(const sz of[-4,4]){part(box(2,0.8,2),dark,sx,0,sz,b);const r=new THREE.Group();r.position.set(sx,0.6,sz);u.rot.add(r);part(box(4,0.08,0.3),M.gray,0,0,0,r);part(box(0.3,0.08,4),M.gray,0,0,0,r);}
    u.shadow=G.makeShadow(12);g.add(u.shadow);hpBar(u,6,3.4);
  }
  g.position.set(x,u.y,z);scene.add(g);return u;
}
function makeMine(id,team,x,z){
  const g=new THREE.Group();part(new THREE.CylinderGeometry(0.9,1.1,0.4,8),M.dark,0,0.2,0,g);
  const l=part(box(0.5,0.25,0.5),team?M.red:M.bluel,0,0.5,0,g);g.position.set(x,0,z);scene.add(g);
  return {id,team,pos:new THREE.Vector3(x,0,z),arm:1,life:90,mesh:g,lamp:l};
}
function bulletMesh(kind,team){
  if(kind==='m'){const g=new THREE.Group();part(box(0.4,0.4,1.4),M.white,0,0,0,g);part(box(0.42,0.42,0.3),team===1?M.orange:M.cyan,0,0,0.7,g);return g;}
  if(kind==='p')return new THREE.Mesh(box(0.35,0.35,1.6),basic(team===1?0xffb060:0xa8ecff));
  if(kind==='shell')return new THREE.Mesh(box(0.8,0.8,0.8),M.orange);
  return new THREE.Mesh(box(0.55,0.55,0.9),team<0?basic(0xffe060):basic(team?0xff4a5a:0x3aa0ff));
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
  const out=[];const p=pilots[1-team];if(p.alive)out.push(p);
  for(const u of units)if(!u.dead&&u.team!==team)out.push(u);
  for(const t of turrets)if(tActive(t)&&t.owner!==team)out.push(t);
  if(!gdd()){for(const o of outposts)if(o.owner>=0&&o.owner!==team)out.push(o);}
  else{const h=hqs[1-team];if(h&&h.hp>0&&hqVulnerable(h))out.push(h);}
  return out;
}
function solidsFor(team){
  const out=[];
  for(const u of units)if(!u.dead&&!ST[u.type].air){u.rammable=u.team!==team;out.push(u);}
  for(const t of turrets)if(t.alive){t.rammable=tActive(t)&&t.owner!==team;out.push(t);}
  if(!gdd())for(const o of outposts)if(o.owner>=0){o.rammable=o.owner!==team;out.push(o);}
  const op=pilots[1-team];if(op.alive)out.push({pos:op.pos,r:op.radius,dead:false,rammable:false});
  return out;
}
function nearestIn(list,x,z,range){let best=null,bd=range;for(const e of list){const d=Math.hypot(e.pos.x-x,e.pos.z-z)-(e.r||1.5)*0.5;if(d<bd){bd=d;best=e;}}return best;}
function canBuyAt(team,p){
  if(!p.alive)return null;
  if(inBase(team,p.pos.x,p.pos.z))return {where:'base'};
  for(const o of outposts)if(o.owner===team&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<o.zr)return {where:'out',o};
  return null;
}
function padAt(p){if(gdd())return null;for(const o of outposts)if(o.owner<0&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<o.zr)return o;return null;}

/* ---------- tirs ---------- */
function spawnBullet(b){
  b.mesh=bulletMesh(b.kind,b.team);b.mesh.position.set(b.x,b.y,b.z);scene.add(b.mesh);
  b.rad=b.rad||(b.kind==='shell'?0.7:b.kind==='p'?0.3:0.45);b.trail=0;bullets.push(b);
  if(role==='host'&&b.send)events.push(['b',r1(b.x),r1(b.y),r1(b.z),r1(b.vx),r1(b.vz),b.kind,b.team,r2(b.life),b.tgt||'']);
  const d=Math.hypot(b.x-G.listener.x,b.z-G.listener.z);
  if(d<50&&b.kind!=='p'&&b.kind!=='m')G.sfx.eshot();
}
function shoot(x,z,y,dx,dz,speed,dmg,kind,team){
  const l=Math.hypot(dx,dz)||1,ux=dx/l,uz=dz/l;
  spawnBullet({x:x+ux*2,y,z:z+uz*2,vx:ux*speed,vz:uz*speed,kind,team,dmg,life:kind==='shell'?1.4:1.2,send:true});
}
function fireMissiles(p){
  if(gdd()){if(p.ammoM<=0)return false;p.ammoM--;}
  G.sfx.missile();
  const cand=hostileTo(p.team).filter(e=>Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)<55).sort((a,b)=>Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)-Math.hypot(b.pos.x-p.pos.x,b.pos.z-p.pos.z));
  for(let i=0;i<4;i++){const a=p.aimA+(i-1.5)*0.55,sp=22;
    spawnBullet({x:p.pos.x+Math.sin(a)*1.2,y:5,z:p.pos.z+Math.cos(a)*1.2,vx:Math.sin(a)*sp,vz:Math.cos(a)*sp,kind:'m',team:p.team,dmg:40,splash:6,life:3,tgt:cand.length?refOf(cand[i%cand.length]):'',send:true});}
  return true;
}
function dropMine(p){
  if(!gdd()||p.ammoH<=0||mines.filter(m=>m.team===p.team).length>=MAX_MINES)return false;
  p.ammoH--;const m=makeMine(nextMineId++,p.team,p.pos.x-Math.sin(p.mode==='car'?p.carA:p.legA)*2.5,p.pos.z-Math.cos(p.mode==='car'?p.carA:p.legA)*2.5);
  mines.push(m);G.sfx.buy();return true;
}
function hqHit(b){
  for(const h of hqs){if(h.team===b.team||h.hp<=0)continue;
    if(Math.abs(b.x-h.pos.x)<h.w/2+1.2+b.rad&&Math.abs(b.z-h.pos.z)<h.dd/2+1.2+b.rad)return h;}
  return null;
}
function hitTest(b){
  for(const p of pilots)if(p.alive&&p.team!==b.team&&Math.hypot(p.pos.x-b.x,p.pos.z-b.z)<p.radius-0.1+b.rad)return p;
  for(const u of units)if(!u.dead&&u.team!==b.team&&Math.hypot(u.pos.x-b.x,u.pos.z-b.z)<u.r+b.rad)return u;
  if(b.team>=0){
    for(const t of turrets)if(tActive(t)&&t.owner!==b.team&&Math.hypot(t.pos.x-b.x,t.pos.z-b.z)<t.r+b.rad)return t;
    if(!gdd())for(const o of outposts)if(o.owner>=0&&o.owner!==b.team&&Math.hypot(o.pos.x-b.x,o.pos.z-b.z)<o.r+b.rad)return o;
  }
  return null;
}
function updateBullets(dt){
  const host=auth();
  for(let i=bullets.length-1;i>=0;i--){
    const b=bullets[i];
    if(b.kind==='m'){
      let tg=entOf(b.tgt);if(!tg){const n=nearestIn(hostileTo(b.team),b.x,b.z,60);b.tgt=refOf(n);tg=n;}
      const sp=Math.min(55,Math.hypot(b.vx,b.vz)+dt*60);let a=Math.atan2(b.vx,b.vz);
      if(tg)a=angLerp(a,Math.atan2(tg.pos.x-b.x,tg.pos.z-b.z),dt*5);
      b.vx=Math.sin(a)*sp;b.vz=Math.cos(a)*sp;b.y+=(3-b.y)*Math.min(1,dt*2);
      if((b.trail=(b.trail+1)%2)===0)fx.spawn(b.x,b.y,b.z,0,0.5,0,0.6,0xbbbbcc,0.4,false);
    }
    b.x+=b.vx*dt;b.z+=b.vz*dt;b.life-=dt;
    let done=false,hitE=null;
    if(b.life<=0)done=true;
    else if(b.team>=0&&hqs.length&&(hitE=hqHit(b))){done=true;
      if(hqVulnerable(hitE))fx.sparks(b.x,b.y,b.z,0xffffff);else{fx.sparks(b.x,b.y,b.z,TEAM[hitE.team].hex);hitE=null;}}
    else if(city.inBuilding(b.x,b.z,b.y)){done=true;fx.sparks(b.x,b.y,b.z,0xffe060);}
    else if((hitE=hitTest(b))){done=true;if(!b.splash)fx.sparks(b.x,b.y,b.z,0xffffff);}
    if(done){
      if(host&&!b.cosmetic){
        if(b.splash){boom(b.x,b.y,b.z,1.2);splash(b.x,b.z,b.splash,b.dmg,b.team,false);}
        else if(hitE)hurt(hitE,b.dmg,b.team);
      }
      scene.remove(b.mesh);bullets[i]=bullets[bullets.length-1];bullets.pop();continue;}
    b.mesh.position.set(b.x,b.y,b.z);b.mesh.rotation.y=Math.atan2(b.vx,b.vz);
  }
}
function splash(x,z,rad,dmg,team,groundOnly){
  for(const e of hostileTo(team)){if(groundOnly&&e.kind==='u'&&ST[e.type].air)continue;
    const d=Math.hypot(e.pos.x-x,e.pos.z-z);if(d<rad+(e.r||1.6))hurt(e,dmg*(1-Math.min(0.7,d/(rad+(e.r||1.6)+2))),team);}
}
function boom(x,y,z,p){fx.explode(x,y,z,p);if(role==='host')events.push(['x',r1(x),r1(y),r1(z),p]);}

/* ---------- annonces ---------- */
function announce(code,team,extra){
  if(role==='host')events.push(['a',code,team,extra||'']);
  const mine=team===myTeam,tn=team>=0?TEAM[team].name:'';
  const col=team>=0?TEAM[team].css:'#fff';
  let txt='',voice='';
  switch(code){
    case 'base':txt=mine?'VOTRE BASE EST ATTAQUÉE !':'BASE ENNEMIE ATTAQUÉE';voice=`Base ${tn.toLowerCase()} attaquée`;G.sfx.alarm();break;
    case 'cap':txt=`TOURELLE CAPTURÉE PAR ${tn}`;voice=mine?'Tourelle capturée':'Tourelle perdue';G.sfx.capture();break;
    case 'out':txt=`AVANT-POSTE ${tn} ${gdd()?'CAPTURÉ':'CONSTRUIT'}`;voice=`Avant-poste ${gdd()?'capturé par':''} ${tn.toLowerCase()}`;G.sfx.capture();break;
    case 'outlost':txt=`AVANT-POSTE ${tn} DÉTRUIT`;voice=`Avant-poste ${tn.toLowerCase()} détruit`;break;
    case 'kill':txt=mine?'VOUS ÊTES DÉTRUIT':`PILOTE ${tn} DÉTRUIT`;voice=`Pilote ${tn.toLowerCase()} détruit`;break;
    case 'buy':if(!mine)return;txt=`${UNAME[extra]} DÉPLOYÉ`;voice=`${UNAME[extra].toLowerCase()} déployé`;G.sfx.buy();break;
    case 'ebuy':if(mine)return;txt=`L'ENNEMI DÉPLOIE : ${UNAME[extra]}`;break;
    case 'nop':if(!mine)return;txt=extra==='max'?'LIMITE D\'UNITÉS ATTEINTE':extra==='ammo'?'PLUS DE MUNITIONS — RECHARGE À UNE PLATEFORME':'ACHAT IMPOSSIBLE';G.sfx.deny();break;
    case 'bturret':txt=mine?'TOURELLE DE BASE PERDUE':'TOURELLE DE BASE ENNEMIE DÉTRUITE';break;
    case 'shield':txt=mine?'BOUCLIER DU QG TOMBÉ !':'QG ENNEMI VULNÉRABLE !';voice=mine?'Bouclier du Q G tombé':'Q G ennemi vulnérable';G.sfx.alarm();break;
    case 'hqhit':txt=mine?'UN TANK ENNEMI A FRAPPÉ VOTRE QG !':'IMPACT SUR LE QG ENNEMI !';voice=mine?'Impact sur notre Q G':'Impact sur le Q G ennemi';break;
  }
  if(txt)G.message(txt,2.6,col);
  if(voice)G.say(voice);
}

/* ---------- logique d'autorité ---------- */
function hurt(e,d,by){
  if(e.kind==='p'){
    if(!e.alive||e.inv>0)return;if(role==='solo'&&by===1)d*=diff.dmg;e.hp-=d*(e.mode==='car'?1.25:1);
    if(e.hp<=0){e.hp=0;e.alive=false;respawnT[e.team]=gdd()?7:5;if(by>=0&&by!==e.team)points[by]+=25;boom(e.pos.x,2,e.pos.z,3.2);announce('kill',e.team);}
    return;}
  if(e.kind==='u'){
    if(e.dead)return;e.hp-=d;flash(e);
    if(e.hp<=0){e.dead=true;if(by>=0&&by!==e.team)points[by]+=ST[e.type].reward;boom(e.pos.x,e.y+1,e.pos.z,e.type==='tank'||e.type==='gun'?2:3.4);scene.remove(e.mesh);}
    return;}
  if(e.kind==='t'){
    if(!tActive(e))return;e.hp-=d;flash(e);
    if(e.hp<=0){
      if(e.base||gdd()){e.alive=false;e.hp=0;e.respawnT=e.base?(gdd()?60:40):30;if(by>=0)points[by]+=e.base?15:10;boom(e.pos.x,2,e.pos.z,2.2);
        if(e.base){announce('bturret',e.owner);const h=hqs[e.owner];if(h&&hqVulnerable(h))announce('shield',e.owner);}}
      else if(by>=0){setOwner(e,by);e.hp=e.maxHp;points[by]+=10;boom(e.pos.x,2,e.pos.z,1.8);announce('cap',by);}
      else e.hp=1;}
    return;}
  if(e.kind==='h'){
    if(e.hp<=0)return;e.hp=Math.max(0,e.hp-d);flash(e);hqHurtT[e.team]=clock;
    if(e.hp<=0){boom(e.pos.x,5,e.pos.z,5);finish(1-e.team);}
    return;}
  if(e.kind==='o'){
    if(e.owner<0||gdd())return;e.hp-=d;flash(e);outHurtT[e.i]=clock;
    if(e.hp<=0){const was=e.owner;boom(e.pos.x,2,e.pos.z,3);setOutpost(e,-1,0);if(by>=0)points[by]+=15;announce('outlost',was);}
  }
}
function flash(e){if(e.flash<=0)G.setFlash(e.mesh,true);e.flash=0.07;}
function pathFor(team,laneX,fromOutpost){
  const s=sgn(team),F=MAP.front,w=[];
  if(!fromOutpost)w.push({x:laneX,z:F*s});
  w.push({x:laneX,z:-F*s},{x:0,z:-F*s},{x:0,z:-MAP.hqZ*s});return w;
}
function buy(team,what,laneIdx){
  const p=pilots[team],at=canBuyAt(team,p);
  if(what==='outpost'){
    const pad=padAt(p);
    if(!pad||points[team]<COST.outpost){announce('nop',team);return;}
    points[team]-=COST.outpost;setOutpost(pad,team,pad.maxHp);announce('out',team);return;}
  if(!at||!(what in COST)||!(what in ST)||points[team]<COST[what]){announce('nop',team);return;}
  if(units.filter(u=>!u.dead&&u.team===team).length>=MAXU){announce('nop',team,'max');return;}
  spawnUnit(team,what,laneIdx,at);
}
function spawnUnit(team,what,laneIdx,at){
  points[team]-=COST[what];
  const s=sgn(team),out=!!(at&&at.where==='out');let x,z,laneX=MAP.lanes[laneIdx]!==undefined?MAP.lanes[laneIdx]:0;
  if(out){x=at.o.pos.x;z=at.o.pos.z-6*s;laneX=at.o.pos.x;}else{x=0;z=(ST[what].air?MAP.airZ:MAP.unitZ)*s;}
  const u=makeUnit(nextUnitId++,what,team,x,z);
  if(!ST[what].air){u.wp=pathFor(team,laneX,out);}
  units.push(u);announce('buy',team,what);announce('ebuy',team,what);
}
function updateUnitsHost(dt){
  for(const u of units){
    if(u.dead)continue;u.t+=dt;const s=ST[u.type];
    if(u.flash>0){u.flash-=dt;if(u.flash<=0)G.setFlash(u.mesh,false);}
    const foes=hostileTo(u.team);const tgt=nearestIn(foes,u.pos.x,u.pos.z,s.range);
    if(!s.air){
      let moving=true;
      if(tgt&&tgt.kind!=='p'&&Math.hypot(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z)<s.range*0.75)moving=false;
      if(moving&&u.k<u.wp.length){
        const w=u.wp[u.k];let want=Math.atan2(w.x-u.pos.x,w.z-u.pos.z);
        if(Math.hypot(w.x-u.pos.x,w.z-u.pos.z)<4)u.k++;
        if(u.stuckT>0){u.stuckT-=dt;want=u.alt;}
        u.head=angLerp(u.head,want,dt*2);
        const ox=u.pos.x,oz=u.pos.z;u.pos.x+=Math.sin(u.head)*s.sp*dt;u.pos.z+=Math.cos(u.head)*s.sp*dt;
        city.collide(u.pos,u.r);
        for(const o of solidsFor(u.team)){if(o===u||o.dead)continue;const dx=u.pos.x-o.pos.x,dz=u.pos.z-o.pos.z,d=Math.hypot(dx,dz),m=o.r+u.r;if(d<m&&d>0.01){const k=o.kind==='u'?0.5:1;u.pos.x+=dx/d*(m-d)*k;u.pos.z+=dz/d*(m-d)*k;}}
        if(Math.hypot(u.pos.x-ox,u.pos.z-oz)<s.sp*dt*0.3&&!(u.stuckT>0)){u.stuckT=R(0.6,1.2);u.alt=u.head+(Math.random()<0.5?1:-1)*Math.PI/2;}
      }
      u.aux=tgt?angDiff(u.head,Math.atan2(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z)):angLerp(u.aux,0,dt*2);
      if(inBase(1-u.team,u.pos.x,u.pos.z)){
        if(!gdd()){finish(u.team);return;}
        // règle du descriptif : le tank se jette sur le réacteur du QG
        const h=hqs[1-u.team];u.dead=true;scene.remove(u.mesh);boom(u.pos.x,2,u.pos.z,3.6);announce('hqhit',1-u.team);
        hurt(h,u.type==='dread'?480:200,u.team);if(state!=='play')return;continue;
      }
    }else{
      let gx,gz;
      if(u.type==='gun'){const p=pilots[u.team];if(p.alive){const a=p.legA+Math.PI*0.75;gx=p.pos.x+Math.sin(a)*7;gz=p.pos.z+Math.cos(a)*7;}else{gx=0;gz=MAP.gunHomeZ*sgn(u.team);}
        if(tgt){const a=u.t*0.8;gx=tgt.pos.x+Math.cos(a)*12;gz=tgt.pos.z+Math.sin(a)*12;}}
      else{const a=u.t*0.15,fz=MAP.fortZ*sgn(u.team);gx=Math.cos(a)*14;gz=fz+Math.sin(a)*10;
        if(tgt&&Math.hypot(tgt.pos.x,tgt.pos.z-fz)<45){gx=(gx+tgt.pos.x)/2;gz=(gz+tgt.pos.z)/2;}}
      const mx=gx-u.pos.x,mz=gz-u.pos.z,ml=Math.hypot(mx,mz);
      if(ml>0.5){const sp=Math.min(s.sp,ml*1.5);u.pos.x+=mx/ml*sp*dt;u.pos.z+=mz/ml*sp*dt;}
      city.collide(u.pos,u.r,{air:true});
      const fa=tgt?Math.atan2(tgt.pos.x-u.pos.x,tgt.pos.z-u.pos.z):(ml>1?Math.atan2(mx,mz):u.head);
      u.head=angLerp(u.head,fa,dt*3);
    }
    u.cd-=dt;
    if(tgt&&u.cd<=0){
      const a=u.head+(s.air?0:u.aux),dx=tgt.pos.x-u.pos.x,dz=tgt.pos.z-u.pos.z;
      if(Math.abs(angDiff(a,Math.atan2(dx,dz)))<0.35){
        u.cd=s.cd*R(0.9,1.1);
        if(u.type==='tank')shoot(u.pos.x+Math.sin(a)*1.6,u.pos.z+Math.cos(a)*1.6,2.1,dx,dz,34,s.dmg,'shell',u.team);
        else if(u.type==='dread'){const side=(u.alt2=!u.alt2)?0.6:-0.6;shoot(u.pos.x+Math.cos(a)*side+Math.sin(a)*2.6,u.pos.z-Math.sin(a)*side+Math.cos(a)*2.6,3.3,dx,dz,36,s.dmg,'shell',u.team);}
        else if(u.type==='gun')shoot(u.pos.x,u.pos.z,s.air-0.5,dx,dz,48,s.dmg,'e',u.team);
        else{for(let k=-2;k<=2;k++){const b=Math.atan2(dx,dz)+k*0.12;shoot(u.pos.x,u.pos.z,s.air-1,Math.sin(b),Math.cos(b),30,s.dmg,'e',u.team);}}
      }else u.cd=0.1;
    }
  }
  for(let i=units.length-1;i>=0;i--)if(units[i].dead)units.splice(i,1);
}
function updateTurretsHost(dt){
  for(const t of turrets){
    if(t.flash>0){t.flash-=dt;if(t.flash<=0)G.setFlash(t.mesh,false);}
    if(!t.alive){t.respawnT-=dt;if(t.respawnT<=0&&(t.link===undefined||t.owner>=0)){t.alive=true;t.hp=t.maxHp;}continue;}
    if(!tActive(t))continue;
    const range=t.owner<0?24:(t.base?36:32);
    const foes=t.owner<0?pilots.filter(p=>p.alive).concat(units.filter(u=>!u.dead)):hostileTo(t.owner).filter(e=>e.kind==='p'||e.kind==='u');
    const tg=nearestIn(foes,t.pos.x,t.pos.z,range);
    if(!tg)continue;
    t.head=angLerp(t.head,Math.atan2(tg.pos.x-t.pos.x,tg.pos.z-t.pos.z),dt*3.5);
    t.cd-=dt;
    if(t.cd<=0){if(!(t.burst>0))t.burst=3;t.burst--;t.cd=t.burst>0?0.16:R(2,2.8);
      shoot(t.pos.x,t.pos.z,2.2,Math.sin(t.head),Math.cos(t.head),36,t.base?8:6,'e',t.owner);}
  }
  for(const o of outposts)if(o.flash>0){o.flash-=dt;if(o.flash<=0)G.setFlash(o.mesh,false);}
  for(const h of hqs)if(h.flash>0){h.flash-=dt;if(h.flash<=0)G.setFlash(h.mesh,false);}
}
/* capture par présence (règles du descriptif) */
function updateCaptureHost(dt){
  for(const o of outposts){
    const inZone=t=>{const p=pilots[t];return p.alive&&Math.hypot(p.pos.x-o.pos.x,p.pos.z-o.pos.z)<o.zr;};
    const enemyNear=t=>{const q=pilots[1-t];if(q.alive&&Math.hypot(q.pos.x-o.pos.x,q.pos.z-o.pos.z)<o.zr)return true;
      return units.some(u=>!u.dead&&u.team!==t&&Math.hypot(u.pos.x-o.pos.x,u.pos.z-o.pos.z)<o.zr);};
    let capper=-1;
    for(const t of[0,1])if(inZone(t)&&o.owner!==t&&!enemyNear(t))capper=t;
    if(capper>=0){
      if(o.capT!==capper){o.capT=capper;o.capP=0;}
      o.capP+=dt/(o.owner<0?4:7);
      if(o.owner>=0&&o.owner!==capper)outHurtT[o.i]=clock;
      if(o.capP>=1){o.capP=0;o.capT=-1;setOutpost(o,capper,0);announce('out',capper);points[capper]+=10;}
    }else{o.capP=Math.max(0,o.capP-dt*0.4);if(o.capP<=0)o.capT=-1;}
  }
}
function updateMinesHost(dt){
  for(let i=mines.length-1;i>=0;i--){const m=mines[i];m.arm-=dt;m.life-=dt;
    let trig=m.life<=0;
    if(m.arm<=0&&!trig){const q=pilots[1-m.team];
      if(q.alive&&Math.hypot(q.pos.x-m.pos.x,q.pos.z-m.pos.z)<3.2)trig=true;
      else trig=units.some(u=>!u.dead&&u.team!==m.team&&!ST[u.type].air&&Math.hypot(u.pos.x-m.pos.x,u.pos.z-m.pos.z)<u.r+2);}
    if(trig){boom(m.pos.x,1,m.pos.z,2.6);if(m.life>0)splash(m.pos.x,m.pos.z,7,95,m.team,true);scene.remove(m.mesh);mines.splice(i,1);}
  }
}
function finish(team){
  if(state!=='play')return;winner=team;state='end';
  if(role==='host')G.Net.send({t:'end',w:team});showEnd();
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
  L.forEach(x=>zs.forEach(z=>NODES.push({x,z})));NODES.push({x:0,z:MAP.spawnZ},{x:0,z:-MAP.spawnZ});
  NODES.forEach(()=>ADJ.push([]));
  const idx=(x,z)=>NODES.findIndex(n=>n.x===x&&n.z===z);
  const link=(a,b)=>{const d=Math.hypot(NODES[a].x-NODES[b].x,NODES[a].z-NODES[b].z);ADJ[a].push([b,d]);ADJ[b].push([a,d]);};
  L.forEach(x=>{for(let i=0;i<zs.length-1;i++)link(idx(x,zs[i]),idx(x,zs[i+1]));});
  zs.forEach(z=>{for(let j=0;j<L.length-1;j++)link(idx(L[j],z),idx(L[j+1],z));});
  link(idx(0,MAP.front),idx(0,MAP.spawnZ));link(idx(0,-MAP.front),idx(0,-MAP.spawnZ));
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
function waypoint(px,pz,gx,gz){
  if(Math.hypot(gx-px,gz-pz)<20)return {x:gx,z:gz};
  const {NODES,NEXT,DIST}=graph();
  const T=nearestNodes(gx,gz,1)[0][0];
  let S=-1,best=Infinity;for(const[i,d]of nearestNodes(px,pz,3)){const c=d+DIST[i][T];if(c<best){best=c;S=i;}}
  if(Math.hypot(NODES[S].x-px,NODES[S].z-pz)<6){if(S===T)return {x:gx,z:gz};return NODES[NEXT[S][T]];}
  return NODES[S];
}
const bot={};
function botReset(){Object.assign(bot,{state:'',goal:{x:0,z:-MAP.front+5},tgt:null,decT:0,errA:0,errT:0,transCd:2,buyT:diff.first,stuckT:0,stuckA:0,checkT:1,lastX:0,lastZ:-MAP.spawnZ,side:1,sideT:1,queue:[],mineT:0});}
const alive=e=>e&&(e.kind==='p'?e.alive:e.kind==='t'?tActive(e):e.kind==='o'?e.owner>=0:e.kind==='h'?e.hp>0:!e.dead);
const dist2=(a,x,z)=>Math.hypot(a.pos.x-x,a.pos.z-z);
function botThink(){
  const p=pilots[1],foes=hostileTo(1),hz=-MAP.spawnZ;
  const repair=()=>{let g={x:0,z:hz-2},bd=dist2(p,0,hz);for(const o of outposts)if(o.owner===1&&gdd()){const d=dist2(p,o.pos.x,o.pos.z);if(d<bd){bd=d;g={x:o.pos.x,z:o.pos.z};}}return g;};
  // Repli (survie) : sous 30-35 % de blindage, ou plus de munitions (règles du descriptif)
  const low=p.hp<p.maxHp*(gdd()?0.3:0.35)||(gdd()&&p.ammoM<=0&&p.ammoH<=0);
  if(low||(bot.state==='retreat'&&p.hp<p.maxHp*0.9)){bot.state='retreat';bot.goal=repair();bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,26);return;}
  // Défense : QG ou avant-poste menacé
  const threat=foes.filter(e=>(e.kind==='u'||e.kind==='p')&&Math.hypot(e.pos.x,e.pos.z-hz)<48);
  if(threat.length||clock-hqHurtT[1]<5){const t=threat.length?nearestIn(threat,p.pos.x,p.pos.z,999):null;bot.state='defend';bot.tgt=t;bot.goal=t?{x:t.pos.x,z:t.pos.z}:{x:0,z:hz+12};return;}
  if(gdd()){
    const att=outposts.find(o=>o.owner===1&&(clock-(outHurtT[o.i]||-99)<4||(o.capT===0&&o.capP>0)));
    if(att){bot.state='defend';bot.goal={x:att.pos.x,z:att.pos.z};bot.tgt=nearestIn(foes,att.pos.x,att.pos.z,22)||nearestIn(foes,p.pos.x,p.pos.z,28);return;}
  }
  // Duel
  const ep=pilots[0];
  if(ep.alive&&dist2(ep,p.pos.x,p.pos.z)<(gdd()?28:30)){bot.state='duel';bot.tgt=ep;bot.goal={x:ep.pos.x,z:ep.pos.z};return;}
  if(gdd()){
    // Expansion : avant-poste le plus proche non contrôlé (neutres d'abord)
    const cands=outposts.filter(o=>o.owner!==1).sort((a,b)=>(a.owner<0?0:40)+dist2(a,p.pos.x,p.pos.z)-((b.owner<0?0:40)+dist2(b,p.pos.x,p.pos.z)));
    if(cands.length&&(bot.state==='expand'||units.filter(u=>!u.dead&&u.team===1).length<2||Math.random()<0.7)){
      const o=cands[0];bot.state='expand';bot.goal={x:o.pos.x+R(-3,3),z:o.pos.z+R(-3,3)};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,30);return;}
  }else{
    const pad=outposts.filter(o=>o.owner<0).sort((a,b)=>dist2(a,p.pos.x,p.pos.z)-dist2(b,p.pos.x,p.pos.z))[0];
    if(pad&&points[1]>=COST.outpost+10&&(bot.state==='outpost'||Math.random()<0.5)){bot.state='outpost';bot.goal={x:pad.pos.x,z:pad.pos.z};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,28);return;}
    const caps=turrets.filter(t=>t.alive&&t.owner!==1&&!t.base).sort((a,b)=>dist2(a,p.pos.x,p.pos.z)-dist2(b,p.pos.x,p.pos.z));
    if(caps.length&&dist2(caps[0],p.pos.x,p.pos.z)<95){bot.state='capture';bot.tgt=caps[0];bot.goal={x:caps[0].pos.x,z:caps[0].pos.z};return;}
  }
  // Pression / escorte : accompagner le tank le plus avancé et détruire les tourelles qui le bloquent
  const lead=units.filter(u=>!u.dead&&u.team===1&&!ST[u.type].air).sort((a,b)=>b.pos.z-a.pos.z)[0];
  bot.state='push';bot.goal=lead?{x:lead.pos.x,z:lead.pos.z-6}:{x:0,z:MAP.front-5};
  bot.tgt=(lead&&nearestIn(foes.filter(e=>e.kind==='t'||e.kind==='h'),lead.pos.x,lead.pos.z,34))||nearestIn(foes,p.pos.x,p.pos.z,34);
}
function botBuy(dt){
  if(bot.queue.length){bot.qT=(bot.qT||0)-dt;if(bot.qT<=0){bot.qT=0.7;const[what,lane,at]=bot.queue.shift();
    if(points[1]>=COST[what]&&units.filter(u=>!u.dead&&u.team===1).length<diff.maxU)spawnUnit(1,what,lane,at);}return;}
  bot.buyT-=dt;if(bot.buyT>0)return;bot.buyT=diff.buy*R(0.8,1.25);
  const mine=units.filter(u=>!u.dead&&u.team===1);if(mine.length>=diff.maxU)return;
  const pts=points[1],air=mine.filter(u=>ST[u.type].air).length;
  const threat=units.some(u=>!u.dead&&u.team===0&&Math.hypot(u.pos.x,u.pos.z+MAP.spawnZ)<65)||(pilots[0].alive&&inBase(1,pilots[0].pos.x,pilots[0].pos.z,20));
  const score=MAP.lanes.map(x=>turrets.filter(t=>tActive(t)&&t.owner===0&&Math.abs(t.pos.x-x)<20).length+Math.random()*1.5);
  const lane=score.indexOf(Math.min(...score));
  if(gdd()){
    // Production : vague équilibrée (ex. 2 tanks + 1 hélicoptère) depuis l'avant-poste le plus avancé
    const front=outposts.filter(o=>o.owner===1).sort((a,b)=>b.pos.z-a.pos.z)[0];
    const at=front?{where:'out',o:front}:null;
    let wave=threat&&air<2?['gun','tank']:diff.wave===1?['tank']:diff.wave===2?['tank','tank','gun']:['tank','tank','gun','tank'];
    if(diff.dread&&pts>=COST.dread+COST.tank&&Math.random()<0.3)wave=['dread','tank'];
    const cost=wave.reduce((a,w)=>a+COST[w],0);
    if(pts<cost){bot.buyT=1.5;return;}
    bot.queue=wave.map(w=>[w,lane,at]);return;
  }
  let what=null;
  if(threat&&air<2)what=pts>=COST.fort&&Math.random()<0.4?'fort':pts>=COST.gun?'gun':null;
  else if(diff.dread&&pts>=COST.dread&&Math.random()<0.35)what='dread';
  else if(pts>=COST.tank&&!(diffKey==='difficile'&&pts<COST.dread&&Math.random()<0.3))what='tank';
  else if(pts>=COST.gun&&air<1&&Math.random()<0.3)what='gun';
  if(what)spawnUnit(1,what,lane,null);
}
const clampN=v=>v<-1?-1:v>1?1:v;
function clearShot(ax,az,bx,bz){const d=Math.hypot(bx-ax,bz-az),n=Math.ceil(d/2);for(let i=1;i<n;i++){const k=i/n;if(city.inBuilding(ax+(bx-ax)*k,az+(bz-az)*k,3))return false;}return true;}
function botUpdate(dt){
  const p=pilots[1];
  if(!p.alive)return;
  botBuy(dt);
  bot.decT-=dt;if(bot.decT<=0){bot.decT=diff.react;botThink();}
  if(bot.tgt&&!alive(bot.tgt))bot.tgt=null;
  if(bot.state==='outpost'){const pad=padAt(p);if(pad&&points[1]>=COST.outpost)buy(1,'outpost');}
  const tg=bot.tgt,gx=bot.goal.x,gz=bot.goal.z,dist=Math.hypot(gx-p.pos.x,gz-p.pos.z);
  let mx=0,mz=0;
  const td=tg?Math.hypot(tg.pos.x-p.pos.x,tg.pos.z-p.pos.z):999;
  bot.losT=(bot.losT||0)-dt;if(bot.losT<=0){bot.losT=0.15;bot.los=tg?(tg.kind==='h'||clearShot(p.pos.x,p.pos.z,tg.pos.x,tg.pos.z)):false;}
  const holding=bot.state==='expand'&&dist<6;
  if(tg&&td<30&&bot.los&&bot.state!=='retreat'&&!holding){
    const ux=(tg.pos.x-p.pos.x)/td,uz=(tg.pos.z-p.pos.z)/td,want=tg.kind==='t'?11:tg.kind==='h'?14:15,rad=clampN((td-want)/8);
    bot.sideT-=dt;if(bot.sideT<=0){bot.side*=-1;bot.sideT=R(1,2.6);}
    mx=ux*rad-uz*bot.side*diff.strafe*0.8;mz=uz*rad+ux*bot.side*diff.strafe*0.8;
  }else if(tg&&td<30&&!bot.los&&bot.state!=='retreat'&&!holding){const w=waypoint(p.pos.x,p.pos.z,tg.pos.x,tg.pos.z);mx=w.x-p.pos.x;mz=w.z-p.pos.z;
  }else if(dist>2.5){const w=waypoint(p.pos.x,p.pos.z,gx,gz);mx=w.x-p.pos.x;mz=w.z-p.pos.z;}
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
  if(p.mode==='mech'&&p.missCd<=0&&tg&&td<34&&Math.random()<diff.miss*dt*1.5&&(!gdd()||p.ammoM>0)){p.missCd=5;fireMissiles(p);}
  if(gdd()&&p.ammoH>0&&(bot.state==='defend'||bot.state==='expand')){bot.mineT-=dt;
    if(bot.mineT<=0&&units.some(u=>!u.dead&&u.team===0&&!ST[u.type].air&&dist2(u,p.pos.x,p.pos.z)<22)){bot.mineT=4;dropMine(p);}}
  if(p.mode==='car'&&!tg&&dist>60&&p.boostCd<=0&&diffKey!=='facile'&&Math.random()<dt*0.4)p.boost();
  p.control(dt,{mx,my:mz,ax,ay:az,fire},hostWorld1);
}

/* ---------- interfaces pilotes ---------- */
function worldFor(team,host){
  return {
    collide:(p,r,pl)=>city.collide(p,r,{hover:!!(pl&&pl.mode==='car')}),
    solids:()=>solidsFor(team),
    targets:()=>hostileTo(team),
    fire:(pl,x,y,z,vx,vz,dmg)=>{
      if(host){spawnBullet({x,y,z,vx,vz,kind:'p',team,dmg,life:0.6,send:pl===pilots[myTeam]});}
      else spawnBullet({x,y,z,vx,vz,kind:'p',team,dmg,life:0.6,cosmetic:true});
      if(pl===pilots[myTeam]){fx.spawn(x,y,z,0,0,0,0.9,0xffe060,0.06,false);if(pl.gunSide>0)G.sfx.shot();}
    },
    onRam:e=>{if(host)hurt(e,45,team);G.shake=Math.max(G.shake,0.7);fx.sparks(e.pos.x,2,e.pos.z,0xffe060);}
  };
}
let hostWorld0,hostWorld1,clientWorld;
function smoothRemote(p,dt){
  const n=p.net;if(!n)return;
  n.x+=n.vx*dt;n.z+=n.vz*dt;const k=Math.min(1,dt*12);
  p.pos.x+=(n.x-p.pos.x)*k;p.pos.z+=(n.z-p.pos.z)*k;p.vel.x=n.vx;p.vel.z=n.vz;p.speed=Math.hypot(n.vx,n.vz);
  p.aimA=angLerp(p.aimA,n.a,dt*15);p.legA=angLerp(p.legA,n.l,dt*15);p.carA=angLerp(p.carA,n.c,dt*15);
  if(p.mode!==n.m){p.mode=n.m;p.transT=0.6;}
}

/* ---------- réseau ---------- */
function onMessage({from,msg}){
  if(state==='off')return;
  if(role==='host'){
    if(from!==peerId)return;
    const p=pilots[1];
    if(msg.t==='p'){
      if(msg.s!==spawnSeq[1]||!p.alive)return;
      p.net={x:msg.x,z:msg.z,vx:msg.vx,vz:msg.vz,a:msg.a,l:msg.l,c:msg.c,m:msg.m?'car':'mech'};
      p.fire=!!msg.f;p.boostT=msg.b?0.1:0;p.boostId=msg.bi;
    }else if(msg.t==='act'){
      if(!p.alive)return;
      if(msg.a==='sp'){if(p.mode==='mech'&&p.missCd<=0){if(fireMissiles(p))p.missCd=4.8;else announce('nop',1,'ammo');}}
      else if(msg.a==='heavy'){if(!dropMine(p))announce('nop',1,'ammo');}
    }
    else if(msg.t==='buy')buy(1,msg.u,msg.l);
  }else{
    if(msg.t==='s')applySnap(msg);
    else if(msg.t==='end'){winner=msg.w;state='end';showEnd();}
  }
}
function onPeerLeft(){
  if(state==='off')return;
  state='end';winner=-2;G.say('Adversaire déconnecté');showEnd();
}
function packSnap(){
  const ev=events;events=[];
  return {t:'s',pts:[Math.floor(points[0]),Math.floor(points[1])],
    pl:pilots.map((p,i)=>[r1(p.pos.x),r1(p.pos.z),r1(p.vel.x),r1(p.vel.z),p.mode==='car'?1:0,r2(p.aimA),r2(p.legA),r2(p.carA),Math.ceil(p.hp),p.alive?1:0,spawnSeq[i],p.boostT>0?1:0,Math.ceil(respawnT[i]),p.ammoM,p.ammoH]),
    u:units.filter(u=>!u.dead).map(u=>[u.id,UT[u.type],u.team,r1(u.pos.x),r1(u.pos.z),r2(u.head),r2(u.aux),Math.ceil(u.hp)]),
    tu:turrets.map(t=>[t.owner,Math.ceil(t.hp),r2(t.head),t.alive?1:0]),
    op:outposts.map(o=>[o.owner,Math.ceil(o.hp),o.capT,Math.round(o.capP*100)]),
    hq:hqs.map(h=>Math.ceil(h.hp)),
    mi:mines.map(m=>[m.id,m.team,r1(m.pos.x),r1(m.pos.z)]),ev};
}
function applySnap(m){
  lastSnapAt=clock;points=m.pts;
  const a=m.pl[0],p0=pilots[0];
  if(!p0.net||a[10]!==p0.seq){p0.seq=a[10];p0.pos.set(a[0],0,a[1]);}
  p0.net={x:a[0],z:a[1],vx:a[2],vz:a[3],m:a[4]?'car':'mech',a:a[5],l:a[6],c:a[7]};p0.hp=a[8];p0.alive=!!a[9];p0.boostT=a[11]?0.1:0;
  const b=m.pl[1],me=pilots[1];
  respawnT[1]=b[12];me.ammoM=b[13];me.ammoH=b[14];
  if(b[10]!==spawnSeq[1]){spawnSeq[1]=b[10];me.reset(b[0],b[1],0);me.heatOn=gdd();lastHp=me.hp;G.camT.set(b[0],0,b[1]);}
  else{me.alive=!!b[9];me.hp=b[8];if(me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;}
  const seen=new Set();
  for(const r of m.u){
    const[id,ty,team,x,z,h,aux,hp]=r;seen.add(id);
    let u=units.find(q=>q.id===id);
    if(!u){u=makeUnit(id,UTN[ty],team,x,z);u.head=h;units.push(u);}
    if(hp<u.hp)flash(u);
    u.net={x,z,h,aux};u.hp=hp;
  }
  for(let i=units.length-1;i>=0;i--)if(!seen.has(units[i].id)){scene.remove(units[i].mesh);units[i].dead=true;units.splice(i,1);}
  m.tu.forEach((r,i)=>{const t=turrets[i];if(r[1]<t.hp&&r[0]===t.owner)flash(t);setOwner(t,r[0]);t.hp=r[1];t.head=r[2];t.alive=!!r[3];});
  m.op.forEach((r,i)=>{const o=outposts[i];if(r[0]===o.owner&&r[1]<o.hp)flash(o);setOutpost(o,r[0],r[1]);o.capT=r[2];o.capP=r[3]/100;});
  (m.hq||[]).forEach((hp,i)=>{const h=hqs[i];if(!h)return;if(hp<h.hp)flash(h);h.hp=hp;});
  const ms=new Set();
  for(const[id,team,x,z]of m.mi||[]){ms.add(id);if(!mines.find(q=>q.id===id))mines.push(makeMine(id,team,x,z));}
  for(let i=mines.length-1;i>=0;i--)if(!ms.has(mines[i].id)){scene.remove(mines[i].mesh);mines.splice(i,1);}
  for(const e of m.ev){
    if(e[0]==='b'){if(e[7]===myTeam&&e[6]==='p')continue;spawnBullet({x:e[1],y:e[2],z:e[3],vx:e[4],vz:e[5],kind:e[6],team:e[7],life:e[8],tgt:e[9],cosmetic:true});}
    else if(e[0]==='x')fx.explode(e[1],e[2],e[3],e[4]);
    else if(e[0]==='a')announce(e[1],e[2],e[3]);
  }
}
function sendState(){
  const p=pilots[myTeam];if(!p.alive)return;
  G.Net.send({t:'p',x:r1(p.pos.x),z:r1(p.pos.z),vx:r1(p.vel.x),vz:r1(p.vel.z),a:r2(p.aimA),l:r2(p.legA),c:r2(p.carA),m:p.mode==='car'?1:0,f:p.fire?1:0,b:p.boostT>0?1:0,bi:p.boostId,s:spawnSeq[myTeam]});
}

/* ---------- interface ---------- */
const buyEl=$('buyPanel'),ptsEl=$('ptsTxt');
let buyShown=null;
function setupBuyPanel(){
  buyEl.querySelectorAll('[data-u]').forEach(b=>{const u=b.dataset.u;const ok=u in COST&&(u==='outpost'?!gdd():MAP.units.includes(u));b.style.display=ok?'':'none';const i=b.querySelector('i');if(i&&ok)i.textContent=COST[u];});
}
function refreshBuy(){
  const p=pilots[myTeam],at=canBuyAt(myTeam,p),pad=p.alive?padAt(p):null;
  const mode=at?'units':pad?'pad':'';
  if(mode!==buyShown){buyShown=mode;buyEl.className=mode?'show '+mode:'';}
  if(mode){const pts=points[myTeam];
    buyEl.querySelectorAll('[data-u]').forEach(b=>b.classList.toggle('off',pts<(COST[b.dataset.u]||999)));
    buyEl.querySelectorAll('[data-l]').forEach(b=>b.classList.toggle('sel',+b.dataset.l===lane));}
}
buyEl.querySelectorAll('[data-u]').forEach(b=>G.btn(b.id,()=>doBuy(b.dataset.u)));
buyEl.querySelectorAll('[data-l]').forEach(b=>G.btn(b.id,()=>{lane=+b.dataset.l;G.store.set('cops_lane',lane);refreshBuy();}));
function doBuy(u){
  if(state!=='play')return;
  if(points[myTeam]<COST[u]){G.sfx.deny();G.message('POINTS INSUFFISANTS',1.4,'#ff8a8a');return;}
  if(auth())buy(0,u,lane);else G.Net.send({t:'buy',u,l:lane});
}
function drawMini(){
  const c=$('mini').getContext('2d');c.drawImage(caches[MAP.id].miniBg[G.camFlip?1:0],0,0);
  for(const t of[0,1]){const B=MAP.base,s=sgn(t),a=mm(B.x0,(s>0?B.zn:-B.zf)),b=mm(B.x1,(s>0?B.zf:-B.zn));c.strokeStyle=TEAM[t].css;c.lineWidth=1.5;c.strokeRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));}
  for(const t of turrets){if(!t.alive)continue;const q=mm(t.pos.x,t.pos.z);c.fillStyle=!tActive(t)?'#666':t.owner<0?'#d8d090':TEAM[t.owner].css;c.fillRect(q.x-1.5,q.y-1.5,3,3);}
  const blink=(clock*4|0)%2;
  for(const o of outposts){const q=mm(o.pos.x,o.pos.z);c.strokeStyle=o.capT>=0&&blink?TEAM[o.capT].css:o.owner<0?'#d8d090':TEAM[o.owner].css;c.lineWidth=1;c.strokeRect(q.x-3.5,q.y-3.5,7,7);if(o.owner>=0){c.fillStyle=TEAM[o.owner].css;c.fillRect(q.x-2,q.y-2,4,4);}}
  for(const u of units){if(u.dead)continue;const q=mm(u.pos.x,u.pos.z),s=u.type==='dread'||u.type==='fort'?4:2.5;c.fillStyle=TEAM[u.team].css;c.fillRect(q.x-s/2,q.y-s/2,s,s);}
  for(const p of pilots){if(!p.alive)continue;const q=mm(p.pos.x,p.pos.z);G.drawMiniPlayer(c,q.x,q.y,(p.mode==='car'?p.carA:p.legA)+(G.camFlip?Math.PI:0),p.team===myTeam?'#fff':TEAM[p.team].css);}
}
function showEnd(){
  G.playing=false;G.music(false);G.resetSticks();buyEl.className='';buyShown=null;
  const pts=points[myTeam];
  if(winner===-2){G.showEnd('ADVERSAIRE DÉCONNECTÉ',false,'La partie est interrompue.',[{label:'MENU',fn:()=>leave()}]);return;}
  const win=winner===myTeam;
  const btns=role==='solo'?[{label:'↻ REJOUER',fn:()=>Assault.start('solo',myName,oppName,diffKey,MAP.id)},{label:'MENU',fn:()=>leave(),alt:true}]
    :role==='host'?[{label:'↻ REVANCHE',fn:()=>{G.Net.send({t:'start',map:MAP.id});Assault.start('host',myName,oppName,null,MAP.id);}},{label:'MENU',fn:()=>leave(),alt:true}]
    :[{label:'MENU',fn:()=>leave(),alt:true}];
  const how=gdd()?`Le QG ${TEAM[1-winner].name.toLowerCase()} a été détruit.`:`Un ${win?'de vos tanks':'tank ennemi'} a pénétré la base ${TEAM[1-winner].name.toLowerCase()}.`;
  G.showEnd(win?'VICTOIRE':'DÉFAITE',win,`${how}<br>Carte : <b>${MAP.name}</b> · points restants : <b>${pts}</b>${role==='client'?'<br><span style="color:#9fd8ff">En attente d\'une revanche de l\'hôte…</span>':''}`,btns);
  G.say(win?'Victoire':'Défaite');
}
function leave(){const net=role!=='solo';Assault.stop();if(net)G.Net.close();G.toMenu();}
const hqEls=[$('hq0'),$('hq1')];

/* ---------- boucle ---------- */
let myName='',oppName='';
const Assault=G.Assault={
  get scene(){return scene;},
  get state(){return state;},
  get map(){return MAP;},
  start(r,me,opp,dk,mapId){
    useMap(G.Maps[mapId]||G.Maps.secteur);
    role=r;myTeam=r==='client'?1:0;myName=me||'';oppName=opp||'';
    units.forEach(u=>scene.remove(u.mesh));units=[];bullets.forEach(b=>scene.remove(b.mesh));bullets=[];mines.forEach(m=>scene.remove(m.mesh));mines=[];fx.clear();
    turrets.forEach((t,i)=>{G.setFlash(t.mesh,false);setOwner(t,MAP.turrets[i].team);t.hp=t.maxHp;t.alive=true;t.respawnT=0;t.head=MAP.turrets[i].team===1?0:Math.PI;t.flash=0;});
    outposts.forEach(o=>{setOutpost(o,-1,0);o.flash=0;o.capT=-1;o.capP=0;});
    hqs.forEach(h=>{h.hp=h.maxHp;h.flash=0;G.setFlash(h.mesh,false);});
    points=gdd()?[30,30]:[40,40];nextUnitId=1;nextMineId=1;events=[];snapT=sendT=incomeT=incomeT2=0;spawnSeq=[0,0];respawnT=[0,0];alertT=[0,0];clock=0;winner=-1;lastSnapAt=0;hqHurtT=[-99,-99];outHurtT=[];
    pilots[0].reset(0,MAP.spawnZ,Math.PI);pilots[1].reset(0,-MAP.spawnZ,0);pilots[0].net=pilots[1].net=null;
    for(const p of pilots){p.ammoM=AMMO_M;p.ammoH=AMMO_H;p.refT=0;p.heatOn=false;}
    pilots[myTeam].heatOn=gdd();if(r==='solo')pilots[1].heatOn=gdd();
    lastHp=100;G.camFlip=myTeam===1;const me0=pilots[myTeam];G.camT.set(me0.pos.x,0,me0.pos.z);
    hostWorld0=worldFor(0,true);hostWorld1=worldFor(1,true);clientWorld=worldFor(1,false);
    offNet.forEach(f=>f());offNet=[];
    if(r==='solo'){diffKey=DIFF[dk]?dk:'normal';diff=DIFF[diffKey];botReset();}
    else offNet=[G.Net.on('message',onMessage),G.Net.on('peerLeft',ev=>{if(role==='client'||ev.id===peerId)onPeerLeft();})];
    state='play';G.active=Assault;G.playing=true;G.showGame(true);G.music(true);$('ptsWrap').style.display='block';
    setupBuyPanel();
    $('btnHeavy').style.display=gdd()?'flex':'none';$('hqBars').style.display=gdd()?'block':'none';
    G.message(`${MAP.name} — ÉQUIPE ${TEAM[myTeam].name}`,3,TEAM[myTeam].css);
    if(r==='solo'){setTimeout(()=>{if(state==='play')G.message(`CAPITAINE ORAGE · ${diff.name}`,2.5,TEAM[1].css);},2600);G.say('Capitaine Orage entre en scène.');}else G.say('Assaut de secteur. Bonne chance.');
  },
  setPeer(id){peerId=id;},
  get debug(){return {units,turrets,outposts,pilots,points,role,buy,hurt,bot,hqs,mines,map:MAP,step:dt=>Assault.update(dt)};},
  stop(){state='off';G.playing=false;G.music(false);offNet.forEach(f=>f());offNet=[];G.camFlip=false;buyEl.className='';buyShown=null;$('ptsWrap').style.display='none';},
  action(a){
    if(a==='pause'||(a==='hidden'&&role==='solo')){if(state==='play')G.pause(role==='solo',leave);return;}
    if(state!=='play')return;
    const p=pilots[myTeam];if(!p.alive)return;
    if(a==='transform')p.transform(fx);
    else if(a==='special'){
      if(p.mode==='car'){p.boost();return;}
      if(p.missCd>0)return;
      if(gdd()&&p.ammoM<=0){announce('nop',myTeam,'ammo');return;}
      p.missCd=5;
      if(auth())fireMissiles(p);else{G.sfx.missile();G.Net.send({t:'act',a:'sp'});}
    }else if(a==='heavy'&&gdd()){
      if(p.ammoH<=0){announce('nop',myTeam,'ammo');return;}
      if(auth()){if(!dropMine(p))announce('nop',myTeam,'ammo');}else{G.sfx.buy();G.Net.send({t:'act',a:'heavy'});}
    }
  },
  update(dt){
    if(state==='off')return;
    clock+=dt;fx.update(dt);if(MAP.tick)MAP.tick(dt);
    if(state!=='play')return;
    const host=auth(),me=pilots[myTeam],other=pilots[1-myTeam];
    const inp=G.readInput(me.pos.x,me.pos.z);
    if(me.alive)me.control(dt,inp,host?hostWorld0:clientWorld);
    if(role!=='solo')smoothRemote(other,dt);
    if(host){
      const p1=pilots[1];
      if(role==='solo')botUpdate(dt);
      else{p1.inv-=dt;p1.missCd-=dt;p1.transT-=dt;if(p1.alive)p1.gun(dt,hostWorld1);}
      if(role!=='solo'&&p1.alive&&p1.boostT>0)for(const s of solidsFor(1)){if(s.rammable&&!s.dead&&s.rammed!=='r'+p1.boostId&&Math.hypot(s.pos.x-p1.pos.x,s.pos.z-p1.pos.z)<s.r+p1.radius+0.4){s.rammed='r'+p1.boostId;hurt(s,45,1);}}
      for(const t of[0,1]){const p=pilots[t];
        if(!p.alive){respawnT[t]-=dt;if(respawnT[t]<=0){spawnSeq[t]++;p.reset(0,MAP.spawnZ*sgn(t),t?0:Math.PI);p.net=null;p.ammoM=AMMO_M;p.ammoH=AMMO_H;p.heatOn=t===myTeam||role==='solo'?gdd():false;
          if(t===1&&role==='solo'){const bt=bot.buyT,q=bot.queue;botReset();bot.buyT=bt;bot.queue=q;}if(t===myTeam){lastHp=100;G.camT.set(p.pos.x,0,p.pos.z);}}}
        else{const at=canBuyAt(t,p);
          if(at){p.hp=Math.min(p.maxHp,p.hp+(at.where==='base'?12:8)*dt);
            if(gdd()){p.refT+=dt;if(p.refT>=(at.where==='base'?2:3.5)){p.refT=0;if(p.ammoM<AMMO_M)p.ammoM++;else if(p.ammoH<AMMO_H)p.ammoH++;}}}}
        alertT[t]-=dt;
        if(alertT[t]<=0&&(pilots[1-t].alive&&inBase(t,pilots[1-t].pos.x,pilots[1-t].pos.z,12)||units.some(u=>!u.dead&&u.team!==t&&inBase(t,u.pos.x,u.pos.z,14)))){alertT[t]=12;announce('base',t);}
      }
      if(me.alive&&me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;
      updateUnitsHost(dt);if(state!=='play')return;
      updateTurretsHost(dt);
      if(gdd()){updateCaptureHost(dt);updateMinesHost(dt);if(state!=='play')return;
        incomeT+=dt;if(incomeT>=1){incomeT-=1;for(const t of[0,1]){const n=1+outposts.filter(o=>o.owner===t).length;points[t]+=t===1&&role==='solo'?n*diff.inc:n;}}}
      else{
        incomeT+=dt;if(incomeT>=2){incomeT-=2;points[0]++;points[1]+=role==='solo'?diff.inc:1;}
        incomeT2+=dt;if(incomeT2>=5){incomeT2-=5;for(const t of turrets)if(!t.base&&t.owner>=0&&t.alive)points[t.owner]++;}}
      if(role==='host'){snapT+=dt;if(snapT>=SNAP){snapT=0;G.Net.send(packSnap(),peerId);}}
    }else{
      for(const u of units){if(!u.net)continue;const k=Math.min(1,dt*10);u.pos.x+=(u.net.x-u.pos.x)*k;u.pos.z+=(u.net.z-u.pos.z)*k;u.head=angLerp(u.head,u.net.h,dt*10);u.aux=angLerp(u.aux,u.net.aux,dt*10);
        if(u.flash>0){u.flash-=dt;if(u.flash<=0)G.setFlash(u.mesh,false);}}
      for(const t of turrets)if(t.flash>0){t.flash-=dt;if(t.flash<=0)G.setFlash(t.mesh,false);}
      for(const o of outposts)if(o.flash>0){o.flash-=dt;if(o.flash<=0)G.setFlash(o.mesh,false);}
      for(const h of hqs)if(h.flash>0){h.flash-=dt;if(h.flash<=0)G.setFlash(h.mesh,false);}
      sendT+=dt;if(sendT>=SEND){sendT=0;sendState();}
    }
    // poses et rendu
    for(const p of pilots)p.pose(dt,fx,clock);
    for(const u of units){
      if(u.dead)continue;u.t+=host?0:dt;
      if(u.tur)u.tur.rotation.y=u.aux;
      if(u.rot)u.rot.rotation.y+=dt*(u.type==='gun'?25:8);
      if(u.body){u.body.position.y=Math.sin(u.t*2)*0.3;u.shadow.position.y=-u.y+0.06;}
      u.mesh.rotation.y=u.head;u.mesh.position.set(u.pos.x,u.y,u.pos.z);setBar(u);
    }
    for(const t of turrets){const act=tActive(t);t.headM.visible=t.alive;t.headM.rotation.y=t.head;t.headM.position.y=act?2.2:1.7;setBar(t,undefined,act&&t.hp<t.maxHp);}
    for(const o of outposts){if(gdd())setBar(o,o.capP,o.capT>=0&&o.capP>0);else setBar(o);if(gdd()&&o.capT>=0)o.barFg.material=TEAM[o.capT].neon;}
    for(const h of hqs){const v=hqVulnerable(h);h.shield.visible=!v;setBar(h,undefined,true);h.core.visible=h.hp>0&&((clock*(v?6:1.5))|0)%2===0;}
    for(const m of mines)m.lamp.visible=((clock*3)|0)%2===0;
    updateBullets(dt);
    if(me.lock&&me.alive){const L=me.lock;reticle.visible=true;reticle.position.set(L.pos.x,(L.y||0)+0.15,L.pos.z);reticle.rotation.z+=dt*4;const s=Math.min(4,(L.r||1.6)/1.6);reticle.scale.set(s,s,1);}else reticle.visible=false;
    G.listener.x=me.pos.x;G.listener.z=me.pos.z;
    city.occlusion(me.pos.x,me.pos.z);
    const car=me.mode==='car';
    G.followCam(me.pos.x+(car?me.vel.x*0.3:Math.sin(me.aimA)*3),me.pos.z+(car?me.vel.z*0.3:Math.cos(me.aimA)*3),dt,false);
    let obj;
    if(!me.alive)obj=`RÉAPPARITION DANS ${Math.max(1,Math.ceil(respawnT[myTeam]))}…`;
    else if(gdd()){
      const o=outposts.find(o=>Math.hypot(o.pos.x-me.pos.x,o.pos.z-me.pos.z)<o.zr);
      if(o&&o.owner!==myTeam)obj=o.capT===myTeam?`CAPTURE DE L'AVANT-POSTE : ${Math.round(o.capP*100)} %`:'ZONE CONTESTÉE — ÉLIMINE LES ENNEMIS';
      else obj=hqVulnerable(hqs[1-myTeam])?`QG ${TEAM[1-myTeam].name} VULNÉRABLE — ATTAQUE !`:`DÉTRUIS LE QG ${TEAM[1-myTeam].name}`;
    }else obj=`AMÈNE UN TANK DANS LA BASE ${TEAM[1-myTeam].name}`;
    G.hudPilot(me,`${TEAM[myTeam].name} · ${units.filter(u=>!u.dead&&u.team===myTeam).length}/${MAXU} UNITÉS`,obj);
    if(gdd()){
      if(me.mode==='mech'){const t=`MISSILES ×${me.ammoM}`;if(G.hud.special.textContent!==t)G.hud.special.textContent=t;}
      const ht=`MINE ×${me.ammoH}`;if($('btnHeavy').textContent!==ht)$('btnHeavy').textContent=ht;
      hqs.forEach((h,i)=>{hqEls[i].style.width=(h.hp/h.maxHp*100).toFixed(1)+'%';});
    }
    ptsEl.textContent=Math.floor(points[myTeam]);
    refreshBuy();drawMini();G.musicTick();
    if(!host&&clock-lastSnapAt>6&&lastSnapAt>0){onPeerLeft();}
  }
};
})();
