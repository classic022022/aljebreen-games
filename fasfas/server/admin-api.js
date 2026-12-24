// واجهة الإدارة: كل تغيير ينتظر تأكيد القاعدة قبل الرد
import express from 'express';
import crypto from 'node:crypto';
import { toXlsx, toCsv, parse, matchesCsv } from './sheets.js';
import { report, listMatches, day } from './reports.js';
import { STATUS } from '../public/shared/validate.js';
import { S } from './net.js';

const COOKIE = 'fasfas_admin';
const cookie = q => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(q.headers.cookie || '')?.[1];
const arabic = s => /[\u0600-\u06ff]/.test(s);
const ids = v => (Array.isArray(v) ? v : []).map(String).slice(0, 5000);
/** نوع الملف من بصمته لا من اسمه */
function kindOf(b) {
  const s = b.subarray(0, 16), a = s.toString('latin1'); // prettier-ignore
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
}

export function adminApi({ store, content, auth, ai, rooms, backups, audit, log, errors, limiter }) {
  const adm = express.Router(), raw = limit => express.raw({ type: () => true, limit }); // prettier-ignore
  const h = f => async (q, r) => {
    try {
      const x = await f(q, r);
      if (r.headersSent) return;
      // الحفظ مؤكد فقط بعد ما تكتبه القاعدة. إذا تأخرت نخبر المشرف بدل ما نقول «انحفظ»
      if (q.method === 'POST' && !(await store.sync(4000))) r.set('X-Saved', 'pending');
      r.json(x ?? { ok: true });
    } catch (e) {
      if (!arabic(e.message)) log(e);
      if (!r.headersSent) r.status(400).json({ error: arabic(e.message) ? e.message : 'تعذّر تنفيذ الطلب' });
    }
  };
  adm.use((q, r, n) => {
    r.set('Cache-Control', 'no-store');
    if (q.method !== 'GET' && q.get('x-fasfas') !== '1') return r.status(403).json({ error: 'طلب غير موثوق' });
    if (!store.ready) return r.status(503).json({ error: 'قاعدة البيانات غير متاحة الآن. اللعب شغّال، والإدارة ترجع أول ما تتصل.', dbDown: true });
    n();
  });

  /* ── الدخول ── */
  const signin = (r, q, a) => {
    r.cookie(COOKIE, auth.open(a), { httpOnly: true, sameSite: 'strict', secure: q.secure, maxAge: 14 * 864e5, path: '/api/admin' });
    return { name: a.name, role: a.role };
  };
  const strict = limiter.guard('login', 10, 9e5);
  const enter = (fn, label) => h(async (q, r) => {
    const who = 'user|' + S(q.body?.name, 30).trim();
    if (fn === 'login' && limiter.over(who, 20)) throw new Error('محاولات كثيرة على هذا الحساب، انتظر ربع ساعة');
    let a;
    try { a = await auth[fn](q.body || {}); } catch (e) { if (fn === 'login') limiter.hit(who, 20, 9e5); throw e; }
    audit(a.name, label);
    return signin(r, q, a);
  }); // prettier-ignore
  adm.get('/me', h(q => {
    const a = auth.who(cookie(q));
    return { setup: auth.needsSetup(), canSetup: !!process.env.SETUP_HASH, me: a && { id: a.id, name: a.name, role: a.role } };
  })); // prettier-ignore
  adm.post('/setup', strict, enter('setup', 'إعداد الإدارة'));
  adm.post('/login', strict, enter('login', 'دخول'));
  adm.post('/accept', strict, enter('accept', 'انضمام للإدارة'));
  adm.use((q, r, n) => {
    q.admin = auth.who(cookie(q));
    q.admin ? n() : r.status(401).json({ error: 'سجّل الدخول أول' });
  });
  const owner = (q, r, n) => (q.admin.role === 'owner' ? n() : r.status(403).json({ error: 'هذا الإجراء للمالك فقط' }));
  const get = (p, ...f) => adm.get(p, ...f.slice(0, -1), h(f.at(-1))), post = (p, ...f) => adm.post(p, ...f.slice(0, -1), h(f.at(-1))); // prettier-ignore
  const out = (r) => r.clearCookie(COOKIE, { path: '/api/admin' }); // prettier-ignore
  post('/logout', (q, r) => { auth.close(cookie(q)); out(r); }); // prettier-ignore
  post('/password', strict, async (q, r) => { await auth.password(q.admin, q.body || {}); audit(q.admin.name, 'تغيير كلمة المرور'); out(r); }); // prettier-ignore

  /* ── الأسئلة ── */
  get('/questions', () => ({ questions: content.questions(), categories: content.cats() }));
  post('/questions', q => {
    const x = content.saveQuestion(q.body || {}, q.admin.name, q.admin.role);
    audit(q.admin.name, 'حفظ سؤال', x.id, STATUS[x.status]);
    return x;
  });
  post('/questions/status', owner, q => {
    const s = q.body.status;
    if (!Object.hasOwn(STATUS, s)) throw new Error('حالة غير صحيحة');
    const x = content.setStatus(ids(q.body.ids), s, q.admin.name);
    audit(q.admin.name, 'تغيير حالة', `${x.done.length} سؤال`, STATUS[s]);
    return x;
  });
  post('/questions/bulk', owner, q => {
    const x = content.bulk(ids(q.body.ids), q.body.set || {}, q.admin.name);
    audit(q.admin.name, 'تعديل جماعي', `${x.done.length} سؤال`, JSON.stringify(q.body.set).slice(0, 120));
    return x;
  });
  post('/questions/delete', owner, async q => {
    const L = ids(q.body.ids);
    if (L.length >= 10) await backups.make('before', `قبل حذف ${L.length} سؤال`);
    L.forEach(id => content.removeQuestion(id));
    audit(q.admin.name, 'حذف أسئلة', L.length + ' سؤال', L.slice(0, 8).join('، '));
  });
  get('/duplicates', () => content.duplicates());
  post('/similar', q => content.similar(S(q.body.q, 400), S(q.body.a, 200), q.body.id));
  get('/export', async (q, r) => {
    const f = ['csv', 'json'].includes(q.query.fmt) ? q.query.fmt : 'xlsx', L = content.questions(); // prettier-ignore
    audit(q.admin.name, 'تصدير', f);
    const b =
      f === 'csv'
        ? toCsv(L, content.cats())
        : f === 'json'
          ? Buffer.from(JSON.stringify({ categories: content.cats(), rules: content.rules(), questions: L }, null, 1))
          : await toXlsx(q.query.empty ? [] : L, content.cats());
    r.attachment(`fasfas-questions-${day()}.${f}`).send(b);
  });
  post('/import', raw('12mb'), async q => {
    if (!Buffer.isBuffer(q.body) || !q.body.length) throw new Error('الملف فارغ');
    const rows = await parse(q.body, content);
    if (q.query.commit !== '1') return { rows: rows.map(({ q, ...x }) => ({ ...x, q: q.q, a: q.a })) };
    const good = rows.filter(
      x =>
        !x.errors.length &&
        !(x.dup && q.query.dups !== '1') &&
        !(x.update && q.admin.role !== 'owner' && content.question(x.q.id)?.status === 'approved'),
    );
    if (good.some(x => x.update)) await backups.make('before', 'قبل استيراد يحدّث أسئلة موجودة');
    for (const x of good) content.saveQuestion(x.q, q.admin.name, q.admin.role);
    audit(q.admin.name, 'استيراد', good.length + ' سؤال', rows.length - good.length + ' متجاوز');
    return { ok: good.length, skip: rows.length - good.length };
  });

  /* ── الوسائط ── */
  const used = () => { const n = {}; for (const x of content.questions()) if (x.media?.src) n[x.media.src] = (n[x.media.src] || 0) + 1; for (const c of content.cats()) if (c.image) n[c.image] = (n[c.image] || 0) + 1; return n; }; // prettier-ignore
  get('/media', () => {
    const n = used();
    return store.all('media').sort((a, b) => b.created_at - a.created_at).map(m => ({ ...m, src: 'media/u/' + m.id, used: n['media/u/' + m.id] || 0 })); // prettier-ignore
  });
  post('/media', raw('10mb'), async q => {
    const b = q.body;
    if (!Buffer.isBuffer(b) || b.length < 32) throw new Error('الملف فارغ');
    const k = kindOf(b);
    if (!k) throw new Error('الصيغة غير مدعومة. المقبول: PNG وJPG وWebP وGIF وMP3 وWAV وOGG وM4A وMP4 وWebM');
    const id = crypto.createHash('sha256').update(b).digest('hex').slice(0, 24) + '.' + k[1];
    let name = q.get('x-name') || '';
    try { name = decodeURIComponent(name); } catch {} // prettier-ignore
    if (!store.get('media', id))
      await store.putMedia({ id, name: S(name, 80), mime: k[0], size: b.length, created_at: Date.now(), created_by: q.admin.name }, b);
    audit(q.admin.name, 'رفع ملف', id);
    return { id, kind: k[2], src: 'media/u/' + id };
  });
  post('/media/delete', owner, q => {
    const id = S(q.body.id, 60), n = used()['media/u/' + id]; // prettier-ignore
    if (n) throw new Error(`الملف مستخدم في ${n} موضع (سؤال أو فئة)`);
    store.delMedia(id);
    audit(q.admin.name, 'حذف ملف', id);
  });

  /* ── الفئات والقواعد ── */
  post('/categories', owner, q => { const c = content.saveCat(q.body || {}); audit(q.admin.name, 'حفظ فئة', c.name); return c; }); // prettier-ignore
  post('/categories/order', owner, q => { content.orderCats(ids(q.body.ids)); audit(q.admin.name, 'ترتيب الفئات'); return content.cats(); }); // prettier-ignore
  post('/categories/delete', owner, q => { content.removeCat(S(q.body.id, 40)); audit(q.admin.name, 'حذف فئة', q.body.id); }); // prettier-ignore
  get('/rules', () => content.rules());
  post('/rules', owner, q => { const r = content.saveRules(q.body); audit(q.admin.name, 'تعديل القواعد'); return r; }); // prettier-ignore

  /* ── التقارير والغرف ── */
  get('/report', q => ({
    ...report(store, content, Number(q.query.days) || 0),
    rooms: rooms.list(),
    storage: store.mode,
    store: store.status(),
    errors,
  }));
  get('/matches', q =>
    listMatches(store, {
      days: Number(q.query.days) || 0,
      mode: S(q.query.mode, 10),
      source: S(q.query.source, 10),
      page: Number(q.query.page) || 0,
    }),
  );
  get('/matches.csv', (q, r) => { audit(q.admin.name, 'تصدير المباريات'); r.attachment(`fasfas-matches-${day()}.csv`).send(matchesCsv(listMatches(store, { days: Number(q.query.days) || 0, size: 5000 }).rows)); }); // prettier-ignore
  get('/matches/:id', async q => {
    const m = store.get('matches', S(q.params.id, 50));
    if (!m) throw new Error('المباراة غير موجودة');
    return { ...m, qs: (m.qs || []).map(x => ({ ...x, q: content.question(x.id)?.q || null })), events: await store.events(m.id) };
  });
  post('/matches/delete', owner, async q => {
    const L = ids(q.body.ids).filter(id => store.get('matches', id));
    if (!L.length) throw new Error('حدد مباراة');
    await backups.make('before', `قبل حذف ${L.length} مباراة`);
    for (const id of L) { store.delWhere('match_events', 'match_id', id); store.del('matches', id); } // prettier-ignore
    audit(q.admin.name, 'حذف مباريات', L.length);
  });
  post('/rooms/close', owner, q => { if (!rooms.closeCode(S(q.body.code, 6))) throw new Error('الغرفة غير موجودة'); audit(q.admin.name, 'إغلاق غرفة', q.body.code); }); // prettier-ignore

  /* ── الحسابات والسجل ── */
  get('/audit', owner, () => store.all('audit').sort((a, b) => b.t - a.t).slice(0, 200)); // prettier-ignore
  get('/users', owner, () => store.all('admins').map(({ pass, ...a }) => a));
  post('/users/invite', owner, q => { const code = auth.invite(q.body.role); audit(q.admin.name, 'دعوة مشرف', q.body.role); return { code }; }); // prettier-ignore
  post('/users/delete', owner, q => { auth.remove(S(q.body.id, 40)); audit(q.admin.name, 'حذف مشرف', q.body.id); }); // prettier-ignore

  /* ── النسخ الاحتياطي ── */
  get('/backup', owner, async (q, r) => { const d = await backups.full(); audit(q.admin.name, 'تنزيل نسخة احتياطية'); r.attachment(`fasfas-backup-${day()}.json`).send(JSON.stringify(d)); }); // prettier-ignore
  get('/backups', owner, () => store.listBackups());
  post('/backups', owner, async q => { const id = await backups.make('manual', S(q.body.note, 60)); audit(q.admin.name, 'نسخة احتياطية', id); return { id }; }); // prettier-ignore
  post('/backups/restore', owner, async q => { const x = await backups.restoreSaved(S(q.body.id, 60)); audit(q.admin.name, 'استعادة نسخة', q.body.id, x.questions + ' سؤال'); return x; }); // prettier-ignore
  post('/restore', owner, raw('60mb'), async q => {
    let d;
    try { d = JSON.parse(Buffer.isBuffer(q.body) ? q.body.toString('utf8') : JSON.stringify(q.body)); } catch { throw new Error('ملف النسخة غير صالح'); } // prettier-ignore
    const x = await backups.restore(d);
    audit(q.admin.name, 'استعادة نسخة من ملف', '', x.questions + ' سؤال');
    return x;
  });

  /* ── الذكاء الاصطناعي ── */
  get('/ai', () => ai.status());
  post('/ai/enable', owner, q => { audit(q.admin.name, q.body.on ? 'تفعيل الذكاء الاصطناعي' : 'إيقاف الذكاء الاصطناعي'); return ai.enable(!!q.body.on); }); // prettier-ignore
  post('/ai/:op', limiter.guard('ai', 40, 36e5), async q => { const x = await ai.run(q.params.op, q.body || {}, q.admin.name); audit(q.admin.name, 'ذكاء اصطناعي', q.params.op); return x; }); // prettier-ignore
  return adm;
}
