// 30 غرفة متزامنة، في كل غرفة مقدم و8 لاعبين. يقيس زمن وصول التحديث.
import { io } from 'socket.io-client';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { start } from '../server/index.js';
const S = await start({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fl-')), quiet: true }),
  lat = [];
let err = 0;
S.limiter.hit = () => false; // كل الاتصالات من جهاز الاختبار نفسه
const cl = () => {
  const s = io(`http://localhost:${S.port}`, { transports: ['websocket'], forceNew: true });
  s.on('view', v => {
    s.v = v.view;
    s.w?.();
  });
  s.c = (e, d) => new Promise((o, n) => s.timeout(8000).emit(e, d, (x, r) => (x ? n(x) : r.error ? n(new Error(r.error)) : o(r))));
  return s;
};
const until = (s, f) =>
  new Promise((o, n) => {
    const t = setTimeout(() => n(new Error('timeout')), 9000),
      g = () => {
        if (s.v && f(s.v)) {
          clearTimeout(t);
          s.w = null;
          o();
        }
      };
    s.w = g;
    g();
  });
await Promise.all(
  Array.from({ length: 30 }, async () => {
    try {
      const H = cl(),
        r = await H.c('create', { name: 'م', setup: { mode: 'classic', teams: [{ name: 'أ' }, { name: 'ب' }], cats: ['saudi', 'food', 'sports'] } }),
        P = Array.from({ length: 8 }, cl);
      for (const [i, p] of P.entries()) {
        await p.c('join', { code: r.code, name: 'ل' + i, role: 'player' });
        await p.c('lobby', { op: 'team', team: i % 2 ? 't1' : 't2' });
      }
      await H.c('lobby', { op: 'start' });
      for (let q = 1; q <= 10; q++) {
        await until(H, v => v.phase === 'board');
        const cat = Object.keys(H.v.board).find(k => H.v.board[k].some(x => !x.done));
        let t = performance.now();
        await H.c('act', { type: 'pick', cat, i: H.v.board[cat].findIndex(x => !x.done), aid: 'p' + q });
        await Promise.all(P.map(p => until(p, v => v.phase === 'question' && v.cur.n === q)));
        lat.push(performance.now() - t);
        await H.c('act', { type: 'skip', aid: 's' + q });
        await H.c('act', { type: 'next', aid: 'n' + q });
      }
      [H, ...P].forEach(s => s.disconnect());
    } catch (e) {
      err++;
      console.error(e.message);
    }
  }),
);
lat.sort((a, b) => a - b);
console.log(
  `غرف 30، أجهزة 270، أسئلة ${lat.length}، أخطاء ${err}، زمن المزامنة: الوسيط ${Math.round(lat[lat.length >> 1])}ms، أبطأ 5% ${Math.round(lat[Math.floor(lat.length * 0.95)])}ms`,
);
await S.stop();
process.exit(err ? 1 : 0);
