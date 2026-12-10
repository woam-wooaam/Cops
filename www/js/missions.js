'use strict';
/* Mode solo « Missions » : 4 générateurs puis la méga-unité Goliath. */
(function(){
const {$,R,TAU,M,box,basic,part,angLerp,angDiff}=G;
const CELL=30,HALF=120;
let scene,city,fx,pilot,pilot2,reticle,pointer,miniBg;
/* Survie : vagues croissantes, boss Goliath toutes les 5 vagues ; seul ou à deux sur le même écran (coop) */
let mode='mission',coop=false,wave=0,waveQ=[],spawnT=0,breakT=0,lives=0,survBest=0;
const cam2=new THREE.PerspectiveCamera(48,1,4,240),camT2=new THREE.Vector3();
const pls=()=>coop?[pilot,pilot2]:[pilot];
function nearPilot(x,z){let b=null,bd=1e9;for(const p of pls())if(p.alive){const d=Math.hypot(p.pos.x-x,p.pos.z-z);if(d<bd){bd=d;b=p;}}return b;}
const enemies=[],bullets=[],pickups=[];
let score=0,gensLeft=4,bossSpawned=false,boss=null,gameTime=0,waveT=0,winT=0,kills=0,gameId=0,state='off',deathT=0;
const GEN_CELLS=[[-3,-3],[2,-3],[-4,1],[2,1]];

function build(){
  scene=G.newScene(0x88b4e4);
  const srng=G.rng(20981),sr=(a,b)=>a+(b-a)*srng();
  const groundTex=G.canvasTex(128,128,g=>{
    g.fillStyle='#24222e';g.fillRect(0,0,128,128);
    for(let i=0;i<500;i++){g.fillStyle=`rgba(255,255,255,${(Math.random()*0.05).toFixed(3)})`;g.fillRect(Math.random()*128|0,Math.random()*128|0,2,2);}
    const a=21,b=107;g.fillStyle='#4b4858';g.fillRect(a,a,b-a,b-a);g.fillStyle='#3a3746';g.fillRect(a+3,a+3,b-a-6,b-a-6);
    g.fillStyle='#d8b23a';for(let i=4;i<124;i+=14){g.fillRect(i,0,7,1);g.fillRect(i,127,7,1);g.fillRect(0,i,1,7);g.fillRect(127,i,1,7);}
    g.fillStyle='rgba(230,230,240,.55)';for(let i=0;i<4;i++){g.fillRect(a+4+i*5,a-8,3,6);g.fillRect(b-7-i*5,b+2,3,6);g.fillRect(a-8,a+4+i*5,6,3);g.fillRect(b+2,b-7-i*5,6,3);}
  });
  groundTex.repeat.set(8,8);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(240,240),G.groundMat(new THREE.MeshLambertMaterial({map:groundTex})));ground.rotation.x=-Math.PI/2;scene.add(ground);
  const outer=new THREE.Mesh(new THREE.PlaneGeometry(700,700),G.groundMat(G.lam(0x0e0a18)));outer.rotation.x=-Math.PI/2;outer.position.y=-0.1;scene.add(outer);
  const wm=G.lam(0x56506e);
  [[0,-HALF-1,2*HALF+4,2],[0,HALF+1,2*HALF+4,2],[-HALF-1,0,2,2*HALF+4],[HALF+1,0,2,2*HALF+4]].forEach(([x,z,w,d])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,3,d),wm);m.position.set(x,1.5,z);scene.add(m);const s=new THREE.Mesh(new THREE.BoxGeometry(w+.1,.3,d+.1),M.yellow);s.position.set(x,2.6,z);scene.add(s);});
  city=G.createCity(scene,{minX:-HALF,maxX:HALF,minZ:-HALF,maxZ:HALF});
  const plaza=new Set(GEN_CELLS.map(c=>c.join(',')).concat(['-1,-1','0,-1','-1,0','0,0']));
  const plazaMat=G.decal(G.lam(0x2e2a48));
  for(let i=-4;i<4;i++)for(let j=-4;j<4;j++){
    const ox=i*CELL+15,oz=j*CELL+15;
    if(plaza.has(i+','+j)){const p=new THREE.Mesh(new THREE.PlaneGeometry(20,20),plazaMat);p.rotation.x=-Math.PI/2;p.position.set(ox,0.03,oz);scene.add(p);continue;}
    const r=srng();
    if(r<0.33)city.add(ox,oz,18,18,sr(14,30),srng);
    else if(r<0.8){for(const dx of[-5,5])for(const dz of[-5,5])if(srng()<0.85)city.add(ox+dx,oz+dz,8,8,sr(8,24),srng);}
    else{city.add(ox-5,oz,8,18,sr(10,26),srng);city.add(ox+5,oz,8,18,sr(10,26),srng);}
  }
  {const sp={lamps:[],cars:[],palms:[]};const cr=[-120,-90,-60,-30,0,30,60,90,120];for(let k=-3;k<=3;k++){G.roadSpots(sp,k*CELL,-114,114,true,5,10,cr);G.roadSpots(sp,k*CELL,-114,114,false,5,10,cr);}G.decorate(scene,city,sp);G.skyline(scene,HALF,HALF,1);}
  fx=G.createFx(scene);G.shadowify(scene);G.applyOrder(scene);
  pilot=new G.Pilot(scene,0);pilot2=new G.Pilot(scene,1);pilot2.r.group.visible=false;
  reticle=new THREE.Mesh(new THREE.RingGeometry(1.8,2.3,4),M.yellow);reticle.rotation.x=-Math.PI/2;reticle.visible=false;scene.add(reticle);
  pointer=new THREE.Mesh(new THREE.ConeGeometry(0.7,2,4),M.yellow);pointer.rotation.order='YXZ';scene.add(pointer);
  miniBg=document.createElement('canvas');miniBg.width=miniBg.height=120;
  const g=miniBg.getContext('2d');g.fillStyle='#0a0f22';g.fillRect(0,0,120,120);g.fillStyle='#2b3760';
  for(const b of city.buildings)g.fillRect((b.minX+HALF)/2,(b.minZ+HALF)/2,(b.maxX-b.minX)/2,(b.maxZ-b.minZ)/2);
}

