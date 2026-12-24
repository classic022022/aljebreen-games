// التخزين الدائم: تعطل القاعدة عند الإقلاع وأثناء اللعب، سطر معيب، ترقية قاعدة قديمة، نسخ واستعادة. تعمل عند ضبط TEST_DATABASE_URL
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { start } from '../server/index.js';
import { Store } from '../server/store.js';
import { MIGRATIONS, migrate, fullSQL } from '../server/migrations.js';
const URL0 = process.env.TEST_DATABASE_URL, opt = { skip: !URL0 && 'يحتاج TEST_DATABASE_URL' }; // prettier-ignore
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ffs-')), wait = ms => new Promise(r => setTimeout(r, ms)); // prettier-ignore
const until = async (f, ms = 8000) => { const e = Date.now() + ms; while (!(await f())) { if (Date.now() > e) throw new Error('انتهت المهلة: ' + f); await wait(25); } }; // prettier-ignore
/** وسيط بيننا وبين القاعدة نستطيع قطعه وإرجاعه */
function cable() {
  const u = new URL(URL0),
    live = new Set();
  let srv, port; // prettier-ignore
  const on = () => new Promise(ok => {
    srv = net.createServer(a => {
      const b = net.connect(+u.port || 5432, u.hostname);
      for (const [x, y] of [[a, b], [b, a]]) { live.add(x); x.on('error', () => {}).on('close', () => { live.delete(x); y.destroy(); }); x.pipe(y); } // prettier-ignore
    }).listen(port || 0, '127.0.0.1', () => ((port = srv.address().port), ok()));
  }); // prettier-ignore
  const off = () => new Promise(ok => { srv.close(() => ok()); for (const s of live) s.destroy(); }); // prettier-ignore
  return { on, off, url: () => { const x = new URL(URL0); x.hostname = '127.0.0.1'; x.port = port; return x.href; } }; // prettier-ignore
}
const direct = async (sql, v) => { const c = new pg.Client(URL0); await c.connect(); try { return (await c.query(sql, v)).rows; } finally { await c.end(); } }; // prettier-ignore
const local = id => ({ id, mode: 'classic', startedAt: Date.now() - 9e4, endedAt: Date.now(), ms: 9e4, winner: 't1', count: 1, qs: [{ id: 'saudi02', cat: 'saudi', ok: true, team: 't1', d: 100 }], teams: [{ id: 't1', name: 'أ', score: 5, players: [{ name: 'سعد' }] }, { id: 't2', name: 'ب', score: 1 }] }); // prettier-ignore
const send = (port, m) => fetch(`http://127.0.0.1:${port}/api/matches`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) }); // prettier-ignore

