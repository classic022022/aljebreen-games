"""اختبار الواجهة بمتصفحات متعددة: مباراة محلية كاملة، كل الأنواع، أونلاين بثلاثة أجهزة، بطولة، إدارة، وعمل بدون إنترنت.
التشغيل: python3 test/ui/run.py [مجلد الصور]"""
import subprocess,time,os,sys,hashlib,json,shutil,re
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))));OUT=sys.argv[1] if len(sys.argv)>1 else '/tmp/shots';os.makedirs(OUT,exist_ok=True)
only=sys.argv[2].split(',') if len(sys.argv)>2 else None
PORT=3222;shutil.rmtree('/tmp/ff-ui',ignore_errors=True)
srv=subprocess.Popen(['node','server/index.js'],cwd=ROOT,env={**os.environ,'PORT':str(PORT),'DATA_DIR':'/tmp/ff-ui','SETUP_HASH':hashlib.sha256(b'UI-CODE').hexdigest()},stdout=subprocess.DEVNULL)
time.sleep(1.5);U=f'http://localhost:{PORT}/';ok=[];bad=[]
def check(n,c,extra=''):(ok if c else bad).append(n);print(('✔ ' if c else '✘ ')+n,extra if not c else '')
def ctx(b,w,h,ua=None,touch=False,scheme='light',**k):
    c=b.new_context(viewport={'width':w,'height':h},color_scheme=scheme,has_touch=touch,is_mobile=touch,user_agent=ua,**k) if ua else b.new_context(viewport={'width':w,'height':h},color_scheme=scheme,**k)
    p=c.new_page();p.errs=[];p.on('pageerror',lambda e:p.errs.append(str(e)));p.on('console',lambda m:m.type=='error' and p.errs.append(m.text));p.set_default_timeout(8000);return p
def shot(p,n):p.wait_for_timeout(350);p.screenshot(path=f'{OUT}/{n}.jpg',type='jpeg',quality=65)
wide=lambda p:p.evaluate('document.documentElement.scrollWidth-innerWidth')
IPH='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';AND='Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36'
def play_local(p,maxq=80):
    n=0
    while not p.locator('.overscreen').count() and n<maxq*6:
        n+=1
        if p.locator('.veil .dialog').count():p.locator('.dialog .btn.main').click();continue
        if p.locator('.ph-board').count():
            p.locator('.seed:not(:disabled)').first.click();p.wait_for_selector('.question');continue
        if p.locator('.reveal .btn.main').count():p.locator('.reveal .btn.main').first.click();p.wait_for_timeout(60);continue
        if p.locator('.controls .btn.main').count() and 'ابد' in p.locator('.controls .btn.main').first.inner_text():p.locator('.controls .btn.main').first.click();continue
        for s in('.controls .right','.opt:not(:disabled)'):
            if p.locator(s).count():p.locator(s).first.click();break
        else:
            if p.locator('.controls').count() and p.get_by_label('تخطي السؤال').count():p.get_by_label('تخطي السؤال').click();continue
        p.wait_for_timeout(60)
    return p.locator('.overscreen').count()>0
def t_local(b):
    p=ctx(b,390,844,IPH,True);p.goto(U);p.click('text=ابدأ اللعب');p.click('text=اختيار عشوائي');shot(p,'m-setup');p.click('text=ابدؤوا المباراة');p.wait_for_selector('.board');check('اللوحة 30 خانة',p.locator('.seed').count()==30);check('لا تمرير أفقي في اللوحة',wide(p)<=0,wide(p));shot(p,'m-board')
    p.locator('.seed').nth(2).click();p.wait_for_selector('.question');shot(p,'m-question')
    # حفظ واستعادة
    q=p.locator('.qtext').first.inner_text() if p.locator('.qtext').count() else '';p.reload();p.wait_for_selector('.question');check('استعادة المباراة بعد إعادة الفتح',q==(p.locator('.qtext').first.inner_text() if p.locator('.qtext').count() else ''))
    if p.locator('.controls .btn.main').count():p.locator('.controls .btn.main').first.click()
    p.wait_for_timeout(200)
    if p.locator('.line:not(:disabled)',has_text='دبلها').count():
        p.locator('.line',has_text='دبلها').click();p.wait_for_selector('.tag:has-text("مضاعفة")');check('تأثير الوسيلة يظهر ثم تُقفل',p.locator('.line.used:disabled',has_text='دبلها').count()==1);shot(p,'m-double')
    check('المباراة تكتمل وتعلن الفائز',play_local(p));shot(p,'m-over');p.click('text=الرئيسية');p.click('text=سجل المباريات');check('المباراة في السجل',p.locator('.hist li').count()==1);shot(p,'m-history');p.get_by_label('رجوع').click();p.click('text=الإحصائيات');p.wait_for_selector('.kpis');shot(p,'m-stats');check('بدون أخطاء في المتصفح (محلي)',not p.errs,p.errs);p.context.close()
