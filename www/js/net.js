'use strict';
/* Réseau local. Dans l'application : plugin natif « Lan » (TCP + annonces UDP).
   Dans un navigateur : simulation entre onglets via BroadcastChannel (pour les tests). */
(function(){
const PROTO=4;
const isNative=!!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform());
const handlers={message:[],peerJoined:[],peerLeft:[]};
function emit(type,arg){for(const fn of handlers[type])try{fn(arg);}catch(e){console.error(e);}}

let impl;
if(isNative){
  const Lan=Capacitor.registerPlugin('Lan');
  let roomCb=null;
  Lan.addListener('message',ev=>{let obj;try{obj=JSON.parse(ev.data);}catch(e){return;}emit('message',{from:ev.from,msg:obj});});
  Lan.addListener('peerJoined',ev=>emit('peerJoined',ev));
  Lan.addListener('peerLeft',ev=>emit('peerLeft',ev));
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
    else if(m.k==='join'&&hosting&&m.to===me){const id=nextId++;peers.set(m.from,id);ch.postMessage({k:'ack',to:m.from,from:me});emit('peerJoined',{id,ip:'onglet'});}
    else if(m.k==='ack'&&m.to===me&&joinWait){hostId=m.from;joinWait.ok();joinWait=null;}
    else if(m.k==='msg'&&m.to===me){
      let from=hosting?peers.get(m.from):0;if(from===undefined)return;
      let obj;try{obj=JSON.parse(m.data);}catch(err){return;}emit('message',{from,msg:obj});}
    else if(m.k==='bye'&&m.to===me){
      if(hosting){const id=peers.get(m.from);if(id!==undefined){peers.delete(m.from);emit('peerLeft',{id});}}
      else if(m.from===hostId){hostId=null;emit('peerLeft',{id:0});}}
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

G.Net={
  PROTO,isNative,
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
