'use strict';
/* Noyau partagé : moteur 3D, matériaux, ville, effets, audio, contrôles, robot du joueur. */
(function(){
const G=window.G={};
const $=G.$=id=>document.getElementById(id);
const TAU=G.TAU=Math.PI*2;
const R=G.R=(a,b)=>a+(b-a)*Math.random();
const clamp=G.clamp=(v,a,b)=>v<a?a:v>b?b:v;
const angDiff=G.angDiff=(a,b)=>{let d=b-a;while(d>Math.PI)d-=TAU;while(d<-Math.PI)d+=TAU;return d;};
/* Math.hypot natif crée une liste d'arguments à chaque appel : version 2-3 nombres sans allocation */
{const H=Math.hypot;Math.hypot=(a,b,c,d)=>d!==undefined?H(a,b,c,d):Math.sqrt(a*a+(b===undefined?0:b*b)+(c===undefined?0:c*c));}
const angLerp=G.angLerp=(a,b,t)=>a+angDiff(a,b)*Math.min(1,t);
G.rng=function(seed){let a=seed|0;return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};};
G.store={get(k,d){try{const v=localStorage.getItem(k);return v===null?d:v;}catch(e){return d;}},set(k,v){try{localStorage.setItem(k,String(v));}catch(e){}}};

/* ---------- qualité graphique ---------- */
/* appareil modeste (peu de mémoire / de cœurs, carte graphique ancienne, pas de WebGL) : graphismes simples par défaut
   tant que le joueur n'a pas choisi lui-même dans le menu */
G.weak=(()=>{try{const mem=navigator.deviceMemory||4,cores=navigator.hardwareConcurrency||4;
  const c=document.createElement('canvas'),gl=c.getContext('webgl');if(!gl)return true;
  const e=gl.getExtension('WEBGL_debug_renderer_info'),gpu=String(e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER));
  const lc=gl.getExtension('WEBGL_lose_context');if(lc)lc.loseContext();G.gpuName=gpu;
  const oldGpu=/Mali-(4\d\d|T[67]\d\d|G(31|51|52))|Adreno \(TM\) ([2-4]\d\d|50\d|51\d)|PowerVR|SGX|Tegra [234]\b|Vivante|VideoCore|GC\d{3,4}|SwiftShader|llvmpipe/i.test(gpu);
  return mem<=2||(cores<=4&&mem<=3)||oldGpu;}catch(err){return false;}})();
G.hi=G.store.get('cops_gfx',G.weak?'lo':'hi')!=='lo';
/* style cartoon : toutes les matières « Lambert » deviennent des matières à aplats (3 tons) */
const toonGrad=(()=>{const t=new THREE.DataTexture(new Uint8Array([155,215,255]),3,1,THREE.LuminanceFormat);t.minFilter=t.magFilter=THREE.NearestFilter;t.generateMipmaps=false;t.needsUpdate=true;return t;})();
THREE.MeshLambertMaterial=function(p){const m=new THREE.MeshToonMaterial(p);m.gradientMap=toonGrad;return m;};
/* ---------- moteur ---------- */
const renderer=G.renderer=new THREE.WebGLRenderer({canvas:$('game'),antialias:!G.hi,powerPreference:'high-performance'});
renderer.info.autoReset=false; // remis à zéro une fois par image (plusieurs rendus : scène + post-traitement)
G.shadows=G.hi;renderer.shadowMap.enabled=G.shadows;renderer.shadowMap.type=THREE.PCFShadowMap;
/* ombres portées : la lumière suit la zone visible ; ombres projetées et reçues selon le type d'objet */
G.sunFollow=function(scene,x,z,wide){const s=scene&&scene.userData.sun;if(!s||!G.shadows)return;if(s.castShadow===G.fxLow)s.castShadow=!G.fxLow; // appareil lent : ombres coupées
  s.position.set(x-18,80,z+22);s.target.position.set(x,0,z);const sc=s.shadow.camera,e=wide?70:48;if(sc.right!==e){sc.left=sc.bottom=-e;sc.right=sc.top=e;sc.updateProjectionMatrix();}};
G.shadowify=function(root,castOnly){if(!G.shadows)return;root.traverse(o=>{if(!o.isMesh)return;
  {let q=o;while(q&&!q.userData.noCast)q=q.parent;if(q){o.castShadow=false;o.receiveShadow=true;return;}} // noCast : pas d'ombre projetée (tourelles : ombre ronde au sol)
  if(!castOnly){let q=o;while(q&&!q.userData.castOnly)q=q.parent;if(q){o.castShadow=true;return;}}const m=Array.isArray(o.material)?o.material[0]:o.material;
  if(!m||m.transparent||m.isMeshBasicMaterial&&!o.userData.cast)return;
  if(m.userData.ground||m.userData.order){o.receiveShadow=true;return;}o.castShadow=true;o.receiveShadow=!castOnly;});};
const camera=G.camera=new THREE.PerspectiveCamera(48,1,4,240);
/* surfaces posées au sol (routes, dalles, anneaux) : dessinées devant le sol pour éviter le scintillement */
G.decal=(m,k)=>{m.depthTest=false;m.depthWrite=false;m.userData.order=k||1;return m;};
G.groundMat=m=>{m.userData.ground=true;return m;};
/* surface au sol posée sur un relief : testée en profondeur (sinon le relief, dessiné après, la masquerait) */
const rcache=new Map();
G.raised=m=>{if(!m||!m.userData||!m.userData.order)return m;if(!rcache.has(m)){const c=m.clone();c.depthTest=true;c.depthWrite=false;c.polygonOffset=true;c.polygonOffsetFactor=-2;c.polygonOffsetUnits=-4;c.userData={};rcache.set(m,c);}return rcache.get(m);};
G.raise=o=>o.traverse(x=>{if(x.isMesh&&x.material&&!Array.isArray(x.material)&&x.material.userData&&x.material.userData.order){x.material=G.raised(x.material);x.renderOrder=1;}});
/* ordre de dessin fixe : sol, puis surfaces au sol par couche, puis tout le reste (pas de conflit de profondeur) */
G.applyOrder=function(scene){scene.traverse(o=>{if(!o.isMesh)return;const m=o.material;if(!m||!m.userData)return;
  if(m.userData.ground)o.renderOrder=-40;else if(m.userData.order)o.renderOrder=-20+m.userData.order;});};
/* ---------- post-traitement cartoon : contours noirs (écarts de profondeur), saturation, vignette ---------- */
G.post=null;
(function(){
  const gl2=renderer.capabilities.isWebGL2;if(!G.hi||!(gl2||renderer.extensions.get('WEBGL_depth_texture')))return;
  const rt=new THREE.WebGLRenderTarget(4,4,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat});
  rt.depthTexture=new THREE.DepthTexture(4,4);rt.depthTexture.type=THREE.UnsignedIntType;
  const mat=new THREE.ShaderMaterial({uniforms:{tC:{value:rt.texture},tD:{value:rt.depthTexture},px:{value:new THREE.Vector2()},cn:{value:4},cf:{value:240}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`uniform sampler2D tC,tD;uniform vec2 px;uniform float cn,cf;varying vec2 vUv;
      float L(vec2 o){float z=texture2D(tD,vUv+o).r*2.-1.;return 2.*cn*cf/(cf+cn-z*(cf-cn));}
      void main(){vec3 c=texture2D(tC,vUv).rgb;float d=L(vec2(0.));
        float e=max(max(L(vec2(px.x,0.))-d,L(vec2(-px.x,0.))-d),max(L(vec2(0.,px.y))-d,L(vec2(0.,-px.y))-d))/d;
        float edge=smoothstep(0.035,0.09,e);
        c=c*1.03;float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,1.3);c=(c-.5)*1.05+.5;
        c=mix(c,vec3(.07,.05,.12),edge*.9);
        vec2 q=vUv-.5;c*=1.-dot(q,q)*.45;
        gl_FragColor=vec4(c,1.);}`,depthTest:false,depthWrite:false});
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat),qs=new THREE.Scene(),qc=new THREE.OrthographicCamera(-1,1,1,-1,0,1);quad.frustumCulled=false;qs.add(quad);
  // anticrénelage FXAA (passe finale, après les contours) : adoucit les bords en escalier ; sauté si la qualité adaptative est en mode allégé
  const rt2=new THREE.WebGLRenderTarget(4,4,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,depthBuffer:false});
  const fx=new THREE.ShaderMaterial({uniforms:{tI:{value:rt2.texture},px:{value:new THREE.Vector2()}},vertexShader:mat.vertexShader,
    fragmentShader:`uniform sampler2D tI;uniform vec2 px;varying vec2 vUv;
      void main(){const vec3 W=vec3(.299,.587,.114);
        vec3 nw=texture2D(tI,vUv-px).rgb,ne=texture2D(tI,vUv+vec2(px.x,-px.y)).rgb,sw=texture2D(tI,vUv+vec2(-px.x,px.y)).rgb,se=texture2D(tI,vUv+px).rgb,m=texture2D(tI,vUv).rgb;
        float lnw=dot(nw,W),lne=dot(ne,W),lsw=dot(sw,W),lse=dot(se,W),lm=dot(m,W);
        float lmin=min(lm,min(min(lnw,lne),min(lsw,lse))),lmax=max(lm,max(max(lnw,lne),max(lsw,lse)));
        vec2 d=vec2(-((lnw+lne)-(lsw+lse)),(lnw+lsw)-(lne+lse));
        float red=max((lnw+lne+lsw+lse)*.03125,1./128.);float rcp=1./(min(abs(d.x),abs(d.y))+red);
        d=clamp(d*rcp,-8.,8.)*px;
        vec3 a=.5*(texture2D(tI,vUv+d*(1./3.-.5)).rgb+texture2D(tI,vUv+d*(2./3.-.5)).rgb);
        vec3 b=a*.5+.25*(texture2D(tI,vUv-d*.5).rgb+texture2D(tI,vUv+d*.5).rgb);
        float lb=dot(b,W);gl_FragColor=vec4((lb<lmin||lb>lmax)?a:b,1.);}`,depthTest:false,depthWrite:false});
  const fq=new THREE.Mesh(quad.geometry,fx),fs=new THREE.Scene();fq.frustumCulled=false;fs.add(fq);
  const size=new THREE.Vector2();
  G.postSize=()=>{renderer.getDrawingBufferSize(size);rt.setSize(size.x,size.y);rt2.setSize(size.x,size.y);mat.uniforms.px.value.set(1.4/size.x,1.4/size.y);fx.uniforms.px.value.set(1/size.x,1/size.y);};
  G.post={rt,
    begin(){G.postSize&&rt.width<8&&G.postSize();renderer.setRenderTarget(rt);rt.scissorTest=false;rt.viewport.set(0,0,rt.width,rt.height);renderer.clear();},
    end(){if(G.fxLow){renderer.setRenderTarget(null);renderer.render(qs,qc);return;}
      renderer.setRenderTarget(rt2);renderer.render(qs,qc);renderer.setRenderTarget(null);renderer.render(fs,qc);}};
})();
/* zone de rendu (écran partagé) : fonctionne à l'écran comme dans la cible du post-traitement */
G.view=function(x,y,w,h){const t=renderer.getRenderTarget();
  if(t){const k=t.width/innerWidth;t.viewport.set(x*k,y*k,w*k,h*k);t.scissor.set(x*k,y*k,w*k,h*k);t.scissorTest=true;renderer.setRenderTarget(t);} // re-sélection : Three.js ne relit viewport/scissor qu'ici (sans ombres, l'écran partagé n'était jamais découpé)
  else{renderer.setViewport(x,y,w,h);renderer.setScissor(x,y,w,h);renderer.setScissorTest(true);}};
G.viewReset=function(){const t=renderer.getRenderTarget();if(t){t.viewport.set(0,0,t.width,t.height);t.scissorTest=false;renderer.setRenderTarget(t);}renderer.setScissorTest(false);renderer.setViewport(0,0,innerWidth,innerHeight);};
G.camOff={y:40,z:25};
G.resize=function(){
  const w=innerWidth,h=innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,(G.hi?820:520)/Math.min(w,h))*(G.resScale||1));G.postSize&&G.postSize();
  renderer.setSize(w,h);camera.aspect=w/h;
  const portrait=h>w;camera.fov=portrait?66:48;G.camOff=portrait?{y:46,z:28}:{y:40,z:25};
  camera.updateProjectionMatrix();
};
addEventListener('resize',G.resize);G.resize();
G.newScene=function(sky){
  const s=new THREE.Scene();s.fog=new THREE.Fog(sky,70,170);
  const c=new THREE.Color(sky),top='#'+c.clone().lerp(new THREE.Color(0x3a6ad8),0.5).getHexString(),hor='#'+c.clone().lerp(new THREE.Color(0xfff0d8),0.45).getHexString();
  const bg=document.createElement('canvas');bg.width=2;bg.height=128;const g=bg.getContext('2d'),gr=g.createLinearGradient(0,0,0,128);
  gr.addColorStop(0,top);gr.addColorStop(0.75,'#'+c.getHexString());gr.addColorStop(1,hor);g.fillStyle=gr;g.fillRect(0,0,2,128);
  s.background=new THREE.CanvasTexture(bg);
  s.add(new THREE.HemisphereLight(0xe8f0ff,0x7a6a58,0.62));
  const sun=new THREE.DirectionalLight(0xfff0dc,0.78);sun.position.set(-18,80,22);s.add(sun);s.add(sun.target);s.userData.sun=sun;
  if(G.shadows){sun.castShadow=true;const sc=sun.shadow.camera;sc.left=sc.bottom=-48;sc.right=sc.top=48;sc.near=10;sc.far=160;
    sun.shadow.mapSize.set(1024,1024);sun.shadow.bias=-0.0008;sun.shadow.normalBias=0.12;}
  return s;
};
G.camT=new THREE.Vector3();G.shake=0;G.camFlip=false;
G.followCam=function(x,z,dt,snap,y){G.shake*=Math.exp(-6*dt);G.follow(camera,G.camT,x,z,dt,snap,G.camFlip,G.camOff,y);};
/* y : hauteur du sol sous la cible (relief), suivie en douceur */
G.follow=function(cam,T,x,z,dt,snap,flip,off,y){
  const k=snap?1:1-Math.exp(-5*dt);T.x+=(x-T.x)*k;T.z+=(z-T.z)*k;T.y+=((y||0)-T.y)*(snap?1:1-Math.exp(-3*dt));
  const sx=R(-1,1)*G.shake,sz=R(-1,1)*G.shake;
  cam.position.set(T.x+sx,off.y+T.y,T.z+(flip?-off.z:off.z)+sz);cam.lookAt(T.x+sx*0.5,T.y,T.z+sz*0.5);
};

/* ---------- matériaux ---------- */
const gcache={};
const box=G.box=(w,h,d)=>{const k=w+'_'+h+'_'+d;return gcache[k]||(gcache[k]=new THREE.BoxGeometry(w,h,d));};
const lam=G.lam=c=>new THREE.MeshLambertMaterial({color:c});
const bcache={};
const basic=G.basic=c=>bcache[c]||(bcache[c]=new THREE.MeshBasicMaterial({color:c}));
// graphismes détaillés : chaque texture est dessinée en double résolution (même code de dessin, coordonnées logiques) -> bords et motifs nets
const TEXS=G.hi?2:1;let texK=1;
const canvasTex=G.canvasTex=function(w,h,draw){const c=document.createElement('canvas');c.width=w*TEXS;c.height=h*TEXS;const g=c.getContext('2d');g.scale(TEXS,TEXS);texK=TEXS;try{draw(g,w,h);}finally{texK=1;}const t=new THREE.CanvasTexture(c);
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());t.wrapS=t.wrapT=THREE.RepeatWrapping;return t;};
/* outils de texture : taches douces (bruit agrandi en lissage), grain, traits */
const blotch=G.blotch=function(g,w,h,cells,colors,alpha){
  const c=document.createElement('canvas');c.width=cells;c.height=cells;const q=c.getContext('2d');
  for(let i=0;i<cells;i++)for(let j=0;j<cells;j++){q.fillStyle=colors[(Math.random()*colors.length)|0];q.fillRect(i,j,1,1);}
  // bords recopiés pour que la texture se répète sans couture
  const t=document.createElement('canvas');t.width=cells+2;t.height=cells+2;const r=t.getContext('2d');
  for(const dx of[-cells,0,cells])for(const dy of[-cells,0,cells])r.drawImage(c,1+dx,1+dy);
  g.save();g.globalAlpha=alpha;g.imageSmoothingEnabled=true;g.drawImage(t,1,1,cells,cells,0,0,w,h);g.restore();
};
const grain=G.grain=function(g,w,h,n,a,sz){a*=0.6;const k=texK;n*=k*k; // grain plus fin en double résolution (même couverture)
  for(let i=0;i<n;i++){g.fillStyle=`rgba(${Math.random()<0.5?'0,0,0':'255,255,255'},${(Math.random()*a).toFixed(3)})`;g.fillRect((Math.random()*w*k|0)/k,(Math.random()*h*k|0)/k,(sz||1+(Math.random()*2|0))/k,(sz||1+(Math.random()*2|0))/k);}};
const M=G.M={blue:lam(0x2f5fd0),white:lam(0xe4e9f4),dark:lam(0x1c1f2a),gray:lam(0x6a7080),
  eRed:lam(0x9a1a38),eDark:lam(0x2c1824),eGold:lam(0x8a6a2a),rBody:lam(0xc22a3a),rTrim:lam(0x33262c),
  cyan:basic(0x4ff0ff),red:basic(0xff3040),bluel:basic(0x3080ff),yellow:basic(0xffe060),
  magenta:basic(0xff2bd6),orange:basic(0xff8a2a),green:basic(0x4dff7a),hit:basic(0xffffff),black:basic(0x000000),gray2:basic(0x777788)};
