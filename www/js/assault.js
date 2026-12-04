'use strict';
/* Mode « Assaut de secteur » en réseau local, 1 contre 1.
   L'hôte (équipe BLEU, base sud) simule la partie ; l'invité (équipe ROUGE, base nord) pilote son robot
   et reçoit l'état ~15 fois par seconde. Gagne la première équipe qui fait entrer un tank dans la base adverse. */
(function(){
const {$,R,TAU,M,box,basic,part,angLerp,angDiff,TEAM}=G;
const XB=80,ZB=130,LANES=[-55,0,55];
const COST={tank:15,dread:50,gun:20,fort:50,outpost:30};
const UNAME={tank:'HOVERTANK',dread:'DREADNOUGHT',gun:'GUNSHIP',fort:'FORTERESSE VOLANTE'};
const UTN=['tank','dread','gun','fort'],UT={tank:0,dread:1,gun:2,fort:3};
const ST={tank:{hp:120,sp:7,r:2.2,range:26,cd:2.0,dmg:12,reward:6,air:0},
          dread:{hp:520,sp:4.5,r:3.6,range:30,cd:1.1,dmg:16,reward:20,air:0},
          gun:{hp:110,sp:16,r:1.8,range:28,cd:0.45,dmg:4,reward:8,air:7},
          fort:{hp:600,sp:6,r:4.5,range:42,cd:1.6,dmg:7,reward:20,air:11}};
const MAXU=8,SNAP=1/15,SEND=1/20;
const sgn=t=>t===0?1:-1;
const auth=()=>role!=='client';
const inBase=(t,x,z,m)=>{m=m||0;const s=sgn(t),z0=s>0?101:-123,z1=s>0?123:-101;return x>-17-m&&x<17+m&&z>z0-m&&z<z1+m;};
const r1=v=>Math.round(v*10)/10,r2=v=>Math.round(v*100)/100;
const TPOS=(()=>{const h=[[-55,-25],[0,-28],[55,-72],[-27,-50]];return h.concat(h.map(([x,z])=>[-x,-z])).concat([[0,0]]).map(([x,z])=>({x,z,base:false,team:-1}))
  .concat([[-10,96,0],[10,96,0],[-10,-96,1],[10,-96,1]].map(([x,z,t])=>({x,z,base:true,team:t})));})();
const OPOS=[[-55,0],[55,0]];

let scene,city,fx,miniBg,built=false;
let role=null,myTeam=0,state='off',clock=0,points=[0,0],pilots=[],units=[],turrets=[],outposts=[],bullets=[];
let nextUnitId=1,events=[],snapT=0,sendT=0,incomeT=0,incomeT2=0,spawnSeq=[0,0],respawnT=[0,0],alertT=[0,0],lastHp=100,lane=+G.store.get('cops_lane',1)||1;
let offNet=[],reticle,winner=-1,lastSnapAt=0,peerId=null;

/* ---------- carte ---------- */
function build(){
  scene=G.newScene(0x120a26);scene.fog.far=125;
  const rnd=G.rng(7741);
  const gt=G.canvasTex(64,64,g=>{g.fillStyle='#2e2b3c';g.fillRect(0,0,64,64);g.fillStyle='#262333';g.fillRect(0,0,64,2);g.fillRect(0,0,2,64);
    for(let i=0;i<120;i++){g.fillStyle=`rgba(255,255,255,${(Math.random()*0.05).toFixed(3)})`;g.fillRect(Math.random()*64|0,Math.random()*64|0,2,2);}});
  gt.repeat.set(160/8,260/8);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(160,260),new THREE.MeshLambertMaterial({map:gt}));ground.rotation.x=-Math.PI/2;scene.add(ground);
  const outer=new THREE.Mesh(new THREE.PlaneGeometry(700,800),G.lam(0x0c0816));outer.rotation.x=-Math.PI/2;outer.position.y=-0.1;scene.add(outer);
  const rt=G.canvasTex(32,64,g=>{g.fillStyle='#1d1c25';g.fillRect(0,0,32,64);g.fillStyle='#d8b23a';g.fillRect(15,4,2,28);g.fillStyle='rgba(255,255,255,.35)';g.fillRect(1,0,1,64);g.fillRect(30,0,1,64);});
  const road=(x,z,len,horiz)=>{const t=rt.clone();t.needsUpdate=true;t.repeat.set(1,len/16);const m=new THREE.Mesh(new THREE.PlaneGeometry(14,len),new THREE.MeshLambertMaterial({map:t}));
    m.rotation.order='YXZ';if(horiz)m.rotation.y=Math.PI/2;m.rotation.x=-Math.PI/2;m.position.set(x,0.02,z);scene.add(m);};
  LANES.forEach(x=>road(x,0,200,false));[-93,-50,0,50,93].forEach(z=>road(0,z,160,true));
  const wm=G.lam(0x56506e);
  [[0,-ZB-1,2*XB+4,2],[0,ZB+1,2*XB+4,2],[-XB-1,0,2,2*ZB+4],[XB+1,0,2,2*ZB+4]].forEach(([x,z,w,d])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,3,d),wm);m.position.set(x,1.5,z);scene.add(m);});
  city=G.createCity(scene,{minX:-XB,maxX:XB,minZ:-ZB,maxZ:ZB});
  // pâtés de maisons : générés au nord puis copiés en miroir au sud (carte équitable)
  const XR=[[-80,-62],[-48,-7],[7,48],[62,80]],ZR=[[-86,-57],[-43,-7]];
  const half=[];
  for(const[x0,x1]of XR)for(const[z0,z1]of ZR){
    const w=x1-x0,d=z1-z0,nx=w>25?2:1,nz=d>25?2:1,cw=(w-(nx-1)*4)/nx,cd=(d-(nz-1)*4)/nz;
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){if(rnd()>0.78)continue;
      const bw=cw*(0.7+rnd()*0.3),bd=cd*(0.7+rnd()*0.3);
      half.push([x0+i*(cw+4)+cw/2,z0+j*(cd+4)+cd/2,+bw.toFixed(1),+bd.toFixed(1),+(8+rnd()*16).toFixed(1)]);}}
  for(const[x0,x1]of[[-80,-26],[26,80]]){half.push([(x0+x1)/2,-115,x1-x0-6,16,+(10+rnd()*10).toFixed(1)]);}
  const brnd=G.rng(99);
  for(const b of half){city.add(b[0],b[1],b[2],b[3],b[4],brnd);city.add(-b[0],-b[1],b[2],b[3],b[4],brnd);}
  // bases
  for(const t of[0,1]){
    const s=sgn(t),T=TEAM[t],wall=G.lam(t?0x5a2430:0x24365a),floor=G.lam(t?0x3a1a24:0x1a2a44);
    const f=new THREE.Mesh(new THREE.PlaneGeometry(36,24),floor);f.rotation.x=-Math.PI/2;f.position.set(0,0.03,112*s);scene.add(f);
    for(const[x,z,w,d]of[[0,124,36,2],[-18,112,2,24],[18,112,2,24],[-12,100,12,2],[12,100,12,2]]){
      city.add(x,z*s,w,d,3.5,brnd,{mat:wall});const n=new THREE.Mesh(box(w+0.1,0.3,d+0.1),T.neon);n.position.set(x,3.6,z*s);scene.add(n);}
    city.add(0,118*s,12,5,7,brnd,{mat:G.lam(t?0x7a2a38:0x2a4a8a)});
    const sign=new THREE.Mesh(box(8,1.6,0.3),T.neon);sign.position.set(0,5,(118-2.7)*s);scene.add(sign);
    const pad=new THREE.Mesh(new THREE.RingGeometry(5,5.6,24),T.neon);pad.rotation.x=-Math.PI/2;pad.position.set(0,0.05,108*s);scene.add(pad);
  }
  fx=G.createFx(scene);
  pilots=[new G.Pilot(scene,0),new G.Pilot(scene,1)];pilots.forEach(p=>p.kind='p');
  reticle=new THREE.Mesh(new THREE.RingGeometry(1.8,2.3,4),M.yellow);reticle.rotation.x=-Math.PI/2;reticle.visible=false;scene.add(reticle);
  turrets=TPOS.map((p,i)=>makeTurret(i,p));
  outposts=OPOS.map((p,i)=>makeOutpost(i,p[0],p[1]));
  miniBg=document.createElement('canvas');miniBg.width=miniBg.height=120;
  const g=miniBg.getContext('2d');g.fillStyle='#0a0f22';g.fillRect(0,0,120,120);
  g.fillStyle='#2b3760';for(const b of city.buildings)if(b.h>4){const a=mm(b.minX,b.minZ),c=mm(b.maxX,b.maxZ);g.fillRect(Math.min(a.x,c.x),Math.min(a.y,c.y),Math.abs(c.x-a.x),Math.abs(c.y-a.y));}
  built=true;
}
const MS=120/262,MOX=(120-160*MS)/2;
function mm(x,z){return G.camFlip?{x:MOX+(XB-x)*MS,y:(ZB-z)*MS+1}:{x:MOX+(x+XB)*MS,y:(z+ZB)*MS+1};}

