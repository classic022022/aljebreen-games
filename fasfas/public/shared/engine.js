// محرك اللعبة: دوال نقية لا تعرف الواجهة ولا الشبكة. يعمل في المتصفح (محلي) وعلى الخادم (أونلاين).
import { TYPES, CHOICE, JUDGED, LIFELINES, PLANY, SEGMENTS, cleanRules } from './config.js';
import { matches, normalize } from './text.js';
import { hitTest, SCENES } from './scenes.js';

export class GameError extends Error {}
const fail = m => {
  throw new GameError(m);
};
const shuffle = (a, rand) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pick = (a, rand) => a[Math.floor(rand() * a.length)];
const GRACE = 700;

/* ───── اختيار الأسئلة ───── */
export function usable(q, opt = {}) {
  if (q.status !== 'approved' || !TYPES[q.type]) return false;
  if (opt.noSound && TYPES[q.type].sound) return false;
  if (opt.noVideo && q.type === 'video') return false;
  if (opt.noMime && q.type === 'mime') return false;
  if (opt.types && !opt.types.includes(q.type)) return false;
  if (opt.choiceOnly && !CHOICE.has(q.type) && !(q.type === 'image' && q.opts?.length)) return false;
  return true;
}
const LEVEL_MAP = { easy: [1, 1, 2, 2, 3], mixed: [1, 2, 3, 4, 5], hard: [3, 3, 4, 4, 5] };

export function choose(bank, { cat, level, used, seen, opt, rand }) {
  let pool = [];
  for (const q of bank.values()) if ((!cat || q.cat === cat) && !used.has(q.id) && usable(q, opt)) pool.push(q);
  if (!pool.length) return null;
  const fresh = pool.filter(q => !seen.has(q.id));
  const rank = p => {
    if (!level) return p;
    const d = Math.min(...p.map(q => Math.abs(q.level - level)));
    return p.filter(q => Math.abs(q.level - level) === d);
  };
  // الأولوية لسؤال لم يظهر سابقًا على هذا الجهاز وبنفس المستوى، ثم لنفس المستوى، ثم للأقرب
  const same = level ? fresh.filter(q => q.level === level) : fresh;
  return pick(
    same.length ? same : level && pool.some(q => q.level === level) ? pool.filter(q => q.level === level) : rank(fresh.length ? fresh : pool),
    rand,
  );
}

/* ───── إنشاء مباراة ───── */
export function createMatch(setup, ctx) {
  const rules = cleanRules(setup.rules);
  const mode = ['classic', 'party', 'quick'].includes(setup.mode) ? setup.mode : 'classic';
  const max = mode === 'classic' ? 4 : 8;
  const teams = (setup.teams || []).slice(0, max).map((t, i) => ({
    id: 't' + (i + 1),
    name: String(t.name || `الفريق ${i + 1}`).slice(0, 24),
    color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#1F62E0',
    players: (t.players || [])
      .slice(0, 20)
      .map((p, j) => (typeof p === 'string' ? { id: `t${i + 1}p${j}`, name: p.slice(0, 20) } : { id: p.id, name: String(p.name).slice(0, 20) })),
    score: 0,
    correct: 0,
    wrong: 0,
    lifelines: mode === 'quick' ? {} : { ...rules.lifelines },
    usedLines: [],
  }));
  if (teams.length < 2) fail('تحتاج المباراة فريقين على الأقل');
  const opt = { noSound: !!setup.noSound, noMime: !!setup.noMime, noVideo: !!setup.noVideo };
  const s = {
    v: 1,
    id: setup.id || 'm' + Math.floor(ctx.rand() * 1e12).toString(36),
    mode,
    hostMode: setup.hostMode === 'auto' ? 'auto' : 'presenter',
    difficulty: LEVEL_MAP[setup.difficulty] ? setup.difficulty : 'mixed',
    kids: !!setup.kids,
    rules,
    opt,
    teams,
    tournament: setup.tournament || null,
    title: String(setup.title || '').slice(0, 60),
    cats: [],
    board: null,
    turn: Math.floor(ctx.rand() * teams.length),
    qn: 0,
    phase: 'board',
    cur: null,
    used: [],
    seen: (setup.seen || []).slice(-3000),
    log: [],
    done: [],
    startedAt: ctx.now,
    endedAt: null,
    winner: null,
    tiebreak: 0,
    sum: null,
  };
  if (setup.kids) {
    s.difficulty = 'easy';
    rules.time += 15;
  }
  const seen = new Set(s.seen),
    used = new Set();
  if (mode === 'classic') {
    const cats = (setup.cats || [])
      .map(id => ctx.cats.find(c => c.id === id && c.active !== false))
      .filter(Boolean)
      .slice(0, 8);
    if (!cats.length) fail('اختر فئة واحدة على الأقل');
    s.cats = cats.map(c => ({ id: c.id, name: c.name, icon: c.icon, color: c.color, image: c.image || null }));
    s.board = {};
    for (const c of cats) {
      s.board[c.id] = [];
      rules.values.forEach((value, i) => {
        if (i >= (c.perGame || 5)) return s.board[c.id].push({ value, level: i + 1, qid: null, done: true, by: null, off: true });
        const q = choose(ctx.bank, { cat: c.id, level: LEVEL_MAP[s.difficulty][i], used, seen, opt, rand: ctx.rand });
        if (q) used.add(q.id);
        s.board[c.id].push({ value, level: i + 1, qid: q?.id || null, done: !q, by: null });
      });
      if (s.board[c.id].every(x => x.done)) fail(`فئة «${c.name}» ما فيها أسئلة معتمدة تناسب إعداداتك`);
    }
  } else {
    const cats = (setup.cats || []).filter(id => ctx.cats.some(c => c.id === id && c.active !== false));
    s.poolCats = cats.length ? cats : null;
    s.phase = 'next';
    if (mode === 'party') {
      s.segments = (setup.segments || []).filter(k => SEGMENTS[k]);
      if (!s.segments.length) s.segments = Object.keys(SEGMENTS);
      s.until = ctx.now + rules.party.minutes * 60000;
      s.turn = 0;
    } else s.simul = !!setup.simul;
  }
  s.used = [];
  push(s, ctx, { k: 'start' });
  return s;
}