if(G.hi){const pt=canvasTex(128,128,g=>{g.fillStyle='#f2f2f2';g.fillRect(0,0,128,128);
    // plaques de blindage : joints sombres, arêtes claires, rivets, éraflures
    const panels=[[0,0,128,64],[0,64,64,64],[64,64,64,64]];
    for(const[x,y,w,h]of panels){g.fillStyle='rgba(0,0,0,.22)';g.fillRect(x,y,w,2);g.fillRect(x,y,2,h);
      g.fillStyle='rgba(255,255,255,.4)';g.fillRect(x+2,y+2,w-3,1);g.fillRect(x+2,y+2,1,h-3);
      g.fillStyle='rgba(0,0,0,.12)';g.fillRect(x+2,y+h-4,w-3,2);
      g.fillStyle='rgba(0,0,0,.5)';for(const[px,py]of[[x+5,y+5],[x+w-7,y+5],[x+5,y+h-7],[x+w-7,y+h-7]]){g.fillRect(px,py,2,2);g.fillStyle='rgba(255,255,255,.35)';g.fillRect(px,py,1,1);g.fillStyle='rgba(0,0,0,.5)';}}
    const gr=g.createLinearGradient(0,0,0,128);gr.addColorStop(0,'rgba(255,255,255,.12)');gr.addColorStop(1,'rgba(0,0,0,.08)');g.fillStyle=gr;g.fillRect(0,0,128,128);});
  ['blue','white','dark','gray','eRed','eDark','eGold','rBody','rTrim'].forEach(k=>{M[k].map=pt;M[k].needsUpdate=true;});}
G.TEAM=[{name:'BLEU',css:'#4fa8ff',hex:0x3a8cff,body:M.blue,trim:M.white,glow:M.cyan,neon:basic(0x3a8cff)},
        {name:'ROUGE',css:'#ff4a5a',hex:0xff3a4a,body:M.rBody,trim:M.rTrim,glow:M.orange,neon:basic(0xff3a4a)},
        {name:'GANG',css:'#8aff5a',hex:0x5ae03a,body:lam(0x3fb84a),trim:M.white,glow:basic(0xc8ff40),neon:basic(0x5ae03a)}, // GANG : vagues de la Survie ; 3e joueur (VERT) en Assaut à 3 ou 4
        {name:'JAUNE',css:'#ffd23a',hex:0xffc81e,body:lam(0xe8b020),trim:M.white,glow:basic(0xfff070),neon:basic(0xffc81e)}]; // 4e joueur
