# Sculpture par sections : loft (coques), tube (barres), finish (normales à arêtes vives, écrit src/<nom>.npz). Avant +z, unités du jeu
import numpy as np
from scipy.interpolate import PchipInterpolator as PI
V=[];F=[];I=[]
def add(v,f,pid):
    o=sum(len(a) for a in V);V.append(np.asarray(v,float));F.append(np.asarray(f,int)+o);I.append(np.full(len(f),pid))
def rings(R,pid,cap=(1,1)):
    n,k=len(R),len(R[0]);v=np.vstack(R);f=[]
    for i in range(n-1):
        for j in range(k):a=i*k+j;b=i*k+(j+1)%k;c=a+k;d=b+k;f+=[[a,b,c],[b,d,c]]
    v=list(v)
    for e,(q,s) in enumerate(((0,1),(n-1,-1))):
        if cap[e]:
            v.append(np.mean(R[q],0));m=len(v)-1
            for j in range(k):a=q*k+j;b=q*k+(j+1)%k;f.append([m,b,a] if s>0 else [m,a,b])
    return np.array(v),np.array(f)
def loft(st,pid,m=16,k=20,cap=(1,1),axis='z',mir=False,xf=None):
    """st : (z, cx, cy, demi-largeur, haut, bas, arrondi)"""
    st=np.array(sorted(st),float);t=st[:,0];zz=np.interp(np.linspace(0,1,m),np.linspace(0,1,len(t)),t);C=[PI(t,st[:,i])(zz) for i in range(1,7)];th=np.linspace(0,2*np.pi,k,endpoint=False);R=[]
    for z,cx,cy,w,hu,hd,p in zip(zz,*C):
        c,s=np.cos(th),np.sin(th);x=cx+w*np.sign(c)*np.abs(c)**(2/p);y=cy+np.where(s>0,hu,hd)*np.sign(s)*np.abs(s)**(2/p);R.append(np.stack([x,y,np.full(k,z)],1))
    v,f=rings(R,pid,cap)
    if xf is not None:v=xf(v)
    # orientation vers l'extérieur
    T=v[f];vol=np.einsum('ij,ij->i',T[:,0],np.cross(T[:,1],T[:,2])).sum()
    if vol-0<0 and np.linalg.norm(v.mean(0))<1e9:
        c=v.mean(0);T=T-c;vol=np.einsum('ij,ij->i',T[:,0],np.cross(T[:,1],T[:,2])).sum()
    T=v[f]-v.mean(0);vol=np.einsum('ij,ij->i',T[:,0],np.cross(T[:,1],T[:,2])).sum()
    if vol<0:f=f[:,::-1]
    add(v,f,pid)
    if mir:add(v*[-1,1,1],f[:,::-1],pid)
def tube(path,r,pid,k=8,mir=False,cap=(1,1)):
    P=np.array(path,float);r=np.broadcast_to(r,(len(P),));R=[]
    for i,p in enumerate(P):
        d=P[min(i+1,len(P)-1)]-P[max(i-1,0)];d/=np.linalg.norm(d);a=np.cross(d,[0,1,0] if abs(d[1])<.9 else [1,0,0]);a/=np.linalg.norm(a);b=np.cross(d,a);th=np.linspace(0,2*np.pi,k,endpoint=False);R.append(p+r[i]*(np.cos(th)[:,None]*a+np.sin(th)[:,None]*b))
    v,f=rings(R,pid,cap);T=v[f]-v.mean(0)
    if np.einsum('ij,ij->i',T[:,0],np.cross(T[:,1],T[:,2])).sum()<0:f=f[:,::-1]
    add(v,f,pid)
    if mir:add(v*[-1,1,1],f[:,::-1],pid)
def finish(name):
    v=np.vstack(V);f=np.vstack(F);pid=np.concatenate(I)
    # normales avec arêtes vives au-delà de 42 degrés
    fn=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]);ar=np.linalg.norm(fn,axis=1);ok=ar>1e-7;f,pid,fn,ar=f[ok],pid[ok],fn[ok],ar[ok];un=fn/ar[:,None]
    key={};wid=np.array([key.setdefault((*np.round(q,4),),len(key)) for q in v]);inc=[[] for _ in key]
    for i,t in enumerate(f):
        for c in t:inc[wid[c]].append(i)
    P=[];N=[];Q={};ix=np.zeros_like(f)
    for i,t in enumerate(f):
        for k,c in enumerate(t):
            L=[j for j in inc[wid[c]] if un[j]@un[i]>np.cos(np.radians(42)) and pid[j]==pid[i]];n=(fn[L]).sum(0);n/=np.linalg.norm(n)+1e-12;kk=(wid[c],pid[i],*np.round(n,3))
            if kk not in Q:Q[kk]=len(P);P.append(v[c]);N.append(n)
            ix[i,k]=Q[kk]
    P=np.array(P);N=np.array(N);print('triangles',len(ix),'sommets',len(P),P.min(0).round(2),P.max(0).round(2));np.savez(f'src/{name}.npz',p=P,n=N,ix=ix,pid=pid)
