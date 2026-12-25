import {
  html,
  useState,
  useEffect,
  useRef,
  useApp,
  state,
  Icon,
  Btn,
  Logo,
  play,
  toast,
  ask,
  go,
  update,
  db,
  n2,
  mmss,
  copy,
  Switch,
  setPref,
} from './lib.js';
import { TYPES, LIFELINES, PLANY, SEGMENTS, JUDGED, APP } from '../shared/config.js';
import { sceneSVG, SCENES } from '../shared/scenes.js';

const LET = 'أبجدهوز';
/** هل يحق لهذا الجهاز تنفيذ الإجراء؟ (الخادم يتحقق مرة ثانية) */
export function can(v, type, line) {
  const w = v.who,
    c = v.cur;
  if (w.role === 'device') return true;
  const host = w.role === 'host';
  if (host && v.hostMode === 'presenter') return true;
  const mine = w.team && c && w.team === c.team;
  if (w.cap === false && ['pick', 'answer', 'tap', 'hint', 'line', 'judge'].includes(type)) return false; // للكابتن
  if (type === 'pick') return !!w.team && w.team === v.turn;
  if (type === 'start') return host || (mine && (w.cap !== false || w.pid === c.actor));
  if (['answer', 'tap', 'hint'].includes(type)) return c?.race ? c.race.includes(w.team) && !c.out.includes(w.team) : c?.simul ? !!w.team : mine;
  if (type === 'line') return LIFELINES[line].side === 'other' ? !!w.team && !mine : mine;
  if (type === 'judge') return !!c && c.canJudge;
  return host;
}
/** اسم كابتن الفريق (أونلاين فقط) */
const capOf = (v, id) => T(v, id).players?.find(p => p.id === v.caps?.[id])?.name;
const T = (v, id) => v.teams.find(t => t.id === id) || { name: '', color: '#666' };

export function useClock(m, on = true) {
  const [, f] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => f(n => n + 1), 100);
    return () => clearInterval(t);
  }, [on, m]);
  return m.now();
}

/* ── شريط الفرق ── */
function Teams({ v }) {
  const act = v.phase === 'question' || v.phase === 'reveal' ? (v.cur?.simul ? null : v.cur?.team) : v.phase === 'board' ? v.turn : null,
    many = v.teams.length > 4;
  return html`<div class=${'teams n' + Math.min(v.teams.length, 5) + (many ? ' many' : '')}>${v.teams.map(t => {
    const d = v.phase === 'reveal' ? v.cur.result?.deltas?.[t.id] : 0;
    return html`<div key=${t.id} class=${'team' + (t.id === act ? ' act' : v.cur?.simul ? ' on' : '')} style=${`--c:${t.color}`}><div class="tn"><b>${t.name}</b>${v.who.team === t.id && html`<i class="me">فريقك</i>`}</div><${Score} n=${t.score}/>${d ? html`<em class=${d > 0 ? 'up' : 'dn'} key=${v.cur.n + 'd'}>${d > 0 ? '+' : '−'}${Math.abs(d)}</em>` : null}
      ${t.players.length > 0 && !many && html`<small class="pl">${t.players.map((p, i) => html`${i ? '، ' : ''}${v.caps?.[t.id] === p.id && t.players.length > 1 ? html`<b class="cap"><${Icon} n="star" s=${12}/>${p.name}</b>` : p.name}`)}</small>`}</div>`;
  })}</div>`;
}
function Score({ n }) {
  const [x, set] = useState(n),
    r = useRef(n);
  useEffect(() => {
    const a = r.current;
    let t0;
    r.current = n;
    if (a === n || document.documentElement.dataset.fx === 'off') {
      set(n);
      return;
    }
    let id;
    const f = t => {
      t0 ??= t;
      const k = Math.min(1, (t - t0) / 600);
      set(Math.round(a + (n - a) * (1 - (1 - k) ** 3)));
      if (k < 1) id = requestAnimationFrame(f);
    };
    id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }, [n]);
  return html`<output class="score">${n2(x)}</output>`;
}

/* ── اللوحة ── */
function Board({ v, m }) {
  const mine = can(v, 'pick'),
    t = T(v, v.turn),
    R = m.room, // فريق ما عنده أحد متصل: يتجاوزه المقدم، وفي الوضع التلقائي يتجاوزه الخادم
    away = R && R.members.some(x => x.team) && !R.members.some(x => x.team === v.turn && x.on);
  return html`<section class="boardwrap"><div class="turnline" style=${`--c:${t.color}`}><b>${t.name}</b><span>${mine ? 'اختاروا الفئة والقيمة' : v.who.team === v.turn ? `الاختيار عند الكابتن ${capOf(v, v.turn) || ''}` : 'يختارون السؤال'}</span></div>${away && html`<div class="offline soft"><span>${t.name} غير متصلين${v.hostMode === 'auto' ? '، ويتجاوزهم الدور بعد شوي' : ''}</span>${can(v, 'skipTurn') && html`<${Btn} on=${() => m.send({ type: 'skipTurn' })}>تجاوز دورهم<//>`}</div>`}
    <div class="board" style=${`--n:${v.cats.length}`}>${v.cats.map(
      c =>
        html`<div class="col" key=${c.id} style=${`--k:${c.color}`}><div class="cat">${c.image ? html`<img src=${c.image} alt=""/>` : html`<${Icon} n=${c.icon} s=${30}/>`}<b>${c.name}</b></div><div class="cells">${v.board[
          c.id
        ].map((x, i) =>
          x.off
            ? null
            : html`<button type="button" class=${'seed' + (x.done ? ' used' : '')} style=${x.by ? `--by:${T(v, x.by).color}` : ''} disabled=${x.done || !mine} aria-label=${`${c.name} ${x.value} نقطة${x.done ? '، انلعب' : ''}`} onClick=${() => {
                play('pick');
                m.send({ type: 'pick', cat: c.id, i });
              }}><span>${x.value}</span></button>`,
        )}</div></div>`,
    )}</div></section>`;
}

