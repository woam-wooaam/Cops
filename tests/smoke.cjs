'use strict';
/* Tests de fumée du jeu (navigateur sans écran) : lancés par GitHub Actions avant la compilation de l'APK.
   Usage : node tests/smoke.cjs   (PW_MODULE=playwright-core et CHROME_PATH=... en CI)
   Vérifie : syntaxe, chargement sans erreur, partie solo accélérée sur chaque carte, relief, ascenseur,
   file de sortie des unités, écran partagé, Missions, Assaut LAN entre deux onglets. */
const http=require('http'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const pw=require(process.env.PW_MODULE||'playwright');
const ROOT=path.join(__dirname,'..','www');
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};

let fails=0;const G_model=v=>v;
const ok=(cond,name,info)=>{console.log(`${cond?'OK  ':'ÉCHEC'} ${name}${info!==undefined?' — '+JSON.stringify(info):''}`);if(!cond)fails++;};

(async()=>{
  for(const f of fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&!f.includes('.min.'))){
    try{execFileSync(process.execPath,['--check',path.join(ROOT,'js',f)]);ok(true,'syntaxe '+f);}catch(e){ok(false,'syntaxe '+f,String(e.stderr||e));}
  }
  const server=http.createServer((req,res)=>{
    const p=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]).replace(/\/$/,'/index.html'));
    if(!p.startsWith(ROOT)||!fs.existsSync(p)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':TYPES[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const URL=`http://127.0.0.1:${server.address().port}/`;
  const browser=await pw.chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:['--use-gl=swiftshader','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-webgl','--ignore-gpu-blocklist','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  const ctx=await browser.newContext({viewport:{width:844,height:390}});
  // hasard à graine fixe : parties simulées identiques à chaque exécution (CI fiable). SEED=n pour explorer d'autres parties.
  // le GPU émulé (SwiftShader) serait détecté « modeste » : on teste quand même les graphismes détaillés
  await ctx.addInitScript(()=>{try{if(localStorage.getItem('cops_gfx')===null)localStorage.setItem('cops_gfx','hi');}catch(e){}});
  await ctx.addInitScript(seed=>{let x=seed>>>0||1;Math.random=()=>{x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;return x/4294967296;};},+(process.env.SEED||1));
  const errors=[];
  const watch=pg=>{pg.on('pageerror',e=>errors.push(String(e)));pg.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|net::ERR_/.test(m.text()))errors.push(m.text());});};
  try{
    const pg=await ctx.newPage();watch(pg);
    await pg.goto(URL);await pg.waitForFunction(()=>window.G&&G.Assault&&G.Maps&&G.ready,null,{timeout:15000});
    ok(!!G_model(await pg.evaluate(()=>!!(G.models.robot&&G.models.robot.mats.length>=2))),'modèle 3D du robot chargé');
    ok(true,'chargement');
    const um=await pg.evaluate(()=>['tank','heavy','heli','fort','car'].map(k=>{const m=G.models[k];return m&&[0,1,2,3].every(t=>m.mats[t]&&m.mats[t].map&&m.mats[t].map.image.width===1024)&&(m.geo||(m.tur.index.count>300&&m.hull)).index.count>2500;}));
    ok(um.every(Boolean),'véhicules : modèles, textures et 4 couleurs',um);

    for(const map of['secteur','port','collines']){
      const r=await pg.evaluate(m=>{
        G.Assault.start('solo','Test','Orage','normal',m,[null,null],{upg:true});
        const D=G.Assault.debug,b=D.pilots[1],z0=b.pos.z;let maxU=0,bad=0;
        for(let i=0;i<60*150;i++){D.step(1/60);if(i%60===0){maxU=Math.max(maxU,D.units.length);
          for(const e of D.pilots.concat(D.units))if(!isFinite(e.pos.x)||!isFinite(e.pos.z)||!isFinite(e.gy||0))bad++;}
          if(G.Assault.state!=='play')break;}
        G.Assault.render();
        const r={state:G.Assault.state,maxU,bad,botMoved:Math.abs(b.pos.z-z0)>5||!b.alive||G.Assault.state!=='play',calls:G.renderer.info.render.calls};
        G.Assault.stop();return r;},map);
      ok(r.bad===0&&r.maxU>0&&r.botMoved&&(r.state==='play'||r.state==='end'),'partie solo accélérée : '+map,r);
    }

    const t=await pg.evaluate(()=>{
      G.Assault.start('solo','Test','Orage','facile','port',[null,null],{upg:true});
      const D=G.Assault.debug,c=D.city,p=D.pilots[0];D.pilots[1].alive=false;
      const r={pont:c.groundAt(0,0),plateau:c.groundAt(-35,-77),rampe:+c.groundAt(0,-15).toFixed(2),
        falaise:c.settle({x:44,z:66.6},44,64,1.6),balleBloquee:c.inBuilding(44,70,3.4)};
      // ascenseur : le robot s'arrête dessus, il monte
      p.pos.set(35,0,64);p.vel.set(0,0,0);for(let i=0;i<60*3;i++)D.step(1/60);r.ascenseur=+(p.gy||0).toFixed(1);
      // file de sortie : 3 tanks achetés d'un coup sortent un par un
      p.pos.set(0,0,111);D.step(1/60);D.points[0]=500;const n0=D.units.length;
      for(let i=0;i<3;i++)D.buy(0,'tank',1);D.step(1/60);r.sortie1=D.units.length-n0;r.file=D.spawnQ[0].length;
      for(let i=0;i<60*8;i++)D.step(1/60);r.sortieFin=D.units.length-n0;
      G.Assault.stop();return r;});
    ok(t.pont===2&&t.plateau===7&&t.rampe>0&&t.rampe<2&&t.falaise===true&&t.balleBloquee===true,'relief du Port',t);
    ok(t.ascenseur>3,'ascenseur',t.ascenseur);
    ok(t.sortie1===1&&t.file===2&&t.sortieFin===3,'unités une à une',t);

    // le dreadnought (le plus gros engin) va de sa base jusqu'au QG adverse sans rester bloqué
    for(const map of['secteur','port']){
      const d=await pg.evaluate(m=>{G.Assault.start('solo','T','O','facile',m,[null,null],{upg:true});const D=G.Assault.debug,p=D.pilots[0];
        D.pilots[1].alive=false;D.bot.buyT=1e9;D.turrets.forEach(t=>{t.alive=false;t.respawnT=1e9;});D.points[0]=999;p.pos.set(0,0,D.map.spawnZ);D.step(1/60);D.buy(0,'dread',1);
        let u=null,ok=false;for(let k=0;k<60*80&&!ok;k++){D.step(1/60);p.pos.set(D.map.XB-5,0,D.map.ZB-5);p.inv=99;if(!u)u=D.units.find(x=>x.type==='dread');if(u){u.hp=1e6;const hq=D.hqs[1];ok=u.dead||G.Assault.state!=='play'||!!(hq&&Math.abs(u.pos.z-hq.pos.z)<18);}} // arrivé au pied du QG : il le percute ou le pilonne
        const r={ok,z:u&&+u.pos.z.toFixed(0)};G.Assault.stop();return r;},map);
      ok(d.ok,'dreadnought jusqu\'au QG adverse : '+map,d);
    }

    // cartes à territoires (3 et 4 joueurs) : un tank acheté contre chaque adversaire atteint son QG, éliminations, dernier debout
    for(const[map,n]of[['trois',3],['quatre',4]]){
      const f=await pg.evaluate(([m,n])=>{const A=G.Assault,r={n:G.mapFor(n,'port'),bad:0,miss:[]};A.setPeers([1,2,3].slice(0,n-1));
        for(let t=0;t<n;t++)for(let i=0;i<n-1;i++){ // chaque équipe vise chacun de ses adversaires
          A.start('host','A',null,null,m,[],{upg:true,sid:7,weather:'clear',names:['A','B','C','D'].slice(0,n)});const D=A.debug,P=D.pilots,foe=D.foeOrder(t)[i];
          D.TE.forEach(q=>D.gone[q]=0);D.turrets.forEach(q=>{q.alive=false;q.respawnT=1e9;});D.points[t]=500;D.step(1/60);D.buy(t,'tank',i);const h0=D.hqs[foe].hp;let ok=false,k=0;
          for(;k<60*58&&!ok;k++){D.step(1/60);P.forEach(p=>{p.inv=99;});for(const u of D.units){u.hp=1e6;if(!isFinite(u.pos.x))r.bad++;}ok=D.hqs[foe].hp<h0;}
          if(!ok){const u=D.units[0];r.miss.push([t,foe,u&&[u.pos.x|0,u.pos.z|0]]);}r.stuck=(r.stuck||0)+D.stuckLog.length;A.stop();}
        A.start('host','A',null,null,m,[],{upg:true,sid:7,weather:'clear'});const D=A.debug;D.points[0]=500;D.step(1/60);D.buy(0,'tank',0);for(let i=0;i<90;i++)D.step(1/60);
        const foe=D.foeOrder(0)[0];r.aim=D.units[0].foe===foe;D.setOutpost(D.outposts[0],foe,0);D.hurt(D.hqs[foe],1e6,0);D.step(1/60);
        r.out=D.out[foe]===true&&A.state==='play'&&D.outposts[0].owner===-1&&!D.pilots[foe].alive;r.re=D.units[0]&&D.units[0].foe!==foe;r.pts=D.points[0]>=500;
        for(let t=1;t<n;t++)if(!D.out[t])D.hurt(D.hqs[t],1e6,0);r.end=A.state;r.rank=D.rank.slice();A.render();A.stop();return r;},[map,n]);
      ok(f.n===map&&!f.bad&&!f.miss.length&&f.aim&&f.out&&f.re&&f.pts&&f.end==='end'&&f.rank[0]===0&&f.rank.length===n,`carte à ${n} territoires : trajets, éliminations, victoire`,f);
    }

    // téléporteurs : hors de la chaussée, loin des avant-postes et des bases, avec une sortie réciproque ou en boucle
    const tpp=await pg.evaluate(()=>{const A=G.Assault,r={};for(const id of['secteur','port','collines','trois','quatre']){A.setPeers([]);A.start('host','A',null,null,id,[],{sid:7,weather:'clear'});const D=A.debug,m=D.map,P=D.live.portals;
      r[id]={n:P.length,bad:P.filter(o=>m.lanes.some(x=>Math.abs(x-o.x)<10)||m.zs.some(z=>Math.abs(z-o.z)<10)||m.outposts.some(q=>Math.hypot(q.x-o.x,q.z-o.z)<18)||!P[o.to]||D.city.inBuilding(o.x,o.z,1)).length,at:P.map(o=>[Math.round(o.x),Math.round(o.z)])};A.stop();}return r;});
    ok(Object.entries(tpp).every(([k,v])=>!v.bad&&v.n===(k==='trois'?3:4)),'téléporteurs hors des routes',tpp);
    // tourelles d'avant-poste : aucun angle mort dans l'enceinte (fond, coins, derrière le garage), sur toutes les cartes
    const cov=await pg.evaluate(()=>{const A=G.Assault,r={n:0,safe:[]};for(const id of['secteur','port','collines','trois','quatre']){const duo=!['trois','quatre'].includes(id);A.setPeers([]);A.start(duo?'solo':'host','A',null,'facile',id,[],{sid:7,weather:'clear'});const D=A.debug,p=D.pilots[0];if(duo)D.bot.buyT=1e9;
      D.outposts.forEach((o,i)=>{D.outposts.forEach((q,j)=>D.setOutpost(q,j===i?1:-1,0));const c=D.map.outposts[i];
        for(const u of[16,26,34,38])for(const v of[-12,-6,0,6,12]){const q={x:c.X(u),z:c.Z+v};if(D.city.collide(q,1.4)&&Math.hypot(q.x-c.X(u),q.z-c.Z-v)>3)continue;
          o.capP=0;if(o.owner!==1)D.setOutpost(o,1,0);D.bullets.forEach(b=>{b.life=0;});D.step(1/60);let hit=false;p.alive=true;p.hp=p.maxHp;for(let k=0;k<60*6&&!hit;k++){p.pos.set(q.x,0,q.z);p.vel.set(0,0,0);p.inv=0;p.shieldT=0;for(let t=1;t<D.pilots.length;t++){if(duo)D.pilots[t].alive=false;else D.gone[t]=1e9;}D.step(1/60);hit=p.hp<p.maxHp-0.5||!p.alive;}
          r.n++;if(!hit)r.safe.push([id,i,u,v]);}});A.stop();}return r;});
    ok(cov.n>150&&!cov.safe.length,'tourelles : aucun angle mort dans les avant-postes',cov);
    // progression : niveaux, défis du jour, série, bilan de fin de partie, départ en cours de partie
    const pr=await pg.evaluate(()=>{const P=G.Prog,d=P.debug,r={},keep0=localStorage.cops_prog;localStorage.removeItem('cops_prog');d.load();d.refresh();
      r.uniq=true;for(let i=0;i<400;i++){const k=d.dayKey(new Date(2026,0,1+i)),C=d.challengesOf(k);if(C.length!==3||new Set(C.map(c=>c.k)).size!==3||JSON.stringify(C)!==JSON.stringify(d.challengesOf(k)))r.uniq=false;}
      r.all=Array.from({length:19},(_,i)=>d.unlocksAt(i+2).length).every(n=>n===1);r.lock=P.equip('p',8);
      const go=(end,t)=>{const A=G.Assault;A.start('solo','J1','Bot','normal','secteur',[{pri:'mg',sec:'missile'},null],{upg:true,weather:'clear'});const D=A.debug;D.bot.buyT=1e9;D.points[1]=0;for(let i=0;i<t*60;i++){D.pilots[0].inv=9;D.pilots[1].alive=false;D.pilots[1].respawnT=9;D.step(1/60);if(A.state!=='play')break;}D.pilots[1].alive=true;D.pilots[1].inv=0;D.pilots[1].hp=5;D.hurt(D.pilots[1],50,0,'p');end(D,A);};
      d.CH=[{k:'pk',n:2,txt:'a',xp:50},{k:'win',n:1,txt:'b',xp:80},{k:'race',n:1,txt:'c',xp:120}];
      go((D,A)=>A.stop(),2);r.quit=[d.S.ch[0],d.S.games,d.S.xp];                       // quitté : le défi avance, pas de gain de partie
      go((D,A)=>{D.hurt(D.hqs[1],1e6,0);},50);
      return new Promise(res=>{const w=()=>{if(document.getElementById('endOv').style.display!=='flex'){G.Assault.update(0.05);setTimeout(w,60);return;}
        r.done=d.S.done.slice();r.streak=P.streakNow();r.xp=d.S.xp;r.lv=d.levelOf(d.S.xp).l;r.txt=/NIVEAU 2/.test(document.getElementById('endXp').innerText);r.eq=P.equip('t',1);
        const x=d.S.xp;d.S.last=d.dayKey(new Date(Date.now()-3*864e5));d.S.streak=5;r.gap=P.streakNow();G.Assault.stop();r.once=d.S.xp===x;G.closeOverlays();
        if(keep0)localStorage.cops_prog=keep0;else localStorage.removeItem('cops_prog');d.load();res(r);};w();});});
    ok(pr.uniq&&pr.all&&!pr.lock&&pr.quit.join()==='1,0,0'&&pr.done.join()==='true,true,false'&&pr.streak===1&&pr.xp>200&&pr.lv>=2&&pr.txt&&pr.eq&&pr.gap===3&&pr.once,'progression : grades, défis du jour, série, bilan',pr);
    // hélicos de garde : 2 par base, 1 par avant-poste, hors limite d'unités ; missiles à portée limitée
    const gn=await pg.evaluate(()=>{const A=G.Assault,r={};A.start('solo','J1','Bot','facile','secteur',[{pri:'mg',sec:'missile'},null],{upg:true,weather:'clear'});const D=A.debug,p=D.pilots[0],n=()=>D.units.filter(u=>!u.dead&&u.team===0&&u.type==='gun');
      D.pilots[1].alive=false;D.bot.buyT=1e9;D.turrets.forEach(t=>{t.alive=false;t.respawnT=1e9;});const run=s=>{for(let i=0;i<s*60;i++){p.inv=99;D.pilots[1].respawnT=99;D.pilots[1].alive=false;D.step(1/60);}};
      D.points[0]=999;p.pos.set(0,0,D.map.spawnZ);D.step(1/60);for(let i=0;i<4;i++)D.buy(0,'gun',1);run(8);r.base=n().length;
      const o=D.outposts[0];D.setOutpost(o,0,0);p.pos.set(o.pos.x,0,o.pos.z);p.gy=D.city.groundAt(o.pos.x,o.pos.z);D.step(1/60);for(let i=0;i<3;i++)D.buy(0,'gun',1);run(8);r.out=n().length;
      const g=n().find(u=>u.home===o.i);r.guard=g?Math.round(Math.hypot(g.pos.x-o.pos.x,g.pos.z-o.pos.z)):-1;
      p.pos.set(0,0,D.map.spawnZ);D.points[0]=9999;for(let i=0;i<12;i++)D.buy(0,'tank',1);r.cap=D.ucount(0);r.txt=document.querySelector('#bGun i').textContent;
      D.units.forEach(u=>{u.dead=true;});D.step(1/60);D.bullets.length=0;p.pos.set(55,0,90);p.gy=0;p.aimA=Math.PI+0.275;D.fireSecondary(p);const b=D.bullets[D.bullets.length-3],z0=b.z,x0=b.x;let far=0;for(let i=0;i<120&&D.bullets.includes(b);i++){D.step(1/60);far=Math.max(far,Math.hypot(b.x-x0,b.z-z0));}r.far=Math.round(far);A.stop();return r;});
    ok(gn.base===2&&gn.out===3&&gn.guard>=0&&gn.guard<25&&gn.cap===8&&gn.far>25&&gn.far<45,'hélicos de garde et portée des missiles',gn);

    // améliorations : changements visibles sur tourelles, avant-postes et QG
    const uv=await pg.evaluate(()=>{G.Assault.start('solo','T','O','normal','port',[null,null],{upg:true});const D=G.Assault.debug;
      D.setBaseUp(0,'tur',3);D.setBaseUp(0,'hq',2);const o=D.outposts[0];D.setOutpost(o,0,300);D.setOutLvl(o,3,'factory');for(let i=0;i<12;i++)D.step(1/60);
      const t=D.turrets.find(x=>x.base&&x.owner===0),h=D.hqs[0];
      const r={tur:t.u3.every(m=>m.visible),out:o.sp.factory.every(m=>m.visible)&&!o.sp.relay.some(m=>m.visible)&&o.u2.every(m=>m.visible),hq:h.uv.hq[2][0].visible&&!h.uv.hq[3][0].visible};G.Assault.stop();return r;});
    ok(uv.tur&&uv.out&&uv.hq,'améliorations visibles',uv);

    // torpille : explose dès qu'un ennemi entre dans son rayon (5 + taille de la cible), dégâts pleins
    const tp=await pg.evaluate(()=>{G.Assault.start('solo','T','O','normal','secteur',[{pri:'mg',sec:'torp'},null],{upg:true});const D=G.Assault.debug,p=D.pilots[0],e=D.pilots[1];
      D.bot.buyT=1e9;D.turrets.forEach(t=>{t.alive=false;t.respawnT=1e9;});const put=()=>{p.pos.set(0,0,-40);e.pos.set(0,0,-20);p.aimA=0;e.inv=0;};put();D.step(1/60);put();const hp0=e.hp;
      D.fireSecondary(p);const tb=D.bullets.find(x=>x.kind==='to');let dist=null;
      for(let i=0;i<200&&dist===null;i++){put();D.step(1/60);if(!D.bullets.includes(tb))dist=+(e.pos.z-tb.z).toFixed(1);}
      const r={dist,dmg:hp0-e.hp};G.Assault.stop();return r;});
    ok(tp.dist>5&&tp.dist<=6.6&&tp.dmg>=59,'torpille à détonation de proximité',tp);

    const s=await pg.evaluate(()=>{G.Assault.start('local','J1','J2',null,'collines',[null,null],{upg:true});const D=G.Assault.debug;
      for(let i=0;i<60*20;i++)D.step(1/60);G.Assault.render();const st=G.Assault.state;G.Assault.stop();return st;});
    ok(s==='play','écran partagé',s);

    const fun=await pg.evaluate(()=>{const A=G.Assault;A.start('solo','J1','Bot','facile','secteur',[null,null],{upg:true});const D=A.debug,P=D.pilots,r={};
      // super laser : jauge pleine, cible devant
      D.sup[0]=100;const e=P[1];e.inv=0;e.pos.set(P[0].pos.x,0,P[0].pos.z-12);P[0].aimA=Math.PI;const hp0=e.hp;A.action('super');r.laser=hp0-e.hp;r.supAfter=D.sup[0];
      e.pos.set(0,0,-118);
      // largage : apparaît, tombe, ramassé
      D.dropT=0;D.step(1/60);r.drop=!!D.drop;for(let i=0;i<60*3.2;i++)D.step(1/60);r.landed=D.drop&&D.drop.t===0;
      if(D.drop){D.drop.type='dmg';P[0].pos.set(D.drop.x,0,D.drop.z);D.step(1/60);}r.dmgT=P[0].dmgT>0;r.dropGone=!D.drop;
      // médaille : double élimination
      // ralenti final : QG détruit
      const h=D.hqs[1];D.hurt(h,99999,0);r.state=A.state;r.titleEarly=G.$('endTitle').textContent;G.$('endTitle').textContent='';
      return r;});
    ok(fun.laser>=100&&fun.supAfter<100&&fun.drop&&fun.landed&&fun.dmgT&&fun.dropGone&&fun.state==='end','super attaque, largage, fin au ralenti',fun);
    await pg.waitForTimeout(2900);
    const endShown=await pg.evaluate(()=>{const r=G.$('endTitle').textContent;G.Assault.stop();G.toMenu();return r;});
    ok(endShown==='VICTOIRE','écran de fin après le ralenti',endShown);

    const lv=await pg.evaluate(()=>{const A=G.Assault;A.start('solo','J1','Bot','facile','secteur',[null,null],{upg:true,weather:'storm'});const D=A.debug,P=D.pilots,L=D.live,r={n:[L.portals.length,L.pads.length,L.barrels.length],w:D.weather};
      for(let i=0;i<200;i++)D.step(1/60);
      const k=L.barrels[0],e=P[1];e.inv=0;e.pos.set(k.pos.x+3,0,k.pos.z);const h=e.hp;D.hurt(k,99,0,'p');r.barrel=h-e.hp;r.kDead=!k.alive;
      const o=L.portals[0],d=L.portals[o.to];P[0].tpCd=0;P[0].pos.set(o.x,0,o.z);D.step(1/60);r.tp=Math.round(Math.hypot(P[0].pos.x-d.x,P[0].pos.z-d.z));
      const pd=L.pads[0];P[0].mode='car';P[0].boostCd=0;P[0].padCd=0;P[0].pos.set(pd.x,0,pd.z);D.step(1/60);r.pad=P[0].boostT>0;
      A.stop();return r;});
    ok(lv.n[0]===4&&lv.n[1]>=2&&lv.n[2]===6&&lv.w==='storm'&&lv.barrel>20&&lv.kDead&&lv.tp<=4&&lv.pad,'carte vivante (baril, téléporteur, accélérateur, tempête)',lv);

    const md=await pg.evaluate(()=>{const A=G.Assault,r={};
      A.start('solo','J1','Bot','normal','secteur',[null,null],{upg:true,game:'koth'});let D=A.debug,P=D.pilots;
      r.hills=D.hillList().length;const H=D.hillList()[D.hill.i];P[1].pos.set(0,0,-118);P[0].pos.set(H.x,0,H.z);for(let i=0;i<60*5;i++){P[0].pos.set(H.x,0,H.z);P[1].pos.set(0,0,-60);D.step(1/60);}r.k0=Math.round(D.hill.sc[0]);
      for(let i=0;i<60*28;i++)D.step(1/60);r.botHill=Math.round(Math.hypot(P[1].pos.x-H.x,P[1].pos.z-H.z));r.bs=D.bot.state;r.bg=D.bot.goal;r.bp=[Math.round(P[1].pos.x),Math.round(P[1].pos.z)];r.H=H;
      D.hill.sc[0]=99.99;P[0].pos.set(H.x,0,H.z);P[1].pos.set(0,0,-118);D.step(1/60);P[1].pos.set(0,0,-118);D.step(1/60);r.kEnd=A.state;A.stop();
      A.start('solo','J1','Bot','normal','port',[null,null],{upg:true,game:'race'});D=A.debug;P=D.pilots;
      for(let i=0;i<60*4.2;i++)D.step(1/60);r.car=P[0].mode==='car'&&P[1].mode==='car';r.cd=D.race.t<=0;
      for(let i=0;i<60*15;i++)D.step(1/60);r.botProg=D.race.prog[1];
      const T=D.track(),N=T.length;for(let k=0;k<4*N+2&&A.state==='play';k++){const c=T[(D.race.prog[0]+1)%N];P[0].pos.set(c.x,0,c.z);D.step(1/60);}
      r.rEnd=A.state;r.prog=D.race.prog[0];return r;});
    await pg.waitForTimeout(2800);await pg.evaluate(()=>{G.Assault.stop();G.toMenu();});
    ok(md.hills>=3&&md.k0>=4&&md.botHill<16&&md.kEnd==='end'&&md.car&&md.cd&&md.botProg>=1&&md.rEnd==='end','modes Roi de la colline et Course',md);

    const sv=await pg.evaluate(()=>{const A=G.Assault,r={};A.start('local','J1','J2',null,'secteur',[null,null],{upg:true,game:'surv',weather:'clear'});const D=A.debug,P=D.pilots;
      r.flip=G.camFlip;for(let i=0;i<60*5;i++)D.step(1/60);r.w1=D.surv.wave;for(let i=0;i<60*3;i++)D.step(1/60);
      const g=D.units.filter(u=>u.team===2&&!u.dead);r.gang=g.length;
      // le gang abat J1 : une vie consommée, retour près de J2
      P[0].inv=0;D.hurt(P[0],999,2);r.lives=D.surv.lives;for(let i=0;i<60*6.5;i++)D.step(1/60);r.back=P[0].alive&&Math.hypot(P[0].pos.x-P[1].pos.x,P[0].pos.z-P[1].pos.z)<40;
      // vague nettoyée -> suivante
      D.units.forEach(u=>{if(u.team===2)u.dead=true;});D.surv.q.length=0;for(let i=0;i<60*8;i++)D.step(1/60);r.w2=D.surv.wave;
      // plus de vies : fin de partie
      D.surv.lives=0;P[0].inv=P[1].inv=0;D.hurt(P[0],999,2);D.hurt(P[1],999,2);return r;});
    await pg.waitForTimeout(3200);
    const svEnd=await pg.evaluate(()=>{const r={state:G.Assault.state,title:G.$('endTitle').textContent};G.Assault.stop();G.toMenu();return r;});
    ok(sv.flip===false&&sv.w1===1&&sv.gang>=1&&sv.lives===3&&sv.back&&sv.w2===2&&svEnd.state==='end'&&svEnd.title==='FIN DE LA SURVIE','Survie à deux (gang, vies, retour, vagues, fin)',{sv,svEnd});

    await pg.click('#btnName');await pg.fill('#nameIn','Max<Orage>');await pg.click('#btnNameOk');
    const nm=await pg.evaluate(()=>({s:G.store.get('cops_name'),b:G.$('btnName').textContent,l:G.$('pseudo').value,menu:G.$('menu').style.display}));
    ok(nm.s==='MaxOrage'&&nm.b==='👤 MaxOrage'&&nm.l==='MaxOrage'&&nm.menu==='flex','pseudo modifiable depuis le menu',nm);

    await pg.click('#verTxt');await pg.waitForFunction(()=>!/Recherche/.test(G.$('verTxt').textContent)&&G.$('verTxt').textContent!=='Version navigateur',null,{timeout:10000}).catch(()=>{});
    const vt=await pg.evaluate(()=>G.$('verTxt').textContent);
    ok(/Dernière version : 1\.0\.\d+|Impossible de vérifier/.test(vt),'appui sur Version : recherche de mise à jour',vt);

    // appli Android simulée : démarrage confirmé, réglages remis depuis la copie, erreur de démarrage signalée
    const sh=async bad=>{const q=await ctx.newPage();await q.addInitScript(b=>{if(sessionStorage.getItem('v'))return;sessionStorage.setItem('v','1');const c=window.__c=[];let st=JSON.stringify({cops_name:'Copie'});localStorage.clear();
        window.CopsShell={bootOk(){c.push('ok');},bootFail(){c.push('fail');},loadStore(){return st;},saveStore(j){st=j;c.push('save');}};
        if(b)addEventListener('DOMContentLoaded',()=>{setTimeout(()=>{throw new Error('essai');},0);});},bad);
      await q.goto(URL);await q.waitForFunction(()=>window.CopsBoot&&CopsBoot.booted,null,{timeout:15000});
      const r=await q.evaluate(()=>{const n=localStorage.getItem('cops_name');CopsBoot.save();return {n,c:window.__c.join()};});await q.close();return r;};
    const keep=await pg.evaluate(()=>JSON.stringify(localStorage)),s1=await sh(false),s2=await sh(true);
    await pg.evaluate(j=>{localStorage.clear();const o=JSON.parse(j);for(const k in o)localStorage.setItem(k,o[k]);},keep);
    ok(s1.n==='Copie'&&s1.c==='ok,save'&&s2.c==='fail,save','mise à jour du jeu seul : démarrage confirmé, erreur signalée, copie des réglages',{s1,s2});

    const tu=await pg.evaluate(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));const D=()=>G.Assault.debug;
      G.$('btnTuto').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await w(500);
      const r={s0:G.Tutorial.step,box:G.$('tuto').style.display,map:D().map.id};const b=D().pilots[1].pos,bx=b.x,bz=b.z;
      D().pilots[0].pos.x+=15;await w(1100);r.s1=G.Tutorial.step;
      r.botHeld=Math.hypot(D().pilots[1].pos.x-bx,D().pilots[1].pos.z-bz)<0.5;
      for(let i=0;i<7;i++)G.Tutorial.skip();r.s8=G.Tutorial.step;
      const o=D().outposts[0];D().setOutpost(o,0,o.maxHp||100);await w(1100);r.last=G.Tutorial.step;r.released=!G.Assault.tutoHold;r.done=G.store.get('cops_tuto');
      G.toMenu();await w(300);r.hidden=G.$('tuto').style.display;return r;});
    ok(tu.s0===0&&tu.box==='block'&&tu.map==='secteur'&&tu.s1===1&&tu.botHeld&&tu.s8===8&&tu.last===9&&tu.released&&tu.done==='1'&&tu.hidden==='none','didacticiel',tu);

    const mi=await pg.evaluate(()=>{G.Missions.start();for(let i=0;i<60*20;i++)G.Missions.update(1/60);G.renderer.render(G.Missions.scene,G.camera);const r=!!G.Missions.scene;G.Missions.stop();return r;});
    ok(mi,'Missions');

    // Assaut LAN entre deux onglets (BroadcastChannel)
    const h=await ctx.newPage(),c=await ctx.newPage();watch(h);watch(c);
    for(const q of[h,c]){await q.goto(URL);await q.waitForFunction(()=>window.G&&G.Lobby&&G.ready,null,{timeout:15000});}
    await h.evaluate(()=>G.store.set('cops_map_lan','collines'));
    await h.click('#btnLan');await h.click('#btnHost');
    await c.click('#btnLan');await c.waitForSelector('#rooms .room:not(.off)',{timeout:10000});await c.evaluate(()=>document.querySelector('#rooms .room:not(.off)').click()); // liste redessinée chaque seconde : clic direct
    await h.waitForFunction(()=>!document.getElementById('btnLaunch').classList.contains('off'),null,{timeout:10000});
    await h.click('#btnLaunch');
    await c.waitForFunction(()=>G.Assault.state==='play',null,{timeout:10000});
    await c.evaluate(()=>{const p=G.Assault.debug.pilots[1];p.pos.set(32,0,-65);p.vel.set(0,0,0);});
    // onglet hôte en arrière-plan (images ralenties par le navigateur) : on fait avancer sa simulation à la main
    let hl=null;
    for(let k=0;k<80;k++){hl=await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);const L=G.Assault.debug.city.lifts[0];return [+L.h.toFixed(1),L.target,!!G.Assault.debug.netWait];});
      await c.waitForTimeout(150);if(await c.evaluate(()=>(G.Assault.debug.pilots[1].gy||0)>2))break;}
    const lan=await c.evaluate(()=>({map:G.Assault.map.id,state:G.Assault.state,gy:+(G.Assault.debug.pilots[1].gy||0).toFixed(1),z:+G.Assault.debug.pilots[1].pos.z.toFixed(1)}));
    const hostSees=await h.evaluate(()=>+G.Assault.debug.pilots[1].pos.x.toFixed(0));
    ok(lan.map==='collines'&&lan.state==='play'&&lan.gy>2&&hostSees===32,'Assaut LAN (carte, positions, ascenseur synchronisé)',{lan,hostSees,hl});
    // l'invité voit le robot bleu de l'hôte à taille normale après une transformation aller-retour
    await h.evaluate(()=>{const p=G.Assault.debug.pilots[0];p.transT=0;p.transform(G.Assault.debug.fx);for(let i=0;i<60;i++)G.Assault.update(1/60);p.transT=0;p.transform(G.Assault.debug.fx);for(let i=0;i<60;i++)G.Assault.update(1/60);});
    await c.waitForTimeout(1500);
    const sc=await c.evaluate(()=>{const p=G.Assault.debug.pilots[0];return {m:p.mode,s:+p.r.mech.scale.x.toFixed(2)};});
    ok(sc.m==='mech'&&sc.s===1,'LAN : robot adverse à taille normale après transformation',sc);

    // coupure LAN : pause des deux côtés puis reconnexion automatique de l'invité (même partie)
    await c.evaluate(()=>G.Assault.debug.netLost()); // l'invité perd la connexion (ferme son lien -> l'hôte le voit partir)
    let hostWaited=false,cliWaited=false,back=false;
    for(let k=0;k<60&&!back;k++){const hw=await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);return !!G.Assault.debug.netWait;});
      await c.waitForTimeout(150);const cw=await c.evaluate(()=>!!G.Assault.debug.netWait);hostWaited=hostWaited||hw;cliWaited=cliWaited||cw;back=hostWaited&&cliWaited&&!hw&&!cw;}
    await c.evaluate(()=>{const p=G.Assault.debug.pilots[1];p.pos.set(-20,0,-40);p.vel.set(0,0,0);});
    for(let k=0;k<6;k++){await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);});await c.waitForTimeout(150);}
    const rc={hostWaited,cliWaited,back,hostSees:await h.evaluate(()=>+G.Assault.debug.pilots[1].pos.x.toFixed(0)),states:[await h.evaluate(()=>G.Assault.state),await c.evaluate(()=>G.Assault.state)]};
    ok(rc.back&&rc.hostSees===-20&&rc.states.join()==='play,play','LAN : pause puis reconnexion après coupure',rc);

    // EN LIGNE : vrai serveur relais (server/relay.js) + deux onglets — défi, partie, synchro, coupure/reprise, code
    {const {spawn}=require('child_process');const RP=18000+Math.floor(Math.random()*2000);
     const relay=spawn(process.execPath,[path.join(__dirname,'..','server','relay.js')],{env:Object.assign({},process.env,{PORT:String(RP)}),stdio:'ignore'});
     let stage='0';try{
      await new Promise(r=>setTimeout(r,800));
      for(const q of[h,c])await q.evaluate(()=>{G.Assault.stop();G.Net.close();G.lobbyReset&&G.lobbyReset();G.closeOverlays&&G.closeOverlays();});
      await h.evaluate(()=>{document.getElementById('pseudo').value='Hote';});await c.evaluate(()=>{document.getElementById('pseudo').value='Invite';});
      for(const q of[h,c])await q.evaluate(rp=>{G.Lobby.srv='ws://127.0.0.1:'+rp;G.Lobby.openOnline();},RP);
      stage='1';await h.waitForFunction(()=>[...document.querySelectorAll('#onPlayers .room:not(.off)')].some(b=>b.textContent.includes('Invite')),null,{timeout:8000});
      await h.evaluate(()=>[...document.querySelectorAll('#onPlayers .room:not(.off)')].find(b=>b.textContent.includes('Invite')).click());
      stage='2';await c.waitForSelector('#onYes',{timeout:8000});await c.evaluate(()=>document.getElementById('onYes').dispatchEvent(new Event('pointerdown')));
      stage='3';await h.waitForFunction(()=>/a rejoint/.test(document.getElementById('hostStatus').textContent)&&!document.getElementById('btnLaunch').classList.contains('off'),null,{timeout:8000});
      await h.evaluate(()=>G.store.set('cops_map_lan','secteur'));
      await h.evaluate(()=>document.getElementById('btnLaunch').dispatchEvent(new Event('pointerdown')));
      stage='4';await c.waitForFunction(()=>G.Assault.state==='play',null,{timeout:8000});
      await c.evaluate(()=>{const p=G.Assault.debug.pilots[1];p.pos.set(15,0,-30);p.vel.set(0,0,0);});
      for(let k=0;k<8;k++){stage='5';await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);});await c.waitForTimeout(150);}
      const sees1=await h.evaluate(()=>+G.Assault.debug.pilots[1].pos.x.toFixed(0));
      // coupure de l'invité -> pause des deux côtés -> reconnexion via le serveur
      await c.evaluate(()=>G.Assault.debug.netLost());
      let hw1=false,cw1=false,back=false;
      for(let k=0;k<60&&!back;k++){const hw=await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);return !!G.Assault.debug.netWait;});
        stage='6';await c.waitForTimeout(150);const cw=await c.evaluate(()=>!!G.Assault.debug.netWait);hw1=hw1||hw;cw1=cw1||cw;back=hw1&&cw1&&!hw&&!cw;}
      await c.evaluate(()=>{const p=G.Assault.debug.pilots[1];p.pos.set(-25,0,-30);p.vel.set(0,0,0);});
      for(let k=0;k<8;k++){stage='7';await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);});await c.waitForTimeout(150);}
      const sees2=await h.evaluate(()=>+G.Assault.debug.pilots[1].pos.x.toFixed(0));
      ok(sees1===15&&back&&sees2===-25,'EN LIGNE : défi accepté, partie synchronisée, reprise après coupure',{sees1,hw1,cw1,back,sees2});
      // partie par code
      for(const q of[h,c])await q.evaluate(()=>{G.Assault.stop();G.Net.close();G.lobbyReset&&G.lobbyReset();G.Lobby.openOnline();});
      stage='8';await h.waitForFunction(()=>G.Net.online.connected(),null,{timeout:8000});
      await h.evaluate(()=>{document.getElementById('hostIp').textContent='';document.getElementById('btnOnCreate').dispatchEvent(new Event('pointerdown'));});
      stage='9';const code=await h.waitForFunction(()=>{const m=document.getElementById('hostIp').textContent.match(/[A-Z]{4}/);return m&&m[0];},null,{timeout:8000}).then(x=>x.jsonValue());
      stage='10';await c.waitForFunction(()=>G.Net.online.connected(),null,{timeout:8000});
      await c.evaluate(cd=>{document.getElementById('onCode').value=cd;document.getElementById('btnOnJoin').dispatchEvent(new Event('pointerdown'));},code);
      stage='11';await h.waitForFunction(()=>/a rejoint/.test(document.getElementById('hostStatus').textContent)&&!document.getElementById('btnLaunch').classList.contains('off'),null,{timeout:8000});
      await h.evaluate(()=>document.getElementById('btnLaunch').dispatchEvent(new Event('pointerdown')));
      stage='12';await c.waitForFunction(()=>G.Assault.state==='play',null,{timeout:8000});
      ok(true,'EN LIGNE : partie par code ('+code+')');
      // 3 joueurs : carte divisée en 3 ; un invité coupé ne bloque pas les autres et revient dans sa partie
      const d=await ctx.newPage();watch(d);await d.goto(URL);await d.waitForFunction(()=>window.G&&G.Lobby&&G.ready,null,{timeout:15000});
      for(const q of[h,c])await q.evaluate(()=>{G.Assault.stop();G.Net.close();G.lobbyReset();G.closeOverlays();});
      for(const q of[h,c,d])await q.evaluate(rp=>{G.Lobby.srv='ws://127.0.0.1:'+rp;G.Lobby.openOnline();},RP);
      for(const q of[h,c,d])await q.waitForFunction(()=>G.Net.online.connected(),null,{timeout:8000});
      stage='13';await h.evaluate(()=>{document.getElementById('hostIp').textContent='';document.getElementById('btnOnCreate').dispatchEvent(new Event('pointerdown'));});
      const code3=await h.waitForFunction(()=>{const m=document.getElementById('hostIp').textContent.match(/[A-Z]{4}/);return m&&m[0];},null,{timeout:8000}).then(x=>x.jsonValue());
      for(const q of[c,d]){stage='14';await q.evaluate(cd=>{document.getElementById('onCode').value=cd;document.getElementById('btnOnJoin').dispatchEvent(new Event('pointerdown'));},code3);
        await q.waitForFunction(()=>/Connecté au salon/.test(document.getElementById('joinStatus').textContent),null,{timeout:8000});}
      stage='15';await h.waitForFunction(()=>/^3 joueurs/.test(document.getElementById('hostStatus').textContent),null,{timeout:8000});
      await h.evaluate(()=>document.getElementById('btnLaunch').dispatchEvent(new Event('pointerdown')));
      stage='16';for(const q of[c,d])await q.waitForFunction(()=>G.Assault.state==='play',null,{timeout:12000});
      const adv=async n=>{for(let k=0;k<n;k++){await h.evaluate(()=>{for(let i=0;i<9;i++)G.Assault.update(1/60);});await d.waitForTimeout(150);}};
      await adv(3);await d.evaluate(()=>G.Assault.debug.netLost());
      stage='17';let back3=false,paused=false;for(let k=0;k<60&&!back3;k++){await adv(1);paused=paused||await h.evaluate(()=>!!G.Assault.debug.netWait);back3=await d.evaluate(()=>!G.Assault.debug.netWait);}
      await d.evaluate(()=>{const p=G.Assault.debug.pilots[2];p.pos.set(33,0,-25);p.vel.set(0,0,0);});await adv(8);
      await h.evaluate(()=>{const D=G.Assault.debug;D.pilots[1].inv=0;D.pilots[1].hp=1;D.hurt(D.pilots[1],50,2,'p');});await adv(9);
      const t3={st:await d.evaluate(()=>G.Assault.debug.gs[2].pk),cos:await d.evaluate(()=>G.Assault.debug.pilots[0].cos.l>=1),map:await d.evaluate(()=>G.Assault.map.id),me:[await c.evaluate(()=>G.Assault.debug.myTeam),await d.evaluate(()=>G.Assault.debug.myTeam)],paused,back3,sees:[await h.evaluate(()=>Math.round(G.Assault.debug.pilots[2].pos.x)),await c.evaluate(()=>Math.round(G.Assault.debug.pilots[2].pos.x))]};
      ok(t3.st===1&&t3.cos&&t3.map==='trois'&&t3.me.join()==='1,2'&&!t3.paused&&t3.back3&&t3.sees.every(x=>Math.abs(x-33)<=1),'EN LIGNE à 3 : carte à 3 territoires, coupure sans pause, retour',t3);
      for(const q of[h,c,d])await q.evaluate(()=>{G.Assault.stop();G.Net.close();G.Net.online.disconnect();G.Net.useLan();});
     }catch(e){const dump=q=>q.evaluate(()=>({last:G.Lobby._last,mode:G.Net.mode,conn:G.Net.online.connected(),scr:['lanHome','lanHost','lanJoin','lanOnline'].filter(i=>document.getElementById(i).style.display==='block').join(),hostIp:document.getElementById('hostIp').textContent,hs:document.getElementById('hostStatus').textContent,js:document.getElementById('joinStatus').textContent,err:document.getElementById('onErr').textContent,st:G.Assault.state})).catch(x=>String(x));
       ok(false,'EN LIGNE (étape '+stage+')',{e:String(e&&e.message||e),h:await dump(h),c:await dump(c)});}
     finally{relay.kill();}}

    ok(errors.length===0,'aucune erreur JavaScript',errors.slice(0,5));
  }catch(e){ok(false,'exception',String(e&&e.stack||e));}
  await browser.close();server.close();
  console.log(fails?`\n${fails} test(s) en échec`:'\nTous les tests sont passés');
  process.exit(fails?1:0);
})();