function hpBar(o,w,y){
  const g=new THREE.Group();g.position.y=y;
  const bg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.5),M.black),fg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.5),M.green);
  fg.position.z=0.01;bg.userData.noflash=fg.userData.noflash=true;g.add(bg,fg);o.mesh.add(g);o.bar=g;o.barFg=fg;o.barW=w;
}
function setBar(o){if(!o.bar)return;o.bar.quaternion.copy(G.camera.quaternion);const s=Math.max(0.001,o.hp/o.maxHp);o.barFg.scale.x=s;o.barFg.position.x=-(1-s)*o.barW/2;o.bar.visible=s<0.999&&o.hp>0;}
const ownerMat=o=>o<0?basic(0xd8d090):TEAM[o].neon;

function makeTurret(i,p){
  const t={kind:'t',i,pos:new THREE.Vector3(p.x,0,p.z),base:p.base,owner:p.team,hp:p.base?200:80,maxHp:p.base?200:80,alive:true,head:0,cd:R(0.5,2),burst:0,respawnT:0,r:p.base?2.2:1.7,flash:0,mesh:new THREE.Group(),dead:false};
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
  const o={kind:'o',i,pos:new THREE.Vector3(x,0,z),owner:-1,hp:0,maxHp:300,r:3,mesh:new THREE.Group(),flash:0,dead:true};
  const g=o.mesh;
  o.pad=new THREE.Mesh(new THREE.RingGeometry(8.4,9,32),ownerMat(-1));o.pad.rotation.x=-Math.PI/2;o.pad.position.y=0.05;o.pad.userData.noflash=true;g.add(o.pad);
  o.cross=new THREE.Mesh(new THREE.RingGeometry(2,3.2,4),ownerMat(-1));o.cross.rotation.x=-Math.PI/2;o.cross.position.y=0.06;o.cross.userData.noflash=true;g.add(o.cross);
  const b=new THREE.Group();g.add(b);o.bld=b;b.visible=false;
  o.body=part(box(5,4,5),M.gray,0,2,0,b);part(box(5.2,0.4,5.2),M.dark,0,4.2,0,b);part(box(0.3,4,0.3),M.gray,1.6,6.2,1.6,b);
  o.lamp=part(box(0.8,0.8,0.8),ownerMat(-1),1.6,8.4,1.6,b);o.lamp.userData.noflash=true;
  hpBar(o,4,7);g.position.copy(o.pos);scene.add(g);return o;
}
function setOutpost(o,owner,hp){
  if(o.owner!==owner){G.setFlash(o.mesh,false);o.owner=owner;o.dead=owner<0;o.bld.visible=owner>=0;
    const m=ownerMat(owner);o.pad.material=m;o.cross.material=m;o.lamp.material=m;if(owner>=0)o.body.material=owner?M.rBody:M.blue;}
  o.hp=hp;
}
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
function bulletMesh(kind,team){
  if(kind==='m'){const g=new THREE.Group();part(box(0.4,0.4,1.4),M.white,0,0,0,g);part(box(0.42,0.42,0.3),team===1?M.orange:M.cyan,0,0,0.7,g);return g;}
  if(kind==='p')return new THREE.Mesh(box(0.35,0.35,1.6),basic(team===1?0xffb060:0xa8ecff));
  if(kind==='shell')return new THREE.Mesh(box(0.8,0.8,0.8),M.orange);
  return new THREE.Mesh(box(0.55,0.55,0.9),team<0?basic(0xffe060):basic(team?0xff4a5a:0x3aa0ff));
}

