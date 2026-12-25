'use strict';
/* Cartes du mode Assaut. Chaque carte décrit sa géométrie (pour l'équipe BLEU, au sud, z > 0 ;
   l'équipe ROUGE est le symétrique central), ses entités et ses règles.
   rules 'classic' : tourelles capturées en les détruisant, avant-postes achetés, un tank dans la base = victoire.
   rules 'gdd'     : règles du descriptif (QG à points de structure, capture par présence, revenu/s, arsenal limité). */
(function(){
const {M,box,basic,lam,TEAM}=G;
/* côté de la carte d'une équipe : s = +1 base au sud (z > 0), -1 au nord ; x = décalage de la base.
   Cartes à 2 : BLEU au sud, ROUGE au nord. Cartes à 3 ou 4 : map.sides. */
const SIDE2=[{s:1,x:0},{s:-1,x:0}];
G.sideOf=(map,t)=>(map.sides||SIDE2)[t]||SIDE2[1];
G.sidesOf=map=>map.sides||SIDE2;
/* couleurs du décor par équipe : BLEU, ROUGE, VERT, JAUNE */
const TC={wall:[0x24365a,0x5a2430,0x1f4a2a,0x5a4618],floor:[0x1a2a44,0x3a1a24,0x163420,0x3c3014],cap:[0x34507a,0x7a3440,0x2f7040,0x8a6c24],
  hq:[0x3a68c8,0xb83a48,0x3a9a4a,0xc89a2a],deco:[0x3456a0,0x8a3444,0x2e7a3e,0x9a7420],win:[0x9fe0ff,0xffa080,0xc8ff90,0xffe890]};
const mirrorAll=list=>list.concat(list.map(o=>Object.assign({},o,{x:-o.x,z:-o.z,team:o.team>=0?1-o.team:o.team})));

function roadMaker(scene){
  // asphalte : taches, granulat, fissures, rustines, traces de pneus, bordures de trottoir, plaque d'égout
  const rt=G.canvasTex(64,128,g=>{g.fillStyle='#5a5a6a';g.fillRect(0,0,64,128);
    G.blotch(g,64,128,6,['#545464','#62627a','#585868','#5e5c6c'],0.7);G.grain(g,64,128,600,0.07);
    g.fillStyle='rgba(0,0,0,.22)';for(const x of[18,44])g.fillRect(x,0,5,128);  // traces de roues
    g.fillStyle='#4e4e5e';g.fillRect(8,70,14,18);g.strokeStyle='rgba(0,0,0,.35)';g.strokeRect(8.5,70.5,13,17);  // rustine
    g.strokeStyle='rgba(0,0,0,.5)';g.lineWidth=1;for(let k=0;k<4;k++){g.beginPath();let x=8+Math.random()*48,y=Math.random()*128;g.moveTo(x,y);for(let j=0;j<6;j++){x+=Math.random()*8-4;y+=Math.random()*9;g.lineTo(x,y);}g.stroke();}
    g.fillStyle='#d8b23a';g.fillRect(30,6,3,52);g.fillStyle='rgba(216,178,58,.4)';g.fillRect(30,58,3,2);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(31,20,1,10);
    g.fillStyle='rgba(235,235,240,.6)';g.fillRect(4,0,2,128);g.fillRect(58,0,2,128);
    g.fillStyle='#c8c4d0';g.fillRect(0,0,3,128);g.fillRect(61,0,3,128);g.fillStyle='rgba(255,255,255,.18)';g.fillRect(2,0,1,128);g.fillRect(61,0,1,128);  // bordures
    g.fillStyle='rgba(0,0,0,.35)';for(let y=0;y<128;y+=16){g.fillRect(0,y,3,1);g.fillRect(61,y,3,1);}
    g.fillStyle='#3a3a46';g.beginPath();g.arc(16,104,5,0,7);g.fill();g.strokeStyle='rgba(255,255,255,.18)';g.stroke();g.fillStyle='rgba(255,255,255,.08)';for(let k=-3;k<=3;k+=2)g.fillRect(12,104+k,9,1);});
  const f=(x,z,len,horiz,y)=>{const t=rt.clone();t.needsUpdate=true;t.repeat.set(1,len/16);const m=new THREE.Mesh(new THREE.PlaneGeometry(14,len),G.decal(new THREE.MeshLambertMaterial({map:t}),y?4:horiz?2:1));
    m.rotation.order='YXZ';if(horiz)m.rotation.y=Math.PI/2;m.rotation.x=-Math.PI/2;m.position.set(x,y||0.02,z);scene.add(m);return m;};
  f.tex=rt;return f;
}
/* ---------- relief ---------- */
const S=6;
const cliffMat=new THREE.MeshLambertMaterial({map:G.canvasTex(64,64,g=>{g.fillStyle='#9a96a8';g.fillRect(0,0,64,64);
  G.blotch(g,64,64,5,['#928ea0','#a6a2b4','#9894a4','#8c889a'],0.7);G.grain(g,64,64,500,0.1);
  g.fillStyle='#6e6a7c';for(let y=0;y<64;y+=16){g.fillRect(0,y+14,64,2);for(let x=(y/16%2)*16;x<64;x+=32)g.fillRect(x,y,1,14);}
  g.fillStyle='rgba(255,255,255,.1)';for(let y=0;y<64;y+=16)g.fillRect(0,y,64,1);
  g.fillStyle='rgba(0,0,0,.18)';for(let i=0;i<6;i++)g.fillRect(Math.random()*64|0,0,1,10+Math.random()*30|0);})});
const quayTop=new THREE.MeshLambertMaterial({map:G.canvasTex(64,64,g=>{g.fillStyle='#c0c0cc';g.fillRect(0,0,64,64);
  G.blotch(g,64,64,5,['#b8b8c6','#c8c8d4','#b0b0be'],0.6);G.grain(g,64,64,500,0.08);
  g.fillStyle='#8a8a98';g.fillRect(0,0,64,2);g.fillRect(0,0,2,64);g.fillRect(31,0,1,64);g.fillRect(0,31,64,1);g.fillStyle='rgba(255,255,255,.08)';g.fillRect(2,2,62,1);
  g.fillStyle='rgba(0,0,0,.4)';for(const[a,b]of[[6,6],[56,6],[6,56],[56,56]])g.fillRect(a,b,2,2);})});
/* bloc à sommet incliné ou plat : hauteur ha côté min de l'axe, hb côté max ; base = altitude du dessous */
function slab(scene,x0,x1,z0,z1,ha,hb,axis,top,topUV,base){
  base=base||0;const w=x1-x0,d=z1-z0,geo=new THREE.BoxGeometry(w,1,d),pos=geo.attributes.position,uv=geo.attributes.uv;
  for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=pos.getZ(i);
    if(pos.getY(i)>0){const k=axis==='x'?(x+w/2)/w:(z+d/2)/d;pos.setY(i,ha+(hb-ha)*k);}else pos.setY(i,base);}
  const hm=Math.max(ha,hb)-base,sc=[[d/S,hm/S],[d/S,hm/S],topUV||[w/S,d/S],[w/S,d/S],[w/S,hm/S],[w/S,hm/S]];
  for(let f=0;f<6;f++)for(let k=0;k<4;k++){const i=f*4+k;uv.setXY(i,uv.getX(i)*sc[f][0],uv.getY(i)*sc[f][1]);}
  geo.computeVertexNormals();
  const cm=skin.cliff||cliffMat,m=new THREE.Mesh(geo,[cm,cm,top||skin.top||quayTop,cm,cm,cm]);m.position.set((x0+x1)/2,0,(z0+z1)/2);scene.add(m);return m;
}
/* zones de relief d'une moitié de carte, copiées en miroir central (x,z) -> (-x,-z) */
let skin={};
function terrain(scene,city,list,road,sk){skin=sk||{};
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
/* sol : style 'pave' (trottoirs en dalles), 'beton' (quais : grandes dalles, taches d'huile, rouille), 'herbe' (prairie) */
function groundPlane(scene,w,d,x,z,color,dark,cell,style){
  const gt=G.canvasTex(64,64,g=>{g.fillStyle=color;g.fillRect(0,0,64,64);
    if(style==='herbe'){G.blotch(g,64,64,5,['#5c9a3c','#6aaa44','#54903a','#74b04a'],0.95);G.grain(g,64,64,300,0.06);
      for(let i=0;i<160;i++){g.fillStyle=['#7ac04e','#4e8a34','#86c858','#5a9a3c'][i%4];g.fillRect(Math.random()*64|0,Math.random()*64|0,1,2+(Math.random()*2|0));}
      for(let k=0;k<3;k++){g.fillStyle='rgba(150,120,70,.3)';g.beginPath();g.arc(Math.random()*64,Math.random()*64,3+Math.random()*5,0,7);g.fill();}
      g.fillStyle='#d8d090';for(let i=0;i<6;i++)g.fillRect(Math.random()*64|0,Math.random()*64|0,1,1);return;}
    G.blotch(g,64,64,5,[color,dark,color],0.6);G.grain(g,64,64,500,0.07);
    if(style==='beton'){g.fillStyle=dark;g.fillRect(0,0,64,2);g.fillRect(0,0,2,64);g.fillStyle='rgba(255,255,255,.07)';g.fillRect(2,2,62,1);
      g.fillStyle='rgba(0,0,0,.2)';g.beginPath();g.ellipse(40,22,9,5,0.4,0,7);g.fill();g.fillStyle='rgba(120,60,20,.18)';g.fillRect(8,44,10,8);
      g.fillStyle='rgba(0,0,0,.3)';for(const[a,b]of[[20,20],[50,50]])g.fillRect(a,b,2,2);return;}
    // dalles de trottoir
    for(let y=0;y<64;y+=16)for(let x=(y/16%2)*8;x<64+8;x+=16){g.fillStyle=`rgba(${Math.random()<0.5?'0,0,0':'255,255,255'},${(Math.random()*0.06).toFixed(3)})`;g.fillRect(x%64,y,15,15);}
    g.fillStyle=dark;for(let y=0;y<64;y+=16){g.fillRect(0,y,64,1);for(let x=(y/16%2)*8;x<64;x+=16)g.fillRect(x,y,1,16);}
    g.fillStyle='rgba(255,255,255,.08)';for(let y=1;y<64;y+=16)g.fillRect(0,y,64,1);
    for(let k=0;k<2;k++){g.fillStyle='rgba(0,0,0,.12)';g.beginPath();g.arc(Math.random()*64,Math.random()*64,3+Math.random()*6,0,7);g.fill();}});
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
  const T=TEAM[t],s=z<0?-1:1,body=lam(TC.deco[t]),dark=t?M.eDark:M.dark;
  for(const cx of[-1,1])for(const cz of[-1,1]){const c=new THREE.Mesh(new THREE.CylinderGeometry(1.1,1.3,h+1.2,10),body);c.position.set(x+cx*w/2,(h+1.2)/2,z+cz*d/2);scene.add(c);
    const r=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,0.3,10),T.neon);r.position.set(x+cx*w/2,h+1.3,z+cz*d/2);scene.add(r);}
  const top=new THREE.Mesh(G.rbox(w*0.6,2.2,d*0.8,0.35),body);top.position.set(x,h+1.1,z);scene.add(top);
  const win=new THREE.Mesh(G.rbox(w*0.62,0.5,d*0.82,0.4),basic(TC.win[t]));win.position.set(x,h+1.4,z);scene.add(win);
  const dome=new THREE.Mesh(new THREE.SphereGeometry(1.8,12,8,0,Math.PI*2,0,Math.PI/2),M.white);dome.position.set(x-w*0.18,h+2.2,z);scene.add(dome);
  const dish=new THREE.Mesh(new THREE.SphereGeometry(1.4,10,6,0,Math.PI*2,0,Math.PI/3),M.gray);dish.rotation.x=s*0.9;dish.position.set(x+w*0.2,h+3,z);scene.add(dish);
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.12,5,5),M.gray);mast.position.set(x+w*0.05,h+4.6,z);scene.add(mast);
  const tip=new THREE.Mesh(new THREE.SphereGeometry(0.3,6,4),M.red);tip.position.set(x+w*0.05,h+7.1,z);scene.add(tip);
  const sign=new THREE.Mesh(G.rbox(w*0.7,1.4,0.4,0.4),T.neon);sign.position.set(x,h*0.62,z-(d/2+0.2)*s);scene.add(sign);
}
function baseWalls(scene,city,map,rnd){
  const B=map.base;
  G.sidesOf(map).forEach((side,t)=>{
    const s=side.s,ox=side.x,T=TEAM[t],wall=lam(TC.wall[t]),floor=lam(TC.floor[t]);
    const zc=(B.zn+B.zf)/2,w=B.x1-B.x0+2,d=B.zf-B.zn+2;
    const f=new THREE.Mesh(new THREE.PlaneGeometry(w,d),G.decal(floor,2));f.rotation.x=-Math.PI/2;f.position.set(ox,0.03,zc*s);scene.add(f);
    const zb=B.zf+1,zf=B.zn-1,xs=B.x1+1;
    for(const[lx,z,ww,dd]of[[0,zb,2*xs,2],[-xs,zc,2,d],[xs,zc,2,d],[-(xs+6)/2,zf,xs-6,2],[(xs+6)/2,zf,xs-6,2]]){const x=ox+lx;
      city.add(x,z*s,ww,dd,3.5,rnd,{mat:wall});const n=new THREE.Mesh(box(ww+0.1,0.3,dd+0.1),T.neon);n.position.set(x,3.6,z*s);scene.add(n);
      // poteaux ronds, chaperon biseauté, bande de danger
      const len=Math.max(ww,dd),along=ww>dd,cap=new THREE.Mesh(box(+(ww+0.5).toFixed(2),0.45,+(dd+0.5).toFixed(2)),lam(TC.cap[t]));cap.position.set(x,3.95,z*s);scene.add(cap);
      for(let k=-len/2;k<=len/2+0.01;k+=4){const px=along?x+k:x,pz=along?z*s:z*s+k;
        const post=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.65,4.6,8),M.gray);post.position.set(px,2.3,pz);scene.add(post);
        const lt=new THREE.Mesh(new THREE.SphereGeometry(0.25,6,4),basic(0xffb040));lt.position.set(px,4.75,pz);scene.add(lt);}
      const hz=new THREE.Mesh(box(ww+0.08,0.5,dd+0.08),hazard);hz.position.set(x,0.6,z*s);scene.add(hz);}
    const pad=new THREE.Mesh(new THREE.RingGeometry(5,5.6,24),G.decal(T.neon.clone(),3));pad.rotation.x=-Math.PI/2;pad.position.set(ox,0.05,map.spawnZ*s);scene.add(pad);
  });
}

