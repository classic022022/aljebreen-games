# اختبار بمحرك سفاري (WebKitGTK) عبر WebDriver: مباراة أونلاين بين نافذتين + محلي
import re,subprocess,time,json,urllib.request,base64,os,hashlib,shutil
R=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))));os.makedirs('/tmp/shots',exist_ok=True);shutil.rmtree('/tmp/ff-wk',ignore_errors=True)
P=[subprocess.Popen(['Xvfb',':77','-screen','0','1400x1000x24'],stderr=subprocess.DEVNULL),subprocess.Popen(['node','server/index.js'],cwd=R,env={**os.environ,'PORT':'3244','DATA_DIR':'/tmp/ff-wk'},stdout=subprocess.DEVNULL)]
time.sleep(2);E={**os.environ,'DISPLAY':':77','WEBKIT_DISABLE_COMPOSITING_MODE':'1','WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS':'1','LIBGL_ALWAYS_SOFTWARE':'1','no_proxy':'localhost,127.0.0.1'}
U='http://localhost:3244/';op=urllib.request.build_opener(urllib.request.ProxyHandler({}))
class S:
    def __init__(s,port):
        P.append(subprocess.Popen(['WebKitWebDriver',f'--port={port}'],env=E,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL));time.sleep(1);s.b=f'http://127.0.0.1:{port}'
        s.id=s.r('POST','/session',{'capabilities':{'alwaysMatch':{'webkitgtk:browserOptions':{'binary':'/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser','args':['--automation']}}}})['sessionId'];s.r('POST',f'/session/{s.id}/window/rect',{'width':420,'height':860})
    def r(s,m,p,d=None):
        try:return json.loads(op.open(urllib.request.Request(s.b+p,json.dumps(d).encode() if d is not None else None,{'Content-Type':'application/json'},method=m),timeout=40).read())['value']
        except urllib.error.HTTPError as e:raise Exception(e.read()[:400])
    def go(s,u):s.r('POST',f'/session/{s.id}/url',{'url':u})
    def js(s,c,*a):return s.r('POST',f'/session/{s.id}/execute/sync',{'script':c,'args':list(a)})
    def wait(s,c,t=15):
        e=time.time()+t
        while time.time()<e:
            if s.js('return !!('+c+')'):return True
            time.sleep(.15)
        s.shot('fail');raise Exception('wait '+c)
    def tap(s,txt,sel='button,a,label'):
        assert s.js("const e=[...document.querySelectorAll(arguments[1])].find(e=>e.textContent.includes(arguments[0])&&!e.disabled);if(!e)return 0;e.click();return 1",txt,sel),txt
    def fill(s,sel,i,v):s.js("const e=document.querySelectorAll(arguments[0])[arguments[1]];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,arguments[2]);e.dispatchEvent(new Event('input',{bubbles:true}))",sel,i,v)
    def shot(s,n):open(f'/tmp/shots/wk-{n}.png','wb').write(base64.b64decode(s.r('GET',f'/session/{s.id}/screenshot')))
try:
    A=S(4461);B=S(4462);A.go(U);A.wait("document.querySelector('.home')");print('UA',A.js('return navigator.userAgent'));A.shot('home')
    errs="window.__e=[];addEventListener('error',e=>__e.push(e.message));addEventListener('unhandledrejection',e=>__e.push(String(e.reason)))"
    A.js(errs);A.tap('مباراة خاصة');A.wait("document.querySelector('.field input')");A.shot('setup');A.tap('سريعة');A.fill('.field input',0,'سعد');A.tap('ألعب مع فريق');A.tap('أنشئ الغرفة');A.wait("document.querySelector('.bigcode')");code=A.js("return document.querySelector('.bigcode').textContent").strip();print('غرفة',code)
    B.go(U+'?room='+code);B.wait("document.querySelector('.joinform')");B.js(errs);B.fill('.field input',1,'نورة');time.sleep(.2);B.tap('ادخل');B.wait("document.querySelector('.lobby')");B.js("document.querySelectorAll('.lteam')[1].querySelector('.btn').click()");A.wait("document.querySelectorAll('.lteam')[1].querySelectorAll('li:not(.none)').length==1");A.shot('lobby');A.tap('ابدؤوا المباراة')
    n=0;pic=0
    while n<14:
        A.wait("document.querySelector('.ph-question .opt:not(:disabled),.overscreen')",25)
        if A.js("return !!document.querySelector('.overscreen')"):break
        B.wait("document.querySelector('.ph-question .opt:not(:disabled)')");same=A.js("return document.querySelector('.qtext')?.textContent")==B.js("return document.querySelector('.qtext')?.textContent");assert same;n+=1
        if n==1:A.shot('q')
        if A.js("return !!document.querySelector('.pic')") and not pic:time.sleep(.5);A.shot('pic');pic=A.js("const o=[...document.querySelectorAll('.opt')].pop().getBoundingClientRect();return [Math.round(o.bottom),innerHeight,innerWidth]");print('صورة: أسفل الخيارات',pic)
        A.js("document.querySelector('.opt').click()");B.js("[...document.querySelectorAll('.opt')].pop().click()");A.wait("document.querySelector('.ph-reveal')")
        if n==1:time.sleep(.8);A.shot('reveal')
        A.js("document.querySelector('.reveal .btn.main').click()")
    A.wait("document.querySelector('.overscreen')");B.wait("document.querySelector('.overscreen')");A.shot('over');print('اكتملت على محرك سفاري، أسئلة:',n,'أخطاء',A.js('return __e'),B.js('return __e'))
    B.go(U);B.wait("document.querySelector('.home')");B.js("Object.keys(localStorage).filter(k=>/room/.test(k)).forEach(k=>localStorage.removeItem(k))");B.go(U+'?x');B.wait("document.querySelector('.home')");B.js(errs);B.tap('ابدأ اللعب');B.wait("document.querySelector('.cats,.opts,.sticky')");B.tap('اختيار عشوائي');B.tap('ابدؤوا المباراة');B.wait("document.querySelector('.board')");B.shot('board');print('لوحة',B.js("return document.querySelectorAll('.seed').length"),'تمرير أفقي',B.js("return document.documentElement.scrollWidth-innerWidth"),B.js('return __e'))
    # كل أسئلة الصور: الصورة ظاهرة بمقاس فعلي (الأعلام كانت ترتسم بعرض صفر في سفاري)
    F=re.search(r"FORCE='''(.*?)'''",open(R+'/test/ui/run.py').read(),re.S).group(1);Q=[q for q in json.load(open(R+'/content/bank.json'))['questions'] if (q.get('media') or {}).get('kind') in('image','map')];small=[];BK=json.load(open(R+'/content/bank.json'))
    for q in Q:
        B.go(U);B.wait("document.querySelector('.home')");B.js("window.__ok=0;("+F+")(arguments[0]).then(()=>window.__ok=1,e=>window.__ok=String(e))",[q['id'],200,BK]);B.wait('window.__ok');B.go(U+'?r');B.wait("document.querySelector('.home')");B.tap('كمّلوا مباراتكم');B.wait("document.querySelector('.media img')?.naturalWidth");w,h=B.js("const r=document.querySelector('.media img').getBoundingClientRect();return [r.width,r.height]")
        if w<120 or h<90:small.append((q['id'],w,h))
    print('أسئلة الصور',len(Q),'غير ظاهرة',small);assert not small
finally:
    for s in('A','B'):
        try:globals()[s].r('DELETE','/session/'+globals()[s].id)
        except Exception:pass
    for p in P[::-1]:p.terminate()