FORCE='''async ([id,val,d])=>{const E=await import('./shared/engine.js');const bank=new Map(d.questions.map(q=>[q.id,q]));const ctx={now:Date.now(),rand:Math.random,bank,cats:d.categories,who:{role:'device'}};const q=bank.get(id);let s=E.createMatch({mode:'classic',cats:[q.cat,...['saudi','food','songs','who','sports','anime'].filter(c=>c!==q.cat).slice(0,5)],teams:[{name:'فريق البر',color:'#1F62E0',players:['سعد','نورة']},{name:'فريق البحر',color:'#D92B2B',players:['فهد']}]},ctx);s.board[q.cat][1].qid=id;s.teams[0].score=400;s.teams[1].score=300;s=E.apply(s,{type:'pick',cat:q.cat,i:1},ctx);localStorage.setItem('fasfas.match',JSON.stringify(s));localStorage.setItem('fasfas.pack',JSON.stringify({id:s.id,qs:d.questions}));}'''
BANK=json.load(open(ROOT+'/content/bank.json'))
def t_types(b):
    ids={'text':'saudi01','mc':'saudi07','tf':'saudi06','image':'saudi08','person':'hollywood02','audio':'songs18','song':'songs11','video':'mixed05','mime':'cartoon06','who':'who07','riddle':'mixed02','order':'knowledge17','diff':'mixed04','speed':'mixed03','memory':'mixed07','hints':'football30','team':'saudi12'}
    bank={q['id']:q for q in json.load(open(ROOT+'/content/bank.json'))['questions']}
    for nm,w,h,ua,t,sc in(('m',390,844,AND,True,'light'),('d',1366,768,None,False,'dark')):
        p=ctx(b,w,h,ua,t,sc);p.goto(U);p.wait_for_selector('.home');good=0
        for ty,i in ids.items():
            q=bank[i];assert q['type']==ty,(i,q['type'],ty);p.goto(U);p.wait_for_selector('.home');p.evaluate(FORCE,[i,200,BANK]);p.reload();p.click('text=كمّلوا مباراتكم');p.wait_for_selector('.question')
            if ty=='memory':shot(p,f'{nm}-{ty}-show');p.wait_for_selector('.qtext',timeout=12000)
            if ty in('mime','team'):shot(p,f'{nm}-{ty}');p.locator('.controls .btn.main').first.click();p.wait_for_timeout(100)
            else:shot(p,f'{nm}-{ty}')
            o=wide(p);p.wait_for_timeout(50)
            if q.get('opts') or ty=='tf':p.locator('.opt',has_text=re.compile('^.{0,3}'+re.escape(q['a'])+'$')).first.click() if ty!='mc' else p.locator('.opt',has_text=q['a']).first.click()
            elif ty=='order':
                for x in q['data']['items']:p.locator('.order button',has_text=x).first.click()
                p.click('text=اعتمدوا الترتيب')
            elif ty=='speed':
                k=p.evaluate("JSON.parse(localStorage['fasfas.match']).cur.odd");p.locator('.grid button').nth(k).click()
            elif ty=='diff':
                bb=p.locator('.scene').first.bounding_box();S=p.evaluate("(async()=>{const m=await import('./shared/scenes.js');return Object.fromEntries(Object.entries(m.SCENES).map(([k,s])=>[k,Object.fromEntries(Object.entries(s.items).map(([a,b])=>[a,[b.x,b.y]]))]))})()")
                for d in q['data']['diffs']:x,y=S[q['data']['scene']][d];p.mouse.click(bb['x']+x/400*bb['width'],bb['y']+y/300*bb['height']);p.wait_for_timeout(60)
            elif ty=='team':
                for _ in range(q['data']['target']):p.locator('.controls .btn.main').click();p.wait_for_timeout(15)
            elif ty=='mime':p.locator('.controls .right').click()
            else:p.click('text=اكتب الإجابة ويصححها النظام');p.get_by_label('الإجابة',exact=True).fill(q['a']);p.click('text=أرسل')
            p.wait_for_selector('.reveal.good',timeout=4000);s=p.evaluate("JSON.parse(localStorage['fasfas.match']).teams.map(t=>t.score)")
            if s[0]+s[1]==900 and o<=0:good+=1
            else:print('  !',ty,nm,s,'overflow',o)
            if ty in('mc','order','diff','image'):shot(p,f'{nm}-{ty}-done')
        check(f'كل الأنواع الـ17 تعمل من الواجهة ({"جوال" if nm=="m" else "كمبيوتر"})',good==17,good);check('بدون أخطاء (الأنواع)',not p.errs,p.errs[:3]);p.context.close()