const push = (s, ctx, e) => {
  s.log.push({ t: ctx.now, ...e });
  if (s.log.length > 1500) s.log.shift();
};
const team = (s, id) => s.teams.find(t => t.id === id) || fail('الفريق غير موجود');
const others = (s, id) => s.teams.filter(t => t.id !== id);
const nextTeam = (s, id) => s.teams[(s.teams.findIndex(t => t.id === id) + 1) % s.teams.length].id;
const add = (s, id, n) => {
  const t = team(s, id),
    before = t.score;
  t.score += Math.round(n);
  if (!s.rules.allowNegative && t.score < 0) t.score = 0;
  return t.score - before;
};
const reserved = s => {
  const r = new Set(s.used);
  if (s.board) for (const c of Object.values(s.board)) for (const x of c) if (x.qid) r.add(x.qid);
  if (s.cur) r.add(s.cur.q.id);
  return r;
};

/* ───── فتح سؤال ───── */
function openQuestion(s, ctx, q, { value, cell = null, teamId, kind = null, simul = false }) {
  const T = TYPES[q.type],
    r = s.rules;
  s.used.push(q.id);
  s.qn++;
  const fast = q.type === 'tf' || (q.opts?.length && !T.sound && !['video', 'memory'].includes(q.type)); // خيارات ظاهرة بلا مقطع يُنتظر
  const base =
    s.mode === 'quick'
      ? r.quick.time + (s.kids ? 5 : 0)
      : fast
        ? (q.time || r.timeByType[q.type] || r.choiceTime) + (s.kids ? 10 : 0)
        : (q.time || r.timeByType[q.type] || r.time) + (s.kids && q.time ? 15 : 0);
  const c = {
    n: s.qn,
    q,
    cell,
    value,
    base: value,
    picker: teamId,
    team: teamId,
    kind,
    simul,
    time: base,
    endsAt: null,
    left: null,
    stage: 'ask',
    timeUp: false,
    tries: 0,
    extra: 0,
    lines: [],
    locked: false,
    google: false,
    doubled: false,
    passed: null,
    stolen: false,
    hints: 0,
    plan: null,
    letter: null,
    typed: null,
    answers: {},
    result: null,
    openedAt: ctx.now,
  };
  if (q.opts?.length)
    c.opts =
      q.type === 'tf'
        ? [
            { t: 'صح', ok: q.a === 'صح' },
            { t: 'خطأ', ok: q.a !== 'صح' },
          ]
        : shuffle([{ t: q.a, ok: true }, ...q.opts.map(t => ({ t, ok: false }))], ctx.rand);
  if (q.type === 'tf' && !c.opts)
    c.opts = [
      { t: 'صح', ok: q.a === 'صح' },
      { t: 'خطأ', ok: q.a !== 'صح' },
    ];
  if (q.type === 'order') {
    const items = q.data.items.map((t, i) => ({ t, i }));
    let sh;
    do sh = shuffle(items, ctx.rand);
    while (items.length > 1 && sh.every((x, i) => x.i === i));
    c.items = sh;
  }
  if (q.type === 'diff') {
    c.found = [];
    c.misses = 0;
  }
  if (q.type === 'speed') {
    const n = q.data.size || 6;
    c.odd = Math.floor(ctx.rand() * n * n);
  }
  if (q.type === 'hints') c.hints = 1;
  if (q.type === 'team') c.count = 0;
  if (T.ready) {
    c.stage = 'ready';
    const t = team(s, teamId);
    if (q.type === 'mime' && t.players.length) c.actor = t.players[((t.acted = (t.acted || 0) + 1), t.acted - 1) % t.players.length].id;
  } else if (q.type === 'memory') {
    c.stage = 'show';
    c.showEnds = ctx.now + (q.data?.show || r.memoryShow) * 1000;
  } else c.endsAt = ctx.now + base * 1000;
  s.cur = c;
  s.phase = 'question';
  push(s, ctx, { k: 'open', qid: q.id, cat: q.cat, type: q.type, level: q.level, value, team: teamId });
}

function currentValue(s) {
  const c = s.cur;
  let v = c.value;
  if (c.q.type === 'hints') v *= Math.max(0.2, 1 - s.rules.hintCost * (c.hints - 1));
  if (c.stolen) v *= s.rules.stealFactor;
  if (c.doubled) v *= s.rules.doubleFactor;
  return Math.round(v);
}

