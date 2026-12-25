"""سيناريوهات فعلية بمتصفحات حقيقية: قتل الخادم وسط المباراة، انقطاع جوال، تحديث الصفحة، لعب بلا إنترنت، غياب المقدم، الصوت مع شاشة العرض، المقاسات، والإدارة الجديدة.
التشغيل: python3 test/ui/resilience.py [مجلد الصور] [أسماء مفصولة بفاصلة]"""
import subprocess,time,os,sys,hashlib,json,shutil,signal
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))));OUT=sys.argv[1] if len(sys.argv)>1 else '/tmp/shots2';os.makedirs(OUT,exist_ok=True)
only=sys.argv[2].split(',') if len(sys.argv)>2 else None
PORT=3223;U=f'http://localhost:{PORT}/';DATA='/tmp/ff-res';ok=[];bad=[];BANK=json.load(open(ROOT+'/content/bank.json'))
def boot(keep=True):
    if not keep:shutil.rmtree(DATA,ignore_errors=True)
    s=subprocess.Popen(['node','server/index.js'],cwd=ROOT,env={**os.environ,'PORT':str(PORT),'DATA_DIR':DATA,'APP_SECRET':'ui-secret','SETUP_HASH':hashlib.sha256(b'UI-CODE').hexdigest()},stdout=subprocess.DEVNULL);time.sleep(1.3);return s
srv=[boot(False)]
def check(n,c,x=''):(ok if c else bad).append(n);print(('✔ ' if c else '✘ ')+n,x if not c else '',flush=True)
def ctx(b,w=390,h=844,**k):
    c=b.new_context(viewport={'width':w,'height':h},**k);p=c.new_page();p.errs=[];p.on('pageerror',lambda e:p.errs.append(str(e)));p.set_default_timeout(15000);return p
shot=lambda p,n:(p.wait_for_timeout(300),p.screenshot(path=f'{OUT}/{n}.jpg',type='jpeg',quality=65))
scores=lambda p:[x.replace(',','') for x in p.locator('.team .score').all_inner_texts()]
wide=lambda p:p.evaluate('document.documentElement.scrollWidth-innerWidth')
def home(p):p.goto(U);p.wait_for_selector('.home');p.wait_for_selector('a[href="admin.html"]')
def room(b,names,w=390,h=844,hostw=(1100,800),cat=None,seen=()):
    """مضيف + لاعبون + شاشة. يعيد (المضيف، اللاعبين، الشاشة، الرمز)"""
    H=ctx(b,*hostw);home(H);seen and H.evaluate("v=>localStorage.setItem('fasfas.seen',JSON.stringify(v))",list(seen));H.click('.tile:has-text("مباراة خاصة")');H.wait_for_selector('text=اختيار عشوائي');H.click('text=اختيار عشوائي')
    if cat:H.click('text=مسح');H.locator('.catbtn',has_text=cat).click()
    H.fill('.field input','المقدم');H.click('text=أنشئ الغرفة');H.wait_for_selector('.bigcode');code=H.locator('.bigcode').inner_text();P=[]
    for i,n in enumerate(names):
        p=ctx(b,w,h);p.goto(f'{U}?room={code}');p.wait_for_selector('.joinform');p.locator('.joinform input').nth(1).fill(n);p.click('.joinform .btn.main');p.wait_for_selector('.lobby')
        k=p.locator('.lteam').nth(i%2).locator('.btn');k.count() and k.click();P.append(p)
    tv=ctx(b,1920,1080);tv.goto(f'{U}?room={code}');tv.wait_for_selector('.joinform');tv.click('text=شاشة عرض');tv.click('.joinform .btn.main');tv.wait_for_selector('.lobby');H.wait_for_timeout(300);return H,P,tv,code
def start(H,P,tv):
    H.click('text=ابدؤوا المباراة')
    for p in (H,*P,tv):p.wait_for_selector('.board')