/* ---------- requêtes communes ---------- */
function refOf(e){return e?(e.kind+(e.kind==='u'?e.id:e.kind==='p'?e.team:e.i)):'';}
function entOf(ref){
  if(!ref)return null;const k=ref[0],n=+ref.slice(1);
  if(k==='u')return units.find(u=>u.id===n&&!u.dead)||null;
  if(k==='p'){const p=pilots[n];return p&&p.alive?p:null;}
  if(k==='t'){const t=turrets[n];return t&&t.alive?t:null;}
  if(k==='o'){const o=outposts[n];return o&&o.owner>=0?o:null;}
  return null;
}
function hostileTo(team){
  const out=[];const p=pilots[1-team];if(p.alive)out.push(p);
  for(const u of units)if(!u.dead&&u.team!==team)out.push(u);
  for(const t of turrets)if(t.alive&&t.owner!==team)out.push(t);
  for(const o of outposts)if(o.owner>=0&&o.owner!==team)out.push(o);
  return out;
}
function solidsFor(team){
  const out=[];
  for(const u of units)if(!u.dead&&!ST[u.type].air){u.rammable=u.team!==team;out.push(u);}
  for(const t of turrets)if(t.alive){t.rammable=t.owner!==team;out.push(t);}
  for(const o of outposts)if(o.owner>=0){o.rammable=o.owner!==team;out.push(o);}
  const op=pilots[1-team];if(op.alive)out.push({pos:op.pos,r:op.radius,dead:false,rammable:false});
  return out;
}
function nearestIn(list,x,z,range){let best=null,bd=range;for(const e of list){const d=Math.hypot(e.pos.x-x,e.pos.z-z)-(e.r||1.5)*0.5;if(d<bd){bd=d;best=e;}}return best;}
function canBuyAt(team,p){
  if(!p.alive)return null;
  if(inBase(team,p.pos.x,p.pos.z))return {where:'base'};
  for(const o of outposts)if(o.owner===team&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<9)return {where:'out',o};
  return null;
}
function padAt(p){for(const o of outposts)if(o.owner<0&&Math.hypot(o.pos.x-p.pos.x,o.pos.z-p.pos.z)<9)return o;return null;}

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
  G.sfx.missile();
  const cand=hostileTo(p.team).filter(e=>Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)<55).sort((a,b)=>Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)-Math.hypot(b.pos.x-p.pos.x,b.pos.z-p.pos.z));
  for(let i=0;i<4;i++){const a=p.aimA+(i-1.5)*0.55,sp=22;
    spawnBullet({x:p.pos.x+Math.sin(a)*1.2,y:5,z:p.pos.z+Math.cos(a)*1.2,vx:Math.sin(a)*sp,vz:Math.cos(a)*sp,kind:'m',team:p.team,dmg:40,splash:6,life:3,tgt:cand.length?refOf(cand[i%cand.length]):'',send:true});}
}
function hitTest(b){
  // renvoie l'entité touchée (ou null) ; une balle touche tout ce qui n'est pas de son équipe
  for(const p of pilots)if(p.alive&&p.team!==b.team&&Math.hypot(p.pos.x-b.x,p.pos.z-b.z)<p.radius-0.1+b.rad)return p;
  for(const u of units)if(!u.dead&&u.team!==b.team&&Math.hypot(u.pos.x-b.x,u.pos.z-b.z)<u.r+b.rad)return u;
  if(b.team>=0){
    for(const t of turrets)if(t.alive&&t.owner!==b.team&&Math.hypot(t.pos.x-b.x,t.pos.z-b.z)<t.r+b.rad)return t;
    for(const o of outposts)if(o.owner>=0&&o.owner!==b.team&&Math.hypot(o.pos.x-b.x,o.pos.z-b.z)<o.r+b.rad)return o;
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
    else if(city.inBuilding(b.x,b.z,b.y)){done=true;fx.sparks(b.x,b.y,b.z,0xffe060);}
    else if((hitE=hitTest(b))){done=true;if(!b.splash)fx.sparks(b.x,b.y,b.z,0xffffff);}
    if(done){
      if(host&&!b.cosmetic){
        if(b.splash){boom(b.x,b.y,b.z,1.2);for(const e of hostileTo(b.team)){const d=Math.hypot(e.pos.x-b.x,e.pos.z-b.z);if(d<b.splash+(e.r||1.6))hurt(e,b.dmg*(1-Math.min(0.7,d/(b.splash+(e.r||1.6)+2))),b.team);}}
        else if(hitE)hurt(hitE,b.dmg,b.team);
      }
      scene.remove(b.mesh);bullets[i]=bullets[bullets.length-1];bullets.pop();continue;}
    b.mesh.position.set(b.x,b.y,b.z);b.mesh.rotation.y=Math.atan2(b.vx,b.vz);
  }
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
    case 'out':txt=`AVANT-POSTE ${tn} CONSTRUIT`;voice=`Avant-poste ${tn.toLowerCase()} construit`;G.sfx.capture();break;
    case 'outlost':txt=`AVANT-POSTE ${tn} DÉTRUIT`;voice=`Avant-poste ${tn.toLowerCase()} détruit`;break;
    case 'kill':txt=mine?'VOUS ÊTES DÉTRUIT':`PILOTE ${tn} DÉTRUIT`;voice=`Pilote ${tn.toLowerCase()} détruit`;break;
    case 'buy':if(!mine)return;txt=`${UNAME[extra]} DÉPLOYÉ`;voice=`${UNAME[extra].toLowerCase()} déployé`;G.sfx.buy();break;
    case 'ebuy':if(mine)return;txt=`L'ENNEMI DÉPLOIE : ${UNAME[extra]}`;break;
    case 'nop':if(!mine)return;txt=extra==='max'?'LIMITE D\'UNITÉS ATTEINTE':'ACHAT IMPOSSIBLE';G.sfx.deny();break;
    case 'bturret':txt=mine?'TOURELLE DE BASE PERDUE':'TOURELLE DE BASE ENNEMIE DÉTRUITE';break;
  }
  if(txt)G.message(txt,2.6,col);
  if(voice)G.say(voice);
}