/* ---------- avant-poste complet ----------
   à côté d'une voie (lx), perpendiculaire : allée (u 0..26), 2 tourelles à l'entrée, garage et héliport de part et
   d'autre, bâtiment de l'avant-poste au fond (u 30), clôture. side = +1 vers +x, -1 vers -x ; h = plateforme surélevée
   (ramp : rampe d'accès sur l'allée, sinon de plain-pied avec la voie). Les voies restent libres pour les gros engins. */
function C(lx,Z,side,h,ramp,base){
  const X=u=>lx+side*(7+u),gv=Z>0?-1:1,xs=[X(0),X(40)].sort((a,b)=>a-b);
  return {x:X(30),z:Z,lx,Z,side,h:h||0,ramp:!!ramp,base,gv,X,rect:[xs[0],xs[1],Z-13.6,Z+13.6],mouth:{x:lx,z:Z},
    gar:{x:X(18),z:Z+gv*10},gex:{x:X(18),z:Z+gv*1.5},pad:{x:X(18),z:Z-gv*10},tur:[{x:X(3),z:Z-9},{x:X(3),z:Z+9}]};
}
const linkTurrets=outs=>outs.flatMap((o,i)=>o.tur.map(t=>({x:t.x,z:t.z,link:i,base:false,team:-1})));
const hitRect=(r,x,z,w,d,m)=>{m=m||0;return x+w/2>r[0]-m&&x-w/2<r[1]+m&&z+d/2>r[2]-m&&z-d/2<r[3]+m;};
/* zone interdite au décor (rectangles), testée aussi pour l'élément copié en miroir */
const keepOut=(rects,x,z,w,d,m)=>rects.some(r=>hitRect(r,x,z,w,d,m)||hitRect(r,-x,-z,w,d,m));
const floorMat=new THREE.MeshLambertMaterial({map:G.canvasTex(64,64,g=>{g.fillStyle='#b8b8c4';g.fillRect(0,0,64,64);G.blotch(g,64,64,5,['#b0b0bc','#c0c0cc','#acacb8'],0.6);
  g.fillStyle='#8e8e9c';for(let k=0;k<64;k+=16){g.fillRect(k,0,1,64);g.fillRect(0,k,64,1);}g.fillStyle='rgba(255,210,60,.7)';g.fillRect(0,30,64,3);})});