G.part=function(geo,mat,x,y,z,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);return m;};
const part=G.part;
const shadowTex=canvasTex(32,32,g=>{const gr=g.createRadialGradient(16,16,2,16,16,16);gr.addColorStop(0,'rgba(0,0,0,.7)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,32,32);});
shadowTex.magFilter=THREE.LinearFilter;
const shadowMat=new THREE.MeshBasicMaterial({map:shadowTex,transparent:true,depthWrite:false});
const shadowGeo=new THREE.PlaneGeometry(1,1);
G.makeShadow=function(s){const m=new THREE.Mesh(shadowGeo,shadowMat);m.visible=!G.shadows;m.userData.noflash=true;m.rotation.x=-Math.PI/2;m.scale.set(s,s,1);m.position.y=0.06;return m;};
G.setFlash=function(mesh,on){mesh.traverse(o=>{if(o.isMesh&&!o.userData.noflash){if(on){if(o.material!==M.hit)o.userData.m=o.material;o.material=M.hit;}else if(o.userData.m&&o.material===M.hit)o.material=o.userData.m;}});};

/* ---------- ville ---------- */
const wallMats=[],wallMatsT=[];
[['#d8c4a4',['#ffcc66','#ff9944']],['#a4c4dc',['#66e0ff','#a0f0ff']],['#e0a89c',['#ff66aa','#ffcc66']],['#b4d098',['#c8ff88','#ffee99']],['#e6c47c',['#ffd28a','#ff8a5a']]].forEach(([base,wins])=>{
  const t=canvasTex(128,128,g=>{g.fillStyle=base;g.fillRect(0,0,128,128);
    for(let i=0;i<700;i++){g.fillStyle=`rgba(${Math.random()<0.5?'0,0,0':'255,255,255'},${(Math.random()*0.07).toFixed(3)})`;g.fillRect(Math.random()*128|0,Math.random()*128|0,2,1+Math.random()*3|0);}
    for(let r=0;r<4;r++){g.fillStyle='rgba(0,0,0,.35)';g.fillRect(0,r*32+29,128,3);g.fillStyle='rgba(255,255,255,.08)';g.fillRect(0,r*32+28,128,1);
      for(let c=0;c<4;c++){const x=c*32+5,y=r*32+7;g.fillStyle='rgba(0,0,0,.45)';g.fillRect(x-1,y-1,22,16);
        const lit=Math.random()<0.25;if(lit){const w=wins[(Math.random()*wins.length)|0],gr=g.createLinearGradient(0,y,0,y+14);gr.addColorStop(0,w);gr.addColorStop(1,'#8a5a30');g.fillStyle=gr;}else{const gr=g.createLinearGradient(x,y,x+20,y+14);gr.addColorStop(0,'#5a8ac0');gr.addColorStop(0.5,'#2a4a78');gr.addColorStop(1,'#3a6aa0');g.fillStyle=gr;}
        g.fillRect(x,y,20,14);g.fillStyle='rgba(0,0,0,.5)';g.fillRect(x+9,y,2,14);g.fillStyle='rgba(255,255,255,.12)';g.fillRect(x,y+15,20,1);
        if(!lit&&Math.random()<0.15){g.fillStyle='#55555e';g.fillRect(x+2,y+9,8,5);}}
      g.fillStyle='rgba(0,0,0,.18)';for(let c=0;c<=4;c++)g.fillRect(c*32-1,r*32,2,29);}});
  const m=new THREE.MeshLambertMaterial({map:t,emissive:0xffffff,emissiveMap:t,emissiveIntensity:0.22});
  wallMats.push(m);const mt=m.clone();mt.transparent=true;mt.opacity=0.2;mt.depthWrite=false;wallMatsT.push(mt);
});
/* façades supplémentaires : brique, tour de verre, béton brut, immeuble à balcons */
function addWall(draw){const t=canvasTex(128,128,draw);const m=new THREE.MeshLambertMaterial({map:t,emissive:0xffffff,emissiveMap:t,emissiveIntensity:0.22});
  wallMats.push(m);const mt=m.clone();mt.transparent=true;mt.opacity=0.2;mt.depthWrite=false;wallMatsT.push(mt);}
const litWin=(g,x,y,w,h,lit,cols)=>{const gr=g.createLinearGradient(x,y,x+w,y+h);if(lit){gr.addColorStop(0,cols[(Math.random()*cols.length)|0]);gr.addColorStop(1,'#8a5a30');}else{gr.addColorStop(0,'#5a8ac0');gr.addColorStop(0.5,'#2a4a78');gr.addColorStop(1,'#3a6aa0');}g.fillStyle=gr;g.fillRect(x,y,w,h);};
addWall(g=>{g.fillStyle='#b05a44';g.fillRect(0,0,128,128);
  for(let y=0;y<128;y+=4)for(let x=(y/4%2)*4;x<128;x+=8){g.fillStyle=['#c46a4e','#b05c44','#d07a5a','#a8523c'][(Math.random()*4)|0];g.fillRect(x,y,7,3);}
  g.fillStyle='rgba(0,0,0,.25)';for(let y=3;y<128;y+=4)g.fillRect(0,y,128,1);blotch(g,128,128,5,['rgba(0,0,0,1)','rgba(40,20,10,1)'],0.12);
  for(let r=0;r<4;r++)for(let c=0;c<3;c++){const x=c*42+9,y=r*32+6;g.fillStyle='#d8c8a8';g.fillRect(x-2,y+17,28,3);g.fillStyle='rgba(0,0,0,.5)';g.fillRect(x-1,y-1,26,19);
    litWin(g,x,y,24,17,Math.random()<0.4,['#ffcc66','#ffaa55']);g.fillStyle='rgba(0,0,0,.55)';g.fillRect(x+11,y,2,17);g.fillRect(x,y+7,24,2);}});
addWall(g=>{const gr=g.createLinearGradient(0,0,128,128);gr.addColorStop(0,'#3a86c8');gr.addColorStop(0.5,'#6ab0e8');gr.addColorStop(1,'#2e74b8');g.fillStyle=gr;g.fillRect(0,0,128,128);
  g.fillStyle='rgba(160,220,255,.12)';for(let i=0;i<5;i++){g.beginPath();const x=Math.random()*128;g.moveTo(x,0);g.lineTo(x+30,0);g.lineTo(x-10,128);g.lineTo(x-40,128);g.fill();}
  for(let y=0;y<128;y+=16)for(let x=0;x<128;x+=16){if(Math.random()<0.22){g.fillStyle=['rgba(255,220,140,.55)','rgba(140,230,255,.5)'][(Math.random()*2)|0];g.fillRect(x+1,y+1,14,14);}}
  g.fillStyle='#8aa4b8';for(let y=0;y<128;y+=16)g.fillRect(0,y,128,1);for(let x=0;x<128;x+=16)g.fillRect(x,0,1,128);
  g.fillStyle='rgba(0,0,0,.35)';for(let y=15;y<128;y+=32)g.fillRect(0,y,128,2);});
addWall(g=>{g.fillStyle='#c0c0c8';g.fillRect(0,0,128,128);blotch(g,128,128,8,['#b4b4bc','#c8c8d0','#bcbcc4','#c4c0b4'],0.6);grain(g,128,128,600,0.08);
  g.fillStyle='rgba(0,0,0,.3)';for(let y=0;y<128;y+=32)g.fillRect(0,y,128,2);for(let x=0;x<128;x+=64)g.fillRect(x,0,2,128);
  g.fillStyle='rgba(0,0,0,.2)';for(let i=0;i<10;i++){const x=Math.random()*128;g.fillRect(x,Math.random()*128,1,20+Math.random()*30);} // coulures
  for(let r=0;r<4;r++)for(let c=0;c<4;c++){const x=c*32+8,y=r*32+11;g.fillStyle='rgba(0,0,0,.6)';g.fillRect(x-1,y-1,18,10);litWin(g,x,y,16,8,Math.random()<0.35,['#c8f0ff','#ffe0a0']);}});
addWall(g=>{g.fillStyle='#9a88c8';g.fillRect(0,0,128,128);blotch(g,128,128,6,['#9282c0','#a492d0','#8c7cb8'],0.5);grain(g,128,128,500,0.07);
  for(let r=0;r<4;r++){const y=r*32;g.fillStyle='#5a5470';g.fillRect(0,y+24,128,3);g.fillStyle='rgba(0,0,0,.4)';g.fillRect(0,y+27,128,2);
    g.fillStyle='rgba(200,200,220,.5)';for(let x=0;x<128;x+=4)g.fillRect(x,y+18,1,6);g.fillRect(0,y+18,128,1); // garde-corps
    for(let c=0;c<4;c++){const x=c*32+4;g.fillStyle='rgba(0,0,0,.5)';g.fillRect(x-1,y+3,26,16);litWin(g,x,y+4,24,14,Math.random()<0.45,['#ff88cc','#ffcc66','#88e0ff']);
      if(Math.random()<0.3){g.fillStyle='#2a6a4a';g.fillRect(x+2,y+20,4,4);}}}});
const roofs=[canvasTex(64,64,g=>{g.fillStyle='#8a8898';g.fillRect(0,0,64,64);blotch(g,64,64,6,['#84829a','#9290a4','#8a8494'],0.6);grain(g,64,64,500,0.12);
    g.strokeStyle='rgba(255,255,255,.14)';g.lineWidth=2;g.strokeRect(2,2,60,60);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(30,0,2,64);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(8,40,12,10);}),
  canvasTex(64,64,g=>{g.fillStyle='#7a7c8c';g.fillRect(0,0,64,64);grain(g,64,64,300,0.1);
    for(let y=4;y<60;y+=14)for(let x=4;x<60;x+=20){g.fillStyle='#1a2a5a';g.fillRect(x,y,17,11);g.fillStyle='rgba(120,180,255,.35)';for(let k=0;k<17;k+=4)g.fillRect(x+k,y,1,11);g.fillRect(x,y+5,17,1);g.fillStyle='rgba(255,255,255,.3)';g.fillRect(x,y,17,1);}}),
  canvasTex(64,64,g=>{g.fillStyle='#9a98a4';g.fillRect(0,0,64,64);grain(g,64,64,900,0.18,1);blotch(g,64,64,5,['#8e8c98','#a4a2ae'],0.5);
    g.fillStyle='#2a2a30';g.fillRect(40,8,16,16);g.fillStyle='#5a5a66';g.fillRect(42,10,12,12);g.fillStyle='rgba(0,0,0,.4)';for(let k=0;k<12;k+=3)g.fillRect(42,10+k,12,1);
    g.strokeStyle='#d8b23a';g.lineWidth=2;g.beginPath();g.arc(20,40,12,0,7);g.stroke();})];
const roofMats=roofs.map(t=>new THREE.MeshLambertMaterial({map:t})),roofMatsT=roofMats.map(m=>{const c=m.clone();c.transparent=true;c.opacity=0.2;c.depthWrite=false;return c;});
const roofMat=new THREE.MeshLambertMaterial({map:canvasTex(64,64,g=>{g.fillStyle='#34324a';g.fillRect(0,0,64,64);for(let i=0;i<400;i++){g.fillStyle=`rgba(0,0,0,${(Math.random()*0.15).toFixed(2)})`;g.fillRect(Math.random()*64|0,Math.random()*64|0,3,2);}g.strokeStyle='rgba(255,255,255,.12)';g.lineWidth=2;g.strokeRect(2,2,60,60);g.fillStyle='rgba(0,0,0,.3)';g.fillRect(30,0,2,64);})}),roofMatT=roofMat.clone();roofMatT.transparent=true;roofMatT.opacity=0.2;roofMatT.depthWrite=false;
const acMat=lam(0x55536a);
const CELL=30,gkey=(i,j)=>(i+500)*1000+j+500; // clé numérique (pas de chaîne créée à chaque test de collision)
G.createCity=function(scene,bounds){
  const city={buildings:[],grid:new Map(),faded:new Set(),bounds,blockDeco:[]};
  function reg(b){
    for(let i=Math.floor(b.minX/CELL);i<=Math.floor(b.maxX/CELL);i++)for(let j=Math.floor(b.minZ/CELL);j<=Math.floor(b.maxZ/CELL);j++){
      const k=gkey(i,j);if(!city.grid.has(k))city.grid.set(k,[]);city.grid.get(k).push(b);}
  }
  city.add=function(x,z,w,d,h,rnd,opt){
    opt=opt||{};
    const geo=new THREE.BoxGeometry(w,h,d);const uv=geo.attributes.uv;const S=12;
    const sc=[[d/S,h/S],[d/S,h/S],[1,1],[1,1],[w/S,h/S],[w/S,h/S]];
    for(let f=0;f<6;f++)for(let k=0;k<4;k++){const i=f*4+k;uv.setXY(i,uv.getX(i)*sc[f][0],uv.getY(i)*sc[f][1]);}
    let mats,matsT;
    if(opt.mat){mats=opt.mat;matsT=opt.mat;}
    else{const mi=(rnd()*wallMats.length)|0,ri=Math.abs(Math.round(x*7+z*13))%roofMats.length,rm=roofMats[ri],rt=roofMatsT[ri];
      mats=[wallMats[mi],wallMats[mi],rm,rm,wallMats[mi],wallMats[mi]];matsT=[wallMatsT[mi],wallMatsT[mi],rt,rt,wallMatsT[mi],wallMatsT[mi]];}
    const y0=opt.y||0,mesh=new THREE.Mesh(geo,mats);mesh.position.set(x,y0+h/2,z);scene.add(mesh);
    const b={minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2,h:h+y0,mesh,mats,matsT,extras:[],noFade:!!opt.mat};
    if(!opt.mat){
      if(rnd()<0.6){const ac=new THREE.Mesh(box(+(w*0.3).toFixed(1),1.5,+(d*0.3).toFixed(1)),acMat);ac.position.set((rnd()-0.5)*w*0.4,h/2+0.75,(rnd()-0.5)*d*0.4);mesh.add(ac);b.extras.push(ac);}
      if(rnd()<0.4){const col=[0xff2bd6,0x26f0ff,0xffe14a,0x7cff4f][(rnd()*4)|0];const s=new THREE.Mesh(box(+Math.min(w*0.6,6).toFixed(1),1.2,0.3),basic(col));s.position.set(0,(rnd()-0.5)*h/2,d/2+0.2);mesh.add(s);b.extras.push(s);}
      if(h>22&&rnd()<0.7){const an=new THREE.Mesh(box(0.25,5,0.25),M.gray);an.position.set(0,h/2+2.5,0);mesh.add(an);const l=new THREE.Mesh(box(0.6,0.6,0.6),M.red);l.position.set(0,h/2+5.2,0);mesh.add(l);b.extras.push(an,l);}
    }
    city.buildings.push(b);reg(b);return b;
  };
  city.addCollider=function(minX,maxX,minZ,maxZ,h,flags){
    const b=Object.assign({minX,maxX,minZ,maxZ,h,mesh:null,mats:null,matsT:null,extras:[],noFade:true},flags||{});
    city.buildings.push(b);reg(b);return b;
  };
  /* ---- relief : plateaux, rampes, ascenseurs (hauteur du sol = max des zones) ---- */
  city.terr=[];city.lifts=[];
  // grille de recherche (cases de 10 m) : chaque case ne liste que les zones de relief qui la touchent
  const TC=10;let tgrid=null;const tkey=(i,j)=>(i+500)*1000+j+500;
  const addT=t=>{city.terr.push(t);tgrid=null;return t;};
  city.addPlateau=(x0,x1,z0,z1,h)=>addT({x0,x1,z0,z1,h});
  city.addRamp=(x0,x1,z0,z1,ha,hb,axis)=>addT({x0,x1,z0,z1,h:Math.max(ha,hb),ha,hb,axis});
  city.addLift=(x0,x1,z0,z1,h0,h1)=>{const t=addT({x0,x1,z0,z1,h:h0,h0,h1,lift:true,target:h0,stopT:0,idleT:0,coolT:0});city.lifts.push(t);return t;};
  city.groundAt=function(x,z){
    if(!city.terr.length)return 0;
    if(!tgrid){tgrid=new Map();for(const t of city.terr)for(let i=Math.floor(t.x0/TC);i<=Math.floor(t.x1/TC);i++)for(let j=Math.floor(t.z0/TC);j<=Math.floor(t.z1/TC);j++){const k=tkey(i,j);if(!tgrid.has(k))tgrid.set(k,[]);tgrid.get(k).push(t);}}
    const arr=tgrid.get(tkey(Math.floor(x/TC),Math.floor(z/TC)));if(!arr)return 0;
    let g=0;for(let i=0;i<arr.length;i++){const t=arr[i];if(x<t.x0||x>t.x1||z<t.z0||z>t.z1)continue;
      let h=t.h;if(t.axis)h=t.ha+(t.hb-t.ha)*(t.axis==='x'?(x-t.x0)/(t.x1-t.x0):(z-t.z0)/(t.z1-t.z0));if(h>g)g=h;}
    return g;};
  city.liftAt=(x,z)=>city.lifts.find(t=>x>=t.x0&&x<=t.x1&&z>=t.z0&&z<=t.z1)||null;
  /* falaises : refuse un déplacement qui change brusquement la hauteur du sol (marche max STEP) ; glisse sur un axe si possible */
  const STEP=0.9,SAMP=[1,0,-1,0,0,1,0,-1]; // paires à plat (pas d'itérateur ni de tableau par test)
  city.settle=function(p,ox,oz,r){
    if(!city.terr.length)return false;
    const g0=city.groundAt(ox,oz),k=r*0.7;
    const bad=(x,z,ref)=>{let e=0;for(let q=0;q<8;q+=2){const a=SAMP[q],b=SAMP[q+1];const d=Math.abs(city.groundAt(x+a*k,z+b*k)-ref)-STEP;if(d>0)e+=d;}return e;};
    const b0=bad(ox,oz,g0);
    const ok=(x,z)=>{const g=city.groundAt(x,z);return Math.abs(g-g0)<=STEP&&bad(x,z,g)<=b0+1e-3;};
    if(ok(p.x,p.z))return false;
    if(ok(p.x,oz))p.z=oz;else if(ok(ox,p.z))p.x=ox;else{p.x=ox;p.z=oz;}
    return true;
  };
  city.collide=function(p,r,opt){
    const cx=Math.floor(p.x/CELL),cz=Math.floor(p.z/CELL);let hit=false;
    for(let i=cx-1;i<=cx+1;i++)for(let j=cz-1;j<=cz+1;j++){
      const arr=city.grid.get(gkey(i,j));if(!arr)continue;
      for(const b of arr){
        if(b.water&&opt&&(opt.hover||opt.air))continue;
        const nx=clamp(p.x,b.minX,b.maxX),nz=clamp(p.z,b.minZ,b.maxZ);const dx=p.x-nx,dz=p.z-nz,d2=dx*dx+dz*dz;
        if(d2<r*r){hit=true;
          if(d2>1e-6){const d=Math.sqrt(d2);p.x=nx+dx/d*r;p.z=nz+dz/d*r;}
          else{const l=p.x-b.minX,rr=b.maxX-p.x,t=p.z-b.minZ,bt=b.maxZ-p.z,m=Math.min(l,rr,t,bt);
            if(m===l)p.x=b.minX-r;else if(m===rr)p.x=b.maxX+r;else if(m===t)p.z=b.minZ-r;else p.z=b.maxZ+r;}}
      }
    }
    const B=city.bounds;
    if(p.x<B.minX+r||p.x>B.maxX-r||p.z<B.minZ+r||p.z>B.maxZ-r){hit=true;p.x=clamp(p.x,B.minX+r,B.maxX-r);p.z=clamp(p.z,B.minZ+r,B.maxZ-r);}
    return hit;
  };
  city.inBuilding=function(x,z,y){
    const B=city.bounds;if(x<B.minX||x>B.maxX||z<B.minZ||z>B.maxZ)return true;
    if(city.terr.length&&y<city.groundAt(x,z))return true;
    const arr=city.grid.get(gkey(Math.floor(x/CELL),Math.floor(z/CELL)));if(!arr)return false;
    for(const b of arr)if(x>b.minX&&x<b.maxX&&z>b.minZ&&z<b.maxZ&&y<b.h)return true;return false;
  };
  /* corniches et socles arrondis de tous les immeubles, en deux maillages instanciés (masqués avec l'immeuble) */
  city.trims=function(scene){
    const list=city.buildings.filter(b=>b.mesh&&!b.noFade);if(!list.length)return;
    const mk=(col,f)=>{const m=new THREE.InstancedMesh(G.rbox(1,1,1,0.3),new THREE.MeshLambertMaterial({color:col}),list.length);m.frustumCulled=false;
      list.forEach((b,i)=>m.setMatrixAt(i,f(b)));m.instanceMatrix.needsUpdate=true;scene.add(m);return m;};
    const cm=(b)=>new THREE.Matrix4().compose(new THREE.Vector3((b.minX+b.maxX)/2,b.h-0.5,(b.minZ+b.maxZ)/2),new THREE.Quaternion(),new THREE.Vector3(b.maxX-b.minX+0.9,0.9,b.maxZ-b.minZ+0.9));
    const pm=(b)=>new THREE.Matrix4().compose(new THREE.Vector3((b.minX+b.maxX)/2,0.6,(b.minZ+b.maxZ)/2),new THREE.Quaternion(),new THREE.Vector3(b.maxX-b.minX+0.6,1.3,b.maxZ-b.minZ+0.6));
    const top=mk(0xe8dcc8,cm),bot=mk(0x6a6478,pm);list.forEach((b,i)=>{b.trim={i,top,bot,cm:cm(b),pm:pm(b)};});
  };
  const ZERO=new THREE.Matrix4().makeScale(0,0,0);
  const trimVis=(b,v)=>{const t=b.trim;if(!t)return;t.top.setMatrixAt(t.i,v?t.cm:ZERO);t.bot.setMatrixAt(t.i,v?t.pm:ZERO);t.top.instanceMatrix.needsUpdate=t.bot.instanceMatrix.needsUpdate=true;};
  city.occlusion=function(px,pz,views){
    const slope=G.camOff.y/G.camOff.z,now=new Set();
    for(const v of views||[{x:px,z:pz,flip:G.camFlip}]){const cx=Math.floor(v.x/CELL),cz=Math.floor(v.z/CELL),f=v.flip;px=v.x;pz=v.z;
    for(let i=cx-1;i<=cx+1;i++)for(let j=f?cz-2:cz;j<=(f?cz:cz+2);j++){const arr=city.grid.get(gkey(i,j));if(!arr)continue;
      for(const b of arr){if(b.noFade||b.minX>=px+6||b.maxX<=px-6)continue;
        const near=f?pz-b.maxZ:b.minZ-pz,far=f?pz-b.minZ:b.maxZ-pz;
        if(far>0.5&&b.h>2+Math.max(0,near)*slope*0.92)now.add(b);}}}
    for(const b of city.faded)if(!now.has(b)){b.mesh.material=b.mats;b.extras.forEach(x=>x.visible=true);trimVis(b,true);city.faded.delete(b);}
    for(const b of now)if(!city.faded.has(b)){b.mesh.material=b.matsT;b.extras.forEach(x=>x.visible=false);trimVis(b,false);city.faded.add(b);}
  };
  return city;
};

/* fusion des maillages : dans chaque groupe, les maillages simples qui partagent un matériau sont regroupés
   en un seul (beaucoup moins d'appels de dessin). keep : maillages référencés ailleurs (animés, recolorés, masqués) */
/* fusion des pièces fixes d'un groupe : même matériau -> un seul maillage ; pièces unies de couleurs différentes (même type de
   matériau, sans texture) -> un seul maillage avec la couleur inscrite dans chaque sommet. Moins d'appels de dessin (processeur). */
const vcMats=new Map();
const vcOK=m=>!m.vertexColors&&!m.transparent&&!m.skinning&&(!m.emissive||m.emissive.getHex()===0)&&/^Mesh(Lambert|Toon|Basic|Phong|Standard)Material$/.test(m.type);
function mergeChildren(g,keep){
  const groups=new Map();let merged=0;
  for(const o of g.children.slice()){
    if(!o.isMesh){if(o.children.length)merged+=mergeChildren(o,keep);continue;}
    if(o.isInstancedMesh||o.isSkinnedMesh||o.children.length||keep.has(o)||Array.isArray(o.material)||o.material.transparent||!o.visible||o.userData.dyn||!o.geometry.attributes.position)continue;
    const m=o.material,tail=(o.userData.noflash?'n':'')+'|'+o.renderOrder;
    const k=vcOK(m)?'vc|'+m.type+'|'+(m.map?m.map.uuid:'')+'|'+(m.gradientMap?m.gradientMap.uuid:'')+'|'+m.side+'|'+m.fog+'|'+JSON.stringify(m.userData)+'|'+tail:m.uuid+'|'+tail;
    if(!groups.has(k))groups.set(k,[]);groups.get(k).push(o);}
  for(const[k,list]of groups){if(list.length<2)continue;
    const vc=k.startsWith('vc|')&&list.some(o=>o.material!==list[0].material);
    const geos=list.map(o=>{o.updateMatrix();const q=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();q.applyMatrix4(o.matrix);return q;});
    let n=0;for(const q of geos)n+=q.attributes.position.count;
    const pos=new Float32Array(n*3),nor=new Float32Array(n*3),uv=new Float32Array(n*2),col=vc?new Float32Array(n*3):null;let off=0;
    geos.forEach((q,gi)=>{const c=q.attributes.position.count;pos.set(q.attributes.position.array,off*3);
      if(q.attributes.normal)nor.set(q.attributes.normal.array,off*3);if(q.attributes.uv)uv.set(q.attributes.uv.array,off*2);
      if(col){const C=list[gi].material.color;for(let v=0;v<c;v++){col[(off+v)*3]=C.r;col[(off+v)*3+1]=C.g;col[(off+v)*3+2]=C.b;}}
      off+=c;q.dispose();});
    const mg=new THREE.BufferGeometry();mg.setAttribute('position',new THREE.BufferAttribute(pos,3));mg.setAttribute('normal',new THREE.BufferAttribute(nor,3));mg.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    let mat=list[0].material;
    if(col){mg.setAttribute('color',new THREE.BufferAttribute(col,3));mat=vcMats.get(k);if(!mat){mat=list[0].material.clone();mat.color.setHex(0xffffff);mat.vertexColors=true;vcMats.set(k,mat);}}
    mg.computeBoundingSphere();const m=new THREE.Mesh(mg,mat);m.renderOrder=list[0].renderOrder;m.userData.noflash=!!list[0].userData.noflash;
    m.castShadow=list.some(o=>o.castShadow);m.receiveShadow=list.some(o=>o.receiveShadow);
    list.forEach(o=>g.remove(o));g.add(m);merged+=list.length-1;}
  return merged;
}
/* refs : objets dont les propriétés (maillages, tableaux de maillages) doivent rester intacts */
G.optimize=function(root,...refs){
  const keep=new Set();
  for(const r of refs)if(r)for(const v of Object.values(r)){if(v&&v.isMesh)keep.add(v);else if(Array.isArray(v))v.forEach(x=>{if(x&&x.isMesh)keep.add(x);});}
  return mergeChildren(root,keep);
};
/* matériaux identiques (même type, couleur, texture, réglages) créés séparément -> un seul : la fusion peut alors les regrouper.
   Les maillages multi-matériaux (bâtiments, qui s'estompent individuellement) sont laissés tels quels. */
G.dedupeMats=function(root){const seen=new Map(),hex=c=>c?c.getHex():'';
  const sig=m=>[m.type,hex(m.color),hex(m.emissive),m.map&&m.map.uuid,m.gradientMap&&m.gradientMap.uuid,m.transparent,m.opacity,m.side,m.depthWrite,m.depthTest,
    m.polygonOffset,m.polygonOffsetFactor,m.polygonOffsetUnits,m.vertexColors,m.alphaTest,m.fog,m.skinning,m.flatShading,JSON.stringify(m.userData)].join('|');
  root.traverse(o=>{if(!o.isMesh||o.userData.dyn||Array.isArray(o.material))return;const k=sig(o.material),e=seen.get(k);if(e)o.material=e;else seen.set(k,o.material);});};
/* décor immobile : matrices calculées une fois (sauf objets animés : ascenseurs, éoliennes, lumières) */
G.freezeStatic=function(root,live){const L=new Set();(live||[]).forEach(o=>o&&o.traverse(x=>L.add(x)));let n=0;
  root.traverse(o=>{if(o===root||L.has(o)||o.isLight||o.isCamera)return;o.updateMatrix();o.matrixAutoUpdate=false;n++;});return n;};
G.mergeStatic=function(scene,city){G.dedupeMats(scene);return G.optimize(scene,...(city?city.lifts:[]));};
/* qualité adaptative : si les images par seconde chutent, la résolution de rendu baisse (jusqu'à 60 %) et les effets s'allègent */
// résolution de départ = dernière valeur stable de cet appareil (évite de repartir de zéro à chaque partie)
G.resScale=Math.max(0.6,Math.min(1.3,+G.store.get('cops_res',1)||1));G.fxLow=G.resScale<=0.7;if(G.resScale!==1)G.resize();
(function(){let acc=0,n=0,t=0,calm=0,warm=0,cpuAcc=0,gpuBlock=0,lowCpu=false,okW=0;
  G.perfWarm=()=>{warm=3;acc=n=t=cpuAcc=0;calm=0;}; // ignore les 3 premières secondes de partie (chargements GPU)
  /* cpu = temps processeur de l'image précédente (logique + envoi du rendu, ms).
     Carte graphique limitante -> baisser la résolution aide. Processeur limitant -> la résolution n'y change rien :
     on la garde (voire on la remonte) et on coupe plutôt ombres + anticrénelage (moins d'appels de dessin). */
  G.perfTick=function(dt,playing,cpu){if(!playing){acc=n=t=cpuAcc=0;return;}if(warm>0){warm-=dt;return;}acc+=dt;n++;t+=dt;cpuAcc+=cpu||0;if(t<2)return;
    const avg=acc/n,cpuB=cpuAcc/n/1000>avg*0.75;acc=n=t=cpuAcc=0;let ch=false;if(gpuBlock>0)gpuBlock--;
    if(avg>1/42){calm=0;okW=0;if(cpuB)lowCpu=true;else if(G.resScale>0.6){G.resScale=Math.round((G.resScale-0.1)*10)/10;ch=true;gpuBlock=15;}}
    else if(avg<1/56){if(++okW>=5)lowCpu=false;if(G.resScale<1.3&&++calm>=2){G.resScale=Math.round((G.resScale+0.1)*10)/10;calm=0;ch=true;}}
    else if(cpuB&&G.resScale<1&&!gpuBlock&&++calm>=2){G.resScale=Math.round((G.resScale+0.1)*10)/10;calm=0;ch=true;} // processeur limitant : image plus nette quasi gratuite
    if(ch){G.resize();G.store.set('cops_res',G.resScale);}
    G.fxLow=G.resScale<=0.7||lowCpu;};})();
/* ---------- décor (mode détaillé) ---------- */
const lightPool=canvasTex(64,64,g=>{const gr=g.createRadialGradient(32,32,2,32,32,32);gr.addColorStop(0,'rgba(255,190,110,.55)');gr.addColorStop(1,'rgba(255,190,110,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);});
lightPool.magFilter=THREE.LinearFilter;
function inst(scene,geo,mat,mats){const m=new THREE.InstancedMesh(geo,mat,mats.length);m.frustumCulled=false;mats.forEach((x,i)=>m.setMatrixAt(i,x));m.instanceMatrix.needsUpdate=true;scene.add(m);return m;}
const mtx=(x,y,z,ry,sx,sy,sz,rx,rz)=>new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx||0,ry||0,rz||0)),new THREE.Vector3(sx||1,sy||1,sz||1));
/* spots = {lamps:[[x,z,ry]], palms:[[x,z]], cars:[[x,z,ry]]} */
G.decorate=function(scene,city,spots){
  if(!G.hi)return;
  const free=(x,z,r)=>{if(city.blockDeco.some(b=>x+r>b[0]&&x-r<b[1]&&z+r>b[2]&&z-r<b[3]))return false;const p={x,z};return !city.collide(p,r)&&Math.abs(p.x-x)<0.01&&city.groundAt(x,z)<0.05&&city.groundAt(x+r,z+r)<0.05&&city.groundAt(x-r,z-r)<0.05;};
  const L=(spots.lamps||[]).filter(a=>free(a[0],a[1],0.8)),P=(spots.palms||[]).filter(a=>free(a[0],a[1],1)),C=(spots.cars||[]).filter(a=>free(a[0],a[1],2.6)&&!(spots.noCarZ&&Math.abs(a[1])>spots.noCarZ));
  if(L.length){
    inst(scene,new THREE.CylinderGeometry(0.15,0.22,7,5),M.gray,L.map(([x,z])=>mtx(x,3.5,z)));
    inst(scene,box(0.25,0.25,2.4),M.gray,L.map(([x,z,r])=>mtx(x-Math.sin(r)*1.1,7,z-Math.cos(r)*1.1,r)));
    inst(scene,box(0.7,0.3,0.9),basic(0xffd890),L.map(([x,z,r])=>mtx(x-Math.sin(r)*2.2,6.85,z-Math.cos(r)*2.2,r)));
    const pm=new THREE.MeshBasicMaterial({map:lightPool,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0.3});
    inst(scene,new THREE.PlaneGeometry(9,9),pm,L.map(([x,z,r])=>mtx(x-Math.sin(r)*2.2,0.2,z-Math.cos(r)*2.2,0,1,1,1,-Math.PI/2)));
  }
  if(P.length){
    // arbres ronds en bac : tronc, trois boules de feuillage, bac en béton
    inst(scene,new THREE.CylinderGeometry(0.3,0.45,4.4,8),lam(0x8a5a32),P.map(([x,z])=>mtx(x,2.2,z)));
    inst(scene,G.rbox(2.2,0.9,2.2,0.4),lam(0xb8b0a8),P.map(([x,z])=>mtx(x,0.45,z)));
    const fol=new THREE.IcosahedronGeometry(1,1);
    inst(scene,fol,lam(0x4caf3a),P.map(([x,z])=>mtx(x,5.4,z,x,2.3,2.0,2.3)));
    inst(scene,fol,lam(0x6cc844),P.map(([x,z])=>mtx(x+0.7,6.6,z-0.3,z,1.5,1.4,1.5)));
    inst(scene,fol,lam(0x3a9a34),P.map(([x,z])=>mtx(x-0.8,4.9,z+0.5,x+z,1.4,1.2,1.4)));
  }
  if(C.length){
    const cols=[0xf2f2f2,0xff6a4a,0x3a8ae8,0xffd040,0x5ac86a,0xff9ad0,0x8a6ae0];
    const body=inst(scene,G.rbox(1.9,0.9,3.8,0.35),lam(0xffffff),C.map(([x,z,r])=>mtx(x,0.75,z,r)));
    const wh=[];C.forEach(([x,z,r])=>{for(const a of[-1,1])for(const b of[-1,1]){const lx=a*0.85,lz=b*1.15;wh.push(mtx(x+lx*Math.cos(r)+lz*Math.sin(r),0.32,z-lx*Math.sin(r)+lz*Math.cos(r),r));}});
    inst(scene,new THREE.CylinderGeometry(0.36,0.36,0.3,12).rotateZ(Math.PI/2),lam(0x1a1a20),wh);
    C.forEach((c,i)=>body.setColorAt(i,new THREE.Color(cols[(i*7+3)%cols.length])));body.instanceColor.needsUpdate=true;
    inst(scene,G.rbox(1.6,0.8,2.0,0.4),lam(0x9fd8ff),C.map(([x,z,r])=>mtx(x+Math.sin(r)*-0.2,1.35,z+Math.cos(r)*-0.2,r)));
    inst(scene,box(1.5,0.18,0.1),basic(0xfff0c0),C.map(([x,z,r])=>mtx(x+Math.sin(r)*1.82,0.7,z+Math.cos(r)*1.82,r)));
    inst(scene,box(1.5,0.18,0.1),basic(0xa02020),C.map(([x,z,r])=>mtx(x-Math.sin(r)*1.82,0.7,z-Math.cos(r)*1.82,r)));
  }
};
/* lampadaires et voitures le long d'une route (axe vertical si v, sinon horizontal) */
G.roadSpots=function(spots,c,a0,a1,v,half,step,cross){
  for(let a=a0;a<=a1;a+=step)for(const side of[-1,1]){
    if(cross&&cross.some(q=>Math.abs(a-q)<half+4))continue;
    const k=Math.round(a/step);
    const ry=v?(side>0?Math.PI/2:-Math.PI/2):(side>0?0:Math.PI);
    const lx=v?c+side*(half+0.8):a,lz=v?a:c+side*(half+0.8);
    if(k%2===0)spots.lamps.push([lx,lz,ry]);
    else if(k%3===0)spots.cars.push([v?c+side*(half+3.4):a,v?a:c+side*(half+3.4),v?0:Math.PI/2]);
    else if(spots.palms&&k%5===1)spots.palms.push([v?c+side*(half+2):a,v?a:c+side*(half+2)]);
  }
};
/* passages piétons aux carrefours (un seul maillage instancié) */
G.crosswalks=function(scene,city,lanes,zs,skipZ){
  const ms=[],q=new THREE.Quaternion(),up=new THREE.Vector3(1,0,0);
  const add=(x,z,rot)=>{if(city.groundAt(x,z)>0.05||city.inBuilding(x,z,0.2)||(skipZ&&Math.abs(z)>skipZ))return;for(let k=-2;k<=2;k++){const ox=rot?0:k*2.7,oz=rot?k*2.7:0;
    ms.push(new THREE.Matrix4().compose(new THREE.Vector3(x+ox,0.03,z+oz),new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2,0,rot?Math.PI/2:0)),new THREE.Vector3(1.3,3.6,1)));}};
  for(const x of lanes)for(const z of zs){add(x,z-9.5,false);add(x,z+9.5,false);add(x-9.5,z,true);add(x+9.5,z,true);}
  if(!ms.length)return;const m=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),G.decal(new THREE.MeshBasicMaterial({color:0xf4f4f0}),3),ms.length);
  ms.forEach((x,i)=>m.setMatrixAt(i,x));m.instanceMatrix.needsUpdate=true;m.frustumCulled=false;scene.add(m);
};
/* immeubles lointains autour de la carte */
G.skyline=function(scene,XB,ZB,seed){
  if(!G.hi)return;const rnd=G.rng(seed||5);
  const mats=wallMats.map(m=>{const b=new THREE.MeshBasicMaterial({map:m.map,color:0x8888aa});return b;});
  for(let i=0;i<70;i++){
    const side=i%4,t=rnd()*2-1,d=14+rnd()*40,w=10+rnd()*16,h=20+rnd()*60;
    const x=side<2?t*(XB+40):(side===2?-(XB+d):XB+d),z=side<2?(side===0?-(ZB+d):ZB+d):t*(ZB+40);
    const g=new THREE.BoxGeometry(w,h,w),uv=g.attributes.uv;for(let k=0;k<uv.count;k++)uv.setXY(k,uv.getX(k)*w/12,uv.getY(k)*h/12);
    const m=new THREE.Mesh(g,mats[(rnd()*mats.length)|0]);m.position.set(x,h/2-2,z);scene.add(m);}
};
/* ---------- effets ---------- */
const starGeo=new THREE.OctahedronGeometry(0.7,0),puffGeo=new THREE.IcosahedronGeometry(1,1),partGeo=new THREE.BoxGeometry(1,1,1),flashGeo=new THREE.SphereGeometry(1,14,10),ringGeo=new THREE.RingGeometry(0.8,1,28),flatGeo=new THREE.PlaneGeometry(1,1);
const scorchTex=canvasTex(64,64,g=>{const gr=g.createRadialGradient(32,32,3,32,32,31);gr.addColorStop(0,'rgba(8,6,10,.9)');gr.addColorStop(0.6,'rgba(15,12,16,.55)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);
  for(let i=0;i<14;i++){g.strokeStyle='rgba(0,0,0,.5)';g.lineWidth=2;g.beginPath();g.moveTo(32,32);const a=Math.random()*7,l=18+Math.random()*12;g.lineTo(32+Math.cos(a)*l,32+Math.sin(a)*l);g.stroke();}});
scorchTex.magFilter=THREE.LinearFilter;
G.listener={x:0,z:0};
G.createFx=function(scene){
  const flashes=[],zaps=[],rings=[],scorch=[],puffs=[],nums=[],numPool=[];
  // particules instanciées : un seul appel de dessin par forme (cube, étoile) au lieu d'un par particule
  const PMAX=520,inst=new Map(),_m4=new THREE.Matrix4(),_q=new THREE.Quaternion(),_e=new THREE.Euler(),_v=new THREE.Vector3(),_s=new THREE.Vector3(),_c=new THREE.Color();
  const instOf=geo=>{let I=inst.get(geo);if(!I){I=new THREE.InstancedMesh(geo,new THREE.MeshBasicMaterial({color:0xffffff}),PMAX);I.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    I.setColorAt(0,_c.setHex(0xffffff));I.count=0;I.frustumCulled=false;I.userData.noflash=true;scene.add(I);inst.set(geo,I);}return I;};
  instOf(partGeo);instOf(starGeo);
  // particules en tableaux typés préalloués : aucune allocation pendant le jeu (moins de pauses du ramasse-miettes)
  const PA=new Float32Array(PMAX*13),PC=new Uint32Array(PMAX),PG=[partGeo,starGeo];let pn=0; // x y z vx vy vz life max size rx ry grav sol | couleur | forme
  // recyclage des effets transparents (flash, fumée, anneau, trace) : plus de matériau créé/détruit à chaque tir ou impact
  const mpool={},MK={flash:()=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false}),puffH:()=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false}),
    puffS:()=>new THREE.MeshLambertMaterial({transparent:true,depthWrite:false}),ring:()=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide}),
    scorch:()=>{const m=new THREE.MeshBasicMaterial({map:scorchTex,transparent:true,depthWrite:false});m.polygonOffset=true;m.polygonOffsetFactor=-2;m.polygonOffsetUnits=-4;return m;}};
  const take=(k,geo,color,op)=>{const P=mpool[k]||(mpool[k]=[]);let m=P.pop();if(m)m.visible=true;else{m=new THREE.Mesh(geo,MK[k]());m.userData.pk=k;m.userData.noflash=true;scene.add(m);}
    if(color!==undefined)m.material.color.setHex(color);m.material.opacity=op===undefined?1:op;m.rotation.set(0,0,0);m.renderOrder=0;return m;};
  const give=m=>{m.visible=false;mpool[m.userData.pk].push(m);};
  const fx={
    spawn(x,y,z,vx,vy,vz,size,color,life,grav,geo){
      if(pn>=(G.fxLow?220:PMAX))return;const o=pn*13;
      PA[o]=x;PA[o+1]=y;PA[o+2]=z;PA[o+3]=vx;PA[o+4]=vy;PA[o+5]=vz;PA[o+6]=life;PA[o+7]=life;PA[o+8]=size;PA[o+9]=0;PA[o+10]=0;PA[o+11]=grav?1:0;PA[o+12]=grav&&fx.ground?fx.ground(x,z)+0.2:0; // sol lu une fois : les débris ne vont pas loin
      PC[pn]=color|0;if(geo===starGeo)PC[pn]|=0x80000000;pn++; // bit fort : forme étoile
    },
    explode(x,y,z,p){
      const n=Math.round(8+p*9),cols=[0xffe060,0xff8a2a,0xff3040,0xffffff];
      for(let i=0;i<n;i++){const a=Math.random()*TAU,s=R(4,13)*p;fx.spawn(x,y,z,Math.cos(a)*s,R(5,15)*Math.sqrt(p),Math.sin(a)*s,R(0.4,0.9)*Math.sqrt(p),cols[(Math.random()*4)|0],R(0.4,0.9),true);}
      // boules de feu et fumée bouffantes (style cartoon), étoiles
      for(let i=0;i<2+Math.round(p);i++)fx.puff(x+R(-0.6,0.6)*p,y+R(0,1)*p,z+R(-0.6,0.6)*p,R(0.9,1.4)*Math.sqrt(p)*1.4,i%2?0xffc040:0xff7a20,R(0.3,0.45),R(0.5,1.5),true);
      for(let i=0;i<(G.fxLow?2:3)+Math.round(p*1.5);i++){const a=Math.random()*TAU,r=R(0.5,1.6)*p;fx.puff(x+Math.cos(a)*r,y+R(0.5,1.5),z+Math.sin(a)*r,R(0.8,1.3)*Math.sqrt(p)*1.3,[0xf2f0f4,0xd8d4e0,0xb8b4c4][i%3],R(0.9,1.5),R(1.5,3.5),false);}
      for(let i=0;i<3+p;i++){const a=Math.random()*TAU,sp=R(5,11)*Math.sqrt(p);fx.spawn(x,y+1,z,Math.cos(a)*sp,R(8,14),Math.sin(a)*sp,R(0.45,0.7),0xffe860,R(0.5,0.9),true,starGeo);}
      if(flashes.length<12){const m=take('flash',flashGeo,0xffb347);m.position.set(x,y,z);flashes.push({m,t:0,dur:0.3+p*0.08,size:2.2*p});}
      const d=Math.hypot(x-G.listener.x,z-G.listener.z);
      G.shake=Math.max(G.shake,Math.min(1.6,p*0.5*(1-Math.min(1,d/60))));
      if(d<80)G.sfx.boom(p,x,z);
      // onde de choc, débris, fumée persistante, braises, trace au sol
      const gy=fx.ground?fx.ground(x,z):0;
      if(rings.length<10){const m=take('ring',ringGeo,0xffd9a0,0.8);m.rotation.x=-Math.PI/2;m.position.set(x,gy+0.3,z);rings.push({m,t:0,dur:0.35+p*0.06,size:3+p*2.6});}
      if(!G.fxLow)for(let i=0;i<3+p*2;i++){const a=Math.random()*TAU,sp=R(3,9)*Math.sqrt(p);fx.spawn(x,y+0.5,z,Math.cos(a)*sp,R(8,16),Math.sin(a)*sp,R(0.35,0.7)*Math.sqrt(p),i%2?0x2a2630:0x55505e,R(1,1.8),true);}
      for(let i=0;i<2+p*2;i++)fx.spawn(x+R(-1,1)*p,y+R(1,3),z+R(-1,1)*p,R(-0.6,0.6),R(1.5,3.5),R(-0.6,0.6),R(1.4,2.4)*Math.sqrt(p),i%3?0x24202c:0x403a48,R(1.8,3),false);
      if(!G.fxLow)for(let i=0;i<4+p*2;i++)fx.spawn(x+R(-1,1),y+R(0,1),z+R(-1,1),R(-3,3),R(6,12),R(-3,3),0.18,0xffb040,R(0.8,1.6),true);
      if(p>=1.5){if(scorch.length>=14)give(scorch.shift().m);
        const m=take('scorch',flatGeo,undefined,0.85);m.rotation.x=-Math.PI/2;m.rotation.z=Math.random()*TAU;
        const sc=2.2+p*1.6;m.scale.set(sc,sc,1);m.position.set(x,gy+0.08,z);m.renderOrder=-1;scorch.push({m,t:0});}
    },
    sparks(x,y,z,color){for(let i=0;i<4;i++)fx.spawn(x,y,z,R(-6,6),R(2,8),R(-6,6),0.3,color,0.25,true,starGeo);fx.puff(x,y,z,0.7,0xffffff,0.18,0.5,true);},
    /* boule bouffante : grossit vite puis s'estompe ; hot = feu (lumineux), sinon fumée ombrée qui monte */
    puff(x,y,z,size,color,life,rise,hot){
      if(puffs.length>(G.fxLow?30:70))return;
      const m=take(hot?'puffH':'puffS',puffGeo,color);
      m.position.set(x,y,z);m.rotation.set(Math.random()*3,Math.random()*3,0);m.scale.setScalar(size*0.3);puffs.push({m,t:0,life,size,rise});},
    /* anneau qui s'étend au sol (capture, bonus) */
    ring(x,y,z,color,size){if(rings.length>=14)return;const m=take('ring',ringGeo,color||0xffffff,0.8);
      m.rotation.x=-Math.PI/2;m.position.set(x,y+0.3,z);rings.push({m,t:0,dur:0.6,size:size||8});},
    /* chiffre flottant (dégâts) */
    num(x,y,z,text,color){
      let o=numPool.pop();
      if(!o){const cv=document.createElement('canvas');cv.width=128;cv.height=64;const tex=new THREE.CanvasTexture(cv);tex.minFilter=THREE.LinearFilter;
        const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false,depthWrite:false}));sp.renderOrder=999;o={sp,cv,tex};}
      const g=o.cv.getContext('2d');g.clearRect(0,0,128,64);g.font="64px 'Lilita One',sans-serif";g.textAlign='center';g.textBaseline='middle';
      g.lineWidth=10;g.strokeStyle='#1a1430';g.strokeText(text,64,34);g.fillStyle=color||'#fff';g.fillText(text,64,34);o.tex.needsUpdate=true;
      o.sp.position.set(x+R(-0.6,0.6),y,z+R(-0.6,0.6));o.sp.material.opacity=1;o.t=0;o.y0=o.sp.position.y;scene.add(o.sp);nums.push(o);},
    zap(x1,y1,z1,x2,y2,z2,color){
      const n=7,pts=[];for(let i=0;i<=n;i++){const k=i/n,j=i===0||i===n?0:1;pts.push(new THREE.Vector3(x1+(x2-x1)*k+R(-0.8,0.8)*j,y1+(y2-y1)*k+R(-0.8,0.8)*j,z1+(z2-z1)*k+R(-0.8,0.8)*j));}
      const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:color||0x9ff4ff,transparent:true}));scene.add(l);zaps.push({l,t:0.14});
      fx.spawn(x2,y2,z2,0,1,0,0.8,0xffffff,0.12,false);
    },
    update(dt){
      inst.forEach(I=>I.count=0);
      for(let i=pn-1;i>=0;i--){const o=i*13;PA[o+6]-=dt;
        if(PA[o+6]<=0){pn--;if(i!==pn){PA.copyWithin(o,pn*13,pn*13+13);PC[i]=PC[pn];}continue;}
        PA[o]+=PA[o+3]*dt;PA[o+1]+=PA[o+4]*dt;PA[o+2]+=PA[o+5]*dt;
        if(PA[o+11]){PA[o+4]-=28*dt;const fl=PA[o+12];if(PA[o+1]<fl){PA[o+1]=fl;PA[o+4]*=-0.4;PA[o+3]*=0.7;PA[o+5]*=0.7;}}else{PA[o+3]*=0.96;PA[o+5]*=0.96;}
        PA[o+9]+=dt*5;PA[o+10]+=dt*4;const c=PC[i],I=instOf(PG[c>>>31]);
        _q.setFromEuler(_e.set(PA[o+9],PA[o+10],0));_m4.compose(_v.set(PA[o],PA[o+1],PA[o+2]),_q,_s.setScalar(PA[o+8]*(PA[o+6]/PA[o+7])));
        I.setMatrixAt(I.count,_m4);I.setColorAt(I.count,_c.setHex(c&0xffffff));I.count++;}
      inst.forEach(I=>{if(I.count){I.instanceMatrix.needsUpdate=true;I.instanceColor.needsUpdate=true;}});
      for(let i=flashes.length-1;i>=0;i--){const f=flashes[i];f.t+=dt;const k=f.t/f.dur;
        if(k>=1){give(f.m);flashes.splice(i,1);continue;}
        f.m.scale.setScalar(f.size*(0.4+k));f.m.material.opacity=1-k;}
      for(let i=puffs.length-1;i>=0;i--){const q=puffs[i];q.t+=dt;const k=q.t/q.life;
        if(k>=1){give(q.m);puffs.splice(i,1);continue;}
        q.m.scale.setScalar(q.size*(0.3+0.9*(1-Math.pow(1-Math.min(1,k*2.2),3))));q.m.position.y+=q.rise*dt;q.m.material.opacity=k<0.55?1:1-(k-0.55)/0.45;}
      for(let i=nums.length-1;i>=0;i--){const o=nums[i];o.t+=dt;const k=o.t/0.9;
        if(k>=1){scene.remove(o.sp);numPool.push(o);nums.splice(i,1);continue;}
        const pop=k<0.15?0.6+k/0.15*0.6:1.2-Math.min(0.2,(k-0.15));o.sp.scale.set(3.2*pop,1.6*pop,1);o.sp.position.y=o.y0+k*2.6;o.sp.material.opacity=k<0.7?1:1-(k-0.7)/0.3;}
      for(let i=rings.length-1;i>=0;i--){const r=rings[i];r.t+=dt;const k=r.t/r.dur;
        if(k>=1){give(r.m);rings.splice(i,1);continue;}
        const e=1-Math.pow(1-k,2);r.m.scale.set(r.size*e,r.size*e,1);r.m.material.opacity=0.8*(1-k);}
      for(let i=scorch.length-1;i>=0;i--){const o=scorch[i];o.t+=dt;if(o.t>12){o.m.material.opacity=Math.max(0,0.85*(1-(o.t-12)/4));if(o.t>16){give(o.m);scorch.splice(i,1);}}}
      for(let i=zaps.length-1;i>=0;i--){const z=zaps[i];z.t-=dt;if(z.t<=0){scene.remove(z.l);z.l.geometry.dispose();z.l.material.dispose();zaps.splice(i,1);}else z.l.material.opacity=z.t/0.14;}
    },
    clear(){pn=0;inst.forEach(I=>I.count=0);puffs.forEach(q=>give(q.m));puffs.length=0;nums.forEach(o=>{scene.remove(o.sp);numPool.push(o);});nums.length=0;rings.forEach(r=>give(r.m));rings.length=0;scorch.forEach(o=>give(o.m));scorch.length=0;flashes.forEach(f=>give(f.m));flashes.length=0;zaps.forEach(z=>scene.remove(z.l));zaps.length=0;}
  };
  return fx;
};