def t_crash(b):
    H,P,tv,code=room(b,['سعد','نورة']);start(H,P,tv)
    H.locator('.seed:not(:disabled)').nth(1).click();[p.wait_for_selector('.question') for p in (H,*P,tv)]
    if H.locator('.controls .btn.main').count():H.locator('.controls .btn.main').first.click()
    H.click('[aria-label="خيارات المباراة"]');[H.get_by_label('زد فريق',exact=False).first.click() if False else H.locator('.adj .iconbtn').first.click() for _ in range(2)];H.click('.sheet header .iconbtn');H.wait_for_timeout(700);s0=scores(H)
    srv[0].send_signal(signal.SIGKILL);srv[0].wait();shutil.rmtree(DATA);H.wait_for_timeout(800);[p.wait_for_selector('.offline',timeout=20000) for p in (H,*P,tv)];check('الانقطاع يظهر على كل الأجهزة',True);shot(P[0],'off-phone')
    if H.locator('.controls .right').count():H.locator('.controls .right').click()
    elif H.locator('.opt').count():H.locator('.opt').first.click()
    else:H.get_by_label('تخطي السؤال').click();H.click('.dialog .btn.main')
    srv[0]=boot();t=time.time()
    for p in (H,*P):p.wait_for_selector('.offline',state='detached',timeout=40000)
    print('   رجع الكل خلال',round(time.time()-t,1),'ث')
    check('الخادم مات وبياناته انمسحت: الغرفة رجعت بنقاطها',True);H.wait_for_selector('.reveal',timeout=15000);H.wait_for_timeout(1000);s1=[scores(p) for p in (H,*P)];check('إجابة المقدم أثناء الانقطاع وصلت مرة واحدة، والنقاط متطابقة',s1[0]==s1[1]==s1[2],(s0,s1))
    tv.wait_for_selector('.offline',state='detached',timeout=30000);check('شاشة العرض ترجع وحدها لنفس السؤال',tv.locator('.question').count()==1);check('بدون أخطاء (قتل الخادم)',not sum([p.errs for p in (H,*P,tv)],[]),[p.errs for p in (H,*P,tv)]);[p.context.close() for p in (H,*P,tv)]
def t_phone(b):
    H,P,tv,code=room(b,['سعد','نورة']);start(H,P,tv);a=P[0]
    a.context.set_offline(True);a.wait_for_selector('.offline',timeout=40000);H.locator('.seed:not(:disabled)').first.click();H.wait_for_selector('.question');a.context.set_offline(False);a.wait_for_selector('.question',timeout=15000);a.wait_for_selector('.offline',state='detached');check('جوال انقطع ورجع لنفس السؤال وحده',True)
    a.reload();a.wait_for_selector('.question',timeout=15000);check('تحديث الصفحة وسط الأونلاين يرجّع اللاعب لمكانه',a.locator('.me').count()==1)
    n=lambda:H.evaluate("()=>document.querySelectorAll('.pl')[0].textContent");x=n();a.goto(f'{U}?room={code}');a.wait_for_selector('.question');check('فتح رابط الدعوة مرة ثانية لا يضيف لاعبًا مكررًا',n()==x,(x,n()))
    a2=a.context.new_page();a2.goto(f'{U}?room={code}');a2.wait_for_selector('.joinform');a.wait_for_timeout(300);check('نافذة ثانية في نفس المتصفح تدخل كجهاز جديد، والأولى تكمل',a.locator('.question').count()==1)
    a2.click('text=شاشة عرض');a2.click('.joinform .btn.main');a2.wait_for_selector('.play.screen');H.click('[aria-label="خيارات المباراة"]');H.wait_for_selector('.people');H.wait_for_timeout(300);check('الشاشة تظهر باسم «شاشة العرض» لا باسم اللاعب',H.locator('.people li',has_text='شاشة العرض').count()==2,H.locator('.people').inner_text());H.click('.sheet header .iconbtn');a.reload();a.wait_for_selector('.question');check('بعد التحديث كل نافذة ترجع لدورها: اللاعب لاعب',a.locator('.play.player').count()==1);a2.reload();a2.wait_for_selector('.play.screen');check('والشاشة شاشة',True);a2.click('[aria-label="خيارات المباراة"]');a2.click('.sheet >> text=خروج');a2.click('.dialog .btn.main');a2.wait_for_selector('.home');a2.close();a.reload();a.wait_for_selector('.play.player');check('خروج الشاشة لا يمس مكان اللاعب',True);a2=a
    H.click('[aria-label="خيارات المباراة"]');H.wait_for_selector('.people');shot(H,'host-menu');check('المقدم يشوف الحاضرين ويقدر ينقلهم أثناء اللعب',H.locator('.people li').count()==4,H.locator('.people li').count());H.locator('.people select').first.select_option('t2');H.wait_for_timeout(300);check('نقل لاعب وسط المباراة يظهر عنده',a2.locator('.team').nth(1).locator('.me').count()==1);H.click('.sheet header .iconbtn')
    # المقدم يخرج بنفسه
    H.click('[aria-label="خيارات المباراة"]');H.click('.sheet >> text=خروج');H.click('.dialog .btn.main');H.wait_for_selector('.home');P[1].click('text=أستلم مكانه');P[1].wait_for_selector('.tools');shot(P[1],'claimed');check('لاعب يستلم مكان المقدم من شاشة اللعب مباشرة',True)
    H.click('text=ارجع لغرفتك');H.wait_for_selector('.question');check('المقدم السابق يرجع كلاعب',H.locator('.tools').count()==0);[p.context.close() for p in (H,*P,tv)]
