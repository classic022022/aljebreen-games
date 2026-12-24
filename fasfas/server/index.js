import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import compression from 'compression';
import QR from 'qrcode';
import { Server } from 'socket.io';
import { Store } from './store.js';
import { Content } from './content.js';
import { Auth } from './auth.js';
import { Rooms } from './rooms.js';
import { AI } from './ai.js';
import { toXlsx, toCsv, parse } from './sheets.js';
import { report } from './reports.js';
import { STATUS } from '../public/shared/validate.js';
const ROOT = path.resolve(import.meta.dirname, '..'),
  PUB = path.join(ROOT, 'public');

export async function start({
  port = process.env.PORT || 3000,
  dataDir = process.env.DATA_DIR || path.join(ROOT, 'data', 'live'),
  quiet = false,
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const store = await new Store(dataDir).init(),
    content = new Content(store);
  content.seed(path.join(PUB, 'bank.json'));
  let secret = process.env.APP_SECRET;
  if (!secret) {
    secret = store.get('meta', 'secret')?.value || crypto.randomBytes(32).toString('hex');
    store.put('meta', { id: 'secret', value: secret });
  }
  const errors = [],
    log = e => {
      errors.unshift({
        t: Date.now(),
        msg: String(e?.message || e).slice(0, 300),
        at:
          String(e?.stack || '')
            .split('\n')[1]
            ?.trim()
            .slice(0, 160) || '',
      });
      errors.length = Math.min(errors.length, 100);
      if (!quiet) console.error(e);
    };
  const auth = new Auth(store, process.env.SETUP_HASH),
    ai = new AI(content, store),
    audit = (who, action, target = '', info = '') => {
      store.put('audit', {
        id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        t: Date.now(),
        who,
        action,
        target: String(target).slice(0, 120),
        info: String(info).slice(0, 200),
      });
      if (store.m.audit.size > 1200) for (const id of [...store.m.audit.keys()].slice(0, 200)) store.m.audit.delete(id);
    };
  const app = express(),
    server = http.createServer(app),
    io = new Server(server, { maxHttpBufferSize: 4e6, pingInterval: 15e3, pingTimeout: 12e3, cors: { origin: false } });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression());
  const PORTAL = process.env.EMBED_ORIGIN || 'https://classic022022.github.io'; // بوابة الألعاب تعرض اللعبة داخل إطار، والإدارة لا
  app.use((q, r, n) => {
    const own = /admin/.test(q.path);
    if (own) r.set('X-Frame-Options', 'SAMEORIGIN');
    r.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'${own ? '' : ' ' + PORTAL}`,
    });
    n();
  });
  const hits = new Map();
  setInterval(() => {
    const t = Date.now();
    for (const [k, h] of hits) if (t - h.t > 9e5) hits.delete(k);
  }, 3e5).unref();
  const limit = (name, n, ms) => (q, r, next) => {
    const k = name + q.ip,
      t = Date.now(),
      h = hits.get(k);
    if (!h || t - h.t > ms) hits.set(k, { t, n: 1 });
    else if (++h.n > n) return r.status(429).json({ error: 'طلبات كثيرة، انتظر قليلًا' });
    next();
  };
  const saveMatch = (m, source, events) => {
    if (store.get('matches', m.id)) return;
    store.put('matches', {
      id: m.id,
      mode: m.mode,
      source,
      title: m.title,
      tournament: m.tournament,
      started_at: m.startedAt,
      ended_at: m.endedAt,
      ms: m.ms,
      winner: m.winner,
      teams: m.teams,
      lines: m.lines,
      cats: m.cats,
      qs: m.qs,
      count: m.count,
    });
    if (events)
      store.putMany(
        'match_events',
        events.map((e, i) => {
          const { t, k, team, ...info } = e;
          return { id: m.id + '-' + i, match_id: m.id, n: i, t, kind: k, team: team || null, info };
        }),
      );
  };
  const rooms = new Rooms(io, content, store, { secret, log, onEnd: (m, l) => saveMatch(m, 'online', l) });
  const api = express.Router();
  app.use('/api', api);
  api.use(limit('api', 400, 6e4));
  api.use(express.json({ limit: '3mb' }));
  api.get('/health', (q, r) => {
    const day = new Date().toISOString().slice(0, 10),
      ua = q.get('user-agent') || '',
      dev = /iPhone|iPad/.test(ua)
        ? 'iPhone'
        : /Android/.test(ua)
          ? 'Android'
          : /TV|Tizen|Web0S/i.test(ua)
            ? 'TV'
            : /Mozilla/.test(ua)
              ? 'كمبيوتر'
              : null;
    if (dev && q.get('sec-fetch-site')) {
      const id = day + dev;
      store.put('visits', { id, day, device: dev, n: (store.get('visits', id)?.n || 0) + 1 });
    }
    r.set('Cache-Control', 'no-store').json({ app: 'fasfas', ok: true, storage: store.mode, ...rooms.stats() });
  });
  api.get('/qr', limit('qr', 60, 6e4), async (q, r) => {
    const t = String(q.query.text || '').slice(0, 300);
    if (!t) return r.status(400).end();
    r.type('svg').send(await QR.toString(t, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
  });
  const S = (v, n) => String(v ?? '').slice(0, n),
    I = (v, a, b) => Math.min(b, Math.max(a, Math.round(+v) || 0));
  api.post('/matches', limit('match', 30, 36e5), (q, r) => {
    const m = q.body || {};
    if (!/^[mo][a-z0-9]{4,40}$/.test(m.id) || !Array.isArray(m.teams) || m.teams.length < 2 || m.teams.length > 8)
      return r.status(400).json({ error: 'بيانات غير صحيحة' });
    const live = content.live(),
      t = Date.now(),
      num = (o, ok) =>
        Object.fromEntries(
          Object.entries(o && typeof o === 'object' ? o : {})
            .filter(([k]) => ok(k))
            .slice(0, 40)
            .map(([k, v]) => [k, I(v, 0, 500)]),
        );
    saveMatch(
      {
        id: m.id,
        mode: ['classic', 'party', 'quick'].includes(m.mode) ? m.mode : 'classic',
        title: S(m.title, 60),
        tournament: m.tournament ? { id: S(m.tournament.id, 40), fixture: S(m.tournament.fixture, 80) } : null,
        startedAt: I(m.startedAt, 0, t),
        endedAt: t,
        ms: I(m.ms, 0, 864e5),
        winner: m.winner ? S(m.winner, 6) : null,
        teams: m.teams.map(x => ({
          id: S(x.id, 6),
          name: S(x.name, 24),
          color: S(x.color, 9),
          score: I(x.score, -1e6, 1e6),
          correct: I(x.correct, 0, 999),
          wrong: I(x.wrong, 0, 999),
          players: [],
        })),
        lines: num(m.lines, k => ['swap', 'google', 'planY', 'pass', 'double', 'lock'].includes(k)),
        cats: num(m.cats, k => store.get('categories', k)),
        qs: (Array.isArray(m.qs) ? m.qs : [])
          .slice(0, 300)
          .filter(x => live.map.has(x.id))
          .map(x => ({ id: x.id, cat: S(x.cat, 40), ok: !!x.ok, team: S(x.team, 6), d: I(x.d, -1e5, 1e5) })),
        count: I(m.count, 0, 999),
      },
      'local',
    );
    r.json({ ok: true });
  });
  api.post('/tournaments', limit('tour', 120, 36e5), (q, r) => {
    const t = q.body || {};
    if (!/^c[a-z0-9]{4,40}$/.test(t.id) || !Array.isArray(t.teams) || t.teams.length > 16 || JSON.stringify(t).length > 1e5)
      return r.status(400).json({ error: 'بيانات غير صحيحة' });
    store.put('tournaments', { id: t.id, name: S(t.name, 40), data: t, updated_at: Date.now() });
    r.json({ ok: true });
  });

  /* ── الإدارة ── */
  const adm = express.Router();
  api.use('/admin', adm);
  const cookie = q => /(?:^|;\s*)fasfas_admin=([\w-]+)/.exec(q.headers.cookie || '')?.[1];
  adm.use((q, r, n) => {
    r.set('Cache-Control', 'no-store');
    if (q.method !== 'GET' && q.get('x-fasfas') !== '1') return r.status(403).json({ error: 'طلب غير موثوق' });
    n();
  });
  const h = f => async (q, r) => {
    try {
      const x = await f(q, r);
      if (!r.headersSent) r.json(x ?? { ok: true });
    } catch (e) {
      if (!/[\u0600-\u06ff]/.test(e.message)) log(e);
      r.status(400).json({ error: /[\u0600-\u06ff]/.test(e.message) ? e.message : 'تعذّر تنفيذ الطلب' });
    }
  };
  const signin = (r, q, a) => {
    const t = auth.open(a);
    r.cookie('fasfas_admin', t, { httpOnly: true, sameSite: 'strict', secure: q.secure, maxAge: 14 * 864e5, path: '/api/admin' });
    return { name: a.name, role: a.role };
  };
  adm.get(
    '/me',
    h(q => {
      const a = auth.who(cookie(q));
      return { setup: auth.needsSetup(), canSetup: !!process.env.SETUP_HASH, me: a && { id: a.id, name: a.name, role: a.role } };
    }),
  );
  const strict = limit('login', 10, 9e5);
  adm.post(
    '/setup',
    strict,
    h((q, r) => {
      const a = auth.setup(q.body);
      audit(a.name, 'إعداد الإدارة');
      return signin(r, q, a);
    }),
  );
  adm.post(
    '/login',
    strict,
    h((q, r) => {
      const a = auth.login(q.body);
      audit(a.name, 'دخول');
      return signin(r, q, a);
    }),
  );
  adm.post(
    '/accept',
    strict,
    h((q, r) => {
      const a = auth.accept(q.body);
      audit(a.name, 'انضمام للإدارة', a.role);
      return signin(r, q, a);
    }),
  );
  adm.use((q, r, n) => {
    const a = auth.who(cookie(q));
    if (!a) return r.status(401).json({ error: 'سجّل الدخول أول' });
    q.admin = a;
    n();
  });
  const owner = (q, r, n) => (q.admin.role === 'owner' ? n() : r.status(403).json({ error: 'هذا الإجراء للمالك فقط' }));
  adm.post(
    '/logout',
    h((q, r) => {
      auth.close(cookie(q));
      r.clearCookie('fasfas_admin', { path: '/api/admin' });
    }),
  );
  adm.post(
    '/password',
    strict,
    h((q, r) => {
      auth.password(q.admin, q.body);
      audit(q.admin.name, 'تغيير كلمة المرور');
      r.clearCookie('fasfas_admin', { path: '/api/admin' });
    }),
  );
  adm.get(
    '/questions',
    h(() => ({ questions: content.questions(), categories: content.cats() })),
  );
  adm.post(
    '/questions',
    h(q => {
      const x = content.saveQuestion(q.body, q.admin.name, q.admin.role);
      audit(q.admin.name, 'حفظ سؤال', x.id, STATUS[x.status]);
      return x;
    }),
  );
  adm.post(
    '/questions/status',
    owner,
    h(q => {
      const s = q.body.status;
      if (!STATUS[s]) throw new Error('حالة غير صحيحة');
      const x = content.setStatus((q.body.ids || []).map(String).slice(0, 5000), s, q.admin.name);
      audit(q.admin.name, 'تغيير حالة', `${x.done.length} سؤال`, STATUS[s]);
      return x;
    }),
  );
  adm.post(
    '/questions/delete',
    owner,
    h(q => {
      const ids = (q.body.ids || []).map(String).slice(0, 5000);
      ids.forEach(id => content.removeQuestion(id));
      audit(q.admin.name, 'حذف أسئلة', ids.length + ' سؤال', ids.slice(0, 8).join('، '));
    }),
  );
  adm.get(
    '/duplicates',
    h(() => content.duplicates()),
  );
  adm.post(
    '/similar',
    h(q => content.similar(S(q.body.q, 400), S(q.body.a, 200), q.body.id)),
  );
  adm.get(
    '/export',
    h(async (q, r) => {
      const f = q.query.fmt,
        L = content.questions(),
        n = `fasfas-questions-${new Date().toISOString().slice(0, 10)}`;
      r.attachment(`${n}.${f === 'csv' ? 'csv' : f === 'json' ? 'json' : 'xlsx'}`);
      audit(q.admin.name, 'تصدير', f || 'xlsx');
      r.send(
        f === 'csv'
          ? toCsv(L, content.cats())
          : f === 'json'
            ? Buffer.from(JSON.stringify({ categories: content.cats(), rules: content.rules(), questions: L }, null, 1))
            : await toXlsx(q.query.empty ? [] : L, content.cats()),
      );
    }),
  );
  adm.post(
    '/import',
    express.raw({ type: () => true, limit: '12mb' }),
    h(async q => {
      if (!Buffer.isBuffer(q.body) || !q.body.length) throw new Error('الملف فارغ');
      const rows = await parse(q.body, content);
      if (q.query.commit !== '1') return { rows: rows.map(({ q, ...x }) => ({ ...x, q: q.q, a: q.a })) };
      const skipDup = q.query.dups !== '1';
      let ok = 0,
        skip = 0;
      for (const x of rows) {
        if (x.errors.length || (x.dup && skipDup)) {
          skip++;
          continue;
        }
        if (x.update && q.admin.role !== 'owner' && content.question(x.q.id)?.status === 'approved') {
          skip++;
          continue;
        }
        content.saveQuestion(x.q, q.admin.name, q.admin.role);
        ok++;
      }
      audit(q.admin.name, 'استيراد', ok + ' سؤال', skip + ' متجاوز');
      return { ok, skip };
    }),
  );
  const KIND = b => {
    const s = b.subarray(0, 16),
      a = s.toString('latin1');
    if (s[0] === 0x89 && a.slice(1, 4) === 'PNG') return ['image/png', 'png', 'image'];
    if (s[0] === 0xff && s[1] === 0xd8) return ['image/jpeg', 'jpg', 'image'];
    if (a.startsWith('GIF8')) return ['image/gif', 'gif', 'image'];
    if (a.startsWith('RIFF') && a.slice(8, 12) === 'WEBP') return ['image/webp', 'webp', 'image'];
    if (a.startsWith('RIFF') && a.slice(8, 12) === 'WAVE') return ['audio/wav', 'wav', 'audio'];
    if (a.startsWith('ID3') || (s[0] === 0xff && (s[1] & 0xe6) === 0xe2)) return ['audio/mpeg', 'mp3', 'audio'];
    if (a.startsWith('OggS')) return ['audio/ogg', 'ogg', 'audio'];
    if (a.slice(4, 8) === 'ftyp') return /M4A|M4B/.test(a.slice(8, 12)) ? ['audio/mp4', 'm4a', 'audio'] : ['video/mp4', 'mp4', 'video'];
    if (s[0] === 0x1a && s[1] === 0x45) return ['video/webm', 'webm', 'video'];
    return null;
  };
  adm.get(
    '/media',
    h(() =>
      store
        .all('media')
        .sort((a, b) => b.created_at - a.created_at)
        .map(m => ({ ...m, src: 'media/u/' + m.id })),
    ),
  );
  adm.post(
    '/media',
    express.raw({ type: () => true, limit: '10mb' }),
    h(async q => {
      const b = q.body;
      if (!Buffer.isBuffer(b) || b.length < 32) throw new Error('الملف فارغ');
      const k = KIND(b);
      if (!k) throw new Error('الصيغة غير مدعومة. المقبول: PNG وJPG وWebP وGIF وMP3 وWAV وOGG وM4A وMP4 وWebM');
      const id = crypto.createHash('sha256').update(b).digest('hex').slice(0, 24) + '.' + k[1];
      if (!store.get('media', id))
        await store.putMedia(
          {
            id,
            name: S(decodeURIComponent(q.get('x-name') || ''), 80),
            mime: k[0],
            size: b.length,
            created_at: Date.now(),
            created_by: q.admin.name,
          },
          b,
        );
      audit(q.admin.name, 'رفع ملف', id);
      return { id, kind: k[2], src: 'media/u/' + id };
    }),
  );
  adm.post(
    '/media/delete',
    owner,
    h(q => {
      const id = S(q.body.id, 60),
        used = content.questions().filter(x => x.media?.src === 'media/u/' + id).length;
      if (used) throw new Error(`الملف مستخدم في ${used} سؤال`);
      store.del('media', id);
      if (!store.pool) fs.rmSync(path.join(dataDir, 'media', path.basename(id)), { force: true });
    }),
  );
  adm.post(
    '/categories',
    owner,
    h(q => {
      const c = content.saveCat(q.body);
      audit(q.admin.name, 'حفظ فئة', c.name);
      return c;
    }),
  );
  adm.post(
    '/categories/delete',
    owner,
    h(q => {
      content.removeCat(S(q.body.id, 40));
      audit(q.admin.name, 'حذف فئة', q.body.id);
    }),
  );
  adm.get(
    '/rules',
    h(() => content.rules()),
  );
  adm.post(
    '/rules',
    owner,
    h(q => {
      const r = content.saveRules(q.body);
      audit(q.admin.name, 'تعديل القواعد');
      return r;
    }),
  );
  adm.get(
    '/report',
    h(q => ({ ...report(store, content), rooms: rooms.list(), storage: store.mode, dbError: store.dbError || null, errors })),
  );
  adm.get(
    '/audit',
    owner,
    h(() =>
      store
        .all('audit')
        .sort((a, b) => b.t - a.t)
        .slice(0, 200),
    ),
  );
  adm.get(
    '/users',
    owner,
    h(() => store.all('admins').map(({ pass, ...a }) => a)),
  );
  adm.post(
    '/users/invite',
    owner,
    h(q => {
      const code = auth.invite(q.body.role);
      audit(q.admin.name, 'دعوة مشرف', q.body.role);
      return { code };
    }),
  );
  adm.post(
    '/users/delete',
    owner,
    h(q => {
      auth.remove(S(q.body.id, 40));
      audit(q.admin.name, 'حذف مشرف', q.body.id);
    }),
  );
  adm.get(
    '/backup',
    owner,
    h((q, r) => {
      r.attachment(`fasfas-backup-${new Date().toISOString().slice(0, 10)}.json`);
      audit(q.admin.name, 'نسخة احتياطية');
      r.send(
        JSON.stringify({
          app: 'fasfas',
          at: Date.now(),
          categories: store.all('categories'),
          questions: store.all('questions'),
          rules: store.all('rules'),
          matches: store.all('matches'),
          tournaments: store.all('tournaments'),
          bank: store.get('meta', 'bank')?.value,
        }),
      );
    }),
  );
  adm.post(
    '/restore',
    owner,
    express.raw({ type: () => true, limit: '40mb' }),
    h(q => {
      let d;
      try {
        d = JSON.parse(Buffer.isBuffer(q.body) ? q.body.toString('utf8') : JSON.stringify(q.body));
      } catch {
        throw new Error('ملف النسخة غير صالح');
      }
      if (d.app !== 'fasfas' || !Array.isArray(d.questions) || !Array.isArray(d.categories)) throw new Error('هذا ليس ملف نسخة احتياطية من اللعبة');
      for (const t of ['categories', 'questions', 'rules', 'matches', 'tournaments'])
        if (d[t]?.length)
          store.putMany(
            t,
            d[t].filter(x => x && typeof x.id === 'string'),
          );
      content.touch();
      content.live();
      audit(q.admin.name, 'استعادة نسخة', d.questions.length + ' سؤال');
      return { questions: d.questions.length, matches: d.matches?.length || 0 };
    }),
  );
  adm.get(
    '/ai',
    h(() => ai.status()),
  );
  adm.post(
    '/ai/enable',
    owner,
    h(q => {
      audit(q.admin.name, q.body.on ? 'تفعيل الذكاء الاصطناعي' : 'إيقاف الذكاء الاصطناعي');
      return ai.enable(!!q.body.on);
    }),
  );
  adm.post(
    '/ai/:op',
    limit('ai', 40, 36e5),
    h(async q => {
      const x = await ai.run(q.params.op, q.body || {}, q.admin.name);
      audit(q.admin.name, 'ذكاء اصطناعي', q.params.op);
      return x;
    }),
  );
  api.use((q, r) => r.status(404).json({ error: 'غير موجود' }));

  app.get('/health', (q, r) => r.send('ok'));
  app.get('/bank.json', (q, r) => {
    const l = content.live();
    r.set({ 'Cache-Control': 'no-cache', ETag: l.etag });
    if (q.get('if-none-match')?.includes(l.etag.slice(1, -1))) return r.status(304).end();
    r.type('json').send(l.json);
  });
  app.get('/media/u/:id', async (q, r) => {
    try {
      const m = /^[\w.]+$/.test(q.params.id) && (await store.getMedia(q.params.id));
      if (!m) return r.status(404).end();
      const n = m.bytes.length,
        g = /^bytes=(\d*)-(\d*)$/.exec(q.get('range') || '');
      r.set({ 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' });
      if (g && (g[1] || g[2])) {
        const a = g[1] ? +g[1] : n - +g[2],
          b = g[1] && g[2] ? Math.min(+g[2], n - 1) : n - 1;
        if (a > b || a < 0) return r.status(416).set('Content-Range', `bytes */${n}`).end();
        return r
          .status(206)
          .set({ 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 })
          .end(m.bytes.subarray(a, b + 1));
      }
      r.end(m.bytes);
    } catch (e) {
      log(e);
      r.status(500).end();
    }
  });
  app.use(
    express.static(PUB, { setHeaders: (r, f) => r.set('Cache-Control', /\/(media|fonts|icons)\//.test(f) ? 'public, max-age=604800' : 'no-cache') }),
  );
  app.use((q, r) => r.status(404).sendFile(path.join(PUB, 'index.html')));
  app.use((e, q, r, n) => {
    if (e.type === 'entity.too.large') return r.status(413).json({ error: 'الملف كبير جدًا' });
    if (e.status < 500) return r.status(400).json({ error: 'طلب غير صحيح' });
    log(e);
    r.status(500).json({ error: 'خطأ في الخادم' });
  });
  await new Promise(ok => server.listen(port, ok));
  if (!quiet) console.log(`فصفص يعمل على المنفذ ${server.address().port}، التخزين: ${store.mode}`);
  const stop = async () => {
    clearInterval(rooms.sweep);
    for (const r of rooms.rooms.values()) {
      clearTimeout(r.timer);
      store.put('rooms', { id: r.code, data: rooms.data(r), updated_at: Date.now() });
    }
    io.close();
    server.close();
    server.closeAllConnections?.();
    await store.close();
  };
  return { port: server.address().port, stop, rooms, store, content, auth };
}
if (process.argv[1] === import.meta.filename) {
  const s = await start();
  for (const g of ['SIGTERM', 'SIGINT'])
    process.once(g, async () => {
      await s.stop();
      process.exit(0);
    });
  process.on('unhandledRejection', e => console.error('خطأ غير معالج:', e));
}