/* ---------- audio ---------- */
/* chaîne : sons -> bus (effets / musique / ambiance) -> maître -> compresseur ; envoi vers une réverbération pour les explosions */
const A=G.audio={ctx:null,master:null,muted:G.store.get('cops_muted','0')==='1',musicOn:false,next:0,step:0,noise:null,lastBoom:0,
  mood:0.4,moodT:0.4,theme:'secteur',amb:[],evT:0,duck:0};
G.initAudio=function(){
  if(A.ctx){if(A.ctx.state==='suspended')A.ctx.resume();return;}
  try{const c=A.ctx=new(window.AudioContext||window.webkitAudioContext)({latencyHint:'balanced'});
    const comp=c.createDynamicsCompressor();comp.threshold.value=-16;comp.ratio.value=4;comp.attack.value=0.003;comp.release.value=0.25;comp.connect(c.destination);
    const gn=(v,to)=>{const g=c.createGain();g.gain.value=v;g.connect(to);return g;};
    A.master=gn(A.muted?0:0.9,comp);A.sfxBus=gn(1,A.master);A.musBus=gn(0.75,A.master);A.ambBus=gn(0,A.master);
    A.noise=c.createBuffer(1,c.sampleRate,c.sampleRate);const d=A.noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    // réverbération : réponse impulsionnelle synthétique (bruit à décroissance exponentielle, stéréo)
    const len=c.sampleRate*1.2|0,ir=c.createBuffer(2,len,c.sampleRate);
    for(let ch=0;ch<2;ch++){const b=ir.getChannelData(ch);for(let i=0;i<len;i++)b[i]=(Math.random()*2-1)*Math.pow(1-i/len,3);}
    const rev=c.createConvolver();rev.buffer=ir;rev.connect(A.master);A.rev=gn(0.32,rev);
    const mr=gn(0.25,A.rev);A.musBus.connect(mr);
    startAmbience();
  }catch(e){A.ctx=null;}
};
/* sortie d'un son : panoramique et volume selon la position (x,z) par rapport à l'auditeur ; rev = part envoyée en réverbération */
function out(x,z,rev,bus){
  const c=A.ctx;let node=bus||A.sfxBus;
  if(x!==undefined&&c.createStereoPanner){const p=c.createStereoPanner();p.pan.value=Math.max(-0.85,Math.min(0.85,(x-G.listener.x)/(G.camFlip?-35:35)));p.connect(node);node=p;}
  if(rev){const g=c.createGain();g.gain.value=1;g.connect(node);const r=c.createGain();r.gain.value=rev;g.connect(r);r.connect(A.rev);return g;}
  return node;
}
function tone(f,dur,type,vol,f2,when,dest){
  if(!A.ctx||A.muted)return;const t=when||A.ctx.currentTime;const o=A.ctx.createOscillator(),g=A.ctx.createGain();
  o.type=type;o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+dur);
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);o.connect(g);g.connect(dest||A.sfxBus);o.start(t);o.stop(t+dur+0.02);
}
function noise(dur,vol,cut,when,dest,type,q,cut2){
  if(!A.ctx||A.muted)return;const t=when||A.ctx.currentTime;const s=A.ctx.createBufferSource();s.buffer=A.noise;
  const f=A.ctx.createBiquadFilter();f.type=type||'lowpass';f.frequency.setValueAtTime(cut,t);f.frequency.exponentialRampToValueAtTime(cut2||80,t+dur);if(q)f.Q.value=q;
  const g=A.ctx.createGain();g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
  s.connect(f);f.connect(g);g.connect(dest||A.sfxBus);s.start(t,Math.random()*0.5);s.stop(t+dur+0.02);
}
const now=()=>A.ctx?A.ctx.currentTime:0;
const gates={},gate=(k,iv)=>{const t=now();if(t-(gates[k]||-9)<iv)return false;gates[k]=t;return true;};
const att=(x,z,r)=>x===undefined?1:Math.max(0,1-Math.hypot(x-G.listener.x,z-G.listener.z)/(r||60));
G.sfx={
  shot:()=>{if(!gate('s',0.03))return;noise(0.07,0.07,6000,0,0,'highpass',0.7,2500);tone(260,0.06,'square',0.03,90);},
  eshot:(x,z)=>{const k=att(x,z,50);if(k<=0||!A.ctx||!gate('e',0.04))return;const o=out(x,z);tone(340,0.09,'sawtooth',0.022*k,140,0,o);noise(0.06,0.03*k,3500,0,o);},
  /* explosion en couches : coup sourd, craquement, grondement, crépitements ; réverbérée et spatialisée */
  boom:(p,x,z)=>{if(!A.ctx||A.muted)return;const n=now();if(n-A.lastBoom<0.04)return;A.lastBoom=n;
    const k=att(x,z,80);if(k<=0.02)return;const o=out(x,z,0.5+Math.min(0.5,p*0.12)),v=k*(0.6+0.4*Math.min(1,p/3));
    tone(70+20/p,0.35+p*0.15,'sine',0.32*v,22,n,o);
    noise(0.12,0.35*v,5000,n,o,'lowpass',0,600);
    noise(0.5+p*0.35,Math.min(0.5,0.18+p*0.1)*v,1200+p*200,n+0.02,o);
    for(let i=0;i<3+p*2;i++)noise(0.05,0.08*v*Math.random(),3000+Math.random()*4000,n+0.08+Math.random()*(0.4+p*0.2),o,'bandpass',2,1500);
    if(p>=2.5){A.duck=Math.min(1,A.duck+0.6*k);G.vibrate&&G.vibrate(40);}},
  missile:()=>{tone(180,0.35,'sawtooth',0.04,900);noise(0.45,0.08,1200,0,0,'bandpass',1.5,5000);},
  hit:()=>{if(!gate('h',0.05))return;tone(140,0.12,'square',0.07,60);noise(0.08,0.08,2500);},
  pick:()=>{tone(600,0.1,'triangle',0.08,1200);tone(900,0.15,'triangle',0.06,1800,now()+0.08);tone(1350,0.2,'triangle',0.05,2400,now()+0.16);},
  trans:()=>{tone(140,0.35,'square',0.05,700);noise(0.2,0.06,3000);tone(2000,0.05,'square',0.02,1500,now()+0.3);},boost:()=>{noise(0.5,0.12,4000);tone(90,0.5,'sawtooth',0.05,300);},
  alarm:()=>{for(let i=0;i<3;i++)tone(700,0.18,'square',0.05,500,now()+i*0.4);},
  buy:()=>{tone(440,0.08,'square',0.05,880);tone(660,0.12,'square',0.05,1320,now()+0.09);},
  deny:()=>tone(160,0.18,'square',0.06,110),
  zap:()=>{tone(1400,0.12,'sawtooth',0.04,300);noise(0.08,0.05,6000);},flame:()=>noise(0.14,0.06,1800,0,0,'lowpass',0,400),
  capture:()=>{tone(520,0.12,'triangle',0.08,780);tone(780,0.2,'triangle',0.07,1040,now()+0.12);},
  step:(x,z)=>{const k=att(x,z,30);if(k<=0||!A.ctx||!gate('st',0.07))return;const o=out(x,z);tone(85,0.09,'sine',0.11*k,38,0,o);noise(0.06,0.05*k,500,0,o);},
  lift:(x,z)=>{const k=att(x,z,35);if(k<=0||!A.ctx)return;tone(110,0.3,'sawtooth',0.018*k,115,0,out(x,z));}
};
/* ---------- musique procédurale : thème par carte, intensité selon le combat ---------- */
// root : note MIDI ; prog : accords (décalage, mineur?) sur 4 mesures
const THEMES={secteur:{bpm:132,root:45,prog:[[0,1],[-4,0],[-2,0],[-5,0]],amb:'city'},
  port:{bpm:122,root:50,prog:[[0,1],[3,0],[-2,0],[-4,0]],amb:'port'},
  collines:{bpm:116,root:52,prog:[[0,1],[-4,0],[0,1],[-2,0]],amb:'hills'},
  missions:{bpm:138,root:45,prog:[[0,1],[1,0],[-2,0],[-4,0]],amb:'city'}};