function roadPos(){const k=((Math.random()*7)|0)-3,o=R(-108,108);return Math.random()<0.5?{x:k*CELL,z:o}:{x:o,z:k*CELL};}
function hpBar(e,w,y){
  const g=new THREE.Group();g.position.y=y;
  const bg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.6),M.black),fg=new THREE.Mesh(new THREE.PlaneGeometry(w,0.6),M.magenta);
  fg.position.z=0.01;bg.userData.noflash=fg.userData.noflash=true;g.add(bg,fg);e.mesh.add(g);e.bar=g;e.barFg=fg;e.barW=w;
}
function spawnEnemy(type,x,z,o){
  const e=Object.assign({type,pos:new THREE.Vector3(x,0,z),hp:1,maxHp:1,r:1.5,cd:R(0.6,2.2),active:false,mesh:new THREE.Group(),flash:0,t:Math.random()*10,dead:false,score:0,y:0,head:Math.random()*TAU,rammable:true},o||{});
  const g=e.mesh;
  if(type==='drone'){e.hp=30;e.r=1.5;e.score=100;e.y=6;e.orb=Math.random()*TAU;e.orbR=R(10,15);e.rammable=false;
    part(new THREE.OctahedronGeometry(1.1,0),M.eRed,0,0,0,g);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(1.7,0.18,4,8),M.magenta);ring.rotation.x=Math.PI/2;g.add(ring);e.ring=ring;
    part(box(0.4,0.4,0.8),M.yellow,0,0,1,g);e.shadow=G.makeShadow(3);g.add(e.shadow);}
  else if(type==='tank'){e.hp=90;e.r=2.3;e.score=250;
    part(box(3,1.2,4.2),M.eDark,0,0.9,0,g);part(box(0.8,1,4.5),M.dark,-1.6,0.6,0,g);part(box(0.8,1,4.5),M.dark,1.6,0.6,0,g);part(box(3.05,0.2,0.5),M.magenta,0,1.4,2.0,g);
    const tu=new THREE.Group();tu.position.y=1.9;g.add(tu);part(box(1.9,0.8,2),M.eRed,0,0,0,tu);part(box(0.35,0.35,2.4),M.gray,0,0,1.8,tu);e.turret=tu;g.add(G.makeShadow(6));}
  else if(type==='turret'){e.hp=55;e.r=1.7;e.score=150;
    part(new THREE.CylinderGeometry(1.3,1.7,1.6,6),M.eDark,0,0.8,0,g);
    const h=new THREE.Group();h.position.y=2.2;g.add(h);part(box(1.6,1.2,1.6),M.eRed,0,0,0,h);part(box(0.3,0.3,1.8),M.gray,-0.4,0,1.2,h);part(box(0.3,0.3,1.8),M.gray,0.4,0,1.2,h);part(box(0.8,0.2,0.2),M.magenta,0,0.4,0.81,h);e.headM=h;g.add(G.makeShadow(4));}
  else if(type==='gen'){e.hp=260;e.r=3.2;e.score=1000;e.active=true;
    part(box(6,1,6),M.eDark,0,0.5,0,g);part(new THREE.CylinderGeometry(1,1.5,8,6),M.eDark,0,5,0,g);
    e.core=part(new THREE.OctahedronGeometry(1.6,0),M.magenta,0,9.6,0,g);
    e.rings=[0,1].map(i=>{const r=new THREE.Mesh(new THREE.TorusGeometry(2.6+i,0.2,4,10),i?M.yellow:M.magenta);r.position.y=5+i*2.5;r.rotation.x=Math.PI/2;g.add(r);return r;});
    for(let a=0;a<4;a++)part(box(0.6,3,0.6),M.eGold,Math.cos(a*Math.PI/2+0.78)*2.8,2.5,Math.sin(a*Math.PI/2+0.78)*2.8,g);
    hpBar(e,5,13);g.add(G.makeShadow(8));}
  else if(type==='boss'){e.hp=e.maxHp=2400;e.r=5.5;e.score=5000;e.dropT=2.2;e.y=60;e.cd=2;e.cd2=4;e.cd3=6;
    const body=new THREE.Group();body.position.y=8;g.add(body);e.body=body;
    part(box(9,3.5,8),M.eDark,0,0,0,body);part(box(6,2,5),M.eRed,0,2.6,-0.5,body);part(box(2.4,1,0.4),M.magenta,0,0.6,4.05,body);
    part(box(1.3,1.3,6),M.gray,-5,0,1.5,body);part(box(1.3,1.3,6),M.gray,5,0,1.5,body);part(box(1.8,2.4,2.4),M.eGold,-5,0,-1,body);part(box(1.8,2.4,2.4),M.eGold,5,0,-1,body);
    for(let i=0;i<4;i++)part(box(0.7,0.7,0.7),M.red,-1.5+i,3.8,-0.5,body);
    e.legs=[];for(const sx of[-1,1])for(const sz of[-1,1]){const l=new THREE.Group();l.position.set(sx*4.2,0,sz*3.4);g.add(l);part(box(1.4,7,1.4),M.dark,0,4,0,l);part(box(2.4,0.8,2.8),M.eDark,0,0.4,0,l);e.legs.push(l);}
    g.add(G.makeShadow(16));}
  if(type!=='boss')e.maxHp=e.hp;
  scene.add(g);g.position.set(x,e.y,z);enemies.push(e);return e;
}
function addPickup(x,z){
  const g=new THREE.Group();part(box(1.6,0.5,0.5),M.green,0,0,0,g);part(box(0.5,1.6,0.5),M.green,0,0,0,g);
  g.position.set(x,1.6,z);scene.add(g);const s=G.makeShadow(2);s.position.set(x,0.06,z);scene.add(s);pickups.push({g,s,x,z,t:0});
}
function spawnBullet(x,y,z,vx,vz,o){
  const kind=o.kind;let mesh;
  if(kind==='p')mesh=new THREE.Mesh(box(0.35,0.35,1.6),M.yellow);
  else if(kind==='m'){mesh=new THREE.Group();part(box(0.4,0.4,1.4),M.white,0,0,0,mesh);part(box(0.42,0.42,0.3),M.red,0,0,0.7,mesh);}
  else if(kind==='shell')mesh=new THREE.Mesh(box(0.8,0.8,0.8),M.orange);
  else mesh=new THREE.Mesh(box(0.6,0.6,0.6),M.magenta);
  mesh.position.set(x,y,z);scene.add(mesh);
  bullets.push(Object.assign({mesh,x,y,z,vx,vz,life:2.5,dmg:5,friendly:false,rad:0.4,splash:0,target:null,trail:0},o));
}
function enemyShoot(x,z,y,dx,dz,speed,dmg,kind){
  const l=Math.hypot(dx,dz)||1,ux=dx/l,uz=dz/l;
  spawnBullet(x+ux*2,y,z+uz*2,ux*speed,uz*speed,{kind,dmg,rad:kind==='shell'?0.7:0.45,life:2.6});
  if(Math.hypot(x-pilot.pos.x,z-pilot.pos.z)<55)G.sfx.eshot();
}
const world={
  collide:(p,r)=>city.collide(p,r),
  solids:()=>enemies.filter(e=>e.type!=='drone'&&!(e.dropT>0)),
  targets:()=>enemies.filter(e=>!(e.dropT>0)),
  fire:(p,x,y,z,vx,vz,dmg)=>{spawnBullet(x,y,z,vx,vz,{kind:'p',friendly:true,dmg,life:0.6,rad:0.3});fx.spawn(x,y,z,0,0,0,0.9,0xffe060,0.06,false);if(p.gunSide>0)G.sfx.shot();},
  onRam:e=>{damageEnemy(e,e.type==='boss'?60:45);G.shake=Math.max(G.shake,0.7);fx.sparks(e.pos.x,2,e.pos.z,0xffe060);}
};
function special(pilot){
  if(!pilot.alive)return;
  if(pilot.mode==='car'){pilot.boost();return;}
  if(pilot.missCd>0)return;pilot.missCd=5;G.sfx.missile();
  const cand=enemies.filter(e=>!e.dead&&!(e.dropT>0)&&Math.hypot(e.pos.x-pilot.pos.x,e.pos.z-pilot.pos.z)<55)
    .sort((a,b)=>Math.hypot(a.pos.x-pilot.pos.x,a.pos.z-pilot.pos.z)-Math.hypot(b.pos.x-pilot.pos.x,b.pos.z-pilot.pos.z));
  for(let i=0;i<4;i++){const a=pilot.aimA+(i-1.5)*0.55,sp=22;
    spawnBullet(pilot.pos.x+Math.sin(a)*1.2,5,pilot.pos.z+Math.cos(a)*1.2,Math.sin(a)*sp,Math.cos(a)*sp,{kind:'m',friendly:true,dmg:45,splash:6,life:3,target:cand.length?cand[i%cand.length]:null});}
}
function damagePlayer(d,pilot){
  pilot=pilot||nearPilot(0,0)||pilot;if(!pilot||!pilot.alive||pilot.inv>0)return;
  pilot.hp-=d*(pilot.mode==='car'?1.25:1);G.sfx.hit();if(!coop||pilot===pilot)G.flashDamage();G.shake=Math.max(G.shake,0.4);
  if(pilot.hp<=0){pilot.hp=0;pilot.alive=false;reticle.visible=false;fx.explode(pilot.pos.x,2,pilot.pos.z,3.2);
    if(mode==='surv'){if(lives>0){lives--;pilot.respT=6;G.message(coop?`J${pilot===pilot2?2:1} DÉTRUIT — RETOUR DANS 6 s (${lives} VIE${lives>1?'S':''})`:`DÉTRUIT — RETOUR DANS 6 s (${lives} VIE${lives>1?'S':''})`,3);}
      else{pilot.respT=-1;G.message(coop?`J${pilot===pilot2?2:1} HORS COMBAT`:'UNITÉ X-9 DÉTRUITE',3);}
      if(pls().every(q=>!q.alive&&!(q.respT>0)))deathT=2.5;}
    else{deathT=2.5;G.message('UNITÉ X-9 DÉTRUITE',3);}}
}
function damageEnemy(e,d){
  if(e.dead||e.dropT>0)return;e.hp-=d;e.active=true;
  if(e.flash<=0)G.setFlash(e.mesh,true);e.flash=0.07;
  if(e.hp<=0)killEnemy(e);
}
function killEnemy(e){
  e.dead=true;kills++;score+=e.score;
  fx.explode(e.pos.x,e.type==='drone'?e.y:2,e.pos.z,{drone:1.4,tank:2.2,turret:1.8,gen:3.5,boss:5}[e.type]);
  for(let i=0;i<5;i++)fx.spawn(e.pos.x,2,e.pos.z,R(-7,7),R(6,14),R(-7,7),R(0.6,1.2),0x2c1824,R(0.8,1.4),true);
  if(e.type!=='boss')scene.remove(e.mesh);
  if(e.type==='gen'){gensLeft--;
    if(gensLeft>0){G.message(`GÉNÉRATEUR DÉTRUIT — ${gensLeft} RESTANT${gensLeft>1?'S':''}`,3);spawnWave(3+(4-gensLeft),1);}
    else{G.message('ALERTE : MÉGA-UNITÉ EN APPROCHE',3.5,'#ff9ad8');G.sfx.alarm();const gid=gameId;setTimeout(()=>{if(gid===gameId&&state==='play')spawnBoss();},2500);}
    addPickup(e.pos.x+4,e.pos.z);}
  else if(e.type==='boss'){if(mode==='surv'){G.message('GOLIATH NEUTRALISÉ !',3,'#ffe060');G.shake=1.4;const m=e.mesh;setTimeout(()=>scene.remove(m),1500);boss=null;addPickup(e.pos.x+5,e.pos.z);addPickup(e.pos.x-5,e.pos.z);}else{winT=3.2;G.message('GOLIATH NEUTRALISÉ !',4,'#ffe060');}}
  else if(Math.random()<(e.type==='tank'?0.3:0.13))addPickup(e.pos.x,e.pos.z);
}
function spawnBoss(){bossSpawned=true;boss=spawnEnemy('boss',0,0);if(mode==='surv'){boss.hp=boss.maxHp=1500+wave*120;}if(Math.hypot(pilot.pos.x,pilot.pos.z)<20)boss.pos.x=pilot.pos.x>0?-20:20;}
function spawnWave(nD,nT){
  if(enemies.filter(e=>!e.dead).length>34)return;
  for(let i=0;i<nD+nT;i++){let p=null;for(let k=0;k<40;k++){const c=roadPos(),d=Math.hypot(c.x-pilot.pos.x,c.z-pilot.pos.z);if(d>35&&d<65){p=c;break;}}
    if(p)spawnEnemy(i<nD?'drone':'tank',p.x,p.z,{active:true});}
}
function spawnFar(type,hpK){let p=null;const ref=nearPilot(0,0)||pilot;
  for(let k=0;k<40;k++){const c=roadPos();if(pls().every(q=>Math.hypot(c.x-q.pos.x,c.z-q.pos.z)>40)&&Math.hypot(c.x-ref.pos.x,c.z-ref.pos.z)<85){p=c;break;}}
  if(!p)p=roadPos();const e=spawnEnemy(type,p.x,p.z,{active:true});e.hp=e.maxHp=Math.round(e.hp*hpK);return e;}