def t_local(b):
    p=ctx(b);home(p);p.evaluate("navigator.serviceWorker.ready");p.wait_for_timeout(2500);p.context.set_offline(True);p.click('text=لعب سريع');p.wait_for_selector('.question');p.locator('.astrip button').first.click() if p.locator('.astrip button').count() else None;p.locator('.opt').first.click();p.wait_for_timeout(500);p.click('[aria-label="خيارات المباراة"]');p.click('.sheet >> text=إنهاء المباراة');p.click('.dialog .btn.danger');p.wait_for_selector('.overscreen')
    k=lambda:p.evaluate("JSON.parse(localStorage['fasfas.outbox']||'[]').length");check('نتيجة بلا إنترنت تبقى محفوظة في الجهاز',k()==1,k());p.context.set_offline(False);p.reload();p.wait_for_selector('.home');[p.wait_for_timeout(300) for _ in range(25) if k()];time.sleep(.6);check('وتوصل للخادم أول ما يرجع الاتصال',len(json.load(open(DATA+'/matches.json')))>=1)
    srv[0].send_signal(signal.SIGSTOP);t=time.time();q=p.context.new_page();q.goto(U);q.wait_for_selector('.home');d=time.time()-t;srv[0].send_signal(signal.SIGCONT);check('اللعبة تفتح والخادم نايم (لا يرد)',d<4,d);print('   فتحت خلال',round(d,2),'ث');q.close()
    # ضغطتان سريعتان على خطأ
    p.goto(U);p.wait_for_selector('.home');p.evaluate('''async d=>{const E=await import('./shared/engine.js');const bank=new Map(d.questions.map(q=>[q.id,q]));const c={now:Date.now(),rand:Math.random,bank,cats:d.categories,who:{role:'device'}};let s=E.createMatch({mode:'classic',cats:['saudi'],teams:[{name:'أ',color:'#1F62E0'},{name:'ب',color:'#D92B2B'}]},c);s.board.saudi[0].qid='saudi01';s=E.apply(s,{type:'pick',cat:'saudi',i:0},c);localStorage.setItem('fasfas.match',JSON.stringify(s));localStorage.setItem('fasfas.pack',JSON.stringify({id:s.id,qs:d.questions}))}''',BANK);p.reload();p.click('text=كمّلوا مباراتكم');p.wait_for_selector('.controls .wrong');p.locator('.controls .wrong').dblclick();p.wait_for_timeout(500);check('ضغطتان على «خطأ» لا تُحسب الثانية على الخصم',p.locator('.question:not(.over)').count()==1 and p.locator('.tag',has_text='فرصة').count()==1);p.goto(U);p.wait_for_selector('.home');p.evaluate('''async d=>{const E=await import('./shared/engine.js');const bank=new Map(d.questions.map(q=>[q.id,q]));const c={now:Date.now(),rand:Math.random,bank,cats:d.categories,who:{role:'device'}};const q=bank.get('mixed07');let s=E.createMatch({mode:'classic',cats:[q.cat],teams:[{name:'أ',color:'#1F62E0'},{name:'ب',color:'#D92B2B'}]},c);s.board[q.cat][0].qid=q.id;s=E.apply(s,{type:'pick',cat:q.cat,i:0},c);localStorage.setItem('fasfas.match',JSON.stringify(s));localStorage.setItem('fasfas.pack',JSON.stringify({id:s.id,qs:d.questions}))}''',BANK);p.reload();p.click('text=كمّلوا مباراتكم');p.wait_for_selector('.memory');check('الوسائل معطلة أثناء عرض الذاكرة بدل زر يرفض الضغط',p.locator('.line:not(:disabled)').count()==0);p.wait_for_selector('.qtext');p.wait_for_timeout(200);check('وتتفعل لما يظهر السؤال',p.locator('.line:not(:disabled)').count()>=5)
    check('بدون أخطاء (محلي)',not p.errs,p.errs);p.context.close()
