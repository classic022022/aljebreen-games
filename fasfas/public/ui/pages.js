import {
  html,
  useState,
  useEffect,
  useApp,
  state,
  update,
  db,
  seat,
  Icon,
  Btn,
  Page,
  Seg,
  Step,
  Switch,
  Empty,
  Logo,
  go,
  toast,
  ask,
  n2,
  when,
  mmss,
  setPref,
  copy,
  play,
  api,
  findServer,
} from './lib.js';
import { APP, TYPES, LIFELINES, TEAM_COLORS } from '../shared/config.js';
import { createTournament, record, nextFixture, table, tourStats } from '../shared/tournament.js';
import { startLocal, startOnline, blank, defTeams, randomCats, CatPicker, RulesEditor, catCount } from './setup.js';
import { LocalMatch } from './driver.js';
import { resumeRoom } from './room.js';

const MODES = { classic: 'لوحة الفئات', party: 'جلسة وتحديات', quick: 'سريعة' };
export function Home() {
  const app = useApp(),
    saved = db.get('match'),
    room = seat.get(),
    total = state.total;
  const quick = () => {
    const last = db.get('lastSetup');
    startLocal({ ...blank('quick'), teams: last?.teams?.slice(0, 2) || defTeams(2) });
  };
  const online = async () => {
    if (!state.server) {
      update({ busy: 'نصحّي الخادم. أول مرة ممكن تاخذ دقيقة' });
      await findServer(6);
      update({ busy: null });
    }
    if (state.server) go('setup', { mode: 'classic', online: true });
    else
      ask({
        title: 'ما وصلنا للخادم',
        text: 'اللعب من عدة أجهزة يحتاج إنترنت وخادم اللعبة. «لعب سريع» على جهاز واحد شغّال بدونه.',
        yes: 'تمام',
        no: 'إغلاق',
      });
  };
  return html`<main class="home"><div class="hero"><div class="seeds" aria-hidden="true">${[100, 200, 300, 400, 500].map((n, i) => html`<i class="seed" style=${`--i:${i}`}><span>${n}</span></i>`)}</div>
    <div class="brand"><${Logo} s=${72}/><h1>${APP.name}</h1></div><p class="tag">${APP.tagline}</p>
    <div class="cta"><${Btn} kind="main huge" icon="play" on=${() => go('setup', { mode: 'classic' })}>ابدأ اللعب<//><${Btn} kind="huge" icon="lightning" on=${quick}>لعب سريع<//></div>
    ${
      saved &&
      saved.phase !== 'over' &&
      html`<button type="button" class="resume" onClick=${() => {
        const m = LocalMatch.resume();
        if (m) go('match');
        else {
          db.del('match');
          update({});
        }
      }}><${Icon} n="clock-counter-clockwise"/><span><b>كمّلوا مباراتكم</b><small>${saved.teams.map(t => `${t.name} ${t.score}`).join('، ')}</small></span></button>`
    }
    ${room && app.server && Date.now() - room.at < 864e5 / 2 && html`<button type="button" class="resume" onClick=${resumeRoom}><${Icon} n="users"/><span><b>ارجع لغرفتك</b><small>الرمز ${room.code}</small></span></button>`}</div>
    <nav class="menu">
      <section><h2>العبوا مع بعض</h2><div class="mgrid"><${Tile} icon="globe-simple" title="مباراة خاصة" text="من جوالاتكم أو على التلفزيون" on=${online}/><${Tile} icon="hand-tap" title="انضم برمز" text="معك رمز من صديق؟" on=${() => go('join')}/></div></section>
      <section><h2>أوضاع اللعب</h2><div class="mgrid"><${Tile} icon="squares-four" title="لوحة الفئات" text="فريقان وست وسائل مساعدة" on=${() => go('setup', { mode: 'classic' })}/><${Tile} icon="couch" title="جلسة وتحديات" text="تمثيل وصور وذاكرة بالدور" on=${() => go('setup', { mode: 'party' })}/><${Tile} icon="trophy" title="البطولات" text="من 3 إلى 16 فريق" on=${() => go('tours')}/></div></section>
      <section><h2>المزيد</h2><div class="links"><${Lnk} icon="list-checks" on=${() => go('bank')}>بنك الفئات (${total} سؤال)<//><${Lnk} icon="clock-counter-clockwise" on=${() => go('history')}>سجل المباريات<//><${Lnk} icon="chart-bar" on=${() => go('stats')}>الإحصائيات<//><${Lnk} icon="gear" on=${() => go('settings')}>الإعدادات<//><${Lnk} icon="question" on=${() => go('help')}>طريقة اللعب<//>${app.server && html`<a class="lnk" href="admin.html"><${Icon} n="shield-check"/><span>إدارة المحتوى</span></a>`}</div></section></nav></main>`;
}
const Tile = ({ icon, title, text, on }) =>
  html`<button type="button" class="tile" onClick=${on}><${Icon} n=${icon} s=${30}/><b>${title}</b><small>${text}</small></button>`;
