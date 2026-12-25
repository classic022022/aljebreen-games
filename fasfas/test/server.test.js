import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { io } from 'socket.io-client';
const CODE = 'TEST-SETUP-CODE';
process.env.SETUP_HASH = crypto.createHash('sha256').update(CODE).digest('hex');
process.env.APP_SECRET = 'test-secret';
process.env.DB_SCHEMA = 'test_' + Date.now();
const { start } = await import('../server/index.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')),
  wait = ms => new Promise(r => setTimeout(r, ms));
class C {
  constructor(port) {
    this.port = port;
    this.s = io(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.s.on('room', r => (this.room = r));
    this.s.on('view', v => {
      this.v = v.view;
      this.views = (this.views || 0) + 1;
    });
    this.s.on('snap', b => (this.snap = b));
    this.s.on('closed', m => (this.closed = m));
  }
  call(e, d) {
    return new Promise((ok, no) => this.s.timeout(4000).emit(e, d, (er, r) => (er ? no(er) : r.error ? no(new Error(r.error)) : ok(r))));
  }
  act(a) {
    return this.call('act', { aid: crypto.randomUUID(), ...a });
  }
  async until(f, ms = 4000) {
    const t = Date.now();
    while (!f(this)) {
      if (Date.now() - t > ms) throw new Error('timeout ' + f);
      await wait(10);
    }
  }
  end() {
    this.s.disconnect();
  }
}
const T2 = [
    { name: 'أ', color: '#1F62E0' },
    { name: 'ب', color: '#D92B2B' },
  ],
  setup = o => ({ mode: 'classic', teams: T2, cats: ['saudi', 'football', 'food'], playAs: 'presenter', ...o });

test('غرفة بمقدم وأربعة لاعبين وشاشة: انضمام بالرمز، مزامنة، إخفاء الإجابة، ومنع التكرار', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }),
    c = Array.from({ length: 6 }, () => new C(S.port)),
    [H, A1, A2, B1, B2, TV] = c;
  try {
    const r = await H.call('create', { setup: setup(), name: 'المقدم' });
    assert.match(r.code, /^\d{6}$/);
    await assert.rejects(A1.call('join', { code: '000000', name: 'x', role: 'player' }), /ما لقينا/);
    for (const [x, n] of [
      [A1, 'سعد'],
      [A2, 'سعد'],
      [B1, 'نورة'],
      [B2, 'فهد'],
    ])
      x.cred = await x.call('join', { code: r.code, name: n, role: 'player' });
    await TV.call('join', { code: r.code, name: 'تلفزيون', role: 'screen' });
    await A1.call('lobby', { op: 'team', team: 't1' });
    await A2.call('lobby', { op: 'team', team: 't1' });
    await B1.call('lobby', { op: 'team', team: 't2' });
    await B2.call('lobby', { op: 'team', team: 't2' });
    await assert.rejects(A1.call('lobby', { op: 'start' }), /لمنشئ/);
    await assert.rejects(TV.call('lobby', { op: 'team', team: 't1' }));
    assert.deepEqual(
      H.room.members.filter(m => m.role === 'player').map(m => m.name),
      ['سعد', 'سعد 2', 'نورة', 'فهد'],
    );
    await H.call('lobby', { op: 'start' });
    await TV.until(x => x.v?.phase === 'board');
    for (const x of c) await x.until(y => y.v?.phase === 'board');
    for (let i = 0; i < 6; i++) {
      const turn = H.v.turn,
        P = turn === 't1' ? A1 : B1, // أول من دخل الفريق هو الكابتن
        Mate = turn === 't1' ? A2 : B2,
        Foe = turn === 't1' ? B1 : A1;
      const cat = Object.keys(P.v.board).find(k => P.v.board[k].some(x => !x.done)),
        j = P.v.board[cat].findIndex(x => !x.done);
      await assert.rejects(Foe.act({ type: 'pick', cat, i: j }), /صلاحيتك/);
      await assert.rejects(Mate.act({ type: 'pick', cat, i: j }), /كابتن/);
      await P.act({ type: 'pick', cat, i: j });
      for (const x of c) await x.until(y => y.v.phase === 'question' && y.v.cur.n === i + 1);
      assert.ok(H.v.cur.answer);
      for (const x of [A1, B1, TV]) {
        if (x.v.cur.type === 'mime' && x.v.cur.isActor) assert.ok(x.v.cur.answer);
        else assert.equal(x.v.cur.answer, null);
        assert.equal(x.v.cur.q, H.v.cur.q);
      }
      await assert.rejects(P.act({ type: 'judge', ok: true }), /صلاحيتك/);
      if (H.v.cur.stage === 'ready') await H.act({ type: 'start' });
      const before = H.v.teams.find(t => t.id === turn).score,
        val = H.v.cur.worth,
        aid = 'same' + i,
        a = { type: 'judge', ok: true, aid, n: H.v.cur.n };
      const out = H.v.cur.opts ? { type: 'answer', aid, n: H.v.cur.n, value: H.v.cur.opts.findIndex(o => o.t === H.v.cur.answer) } : a;
      await Promise.all([H.call('act', out), H.call('act', out), H.call('act', out)]);
      for (const x of c) await x.until(y => y.v.phase === 'reveal');
      for (const x of c) assert.equal(x.v.teams.find(t => t.id === turn).score, before + val);
      assert.ok(TV.v.cur.answer);
      await H.act({ type: 'next' });
      for (const x of c) await x.until(y => y.v.phase === 'board' || y.v.phase === 'over');
    }
    // انقطاع ورجوع بنفس الهوية، ورفض مفتاح مزور
    A1.end();
    await H.until(x => x.room.members.find(m => m.name === 'سعد').on === false);
    const A = new C(S.port);
    await assert.rejects(A.call('join', { code: r.code, pid: A1.cred.pid, key: 'bad' }), /انتهت مشاركتك/);
    await A.call('join', { code: r.code, pid: A1.cred.pid, key: A1.cred.key });
    await A.until(x => x.v?.phase === 'board');
    assert.equal(A.room.me.team, 't1');
    assert.deepEqual(
      A.v.teams.map(t => t.score),
      H.v.teams.map(t => t.score),
    );
    A.end();
    await H.act({ type: 'end' });
    await TV.until(x => x.v.phase === 'over');
    assert.equal(S.store.all('matches').length, 1);
    assert.ok(S.store.all('match_events').length > 10);
    await H.call('lobby', { op: 'again' });
    await TV.until(x => x.v.phase === 'board');
  } finally {
    c.forEach(x => x.end());
    await S.stop();
  }
});
test('وضع تلقائي: المنشئ يلعب، الخصم يحكم التمثيل، والانتقال تلقائي', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }),
    [H, B] = [new C(S.port), new C(S.port)];
  try {
    const r = await H.call('create', { setup: setup({ playAs: 'player', rules: { revealTime: 3, steal: false } }), name: 'جبرين' });
    await B.call('join', { code: r.code, name: 'خالد', role: 'player' });
    await B.call('lobby', { op: 'team', team: 't2' });
    await H.call('lobby', { op: 'start' });
    await H.until(x => x.v);
    await B.until(x => x.v);
    const rm = S.rooms.rooms.get(r.code);
    const cell = rm.match.board.football[0];
    cell.qid = 'football06';
    rm.match.turn = 0;
    await H.act({ type: 'pick', cat: 'football', i: 0 });
    await B.until(x => x.v.phase === 'question');
    assert.ok(H.v.cur.isActor && H.v.cur.answer);
    assert.ok(B.v.cur.canJudge && B.v.cur.answer);
    await H.act({ type: 'start' });
    await assert.rejects(H.act({ type: 'judge', ok: true }));
    await B.act({ type: 'judge', ok: true });
    await H.until(x => x.v.phase === 'reveal');
    assert.equal(H.v.teams[0].score, 100);
    await H.until(x => x.v.phase === 'board', 5000);
    assert.equal(H.v.turn, 't2');
  } finally {
    H.end();
    B.end();
    await S.stop();
  }
});
test('السباق السريع أونلاين: الكل يجاوب معًا والأسرع ياخذ مكافأة', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }),
    [H, B] = [new C(S.port), new C(S.port)];
  try {
    const r = await H.call('create', {
      setup: setup({ mode: 'quick', playAs: 'player', cats: [], rules: { quick: { questions: 4 }, revealTime: 3 } }),
      name: 'أ',
    });
    await B.call('join', { code: r.code, name: 'ب', role: 'player' });
    await B.call('lobby', { op: 'team', team: 't2' });
    await H.call('lobby', { op: 'start' });
    await B.until(x => x.v?.phase === 'question');
    const ok = S.rooms.rooms.get(r.code).match.cur.opts.findIndex(o => o.ok);
    await H.act({ type: 'answer', value: ok });
    await B.until(x => x.v.cur.answers.t1);
    assert.equal(B.v.cur.answers.t1.i, null);
    await wait(700);
    await B.act({ type: 'answer', value: ok });
    await H.until(x => x.v.phase === 'reveal');
    const [a, b] = H.v.teams.map(t => t.score);
    assert.ok(a > b && b > 100, `${a} ${b}`);
  } finally {
    H.end();
    B.end();
    await S.stop();
  }
});
test('إعادة تشغيل الخادم مع ضياع بياناته: الغرفة ترجع من نسخة المنشئ المشفرة، والمزوّرة مرفوضة', async () => {
  let S = await start({ port: 0, dataDir: tmp(), quiet: true });
  const H = new C(S.port),
    B = new C(S.port),
    D = new C(S.port);
  const r = await H.call('create', { setup: setup(), name: 'م' }),
    b = await B.call('join', { code: r.code, name: 'ل', role: 'player' });
  await B.call('lobby', { op: 'team', team: 't1' });
  const d = await D.call('join', { code: r.code, name: 'ل2', role: 'player' });
  await D.call('lobby', { op: 'team', team: 't2' });
  await H.call('lobby', { op: 'start' });
  await H.act({ type: 'adjust', team: 't1', d: 700 });
  const cat = 'food';
  await H.act({ type: 'pick', cat, i: 0 });
  await H.until(x => x.v?.phase === 'question');
  await wait(80);
  const snap = H.snap,
    q = H.v.cur.q;
  [H, B, D].forEach(x => x.end());
  await S.stop();
  S = await start({ port: 0, dataDir: tmp(), quiet: true });
  const H2 = new C(S.port),
    B2 = new C(S.port);
  try {
    await assert.rejects(B2.call('join', { code: r.code, pid: b.pid, key: b.key }), /ما لقينا/);
    await assert.rejects(H2.call('join', { ...r, snap: snap.slice(0, -8) + 'AAAAAAA=' }), /ما لقينا/);
    await H2.call('join', { ...r, snap });
    await H2.until(x => x.v);
    assert.equal(H2.v.cur.q, q);
    assert.equal(H2.v.teams[0].score, 700);
    await B2.call('join', { code: r.code, pid: b.pid, key: b.key });
    await B2.until(x => x.v);
    assert.equal(B2.v.cur.q, q);
  } finally {
    H2.end();
    B2.end();
    await S.stop();
  }
});
test('غياب المنشئ: لاعب يستلم مكانه', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }),
    H = new C(S.port),
    B = new C(S.port);
  try {
    const r = await H.call('create', { setup: setup(), name: 'م' });
    await B.call('join', { code: r.code, name: 'ل', role: 'player' });
    await assert.rejects(B.call('lobby', { op: 'claim' }), /موجود/);
    H.end();
    await B.until(x => !x.room.members[0].on);
    S.rooms.rooms.get(r.code).members[0].left = Date.now() - 61e3;
    await B.call('lobby', { op: 'claim' });
    assert.equal(B.room.me.role, 'host');
  } finally {
    B.end();
    await S.stop();
  }
});

