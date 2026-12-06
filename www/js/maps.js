'use strict';
/* Cartes du mode Assaut. Chaque carte décrit sa géométrie (pour l'équipe BLEU, au sud, z > 0 ;
   l'équipe ROUGE est le symétrique central), ses entités et ses règles.
   rules 'classic' : tourelles capturées en les détruisant, avant-postes achetés, un tank dans la base = victoire.
   rules 'gdd'     : règles du descriptif (QG à points de structure, capture par présence, revenu/s, arsenal limité). */
(function(){
const {M,box,basic,lam,TEAM}=G;
const mirrorAll=list=>list.concat(list.map(o=>Object.assign({},o,{x:-o.x,z:-o.z,team:o.team>=0?1-o.team:o.team})));

function roadMaker(scene){
  const rt=G.canvasTex(64,128,g=>{g.fillStyle='#22212b';g.fillRect(0,0,64,128);
    for(let i=0;i<900;i++){g.fillStyle=`rgba(${Math.random()<0.5?'0,0,0':'255,255,255'},${(Math.random()*0.08).toFixed(3)})`;g.fillRect(Math.random()*64|0,Math.random()*128|0,1+Math.random()*2|0,1+Math.random()*2|0);}
    g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=1;for(let k=0;k<3;k++){g.beginPath();let x=Math.random()*64,y=Math.random()*128;g.moveTo(x,y);for(let j=0;j<5;j++){x+=Math.random()*10-5;y+=Math.random()*10;g.lineTo(x,y);}g.stroke();}
    g.fillStyle='#d8b23a';g.fillRect(30,6,3,52);g.fillStyle='rgba(216,178,58,.4)';g.fillRect(30,58,3,2);
    g.fillStyle='rgba(235,235,240,.55)';g.fillRect(3,0,2,128);g.fillRect(59,0,2,128);
    if(Math.random()<1){g.fillStyle='#16151c';g.beginPath();g.arc(16,96,5,0,7);g.fill();g.strokeStyle='rgba(255,255,255,.15)';g.stroke();}});
  const f=(x,z,len,horiz,y)=>{const t=rt.clone();t.needsUpdate=true;t.repeat.set(1,len/16);const m=new THREE.Mesh(new THREE.PlaneGeometry(14,len),G.decal(new THREE.MeshLambertMaterial({map:t}),y?4:horiz?2:1));
    m.rotation.order='YXZ';if(horiz)m.rotation.y=Math.PI/2;m.rotation.x=-Math.PI/2;m.position.set(x,y||0.02,z);scene.add(m);return m;};
  f.tex=rt;return f;
}
/* ---------- relief ---------- */
const S=6;
const cliffMat=new THREE.MeshLambertMaterial({map:G.canvasTex(32,32,g=>{g.fillStyle='#4c4a58';g.fillRect(0,0,32,32);
  for(let i=0;i<120;i++){g.fillStyle=`rgba(0,0,0,${(Math.random()*0.15).toFixed(2)})`;g.fillRect(Math.random()*32|0,Math.random()*32|0,2,2);}
  g.fillStyle='#3a3846';g.fillRect(0,15,32,2);g.fillRect(15,0,1,15);g.fillRect(4,17,1,15);g.fillStyle='rgba(255,255,255,.12)';g.fillRect(0,0,32,1);})});
const quayTop=new THREE.MeshLambertMaterial({map:G.canvasTex(32,32,g=>{g.fillStyle='#55556a';g.fillRect(0,0,32,32);
  for(let i=0;i<160;i++){g.fillStyle=`rgba(${Math.random()<0.6?'0,0,0':'255,255,255'},${(Math.random()*0.08).toFixed(3)})`;g.fillRect(Math.random()*32|0,Math.random()*32|0,2,2);}
  g.fillStyle='#38383f';g.fillRect(0,0,32,1);g.fillRect(0,0,1,32);})});
/* bloc à sommet incliné ou plat : hauteur ha côté min de l'axe, hb côté max ; base = altitude du dessous */
function slab(scene,x0,x1,z0,z1,ha,hb,axis,top,topUV,base){
  base=base||0;const w=x1-x0,d=z1-z0,geo=new THREE.BoxGeometry(w,1,d),pos=geo.attributes.position,uv=geo.attributes.uv;
  for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=pos.getZ(i);
    if(pos.getY(i)>0){const k=axis==='x'?(x+w/2)/w:(z+d/2)/d;pos.setY(i,ha+(hb-ha)*k);}else pos.setY(i,base);}
  const hm=Math.max(ha,hb)-base,sc=[[d/S,hm/S],[d/S,hm/S],topUV||[w/S,d/S],[w/S,d/S],[w/S,hm/S],[w/S,hm/S]];
  for(let f=0;f<6;f++)for(let k=0;k<4;k++){const i=f*4+k;uv.setXY(i,uv.getX(i)*sc[f][0],uv.getY(i)*sc[f][1]);}
  geo.computeVertexNormals();
  const m=new THREE.Mesh(geo,[cliffMat,cliffMat,top||quayTop,cliffMat,cliffMat,cliffMat]);m.position.set((x0+x1)/2,0,(z0+z1)/2);scene.add(m);return m;
}
/* zones de relief d'une moitié de carte, copiées en miroir central (x,z) -> (-x,-z) */
function terrain(scene,city,list,road){
  const roadTop=len=>{const t=road.tex.clone();t.needsUpdate=true;return new THREE.MeshLambertMaterial({map:t});};
  for(const o of list)for(const s of(o.once?[1]:[1,-1])){
    let x0=o.x0,x1=o.x1,z0=o.z0,z1=o.z1,ha=o.ha,hb=o.hb;
    if(s<0){[x0,x1]=[-x1,-x0];[z0,z1]=[-z1,-z0];if(o.k==='ramp')[ha,hb]=[hb,ha];}
    if(o.k==='plat'){city.addPlateau(x0,x1,z0,z1,o.h);slab(scene,x0,x1,z0,z1,o.h,o.h,'z',o.road?roadTop():null,o.road?[1,(z1-z0)/16]:null,o.base);
      if(!o.road){const b=new THREE.Mesh(box(x1-x0+0.12,0.45,z1-z0+0.12),hazard);b.position.set((x0+x1)/2,o.h-0.3,(z0+z1)/2);scene.add(b);}}
    else if(o.k==='ramp'){city.addRamp(x0,x1,z0,z1,ha,hb,o.axis);slab(scene,x0,x1,z0,z1,ha,hb,o.axis,o.road?roadTop():null,o.road?[1,(z1-z0)/16]:null);}
    else if(o.k==='lift'){const L=city.addLift(x0,x1,z0,z1,o.h0||0,o.h),cx=(x0+x1)/2,cz=(z0+z1)/2,w=x1-x0,d=z1-z0;
      const g=new THREE.Group();g.position.set(cx,0,cz);scene.add(g);L.mesh=g;
      const pl=new THREE.Mesh(box(w-0.2,0.5,d-0.2),hazard);pl.position.y=-0.25;g.add(pl);
      const top=new THREE.Mesh(box(w-1.4,0.06,d-1.4),M.dark);top.position.y=0.03;g.add(top);
      const arrow=new THREE.Mesh(box(1.2,0.08,2.4),basic(0x4dff7a));arrow.position.y=0.06;g.add(arrow);L.lamp=arrow;
      for(const a of[-1,1])for(const b of[-1,1]){const c=new THREE.Mesh(box(0.5,o.h+1.5,0.5),M.gray);c.position.set(cx+a*(w/2+0.1),(o.h+1.5)/2,cz+b*(d/2+0.1));scene.add(c);
        const l=new THREE.Mesh(box(0.6,0.3,0.6),basic(0xffb040));l.position.set(cx+a*(w/2+0.1),o.h+1.6,cz+b*(d/2+0.1));scene.add(l);}}
  }
}
function groundPlane(scene,w,d,x,z,color,dark,cell){
  const gt=G.canvasTex(64,64,g=>{g.fillStyle=color;g.fillRect(0,0,64,64);
    for(let i=0;i<500;i++){g.fillStyle=`rgba(${Math.random()<0.6?'0,0,0':'255,255,255'},${(Math.random()*0.07).toFixed(3)})`;g.fillRect(Math.random()*64|0,Math.random()*64|0,2,2);}
    for(let k=0;k<3;k++){g.fillStyle='rgba(0,0,0,.08)';g.beginPath();g.arc(Math.random()*64,Math.random()*64,4+Math.random()*8,0,7);g.fill();}
    g.fillStyle=dark;g.fillRect(0,0,64,2);g.fillRect(0,0,2,64);g.fillRect(32,0,1,64);g.fillRect(0,32,64,1);g.fillStyle='rgba(255,255,255,.08)';g.fillRect(2,2,62,1);});
  gt.repeat.set(w/(cell||8),d/(cell||8));
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),G.groundMat(new THREE.MeshLambertMaterial({map:gt})));m.rotation.x=-Math.PI/2;m.position.set(x,0,z);scene.add(m);return m;
}
function borderWalls(scene,XB,ZB){
  const wm=lam(0x56506e);
  [[0,-ZB-1,2*XB+4,2],[0,ZB+1,2*XB+4,2],[-XB-1,0,2,2*ZB+4],[XB+1,0,2,2*ZB+4]].forEach(([x,z,w,d])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,3,d),wm);m.position.set(x,1.5,z);scene.add(m);});
  const outer=new THREE.Mesh(new THREE.PlaneGeometry(800,900),G.groundMat(lam(0x0c0816)));outer.rotation.x=-Math.PI/2;outer.position.y=-0.6;scene.add(outer);
}
const hazard=new THREE.MeshLambertMaterial({map:G.canvasTex(32,8,g=>{for(let i=0;i<8;i++){g.fillStyle=i%2?'#1a1a1a':'#e0b020';g.beginPath();g.moveTo(i*8-8,8);g.lineTo(i*8,0);g.lineTo(i*8+4,0);g.lineTo(i*8-4,8);g.fill();}})});
/* décor d'un QG : piliers d'angle, étage, radar en dôme, parabole, antenne, héliport */
function hqDecor(scene,x,z,w,d,h,t){
  const T=TEAM[t],s=t?-1:1,body=lam(t?0x8a3444:0x3456a0),dark=t?M.eDark:M.dark;
  for(const cx of[-1,1])for(const cz of[-1,1]){const c=new THREE.Mesh(new THREE.CylinderGeometry(1.1,1.3,h+1.2,10),body);c.position.set(x+cx*w/2,(h+1.2)/2,z+cz*d/2);scene.add(c);
    const r=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,0.3,10),T.neon);r.position.set(x+cx*w/2,h+1.3,z+cz*d/2);scene.add(r);}
  const top=new THREE.Mesh(box(w*0.6,2.2,d*0.8),body);top.position.set(x,h+1.1,z);scene.add(top);
  const win=new THREE.Mesh(box(w*0.62,0.5,d*0.82),basic(t?0xffa080:0x9fe0ff));win.position.set(x,h+1.4,z);scene.add(win);
  const dome=new THREE.Mesh(new THREE.SphereGeometry(1.8,12,8,0,Math.PI*2,0,Math.PI/2),M.white);dome.position.set(x-w*0.18,h+2.2,z);scene.add(dome);
  const dish=new THREE.Mesh(new THREE.SphereGeometry(1.4,10,6,0,Math.PI*2,0,Math.PI/3),M.gray);dish.rotation.x=s*0.9;dish.position.set(x+w*0.2,h+3,z);scene.add(dish);
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.12,5,5),M.gray);mast.position.set(x+w*0.05,h+4.6,z);scene.add(mast);
  const tip=new THREE.Mesh(new THREE.SphereGeometry(0.3,6,4),M.red);tip.position.set(x+w*0.05,h+7.1,z);scene.add(tip);
  const sign=new THREE.Mesh(box(w*0.7,1.4,0.3),T.neon);sign.position.set(x,h*0.62,z-(d/2+0.2)*s);scene.add(sign);
}
function baseWalls(scene,city,map,rnd){
  const B=map.base;
  for(const t of[0,1]){
    const s=t===0?1:-1,T=TEAM[t],wall=lam(t?0x5a2430:0x24365a),floor=lam(t?0x3a1a24:0x1a2a44);
    const zc=(B.zn+B.zf)/2,w=B.x1-B.x0+2,d=B.zf-B.zn+2;
    const f=new THREE.Mesh(new THREE.PlaneGeometry(w,d),G.decal(floor,2));f.rotation.x=-Math.PI/2;f.position.set(0,0.03,zc*s);scene.add(f);
    const zb=B.zf+1,zf=B.zn-1,xs=B.x1+1;
    for(const[x,z,ww,dd]of[[0,zb,2*xs,2],[-xs,zc,2,d],[xs,zc,2,d],[-(xs+6)/2,zf,xs-6,2],[(xs+6)/2,zf,xs-6,2]]){
      city.add(x,z*s,ww,dd,3.5,rnd,{mat:wall});const n=new THREE.Mesh(box(ww+0.1,0.3,dd+0.1),T.neon);n.position.set(x,3.6,z*s);scene.add(n);
      // poteaux ronds, chaperon biseauté, bande de danger
      const len=Math.max(ww,dd),along=ww>dd,cap=new THREE.Mesh(box(+(ww+0.5).toFixed(2),0.45,+(dd+0.5).toFixed(2)),lam(t?0x7a3440:0x34507a));cap.position.set(x,3.95,z*s);scene.add(cap);
      for(let k=-len/2;k<=len/2+0.01;k+=4){const px=along?x+k:x,pz=along?z*s:z*s+k;
        const post=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.65,4.6,8),M.gray);post.position.set(px,2.3,pz);scene.add(post);
        const lt=new THREE.Mesh(new THREE.SphereGeometry(0.25,6,4),basic(0xffb040));lt.position.set(px,4.75,pz);scene.add(lt);}
      const hz=new THREE.Mesh(box(ww+0.08,0.5,dd+0.08),hazard);hz.position.set(x,0.6,z*s);scene.add(hz);}
    const pad=new THREE.Mesh(new THREE.RingGeometry(5,5.6,24),G.decal(T.neon.clone(),3));pad.rotation.x=-Math.PI/2;pad.position.set(0,0.05,map.spawnZ*s);scene.add(pad);
  }
}