test('القاعدة متوقفة عند الإقلاع: اللعب شغّال والنتائج تُكتب بعد رجوعها، والإدارة تعتذر بوضوح', opt, async () => {
  const k = cable();
  await k.on();
  const url = k.url();
  await k.off();
  const S = await start({ port: 0, dataDir: tmp(), quiet: true, storeOpts: { url, retryMs: 200 } }), base = `http://127.0.0.1:${S.port}`; // prettier-ignore
  try {
    assert.equal((await (await fetch(base + '/api/health')).json()).db, false);
    assert.ok((await (await fetch(base + '/bank.json')).json()).questions.length > 500);
    assert.equal((await fetch(base + '/api/admin/me')).status, 503);
    assert.equal((await send(S.port, local('mdown01'))).status, 200);
    await k.on();
    await until(() => S.store.ready);
    assert.ok(await S.store.sync(5000));
    const [m] = await direct(`select teams from fasfas.matches where id='mdown01'`);
    assert.equal(m.teams[0].score, 5);
    assert.equal(m.teams[0].players, 1, 'العدد فقط بلا أسماء');
    assert.equal((await fetch(base + '/api/admin/me')).status, 200);
  } finally {
    await S.stop();
    await k.off();
  }
});
test('انقطاع القاعدة وسط الكتابة: لا يضيع أي تغيير ولا يتكرر', opt, async () => {
  const k = cable();
  await k.on();
  const s = new Store(tmp(), { url: k.url(), retryMs: 300 });
  await s.init();
  const id = i => `cut-${process.pid}-${i}`;
  for (let i = 0; i < 300; i++) {
    s.put('audit', { id: id(i), t: i, who: 'اختبار', action: 'x', target: '', info: '' });
    if (i === 120) await k.off();
    if (i % 20 === 0) await wait(5);
  }
  assert.equal(await s.sync(300), false, 'الحفظ غير مؤكد والقاعدة مقطوعة');
  assert.ok(s.status().pending > 0 && s.status().error);
  s.put('audit', { id: id(5), t: 999, who: 'اختبار', action: 'معدّل', target: '', info: '' });
  await k.on();
  assert.ok(await s.sync(8000));
  const r = await direct(`select id, action from fasfas.audit where id like $1`, [`cut-${process.pid}-%`]);
  assert.equal(r.length, 300);
  assert.equal(r.find(x => x.id === id(5)).action, 'معدّل');
  assert.equal(s.status().error, null);
  await s.close();
  await k.off();
});
test('سطر معيب لا يُسقط جيرانه ويظهر في الحالة، وسؤال نُقل إلى فئة أحدث منه في الطابور ينحفظ', opt, async () => {
  const s = new Store(tmp(), { url: URL0 });
  await s.init();
  const p = 'bad' + process.pid;
  s.putMany('matches', [1, 2, 3].map(i => ({ ...local(p + i), source: i === 2 ? 'غلط' : 'local', started_at: 1, ended_at: 2 }))); // prettier-ignore
  await s.sync();
  assert.deepEqual(
    (await direct(`select id from fasfas.matches where id like $1 order by id`, [p + '%'])).map(r => r.id),
    [p + 1, p + 3],
  );
  assert.equal(s.status().failed[0].id, p + 2);
  const q = { id: p + 'q', type: 'text', level: 1, q: 'س', a: 'ج', status: 'draft' };
  s.put('categories', { id: p + 'a', name: p + 'a', ord: 90, active: false, per_game: 5 });
  s.put('questions', { ...q, cat: p + 'a' });
  s.put('categories', { id: p + 'b', name: p + 'b', ord: 91, active: false, per_game: 5 });
  s.put('questions', { ...q, cat: p + 'b' });
  await s.sync();
  assert.equal((await direct(`select cat from fasfas.questions where id=$1`, [p + 'q']))[0].cat, p + 'b');
  assert.equal(s.status().failed.length, 1);
  s.del('questions', p + 'q');
  s.del('categories', p + 'a');
  s.del('categories', p + 'b');
  await s.sync();
  assert.equal(s.status().failed.length, 1);
  await s.close();
});
test('ترقية قاعدة من الإصدار 1 وفيها بيانات: كل شيء يبقى، والتشغيل المتكرر آمن', opt, async () => {
  const sc = 'up' + process.pid, c = new pg.Client(URL0); // prettier-ignore
  await c.connect();
  try {
    await c.query(`create schema ${sc}`);
    await c.query(MIGRATIONS[0].sql(sc));
    await c.query(
      `insert into ${sc}.categories(id,name,ord,active,per_game) values('a','فئة',0,true,5); insert into ${sc}.questions(id,cat,type,level,q,a,status) values('q1','a','text',2,'س','ج','approved'); insert into ${sc}.admins(id,name,role,pass) values('u','مالك','owner','x'); insert into ${sc}.sessions(id,admin_id,exp) values('s1','u',9),('s2','محذوف',9)`,
    );
    assert.deepEqual(await migrate(c, sc), [1, 2]);
    assert.deepEqual(await migrate(c, sc), []);
    const n = async t => +(await c.query(`select count(*) n from ${sc}.${t}`)).rows[0].n;
    assert.deepEqual([await n('questions'), await n('admins'), await n('sessions')], [1, 1, 1]); // جلسة المشرف المحذوف تُنظف
    await assert.rejects(c.query(`update ${sc}.questions set level=9`));
    const rls = (await c.query(`select relname from pg_class where relnamespace=$1::regnamespace and relkind='r' and not relrowsecurity`, [sc])).rows;
    assert.deepEqual(rls, []);
    await c.query(fullSQL(sc + 'f')); // ملف الهيكل الموثّق يعمل كما هو
  } finally {
    await c.query(`drop schema if exists ${sc} cascade; drop schema if exists ${sc}f cascade`);
    await c.end();
  }
});
for (const url of [null, URL0])
  test(`نسخ احتياطي واستعادة على ${url ? 'PostgreSQL' : 'ملفات'}`, { skip: url === undefined && 'يحتاج TEST_DATABASE_URL' }, async () => {
    const S = await start({ port: 0, dataDir: tmp(), quiet: true, storeOpts: { url } }), s = S.store; // prettier-ignore
    try {
      const n = S.content.questions().length, was = S.content.rules().time, id = await S.backups.make('manual', 'قبل العبث'); // prettier-ignore
      await until(async () => (await s.listBackups()).some(b => b.kind === 'daily')); // النسخة اليومية انعملت وحدها عند الإقلاع
      const victims = S.content
        .questions()
        .slice(0, 40)
        .map(q => q.id);
      victims.forEach(x => S.content.removeQuestion(x));
      S.content.saveRules({ ...S.content.rules(), time: was + 1 });
      assert.equal(S.content.questions().length, n - 40);
      const out = await S.backups.restoreSaved(id);
      assert.equal(out.skipped, 0);
      assert.equal(S.content.questions().length, n);
      assert.equal(S.content.rules().time, was);
      assert.ok(await s.sync());
      assert.equal(s.status().failed.length, 0);
      await assert.rejects(S.backups.restore({ app: 'x' }), /ليس ملف/);
      const bad = { ...S.backups.data(), questions: [{ id: '../x' }, null, { id: 'ok1', cat: 'لا يوجد', q: 'س' }] };
      assert.equal((await S.backups.restore(bad)).skipped, 3);
    } finally {
      await S.stop();
    }
  });