/* ---------- logique hôte ---------- */
function hurt(e,d,by){
  if(e.kind==='p'){
    if(!e.alive||e.inv>0)return;if(role==='solo'&&by===1)d*=diff.dmg;e.hp-=d*(e.mode==='car'?1.25:1);
    if(e.hp<=0){e.hp=0;e.alive=false;respawnT[e.team]=5;if(by>=0&&by!==e.team)points[by]+=25;boom(e.pos.x,2,e.pos.z,3.2);announce('kill',e.team);}
    return;}
  if(e.kind==='u'){
    if(e.dead)return;e.hp-=d;flash(e);
    if(e.hp<=0){e.dead=true;if(by>=0&&by!==e.team)points[by]+=ST[e.type].reward;boom(e.pos.x,e.y+1,e.pos.z,e.type==='tank'||e.type==='gun'?2:3.4);scene.remove(e.mesh);}
    return;}
  if(e.kind==='t'){
    if(!e.alive)return;e.hp-=d;flash(e);
    if(e.hp<=0){
      if(e.base){e.alive=false;e.hp=0;e.respawnT=40;if(by>=0)points[by]+=15;boom(e.pos.x,2,e.pos.z,2.2);announce('bturret',e.owner);}
      else if(by>=0){setOwner(e,by);e.hp=e.maxHp;points[by]+=10;boom(e.pos.x,2,e.pos.z,1.8);announce('cap',by);}
      else e.hp=1;}
    return;}
  if(e.kind==='o'){
    if(e.owner<0)return;e.hp-=d;flash(e);
    if(e.hp<=0){const was=e.owner;boom(e.pos.x,2,e.pos.z,3);setOutpost(e,-1,0);if(by>=0)points[by]+=15;announce('outlost',was);}
  }
}
function flash(e){if(e.flash<=0)G.setFlash(e.mesh,true);e.flash=0.07;}
function pathFor(team,laneX,fromOutpost){
  const s=sgn(team),w=[];
  if(!fromOutpost)w.push({x:laneX,z:93*s});
  w.push({x:laneX,z:-93*s},{x:0,z:-93*s},{x:0,z:-116*s});return w;
}
function buy(team,what,laneIdx){
  const p=pilots[team],at=canBuyAt(team,p);
  if(what==='outpost'){
    const pad=padAt(p);
    if(!pad||points[team]<COST.outpost){announce('nop',team);return;}
    points[team]-=COST.outpost;setOutpost(pad,team,pad.maxHp);announce('out',team);return;}
  if(!at||!(what in ST)||points[team]<COST[what]){announce('nop',team);return;}
  if(units.filter(u=>!u.dead&&u.team===team).length>=MAXU){announce('nop',team,'max');return;}
  spawnUnit(team,what,laneIdx,at);
}
function spawnUnit(team,what,laneIdx,at){
  points[team]-=COST[what];
  const s=sgn(team),out=!!(at&&at.where==='out');let x,z,laneX=LANES[laneIdx]!==undefined?LANES[laneIdx]:0;
  if(out){x=at.o.pos.x;z=at.o.pos.z-6*s;laneX=at.o.pos.x;}else{x=0;z=(ST[what].air?110:96)*s;}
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
      if(inBase(1-u.team,u.pos.x,u.pos.z)){finish(u.team);return;}
    }else{
      let gx,gz;
      if(u.type==='gun'){const p=pilots[u.team];if(p.alive){const a=p.legA+Math.PI*0.75;gx=p.pos.x+Math.sin(a)*7;gz=p.pos.z+Math.cos(a)*7;}else{gx=0;gz=90*sgn(u.team);}
        if(tgt){const a=u.t*0.8;gx=tgt.pos.x+Math.cos(a)*12;gz=tgt.pos.z+Math.sin(a)*12;}}
      else{const a=u.t*0.15;gx=Math.cos(a)*14;gz=80*sgn(u.team)+Math.sin(a)*10;
        if(tgt&&Math.hypot(tgt.pos.x,tgt.pos.z-80*sgn(u.team))<45){gx=(gx+tgt.pos.x)/2;gz=(gz+tgt.pos.z)/2;}}
      const mx=gx-u.pos.x,mz=gz-u.pos.z,ml=Math.hypot(mx,mz);
      if(ml>0.5){const sp=Math.min(s.sp,ml*1.5);u.pos.x+=mx/ml*sp*dt;u.pos.z+=mz/ml*sp*dt;}
      city.collide(u.pos,u.r);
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
    if(!t.alive){t.respawnT-=dt;if(t.respawnT<=0){t.alive=true;t.hp=t.maxHp;}continue;}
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
}
function finish(team){
  if(state!=='play')return;winner=team;state='end';
  if(role==='host')G.Net.send({t:'end',w:team});showEnd();
}


/* ---------- robot adverse (mode solo) : « Capitaine Orage » ---------- */
const DIFF={facile:{name:'FACILE',err:0.3,react:0.6,buy:13,maxU:3,inc:0.6,miss:0.25,strafe:0.5,dmg:0.6,first:25,dread:false},
            normal:{name:'NORMAL',err:0.14,react:0.35,buy:7,maxU:6,inc:1,miss:0.6,strafe:0.8,dmg:1,first:10,dread:true},
            difficile:{name:'DIFFICILE',err:0.05,react:0.2,buy:4.5,maxU:8,inc:1.3,miss:1,strafe:1,dmg:1.15,first:4,dread:true}};
