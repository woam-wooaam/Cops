# Peinture du robot calculée d'après le modèle : ombres de contact, arêtes, panneaux, marquages.
# Sorties : robot_color.jpg (couleur neutre ou ombrage des parties d'équipe), robot_mask.png (R équipe, V peinture, B lumière)
import numpy as np,cv2,trimesh,io,sys
from geo import load
from scipy import ndimage as ndi
W=2048;g=load();pos,nor,uv,idx=g['pos'],g['nor'],g['uv'],g['idx']
nor=nor/np.linalg.norm(nor,axis=1,keepdims=True)
dom=g['jo'][np.arange(len(pos)),g['we'].argmax(1)];names=[n.replace('mixamorig:','') for n in g['names']]
grp=np.zeros(len(pos),int) # 0 corps 1 tête 2 épaules/dos 3 bras 4 avant-bras/mains 5 jambes 6 pieds
for i,d in enumerate(dom):
    n=names[d];grp[i]=1 if n=='Head' else 4 if('Hand' in n or 'ForeArm' in n) else 3 if n.endswith('Arm') else 5 if n in('LeftUpLeg','RightUpLeg','LeftLeg','RightLeg') else 6 if('Foot' in n or 'Toe' in n) else 2 if 'Shoulder' in n or n=='Spine2' else 0
# rasterisation dans l'espace de la texture
Pm=np.zeros((W,W,3),np.float32);Nm=np.zeros((W,W,3),np.float32);Gm=-np.ones((W,W),np.int8);cov=np.zeros((W,W),bool)
for t in idx:
    q=uv[t]*W-0.5;x0,y0=np.floor(q.min(0)).astype(int)-1;x1,y1=np.ceil(q.max(0)).astype(int)+1;x0=max(x0,0);y0=max(y0,0);x1=min(x1,W-1);y1=min(y1,W-1)
    X,Y=np.meshgrid(np.arange(x0,x1+1),np.arange(y0,y1+1));a,b,c=q;D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if abs(D)<1e-9:continue
    w1=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D;w2=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D;w0=1-w1-w2;m=(w0>=-.02)&(w1>=-.02)&(w2>=-.02)
    if not m.any():continue
    w=np.stack([w0,w1,w2],-1)[m];Pm[Y[m],X[m]]=w@pos[t];Nm[Y[m],X[m]]=w@nor[t];Gm[Y[m],X[m]]=np.bincount(grp[t]).argmax();cov[Y[m],X[m]]=True
Nm/=np.linalg.norm(Nm,axis=2,keepdims=True)+1e-9
# occlusion ambiante, à demi-résolution
mesh=trimesh.Trimesh(pos,idx,process=False);from trimesh.ray.ray_pyembree import RayMeshIntersector;RI=RayMeshIntersector(mesh)
S=2;ys,xs=np.nonzero(cov[::S,::S]);p=Pm[::S,::S][ys,xs];n=Nm[::S,::S][ys,xs];rng=np.random.default_rng(1);K=48;occ=np.zeros(len(p),np.float32)
for k in range(K):
    v=rng.normal(size=p.shape);v/=np.linalg.norm(v,axis=1,keepdims=True);d=n+v*0.98;d/=np.linalg.norm(d,axis=1,keepdims=True)
    loc,ri,_=RI.intersects_location(p+n*0.0025,d,multiple_hits=False);dist=np.linalg.norm(loc-(p+n*0.0025)[ri],axis=1);np.add.at(occ,ri,np.clip(1-dist/0.16,0,1)**0.7)
ao=np.ones((W//S,W//S),np.float32);ao[ys,xs]=1-occ/K
def fill(im,c): # étend les îlots pour éviter les coutures
    i=ndi.distance_transform_edt(~c,return_distances=False,return_indices=True);return im[i[0],i[1]]
ao=fill(ao,cov[::S,::S]);ao=cv2.GaussianBlur(ao,(0,0),1.6);ao=cv2.resize(ao,(W,W),interpolation=cv2.INTER_LINEAR)
# courbure par sommet : arêtes convexes
key={};wid=np.zeros(len(pos),int)
for i,q in enumerate(np.round(pos,5)):wid[i]=key.setdefault(tuple(q),len(key))
M=len(key);cv=np.zeros(M);cn=np.zeros(M);wp=np.zeros((M,3));wn=np.zeros((M,3));wp[wid]=pos;np.add.at(wn,wid,nor);wn/=np.linalg.norm(wn,axis=1,keepdims=True)+1e-9
for a,b in((0,1),(1,2),(2,0)):
    i,j=wid[idx[:,a]],wid[idx[:,b]];e=wp[j]-wp[i];L=np.linalg.norm(e,axis=1)+1e-9;c=((wn[j]-wn[i])*e).sum(1)/L
    for q in(i,j):np.add.at(cv,q,c);np.add.at(cn,q,1)
cv/=np.maximum(cn,1);cvx=cv[wid];Cm=np.zeros((W,W),np.float32)
for t in idx:
    q=uv[t]*W-0.5;x0,y0=np.maximum(np.floor(q.min(0)).astype(int)-1,0);x1,y1=np.minimum(np.ceil(q.max(0)).astype(int)+1,W-1);X,Y=np.meshgrid(np.arange(x0,x1+1),np.arange(y0,y1+1));a,b,c=q;D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if abs(D)<1e-9:continue
    w1=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D;w2=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D;w0=1-w1-w2;m=(w0>=-.02)&(w1>=-.02)&(w2>=-.02)
    if m.any():Cm[Y[m],X[m]]=np.stack([w0,w1,w2],-1)[m]@cvx[t]
np.savez_compressed('maps.npz',P=Pm.astype(np.float32),N=Nm.astype(np.float16),G=Gm,cov=cov,ao=ao.astype(np.float16),C=Cm.astype(np.float16))
print('ao',np.percentile(ao[cov],[2,20,50,80]),'courbure',np.percentile(Cm[cov],[2,20,50,80,98]))
