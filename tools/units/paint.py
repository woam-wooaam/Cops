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

def text(t,X,Y,w,h,th=2.2):
    """texte centré en 0 ; X vers la droite, Y vers le haut, largeur w et hauteur h"""
    f=cv2.FONT_HERSHEY_DUPLEX;(a,b),_=cv2.getTextSize(t,f,8,int(th*22));im=np.zeros((b+80,a+80),np.uint8);cv2.putText(im,t,(40,b+40),f,8,255,int(th*22),cv2.LINE_AA)
    return cv2.remap(im,((X/w+.5)*im.shape[1]).astype(np.float32),((.5-Y/h)*im.shape[0]).astype(np.float32),cv2.INTER_LINEAR,borderValue=0)/255.*(np.abs(X)<w/2)*(np.abs(Y)<h/2)
# --- bolide (avant +x)
k=Kit('car');x,y,z=k.P[...,0],k.P[...,1],k.P[...,2];az=abs(z);nx,ny,nz=k.N[...,0],k.N[...,1],k.N[...,2];o=k.d['o'].astype(np.float32);mx,mn=o.max(2),o.min(2);l=o.mean(2);l0=l/(.6+.4*k.ao);R_,G_,B_=o[...,0],o[...,1],o[...,2]
cy=soft((B_>120)&(G_>110)&(B_-R_>70)&(y<.33),1.2);bar=(y>.355)&(x>-.13)&(x<.03);gold=soft((R_>150)&(G_>110)&(B_<90)&(y<.33));red=soft((R_>130)&(G_<100)&(B_<100)&(y<.33));navy=soft((B_-R_>28)&(l<110)&(B_>62)&(cy<.3)&~bar);wh=soft(l0>125)*(1-cy)*(1-gold)*(1-red)
c=k.cov.astype(np.float32);loc=cv2.GaussianBlur(fill(l,k.cov),(0,0),14);k.det=np.clip(1+(l-loc)/(loc+30)*.6,.6,1.18)
k.put(k.cov,GUN);k.put(ss(52,26,l0),DARK);k.put(wh,WHITE,p=1);k.put(navy,t=1)
top=(ny>.25)*wh
k.put(top*(x>.19)*(az<.125),t=1);k.put(top*(x>.19)*box(az,.090,.101,.0012),WHITE,p=1);k.ln(top*(x>.19)*(np.abs(az-.127)<.0016)) # capot
k.put(top*(x<.13)*(x>-.03)*(az<.12)*(y>.25),t=1)                                                                          # toit
k.put(top*(x<-.085)*(x>-.235),t=1);k.put(top*(x<-.085)*(x>-.235)*box(x+az*.35,-.125,-.108,.0012),WHITE,p=1);k.put(top*(x<-.085)*(x>-.235)*box(x+az*.35,-.098,-.090,.001),WHITE,p=1)
fin=(y>.262)&(x<-.20)&(np.abs(nz)>.5);k.put(soft(fin&(l0>45)),t=1);k.put(soft(fin&(y>.345)),WHITE,p=1)
k.put(soft((x<-.40)&(y>.13)&(y<.30)&(ny>.1)),GUN);k.put(soft((nx<-.55)&(az<.17)&(y>.205)&(y<.225)&(x<-.35)),(30,70,84),g=1)  # poupe et rampe lumineuse
# verrière
gl=soft(cv2.medianBlur(((l0<70)&(x>-.01)&(x<.345)&(y>.205)&(az<.135)&(ny>.05)&~bar).astype(np.uint8)*255,13)/255.,1.5);k.det=k.det*(1-gl)+gl;k.put(gl,(18,24,46));k.col+=(gl*ss(.22,.32,y))[...,None]*np.array([26,44,80],np.float32)
sl=gl*(box(x+z*.7,.165,.192,.003)+.6*box(x+z*.7,.205,.214,.002));k.col+=sl[...,None]*np.array([80,110,150],np.float32)
k.det=k.det*(1-cy)+cy;k.put(cy,(30,70,84),g=1);k.put(gold,GOLD);k.put(red,RED)
# rampe de gyrophares
b=soft(bar&(y>.362),.9);k.det=np.where(bar,1,k.det);k.put(soft(bar),GUN);k.put(b*(az<.022),LIGHT,p=1);k.put(b*(z<-.026),RED,l=1);k.put(b*(z>.026),(60,130,255),l=1)
k.save((1,0,0))
# --- Zeppelin Blindé (avant +z)
k=Kit('fort');pid=k.d['pid'];Y0=.45;x,y,z=k.P[...,0],k.P[...,1],k.P[...,2];ax=abs(x);nx,ny,nz=k.N[...,0],k.N[...,1],k.N[...,2];S=lambda *a:np.isin(pid,a)*1.;e=.012
k.put(k.cov,GUN);k.put(soft(np.isin(pid,(1,9,13)),.6),t=1);k.put(S(6,8,12,14),DARK);k.put(S(10),WHITE,p=1);k.put(S(2),(112,120,142))
b=S(1);an=np.arctan2((y-Y0)*1.9,x);k.ln(b*(np.abs(np.abs(an)-np.pi/2+.62)<.008));k.ln(b*(np.abs(y-Y0)<.014)*(ax>1.))
for a in(-4.35,-2.42,-.6,1.32,3.3):k.ln(b*(np.abs(z-a)<.016))
k.put(b*(ny>.15)*(box(ax,1.42,1.66,e)+box(ax,1.76,1.84,e))*(z>-3.13)*(z<2.13),WHITE,p=1)                       # bandes du dessus
k.put(b*(y<Y0-.62),(96,104,126))                                                                              # ventre acier
k.put(b*(ny>.2)*text('X-9',-x,z-3.28,2.5,1.0),WHITE,p=1)
r=S(2);k.ln(r*(np.abs(np.abs(an)*180/np.pi%22.5-11.25)<.35))
n=S(3);hz=n*(z<4.80);k.put(n,WHITE,p=1);k.put(hz,GOLD);k.put(hz*(np.sin(an*13)>0),DARK);k.ln(n*(np.abs(z-4.82)<.016));k.put(n*(z>5.42),RED)
# pont dorsal : évents, liseré, trappes ; dôme vitré
d=S(4)*(ny>.5);k.put(d*box(ax,.60,.66,e),WHITE,p=1);v=d*(ax<.42)*(z>-1.45)*(z<-.75);k.put(v*(np.sin(z*2*np.pi/.14)>0),(24,26,36));q=np.maximum(ax-.36,np.abs(z-1.15)-.34);k.ln(d*(np.abs(q)<.018));k.put(d*(np.hypot(x,z-1.15)<.20)*(np.hypot(x,z-1.15)>.13),GOLD)
v=d*(ax<.42)*(z<-2.05)*(z>-2.75);k.ln(v*(np.abs(np.sin(z*np.pi/.24))<.12))
g=S(5);k.put(g,(18,26,50));k.col+=(g*ss(2.3,2.85,y))[...,None]*np.array([40,70,120],np.float32);k.put(g*((np.abs(x)<.03)|(np.abs(z)<.03)),LIGHT)
# passerelle : baies éclairées et montants, bande d'équipe
k.put(S(6)*box(y,-.98,-.86,e)*(ax>.4),t=1);k.put(S(6)*(ny<-.6)*(np.abs(z+.2)<1.2)*(ax<.55)*(np.sin(z*2*np.pi/.5)>.75),GOLD)
w=S(7);k.put(w,(40,90,110),g=1);k.put(w*(np.abs(np.sin((an+.4)*9))<.16),DARK);k.put(w*((y>-.90)|(y<-1.25)),DARK)
# casemates, hélices carénées, ailerons, tuyères, canons, feux
k.put(S(9)*box(z,.42,.56,e),WHITE,p=1);k.ln(S(9)*(np.abs(z-.18)<.014))
cz=np.where(z>0,3.0,-3.0);ta=np.arctan2(z-cz,ax-4.85);rr=np.hypot(z-cz,ax-4.85);u=S(10);sg=np.abs(((ta/np.pi*2+.5)%1)-.5)<.17;k.put(u*soft(sg,1)*(rr>1.33),t=1);k.put(u*(rr<1.33),DARK);k.ln(u*(np.abs(np.abs(((ta/np.pi*2+.5)%1)-.5)-.19)<.008));k.ln(u*(np.abs(y-Y0)<.012)*(rr>1.55))
f=S(13);rf=np.hypot(x,y-Y0);k.put(f*(rf>2.35),WHITE,p=1);k.put(f*box(rf,2.08,2.20,e),WHITE,p=1);k.ln(f*(np.abs(z+5.0-(rf-1.7)*-.35)<.014))
k.put(S(14)*(z<-5.94),(40,70,80),g=1);k.put(S(14)*box(z,-5.42,-5.30,e),(112,120,142));k.put(S(8)*(ax<.6)*(z>3.48),GUN);k.put(S(8)*(ax>3)*(z>2.29),GUN);k.put(S(15),RED,l=1)
k.save((0,0,1),edge=(.5,.9))
