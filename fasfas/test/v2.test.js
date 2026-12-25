// ما أضافه الإصدار 2: حماية النقاط من الضغط المزدوج والطلبات المتأخرة، تجاوز الدور، قفل الغرفة والإخراج، صلاحيات المسارات الجديدة، والخصوصية
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { io } from 'socket.io-client';
import { start } from '../server/index.js';
import { clientIp, Limiter } from '../server/net.js';
import { createMatch, apply, viewFor } from '../public/shared/engine.js';
const b = JSON.parse(fs.readFileSync(new URL('../content/bank.json', import.meta.url))), bank = new Map(b.questions.map(q => [q.id, q])); // prettier-ignore
const ctx = who => ({ now: Date.now(), rand: Math.random, bank, cats: b.categories, who }), dev = ctx({ role: 'device' }); // prettier-ignore
const match = (o = {}) => createMatch({ mode: 'classic', cats: ['saudi'], teams: [{ name: 'أ' }, { name: 'ب' }], ...o }, dev);
const open = (s, id = 'saudi01') => { s.board.saudi[0].qid = id; return apply(s, { type: 'pick', cat: 'saudi', i: 0 }, dev); }; // prettier-ignore

test('«خطأ» الثانية الموجهة للفريق الأول لا تُحسب على الخصم بعد انتقال السؤال له', () => {
  let s = open(match());
  const [a, z] = s.cur.team === 't1' ? ['t1', 't2'] : ['t2', 't1'];
  s = apply(s, { type: 'judge', ok: false, n: 1, for: a }, dev);
  assert.equal(s.cur.team, z);
  assert.throws(() => apply(s, { type: 'judge', ok: false, n: 1, for: a }, dev), /انتقل/);
  assert.equal(apply(s, { type: 'judge', ok: true, n: 1, for: z }, dev).teams.find(t => t.id === z).score, 50);
});
test('إجابة أُرسلت قبل «سكب» ووصلت بعده تُرفض', () => {
  let s = open(match());
  const old = s.cur.q.id;
  s = apply(s, { type: 'line', line: 'swap' }, dev);
  assert.notEqual(s.cur.q.id, old);
  assert.equal(s.cur.n, 1);
  assert.throws(() => apply(s, { type: 'judge', ok: true, n: 1, q: old }, dev), /انتهى/);
});
test('الحالة السابقة لا تتغير بعد أي إجراء (أساس التراجع)', () => {
  let s = match();
  for (let i = 0; i < 25 && s.phase !== 'over'; i++) {
    const before = JSON.stringify(s);
    const a =
      s.phase === 'board'
        ? { type: 'pick', cat: 'saudi', i: s.board.saudi.findIndex(x => !x.done) }
        : s.phase === 'reveal'
          ? { type: 'next' }
          : s.cur.stage === 'ready'
            ? { type: 'start' }
            : { type: 'skip' };
    const n = apply(s, a, dev);
    assert.equal(JSON.stringify(s), before);
    s = n;
  }
});
test('تجاوز الدور للمقدم فقط، وبين الأسئلة فقط', () => {
  const s = match({ hostMode: 'presenter' });
  assert.throws(() => apply(s, { type: 'skipTurn' }, ctx({ role: 'player', team: s.teams[s.turn].id })), /صلاحيتك/);
  assert.equal(apply(s, { type: 'skipTurn' }, ctx({ role: 'host' })).turn, 1 - s.turn);
  assert.throws(() => apply(open(s), { type: 'skipTurn' }, dev), /بين الأسئلة/);
  assert.equal(viewFor(apply(s, { type: 'skipTurn', to: 't2' }, dev)).turn, 't2');
});
test('عنوان الزائر: ما يكتبه الزائر بنفسه لا يُصدَّق، والنافذة الطويلة لا تتصفّر مبكرًا', () => {
  assert.equal(clientIp({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'cf-connecting-ip': '9.9.9.9' }, 'x'), '2.2.2.2');
  process.env.RENDER = 'true';
  assert.equal(clientIp({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'cf-connecting-ip': '9.9.9.9' }, 'x'), '9.9.9.9');
  delete process.env.RENDER;
  const l = new Limiter();
  for (let i = 0; i < 5; i++) l.hit('hour', 5, 36e5);
  l.sweep(Date.now() + 20 * 6e4);
  assert.equal(l.hit('hour', 5, 36e5), true);
});

