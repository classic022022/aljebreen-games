import {
  html,
  render,
  useState,
  useEffect,
  useMemo,
  useRef,
  useApp,
  state,
  update,
  applyPrefs,
  Dialog,
  Icon,
  Btn,
  Seg,
  Switch,
  Logo,
  toast,
  ask,
  when,
  mmss,
  n2,
  copy,
} from './lib.js';
import { ICONS } from './icons.js';
import { TYPES, LIFELINES, cleanRules } from '../shared/config.js';
import { STATUS, problems, weakSource } from '../shared/validate.js';
import { SCENES } from '../shared/scenes.js';
import { normalize } from '../shared/text.js';
import { RulesEditor } from './setup.js';
import { Play, describe } from './play.js';
import { createMatch, apply, viewFor } from '../shared/engine.js';
const call = async (p, body, raw) => {
  const r = await fetch(
    'api/admin/' + p,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'x-fasfas': '1', ...(raw ? { 'Content-Type': 'application/octet-stream', ...raw } : { 'Content-Type': 'application/json' }) },
          body: raw ? body : JSON.stringify(body),
        },
  );
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) A.set?.({ me: null });
  if (!r.ok) throw Object.assign(new Error(j.error || 'تعذّر الاتصال'), { dbDown: j.dbDown });
  if (r.headers.get('x-saved') === 'pending')
    setTimeout(() => toast('التغيير مسجّل، لكن قاعدة البيانات بطيئة الآن. لا تعد المحاولة، ينكتب أول ما ترجع', true), 2800);
  return j;
};
const run = async f => {
    try {
      return await f();
    } catch (e) {
      toast(e.message, true);
    }
  },
  A = {};
const F = ({ l, w, children }) => html`<label class=${'field' + (w ? ' w' : '')}><span>${l}</span>${children}</label>`,
  today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date()),
  MODES = { classic: 'لوحة الفئات', party: 'جلسة', quick: 'سريعة' };
const download = async p =>
  run(async () => {
    const r = await fetch('api/admin/' + p);
    if (!r.ok) throw new Error('تعذّر التنزيل');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = /filename="?([^"]+)/.exec(r.headers.get('content-disposition') || '')?.[1] || 'file';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

function Login({ boot, done }) {
  const [m, setM] = useState(boot.setup ? 'setup' : 'login'),
    [f, setF] = useState({}),
    i = k => ({ value: f[k] || '', onInput: e => setF({ ...f, [k]: e.target.value }) });
  return html`<form class="login" onSubmit=${e => {
    e.preventDefault();
    run(async () => {
      const r = await call(m, f);
      done(r);
    });
  }}><div class="row center"><${Logo} s=${54}/><h1>إدارة فصفص</h1></div>
    <div class="block">${m === 'setup' ? html`<p class="lead">أول دخول: اكتب رمز الإعداد، ثم اختر اسمك وكلمة مرورك.</p>${!boot.canSetup && html`<p class="probs">رمز الإعداد غير مضبوط في الخادم (SETUP_HASH).</p>`}` : ''}${m !== 'login' && html`<${F} l=${m === 'setup' ? 'رمز الإعداد' : 'رمز الدعوة'}><input ...${i('code')} autocomplete="off" dir="ltr"/><//>`}<${F} l="الاسم"><input ...${i('name')} autocomplete="username"/><//><${F} l=${m === 'login' ? 'كلمة المرور' : 'كلمة مرور جديدة (8 أحرف أو أكثر)'}><input type="password" ...${i('pass')} autocomplete=${m === 'login' ? 'current-password' : 'new-password'}/><//><${Btn} kind="main big" type="submit">${m === 'login' ? 'دخول' : 'إنشاء الحساب'}<//>${!boot.setup && html`<button type="button" class="link" onClick=${() => setM(m === 'login' ? 'accept' : 'login')}>${m === 'login' ? 'معي رمز دعوة' : 'عندي حساب'}</button>`}</div><a class="link" href="./">رجوع للعبة</a></form>`;
}

/* ── التقارير ── */
function Bars({ rows, color }) {
  const m = Math.max(1, ...rows.map(r => r[1]));
  return rows.length
    ? rows.map(
        ([l, n, s]) => html`<div class="hbar"><span>${l}</span><i style=${`--w:${n / m}`}></i><b>${n}</b>${s ? html`<small>${s}</small>` : ''}</div>`,
      )
    : html`<p class="lead">ما فيه بيانات بعد.</p>`;
}
function Report({ me }) {
  const [r, set] = useState(null),
    [days, setDays] = useState(30),
    load = () => run(async () => set(await call('report?days=' + days)));
  useEffect(() => {
    load();
  }, [days]);
  if (!r) return html`<p class="lead">نجمع الأرقام</p>`;
  const st = r.store,
    span = Array.from({ length: days && days < 30 ? days : 30 }, (_, i) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(Date.now() - i * 864e5)),
    ).reverse(),
    top = Math.max(1, ...span.map(d => r.days[d] || 0));
  const pc = x => Math.round(x * 100) + '%';
  return html`${r.storage === 'file' && html`<p class="warnbar">التخزين مؤقت: ما فيه قاعدة بيانات مربوطة، وأي تعديل هنا ينمسح إذا أعاد الخادم التشغيل. اربط DATABASE_URL، أو نزّل نسخة احتياطية بعد كل تعديل.</p>`}${st.error && html`<p class="probs">قاعدة البيانات لا ترد الآن: <bdi>${st.error}</bdi>. في الانتظار ${st.pending} تغيير، وتنكتب تلقائيًا أول ما ترجع.</p>`}${st.tls === 'unverified' && html`<p class="warnbar">الاتصال بقاعدة البيانات مشفّر لكن شهادتها غير متحقق منها (DB_SSL_VERIFY=off). الأفضل وضع شهادة المزود في DB_CA.</p>`}${st.failed.length > 0 && html`<div class="probs"><b>${st.failed.length} سطر رفضته القاعدة:</b><ul>${st.failed.slice(0, 5).map(x => html`<li><bdi>${x.table} / ${x.id}: ${x.error}</bdi></li>`)}</ul></div>`}
    <div class="row"><${Seg} label="الفترة" value=${days} options=${[
      [7, '7 أيام'],
      [30, '30 يوم'],
      [365, 'سنة'],
      [0, 'الكل'],
    ]} on=${setDays}/></div>
    <div class="kpis"><div><b>${n2(r.matches)}</b><span>مباراة (${r.online} أونلاين)</span></div><div><b>${pc(r.right)}</b><span>إجابات صحيحة من ${n2(r.answered)}</span></div><div><b>${mmss(r.avgMs / 1000)}</b><span>متوسط مدة المباراة</span></div><div><b>${n2(r.total)}</b><span>سؤال، ${r.status.approved || 0} معتمد</span></div><div><b>${r.recheck}</b><span>معلومة حان وقت إعادة تحققها</span></div><div><b>${(r.status.review || 0) + (r.status.draft || 0)}</b><span>بانتظار المراجعة</span></div></div>
    <section class="block"><h2>المباريات يوميًا</h2><div class="days" role="img" aria-label=${`أعلى يوم ${top} مباراة`}>${span.map(d => html`<i key=${d} title=${`${d}: ${r.days[d] || 0}`} style=${`--h:${(r.days[d] || 0) / top}`}></i>`)}</div><div class="daysx"><small>${span[0]}</small><small>أعلى يوم: ${Math.max(0, ...span.map(d => r.days[d] || 0))}</small><small>${span.at(-1)}</small></div></section>
    ${
      r.rooms.length > 0 &&
      html`<section class="block"><h2>الغرف المفتوحة الآن</h2>${r.rooms.map(
        x =>
          html`<div class="row"><b dir="ltr">${x.code}</b><span>${MODES[x.mode]}، ${{ lobby: 'انتظار', play: 'تلعب الآن', over: 'انتهت' }[x.phase]}، متصل ${x.online} من ${x.members}</span>${
            me.role === 'owner' &&
            html`<button type="button" class="link" onClick=${async () =>
              (await ask({ title: `إغلاق الغرفة ${x.code}؟`, text: 'تنتهي المباراة عند كل من فيها.', yes: 'أغلقها', danger: true })) &&
              run(async () => {
                await call('rooms/close', { code: x.code });
                load();
              })}>إغلاق</button>`
          }</div>`,
      )}</section>`
    }
    <div class="two"><section class="block"><h2>أكثر الفئات استخدامًا</h2><${Bars} rows=${r.cats.slice(0, 10).map(c => [c.name, c.n])}/></section><section class="block"><h2>وسائل المساعدة</h2><${Bars} rows=${r.lines.map(l => [LIFELINES[l.k]?.name || l.k, l.n])}/></section>
    <section class="block"><h2>أصعب الأسئلة</h2>${r.hardest.length ? html`<div class="tscroll"><table><thead><tr><th>السؤال</th><th>مرات اللعب</th><th>نسبة الصح</th></tr></thead><tbody>${r.hardest.map(q => html`<tr><td>${q.q}</td><td>${q.n}</td><td>${pc(q.rate)}</td></tr>`)}</tbody></table></div>` : html`<p class="lead">تظهر بعد ما ينلعب السؤال مرتين أو أكثر.</p>`}</section>
    <section class="block"><h2>أداء الفرق</h2>${r.teams.length ? html`<div class="tscroll"><table><thead><tr><th>الفريق</th><th>لعب</th><th>فاز</th><th>أعلى نقاط</th><th>الدقة</th></tr></thead><tbody>${r.teams.map(t => html`<tr><td>${t.name}</td><td>${t.p}</td><td>${t.w}</td><td>${n2(t.best)}</td><td>${t.n ? pc(t.ok / t.n) : '—'}</td></tr>`)}</tbody></table></div>` : html`<p class="lead">ما فيه مباريات بعد.</p>`}</section>
    <section class="block"><h2>البطولات</h2><p>${r.tournaments.n} بطولة، اكتمل منها ${r.tournaments.done}، ولُعبت ${r.tournaments.played} مواجهة.</p>${r.tournaments.last.map(t => html`<p><b>${t.name}</b>: ${t.teams} فرق${t.champion ? `، البطل ${t.champion}` : ''}</p>`)}</section><section class="block"><h2>الزيارات</h2><${Bars} rows=${Object.entries(r.visits.reduce((o, v) => ((o[v.device] = (o[v.device] || 0) + v.n), o), {})).sort((a, b) => b[1] - a[1])}/></section></div>
    <section class="block"><h2>أخطاء الخادم</h2>${r.errors.length ? html`<ul class="log">${r.errors.slice(0, 20).map(e => html`<li dir="ltr">${when(e.t)} ${e.msg} ${e.at}</li>`)}</ul>` : html`<p class="lead">ما فيه أخطاء منذ آخر تشغيل.</p>`}</section>`;
}

