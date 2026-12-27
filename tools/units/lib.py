# Outils communs : lecture / écriture glTF, dépliage, calcul des cartes (position, normale, ombre de contact, arêtes)
import json,struct,numpy as np,cv2,trimesh,xatlas
from scipy import ndimage as ndi
from trimesh.ray.ray_pyembree import RayMeshIntersector
def read_glb(path):
    d=open(path,'rb').read();n=struct.unpack('<I',d[12:16])[0];j=json.loads(d[20:20+n]);off=20+n+8
    T={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32};N={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
    def acc(i):
        a=j['accessors'][i];b=j['bufferViews'][a['bufferView']];t=T[a['componentType']];k=N[a['type']];sz=np.dtype(t).itemsize*k;st=b.get('byteStride',sz);o=off+b.get('byteOffset',0)+a.get('byteOffset',0)
        raw=np.frombuffer(d,np.uint8,count=st*(a['count']-1)+sz,offset=o);v=np.frombuffer(raw[(np.arange(a['count'])[:,None]*st+np.arange(sz)[None]).ravel()].tobytes(),t).reshape(a['count'],k)
        return v/np.iinfo(t).max if a.get('normalized') else v.astype(float) if t==np.float32 else v.astype(int)
    p=j['meshes'][0]['primitives'][0];A=p['attributes'];im=None
    if j.get('images'):b=j['bufferViews'][j['images'][0]['bufferView']];o=off+b.get('byteOffset',0);im=cv2.cvtColor(cv2.imdecode(np.frombuffer(d[o:o+b['byteLength']],np.uint8),1),cv2.COLOR_BGR2RGB)
    return acc(A['POSITION']).astype(float),acc(A['NORMAL']).astype(float),acc(A['TEXCOORD_0']).astype(float),acc(p['indices']).reshape(-1,3).astype(int),im
def write_glb(path,pos,nor,uv,idx):
    pos,nor,uv=[a.astype('<f4') for a in(pos,nor,uv)];q=np.clip(np.round(nor*127),-127,127).astype('<i1');q=np.hstack([q,np.zeros((len(q),1),'<i1')]);t=np.round(np.clip(uv,0,1)*65535).astype('<u2');ix=idx.astype('<u2').ravel();assert len(pos)<65536
    parts=[pos.tobytes(),q.tobytes(),t.tobytes(),ix.tobytes()];B=b'';bv=[]
    for i,p in enumerate(parts):
        B+=b'\0'*(-len(B)%4);v={'buffer':0,'byteOffset':len(B),'byteLength':len(p),'target':34963 if i==3 else 34962}
        if i==1:v['byteStride']=4
        bv.append(v);B+=p
    B+=b'\0'*(-len(B)%4)
    j={'asset':{'version':'2.0','generator':'cops tools/robot'},'extensionsUsed':['KHR_mesh_quantization'],'extensionsRequired':['KHR_mesh_quantization'],'buffers':[{'byteLength':len(B)}],'bufferViews':bv,'accessors':[{'bufferView':0,'componentType':5126,'count':len(pos),'type':'VEC3','min':pos.min(0).tolist(),'max':pos.max(0).tolist()},{'bufferView':1,'componentType':5120,'normalized':True,'count':len(pos),'type':'VEC3'},{'bufferView':2,'componentType':5123,'normalized':True,'count':len(pos),'type':'VEC2'},{'bufferView':3,'componentType':5123,'count':len(ix),'type':'SCALAR'}],
     'materials':[{'name':'u'}],'meshes':[{'primitives':[{'attributes':{'POSITION':0,'NORMAL':1,'TEXCOORD_0':2},'indices':3,'material':0}]}],'nodes':[{'mesh':0}],'scenes':[{'nodes':[0]}],'scene':0}
    J=json.dumps(j,separators=(',',':')).encode();J+=b' '*(-len(J)%4);open(path,'wb').write(struct.pack('<4sII',b'glTF',2,28+len(J)+len(B))+struct.pack('<I4s',len(J),b'JSON')+J+struct.pack('<I4s',len(B),b'BIN\0')+B)
def unwrap(pos,nor,idx,res):
    at=xatlas.Atlas();at.add_mesh(pos.astype(np.float32),idx.astype(np.uint32),nor.astype(np.float32));co=xatlas.ChartOptions();co.max_iterations=3;co.normal_seam_weight=1.0;po=xatlas.PackOptions();po.resolution=res;po.padding=4;po.bilinear=True
    at.generate(co,po);vm,ix,uv=at[0];print('ilots',at.chart_count,'sommets',len(vm),'occupation',round(at.utilization,2),at.width,at.height);return vm.astype(int),ix.astype(int),uv.astype(float)*np.array([1,1])
def raster(uv,idx,W,attrs,pad=.02):
    out=[np.zeros((W,W,a.shape[1]),np.float32) for a in attrs];cov=np.zeros((W,W),bool);tri=-np.ones((W,W),np.int32)
    for k,t in enumerate(idx):
        q=uv[t]*W-0.5;x0,y0=np.maximum(np.floor(q.min(0)).astype(int)-1,0);x1,y1=np.minimum(np.ceil(q.max(0)).astype(int)+1,W-1);X,Y=np.meshgrid(np.arange(x0,x1+1),np.arange(y0,y1+1));a,b,c=q;D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(D)<1e-9:continue
        w1=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D;w2=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D;w0=1-w1-w2;m=(w0>=-pad)&(w1>=-pad)&(w2>=-pad)
        if not m.any():continue
        w=np.stack([w0,w1,w2],-1)[m]
        for o,v in zip(out,attrs):o[Y[m],X[m]]=w@v[t]
        cov[Y[m],X[m]]=True;tri[Y[m],X[m]]=k
    return out,cov,tri
def fill(im,c):i=ndi.distance_transform_edt(~c,return_distances=False,return_indices=True);return im[i[0],i[1]]
def curvature(pos,nor,idx):
    key={};wid=np.array([key.setdefault(tuple(q),len(key)) for q in np.round(pos,4)]);M=len(key);wp=np.zeros((M,3));wn=np.zeros((M,3));wp[wid]=pos;fn=np.cross(pos[idx[:,1]]-pos[idx[:,0]],pos[idx[:,2]]-pos[idx[:,0]])
    for k in range(3):np.add.at(wn,wid[idx[:,k]],fn/ (np.linalg.norm(fn,axis=1,keepdims=True)+1e-12))
    wn/=np.linalg.norm(wn,axis=1,keepdims=True)+1e-9;cv=np.zeros(M);cn=np.zeros(M)
    for a,b in((0,1),(1,2),(2,0)):
        i,j=wid[idx[:,a]],wid[idx[:,b]];e=wp[j]-wp[i];L=np.linalg.norm(e,axis=1)+1e-9;c=((wn[j]-wn[i])*e).sum(1)/L
        for q in(i,j):np.add.at(cv,q,c);np.add.at(cn,q,1)
    return (cv/np.maximum(cn,1))[wid]
def ambient(pos,idx,Pm,Nm,cov,reach,K=48,S=2,ground=True):
    W=cov.shape[0];RI=RayMeshIntersector(trimesh.Trimesh(pos,idx,process=False));ys,xs=np.nonzero(cov[::S,::S]);p=Pm[::S,::S][ys,xs];n=Nm[::S,::S][ys,xs];n=n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-9);rng=np.random.default_rng(1);occ=np.zeros(len(p),np.float32);e=reach*.015
    for k in range(K):
        v=rng.normal(size=p.shape);v/=np.linalg.norm(v,axis=1,keepdims=True);d=n+v*.98;d/=np.linalg.norm(d,axis=1,keepdims=True);o=p+n*e;loc,ri,_=RI.intersects_location(o,d,multiple_hits=False);np.add.at(occ,ri,np.clip(1-np.linalg.norm(loc-o[ri],axis=1)/reach,0,1)**.7)
    a=np.ones((W//S,W//S),np.float32);a[ys,xs]=1-occ/K;a=cv2.GaussianBlur(fill(a,cov[::S,::S]),(0,0),1.1);return cv2.resize(a,(W,W),interpolation=cv2.INTER_LINEAR)