/* ───── إنهاء السؤال ───── */
function settle(s, ctx, ok, { ratio = 1, by = 'auto' } = {}) {
  const c = s.cur,
    r = s.rules,
    deltas = {};
  const T = c.team,
    val = currentValue(s);
  let gained = 0;
  if (ok) {
    gained = Math.round(val * ratio) + (c.bonus && !c.stolen ? c.bonus : 0);
    deltas[T] = add(s, T, gained);
    team(s, T).correct++;
  } else {
    if (!c.stolen) team(s, T).wrong++;
    // فرصة الخصم: لا تتاح بعد «خذوه» ولا في الأنواع التي لا تقبلها
    const canSteal =
      r.steal &&
      !c.stolen &&
      !c.passed &&
      !c.kind &&
      TYPES[c.q.type].steal &&
      s.teams.length > 1 &&
      !(c.opts && c.opts.filter(o => !o.gone).length <= 2);
    if (!c.passed && !c.stolen && r.wrongPenalty > 0) deltas[T] = add(s, T, -val * r.wrongPenalty);
    if (canSteal) {
      push(s, ctx, { k: 'answer', team: T, ok: false, qid: c.q.id, cat: c.q.cat, delta: deltas[T] || 0, by });
      c.stolen = true;
      c.firstWrong = T;
      c.team = nextTeam(s, T);
      c.stealDeltas = deltas;
      c.typed = null;
      c.tries = 0;
      c.extra = 0;
      c.timeUp = false;
      c.google = false;
      c.doubled = false;
      c.stage = 'ask';
      c.endsAt = ctx.now + r.stealTime * 1000;
      c.time = r.stealTime;
      c.left = null;
      return;
    }
    if (c.passed) deltas[T] = add(s, T, -val * r.passPenalty);
  }
  if (c.stealDeltas) for (const k in c.stealDeltas) deltas[k] = (deltas[k] || 0) + c.stealDeltas[k];
  push(s, ctx, {
    k: 'answer',
    team: T,
    ok,
    qid: c.q.id,
    cat: c.q.cat,
    delta: deltas[T] || 0,
    by,
    stolen: c.stolen || undefined,
    passed: c.passed || undefined,
    ms: ctx.now - c.openedAt,
  });
  reveal(s, ctx, { ok, team: T, deltas, ratio, by });
}
function reveal(s, ctx, result) {
  const c = s.cur;
  c.result = result;
  c.endsAt = null;
  c.left = null;
  c.stage = 'done';
  s.phase = 'reveal';
  c.revealAt = ctx.now;
  if (c.cell) {
    const x = s.board[c.cell[0]][c.cell[1]];
    x.done = true;
    x.by = result.ok ? result.team : null;
  }
}
function settleSimul(s, ctx) {
  const c = s.cur,
    q = s.rules.quick,
    deltas = {};
  for (const t of s.teams) {
    const a = c.answers[t.id],
      ok = !!a?.ok;
    if (ok) {
      const frac = Math.max(0, 1 - a.ms / (c.time * 1000));
      deltas[t.id] = add(s, t.id, c.value + Math.round(q.speedBonus * frac));
      t.correct++;
    } else {
      deltas[t.id] = 0;
      t.wrong++;
    }
    push(s, ctx, { k: 'answer', team: t.id, ok, qid: c.q.id, cat: c.q.cat, delta: deltas[t.id], by: 'auto', ms: a?.ms });
  }
  reveal(s, ctx, { ok: Object.values(c.answers).some(a => a.ok), team: null, deltas, simul: true, by: 'auto' });
}

/* ───── التقدم للسؤال التالي ───── */
function boardLeft(s) {
  return s.board && Object.values(s.board).some(c => c.some(x => !x.done));
}
function finished(s, ctx) {
  const n = s.teams.length;
  if (s.mode === 'classic') return !boardLeft(s) || (s.rules.rounds > 0 && s.qn >= s.rules.rounds * n);
  if (s.mode === 'quick') return s.qn >= (s.simul ? s.rules.quick.questions : Math.ceil(s.rules.quick.questions / n) * n);
  return ctx.now >= s.until && s.qn % n === 0;
}
function advance(s, ctx) {
  const c = s.cur;
  if (c) {
    if (c.kind === 'tie') {
      s.cur = null;
      return finish(s, ctx);
    }
    if (!c.simul) {
      let nx = nextTeam(s, c.picker);
      if (c.passed && !c.result?.ok && s.rules.passTurnBack && s.mode === 'classic') nx = c.passed;
      s.turn = s.teams.findIndex(t => t.id === nx);
    }
  }
  s.cur = null;
  s.phase = s.mode === 'classic' ? 'board' : 'next';
  if (finished(s, ctx)) finish(s, ctx);
  else if (s.mode !== 'classic') openNext(s, ctx);
}
function openNext(s, ctx) {
  const used = reserved(s),
    seen = new Set(s.seen),
    r = s.rules,
    T = s.teams[s.turn].id;
  const pool = new Map([...ctx.bank].filter(([, q]) => !s.poolCats || s.poolCats.includes(q.cat)));
  const src = pool.size ? pool : ctx.bank;
  if (s.mode === 'quick') {
    const lv = s.difficulty === 'easy' ? pick([1, 2], ctx.rand) : s.difficulty === 'hard' ? pick([3, 4, 5], ctx.rand) : pick([1, 2, 3, 4], ctx.rand);
    // تنويع: لا تتكرر فئة ظهرت قريبًا ما دام فيه غيرها
    const nCats = new Set([...src.values()].map(q => q.cat)).size,
      last = (s.lastCats || []).slice(-Math.min(3, Math.floor(nCats / 2)) || Infinity),
      opts = { level: lv, used, seen, opt: { ...s.opt, choiceOnly: true }, rand: ctx.rand };
    const q = (last.length && choose(new Map([...src].filter(([, q]) => !last.includes(q.cat))), opts)) || choose(src, opts);
    if (!q) return finish(s, ctx);
    s.lastCats = [...(s.lastCats || []), q.cat].slice(-3);
    return openQuestion(s, ctx, q, { value: r.quick.points, teamId: T, simul: s.simul });
  }
  const every = r.party.surpriseEvery,
    surprise = every > 0 && s.segments.includes('surprise') && (Math.floor(s.qn / s.teams.length) + 1) % every === 0;
  let segs = s.segments.filter(k => k !== 'surprise' || s.segments.length === 1);
  if (surprise) segs = ['surprise'];
  // توزيع عادل: كل الفرق تلعب نفس الفقرة في الدورة الواحدة
  if (!surprise) {
    const round = Math.floor(s.qn / s.teams.length);
    if (s.segRound !== round || !s.seg) {
      let bag = (s.segBag || []).filter(k => segs.includes(k));
      if (!bag.length) bag = shuffle(segs, ctx.rand);
      s.seg = bag.shift();
      s.segBag = bag;
      s.segRound = round;
    }
    segs = [s.seg];
  }
  const lv = LEVEL_MAP[s.difficulty][Math.floor(ctx.rand() * 5)];
  let q = null;
  for (const set of [segs, s.segments, Object.keys(SEGMENTS)]) {
    const types = set.flatMap(k => SEGMENTS[k].types);
    q =
      choose(src, { level: lv, used, seen, opt: { ...s.opt, types }, rand: ctx.rand }) ||
      (src !== ctx.bank && choose(ctx.bank, { level: lv, used, seen, opt: { ...s.opt, types }, rand: ctx.rand }));
    if (q) break;
  }
  if (!q) return finish(s, ctx);
  openQuestion(s, ctx, q, { value: r.values[q.level - 1] * (surprise ? 2 : 1), teamId: T, kind: null });
  if (surprise) s.cur.surprise = true;
}
function finish(s, ctx) {
  const top = Math.max(...s.teams.map(t => t.score)),
    leaders = s.teams.filter(t => t.score === top);
  if (leaders.length > 1 && s.rules.tie === 'break' && s.tiebreak < 5) {
    s.tiebreak++;
    // سؤال الحسم من فئات المباراة نفسها، وأسهل في وضع الأطفال
    const own = s.poolCats || (s.board ? Object.keys(s.board) : null),
      o = { level: s.kids ? 2 : 3, used: reserved(s), seen: new Set(s.seen), opt: { types: ['mc', 'text'] }, rand: ctx.rand };
    const q = (own && choose(new Map([...ctx.bank].filter(([, q]) => own.includes(q.cat))), o)) || choose(ctx.bank, o);
    if (q) {
      openQuestion(s, ctx, q, { value: 50, teamId: leaders[0].id, kind: 'tie' });
      s.cur.race = leaders.map(t => t.id);
      s.cur.team = null;
      s.cur.out = [];
      return;
    }
  }
  s.phase = 'over';
  s.cur = null;
  s.endedAt = ctx.now;
  s.winner = leaders.length === 1 ? leaders[0].id : null;
  push(s, ctx, { k: 'end', winner: s.winner });
}