/* ── المباريات ── */
function Matches({ me }) {
  const [f, setF] = useState({ days: 0, mode: '', source: '', page: 0 }),
    [d, set] = useState(null),
    [one, setOne] = useState(null),
    load = () => run(async () => set(await call('matches?' + new URLSearchParams(f))));
  useEffect(() => {
    load();
  }, [f]);
  if (!d) return html`<p class="lead">نحمّل المباريات</p>`;
  const ch = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value, page: 0 }) }),
    win = m => m.teams.find(t => t.id === m.winner)?.name || 'تعادل',
    pages = Math.ceil(d.total / d.size);
  return html`<div class="filters three"><select aria-label="الفترة" ...${ch('days')}><option value="0">كل الأوقات</option><option value="7">آخر 7 أيام</option><option value="30">آخر 30 يوم</option></select><select aria-label="الوضع" ...${ch('mode')}><option value="">كل الأوضاع</option>${Object.entries(MODES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select><select aria-label="طريقة اللعب" ...${ch('source')}><option value="">أونلاين وجهاز واحد</option><option value="online">أونلاين</option><option value="local">جهاز واحد</option></select></div>
    <div class="row"><b>${d.total} مباراة</b><${Btn} icon="download-simple" disabled=${!d.total} on=${() => download('matches.csv?days=' + f.days)}>تنزيل CSV<//></div>
    ${d.total ? html`<div class="qlist">${d.rows.map(m => html`<div class="qrow" key=${m.id}><i></i><button type="button" class="t" onClick=${() => run(async () => setOne(await call('matches/' + m.id)))}><b>${m.teams.map(t => `${t.name} ${t.score}`).join('، ')}</b><small>${when(m.at)}، ${MODES[m.mode]}، ${m.source === 'online' ? 'أونلاين' : 'جهاز واحد'}، ${m.count} سؤال في ${mmss(m.ms / 1000)}</small></button><span class="st approved">${win(m)}</span></div>`)}</div>` : html`<p class="lead">ما فيه مباريات بهذه الشروط.</p>`}
    ${pages > 1 && html`<div class="row center"><${Btn} disabled=${!f.page} on=${() => setF({ ...f, page: f.page - 1 })}>السابق<//><span>${f.page + 1} من ${pages}</span><${Btn} disabled=${f.page + 1 >= pages} on=${() => setF({ ...f, page: f.page + 1 })}>التالي<//></div>`}
    ${
      one &&
      html`<${MatchView} m=${one} me=${me} close=${r => {
        setOne(null);
        if (r) load();
      }}/>`
    }`;
}
function MatchView({ m, me, close }) {
  const v = { teams: m.teams },
    name = id => m.teams.find(t => t.id === id)?.name || '';
  return html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => close(false)}><${Icon} n="arrow-right"/></button><h1>تفاصيل المباراة</h1></header>
    <section class="block"><p>${when(m.ended_at)}، ${MODES[m.mode]}، ${mmss(m.ms / 1000)} دقيقة. الفائز: <b>${name(m.winner) || 'تعادل'}</b></p><div class="tscroll"><table><thead><tr><th>الفريق</th><th>النقاط</th><th>صح</th><th>خطأ</th><th>لاعبون</th></tr></thead><tbody>${m.teams.map(t => html`<tr><td>${t.name}</td><td>${n2(t.score)}</td><td>${t.correct}</td><td>${t.wrong}</td><td>${t.players || '—'}</td></tr>`)}</tbody></table></div></section>
    <section class="block"><h2>الأسئلة</h2>${m.qs.length ? html`<div class="tscroll"><table><thead><tr><th>السؤال</th><th>الفريق</th><th>النتيجة</th><th>النقاط</th></tr></thead><tbody>${m.qs.map(x => html`<tr><td>${x.q || 'سؤال محذوف'}</td><td>${name(x.team)}</td><td>${x.ok ? 'صح' : 'خطأ'}</td><td dir="ltr">${x.d || 0}</td></tr>`)}</tbody></table></div>` : html`<p class="lead">ما انسجلت أسئلة.</p>`}</section>
    <section class="block"><h2>مجريات المباراة</h2>${m.events.length ? html`<ul class="log">${m.events.map(e => html`<li><bdi>${mmss(Math.max(0, (e.t - m.started_at) / 1000))}</bdi> ${describe(v, { ...e.info, k: e.kind, team: e.team })}</li>`)}</ul>` : html`<p class="lead">التسلسل الكامل يُسجَّل لمباريات الأونلاين فقط.</p>`}</section>
    ${
      me.role === 'owner' &&
      html`<div class="row"><${Btn} kind="danger" icon="trash" on=${async () =>
        (await ask({ title: 'حذف المباراة من السجل؟', text: 'تنحفظ نسخة احتياطية قبل الحذف.', yes: 'احذفها', danger: true })) &&
        run(async () => {
          await call('matches/delete', { ids: [m.id] });
          toast('انحذفت');
          close(true);
        })}>حذف المباراة<//></div>`
    }</div></div>`;
}

/* ── الأسئلة ── */
/** يشغّل السؤال بمحرك اللعبة نفسه كما يراه اللاعبون، بدون حفظ أي شيء */
function Preview({ q, cats, close }) {
  const [, tick] = useState(0),
    m = useMemo(() => {
      try {
        const x = { ...q, id: q.id || 'preview', status: 'approved' },
          c = cats.map(k => ({ ...k, active: true, perGame: 5 })),
          ctx = () => ({ now: Date.now(), rand: Math.random, bank: new Map([[x.id, x]]), cats: c, who: { role: 'device' } });
        let s = createMatch(
          {
            mode: 'classic',
            cats: [x.cat],
            teams: [
              { name: 'الفريق الأول', color: '#1F62E0' },
              { name: 'الفريق الثاني', color: '#D92B2B' },
            ],
          },
          ctx(),
        );
        const i = s.board[x.cat].findIndex(k => k.qid);
        s = apply(s, { type: 'pick', cat: x.cat, i }, ctx());
        const o = {
          now: () => Date.now(),
          canUndo: () => false,
          view: viewFor(s, { role: 'device' }),
          async send(a) {
            if (a.type === 'next') return close();
            try {
              s = apply(s, a, ctx());
              o.view = viewFor(s, { role: 'device' });
              tick(n => n + 1);
              return true;
            } catch (e) {
              toast(e.message, true);
            }
          },
        };
        return o;
      } catch (e) {
        return { error: e.message };
      }
    }, []);
  useEffect(() => {
    if (m.error) return;
    const t = setInterval(
      () =>
        ((m.view.cur?.stage === 'show' && Date.now() >= m.view.cur.showEnds) ||
          (m.view.phase === 'question' && m.view.cur?.endsAt && !m.view.cur.timeUp && Date.now() >= m.view.cur.endsAt)) &&
        m.send({ type: 'tick' }),
      200,
    );
    return () => clearInterval(t);
  }, []);
  return html`<div class="editor preview"><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق المعاينة" onClick=${close}><${Icon} n="arrow-right"/></button><h1>معاينة كما يراها اللاعبون</h1></header>${m.error ? html`<p class="probs">ما نقدر نعرضه بعد: ${m.error}</p>` : html`<${Play} m=${m} exit=${close}/>`}</div>`;
}
/** اختيار ملف سبق رفعه بدل رفعه مرة ثانية */
function Pick({ kinds, done }) {
  const [L, set] = useState(null);
  useEffect(() => {
    run(async () => set((await call('media')).filter(m => kinds.includes(m.mime.split('/')[0]))));
  }, []);
  return html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => done(null)}><${Icon} n="arrow-right"/></button><h1>اختر من المرفوع</h1></header>${!L ? html`<p class="lead">لحظة</p>` : !L.length ? html`<p class="lead">ما فيه ملفات مناسبة مرفوعة.</p>` : html`<div class="mgr">${L.map(m => html`<div><${Thumb} m=${m}/><b>${m.name || m.id}</b><${Btn} on=${() => done({ kind: m.mime.split('/')[0], src: m.src })}>استخدمه<//></div>`)}</div>`}</div></div>`;
}
const Thumb = ({ m }) =>
  m.mime.startsWith('image')
    ? html`<img src=${m.src} alt="" loading="lazy"/>`
    : m.mime.startsWith('audio')
      ? html`<audio controls preload="none" src=${m.src}></audio>`
      : html`<video controls preload="none" src=${m.src}></video>`;