/* ── المؤقت ── */
function Timer({ v, m }) {
  const c = v.cur,
    run = !!c.endsAt,
    now = useClock(m, run || c.stage === 'show'),
    last = useRef(null);
  const ms = c.stage === 'show' ? c.showEnds - now : c.left != null ? c.left : c.endsAt ? c.endsAt - now : c.stage === 'ready' ? c.time * 1000 : 0,
    s = Math.max(0, Math.ceil(ms / 1000)),
    k = Math.max(0, Math.min(1, ms / (c.time * 1000)));
  useEffect(() => {
    if (run && s !== last.current && s <= 5 && s > 0) play(s <= 3 ? 'last' : 'tick');
    last.current = s;
  }, [s, run]);
  return html`<div class=${'timer' + (s <= 5 && run ? ' hot' : '') + (c.left != null ? ' paused' : '')} role="timer" aria-label=${s + ' ثانية'} style=${`--k:${k}`}><b>${c.timeUp ? 0 : s}</b><small>${c.left != null ? 'متوقف' : c.stage === 'show' ? 'احفظوا' : c.stage === 'ready' ? 'جاهزين؟' : s > 2 && s < 11 ? 'ثوانٍ' : 'ثانية'}</small></div>`;
}

/* ── الوسائط ── */
function Media({ c, v }) {
  const m = c.media,
    ref = useRef(),
    [st, set] = useState(''),
    // لو فيه شاشة عرض، المقطع يشتغل عليها وحدها بدل ما تصدر كل الجوالات صوتًا متداخلًا
    quiet = v.who.role !== 'screen' && v.who.role !== 'device' && !!state.room?.room?.screen;
  useEffect(() => {
    if (!ref.current || c.stage === 'done' || quiet) return;
    const p = ref.current.play?.();
    p?.catch?.(() => set('blocked'));
  }, [c.id]);
  useEffect(() => {
    if (c.stage === 'done' && m?.kind === 'audio') ref.current?.pause();
  }, [c.stage]);
  // شبكة ضعيفة أو خادم يصحى: نعيد تحميل الصورة تلقائيًا قبل ما نقول إنها ما ظهرت
  const [tries, setTries] = useState(0),
    later = useRef();
  useEffect(() => () => clearTimeout(later.current), []);
  const retry = () => {
    if (tries >= 2) set('err');
    if (tries < 6) later.current = setTimeout(() => setTries(tries + 1), 700 * (tries + 1));
  };
  if (!m) return null;
  const again = () => {
    ref.current.currentTime = 0;
    ref.current
      .play()
      .then(() => set(''))
      .catch(() => toast('ما اشتغل المقطع على هذا الجهاز', true));
  };
  if (m.kind === 'image' || m.kind === 'map')
    return html`<figure class=${'media ' + m.kind}><img src=${m.src + (tries ? '?r=' + tries : '')} alt="صورة السؤال" onLoad=${() => set('')} onError=${retry}/>${st === 'err' && html`<p>ما ظهرت الصورة. تخطّوا السؤال من خيارات المقدم.</p>`}${m.credit && c.stage === 'done' && html`<figcaption>${m.credit}</figcaption>`}</figure>`;
  if (m.kind === 'symbols') return html`<div class="media symbols" aria-label="رموز الشخصية">${m.items.map(x => html`<span>${x}</span>`)}</div>`;
  const label = st === 'blocked' || (quiet && !st) ? 'شغّلوا المقطع' : 'إعادة المقطع';
  if (m.kind === 'audio')
    return html`<div class="media audio"><audio ref=${ref} src=${m.src} preload="auto" onPlay=${() => set('on')} onPause=${() => set('')} onEnded=${() => set('')}></audio><div class=${'wave' + (st === 'on' ? ' on' : '')}>${Array.from({ length: 24 }, (_, i) => html`<i style=${`--i:${i}`}></i>`)}</div><${Btn} icon="play" on=${again}>${label}<//></div>`;
  if (m.kind === 'video')
    return html`<div class="media video"><video ref=${ref} src=${m.src} playsinline preload="auto" muted onEnded=${() => set('end')}></video><${Btn} icon="play" on=${again}>${label}<//></div>`;
  return null;
}