function nextWave(){
  wave++;const n=wave,boss5=n%5===0;waveQ=[];
  const nd=3+n,nt=Math.floor(n/2)+(n>2?1:0),nr=Math.floor(n/3);
  for(let i=0;i<nd;i++)waveQ.push('drone');for(let i=0;i<nt;i++)waveQ.push('tank');for(let i=0;i<nr;i++)waveQ.push('turret');
  waveQ.sort(()=>Math.random()-0.5);if(boss5)waveQ.unshift('boss');
  spawnT=0.5;G.message(boss5?`VAGUE ${n} — ALERTE GOLIATH !`:`VAGUE ${n}`,3,boss5?'#ff9ad8':'#ffe060');G.say(`Vague ${n}`);if(boss5)G.sfx.alarm();
}
function updateSurv(dt){
  for(const q of pls())if(!q.alive&&q.respT>0){q.respT-=dt;if(q.respT<=0){const o=pls().find(x=>x!==q&&x.alive)||{pos:{x:0,z:0}};q.reset(o.pos.x+R(-4,4),o.pos.z+R(-4,4),Math.PI);q.inv=2;G.message(coop?`J${q===pilot2?2:1} DE RETOUR`:'DE RETOUR AU COMBAT',1.6,'#7dff8a');}}
  if(breakT>0){breakT-=dt;if(breakT<=0)nextWave();return;}
  if(waveQ.length){spawnT-=dt;if(spawnT<=0){spawnT=0.7;const t=waveQ.shift();if(t==='boss')spawnBoss();else spawnFar(t,1+wave*0.07);}return;}
  if(wave>0&&!enemies.some(e=>!e.dead)){score+=500*wave;breakT=6;
    for(const q of pls())if(q.alive)q.hp=Math.min(q.maxHp,q.hp+25);
    if(wave%3===0&&lives<5){lives++;G.message(`VAGUE ${wave} TERMINÉE · +1 VIE`,3,'#7dff8a');}else G.message(`VAGUE ${wave} TERMINÉE`,3,'#7dff8a');
    for(const q of pls())if(!q.alive&&q.respT<0&&lives>0){lives--;q.respT=0.5;}
    G.sfx.capture();for(let k=0;k<2;k++){const p=roadPos();addPickup(p.x,p.z);}}
}
function updateEnemies(dt){
  for(const e of enemies){
    if(e.dead)continue;e.t+=dt;
    const tp=nearPilot(e.pos.x,e.pos.z)||pilot,P=tp.pos,alive=tp.alive;
    const dx=P.x-e.pos.x,dz=P.z-e.pos.z,dist=Math.hypot(dx,dz);
    if(!e.active&&dist<58&&alive)e.active=true;
    if(e.flash>0){e.flash-=dt;if(e.flash<=0)G.setFlash(e.mesh,false);}
    if(e.type==='drone'){
      e.y=6+Math.sin(e.t*3)*0.5;e.ring.rotation.z+=dt*4;e.shadow.position.y=-e.y+0.06;
      if(e.active&&dist<90){e.orb+=dt*0.7;const tx=P.x+Math.cos(e.orb)*e.orbR,tz=P.z+Math.sin(e.orb)*e.orbR,mx=tx-e.pos.x,mz=tz-e.pos.z,ml=Math.hypot(mx,mz)||1,sp=Math.min(14,ml*2);
        e.pos.x+=mx/ml*sp*dt;e.pos.z+=mz/ml*sp*dt;city.collide(e.pos,e.r);e.mesh.rotation.y=Math.atan2(dx,dz);
        e.cd-=dt;if(e.cd<=0&&dist<38&&alive){e.cd=R(1.3,2.1);enemyShoot(e.pos.x,e.pos.z,4,dx+tp.vel.x*0.25,dz+tp.vel.z*0.25,30,6,'e');}}
    }else if(e.type==='tank'){
      if(e.active&&alive){let want=Math.atan2(dx,dz);if(e.stuckT>0){e.stuckT-=dt;want=e.altDir;}
        e.head=angLerp(e.head,want,dt*1.6);
        if(dist>16||e.stuckT>0){const sp=6.5,ox=e.pos.x,oz=e.pos.z;e.pos.x+=Math.sin(e.head)*sp*dt;e.pos.z+=Math.cos(e.head)*sp*dt;city.collide(e.pos,e.r);
          if(Math.hypot(e.pos.x-ox,e.pos.z-oz)<sp*dt*0.3&&!(e.stuckT>0)){e.stuckT=R(0.8,1.6);e.altDir=e.head+(Math.random()<0.5?1:-1)*Math.PI/2;}}
        e.mesh.rotation.y=e.head;const ta=Math.atan2(dx,dz);e.turret.rotation.y=angDiff(e.head,ta);
        e.cd-=dt;if(e.cd<=0&&dist<44){e.cd=R(2,2.8);enemyShoot(e.pos.x+Math.sin(ta)*1.5,e.pos.z+Math.cos(ta)*1.5,2,dx,dz,34,13,'shell');}}
    }else if(e.type==='turret'){
      if(e.active&&alive&&dist<60){e.head=angLerp(e.head,Math.atan2(dx,dz),dt*3.5);e.headM.rotation.y=e.head;
        e.cd-=dt;if(e.cd<=0&&dist<46){if(!(e.burst>0))e.burst=3;e.burst--;e.cd=e.burst>0?0.16:R(2,3);enemyShoot(e.pos.x,e.pos.z,2.2,Math.sin(e.head),Math.cos(e.head),36,6,'e');}}
    }else if(e.type==='gen'){
      e.rings[0].rotation.z+=dt*2;e.rings[1].rotation.z-=dt*3;e.core.rotation.y+=dt*2;e.core.scale.setScalar(1+Math.sin(e.t*5)*0.15);
      e.bar.quaternion.copy(G.camera.quaternion);const s=Math.max(0.001,e.hp/e.maxHp);e.barFg.scale.x=s;e.barFg.position.x=-(1-s)*e.barW/2;
    }else if(e.type==='boss'){
      if(e.dropT>0){e.dropT-=dt;e.y=Math.max(0,e.dropT/2.2*60);
        if(e.dropT<=0){e.y=0;e.active=true;fx.explode(e.pos.x,1,e.pos.z,4);G.shake=1.6;G.message('GOLIATH',2,'#ff9ad8');
          for(let i=0;i<24;i++){const a=i/24*TAU;fx.spawn(e.pos.x+Math.cos(a)*6,0.5,e.pos.z+Math.sin(a)*6,Math.cos(a)*18,2,Math.sin(a)*18,1,0xff2bd6,0.6,false);}}}
      else if(alive){
        const enr=e.hp<e.maxHp*0.5,want=Math.atan2(dx,dz);
        e.head=angLerp(e.head,want,dt*(enr?1.3:0.8));e.mesh.rotation.y=e.head;
        if(dist>18){const sp=enr?5.5:3.8;e.pos.x+=Math.sin(e.head)*sp*dt;e.pos.z+=Math.cos(e.head)*sp*dt;city.collide(e.pos,e.r);}
        e.legs.forEach((l,i)=>{l.position.y=Math.max(0,Math.sin(e.t*4+i*Math.PI/2))*0.9;});e.body.position.y=8+Math.sin(e.t*8)*0.25;
        e.cd-=dt;if(e.cd<=0){e.cd=enr?1.5:2.3;const n=enr?9:7;
          for(const side of[-1,1]){const cx=e.pos.x+Math.cos(e.head)*5*side+Math.sin(e.head)*4,cz=e.pos.z-Math.sin(e.head)*5*side+Math.cos(e.head)*4;
            for(let k=0;k<n;k++){if(k%2!==(side>0?0:1))continue;const a=want+(k-(n-1)/2)*0.15;enemyShoot(cx,cz,3,Math.sin(a),Math.cos(a),30,8,'e');}}}
        e.cd2-=dt;if(e.cd2<=0){e.cd2=enr?3.2:5;const n=enr?20:14,off=Math.random();for(let k=0;k<n;k++){const a=(k+off)/n*TAU;enemyShoot(e.pos.x,e.pos.z,3,Math.sin(a),Math.cos(a),18,6,'e');}}
        e.cd3-=dt;if(e.cd3<=0){e.cd3=enr?7:10;if(enemies.filter(q=>!q.dead&&q.type==='drone').length<8)
          for(let k=0;k<2;k++){const a=Math.random()*TAU,d=spawnEnemy('drone',e.pos.x+Math.cos(a)*7,e.pos.z+Math.sin(a)*7,{active:true});city.collide(d.pos,d.r);}}
      }
    }
    e.mesh.position.set(e.pos.x,e.y,e.pos.z);
  }
  if(winT>0&&boss){winT-=dt;if(Math.random()<dt*8)fx.explode(boss.pos.x+R(-5,5),R(2,10),boss.pos.z+R(-5,5),R(1.5,3));
    if(winT<=0){scene.remove(boss.mesh);end(true);}}
  for(let i=enemies.length-1;i>=0;i--)if(enemies[i].dead&&enemies[i]!==boss)enemies.splice(i,1);
}
function nearestEnemy(x,z,max){let best=null,bd=max;for(const e of enemies){if(e.dead||e.dropT>0)continue;const d=Math.hypot(e.pos.x-x,e.pos.z-z);if(d<bd){bd=d;best=e;}}return best;}
function updateBullets(dt){
  for(let i=bullets.length-1;i>=0;i--){
    const b=bullets[i];
    if(b.kind==='m'){
      if(!b.target||b.target.dead)b.target=nearestEnemy(b.x,b.z,60);
      const sp=Math.min(55,Math.hypot(b.vx,b.vz)+dt*60);let a=Math.atan2(b.vx,b.vz);
      if(b.target)a=angLerp(a,Math.atan2(b.target.pos.x-b.x,b.target.pos.z-b.z),dt*5);
      b.vx=Math.sin(a)*sp;b.vz=Math.cos(a)*sp;b.y+=(3-b.y)*Math.min(1,dt*2);
      if((b.trail=(b.trail+1)%2)===0)fx.spawn(b.x,b.y,b.z,0,0.5,0,0.6,0xbbbbcc,0.4,false);
    }
    b.x+=b.vx*dt;b.z+=b.vz*dt;b.life-=dt;
    let hit=false;
    if(b.life<=0)hit=true;
    else if(city.inBuilding(b.x,b.z,b.y)){hit=true;fx.sparks(b.x,b.y,b.z,b.friendly?0xffe060:0xff2bd6);}
    else if(b.friendly){for(const e of enemies){if(e.dead||e.dropT>0)continue;if(Math.hypot(e.pos.x-b.x,e.pos.z-b.z)<e.r+b.rad){hit=true;if(!b.splash){damageEnemy(e,b.dmg);fx.sparks(b.x,b.y,b.z,0xffffff);}break;}}}
    else{for(const q of pls())if(q.alive&&Math.hypot(q.pos.x-b.x,q.pos.z-b.z)<q.radius-0.1+b.rad){hit=true;damagePlayer(b.dmg,q);fx.sparks(b.x,b.y,b.z,0xff3040);break;}}
    if(hit){
      if(b.splash){fx.explode(b.x,b.y,b.z,1.2);for(const e of enemies){if(e.dead)continue;const d=Math.hypot(e.pos.x-b.x,e.pos.z-b.z);if(d<b.splash+e.r)damageEnemy(e,b.dmg*(1-Math.min(0.7,d/(b.splash+e.r+2))));}}
      scene.remove(b.mesh);bullets[i]=bullets[bullets.length-1];bullets.pop();continue;}
    b.mesh.position.set(b.x,b.y,b.z);b.mesh.rotation.y=Math.atan2(b.vx,b.vz);
  }
}
function updatePickups(dt){
  for(let i=pickups.length-1;i>=0;i--){const p=pickups[i];p.t+=dt;p.g.rotation.y+=dt*2.5;p.g.position.y=1.6+Math.sin(p.t*3)*0.3;
    const q=pls().find(q=>q.alive&&Math.hypot(q.pos.x-p.x,q.pos.z-p.z)<2.8&&q.hp<q.maxHp);if(q){
      q.hp=Math.min(q.maxHp,q.hp+30);G.sfx.pick();G.message('+30 BLINDAGE',1.2,'#7dffb0');
      for(let k=0;k<10;k++)fx.spawn(p.x,1.5,p.z,R(-5,5),R(3,8),R(-5,5),0.4,0x4dff7a,0.5,true);
      scene.remove(p.g);scene.remove(p.s);pickups.splice(i,1);}}
}
function updatePointer(){
  let tgt=null,bd=1e9;
  const live=enemies.filter(e=>!e.dead&&!(e.dropT>0)),few=mode==='surv'&&live.length<=4&&!waveQ.length;
  for(const e of live){if(!few&&e.type!=='gen'&&e.type!=='boss')continue;const d=Math.hypot(e.pos.x-pilot.pos.x,e.pos.z-pilot.pos.z);if(d<bd){bd=d;tgt=e;}}
  if(!tgt||bd<16||!pilot.alive){pointer.visible=false;return;}
  pointer.visible=true;const a=Math.atan2(tgt.pos.x-pilot.pos.x,tgt.pos.z-pilot.pos.z);
  pointer.position.set(pilot.pos.x+Math.sin(a)*7.5,0.6+Math.sin(gameTime*6)*0.2,pilot.pos.z+Math.cos(a)*7.5);pointer.rotation.set(Math.PI/2,a,0);
}
let miniFrame=0;
function drawMini(){
  if(++miniFrame%3)return;
  const mctx=$('mini').getContext('2d');mctx.drawImage(miniBg,0,0);const blink=(gameTime*4|0)%2;
  for(const e of enemies){if(e.dead)continue;const x=(e.pos.x+HALF)/2,y=(e.pos.z+HALF)/2;
    if(e.type==='gen'){mctx.fillStyle=blink?'#ffe060':'#ff8a00';mctx.fillRect(x-3,y-3,6,6);}
    else if(e.type==='boss'){mctx.fillStyle='#ff2bd6';mctx.fillRect(x-4,y-4,8,8);}
    else{mctx.fillStyle=e.active?'#ff3a50':'#8a2a3a';mctx.fillRect(x-1,y-1,3,3);}}
  for(const p of pickups){mctx.fillStyle='#4dff7a';mctx.fillRect((p.x+HALF)/2-1,(p.z+HALF)/2-1,2,2);}
  G.drawMiniPlayer(mctx,(pilot.pos.x+HALF)/2,(pilot.pos.z+HALF)/2,pilot.mode==='car'?pilot.carA:pilot.legA,'#fff');
}
function clearWorld(){
  enemies.forEach(e=>scene.remove(e.mesh));enemies.length=0;bullets.forEach(b=>scene.remove(b.mesh));bullets.length=0;
  pickups.forEach(p=>{scene.remove(p.g);scene.remove(p.s);});pickups.length=0;fx.clear();
}
function populate(){
  for(const[i,j]of GEN_CELLS){const x=i*CELL+15,z=j*CELL+15;spawnEnemy('gen',x,z);
    const c=[[-7,-7],[7,-7],[-7,7],[7,7]].sort(()=>Math.random()-0.5);for(let k=0;k<2;k++)spawnEnemy('turret',x+c[k][0],z+c[k][1]);}
  const far=(p,d)=>Math.hypot(p.x-pilot.pos.x,p.z-pilot.pos.z)>d;
  for(let n=0;n<9;){const p=roadPos();if(far(p,50)){spawnEnemy('tank',p.x,p.z);n++;}}
  for(let n=0;n<12;){const p=roadPos();if(far(p,45)){spawnEnemy('drone',p.x,p.z);n++;}}
  const used=new Set();
  for(let n=0;n<7;){const k=((Math.random()*7)|0)-3,l=((Math.random()*7)|0)-3,p={x:k*CELL+R(-2,2),z:l*CELL+R(-2,2)};
    if(used.has(k+','+l)||!far(p,45)||(k===0&&l===0))continue;used.add(k+','+l);spawnEnemy('turret',p.x,p.z);n++;}
  for(let n=0;n<5;n++){const p=roadPos();addPickup(p.x,p.z);}
}
function end(win){
  if(state!=='play')return;state='end';G.music(false);G.playing=false;
  if(win)score+=Math.max(0,Math.round(3000-gameTime*5))+Math.round(pilot.hp)*20;
  let best=+G.store.get('patrolx_best',0)||0;const rec=mode==='mission'&&score>best;if(rec){best=score;G.store.set('patrolx_best',best);}
  const m=Math.floor(gameTime/60),s=String(Math.floor(gameTime%60)).padStart(2,'0');
  if(mode==='surv'){const k='cops_surv_'+(coop?'duo':'solo'),b=+G.store.get(k,0)||0,rec=wave>b;if(rec)G.store.set(k,wave);
    G.showEnd('FIN DE LA SURVIE',rec,`Vague atteinte : <b>${wave}</b>${rec?' — <b style="color:#ffe060">NOUVEAU RECORD</b>':` (record : ${b})`}<br>Score : <b>${String(score).padStart(7,'0')}</b><br>Ennemis abattus : <b>${kills}</b><br>Temps : <b>${m}:${s}</b>`,
      [{label:'↻ REJOUER',fn:()=>Missions.start({mode:'surv',coop})},{label:'MENU',fn:()=>G.toMenu(),alt:true}]);return;}
  G.showEnd(win?'MISSION ACCOMPLIE':'MISSION ÉCHOUÉE',win,
    `Score : <b>${String(score).padStart(7,'0')}</b>${rec?' — <b style="color:#ffe060">NOUVEAU RECORD</b>':''}<br>Ennemis abattus : <b>${kills}</b><br>Générateurs : <b>${4-gensLeft} / 4</b><br>Temps : <b>${m}:${s}</b>`,
    [{label:'↻ REJOUER',fn:()=>Missions.start()},{label:'MENU',fn:()=>G.toMenu(),alt:true}]);
}