floorMat.map.repeat.set(1,1);
const CM={gar:lam(0x9aa4b8),roof:lam(0x5a6478),pad:lam(0x3a3a48),fence:lam(0x7a8098),ftop:lam(0xffc83a)};
function buildCompound(scene,city,c,road){
  const X=c.X,h=c.h,Z=c.Z,[x0,x1,z0,z1]=c.rect,cx=(x0+x1)/2,ux=(a,b)=>[X(a),X(b)].sort((p,q)=>p-q);
  city.blockDeco.push([x0-1,x1+1,z0-1,z1+1]);
  if(h>0){
    const p0=c.ramp?10:0,[a,b]=ux(p0,40);
    city.addPlateau(a,b,z0,z1,h);const top=floorMat.clone();top.map=floorMat.map.clone();top.map.needsUpdate=true;top.map.repeat.set((b-a)/8,(z1-z0)/8);
    slab(scene,a,b,z0,z1,h,h,'z',top,[1,1],c.base||0);
    if(c.ramp){const [ra,rb]=ux(0,10),up=c.side>0;city.addRamp(ra,rb,Z-7,Z+7,up?0:h,up?h:0,'x');slab(scene,ra,rb,Z-7,Z+7,up?0:h,up?h:0,'x',null);}
  }else{const t=floorMat.map.clone();t.needsUpdate=true;t.repeat.set((x1-x0)/8,(z1-z0)/8);
    const f=new THREE.Mesh(new THREE.PlaneGeometry(x1-x0,z1-z0),G.decal(new THREE.MeshLambertMaterial({map:t}),1));f.rotation.x=-Math.PI/2;f.position.set(cx,0.015,Z);scene.add(f);}
  // allée
  {const [a,b]=ux(c.ramp?10:0,27),m=road((a+b)/2,Z,b-a,true,h+0.03);if(h>0){m.material=G.raised(m.material);m.renderOrder=1;}}
  // garage (porte tournée vers l'allée)
  const gz=c.gar.z,gm=CM.gar,gb=city.add(c.gar.x,gz,10,7,5,null,{mat:gm,y:h});gb.mesh.geometry=G.rbox(10,5,7,0.22);
  const roof=new THREE.Mesh(G.rbox(10.6,0.6,7.6,0.4),CM.roof);roof.position.set(c.gar.x,h+5.1,gz);scene.add(roof);
  const fz=gz-c.gv*3.52,frame=new THREE.Mesh(box(8.4,4.2,0.2),M.dark);frame.position.set(c.gar.x,h+2.1,fz);scene.add(frame);
  const door=new THREE.Group();door.position.set(c.gar.x,h,fz-c.gv*0.12);scene.add(door);
  for(let k=0;k<5;k++){const sl=new THREE.Mesh(box(8,0.76,0.14),k%2?M.gray:M.white);sl.position.y=0.42+k*0.78;door.add(sl);}
  c.door=door;
  for(const dx of[-4.5,4.5]){const st=new THREE.Mesh(box(0.35,4.4,0.35),M.yellow);st.position.set(c.gar.x+dx,h+2.2,fz-c.gv*0.1);scene.add(st);}
  // héliport
  {const pad=new THREE.Mesh(new THREE.CircleGeometry(3.6,24),G.decal(CM.pad,3)),hm=G.decal(basic(0xffffff),3);pad.rotation.x=-Math.PI/2;pad.position.set(c.pad.x,h+0.05,c.pad.z);scene.add(pad);
    const parts=[pad];for(const[x,z,w,d]of[[-0.9,0,0.4,2.6],[0.9,0,0.4,2.6],[0,0,1.5,0.4]]){const q=new THREE.Mesh(new THREE.PlaneGeometry(w,d),hm);q.rotation.x=-Math.PI/2;q.position.set(c.pad.x+x,h+0.07,c.pad.z+z);scene.add(q);parts.push(q);}
    if(h>0)parts.forEach(q=>{q.material=G.raised(q.material);q.renderOrder=1;});}
  // clôture basse (les tirs passent au-dessus)
  const fm=CM.fence,ft=CM.ftop,seg=(xa,xb,za,zb)=>{const w=xb-xa,d=zb-za;city.addCollider(xa,xb,za,zb,h+1.3);
    const m=new THREE.Mesh(G.rbox(w,1.1,d,0.3),fm);m.position.set((xa+xb)/2,h+0.55,(za+zb)/2);scene.add(m);
    const t=new THREE.Mesh(G.rbox(w+0.1,0.22,d+0.1,0.5),ft);t.position.set((xa+xb)/2,h+1.15,(za+zb)/2);scene.add(t);};
  const [bx0,bx1]=ux(40,40.8),[sa,sb]=ux(c.ramp?10:0,40.8);seg(sa,sb,z0-0.4,z0+0.4);seg(sa,sb,z1-0.4,z1+0.4);seg(bx0,bx1,z0,z1);
}

/* ===================== Carte 1 : Secteur 7 (règles classiques) ===================== */
const secteur={
  id:'secteur',name:'SECTEUR 7',desc:'Centre-ville, 3 voies, 2 avant-postes à capturer, QG à détruire.',rules:'gdd',
  XB:104,ZB:130,sky:0x86b8e8,lanes:[-55,0,55],zs:[-93,-50,0,50,93],front:93,hqZ:116,spawnZ:108,unitZ:96,airZ:110,gunHomeZ:90,fortZ:80,
  base:{x0:-17,x1:17,zn:101,zf:123},
  hq:{x:0,z:118,w:12,d:5,h:7,hp:1200}, // bâtiment déjà construit par build()
  // mêmes règles que Port / Collines : avant-postes capturés par présence, tourelles d'avant-poste et de base seulement
  outposts:[C(-55,0,-1,0),C(55,0,1,0)],
  get turrets(){return linkTurrets(this.outposts).concat([[-12,99,0],[12,99,0],[-12,-99,1],[12,-99,1]].map(([x,z,t])=>({x,z,base:true,team:t})));},
  powerups:[{x:-27,z:0},{x:27,z:0},{x:-55,z:-62},{x:55,z:62},{x:55,z:-40},{x:-55,z:40},{x:-39,z:-31},{x:39,z:31}],
  costs:{tank:15,dread:50,gun:20,fort:50},units:['tank','dread','gun','fort'],capR:9,
  /* relief (moitié nord + miroir) : voie centrale surélevée à 3 m (rampes aux deux bouts, échangeur sur la rue transversale),
     toit-terrasse relié à la voie, ascenseur vers un toit à 9 m avec bonus */
  relief:[{k:'plat',x0:-7,x1:7,z0:-38,z1:38,h:3,road:true,once:true},{k:'ramp',x0:-7,x1:7,z0:-47,z1:-38,ha:0,hb:3,axis:'z',road:true},
    {k:'ramp',x0:7,x1:16,z0:-7,z1:7,ha:3,hb:0,axis:'x'},
    {k:'plat',x0:-26,x1:-7,z0:-36,z1:-22,h:3},{k:'plat',x0:-46,x1:-32,z0:-38,z1:-24,h:9},{k:'lift',x0:-32,x1:-26,z0:-33,z1:-27,h0:3,h:9}],
  nav:{nodes:[[0,-29],[-16,-29],[-29,-30],[-39,-31]],links:[[0,-29,0,0],[0,-29,0,-50],[0,-29,-16,-29],[-16,-29,-29,-30],[-29,-30,-39,-31]]},
  build(scene,city){
    const rnd=G.rng(7741),brnd=G.rng(99);
    groundPlane(scene,2*this.XB,260,0,0,'#aca69c','#8a847c',8,'pave');
    const road=roadMaker(scene);
    this.lanes.forEach(x=>road(x,0,200,false));this.zs.forEach(z=>road(0,z,2*this.XB,true));G.crosswalks(scene,city,this.lanes,this.zs,100);
    borderWalls(scene,this.XB,this.ZB);
    for(const o of this.outposts)buildCompound(scene,city,o,road);
    const KO=this.outposts.map(o=>o.rect).concat(this.turrets.filter(t=>!t.base).map(t=>[t.x-4,t.x+4,t.z-4,t.z+4]));
    const XR=[[-104,-62],[-48,-7],[7,48],[62,104]],ZR=[[-86,-57],[-43,-7]],half=[];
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
    for(const b of half){if(keepOut(KO,b[0],b[1],b[2],b[3],1))continue;city.add(b[0],b[1],b[2],b[3],b[4],brnd);city.add(-b[0],-b[1],b[2],b[3],b[4],brnd);}
    baseWalls(scene,city,this,brnd);
    {const sp={lamps:[],cars:[],palms:[],noCarZ:80};this.lanes.forEach(x=>G.roadSpots(sp,x,-84,84,true,7,9,this.zs));this.zs.forEach(z=>G.roadSpots(sp,z,-76,76,false,7,9,this.lanes));G.decorate(scene,city,sp);G.skyline(scene,this.XB,this.ZB,3);}
    for(const t of[0,1]){const s=t?-1:1;
      city.add(0,118*s,12,5,7,brnd,{mat:lam(TC.hq[t])}).mesh.geometry=G.rbox(12,7,5,0.22);hqDecor(scene,0,118*s,12,5,7,t);}
  }
};

