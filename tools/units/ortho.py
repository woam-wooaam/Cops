import numpy as np,cv2
def views(col,P,N,cov,out,px=700,fw=(0,0,1)):
    """dessus (avant en haut), avant, cote gauche, arriere ; fw : direction avant"""
    f=np.array(fw,float);up=np.array([0,1.,0]);r=np.cross(f,up);lo,hi=P[cov].min(0),P[cov].max(0);c=(lo+hi)/2;S=px*.94/max((hi-lo).max(),1e-6);ims=[]
    for name,d,u,v in(('dessus',up,r,f),('avant',f,-r,up),('cote',r,f,up),('arriere',-f,r,up)):
        h=px if name=='dessus' else int(px*.72);im=np.full((h,px,3),64,np.uint8);m=cov&((N@d)>-.02);p=P[m]-c;X=((p@u)*S+px/2).astype(int).clip(0,px-1);Y=(h/2-(p@v)*S).astype(int).clip(0,h-1);o=np.argsort(p@d);im[Y[o],X[o]]=col[m][o];im=cv2.medianBlur(im,3);ims.append(im)
    H=px
    pad=lambda a:np.vstack([a,np.full((H-a.shape[0],px,3),64,np.uint8)]) if a.shape[0]<H else a
    cv2.imwrite(out,cv2.cvtColor(np.vstack([np.hstack([pad(ims[0]),pad(ims[1])]),np.hstack([pad(ims[2])[:int(px*.72)],pad(ims[3])[:int(px*.72)]])]),cv2.COLOR_RGB2BGR))