/* ===================== Carte 1 : Secteur 7 (règles classiques) ===================== */
const secteur={
  id:'secteur',name:'SECTEUR 7',desc:'Centre-ville, 3 voies. Règles classiques.',rules:'classic',
  XB:80,ZB:130,sky:0x120a26,lanes:[-55,0,55],zs:[-93,-50,0,50,93],front:93,hqZ:116,spawnZ:108,unitZ:96,airZ:110,gunHomeZ:90,fortZ:80,
  base:{x0:-17,x1:17,zn:101,zf:123},
  turrets:mirrorAll([[-55,-25],[0,-28],[55,-72],[-27,-50]].map(([x,z])=>({x,z,base:false,team:-1}))).concat([{x:0,z:0,base:false,team:-1}])
    .concat([[-10,96,0],[10,96,0],[-10,-96,1],[10,-96,1]].map(([x,z,t])=>({x,z,base:true,team:t})))
    // tourelles d'avant-poste : actives une fois l'avant-poste construit, perdues avec lui
    .concat([[-66,0,0],[-44,0,0],[44,0,1],[66,0,1]].map(([x,z,l])=>({x,z,base:false,team:-1,link:l}))),
  outposts:[{x:-55,z:0},{x:55,z:0}],
  powerups:[{x:-27,z:0},{x:27,z:0},{x:-55,z:-62},{x:55,z:62},{x:55,z:-40},{x:-55,z:40},{x:-39,z:-31},{x:39,z:31}],
  costs:{tank:15,dread:50,gun:20,fort:50,outpost:30},units:['tank','dread','gun','fort'],
  /* relief (moitié nord + miroir) : voie centrale surélevée à 3 m (rampes aux deux bouts, échangeur sur la rue transversale),
     toit-terrasse relié à la voie, ascenseur vers un toit à 9 m avec bonus */
  relief:[{k:'plat',x0:-7,x1:7,z0:-38,z1:38,h:3,road:true,once:true},{k:'ramp',x0:-7,x1:7,z0:-47,z1:-38,ha:0,hb:3,axis:'z',road:true},
    {k:'ramp',x0:7,x1:16,z0:-7,z1:7,ha:3,hb:0,axis:'x'},
    {k:'plat',x0:-26,x1:-7,z0:-36,z1:-22,h:3},{k:'plat',x0:-46,x1:-32,z0:-38,z1:-24,h:9},{k:'lift',x0:-32,x1:-26,z0:-33,z1:-27,h0:3,h:9}],
  nav:{nodes:[[0,-29],[-16,-29],[-29,-30],[-39,-31]],links:[[0,-29,0,0],[0,-29,0,-50],[0,-29,-16,-29],[-16,-29,-29,-30],[-29,-30,-39,-31]]},
  build(scene,city){
    const rnd=G.rng(7741),brnd=G.rng(99);
    groundPlane(scene,160,260,0,0,'#2e2b3c','#262333');
    const road=roadMaker(scene);
    this.lanes.forEach(x=>road(x,0,200,false));this.zs.forEach(z=>road(0,z,160,true));
    borderWalls(scene,this.XB,this.ZB);
    const XR=[[-80,-62],[-48,-7],[7,48],[62,80]],ZR=[[-86,-57],[-43,-7]],half=[];
    for(const[x0,x1]of XR)for(const[z0,z1]of ZR){
      if(x0===-48&&z0===-43)continue; // toits accessibles : bloc construit à la main
      const w=x1-x0,d=z1-z0,nx=w>25?2:1,nz=d>25?2:1,cw=(w-(nx-1)*4)/nx,cd=(d-(nz-1)*4)/nz;
      for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){if(rnd()>0.78)continue;
        const bw=cw*(0.7+rnd()*0.3),bd=cd*(0.7+rnd()*0.3);
        half.push([x0+i*(cw+4)+cw/2,z0+j*(cd+4)+cd/2,+bw.toFixed(1),+bd.toFixed(1),+(8+rnd()*16).toFixed(1)]);}}
    for(const[x0,x1]of[[-80,-26],[26,80]])half.push([(x0+x1)/2,-115,x1-x0-6,16,+(10+rnd()*10).toFixed(1)]);
    half.push([-38,-14,16,11,12]);
    terrain(scene,city,this.relief,road);
    for(const sx of[-7.3,7.3])for(const[z0,z1]of[[-38,-7],[7,38]]){if((sx<0)===(z0<0))continue; // garde-corps (sauf côté toit-terrasse)
      const r=new THREE.Mesh(box(0.5,0.9,z1-z0),lam(0x6a6a7a));r.position.set(sx,3.45,(z0+z1)/2);scene.add(r);
      const l=new THREE.Mesh(box(0.55,0.12,z1-z0),basic(0xffb040));l.position.set(sx,3.95,(z0+z1)/2);scene.add(l);}
    for(const b of half){city.add(b[0],b[1],b[2],b[3],b[4],brnd);city.add(-b[0],-b[1],b[2],b[3],b[4],brnd);}
    baseWalls(scene,city,this,brnd);
    {const sp={lamps:[],cars:[],palms:[],noCarZ:80};this.lanes.forEach(x=>G.roadSpots(sp,x,-84,84,true,7,9,this.zs));this.zs.forEach(z=>G.roadSpots(sp,z,-76,76,false,7,9,this.lanes));G.decorate(scene,city,sp);G.skyline(scene,this.XB,this.ZB,3);}
    for(const t of[0,1]){const s=t?-1:1;
      city.add(0,118*s,12,5,7,brnd,{mat:lam(t?0x7a2a38:0x2a4a8a)});hqDecor(scene,0,118*s,12,5,7,t);}
  }
};