const Lnk = ({ icon, on, children }) => html`<button type="button" class="lnk" onClick=${on}><${Icon} n=${icon}/><span>${children}</span></button>`;

export function Bank() {
  useApp();
  const [open, setOpen] = useState(null);
  const by = {};
  for (const [cat, type, level, , n] of state.index) {
    const b = (by[cat] ||= { n: 0, lv: [0, 0, 0, 0, 0], ty: {} });
    b.n += n;
    b.lv[level - 1] += n;
    b.ty[type] = (b.ty[type] || 0) + n;
  }
  return html`<${Page} title="بنك الفئات" wide><p class="lead">كل فئة فيها خمسة مستويات صعوبة، من 100 إلى 500 نقطة.</p><div class="banklist">${state.cats
    .filter(c => c.active !== false)
    .map(c => {
      const b = by[c.id];
      if (!b) return null;
      const on = open === c.id;
      return html`<article class="bankcat" style=${`--k:${c.color}`}><button type="button" class="bhead" aria-expanded=${on} onClick=${() => setOpen(on ? null : c.id)}>${c.image ? html`<img src=${c.image} alt=""/>` : html`<${Icon} n=${c.icon} s=${30}/>`}<span><b>${c.name}</b><small>${c.desc || ''}</small></span><output>${b.n}</output></button>
    ${
      on &&
      html`<div class="bbody"><div class="lvbars">${b.lv.map((n, i) => html`<div><span>${(i + 1) * 100}</span><i style=${`--w:${n / Math.max(...b.lv)}`}></i><b>${n}</b></div>`)}</div><p>${Object.entries(
        b.ty,
      )
        .map(([k, n]) => `${TYPES[k].name} (${n})`)
        .join('، ')}</p><${Btn} icon="play" on=${() =>
        go('setup', {
          mode: 'classic',
          preset: {
            cats: [
              c.id,
              ...randomCats(6)
                .filter(x => x !== c.id)
                .slice(0, 5),
            ],
          },
        })}>العبوا بها<//></div>`
    }</article>`;
    })}</div><//>`;
}