const BLANK = {
  cat: '',
  type: 'text',
  level: 1,
  q: '',
  a: '',
  alts: [],
  opts: null,
  hints: null,
  media: null,
  data: null,
  time: null,
  note: '',
  source: '',
  sourceUrl: '',
  verified: '',
  recheck: '',
  status: 'draft',
};
const lines = v => (v || []).join('\n'),
  unl = v =>
    v
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean);
function Editor({ q0, cats, me, ai, close }) {
  const [q, set0] = useState({ ...BLANK, ...q0 }),
    set = p => set0(x => ({ ...x, ...p })),
    [sim, setSim] = useState([]),
    [res, setRes] = useState(null),
    [busy, setBusy] = useState(false),
    [see, setSee] = useState(null),
    probs = problems(q, cats),
    own = me.role === 'owner';
  useEffect(() => {
    if (q.q.length < 6) return;
    const t = setTimeout(
      () =>
        call('similar', { q: q.q, a: q.a, id: q.id })
          .then(setSim)
          .catch(() => {}),
      500,
    );
    return () => clearTimeout(t);
  }, [q.q, q.a]);
  const save = status =>
    run(async () => {
      const r = await call('questions', { ...q, status: status || q.status });
      toast(r.status === 'approved' ? 'انحفظ واعتُمد' : `انحفظ (${STATUS[r.status]})`);
      close(true);
    });
  const type = t =>
    set({
      type: t,
      data:
        t === 'order'
          ? { items: [] }
          : t === 'team'
            ? { target: 8 }
            : t === 'memory'
              ? { grid: [], show: 8 }
              : t === 'speed'
                ? { kind: 'char', size: 6, a: 'ب', b: 'ت' }
                : t === 'diff'
                  ? { scene: 'camp', diffs: ['moon', 'flag', 'fire'] }
                  : null,
      ...(t === 'tf' ? { a: 'صح' } : {}),
    });
  const up = f =>
    f &&
    run(async () => {
      setBusy(true);
      try {
        const r = await call('media', f, { 'x-name': encodeURIComponent(f.name) });
        set({ media: { kind: r.kind, src: r.src } });
        toast('انرفع الملف');
      } finally {
        setBusy(false);
      }
    });
  const tool = op =>
    run(async () => {
      setBusy(true);
      setRes(null);
      try {
        setRes({ op, ...(await call('ai/' + op, { q })) });
      } finally {
        setBusy(false);
      }
    });
  const D = q.data || {},
    choice = q.type === 'mc' || ['image', 'song', 'audio', 'video', 'memory', 'person'].includes(q.type);
  return html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => close(false)}><${Icon} n="arrow-right"/></button><h1>${q.id ? 'تعديل سؤال' : 'سؤال جديد'}</h1>${q.id && html`<span class=${'st ' + q.status}>${STATUS[q.status]}</span>`}</header>
    <section class="block"><div class="form"><${F} l="الفئة"><select value=${q.cat} onChange=${e => set({ cat: e.target.value })}><option value="">اختر</option>${cats.map(c => html`<option value=${c.id}>${c.name}</option>`)}</select><//><${F} l="النوع"><select value=${q.type} onChange=${e => type(e.target.value)}>${Object.entries(TYPES).map(([k, t]) => html`<option value=${k}>${t.name}</option>`)}</select><//><${F} l="المستوى"><select value=${q.level} onChange=${e => set({ level: +e.target.value })}>${[1, 2, 3, 4, 5].map(n => html`<option value=${n}>${n} (${n * 100} نقطة)</option>`)}</select><//>
      <${F} w l="نص السؤال"><textarea value=${q.q} maxlength="400" onInput=${e => set({ q: e.target.value })}></textarea><//>${sim.length > 0 && html`<div class="probs w"><b>أسئلة مشابهة موجودة:</b><ul>${sim.map(s => html`<li>${s.q} (${s.a})، تشابه ${s.score}%</li>`)}</ul></div>`}
      <${F} l="الإجابة الصحيحة">${q.type === 'tf' ? html`<select value=${q.a} onChange=${e => set({ a: e.target.value })}><option>صح</option><option>خطأ</option></select>` : html`<input value=${q.a} maxlength="200" onInput=${e => set({ a: e.target.value })}/>`}<//>${!['tf', 'mc', 'mime', 'team', 'speed', 'diff', 'order'].includes(q.type) && html`<${F} l="إجابات بديلة مقبولة (كل سطر إجابة)"><textarea value=${lines(q.alts)} onChange=${e => set({ alts: unl(e.target.value) })}></textarea><//>`}
      ${choice && html`<${F} l=${q.type === 'mc' ? 'الخيارات الخاطئة (كل سطر خيار)' : 'خيارات خاطئة (اختياري)'}><textarea value=${lines(q.opts)} onChange=${e => set({ opts: unl(e.target.value) })}></textarea><//>`}${q.type === 'hints' && html`<${F} w l="التلميحات من الأصعب للأسهل (كل سطر تلميح)"><textarea value=${lines(q.hints)} onChange=${e => set({ hints: unl(e.target.value) })}></textarea><//>`}
      ${
        q.type === 'order' &&
        html`<${F} w l="العناصر بالترتيب الصحيح (كل سطر عنصر)"><textarea value=${lines(D.items)} onChange=${e => {
          const items = unl(e.target.value);
          set({ data: { items }, a: q.a || items.join('، ثم ') });
        }}></textarea><//>`
      }${q.type === 'team' && html`<${F} l="العدد المطلوب"><input type="number" min="1" max="50" value=${D.target} onChange=${e => set({ data: { target: +e.target.value } })}/><//>`}
      ${q.type === 'memory' && html`<${F} l="العناصر المعروضة (كل سطر عنصر أو رمز)"><textarea value=${lines(D.grid)} onChange=${e => set({ data: { ...D, grid: unl(e.target.value) } })}></textarea><//><${F} l="مدة العرض بالثواني"><input type="number" value=${D.show} onChange=${e => set({ data: { ...D, show: +e.target.value } })}/><//>`}
      ${q.type === 'speed' && html`<${F} l="حجم الشبكة"><input type="number" min="3" max="10" value=${D.size} onChange=${e => set({ data: { ...D, size: +e.target.value } })}/><//><${F} l="الشكل"><select value=${D.kind} onChange=${e => set({ data: e.target.value === 'char' ? { kind: 'char', size: D.size, a: 'ب', b: 'ت' } : { kind: 'shade', size: D.size, hue: 150, delta: 10 } })}><option value="char">حرف مختلف</option><option value="shade">درجة لون</option></select><//>${D.kind === 'char' ? html`<${F} l="الحرف المتكرر"><input value=${D.a} maxlength="2" onChange=${e => set({ data: { ...D, a: e.target.value } })}/><//><${F} l="الحرف المختلف"><input value=${D.b} maxlength="2" onChange=${e => set({ data: { ...D, b: e.target.value } })}/><//>` : html`<${F} l="اللون (0 إلى 360)"><input type="number" value=${D.hue} onChange=${e => set({ data: { ...D, hue: +e.target.value } })}/><//><${F} l="فرق الدرجة (الأقل أصعب)"><input type="number" min="3" max="30" value=${D.delta} onChange=${e => set({ data: { ...D, delta: +e.target.value } })}/><//>`}`}
      ${q.type === 'diff' && html`<${F} l="المشهد"><select value=${D.scene} onChange=${e => set({ data: { scene: e.target.value, diffs: Object.keys(SCENES[e.target.value].items).slice(0, 3) } })}>${Object.entries(SCENES).map(([k, s]) => html`<option value=${k}>${s.name}</option>`)}</select><//><div class="w chips">${Object.keys(SCENES[D.scene]?.items || {}).map(k => html`<button type="button" class=${'chip' + (D.diffs.includes(k) ? ' on' : '')} onClick=${() => set({ data: { ...D, diffs: D.diffs.includes(k) ? D.diffs.filter(x => x !== k) : [...D.diffs, k] } })}>${k}</button>`)}</div>`}
      ${['image', 'person', 'audio', 'song', 'video'].includes(q.type) && html`<div class="w field"><span>الوسائط</span><input type="file" accept="image/*,audio/*,video/mp4,video/webm" disabled=${busy} onChange=${e => up(e.target.files[0])}/><button type="button" class="link" onClick=${() => setSee('media')}>أو اختر من المرفوع سابقًا</button>${q.media?.src && (q.media.kind === 'audio' ? html`<audio controls src=${q.media.src}></audio>` : q.media.kind === 'video' ? html`<video class="prev" controls src=${q.media.src}></video>` : html`<img class="prev" src=${q.media.src} alt="معاينة"/>`)}${q.type === 'person' && html`<input placeholder="أو رموز تعبيرية تفصلها مسافة" value=${q.media?.kind === 'symbols' ? q.media.items.join(' ') : ''} onChange=${e => set({ media: { kind: 'symbols', items: e.target.value.split(/\s+/).filter(Boolean) } })}/>`}<small>ارفع فقط ما تملك حق استخدامه.</small></div>`}
      <${F} l="الوقت بالثواني (اختياري)"><input type="number" min="5" max="300" value=${q.time || ''} onChange=${e => set({ time: +e.target.value || null })}/><//><${F} l="ملاحظة تظهر مع الإجابة"><input value=${q.note || ''} onInput=${e => set({ note: e.target.value })}/><//></div></section>
    <section class="block"><h2>المصدر والتحقق</h2><div class="form"><${F} l="مصدر المعلومة"><input value=${q.source || ''} onInput=${e => set({ source: e.target.value })}/><//><${F} l="رابط المصدر"><input dir="ltr" value=${q.sourceUrl || ''} onInput=${e => set({ sourceUrl: e.target.value })}/><//><${F} l="تاريخ آخر تحقق"><input type="date" value=${q.verified || ''} onChange=${e => set({ verified: e.target.value })}/><//><${F} l="معلومة متغيرة؟ أعد التحقق في"><input type="date" value=${q.recheck || ''} onChange=${e => set({ recheck: e.target.value })}/><//></div><div class="row"><button type="button" class="link" onClick=${() => set({ verified: today() })}>تحققت اليوم</button>${q.sourceUrl && html`<a class="link" target="_blank" rel="noopener" href=${q.sourceUrl}>افتح المصدر</a>`}</div></section>
    ${
      ai.enabled &&
      html`<section class="aibox"><h2>أدوات الذكاء الاصطناعي</h2><div class="row">${[
        ['verify', 'تحقق من الإجابة'],
        ['options', 'اقترح خيارات'],
        ['hints', 'اكتب تلميحات'],
        ['improve', 'حسّن الصياغة'],
        ['classify', 'صنّف وحدد المستوى'],
      ].map(
        ([k, l]) => html`<${Btn} icon="robot" disabled=${busy || !q.q} on=${() => tool(k)}>${l}<//>`,
      )}</div>${busy && html`<p class="lead">نشتغل عليها</p>`}
      ${res?.op === 'verify' && html`<p><b>${{ correct: 'الإجابة صحيحة', wrong: 'الإجابة خاطئة', unclear: 'غير محسومة' }[res.verdict]}</b>: ${res.answer}. ${res.note}</p>${res.sources.map(s => html`<div class="row"><a target="_blank" rel="noopener" href=${s.url}>${s.title || s.url}</a><button type="button" class="link" onClick=${() => set({ source: s.title || 'مصدر', sourceUrl: s.url, verified: today() })}>اعتمده مصدرًا</button></div>`)}`}${res?.op === 'options' && html`<p>${res.opts.join('، ')}</p><${Btn} on=${() => set({ opts: res.opts })}>استخدمها<//>`}${res?.op === 'hints' && html`<ol>${res.hints.map(x => html`<li>${x}</li>`)}</ol><${Btn} on=${() => set({ hints: res.hints, type: 'hints', data: null })}>حوّله لسؤال تلميحات<//>`}${res?.op === 'improve' && html`<p><b>${res.q}</b></p><p>${res.reason}</p><${Btn} on=${() => set({ q: res.q })}>استخدم الصياغة<//>`}${res?.op === 'classify' && html`<p>${res.catName}، المستوى ${res.level}. ${res.reason}</p><${Btn} on=${() => set({ cat: res.cat, level: res.level })}>طبّق<//>`}</section>`
    }
    ${probs.length > 0 && html`<div class="probs"><b>قبل الاعتماد يحتاج:</b><ul>${probs.map(p => html`<li>${p}</li>`)}</ul></div>`}
    <div class="sticky">${own && html`<${Btn} kind="main big" icon="check" disabled=${probs.length > 0 || busy} on=${() => save('approved')}>احفظ واعتمد<//>`}<${Btn} icon="floppy-disk" disabled=${busy} on=${() => save(q.status === 'approved' ? 'review' : q.status === 'stopped' ? 'stopped' : 'review')}>احفظ للمراجعة<//><${Btn} disabled=${busy} on=${() => save('draft')}>مسودة<//><${Btn} icon="eye" disabled=${!q.q || !q.cat} on=${() => setSee('play')}>معاينة<//></div>${see === 'play' && html`<${Preview} q=${q} cats=${cats} close=${() => setSee(null)}/>`}${
      see === 'media' &&
      html`<${Pick} kinds=${{ image: ['image'], person: ['image'], video: ['video'] }[q.type] || ['audio']} done=${m => {
        setSee(null);
        if (m) set({ media: m });
      }}/>`
    }</div></div>`;
}
function Questions({ me, ai }) {
  const [d, setD] = useState(null),
    [f, setF] = useState({ t: '', cat: '', type: '', st: '', lv: '' }),
    [ed, setEd] = useState(null),
    [sel, setSel] = useState([]),
    [n, setN] = useState(60),
    [mode, setMode] = useState(null),
    own = me.role === 'owner';
  const load = () =>
    run(async () => {
      setD(await call('questions'));
      setSel([]);
    });
  useEffect(() => {
    load();
  }, []);
  const L = useMemo(() => {
    if (!d) return [];
    const t = normalize(f.t);
    return d.questions
      .filter(
        q =>
          (!f.cat || q.cat === f.cat) &&
          (!f.type || q.type === f.type) &&
          (!f.lv || q.level === +f.lv) &&
          (!f.st ||
            (f.st === 'late'
              ? q.recheck && q.recheck < today()
              : f.st === 'weak'
                ? weakSource(q)
                : f.st === 'ai'
                  ? q.origin === 'ai'
                  : q.status === f.st)) &&
          (!t || normalize(q.q + ' ' + q.a + ' ' + (q.alts || []).join(' ')).includes(t) || q.id === f.t.trim()),
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [d, f]);
  if (!d) return html`<p class="lead">نحمّل الأسئلة</p>`;
  const ch = k => ({
      value: f[k],
      onChange: e => {
        setF({ ...f, [k]: e.target.value });
        setN(60);
      },
    }),
    bulk = s =>
      run(async () => {
        const r = await call('questions/status', { ids: sel, status: s });
        toast(`${r.done.length} سؤال صار «${STATUS[s]}»${r.bad.length ? `، و${r.bad.length} ناقص` : ''}`, r.bad.length > 0);
        if (r.bad.length)
          ask({
            title: 'أسئلة ما انعتمدت',
            body: html`<ul class="log">${r.bad.slice(0, 20).map(b => html`<li>${b.q}: ${b.problems.join('، ')}</li>`)}</ul>`,
            yes: 'تمام',
            no: 'إغلاق',
          });
        load();
      });
  const change = async set => {
    const what = set.cat
      ? `نقل ${sel.length} سؤال إلى «${d.categories.find(c => c.id === set.cat).name}»؟`
      : `تغيير مستوى ${sel.length} سؤال إلى ${set.level}؟`;
    if (!(await ask({ title: what, yes: 'طبّق' }))) return;
    run(async () => {
      const r = await call('questions/bulk', { ids: sel, set });
      toast(`تغيّر ${r.done.length} سؤال`);
      load();
    });
  };
  const cn = id => d.categories.find(c => c.id === id)?.name || id;
  return html`<div class="row"><${Btn} kind="main" icon="plus" on=${() => setEd({ cat: f.cat })}>سؤال جديد<//><${Btn} icon="upload-simple" on=${() => setMode('import')}>استيراد<//><${Btn} icon="download-simple" on=${() =>
    ask({
      title: 'تصدير بنك الأسئلة',
      bare: true,
      body: html`<div class="row">${[
        ['xlsx', 'Excel'],
        ['csv', 'CSV'],
        ['json', 'JSON'],
      ].map(
        ([k, l]) =>
          html`<${Btn} on=${() => {
            update({ dialog: null });
            download('export?fmt=' + k);
          }}>${l}<//>`,
      )}</div>`,
    })}>تصدير<//><${Btn} icon="copy" on=${() => setMode('dup')}>اكتشاف التكرار<//></div>
    <div class="filters"><input placeholder="ابحث في السؤال أو الإجابة" value=${f.t} onInput=${e => {
      setF({ ...f, t: e.target.value });
      setN(60);
    }} aria-label="بحث"/><select aria-label="الفئة" ...${ch('cat')}><option value="">كل الفئات</option>${d.categories.map(c => html`<option value=${c.id}>${c.name}</option>`)}</select><select aria-label="النوع" ...${ch('type')}><option value="">كل الأنواع</option>${Object.entries(TYPES).map(([k, t]) => html`<option value=${k}>${t.name}</option>`)}</select><select aria-label="المستوى" ...${ch('lv')}><option value="">كل المستويات</option>${[1, 2, 3, 4, 5].map(x => html`<option>${x}</option>`)}</select><select aria-label="الحالة" ...${ch('st')}><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}<option value="late">تحتاج إعادة تحقق</option><option value="weak">مصدرها غير مرجعي</option><option value="ai">من الذكاء الاصطناعي</option></select></div>
    <div class="row"><b>${L.length} سؤال</b>${own && html`<button type="button" class="link" onClick=${() => setSel(sel.length ? [] : L.map(q => q.id))}>${sel.length ? 'إلغاء التحديد' : 'تحديد الكل'}</button>`}</div>
    ${
      sel.length > 0 &&
      html`<div class="bulk"><b>${sel.length} محدد</b><${Btn} on=${() => bulk('approved')}>اعتماد<//><${Btn} on=${() => bulk('review')}>للمراجعة<//><${Btn} on=${() => bulk('stopped')}>إيقاف<//><select aria-label="انقل المحدد إلى فئة" value="" onChange=${e => e.target.value && change({ cat: e.target.value })}><option value="">نقل إلى فئة</option>${d.categories.map(c => html`<option value=${c.id}>${c.name}</option>`)}</select><select aria-label="غيّر مستوى المحدد" value="" onChange=${e => e.target.value && change({ level: +e.target.value })}><option value="">تغيير المستوى</option>${[1, 2, 3, 4, 5].map(x => html`<option value=${x}>مستوى ${x}</option>`)}</select><${Btn} kind="danger" on=${async () =>
        (await ask({
          title: `حذف ${sel.length} سؤال نهائيًا؟`,
          text: 'حذف 10 أسئلة أو أكثر تسبقه نسخة احتياطية تلقائية. الإيقاف يخفيها بدون حذف.',
          yes: 'احذف',
          danger: true,
        })) &&
        run(async () => {
          await call('questions/delete', { ids: sel });
          toast('انحذفت');
          load();
        })}>حذف<//></div>`
    }
    <div class="qlist">${L.slice(0, n).map(q => html`<div class="qrow" key=${q.id}>${own ? html`<input type="checkbox" aria-label="تحديد" checked=${sel.includes(q.id)} onChange=${e => setSel(e.target.checked ? [...sel, q.id] : sel.filter(x => x !== q.id))}/>` : html`<i></i>`}<button type="button" class="t" onClick=${() => setEd(q)}>${q.q}<small><span class="a">${q.a}</span>، ${cn(q.cat)}، ${TYPES[q.type]?.name}، مستوى ${q.level}</small></button><span class=${'st ' + q.status}>${STATUS[q.status]}</span></div>`)}</div>${L.length > n && html`<${Btn} on=${() => setN(n + 100)}>عرض المزيد<//>`}
    ${
      ed &&
      html`<${Editor} q0=${ed} cats=${d.categories} me=${me} ai=${ai} close=${r => {
        setEd(null);
        if (r) load();
      }}/>`
    }${
      mode === 'import' &&
      html`<${Import} close=${r => {
        setMode(null);
        if (r) load();
      }}/>`
    }${
      mode === 'dup' &&
      html`<${Dups} own=${own} edit=${q => {
        setMode(null);
        setEd(q);
      }} close=${r => {
        setMode(null);
        if (r) load();
      }}/>`
    }`;
}
function Import({ close }) {
  const [file, setFile] = useState(null),
    [rows, setRows] = useState(null),
    [dups, setDups] = useState(false),
    good = rows?.filter(r => !r.errors.length && (dups || !r.dup)).length;
  return html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => close(false)}><${Icon} n="arrow-right"/></button><h1>استيراد أسئلة</h1></header><section class="block"><p class="lead">ملف Excel أو CSV. حمّل القالب، عبّه، ثم ارفعه. كل المستورد يدخل «مراجعة» ولا يظهر في اللعب قبل اعتماده.</p><div class="row"><${Btn} icon="download-simple" on=${() => download('export?fmt=xlsx&empty=1')}>قالب فارغ<//></div><input type="file" accept=".xlsx,.csv" onChange=${e => {
    const f = e.target.files[0];
    if (f)
      run(async () => {
        setFile(f);
        setRows((await call('import', f, {})).rows);
      });
  }}/></section>
    ${
      rows &&
      html`<section class="block"><h2>${rows.length} صف: ${good} جاهز، ${rows.filter(r => r.errors.length).length} فيه خطأ، ${rows.filter(r => r.dup).length} مكرر</h2><${Switch} label="استورد المكرر أيضًا" value=${dups} on=${setDups}/><div class="tscroll"><table><thead><tr><th>الصف</th><th>السؤال</th><th>الإجابة</th><th>النتيجة</th></tr></thead><tbody>${rows.slice(0, 200).map(r => html`<tr><td>${r.row}</td><td>${r.q}</td><td>${r.a}</td><td>${r.errors.length ? r.errors.join('، ') : r.dup ? `مكرر مع: ${r.dup}` : (r.update ? 'تحديث' : 'جديد') + (r.warn.length ? `، ينقصه للاعتماد: ${r.warn.join('، ')}` : '')}</td></tr>`)}</tbody></table></div><${Btn} kind="main big" icon="upload-simple" disabled=${!good} on=${() =>
        run(async () => {
          const r = await call('import?commit=1' + (dups ? '&dups=1' : ''), file, {});
          toast(`دخل ${r.ok} سؤال للمراجعة`);
          close(true);
        })}>استورد ${good} سؤال<//></section>`
    }</div></div>`;
}
function Dups({ close, edit, own }) {
  const [L, set] = useState(null);
  useEffect(() => {
    run(async () => set(await call('duplicates')));
  }, []);
  return html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => close(true)}><${Icon} n="arrow-right"/></button><h1>أسئلة متشابهة</h1></header>${
    !L
      ? html`<p class="lead">نقارن الأسئلة</p>`
      : !L.length
        ? html`<section class="block"><p>ما لقينا أسئلة مكررة.</p></section>`
        : L.map(
            p =>
              html`<section class="block"><b>تشابه ${p.score}%</b>${[p.a, p.b].map(
                q =>
                  html`<div class="qrow"><i></i><button type="button" class="t" onClick=${() => edit(q)}>${q.q}<small>${q.a}</small></button>${
                    own &&
                    html`<button type="button" class="link" onClick=${() =>
                      run(async () => {
                        await call('questions/status', { ids: [q.id], status: 'stopped' });
                        set(L.filter(x => x !== p));
                        toast('توقّف السؤال');
                      })}>أوقفه</button>`
                  }</div>`,
              )}</section>`,
          )
  }</div></div>`;
}