/* ───── الصلاحيات ───── */
function allowed(s, a, who) {
  if (!who || who.role === 'device') return true;
  const c = s.cur,
    host = who.role === 'host',
    presenter = s.hostMode === 'presenter';
  if (host && presenter) return true;
  const mine = who.team && c && who.team === c.team,
    cap = who.cap !== false; // كابتن الفريق وحده يختار ويجاوب
  if (!cap && ['pick', 'answer', 'tap', 'hint', 'line', 'judge', 'count'].includes(a.type)) return false;
  switch (a.type) {
    case 'pick':
      return who.team === s.teams[s.turn].id;
    case 'start':
      return host || (mine && (cap || who.pid === c.actor));
    case 'answer':
    case 'tap':
    case 'hint':
      if (c?.race) return c.race.includes(who.team);
      return c?.simul ? !!who.team && !!s.teams.find(t => t.id === who.team) : mine;
    case 'line':
      return LIFELINES[a.line]?.side === 'other' ? !!who.team && !mine : mine;
    case 'judge':
    case 'count':
      return !!who.team && !!c && JUDGED.has(c.q.type) && !mine;
    case 'begin':
    case 'next':
    case 'pause':
    case 'resume':
    case 'skip':
    case 'skipTurn':
    case 'adjust':
    case 'end':
    case 'extend':
      return host;
    default:
      return false;
  }
}