/* ===================== Carte 2 : Port de San Pedro (règles du descriptif) ===================== */
const port={
  id:'port',name:'PORT DE SAN PEDRO',desc:'Docks et canal, 3 ponts, 5 avant-postes à capturer, QG à détruire.',rules:'gdd',
  XB:90,ZB:132,sky:0x0c1430,lanes:[-60,0,60],zs:[-95,-55,-20,20,55,95],front:95,hqZ:116,spawnZ:111,unitZ:97,airZ:113,gunHomeZ:92,fortZ:84,
  base:{x0:-17,x1:17,zn:104,zf:126},
  hq:{x:0,z:120,w:14,d:5,h:9,hp:1200},
  outposts:[{x:0,z:0},{x:-60,z:-55},{x:60,z:55},{x:60,z:-55},{x:-60,z:55}],
  powerups:[{x:-35,z:-77},{x:35,z:77},{x:0,z:-40},{x:0,z:40},{x:-60,z:0},{x:60,z:0}],
  turrets:[{x:-14,z:-19,link:0},{x:14,z:19,link:0},{x:-69,z:-55,link:1},{x:-51,z:-55,link:1},{x:69,z:55,link:2},{x:51,z:55,link:2},
           {x:51,z:-55,link:3},{x:69,z:-55,link:3},{x:-51,z:55,link:4},{x:-69,z:55,link:4}].map(o=>Object.assign({base:false,team:-1},o))
    .concat([[-11,99,0],[11,99,0],[-11,-99,1],[11,-99,1]].map(([x,z,t])=>({x,z,base:true,team:t}))),
  costs:{tank:10,dread:45,gun:18},units:['tank','dread','gun'],
  capR:10,
  /* relief (moitié nord, copiée en miroir) : quai surélevé à 3 m avec deux rampes, plateau à 7 m desservi par un ascenseur */
  relief:[{k:'plat',x0:-52,x1:-14,z0:-47,z1:-28,h:3},{k:'ramp',x0:-36,x1:-24,z0:-28,z1:-20,ha:3,hb:0,axis:'z'},{k:'ramp',x0:-14,x1:-7,z0:-44,z1:-32,ha:3,hb:0,axis:'x'},
    {k:'plat',x0:-46,x1:-24,z0:-85,z1:-67,h:7},{k:'lift',x0:-38,x1:-32,z0:-67,z1:-61,h:7}],
  /* graphe de navigation de l'IA : nœuds et liens supplémentaires (rampes, ascenseur), copiés en miroir */
  nav:{nodes:[[-30,-20],[-30,-36],[-3,-38],[-35,-55],[-35,-64],[-35,-77]],
    links:[[-30,-20,-60,-20],[-30,-20,0,-20],[-30,-20,-30,-36],[-30,-36,-3,-38],[-3,-38,0,-20],[-3,-38,0,-55],[-35,-55,-60,-55],[-35,-55,0,-55],[-35,-55,-35,-64],[-35,-64,-35,-77]]},
  build(scene,city){
    const rnd=G.rng(4242),brnd=G.rng(313);
    groundPlane(scene,180,120,0,-72,'#3a3a40','#303036',6);groundPlane(scene,180,120,0,72,'#3a3a40','#303036',6);
    // canal
    const wt=G.canvasTex(64,64,g=>{g.fillStyle='#0b2a4a';g.fillRect(0,0,64,64);for(let i=0;i<60;i++){g.fillStyle=Math.random()<0.5?'#14406a':'#0a2038';g.fillRect(Math.random()*64|0,Math.random()*64|0,6+Math.random()*10|0,1);}});
    wt.repeat.set(12,2);this.water=wt;
    const water=new THREE.Mesh(new THREE.PlaneGeometry(180,24),G.groundMat(new THREE.MeshBasicMaterial({map:wt})));water.rotation.x=-Math.PI/2;water.position.set(0,-0.5,0);scene.add(water);
    const edge=lam(0x55555e);
    for(const s of[-1,1]){const e=new THREE.Mesh(box(180,0.6,0.8),edge);e.position.set(0,-0.2,12.4*s);scene.add(e);
      const n=new THREE.Mesh(box(180,0.1,0.25),M.yellow);n.position.set(0,0.12,12.2*s);scene.add(n);}
    const road=roadMaker(scene);
    // ponts surélevés (tablier à 2 m) et rampes d'accès ; quai surélevé ; plateau à ascenseur
    const T=[];
    this.lanes.forEach(x=>{road(x,-58,88,false);road(x,58,88,false);
      T.push({k:'plat',x0:x-7,x1:x+7,z0:-12,z1:12,h:2,base:1.2,road:true,once:true},{k:'ramp',x0:x-7,x1:x+7,z0:-18,z1:-12,ha:0,hb:2,axis:'z',road:true});
      for(const sx of[-7.3,7.3]){const r=new THREE.Mesh(box(0.5,1.2,24),lam(0x6a6a7a));r.position.set(x+sx,2.6,0);scene.add(r);
        const l=new THREE.Mesh(box(0.55,0.15,24),basic(0xffb040));l.position.set(x+sx,3.25,0);scene.add(l);}
      for(const pz of[-7,0,7]){const p=new THREE.Mesh(box(12,2,1.4),lam(0x3a3a46));p.position.set(x,0.3,pz);scene.add(p);}});
    T.push(...this.relief);
    terrain(scene,city,T,road);
    this.zs.forEach(z=>road(0,z,180,true));
    borderWalls(scene,this.XB,this.ZB);
    // eau : infranchissable à pied, franchissable en hovercar ; les balles passent au-dessus
    const gaps=[[-90,-67],[-53,-7],[7,53],[67,90]];
    for(const[x0,x1]of gaps)city.addCollider(x0,x1,-12,12,0.3,{water:true});
    // conteneurs et entrepôts (moitié nord, copiée en miroir)
    const cols=[0xb83a2e,0x2e5cb8,0xd08a22,0x2e8a4a,0x7a7a86,0x8a2e7a];
    const cmat=cols.map(c=>{const t=G.canvasTex(32,32,g=>{g.fillStyle='#'+c.toString(16).padStart(6,'0');g.fillRect(0,0,32,32);g.fillStyle='rgba(0,0,0,.28)';for(let i=0;i<32;i+=4)g.fillRect(i,0,1,32);g.fillStyle='rgba(255,255,255,.15)';g.fillRect(0,0,32,1);});
      return new THREE.MeshLambertMaterial({map:t});});
    const XR=[[-90,-67],[-53,-7],[7,53],[67,90]],ZR=[[-88,-62],[-48,-27]],half=[];
    for(const[x0,x1]of XR)for(const[z0,z1]of ZR){
      const w=x1-x0,d=z1-z0;
      if(x0===-53)continue; // quai surélevé et plateau : conteneurs placés à la main
      if(rnd()<0.35&&w>30){half.push({k:'w',x:(x0+x1)/2,z:(z0+z1)/2,w:w-6,d:d-5,h:8+rnd()*6});continue;}
      const cw=6,cl=12,gap=1.2;
      for(let x=x0+2;x+cw<=x1-1;x+=cw+gap)for(let z=z0+2;z+cl<=z1-1;z+=cl+gap){if(rnd()<0.22)continue;
        half.push({k:'c',x:x+cw/2,z:z+cl/2,w:cw,d:cl,h:rnd()<0.4?6:3,m:(rnd()*cols.length)|0});}
    }
    // conteneurs posés sur le quai surélevé et dans le bloc du plateau
    half.push({k:'c',x:-20,z:-44,w:10,d:5,h:3,m:0,y:3},{k:'c',x:-46,z:-30,w:10,d:4,h:3,m:2,y:3},{k:'c',x:-12,z:-80,w:6,d:12,h:6,m:1},{k:'c',x:-50,z:-75,w:5,d:12,h:3,m:4},{k:'c',x:-18,z:-80,w:5,d:10,h:3,m:3});
    half.push({k:'w',x:-56,z:-117,w:56,d:16,h:12},{k:'w',x:56,z:-117,w:56,d:16,h:12});
    for(const b of half)for(const s of[1,-1]){
      if(b.k==='w')city.add(b.x*s,b.z*s,b.w,b.d,+b.h.toFixed(1),brnd);
      else city.add(b.x*s,b.z*s,b.w,b.d,b.h,brnd,{mat:cmat[b.m],y:b.y||0});
    }
    // grues de quai (décor)
    const crane=lam(0xd8a020);
    for(const[x,z]of[[-46,-38],[46,38],[-80,36],[80,-36]]){const g=new THREE.Group();g.position.set(x,city.groundAt(x,z),z);scene.add(g);
      for(const dx of[-3,3])for(const dz of[-3,3]){const l=new THREE.Mesh(box(0.8,22,0.8),crane);l.position.set(dx,11,dz);g.add(l);}
      const beam=new THREE.Mesh(box(1.4,1.4,26),crane);beam.position.set(0,22.5,z>0?-6:6);g.add(beam);
      const cab=new THREE.Mesh(box(4,3,4),lam(0x444450));cab.position.set(0,20,0);g.add(cab);
      const lt=new THREE.Mesh(box(0.6,0.6,0.6),M.red);lt.position.set(0,23.6,z>0?-18:18);g.add(lt);}
    baseWalls(scene,city,this,brnd);
    {const sp={lamps:[],cars:[],noCarZ:80};this.lanes.forEach(x=>{G.roadSpots(sp,x,-88,-18,true,7,9,this.zs);G.roadSpots(sp,x,18,88,true,7,9,this.zs);});this.zs.forEach(z=>G.roadSpots(sp,z,-84,84,false,7,9,this.lanes));G.decorate(scene,city,sp);G.skyline(scene,this.XB,this.ZB,8);}
    const hq=this.hq;
    for(const t of[0,1]){const s=t?-1:1;
      city.add(hq.x,hq.z*s,hq.w,hq.d,hq.h,brnd,{mat:lam(t?0x6a2430:0x24407a)});hqDecor(scene,hq.x,hq.z*s,hq.w,hq.d,hq.h,t);}
  },
  tick(dt){if(this.water)this.water.offset.x+=dt*0.02;},
  miniExtra(g,mm){g.fillStyle='#123a66';const a=mm(-90,-12),b=mm(90,12);g.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
    g.fillStyle='#55555e';for(const x of this.lanes){const c=mm(x-7,-12),d=mm(x+7,12);g.fillRect(Math.min(c.x,d.x),Math.min(c.y,d.y),Math.abs(d.x-c.x),Math.abs(d.y-c.y));}}
};