export function History() {
  useApp();
  const L = db.get('history', []),
    [open, setOpen] = useState(null);
  return html`<${Page} title="سجل المباريات" actions=${
    L.length > 0 &&
    html`<button type="button" class="link" onClick=${async () => {
      if (await ask({ title: 'مسح السجل كله؟', text: 'تنمسح المباريات والإحصائيات من هذا الجهاز.', yes: 'امسح', danger: true })) {
        db.set('history', []);
        update({});
      }
    }}>مسح</button>`
  }>${
    !L.length
      ? html`<${Empty} icon="clock-counter-clockwise" title="ما فيه مباريات بعد" text="أول ما تخلصون مباراة تنحفظ هنا."><${Btn} kind="main" on=${() => go('setup')}>ابدؤوا مباراة<//><//>`
      : html`<ul class="hist">${L.map(m => {
          const w = m.teams.find(t => t.id === m.winner),
            on = open === m.id;
          return html`<li key=${m.id}><button type="button" aria-expanded=${on} onClick=${() => setOpen(on ? null : m.id)}><span class="hteams">${[
            ...m.teams,
          ]
            .sort((a, b) => b.score - a.score)
            .slice(0, 4)
            .map(
              t => html`<i style=${`--c:${t.color}`} class=${t.id === m.winner ? 'w' : ''}>${t.name} <b>${n2(t.score)}</b></i>`,
            )}</span><small>${MODES[m.mode]}${m.tournament ? '، بطولة' : ''}${m.source === 'online' ? '، أونلاين' : ''} في ${when(m.endedAt)}، ${mmss(m.ms / 1000)} دقيقة</small></button>
    ${
      on &&
      html`<div class="hbody"><table><thead><tr><th>الفريق</th><th>النقاط</th><th>صح</th><th>خطأ</th></tr></thead><tbody>${m.teams.map(t => html`<tr><td>${t.name}</td><td>${n2(t.score)}</td><td>${t.correct}</td><td>${t.wrong}</td></tr>`)}</tbody></table><p>${w ? `الفائز: ${w.name}` : 'انتهت بالتعادل'}${
        Object.keys(m.lines).length
          ? `. الوسائل: ${Object.entries(m.lines)
              .map(([k, n]) => `${LIFELINES[k].name} ${n}`)
              .join('، ')}`
          : ''
      }</p></div>`
    }</li>`;
        })}</ul>`
  }<//>`;
}

export function Stats() {
  useApp();
  const L = db.get('history', []);
  if (!L.length)
    return html`<${Page} title="الإحصائيات"><${Empty} icon="chart-bar" title="ما فيه أرقام بعد" text="العبوا مباراة وتظهر هنا أرقام فرقكم وفئاتكم."/><//>`;
  const cat = {},
    line = {},
    tm = {};
  let ok = 0,
    all = 0,
    ms = 0;
  L.forEach(m => {
    ms += m.ms;
    Object.entries(m.byCat || {}).forEach(([k, [a, b]]) => {
      const c = (cat[k] ||= { ok: 0, n: 0 });
      c.ok += a;
      c.n += a + b;
      ok += a;
      all += a + b;
    });
    Object.entries(m.lines).forEach(([k, n]) => (line[k] = (line[k] || 0) + n));
    m.teams.forEach(t => {
      const x = (tm[t.name] ||= { p: 0, w: 0, best: 0, ok: 0, n: 0 });
      x.p++;
      if (m.winner === t.id) x.w++;
      x.best = Math.max(x.best, t.score);
      x.ok += t.correct;
      x.n += t.correct + t.wrong;
    });
  });
  const cats = Object.entries(cat)
      .filter(([k]) => state.cats.some(c => c.id === k))
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 10),
    mx = cats[0]?.[1].n || 1,
    lines = Object.entries(line).sort((a, b) => b[1] - a[1]),
    ml = lines[0]?.[1] || 1,
    pc = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  return html`<${Page} title="الإحصائيات" wide><div class="kpis"><div><b>${L.length}</b><span>مباراة</span></div><div><b>${pc(ok, all)}</b><span>إجابات صحيحة</span></div><div><b>${mmss(ms / L.length / 1000)}</b><span>متوسط مدة المباراة</span></div><div><b>${n2(Math.max(...L.flatMap(m => m.teams.map(t => t.score))))}</b><span>أعلى نقاط</span></div></div>
    <div class="two"><section class="block"><h2>أكثر الفئات لعبًا</h2>${cats.map(([k, c]) => {
      const C = state.cats.find(x => x.id === k);
      return html`<div class="hbar" style=${`--k:${C.color}`}><span>${C.name}</span><i style=${`--w:${c.n / mx}`}></i><b>${c.n}</b><small>${pc(c.ok, c.n)} صح</small></div>`;
    })}</section>
    <section class="block"><h2>وسائل المساعدة</h2>${lines.length ? lines.map(([k, n]) => html`<div class="hbar"><span>${LIFELINES[k].name}</span><i style=${`--w:${n / ml}`}></i><b>${n}</b></div>`) : html`<p class="lead">ما استخدمتوا وسائل بعد.</p>`}</section></div>
    <section class="block"><h2>الفرق</h2><div class="tscroll"><table><thead><tr><th>الفريق</th><th>لعب</th><th>فاز</th><th>أعلى نقاط</th><th>دقة الإجابة</th></tr></thead><tbody>${Object.entries(
      tm,
    )
      .sort((a, b) => b[1].w - a[1].w || b[1].p - a[1].p)
      .slice(0, 20)
      .map(
        ([n, t]) => html`<tr><td>${n}</td><td>${t.p}</td><td>${t.w}</td><td>${n2(t.best)}</td><td>${pc(t.ok, t.n)}</td></tr>`,
      )}</tbody></table></div></section><//>`;
}

