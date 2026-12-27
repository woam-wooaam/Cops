import sys;from lib import *
W=2048
for n in sys.argv[1:]:
    pos,nor,uv0,idx,im=read_glb(f'src/{n}.glb')
    vm,ix,uv=unwrap(pos,nor,idx,1024);p,N,u0=pos[vm],nor[vm],uv0[vm];c=curvature(p,N,ix)[:,None]
    (Pm,Nm,Um,Cm),cov,tri=raster(uv,ix,W,[p,N,u0,c]);h,w=im.shape[:2];o=cv2.remap(im,(Um[...,0]*w-.5).astype(np.float32),(Um[...,1]*h-.5).astype(np.float32),cv2.INTER_LINEAR)
    ao=ambient(p,ix,Pm,Nm,cov,.12);Nm/=np.linalg.norm(Nm,axis=2,keepdims=True)+1e-9
    np.savez_compressed(f'{n}.npz',P=Pm,N=Nm.astype(np.float16),C=Cm[...,0].astype(np.float16),cov=cov,ao=ao.astype(np.float16),o=o);np.savez_compressed(f'{n}_mesh.npz',p=p,n=N,uv=uv,ix=ix)
    print(n,len(ix),'ao',np.percentile(ao[cov],[5,50]).round(2),'C',np.percentile(Cm[cov],[5,50,95]).round(2),'lum',np.percentile(o[cov].mean(1),[5,25,50,75,95]))