/* ── أنواع الإجابة ── */
function Choices({ v, m, c }) {
  const ok = can(v, 'answer') && c.stage === 'ask' && !c.timeUp && v.phase === 'question',
    w = v.who,
    mine = c.simul && c.answers?.[w.team],
    ask = v.phase === 'question';
  const [sent, setSent] = useState(null);
  useEffect(() => setSent(null), [c.n, c.id, v.phase]);
  const [asT, setAs] = useState(null);
  const pickTeam = (c.race || c.simul) && w.role === 'device';
  return html`${pickTeam && v.phase === 'question' && html`<div class="astrip"><span>مين جاوب؟</span>${v.teams.filter(t => !c.race || (c.race.includes(t.id) && !c.out.includes(t.id))).map(t => html`<button type="button" class=${asT === t.id ? 'on' : ''} style=${`--c:${t.color}`} onClick=${() => setAs(t.id)}>${t.name}</button>`)}</div>`}
  <div class=${'choices n' + c.opts.length}>${c.opts.map(
    (o, i) =>
      html`<button type="button" key=${i} class=${'opt' + (o.gone ? ' gone' : '') + (o.ok ? ' ok' : '') + ((ask ? (mine ? mine.i === i : sent === i) : o.ok && mine?.i === i) ? ' mine' : '') + (!ask && !o.ok && (c.typed === o.t || mine?.i === i) ? ' no' : '')} aria-pressed=${ask && !pickTeam ? (mine ? mine.i === i : sent === i) : undefined} disabled=${!ok || o.gone || !!mine || (sent !== null && !pickTeam) || (pickTeam && !asT)} onClick=${async () => {
        play('tap');
        if (!pickTeam) setSent(i);
        await m.send({ type: 'answer', value: i, team: asT || undefined });
        setTimeout(() => setSent(null), 350);
      }}><i>${LET[i]}</i><span>${o.t}</span>${o.ok ? html`<${Icon} n="check"/>` : !ask && mine?.i === i ? html`<${Icon} n="x"/>` : ''}</button>`,
  )}</div>
  ${c.simul && html`<p class="hintline">${v.phase === 'question' ? `جاوب ${Object.keys(c.answers || {}).length} من ${v.teams.length}` : ''}</p>`}`;
}
function Typed({ v, m, c }) {
  const [x, set] = useState(''),
    ok = can(v, 'answer') && c.stage === 'ask' && !c.timeUp && v.phase === 'question',
    dev = v.who.role === 'device' || (v.who.role === 'host' && v.hostMode === 'presenter'),
    [open, setOpen] = useState(!dev);
  useEffect(() => {
    set('');
  }, [c.n, c.team]);
  const [asT, setAs] = useState(null);
  if (!ok)
    return c.typed && v.phase === 'question' ? html`<p class="typed">كتبوا: <b>${c.typed}</b>${c.pending ? '، بانتظار حكم المقدم' : ''}</p>` : null;
  if (!open)
    return html`<div class="typedrow"><button type="button" class="link" onClick=${() => setOpen(true)}>اكتب الإجابة ويصححها النظام</button>${c.typed && html`<p class="typed">كتبوا: <b>${c.typed}</b></p>`}</div>`;
  return html`<form class="answer" onSubmit=${e => {
    e.preventDefault();
    if (x.trim()) {
      play('tap');
      m.send({ type: 'answer', value: x, team: asT || (c.race && v.who.role === 'device' ? c.race.find(t => !c.out.includes(t)) : undefined) });
    }
  }}>
    ${c.race && v.who.role === 'device' && html`<div class="astrip"><span>مين جاوب؟</span>${v.teams.filter(t => c.race.includes(t.id) && !c.out.includes(t.id)).map(t => html`<button type="button" class=${asT === t.id ? 'on' : ''} style=${`--c:${t.color}`} onClick=${() => setAs(t.id)}>${t.name}</button>`)}</div>`}
    <div class="inrow"><input value=${x} onInput=${e => set(e.target.value)} placeholder="اكتبوا إجابتكم" enterkeyhint="send" autocomplete="off" autocorrect="off" aria-label="الإجابة"/><button class="btn main" type="submit">أرسل</button></div>
    ${c.typed && html`<p class="typed">«${c.typed}» ${c.pending ? 'وصلت للمقدم، بانتظار حكمه' : `غير صحيحة، باقي ${Math.max(0, v.rules.typedTries - c.tries)} محاولات`}</p>`}</form>`;
}
function Order({ v, m, c }) {
  const [sel, set] = useState([]),
    ok = can(v, 'answer') && c.stage === 'ask' && !c.timeUp && v.phase === 'question';
  useEffect(() => set([]), [c.n]);
  if (v.phase === 'reveal')
    return html`<ol class="order done">${c.order.map((t, i) => html`<li class=${c.typed ? (c.typed[i] === i ? 'ok' : 'no') : ''}><b>${i + 1}</b><span>${t}</span></li>`)}</ol>`;
  return html`<div class="order">${c.items.map(it => {
    const k = sel.indexOf(it.i);
    return html`<button type="button" key=${it.i} class=${k >= 0 ? 'on' : ''} disabled=${!ok} onClick=${() => {
      play('tap');
      set(k >= 0 ? sel.filter(x => x !== it.i) : [...sel, it.i]);
    }}><b>${k >= 0 ? k + 1 : ''}</b><span>${it.t}</span></button>`;
  })}</div>
    ${ok && html`<div class="row"><${Btn} kind="main" icon="check" disabled=${sel.length !== c.items.length} on=${() => m.send({ type: 'answer', value: sel })}>اعتمدوا الترتيب<//><${Btn} disabled=${!sel.length} on=${() => set([])}>من جديد<//></div>`}`;
}
function Diff({ v, m, c }) {
  const ok = can(v, 'tap') && c.stage === 'ask' && !c.timeUp && v.phase === 'question',
    d = c.data,
    n = d.diffs.length,
    over = v.phase === 'reveal';
  const tap = e => {
    if (!ok) return;
    const r = e.currentTarget.getBoundingClientRect();
    play('tap');
    m.send({ type: 'tap', x: ((e.clientX - r.left) / r.width) * 400, y: ((e.clientY - r.top) / r.height) * 300 });
  };
  const rings = (over ? d.diffs : c.found).map(k => {
    const it = SCENES[d.scene].items[k],
      f = c.found.includes(k);
    return html`<i class=${'ring' + (f ? '' : ' miss')} style=${`left:${it.x / 4}%;top:${it.y / 3}%;width:${it.r / 2}%`}></i>`;
  });
  return html`<div class="diff">${[[], d.diffs].map(ch => html`<div class="scene" onPointerDown=${tap}><div dangerouslySetInnerHTML=${{ __html: sceneSVG(d.scene, ch) }}></div>${rings}</div>`)}</div><p class="hintline big">لقيتوا ${c.found.length} من ${n}</p>`;
}
function Speed({ v, m, c }) {
  const ok = can(v, 'answer') && c.stage === 'ask' && !c.timeUp && v.phase === 'question',
    d = c.data,
    N = d.size,
    over = v.phase === 'reveal';
  return html`<div class="grid" style=${`--n:${N}`}>${Array.from({ length: N * N }, (_, i) => {
    const odd = i === c.odd,
      st = d.kind === 'shade' ? `background:hsl(${d.hue} 62% ${46 + (odd ? d.delta : 0)}%)` : '';
    return html`<button type="button" aria-label=${'خانة ' + (i + 1)} style=${st} class=${over && odd ? 'odd' : ''} disabled=${!ok} onPointerDown=${() => ok && m.send({ type: 'answer', value: i })}>${d.kind === 'char' ? (odd ? d.b : d.a) : ''}</button>`;
  })}</div>${c.tries > 0 && v.phase === 'question' && html`<p class="hintline">غلط، باقي لكم محاولة</p>`}`;
}
const Memory = ({ c }) =>
  c.data
    ? html`<div class="memory" style=${`--n:${Math.min(5, Math.ceil(Math.sqrt(c.data.grid.length)) + 1)}`}>${c.data.grid.map(x => html`<span>${x}</span>`)}</div>`
    : null;

