import numpy as np,cv2,json,struct
from scipy import ndimage as ndi
d=np.load('maps.npz');P=d['P'];N=d['N'].astype(np.float32);G=d['G'];cov=d['cov'];ao=d['ao'].astype(np.float32);C=d['C'].astype(np.float32);c=cv2.imread('classes.png',0)//30
x,y,z=P[...,0],P[...,1],P[...,2];az=np.abs(z);nx,ny,nz=N[...,0],N[...,1],N[...,2]
ss=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
box=lambda v,a,b,e=.0015:ss(a-e,a+e,v)*(1-ss(b-e,b+e,v))
C=cv2.GaussianBlur(C,(0,0),2.5)
H,W=x.shape;col=np.zeros((H,W,3),np.float32);team=np.zeros((H,W),np.float32);paint=team.copy();glow=team.copy();lens=team.copy();line=team.copy() # line : joints de panneaux
def put(m,rgb,t=0,p=0,l=0,g=0):
    global col,team,paint,lens,glow
    m=np.clip(m.astype(np.float32),0,1);col=col*(1-m[...,None])+np.array(rgb,np.float32)*m[...,None];team=team*(1-m)+t*m;paint=paint*(1-m)+p*m;lens=lens*(1-m)+l*m;glow=glow*(1-m)+g*m
WHITE=(238,240,246);LIGHT=(196,202,216);GUN=(74,82,104);DARK=(40,44,60);GOLD=(255,186,48);RED=(255,54,44);BLUE=(60,130,255)
soft=lambda m,s=1.6:cv2.GaussianBlur(m.astype(np.float32),(0,0),s)
# classes d'origine, bords adoucis
put(cov|True,DARK)
for k,(rgb,t,p)in{1:(WHITE,0,1),2:(LIGHT,0,1),3:(DARK,0,0),4:((0,0,0),1,0),6:(RED,0,0),7:(GOLD,0,0)}.items():put(soft(c==k),rgb,t,p)
head=G==1;body=G==0;arm=G==3;fore=G==4;leg=G==5;foot=G==6
# --- tête : dôme blanc, bande d'équipe, joints ; visière sombre à deux yeux lumineux
visor=soft((c==5)&head&(x>.10)&(az<.13)&(y<.73),2.2);eye=lambda cz:np.clip(1.25-np.sqrt(((z-cz)/.021)**4+((y-.628)/.034)**4)**.5*1.0,0,1)
bar=head&(y>.782)&(x>-.03)
dome=head&~bar&(visor<.3)
put(dome&((c==4)|(c==3))&(az<.13)&(x>.05)&(y>.55),LIGHT,0,1)
stripe=dome*box(az,-1,.050)*(ny>-.2)*((y>.70)|(x<.02))*((x<.165)|(y>.72));put(soft(stripe,1),(0,0,0),1)
for a in(.055,):line=np.maximum(line,dome*box(az,a,a+.004)*((y>.70)|(x<.02))*(ny>-.2))
line=np.maximum(line,dome*(np.abs(x-.02)<.0022)*(az>.04)*(y>.56)*(az<.142))
ear=head&(az>.150)&(y<.72);er=np.hypot(x-.062,y-.632);put(soft(ear&(er<.052),1.5),GUN);put(soft(ear&(er<.040),1.2),(0,0,0),1);put(soft(ear&(er<.026),1),DARK);put(soft(ear&(er<.018),1),(30,60,70),g=1)
put(visor,(16,20,38));
rf=visor*ss(.55,.70,y);col+=(rf*.9)[...,None]*np.array([22,34,64],np.float32) # dégradé du verre
sl=visor*(box(z*.8+y,.700,.722,.004)+.6*box(z*.8+y,.732,.739,.003));col+=sl[...,None]*np.array([70,92,130],np.float32)
E=np.clip((eye(-.046)+eye(.046))*3.2-.6,0,1)*visor;put(E,(120,200,220),g=1)
frame=head*np.clip(soft(visor>.5,7)*2.2,0,1)*(visor<.5)*(x>.1);put(np.clip(frame*2-0.3,0,1),GUN)
# --- gyrophare : socle sombre, lentilles rouge et bleue bien visibles du dessus
put(soft(bar,1),GUN);lz=az;L=bar*box(lz,.030,.094,.002)*(x>.118)
top=bar&(ny>.5);put(soft(L*(z<0),.8),RED,l=1);put(soft(L*(z>=0),.8),BLUE,l=1);put(soft(bar&(ny>.5)&(x<.108)&(x>-.02)&(az<.098),.8),(0,0,0),1);line=np.maximum(line,bar*(np.abs(x-.112)<.0022)*(ny>.5))
for a in(.030,.094):line=np.maximum(line,bar*(np.abs(lz-a)<.002))
put(soft(head&(x<.05)&(z<-.10)&(y>.745)&(c==1)&(np.hypot(x+.085,y-.84)<.03),.6),RED,l=1) # bout d'antenne
# --- dorsal
bp=(G==2)&(x<-.082);put(soft(bp,1.2),(0,0,0),1)
back=bp&(nx<-.45);rr=lambda hz,y0,y1,r:np.hypot(np.maximum(np.abs(z)-(hz-r),0),np.maximum(np.maximum((y0+r)-y,y-(y1-r)),0))-r
q=rr(.142,.335,.650,.03);put(back*(1-ss(-.0015,.0015,q)),GUN);line=np.maximum(line,back*(np.abs(q)<.0028))
q=rr(.118,.500,.630,.018);put(back*(1-ss(-.0015,.0015,q)),(0,0,0),1);line=np.maximum(line,back*(np.abs(q)<.002))
tex=np.zeros((400,800),np.uint8);
cv2.putText(tex,'X-9',(105,315),cv2.FONT_HERSHEY_DUPLEX,10.2,255,60,cv2.LINE_AA)
u=((z+.108)/.216*799);v=((.622-y)/.114*399);u=u if True else u
T=cv2.remap(tex,u.astype(np.float32),v.astype(np.float32),cv2.INTER_LINEAR,borderValue=0)/255.;put(back*T*(np.abs(z)<.108)*(y>.508)*(y<.622),WHITE,0,1)
for cz in(-.066,.066):
    r=np.hypot(z-cz,y-.415);put(back*(1-ss(.046,.049,r)),LIGHT,0,1);put(back*(1-ss(.038,.041,r)),(24,26,38));put(back*(1-ss(.026,.031,r)),(60,120,150),g=1);line=np.maximum(line,back*(np.abs(r-.049)<.002))
