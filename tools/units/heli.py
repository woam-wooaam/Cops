# Hélico : modèle sculpté par sections (avant +z, unités du jeu, centre du fuselage à l'origine) -> src/heli.npz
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
# 1 fuselage trapu, qui se fond dans la poutre de queue (4)
loft([(3.05,0,-.30,.10,.10,.10,2.2),(2.85,0,-.28,.52,.36,.38,2.4),(2.3,0,-.20,.86,.62,.66,2.6),(1.4,0,-.08,1.10,.86,.86,2.8),(.3,0,.0,1.20,.98,.92,2.9),(-.8,0,.08,1.08,.94,.80,2.7),(-1.6,0,.22,.70,.72,.50,2.4),(-2.2,0,.34,.42,.46,.34,2.2)],1,26,28)
loft([(-1.9,0,.32,.46,.46,.36,2.2),(-2.6,0,.42,.32,.32,.28,2.1),(-4.6,0,.62,.21,.22,.21,2),(-4.95,0,.66,.12,.12,.12,2)],4,9,16)
# 2 verrière bombée
loft([(2.72,0,.02,.16,.10,.12,2.2),(2.45,0,.10,.52,.42,.3,2.4),(1.8,0,.22,.80,.78,.5,2.5),(1.05,0,.34,.86,.92,.6,2.5),(.45,0,.44,.74,.80,.6,2.5),(.2,0,.5,.55,.60,.5,2.4)],2,16,24)
# 3 capots de turbine, 10 entrées d'air et tuyères
loft([(.55,.46,1.0,.20,.18,.3,2.6),(.35,.46,1.02,.36,.32,.4,3),(-.6,.46,1.02,.38,.34,.4,3),(-1.3,.44,.96,.30,.28,.4,2.8),(-1.55,.44,.94,.26,.24,.3,2.6)],3,10,16,mir=True)
loft([(.66,.46,1.02,.25,.21,.2,2.4),(.50,.46,1.02,.29,.25,.24,2.4)],10,2,16,mir=True)
loft([(-1.5,.46,.96,.22,.2,.2,2),(-1.92,.60,1.0,.24,.22,.22,2)],10,3,14,mir=True)
loft([(.35,0,1.05,.22,.22,.4,2.6),(-.1,0,1.1,.34,.32,.4,2.6),(-.9,0,1.04,.26,.24,.4,2.6)],3,6,14)
tube([(0,1.25,-.05),(0,1.62,-.05)],[.20,.13],12,12)
# 5 dérive en flèche, plans horizontaux avec embouts ; 11 anneau du rotor de queue
def fin(v):return np.stack([v[:,1],v[:,2],v[:,0]],1)
tube([(0,.86+.62*np.sin(a),-4.95+.62*np.cos(a)) for a in np.linspace(0,2*np.pi,21)],.115,11,8,cap=(0,0))
loft([(1.32,-4.95,0,.30,.10,.10,2.2),(1.7,-5.15,0,.34,.085,.085,2.2),(2.25,-5.45,0,.24,.05,.05,2.2)],5,5,12,xf=lambda v:np.stack([v[:,1],v[:,2],v[:,0]],1))
tube([(0,.86,-4.36),(0,.86,-5.5)],.055,11,6)
loft([(.12,-3.75,.55,.30,.07,.07,2.4),(1.0,-3.9,.60,.25,.05,.05,2.4),(1.12,-3.92,.61,.22,.045,.045,2.4)],5,4,12,xf=lambda v:np.stack([v[:,2],v[:,1],v[:,0]],1),mir=True)
loft([(3.62,1.14,.60,.05,.08,.08,2.4),(-3.9+0,1.14,.66,.055,.30,.22,2.4),(-4.25,1.14,.74,.04,.26,.12,2.4)] if 0 else [(-3.60,1.14,.60,.045,.14,.12,2.4),(-3.9,1.14,.66,.055,.36,.26,2.4),(-4.28,1.14,.78,.035,.28,.10,2.4)],5,5,10,mir=True)
# 6 ailettes, 7 paniers à roquettes et missiles
loft([(.9,.1,-.22,.62,.12,.12,2.8),(1.7,.02,-.34,.46,.09,.09,2.8),(2.42,-.04,-.44,.34,.07,.07,2.8)],6,5,14,xf=lambda v:np.stack([v[:,2],v[:,1],v[:,0]],1),mir=True)
loft([(1.18,1.62,-.68,.26,.26,.26,2),(1.05,1.62,-.68,.32,.32,.32,2),(-.55,1.62,-.68,.32,.32,.32,2),(-1.0,1.62,-.68,.14,.14,.14,2)],7,8,18,mir=True)
loft([(1.15,2.38,-.66,.02,.02,.02,2),(.85,2.38,-.66,.13,.13,.13,2),(-.75,2.38,-.66,.13,.13,.13,2),(-.9,2.38,-.66,.09,.09,.09,2)],14,6,10,mir=True)
for zz,a in((-.55,0),(-.55,1)):loft([(-.28,2.38,-.66,.26 if a else .025,.025 if a else .26,.025 if a else .26,2),(-.8,2.38,-.66,.30 if a else .025,.025 if a else .30,.025 if a else .30,2)],14,2,8,mir=True)
for z in(.5,-.2):tube([(1.62,-.30,z),(1.62,-.45,z)],.07,6,6,mir=True)
# 8 canon de menton
loft([(2.35,0,-.78,.12,.12,.12,2),(2.15,0,-.78,.28,.26,.26,2.2),(1.85,0,-.78,.32,.3,.28,2.2),(1.6,0,-.78,.2,.2,.2,2.2)],8,6,14)
for x in(-.11,.11):tube([(x,-.86,2.1),(x,-.88,3.25),(x,-.88,3.26),(x,-.88,3.45)],[.065,.055,.085,.085],8,8)
# 9 patins
tube([(.98,-1.42,2.0),(.98,-1.52,1.7),(.98,-1.54,1.0),(.98,-1.54,-.9),(.98,-1.50,-1.3)],[.05,.085,.09,.09,.06],9,8,mir=True)
for z in(1.0,-.45):tube([(.55,-.75,z),(.80,-1.05,z),(.96,-1.5,z)],.065,9,6,mir=True)
# 13 feux
for x,y,z,r in((2.44,-.42,.05,.09),(-2.44,-.42,.05,.09),(0,2.28,-5.46,.08)):loft([(z-r,x,y,.02,.02,.02,2),(z,x,y,r,r,r,2),(z+r,x,y,.02,.02,.02,2)],13,5,8)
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
P=np.array(P);N=np.array(N);print('triangles',len(ix),'sommets',len(P),P.min(0).round(2),P.max(0).round(2));np.savez('src/heli.npz',p=P,n=N,ix=ix,pid=pid)