/* ── وسائل المساعدة ── */
function Lines({ v, m, c }) {
  if (v.mode === 'quick' || c.kind || c.simul || v.phase !== 'question') return null;
  const w = v.who,
    owner = T(v, c.team),
    full = w.role === 'device' || (w.role === 'host' && v.hostMode === 'presenter'),
    foe = v.teams.filter(t => t.id !== c.team);
  const items = Object.entries(LIFELINES).flatMap(([k, L]) => {
    if (L.side === 'own') return full || w.team === c.team || w.role === 'screen' ? [[k, L, owner]] : [];
    if (full || w.role === 'screen') return foe.slice(0, 1).map(t => [k, L, t]);
    return w.team && w.team !== c.team ? [[k, L, T(v, w.team)]] : [];
  });
  if (c.stolen) return null;
  if (!items.length) return null;
  return html`<div class="lines" aria-label="وسائل المساعدة">${items.map(([k, L, t]) => {
    const left = t.lifelines[k] || 0,
      used = c.lines.some(x => x.line === k && x.team === t.id),
      maxed = L.side === 'own' && c.lines.filter(x => x.team === t.id).length >= v.rules.lifelinesPerQuestion,
      off = !left || used || maxed || c.timeUp || c.stage === 'show' || (L.side === 'own' && c.locked) || !can(v, 'line', k);
    return html`<button type="button" class=${'line' + (used ? ' used' : '') + (left ? '' : ' none')} style=${`--c:${t.color}`} disabled=${off} title=${L.desc} onClick=${async () => {
      if (['pass', 'swap', 'planY', 'lock'].includes(k) && !(await ask({ title: `${L.name}؟`, text: L.desc, yes: 'استخدموها' }))) return;
      play('line');
      m.send({ type: 'line', line: k, team: t.id });
    }}><${Icon} n=${L.icon} s=${24}/><b>${L.name}</b><small>${left ? (L.side === 'other' ? t.name : left > 1 ? `باقي ${left}` : 'متاحة') : 'خلصت'}</small></button>`;
  })}</div>`;
}
function Tags({ v, c }) {
  const g = [];
  const amt = c.plan && c.plan.amount;
  if (c.surprise) g.push(['sparkle', 'سؤال مفاجأة، نقاطه مضاعفة', 'good']);
  if (c.kind === 'tie') g.push(['flag-checkered', 'سؤال فاصل: أول فريق يجاوب صح يفوز', 'good']);
  if (c.stolen) g.push(['hand-tap', `فرصة ${T(v, c.team).name} بعد خطأ ${T(v, c.firstWrong).name}`, 'warn']);
  if (c.passed) g.push(['gift', `${T(v, c.passed).name} حوّلوا السؤال، ولو ما جاوبتوا تنخصم عليكم`, 'warn']);
  if (c.doubled) g.push(['coins', 'دبلها: النقاط مضاعفة', 'good']);
  if (c.locked) g.push(['lock-key', 'الوسائل مقفلة في هذا السؤال', 'bad']);
  if (c.google) g.push(['magnifying-glass', 'البحث في الإنترنت مسموح الآن', 'good']);
  if (c.plan) g.push(['shuffle', `الخطة ي: ${c.plan.text}${amt && typeof amt === 'number' ? ` (${amt})` : ''}`, c.plan.good ? 'good' : 'bad']);
  if (c.letter) g.push(['question', `أول حرف: ${c.letter}`, 'good']);
  return g.length
    ? html`<div class="tags">${g.map(([i, t, k]) => html`<span key=${t} class=${'tag ' + k}><${Icon} n=${i} s=${18}/>${t}</span>`)}</div>`
    : null;
}