/* ───── وسائل المساعدة ───── */
function lifeline(s, a, ctx) {
  const c = s.cur,
    L = LIFELINES[a.line] || fail('وسيلة غير معروفة'),
    r = s.rules;
  if (s.phase !== 'question' || !c || c.kind || c.simul || s.mode === 'quick') fail('ما تقدرون تستخدمون الوسيلة الآن');
  const user = L.side === 'own' ? c.team : a.team && a.team !== c.team ? a.team : others(s, c.team)[0].id;
  const t = team(s, user);
  if (!(t.lifelines[a.line] > 0)) fail(`خلصت وسيلة «${L.name}» عندكم`);
  if (c.stolen) fail('ما فيه وسائل مساعدة في فرصة الخصم');
  if (c.stage === 'show') fail('انتظروا لين يظهر السؤال');
  if (c.timeUp) fail('انتهى الوقت');
  if (L.side === 'own') {
    if (c.locked) fail('الخصم قفل عليكم الوسائل في هذا السؤال');
    if (c.lines.filter(x => x.team === user).length >= r.lifelinesPerQuestion) fail(`الحد ${r.lifelinesPerQuestion} وسائل في السؤال الواحد`);
    if (c.lines.some(x => x.line === a.line && x.team === user)) fail('استخدمتوها في هذا السؤال');
  }
  const refill = () => {
    if (c.stage === 'ask') {
      c.endsAt = ctx.now + c.time * 1000;
      c.left = null;
    }
  };
  let info = null;
  switch (a.line) {
    case 'swap': {
      if (c.passed) fail('السؤال محوّل لكم، ما ينسكب');
      const q = choose(ctx.bank, { cat: c.q.cat, level: c.q.level, used: reserved(s), seen: new Set(s.seen), opt: s.opt, rand: ctx.rand });
      if (!q || q.level !== c.q.level) fail('ما بقي سؤال بديل بنفس المستوى في هذه الفئة');
      const keep = {
          lines: c.lines,
          doubled: c.doubled,
          bonus: c.bonus,
          value: c.value,
          base: c.base,
          locked: c.locked,
          extra: c.extra,
          surprise: c.surprise,
        },
        { cell, picker, team: tm } = c;
      s.qn--;
      openQuestion(s, ctx, q, { value: c.value, cell, teamId: tm });
      Object.assign(s.cur, keep, { picker });
      if (cell) s.board[cell[0]][cell[1]].qid = q.id;
      break;
    }
    case 'google':
      if (c.stage !== 'ask') fail('ابدؤوا السؤال أول');
      if (JUDGED.has(c.q.type) || ['diff', 'speed'].includes(c.q.type)) fail('البحث ما يفيد في هذا النوع');
      c.google = true;
      c.endsAt = ctx.now + r.googleTime * 1000;
      c.left = null;
      c.time = r.googleTime;
      break;
    case 'double':
      if (r.doubleWithin && ctx.now - c.openedAt > r.doubleWithin * 1000) fail(`«دبلها» متاحة خلال أول ${r.doubleWithin} ثانية`);
      c.doubled = true;
      break;
    case 'lock':
      if (c.locked) fail('الوسائل مقفلة أصلًا');
      if (c.passed === user) fail('ما تقدرون تقفلون سؤال حوّلتوه');
      c.locked = true;
      break;
    case 'pass': {
      if (c.passed) fail('السؤال محوّل لكم، ما يرجع');
      if (c.stage === 'ready' && c.q.type === 'mime') c.actor = null;
      c.passed = c.team;
      c.team = nextTeam(s, c.team);
      c.tries = 0;
      c.typed = null;
      c.google = false;
      c.doubled = false;
      c.extra = 0;
      c.bonus = 0;
      refill();
      if (c.q.type === 'mime') {
        const p = team(s, c.team).players;
        if (p.length) c.actor = p[Math.floor(ctx.rand() * p.length)].id;
      }
      break;
    }
    case 'planY': {
      const A = r.planYAmount,
        okTypes = c.opts || ['text', 'image', 'who', 'riddle', 'hints', 'song', 'audio', 'video', 'person', 'memory'].includes(c.q.type);
      const list = Object.keys(PLANY).filter(
        k =>
          r.planY[k] &&
          !(k === 'remove2' && !(c.opts?.length >= 4)) &&
          !(k === 'first_letter' && (c.opts || !okTypes)) &&
          !(k === 'extra_try' && !okTypes) &&
          !((k === 'time_plus' || k === 'time_half') && c.stage !== 'ask') &&
          !(k === 'steal_points' && !others(s, user).some(o => o.score > 0)) &&
          !(k === 'lose_points' && t.score <= 0 && !r.allowNegative),
      );
      if (!list.length) fail('كل تأثيرات «الخطة ي» موقوفة من الإعدادات');
      const e = pick(list, ctx.rand);
      info = { effect: e, good: PLANY[e].good, text: PLANY[e].text, amount: 0 };
      const left = c.left ?? Math.max(0, c.endsAt - ctx.now),
        setLeft = ms => {
          if (c.left != null) c.left = ms;
          else c.endsAt = ctx.now + ms;
        };
      if (e === 'time_plus') {
        setLeft(left + A.time * 1000);
        info.amount = A.time;
      }
      if (e === 'time_half') setLeft(left / 2);
      if (e === 'first_letter') {
        c.letter = [...String(c.q.a).trim().replace(/^ال/, '')][0];
        info.amount = c.letter;
      }
      if (e === 'remove2')
        shuffle(
          c.opts.filter(o => !o.ok && !o.gone),
          ctx.rand,
        )
          .slice(0, 2)
          .forEach(o => (o.gone = true));
      if (e === 'extra_try') c.extra = 1;
      if (e === 'bonus') {
        c.bonus = A.bonus;
        info.amount = A.bonus;
      }
      if (e === 'value_half') c.value = Math.round(c.value / 2);
      if (e === 'steal_points') {
        const top = others(s, user).sort((x, y) => y.score - x.score)[0],
          n = Math.min(A.steal, top.score);
        add(s, top.id, -n);
        add(s, user, n);
        info.amount = n;
        info.from = top.id;
      }
      if (e === 'lose_points') info.amount = -add(s, user, -A.lose);
      if (e === 'gift') {
        others(s, user).forEach(o => add(s, o.id, A.gift));
        info.amount = A.gift;
      }
      c.plan = info;
      break;
    }
  }
  t.lifelines[a.line]--;
  t.usedLines.push(a.line);
  s.cur.lines.push({ line: a.line, team: user, t: ctx.now, info });
  push(s, ctx, { k: 'line', line: a.line, team: user, qid: s.cur.q.id, info });
}

