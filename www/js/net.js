'use strict';
/* Réseau local. Dans l'application : plugin natif « Lan » (TCP + annonces UDP).
   Dans un navigateur : simulation entre onglets via BroadcastChannel (pour les tests). */
(function(){
const PROTO=8,MAXP=4; // joueurs max par partie
const isNative=!!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform());
const handlers={message:[],peerJoined:[],peerLeft:[],lobby:[],invite:[],declined:[],cancelled:[],room:[],status:[]};
function emit(type,arg){for(const fn of handlers[type])try{fn(arg);}catch(e){console.error(e);}}

// chaque transport n'émet que s'il est actif (évite qu'un reste de session LAN perturbe le mode en ligne, et inversement)
const emitL=(t,a)=>{if(!G.Net||G.Net.mode==='lan')emit(t,a);};
let impl;
if(isNative){
  const Lan=Capacitor.registerPlugin('Lan');
  let roomCb=null;
  Lan.addListener('message',ev=>{let obj;try{obj=JSON.parse(ev.data);}catch(e){return;}emitL('message',{from:ev.from,msg:obj});});
  Lan.addListener('peerJoined',ev=>emitL('peerJoined',ev));
  Lan.addListener('peerLeft',ev=>emitL('peerLeft',ev));
  Lan.addListener('room',ev=>{if(roomCb)roomCb(ev);});
  impl={
    host:name=>Lan.host({name,protocol:PROTO}),
    discover:async cb=>{roomCb=cb;await Lan.discover();},
    stopDiscover:async()=>{roomCb=null;try{await Lan.stopDiscover();}catch(e){}},
    join:(ip,port)=>Lan.join({ip,port}),
    sendRaw:(data,to)=>{Lan.send(to===undefined?{data}:{data,to}).catch(()=>{});},
    kick:id=>Lan.kick({id}).catch(()=>{}),
    close:()=>Lan.close().catch(()=>{}),
    info:()=>Lan.info()
  };
}else{
  const ch=('BroadcastChannel' in window)?new BroadcastChannel('cops-lan'):null;
  const me='t'+Math.random().toString(36).slice(2,8);
  let hosting=null,hostId=null,annT=null,roomCb=null,joinWait=null,peers=new Map(),nextId=1;
  if(ch)ch.onmessage=e=>{
    const m=e.data;
    if(m.k==='ann'&&roomCb)roomCb({name:m.name,ip:'onglet',port:m.from,n:m.n,v:m.v});
    else if(m.k==='join'&&hosting&&m.to===me){const id=nextId++;peers.set(m.from,id);ch.postMessage({k:'ack',to:m.from,from:me});emitL('peerJoined',{id,ip:'onglet'});}
    else if(m.k==='ack'&&m.to===me&&joinWait){hostId=m.from;joinWait.ok();joinWait=null;}
    else if(m.k==='msg'&&m.to===me){
      let from=hosting?peers.get(m.from):0;if(from===undefined)return;
      let obj;try{obj=JSON.parse(m.data);}catch(err){return;}emitL('message',{from,msg:obj});}
    else if(m.k==='bye'&&m.to===me){
      if(hosting){const id=peers.get(m.from);if(id!==undefined){peers.delete(m.from);emitL('peerLeft',{id});}}
      else if(m.from===hostId){hostId=null;emitL('peerLeft',{id:0});}}
  };
  const idOf=n=>{for(const[k,v]of peers)if(v===n)return k;return null;};
  impl={
    host:async name=>{if(!ch)throw new Error('Navigateur non compatible');hosting=name;clearInterval(annT);
      const ann=()=>ch.postMessage({k:'ann',from:me,name,n:peers.size+1,v:PROTO});ann();annT=setInterval(ann,1000);return {ip:'onglet',port:me};},
    discover:async cb=>{roomCb=cb;},
    stopDiscover:async()=>{roomCb=null;},
    join:(ip,port)=>new Promise((ok,ko)=>{if(!ch)return ko(new Error('Navigateur non compatible'));joinWait={ok};ch.postMessage({k:'join',from:me,to:port});setTimeout(()=>{if(joinWait){joinWait=null;ko(new Error('Pas de réponse'));}},3000);}),
    sendRaw:(data,to)=>{if(!ch)return;
      if(hosting){for(const[k,v]of peers)if(to===undefined||to===v)ch.postMessage({k:'msg',from:me,to:k,data});}
      else if(hostId)ch.postMessage({k:'msg',from:me,to:hostId,data});},
    kick:id=>{const k=idOf(id);if(k){ch.postMessage({k:'bye',from:me,to:k});peers.delete(k);}},
    close:async()=>{clearInterval(annT);
      if(ch){if(hosting)for(const k of peers.keys())ch.postMessage({k:'bye',from:me,to:k});else if(hostId)ch.postMessage({k:'bye',from:me,to:hostId});}
      hosting=null;hostId=null;peers.clear();roomCb=null;},
    info:async()=>({ip:'onglet',hosting:!!hosting,peers:peers.size})
  };
  addEventListener('pagehide',()=>impl.close());
}

/* ---------- en ligne : serveur relais (WebSocket), même interface que le LAN ----------
   join(ip,port) : port = code de la partie. L'hôte se reconnecte seul après une coupure (clé de partie). */
const lanImpl=impl;
const emitO=(t,a)=>{if(G.Net&&G.Net.mode==='online')emit(t,a);};
function makeOnline(){
  let ws=null,url='',name='',room=null,role=null,key=null,peers=new Set(),wantOpen=false,retryT=null,ready=null,pend=null,myId=null;
  const send=o=>{if(ws&&ws.readyState===1){ws.send(JSON.stringify(o));return true;}return false;};
  let readyOk=null;
  const waitReady=()=>{if(myId!==null)return Promise.resolve();if(ready)return ready;
    ready=new Promise((ok,ko)=>{const t=setTimeout(()=>{ready=null;readyOk=null;ko(new Error('Serveur injoignable'));},6000);readyOk=()=>{clearTimeout(t);ready=null;readyOk=null;ok();};});
    open();return ready;};
  function open(){
    if(ws&&ws.readyState<=1)return;clearTimeout(retryT);
    try{ws=new WebSocket(url);}catch(e){emitO('status',{ok:false,err:'Adresse du serveur invalide'});return;}
    ws.onopen=()=>{send({t:'hi',name,v:PROTO});if(room&&role==='host')send({t:'rehost',code:room,key});};
    ws.onmessage=e=>{let m;try{m=JSON.parse(e.data);}catch(err){return;}handle(m);};
    ws.onclose=()=>{const had=myId!==null;ws=null;myId=null;ready=null;
      if(had)emitO('status',{ok:false});
      if(room){if(role==='host'){for(const id of[...peers])emitO('peerLeft',{id});peers.clear();}else if(role==='client')emitO('peerLeft',{id:0});}
      if(wantOpen)retryT=setTimeout(open,2000);};
  }
  function handle(m){
    if(m.t==='you'){myId=m.id;emitO('status',{ok:true,id:m.id});if(readyOk)readyOk();}
    else if(m.t==='list')emitO('lobby',{you:m.you,players:m.players});
    else if(m.t==='invite')emitO('invite',{id:m.from,name:m.name,v:m.v});
    else if(m.t==='declined')emitO('declined',{name:m.name});
    else if(m.t==='cancelled')emitO('cancelled',{id:m.from});
    else if(m.t==='room'){room=m.code;role=m.role;if(m.key)key=m.key;emitO('room',{code:m.code,role:m.role,peer:m.peer,back:!!m.back});if(pend){pend.ok({ip:'en ligne',port:m.code,code:m.code});pend=null;}}
    else if(m.t==='peer'){peers.add(m.id);emitO('peerJoined',{id:m.id,ip:'en ligne',name:m.name});}
    else if(m.t==='gone'){if(m.code&&m.code!==room)return; // concerne une ancienne partie
      if(role==='host'){peers.delete(m.id);emitO('peerLeft',{id:m.id});}else{emitO('peerLeft',{id:0});}}
    else if(m.t==='msg'){let obj;try{obj=JSON.parse(m.d);}catch(e){return;}emitO('message',{from:role==='host'?m.from:0,msg:obj});}
    else if(m.t==='err'){if(pend){pend.ko(new Error(m.msg));pend=null;}emitO('status',{ok:!!ws,err:m.msg});}
  }
  const request=obj=>waitReady().then(()=>new Promise((ok,ko)=>{pend={ok,ko};send(obj);setTimeout(()=>{if(pend){pend=null;ko(new Error('Pas de réponse du serveur'));}},6000);}));
  return {
    connect(u,n){url=u;name=n;wantOpen=true;return waitReady();},
    disconnect(){wantOpen=false;room=null;role=null;clearTimeout(retryT);if(ws)ws.close();ws=null;},
    connected:()=>myId!==null,
    setName(n){name=n;send({t:'name',name:n});},
    invite:id=>send({t:'invite',to:id}),
    answer:(id,ok)=>send({t:'answer',to:id,ok}),
    cancel:id=>send({t:'cancel',to:id}),
    // interface commune avec le LAN
    host:()=>request({t:'create',max:MAXP}),
    discover:async()=>{},stopDiscover:async()=>{},
    join:(ip,code)=>request({t:'join',code:String(code)}),
    sendRaw:(data,to)=>{send(to===undefined?{t:'msg',d:data}:{t:'msg',d:data,to});},
    kick:id=>send({t:'kick',id}),
    close:async()=>{if(room)send({t:'leave'});room=null;role=null;peers.clear();},
    info:async()=>({ip:'en ligne',hosting:role==='host',code:room})
  };
}
const online=makeOnline();

G.Net={
  PROTO,MAXP,isNative,online,
  get mode(){return impl===online?'online':'lan';},
  useOnline(){impl=online;},
  useLan(){impl=lanImpl;},
  on(type,fn){handlers[type].push(fn);return()=>{const a=handlers[type],i=a.indexOf(fn);if(i>=0)a.splice(i,1);};},
  host:name=>impl.host(name),
  discover:cb=>impl.discover(cb),
  stopDiscover:()=>impl.stopDiscover(),
  join:(ip,port)=>impl.join(ip,port),
  send(obj,to){impl.sendRaw(JSON.stringify(obj),to);},
  kick:id=>impl.kick(id),
  close:()=>impl.close(),
  info:()=>impl.info()
};
})();