/* ===================== Carte 2 : Port de San Pedro (règles du descriptif) ===================== */
const port={
  id:'port',name:'PORT DE SAN PEDRO',desc:'Docks et canal, 3 ponts, 5 avant-postes à capturer, QG à détruire.',rules:'gdd',
  XB:110,ZB:132,sky:0x8cc6ee,lanes:[-60,0,60],zs:[-95,-55,-20,20,55,95],front:95,hqZ:116,spawnZ:111,unitZ:97,airZ:113,gunHomeZ:92,fortZ:84,
  base:{x0:-17,x1:17,zn:104,zf:126},
  hq:{x:0,z:120,w:14,d:5,h:9,hp:1200},
  // avant-poste central sur un quai flottant accolé au pont central ; les autres à l'extérieur des voies
  outposts:[C(0,0,1,2,false,-0.6),C(-60,-55,-1,0),C(60,55,1,0),C(60,-55,1,0),C(-60,55,-1,0)],
  powerups:[{x:-35,z:-77},{x:35,z:77},{x:0,z:-40},{x:0,z:40},{x:-60,z:0},{x:60,z:0}],
  get turrets(){return linkTurrets(this.outposts).concat([[-12,101,0],[12,101,0],[-12,-101,1],[12,-101,1]].map(([x,z,t])=>({x,z,base:true,team:t})));},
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
    groundPlane(scene,2*this.XB,120,0,-72,'#a2a2aa','#84848c',8,'beton');groundPlane(scene,2*this.XB,120,0,72,'#a2a2aa','#84848c',8,'beton');
    // canal
    const wt=G.canvasTex(64,64,g=>{g.fillStyle='#1e9ad0';g.fillRect(0,0,64,64);G.blotch(g,64,64,5,['#1a90c8','#28aee0','#1c96cc','#30b8e8'],0.9);
      for(let i=0;i<40;i++){g.fillStyle=Math.random()<0.5?'#5ad0f4':'#1680b8';g.fillRect(Math.random()*64|0,Math.random()*64|0,6+Math.random()*10|0,1);}
      g.fillStyle='rgba(255,255,255,.8)';for(let i=0;i<10;i++)g.fillRect(Math.random()*64|0,Math.random()*64|0,3,1);});
    wt.repeat.set(12,2);this.water=wt;
    const water=new THREE.Mesh(new THREE.PlaneGeometry(2*this.XB,24),G.groundMat(new THREE.MeshBasicMaterial({map:wt})));water.rotation.x=-Math.PI/2;water.position.set(0,-0.5,0);scene.add(water);
    const edge=lam(0x55555e);
    const foam=new THREE.MeshBasicMaterial({color:0xf4fcff});
    for(const s of[-1,1]){const fm=new THREE.Mesh(new THREE.PlaneGeometry(2*this.XB,1.1),G.groundMat(foam));fm.rotation.x=-Math.PI/2;fm.position.set(0,-0.45,11.4*s);scene.add(fm);
      const e=new THREE.Mesh(box(2*this.XB,0.6,0.8),edge);e.position.set(0,-0.2,12.4*s);scene.add(e);
      for(let x=-106;x<=106;x+=8){if(this.lanes.some(l=>Math.abs(x-l)<9)||x>4&&x<50)continue;const b=new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.45,0.9,10),M.dark);b.position.set(x,0.45,13.4*s);scene.add(b);
        const c=new THREE.Mesh(new THREE.CylinderGeometry(0.42,0.42,0.18,10),M.yellow);c.position.set(x,0.95,13.4*s);scene.add(c);}
      const n=new THREE.Mesh(box(2*this.XB,0.1,0.25),M.yellow);n.position.set(0,0.12,12.2*s);scene.add(n);}
    const road=roadMaker(scene);
    // ponts surélevés (tablier à 2 m) et rampes d'accès ; quai surélevé ; plateau à ascenseur
    const T=[];
    this.lanes.forEach(x=>{road(x,-58,88,false);road(x,58,88,false);
      T.push({k:'plat',x0:x-7,x1:x+7,z0:-12,z1:12,h:2,base:1.2,road:true,once:true},{k:'ramp',x0:x-7,x1:x+7,z0:-18,z1:-12,ha:0,hb:2,axis:'z',road:true});
      for(const sx of[-7.3,7.3]){if(x===0&&sx>0)continue; // côté du quai de l'avant-poste central : ouvert
        const r=new THREE.Mesh(box(0.5,1.2,24),lam(0x6a6a7a));r.position.set(x+sx,2.6,0);scene.add(r);
        const l=new THREE.Mesh(box(0.55,0.15,24),basic(0xffb040));l.position.set(x+sx,3.25,0);scene.add(l);}
      for(const pz of[-7,0,7]){const p=new THREE.Mesh(box(12,2,1.4),lam(0x3a3a46));p.position.set(x,0.3,pz);scene.add(p);}});
    T.push(...this.relief);
    terrain(scene,city,T,road);
    this.zs.forEach(z=>road(0,z,2*this.XB,true));
    for(const o of this.outposts)buildCompound(scene,city,o,road);
    const KO=this.outposts.map(o=>o.rect);
    borderWalls(scene,this.XB,this.ZB);
    // eau : infranchissable à pied, franchissable en hovercar ; les balles passent au-dessus
    const gaps=[[-110,-67],[-53,-7],[47,53],[67,110]];
    for(const[x0,x1]of gaps)city.addCollider(x0,x1,-12,12,0.3,{water:true});
    // conteneurs et entrepôts (moitié nord, copiée en miroir)
    const cols=[0xb83a2e,0x2e5cb8,0xd08a22,0x2e8a4a,0x7a7a86,0x8a2e7a];
    const cmat=cols.map(c=>{const t=G.canvasTex(64,64,g=>{const hx='#'+c.toString(16).padStart(6,'0');g.fillStyle=hx;g.fillRect(0,0,64,64);
        G.blotch(g,64,64,5,['rgba(0,0,0,1)','rgba(255,255,255,1)','rgba(110,50,20,1)'],0.12);
        for(let i=0;i<64;i+=4){g.fillStyle='rgba(0,0,0,.3)';g.fillRect(i,0,1,64);g.fillStyle='rgba(255,255,255,.12)';g.fillRect(i+2,0,1,64);}
        g.fillStyle='rgba(0,0,0,.45)';g.fillRect(0,0,64,2);g.fillRect(0,62,64,2);g.fillStyle='rgba(255,255,255,.2)';g.fillRect(0,2,64,1);
        g.fillStyle='rgba(0,0,0,.35)';g.fillRect(31,4,2,56);for(const x of[22,40])g.fillRect(x,8,1,48); // portes et barres
        g.fillStyle='rgba(120,55,20,.35)';for(let i=0;i<6;i++)g.fillRect(Math.random()*64|0,50+Math.random()*12|0,2+Math.random()*5|0,1+Math.random()*3|0);
        g.fillStyle='rgba(255,255,255,.55)';g.fillRect(6,10,10,2);g.fillRect(6,14,6,1);});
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
    for(const b of half){if(keepOut(KO,b.x,b.z,b.w,b.d,1))continue;for(const s of[1,-1]){
      if(b.k==='w')city.add(b.x*s,b.z*s,b.w,b.d,+b.h.toFixed(1),brnd);
      else city.add(b.x*s,b.z*s,b.w,b.d,b.h,brnd,{mat:cmat[b.m],y:b.y||0});
    }}
    // caisses et barils sur les quais (décor), moitié nord + miroir
    {const prnd=G.rng(808),cr=[],br=[];
      for(let k=0;k<600&&cr.length+br.length<18;k++){const x=-86+prnd()*172,z=-100+prnd()*86,r=1.6;
        if(this.lanes.some(l=>Math.abs(x-l)<9.5)||this.zs.some(q=>Math.abs(z-q)<9.5)||Math.abs(z)<15||Math.abs(x)<22&&z<-96)continue;
        const p={x,z};if(city.collide(p,r)||Math.abs(p.x-x)>0.01||city.groundAt(x,z)>0.05||keepOut(KO,x,z,3,3,1))continue;
        (prnd()<0.6?cr:br).push([x,z,prnd()*3]);}
      const M4=(x,y,z,ry,sc)=>new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,ry,0)),new THREE.Vector3(sc,sc,sc));
      const crates=cr.concat(cr.map(c=>[-c[0],-c[1],c[2]])),barrels=br.concat(br.map(c=>[-c[0],-c[1],c[2]]));
      const im=(geo,mat,arr,y)=>{const m=new THREE.InstancedMesh(geo,mat,arr.length);arr.forEach((c,i)=>m.setMatrixAt(i,M4(c[0],y,c[1],c[2],1)));m.instanceMatrix.needsUpdate=true;m.frustumCulled=false;scene.add(m);};
      const wood=new THREE.MeshLambertMaterial({map:G.canvasTex(32,32,g=>{g.fillStyle='#c8904e';g.fillRect(0,0,32,32);g.fillStyle='#a06a34';for(let y=0;y<32;y+=8)g.fillRect(0,y,32,1);g.fillRect(0,0,3,32);g.fillRect(29,0,3,32);g.fillRect(0,0,32,3);g.fillRect(0,29,32,3);})});
      im(G.rbox(2,2,2,0.2),wood,crates,1);
      im(new THREE.CylinderGeometry(0.8,0.8,1.8,14),lam(0xd8402e),barrels.filter((b,i)=>i%2),0.9);im(new THREE.CylinderGeometry(0.8,0.8,1.8,14),lam(0x3a7ad8),barrels.filter((b,i)=>!(i%2)),0.9);
      for(const c of crates)city.addCollider(c[0]-1,c[0]+1,c[1]-1,c[1]+1,2);for(const c of barrels)city.addCollider(c[0]-0.8,c[0]+0.8,c[1]-0.8,c[1]+0.8,1.8);}
    G.crosswalks(scene,city,this.lanes,this.zs,100);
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
      city.add(hq.x,hq.z*s,hq.w,hq.d,hq.h,brnd,{mat:lam(TC.hq[t])}).mesh.geometry=G.rbox(hq.w,hq.h,hq.d,0.22);hqDecor(scene,hq.x,hq.z*s,hq.w,hq.d,hq.h,t);}
  },
  tick(dt){if(this.water)this.water.offset.x+=dt*0.02;},
  miniExtra(g,mm){g.fillStyle='#123a66';const a=mm(-90,-12),b=mm(90,12);g.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
    g.fillStyle='#55555e';for(const x of this.lanes){const c=mm(x-7,-12),d=mm(x+7,12);g.fillRect(Math.min(c.x,d.x),Math.min(c.y,d.y),Math.abs(d.x-c.x),Math.abs(d.y-c.y));}}
};