let diffKey='normal',diff=DIFF.normal;
// graphe des routes : 3 voies × 5 routes + entrées des bases
const NODES=[],ADJ=[],NEXT=[],DIST=[];
(function(){
  const zs=[-93,-50,0,50,93];
  LANES.forEach(x=>zs.forEach(z=>NODES.push({x,z})));NODES.push({x:0,z:108},{x:0,z:-108});
  NODES.forEach(()=>ADJ.push([]));
  const idx=(x,z)=>NODES.findIndex(n=>n.x===x&&n.z===z);
  const link=(a,b)=>{const d=Math.hypot(NODES[a].x-NODES[b].x,NODES[a].z-NODES[b].z);ADJ[a].push([b,d]);ADJ[b].push([a,d]);};
  LANES.forEach(x=>{for(let i=0;i<zs.length-1;i++)link(idx(x,zs[i]),idx(x,zs[i+1]));});
  zs.forEach(z=>{for(let j=0;j<LANES.length-1;j++)link(idx(LANES[j],z),idx(LANES[j+1],z));});
  link(idx(0,93),idx(0,108));link(idx(0,-93),idx(0,-108));
  const n=NODES.length;for(let i=0;i<n;i++){NEXT.push(new Array(n).fill(-1));DIST.push(new Array(n).fill(Infinity));}
  for(let t=0;t<n;t++){ // Dijkstra depuis chaque cible : prev[v] = prochain nœud de v vers t
    const dist=new Array(n).fill(Infinity),prev=new Array(n).fill(-1),done=new Array(n).fill(false);dist[t]=0;
    for(let k=0;k<n;k++){let u=-1;for(let i=0;i<n;i++)if(!done[i]&&(u<0||dist[i]<dist[u]))u=i;if(u<0||dist[u]===Infinity)break;done[u]=true;
      for(const[v,w]of ADJ[u])if(dist[u]+w<dist[v]){dist[v]=dist[u]+w;prev[v]=u;}}
    for(let v=0;v<n;v++){NEXT[v][t]=prev[v];DIST[v][t]=dist[v];}
  }
})();
function nearestNodes(x,z,k){return NODES.map((n,i)=>[i,Math.hypot(n.x-x,n.z-z)]).sort((a,b)=>a[1]-b[1]).slice(0,k);}
function waypoint(px,pz,gx,gz){
  if(Math.hypot(gx-px,gz-pz)<20)return {x:gx,z:gz};
  const T=nearestNodes(gx,gz,1)[0][0];
  let S=-1,best=Infinity;for(const[i,d]of nearestNodes(px,pz,3)){const c=d+DIST[i][T];if(c<best){best=c;S=i;}}
  if(Math.hypot(NODES[S].x-px,NODES[S].z-pz)<6){if(S===T)return {x:gx,z:gz};return NODES[NEXT[S][T]];}
  return NODES[S];
}
const bot={};
function botReset(){Object.assign(bot,{state:'',goal:{x:0,z:-90},tgt:null,decT:0,errA:0,errT:0,transCd:2,buyT:diff.first,stuckT:0,stuckA:0,checkT:1,lastX:0,lastZ:-108,side:1,sideT:1});}
const alive=e=>e&&(e.kind==='p'?e.alive:e.kind==='t'?e.alive:e.kind==='o'?e.owner>=0:!e.dead);
function botThink(){
  const p=pilots[1],foes=hostileTo(1),near=(e,r)=>Math.hypot(e.pos.x-p.pos.x,e.pos.z-p.pos.z)<r;
  // 1. repli pour se soigner
  if(p.hp<p.maxHp*0.35||(bot.state==='retreat'&&p.hp<p.maxHp*0.9)){bot.state='retreat';bot.goal={x:0,z:-110};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,26);return;}
  // 2. défense de la base
  const threat=foes.filter(e=>(e.kind==='u'||e.kind==='p')&&Math.hypot(e.pos.x,e.pos.z+108)<48);
  if(threat.length){bot.state='defend';bot.tgt=nearestIn(threat,p.pos.x,p.pos.z,999);bot.goal={x:bot.tgt.pos.x,z:bot.tgt.pos.z};return;}
  // 3. duel contre le joueur s'il est proche
  const ep=pilots[0];
  if(ep.alive&&near(ep,30)){bot.state='duel';bot.tgt=ep;bot.goal={x:ep.pos.x,z:ep.pos.z};return;}
  // 4. avant-poste
  const pad=outposts.filter(o=>o.owner<0).sort((a,b)=>Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)-Math.hypot(b.pos.x-p.pos.x,b.pos.z-p.pos.z))[0];
  if(pad&&points[1]>=COST.outpost+10&&(bot.state==='outpost'||Math.random()<0.5)){bot.state='outpost';bot.goal={x:pad.pos.x,z:pad.pos.z};bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,28);return;}
  // 5. capture de la tourelle la plus proche
  const caps=turrets.filter(t=>t.alive&&t.owner!==1&&!t.base).sort((a,b)=>Math.hypot(a.pos.x-p.pos.x,a.pos.z-p.pos.z)-Math.hypot(b.pos.x-p.pos.x,b.pos.z-p.pos.z));
  if(caps.length&&Math.hypot(caps[0].pos.x-p.pos.x,caps[0].pos.z-p.pos.z)<95){bot.state='capture';bot.tgt=caps[0];bot.goal={x:caps[0].pos.x,z:caps[0].pos.z};return;}
  // 6. offensive : accompagner le tank le plus avancé, sinon attaquer la base bleue
  const lead=units.filter(u=>!u.dead&&u.team===1&&!ST[u.type].air).sort((a,b)=>b.pos.z-a.pos.z)[0];
  bot.state='push';bot.goal=lead?{x:lead.pos.x,z:lead.pos.z-6}:{x:0,z:88};
  bot.tgt=nearestIn(foes,p.pos.x,p.pos.z,34);
}
function botBuy(dt){
  bot.buyT-=dt;if(bot.buyT>0)return;bot.buyT=diff.buy*R(0.8,1.25);
  const mine=units.filter(u=>!u.dead&&u.team===1);if(mine.length>=diff.maxU)return;
  const pts=points[1],air=mine.filter(u=>ST[u.type].air).length;
  const threat=units.some(u=>!u.dead&&u.team===0&&Math.hypot(u.pos.x,u.pos.z+108)<65)||(pilots[0].alive&&inBase(1,pilots[0].pos.x,pilots[0].pos.z,20));
  let what=null;
  if(threat&&air<2)what=pts>=COST.fort&&Math.random()<0.4?'fort':pts>=COST.gun?'gun':null;
  else if(diff.dread&&pts>=COST.dread&&Math.random()<0.35)what='dread';
  else if(pts>=COST.tank&&!(diffKey==='difficile'&&pts<COST.dread&&Math.random()<0.3))what='tank';
  else if(pts>=COST.gun&&air<1&&Math.random()<0.3)what='gun';
  if(!what)return;
  // voie : celle où le joueur a le moins de tourelles
  const score=LANES.map(x=>turrets.filter(t=>t.alive&&t.owner===0&&Math.abs(t.pos.x-x)<20).length+Math.random()*1.5);
  spawnUnit(1,what,score.indexOf(Math.min(...score)),null);
}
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
  bot.losT=(bot.losT||0)-dt;if(bot.losT<=0){bot.losT=0.15;bot.los=tg?clearShot(p.pos.x,p.pos.z,tg.pos.x,tg.pos.z):false;}
  if(tg&&td<30&&bot.los&&bot.state!=='retreat'){
    const ux=(tg.pos.x-p.pos.x)/td,uz=(tg.pos.z-p.pos.z)/td,want=tg.kind==='t'?11:15,rad=clampN((td-want)/8);
    bot.sideT-=dt;if(bot.sideT<=0){bot.side*=-1;bot.sideT=R(1,2.6);}
    mx=ux*rad-uz*bot.side*diff.strafe*0.8;mz=uz*rad+ux*bot.side*diff.strafe*0.8;
  }else if(tg&&td<30&&!bot.los&&bot.state!=='retreat'){const w=waypoint(p.pos.x,p.pos.z,tg.pos.x,tg.pos.z);mx=w.x-p.pos.x;mz=w.z-p.pos.z;
  }else if(dist>2.5){const w=waypoint(p.pos.x,p.pos.z,gx,gz);mx=w.x-p.pos.x;mz=w.z-p.pos.z;}
  const ml=Math.hypot(mx,mz);if(ml>1){mx/=ml;mz/=ml;}
  bot.checkT-=dt;
  if(bot.checkT<=0){bot.checkT=0.8;if(Math.hypot(p.pos.x-bot.lastX,p.pos.z-bot.lastZ)<1.2&&ml>0.4&&!(bot.stuckT>0)){bot.stuckT=R(0.5,1.1);bot.stuckA=Math.random()*TAU;}bot.lastX=p.pos.x;bot.lastZ=p.pos.z;}
  if(bot.stuckT>0){bot.stuckT-=dt;mx=Math.sin(bot.stuckA);mz=Math.cos(bot.stuckA);}
  let ax=0,az=0,fire=false;
  if(tg&&td<36&&bot.los){
    bot.errT-=dt;if(bot.errT<=0){bot.errT=R(0.3,0.8);bot.errA=R(-1,1)*diff.err;}
    const a=Math.atan2(tg.pos.x-p.pos.x,tg.pos.z-p.pos.z)+bot.errA;ax=Math.sin(a);az=Math.cos(a);fire=true;
  }
  bot.transCd-=dt;
  const wantCar=(!tg||td>40)&&(dist>55||bot.state==='retreat');
  if(bot.transCd<=0&&wantCar!==(p.mode==='car')&&p.transform(fx))bot.transCd=3;
  if(p.mode==='mech'&&p.missCd<=0&&tg&&td<34&&Math.random()<diff.miss*dt*1.5){p.missCd=5;fireMissiles(p);}
  if(p.mode==='car'&&!tg&&dist>60&&p.boostCd<=0&&diffKey!=='facile'&&Math.random()<dt*0.4)p.boost();
  p.control(dt,{mx,my:mz,ax,ay:az,fire},hostWorld1);
}
const clampN=v=>v<-1?-1:v>1?1:v;
function clearShot(ax,az,bx,bz){const d=Math.hypot(bx-ax,bz-az),n=Math.ceil(d/2);for(let i=1;i<n;i++){const k=i/n;if(city.inBuilding(ax+(bx-ax)*k,az+(bz-az)*k,3))return false;}return true;}