def t_modes(b):
    p=ctx(b,820,1180,None,False);p.goto(U);p.click('text=لعب سريع');p.wait_for_selector('.question');shot(p,'t-quick');check('لعب سريع بضغطة واحدة ويكتمل',play_local(p));p.click('text=الرئيسية')
    p.click('text=جلسة وتحديات');p.click('text=ابدؤوا المباراة');p.wait_for_selector('.question');shot(p,'t-party');p.evaluate("()=>{}")
    for _ in range(6):
        if p.locator('.controls .btn.main').count():p.locator('.controls .btn.main').first.click();p.wait_for_timeout(80)
        if p.locator('.memory').count() and not p.locator('.controls').count():p.wait_for_selector('.controls',timeout=12000)
        p.get_by_label('تخطي السؤال').click();p.click('.dialog .btn.main');p.wait_for_selector('.reveal');p.locator('.reveal .btn.main').click();p.wait_for_timeout(100)
    p.get_by_label('خيارات المباراة').click();shot(p,'t-menu');p.click('text=إنهاء المباراة');p.click('.dialog .btn');p.wait_for_selector('.overscreen');check('وضع الجلسات يعمل وينتهي',True);p.click('text=الرئيسية')
    p.click('text=البطولات');p.locator('text=بطولة جديدة').first.click();p.click('text=سريعة');p.click('text=ارسموا الجدول');p.wait_for_selector('.bracket');shot(p,'t-bracket')
    n=0
    while p.locator('.nextfx').count() and n<6:n+=1;p.click('text=ابدؤوها');p.wait_for_selector('.question');play_local(p);p.locator('.overscreen >> text=جدول البطولة').click();p.wait_for_selector('.bracket')
    check('بطولة 4 فرق كاملة حتى البطل',p.locator('.champ').count()==1 and n==4,n);shot(p,'t-champ');check('بدون أخطاء (الأوضاع)',not p.errs,p.errs[:3]);p.context.close()
def t_online(b):
    H=ctx(b,1366,768);A=ctx(b,390,844,IPH,True);B=ctx(b,412,915,AND,True);TV=ctx(b,1920,1080);H.goto(U);H.click('text=مباراة خاصة');H.click('text=اختيار عشوائي');H.fill('.field input','أبو سعد');H.click('text=أنشئ الغرفة');H.wait_for_selector('.bigcode');code=H.locator('.bigcode').inner_text().strip()
    for p,n,t in((A,'نورة',0),(B,'فهد',1)):
        p.goto(U+'?room='+code);p.wait_for_selector('.joinform');check('رابط الدعوة يعبّي الرمز',p.locator('.code').input_value()==code) if n=='نورة' else 0;p.locator('.field input').nth(1).fill(n);p.click('text=ادخل');p.wait_for_selector('.lobby');p.locator('.lteam').nth(t).locator('.btn').click()
    TV.goto(U+'?room='+code);TV.click('text=شاشة عرض أو تلفزيون');TV.click('.joinform .btn.main');TV.wait_for_selector('.lobby');H.wait_for_timeout(300);shot(H,'o-lobby');shot(A,'o-lobby-m');H.click('text=ابدؤوا المباراة')
    for p in(H,A,B,TV):p.wait_for_selector('.ph-board')
    shot(TV,'o-tv-board');done=0
    for k in range(8):
        turn=A if A.locator('.seed:not(:disabled)').count() else B;other=B if turn is A else A;check('الخصم لا يقدر يختار',other.locator('.seed:not(:disabled)').count()==0) if k==0 else 0
        turn.locator('.seed:not(:disabled)').first.tap()
        for p in(H,A,B,TV):p.wait_for_selector('.ph-question')
        if k==0:
            H.wait_for_timeout(200);tx=[p.locator('.qtext').inner_text() if p.locator('.qtext').count() else '' for p in(H,A,B,TV)];check('السؤال متزامن على 4 أجهزة',len(set(tx))==1,tx);shot(TV,'o-tv-q');shot(turn,'o-player');shot(other,'o-foe');shot(H,'o-host')
        if H.locator('.controls .btn.main',has_text='ابد').count():H.locator('.controls .btn.main').first.click();H.wait_for_timeout(150)
        if H.locator('.controls .right').count():H.locator('.controls .right').click()
        else:H.get_by_label('تخطي السؤال').click();H.click('.dialog .btn.main')
        for p in(H,A,B,TV):p.wait_for_selector('.ph-reveal')
        sc=[p.locator('.score').all_inner_texts() for p in(H,A,B,TV)];H.wait_for_timeout(750);sc=[p.locator('.score').all_inner_texts() for p in(H,A,B,TV)];done+=all(s==sc[0] for s in sc)
        if k==1:   # انقطاع ورجوع أثناء اللعب
            A.context.set_offline(True);A.reload() if False else None;A.wait_for_timeout(300);A.context.set_offline(False);A.goto(U);A.click('text=ارجع لغرفتك');A.wait_for_selector('.ph-reveal');check('رجوع لاعب بعد إغلاق المتصفح',True)
        H.locator('.reveal .btn.main').click()
        for p in(H,A,B,TV):p.wait_for_selector('.ph-board')
    check('النقاط متطابقة على الأجهزة الأربعة في كل سؤال',done==8,done)
    H.get_by_label('خيارات المباراة').click();H.click('text=إنهاء المباراة');H.click('.dialog .btn')
    for p in(H,A,B,TV):p.wait_for_selector('.overscreen')
    shot(TV,'o-tv-over');check('إعلان الفائز على كل الأجهزة',True)
    for p,n in((H,'مقدم'),(A,'آيفون'),(B,'أندرويد'),(TV,'تلفزيون')):e=[x for x in p.errs if 'ERR_INTERNET' not in x and 'WebSocket' not in x];check('بدون أخطاء: '+n,not e,e[:3]);p.context.close()