/* ===================== Carte 3 : Collines (règles du descriptif, relief marqué) ===================== */
const collines={
  id:'collines',name:'COLLINES',desc:'Colline centrale, mesas et crête à ascenseur. 5 avant-postes, QG à détruire.',rules:'gdd',
  XB:90,ZB:132,sky:0x1c1430,lanes:[-60,0,60],zs:[-95,-55,-30,30,55,95],front:95,hqZ:116,spawnZ:111,unitZ:97,airZ:113,gunHomeZ:92,fortZ:84,
  base:{x0:-17,x1:17,zn:104,zf:126},
  hq:{x:0,z:120,w:14,d:5,h:9,hp:1200},
  outposts:[{x:0,z:0},{x:-60,z:-55},{x:60,z:55},{x:60,z:-55},{x:-60,z:55}],
  powerups:[{x:75,z:-77},{x:-75,z:77},{x:-30,z:-55},{x:30,z:55},{x:0,z:-42},{x:0,z:42}],
  turrets:[{x:-14,z:-9,link:0},{x:14,z:9,link:0},{x:-69,z:-55,link:1},{x:-51,z:-55,link:1},{x:69,z:55,link:2},{x:51,z:55,link:2},
           {x:51,z:-55,link:3},{x:69,z:-55,link:3},{x:-51,z:55,link:4},{x:-69,z:55,link:4}].map(o=>Object.assign({base:false,team:-1},o))
    .concat([[-11,99,0],[11,99,0],[-11,-99,1],[11,-99,1]].map(([x,z,t])=>({x,z,base:true,team:t}))),
  costs:{tank:10,dread:45,gun:18},units:['tank','dread','gun'],
  capR:10,
  /* moitié nord (+ miroir) : colline centrale à 5 m (rampes sur la voie centrale), mesa à 3 m sous l'avant-poste ouest
     (rampes sur la voie et la rue), crête à 8 m desservie par un ascenseur avec un bonus */
  relief:[{k:'plat',x0:-20,x1:20,z0:-14,z1:14,h:5,once:true},{k:'ramp',x0:-7,x1:7,z0:-29,z1:-14,ha:0,hb:5,axis:'z',road:true},
    {k:'plat',x0:-72,x1:-48,z0:-64,z1:-46,h:3},{k:'ramp',x0:-67,x1:-53,z0:-73,z1:-64,ha:0,hb:3,axis:'z',road:true},{k:'ramp',x0:-67,x1:-53,z0:-46,z1:-37,ha:3,hb:0,axis:'z',road:true},
    {k:'ramp',x0:-48,x1:-39,z0:-60,z1:-50,ha:3,hb:0,axis:'x'},{k:'ramp',x0:-81,x1:-72,z0:-60,z1:-50,ha:0,hb:3,axis:'x'},
    {k:'plat',x0:66,x1:88,z0:-84,z1:-68,h:8},{k:'lift',x0:72,x1:78,z0:-68,z1:-62,h:8}],
  nav:{nodes:[[75,-55],[75,-65],[75,-77]],links:[[75,-55,60,-55],[75,-55,75,-65],[75,-65,75,-77]]},
  build(scene,city){
    const rnd=G.rng(5150),brnd=G.rng(77);
    groundPlane(scene,180,264,0,0,'#3c4232','#33392a',8);
    const road=roadMaker(scene);
    this.lanes.forEach(x=>road(x,0,236,false));this.zs.forEach(z=>road(0,z,180,true));
    borderWalls(scene,this.XB,this.ZB);
    terrain(scene,city,this.relief,road);
    // rochers (moitié nord, copiés en miroir), hors routes, relief et base
    const rock=[0x6a5a48,0x5a5048,0x7a6a52].map(c=>lam(c)),busy=[];
    for(const t of this.relief)busy.push([t.x0-3,t.x1+3,t.z0-3,t.z1+3]);
    const onRoad=(x,z,r)=>this.lanes.some(l=>Math.abs(x-l)<7+r+2)||this.zs.some(q=>Math.abs(z-q)<7+r+2);
    let n=0;for(let k=0;k<400&&n<26;k++){
      const w=3+rnd()*7,d=3+rnd()*7,x=-86+w/2+rnd()*(172-w),z=-100+rnd()*92,r=Math.max(w,d)/2;
      if(onRoad(x,z,r)||busy.some(b=>x+r>b[0]&&x-r<b[1]&&z+r>b[2]&&z-r<b[3])||Math.abs(x)<24&&z<-80)continue;
      busy.push([x-r-2,x+r+2,z-r-2,z+r+2]);n++;const h=+(2+rnd()*5).toFixed(1),m=rock[(rnd()*3)|0];
      for(const s of[1,-1])city.add(+(x*s).toFixed(1),+(z*s).toFixed(1),+w.toFixed(1),+d.toFixed(1),h,brnd,{mat:m});}
    for(const[x,z]of[[-56,-117],[56,-117]])for(const s of[1,-1])city.add(x*s,z*s,56,16,10,brnd,{mat:lam(0x4a4440)});
    baseWalls(scene,city,this,brnd);
    {const sp={lamps:[],cars:[],palms:[],noCarZ:80};this.lanes.forEach(x=>G.roadSpots(sp,x,-88,88,true,7,9,this.zs));this.zs.forEach(z=>G.roadSpots(sp,z,-84,84,false,7,9,this.lanes));G.decorate(scene,city,sp);G.skyline(scene,this.XB,this.ZB,5);}
    const hq=this.hq;
    for(const t of[0,1]){const s=t?-1:1;
      city.add(hq.x,hq.z*s,hq.w,hq.d,hq.h,brnd,{mat:lam(t?0x6a2430:0x24407a)});hqDecor(scene,hq.x,hq.z*s,hq.w,hq.d,hq.h,t);}
  }
};

