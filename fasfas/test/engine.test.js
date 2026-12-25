import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatch, apply, viewFor, deadline, summarize, GameError } from '../public/shared/engine.js';
import { LIFELINES, TYPES, PLANY, cleanRules, DEFAULT_RULES } from '../public/shared/config.js';
import { SCENES } from '../public/shared/scenes.js';
const raw = JSON.parse(fs.readFileSync(new URL('../content/bank.json', import.meta.url)));
const bank = new Map(raw.questions.map(q => [q.id, q])),
  cats = raw.categories;
const rng = seed => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const mk = (o = {}, seed = 7) => {
  const c = { now: 1e6, rand: rng(seed), bank, cats, who: { role: 'device' } };
  const teams = o.teams || [
    { name: 'أ', color: '#1F62E0', players: ['س', 'ص'] },
    { name: 'ب', color: '#D92B2B', players: ['ع'] },
  ];
  return { c, s: createMatch({ mode: 'classic', cats: ['saudi', 'football', 'anime', 'food', 'who', 'islamic'], ...o, teams }, c) };
};
const bad = (f, re) => assert.throws(f, e => e instanceof GameError && (!re || re.test(e.message)));
/** يفتح سؤالًا محددًا في مباراة */
const open = (x, id, value = 200) => {
  const q = bank.get(id);
  const cat = Object.keys(x.s.board)[0];
  x.s.board[cat][1] = { value, level: q.level, qid: id, done: false, by: null };
  x.s = apply(x.s, { type: 'pick', cat, i: 1 }, x.c);
  return x.s.cur;
};
const right = s => {
  const c = s.cur,
    q = c.q;
  if (c.opts) return { type: 'answer', value: c.opts.findIndex(o => o.ok) };
  if (q.type === 'order') return { type: 'answer', value: c.items.map((_, i) => c.items.findIndex(x => x.i === i)) };
  if (q.type === 'speed') return { type: 'answer', value: c.odd };
  if (TYPES[q.type].ready) return { type: 'judge', ok: true };
  return { type: 'answer', value: q.a };
};
const start = x => {
  const c = x.s.cur;
  if (c.stage === 'ready') x.s = apply(x.s, { type: 'start' }, x.c);
  if (c.stage === 'show') {
    x.c.now = c.showEnds;
    x.s = apply(x.s, { type: 'tick' }, x.c);
  }
};
const solve = x => {
  start(x);
  const q = x.s.cur.q;
  if (q.type === 'diff')
    for (const d of q.data.diffs) {
      const it = SCENES[q.data.scene].items[d];
      x.s = apply(x.s, { type: 'tap', x: it.x, y: it.y }, x.c);
    }
  else x.s = apply(x.s, right(x.s), x.c);
};