/* ── شاشة السؤال والنتيجة ── */
function Question({ v, m }) {
  const c = v.cur,
    ty = TYPES[c.type],
    cat = v.cats.find(x => x.id === c.cat) || state.cats.find(x => x.id === c.cat) || {},
    w = v.who,
    full = w.role === 'device' || (w.role === 'host' && v.hostMode === 'presenter'),
    over = v.phase === 'reveal';
  const [peek, setPeek] = useState(false);
  useEffect(() => setPeek(false), [c.n, c.id, v.phase]);
  const secret = !over && c.answer && c.type === 'mime',
    auto = !over && c.answer && (c.canJudge || c.isActor),
    team = T(v, c.team),
    long = (c.q || '').length > 70,
    judged = JUDGED.has(c.type);
  const press = { onClick: () => setPeek(!peek) };
  return html`<section class=${'question' + (over ? ' over' : '')} style=${`--k:${cat.color || '#444'}`}>
    <div class="qhead"><div class="qcat"><${Icon} n=${cat.icon || 'question'} s=${26}/><span><b>${cat.name}</b><small>${ty.name}</small></span></div>${!over && html`<${Timer} v=${v} m=${m}/>`}<div class="worth"><b>${c.worth}</b><small>نقطة</small></div></div>
    <${Tags} v=${v} c=${c}/>
    <div class=${'qbody' + (c.opts && c.media ? ' pic' : '')}>
      ${c.stage === 'show' && html`<p class="how">${ty.how}</p>`}
      ${c.q && html`<h2 class=${'qtext' + (long ? ' long' : '')}>${c.q}</h2>`}
      ${c.stage === 'ready' && html`<p class="how">${ty.how}</p>`}
      <${Media} key=${c.id} c=${c} v=${v}/>
      ${c.hints && html`<ol class="hints">${c.hints.map((h, i) => html`<li key=${i}>${h}</li>`)}</ol>${!over && can(v, 'hint') && c.hints.length < c.hintsTotal && c.stage === 'ask' && html`<${Btn} icon="stairs" disabled=${c.timeUp} on=${() => m.send({ type: 'hint' })}>تلميح ثاني (${Math.round(v.rules.hintCost * 100)}% أقل)<//>`}`}
      ${c.type === 'memory' && html`<${Memory} c=${c}/>`}
      ${c.opts && c.stage !== 'show' ? html`<${Choices} v=${v} m=${m} c=${c}/>` : null}
      ${c.type === 'order' && html`<${Order} v=${v} m=${m} c=${c}/>`}${c.type === 'diff' && html`<${Diff} v=${v} m=${m} c=${c}/>`}${c.type === 'speed' && html`<${Speed} v=${v} m=${m} c=${c}/>`}
      ${c.type === 'team' && c.stage !== 'ready' && html`<div class="count"><output>${c.count}</output><span>من ${c.data.target}</span></div>`}
      ${secret && full && html`<div class="secret">${peek ? html`<b>${c.answer}</b>` : html`<span>الكلمة للممثل فقط. خلّوا الباقين يلفّون.</span>`}<${Btn} icon="eye" ...${{ on: press.onClick }}>${peek ? 'إخفاء' : 'أظهر الكلمة للممثل'}<//></div>`}
      ${auto && html`<div class="secret"><span>${c.isActor ? 'مثّل هذه بدون كلام:' : 'أنتم الحكم. الإجابة:'}</span><b>${c.answer}</b></div>`}
      ${c.type === 'mime' && c.actor && !c.isActor && !over && html`<p class="how">يمثّل: ${team.players.find(p => p.id === c.actor)?.name || ''}</p>`}
      ${!c.opts && !judged && !['order', 'diff', 'speed'].includes(c.type) && c.stage === 'ask' && html`<${Typed} v=${v} m=${m} c=${c}/>`}
      ${over && html`<${Reveal} v=${v} m=${m} c=${c}/>`}
      ${c.timeUp && !over && html`<p class="timeup">انتهى الوقت</p>`}
    </div>
    ${!over && html`<${Controls} v=${v} m=${m} c=${c} full=${full} peek=${peek} press=${press} secret=${secret}/>`}
    <${Lines} v=${v} m=${m} c=${c}/>
  </section>`;
}
function Controls({ v, m, c, full, peek, press, secret }) {
  const j = can(v, 'judge'),
    team = T(v, c.team),
    judged = JUDGED.has(c.type),
    autoOnly = ['diff', 'speed', 'order'].includes(c.type) || c.simul;
  const skip =
    can(v, 'skip') &&
    html`<button type="button" class="iconbtn" aria-label="تخطي السؤال" title="تخطي السؤال" onClick=${async () => (await ask({ title: 'تخطي السؤال؟', text: 'ينكشف الجواب بدون نقاط لأحد.', yes: 'تخطي' })) && m.send({ type: 'skip' })}><${Icon} n="fast-forward"/></button>`;
  if (c.stage === 'ready')
    return can(v, 'start')
      ? html`<div class="controls"><${Btn} kind="main big" icon="play" on=${() => {
          play('start');
          m.send({ type: 'start' });
        }}>${c.type === 'mime' ? 'الممثل جاهز، ابدأ' : 'ابدؤوا الوقت'}<//>${skip && html`<div class="tools">${skip}</div>`}</div>`
      : html`<p class="hintline">بانتظار ${team.name}</p>`;
  if (c.stage === 'show') return null;
  const out = [];
  if (c.type === 'team' && j)
    out.push(
      html`<${Btn} kind="main big" icon="plus" on=${() => {
        play('tap');
        m.send({ type: 'count' });
      }}>إجابة صحيحة<//><${Btn} icon="minus" on=${() => m.send({ type: 'count', d: -1 })}>تراجع<//><${Btn} icon="flag-checkered" on=${() => m.send({ type: 'judge', ok: false })}>انتهى التحدي<//>`,
    );
  else if (j && !autoOnly && (!c.opts || c.timeUp)) {
    if (full && !judged)
      out.push(
        html`<button type="button" class=${'btn peek' + (peek ? ' on' : '')} ...${press}><${Icon} n="eye"/><span>${peek ? c.answer : 'أظهر الإجابة'}</span></button>`,
      );
    if (c.race) {
      v.teams
        .filter(t => c.race.includes(t.id))
        .forEach(t =>
          out.push(html`<${Btn} kind="right" icon="check" on=${() => m.send({ type: 'judge', ok: true, team: t.id })}>${t.name} جاوب صح<//>`),
        );
      out.push(html`<${Btn} kind="wrong" icon="x" on=${() => m.send({ type: 'judge', ok: false })}>ما أحد جاوب<//>`);
    } else
      out.push(
        html`<${Btn} kind="right" icon="check" on=${() => m.send({ type: 'judge', ok: true })}>صح<//><${Btn} kind="wrong" icon="x" on=${() => m.send({ type: 'judge', ok: false })}>خطأ<//>`,
      );
  }
  const w = v.who;
  if (!out.length && w.team && !can(v, 'answer'))
    out.push(
      html`<p class="hintline">${w.cap === false && (c.simul || c.race?.includes(w.team) || c.team === w.team) ? `الإجابة عند الكابتن ${capOf(v, w.team) || ''}، شاركوا رأيكم` : `السؤال عند ${team.name || 'الخصم'}`}</p>`,
    );
  const tools =
    can(v, 'pause') &&
    html`<div class="tools">${c.left != null ? html`<button type="button" class="iconbtn" aria-label="استئناف" title="استئناف" onClick=${() => m.send({ type: 'resume' })}><${Icon} n="play"/></button>` : html`<button type="button" class="iconbtn" aria-label="إيقاف المؤقت" title="إيقاف المؤقت" disabled=${!c.endsAt || c.timeUp} onClick=${() => m.send({ type: 'pause' })}><${Icon} n="pause"/></button>`}<button type="button" class="iconbtn" aria-label="زد 15 ثانية" title="زد 15 ثانية" disabled=${c.simul} onClick=${() => m.send({ type: 'extend' })}><${Icon} n="timer"/></button>${skip}</div>`;
  return html`<div class="controls">${out}${tools}</div>`;
}
function Reveal({ v, m, c }) {
  const r = c.result,
    t = r.team && T(v, r.team),
    d = r.team ? r.deltas[r.team] || 0 : 0,
    now = useClock(m, v.hostMode === 'auto'),
    left = Math.max(0, Math.ceil((c.revealAt + v.rules.revealTime * 1000 - now) / 1000));
  const showA = !['order', 'diff', 'speed'].includes(c.type) && !(c.opts && c.type !== 'image');
  return html`<div class=${'reveal ' + (r.ok ? 'good' : 'bad')} style=${t ? `--c:${t.color}` : ''}>
    <p class="verdict">${r.simul ? (r.ok ? 'نتيجة السباق' : 'ما أحد جاوب صح') : r.by === 'skip' ? 'تخطيتوا السؤال' : r.ok ? html`${t.name} <b dir="ltr">+${d}</b>` : r.by === 'time' ? 'انتهى الوقت' : r.team ? html`${t.name} ما جاوبوا صح ${d ? html`<b dir="ltr">−${Math.abs(d)}</b>` : ''}` : 'ما أحد جاوب صح'}${r.ok && r.ratio < 1 ? html` <small>(نقاط جزئية)</small>` : ''}</p>
    ${
      r.simul &&
      html`<ul class="simres">${v.teams.map(t => {
        const a = c.answers[t.id];
        return html`<li style=${`--c:${t.color}`} class=${a?.ok ? 'ok' : 'no'}><${Icon} n=${a?.ok ? 'check' : 'x'} s=${18}/><b>${t.name}</b><span>${a?.ok ? `+${r.deltas[t.id]}` : a ? 'خطأ' : 'ما جاوبوا'}</span></li>`;
      })}</ul>`
    }
    ${showA && html`<p class="ans"><small>الإجابة</small><b>${c.answer}</b></p>`}${c.note && html`<p class="note">${c.note}</p>`}
    <div class="row center">${
      can(v, 'next')
        ? html`<${Btn} kind="main big" icon="arrow-left" autofocus on=${() => {
            play('turn');
            m.send({ type: 'next' });
          }}>${c.kind === 'tie' ? 'النتيجة' : v.mode === 'classic' ? 'الدور التالي' : 'السؤال التالي'}<//>`
        : v.hostMode === 'presenter' && html`<p class="hintline">بانتظار المقدم</p>`
    }${v.hostMode === 'auto' && html`<p class="hintline">يكمل تلقائيًا خلال ${left}</p>`}</div></div>`;
}

/* ── النهاية ── */
export function Over({ v, onAgain, onHome, extra }) {
  const rank = [...v.teams].sort((a, b) => b.score - a.score),
    win = v.winner && T(v, v.winner),
    mine = v.who.team;
  const lines = {};
  v.log.forEach(e => {
    if (e.k === 'line') lines[e.team] = (lines[e.team] || 0) + 1;
  });
  useEffect(() => {
    play(mine && win && mine !== v.winner ? 'lose' : 'win');
  }, []);
  const text = `${APP.name}: ${win ? `فاز ${win.name}` : 'تعادل'}\n` + rank.map((t, i) => `${i + 1}. ${t.name}: ${t.score}`).join('\n');
  return html`<section class="overscreen" style=${win ? `--c:${win.color}` : ''}>${win && html`<div class="fall" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => html`<i style=${`--x:${(i * 37) % 100};--d:${((i * 13) % 30) / 10};--s:${0.6 + (i % 5) / 6}`}></i>`)}</div>`}
    <div class="winner"><${Icon} n=${win ? 'trophy' : 'users'} s=${64}/><h1>${win ? win.name : 'تعادل'}</h1><p>${win ? 'فازوا بالمباراة' : 'النقاط متساوية'}</p></div>
    <ol class="rank">${rank.map(t => html`<li style=${`--c:${t.color}`}><b>${t.name}</b><span>${t.correct} صح، ${t.wrong} خطأ${lines[t.id] ? `، ${lines[t.id] === 1 ? 'وسيلة واحدة' : lines[t.id] === 2 ? 'وسيلتان' : lines[t.id] + ' وسائل'}` : ''}</span><output>${n2(t.score)}</output></li>`)}</ol>
    <div class="row center">${extra}${onAgain && html`<${Btn} kind="main big" icon="arrows-clockwise" on=${onAgain}>مباراة ثانية بنفس الفرق<//>`}<${Btn} icon="copy" on=${() => copy(text)}>انسخ النتيجة<//><a class="btn" target="_blank" rel="noopener" href=${'https://wa.me/?text=' + encodeURIComponent(text)}><${Icon} n="whatsapp-logo"/><span>واتساب</span></a><${Btn} icon="house" on=${onHome}>الرئيسية<//></div></section>`;
}

