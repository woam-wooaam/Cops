'use strict';
/* Progression du pilote : expérience et grades, déblocages (visuels uniquement), défis du jour.
   Tout est gardé sur l'appareil (cops_prog). Aucun déblocage ne change l'équilibre du jeu.
   Les compteurs d'une partie (stats) viennent de l'hôte ou du mode solo : voir stat() dans assault.js. */
(function(){
const {$,R}=G;
/* ---------- grades : un déblocage par niveau, de 2 à 20 ---------- */
const GRADES=['RECRUE','AGENT','PATROUILLEUR','BRIGADIER','SERGENT','ADJUDANT','MAJOR','LIEUTENANT','CAPITAINE','COMMANDANT'];
const need=l=>100+60*(l-1); // expérience pour passer du niveau l au suivant
function levelOf(xp){let l=1;while(xp>=need(l)){xp-=need(l);l++;}return {l,in:xp,need:need(l)};}
const gradeName=l=>l>20?`COMMANDANT ★${l-20}`:GRADES[(l-1)>>1]+(l%2?' I':' II');
/* p : peinture (parties blanches et grises ; la couleur d'équipe reste toujours visible), t : traînée du bolide, k : effet d'élimination */
const PAINT=[{n:'STANDARD',l:1},{n:'NUIT',l:3,c:0x343a5c},{n:'SABLE',l:5,c:0xe0b878},{n:'ROSE',l:8,c:0xff8ac4},{n:'CUIVRE',l:10,c:0xd87840},{n:'VIOLET',l:12,c:0xa070ff},{n:'CHROME',l:14,c:0xc8dcf0,k:1},{n:'NÉON',l:18,c:0x70ffd0},{n:'OR',l:20,c:0xffc83a,k:1}];
const TRAIL=[{n:'STANDARD',l:1},{n:'FLAMMES',l:2,c:[0xff6a1a,0xffb030,0xff3a1a]},{n:'GLACE',l:6,c:[0xd8f4ff,0x8adcff,0xffffff]},{n:'FANTÔME',l:9,c:[0xa070ff,0x6a40d0]},{n:'ARC-EN-CIEL',l:13,c:[0xff4a4a,0xffa030,0xffe84a,0x5ae05a,0x4aa8ff,0xb060ff]},{n:'PLASMA',l:16,c:[0xff5ad0,0x5af0ff]},{n:'OR',l:19,c:[0xffd84a,0xfff4b0]}];
const KILL=[{n:'STANDARD',l:1},{n:'CONFETTIS',l:4},{n:'ONDE',l:7},{n:'ÉCLAIRS',l:11},{n:'FEU D\'ARTIFICE',l:15},{n:'NOVA',l:17}];
const SETS={p:{n:'PEINTURE',L:PAINT},t:{n:'TRAÎNÉE',L:TRAIL},k:{n:'ÉLIMINATION',L:KILL}};
const unlocksAt=l=>Object.entries(SETS).flatMap(([s,S])=>S.L.map((o,i)=>({s,i,n:`${S.n} ${o.n}`,l:o.l}))).filter(u=>u.l===l&&l>1);

/* ---------- défis du jour : un facile, un moyen, un difficile, les mêmes pour tout le monde ---------- */
const POOL=[[
  ['play',3,'Joue 3 parties'],['cap',5,'Capture 5 avant-postes'],['u',10,'Détruis 10 unités'],['buy',8,'Déploie 8 unités'],['drop',2,'Récupère 2 largages'],['tur',6,'Détruis 6 tourelles'],['upg',4,'Achète 4 améliorations']],[
  ['pk',8,'Détruis 8 pilotes adverses'],['tur',15,'Détruis 15 tourelles'],['hqh',4,'Fais percuter le QG ennemi par 4 chars'],['ram',3,'Écrase 3 cibles en bolide'],['sup',3,'Déclenche 3 super attaques'],['wave',8,'Repousse 8 vagues en Survie'],['win',2,'Gagne 2 parties']],[
  ['flame',15,'15 éliminations avec le lance-flammes'],['zap',15,'15 éliminations avec le fusil éclair'],['mg',20,'20 éliminations avec la mitrailleuse'],['multi',4,'Réussis 4 éliminations multiples'],['race',1,'Gagne une course'],['koth',1,'Gagne un Roi de la colline'],['mis',1,'Réussis une mission'],['winh',1,'Gagne en difficile ou contre un joueur']]];
const CXP=[50,80,120],ALLXP=80;
const dayKey=d=>{d=d||new Date();return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();};
const dayNum=k=>Math.round(Date.UTC(k/10000|0,(k/100|0)%100-1,k%100)/864e5);
function challengesOf(k){const rnd=G.rng(k*7+13);for(let i=0;i<5;i++)rnd();const out=[];POOL.forEach((L,i)=>{let c;do c=L[(rnd()*L.length)|0];while(out.some(o=>o.k===c[0]));out.push({k:c[0],n:c[1],txt:c[2],xp:CXP[i]});});return out;}

/* ---------- sauvegarde ---------- */
let S=null,today=0,CH=[],toasted=new Set();
const int=(v,a,b)=>{v=Math.floor(+v);return isFinite(v)?Math.max(a,Math.min(b,v)):a;};
function load(){
  let o={};try{o=JSON.parse(G.store.get('cops_prog','{}'))||{};}catch(e){}
  S={xp:int(o.xp,0,1e9),day:int(o.day,0,1e9),ch:[0,1,2].map(i=>int(o.ch&&o.ch[i],0,1e6)),done:[0,1,2].map(i=>!!(o.done&&o.done[i])),streak:int(o.streak,0,9999),last:int(o.last,0,1e9),games:int(o.games,0,1e9),wins:int(o.wins,0,1e9),eq:{p:0,t:0,k:0}};
  const l=levelOf(S.xp).l;for(const s in SETS){const i=int(o.eq&&o.eq[s],0,SETS[s].L.length-1);S.eq[s]=SETS[s].L[i].l<=l?i:0;}
}
const save=()=>G.store.set('cops_prog',JSON.stringify(S));
function refresh(){ // nouveau jour : nouveaux défis
  if(!S)load();const k=dayKey();if(k!==today){today=k;CH=challengesOf(k);toasted=new Set();}
  if(S.day!==k){S.day=k;S.ch=[0,0,0];S.done=[false,false,false];save();}
}
/* série de jours : un jour manqué fait perdre un cran, jamais toute la série */
const streakNow=()=>{refresh();if(!S.last)return 0;return Math.max(0,S.streak-Math.max(0,dayNum(today)-dayNum(S.last)-1));};
const streakPct=()=>Math.min(50,Math.max(0,streakNow()-1)*10);

/* ---------- gains ---------- */
const PTS={pk:10,u:3,tur:3,cap:8,hqh:10,multi:8,ram:5,drop:5,upg:3,gen:12,foe:3};
/* c = {mode:'assault'|'koth'|'race'|'surv'|'mission', role, diff, time, win, rank, n} ; st = compteurs de la partie */
function gains(c,st){
  const L=[],D=c.role==='solo'?({facile:0.7,normal:1,difficile:1.4}[c.diff]||1):c.role==='host'||c.role==='client'?1.2:1;
  if(c.time>=45)L.push(['Partie',Math.min(60,Math.round(10+c.time/60*7))]);
  if(c.win&&c.time>=45)L.push(['Victoire',Math.round((c.n>2?120:80)*D)]);else if(c.n>2&&c.rank===2)L.push(['2e place',40]);
  let f=0;for(const k in PTS)f+=(st[k]||0)*PTS[k];f=Math.min(150,Math.round(f*D));if(f)L.push(['Combat',f]);
  if(st.wave)L.push(['Vagues',Math.min(240,st.wave*12)]);
  return L;
}
const chCount=(st,k)=>st[k]||0;
/* compteurs calculés en fin de partie */
function endStats(c,st){const o=Object.assign({},st),ok=c.time>=45;if(ok)o.play=1;
  if(c.win&&ok){o.win=1;if(c.mode==='race')o.race=1;if(c.mode==='koth')o.koth=1;if(c.mode==='mission')o.mis=1;if(c.role==='host'||c.role==='client'||(c.role==='solo'&&c.diff==='difficile'))o.winh=1;}return o;}
let last=null; // dernier bilan, affiché sur l'écran de fin
function applyChallenges(st){
  let xp=0;const done=[];
  CH.forEach((c,i)=>{if(S.done[i])return;S.ch[i]=Math.min(c.n,S.ch[i]+chCount(st,c.k));
    if(S.ch[i]>=c.n){S.done[i]=true;xp+=c.xp;done.push(i);}});
  if(done.length){
    if(S.last!==today){const now=streakNow();S.streak=now+1;S.last=today;}
    if(S.done.every(Boolean))xp+=ALLXP;}
  return {xp,done};
}
function finish(c,st){
  refresh();const before=levelOf(S.xp),pct=streakPct(),s2=endStats(c,st||{}),L=gains(c,s2),base=L.reduce((a,x)=>a+x[1],0);
  if(pct&&base)L.push([`Série +${pct} %`,Math.round(base*pct/100)]);
  const ch=applyChallenges(s2);if(ch.xp)L.push([ch.done.length>1?'Défis':'Défi',ch.xp]);
  const tot=L.reduce((a,x)=>a+x[1],0);S.xp+=tot;if(c.time>=45){S.games++;if(c.win)S.wins++;}
  const after=levelOf(S.xp),un=[];for(let l=before.l+1;l<=after.l;l++)un.push(...unlocksAt(l));
  save();last={L,tot,before,after,un,done:ch.done};toasted=new Set();label();return last;
}
/* partie quittée en cours : seuls les défis avancent */
function keep(st){refresh();const ch=applyChallenges(st||{});S.xp+=ch.xp;save();toasted=new Set();label();}
/* pendant la partie : annonce un défi dès qu'il est rempli */
function live(st){
  refresh();CH.forEach((c,i)=>{if(S.done[i]||toasted.has(i)||S.ch[i]+chCount(st,c.k)<c.n)return;toasted.add(i);
    const t=$('chToast');t.innerHTML=`<b>DÉFI RÉUSSI</b> ${c.txt} <i>+${c.xp} XP</i>`;t.className='on';clearTimeout(t._t);t._t=setTimeout(()=>{t.className='';},4000);G.sfx.capture();});
}

/* ---------- affichage ---------- */
const bar=(a,b)=>`<div class="xpBar"><i style="width:${Math.min(100,a/b*100).toFixed(1)}%"></i></div>`;
const chHtml=()=>CH.map((c,i)=>`<div class="chal${S.done[i]?' done':''}"><b>${S.done[i]?'✓ ':''}${c.txt}</b><span>${S.done[i]?c.n:S.ch[i]} / ${c.n}</span><em>+${c.xp} XP</em></div>`).join('');
function renderEnd(){
  const el=$('endXp'),r=last;if(!r){el.innerHTML='';return;}
  const up=r.after.l>r.before.l;
  el.innerHTML=`<div class="xpTop"><b>${gradeName(r.after.l)}</b><span class="lv">NIV. ${r.after.l}</span><strong>+${r.tot} XP</strong></div>
    <div class="xpBar"><i style="width:${(up?0:r.before.in/r.before.need*100).toFixed(1)}%"></i></div>
    <div class="xpL">${r.L.map(x=>`<span>${x[0]} <b>+${x[1]}</b></span>`).join('')}</div>
    ${up?`<div class="xpUp">NIVEAU ${r.after.l} ! ${r.un.map(u=>`${u.n} <button class="ldb" data-s="${u.s}" data-i="${u.i}">ÉQUIPER</button>`).join(' ')}</div>`:''}
    <div class="chals">${chHtml()}</div>`;
  el.querySelectorAll('.ldb').forEach(b=>b.addEventListener('click',()=>{equip(b.dataset.s,+b.dataset.i);b.textContent='ÉQUIPÉ ✓';b.classList.add('sel');}));
  const i=el.querySelector('.xpBar i');setTimeout(()=>{i.style.width=(r.after.in/r.after.need*100).toFixed(1)+'%';},250);
  if(up){G.sfx.capture();setTimeout(()=>G.say(`Promotion : ${gradeName(r.after.l).toLowerCase().replace(/ i+$/,'')}`),1200);}
  last=null;
}
function label(){refresh();const v=levelOf(S.xp),n=S.done.filter(Boolean).length,b=$('btnProf');if(!b)return;
  b.innerHTML=`<b>★ ${gradeName(v.l)}</b><span class="lv">NIV. ${v.l}</span>${bar(v.in,v.need)}<span class="df${n===3?' ok':''}">DÉFIS ${n} / 3</span>${streakNow()>1?`<span class="df">SÉRIE ${streakNow()} J</span>`:''}`;}
function equip(s,i){const o=SETS[s]&&SETS[s].L[i];refresh();if(!o||o.l>levelOf(S.xp).l)return false;S.eq[s]=i;save();return true;}
function renderProf(){
  refresh();const v=levelOf(S.xp),st=streakNow();
  $('pfTop').innerHTML=`<div class="xpTop"><b>${gradeName(v.l)}</b><span class="lv">NIV. ${v.l}</span><strong>${v.in} / ${v.need} XP</strong></div>${bar(v.in,v.need)}<div class="xpL"><span>Parties <b>${S.games}</b></span><span>Victoires <b>${S.wins}</b></span><span>Série <b>${st} jour${st>1?'s':''}</b>${streakPct()?` : +${streakPct()} % d'XP`:''}</span></div>`;
  $('pfCh').innerHTML=chHtml()+`<div class="pfN">${S.done.every(Boolean)?'Tous réussis ! Nouveaux défis à minuit.':`Les 3 dans la journée : +${ALLXP} XP en plus. Nouveaux défis à minuit.`}</div>`;
  $('pfEq').innerHTML=Object.entries(SETS).map(([s,Q])=>`<div class="pfR"><span class="ldK">${Q.n}</span><div>${Q.L.map((o,i)=>{const lock=o.l>v.l;return `<button class="ldb${S.eq[s]===i?' sel':''}${lock?' lock':''}" data-s="${s}" data-i="${i}">${o.c!==undefined&&s==='p'?`<u style="background:#${o.c.toString(16).padStart(6,'0')}"></u>`:''}${o.n}${lock?`<small>NIV. ${o.l}</small>`:''}</button>`;}).join('')}</div></div>`).join('');
}
$('pfEq').addEventListener('click',e=>{const b=e.target.closest('.ldb');if(!b)return;const s=b.dataset.s,i=+b.dataset.i;
  // un objet verrouillé se regarde quand même sur le robot de démonstration
  if(equip(s,i))$('pfEq').querySelectorAll(`.ldb[data-s="${s}"]`).forEach(q=>q.classList.toggle('sel',+q.dataset.i===i));else G.sfx.deny();
  show(s,i);});

/* ---------- peinture, traînée et effet d'élimination ---------- */
const mats={};
function paintMat(base,key,i){
  const id=key+'_'+i;if(mats[id])return mats[id];const P=PAINT[i],src=base.map.image,c=document.createElement('canvas');c.width=src.width;c.height=src.height;const x=c.getContext('2d');x.drawImage(src,0,0);
  const d=x.getImageData(0,0,c.width,c.height),a=d.data,pr=P.c>>16&255,pg=P.c>>8&255,pb=P.c&255;
  for(let q=0;q<a.length;q+=4){const r=a[q],g=a[q+1],b=a[q+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/510,dd=(mx-mn)/255;
    const sat=dd/(1-Math.abs(2*l-1)+0.001);if(dd>=0.12&&sat>=0.3&&l<=0.86||l<0.16)continue; // couleur d'équipe et joints sombres inchangés
    let k=0.25+l*0.95;if(P.k)k=0.2+Math.pow(l,1.8)*1.35; // métal : plus contrasté
    a[q]=Math.min(255,pr*k);a[q+1]=Math.min(255,pg*k);a[q+2]=Math.min(255,pb*k);}
  x.putImageData(d,0,0);const t=new THREE.CanvasTexture(c);t.flipY=false;t.encoding=base.map.encoding;t.anisotropy=4;
  const m=base.clone();m.map=t;m.skinning=base.skinning;return mats[id]=m;
}
const clean=o=>({p:int(o&&o.p,0,PAINT.length-1),t:int(o&&o.t,0,TRAIL.length-1),k:int(o&&o.k,0,KILL.length-1),l:int(o&&o.l,1,999)});
function dress(pilot,cos){
  const c=pilot.cos=clean(cos),M3=G.models.robot,CM=G.models.car;
  pilot.trail=TRAIL[c.t].c||null;
  if(M3)pilot.r.mech.traverse(o=>{if(o.isSkinnedMesh)o.material=c.p?paintMat(M3.mats[pilot.team],'r'+pilot.team,c.p):M3.mats[pilot.team];});
  if(CM)pilot.r.car.traverse(o=>{if(o.geometry===CM.geo)o.material=c.p?paintMat(CM.mats[pilot.team],'c'+pilot.team,c.p):CM.mats[pilot.team];});
}
function killFx(fx,x,y,z,k,col){
  const burst=(px,py,pz,n,cols,sp,up,sz)=>{for(let i=0;i<n;i++){const a=Math.random()*6.283,s=R(0.4,1)*sp;fx.spawn(px,py,pz,Math.cos(a)*s,R(0.4,1)*up,Math.sin(a)*s,R(0.6,1)*sz,cols[(Math.random()*cols.length)|0],R(0.8,1.5),true);}};
  const RB=[0xff4a6a,0xffd23a,0x4ad8ff,0x7dff5a,0xb070ff,0xffffff];
  if(k===1)burst(x,y+2,z,34,RB,10,20,0.6);
  else if(k===2){fx.ring(x,y+0.3,z,col,9);fx.ring(x,y+0.3,z,0xffffff,6);setTimeout(()=>fx.ring(x,y+0.3,z,col,13),160);}
  else if(k===3)for(let i=0;i<5;i++){const a=i*1.257+Math.random();fx.zap(x,y+1.5,z,x+Math.cos(a)*7,y+R(3,7),z+Math.sin(a)*7,i%2?0xffffff:0x8ae8ff);}
  else if(k===4)[0,220,440].forEach((t,i)=>setTimeout(()=>{const px=x+R(-4,4),pz=z+R(-4,4);burst(px,y+7+i,pz,22,[RB[i],RB[i+3],0xffffff],9,9,0.55);fx.ring(px,y+7+i,pz,RB[i],4);},t));
  else if(k===5){fx.ring(x,y+0.4,z,0xffffff,12);fx.ring(x,y+1,z,0xb070ff,8);burst(x,y+2,z,26,[0xffffff,0xd0a8ff,0x7fe8ff],16,12,0.7);for(let i=0;i<4;i++)fx.zap(x+R(-1,1),y+16,z+R(-1,1),x+R(-1,1),y,z+R(-1,1),0xe8d8ff);}
}

/* ---------- page Profil : robot de démonstration ---------- */
let pv=null,pvOn=false,pvT=0,pvCos=null;
function preview(){
  if(!pv){const s=G.newScene(0x6aa8e8),f=new THREE.Mesh(new THREE.CylinderGeometry(6,6.6,0.6,40),G.lam(0x3a4a78));f.position.y=-0.3;f.receiveShadow=true;s.add(f);
    const r=new THREE.Mesh(new THREE.RingGeometry(5.2,5.7,48),new THREE.MeshBasicMaterial({color:0xffd23a}));r.rotation.x=-Math.PI/2;r.position.y=0.03;s.add(r);
    pv={scene:s,fx:G.createFx(s),pilot:new G.Pilot(s,0)};pv.pilot.reset(0,0,0);}
  return pv;
}
function show(s,i){ // montre l'objet choisi
  pvCos=Object.assign({},S.eq);pvCos[s]=i;const P=preview();dress(P.pilot,pvCos);
  if(s==='t'){P.pilot.mode='car';pvT=0;}else{P.pilot.mode='mech';pvT=0;}
  if(s==='k')killFx(P.fx,0,0,-1,i,0x5ab0ff);
}
function tick(dt){
  const P=preview(),p=P.pilot;pvT+=dt;if(pvT>5){pvT=0;p.mode=p.mode==='car'?'mech':'car';}
  p.aimA=p.legA=p.carA=0.5+Math.sin(performance.now()/2600)*0.6;const run=p.mode==='car';
  p.vel.set(Math.sin(p.carA)*(run?16:0),0,Math.cos(p.carA)*(run?16:0));p.speed=run?70:0;p.boostT=run?0.2:0;p.inv=0;p.alive=true;
  p.pose(dt,P.fx,performance.now()/1000);p.boostT=0;
  if(run){const T=p.trail||[0xffe060,0x4ff0ff],sx=Math.sin(p.carA),sz=Math.cos(p.carA);for(let i=0;i<2;i++)P.fx.spawn(-sx*2.4,1+R(-0.2,0.2),-sz*2.4,-sx*R(9,14)+R(-1,1),R(0,1.5),-sz*R(9,14)+R(-1,1),R(0.4,0.8),T[(Math.random()*T.length)|0],R(0.3,0.6),false);}
  P.fx.update(dt);
  G.camT.set(0,0,0);const w=innerWidth/innerHeight;G.camera.position.set(-5.7*w*0.5,5.2,13.5);G.camera.lookAt(-5.7*w*0.5,2.3,0);
}
G.btn('btnProf',()=>{$('menu').style.display='none';$('profOv').style.display='flex';renderProf();tab('ch');pvOn=true;dress(preview().pilot,S.eq);preview().pilot.mode='mech';pvT=0;});
const tab=k=>{$('pfCh').hidden=k!=='ch';$('pfEq').hidden=k!=='eq';$('pfTabCh').classList.toggle('sel',k==='ch');$('pfTabEq').classList.toggle('sel',k==='eq');};
$('pfTabCh').addEventListener('click',()=>tab('ch'));$('pfTabEq').addEventListener('click',()=>tab('eq'));
G.btn('btnProfBack',()=>{$('profOv').style.display='none';pvOn=false;G.toMenu();});

const Prog=G.Prog={
  finish,keep,live,renderEnd,label,equip,dress,killFx,clean,gradeName,streakNow,
  close(){pvOn=false;$('profOv').style.display='none';},
  /* scène à dessiner derrière le menu quand la page Profil est ouverte */
  scene(dt){if(!pvOn)return null;tick(dt);return pv.scene;},
  /* apparence envoyée aux autres joueurs */
  cos(){refresh();return Object.assign({l:levelOf(S.xp).l},S.eq);},
  get debug(){return {get S(){return S;},load,refresh,levelOf,challengesOf,gains,SETS,POOL,unlocksAt,dayKey,get CH(){return CH;},set CH(v){CH=v;}};}
};
load();
})();