G.Maps={secteur,port,collines,list:[secteur,port,collines]};
const $=G.$;
G.loadoutPicker=function(boxId,slot,title){
  const box=$(boxId);
  const row=(kind,list)=>`<div class="ldRow"><span class="ldK">${kind==='pri'?'ARME':'SECONDAIRE'}</span>${Object.keys(list).map(k=>`<button class="ldb" data-k="${kind}" data-v="${k}" title="${list[k].desc}">${list[k].name}</button>`).join('')}</div>`;
  box.innerHTML=(title?`<div class="ldT">${title}</div>`:'')+row('pri',G.WEAP)+row('sec',G.SEC)+'<div class="ldD"></div>';
  const sync=()=>{const L=G.loadout(slot);box.querySelectorAll('.ldb').forEach(b=>b.classList.toggle('sel',L[b.dataset.k]===b.dataset.v));
    box.querySelector('.ldD').textContent=`${G.WEAP[L.pri].desc} ${G.SEC[L.sec].desc}`;};
  box.querySelectorAll('.ldb').forEach(b=>b.addEventListener('click',()=>{G.store.set('cops_'+b.dataset.k+'_'+slot,b.dataset.v);sync();}));
  sync();
};
G.optToggle=function(id,onChange){
  const b=$(id),get=()=>G.store.get('cops_upg','1')==='1',sync=()=>{b.textContent='AMÉLIORATIONS : '+(get()?'OUI':'NON');b.classList.toggle('on',get());};
  b.addEventListener('click',()=>{G.store.set('cops_upg',get()?'0':'1');document.querySelectorAll('.opt').forEach(x=>x.dispatchEvent(new Event('sync')));if(onChange)onChange(get());});
  b.addEventListener('sync',sync);sync();return get;
};
G.mapPicker=function(boxId,key,onChange){
  const box=$(boxId);const cur=()=>G.Maps[G.store.get(key,'secteur')]?G.store.get(key,'secteur'):'secteur';
  box.innerHTML=G.Maps.list.map(m=>`<button class="mapb" data-m="${m.id}"><b>${m.name}</b>${m.desc}</button>`).join('');
  const sync=()=>box.querySelectorAll('.mapb').forEach(b=>b.classList.toggle('sel',b.dataset.m===cur()));
  box.querySelectorAll('.mapb').forEach(b=>b.addEventListener('click',()=>{G.store.set(key,b.dataset.m);sync();if(onChange)onChange(b.dataset.m);}));
  sync();return cur;
};

})();
