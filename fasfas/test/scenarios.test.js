// سيناريوهات فعلية: شبكة عائلية واحدة، انقطاع، غياب فريق، تعطّل قاعدة البيانات. كل اختبار هنا كُتب من مشكلة حقيقية في الإصدار 1
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';
import { start } from '../server/index.js';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')),
  wait = ms => new Promise(r => setTimeout(r, ms)),
  T = [
    { name: 'أ', color: '#1F62E0' },
    { name: 'ب', color: '#D92B2B' },
  ];
export class Phone {
  constructor(port, headers = {}) {
    this.s = io('http://127.0.0.1:' + port, { transports: ['websocket'], forceNew: true, extraHeaders: headers });
    this.s.on('room', r => (this.room = r));
    this.s.on('view', d => (this.v = d.view));
    this.s.on('snap', b => (this.snap = b));
    this.s.on('closed', m => (this.closed = m));
  }
  async call(ev, d) {
    const r = await this.s.timeout(4000).emitWithAck(ev, d);
    if (r.error) throw new Error(r.error);
    return r;
  }
  act(a) {
    return this.call('act', { aid: Math.random().toString(36).slice(2), n: this.v?.cur?.n, ...a });
  }
  async until(f, ms = 4000) {
    const e = Date.now() + ms;
    while (!f(this)) {
      if (Date.now() > e) throw new Error('ما تحقق الشرط: ' + f);
      await wait(10);
    }
    return this;
  }
  end() {
    this.s.disconnect();
  }
}
const boot = (o = {}) => start({ port: 0, dataDir: tmp(), quiet: true, ...o });
const quick = (o = {}) => ({ mode: 'quick', teams: T, playAs: 'player', ...o });

test('واي فاي واحد: 30 جوالًا يدخلون ثم ينقطعون ويرجعون مرتين، ولا يُحظر أحد', async () => {
  const S = await boot(),
    all = [];
  try {
    const H = new Phone(S.port);
    all.push(H);
    const r = await H.call('create', { setup: quick(), name: 'المنشئ' }),
      creds = [];
    for (let i = 0; i < 30; i++) {
      const p = new Phone(S.port);
      all.push(p);
      creds.push(await p.call('join', { code: r.code, name: 'لاعب ' + i, role: 'player' }));
    }
    for (let k = 0; k < 2; k++)
      for (const c of creds) {
        const p = new Phone(S.port);
        all.push(p);
        await p.call('join', c);
      }
  } finally {
    all.forEach(p => p.end());
    await S.stop();
  }
});
test('تخمين رموز الغرف محدود حتى لو زوّر المهاجم عنوانه', async () => {
  const S = await boot();
  let blocked = false;
  try {
    for (let i = 0; i < 80 && !blocked; i++) {
      const p = new Phone(S.port, { 'x-forwarded-for': `9.9.9.${i}, 5.5.5.5` });
      await p.call('join', { code: String(100000 + i), name: 'x', role: 'player' }).catch(e => {
        blocked = /محاولات كثيرة/.test(e.message);
      });
      p.end();
    }
    assert.ok(blocked, 'لم يُمنع التخمين');
  } finally {
    await S.stop();
  }
});
test('تراجع المقدم بعد نهاية المباراة يصحح النتيجة المحفوظة', async () => {
  const S = await boot(),
    H = new Phone(S.port),
    A = new Phone(S.port),
    B = new Phone(S.port);
  try {
    const r = await H.call('create', { setup: { mode: 'classic', teams: T, cats: ['saudi'] }, name: 'م' });
    for (const [p, t] of [
      [A, 't1'],
      [B, 't2'],
    ]) {
      await p.call('join', { code: r.code, name: t, role: 'player' });
      await p.call('lobby', { op: 'team', team: t });
    }
    await H.call('lobby', { op: 'start' });
    await H.until(x => x.v?.phase === 'board');
    await H.act({ type: 'adjust', team: 't1', d: 100 });
    await H.act({ type: 'end' });
    await H.until(x => x.v.phase === 'over');
    const id = H.v.id;
    assert.equal(S.store.get('matches', id).teams[0].score, 100);
    await H.act({ type: 'undo' });
    await H.until(x => x.v.phase === 'board');
    await H.act({ type: 'adjust', team: 't2', d: 300 });
    await H.act({ type: 'end' });
    await H.until(x => x.v.phase === 'over');
    await wait(50);
    assert.equal(S.store.get('matches', id).winner, 't2');
    assert.equal(S.store.get('matches', id).teams[1].score, 300);
  } finally {
    [H, A, B].forEach(p => p.end());
    await S.stop();
  }
});
test('الفريق صاحب الدور غاب كله: المباراة التلقائية تكمل ولا تتجمد', async () => {
  const S = await boot({ absentMs: 300 }),
    H = new Phone(S.port),
    A = new Phone(S.port);
  try {
    const r = await H.call('create', { setup: { mode: 'classic', teams: T, cats: ['saudi', 'food'], playAs: 'player' }, name: 'م' });
    await A.call('join', { code: r.code, name: 'ل', role: 'player' });
    await A.call('lobby', { op: 'team', team: 't2' });
    await H.call('lobby', { op: 'start' });
    await H.until(x => x.v?.phase === 'board');
    if (H.v.turn === 't1') {
      const cat = Object.keys(H.v.board)[0];
      await H.act({ type: 'pick', cat, i: 0 });
      await H.until(x => x.v.phase === 'question');
      await H.act({ type: 'skip' });
      await H.until(x => x.v.phase === 'reveal');
      await H.act({ type: 'next' });
      await H.until(x => x.v.phase === 'board');
    }
    assert.equal(H.v.turn, 't2');
    A.end();
    await H.until(x => x.v.turn === 't1', 3000);
  } finally {
    H.end();
    A.end();
    await S.stop();
  }
});
test('خرج المنشئ بنفسه وسط المباراة: يستلم لاعب مكانه فورًا', async () => {
  const S = await boot(),
    H = new Phone(S.port),
    A = new Phone(S.port),
    B = new Phone(S.port);
  try {
    const r = await H.call('create', { setup: quick(), name: 'م' });
    for (const p of [A, B]) {
      await p.call('join', { code: r.code, name: 'ل', role: 'player' });
      await p.call('lobby', { op: 'team', team: 't2' });
    }
    await H.call('lobby', { op: 'start' });
    await A.until(x => x.v);
    await H.call('leave', {});
    await A.until(x => x.room.canClaim, 1500);
    await A.call('lobby', { op: 'claim' });
    await A.until(x => x.room.me.role === 'host');
  } finally {
    [H, A, B].forEach(p => p.end());
    await S.stop();
  }
});
test('الأسماء المتطابقة تتميز حتى مع اسم المنشئ، ومن خرج من الانتظار يختفي من القائمة', async () => {
  const S = await boot(),
    H = new Phone(S.port),
    A = new Phone(S.port);
  try {
    const r = await H.call('create', { setup: quick(), name: 'سعد' });
    await A.call('join', { code: r.code, name: 'سعد', role: 'player' });
    await H.until(x => x.room.members.length === 2);
    assert.deepEqual(
      H.room.members.map(m => m.name),
      ['سعد', 'سعد 2'],
    );
    await A.call('leave', {});
    await H.until(x => x.room.members.length === 1, 1500);
  } finally {
    H.end();
    A.end();
    await S.stop();
  }
});
