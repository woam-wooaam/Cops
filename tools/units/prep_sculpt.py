# Dépliage et cartes des modèles sculptés : python3 prep_sculpt.py heli fort
import sys;from lib import *
W=2048
def go(n,size,reach):
  d=np.load(f'src/{n}.npz');pos,nor,idx,pid=d['p'],d['n'],d['ix'],d['pid'];vm,ix,uv=unwrap(pos,nor,idx,1024);p,N=pos[vm],nor[vm];c=curvature(p/size,N,ix)[:,None]
  # xatlas garde l'ordre des triangles : l'identifiant de pièce suit
  (Pm,Nm,Cm),cov,tri=raster(uv,ix,W,[p,N,c]);ao=ambient(p,ix,Pm,Nm,cov,reach);Nm/=np.linalg.norm(Nm,axis=2,keepdims=True)+1e-9;pm=np.where(tri>=0,pid[np.maximum(tri,0)],0)
  np.savez_compressed(n+'.npz',P=Pm,N=Nm.astype(np.float16),C=Cm[...,0].astype(np.float16),cov=cov,ao=ao.astype(np.float16),pid=pm.astype(np.uint8));np.savez_compressed(n+'_mesh.npz',p=p,n=N,uv=uv,ix=ix)

for n in sys.argv[1:]:go(n,*{'heli':(5,1.0),'fort':(9,1.6)}[n])