/* ---------- décor des Collines ---------- */
const rockMat=new THREE.MeshLambertMaterial({map:G.canvasTex(64,64,g=>{g.fillStyle='#b0946e';g.fillRect(0,0,64,64);
  G.blotch(g,64,64,5,['#a88a64','#bca078','#b09270','#c4a880'],0.9);
  for(let i=0;i<70;i++){g.fillStyle=['#9a7e5c','#c0a47c','#8e7454','#caae86'][i%4];g.fillRect(Math.random()*64|0,Math.random()*64|0,3+Math.random()*9|0,2+Math.random()*4|0);}
  g.fillStyle='rgba(0,0,0,.3)';for(let y=6;y<64;y+=11){g.fillRect(0,y,64,1);g.fillStyle='rgba(255,240,210,.12)';g.fillRect(0,y+1,64,1);g.fillStyle='rgba(0,0,0,.3)';}
  g.fillStyle='rgba(70,90,50,.45)';for(let i=0;i<8;i++)g.fillRect(Math.random()*64|0,Math.random()*8|0,3+Math.random()*6|0,2);})});
const grassTop=new THREE.MeshLambertMaterial({map:G.canvasTex(64,64,g=>{g.fillStyle='#66a842';g.fillRect(0,0,64,64);
  G.blotch(g,64,64,5,['#62a440','#70b44a','#5a9a3c','#78ba50'],0.9);
  for(let i=0;i<260;i++){g.fillStyle=['#84c858','#58963a','#90d064','#6aa848'][i%4];g.fillRect(Math.random()*64|0,Math.random()*64|0,1,2+(Math.random()*2|0));}
  g.fillStyle='#e0d890';for(let i=0;i<8;i++)g.fillRect(Math.random()*64|0,Math.random()*64|0,1,1);})});
const flat=geo=>{const q=geo.toNonIndexed();q.computeVertexNormals();return q;};
function instanced(scene,geo,mat,list){if(!list.length)return;const m=new THREE.InstancedMesh(geo,mat,list.length),q=new THREE.Quaternion(),e=new THREE.Euler();
  list.forEach((o,i)=>{q.setFromEuler(e.set(0,o.ry||0,0));m.setMatrixAt(i,new THREE.Matrix4().compose(new THREE.Vector3(o.x,o.y||0,o.z),q,new THREE.Vector3(o.s,o.sy||o.s,o.s)));});
  m.instanceMatrix.needsUpdate=true;m.frustumCulled=false;scene.add(m);}