const mf=n=>440*Math.pow(2,(n-69)/12);
function voice(f,dur,type,vol,when,cut,dest,det){
  const c=A.ctx,o=c.createOscillator(),g=c.createGain(),fl=c.createBiquadFilter();o.type=type;o.frequency.value=f;if(det)o.detune.value=det;
  fl.type='lowpass';fl.frequency.value=cut;g.gain.setValueAtTime(0.0001,when);g.gain.linearRampToValueAtTime(vol,when+Math.min(0.02,dur*0.2));
  g.gain.setValueAtTime(vol,when+dur*0.6);g.gain.exponentialRampToValueAtTime(0.0001,when+dur);o.connect(fl);fl.connect(g);g.connect(dest||A.musBus);o.start(when);o.stop(when+dur+0.05);
}
G.setTheme=function(id){A.theme=THEMES[id]?id:'secteur';A.moodT=0.4;A.step=0;startAmbience();};
G.musicMood=function(v){A.moodT=Math.max(0,Math.min(1,v));};
G.musicTick=function(){
  if(!A.ctx)return;
  const T=THEMES[A.theme],c=A.ctx,t0=c.currentTime;
  A.mood+=(A.moodT-A.mood)*0.02;A.duck*=0.93;
  A.musBus.gain.setTargetAtTime(0.75*(1-A.duck*0.6),t0,0.05);
  A.ambBus.gain.setTargetAtTime(A.musicOn&&!A.muted?0.55*(1-A.mood*0.4):0,t0,0.4);
  if(!A.musicOn||A.muted)return;
  ambEvents(t0);
  const spb=60/T.bpm/4,hot=A.mood>0.6,mid=A.mood>0.3;
  // 0,4 s d'avance : une image lente (Android TV, GC) ne fait plus sauter de notes
  while(A.next<t0+0.4){
    if(A.next<t0-0.05)A.next=t0+0.02;
    const s=A.step%16,bar=(A.step>>4)%4,ch=T.prog[bar],r=T.root+ch[0],minor=ch[1],tw=A.next,third=minor?3:4;
    // batterie
    if(s===0||s===8||(hot&&(s===6||s===11)))tone(150,0.16,'sine',0.2,38,tw,A.musBus);
    if(mid&&(s===4||s===12)){noise(0.14,0.09,2200,tw,A.musBus,'bandpass',0.8,900);tone(190,0.08,'triangle',0.05,120,tw,A.musBus);}
    if(s%2===1||hot)noise(0.03,(s%4===2?0.03:0.018)*(hot?1.2:0.8),9000,tw,A.musBus,'highpass',0.5,7000);
    // basse : croches, octave sur les contretemps
    if(s%2===0){const n=r-12+(s%4===2&&mid?12:0);voice(mf(n),spb*1.8,'sawtooth',0.055,tw,500+A.mood*900);}
    // nappe : accord tenu sur la mesure
    if(s===0){for(const[iv,dt]of[[0,-7],[third,6],[7,-4],[12,5]])voice(mf(r+12+iv),spb*16,'sawtooth',0.012,tw,700+A.mood*500,null,dt);}
    // arpège en combat
    if(hot){const ar=[0,third,7,12,7,third][A.step%6];voice(mf(r+24+ar),spb*0.9,'square',0.016,tw,2600);}
    else if(mid&&s%4===0&&Math.random()<0.5){const ar=[0,third,7,10][(Math.random()*4)|0];voice(mf(r+24+ar),spb*3,'triangle',0.02,tw,3000);}
    A.next+=spb;A.step++;
  }
};
G.music=function(on){A.musicOn=on;if(A.ctx){if(on)A.next=A.ctx.currentTime+0.1;A.ambBus.gain.setTargetAtTime(on&&!A.muted?0.5:0,A.ctx.currentTime,0.3);}};
/* ---------- ambiance : boucles de bruit filtrées (ville, port, vent) et événements lointains ---------- */
function loopNoise(type,f,q,vol,lfoF,lfoAmt,target){
  const c=A.ctx,s=c.createBufferSource();s.buffer=A.noise;s.loop=true;const fl=c.createBiquadFilter();fl.type=type;fl.frequency.value=f;fl.Q.value=q||0.7;
  const g=c.createGain();g.gain.value=vol;s.connect(fl);fl.connect(g);g.connect(A.ambBus);s.start();
  if(lfoF){const l=c.createOscillator(),la=c.createGain();l.frequency.value=lfoF;la.gain.value=lfoAmt;l.connect(la);la.connect(target==='f'?fl.frequency:g.gain);l.start();A.amb.push(l);}
  A.amb.push(s);
}
function startAmbience(){
  if(!A.ctx)return;A.amb.forEach(n=>{try{n.stop();}catch(e){}});A.amb=[];
  const k=THEMES[A.theme].amb;
  if(k==='city'){loopNoise('lowpass',260,0.7,0.35);loopNoise('bandpass',900,0.6,0.05,0.07,0.03);}
  else if(k==='port'){loopNoise('lowpass',420,0.6,0.32,0.11,0.2);loopNoise('bandpass',1800,0.5,0.03,0.17,0.02);}
  else{loopNoise('bandpass',520,1.2,0.22,0.09,300,'f');loopNoise('lowpass',180,0.6,0.2);}
}
function ambEvents(t){
  if(t<A.evT)return;A.evT=t+8+Math.random()*14;const k=THEMES[A.theme].amb,o=A.ambBus,r=Math.random();
  if(k==='city'){if(r<0.5){for(let i=0;i<4;i++){tone(620,0.55,'triangle',0.02,820,t+i*1.1,o);tone(820,0.55,'triangle',0.02,620,t+i*1.1+0.55,o);}}
    else{for(let i=0;i<2;i++)noise(0.9,0.05,700,t+i*0.25,o,'lowpass',0,90);}}
  else if(k==='port'){if(r<0.5){tone(73,2.2,'sawtooth',0.035,70,t,o);tone(110,2.2,'sawtooth',0.02,105,t,o);}else for(let i=0;i<3;i++)tone(2200,0.12,'triangle',0.012,1500,t+i*0.2,o);}
  else{if(r<0.5)for(let i=0;i<4;i++)tone(2600+Math.random()*900,0.07,'sine',0.012,3400,t+i*0.13,o);else noise(2.5,0.06,900,t,o,'bandpass',2,300);}
}
let lastSay=0,frVoice=null;
G.say=function(text){
  try{if(A.muted||!window.speechSynthesis)return;const t=performance.now();if(t-lastSay<1500)return;lastSay=t;
    if(!frVoice){const v=speechSynthesis.getVoices();frVoice=v.find(x=>/^fr/i.test(x.lang))||null;}
    const u=new SpeechSynthesisUtterance(text);u.lang='fr-FR';if(frVoice)u.voice=frVoice;u.rate=1.1;u.pitch=0.8;u.volume=0.9;speechSynthesis.speak(u);}catch(e){}
};