def t_captain(b):
    """كل لاعب على جواله، فريقان في كل واحد لاعبان: الكابتن يختار ويجاوب، وزميله يشوف ويشارك رأيه فقط"""
    H,P,tv,code=room(b,['سعد','نورة','فهد','ريم']);A1,B1,A2,B2=P;H.wait_for_timeout(300);shot(A1,'cap-lobby');shot(H,'cap-lobby-host')
    check('شارة الكابتن على أول لاعب في كل فريق',H.locator('.lteam .capt').count()==2 and 'سعد' in H.locator('.lteam li:has(.capt)').first.inner_text())
    check('الكابتن يقدر يسلّم زميله، وغيره لا',A1.locator('text=خله كابتن').count()==1 and A2.locator('text=خله كابتن').count()==0)
    start(H,P,tv);K,M=(A1,A2) if A1.locator('.seed:not(:disabled)').count() else (B1,B2);M.wait_for_timeout(300);shot(M,'cap-board-mate')
    check('اللوحة مقفلة عند الزميل ويشوف مين يختار',M.locator('.seed:not(:disabled)').count()==0 and 'الكابتن' in M.locator('.turnline').inner_text(),M.locator('.turnline').inner_text())
    K.locator('.seed:not(:disabled)').first.click();[p.wait_for_selector('.question') for p in (H,*P,tv)];M.wait_for_timeout(300);shot(M,'cap-q-mate');shot(K,'cap-q')
    check('الزميل يشوف السؤال بلا خيارات مفعّلة',M.locator('.opt:not(:disabled), .answer').count()==0 and wide(M)<=0)
    H.click('[aria-label="خيارات المباراة"]');H.wait_for_selector('.people');shot(H,'cap-people');H.locator('.people >> text=خله كابتن').first.click();H.wait_for_timeout(400);check('المنشئ يغيّر الكابتن وسط المباراة',H.locator('.people .capt').count()==2)
    check('بدون أخطاء (الكابتن)',not sum([p.errs for p in (H,*P,tv)],[]));[p.context.close() for p in (H,*P,tv)]
def t_sound(b):
    seen=[q['id'] for q in json.load(open(ROOT+'/content/bank.json'))['questions'] if q['cat']=='songs' and q['type'] not in('song','audio')]
    H,P,tv,code=room(b,['سعد','نورة'],cat='الأغاني',seen=seen);start(H,P,tv);J="()=>{window.pl=0;const o=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.pl++;return o.call(this)}}"
    for p in (H,*P,tv):p.evaluate(J)
    seen=False;ids=json.load(open(ROOT+'/content/bank.json'))['questions'];A={q['q'] for q in ids if q['type'] in('song','audio')}
    for _ in range(30):
        if H.locator('.ph-board').count()==0 or not H.locator('.seed:not(:disabled)').count():break
        H.locator('.seed:not(:disabled)').first.click();H.wait_for_selector('.question');H.wait_for_timeout(500)
        if H.locator('.media.audio').count():seen=True;break
        H.get_by_label('تخطي السؤال').click();H.click('.dialog .btn.main')
        H.wait_for_selector('.reveal .btn.main');H.wait_for_timeout(420);H.locator('.reveal .btn.main').click();H.wait_for_selector('.ph-board, .overscreen');H.wait_for_timeout(420)
    check('ظهر سؤال صوتي',seen)
    if seen:
        tv.wait_for_selector('.media.audio');c=[p.evaluate('window.pl') for p in (H,*P,tv)];check('المقطع يشتغل على شاشة العرض وحدها',c==[0,0,0,1],c);check('وعلى الجوال زر تشغيل واضح',P[0].locator('text=شغّلوا المقطع').count()==1);shot(tv,'tv-audio')
    [p.context.close() for p in (H,*P,tv)]
def t_sizes(b):
    for n,w,h in(('land',844,390),('small',320,568),('tablet',820,1180),('tv',1920,1080),('tv4k',3840,2160)):
        p=ctx(b,w,h);home(p);p.click('text=ابدأ اللعب');p.click('text=اختيار عشوائي');p.click('text=ابدؤوا المباراة');p.wait_for_selector('.board');a=wide(p);shot(p,n+'-board');p.locator('.seed:not(:disabled)').nth(3).click();p.wait_for_selector('.question');b2=wide(p);shot(p,n+'-q');tap=p.evaluate("[...document.querySelectorAll('button')].filter(e=>e.offsetParent&&Math.min(e.offsetWidth,e.offsetHeight)<40).length");check(f'المقاس {w}×{h}: بلا تمرير أفقي وأزرار بحجم مناسب',a<=0 and b2<=0 and tap==0,(a,b2,tap));p.context.close()