function hillsDecor(scene,city,map){
  const rnd=G.rng(9090),R2=(a,b)=>a+rnd()*(b-a);
  const zones=map.relief.map(t=>[t.x0-4,t.x1+4,t.z0-4,t.z1+4]);
  for(const o of map.outposts){const r=o.rect;zones.push([r[0]-4,r[1]+4,r[2]-4,r[3]+4],[-r[1]-4,-r[0]+4,-r[3]-4,-r[2]+4]);}
  const onRoad=(x,z,r)=>map.lanes.some(l=>Math.abs(x-l)<7+r+1.5)||map.zs.some(q=>Math.abs(z-q)<7+r+1.5);
  const used=[];
  const free=(x,z,r)=>{if(Math.abs(x)>map.XB-4||z<-map.ZB+6||z>-4||onRoad(x,z,r)||Math.abs(x)<26&&z<-84)return false;
    if(zones.some(b=>x+r>b[0]&&x-r<b[1]&&z+r>b[2]&&z-r<b[3])||used.some(u=>Math.hypot(u[0]-x,u[1]-z)<u[2]+r))return false;
    const p={x,z};return !city.collide(p,r+1)&&Math.abs(p.x-x)<0.01&&Math.abs(p.z-z)<0.01;};
  // sapins (avec tronc solide), moitié nord copiée en miroir
  const trees=[];
  for(let k=0;k<900&&trees.length<40;k++){const x=R2(-106,106),z=R2(-110,-6);if(!free(x,z,1.6))continue;
    const s=R2(0.8,1.35);trees.push({x,z,s,ry:R2(0,6.3)});used.push([x,z,2.2]);}
  const all=trees.concat(trees.map(t=>({x:-t.x,z:-t.z,s:t.s,ry:t.ry})));
  for(const t of all)city.addCollider(t.x-0.5*t.s,t.x+0.5*t.s,t.z-0.5*t.s,t.z+0.5*t.s,7*t.s);
  instanced(scene,new THREE.CylinderGeometry(0.28,0.4,2.2,6).translate(0,1.1,0),lam(0x5a3e28),all);
  instanced(scene,flat(new THREE.ConeGeometry(2.1,3.6,7).translate(0,3.6,0)),lam(0x2e8a44),all);
  instanced(scene,flat(new THREE.ConeGeometry(1.6,3,7).translate(0,5.4,0)),lam(0x3aa050),all);
  instanced(scene,flat(new THREE.ConeGeometry(1,2.2,7).translate(0,7,0)),lam(0x56b85a),all);
  // buissons et touffes (décor sans collision)
  const bush=[];for(let k=0;k<1200&&bush.length<100;k++){const x=R2(-108,108),z=R2(-116,-4);if(!free(x,z,0.6))continue;bush.push({x,z,s:R2(0.6,1.3),sy:R2(0.5,0.9),ry:R2(0,6)});}
  const bAll=bush.concat(bush.map(b=>Object.assign({},b,{x:-b.x,z:-b.z})));
  instanced(scene,flat(new THREE.DodecahedronGeometry(1,0).translate(0,0.5,0)),lam(0x4ea83a),bAll.filter((b,i)=>i%3));
  instanced(scene,flat(new THREE.DodecahedronGeometry(1,0).translate(0,0.5,0)),lam(0x8ac84a),bAll.filter((b,i)=>!(i%3)));
  // éboulis au pied des falaises
  const scree=[];for(const t of map.relief)if(t.k==='plat'&&!t.once)for(let i=0;i<10;i++){const side=i%4,x=side<2?R2(t.x0,t.x1):(side===2?t.x0-1.2:t.x1+1.2),z=side<2?(side===0?t.z0-1.2:t.z1+1.2):R2(t.z0,t.z1);
    if(onRoad(x,z,0.5)||city.liftAt(x,z))continue;scree.push({x,z,s:R2(0.4,1),ry:R2(0,6)});}
  const sAll=scree.concat(scree.map(b=>Object.assign({},b,{x:-b.x,z:-b.z})));
  instanced(scene,flat(new THREE.DodecahedronGeometry(1,0)),lam(0x7a6a58),sAll);
  // plaques de terre et d'herbe sous les routes
  const pm=[0xb89a6a,0x7ab04e,0xc4a878].map(c=>{const m=new THREE.MeshLambertMaterial({color:c});m.depthTest=false;m.depthWrite=false;m.userData.order=0.5;return m;});
  for(let i=0;i<22;i++){const x=R2(-80,80),z=R2(-120,-6),w=R2(8,22),d=R2(6,18);
    for(const s of[1,-1]){const m=new THREE.Mesh(new THREE.CircleGeometry(1,9),pm[i%3]);m.rotation.x=-Math.PI/2;m.rotation.z=R2(0,6);m.scale.set(w/2,d/2,1);m.position.set(x*s,0.01,z*s);scene.add(m);}}
  // cabanes
  const wood=lam(0x7a5434),roof=lam(0x5a2a22);
  for(let k=0,n=0;k<400&&n<3;k++){const x=R2(-84,84),z=R2(-110,-10);if(!free(x,z,4))continue;n++;used.push([x,z,6]);const ry=R2(0,3);
    for(const s of[1,-1]){const g=new THREE.Group();g.position.set(x*s,0,z*s);g.rotation.y=ry;scene.add(g);
      const b=new THREE.Mesh(box(6,3,4.5),wood);b.position.y=1.5;g.add(b);
      const r=new THREE.Mesh(new THREE.CylinderGeometry(0.01,3.9,2,4,1),roof);r.rotation.y=Math.PI/4;r.scale.set(1.15,1,0.85);r.position.y=4;g.add(r);
      const d=new THREE.Mesh(box(1.2,2,0.1),M.dark);d.position.set(0,1,2.27);g.add(d);
      const w=new THREE.Mesh(box(1,0.8,0.1),basic(0xffd890));w.position.set(1.8,1.8,2.27);g.add(w);
      city.addCollider(x*s-3.3,x*s+3.3,z*s-3.3,z*s+3.3,5);}}
  // éoliennes (rotors animés) et mâts radio sur la crête
  map.rotors=[];const white=lam(0xe4e6ee);
  for(const[x,z]of[[-107,-24],[107,24],[-107,-88],[107,88],[-107,-32],[107,32]]){const g=new THREE.Group();g.position.set(x,0,z);scene.add(g);city.addCollider(x-0.8,x+0.8,z-0.8,z+0.8,22);
    const tw=new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.7,22,8),white);tw.position.y=11;g.add(tw);
    const nac=new THREE.Mesh(box(1.2,1.2,2.6),white);nac.position.set(0,22,0);g.add(nac);
    const rot=new THREE.Group();rot.position.set(0,22,x>0?-1.5:1.5);g.add(rot);
    for(let i=0;i<3;i++){const bl=new THREE.Mesh(box(0.5,9,0.15),white);bl.position.y=4.5;const a=new THREE.Group();a.rotation.z=i*TAU3;a.add(bl);rot.add(a);}
    const tip=new THREE.Mesh(new THREE.SphereGeometry(0.25,6,4),M.red);tip.position.y=23;g.add(tip);
    rot.rotation.z=rnd()*6;map.rotors.push(rot);}
  for(const s of[1,-1]){const m=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.25,9,5),M.gray);m.position.set(84*s,8+4.5,-82*s);scene.add(m);
    const l=new THREE.Mesh(box(0.5,0.5,0.5),M.red);l.position.set(84*s,17.2,-82*s);scene.add(l);city.addCollider(84*s-0.4,84*s+0.4,-82*s-0.4,-82*s+0.4,17);}
  // montagnes à l'horizon (à la place des immeubles lointains)
  const mtn=[lam(0x7a9ac0),lam(0x8aa8c8),lam(0x6a88b0)],snow=lam(0xd8dce8);
  for(let i=0;i<46;i++){const side=i%4,t=rnd()*2-1,dd=R2(24,70),r=R2(14,30),h=R2(18,46);
    const x=side<2?t*(map.XB+50):(side===2?-(map.XB+dd):map.XB+dd),z=side<2?(side===0?-(map.ZB+dd):map.ZB+dd):t*(map.ZB+50);
    const m=new THREE.Mesh(flat(new THREE.ConeGeometry(r,h,6+(i%3))),mtn[i%3]);m.position.set(x,h/2-2,z);m.rotation.y=rnd()*6;scene.add(m);
    if(h>34){const c=new THREE.Mesh(flat(new THREE.ConeGeometry(r*0.3,h*0.3,6+(i%3))),snow);c.position.set(x,h-2-h*0.15+0.3,z);c.rotation.y=m.rotation.y;scene.add(c);}}
}
const TAU3=Math.PI*2/3;

