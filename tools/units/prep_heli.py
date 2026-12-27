from lib import *
W=2048;d=np.load('src/heli.npz');pos,nor,idx,pid=d['p'],d['n'],d['ix'],d['pid'];vm,ix,uv=unwrap(pos,nor,idx,1024);p,N=pos[vm],nor[vm];c=curvature(p/5,N,ix)[:,None]
# xatlas garde l'ordre des triangles : l'identifiant de pièce suit
(Pm,Nm,Cm),cov,tri=raster(uv,ix,W,[p,N,c]);ao=ambient(p,ix,Pm,Nm,cov,1.0);Nm/=np.linalg.norm(Nm,axis=2,keepdims=True)+1e-9;pm=np.where(tri>=0,pid[np.maximum(tri,0)],0)
np.savez_compressed('heli.npz',P=Pm,N=Nm.astype(np.float16),C=Cm[...,0].astype(np.float16),cov=cov,ao=ao.astype(np.float16),pid=pm.astype(np.uint8));np.savez_compressed('heli_mesh.npz',p=p,n=N,uv=uv,ix=ix)
from ortho import views
pal=np.array([[0,0,0],[60,120,230],[150,230,255],[90,150,240],[60,120,230],[240,240,245],[200,205,215],[120,125,140],[70,75,90],[60,64,80],[40,42,54],[220,222,230],[90,95,110],[255,60,50],[235,235,240]],float)
views(np.clip(pal[pm]*(.25+.75*ao[...,None])*(.8+.2*Nm[...,1:2]),0,255).astype(np.uint8),Pm,Nm,cov,'heli_o.png')