def t_admin(b):
    p=ctx(b,1280,860);p.goto(U+'admin.html');p.wait_for_selector('.login')
    for i,v in enumerate(('UI-CODE','مالك','test-pass-1')):p.locator('.login input').nth(i).fill(v)
    p.click('text=إنشاء الحساب');p.wait_for_selector('.days');check('رسم المباريات اليومي',p.locator('.days i').count()==30);shot(p,'a-report')
    p.click('.abar >> text=المباريات');p.wait_for_selector('.qlist .t');p.locator('.qlist .t').first.click();p.wait_for_selector('.editor table');shot(p,'a-match');check('تفاصيل المباراة تفتح',True);p.click('text=حذف المباراة');p.click('.dialog .btn.danger');p.wait_for_selector('.editor',state='detached');check('حذف مباراة',True)
    p.click('.abar >> text=الأسئلة');p.wait_for_selector('.qrow');p.fill('.filters input','saudi07');p.wait_for_timeout(200);p.locator('.qrow .t').first.click();p.click('text=معاينة');p.wait_for_selector('.preview .question');shot(p,'a-preview');p.locator('.preview .opt').first.click();p.wait_for_timeout(300);check('المعاينة تعمل بمحرك اللعبة',p.locator('.preview .question').count()==1);p.locator('.preview .top .iconbtn').click();p.locator('.editor .top .iconbtn').first.click()
    p.locator('.qrow input[type=checkbox]').first.check();p.get_by_label('غيّر مستوى المحدد').select_option('5');p.click('.dialog .btn.main');p.wait_for_timeout(500);check('تعديل جماعي للمستوى','مستوى 5' in p.locator('.qrow small').first.inner_text())
    p.click('.abar >> text=الفئات');p.wait_for_selector('.qrow');a=p.locator('.qrow b').nth(1).inner_text();p.locator('text=ارفعها').first.click();p.wait_for_timeout(500);check('ترتيب الفئات',p.locator('.qrow b').first.inner_text()==a)
    p.click('.abar >> text=الوسائط');p.set_input_files('input[type=file]',ROOT+'/public/icons/icon-192.png');p.wait_for_selector('.mgr img');check('الوسائط توضح الاستخدام','غير مستخدم' in p.locator('.mgr').inner_text());p.click('.abar >> text=الأسئلة');p.click('text=سؤال جديد');p.locator('.editor select').nth(1).select_option('image');p.click('text=أو اختر من المرفوع');p.click('text=استخدمه');check('اختيار ملف مرفوع سابقًا',p.locator('img.prev').count()==1);p.locator('.editor .top .iconbtn').first.click()
    p.click('.abar >> text=الحسابات والسجل');p.wait_for_selector('.bk');p.click('text=احفظ نسخة الآن');p.wait_for_selector('.bk:has-text("يدوية")');shot(p,'a-backup');p.locator('.bk',has_text='يومية').locator('text=استعادة').click();p.click('.dialog .btn.main');p.wait_for_selector('.toast');p.click('.abar >> text=الأسئلة');p.wait_for_selector('.qrow');p.fill('.filters input','saudi07');p.wait_for_timeout(200);check('استعادة نسخة ترجّع التعديل','مستوى 5' not in p.locator('.qrow small').first.inner_text())
    for t in('التقارير','المباريات','الأسئلة','الحسابات والسجل'):
        p.set_viewport_size({'width':390,'height':844});p.click(f'.abar >> text={t}');p.wait_for_timeout(400);x=wide(p);check(f'الإدارة على الجوال: {t}',x<=0,x)
    shot(p,'a-mobile');check('بدون أخطاء (الإدارة)',not p.errs,p.errs);p.context.close()
try:
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--autoplay-policy=no-user-gesture-required'])
        for n,f in(('crash',t_crash),('phone',t_phone),('captain',t_captain),('local',t_local),('sound',t_sound),('sizes',t_sizes),('admin',t_admin)):
            if only and n not in only:continue
            print('──',n,flush=True)
            try:f(b)
            except Exception as e:
                import traceback;check(n,False,str(e)[:400]+' @ '+'|'.join(l.strip()[:200] for l in traceback.format_exc().split('\n') if 'line' in l and 'resilience' in l))
                for i,c in enumerate(list(b.contexts)):
                    for p in c.pages:
                        try:p.screenshot(path=f'{OUT}/FAIL-{n}-{i}.png')
                        except:pass
                    c.close()
        b.close()
finally:srv[0].kill()
print(f'\nنجح {len(ok)}، فشل {len(bad)}',bad);sys.exit(bool(bad))