/* ===================== Carte 3 : Collines (règles du descriptif, relief marqué) ===================== */
const collines={
  id:'collines',name:'COLLINES',desc:'Colline centrale, mesas et crête à ascenseur. 5 avant-postes, QG à détruire.',rules:'gdd',
  XB:110,ZB:132,sky:0x9ad2f2,lanes:[-60,0,60],zs:[-95,-55,-30,30,55,95],front:95,hqZ:116,spawnZ:111,unitZ:97,airZ:113,gunHomeZ:92,fortZ:84,
  base:{x0:-17,x1:17,zn:104,zf:126},
  hq:{x:0,z:120,w:14,d:5,h:9,hp:1200},
  // avant-poste central sur la colline (5 m), les autres sur des mesas à 3 m (rampe dans l'allée), hors des voies
  outposts:[C(0,0,1,5,false),C(-60,-55,-1,3,true),C(60,55,1,3,true),C(60,-55,1,3,true),C(-60,55,-1,3,true)],
  powerups:[{x:32,z:-77},{x:-32,z:77},{x:-30,z:-55},{x:30,z:55},{x:0,z:-42},{x:0,z:42}],
  get turrets(){return linkTurrets(this.outposts).concat([[-12,101,0],[12,101,0],[-12,-101,1],[12,-101,1]].map(([x,z,t])=>({x,z,base:true,team:t})));},
  costs:{tank:10,dread:45,gun:18},units:['tank','dread','gun'],
  capR:10,
  /* moitié nord (+ miroir) : colline centrale à 5 m (rampes sur la voie centrale), crête à 8 m desservie par un ascenseur avec un bonus */
  relief:[{k:'plat',x0:-20,x1:7,z0:-14,z1:14,h:5,once:true},{k:'ramp',x0:-7,x1:7,z0:-29,z1:-14,ha:0,hb:5,axis:'z',road:true},
    {k:'plat',x0:20,x1:44,z0:-84,z1:-68,h:8},{k:'lift',x0:29,x1:35,z0:-68,z1:-62,h:8}],
  nav:{nodes:[[32,-55],[32,-65],[32,-77]],links:[[32,-55,0,-55],[32,-55,60,-55],[32,-55,32,-65],[32,-65,32,-77]]},
  build(scene,city){
    const rnd=G.rng(5150),brnd=G.rng(77);
    groundPlane(scene,2*this.XB,264,0,0,'#62a03e','#4e8a34',8,'herbe');
    const road=roadMaker(scene);
    this.lanes.forEach(x=>road(x,0,236,false));this.zs.forEach(z=>road(0,z,2*this.XB,true));G.crosswalks(scene,city,this.lanes,this.zs,100);
    borderWalls(scene,this.XB,this.ZB);
    terrain(scene,city,this.relief,road,{cliff:rockMat,top:grassTop});
    for(const o of this.outposts)buildCompound(scene,city,o,road);
    // rochers (moitié nord, copiés en miroir), hors routes, relief et base
    const rock=[0xa8906c,0x9a8a7a,0xb8a080].map(c=>lam(c)),busy=[];
    for(const t of this.relief)busy.push([t.x0-3,t.x1+3,t.z0-3,t.z1+3]);
    for(const o of this.outposts){const r=o.rect;busy.push([r[0]-3,r[1]+3,r[2]-3,r[3]+3],[-r[1]-3,-r[0]+3,-r[3]-3,-r[2]+3]);}
    const onRoad=(x,z,r)=>this.lanes.some(l=>Math.abs(x-l)<7+r+2)||this.zs.some(q=>Math.abs(z-q)<7+r+2);
    let n=0;for(let k=0;k<400&&n<26;k++){
      const w=3+rnd()*7,d=3+rnd()*7,x=-106+w/2+rnd()*(212-w),z=-100+rnd()*92,r=Math.max(w,d)/2;
      if(onRoad(x,z,r)||busy.some(b=>x+r>b[0]&&x-r<b[1]&&z+r>b[2]&&z-r<b[3])||Math.abs(x)<24&&z<-80)continue;
      busy.push([x-r-2,x+r+2,z-r-2,z+r+2]);n++;const h=+(2+rnd()*5).toFixed(1),m=rock[(rnd()*3)|0];
      for(const s of[1,-1])city.add(+(x*s).toFixed(1),+(z*s).toFixed(1),+w.toFixed(1),+d.toFixed(1),h,brnd,{mat:m});}
    for(const[x,z]of[[-56,-117],[56,-117]])for(const s of[1,-1])city.add(x*s,z*s,56,16,10,brnd,{mat:lam(0x4a4440)});
    baseWalls(scene,city,this,brnd);
    {const sp={lamps:[],cars:[],palms:[],noCarZ:80};this.lanes.forEach(x=>G.roadSpots(sp,x,-88,88,true,7,9,this.zs));this.zs.forEach(z=>G.roadSpots(sp,z,-84,84,false,7,9,this.lanes));G.decorate(scene,city,sp);}
    hillsDecor(scene,city,this);
    const hq=this.hq;
    for(const t of[0,1]){const s=t?-1:1;
      city.add(hq.x,hq.z*s,hq.w,hq.d,hq.h,brnd,{mat:lam(TC.hq[t])}).mesh.geometry=G.rbox(hq.w,hq.h,hq.d,0.22);hqDecor(scene,hq.x,hq.z*s,hq.w,hq.d,hq.h,t);}
  },
  tick(dt){if(this.rotors)for(const r of this.rotors)r.rotation.z+=dt*1.1;}
};

/* ===================== Cartes à 3 et 4 joueurs : un territoire par joueur, chacun pour soi =====================
   La carte est choisie selon le nombre de joueurs du salon (G.mapFor). Mêmes règles que Secteur 7.
   sides : base de chaque équipe ; zones : territoires (rectangles teintés au sol et sur la mini-carte) ;
   blocks : pâtés de maisons, copiés selon mir ([signe x, signe z]). */