export function Settings() {
  const p = useApp().prefs;
  return html`<${Page} title="الإعدادات"><section class="block"><h2>المظهر</h2><${Seg} label="المظهر" value=${p.theme} options=${[
    ['auto', 'حسب الجهاز'],
    ['day', 'نهاري'],
    ['night', 'ليلي'],
  ]} on=${v => setPref('theme', v)}/><${Switch} label="المؤثرات الحركية" hint="الانتقالات والاحتفال وعدّاد النقاط" value=${p.fx} on=${v => setPref('fx', v)}/></section>
    <section class="block"><h2>الصوت</h2><${Switch} label="المؤثرات الصوتية" value=${p.sound} on=${v => {
      setPref('sound', v);
      if (v) play('right');
    }}/><label class="field"><span>مستوى الصوت</span><input type="range" min="0.1" max="1" step="0.1" value=${p.volume} disabled=${!p.sound} onChange=${e => {
      setPref('volume', +e.target.value);
      play('right');
    }}/></label></section>
    <section class="block"><h2>الأسئلة</h2><p class="lead">اللعبة تتجنب الأسئلة اللي ظهرت لكم على هذا الجهاز (${db.get('seen', []).length} سؤال حتى الآن).</p><${Btn} icon="arrow-counter-clockwise" on=${async () => {
      if (await ask({ title: 'نرجّع كل الأسئلة؟', text: 'ممكن تتكرر عليكم أسئلة شفتوها من قبل.', yes: 'رجّعوها' })) {
        db.set('seen', []);
        update({});
        toast('رجعت كل الأسئلة');
      }
    }}>ابدؤوا من جديد<//></section>
    ${state.installer && html`<section class="block"><h2>على شاشة الجوال</h2><${Btn} kind="main" icon="download-simple" on=${() => state.installer.prompt()}>ثبّت اللعبة<//></section>`}<//>`;
}

