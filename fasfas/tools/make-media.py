# يولّد وسائط اللعبة الأصلية: ألحان ملكية عامة، أصوات، وفيديوهات تحدي. ويصغّر الصور المرخّصة.
import numpy as np, subprocess, os, sys, json, math
from PIL import Image, ImageOps
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));OUT=ROOT+'/public/media'
FLOOR=sys.argv[1] if len(sys.argv)>1 else None
for d in('img','audio','video','flags','maps'):os.makedirs(f'{OUT}/{d}',exist_ok=True)
SR=32000
N={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def freq(n):
    o=int(n[-1]);s=N[n[0]]+(1 if '#' in n else -1 if 'b' in n else 0);return 440*2**((s+12*(o+1)-69)/12)
def pluck(f,d,v=.5):
    t=np.arange(int(SR*(d+.25)))/SR
    e=np.minimum(t/.006,1)*np.exp(-t*2.6/max(d,.25))
    return v*e*(np.sin(2*np.pi*f*t)+.45*np.sin(4*np.pi*f*t)*np.exp(-t*3)+.2*np.sin(6*np.pi*f*t)*np.exp(-t*5))
def melody(s,bpm):
    b=60/bpm;pos=0;ev=[]
    for tok in s.split():
        n,_,l=tok.partition(':');l=float(l or 1)*b
        if n!='R':
            for x in n.split('+'):ev.append((pos,pluck(freq(x),l*.95)))
        pos+=l
    a=np.zeros(int(SR*(pos+.6)))
    for p,w in ev:
        i=int(p*SR);w=w[:len(a)-i];a[i:i+len(w)]+=w
    return a
def save(name,a):
    a=a/max(1e-6,np.abs(a).max())*.85;w=(a*32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg','-y','-loglevel','error','-f','s16le','-ar',str(SR),'-ac','1','-i','-','-b:a','64k',f'{OUT}/audio/{name}.mp3'],input=w,check=True)
M={
'twinkle':('C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2 G4 G4 F4 F4 E4 E4 D4:2',150),
'birthday':('G4:.75 G4:.25 A4 G4 C5 B4:2 G4:.75 G4:.25 A4 G4 D5 C5:2 G4:.75 G4:.25 G5 E5 C5 B4 A4:2 F5:.75 F5:.25 E5 C5 D5 C5:2',130),
'elise':('E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4+A3:1 R:.5 C4:.5 E4:.5 A4:.5 B4+E3:1 R:.5 E4:.5 G#4:.5 B4:.5 C5+A3:1 R:.5 E4:.5 E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4+A3:1 R:.5 C4:.5 E4:.5 A4:.5 B4+E3:1 R:.5 E4:.5 C5:.5 B4:.5 A4+A3:2',150),
'joy':('E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:.5 D4:2 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:.5 C4:2',150),
'turkish':('B4:.25 A4:.25 G#4:.25 A4:.25 C5:1 D5:.25 C5:.25 B4:.25 C5:.25 E5:1 F5:.25 E5:.25 D#5:.25 E5:.25 B5:.25 A5:.25 G#5:.25 A5:.25 B5:.25 A5:.25 G#5:.25 A5:.25 C6:1 A5:.5 C6:.5 B5:.5 A5:.5 G5:.5 A5:.5 B5:.5 A5:.5 G5:.5 A5:.5 B5:.5 A5:.5 G5:.5 F#5:.5 E5:1',125),
'king':('B3:.5 C#4:.5 D4:.5 E4:.5 F#4:.5 D4:.5 F#4:1 F4:.5 C#4:.5 F4:1 E4:.5 C4:.5 E4:1 B3:.5 C#4:.5 D4:.5 E4:.5 F#4:.5 D4:.5 F#4:.5 B4:.5 A4:.5 F#4:.5 D4:.5 F#4:.5 A4:2',140),
}
for k,(s,b) in M.items():save(k,melody(s,b))
def seq(items):
    L=max(p+len(w)/SR for p,w in items);a=np.zeros(int(SR*(L+.3)))
    for p,w in items:i=int(p*SR);a[i:i+len(w)]+=w
    return a
def drum(f=70):
    t=np.arange(int(SR*.28))/SR;return np.exp(-t*16)*np.sin(2*np.pi*(f*t+30*(1-np.exp(-t*30))/30*1.0))+.15*np.exp(-t*60)*np.random.RandomState(1).randn(len(t))
save('beats9',seq([(p,drum()) for p in(0.2,.65,1.1,1.32,1.54,2.2,2.65,2.87,3.4)]))
save('bells7',seq([(p,pluck(1046,1.2)) for p in(.2,.7,1.0,1.9,2.2,2.5,3.4)]))
def tone(f,d):
    t=np.arange(int(SR*d))/SR;e=np.minimum(1,np.minimum(t/.01,(d-t)/.02));return e*np.sin(2*np.pi*f*t)*.6
pat=[.2,.2,.6,.2,.6,.2,.2,.2,.6,.2];p=.2;it=[]
for d in pat:it.append((p,tone(600,d)));p+=d+.18
save('long3',seq(it))
save('high3',seq([(.2,tone(520,.7)),(1.2,tone(554,.7)),(2.2,tone(587,.7)),(3.2,tone(540,.7))]))
D={'1':(697,1209),'2':(697,1336),'3':(697,1477),'4':(770,1209),'5':(770,1336),'6':(770,1477),'7':(852,1209),'8':(852,1336),'9':(852,1477),'0':(941,1336)}
p=.2;it=[]
for i,c in enumerate('055512387'):it.append((p,tone(D[c][0],.13)+tone(D[c][1],.13)));p+=.2+(.16 if i in(2,5) else 0)
save('dtmf9',seq(it))
# ───── الفيديو ─────
import cairocffi as cairo
W,H,FPS=640,360,30
class Vid:
    def __init__(s,name):
        s.p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','bgr0','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','26','-preset','slow','-movflags','+faststart',f'{OUT}/video/{name}.mp4'],stdin=subprocess.PIPE)
    def frame(s,draw):
        f=cairo.ImageSurface(cairo.FORMAT_RGB24,W,H);c=cairo.Context(f);c.set_source_rgb(.055,.24,.18);c.paint();draw(c);f.flush();s.p.stdin.write(bytes(f.get_data()));s.last=draw
    def hold(s,sec):
        for _ in range(int(sec*FPS)):s.frame(s.last)
    def end(s):s.p.stdin.close();assert s.p.wait()==0
def circ(c,x,y,r,col):c.arc(x,y,r,0,7);c.set_source_rgb(*col);c.fill()
def cupd(c,x,y):
    c.move_to(x-34,y-80);c.line_to(x+34,y-80);c.line_to(x+48,y+20);c.line_to(x-48,y+20);c.close_path();c.set_source_rgb(1,.77,.12);c.fill()
    c.rectangle(x-52,y+12,104,14);c.set_source_rgb(.13,.11,.09);c.fill()
def cups(name,start,moves,dur,seed=0):
    v=Vid(name);xs=[140,320,500];order=[0,1,2]  # order[pos]=cup id
    Y=250;ball=start
    def sc(pos,lift=0):
        def d(c):
            c.rectangle(0,Y+26,W,H);c.set_source_rgb(.04,.17,.13);c.fill()
            if lift:circ(c,pos[ball][0],Y+4,17,(.85,.17,.17))
            for i in sorted(range(3),key=lambda i:pos[i][1]):cupd(c,pos[i][0],pos[i][1]-(lift if i==ball else 0))
        return d
    P=lambda:{order[k]:(xs[k],Y) for k in range(3)}
    for i in range(int(FPS*1.4)):v.frame(sc(P(),90))
    for i in range(12):v.frame(sc(P(),90*(1-(i+1)/12)+.01))
    v.frame(sc(P()));v.hold(.3)
    for a,b in moves:
        n=max(5,int(dur*FPS))
        for i in range(n):
            t=(i+1)/n;t=t*t*(3-2*t);pos=P();ia,ib=order[a],order[b];s=math.sin(math.pi*t)*38
            pos[ia]=(xs[a]+(xs[b]-xs[a])*t,Y+s);pos[ib]=(xs[b]+(xs[a]-xs[b])*t,Y-s);v.frame(sc(pos))
        order[a],order[b]=order[b],order[a]
        v.frame(sc(P()))
    v.hold(.8);v.end();return order.index(ball)
import random
def plan(target,n,start,seed):
    r=random.Random(seed)
    while True:
        m=[];last=None
        for _ in range(n):
            o=[x for x in((0,1),(1,2),(0,2)) if x!=last];last=r.choice(o);m.append(last)
        p=start
        for a,b in m:p=b if p==a else a if p==b else p
        if p==target:return m
# الشاشة: 0=يسار 1=وسط 2=يمين
res={}
res['cups1']=cups('cups1',0,plan(1,5,0,1),.42)
res['cups2']=cups('cups2',1,plan(2,9,1,2),.27)
res['cups3']=cups('cups3',2,plan(0,14,2,3),.18)
print('cups (0 left,1 mid,2 right):',res)
v=Vid('bounce1');x=60;hits=0
for k in range(6):
    n=22+(k%3)*4
    for i in range(n):
        t=(i+1)/n;y=300-4*(150-k*14)*t*(1-t);x+=520/(6*n)
        v.frame(lambda c,x=x,y=y:(c.rectangle(0,318,W,60),c.set_source_rgb(.04,.17,.13),c.fill(),circ(c,x,y,18,(1,.77,.12))))
    hits+=1
v.hold(.7);v.end();print('bounce hits',hits,'(تبدأ على الأرض)')
v=Vid('flash1');R=(.85,.17,.17);cols=[(.12,.38,.88),R,(1,.77,.12),(.12,.38,.88),R,(.48,.21,.85),R,(1,.77,.12),(.12,.38,.88),R,(.48,.21,.85),(1,.77,.12),R,(.12,.38,.88)]
v.frame(lambda c:None);v.hold(.4)
for i,co in enumerate(cols):
    q=120+((i*173)%400),100+((i*97)%170)
    for _ in range(12):v.frame(lambda c:circ(c,q[0],q[1],58,co))
    for _ in range(4):v.frame(lambda c:None)
v.hold(.5);v.end();print('red',sum(c==R for c in cols))
if FLOOR:
    cr=json.load(open(FLOOR+'/data/photo-credits.json'))['credits'];used=set(json.load(open(ROOT+'/data/used-img.json')))
    out={}
    for k,c in cr.items():
        if k not in used:continue
        im=ImageOps.exif_transpose(Image.open(f"{FLOOR}/{c['img']}")).convert('RGB');im.thumbnail((820,820));im.save(f'{OUT}/img/{k}.webp',quality=78);out[k]={x:c[x] for x in('title','license','artist','page')}
    json.dump(out,open(OUT+'/credits.json','w'),ensure_ascii=False,indent=0);print('images',len(out))