test('لوحة كاملة: 6 فئات × 5 قيم بدون تكرار', () => {
  const { s } = mk();
  const ids = Object.values(s.board)
    .flat()
    .map(x => x.qid);
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids).size, 30);
  Object.values(s.board).forEach(c =>
    assert.deepEqual(
      c.map(x => x.value),
      [100, 200, 300, 400, 500],
    ),
  );
});
test('إجابة صحيحة تضيف القيمة وينتقل الدور', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'saudi01', 300);
  solve(x);
  assert.equal(x.s.teams[0].score, 300);
  assert.equal(x.s.phase, 'reveal');
  x.s = apply(x.s, { type: 'next' }, x.c);
  assert.equal(x.s.turn, 1);
  assert.equal(x.s.phase, 'board');
});
test('خطأ ثم فرصة الخصم بنصف القيمة', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'saudi01', 400);
  x.s = apply(x.s, { type: 'judge', ok: false }, x.c);
  assert.equal(x.s.cur.team, 't2');
  assert.ok(x.s.cur.stolen);
  x.s = apply(x.s, { type: 'answer', value: 'رياض' }, x.c);
  assert.deepEqual(
    x.s.teams.map(t => t.score),
    [0, 200],
  );
});
test('عقوبة الخطأ وعدم النزول تحت الصفر', () => {
  const x = mk({ rules: { wrongPenalty: 0.5, steal: false } });
  x.s.turn = 0;
  x.s.teams[0].score = 150;
  open(x, 'saudi01', 400);
  x.s = apply(x.s, { type: 'judge', ok: false }, x.c);
  assert.equal(x.s.teams[0].score, 0);
  assert.equal(x.s.phase, 'reveal');
});
test('المؤقت: إيقاف واستئناف وانتهاء', () => {
  const x = mk();
  open(x, 'saudi01');
  x.c.now += 10000;
  x.s = apply(x.s, { type: 'pause' }, x.c);
  const left = x.s.cur.left;
  x.c.now += 99999;
  bad(() => apply(x.s, { type: 'answer', value: 'الرياض' }, x.c), /متوقف/);
  x.s = apply(x.s, { type: 'resume' }, x.c);
  assert.equal(x.s.cur.endsAt, x.c.now + left);
  x.c.now = deadline(x.s);
  x.s = apply(x.s, { type: 'tick' }, x.c);
  assert.ok(x.s.cur.timeUp);
  bad(() => apply(x.s, { type: 'answer', value: 'الرياض' }, x.c), /انتهى/);
});
test('سكب: بديل من نفس الفئة والمستوى والقيمة، ويستهلك الوسيلة', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'saudi13', 300);
  x.s = apply(x.s, { type: 'line', line: 'swap' }, x.c);
  const q = x.s.cur.q;
  assert.notEqual(q.id, 'saudi13');
  assert.equal(q.cat, 'saudi');
  assert.equal(q.level, 3);
  assert.equal(x.s.cur.value, 300);
  assert.equal(x.s.teams[0].lifelines.swap, 0);
  assert.equal(x.s.qn, 1);
});
test('قوقلها: 30 ثانية', () => {
  const x = mk();
  open(x, 'saudi13');
  x.c.now += 40000;
  x.s = apply(x.s, { type: 'line', line: 'google' }, x.c);
  assert.equal(x.s.cur.endsAt, x.c.now + 30000);
  assert.ok(x.s.cur.google);
});
test('دبلها: ضعف النقاط عند الصح فقط', () => {
  const x = mk();
  x.s.turn = 1;
  open(x, 'saudi13', 300);
  x.s = apply(x.s, { type: 'line', line: 'double' }, x.c);
  solve(x);
  assert.equal(x.s.teams[1].score, 600);
});
test('خذوه: الخصم يخسر إذا أخطأ والدور يرجع لصاحبها، وإذا أصاب يكسب', () => {
  for (const ok of [false, true]) {
    const x = mk();
    x.s.turn = 0;
    x.s.teams[1].score = 500;
    open(x, 'saudi13', 300);
    x.s = apply(x.s, { type: 'line', line: 'pass' }, x.c);
    assert.equal(x.s.cur.team, 't2');
    bad(() => apply(x.s, { type: 'line', line: 'pass' }, x.c));
    bad(() => apply(x.s, { type: 'line', line: 'swap' }, x.c));
    x.s = apply(x.s, { type: 'judge', ok }, x.c);
    assert.equal(x.s.teams[1].score, ok ? 800 : 200);
    assert.equal(x.s.phase, 'reveal');
    x.s = apply(x.s, { type: 'next' }, x.c);
    assert.equal(x.s.turn, ok ? 1 : 0);
  }
});
test('قفل عليه: يمنع صاحب السؤال من وسائله', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'saudi13');
  x.s = apply(x.s, { type: 'line', line: 'lock' }, x.c);
  assert.equal(x.s.teams[1].lifelines.lock, 0);
  for (const l of ['swap', 'google', 'planY', 'pass', 'double']) bad(() => apply(x.s, { type: 'line', line: l }, x.c), /قفل/);
});
test('الخطة ي: كل تأثير يعمل، والموقوف لا يظهر', () => {
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const x = mk({}, i + 1);
    x.s.turn = 0;
    x.s.teams.forEach(t => (t.score = 500));
    open(x, i % 2 ? 'saudi13' : 'saudi15', 300);
    const c0 = x.s.cur;
    x.s = apply(x.s, { type: 'line', line: 'planY' }, x.c);
    const e = x.s.cur.plan.effect,
      c = x.s.cur,
      [a, b] = x.s.teams;
    seen.add(e);
    if (e === 'time_plus') assert.equal(c.endsAt, c0.endsAt + 20000);
    if (e === 'time_half') assert.equal(c.endsAt - x.c.now, (c0.endsAt - x.c.now) / 2);
    if (e === 'first_letter') assert.equal(c.letter, 'ح');
    if (e === 'remove2') assert.equal(c.opts.filter(o => o.gone && !o.ok).length, 2);
    if (e === 'value_half') assert.equal(c.value, 150);
    if (e === 'steal_points') assert.deepEqual([a.score, b.score], [600, 400]);
    if (e === 'lose_points') assert.equal(a.score, 450);
    if (e === 'gift') assert.equal(b.score, 550);
    if (e === 'bonus') {
      solve(x);
      assert.equal(x.s.teams[0].score, 900);
    }
    if (e === 'extra_try') {
      x.s = apply(x.s, { type: 'judge', ok: false }, x.c);
      assert.equal(x.s.phase, 'question');
      assert.ok(!x.s.cur.stolen);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(PLANY).sort());
  const x = mk({ rules: { planY: Object.fromEntries(Object.keys(PLANY).map(k => [k, k === 'gift'])) } });
  open(x, 'saudi13');
  x.s = apply(x.s, { type: 'line', line: 'planY' }, x.c);
  assert.equal(x.s.cur.plan.effect, 'gift');
});
test('منع الوسيلة بعد استنفادها والحد لكل سؤال', () => {
  const x = mk({ rules: { lifelines: { double: 1, google: 5 }, lifelinesPerQuestion: 2 } });
  x.s.turn = 0;
  open(x, 'saudi13');
  x.s = apply(x.s, { type: 'line', line: 'double' }, x.c);
  x.s = apply(x.s, { type: 'line', line: 'google' }, x.c);
  bad(() => apply(x.s, { type: 'line', line: 'planY' }, x.c), /الحد/);
  solve(x);
  x.s = apply(x.s, { type: 'next' }, x.c);
  x.s.turn = 0;
  open(x, 'saudi16');
  bad(() => apply(x.s, { type: 'line', line: 'double' }, x.c), /خلصت/);
});
test('منع تكرار العملية ورفض الطلب المتأخر', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'saudi01', 300);
  const a = { ...right(x.s), aid: 'abc' };
  const s1 = apply(x.s, a, x.c),
    s2 = apply(s1, a, x.c);
  assert.equal(s2, s1);
  assert.equal(s2.teams[0].score, 300);
  bad(() => apply(x.s, { ...right(x.s), n: 99 }, x.c), /انتهى/);
});
test('الصلاحيات: اللاعب لا يجاوب عن غيره ولا يحكم، والمشاهد لا يفعل شيئًا', () => {
  const x = mk({ hostMode: 'auto' });
  x.s.turn = 0;
  const cat = Object.keys(x.s.board)[0];
  const as = who => ({ ...x.c, who });
  bad(() => apply(x.s, { type: 'pick', cat, i: 0 }, as({ role: 'player', team: 't2' })), /صلاحيتك/);
  bad(() => apply(x.s, { type: 'pick', cat, i: 0 }, as({ role: 'screen' })));
  open(x, 'saudi01');
  bad(() => apply(x.s, { type: 'answer', value: 'الرياض' }, as({ role: 'player', team: 't2' })));
  bad(() => apply(x.s, { type: 'judge', ok: true }, as({ role: 'player', team: 't2' })));
  bad(() => apply(x.s, { type: 'adjust', team: 't1', d: 900 }, as({ role: 'player', team: 't1' })));
  apply(x.s, { type: 'answer', value: 'الرياض' }, as({ role: 'player', team: 't1' }));
});
test('العرض لا يكشف الإجابة إلا لمن يحق له', () => {
  const x = mk();
  x.s.turn = 0;
  for (const id of ['saudi01', 'saudi07', 'saudi18', 'saudi12', 'mixed13', 'football30']) {
    const y = { ...x, s: structuredClone(x.s) };
    open(y, id);
    const ans = bank.get(id).a;
    for (const who of [{ role: 'screen' }, { role: 'player', team: 't1', pid: 'z' }]) {
      const v = viewFor(y.s, who);
      assert.equal(v.cur.answer, null, id);
      assert.ok(!v.cur.opts?.some(o => 'ok' in o));
      if (!bank.get(id).opts && id !== 'saudi18') assert.ok(!JSON.stringify(v).includes(JSON.stringify(ans).slice(1, -1)), id);
    }
    assert.equal(viewFor(y.s, { role: 'host' }).cur.answer, ans);
  }
});
test('كل أنواع الأسئلة الـ17 تُلعب وتُحتسب', () => {
  const done = new Set();
  for (const type of Object.keys(TYPES))
    for (const q of raw.questions.filter(q => q.type === type)) {
      const x = mk();
      x.s.turn = 0;
      open(x, q.id, 100);
      solve(x);
      assert.equal(x.s.phase, 'reveal', q.id);
      assert.ok(x.s.cur.result.ok, q.id);
      assert.equal(x.s.teams[0].score, 100, q.id);
      done.add(type);
    }
  assert.equal(done.size, 17);
});
test('التلميحات تنقص النقاط، والاختلافات والعداد نقاط جزئية', () => {
  const x = mk();
  x.s.turn = 0;
  open(x, 'football30', 500);
  x.s = apply(x.s, { type: 'hint' }, x.c);
  x.s = apply(x.s, { type: 'hint' }, x.c);
  solve(x);
  assert.equal(x.s.teams[0].score, 300);
  const y = mk();
  y.s.turn = 0;
  open(y, 'family09', 200);
  const q = y.s.cur.q,
    it = SCENES[q.data.scene].items[q.data.diffs[0]];
  y.s = apply(y.s, { type: 'tap', x: it.x, y: it.y }, y.c);
  y.s = apply(y.s, { type: 'tap', x: it.x, y: it.y }, y.c);
  y.c.now = deadline(y.s);
  y.s = apply(y.s, { type: 'tick' }, y.c);
  assert.equal(y.s.teams[0].score, 50);
  const z = mk();
  z.s.turn = 0;
  open(z, 'saudi12', 200);
  start(z);
  for (let i = 0; i < 5; i++) z.s = apply(z.s, { type: 'count' }, z.c);
  z.s = apply(z.s, { type: 'judge', ok: false }, z.c);
  assert.equal(z.s.teams[0].score, 100);
});
test('مباريات كاملة عشوائية في كل الأوضاع حتى إعلان النتيجة', () => {
  for (const mode of ['classic', 'party', 'quick'])
    for (let k = 0; k < 40; k++) {
      const nT = 2 + (k % (mode === 'classic' ? 3 : 5)),
        rand = rng(k + 11);
      const x = mk(
        {
          mode,
          hostMode: k % 2 ? 'auto' : 'presenter',
          simul: mode === 'quick' && k % 3 === 0,
          difficulty: ['easy', 'mixed', 'hard'][k % 3],
          rules: { rounds: k % 4 === 0 ? 3 : 0, tie: k % 5 ? 'break' : 'allow', party: { minutes: 5 } },
          teams: Array.from({ length: nT }, (_, i) => ({ name: 'ف' + i, players: [] })),
        },
        k + 1,
      );
      if (x.s.phase === 'next') x.s = apply(x.s, { type: 'begin' }, x.c);
      let i = 0,
        ids = [];
      while (x.s.phase !== 'over' && i++ < 3000) {
        x.c.now += 1500;
        const c = x.s.cur,
          r = rand();
        try {
          if (x.s.phase === 'board') {
            const cells = Object.entries(x.s.board)
              .flatMap(([c, a]) => a.map((y, i) => (y.done ? null : [c, i])))
              .filter(Boolean);
            const [cat, j] = cells[Math.floor(r * cells.length)];
            x.s = apply(x.s, { type: 'pick', cat, i: j }, x.c);
          } else if (x.s.phase === 'reveal') {
            ids.push(c.q.id);
            x.s = apply(x.s, { type: 'next' }, x.c);
          } else if (c.simul) {
            const t = x.s.teams.find(t => !c.answers[t.id]);
            x.s = apply(x.s, { type: 'answer', team: t.id, value: Math.floor(r * c.opts.length) }, x.c);
          } else if (c.race) x.s = apply(x.s, r < 0.6 ? { type: 'judge', ok: true, team: c.race[0] } : { type: 'judge', ok: false }, x.c);
          else if (c.stage !== 'ask') start(x);
          else if (r < 0.25 && mode !== 'quick') x.s = apply(x.s, { type: 'line', line: Object.keys(LIFELINES)[Math.floor(rand() * 6)] }, x.c);
          else if (r < 0.65) solve(x);
          else if (r < 0.8 && c.endsAt) {
            x.c.now = c.endsAt;
            x.s = apply(x.s, { type: 'tick' }, x.c);
            if (x.s.cur?.timeUp && x.s.phase === 'question') x.s = apply(x.s, { type: 'judge', ok: false }, x.c);
          } else x.s = apply(x.s, { type: 'skip' }, x.c);
        } catch (e) {
          if (!(e instanceof GameError)) throw e;
        }
      }
      assert.equal(x.s.phase, 'over', mode + k);
      assert.equal(new Set(x.s.used).size, x.s.used.length, 'تكرار');
      assert.ok(x.s.teams.every(t => t.score >= 0));
      const top = Math.max(...x.s.teams.map(t => t.score));
      if (x.s.winner) assert.equal(x.s.teams.find(t => t.id === x.s.winner).score, top);
      const z = summarize(x.s);
      assert.ok(z.ms > 0 && z.count === x.s.qn);
      JSON.stringify(viewFor(x.s, { role: 'screen' }));
    }
});
test('أسئلة المباراة الجديدة تتجنب ما ظهر سابقًا', () => {
  const a = mk(),
    seen = Object.values(a.s.board)
      .flat()
      .map(x => x.qid);
  const b = mk({ seen }, 9);
  assert.equal(
    Object.values(b.s.board)
      .flat()
      .filter(x => seen.includes(x.qid)).length,
    0,
  );
});
test('ضبط القواعد يرفض القيم الشاذة', () => {
  const r = cleanRules({ time: 1e9, values: ['x', -5, 1e9], lifelines: { swap: -3 }, wrongPenalty: 'a' });
  assert.equal(r.time, 300);
  assert.equal(r.lifelines.swap, 0);
  assert.equal(r.values.length, 5);
  assert.equal(r.wrongPenalty, 0);
  assert.deepEqual(cleanRules({}), cleanRules(DEFAULT_RULES));
});

test('السريعة: الفئة ما تتكرر في ثلاثة أسئلة متتالية', () => {
  for (let seed = 1; seed < 12; seed++) {
    const c = { now: 1e6, rand: rng(seed), bank, cats, who: { role: 'device' } };
    let s = createMatch(
      {
        mode: 'quick',
        teams: [
          { name: 'أ', color: '#111111' },
          { name: 'ب', color: '#222222' },
        ],
      },
      c,
    );
    s = apply(s, { type: 'begin' }, c);
    const seq = [];
    for (let g = 0; g < 60 && s.phase !== 'over' && !s.tiebreak; g++) {
      if (s.phase === 'question') {
        seq.push(s.cur.q.cat);
        s = apply(s, { type: 'skip' }, c);
      } else s = apply(s, { type: 'next' }, c);
    }
    assert.ok(seq.length >= 10, String(seq.length));
    seq.forEach((x, i) => assert.ok(!seq.slice(Math.max(0, i - 3), i).includes(x), seq.join()));
  }
});