/* ───── الإجابات ───── */
function wrongTry(s, ctx, max = 1) {
  const c = s.cur;
  c.tries++;
  if (c.tries < max) return;
  if (c.extra > 0) {
    c.extra--;
    c.tries = 0;
    return;
  }
  settle(s, ctx, false);
}
function answer(s, a, ctx, who) {
  const c = s.cur;
  if (s.phase !== 'question' || !c || c.stage !== 'ask') fail('ما فيه سؤال مفتوح للإجابة');
  if (c.left != null) fail('المؤقت متوقف');
  if (c.timeUp || (c.endsAt && ctx.now > c.endsAt + GRACE)) fail('انتهى الوقت');
  const T = c.q.type;
  if (c.simul) {
    const tid = who?.team || a.team;
    team(s, tid);
    if (c.answers[tid]) fail('فريقكم جاوب');
    const o = c.opts?.[a.value];
    if (!o) fail('خيار غير صحيح');
    c.answers[tid] = { i: a.value, ok: o.ok, ms: ctx.now - c.openedAt, by: who?.pid };
    if (s.teams.every(t => c.answers[t.id])) settleSimul(s, ctx);
    return;
  }
  if (c.race) {
    const tid = who?.team || a.team;
    if (!c.race.includes(tid)) fail('السؤال الفاصل للمتعادلين فقط');
    if (c.out.includes(tid)) fail('فريقكم جاوب');
    const ok = c.opts ? !!(c.opts[a.value] || fail('خيار غير صحيح')).ok : matches(a.value, c.q.a, c.q.alts);
    c.team = tid;
    if (ok) return settle(s, ctx, true);
    c.out.push(tid);
    team(s, tid).wrong++;
    push(s, ctx, { k: 'answer', team: tid, ok: false, qid: c.q.id, cat: c.q.cat, delta: 0, by: 'auto' });
    if (c.opts) c.opts[a.value].gone = true;
    if (c.out.length === c.race.length) reveal(s, ctx, { ok: false, team: null, deltas: {}, by: 'auto' });
    else c.team = null;
    return;
  }
  if (c.opts) {
    const o = c.opts[a.value];
    if (!o || o.gone) fail('خيار غير متاح');
    c.typed = o.t;
    if (o.ok) return settle(s, ctx, true);
    o.gone = true;
    return wrongTry(s, ctx, 1);
  }
  if (T === 'order') {
    let v = Array.isArray(a.value) ? a.value.map(Number) : []; // أماكن العناصر كما ظهرت، فالترتيب الصحيح لا يصل للجهاز قبل الإجابة
    if (v.length !== c.items.length || new Set(v).size !== v.length || v.some(i => !(i >= 0 && i < c.items.length))) fail('رتّبوا كل العناصر أول');
    v = v.map(k => c.items[k].i);
    c.typed = v;
    const good = v.filter((x, i) => x === i).length;
    return good === v.length ? settle(s, ctx, true) : settle(s, ctx, false);
  }
  if (T === 'speed') {
    if (Number(a.value) === c.odd) return settle(s, ctx, true);
    return wrongTry(s, ctx, 2);
  }
  if (T === 'diff') fail('اضغطوا على الاختلافات في الصورة');
  if (JUDGED.has(T)) fail('هذا التحدي يحكمه المقدم');
  const text = String(a.value ?? '').slice(0, 120);
  if (!normalize(text)) fail('اكتبوا إجابة');
  c.typed = text;
  if (matches(text, c.q.a, c.q.alts)) return settle(s, ctx, true);
  if (s.hostMode === 'presenter') {
    c.pending = true;
    c.tries++;
    return;
  } // المقدم يحسمها
  wrongTry(s, ctx, s.rules.typedTries);
}