const sock = (port, dev) => { const s = io('http://127.0.0.1:' + port, { transports: ['websocket'], forceNew: true }); s.on('room', r => (s.room = r)); s.on('view', v => (s.v = v.view)); s.on('closed', m => (s.closed = m)); s.on('snap', x => (s.snap = x)); s.c = async (e, d) => { const r = await s.timeout(4000).emitWithAck(e, { dev, ...d }); if (r.error) throw new Error(r.error); return r; }; return s; }; // prettier-ignore
const nap = ms => new Promise(r => setTimeout(r, ms)), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ff2-')); // prettier-ignore
test('قفل الغرفة وإخراج لاعب: لا يرجع باسم ثاني، ومن انقطع يرجع حتى وهي مقفلة', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }), L = []; // prettier-ignore
  try {
    const N = d => { const s = sock(S.port, d); L.push(s); return s; }; // prettier-ignore
    const H = N('dh'), { code } = await H.c('create', { setup: { mode: 'quick', teams: [{ name: 'أ' }, { name: 'ب' }] }, name: 'م' }); // prettier-ignore
    const A = N('da'), ca = await A.c('join', { code, name: 'سعد', role: 'player' }), B = N('db'), cb = await B.c('join', { code, name: 'مشاغب', role: 'player' }); // prettier-ignore
    await assert.rejects(A.c('lobby', { op: 'kick', pid: cb.pid }), /لمنشئ/);
    await H.c('lobby', { op: 'kick', pid: cb.pid });
    await nap(50);
    assert.match(B.closed, /أخرجك/);
    await assert.rejects(N('db').c('join', { code, name: 'اسم ثاني', role: 'player' }), /أخرجك/);
    await assert.rejects(N('db').c('join', { code, pid: cb.pid, key: cb.key }), /انتهت مشاركتك/);
    await H.c('lobby', { op: 'lock', on: true });
    await assert.rejects(N('dc').c('join', { code, name: 'جديد', role: 'player' }), /مقفلة/);
    A.disconnect();
    await N('da').c('join', { code, pid: ca.pid, key: ca.key });
    await assert.rejects(N('dx').c('join', { code, pid: ca.pid, key: 'مزور' }));
    // شاشة العرض تنقطع لحظة وترجع لمكانها
    await H.c('lobby', { op: 'lock', on: false });
    const TV = N('dt'), ct = await TV.c('join', { code, role: 'screen' }); // prettier-ignore
    TV.disconnect();
    await nap(60);
    assert.equal(H.room.screen, false);
    await N('dt').c('join', { code, pid: ct.pid, key: ct.key });
    await nap(40);
    assert.equal(H.room.screen, true);
    await N('db').c('join', { code, name: 'رجع بإذن', role: 'player' });
  } finally {
    L.forEach(s => s.disconnect());
    await S.stop();
  }
});
test('مدخلات عشوائية وخبيثة على المقبس لا تُسقط الخادم ولا تصل للإجابات', async () => {
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }), L = []; // prettier-ignore
  try {
    const N = () => { const s = sock(S.port); L.push(s); return s; }; // prettier-ignore
    const H = N(), { code } = await H.c('create', { setup: { mode: 'classic', cats: ['saudi', '__proto__', null], segments: ['constructor'], teams: [{ name: '<b>أ</b>\u202e', color: 'red;x' }, null], rules: { time: 'x', lifelines: null }, seen: 5 }, name: {} }); // prettier-ignore
    const A = N(),
      B = N();
    await A.c('join', { code, name: 'س', role: 'player' });
    await B.c('join', { code, name: 'ص', role: 'admin' });
    await A.c('lobby', { op: 'team', team: 't1' });
    await B.c('lobby', { op: 'team', team: 't2' });
    const junk = [null, 1, 'x', [], {}, { type: '__proto__' }, { type: 'pick', cat: '__proto__', i: 'length' }, { type: 'pick', cat: 'constructor', i: 0 }, { type: 'adjust', team: 't1', d: 5000 }, { type: 'tick' }, { type: 'answer', value: { toString: 1 } }, { type: 'judge', ok: true, ratio: 99 }, { type: 'line', line: 'constructor' }]; // prettier-ignore
    await H.c('lobby', { op: 'start' });
    await nap(50);
    assert.equal(H.v.teams[0].name.includes('<'), false);
    assert.match(H.v.teams[0].color, /^#/);
    for (const x of junk) for (const ev of ['act', 'lobby', 'join', 'create']) if (ev !== 'create') await A.timeout(2000).emitWithAck(ev, ev === 'join' ? { code: x, name: x } : x); // prettier-ignore
    await nap(50);
    assert.equal(H.v.teams[0].score, 0);
    await H.c('act', { type: 'pick', cat: 'saudi', i: 0, aid: 'z' });
    await nap(50);
    assert.equal(A.v?.cur?.answer ?? null, null);
    assert.equal(S.rooms.rooms.has(code), true);
    assert.ok((await (await fetch(`http://127.0.0.1:${S.port}/api/health`)).json()).ok);
  } finally {
    L.forEach(s => s.disconnect());
    await S.stop();
  }
});
test('مسارات الإدارة الجديدة مغلقة على الزائر والمحرر، وأسماء اللاعبين لا تُحفظ', async () => {
  process.env.SETUP_HASH = crypto.createHash('sha256').update('T-1').digest('hex');
  const S = await start({ port: 0, dataDir: tmp(), quiet: true }), base = `http://127.0.0.1:${S.port}/api/`; // prettier-ignore
  let ck = '';
  const call = async (p, body) => { const r = await fetch(base + 'admin/' + p, body === undefined ? { headers: { cookie: ck } } : { method: 'POST', headers: { cookie: ck, 'x-fasfas': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }), sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; return { s: r.status, j: await r.json().catch(() => null) }; }; // prettier-ignore
  const NEW = ['questions/bulk', 'categories/order', 'matches/delete', 'rooms/close', 'backups', 'backups/restore'], READ = ['backups', 'matches', 'backup', 'audit', 'users']; // prettier-ignore
  try {
    for (const p of NEW) assert.equal((await call(p, {})).s, 401, p);
    for (const p of READ) assert.equal((await call(p)).s, 401, p);
    // طلبان متزامنان لإنشاء المالك: واحد فقط ينجح
    const two = await Promise.all(['واحد', 'اثنين'].map(name => call('setup', { code: 'T-1', name, pass: 'owner-pass-9' })));
    assert.equal(two.filter(x => x.s === 200).length, 1);
    assert.equal(S.store.all('admins').length, 1);
    const own = ck, code = (await call('users/invite', { role: 'editor' })).j.code; // prettier-ignore
    ck = '';
    await call('accept', { code, name: 'محرر', pass: 'editor-pass-9' });
    for (const p of NEW) assert.equal((await call(p, {})).s, 403, p);
    for (const p of ['backups', 'backup', 'audit', 'users']) assert.equal((await call(p)).s, 403, p);
    ck = own;
    await fetch(base + 'matches', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'mpriv1', mode: 'classic', startedAt: 1, endedAt: 2, ms: 1000, winner: 't1', count: 1, teams: [{ id: 't1', name: 'أ', score: 10, players: [{ name: 'اسم خاص جدًا' }] }, { id: 't2', name: 'ب' }], qs: [{ id: 'saudi01', ok: true, team: 't1', cat: 'saudi', d: 10 }] }) }); // prettier-ignore
    assert.ok(!JSON.stringify(S.store.all('matches')).includes('اسم خاص'));
    const one = (await call('matches/mpriv1')).j;
    assert.equal(one.teams[0].players, 1);
    assert.ok(one.qs[0].q);
    // تعديل متزامن: من فتح السؤال قبل تعديل زميله لا يمسح تعديله
    const q = (await call('questions')).j.questions.find(x => x.id === 'saudi01');
    assert.equal((await call('questions', { ...q, note: 'الأول' })).s, 200);
    assert.match((await call('questions', { ...q, note: 'الثاني' })).j.error, /بعد ما فتحته/);
    assert.equal((await call('questions/bulk', { ids: ['saudi01'], set: { level: 9 } })).s, 400);
    assert.equal((await call('questions/bulk', { ids: ['saudi01'], set: { status: 'approved' } })).s, 400);
    // تخمين كلمة المرور من عناوين كثيرة على حساب واحد
    for (let i = 0; i < 20; i++) (S.limiter.hit('user|واحد', 20, 9e5), S.limiter.hit('user|اثنين', 20, 9e5));
    ck = '';
    assert.match((await call('login', { name: S.store.all('admins')[0].name, pass: 'owner-pass-9' })).j.error, /محاولات كثيرة/);
  } finally {
    delete process.env.SETUP_HASH;
    await S.stop();
  }
});