const dbs = [['ملفات', null]];
if (process.env.TEST_DATABASE_URL) dbs.push(['PostgreSQL', process.env.TEST_DATABASE_URL]);
for (const [nm, url] of dbs)
  test(`الإدارة كاملة على ${nm}`, async () => {
    if (url) process.env.DATABASE_URL = url;
    else delete process.env.DATABASE_URL;
    const dir = tmp();
    let S = await start({ port: 0, dataDir: dir, quiet: true }),
      ck = '';
    const B = () => `http://localhost:${S.port}/api/admin/`;
    const call = async (p, body, { raw, h = {}, cookie = ck } = {}) => {
      const r = await fetch(
        B() + p,
        body === undefined
          ? { headers: { cookie } }
          : {
              method: 'POST',
              headers: { 'x-fasfas': '1', cookie, 'content-type': raw ? 'application/octet-stream' : 'application/json', ...h },
              body: raw ? body : JSON.stringify(body),
            },
      );
      const sc = r.headers.get('set-cookie');
      if (sc) ck = sc.split(';')[0];
      const ct = r.headers.get('content-type') || '';
      return {
        s: r.status,
        sc,
        j: ct.includes('application/json') && !r.headers.get('content-disposition') ? await r.json() : null,
        b: ct.includes('application/json') && !r.headers.get('content-disposition') ? null : Buffer.from(await r.arrayBuffer()),
      };
    };
    try {
      assert.equal((await call('questions')).s, 401);
      assert.equal((await call('setup', { code: 'WRONG', name: 'مالك', pass: '12345678' })).s, 400);
      assert.equal((await call('setup', { code: CODE, name: 'مالك', pass: '123' })).s, 400);
      const su = await call('setup', { code: CODE, name: 'مالك', pass: 'pass-word-1' });
      assert.equal(su.s, 200);
      assert.match(su.sc, /HttpOnly/i);
      assert.match(su.sc, /SameSite=Strict/i);
      assert.equal((await call('setup', { code: CODE, name: 'ثاني', pass: 'pass-word-1' })).s, 400);
      const own = ck;
      assert.equal(
        (await fetch(B() + 'rules', { method: 'POST', headers: { cookie: ck, 'content-type': 'application/json' }, body: '{}' })).status,
        403,
      );
      let all = (await call('questions')).j;
      const base = all.questions.length;
      assert.ok(base >= 500);
      const nq = { cat: 'saudi', type: 'text', level: 2, q: 'سؤال اختبار فريد عن شي معين؟', a: 'جواب', status: 'approved' };
      assert.match((await call('questions', nq)).j.error, /مصدر/);
      const ok = (await call('questions', { ...nq, source: 'مرجع', verified: '2026-12-24' })).j;
      assert.equal(ok.status, 'approved');
      const live = async () => await (await fetch(`http://localhost:${S.port}/catalog.json`)).json(),
        has = id => S.content.live().map.has(id);
      assert.ok(has(ok.id));
      await call('questions', { ...ok, recheck: '2020-01-01', status: 'review' });
      assert.ok(!has(ok.id));
      assert.equal((await call('questions/status', { ids: [ok.id], status: 'approved' })).j.bad.length, 1);
      assert.equal((await call('questions/status', { ids: ['saudi01'], status: 'stopped' })).j.done.length, 1);
      assert.ok(!has('saudi01'));
      const code = (await call('users/invite', { role: 'editor' })).j.code;
      ck = '';
      assert.equal((await call('accept', { code, name: 'محرر', pass: 'editor-pass' })).s, 200);
      assert.equal((await call('accept', { code, name: 'محرر2', pass: 'editor-pass' })).s, 400);
      assert.equal((await call('questions', { ...nq, q: 'سؤال المحرر الجديد؟', source: 'مرجع', verified: '2026-12-24' })).j.status, 'review');
      for (const p of ['rules', 'categories', 'questions/delete', 'questions/status', 'users/invite', 'restore'])
        assert.equal((await call(p, {})).s, 403, p);
      ck = own;
      for (const fmt of ['xlsx', 'csv']) {
        const f = (await call('export?fmt=' + fmt)).b;
        const pv = (await call('import', f, { raw: 1 })).j;
        assert.ok(!pv.error, pv.error);
        assert.equal(pv.rows.length, base + 2, fmt);
        assert.equal(pv.rows.filter(r => r.errors.length).length, 0, JSON.stringify(pv.rows.find(r => r.errors.length)));
        assert.ok(pv.rows.every(r => r.update));
      }
      const csv =
        '\ufeffالفئة,النوع,المستوى,السؤال,الإجابة,خيارات خاطئة,المصدر,آخر تحقق\r\nالسعودية,اختيار من متعدد,3,"سؤال مستورد, بفاصلة؟",نعم,لا؛ يمكن؛ ربما,مرجع,2026-12-24\r\nفئة وهمية,,1,س؟,ج,,,\r\nالسعودية,,1,ما عاصمة المملكة العربية السعودية؟,الرياض,,,\r\n';
      const pv = (await call('import', Buffer.from(csv), { raw: 1 })).j.rows;
      assert.equal(pv.length, 3);
      assert.equal(pv[1].errors.length, 1);
      assert.ok(pv[2].dup);
      assert.deepEqual((await call('import?commit=1', Buffer.from(csv), { raw: 1 })).j, { ok: 1, skip: 2 });
      all = (await call('questions')).j;
      const im = all.questions.find(q => q.q === 'سؤال مستورد, بفاصلة؟');
      assert.equal(im.status, 'review');
      assert.deepEqual(im.opts, ['لا', 'يمكن', 'ربما']);
      const png = fs.readFileSync(new URL('../public/icons/icon-192.png', import.meta.url));
      const m = (await call('media', png, { raw: 1, h: { 'x-name': 'a' } })).j;
      assert.equal(m.kind, 'image');
      assert.equal((await fetch(`http://localhost:${S.port}/${m.src}`)).headers.get('content-type'), 'image/png');
      assert.equal((await fetch(`http://localhost:${S.port}/${m.src}`, { headers: { range: 'bytes=0-9' } })).status, 206);
      assert.equal((await call('media', Buffer.from('<svg onload=alert(1)>'.padEnd(80)), { raw: 1 })).s, 400);
      const c = (await call('categories', { name: 'فئة اختبار', color: '#112233', image: m.src })).j;
      assert.equal(c.image, m.src);
      assert.equal((await call('categories', { name: 'السعوديه' })).s, 400);
      assert.equal((await call('categories/delete', { id: 'saudi' })).s, 400);
      assert.equal((await call('categories/delete', { id: c.id })).s, 200);
      await call('categories', { ...all.categories.find(x => x.id === 'food'), active: false });
      assert.ok(!(await live()).index.some(x => x[0] === 'food'));
      await call('categories', { ...all.categories.find(x => x.id === 'food'), active: true });
      const ru = (await call('rules')).j;
      await call('rules', { ...ru, time: 33, lifelines: { ...ru.lifelines, swap: 3 } });
      assert.equal((await live()).rules.time, 33);
      assert.ok(Array.isArray((await call('duplicates')).j));
      assert.ok((await call('similar', { q: 'وش عاصمة المملكة العربية السعودية؟', a: 'الرياض' })).j.length);
      const r = await fetch(`http://localhost:${S.port}/api/matches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: 'mabc123',
          mode: 'classic',
          startedAt: Date.now() - 6e5,
          ms: 6e5,
          winner: 't1',
          teams: [
            { id: 't1', name: 'أ', score: 500, correct: 3, wrong: 1 },
            { id: 't2', name: 'ب', score: 200, correct: 1, wrong: 3 },
          ],
          lines: { swap: 1 },
          cats: { saudi: 4 },
          qs: [{ id: 'saudi02', ok: false, cat: 'saudi' }],
          count: 4,
        }),
      });
      assert.equal(r.status, 200);
      const rep = (await call('report')).j;
      assert.equal(rep.matches >= 1, true);
      assert.equal(rep.storage, url ? 'postgres' : 'file');
      assert.equal(rep.store.error, null);
      assert.equal(rep.store.failed.length, 0);
      const bk = (await call('backup')).b;
      assert.equal((await call('restore', bk, { raw: 1 })).j.questions, all.questions.length);
      await S.stop();
      S = await start({ port: 0, dataDir: dir, quiet: true });
      assert.equal((await call('me')).j.me.name, 'مالك');
      const a2 = (await call('questions')).j;
      assert.equal(a2.questions.length, all.questions.length);
      assert.deepEqual(a2.questions.find(q => q.id === im.id).opts, im.opts);
      assert.equal((await call('rules')).j.time, 33);
      assert.equal((await fetch(`http://localhost:${S.port}/${m.src}`)).status, 200);
      assert.equal((await call('password', { old: 'x', pass: 'new-pass-word' })).s, 400);
      await call('logout', {});
      ck = own;
      assert.equal((await call('questions')).s, 401);
      let last;
      for (let i = 0; i < 12; i++) last = await call('login', { name: 'مالك', pass: 'bad' });
      assert.equal(last.s, 429);
    } finally {
      await S.stop();
      delete process.env.DATABASE_URL;
    }
  });
test('الذكاء الاصطناعي (خدمة محاكاة): مسودات فقط، ومصادر من البحث الفعلي فقط، والمفتاح لا يظهر', async () => {
  const seen = [];
  const mock = http.createServer((q, r) => {
    let b = '';
    q.on('data', d => (b += d)).on('end', () => {
      const j = JSON.parse(b);
      seen.push({ h: q.headers, j });
      r.setHeader('content-type', 'application/json');
      const tool = j.tools[0];
      if (tool.type)
        return r.end(
          JSON.stringify({
            stop_reason: 'end_turn',
            content: [
              { type: 'web_search_tool_result', content: [{ url: 'https://real.example/a', title: 'ح' }] },
              {
                type: 'text',
                text: 'تم {"verdict":"correct","answer":"الرياض","note":"ن","sources":[{"title":"ح","url":"https://real.example/a"},{"title":"وهمي","url":"https://fake.example"}]}',
              },
            ],
          }),
        );
      const p = tool.input_schema.properties;
      const Q = n =>
        Array.from({ length: n }, (_, i) => ({
          q: `سؤال مولد رقم ${i} ${Math.random()}؟`,
          a: 'ج' + i,
          type: 'mc',
          opts: ['1', '2', '3'],
          level: 2,
          source: 'كتاب',
        }));
      r.end(
        JSON.stringify({
          stop_reason: 'tool_use',
          content: [
            {
              type: 'tool_use',
              input: {
                questions: Q(3),
                name: 'حزمة العيد',
                desc: 'وصف',
                opts: ['أ', 'ب', 'ج'],
                hints: ['1', '2', '3', '4', '5'],
                q: 'أفضل',
                reason: 'س',
                cat: p.cat?.enum?.[0],
                level: 9,
                categories: [{ name: 'ف', desc: 'و' }],
              },
            },
          ],
        }),
      );
    });
  });
  await new Promise(o => mock.listen(0, o));
  process.env.AI_BASE_URL = `http://localhost:${mock.address().port}`;
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }),
    U = `http://localhost:${S.port}/api/admin/`;
  let ck = '';
  const post = async (p, b) => {
    const r = await fetch(U + p, {
      method: 'POST',
      headers: { 'x-fasfas': '1', cookie: ck, 'content-type': 'application/json' },
      body: JSON.stringify(b),
    });
    if (r.headers.get('set-cookie')) ck = r.headers.get('set-cookie').split(';')[0];
    return r.json();
  };
  try {
    await post('setup', { code: CODE, name: 'مالك', pass: 'pass-word-1' });
    assert.match((await post('ai/questions', { cat: 'saudi' })).error, /ANTHROPIC_API_KEY/);
    process.env.ANTHROPIC_API_KEY = 'sk-secret-xyz';
    assert.match((await post('ai/questions', { cat: 'saudi' })).error, /فعّل/);
    const st = await post('ai/enable', { on: true });
    assert.ok(st.enabled);
    assert.ok(!JSON.stringify(st).includes('sk-secret'));
    const g = await post('ai/questions', { cat: 'saudi', n: 3 });
    assert.equal(g.questions.length, 3);
    assert.ok(g.questions.every(q => q.status === 'draft' && q.origin === 'ai' && !q.verified));
    assert.ok(!S.content.live().json.includes('سؤال مولد'));
    const v = await post('ai/verify', { id: 'saudi01' });
    assert.deepEqual(
      v.sources.map(s => s.url),
      ['https://real.example/a'],
    );
    const p = await post('ai/pack', { topic: 'العيد' });
    assert.equal(p.category.active, false);
    assert.equal(p.questions.length, 3);
    assert.equal((await post('ai/options', { id: 'saudi07' })).opts.length, 3);
    assert.equal((await post('ai/hints', { id: 'saudi07' })).hints.length, 5);
    assert.equal((await post('ai/classify', { id: 'saudi07' })).level, 5);
    assert.equal((await post('ai/improve', { id: 'saudi07' })).q, 'أفضل');
    assert.ok((await post('ai/categories', {})).categories.length);
    assert.equal(seen[0].h['x-api-key'], 'sk-secret-xyz');
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_BASE_URL;
    mock.close();
    await S.stop();
  }
});
test('العرض داخل إطار: للبوابة فقط، والإدارة ممنوعة', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true });
  try {
    const h = async p => (await fetch(`http://localhost:${S.port}/${p}`)).headers;
    assert.match((await h('')).get('content-security-policy'), /frame-ancestors 'self' https:\/\/classic022022\.github\.io$/);
    assert.equal((await h('')).get('x-frame-options'), null);
    for (const p of ['admin.html', 'api/admin/me']) {
      assert.match((await h(p)).get('content-security-policy'), /frame-ancestors 'self'$/);
      assert.equal((await h(p)).get('x-frame-options'), 'SAMEORIGIN');
    }
  } finally {
    await S.stop();
  }
});