/* ───── نقطة الدخول الوحيدة ───── */
/** نسخة مستقلة للتعديل. الأجزاء التي لا تتغير بعد إنشائها (الأسئلة السابقة، نص السؤال، سطور السجل) تُشارك بدل نسخها كل مرة */
function copy({ seen, log, cur, ...rest }) {
  const s = structuredClone(rest);
  s.seen = seen;
  s.log = log.slice();
  if (cur) {
    const { q, ...c } = cur;
    s.cur = structuredClone(c);
    s.cur.q = q;
  } else s.cur = cur;
  return s;
}
export function apply(prev, a, ctx) {
  if (!a || typeof a.type !== 'string') fail('طلب غير صحيح');
  if (a.aid && prev.done.includes(a.aid)) return prev; // منع تكرار العملية
  // طلب متأخر من سؤال سابق، أو من نسخة السؤال قبل «سكب» (الرقم نفسه والسؤال تغيّر)
  if (prev.cur && ((a.n != null && a.n !== prev.cur.n) || (a.q != null && a.q !== prev.cur.q.id))) fail('هذا السؤال انتهى');
  if (a.for != null && prev.cur && a.type === 'judge' && a.for !== prev.cur.team) fail('انتقل السؤال للفريق الثاني'); // ضغطة ثانية على «خطأ» لا تُحسب على الخصم
  if (a.type !== 'tick' && !allowed(prev, a, ctx.who))
    fail(ctx.who.cap === false && allowed(prev, a, { ...ctx.who, cap: true }) ? 'الاختيار عند كابتن فريقكم' : 'هذا الإجراء مو من صلاحيتك الآن');
  const s = copy(prev),
    c = s.cur,
    r = s.rules;
  if (a.aid) {
    s.done.push(String(a.aid).slice(0, 40));
    if (s.done.length > 300) s.done.shift();
  }
  switch (a.type) {
    case 'pick': {
      if (s.phase !== 'board') fail('اللوحة مو متاحة الآن');
      const x = s.board?.[a.cat]?.[a.i];
      if (!x) fail('الخانة غير موجودة');
      if (x.done) fail('هذا السؤال انلعب');
      const q =
        ctx.bank.get(x.qid) || choose(ctx.bank, { cat: a.cat, level: x.level, used: reserved(s), seen: new Set(s.seen), opt: s.opt, rand: ctx.rand });
      if (!q) {
        x.done = true;
        if (finished(s, ctx)) finish(s, ctx);
        return s;
      }
      x.qid = q.id;
      openQuestion(s, ctx, structuredClone(q), { value: x.value, cell: [a.cat, a.i], teamId: s.teams[s.turn].id });
      break;
    }
    case 'begin':
      if (s.phase !== 'next' || s.cur) fail('بدأت المباراة');
      openNext(s, ctx);
      break;
    case 'start':
      if (!c || c.stage !== 'ready') fail('السؤال شغّال');
      c.stage = 'ask';
      c.endsAt = ctx.now + c.time * 1000;
      break;
    case 'answer':
      answer(s, a, ctx, ctx.who);
      break;
    case 'tap': {
      if (!c || c.q.type !== 'diff' || c.stage !== 'ask' || c.timeUp || c.left != null) fail('ما تقدرون تضغطون الآن');
      const k = hitTest(c.q.data.scene, c.q.data.diffs, Number(a.x), Number(a.y));
      if (!k) c.misses++;
      else if (!c.found.includes(k)) c.found.push(k);
      if (c.found.length === c.q.data.diffs.length) settle(s, ctx, true);
      break;
    }
    case 'hint':
      if (!c || c.q.type !== 'hints' || c.stage !== 'ask' || s.phase !== 'question') fail('ما فيه تلميحات');
      if (c.hints >= c.q.hints.length) fail('خلصت التلميحات');
      c.hints++;
      push(s, ctx, { k: 'hint', team: c.team, n: c.hints });
      break;
    case 'count':
      if (!c || c.q.type !== 'team' || c.stage !== 'ask' || s.phase !== 'question') fail('العداد غير متاح');
      c.count = Math.max(0, c.count + (a.d < 0 ? -1 : 1));
      if (c.count >= c.q.data.target) settle(s, ctx, true, { by: 'judge' });
      break;
    case 'judge': {
      if (!c || s.phase !== 'question') fail('ما فيه سؤال للتحكيم');
      if (c.simul) fail('هذا السؤال يتصحح تلقائيًا');
      if (c.stage === 'show') fail('انتظروا السؤال');
      if (c.race) {
        const tid = a.team;
        if (a.ok) {
          if (!c.race.includes(tid)) fail('حدد الفريق اللي جاوب');
          c.team = tid;
          settle(s, ctx, true, { by: 'judge' });
        } else reveal(s, ctx, { ok: false, team: null, deltas: {}, by: 'judge' });
        break;
      }
      c.pending = false;
      if (c.q.type === 'team' && !a.ok && c.count > 0) {
        settle(s, ctx, true, { ratio: c.count / c.q.data.target, by: 'judge' });
        break;
      }
      if (!a.ok && c.extra > 0 && !c.timeUp) {
        c.extra--;
        c.typed = null;
        break;
      }
      settle(s, ctx, !!a.ok, { ratio: a.ok && a.ratio ? Math.min(1, Math.max(0.1, +a.ratio)) : 1, by: 'judge' });
      break;
    }
    case 'line':
      lifeline(s, a, ctx);
      break;
    case 'pause':
      if (!c?.endsAt || c.timeUp) fail('المؤقت متوقف');
      c.left = Math.max(0, c.endsAt - ctx.now);
      c.endsAt = null;
      break;
    case 'resume':
      if (c?.left == null) fail('المؤقت شغّال');
      c.endsAt = ctx.now + c.left;
      c.left = null;
      break;
    case 'extend':
      if (!c || c.stage !== 'ask' || s.phase !== 'question') fail('ما فيه مؤقت');
      if (c.left != null) c.left += 15000;
      else c.endsAt = Math.max(ctx.now, c.endsAt || 0) + 15000;
      c.timeUp = false;
      break;
    case 'skip':
      if (s.phase !== 'question') fail('ما فيه سؤال');
      push(s, ctx, { k: 'skip', qid: c.q.id });
      reveal(s, ctx, { ok: false, team: null, deltas: c.stealDeltas || {}, by: 'skip' });
      break;
    case 'skipTurn': {
      // دور فريق ما عنده أحد متصل: يتجاوزه المقدم، أو الخادم بعد مهلة
      if (s.phase !== 'board') fail('تجاوز الدور متاح بين الأسئلة فقط');
      const i = a.to ? s.teams.findIndex(t => t.id === a.to) : (s.turn + 1) % s.teams.length;
      if (i < 0) fail('الفريق غير موجود');
      push(s, ctx, { k: 'turn', from: s.teams[s.turn].id, team: s.teams[i].id });
      s.turn = i;
      break;
    }
    case 'next':
      if (s.phase !== 'reveal') fail('كمّلوا السؤال أول');
      advance(s, ctx);
      break;
    case 'adjust': {
      const d = Math.round(Number(a.d));
      if (!Number.isFinite(d) || Math.abs(d) > 5000) fail('قيمة غير صحيحة');
      const real = add(s, a.team, d);
      push(s, ctx, { k: 'adjust', team: a.team, delta: real });
      break;
    }
    case 'end':
      if (s.phase === 'over') break;
      s.cur = null;
      s.phase = 'over';
      s.endedAt = ctx.now;
      {
        const top = Math.max(...s.teams.map(t => t.score)),
          l = s.teams.filter(t => t.score === top);
        s.winner = l.length === 1 ? l[0].id : null;
      }
      push(s, ctx, { k: 'end', winner: s.winner, early: true });
      break;
    case 'tick':
      tick(s, ctx);
      break;
    default:
      fail('إجراء غير معروف');
  }
  return s;
}

function tick(s, ctx) {
  const c = s.cur;
  if (!c) return;
  if (s.phase === 'question') {
    if (c.stage === 'show' && ctx.now >= c.showEnds) {
      c.stage = 'ask';
      c.endsAt = ctx.now + c.time * 1000;
      return;
    }
    if (c.endsAt && ctx.now >= c.endsAt && !c.timeUp) {
      c.timeUp = true;
      if (c.simul) return settleSimul(s, ctx);
      if (c.race) {
        if (s.hostMode === 'auto') reveal(s, ctx, { ok: false, team: null, deltas: {}, by: 'time' });
        return;
      }
      if (c.q.type === 'diff') {
        const n = c.found.length,
          m = c.q.data.diffs.length;
        return n ? settle(s, ctx, true, { ratio: n / m, by: 'time' }) : settle(s, ctx, false, { by: 'time' });
      }
      if (c.q.type === 'speed' || c.q.type === 'order' || c.opts) {
        c.extra = 0;
        return settle(s, ctx, false, { by: 'time' });
      }
      if (s.hostMode === 'auto') {
        if (c.q.type === 'team' && c.count > 0) return settle(s, ctx, true, { ratio: c.count / c.q.data.target, by: 'time' });
        c.extra = 0;
        settle(s, ctx, false, { by: 'time' });
      }
    }
  } else if (s.phase === 'reveal' && s.hostMode === 'auto' && ctx.now >= c.revealAt + s.rules.revealTime * 1000) advance(s, ctx);
}