const CH=[];
(function buildCoopHud(){
  const root=document.createElement('div');root.id='coopHud';root.style.cssText='display:none;position:fixed;inset:0;z-index:7;pointer-events:none';document.body.appendChild(root);
  for(const i of[0,1]){const d=document.createElement('div');d.className='sp sp'+i;
    d.innerHTML=`<div class="spName" style="color:${i?'#ff7a8a':'#4fa8ff'}">J${i+1}</div><div class="bar" style="width:160px"><i class="cHp"></i></div><div class="spBtns"><button class="act spS" data-pad="A">MISSILES</button><button class="act spM" data-pad="B">TRANS-<br>FORMER</button></div>`;
    root.appendChild(d);const q=c=>d.querySelector(c),on=(el,fn)=>el.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();G.initAudio();fn();});
    const h={hp:q('.cHp'),s:q('.spS'),m:q('.spM'),n:q('.spName')};on(h.s,()=>G.act('special',i));on(h.m,()=>G.act('transform',i));CH.push(h);}
})();
function setCoopUi(on){$('coopHud').style.display=on?'block':'none';document.body.classList.toggle('split',on);$('hud').classList.toggle('split',on);G.split=on;if(on)['btnSpecial','btnMode'].forEach(id=>$(id).style.display='none');}
const Missions=G.Missions={
  get scene(){return scene;},
  prepare(){if(!scene)build();},
  start(o){
    if(!scene)build();
    mode=o&&o.mode==='surv'?'surv':'mission';coop=mode==='surv'&&!!(o&&o.coop);
    gameId++;clearWorld();
    pilot.reset(0,90,Math.PI);reticle.visible=false;pilot2.r.group.visible=coop;pilot2.alive=coop;
    score=0;gensLeft=4;bossSpawned=false;boss=null;gameTime=0;waveT=0;winT=0;kills=0;deathT=0;wave=0;waveQ=[];breakT=0;lives=coop?4:2;
    if(mode==='surv'){pilot.reset(coop?-4:0,12,Math.PI);if(coop)pilot2.reset(4,12,Math.PI);pilot.respT=pilot2.respT=0;G.camT.set(0,0,12);camT2.set(4,0,12);for(let k=0;k<3;k++){const p=roadPos();addPickup(p.x,p.z);}breakT=4;}
    else{G.camT.set(0,0,90);populate();}
    G.active=Missions;state='play';G.playing=true;G.showGame(true);setCoopUi(coop);G.setTheme('missions');G.musicMood(0.65);G.music(true);
    G.message(mode==='surv'?(coop?'SURVIE À DEUX : TENEZ LE PLUS LONGTEMPS POSSIBLE':'SURVIE : TIENS LE PLUS LONGTEMPS POSSIBLE'):'MISSION : DÉTRUIS LES 4 GÉNÉRATEURS',3.5);
  },
  stop(){state='off';G.playing=false;G.music(false);if(scene)clearWorld();setCoopUi(false);G.renderer.setScissorTest(false);},
  action(a,who){
    if(a==='pause'||a==='hidden'){if(state==='play')G.pause(true);return;}
    if(state!=='play')return;
    const p=coop&&who===1?pilot2:pilot;if(!p.alive)return;
    if(a==='special')special(p);else if(a==='transform')p.transform(fx);
  },
  render(){
    const R2=G.renderer;if(!coop){R2.render(scene,G.camera);return;}
    const w=innerWidth,h=innerHeight;
    [G.camera,cam2].forEach((c,i)=>{c.aspect=(w/2)/h;c.fov=58;c.updateProjectionMatrix();G.view(i*w/2,0,w/2,h);
      for(const e of enemies)if(e.bar)e.bar.quaternion.copy(c.quaternion);R2.render(scene,c);});
    G.viewReset();
  },
  get debug(){return {get wave(){return wave;},get lives(){return lives;},get enemies(){return enemies;},pilots:pls(),step:dt=>Missions.update(dt),get waveQ(){return waveQ;},set breakT(v){breakT=v;},damagePlayer};},
  update(dt){
    if(state==='end'){fx.update(dt);return;}
    if(state!=='play')return;
    gameTime+=dt;
    if(coop){if(pilot.alive)pilot.control(dt,G.readPlayer(0,false),world);if(pilot2.alive)pilot2.control(dt,G.readPlayer(1,false),world);}
    else{const inp=G.readInput(pilot.pos.x,pilot.pos.z);if(pilot.alive)pilot.control(dt,inp,world);}
    if(mode==='surv')updateSurv(dt);
    if(deathT>0){deathT-=dt;if(deathT<=0){end(false);return;}}
    else if(mode==='mission'&&!pilot.alive){deathT=2.5;}
    for(const q of pls())q.pose(dt,fx,gameTime);
    if(pilot.lock&&pilot.alive){reticle.visible=true;const L=pilot.lock;reticle.position.set(L.pos.x,L.type==='drone'?L.y:0.15,L.pos.z);reticle.rotation.z+=dt*4;const s=L.r/1.6;reticle.scale.set(s,s,1);}else reticle.visible=false;
    updateEnemies(dt);if(state!=='play')return;
    updateBullets(dt);updatePickups(dt);fx.update(dt);
    G.listener.x=pilot.pos.x;G.listener.z=pilot.pos.z;
    const look=p=>{const car=p.mode==='car';return [p.pos.x+(car?p.vel.x*0.3:Math.sin(p.aimA)*3),p.pos.z+(car?p.vel.z*0.3:Math.cos(p.aimA)*3)];};
    if(coop){city.occlusion(0,0,[{x:pilot.pos.x,z:pilot.pos.z,flip:false},{x:pilot2.pos.x,z:pilot2.pos.z,flip:false}]);
      const off={y:G.camOff.y+6,z:G.camOff.z+4};G.shake*=Math.exp(-6*dt);const a=look(pilot),b=look(pilot2);
      G.follow(G.camera,G.camT,a[0],a[1],dt,gameTime<0.05,false,off);G.follow(cam2,camT2,b[0],b[1],dt,gameTime<0.05,false,off);
      CH.forEach((h,i)=>{const q=i?pilot2:pilot,nt=`J${i+1} · VAGUE ${wave} · ${enemies.filter(e=>!e.dead).length+waveQ.length} ENNEMIS · ${lives} VIES`;if(h.n.textContent!==nt)h.n.textContent=nt;h.hp.style.width=(Math.max(0,q.hp)/q.maxHp*100).toFixed(0)+'%';const t=q.alive?(q.mode==='car'?'TURBO':'MISSILES'):q.respT>0?`${Math.ceil(q.respT)} s`:'K.O.';if(h.s.textContent!==t)h.s.textContent=t;
        h.s.style.setProperty('--p',(q.mode==='car'?1-Math.max(0,q.boostCd)/3:1-Math.max(0,q.missCd)/5).toFixed(2));});}
    else{city.occlusion(pilot.pos.x,pilot.pos.z);const a=look(pilot);G.followCam(a[0],a[1],dt,gameTime<0.05);}
    updatePointer();
    const obj=mode==='surv'?`VAGUE ${wave}${breakT>0&&wave?' TERMINÉE':''} · ENNEMIS ${enemies.filter(e=>!e.dead).length+waveQ.length} · VIES ${lives}`:bossSpawned?(boss&&!boss.dead?'OBJECTIF : DÉTRUIRE GOLIATH':'SECTEUR SÉCURISÉ'):`GÉNÉRATEURS : ${4-gensLeft} / 4 DÉTRUITS`;
    G.hudPilot(pilot,String(score).padStart(7,'0'),obj);
    if(boss&&!boss.dead&&!(boss.dropT>0)){G.hud.bossWrap.style.display='block';G.hud.bossLbl.textContent='MÉGA-UNITÉ « GOLIATH »';G.hud.bossFill.style.width=(boss.hp/boss.maxHp*100)+'%';}else G.hud.bossWrap.style.display='none';
    drawMini();G.musicTick();
    if(mode==='mission'){waveT+=dt;if(waveT>28&&pilot.alive){waveT=0;spawnWave(2,0);}}
  }
};
})();