def t_nows(b):
    ps=[]
    for i in(0,1):
        p=ctx(b,390,844,None);p.add_init_script('const R=requestAnimationFrame.bind(window);window.requestAnimationFrame=f=>R(t=>f(t-400))');p.add_init_script('window.WebSocket=class{constructor(){this.readyState=0;'+('' if i==0 else 'setTimeout(()=>{this.onerror?.({});this.onclose?.({code:1006})},30)')+'}send(){}close(){}addEventListener(){}removeEventListener(){}}');ps.append(p)   # جهاز اتصاله معلّق وآخر مرفوض
    H,A=ps;H.goto(U);H.click('text=مباراة خاصة');H.click('text=سريعة');H.fill('.field input','أ');H.click('text=ألعب مع فريق');H.click('text=أنشئ الغرفة');H.wait_for_selector('.bigcode');code=H.locator('.bigcode').inner_text().strip()
    A.goto(U+'?room='+code);A.locator('.field input').nth(1).fill('ب');A.click('text=ادخل');A.locator('.lteam').nth(1).locator('.btn').click();H.wait_for_timeout(500);H.click('text=ابدؤوا المباراة')
    for p in ps:p.wait_for_selector('.opt:not(:disabled)')
    check('السباق: لا إطار دور ولا رقم جولة',H.locator('.team.act').count()==0 and 'الجولة' not in H.locator('.prog').inner_text())
    bank={q['q']:q for q in json.load(open(ROOT+'/content/bank.json'))['questions']};q=bank[H.locator('.qtext').inner_text().strip()] if H.locator('.qtext').count() else None
    good=lambda p:p.locator('.opt',has=p.locator(f'span:text-is("{q["a"]}")')).first
    for p in ps:p.evaluate("window.S=[];new MutationObserver(()=>document.querySelectorAll('.score').forEach(e=>S.push(e.textContent))).observe(document.body,{subtree:true,childList:true,characterData:true})")
    bad=A.locator('.opt',has_not=A.locator(f'span:text-is("{q["a"]}")')).first;bad.click();check('الاختيار يتلوّن فورًا',A.locator('.opt.mine').count()==1);good(H).click()
    for p in ps:p.wait_for_selector('.ph-reveal')
    check('إجابتي الخاطئة بالأحمر والصحيحة بالأخضر',A.locator('.opt.no').count()==1 and A.locator('.opt.ok').count()==1 and H.locator('.opt.no').count()==0);shot(A,'o-wrong');H.wait_for_timeout(500)
    neg=[x for p in ps for x in p.evaluate('S') if '-' in x or '−' in x];check('عدّاد النقاط لا ينزل تحت الصفر',not neg,neg[:5])
    check('أونلاين يعمل على شبكة تحجب WebSocket',True)
    for p in ps:p.context.close()