/** أقرب وقت يحتاج فيه المحرك إلى tick (أو null) */
export function deadline(s) {
  const c = s?.cur;
  if (!c) return null;
  if (s.phase === 'question') {
    if (c.stage === 'show') return c.showEnds;
    if (c.endsAt && !c.timeUp) return c.endsAt;
    return null;
  }
  if (s.phase === 'reveal' && s.hostMode === 'auto') return c.revealAt + s.rules.revealTime * 1000;
  return null;
}

/* ───── ما يراه كل جهاز ───── */
export function viewFor(s, who = { role: 'device' }) {
  const c = s.cur,
    over = s.phase === 'reveal';
  const v = {
    id: s.id,
    mode: s.mode,
    hostMode: s.hostMode,
    title: s.title,
    tournament: s.tournament,
    phase: s.phase,
    teams: s.teams,
    turn: s.teams[s.turn]?.id,
    qn: s.qn,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    winner: s.winner,
    until: s.until || null,
    simul: !!s.simul,
    rules: s.rules,
    cats: s.cats,
    board:
      s.board &&
      Object.fromEntries(Object.entries(s.board).map(([k, a]) => [k, a.map(x => ({ value: x.value, done: x.done, by: x.by, off: !!x.off }))])),
    total:
      s.mode === 'classic'
        ? Math.min(
            s.rules.rounds > 0 ? s.rules.rounds * s.teams.length : 1e9,
            Object.values(s.board)
              .flat()
              .filter(x => x.qid).length,
          )
        : s.mode === 'quick'
          ? s.simul
            ? s.rules.quick.questions
            : Math.ceil(s.rules.quick.questions / s.teams.length) * s.teams.length
          : null,
    round: Math.floor(Math.max(0, s.qn - (s.phase === 'board' || s.phase === 'next' ? 0 : 1)) / s.teams.length) + 1,
    cur: null,
    log: s.phase === 'over' || who.role === 'device' || who.role === 'host' ? s.log : s.log.slice(-12),
    who,
  };
  if (c) {
    const q = c.q,
      full = who.role === 'device' || (who.role === 'host' && s.hostMode === 'presenter'),
      isActor = who.pid && who.pid === c.actor;
    const judge = JUDGED.has(q.type) && s.hostMode === 'auto' && who.team && who.team !== c.team;
    const show = over || full || judge || (q.type === 'mime' && isActor);
    v.cur = {
      n: c.n,
      id: q.id,
      cat: q.cat,
      type: q.type,
      level: q.level,
      value: c.value,
      worth: currentValue(s),
      team: c.team,
      picker: c.picker,
      kind: c.kind,
      race: c.race,
      out: c.out,
      simul: c.simul,
      surprise: !!c.surprise,
      stage: c.stage,
      endsAt: c.endsAt,
      left: c.left,
      time: c.time,
      showEnds: c.showEnds,
      timeUp: c.timeUp,
      tries: c.tries,
      extra: c.extra,
      bonus: c.bonus || 0,
      lines: c.lines,
      locked: c.locked,
      google: c.google,
      doubled: c.doubled,
      passed: c.passed,
      stolen: c.stolen,
      firstWrong: c.firstWrong,
      plan: c.plan,
      letter: c.letter,
      typed: c.typed,
      pending: !!c.pending,
      result: c.result,
      actor: c.actor || null,
      count: c.count,
      revealAt: c.revealAt,
      q: q.type === 'memory' && c.stage === 'show' && !over ? null : q.type === 'mime' ? 'مثّلوها بدون ولا كلمة' : q.q,
      media: q.media ? { ...q.media, credit: over ? q.media.credit : undefined } : null,
      time0: q.time || null,
      opts: c.opts?.map(o => ({ t: o.t, gone: !!o.gone, ...(over ? { ok: o.ok } : {}) })) || null,
      items: c.items?.map((x, i) => ({ t: x.t, i })) || null,
      found: c.found || null,
      misses: c.misses || 0,
      odd: q.type === 'speed' ? c.odd : null,
      hints: q.type === 'hints' ? q.hints.slice(0, over ? undefined : c.hints) : null,
      hintsTotal: q.hints?.length || 0,
      data: q.type === 'memory' ? (c.stage === 'show' || over ? q.data : null) : q.type === 'order' ? null : q.data || null,
      answers: c.simul
        ? over
          ? c.answers
          : Object.fromEntries(Object.entries(c.answers).map(([k, x]) => [k, { i: who.team === k ? x.i : null }]))
        : null,
      answer: show ? q.a : null,
      alts: full || over ? q.alts || [] : [],
      note: over ? q.note || null : null,
      source: over || full ? q.source || null : null,
      sourceUrl: over || full ? q.sourceUrl || null : null,
      order: over && q.type === 'order' ? q.data.items : null,
      isActor: !!isActor,
      canJudge: !!judge,
    };
  }
  return v;
}

/** ملخص مباراة منتهية لحفظه في السجل والتقارير */
export function summarize(s) {
  const lines = {},
    cats = {},
    qs = [];
  for (const e of s.log) {
    if (e.k === 'line') lines[e.line] = (lines[e.line] || 0) + 1;
    if (e.k === 'open') cats[e.cat] = (cats[e.cat] || 0) + 1;
    if (e.k === 'answer') qs.push({ id: e.qid, cat: e.cat, ok: e.ok, team: e.team, d: e.delta });
  }
  return {
    id: s.id,
    mode: s.mode,
    title: s.title,
    tournament: s.tournament,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    ms: (s.endedAt || s.startedAt) - s.startedAt,
    teams: s.teams.map(t => ({
      id: t.id,
      name: t.name,
      color: t.color,
      score: t.score,
      correct: t.correct,
      wrong: t.wrong,
      players: t.players.map(p => p.name),
    })),
    winner: s.winner,
    lines,
    cats,
    qs,
    count: s.qn,
    used: s.used,
  };
}
export { SCENES };
