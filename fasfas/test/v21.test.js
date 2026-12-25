// الإصدار 2.1: الأسئلة لا تخرج من الخادم، كابتن لكل فريق، والأوقات القصيرة
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../server/index.js';
import { createMatch, apply, viewFor, GameError } from '../public/shared/engine.js';
import { DEFAULT_RULES, cleanRules } from '../public/shared/config.js';
import { deal } from '../server/deal.js';
import { Phone } from './scenarios.test.js';
const raw = JSON.parse(fs.readFileSync(new URL('../content/bank.json', import.meta.url)));
const live = { map: new Map(raw.questions.map(q => [q.id, q])), cats: raw.categories };
const T = [{ name: 'أ' }, { name: 'ب' }];
const boot = () => start({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')), quiet: true });
const CATS = ['saudi', 'football', 'anime', 'food', 'who', 'knowledge'];

test('لا يصل للمتصفح أي سؤال أو إجابة، ولا اسم ملف يكشفها', async () => {
  const S = await boot(),
    u = `http://127.0.0.1:${S.port}/`,
    get = async p => {
      const r = await fetch(u + p);
      return { s: r.status, t: await r.text(), type: r.headers.get('content-type') };
    };
  try {
    const c = await get('catalog.json'),
      j = JSON.parse(c.t);
    assert.equal(j.total, raw.questions.length);
    assert.equal(
      j.index.reduce((n, x) => n + x[4], 0),
      j.total,
    );
    for (const q of raw.questions) {
      if (raw.categories.some(c => c.name === q.q)) continue; // «من أنا؟» اسم فئة أيضًا
      assert.ok(!c.t.includes(JSON.stringify(q.q)), q.id);
      if (q.media?.src) assert.ok(!c.t.includes(q.media.src), q.id);
    }
    assert.deepEqual(JSON.parse((await get('bank.json')).t).questions, []); // للنسخ القديمة على الأجهزة
    for (const p of ['content/bank.json', '../content/bank.json', '%2e%2e/content/bank.json', 'data/bank.json', 'content/01.txt'])
      assert.ok(!/السعودية|الرياض/.test((await get(p)).t), p);
    for (const m of j.media) {
      assert.match(m, /^media\/(x|u)\//);
      assert.equal((await fetch(u + m)).status, 200);
    }
    assert.match((await get(j.media.find(m => m.endsWith('.svg')))).type, /svg/);
    assert.equal((await get('media/x/../flags/nope.svg')).s, 404);
  } finally {
    await S.stop();
  }
});

test('توزيع أسئلة الجهاز الواحد: يكفي المباراة فقط، بلا تكرار، وكل الأوضاع تكمل به', () => {
  for (const mode of ['classic', 'party', 'quick'])
    for (const [k, difficulty] of ['easy', 'mixed', 'hard'].entries()) {
      const cats = mode === 'classic' ? CATS : [],
        qs = deal({ mode, cats, difficulty, teams: 2, kids: !k }, live, Math.random);
      assert.equal(new Set(qs.map(q => q.id)).size, qs.length);
      assert.ok(qs.length < 130, mode + qs.length);
      const c = { now: 1, rand: Math.random, bank: new Map(qs.map(q => [q.id, q])), cats: live.cats, who: { role: 'device' } };
      let s = createMatch({ mode, cats, difficulty, teams: T, kids: !k }, c),
        n = 0;
      if (s.phase === 'next') s = apply(s, { type: 'begin' }, c);
      while (s.phase !== 'over' && n++ < 400) {
        c.now += 20e3;
        if (s.phase === 'board') {
          const cat = Object.keys(s.board).find(x => s.board[x].some(y => !y.done));
          s = apply(s, { type: 'pick', cat, i: s.board[cat].findIndex(y => !y.done) }, c);
        } else if (s.phase === 'question') {
          if (mode === 'classic' && n < 4 && !s.cur.lines.length) s = apply(s, { type: 'line', line: 'swap' }, c); // البديل موجود في الحزمة
          s = apply(s, s.cur.race ? { type: 'judge', ok: true, team: s.cur.race[0] } : { type: 'skip' }, c);
        } else s = apply(s, { type: 'next' }, c);
      }
      assert.equal(s.phase, 'over');
      if (mode === 'classic') assert.ok(s.used.length >= 30);
      if (mode === 'quick') assert.ok(s.qn >= 10);
      if (mode === 'party') assert.ok(s.qn >= 28, 'انتهت مبكرًا ' + s.qn);
    }
  assert.throws(() => deal({ mode: 'classic', cats: [] }, live, Math.random), GameError);
  const used = raw.questions.slice(0, 300).map(q => q.id);
  assert.ok(!deal({ mode: 'party', teams: 2, used }, live, Math.random).some(q => used.includes(q.id)));
});

test('الأوقات: خيارات 10 ثوانٍ، وباقي الأسئلة 20، والأطفال أطول', () => {
  assert.equal(DEFAULT_RULES.quick.time, 10);
  const time = (id, kids, rules) => {
    const q = live.map.get(id),
      c = { now: 1, rand: Math.random, bank: live.map, cats: live.cats, who: { role: 'device' } },
      s = createMatch({ mode: 'classic', cats: ['saudi'], teams: T, kids, rules }, c);
    s.board.saudi[0].qid = q.id;
    return apply(s, { type: 'pick', cat: 'saudi', i: 0 }, c).cur.time;
  };
  const by = t => raw.questions.find(q => q.type === t).id;
  assert.deepEqual([time(by('mc')), time(by('tf')), time(by('text')), time(by('riddle')), time(by('mime'))], [10, 10, 20, 30, 90]);
  assert.deepEqual([time(by('mc'), true), time(by('text'), true)], [20, 35]);
  assert.equal(time(by('mc'), false, cleanRules({ choiceTime: 25 })), 25); // المقدم يقدر يغيّره
});

test('الترتيب: مكان كل عنصر الصحيح لا يصل للاعبين قبل الإجابة', () => {
  const c = { now: 1, rand: Math.random, bank: live.map, cats: live.cats, who: { role: 'device' } },
    q = raw.questions.find(q => q.type === 'order');
  let s = createMatch({ mode: 'classic', cats: ['saudi'], teams: T }, c);
  s.board.saudi[0].qid = q.id;
  s = apply(s, { type: 'pick', cat: 'saudi', i: 0 }, c);
  const v = viewFor(s, { role: 'player', team: s.teams[s.turn].id });
  assert.deepEqual(
    v.cur.items.map(x => x.i),
    v.cur.items.map((_, i) => i),
  );
  const value = q.data.items.map(t => v.cur.items.find(x => x.t === t).i);
  assert.ok(apply(s, { type: 'answer', value }, c).cur.result.ok);
});

test('الكابتن وحده يختار ويجاوب، ويتغيّر من المنشئ أو منه، وينوب عنه زميله إذا انقطع', async () => {
  const S = await boot(),
    [H, A1, A2, B1] = Array.from({ length: 4 }, () => new Phone(S.port)),
    all = [H, A1, A2, B1];
  try {
    const { code } = await H.call('create', { setup: { mode: 'classic', cats: CATS, teams: T }, name: 'المقدم' });
    for (const [p, name, team] of [
      [A1, 'سعد', 't1'],
      [A2, 'نورة', 't1'],
      [B1, 'فهد', 't2'],
    ]) {
      p.cred = await p.call('join', { code, name, role: 'player' });
      await p.call('lobby', { op: 'team', team });
    }
    await H.until(p => p.room.caps?.t2);
    assert.deepEqual(H.room.caps, { t1: A1.cred.pid, t2: B1.cred.pid });
    await assert.rejects(A2.call('lobby', { op: 'captain', pid: A2.cred.pid }), /الكابتن أو منشئ/);
    await assert.rejects(B1.call('lobby', { op: 'captain', pid: A2.cred.pid }), /الكابتن أو منشئ/);
    await H.call('lobby', { op: 'start' });
    for (const p of all) await p.until(p => p.v?.phase === 'board');
    if (H.v.turn !== 't1') await H.act({ type: 'skipTurn', to: 't1' });
    await A2.until(p => p.v.turn === 't1');
    assert.equal(A2.v.who.cap, false);
    await assert.rejects(A2.act({ type: 'pick', cat: 'saudi', i: 0 }), /كابتن/);
    await A1.call('lobby', { op: 'captain', pid: A2.cred.pid }); // يسلّمها لزميله
    await A2.until(p => p.v.who.cap);
    await assert.rejects(A1.act({ type: 'pick', cat: 'saudi', i: 0 }), /كابتن/);
    A2.end(); // انقطع الكابتن: ينوب زميله ولا تتجمد المباراة
    await A1.until(p => p.v.who.cap);
    await A1.act({ type: 'pick', cat: 'saudi', i: 0 });
    await A1.until(p => p.v.phase === 'question');
    const back = new Phone(S.port);
    all.push(back);
    await back.call('join', { code, pid: A2.cred.pid, key: A2.cred.key });
    await A1.until(p => !p.v.who.cap); // رجع، فرجعت له
    await back.until(p => p.v?.who.cap);
    await H.call('lobby', { op: 'move', pid: A2.cred.pid, team: 't2' }); // نقل الكابتن لفريق ثاني
    await A1.until(p => p.v.who.cap && p.room.caps.t2 === B1.cred.pid);
  } finally {
    all.forEach(p => p.end());
    await S.stop();
  }
});