/* ── السجل المباشر وأدوات المقدم ── */
export function describe(v, e) {
  const t = e.team && T(v, e.team).name,
    sg = n => (n > 0 ? '+' : '−') + Math.abs(n);
  switch (e.k) {
    case 'open':
      return `${t}: سؤال ${state.cats.find(c => c.id === e.cat)?.name || ''} بقيمة ${e.value}`;
    case 'answer':
      return `${t}: ${e.ok ? 'إجابة صحيحة' : 'إجابة خاطئة'}${e.delta ? ` (${sg(e.delta)})` : ''}${e.stolen ? '، فرصة الخصم' : ''}`;
    case 'line':
      return `${t} استخدموا «${LIFELINES[e.line].name}»${e.info?.text ? `: ${e.info.text}` : ''}`;
    case 'adjust':
      return `تعديل نقاط ${t} (${sg(e.delta)})`;
    case 'skip':
      return 'تخطي السؤال';
    case 'hint':
      return `${t} طلبوا تلميح`;
    case 'turn':
      return `انتقل الدور من ${T(v, e.from).name} إلى ${t}`;
    case 'start':
      return 'بدأت المباراة';
    case 'end':
      return 'انتهت المباراة';
  }
  return '';
}
/** إدارة الحاضرين من منشئ الغرفة أثناء اللعب */
function People({ m }) {
  const R = m.room;
  return html`<h3>الحاضرون</h3><${Switch} label="أقفل الغرفة على الجدد" value=${R.locked} on=${x => m.lobby('lock', { on: x })}/><ul class="people">${R.members.map(
    p =>
      html`<li key=${p.pid} class=${p.on ? '' : 'off'}><span>${p.name}${p.on ? '' : ' (غير متصل)'}</span>${p.role === 'player' || p.team ? html`<select aria-label=${'فريق ' + p.name} value=${p.team} onChange=${e => m.lobby('move', { pid: p.pid, team: e.target.value })}>${R.teams.map(t => html`<option value=${t.id} selected=${t.id === p.team}>${t.name}</option>`)}</select>` : html`<small>${{ host: 'المقدم', screen: 'شاشة', viewer: 'مشاهد' }[p.role]}</small>`}${p.team && (R.caps?.[p.team] === p.pid ? html`<small class="capt">كابتن</small>` : html`<button type="button" class="link" onClick=${() => m.lobby('captain', { pid: p.pid })}>خله كابتن</button>`)}${p.pid !== R.me.pid && html`<button type="button" class="link" onClick=${async () => (await ask({ title: `إخراج ${p.name}؟`, text: 'ما يقدر يرجع إلا إذا فتحت قفل الغرفة وأعدت دعوته.', yes: 'أخرجه', danger: true })) && m.lobby('kick', { pid: p.pid })}>إخراج</button>`}</li>`,
  )}</ul>`;
}
function Menu({ v, m, close, exit }) {
  const host = can(v, 'adjust'),
    [n, setN] = useState(50);
  return html`<div class="veil" onClick=${e => e.target === e.currentTarget && close()}><aside class="sheet" role="dialog" aria-label="خيارات المباراة"><header><h2>خيارات المباراة</h2><button type="button" class="iconbtn" aria-label="إغلاق" onClick=${close}><${Icon} n="x"/></button></header>
    ${host && html`<div class="row"><${Btn} icon="arrow-counter-clockwise" disabled=${!m.canUndo()} on=${() => m.send({ type: 'undo' })}>تراجع عن آخر خطوة<//></div><h3>تعديل النقاط</h3><div class="segwrap"><button type="button" class="link" onClick=${() => setN(n === 50 ? 100 : n === 100 ? 10 : 50)}>مقدار التعديل: ${n}</button></div>${v.teams.map(t => html`<div class="adj" style=${`--c:${t.color}`}><b>${t.name}</b><output>${n2(t.score)}</output><button type="button" class="iconbtn" aria-label=${`زد ${t.name} ${n}`} onClick=${() => m.send({ type: 'adjust', team: t.id, d: n })}><${Icon} n="plus"/></button><button type="button" class="iconbtn" aria-label=${`أنقص ${t.name} ${n}`} onClick=${() => m.send({ type: 'adjust', team: t.id, d: -n })}><${Icon} n="minus"/></button></div>`)}`}
    ${m.room && v.who.role === 'host' && html`<${People} m=${m}/>`}
    <${Switch} label="المؤثرات الصوتية" value=${state.prefs.sound} on=${x => setPref('sound', x)}/><${Switch} label="المؤثرات الحركية" value=${state.prefs.fx} on=${x => setPref('fx', x)}/>
    <h3>سجل المباراة</h3><ul class="log">${[...v.log]
      .reverse()
      .slice(0, 60)
      .map(e => html`<li>${describe(v, e)}</li>`)}</ul>
    <div class="row">${
      can(v, 'end') &&
      v.phase !== 'over' &&
      html`<${Btn} kind="danger" icon="flag-checkered" on=${async () => {
        if (await ask({ title: 'إنهاء المباراة الآن؟', text: 'يفوز صاحب النقاط الأعلى حاليًا.', yes: 'أنهِ المباراة', danger: true })) {
          close();
          m.send({ type: 'end' });
        }
      }}>إنهاء المباراة<//>`
    }<${Btn} icon="sign-out" on=${exit}>خروج<//></div></aside></div>`;
}

