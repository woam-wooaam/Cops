'use strict';
/* Salons en réseau local : créer, lister, rejoindre, lancer. */
(function(){
const {$}=G;
const PORT=47800;
const L={mode:null,opp:null,hostName:'',rooms:new Map(),listT:null,joinTimer:null};
const pseudo=$('pseudo');
if(!G.store.get('cops_name',''))G.store.set('cops_name','Pilote-'+Math.floor(100+Math.random()*900));
pseudo.value=G.store.get('cops_name','Pilote');
/* pseudo : modifiable depuis le menu principal (bouton 👤) ou l'écran LAN ; prévient le serveur en ligne */
G.setName=n=>{n=String(n||'').replace(/[<>\u0000-\u001f]/g,'').trim().slice(0,16)||'Pilote';G.store.set('cops_name',n);pseudo.value=n;
  const b=$('btnName');if(b)b.textContent='👤 '+n;try{if(G.Net.online.connected())G.Net.online.setName(n);}catch(e){}return n;};
pseudo.addEventListener('change',()=>G.setName(pseudo.value));
G.setName(pseudo.value);
const myName=()=>(pseudo.value.trim().slice(0,16)||'Pilote');
function show(id){['lanHome','lanHost','lanJoin','lanOnline'].forEach(s=>$(s).style.display=s===id?'block':'none');}
function err(t){$('lanErr').textContent=t||'';}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

G.Lobby={
  open(){
    G.Net.useLan();title('ASSAUT LAN');
    $('menu').style.display='none';$('lanOv').style.display='flex';show('lanHome');err('');
    $('lanMode').textContent=G.Net.isNative?'Les deux téléphones doivent être sur le même wifi (ou l\'un en point d\'accès).':'Mode test navigateur : ouvre ce jeu dans un deuxième onglet pour jouer contre toi-même.';
    startDiscovery();
  },
  close(){stopDiscovery();$('lanOv').style.display='none';},
  backToRoom(){ // après une partie, l'invité attend la revanche
  }
};
function startDiscovery(){
  L.rooms.clear();renderRooms();
  G.Net.discover(r=>{L.rooms.set(r.ip+':'+r.port,Object.assign({seen:performance.now()},r));}).catch(e=>err(e.message||String(e)));
  clearInterval(L.listT);L.listT=setInterval(renderRooms,1000);
}
function stopDiscovery(){clearInterval(L.listT);L.listT=null;G.Net.stopDiscover();}
function renderRooms(){
  const now=performance.now(),list=$('rooms');
  for(const[k,r]of L.rooms)if(now-r.seen>3500)L.rooms.delete(k);
  if(!L.rooms.size){list.innerHTML='<div class="empty">Recherche des salons…</div>';return;}
  list.innerHTML=[...L.rooms.values()].map(r=>{
    const full=r.n>=2,bad=r.v&&r.v!==G.Net.PROTO;
    return `<button class="room${full||bad?' off':''}" data-k="${esc(r.ip+':'+r.port)}"><b>${esc(r.name)}</b><span>${bad?'version différente':full?'complet':'1 / 2 joueurs'}</span></button>`;}).join('');
  list.querySelectorAll('.room').forEach(b=>b.addEventListener('click',()=>{const r=L.rooms.get(b.dataset.k);if(r&&!b.classList.contains('off'))join(r.ip,r.port,r.name);}));
}
async function host(){
  err('');stopDiscovery();
  try{
    const res=await G.Net.host(myName());
    L.mode='host';L.opp=null;show('lanHost');
    $('hostName').textContent=myName();
    $('hostIp').textContent=G.Net.isNative?`Adresse : ${res.ip||'?'} — port ${res.port}`:'Salon visible dans les autres onglets';
    updateHost();
  }catch(e){err(e.message||String(e));startDiscovery();}
}
const hostMap=G.mapPicker('hostMaps','cops_map_lan',m=>{if(L.mode==='host'&&L.opp)G.Net.send({t:'map',map:m,game:hostGame()},L.opp.id);}),
  hostGame=G.gamePicker('hostGames','cops_game_lan',g=>{if(L.mode==='host'&&L.opp)G.Net.send({t:'map',map:hostMap(),game:g},L.opp.id);});
const hostUpg=()=>true; // améliorations toujours actives
const mapName=id=>(G.Maps[id]||G.Maps.secteur).name;
function updateHost(){
  $('hostStatus').innerHTML=L.opp?`<b>${esc(L.opp.name)}</b> a rejoint le salon.`:'En attente d\'un adversaire…';
  $('btnLaunch').classList.toggle('off',!L.opp);
}
async function join(ip,port,name){
  err('');stopDiscovery();$('joinStatus').textContent='Connexion…';show('lanJoin');
  try{
    await G.Net.join(ip,port);
    L.mode='client';L.hostName=name||ip;L.ip=ip;L.port=port;
    G.Net.send({t:'hello',name:myName(),v:G.Net.PROTO,load:G.loadout(0)});
    clearTimeout(L.joinTimer);L.joinTimer=setTimeout(()=>{if(L.mode==='client'&&!L.welcomed){fail('L\'hôte ne répond pas.');}},5000);
    L.welcomed=false;
  }catch(e){fail(e.message||String(e));}
}
function showJoin(){$('joinStatus').innerHTML=`Connecté au salon de <b>${esc(L.hostName)}</b>.<br>Mode : <b>${esc(((G.GAMES.find(g=>g.id===L.game)||G.GAMES[0]).name).toLowerCase())}</b> · carte : <b>${esc(mapName(L.map))}</b> · améliorations : <b>${L.upg===false?'non':'oui'}</b><br>En attente du lancement…`;}
function fail(msg){L.mode=null;G.Net.close();goHome();if(online())onErr(msg);else err(msg);}
function leaveLobby(){L.mode=null;L.opp=null;G.Net.close();}

G.Net.on('peerJoined',ev=>{});
G.Net.on('message',({from,msg})=>{
  if(L.mode==='host'){
    if(msg.t==='hello'){
      if(L.opp&&L.opp.id!==from){G.Net.send({t:'full'},from);setTimeout(()=>G.Net.kick(from),300);return;}
      if(msg.v!==G.Net.PROTO){G.Net.send({t:'bad'},from);setTimeout(()=>G.Net.kick(from),300);return;}
      const ld=msg.load||{};L.opp={id:from,name:String(msg.name||'Adversaire').slice(0,16),load:{pri:G.WEAP[ld.pri]?ld.pri:'mg',sec:G.SEC[ld.sec]?ld.sec:'missile'}};
      G.Net.send({t:'welcome',name:myName(),map:hostMap(),game:hostGame(),upg:hostUpg()},from);updateHost();G.sfx.capture();
    }
  }else if(L.mode==='client'){
    if(msg.t==='welcome'){L.welcomed=true;clearTimeout(L.joinTimer);L.hostName=String(msg.name||L.hostName).slice(0,16);L.map=msg.map;L.game=msg.game;L.upg=msg.upg!==false;showJoin();G.sfx.capture();}
    else if(msg.t==='map'){L.map=msg.map;L.game=msg.game;if(msg.upg!==undefined)L.upg=msg.upg;showJoin();}
    else if(msg.t==='full')fail('Ce salon est complet.');
    else if(msg.t==='bad')fail('Versions différentes : mettez les deux téléphones à jour.');
    else if(msg.t==='start'){G.closeOverlays();G.Lobby.close();G.Assault.start('client',myName(),L.hostName,null,msg.map,[null,G.loadout(0)],{upg:msg.upg!==false,sid:msg.sid,game:msg.game});}
  }
});
G.Net.on('peerLeft',ev=>{
  if(L.mode==='host'&&L.opp&&ev.id===L.opp.id){
    if(G.Assault.state!=='off')return; // partie en cours : on garde l'adversaire pour sa reconnexion
    L.opp=null;
    if(G.Assault.state==='off')updateHost();
  }else if(L.mode==='client'&&G.Assault.state==='off'){fail('L\'hôte a fermé le salon.');}
});
G.btn('btnHost',()=>host());
G.btn('btnJoinIp',()=>{const ip=$('joinIp').value.trim();if(!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)){err('Adresse IP invalide (ex. 192.168.1.23).');return;}join(ip,PORT,ip);});
G.btn('btnLaunch',()=>{
  G.Lobby._last={opp:!!L.opp,mode:L.mode,net:G.Net.mode}; // diagnostic (tests)
  if(!L.opp)return;
  const m=hostMap(),g=hostGame(),sid=1+(Math.random()*2e9|0);G.Net.send({t:'start',map:m,game:g,upg:hostUpg(),sid},L.opp.id);G.Lobby.close();
  G.Assault.setPeer(L.opp.id);G.Assault.start('host',myName(),L.opp.name,null,m,[G.loadout(0),L.opp.load],{upg:hostUpg(),sid,game:g});
});
G.btn('btnHostCancel',()=>{leaveLobby();goHome();});
G.btn('btnJoinCancel',()=>{leaveLobby();goHome();});
G.btn('btnLanBack',()=>{leaveLobby();G.Lobby.close();G.toMenu();});
G.lobbyReset=()=>{L.mode=null;L.opp=null;};
G.lobbyRepeer=id=>{if(L.opp)L.opp.id=id;};

/* ---------- EN LIGNE (serveur relais) : joueurs connectés + défi, ou code de partie ---------- */
const online=()=>G.Net.mode==='online';
function title(t){const h=$('lanOv').querySelector('.h2');if(h)h.textContent=t;}
function goHome(){if(online())show('lanOnline');else{show('lanHome');startDiscovery();}}
function onErr(t){$('onErr').textContent=t||'';}
function onStatus(t){$('onStatus').textContent=t||'';}
// Serveur relais intégré au jeu, jamais affiché (server/README.md). Les tests le remplacent par un relais local.
G.Lobby.srv='wss://cops-woam.duckdns.org:30443';
G.Lobby.openOnline=function(){
  G.Net.useOnline();title('ASSAUT EN LIGNE');stopDiscovery();
  $('menu').style.display='none';$('lanOv').style.display='flex';show('lanOnline');onErr('');$('onInvite').innerHTML='';
  $('lanMode').textContent='Par internet (4G ou wifi).';
  $('onPlayers').innerHTML='';$('hostIp').textContent='';$('btnLaunch').classList.add('off');
  connectSrv();
};
function connectSrv(){
  onErr('');onStatus('Connexion au serveur…');
  G.Net.online.connect(G.Lobby.srv,myName()).then(()=>onStatus(`Connecté en tant que ${myName()}.`)).catch(e=>{onStatus('');onErr(e.message||String(e));});
}
G.btn('btnOnBack',()=>{leaveLobby();G.Net.online.disconnect();G.Net.useLan();G.Lobby.close();G.toMenu();});
G.btn('btnOnCreate',()=>{onErr('');G.Net.host(myName()).catch(e=>onErr(e.message||String(e)));});
G.btn('btnOnJoin',()=>{const c=$('onCode').value.trim().toUpperCase();if(!/^[A-Z]{4}$/.test(c)){onErr('Le code fait 4 lettres.');return;}onErr('');G.Net.join('online',c).catch(e=>onErr(e.message||String(e)));});
G.Net.on('status',st=>{if(!online()||$('lanOv').style.display==='none')return;
  if(st.err)onErr(st.err);else if(st.ok){onErr('');onStatus(`Connecté en tant que ${myName()}.`);}else onStatus('Serveur injoignable — nouvelle tentative…');});
G.Net.on('lobby',({you,players})=>{
  const list=players.filter(p=>p.id!==you),el=$('onPlayers');
  if(!list.length){el.innerHTML='<div class="empty">Personne d\'autre en ligne pour l\'instant.</div>';return;}
  el.innerHTML=list.map(p=>{const bad=p.v&&p.v!==G.Net.PROTO;
    return `<button class="room${p.busy||bad?' off':''}" data-id="${p.id}" data-n="${esc(p.name)}"><b>${esc(p.name)}</b><span>${bad?'version différente':p.busy?'en partie':'DÉFIER'}</span></button>`;}).join('');
  el.querySelectorAll('.room:not(.off)').forEach(b=>b.addEventListener('click',()=>{G.Net.online.invite(+b.dataset.id);onErr('');onStatus(`Défi envoyé à ${b.dataset.n}… en attente de sa réponse.`);}));
});
G.Net.on('invite',inv=>{
  const box=$('onInvite');box.innerHTML=`<div class="room"><b>${esc(inv.name)} te défie !</b><span><button class="go" id="onYes">ACCEPTER</button> <button class="go alt" id="onNo">REFUSER</button></span></div>`;G.sfx.capture();
  G.btn('onYes',()=>{box.innerHTML='';G.Net.online.answer(inv.id,true);});G.btn('onNo',()=>{box.innerHTML='';G.Net.online.answer(inv.id,false);});
});
G.Net.on('cancelled',()=>{$('onInvite').innerHTML='';});
G.Net.on('declined',d=>{onStatus('');onErr(`${d.name} a refusé le défi.`);});
G.Net.on('room',r=>{
  if(G.Assault.state!=='off')return; // reconnexion pendant une partie : gérée par le jeu
  if(r.role==='host'){
    L.mode='host';L.opp=null;show('lanHost');$('hostName').textContent=myName();
    $('hostIp').innerHTML=`Code de la partie : <b style="font-size:1.4em;letter-spacing:.15em">${esc(r.code)}</b>`;updateHost();
  }else{
    L.mode='client';L.hostName=r.peer||'Hôte';L.ip='online';L.port=r.code;L.welcomed=false;show('lanJoin');$('joinStatus').textContent='Connexion…';
    G.Net.send({t:'hello',name:myName(),v:G.Net.PROTO,load:G.loadout(0)});
    clearTimeout(L.joinTimer);L.joinTimer=setTimeout(()=>{if(L.mode==='client'&&!L.welcomed)fail('L\'hôte ne répond pas.');},6000);
  }
});
// reconnexion de l'invité à la même partie (appelée toutes les 2 s pendant l'attente)
let rejoining=false;
G.Lobby.rejoin=async sid=>{if(rejoining||!L.ip)return;rejoining=true;
  try{try{await G.Net.close();}catch(e){}await G.Net.join(L.ip,L.port);L.mode='client';G.Net.send({t:'rehello',sid,v:G.Net.PROTO});}catch(e){}finally{rejoining=false;}};
})();