/* ---------- contrôles ---------- */
const input=G.input={mx:0,my:0,ax:0,ay:0,fire:false,mouse:false,mouseDown:false,mX:0,mY:0};
const keys=G.keys={};
const sticks={L:{id:null,ox:0,oy:0,x:0,y:0,el:$('stickL')},R:{id:null,ox:0,oy:0,x:0,y:0,el:$('stickR')},
  L1:{id:null,ox:0,oy:0,x:0,y:0,el:$('stickL1')},R1:{id:null,ox:0,oy:0,x:0,y:0,el:$('stickR1')}};
G.split=false;
const RAD=55;
G.playing=false;G.active=null;
function stickMove(st,cx,cy){let dx=cx-st.ox,dy=cy-st.oy;const l=Math.hypot(dx,dy);if(l>RAD){dx*=RAD/l;dy*=RAD/l;}st.x=dx/RAD;st.y=dy/RAD;st.el.firstChild.style.transform=`translate(${dx}px,${dy}px)`;}
$('touch').addEventListener('pointerdown',e=>{
  e.preventDefault();G.initAudio();if(!G.playing)return;
  if(e.pointerType==='mouse'){input.mouse=true;input.mouseDown=true;input.mX=e.clientX;input.mY=e.clientY;return;}
  input.mouse=false;
  const st=G.split?[sticks.L,sticks.R,sticks.L1,sticks.R1][Math.min(3,Math.floor(e.clientX/(innerWidth/4)))]:(e.clientX<innerWidth/2?sticks.L:sticks.R);if(st.id!==null)return;
  st.id=e.pointerId;st.ox=e.clientX;st.oy=e.clientY;st.x=st.y=0;st.el.style.display='block';st.el.style.left=st.ox+'px';st.el.style.top=st.oy+'px';st.el.firstChild.style.transform='';
  $('ghL').style.display=$('ghR').style.display='none';
});
addEventListener('pointermove',e=>{
  if(e.pointerType==='mouse'){input.mX=e.clientX;input.mY=e.clientY;return;}
  for(const k in sticks){const st=sticks[k];if(st.id===e.pointerId)stickMove(st,e.clientX,e.clientY);}
},{passive:true});
function release(e){
  if(e.pointerType==='mouse'){input.mouseDown=false;return;}
  for(const k in sticks){const st=sticks[k];if(st.id===e.pointerId){st.id=null;st.x=st.y=0;st.el.style.display='none';}}
}
addEventListener('pointerup',release);addEventListener('pointercancel',release);
addEventListener('contextmenu',e=>e.preventDefault());
G.resetSticks=function(){for(const k in sticks){const st=sticks[k];st.id=null;st.x=st.y=0;st.el.style.display='none';}input.mouseDown=false;};
function act(name,who){G.initAudio();if(G.active&&G.active.action)G.active.action(name,who||0);}
G.act=act;
addEventListener('keydown',e=>{
  if(e.target&&e.target.tagName==='INPUT')return;
  const rep=keys[e.code];keys[e.code]=true;G.initAudio();if(rep)return;
  if(G.split){ // J1 : ZQSD + F tir, G spécial, H transformer, T mine · J2 : flèches + L tir, K spécial, J transformer, I mine
    const m={KeyG:['special',0],KeyH:['transform',0],KeyT:['heavy',0],KeyY:['tab',0],KeyK:['special',1],KeyJ:['transform',1],KeyI:['heavy',1],KeyO:['tab',1],KeyV:['super',0],KeyU:['super',1]}[e.code];
    if(m)act(m[0],m[1]);if(e.code==='Escape'||e.code==='KeyP')act('pause');if(e.code.startsWith('Arrow'))e.preventDefault();return;}
  if(e.code==='Space'){act('special');e.preventDefault();}
  if(e.code==='ShiftLeft'||e.code==='ShiftRight'||e.code==='KeyE')act('transform');
  if(e.code==='KeyF'||e.code==='KeyR')act('heavy');
  if(e.code==='KeyC'||e.code==='KeyX')act('super');
  if(e.code==='KeyU')act('tab');
  if(e.code==='Escape'||e.code==='KeyP')act('pause');
});
addEventListener('keyup',e=>{keys[e.code]=false;});
G.btn=function(id,fn){$(id).addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();G.initAudio();fn(e);});};
G.btn('btnSpecial',()=>act('special'));
G.btn('btnMode',()=>act('transform'));
G.btn('btnHeavy',()=>act('heavy'));
G.btn('btnSuper',()=>act('super'));
G.btn('btnPause',()=>act('pause'));
G.btn('btnMute',()=>{A.muted=!A.muted;if(A.master)A.master.gain.value=A.muted?0:0.9;G.store.set('cops_muted',A.muted?'1':'0');$('btnMute').style.opacity=A.muted?0.4:1;});
$('btnMute').style.opacity=A.muted?0.4:1;
document.addEventListener('visibilitychange',()=>{if(document.hidden)act('hidden');});
const tmpV=new THREE.Vector3();
/* manettes : stick gauche déplacer, stick droit viser/tirer (ou gâchette droite), A spécial, B transformer, X mine,
   croix : achats (haut Bélier, droite Hélico, bas Titan, gauche Zeppelin), LB/RB voie */
const padPrev=[[],[]];
function pad(i){try{const ps=navigator.getGamepads?navigator.getGamepads():[];const list=[];for(const p of ps)if(p&&p.connected)list.push(p);return list[i]||null;}catch(e){return null;}}
const dz=v=>Math.abs(v)<0.18?0:v;
let gpShown=false;
G.pollPads=function(){
  const gp=!!pad(0);if(gp!==gpShown){gpShown=gp;document.body.classList.toggle('gp',gp);} // badges des boutons manette
  if(G.padUI&&G.padUI.active()){for(let i=0;i<2;i++){const p=pad(i);if(p)padPrev[i]=p.buttons.map(x=>x.pressed);}return;}
  for(let i=0;i<2;i++){const p=pad(i);if(!p)continue;const who=G.split?i:0;if(!G.split&&i>0)break;
    const b=p.buttons.map(x=>x.pressed),prev=padPrev[i];
    const map={0:'special',1:'transform',2:'heavy',3:'tab',6:'super',9:'pause',12:'buy:tank',15:'buy:gun',13:'buy:dread',14:'buy:fort',4:'lane:-1',5:'lane:1'};
    for(const k in map)if(b[k]&&!prev[k])act(map[k],who);
    padPrev[i]=b;}
};
function padInput(i,o){
  if(G.padUI&&G.padUI.active())return;
  const p=pad(i);if(!p)return;
  const mx=dz(p.axes[0]||0),my=dz(p.axes[1]||0),ax=dz(p.axes[2]||0),ay=dz(p.axes[3]||0);
  if(mx||my){o.mx=mx;o.my=my;}
  if(ax||ay){o.ax=ax;o.ay=ay;o.fire=Math.hypot(ax,ay)>0.3;}
  if(p.buttons[7]&&p.buttons[7].pressed)o.fire=true;
}
/* entrée d'un joueur en écran partagé */
G.readPlayer=function(i,flip){
  const L=i?sticks.L1:sticks.L,Rs=i?sticks.R1:sticks.R,o={mx:L.x,my:L.y,ax:Rs.x,ay:Rs.y,fire:Math.hypot(Rs.x,Rs.y)>0.25};
  const k=i?{u:'ArrowUp',d:'ArrowDown',l:'ArrowLeft',r:'ArrowRight',f:'KeyL'}:{u:'KeyW',d:'KeyS',l:'KeyA',r:'KeyD',f:'KeyF'};
  if(keys[k.u])o.my-=1;if(keys[k.d])o.my+=1;if(keys[k.l])o.mx-=1;if(keys[k.r])o.mx+=1;if(keys[k.f])o.fire=true;
  padInput(i,o);
  const l=Math.hypot(o.mx,o.my);if(l>1){o.mx/=l;o.my/=l;}
  if(flip){o.mx=-o.mx;o.my=-o.my;o.ax=-o.ax;o.ay=-o.ay;}
  return o;
};
G.readInput=function(px,pz){
  let mx=sticks.L.x,my=sticks.L.y;
  if(keys.KeyW||keys.ArrowUp)my-=1;if(keys.KeyS||keys.ArrowDown)my+=1;if(keys.KeyA||keys.ArrowLeft)mx-=1;if(keys.KeyD||keys.ArrowRight)mx+=1;
  const l=Math.hypot(mx,my);if(l>1){mx/=l;my/=l;}input.mx=mx;input.my=my;
  if(input.mouse){
    tmpV.set(px,3,pz).project(camera);
    const sx=(tmpV.x+1)/2*innerWidth,sy=(1-tmpV.y)/2*innerHeight,dx=input.mX-sx,dy=input.mY-sy,dl=Math.hypot(dx,dy)||1;
    input.ax=dx/dl;input.ay=dy/dl;input.fire=input.mouseDown;
  }else{input.ax=sticks.R.x;input.ay=sticks.R.y;input.fire=Math.hypot(sticks.R.x,sticks.R.y)>0.25;}
  const pi={mx:input.mx,my:input.my,ax:input.ax,ay:input.ay,fire:input.fire};padInput(0,pi);Object.assign(input,pi);
  {const l2=Math.hypot(input.mx,input.my);if(l2>1){input.mx/=l2;input.my/=l2;}}
  if(G.camFlip){input.mx=-input.mx;input.my=-input.my;input.ax=-input.ax;input.ay=-input.ay;}
  return input;
};

/* ---------- HUD commun ---------- */
const hud=G.hud={heatWrap:$('heatWrap'),heatFill:$('heatFill'),hpFill:$('hpFill'),hpBar:$('hpBar'),mode:$('modeTxt'),score:$('scoreTxt'),obj:$('objTxt'),bossWrap:$('bossWrap'),bossLbl:$('bossLbl'),bossFill:$('bossFill'),msg:$('msg'),dmg:$('dmg'),special:$('btnSpecial'),modeBtn:$('btnMode'),msgT:0,last:''};
G.message=function(t,d,color){hud.msg.textContent=t;hud.msg.style.opacity=1;hud.msg.style.color=color||'#fff';hud.msgT=d||2.5;hud.msg.classList.remove('pop');void hud.msg.offsetWidth;hud.msg.classList.add('pop');};
G.hudTick=function(dt){if(hud.msgT>0){hud.msgT-=dt;if(hud.msgT<=0)hud.msg.style.opacity=0;}};
G.hudPilot=function(p,scoreText,objText){
  const hpP=Math.max(0,p.hp/p.maxHp),car=p.mode==='car';
  const key=Math.round(hpP*100)+'|'+scoreText+'|'+objText+'|'+p.mode;
  if(key!==hud.last){hud.last=key;
    hud.hpFill.style.width=(hpP*100)+'%';hud.hpBar.classList.toggle('low',hpP<0.3);
    hud.score.textContent=scoreText;hud.obj.textContent=objText;hud.mode.textContent=car?'MODE HOVERCAR':'MODE ROBOT';
    hud.special.textContent=car?'TURBO':'MISSILES';}
  hud.special.style.setProperty('--p',(car?1-Math.max(0,p.boostCd)/3:1-Math.max(0,p.missCd)/(p.missMax||5)).toFixed(2));
  hud.modeBtn.style.setProperty('--p',(1-Math.max(0,p.transT)/0.6).toFixed(2));
  if(p.heatOn){hud.heatWrap.style.display='block';hud.heatFill.style.width=(p.heat*100).toFixed(0)+'%';hud.heatWrap.classList.toggle('hot',p.hot);}else hud.heatWrap.style.display='none';
};
G.flashDamage=function(){hud.dmg.style.opacity=0.9;setTimeout(()=>hud.dmg.style.opacity=0,120);};
G.showGame=function(on){
  $('hud').style.display=on?'block':'none';
  ['btnPause','btnMute'].forEach(id=>$(id).style.display=on?'block':'none');
  ['btnSpecial','btnMode'].forEach(id=>$(id).style.display=on?'flex':'none');
  const touchy=matchMedia('(pointer:coarse)').matches;
  $('ghL').style.display=$('ghR').style.display=on&&touchy?'block':'none';
  $('btnHeavy').style.display='none';$('hqBars').style.display='none';$('heatWrap').style.display='none';
  if(!on){G.resetSticks();$('bossWrap').style.display='none';}
  hud.last='';
};

/* ---------- formes arrondies (style cartoon) ---------- */
/* boîte arrondie : sphère déformée en super-ellipsoïde (e petit = plus carré) */
const rbCache={};
G.rbox=function(w,h,d,e,seg){e=e||0.3;const k=[w,h,d,e,seg].join('_');if(rbCache[k])return rbCache[k];
  const g=new THREE.SphereGeometry(1,seg||16,seg?Math.max(6,seg*0.75|0):12),p=g.attributes.position,f=v=>Math.sign(v)*Math.pow(Math.abs(v),e);
  for(let i=0;i<p.count;i++)p.setXYZ(i,f(p.getX(i))*w/2,f(p.getY(i))*h/2,f(p.getZ(i))*d/2);
  g.computeVertexNormals();return rbCache[k]=g;};
const rb=(w,h,d,e,mat,x,y,z,par)=>part(G.rbox(w,h,d,e),mat,x,y,z,par);

/* ---------- modèles 3D externes (glTF) : chargés au démarrage, formes en code en secours ---------- */
G.models={};
/* texture d'équipe réduite à 1024 px : bleu d'origine ; rouge = teintes bleues -> rouge, cyan -> orange ; 2 = gang (vert) */
/* ---------- matériau du robot, des chars et de l'hélico ----------
   Une seule texture par modèle pour toutes les équipes : <modèle>_color.jpg (peinture, ombres de contact, joints ; ombrage seul sur les parties
   d'équipe) et <modèle>_mask.png (R = couleur d'équipe, V = parties à peindre, B = lumières, R et V ensemble = feux clignotants).
   Peinture calculée par tools/robot. Graphismes détaillés : matériau physique avec reflets ; simples : Phong. */
const ROBOT_T=[0x1c5ae0,0xd62a1e,0x2a9e28,0xee9a0c],ROBOT_G=[0x50e8ff,0xff9a30,0xa8ff38,0xffe040];
const robotTime={value:0},robotMats={},skinTex={};let robotEnv;
G.robotTime=robotTime;
/* décor de studio miniature pour les reflets : ciel, sol, deux panneaux lumineux */
function robotEnvMap(){
  if(robotEnv!==undefined)return robotEnv;robotEnv=null;
  try{const s=new THREE.Scene(),box=(w,h,d,c,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide}));m.position.set(x,y,z);s.add(m);return m;};
    const g=new THREE.SphereGeometry(40,24,16),c=[],P=g.attributes.position,a=new THREE.Color(0xa8c8f0),h=new THREE.Color(0xd8d4cc),b=new THREE.Color(0x4a4640),q=new THREE.Color();
    for(let i=0;i<P.count;i++){const y=P.getY(i)/40;q.copy(y>0?h:b).lerp(y>0?a:h,y>0?Math.min(1,y*1.6):Math.max(0,1+y*3));c.push(q.r,q.g,q.b);}
    g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));s.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.BackSide})));
    box(16,0.5,9,0xffffff,-8,26,8).material.color.setScalar(5);box(0.5,10,16,0xffffff,24,12,-4).material.color.setScalar(2.2);
    const pm=new THREE.PMREMGenerator(renderer);robotEnv=pm.fromScene(s,0.02).texture;pm.dispose();}catch(e){console.warn('reflets robot',e);}
  return robotEnv;
}
/* k : modèle (robot, tank, heavy, heli) ; paint : {c:couleur, k:métal} ou rien */
G.robotMat=(team,paint)=>skinMat('robot',team,paint);
function skinMat(k,team,paint){
  const robotTex=skinTex[k],id=k+team+'_'+(paint&&paint.c!==undefined?paint.c+(paint.k?'m':''):'');if(robotMats[id])return robotMats[id];
  const env=G.hi?robotEnvMap():null,pbr=!!env;
  const m=pbr?new THREE.MeshStandardMaterial({map:robotTex.color,envMap:env,envMapIntensity:0.34,roughness:0.45,metalness:0}):new THREE.MeshPhongMaterial({map:robotTex.color,shininess:38,specular:0x3a3a44});
  m.skinning=k==='robot';
  const U={tM:{value:robotTex.mask},uTeam:{value:new THREE.Color(ROBOT_T[team])},uGlow:{value:new THREE.Color(ROBOT_G[team])},uPaint:{value:new THREE.Color(paint&&paint.c!==undefined?paint.c:0xffffff)},uP:{value:new THREE.Vector2(paint&&paint.c!==undefined?1:0,paint&&paint.k?1:0)},uT:robotTime};
  m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,U);
    let f=sh.fragmentShader.replace('#include <common>',`#include <common>
uniform sampler2D tM;uniform vec3 uTeam,uGlow,uPaint;uniform vec2 uP;uniform float uT;vec3 rbBase;float rbTeam,rbPaint,rbLens,rbDark;`)
     .replace('#include <map_fragment>',`vec3 rbC=texture2D(map,vUv).rgb,rbM=texture2D(tM,vUv).rgb;
rbLens=rbM.r*rbM.g;rbTeam=rbM.r*(1.-rbM.g);rbPaint=rbM.g*(1.-rbM.r);
{float s=clamp(rbC.g*1.25,0.,1.),h=clamp((rbC.g-.8)*5.,0.,1.);
 vec3 t=mix(uTeam*mix(vec3(.3,.26,.42),vec3(1.),s),vec3(1.),h*.28);
 float l=dot(rbC,vec3(.3,.59,.11));vec3 p=uPaint*(l*l*.75+l*.38);
 rbBase=mix(mix(rbC,p,rbPaint*uP.x),t,rbTeam);}
rbDark=(1.-smoothstep(.18,.5,dot(rbC,vec3(.333))))*(1.-rbTeam);
diffuseColor.rgb*=rbBase*(1.-rbM.b*.88);`)
     .replace('#include <emissivemap_fragment>',`{vec3 V=normalize(vViewPosition),upV=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;
 float r=pow(1.-clamp(dot(V,normal),0.,1.),2.4)*smoothstep(-.35,.75,dot(normal,upV));
 totalEmissiveRadiance+=(rbBase*.55+vec3(.16,.19,.26))*r*.6+uGlow*rbM.b*(.95+.1*sin(uT*5.))+rbBase*rbBase*.07;
 float b=step(0.,sin(uT*9.+(rbC.r>rbC.b?0.:3.1416)));totalEmissiveRadiance+=rbBase*rbLens*(.15+.75*b);}`);
    if(pbr)f=f.replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(mix(.5,.4,rbTeam),.2,max(rbDark*.8,rbLens));roughnessFactor=mix(roughnessFactor,.24,rbPaint*uP.y);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=max(rbDark*.35,rbPaint*uP.y*.75);');
    sh.fragmentShader=f;};
  m.customProgramCacheKey=()=>'skin'+(pbr?'P':'S');
  return robotMats[id]=m;
}
const skinMats=k=>lazyMats(t=>skinMat(k,+t));
/* attributs compacts du fichier -> tableaux simples (fusion des pièces) */
function plainGeo(g){const o=new THREE.BufferGeometry();for(const k in g.attributes){const a=g.attributes[k],n=a.itemSize,f=new Float32Array(a.count*n);for(let i=0;i<a.count;i++){f[i*n]=a.getX(i);f[i*n+1]=a.getY(i);if(n>2)f[i*n+2]=a.getZ(i);}
  if(a.normalized){const d=(a.data?a.data.array:a.array) instanceof Int8Array?127:65535;for(let i=0;i<f.length;i++)f[i]/=d;}o.setAttribute(k,new THREE.BufferAttribute(f,n));}o.setIndex(g.index);return o;}