function frontMap(o){
  const M0={rules:'gdd',costs:secteur.costs,units:secteur.units,capR:9,
    get turrets(){return linkTurrets(this.outposts).concat(this.sides.flatMap((q,t)=>[-12,12].map(dx=>({x:q.x+dx,z:(this.base.zn-2)*q.s,base:true,team:t}))));},
    build(scene,city){
      const rnd=G.rng(this.seed),brnd=G.rng(this.seed+1),F=this.front,XB=this.XB,ZB=this.ZB;
      groundPlane(scene,2*XB,2*ZB,0,0,this.ground[0],this.ground[1],8,this.ground[2]);
      // territoires : sol teinté sous les routes, double ligne lumineuse sur les frontières
      for(const q of this.zones){const m=new THREE.MeshBasicMaterial({color:TEAM[q.t].hex,transparent:true,opacity:0.2,depthTest:false,depthWrite:false});m.userData.order=0.5;
        const f=new THREE.Mesh(new THREE.PlaneGeometry(q.x1-q.x0,q.z1-q.z0),m);f.rotation.x=-Math.PI/2;f.position.set((q.x0+q.x1)/2,0.01,(q.z0+q.z1)/2);scene.add(f);
        const e=1.1,strip=(x,z,w,d)=>{const l=new THREE.Mesh(new THREE.PlaneGeometry(w,d),G.decal(TEAM[q.t].neon.clone(),3));l.rotation.x=-Math.PI/2;l.position.set(x,0.05,z);scene.add(l);},cx=(q.x0+q.x1)/2,cz=(q.z0+q.z1)/2,w=q.x1-q.x0,d=q.z1-q.z0;
        if(q.x0>-XB)strip(q.x0+e,cz,0.7,d);if(q.x1<XB)strip(q.x1-e,cz,0.7,d);if(q.z0>-ZB)strip(cx,q.z0+e,w,0.7);if(q.z1<ZB)strip(cx,q.z1-e,w,0.7);}
      const road=roadMaker(scene);
      this.lanes.forEach(x=>road(x,0,2*F+14,false));this.zs.forEach(z=>road(0,z,2*XB,true));G.crosswalks(scene,city,this.lanes,this.zs,F+7);
      borderWalls(scene,XB,ZB);
      for(const c of this.outposts)buildCompound(scene,city,c,road);
      terrain(scene,city,this.relief,road);
      const KO=this.outposts.map(c=>c.rect).concat(this.relief.map(t=>[t.x0-1,t.x1+1,t.z0-1,t.z1+1]),this.relief.filter(t=>!t.once).map(t=>[-t.x1-1,-t.x0+1,-t.z1-1,-t.z0+1]));
      for(const[x0,x1,z0,z1]of this.blocks){
        const w=x1-x0,d=z1-z0,nx=Math.max(1,Math.round(w/22)),nz=Math.max(1,Math.round(d/20)),cw=(w-(nx-1)*4)/nx,cd=(d-(nz-1)*4)/nz;
        for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){if(rnd()>0.85)continue;
          const bw=+(cw*(0.7+rnd()*0.3)).toFixed(1),bd=+(cd*(0.7+rnd()*0.3)).toFixed(1),h=+(8+rnd()*15).toFixed(1),x=x0+i*(cw+4)+cw/2,z=z0+j*(cd+4)+cd/2;
          for(const[sx,sz]of this.mir)if(!KO.some(k=>hitRect(k,x*sx,z*sz,bw,bd,1)))city.add(x*sx,z*sz,bw,bd,h,brnd);}}
      baseWalls(scene,city,this,brnd);
      {const sp={lamps:[],cars:[],palms:[],noCarZ:F-13};this.lanes.forEach(x=>G.roadSpots(sp,x,-(F-9),F-9,true,7,9,this.zs));this.zs.forEach(z=>G.roadSpots(sp,z,-(XB-20),XB-20,false,7,9,this.lanes));G.decorate(scene,city,sp);G.skyline(scene,XB,ZB,this.seed);}
      const hq=this.hq;
      this.sides.forEach((q,t)=>{city.add(q.x,hq.z*q.s,hq.w,hq.d,hq.h,brnd,{mat:lam(TC.hq[t])}).mesh.geometry=G.rbox(hq.w,hq.h,hq.d,0.22);hqDecor(scene,q.x,hq.z*q.s,hq.w,hq.d,hq.h,t);});
    }};
  return Object.assign(M0,o);
}
const HQ3={x:0,w:12,d:5,h:7,hp:1200};
/* 3 joueurs : BLEU au sud-ouest, ROUGE au nord, VERT au sud-est */
const trois=frontMap({
  id:'trois',name:'TROIS FRONTS',desc:'3 joueurs, 3 territoires.',seed:3003,sky:0x9ac4ea,ground:['#a8a6a8','#86848a','beton'],
  XB:126,ZB:112,lanes:[-95,0,95],zs:[-75,-25,25,75],front:75,hqZ:98,spawnZ:90,gunHomeZ:72,fortZ:62,
  base:{x0:-17,x1:17,zn:83,zf:105},hq:Object.assign({z:100},HQ3),
  sides:[{s:1,x:-95},{s:-1,x:0},{s:1,x:95}],
  zones:[{t:0,x0:-126,x1:0,z0:-25,z1:112},{t:1,x0:-126,x1:126,z0:-112,z1:-25},{t:2,x0:0,x1:126,z0:-25,z1:112}],
  outposts:[C(-95,50,1,0),C(0,-50,1,0),C(95,50,-1,0)],
  powerups:[{x:-48,z:0},{x:48,z:0},{x:0,z:0},{x:0,z:50},{x:-95,z:-50},{x:95,z:-50}],
  relief:[{k:'plat',x0:34,x1:62,z0:-13,z1:13,h:3,once:true},{k:'ramp',x0:62,x1:72,z0:-6,z1:6,ha:3,hb:0,axis:'x',once:true},
    {k:'plat',x0:-62,x1:-34,z0:-13,z1:13,h:3,once:true},{k:'ramp',x0:-72,x1:-62,z0:-6,z1:6,ha:0,hb:3,axis:'x',once:true}],
  mir:[[1,1],[-1,1]],
  blocks:[[8,87,-67,-33],[103,126,-67,-33],[8,87,-17,17],[103,126,-17,17],[8,87,33,67],[103,126,33,67],[21,126,-111,-84],[8,74,84,111],[115,126,84,111]]
});
/* 4 joueurs : BLEU au sud-ouest, ROUGE au nord-est, VERT au sud-est, JAUNE au nord-ouest */
const quatre=frontMap({
  id:'quatre',name:'QUATRE QUARTIERS',desc:'4 joueurs, 4 territoires.',seed:4004,sky:0x86b8e8,ground:['#aca69c','#8a847c','pave'],
  XB:104,ZB:130,lanes:[-75,0,75],zs:[-93,-45,0,45,93],front:93,hqZ:116,spawnZ:108,gunHomeZ:90,fortZ:80,
  base:{x0:-17,x1:17,zn:101,zf:123},hq:Object.assign({z:118},HQ3),
  sides:[{s:1,x:-75},{s:-1,x:75},{s:1,x:75},{s:-1,x:-75}],
  zones:[{t:0,x0:-104,x1:0,z0:0,z1:130},{t:1,x0:0,x1:104,z0:-130,z1:0},{t:2,x0:0,x1:104,z0:0,z1:130},{t:3,x0:-104,x1:0,z0:-130,z1:0}],
  outposts:[C(-75,22.5,1,0),C(75,-22.5,-1,0),C(75,22.5,-1,0),C(-75,-22.5,1,0)],
  powerups:[{x:0,z:0},{x:32,z:69},{x:-32,z:69},{x:32,z:-69},{x:-32,z:-69},{x:0,z:22},{x:0,z:-22}],
  relief:[{k:'plat',x0:18,x1:46,z0:57,z1:81,h:3},{k:'ramp',x0:46,x1:56,z0:63,z1:75,ha:3,hb:0,axis:'x'},
    {k:'plat',x0:-46,x1:-18,z0:57,z1:81,h:3},{k:'ramp',x0:-56,x1:-46,z0:63,z1:75,ha:0,hb:3,axis:'x'}],
  mir:[[1,1],[-1,1],[1,-1],[-1,-1]],
  blocks:[[8,67,8,37],[83,104,8,37],[8,16,53,85],[57,67,53,61.5],[57,67,76.5,85],[83,104,53,85],[8,55,102,129],[95,104,102,129]]
});
/* carte et règles selon le nombre de joueurs : à 2 la carte choisie, à 3 et 4 la carte divisée en autant de territoires */
G.mapFor=(n,id)=>n>=4?'quatre':n===3?'trois':(G.Maps.list.some(m=>m.id===id)?id:'secteur');

G.Maps={secteur,port,collines,trois,quatre,list:[secteur,port,collines]};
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
G.GAMES=[{id:'assault',name:'ASSAUT',desc:'Détruis le QG adverse.'},{id:'koth',name:'ROI DE LA COLLINE',desc:'Tiens la zone mobile : 100 points.'},{id:'race',name:'COURSE',desc:'4 tours en hovercar, mines permises.'},{id:'surv',name:'SURVIE',desc:'En équipe contre des vagues du gang.'}];
G.gamePicker=function(boxId,key,onChange){
  const box=$(boxId);const cur=()=>G.GAMES.some(g=>g.id===G.store.get(key,'assault'))?G.store.get(key,'assault'):'assault';
  box.innerHTML=G.GAMES.map(g=>`<button class="mapb gameb" data-g="${g.id}"><b>${g.name}</b>${g.desc}</button>`).join('');
  const sync=()=>box.querySelectorAll('.gameb').forEach(b=>b.classList.toggle('sel',b.dataset.g===cur()));
  box.querySelectorAll('.gameb').forEach(b=>b.addEventListener('click',()=>{G.store.set(key,b.dataset.g);sync();if(onChange)onChange(b.dataset.g);}));
  sync();return cur;
};
G.mapPicker=function(boxId,key,onChange){
  const box=$(boxId);const cur=()=>G.Maps[G.store.get(key,'secteur')]?G.store.get(key,'secteur'):'secteur';
  box.innerHTML=G.Maps.list.map(m=>`<button class="mapb" data-m="${m.id}"><b>${m.name}</b>${m.desc}</button>`).join('');
  const sync=()=>box.querySelectorAll('.mapb').forEach(b=>b.classList.toggle('sel',b.dataset.m===cur()));
  box.querySelectorAll('.mapb').forEach(b=>b.addEventListener('click',()=>{G.store.set(key,b.dataset.m);sync();if(onChange)onChange(b.dataset.m);}));
  sync();return cur;
};

})();