export function Help() {
  return html`<${Page} title="طريقة اللعب"><section class="block prose"><h2>المباراة الأساسية</h2><ol><li>قسّموا أنفسكم فريقين (أو أكثر)، واختاروا الفئات.</li><li>الفريق صاحب الدور يختار فئة وقيمة. كل ما زادت القيمة صعب السؤال.</li><li>إذا لعبتوا من جوالاتكم، كابتن الفريق هو اللي يختار السؤال ويجاوب، والباقون يشاركونه الرأي. المنشئ أو الكابتن نفسه يقدر يغيّره.</li><li>جاوبوا قبل ما ينتهي الوقت: 10 ثوانٍ لأسئلة الخيارات و20 لأغلب الباقي، والمنشئ يقدر يغيّرها من القواعد. في أسئلة الكتابة، المقدم يضغط صح أو خطأ، أو تكتبون الإجابة ويصححها النظام.</li><li>إذا أخطأتوا، الخصم يحصل على فرصة بنصف النقاط.</li><li>تنتهي المباراة بنهاية اللوحة أو الجولات، وصاحب النقاط الأعلى يفوز.</li></ol></section>
    <section class="block"><h2>وسائل المساعدة</h2><ul class="helplines">${Object.values(LIFELINES).map(L => html`<li><${Icon} n=${L.icon} s=${26}/><span><b>${L.name}</b>${L.desc}</span></li>`)}</ul></section>
    <section class="block"><h2>أنواع التحديات</h2><ul class="helplines">${Object.values(TYPES).map(t => html`<li><${Icon} n=${t.icon} s=${24}/><span><b>${t.name}</b>${t.how}</span></li>`)}</ul></section>
    <section class="block prose"><h2>على التلفزيون</h2><p>أنشئ «مباراة خاصة»، وافتح الرابط في متصفح التلفزيون أو كمبيوتر موصول به، واختر «شاشة عرض». الشاشة ما تكشف الإجابات. أو اعرض شاشة الجوال مباشرة على التلفزيون.</p></section>
    <section class="block prose"><h2>المصادر</h2><p>الصور من ويكيميديا كومنز بتراخيصها، واسم المصور يظهر تحت الصورة بعد الإجابة. الأيقونات من Phosphor. الأصوات والمقاطع ورسوم الاختلافات من إنتاج اللعبة.</p></section><//>`;
}

