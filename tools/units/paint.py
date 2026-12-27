# Livrée des chars et de l'hélico : <nom>_color.jpg, <nom>_mask.png (mêmes conventions que le robot) et <nom>.glb redéplié
import numpy as np,cv2,sys
from lib import fill,write_glb
from ortho import views
OUT=sys.argv[1] if len(sys.argv)>1 else '../../www/models/'
WHITE=(238,240,246);LIGHT=(190,196,210);GUN=(78,86,108);DARK=(38,42,56);GOLD=(255,186,48);RED=(255,54,44)
ss=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
soft=lambda m,s=1.4:cv2.GaussianBlur(np.asarray(m).astype(np.float32),(0,0),s)
class Kit:
    def __init__(k,n):
        d=np.load(n+'.npz');k.n=n;k.P=d['P'];k.N=d['N'].astype(np.float32);k.C=cv2.GaussianBlur(d['C'].astype(np.float32),(0,0),1.2);k.ao=d['ao'].astype(np.float32);k.cov=d['cov'];k.d=d
        s=k.cov.shape;k.col=np.zeros((*s,3),np.float32)+DARK;k.team,k.paint,k.glow,k.lens,k.line=[np.zeros(s,np.float32) for _ in range(5)];k.det=np.ones(s,np.float32)
    def put(k,m,rgb=(0,0,0),t=0,p=0,l=0,g=0):
        m=np.clip(np.asarray(m).astype(np.float32),0,1);k.col=k.col*(1-m[...,None])+np.array(rgb,np.float32)*m[...,None]
        for a,v in(('team',t),('paint',p),('lens',l),('glow',g)):setattr(k,a,getattr(k,a)*(1-m)+v*m)
    def ln(k,m):k.line=np.maximum(k.line,np.asarray(m).astype(np.float32))
    def save(k,fw,floor=.30,edge=(.42,.75)):
        y=k.P[...,1];h=(y-y[k.cov].min())/np.ptp(y[k.cov]);A=floor+(1-floor)*ss(.02,.92,k.ao);grad=.84+.20*np.clip(h,0,1)+.07*k.N[...,1]
        lit=1-np.clip(k.glow+k.lens*.6,0,1);L=cv2.GaussianBlur(k.line,(0,0),.9);S=A*grad*k.det*(1-.62*np.clip(L,0,1));S=S*lit+(1-lit);hi=ss(*edge,k.C)*ss(.35,.8,k.ao)*lit
        s=np.clip(S,0,1.1);out=k.col*np.stack([.30+.70*s,.26+.74*s,.42+.58*s],-1);out+=(255-out)*(hi*.28)[...,None]
        tv=np.clip(np.clip(S,0,1)*.8+hi*.14,0,1)*255;T=k.team[...,None];out=out*(1-T)+tv[...,None]*T
        mask=np.stack([np.clip(k.team+k.lens,0,1),np.clip(k.paint+k.lens,0,1),k.glow],-1)*255;out=fill(out,k.cov);mask=fill(mask,k.cov)
        R=lambda a:cv2.cvtColor(cv2.resize(np.clip(a,0,255).astype(np.uint8),(1024,1024),interpolation=cv2.INTER_AREA),cv2.COLOR_RGB2BGR)
        cv2.imwrite(OUT+k.n+'_color.jpg',R(out),[cv2.IMWRITE_JPEG_QUALITY,88]);m=R(mask);m=(m//17)*17;cv2.imwrite(OUT+k.n+'_mask.png',m,[cv2.IMWRITE_PNG_COMPRESSION,9])
        q=np.load(k.n+'_mesh.npz');write_glb(OUT+k.n+'.glb',q['p'],q['n'],q['uv'],q['ix'])
        M=mask/255;te=(M[...,0]*(1-M[...,1]))[...,None];s=np.clip(out[...,1:2]/255*1.25,0,1);hh=np.clip(out[...,1:2]/255-.8,0,1)*5
        tc=np.array([28,90,224.])*np.stack([.30+.70*s[...,0],.26+.74*s[...,0],.42+.58*s[...,0]],-1);tc+=(255-tc)*hh*.28;pv=out*(1-te)+tc*te;pv=pv*(1-M[...,2:3])+np.array([80,232,255])*M[...,2:3];views(np.clip(pv,0,255).astype(np.uint8),k.P,k.N,k.cov,k.n+'_paint.png',fw=fw)
box=lambda v,a,b,e:ss(a-e,a+e,v)*(1-ss(b-e,b+e,v))
def base(k,thr,cy=(150,60)):
    """armure claire -> équipe ; mécanique sombre -> acier ; cyan -> lumière ; le relief peint d'origine est gardé"""
    o=k.d['o'].astype(np.float32);l=o.mean(2);cy=soft((o[...,2]>120)&(o[...,2]-o[...,0]>70),1.2);l0=l/(.55+.45*k.ao);arm=soft(cv2.medianBlur((l0>thr).astype(np.uint8)*255,9)/255.,1.2)*(1-cy)
    c=k.cov.astype(np.float32);loc=cv2.GaussianBlur(fill(l,k.cov),(0,0),16);k.det=np.clip(1+(l-loc)/(loc+25)*.75,.55,1.22);k.det=k.det*(1-cy)+cy
    k.put(k.cov,GUN);k.put(ss(48,20,l0),DARK);k.put(arm,t=1);k.put(cy,(30,70,84),g=1);return arm,cy
# --- char Bélier (avant -x)
k=Kit('tank');x,y,z=k.P[...,0],k.P[...,1],k.P[...,2];u=-x;az=abs(z);ny=k.N[...,1];arm,cy=base(k,82)
tur=((x-.05)**2+z**2<.0289)&(y>.300);k.put(arm*tur,WHITE,p=1);r=np.hypot(x-.05,z);k.put(arm*tur*(ny>.4)*box(z,-.030,.030,.002),t=1)
hull=arm*(1-tur)*(ny>.35)*(az<.20);k.put(hull*(box(az,.082,.100,.0012)+box(az,.108,.113,.001))*((u>.13)|(u<-.17)),WHITE,p=1)
pod=arm*(az>.205);k.put(pod*box(u,.355,.385,.0015),WHITE,p=1);k.put(pod*box(u,.395,.402,.0012),WHITE,p=1);k.put(pod*box(-u,.36,.385,.0015),WHITE,p=1)
k.ln(arm*(1-tur)*(ny>.3)*(np.abs(u+.0)<.0016)*(az>.13));k.ln(pod*(ny>.3)*(np.abs(u-.27)<.0016))
gun=(u>.13)&(y>.33)&(az<.035);k.put(gun*box(u,.340,.352,.001),(30,70,84),g=1);k.put(gun*box(u,.24,.262,.001),WHITE,p=1);k.put(soft(gun&(u>.385),1),DARK)
k.put(soft((y>.507),.8),RED,l=1);k.save((-1,0,0))
# --- char Titan (avant +z)
k=Kit('heavy');x,y,z=k.P[...,0],k.P[...,1],k.P[...,2];ax=abs(x);ny=k.N[...,1];arm,cy=base(k,70);gun=(y>.295)&(z>.10)&(ax<.07)
k.put(cy*gun,GUN);k.det=np.where(gun,1,k.det)
for a,b in((.215,.232),(.30,.312),(.33,.342)):k.put(gun*box(z,a,b,.0012),(30,70,84),g=1)
k.put(soft(gun&(z>.455),1),DARK);k.put(soft(gun&(k.N[...,2]>.8)&(z>.48)&(np.hypot(ax,y-.33)<.02),1),(30,70,84),g=1)
lum=k.d['o'].astype(np.float32).mean(2);k.put(k.cov*(z<-.235)*(ax<.150)*(y<.30)*(ny>.2),GUN);k.put(soft((ax>.195)&(z<-.27)&(ny>.45)&(y>.17)&(lum>42)),t=1);arm=arm*(1-(z<-.235)*(ax<.15)*(y<.3))
top=arm*(y>.36)*(ax<.10);k.put(top,WHITE,p=1);k.put(top*(ny>.5)*box(ax,-1,.022,.0015)*(z<-.13),t=1);k.ln(top*(np.abs(ax-.026)<.0014)*(z<-.13))
fen=arm*(ax>.205);hz=fen*box(z,.415,.468,.0015)*((ny>.12)|((np.abs(k.N[...,0])>.6)&(y>.15)));k.put(hz,GOLD);k.put(hz*ss(-.15,.15,np.sin((z*.9+x*np.sign(x)*1.0)*2*np.pi/.040)),DARK)
k.put(fen*(ny>.3)*box(z+ax*.55,.395,.420,.0015)*(z<.40),WHITE,p=1);k.put(fen*(ny>.3)*box(z+ax*.55,.350,.375,.0015),WHITE,p=1);k.ln(fen*(ny>.2)*(np.abs(z-.05)<.0018));k.ln(fen*(ny>.2)*(np.abs(z+.12)<.0018))
nose=arm*(ax<.18)*(y<.32)*(ny>.3)*(z>.10);k.put(nose*box(ax,.118,.132,.0012),WHITE,p=1);k.save((0,0,1))
# --- hélico (avant +z)
k=Kit('heli');pid=k.d['pid'];x,y,z=k.P[...,0],k.P[...,1],k.P[...,2];ax=abs(x);nx,ny,nz=k.N[...,0],k.N[...,1],k.N[...,2];is_=lambda *a:soft(np.isin(pid,a),.6);e=.008
k.put(k.cov,GUN);k.put(is_(1,4,3,5,6),t=1);k.put(is_(10,8,9,12),DARK);k.put(is_(7),GUN);k.put(is_(14),WHITE,p=1);k.put(is_(11),LIGHT,p=1)
b=np.isin(pid,(1,))*1.
k.put(b*(y<-.50+.0*z)*1.,GUN);w=y+.50;k.put(b*box(w,.0,.10,e),WHITE,p=1);k.put(b*box(w,.17,.205,e),WHITE,p=1) # ventre acier, double filet blanc
for a in(-.95,.42):k.ln(b*(np.abs(z-a)<.014)*(y>-.5))
k.ln(b*(np.abs(ax-1.02)<.5)*(np.abs(y-.42)<.012)*(z<.42)*(z>-.95));dr=np.maximum(np.abs(z+.02)-.30,np.abs(y-.10)-.22);k.ln(b*(np.abs(dr)<.013)*(ax>.8))
v=(np.abs(z+.62)<.22)*(np.abs(y-.12)<.14)*(ax>.7)*b;k.put(v*(np.sin(y*2*np.pi/.07)>.0),DARK)
# verrière : verre sombre, montants, reflets
c=np.isin(pid,(2,))*1.;k.put(c,(18,24,46));k.col+=(c*ss(.2,1.3,y))[...,None]*np.array([28,46,84],np.float32);sl=c*(box(x*.8+z*.55,.98,1.12,.012)+.6*box(x*.8+z*.55,1.19,1.24,.01));k.col+=sl[...,None]*np.array([80,110,150],np.float32)
for m in(box(np.abs(z-1.42),-1,.045,e),box(ax,-1,.040,e)*(z<1.42)):k.put(c*m,t=1)
k.put(c*ss(.30,.24,np.where(c>0,k.ao,1)*0+ (y-(.10+.0*z)))*0,GUN)
# turbines, tuyères lumineuses, poutre à bandes, dérive, ailettes
g=np.isin(pid,(3,))*1.;k.ln(g*(np.abs(z+.45)<.012));k.put(g*box(z,-.98,-.90,e)*(y>.8),WHITE,p=1);v=g*(ny>.6)*(np.abs(z+.15)<.20)*(np.abs(ax-.46)<.2);k.put(v*(np.sin(z*2*np.pi/.09)>.1),DARK)
k.put(np.isin(pid,(10,))*(nz<-.75)*(z<-1.8),(40,60,70),g=1)
t=np.isin(pid,(4,))*1.;k.put(t*box(z,-3.30,-3.02,e),WHITE,p=1);k.put(t*box(z,-3.44,-3.38,e),WHITE,p=1);k.put(t*(z<-4.3),GUN)
f=np.isin(pid,(5,))*1.;k.put(f*(ax<.2)*(y>1.98)*1.,WHITE,p=1);k.put(f*(ax>1.08)*1.,WHITE,p=1);k.put(f*(ax<1.05)*(ax>.3)*box(ax,.82,.94,e),WHITE,p=1)
a=np.isin(pid,(6,))*1.;k.put(a*box(ax,2.10,2.24,e),WHITE,p=1);k.ln(a*(np.abs(ax-1.9)<.012));k.ln(a*(np.abs(z+.42)<.010)*(ny>.3))
# paniers : tubes à roquettes visibles de face, bande d'équipe ; missiles à bande rouge
q=np.isin(pid,(7,))*1.;k.put(q*box(z,.55,.80,e),t=1);k.put(q*box(z,-.40,-.32,e),WHITE,p=1);face=q*(nz>.8)
for i in range(7):
    an=i*np.pi/3;cx,cyy=(0,0) if i==6 else (.185*np.cos(an),.185*np.sin(an));rr=np.hypot(ax-1.62-cx,y+.68-cyy);k.put(face*(1-ss(.062,.072,rr)),(14,14,20));k.put(face*(1-ss(.034,.044,rr)),RED)
k.put(np.isin(pid,(14,))*box(z,.60,.72,e),RED);k.put(np.isin(pid,(14,))*(z>.95),DARK);k.put(np.isin(pid,(8,))*(z>3.24),GUN);k.put(np.isin(pid,(13,)),RED,l=1)
k.save((0,0,1),edge=(.5,.9))