/* ── الفئات ── */
const CICONS =
  'star flag-banner soccer-ball sword film-slate music-notes lightbulb basketball television game-controller car-profile fork-knife balloon brain barbell detective monitor-play mosque puzzle-piece gift crown globe-simple couch trophy question sparkle'.split(
    ' ',
  );
function Cats({ me }) {
  const [d, setD] = useState(null),
    [c, setC] = useState(null),
    own = me.role === 'owner',
    load = () => run(async () => setD(await call('questions')));
  useEffect(() => {
    load();
  }, []);
  if (!d) return null;
  const save = x =>
    run(async () => {
      await call('categories', x);
      toast('انحفظت الفئة');
      setC(null);
      load();
    });
  return html`${own && html`<div class="row"><${Btn} kind="main" icon="plus" on=${() => setC({ name: '', desc: '', icon: 'star', color: '#0B7A4B', active: true, perGame: 5 })}>فئة جديدة<//></div>`}<div class="qlist">${d.categories.map(
    (x, i) => {
      const n = d.questions.filter(q => q.cat === x.id),
        a = n.filter(q => q.status === 'approved').length;
      return html`<div class="qrow">${x.image ? html`<img src=${x.image} width="36" height="36" alt=""/>` : html`<${Icon} n=${x.icon} s=${30}/>`}<button type="button" class="t" disabled=${!own} onClick=${() => setC(x)}><b>${x.name}</b><small>${x.desc}. ${a} معتمد من ${n.length}، ${x.perGame} أسئلة في المباراة</small></button><div class="row">${
        own &&
        i > 0 &&
        html`<button type="button" class="link" onClick=${() =>
          run(async () => {
            const o = d.categories.map(c => c.id);
            o.splice(i - 1, 2, o[i], o[i - 1]);
            await call('categories/order', { ids: o });
            load();
          })}>ارفعها</button>`
      }<input type="checkbox" aria-label=${'تفعيل ' + x.name} disabled=${!own} checked=${x.active} onChange=${e => save({ ...x, active: e.target.checked })}/></div></div>`;
    },
  )}</div>
  ${
    c &&
    html`<div class="editor"><div><header class="top"><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${() => setC(null)}><${Icon} n="arrow-right"/></button><h1>${c.id ? 'تعديل فئة' : 'فئة جديدة'}</h1></header><section class="block"><div class="form"><${F} l="الاسم"><input value=${c.name} maxlength="40" onInput=${e => setC({ ...c, name: e.target.value })}/><//><${F} l="الوصف"><input value=${c.desc} maxlength="120" onInput=${e => setC({ ...c, desc: e.target.value })}/><//><${F} l="اللون"><input type="color" value=${c.color} onInput=${e => setC({ ...c, color: e.target.value })}/><//><${F} l="عدد الأسئلة في المباراة"><select value=${c.perGame} onChange=${e => setC({ ...c, perGame: +e.target.value })}>${[1, 2, 3, 4, 5].map(n => html`<option>${n}</option>`)}</select><//></div><b>الأيقونة</b><div class="iconpick">${CICONS.map(k => html`<button type="button" aria-label=${k} class=${c.icon === k && !c.image ? 'on' : ''} onClick=${() => setC({ ...c, icon: k, image: null })}><${Icon} n=${k} s=${28}/></button>`)}</div><${F} l="أو صورة"><input type="file" accept="image/*" onChange=${e => {
      const f = e.target.files[0];
      if (f)
        run(async () => {
          const r = await call('media', f, { 'x-name': encodeURIComponent(f.name) });
          if (r.kind !== 'image') throw new Error('اختر صورة');
          setC({ ...c, image: r.src });
        });
    }}/><//>${c.image && html`<img class="prev" src=${c.image} alt="صورة الفئة"/>`}</section><div class="row"><${Btn} kind="main big" on=${() => save(c)}>حفظ<//>${
      c.id &&
      html`<${Btn} kind="danger" on=${async () =>
        (await ask({ title: `حذف «${c.name}»؟`, yes: 'احذف', danger: true })) &&
        run(async () => {
          await call('categories/delete', { id: c.id });
          setC(null);
          load();
        })}>حذف<//>`
    }</div></div></div>`
  }`;
}
function Rules({ me }) {
  const [r, set] = useState(null);
  useEffect(() => {
    run(async () => set(await call('rules')));
  }, []);
  if (!r) return null;
  const own = me.role === 'owner';
  return html`<section class="block"><h2>القواعد الافتراضية لكل المباريات</h2><p class="lead">تنطبق على كل مباراة جديدة، ويقدر المستخدم يغيّرها قبل البدء.</p>${['classic', 'party', 'quick'].map((m, i) => html`<details open=${i === 0}><summary><h3>${{ classic: 'لوحة الفئات والقواعد العامة', party: 'الجلسات', quick: 'اللعب السريع' }[m]}</h3><${Icon} n="caret-down"/></summary><${RulesEditor} r=${r} set=${set} mode=${m} admin=${m === 'classic'}/></details>`)}</section>${
    own &&
    html`<div class="sticky"><${Btn} kind="main big" icon="floppy-disk" on=${() =>
      run(async () => {
        set(await call('rules', r));
        toast('انحفظت القواعد');
      })}>احفظ القواعد<//><${Btn} on=${() => set(cleanRules({}))}>القيم الأصلية<//></div>`
  }`;
}
function Media({ me }) {
  const [L, set] = useState(null),
    [only, setOnly] = useState(false),
    load = () => run(async () => set(await call('media')));
  useEffect(() => {
    load();
  }, []);
  return html`<section class="block"><h2>رفع ملف</h2><input type="file" multiple accept="image/*,audio/*,video/mp4,video/webm" onChange=${e =>
    run(async () => {
      for (const f of e.target.files) await call('media', f, { 'x-name': encodeURIComponent(f.name) });
      toast('انرفعت الملفات');
      load();
    })}/><p class="lead">الحد 10 ميجابايت للملف. ارفع فقط ما تملك حق استخدامه.</p>${L?.length > 0 && html`<${Switch} label="غير المستخدم فقط" hint=${`${L.filter(m => !m.used).length} من ${L.length} ملف، المجموع ${(L.reduce((n, m) => n + m.size, 0) / 1048576).toFixed(1)} ميجابايت`} value=${only} on=${setOnly}/>`}</section><div class="mgr">${(
    L || []
  )
    .filter(m => !only || !m.used)
    .map(
      m =>
        html`<div><${Thumb} m=${m}/><b>${m.name || m.id}</b><span>${Math.round(m.size / 1024)} كيلوبايت، ${m.used ? `مستخدم في ${m.used}` : 'غير مستخدم'}</span><button type="button" class="link" onClick=${() => copy(`${m.mime.split('/')[0]}:${m.src}`)}>انسخ رابطه للاستيراد</button>${
          me.role === 'owner' &&
          !m.used &&
          html`<button type="button" class="link" onClick=${async () =>
            (await ask({ title: 'حذف الملف؟', yes: 'احذف', danger: true })) &&
            run(async () => {
              await call('media/delete', { id: m.id });
              load();
            })}>حذف</button>`
        }</div>`,
    )}</div>${L && !L.length && html`<p class="lead">ما فيه ملفات مرفوعة. وسائط الأسئلة الأصلية محفوظة مع اللعبة.</p>`}`;
}

/* ── الذكاء الاصطناعي ── */
function AITab({ me, ai, setAi }) {
  const [d, setD] = useState(null),
    [f, setF] = useState({ cat: '', n: 5, level: '', topic: '' }),
    [p, setP] = useState({ topic: '', n: 12 }),
    [busy, setBusy] = useState(''),
    [out, setOut] = useState(null);
  useEffect(() => {
    run(async () => setD(await call('questions')));
  }, []);
  const own = me.role === 'owner';
  const go = (op, b) =>
    run(async () => {
      setBusy(op);
      setOut(null);
      try {
        setOut({ op, ...(await call('ai/' + op, b)) });
      } finally {
        setBusy('');
      }
    });
  return html`<section class="block"><h2>وحدة الذكاء الاصطناعي</h2><p class="lead">${ai.key ? `المفتاح محفوظ على الخادم. النموذج: ${ai.model}` : 'لتشغيلها أضف ANTHROPIC_API_KEY في إعدادات الخادم (Render ثم Environment). اللعب ما يعتمد عليها.'}</p><${Switch} label="تفعيل الوحدة" value=${ai.enabled} on=${v =>
    own &&
    run(async () => {
      if (!ai.key) throw new Error('أضف المفتاح أول');
      setAi(await call('ai/enable', { on: v }));
    })}/><p class="lead">كل ناتج يدخل «مسودة» ويحتاج مصدر واعتماد منك قبل ما يظهر في اللعب.</p></section>
    ${
      ai.enabled &&
      d &&
      html`<div class="two"><section class="block"><h2>اقتراح أسئلة</h2><${F} l="الفئة"><select value=${f.cat} onChange=${e => setF({ ...f, cat: e.target.value })}><option value="">اختر</option>${d.categories.map(c => html`<option value=${c.id}>${c.name}</option>`)}</select><//><${F} l="المستوى"><select value=${f.level} onChange=${e => setF({ ...f, level: e.target.value })}><option value="">منوع</option>${[1, 2, 3, 4, 5].map(n => html`<option>${n}</option>`)}</select><//><${F} l="العدد"><input type="number" min="1" max="20" value=${f.n} onInput=${e => setF({ ...f, n: +e.target.value })}/><//><${F} l="موضوع محدد (اختياري)"><input value=${f.topic} onInput=${e => setF({ ...f, topic: e.target.value })}/><//><${Btn} kind="main" icon="robot" disabled=${!!busy || !f.cat} on=${() => go('questions', f)}>${busy === 'questions' ? 'يكتب' : 'اقترح'}<//></section>
    <section class="block"><h2>حزمة لجلسة محددة</h2><${F} l="وصف الجلسة"><input placeholder="مثال: عيد الفطر مع الأطفال" value=${p.topic} onInput=${e => setP({ ...p, topic: e.target.value })}/><//><${F} l="عدد الأسئلة"><input type="number" min="5" max="30" value=${p.n} onInput=${e => setP({ ...p, n: +e.target.value })}/><//><${Btn} kind="main" icon="gift" disabled=${!!busy || !p.topic} on=${() => go('pack', p)}>${busy === 'pack' ? 'يجهّز' : 'جهّز الحزمة'}<//><p class="lead">تنشأ فئة موقوفة بمسوداتها، وتفعّلها بعد المراجعة.</p><h2>فئات جديدة</h2><${Btn} icon="sparkle" disabled=${!!busy} on=${() => go('categories', {})}>اقترح فئات<//></section></div>
    ${
      out &&
      html`<section class="block">${out.category && html`<h2>${out.category.name}</h2><p>${out.category.desc}</p>`}${out.questions && html`<p><b>${out.questions.length} مسودة جاهزة للمراجعة في تبويب الأسئلة</b></p>${out.questions.map(q => html`<p>${q.q} <b>${q.a}</b> (مستوى ${q.level})${q.similar ? `، يشبه سؤالًا موجودًا: ${q.similar.q}` : ''}</p>`)}`}${out.categories?.map(
        c =>
          html`<div class="row"><b>${c.name}</b><span>${c.desc}</span>${
            own &&
            html`<button type="button" class="link" onClick=${() =>
              run(async () => {
                await call('categories', { ...c, active: false });
                toast('انضافت الفئة (موقوفة)');
              })}>أضفها</button>`
          }</div>`,
      )}</section>`
    }`
    }`;
}
function Users({ me }) {
  const [u, setU] = useState([]),
    [log, setL] = useState([]),
    [pw, setPw] = useState({}),
    [bk, setBk] = useState([]),
    own = me.role === 'owner',
    load = () =>
      own &&
      run(async () => {
        setU(await call('users'));
        setL(await call('audit'));
        setBk(await call('backups'));
      });
  useEffect(() => {
    load();
  }, []);
  return html`${
    own &&
    html`<section class="block"><h2>المشرفون</h2>${u.map(
      a =>
        html`<div class="row"><b>${a.name}</b><span>${a.role === 'owner' ? 'مالك: كل الصلاحيات' : 'محرر: يكتب ويعدّل، والاعتماد للمالك'}</span>${
          a.id !== me.id &&
          html`<button type="button" class="link" onClick=${async () =>
            (await ask({ title: `حذف ${a.name}؟`, yes: 'احذف', danger: true })) &&
            run(async () => {
              await call('users/delete', { id: a.id });
              load();
            })}>حذف</button>`
        }</div>`,
    )}<div class="row"><${Btn} icon="plus" on=${() =>
      run(async () => {
        const r = await call('users/invite', { role: 'editor' });
        ask({
          title: 'رمز دعوة محرر',
          text: `${r.code}\n(صالح 3 أيام، ولمرة واحدة. يدخله من صفحة الإدارة: معي رمز دعوة)`,
          yes: 'انسخ',
          no: 'إغلاق',
        }).then(x => x && copy(r.code));
      })}>دعوة محرر<//></div></section>
    <section class="block"><h2>النسخ الاحتياطي</h2><div class="row"><${Btn} icon="download-simple" on=${() => download('backup')}>نزّل نسخة كاملة<//><label class="btn"><${Icon} n="upload-simple"/><span>استعادة من ملف</span><input type="file" accept=".json" hidden onChange=${async e => {
      const f = e.target.files[0];
      if (
        f &&
        (await ask({
          title: 'استعادة النسخة؟',
          text: 'ترجع الأسئلة والفئات والقواعد كما في الملف. ما أضفته بعدها يبقى. وقبل الاستعادة نحفظ نسخة من الوضع الحالي.',
          yes: 'استعد',
        }))
      )
        run(async () => {
          const r = await call('restore', f, {});
          toast(`رجع ${r.questions} سؤال و${r.matches} مباراة`);
          load();
        });
    }}/></label><${Btn} icon="floppy-disk" on=${() =>
      run(async () => {
        await call('backups', { note: '' });
        toast('انحفظت نسخة');
        load();
      })}>احفظ نسخة الآن<//></div><p class="lead">نسخة تلقائية كل يوم، ونسخة قبل أي حذف كبير أو استعادة. تُحفظ مع بيانات اللعبة، فنزّل نسخة على جهازك من وقت لوقت.</p>${bk
      .slice(0, 12)
      .map(
        b =>
          html`<div class="row bk"><b>${{ daily: 'يومية', before: 'قبل تغيير', manual: 'يدوية' }[b.kind]}</b><span>${when(b.at)}، ${b.info?.questions} سؤال، ${Math.round(b.size / 1024)} كيلوبايت${b.info?.note ? `، ${b.info.note}` : ''}</span><button type="button" class="link" onClick=${async () =>
            (await ask({
              title: 'الرجوع لهذه النسخة؟',
              text: `${when(b.at)}. ترجع الأسئلة والفئات والقواعد كما كانت. ما أضفته بعدها يبقى، ونحفظ الوضع الحالي أولًا.`,
              yes: 'ارجع لها',
            })) &&
            run(async () => {
              const r = await call('backups/restore', { id: b.id });
              toast(`رجع ${r.questions} سؤال`);
              load();
            })}>استعادة</button></div>`,
      )}</section>`
  }
    <section class="block"><h2>كلمة المرور</h2><div class="form"><${F} l="الحالية"><input type="password" autocomplete="current-password" value=${pw.old || ''} onInput=${e => setPw({ ...pw, old: e.target.value })}/><//><${F} l="الجديدة"><input type="password" autocomplete="new-password" value=${pw.pass || ''} onInput=${e => setPw({ ...pw, pass: e.target.value })}/><//></div><div class="row"><${Btn} on=${() =>
      run(async () => {
        await call('password', pw);
        toast('تغيّرت، ادخل من جديد');
        A.set({ me: null });
      })}>غيّرها<//></div></section>
    ${own && html`<section class="block"><h2>سجل العمليات</h2><ul class="log">${log.map(l => html`<li>${when(l.t)}: ${l.who}، ${l.action} ${l.target} ${l.info}</li>`)}</ul></section>`}`;
}
const TABS = [
  ['report', 'التقارير', 'chart-bar', Report],
  ['matches', 'المباريات', 'trophy', Matches],
  ['q', 'الأسئلة', 'list-checks', Questions],
  ['cats', 'الفئات', 'squares-four', Cats],
  ['rules', 'القواعد', 'gear', Rules],
  ['media', 'الوسائط', 'image', Media],
  ['ai', 'الذكاء الاصطناعي', 'robot', AITab],
  ['users', 'الحسابات والسجل', 'shield-check', Users],
];
function Admin() {
  useApp();
  const [boot, setBoot] = useState(null),
    [tab, setTab] = useState(location.hash.slice(1) || 'report'),
    [ai, setAi] = useState({});
  const load = async () => {
    try {
      const b = await call('me');
      setBoot(b);
      if (b.me) {
        setAi(await call('ai'));
        state.cats = (await call('questions')).categories;
      }
    } catch (e) {
      setBoot({ down: e.message });
      setTimeout(load, 8000);
    }
  };
  A.set = p => setBoot(b => ({ ...b, ...p }));
  useEffect(() => {
    load();
  }, []);
  const T = TABS.find(t => t[0] === tab) || TABS[0],
    C = T[3];
  return html`${
    !boot
      ? html`<p class="boot">لحظة</p>`
      : boot.down
        ? html`<div class="empty"><${Icon} n="wifi-slash" s=${44}/><h2>الإدارة غير متاحة الآن</h2><p>${boot.down}</p><p class="lead">نعيد المحاولة تلقائيًا.</p></div>`
        : !boot.me
          ? html`<${Login} boot=${boot} done=${load}/>`
          : html`<nav class="abar">${TABS.map(
              ([k, l, i]) =>
                html`<button type="button" class=${k === T[0] ? 'on' : ''} aria-current=${k === T[0] ? 'page' : null} onClick=${() => {
                  setTab(k);
                  history.replaceState(null, '', '#' + k);
                }}><${Icon} n=${i} s=${20}/>${l}</button>`,
            )}<span class="sp"></span><a href="./"><${Icon} n="house" s=${20}/>اللعبة</a><button type="button" onClick=${() =>
              run(async () => {
                await call('logout', {});
                load();
              })}><${Icon} n="sign-out" s=${20}/>خروج</button></nav><main class="page wide"><${C} key=${T[0]} me=${boot.me} ai=${ai} setAi=${setAi}/></main>`
  }<${Dialog}/>${state.toast && html`<div class=${'toast' + (state.toast.bad ? ' bad' : '')} role="status">${state.toast.text}</div>`}`;
}
applyPrefs();
state.bank = new Map();
const root = document.getElementById('app');
root.textContent = '';
render(html`<${Admin}/>`, root);