/* ── البطولات ── */
const tours = () => db.get('tours', []);
const saveT = t => {
  const L = tours().filter(x => x.id !== t.id);
  db.set('tours', [t, ...L].slice(0, 30));
  if (state.server) api('tournaments', { method: 'POST', body: t }).catch(() => {});
  update({});
};
export function Tours() {
  useApp();
  const L = tours();
  return html`<${Page} title="البطولات" actions=${html`<${Btn} kind="main" icon="plus" on=${() => go('newtour')}>بطولة جديدة<//>`}>${
    !L.length
      ? html`<${Empty} icon="trophy" title="ابدؤوا أول بطولة" text="أضيفوا من 3 إلى 16 فريق، والجدول ينرسم تلقائيًا إلى النهائي."><${Btn} kind="main" on=${() => go('newtour')}>بطولة جديدة<//><//>`
      : html`<ul class="hist">${L.map(t => {
          const s = tourStats(t),
            ch = t.teams.find(x => x.id === t.champion);
          return html`<li><button type="button" onClick=${() => go('tour', { id: t.id })}><b>${t.name}</b><small>${ch ? `البطل: ${ch.name}` : `${s.played} من ${s.total} مواجهات`}، ${t.teams.length} فرق</small></button></li>`;
        })}</ul>`
  }<//>`;
}
export function NewTour() {
  useApp();
  const [name, setName] = useState('بطولة العائلة'),
    [teams, setTeams] = useState(defTeams(4)),
    [format, setF] = useState('knockout'),
    [third, setThird] = useState(true),
    [mode, setMode] = useState('classic'),
    [rounds, setR] = useState(5),
    [cats, setCats] = useState([]);
  const n = teams.length,
    setN = k =>
      setTeams(
        Array.from({ length: k }, (_, i) => teams[i] || { name: defTeams(8)[i]?.name || `فريق ${i + 1}`, color: TEAM_COLORS[i % 8], players: [] }),
      );
  const make = () => {
    try {
      const t = createTournament({ name, teams, format: n >= 6 ? format : 'knockout', third, settings: { mode, rounds, cats } });
      saveT(t);
      play('win');
      go('tour', { id: t.id });
    } catch (e) {
      toast(e.message, true);
    }
  };
  return html`<${Page} title="بطولة جديدة" back="tours"><section class="block"><label class="field"><span>اسم البطولة</span><input value=${name} maxlength="40" onInput=${e => setName(e.target.value)}/></label><${Step} label="عدد الفرق" value=${n} min=${3} max=${16} on=${setN}/><div class="tedit two">${teams.map((t, i) => html`<div class="tcard" style=${`--c:${t.color}`}><button type="button" class="swatch" aria-label=${`لون ${t.name}`} onClick=${() => setTeams(teams.map((x, j) => (j === i ? { ...x, color: TEAM_COLORS[(TEAM_COLORS.indexOf(x.color) + 1) % 8] } : x)))}></button><input aria-label=${`اسم الفريق ${i + 1}`} value=${t.name} maxlength="24" onFocus=${e => e.target.select()} onInput=${e => setTeams(teams.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}/></div>`)}</div></section>
    <section class="block"><h2>النظام</h2>${
      n >= 6
        ? html`<${Seg} label="النظام" value=${format} options=${[
            ['knockout', 'خروج المغلوب'],
            ['groups', 'مجموعات ثم إقصاء'],
          ]} on=${setF}/>`
        : html`<p class="lead">خروج المغلوب. نظام المجموعات يحتاج 6 فرق على الأقل.</p>`
    }${n >= 4 && html`<${Switch} label="مباراة المركز الثالث" value=${third} on=${setThird}/>`}<h2>كل مواجهة</h2><${Seg} label="وضع المواجهة" value=${mode} options=${[
      ['classic', 'لوحة الفئات'],
      ['quick', 'سريعة'],
    ]} on=${setMode}/>${mode === 'classic' && html`<${Step} label="عدد الجولات" value=${rounds} min=${2} max=${15} on=${setR}/>`}</section>
    ${mode === 'classic' && html`<section class="block"><h2>الفئات (عشوائية لكل مواجهة إذا ما اخترتوا)</h2><${CatPicker} value=${cats} on=${setCats} max=${8}/></section>`}<div class="sticky"><${Btn} kind="main big" icon="trophy" on=${make}>ارسموا الجدول<//></div><//>`;
}
export function Tour() {
  const app = useApp(),
    T = tours().find(t => t.id === app.params.id);
  const [tab, setTab] = useState('fix');
  if (!T)
    return html`<${Page} title="البطولة" back="tours"><${Empty} icon="trophy" title="البطولة غير موجودة" text="يمكن انمسحت من هذا الجهاز."/><//>`;
  const nm = id => T.teams.find(t => t.id === id),
    nx = nextFixture(T),
    st = tourStats(T),
    ch = nm(T.champion);
  const playIt = f => {
    const a = nm(f.a),
      b = nm(f.b),
      S = T.settings,
      s = {
        ...blank(S.mode),
        title: `${T.name}: ${f.label}`,
        teams: [a, b].map(t => ({ name: t.name, color: t.color, players: t.players })),
        cats: S.mode === 'classic' ? (S.cats.length ? S.cats : randomCats(6)) : [],
        tournament: { id: T.id, fixture: f.id },
      };
    if (a.color === b.color) s.teams[1].color = TEAM_COLORS.find(c => c !== a.color);
    s.rules = { ...s.rules, rounds: S.mode === 'classic' ? S.rounds : 0, tie: f.group != null ? 'allow' : 'break' };
    startLocal(s, sum => finishFixture(sum));
  };
  const Fx = f => {
    const a = nm(f.a),
      b = nm(f.b);
    if (f.bye) return null;
    return html`<div class=${'fx' + (f.playedAt ? ' done' : '') + (nx?.id === f.id ? ' next' : '')} key=${f.id}>${[
      [a, f.sa, f.a],
      [b, f.sb, f.b],
    ].map(
      ([t, s, id]) =>
        html`<div class=${f.winner && f.winner === id ? 'w' : ''} style=${`--c:${t?.color || 'transparent'}`}><b>${t?.name || 'يتحدد لاحقًا'}</b><output>${f.playedAt ? n2(s) : ''}</output></div>`,
    )}${a && b && !f.playedAt && html`<button type="button" class="btn ${nx?.id === f.id ? 'main' : ''}" onClick=${() => playIt(f)}><${Icon} n="play"/><span>العبوها</span></button>`}</div>`;
  };
  const ko = T.fixtures.filter(f => f.ko != null),
    rounds = [...new Set(ko.map(f => f.ko))].map(r => ko.filter(f => f.ko === r && !f.third)),
    th = ko.find(f => f.third);
  const Tab = rows =>
    html`<div class="tscroll"><table><thead><tr><th>الفريق</th><th>لعب</th><th>فاز</th><th>تعادل</th><th>خسر</th><th>له</th><th>عليه</th><th>النقاط</th></tr></thead><tbody>${rows.map((r, i) => html`<tr class=${i < 2 && T.groups ? 'q' : ''}><td>${nm(r.id).name}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${n2(r.gf)}</td><td>${n2(r.ga)}</td><td><b>${r.pts}</b></td></tr>`)}</tbody></table></div>`;
  return html`<${Page} title=${T.name} back="tours" wide actions=${html`<button type="button" class="link" onClick=${async () => {
    if (await ask({ title: 'حذف البطولة؟', yes: 'احذفها', danger: true })) {
      db.set(
        'tours',
        tours().filter(x => x.id !== T.id),
      );
      go('tours');
    }
  }}>حذف</button>`}>
    ${ch && html`<div class="champ" style=${`--c:${ch.color}`}><${Icon} n="trophy" s=${48}/><div><small>بطل البطولة</small><b>${ch.name}</b></div></div>`}${nx && html`<div class="nextfx"><span>المواجهة القادمة (${nx.label})</span><b>${nm(nx.a).name} ضد ${nm(nx.b).name}</b><${Btn} kind="main" icon="play" on=${() => playIt(nx)}>ابدؤوها<//></div>`}
    <${Seg} label="عرض" value=${tab} options=${[
      ['fix', 'المواجهات'],
      ['table', 'الترتيب'],
      ['stats', 'الإحصائيات'],
    ]} on=${setTab}/>
    ${tab === 'fix' && html`${T.groups?.map((g, i) => html`<section class="block"><h2>${g.name}</h2><div class="fxgrid">${T.fixtures.filter(f => f.group === i).map(Fx)}</div></section>`)}${ko.length > 0 ? html`<div class="bracket">${rounds.map(r => html`<div class="bcol"><h3>${r[0].label}</h3>${r.map(Fx)}</div>`)}${th && html`<div class="bcol"><h3>${th.label}</h3>${Fx(th)}</div>`}</div>` : html`<p class="lead">أدوار الإقصاء تنرسم بعد نهاية المجموعات.</p>`}`}
    ${tab === 'table' && (T.groups ? T.groups.map((g, i) => html`<section class="block"><h2>${g.name}</h2>${Tab(table(T, i))}</section>`) : html`<section class="block"><h2>ترتيب الفرق</h2>${Tab(table(T))}</section>`)}
    ${tab === 'stats' && html`<div class="kpis"><div><b>${st.played}/${st.total}</b><span>مواجهات لُعبت</span></div><div><b>${n2(st.points)}</b><span>مجموع النقاط</span></div><div><b>${st.top ? n2(st.top.score) : '—'}</b><span>أعلى نتيجة${st.top ? `: ${nm(st.top.team).name}` : ''}</span></div><div><b>${st.close ? Math.abs(st.close.sa - st.close.sb) : '—'}</b><span>أقرب فارق${st.close ? `: ${nm(st.close.a).name} و${nm(st.close.b).name}` : ''}</span></div></div>`}<//>`;
}
export function finishFixture(sum) {
  const t = sum.tournament,
    T = t && tours().find(x => x.id === t.id);
  if (!T) return;
  const f = T.fixtures.find(x => x.id === t.fixture);
  if (!f || f.playedAt) return;
  const [a, b] = sum.teams,
    w = sum.winner === a.id ? f.a : sum.winner === b.id ? f.b : null;
  try {
    saveT(
      record(T, f.id, { sa: a.score, sb: b.score, winner: w || (f.ko != null ? (a.correct >= b.correct ? f.a : f.b) : undefined), matchId: sum.id }),
    );
  } catch (e) {
    toast(e.message, true);
  }
}