for k in range(4):put(back*box(y,.462-.0+k*.0085,.4665+k*.0085,.0008)*(np.abs(z)<.10)*(y<.497),DARK)
topbp=bp&(ny>.55);put(topbp*box(az,-1,.092)*box(x,-.19,-.11),GUN);
for k in range(5):put(topbp*box(z,-.082+k*.036,-.066+k*.036,.001)*box(x,-.185,-.115,.001),DARK)
side=bp&(np.abs(nz)>.6);put(soft((c==6)&side,1.6),RED,l=1);pass
# --- torse
plate=body|((G==2)&(x>.09));put(soft(plate&(c==7),1.4),GOLD);
belt=body&(c==4);put(soft(belt*box(y,.322,.348),1),GUN);put(soft(belt*box(y,.316,.354)*(az<.024)*(x>.1),1),GOLD)
pl=plate&(c==1);line=np.maximum(line,pl*(np.abs(y-.448)<.0018)*(az<.12));line=np.maximum(line,pl*(np.abs(az-.082)<.0016)*(y<.448))
# --- épaules : liseré et chevrons blancs, lisibles du dessus
sh=arm&(c==4);ta=.845*az-.534*y # abscisse le long du bras
put(sh*box(ta,-.070,-.061,.0012),WHITE,0,1)
# --- avant-bras : bande blanche, anneau sombre, joints
fo=fore&(c==4);put(fo*box(ta,.052,.066,.0012),WHITE,0,1);line=np.maximum(line,fo*(np.abs(ta-.098)<.002))
put(soft(fore&(c==5),1.4),(40,90,110),g=1);put(soft(fore&(c==1),1.4),LIGHT,0,1);put(soft(fore&(c==2),1.4),GUN)
# --- jambes et pieds
lg=leg&(c==4);shin=(lg|((G==6)&(c==4)));put(shin*box(y,.128,.146,.0012),WHITE,0,1);line=np.maximum(line,shin*(np.abs(y-.118)<.0016))
fz=np.abs(az-.118);put(shin*(nx>.55)*box(fz,-1,.022)*box(y,.062,.110),GUN);put(shin*(nx>.55)*box(fz,-1,.014)*box(y,.070,.076,.0008),DARK);put(shin*(nx>.55)*box(fz,-1,.014)*box(y,.084,.090,.0008),DARK)
put(soft(foot&(c==3),1.2),DARK)
# --- ombrage commun : creux, arêtes éclaircies, dégradé vertical, joints
A=.30+.70*ss(.05,.95,ao);grad=.86+.20*np.clip(y/.85,0,1)+.05*ny
edge=ss(.50,.80,C)*ss(.45,.8,ao)
no=np.clip(E+glow,0,1);lit=1-np.clip(no+lens*.6+visor*.8,0,1)
ln=cv2.GaussianBlur(line.astype(np.float32),(0,0),.9);lnh=np.clip(cv2.GaussianBlur(line.astype(np.float32),(0,0),3.2)*1.6-ln*1.6,0,1) # filet clair à côté du joint
S=A*grad*(1-.62*np.clip(ln,0,1));S=S*lit+(1-lit)
tint=lambda s:np.stack([.30+.70*s,.26+.74*s,.42+.58*s],-1)
hi=np.clip(edge*.55+lnh*.35,0,1)*lit
out=col*np.where(True,tint(np.clip(S,0,1.1)),1);out=out+(255-out)*(hi*.45)[...,None]
tv=np.clip(S,0,1)*.8+hi*.2;tv=np.clip(tv,0,1)*255
out=out*(1-team[...,None])+tv[...,None]*team[...,None]
mask=np.stack([np.clip(team+lens,0,1),np.clip(paint+lens,0,1),glow],-1)*255
i=ndi.distance_transform_edt(~cov,return_distances=False,return_indices=True);out=out[i[0],i[1]];mask=mask[i[0],i[1]]
D='../../www/models/'
o2=cv2.resize(np.clip(out,0,255).astype(np.uint8),(1024,1024),interpolation=cv2.INTER_AREA);m2=cv2.resize(np.clip(mask,0,255).astype(np.uint8),(1024,1024),interpolation=cv2.INTER_AREA)
cv2.imwrite(D+'robot_color.jpg',cv2.cvtColor(o2,cv2.COLOR_RGB2BGR),[cv2.IMWRITE_JPEG_QUALITY,90]);cv2.imwrite(D+'robot_mask.png',cv2.cvtColor(m2,cv2.COLOR_RGB2BGR),[cv2.IMWRITE_PNG_COMPRESSION,9])
# aperçu : équipe bleue
M=mask/255;le=M[...,0]*M[...,1];te=(M[...,0]*(1-M[...,1]))[...,None];s=np.clip(out[...,1:2]/255*1.25,0,1);h=np.clip(out[...,1:2]/255-.8,0,1)*5
tc=np.array([47,111,232.])*np.stack([.30+.70*s[...,0],.26+.74*s[...,0],.42+.58*s[...,0]],-1);tc=tc+(255-tc)*h*.45
pv=out*(1-te)+tc*te;pv=pv*(1-M[...,2:3])+np.array([111,244,255])*M[...,2:3]
from ortho import views
views(np.clip(pv,0,255).astype(np.uint8),P,N,cov,'paint.png')
