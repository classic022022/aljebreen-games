// نقطة التشغيل: تجمع الوحدات وتدير دورة حياة الخادم
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import compression from 'compression';
import { Server } from 'socket.io';
import { Store } from './store.js';
import { Content } from './content.js';
import { Auth } from './auth.js';
import { Rooms } from './rooms.js';
import { AI } from './ai.js';
import { Backups } from './backup.js';
import { Limiter, security } from './net.js';
import { publicApi, saveMatch } from './public-api.js';
import { adminApi } from './admin-api.js';
import { assets } from './assets.js';
const ROOT = path.resolve(import.meta.dirname, '..'), PUB = path.join(ROOT, 'public'); // prettier-ignore

export async function start({
  port = process.env.PORT || 3000,
  dataDir = process.env.DATA_DIR || path.join(ROOT, 'data', 'live'),
  quiet = false,
  absentMs,
  storeOpts,
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const errors = [], log = e => {
    errors.unshift({ t: Date.now(), msg: String(e?.message || e).slice(0, 300), at: String(e?.stack || '').split('\n')[1]?.trim().slice(0, 160) || '' }); // prettier-ignore
    errors.length = Math.min(errors.length, 100);
    if (!quiet) console.error(e);
  }; // prettier-ignore
  const store = new Store(dataDir, storeOpts), content = new Content(store), bank = path.join(ROOT, 'content', 'bank.json'); // prettier-ignore
  store.onReady(() => content.seed(bank)); // بعد كل اتصال بالقاعدة: محتواها هو المرجع
  await store.init();
  if (!store.ready || store.mode === 'file') content.seed(bank);
  let secret = process.env.APP_SECRET;
  if (!secret) {
    secret = store.get('meta', 'secret')?.value || crypto.randomBytes(32).toString('hex');
    store.put('meta', { id: 'secret', value: secret });
  }
  content.key = crypto
    .createHash('sha256')
    .update('media' + secret)
    .digest();
  content.touch();
  const audit = (who, action, target = '', info = '') =>
    store.put('audit', {
      id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      t: Date.now(),
      who,
      action,
      target: String(target).slice(0, 120),
      info: String(info).slice(0, 200),
    });
  const auth = new Auth(store, process.env.SETUP_HASH), ai = new AI(content, store), backups = new Backups(store, content, log), limiter = new Limiter(); // prettier-ignore

  const app = express(), server = http.createServer(app), io = new Server(server, { maxHttpBufferSize: 4e6, pingInterval: 15e3, pingTimeout: 12e3, cors: { origin: false } }); // prettier-ignore
  const rooms = new Rooms(io, content, store, { secret, log, limiter, absentMs, onEnd: (m, l) => saveMatch(store, m, 'online', l) });
  store.onReady(() => {
    if (!process.env.APP_SECRET && !store.get('meta', 'secret')) store.put('meta', { id: 'secret', value: secret });
    rooms.load();
  });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(security(process.env.EMBED_ORIGIN || 'https://classic022022.github.io')); // بوابة الألعاب تعرض اللعبة داخل إطار
  app.use(compression());
  const api = express.Router(), ctx = { store, content, auth, ai, rooms, backups, audit, log, errors, limiter }; // prettier-ignore
  app.use('/api', api);
  api.use(limiter.guard('api', 600, 6e4));
  api.use(express.json({ limit: '3mb' }));
  api.use(publicApi(ctx));
  api.use('/admin', adminApi(ctx));
  api.use((q, r) => r.status(404).json({ error: 'غير موجود' }));
  assets(app, { pub: PUB, content, store, log });
  app.use((e, q, r, n) => {
    if (e.type === 'entity.too.large') return r.status(413).json({ error: 'الملف كبير جدًا' });
    if (e.status < 500) return r.status(400).json({ error: 'طلب غير صحيح' });
    log(e);
    r.status(500).json({ error: 'خطأ في الخادم' });
  });

  const house = async () => {
    if (!store.ready) return;
    const now = Date.now();
    for (const t of ['sessions', 'invites']) for (const x of store.all(t)) if (x.exp < now) store.del(t, x.id);
    const old = store.all('audit').sort((a, b) => b.t - a.t).slice(1000); // prettier-ignore
    for (const x of old) store.del('audit', x.id);
    const year = new Date(now - 400 * 864e5).toISOString().slice(0, 10);
    for (const x of store.all('visits')) if (x.day < year) store.del('visits', x.id);
    await backups.daily();
  };
  const timer = setInterval(() => house().catch(log), 36e5);
  timer.unref();
  await new Promise((ok, no) => server.once('error', no).listen(port, ok));
  house().catch(log);
  if (!quiet) console.log(`فصفص يعمل على المنفذ ${server.address().port}، التخزين: ${store.mode}${store.ready ? '' : ' (بانتظار الاتصال)'}`);
  let stopping;
  const stop = () => (stopping ||= (async () => {
    clearInterval(timer);
    rooms.stop();
    io.close();
    server.close();
    server.closeAllConnections?.();
    await store.close();
  })()); // prettier-ignore
  return { port: server.address().port, stop, rooms, store, content, auth, backups, limiter };
}
if (process.argv[1] === import.meta.filename) {
  const s = await start();
  for (const g of ['SIGTERM', 'SIGINT']) process.once(g, async () => { await s.stop(); process.exit(0); }); // prettier-ignore
  process.on('unhandledRejection', e => console.error('خطأ غير معالج:', e));
}