function teamTex(img,red,enc){
  const c=document.createElement('canvas');c.width=c.height=1024;const x=c.getContext('2d');x.drawImage(img,0,0,1024,1024);
        if(red){const d=x.getImageData(0,0,1024,1024),a=d.data;
          for(let i=0;i<a.length;i+=4){const r=a[i]/255,gg=a[i+1]/255,b=a[i+2]/255,mx=Math.max(r,gg,b),mn=Math.min(r,gg,b),l=(mx+mn)/2,dd=mx-mn;if(dd<0.12)continue;
            const sat=dd/(1-Math.abs(2*l-1));if(sat<0.3||l>0.86)continue;let h=mx===r?((gg-b)/dd)%6:mx===gg?(b-r)/dd+2:(r-gg)/dd+4;h*=60;if(h<0)h+=360;
            let nh=null;if(h>=198&&h<=265)nh=red===3?45+(h-230)*0.25:red===2?h-100:(h+140)%360;else if(h>=165&&h<198)nh=red===3?58:red===2?70:28;if(nh===null)continue;
            const C=(1-Math.abs(2*l-1))*sat,X=C*(1-Math.abs((nh/60)%2-1)),m=l-C/2,k=nh/60|0,rgb=[[C,X,0],[X,C,0],[0,C,X],[0,X,C],[X,0,C],[C,0,X]][k%6];
            a[i]=(rgb[0]+m)*255;a[i+1]=(rgb[1]+m)*255;a[i+2]=(rgb[2]+m)*255;}
          x.putImageData(d,0,0);}
  const t=new THREE.CanvasTexture(c);t.flipY=false;t.encoding=enc;t.anisotropy=4;return t;}
/* chars glTF (Tripo) livrés d'une seule pièce : découpés en caisse + tourelle (canon compris) pour que la tourelle pivote.
   Repère du modèle : sol à y=0 ; T = axe de la tourelle (x,z), hauteur du disque qui bouche le trou (y), rayon (r), test tourelle(x,y,z) par triangle. */
// petit char : longueur 1 sur x, canon vers -x
const TANK_T={k:'tank',x:0.05,z:0,r:0.17,y:0.295,tur:(x,y,z)=>y>0.295&&((x-0.05)**2+z*z<0.0289||(x<0.05&&Math.abs(z)<0.06))};
// gros char : longueur 1 sur z, canon vers +z (déjà dans l'axe du jeu)
const HEAVY_T={k:'heavy',x:0,z:-0.12,r:0.22,y:0.295,tur:(x,y,z)=>y>0.295&&((Math.abs(x)<0.22&&z>-0.34&&z<0.1)||(z>=0.1&&Math.abs(x+0.03)<0.07))};
function prepTank(g,T){
  let src=null;g.scene.traverse(o=>{if(o.isMesh&&!src)src=o;});
  const geo=plainGeo(src.geometry),P=geo.attributes.position,a=[],b=[];
  const I=geo.index?geo.index.array:Array.from({length:P.count},(_,i)=>i);
  for(let i=0;i<I.length;i+=3){let x=0,y=0,z=0;for(let k=0;k<3;k++){const v=I[i+k];x+=P.getX(v);y+=P.getY(v);z+=P.getZ(v);}x/=3;y/=3;z/=3;
    (T.tur(x,y,z)?b:a).push(I[i],I[i+1],I[i+2]);}
  const sub=ix=>{const q=new THREE.BufferGeometry();for(const k in geo.attributes)q.setAttribute(k,geo.attributes[k]);q.setIndex(ix);q.computeBoundingSphere();return q;};
  return {hull:sub(a),tur:sub(b),T,cap:new THREE.CircleGeometry(T.r,20),mats:skinMats(T.k)};
}
// matériaux bleu / rouge ; tint : teinte d'équipe + éclaircissement (texture PBR sombre une fois en Lambert)
function teamMats(map,bright,tint){const mk=red=>{const m=new THREE.MeshLambertMaterial({map:teamTex(map.image,red,map.encoding),side:THREE.DoubleSide});
  m.color.set(tint?(red===3?0xfff0c0:red===2?0xd8ffcc:red?0xffccc4:0xcce0ff):0xffffff).multiplyScalar(bright);return m;};
  return lazyMats(mk);}
// vert (gang ou 3e joueur) et jaune (4e joueur) : créés à la première utilisation
function lazyMats(mk){const a=[mk(false),mk(true)],c={};for(const k of[2,3])Object.defineProperty(a,k,{get:()=>c[k]||(c[k]=mk(k))});return a;}
/* hélico : une pièce (avant +z) ; les rotors, animés, sont ajoutés par makeUnit */
function prepHeli(g){let src=null;g.scene.traverse(o=>{if(o.isMesh&&!src)src=o;});return {geo:plainGeo(src.geometry),mats:skinMats('heli')};}
/* voiture de police (forme « car » du robot) : une seule pièce, avant vers +x, longueur 1 */
function prepCar(g){let src=null;g.scene.traverse(o=>{if(o.isMesh&&!src)src=o;});return {geo:src.geometry,mats:teamMats(src.material.map,1.15,false)};}
G.loadModels=function(done){
  let finished=false,left=8,rbScene=null;const end=()=>{if(!finished){finished=true;G.ready=true;done();}},one=()=>{if(--left<=0)end();};setTimeout(end,6000);
  if(!THREE.GLTFLoader){end();return;}
  const loader=new THREE.GLTFLoader();
  // robot : modèle et ses deux textures ; s'il en manque une, le robot simple dessiné par le code le remplace
  const tex={},ready=()=>{if(rbScene&&tex.color&&tex.mask)try{skinTex.robot=tex;G.models.robot={scene:rbScene,mats:skinMats('robot')};}catch(e){console.warn('modèle robot',e);}one();};
  loader.load('models/robot.glb',g=>{rbScene=g.scene;ready();},undefined,one);
  for(const[k,f]of[['color','robot_color.jpg'],['mask','robot_mask.png']])
    new THREE.TextureLoader().load('models/'+f,t=>{t.flipY=false;t.anisotropy=4;tex[k]=t;ready();},undefined,one);
  // chars et hélico : prêts quand le modèle et ses deux textures sont là
  for(const[k,prep]of[['tank',g=>prepTank(g,TANK_T)],['heavy',g=>prepTank(g,HEAVY_T)],['heli',prepHeli]]){
    let scene=null,n=0;const t={},step=()=>{if(++n<3)return;if(scene&&t.color&&t.mask)try{skinTex[k]=t;G.models[k]=prep(scene);}catch(e){console.warn('modèle '+k,e);}one();};
    loader.load(`models/${k}.glb`,g=>{scene=g;step();},undefined,step);
    for(const[q,x]of[['color','jpg'],['mask','png']])new THREE.TextureLoader().load(`models/${k}_${q}.${x}`,i=>{i.flipY=false;i.anisotropy=4;t[q]=i;step();},undefined,step);}
  loader.load('models/car.glb',g=>{try{G.models.car=prepCar(g);}catch(e){console.warn('modèle voiture',e);}one();},undefined,one);
};
/* robot issu du modèle glTF (squelette Mixamo) : renvoie les os animés par le code */
function gltfRobot(mech,team){
  const M3=G.models.robot,root=THREE.SkeletonUtils.clone(M3.scene);root.scale.setScalar(5.6);mech.add(root);
  const bones={};root.traverse(o=>{if(o.isSkinnedMesh){o.material=M3.mats[team];o.frustumCulled=false;o.userData.noflash=true;}
    if(o.isBone){const n=o.name.replace(/^mixamorig:?/,'');bones[n]=o;o.userData.rest=o.quaternion.clone();}});
  bones._root=root;prepRig(bones,root);return bones;
}
/* préparation du squelette : rotation des parents dans le repère du modèle, pose « bras-canons en avant » calculée une fois */
const _q=new THREE.Quaternion(),_q2=new THREE.Quaternion(),_qb=new THREE.Quaternion(),_v=new THREE.Vector3(),_v2=new THREE.Vector3(),_v3=new THREE.Vector3();
const AX={x:new THREE.Vector3(1,0,0),y:new THREE.Vector3(0,1,0),z:new THREE.Vector3(0,0,1)};
function parentQ(b,root){const rq=new THREE.Quaternion();root.getWorldQuaternion(rq);const pq=new THREE.Quaternion();b.parent.getWorldQuaternion(pq);return rq.invert().multiply(pq);}
function prepRig(B,root){
  const rot=root.rotation.y;root.rotation.y=0;root.updateMatrixWorld(true);
  for(const k in B)if(k!=='_root')B[k].userData.pq=parentQ(B[k],root);
  const toModel=(o,v)=>{o.getWorldPosition(v);return root.worldToLocal(v);};
  for(const[side,pre]of[[1,'Left'],[-1,'Right']]){const A=B[pre+'Arm'],F=B[pre+'ForeArm'],H=B[pre+'Hand'];if(!A||!F||!H)continue;
    // bras : vers l'avant, légèrement écarté et vers le bas
    const a=toModel(A,new THREE.Vector3()),f=toModel(F,new THREE.Vector3());_v.subVectors(f,a).normalize();_v2.set(side*0.35,-0.25,1).normalize();
    _q.setFromUnitVectors(_v,_v2);let pq=A.userData.pq;A.userData.aim=pq.clone().invert().multiply(_q).multiply(pq).multiply(A.quaternion.clone());
    A.quaternion.copy(A.userData.aim);root.updateMatrixWorld(true);
    // avant-bras : dans l'axe, canon pointé droit devant
    const f2=toModel(F,new THREE.Vector3()),h2=toModel(H,new THREE.Vector3());_v.subVectors(h2,f2).normalize();_v2.set(side*0.05,-0.04,1).normalize();
    _q.setFromUnitVectors(_v,_v2);pq=parentQ(F,root);F.userData.aimPq=pq;F.userData.aim=pq.clone().invert().multiply(_q).multiply(pq).multiply(F.quaternion.clone());
    A.quaternion.copy(A.userData.rest);root.updateMatrixWorld(true);}
  root.rotation.y=rot;
}
/* rotation d'un os autour d'un axe du repère du modèle, appliquée à une orientation de base */
function boneRot(b,base,axis,ang,pq){pq=pq||b.userData.pq;_q.setFromAxisAngle(axis,ang);_q2.copy(pq).invert().multiply(_q).multiply(pq);b.quaternion.copy(_q2).multiply(base);}
/* ---------- robot du joueur : patrouilleur trapu, gros casque à visière, yeux expressifs, bras-canons ---------- */
G.buildRobot=function(scene,team){
  const T=G.TEAM[team],dark=M.dark,gray=M.gray,white=M.white,body=T.body;
  const glow=basic([0x6ff4ff,0xffb060,0xc8ff60,0xfff070][team]||0xffb060);
  const group=new THREE.Group();scene.add(group);group.add(G.makeShadow(5));
  const mech=new THREE.Group();group.add(mech);
  const legs=new THREE.Group();mech.add(legs);
  const torso=new THREE.Group();torso.position.y=3.2;mech.add(torso);
  const cyl=(a,b,h,mat,x,y,z,par,n)=>part(new THREE.CylinderGeometry(a,b,h,n||14),mat,x,y,z,par);
  let head=new THREE.Group(),scan=new THREE.Mesh(),sirens=[],guns=[new THREE.Group(),new THREE.Group()],legL=new THREE.Group(),legR=new THREE.Group();
  const bones=G.models.robot&&THREE.SkeletonUtils?gltfRobot(mech,team):null;
  if(!bones){
  // bassin et jambes courtes et robustes, gros pieds arrondis
  rb(1.7,0.7,1.1,0.4,dark,0,2.05,0,legs);
  legL.position.set(-0.78,2.0,0);legR.position.set(0.78,2.0,0);legs.add(legL,legR);
  [legL,legR].forEach((l,i)=>{const sx=i?1:-1;
    part(new THREE.SphereGeometry(0.42,12,8),gray,0,-0.05,0,l);
    rb(0.7,0.85,0.75,0.45,dark,0,-0.55,0,l);
    rb(0.92,0.95,0.95,0.35,body,0,-1.15,0.02,l);
    rb(0.62,0.5,0.12,0.4,white,0,-1.05,0.5,l);
    rb(1.05,0.5,1.55,0.35,dark,0,-1.78,0.22,l);
    rb(0.95,0.18,0.5,0.5,gray,0,-1.62,0.72,l);
  });
  // corps : torse bombé, plastron blanc, insigne doré
  rb(2.5,1.75,1.85,0.32,body,0,0.3,0,torso);
  rb(1.75,1.05,0.35,0.4,white,0,0.2,0.82,torso);
  part(new THREE.OctahedronGeometry(0.26,0),M.yellow,0,0.25,1.02,torso).scale.set(1,1.2,0.5);
  rb(2.2,0.35,1.7,0.5,dark,0,-0.55,0,torso);
  // casque arrondi, visière lumineuse, grands yeux
  head.position.set(0,1.55,0.1);torso.add(head);
  rb(1.75,1.25,1.55,0.42,white,0,0,0,head);
  rb(1.55,0.62,0.4,0.38,dark,0,-0.02,0.66,head);
  rb(1.4,0.48,0.12,0.38,glow,0,-0.02,0.84,head);
  scan=part(G.rbox(0.42,0.2,0.06,0.6),basic(0xffffff),0,-0.02,0.9,head); // balayage lumineux de la visière
  rb(1.85,0.16,0.4,0.6,body,0,0.38,0.62,head);
  // gyrophare sur le casque, antenne
  rb(1.1,0.18,0.42,0.5,dark,0,0.68,-0.05,head);
  sirens=[rb(0.46,0.3,0.36,0.45,M.red,-0.27,0.86,-0.05,head),rb(0.46,0.3,0.36,0.45,M.bluel,0.27,0.86,-0.05,head)];
  cyl(0.04,0.05,1.1,gray,0.62,0.9,-0.4,head,6);part(new THREE.SphereGeometry(0.12,8,6),M.red,0.62,1.48,-0.4,head);
  // épaulières et bras-canons (groupes séparés pour le recul)
  guns=[];
  for(const sx of[-1,1]){
    rb(1.15,0.95,1.3,0.4,body,sx*1.55,0.85,-0.02,torso);rb(1.2,0.22,1.35,0.5,white,sx*1.55,1.3,-0.02,torso);
    const gg=new THREE.Group();gg.position.set(sx*1.6,0.2,0.4);torso.add(gg);guns.push(gg);
    const cs=cyl(0.48,0.42,1.6,dark,0,0,0,gg,14);cs.rotation.x=Math.PI/2;
    rb(0.7,0.32,1.2,0.5,body,0,0.38,-0.1,gg);
    const br=cyl(0.2,0.22,0.9,gray,0,0,1.0,gg,10);br.rotation.x=Math.PI/2;
    const mz=cyl(0.3,0.3,0.18,glow,0,0,1.45,gg,14);mz.rotation.x=Math.PI/2;
    part(G.rbox(0.28,0.16,0.06,0.5),basic(0xfff0c0),0,0.16,0.82,gg);
  }
  // sac à dos et réacteurs
  rb(1.55,1.35,0.85,0.4,dark,0,0.45,-1.05,torso);
  for(const sx of[-0.42,0.42]){const n=cyl(0.3,0.38,0.55,gray,sx,0.1,-1.55,torso,12);n.rotation.x=Math.PI/2;cyl(0.26,0.26,0.06,glow,sx,0.1,-1.84,torso,12).rotation.x=Math.PI/2;}
  }
  // hovercar de police : coque arrondie, verrière, rampe de gyrophares, flotteurs lumineux
  const car=new THREE.Group();group.add(car);car.visible=false;let carModel=null;
  const CM=G.models.car;
  if(CM){ // modèle 3D (Tripo) : avant +x -> +z, longueur 4,75 ; gyrophares clignotants posés sur sa rampe
    carModel=new THREE.Mesh(CM.geo,CM.mats[team]);carModel.rotation.y=-Math.PI/2;carModel.scale.setScalar(4.75);carModel.position.y=0.35;car.add(carModel);
    sirens.push(rb(0.55,0.22,0.42,0.45,M.red,-0.33,2.2,-0.24,car),rb(0.55,0.22,0.42,0.45,M.bluel,0.33,2.2,-0.24,car));
  }else{
    rb(3.1,1.15,4.7,0.4,body,0,1.3,0,car);
    rb(3.15,0.5,4.75,0.5,dark,0,0.85,0,car);
    rb(3.0,0.3,1.4,0.5,white,0,1.85,1.3,car);
    rb(1.9,0.85,2.0,0.45,glow,0,2.05,-0.2,car);
    rb(1.95,0.2,0.6,0.6,dark,0,2.5,-0.25,car);
    sirens.push(rb(0.7,0.28,0.5,0.45,M.red,-0.42,2.66,-0.25,car),rb(0.7,0.28,0.5,0.45,M.bluel,0.42,2.66,-0.25,car));
    for(const sx of[-1,1]){rb(0.75,0.75,4.2,0.45,white,sx*1.65,0.95,0,car);cyl(0.3,0.3,0.1,glow,sx*1.65,0.95,-2.12,car,12).rotation.x=Math.PI/2;
      part(G.rbox(0.5,0.22,0.08,0.5),basic(0xfff0c0),sx*0.85,1.3,2.38,car);}
    rb(2.4,0.35,0.5,0.5,dark,0,0.95,2.35,car);rb(2.2,0.4,0.35,0.5,M.red,0,1.35,-2.36,car);
    const halo=cyl(1.8,2.0,0.1,glow,0,0.45,0,car,20);halo.scale.set(1,1,1.5);
  }
  const carGun=new THREE.Group();carGun.position.y=2.75;carGun.position.z=0.9;car.add(carGun);
  rb(0.95,0.6,0.95,0.5,dark,0,0,0,carGun);const cg=cyl(0.15,0.18,1.6,gray,0,0.05,0.85,carGun,10);cg.rotation.x=Math.PI/2;
  cyl(0.22,0.22,0.14,glow,0,0.05,1.62,carGun,12).rotation.x=Math.PI/2;
  const bubble=new THREE.Mesh(new THREE.SphereGeometry(3.4,16,12),new THREE.MeshBasicMaterial({color:0x7fe8ff,transparent:true,opacity:0.22,depthWrite:false}));bubble.position.y=2.6;bubble.visible=false;group.add(bubble);
  if(CM){carGun.position.set(0,1.72,1.35);carGun.scale.setScalar(0.8);} // canon de toit sur le capot
  const r={group,mech,legs,torso,legL,legR,car,carGun,carModel,sirens,bubble,head,scan,guns,bones};G.optimize(group,r);G.shadowify(group,true);group.userData.castOnly=true;return r;
};

