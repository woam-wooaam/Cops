import numpy as np,cv2,sys
def views(col,P,N,cov,out,sc=760):
    V=[(2,1,0,1,-1),(2,1,0,-1,1),(2,0,1,1,-1),(0,1,2,1,1)] # u,v,profondeur,signe prof,signe u
    ims=[]
    for u,v,w,s,su in V:
        im=np.full((int(sc*.95),int(sc*1.05),3),60,np.uint8);z=np.full(im.shape[:2],-9.);m=cov&(N[...,w]*s>-.05);p=P[m];c=col[m]
        X=((p[:,u]*su+.525)*sc).astype(int);Y=((.9-p[:,v])*sc if v==1 else ((p[:,v]*1+.45)*sc)).astype(int);Z=p[:,w]*s;o=np.argsort(Z);X,Y,c=X[o].clip(0,im.shape[1]-1),Y[o].clip(0,im.shape[0]-1),c[o];im[Y,X]=c
        ims.append(cv2.medianBlur(im,3))
    cv2.imwrite(out,cv2.cvtColor(np.vstack([np.hstack(ims[:2]),np.hstack(ims[2:])]),cv2.COLOR_RGB2BGR))