/* ---------- interfaces pilotes ---------- */
function worldFor(team,host){
  return {
    collide:(p,r)=>city.collide(p,r),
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
    }else if(msg.t==='act'){if(p.alive&&p.mode==='mech'&&p.missCd<=0){p.missCd=4.8;fireMissiles(p);}}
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
    pl:pilots.map((p,i)=>[r1(p.pos.x),r1(p.pos.z),r1(p.vel.x),r1(p.vel.z),p.mode==='car'?1:0,r2(p.aimA),r2(p.legA),r2(p.carA),Math.ceil(p.hp),p.alive?1:0,spawnSeq[i],p.boostT>0?1:0,Math.ceil(respawnT[i])]),
    u:units.filter(u=>!u.dead).map(u=>[u.id,UT[u.type],u.team,r1(u.pos.x),r1(u.pos.z),r2(u.head),r2(u.aux),Math.ceil(u.hp)]),
    tu:turrets.map(t=>[t.owner,Math.ceil(t.hp),r2(t.head),t.alive?1:0]),
    op:outposts.map(o=>[o.owner,Math.ceil(o.hp)]),ev};
}
function applySnap(m){
  lastSnapAt=clock;points=m.pts;
  // pilote de l'hôte
  const a=m.pl[0],p0=pilots[0];
  if(!p0.net||a[10]!==p0.seq){p0.seq=a[10];p0.pos.set(a[0],0,a[1]);}
  p0.net={x:a[0],z:a[1],vx:a[2],vz:a[3],m:a[4]?'car':'mech',a:a[5],l:a[6],c:a[7]};p0.hp=a[8];p0.alive=!!a[9];p0.boostT=a[11]?0.1:0;
  // mon pilote
  const b=m.pl[1],me=pilots[1];
  respawnT[1]=b[12];
  if(b[10]!==spawnSeq[1]){spawnSeq[1]=b[10];me.reset(b[0],b[1],0);lastHp=me.hp;G.camT.set(b[0],0,b[1]);}
  else{me.alive=!!b[9];me.hp=b[8];if(me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;}
  // unités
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
  m.op.forEach((r,i)=>{const o=outposts[i];if(r[0]===o.owner&&r[1]<o.hp)flash(o);setOutpost(o,r[0],r[1]);});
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
function refreshBuy(){
  const p=pilots[myTeam],at=canBuyAt(myTeam,p),pad=p.alive?padAt(p):null;
  const mode=at?'units':pad?'pad':'';
  if(mode!==buyShown){buyShown=mode;buyEl.className=mode?'show '+mode:'';}
  if(mode){const pts=points[myTeam];
    buyEl.querySelectorAll('[data-u]').forEach(b=>b.classList.toggle('off',pts<COST[b.dataset.u]));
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
  const c=$('mini').getContext('2d');c.drawImage(miniBg,0,0);
  for(const t of[0,1]){const a=mm(-17,t?-123:101),b=mm(17,t?-101:123);c.strokeStyle=TEAM[t].css;c.lineWidth=1.5;c.strokeRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));}
  for(const t of turrets){if(!t.alive)continue;const q=mm(t.pos.x,t.pos.z);c.fillStyle=t.owner<0?'#d8d090':TEAM[t.owner].css;c.fillRect(q.x-2,q.y-2,4,4);}
  for(const o of outposts){const q=mm(o.pos.x,o.pos.z);c.strokeStyle=o.owner<0?'#d8d090':TEAM[o.owner].css;c.lineWidth=1;c.strokeRect(q.x-3.5,q.y-3.5,7,7);if(o.owner>=0){c.fillStyle=TEAM[o.owner].css;c.fillRect(q.x-2,q.y-2,4,4);}}
  for(const u of units){if(u.dead)continue;const q=mm(u.pos.x,u.pos.z),s=u.type==='dread'||u.type==='fort'?4:2.5;c.fillStyle=TEAM[u.team].css;c.fillRect(q.x-s/2,q.y-s/2,s,s);}
  for(const p of pilots){if(!p.alive)continue;const q=mm(p.pos.x,p.pos.z);G.drawMiniPlayer(c,q.x,q.y,(p.mode==='car'?p.carA:p.legA)+(G.camFlip?Math.PI:0),p.team===myTeam?'#fff':TEAM[p.team].css);}
}
function showEnd(){
  G.playing=false;G.music(false);G.resetSticks();buyEl.className='';buyShown=null;
  const pts=points[myTeam];
  if(winner===-2){G.showEnd('ADVERSAIRE DÉCONNECTÉ',false,'La partie est interrompue.',[{label:'MENU',fn:()=>leave()}]);return;}
  const win=winner===myTeam;
  const btns=role==='solo'?[{label:'↻ REJOUER',fn:()=>Assault.start('solo',myName,oppName,diffKey)},{label:'MENU',fn:()=>leave(),alt:true}]:role==='host'?[{label:'↻ REVANCHE',fn:()=>{G.Net.send({t:'start'});Assault.start('host',myName,oppName);}},{label:'MENU',fn:()=>leave(),alt:true}]
                          :[{label:'MENU',fn:()=>leave(),alt:true}];
  G.showEnd(win?'VICTOIRE':'DÉFAITE',win,`Un ${win?'de vos tanks':'tank ennemi'} a pénétré la base ${TEAM[1-winner].name.toLowerCase()}.<br>Points restants : <b>${pts}</b>${role==='client'?'<br><span style="color:#9fd8ff">En attente d\'une revanche de l\'hôte…</span>':''}`,btns);
  G.say(win?'Victoire':'Défaite');
}
function leave(){const net=role!=='solo';Assault.stop();if(net)G.Net.close();G.toMenu();}

/* ---------- boucle ---------- */
let myName='',oppName='';
const Assault=G.Assault={
  get scene(){return scene;},
  get state(){return state;},
  start(r,me,opp,dk){
    if(!built)build();
    role=r;myTeam=r==='client'?1:0;myName=me||'';oppName=opp||'';
    units.forEach(u=>scene.remove(u.mesh));units=[];bullets.forEach(b=>scene.remove(b.mesh));bullets=[];fx.clear();
    turrets.forEach((t,i)=>{setOwner(t,TPOS[i].team);t.hp=t.maxHp;t.alive=true;t.respawnT=0;t.head=TPOS[i].team===1?0:Math.PI;G.setFlash(t.mesh,false);t.flash=0;});
    outposts.forEach(o=>{setOutpost(o,-1,0);o.flash=0;});
    points=[40,40];nextUnitId=1;events=[];snapT=sendT=incomeT=incomeT2=0;spawnSeq=[0,0];respawnT=[0,0];alertT=[0,0];clock=0;winner=-1;lastSnapAt=0;
    pilots[0].reset(0,108,Math.PI);pilots[1].reset(0,-108,0);pilots[0].net=pilots[1].net=null;
    lastHp=100;G.camFlip=myTeam===1;const me0=pilots[myTeam];G.camT.set(me0.pos.x,0,me0.pos.z);
    hostWorld0=worldFor(0,true);hostWorld1=worldFor(1,true);clientWorld=worldFor(1,false);
    offNet.forEach(f=>f());offNet=[];
    if(r==='solo'){diffKey=DIFF[dk]?dk:'normal';diff=DIFF[diffKey];botReset();}
    else offNet=[G.Net.on('message',onMessage),G.Net.on('peerLeft',ev=>{if(role==='client'||ev.id===peerId)onPeerLeft();})];
    state='play';G.active=Assault;G.playing=true;G.showGame(true);G.music(true);$('ptsWrap').style.display='block';
    G.message(myTeam===0?'VOUS ÊTES L\'ÉQUIPE BLEUE':'VOUS ÊTES L\'ÉQUIPE ROUGE',3,TEAM[myTeam].css);
    if(r==='solo'){G.message(`CAPITAINE ORAGE · ${diff.name}`,3,TEAM[1].css);G.say('Capitaine Orage entre en scène.');}else G.say('Assaut de secteur. Bonne chance.');
  },
  setPeer(id){peerId=id;},
  get debug(){return {units,turrets,outposts,pilots,points,role,buy,hurt,bot,step:dt=>Assault.update(dt)};},
  stop(){state='off';G.playing=false;G.music(false);offNet.forEach(f=>f());offNet=[];G.camFlip=false;buyEl.className='';buyShown=null;$('ptsWrap').style.display='none';},
  action(a){
    if(a==='pause'||(a==='hidden'&&role==='solo')){if(state==='play')G.pause(role==='solo',leave);return;}
    if(state!=='play')return;
    const p=pilots[myTeam];if(!p.alive)return;
    if(a==='transform')p.transform(fx);
    else if(a==='special'){
      if(p.mode==='car'){p.boost();return;}
      if(p.missCd>0)return;p.missCd=5;
      if(auth())fireMissiles(p);else{G.sfx.missile();G.Net.send({t:'act',a:'sp'});}
    }
  },
  update(dt){
    if(state==='off')return;
    clock+=dt;fx.update(dt);
    if(state!=='play')return;
    const host=auth(),me=pilots[myTeam],other=pilots[1-myTeam];
    // mon robot
    const inp=G.readInput(me.pos.x,me.pos.z);
    if(me.alive)me.control(dt,inp,host?hostWorld0:clientWorld);
    // robot adverse
    if(role!=='solo')smoothRemote(other,dt);
    if(host){
      const p1=pilots[1];
      if(role==='solo')botUpdate(dt);
      else{p1.inv-=dt;p1.missCd-=dt;p1.transT-=dt;if(p1.alive)p1.gun(dt,hostWorld1);}
      if(role!=='solo'&&p1.alive&&p1.boostT>0)for(const s of solidsFor(1)){if(s.rammable&&!s.dead&&s.rammed!=='r'+p1.boostId&&Math.hypot(s.pos.x-p1.pos.x,s.pos.z-p1.pos.z)<s.r+p1.radius+0.4){s.rammed='r'+p1.boostId;hurt(s,45,1);}}
      for(const t of[0,1]){const p=pilots[t];
        if(!p.alive){respawnT[t]-=dt;if(respawnT[t]<=0){spawnSeq[t]++;p.reset(0,108*sgn(t),t?0:Math.PI);p.net=null;if(t===1&&role==='solo'){const bt=bot.buyT;botReset();bot.buyT=bt;}if(t===myTeam){lastHp=100;G.camT.set(p.pos.x,0,p.pos.z);}}}
        else{const at=canBuyAt(t,p);if(at)p.hp=Math.min(p.maxHp,p.hp+(at.where==='base'?12:8)*dt);}
        // alerte base
        alertT[t]-=dt;
        if(alertT[t]<=0&&(pilots[1-t].alive&&inBase(t,pilots[1-t].pos.x,pilots[1-t].pos.z,12)||units.some(u=>!u.dead&&u.team!==t&&inBase(t,u.pos.x,u.pos.z,14)))){alertT[t]=12;announce('base',t);}
      }
      if(me.alive&&me.hp<lastHp-0.5){G.flashDamage();G.sfx.hit();G.shake=Math.max(G.shake,0.35);}lastHp=me.hp;
      updateUnitsHost(dt);if(state!=='play')return;
      updateTurretsHost(dt);
      incomeT+=dt;if(incomeT>=2){incomeT-=2;points[0]++;points[1]+=role==='solo'?diff.inc:1;}
      incomeT2+=dt;if(incomeT2>=5){incomeT2-=5;for(const t of turrets)if(!t.base&&t.owner>=0&&t.alive)points[t.owner]++;}
      if(role==='host'){snapT+=dt;if(snapT>=SNAP){snapT=0;G.Net.send(packSnap(),peerId);}}
    }else{
      for(const u of units){if(!u.net)continue;const k=Math.min(1,dt*10);u.pos.x+=(u.net.x-u.pos.x)*k;u.pos.z+=(u.net.z-u.pos.z)*k;u.head=angLerp(u.head,u.net.h,dt*10);u.aux=angLerp(u.aux,u.net.aux,dt*10);
        if(u.flash>0){u.flash-=dt;if(u.flash<=0)G.setFlash(u.mesh,false);}}
      for(const t of turrets)if(t.flash>0){t.flash-=dt;if(t.flash<=0)G.setFlash(t.mesh,false);}
      for(const o of outposts)if(o.flash>0){o.flash-=dt;if(o.flash<=0)G.setFlash(o.mesh,false);}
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
    for(const t of turrets){t.headM.visible=t.alive;t.headM.rotation.y=t.head;setBar(t);}
    for(const o of outposts)setBar(o);
    updateBullets(dt);
    if(me.lock&&me.alive){const L=me.lock;reticle.visible=true;reticle.position.set(L.pos.x,(L.y||0)+0.15,L.pos.z);reticle.rotation.z+=dt*4;const s=(L.r||1.6)/1.6;reticle.scale.set(s,s,1);}else reticle.visible=false;
    G.listener.x=me.pos.x;G.listener.z=me.pos.z;
    city.occlusion(me.pos.x,me.pos.z);
    const car=me.mode==='car';
    G.followCam(me.pos.x+(car?me.vel.x*0.3:Math.sin(me.aimA)*3),me.pos.z+(car?me.vel.z*0.3:Math.cos(me.aimA)*3),dt,false);
    const obj=me.alive?`AMÈNE UN TANK DANS LA BASE ${TEAM[1-myTeam].name}`:`RÉAPPARITION DANS ${Math.max(1,Math.ceil(respawnT[myTeam]))}…`;
    G.hudPilot(me,`${TEAM[myTeam].name} · ${units.filter(u=>!u.dead&&u.team===myTeam).length}/${MAXU} UNITÉS`,obj);
    ptsEl.textContent=points[myTeam];
    refreshBuy();drawMini();G.musicTick();
    if(!host&&clock-lastSnapAt>6&&lastSnapAt>0){onPeerLeft();}
  }
};
})();