/* Armes : principale (bouton de tir) et secondaire (bouton spécial en mode robot). */
G.WEAP={mg:{name:'MITRAILLEUSE',desc:'Cadence élevée, longue portée.',cd:0.09,dmg:8,speed:85,life:0.6,spread:0.03,heat:0.045,kind:'p'},
  flame:{name:'LANCE-FLAMMES',desc:'Très courte portée, arrose large.',cd:0.06,dmg:6.5,speed:34,life:0.45,spread:0.16,heat:0.03,kind:'f'},
  zap:{name:'FUSIL ÉCLAIR',desc:'Touche à coup sûr, rebondit sur une 2e cible.',cd:0.35,dmg:22,heat:0.16,kind:'zap',range:24}};
/* missiles : portée de verrouillage, durée de vol (environ 40 m) et portée de recherche d'une autre cible */
G.MISS={range:32,life:0.9,seek:20};
G.SEC={missile:{name:'MISSILES',desc:'4 missiles à tête chercheuse, portée moyenne.',cd:6},
  mortar:{name:'MORTIER',desc:'Obus en cloche, grosse explosion.',cd:3.5},
  torp:{name:'TORPILLE',desc:'Boule d\'énergie qui explose à l\'approche d\'un ennemi.',cd:3.5}};
G.loadout=slot=>{const p=G.store.get('cops_pri_'+slot,'mg'),q=G.store.get('cops_sec_'+slot,'missile');return {pri:G.WEAP[p]?p:'mg',sec:G.SEC[q]?q:'missile'};};
/* Pilote : physique, visée, tir et animation du robot (local ou distant). */
G.Pilot=class{
  constructor(scene,team){this.team=team;this.r=G.buildRobot(scene,team);this.pos=new THREE.Vector3();this.vel=new THREE.Vector3();this.reset(0,0,Math.PI);}
  reset(x,z,face){
    Object.assign(this,{heat:0,hot:false,shieldT:0,powerT:0,hp:100,maxHp:100,mode:'mech',aimA:face,legA:face,carA:face,fireCd:0,missCd:0,boostCd:0,boostT:0,boostId:0,gunSide:1,walk:0,inv:1.5,alive:true,transT:0,lock:null,fire:false,speed:0,t:0,gy:0});
    this.pos.set(x,0,z);this.vel.set(0,0,0);this.r.mech.visible=true;this.r.car.visible=false;this.r.mech.scale.set(1,1,1);this.r.car.scale.set(1,1,1);this.r.group.visible=true;
  }
  get radius(){return this.mode==='car'?1.8:1.6;}
  transform(fx){
    if(!this.alive||this.transT>0)return false;
    this.mode=this.mode==='mech'?'car':'mech';this.transT=0.6;this.inv=Math.max(this.inv,0.3);
    if(this.mode==='car')this.carA=this.legA;else this.legA=this.carA;
    G.sfx.trans();
    if(fx)for(let i=0;i<14;i++)fx.spawn(this.pos.x,2,this.pos.z,R(-8,8),R(3,9),R(-8,8),0.4,i%2?0x4ff0ff:0xffffff,0.5,true);
    return true;
  }
  boost(){
    if(!this.alive||this.mode!=='car'||this.boostCd>0)return false;
    this.boostCd=3;this.boostT=0.55;this.boostId++;G.sfx.boost();
    this.vel.x=Math.sin(this.carA)*60;this.vel.z=Math.cos(this.carA)*60;return true;
  }
  /* w = {collide(p,r), solids():[{pos,r,dead,rammable}], targets():[{pos,r,y,dead}], fire(pilot,x,y,z,vx,vz,dmg), onRam(s), onWall()} */
  control(dt,inp,w){
    if(!this.alive)return;
    this.t+=dt;const car=this.mode==='car';
    this.shieldT-=dt;this.powerT-=dt;
    if(this.heatOn){this.heat=Math.max(0,this.heat-dt*(this.hot?0.45:0.32));if(this.hot&&this.heat<0.25)this.hot=false;}
    this.inv-=dt;this.transT-=dt;this.missCd-=dt;this.boostCd-=dt;
    const boosting=this.boostT>0;if(boosting)this.boostT-=dt;
    const speed=car?30:13,accel=car?(boosting?0.5:3.2):12;
    if(!boosting){this.vel.x+=(inp.mx*speed-this.vel.x)*Math.min(1,accel*dt);this.vel.z+=(inp.my*speed-this.vel.z)*Math.min(1,accel*dt);}
    const ox=this.pos.x,oz=this.pos.z;
    this.pos.x+=this.vel.x*dt;this.pos.z+=this.vel.z*dt;
    const r=this.radius;
    if(w.collide(this.pos,r,this)){this.vel.x=(this.pos.x-ox)/dt;this.vel.z=(this.pos.z-oz)/dt;if(boosting){this.boostT=0;G.shake=Math.max(G.shake,0.5);G.sfx.hit();}}
    for(const s of w.solids()){
      if(s.dead)continue;const dx=this.pos.x-s.pos.x,dz=this.pos.z-s.pos.z,d=Math.hypot(dx,dz),m=s.r+r;
      if(d<m&&d>0.01){if(this.boostT>0&&s.rammable&&s.rammed!==this.boostId){s.rammed=this.boostId;w.onRam(s);}
        this.pos.x=s.pos.x+dx/d*m;this.pos.z=s.pos.z+dz/d*m;}
    }
    if(w.settle&&w.settle(this.pos,ox,oz,r)){this.vel.x=(this.pos.x-ox)/dt;this.vel.z=(this.pos.z-oz)/dt;if(boosting)this.boostT=0;}
    this.gy=w.ground?w.ground(this.pos.x,this.pos.z):0;
    this.speed=Math.hypot(this.vel.x,this.vel.z);
    let fire=inp.fire,aimA=this.aimA;
    if(Math.hypot(inp.ax,inp.ay)>0.2)aimA=Math.atan2(inp.ax,inp.ay);else if(!fire)aimA=car?this.carA:this.legA;
    this.lock=null;
    if(fire){let best=null,bs=0.4;
      for(const e of w.targets()){if(e.dead)continue;const dx=e.pos.x-this.pos.x,dz=e.pos.z-this.pos.z,d=Math.hypot(dx,dz);if(d>42)continue;
        const da=Math.abs(angDiff(aimA,Math.atan2(dx,dz))),s=da+d/400;if(da<0.4&&s<bs){bs=s;best=e;}}
      if(best){this.lock=best;aimA=Math.atan2(best.pos.x-this.pos.x,best.pos.z-this.pos.z);}}
    this.aimA=angLerp(this.aimA,aimA,dt*(fire?25:8));
    if(car){if(this.speed>2)this.carA=angLerp(this.carA,Math.atan2(this.vel.x,this.vel.z),dt*9);}
    else if(this.speed>1)this.legA=angLerp(this.legA,Math.atan2(this.vel.x,this.vel.z),dt*10);
    this.fire=fire&&!(this.heatOn&&this.hot);
    this.gun(dt,w);
  }
  gun(dt,w){
    this.fireCd-=dt;
    if(!this.fire||this.fireCd>0||!this.alive||(this.heatOn&&this.hot))return;
    const car=this.mode==='car',W=G.WEAP[this.pri]||G.WEAP.mg;this.fireCd=W.cd*(car?1.33:1);this.gunSide*=-1;this.recoil=this.recoil||[0,0];this.recoil[this.gunSide>0?1:0]=1;
    if(this.heatOn){this.heat+=W.heat*(car?1.2:1);if(this.heat>=1){this.heat=1;this.hot=true;G.sfx.deny();}}
    const a=this.aimA,ca=Math.cos(a),sa=Math.sin(a);
    const lx=car?0:this.gunSide*1.6,ly=(car?2.35:3.4)+(this.gy||0),lz=car?1.9:1.8;
    let wx=this.pos.x+lx*ca+lz*sa,wz=this.pos.z-lx*sa+lz*ca;
    const hb=!car&&this.r.bones&&this.r.bones[this.gunSide>0?'LeftHand':'RightHand'];
    if(hb){hb.getWorldPosition(_v3);wx=_v3.x+sa*1.2;wz=_v3.z+ca*1.2;}
    const dmg=W.dmg*(car?0.75:1)*(this.powerT>0?1.6:1);
    if(W.kind==='zap'){w.fire(this,wx,ly,wz,Math.sin(a),Math.cos(a),dmg,'zap',W.range);return;}
    const spr=R(-W.spread,W.spread);
    w.fire(this,wx,ly,wz,Math.sin(a+spr)*W.speed,Math.cos(a+spr)*W.speed,dmg,W.kind,W.life);
  }
  /* applique l'état aux maillages ; appelé chaque image pour les pilotes locaux et distants */
  /* animation du robot glTF par les os : marche, rotation du buste vers la visée, bras-canons, recul, respiration */
  poseRig(dt,clock){
    robotTime.value=clock;
    const r=this.r,B=r.bones,root=B._root;
    let tw=angDiff(this.legA,this.aimA);if(Math.abs(tw)>1.1&&this.speed<1)this.legA=angLerp(this.legA,this.aimA,dt*5);
    tw=Math.max(-1.3,Math.min(1.3,angDiff(this.legA,this.aimA)));
    root.rotation.y=this.legA;
    this.walk+=this.speed*dt*0.75;const k=Math.min(1,this.speed/6),sw=Math.sin(this.walk);
    const ph=Math.floor(this.walk/Math.PI);if(ph!==this.stepPh){this.stepPh=ph;if(this.speed>2&&this.alive)G.sfx.step(this.pos.x,this.pos.z);}
    const R0=b=>b.userData.rest;
    if(B.LeftUpLeg){boneRot(B.LeftUpLeg,R0(B.LeftUpLeg),AX.x,-sw*0.8*k);boneRot(B.RightUpLeg,R0(B.RightUpLeg),AX.x,sw*0.8*k);}
    if(B.LeftLeg){boneRot(B.LeftLeg,R0(B.LeftLeg),AX.x,Math.max(0,sw)*0.7*k);boneRot(B.RightLeg,R0(B.RightLeg),AX.x,Math.max(0,-sw)*0.7*k);}
    const bob=Math.abs(sw);r.mech.position.y=bob*0.2*k;
    const br=Math.sin(clock*2.4+this.team)*0.04*(1-k);
    if(B.Spine)boneRot(B.Spine,R0(B.Spine),AX.y,tw);
    if(B.Spine1)boneRot(B.Spine1,R0(B.Spine1),AX.x,0.12*k+br);
    if(B.Head)boneRot(B.Head,R0(B.Head),AX.z,Math.sin(this.walk*0.5)*0.06*k);
    // bras : pose de tir (plus marquée en tirant), balancier à la marche, recul alterné
    this.armK=Math.min(1,Math.max(this.fire?1:0.55,(this.armK||0.55)-dt*0.8));
    if(this.recoil)for(let i=0;i<2;i++)this.recoil[i]=Math.max(0,this.recoil[i]-dt*9);
    for(const[i,pre]of[[0,'Right'],[1,'Left']]){const A=B[pre+'Arm'],F=B[pre+'ForeArm'];if(!A||!A.userData.aim)continue;
      const base=_qb.copy(A.userData.rest).slerp(A.userData.aim,this.armK);const kick=(this.recoil?this.recoil[i]:0)*0.35;
      boneRot(A,base,AX.x,(i?1:-1)*sw*0.2*k*(1-this.armK*0.6)-kick);
      F.quaternion.copy(F.userData.rest).slerp(F.userData.aim,this.armK);}
  }
  pose(dt,fx,clock){
    const r=this.r,car=this.mode==='car';
    r.mech.visible=!car;r.car.visible=car;
    if(car){
      r.car.rotation.y=this.carA;r.carGun.rotation.y=this.aimA-this.carA;r.car.position.y=Math.sin(clock*6)*0.12;
      const va=Math.atan2(this.vel.x,this.vel.z);r.car.rotation.z=clamp(-angDiff(this.carA,va)*0.3*Math.min(1,this.speed/20),-0.2,0.2);
      if(fx&&(this.boostT>0||Math.random()<this.speed/80)){const bx=this.pos.x-Math.sin(this.carA)*2.4,bz=this.pos.z-Math.cos(this.carA)*2.4;const T=this.trail;fx.spawn(bx,1,bz,R(-1,1),R(0,1),R(-1,1),(this.boostT>0?0.8:0.4)*(T?1.35:1),T?T[(clock*9|0)%T.length]:this.boostT>0?0xffe060:0x4ff0ff,T?0.5:0.25,false);}
    }else if(r.bones){this.poseRig(dt,clock);
    }else{
      r.legs.rotation.y=this.legA;r.torso.rotation.y=this.aimA;
      this.walk+=this.speed*dt*0.75;const k=Math.min(1,this.speed/6),sw=Math.sin(this.walk)*k*0.6;
      const ph=Math.floor(this.walk/Math.PI);if(ph!==this.stepPh){this.stepPh=ph;if(this.speed>2&&this.alive)G.sfx.step(this.pos.x,this.pos.z);}
      // marche : jambes, rebond, écrasement, inclinaison ; repos : respiration ; tir : recul des canons
      r.legL.rotation.x=sw;r.legR.rotation.x=-sw;const bob=Math.abs(Math.sin(this.walk));
      r.mech.position.y=bob*0.22*k;r.torso.position.y=3.2+bob*0.12*k;
      const br=Math.sin(clock*2.4+this.team)*0.025*(1-k);r.torso.scale.set(1+bob*0.03*k-br*0.5,1-bob*0.05*k+br,1+bob*0.03*k-br*0.5);
      r.torso.rotation.x=0.1*k;r.head.rotation.z=Math.sin(this.walk*0.5)*0.05*k;r.head.rotation.x=-Math.sin(clock*1.3)*0.04*(1-k);
      if(this.recoil){for(let i=0;i<2;i++){this.recoil[i]=Math.max(0,this.recoil[i]-dt*9);r.guns[i].position.z=0.4-this.recoil[i]*0.35;}}
      // visière : point lumineux qui balaie (plus vite en combat), clignote si blindage faible
      r.scan.position.x=Math.sin(clock*(this.fire?9:2.5))*0.45;r.scan.visible=this.hp>=30||((clock*8|0)%2===0);
    }
    const ts=this.transT>0?1-this.transT/0.6:1;const s=ts<1?0.4+0.6*Math.sin(ts*Math.PI/2)+Math.sin(ts*Math.PI)*0.15:1;
    (car?r.car:r.mech).scale.set(s,s,s);if(!car)r.mech.rotation.y=ts<1?(1-ts)*Math.PI*2:0;
    r.group.position.set(this.pos.x,this.gy||0,this.pos.z);r.bubble.visible=this.shieldT>0;
    if(this.powerT>0&&fx&&Math.random()<0.3)fx.spawn(this.pos.x+R(-1,1),R(1,4),this.pos.z+R(-1,1),0,3,0,0.3,0xff6a20,0.3,false);
    r.group.visible=this.alive&&(this.inv<=0||((clock*20|0)%2===0));
    const sb=(clock*6|0)%2;r.sirens.forEach((m,i)=>m.visible=(i%2)===sb);
  }
};
})();