export function Play({ m, exit, over }) {
  useApp();
  const v = m.view,
    [menu, setMenu] = useState(false),
    prev = useRef({});
  useEffect(() => {
    let l;
    const g = async () => {
      try {
        l = await navigator.wakeLock?.request('screen');
      } catch {}
    };
    g();
    const vis = () => document.visibilityState === 'visible' && g();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      l?.release?.();
    };
  }, []);
  useEffect(() => {
    const p = prev.current,
      c = v.cur,
      key = v.phase + (c?.n || '') + (c?.team || '') + (c?.lines?.length || 0);
    if (p.key && p.key !== key) {
      if (v.phase === 'reveal' && p.phase === 'question') play(c.result.ok ? 'right' : 'wrong');
      else if (v.phase === 'question' && p.phase !== 'question') play('start');
      else if (v.phase === 'question' && c.stolen && !p.stolen) play('wrong');
      else if (v.phase === 'question' && c.lines.length > (p.lines || 0) && v.who.role !== 'device') play('line');
    }
    if (c?.timeUp && !p.up && v.phase === 'question') play('timeup');
    prev.current = { key, phase: v.phase, stolen: c?.stolen, lines: c?.lines?.length, up: c?.timeUp };
  });
  const now = useClock(m, v.mode === 'party'),
    leftP = v.until ? Math.max(0, (v.until - now) / 1000) : 0;
  return html`<main class=${'play ph-' + v.phase + ' ' + v.who.role}><header class="pbar"><button type="button" class="iconbtn" aria-label="خيارات المباراة" onClick=${() => setMenu(true)}><${Icon} n="dots-three-outline-vertical"/></button><span class="ptitle">${v.title || APP.name}</span>${v.phase !== 'over' && html`<span class="prog">${v.cur?.kind === 'tie' ? 'السؤال الفاصل' : v.mode === 'party' ? (leftP > 0 ? `باقي ${mmss(leftP)}` : 'آخر دورة') : `${v.mode === 'quick' ? '' : `الجولة ${v.round}، `}سؤال ${Math.min(v.qn + (v.phase === 'board' ? 1 : 0), v.total)} من ${v.total}`}</span>`}${v.who.role === 'screen' && document.fullscreenEnabled && html`<button type="button" class="iconbtn" aria-label="ملء الشاشة" title="ملء الشاشة" onClick=${() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}><${Icon} n="monitor-play"/></button>`}${m.code && html`<span class="codechip">${m.code}</span>`}</header>
    ${m.off && html`<div class="offline"><${Icon} n="wifi-slash" s=${18}/>انقطع الاتصال، نحاول نرجعكم</div>`}${!m.off && m.room?.canClaim && html`<div class="offline soft"><span>منشئ الغرفة غايب</span><${Btn} icon="crown" on=${() => m.lobby('claim')}>أستلم مكانه<//></div>`}
    ${v.phase !== 'over' && html`<${Teams} v=${v}/>`}
    ${v.phase === 'board' && html`<${Board} v=${v} m=${m}/>`}${(v.phase === 'question' || v.phase === 'reveal') && html`<${Question} v=${v} m=${m}/>`}${v.phase === 'next' && html`<div class="empty"><${Btn} kind="main big" icon="play" disabled=${!can(v, 'next')} on=${() => m.send({ type: 'begin' })}>ابدؤوا<//></div>`}
    ${v.phase === 'over' && over}${menu && html`<${Menu} v=${v} m=${m} close=${() => setMenu(false)} exit=${exit}/>`}</main>`;
}