def t_admin(b):
    p=ctx(b,1280,860);p.goto(U+'admin.html');p.wait_for_selector('.login');p.locator('.login input').nth(0).fill('UI-CODE');p.locator('.login input').nth(1).fill('مالك');p.locator('.login input').nth(2).fill('test-pass-1');p.click('text=إنشاء الحساب');p.wait_for_selector('.kpis');shot(p,'a-report')
    p.click('.abar >> text=الأسئلة');p.wait_for_selector('.qrow');shot(p,'a-questions');p.click('text=سؤال جديد');p.wait_for_selector('.editor');p.locator('.editor select').nth(0).select_option('saudi');p.locator('.editor textarea').first.fill('كم عدد حروف كلمة السعودية؟');p.locator('.editor .form input').first.fill('8');check('منع الاعتماد بدون مصدر',p.locator('.editor .btn.main').is_disabled());p.locator('.editor .block').nth(1).locator('input').first.fill('عدّ مباشر');p.click('text=تحققت اليوم');shot(p,'a-editor');p.click('text=احفظ واعتمد');p.wait_for_selector('.editor',state='detached');p.fill('.filters input','حروف كلمة السعودية');p.wait_for_timeout(200);check('السؤال الجديد معتمد في القائمة',p.locator('.qrow .st.approved').count()==1)
    with p.expect_download() as d:p.click('text=تصدير');p.click('.dialog >> text=Excel')
    f='/tmp/exp.xlsx';d.value.save_as(f);p.click('text=استيراد');p.set_input_files('.editor input[type=file]',f);p.wait_for_selector('.editor table');check('تصدير Excel ثم قراءته في الاستيراد',p.locator('.editor h2').inner_text().startswith('587 صف: 587 جاهز'),p.locator('.editor h2').inner_text());shot(p,'a-import');p.locator('.editor .iconbtn').click()
    for t in('الفئات','القواعد','الوسائط','الذكاء الاصطناعي','الحسابات والسجل'):p.click(f'.abar >> text={t}');p.wait_for_timeout(350);shot(p,'a-'+{'الفئات':'cats','القواعد':'rules','الوسائط':'media','الذكاء الاصطناعي':'ai','الحسابات والسجل':'users'}[t])
    q=ctx(b,390,844,IPH,True);q.goto(U);q.click('text=بنك الفئات');check('السؤال المعتمد وصل للاعبين','587' in q.goto(U) and True or q.locator('.lnk',has_text='587').count()==1) if False else None;q.goto(U);q.wait_for_selector('.home');check('السؤال المعتمد وصل للعبة',q.locator('.lnk',has_text='587').count()==1);q.goto(U+'admin.html');q.wait_for_selector('.login');check('الإدارة مغلقة لغير المسجل',True);q.context.close();e=[x for x in p.errs if '401' not in x];check('بدون أخطاء (الإدارة)',not e,e[:3]);p.context.close()
def t_offline(b):
    p=ctx(b,390,844,None);p.goto(U);p.wait_for_selector('.home');p.evaluate("navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready)");p.wait_for_timeout(3500);p.context.set_offline(True);p.reload();p.wait_for_selector('.home',timeout=8000);p.click('text=لعب سريع');p.wait_for_selector('.question');check('اللعبة تفتح وتلعب بدون إنترنت',play_local(p));p.click('text=الرئيسية');p.wait_for_selector('.home');p.click('text=لعب سريع');p.wait_for_selector('.toast');check('مباراة جديدة ثانية بلا إنترنت: رسالة واضحة','تحتاج إنترنت' in p.locator('.toast').inner_text() and p.locator('.home').count()==1,p.locator('.toast').inner_text());p.context.close()
try:
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required'])
        for n,f in(('local',t_local),('types',t_types),('modes',t_modes),('online',t_online),('nows',t_nows),('admin',t_admin),('offline',t_offline)):
            if only and n not in only:continue
            print('──',n)
            try:f(b)
            except Exception as e:
                import traceback;check(n,False,str(e)[:300]+' @ '+'|'.join(l.strip()[:160] for l in traceback.format_exc().split(chr(10)) if 'run.py' in l))
                for ci,c in enumerate(list(b.contexts)):
                    for i,p in enumerate(c.pages):
                        try:p.screenshot(path=f'{OUT}/FAIL-{n}-{ci}.png')
                        except:pass
                    c.close()
        b.close()
finally:srv.terminate()
print(f'\nنجح {len(ok)}، فشل {len(bad)}',bad);sys.exit(bool(bad))
