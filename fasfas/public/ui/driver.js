// يربط الواجهة بالمحرك: محليًا في المتصفح، أو عبر الخادم في اللعب أونلاين. الواجهة نفسها لا تعرف الفرق.
import { createMatch, apply, viewFor, deadline, summarize, GameError } from '../shared/engine.js';
import { db, seat, state, update, toast, api, findServer } from './lib.js';

export function saveResult(sum, source = 'local') {
  const list = db.get('history', []);
  if ((!sum.qs.length && sum.teams.every(t => !t.score)) || list.some(m => m.id === sum.id)) return; // مباراة أُنهيت قبل أي إجابة لا تُسجَّل
  const { qs, used, ...rest } = sum;
  const byCat = {};
  qs.forEach(q => {
    const c = (byCat[q.cat] ||= [0, 0]);
    c[q.ok ? 0 : 1]++;
  });
  db.set('history', [{ ...rest, byCat, source }, ...list].slice(0, 200));
  db.set('seen', [...new Set([...db.get('seen', []), ...used])].slice(-2500));
  if (source === 'local') {
    db.set('outbox', [...db.get('outbox', []), sum].slice(-30));
    flushOutbox();
  }
}
/** نتائج لُعبت بلا إنترنت أو والخادم نايم: تبقى هنا حتى يستلمها */
let flushing;
export async function flushOutbox() {
  if (!state.server || flushing) return;
  flushing = true;
  try {
    for (const sum of db.get('outbox', [])) {
      try {
        await api('matches', { method: 'POST', body: sum });
      } catch (e) {
        if (!e.status || e.status === 429 || e.status >= 500) break; // نحاول لاحقًا. الرفض (400) لا يُعاد
      }
      db.set(
        'outbox',
        db.get('outbox', []).filter(x => x.id !== sum.id),
      );
    }
  } finally {
    flushing = false;
  }
}

/** ضغطتان سريعتان على نفس الزر الحاسم تُحسب واحدة (مثل «خطأ» مرتين فتُحسب الثانية على الخصم) */
function twice(m, a) {
  if (!['judge', 'next', 'skip', 'skipTurn', 'pick', 'start', 'line'].includes(a.type)) return false;
  const now = Date.now(),
    again = m.lastA?.type === a.type && m.lastA.line === a.line && now - m.lastA.t < 400;
  if (!again) m.lastA = { type: a.type, line: a.line, t: now };
  return again;
}

/* ── أسئلة اللعب على جهاز واحد: الخادم يعطي أسئلة المباراة فقط، والبنك ما ينزل على الجهاز ── */
const load = qs => (state.bank = new Map(qs.map(q => [q.id, q])));
const request = async (s, used = []) => {
  const { mode, cats, segments, difficulty, kids, noSound, noMime, rules } = s;
  const body = { mode, cats, segments, difficulty, kids, noSound, noMime, rules, used, teams: s.teams.length, seen: db.get('seen', []).slice(-1500) };
  return (await api('deal', { method: 'POST', body })).questions;
};
/** جولة سريعة محفوظة على الجهاز، حتى يبدأ «لعب سريع» فورًا ولو الخادم نايم أو ما فيه إنترنت */
let stocking;
export const stock = () => {
  if (!state.server || stocking || db.get('spare')) return;
  stocking = request({ mode: 'quick', teams: [1, 2], rules: state.rules })
    .then(q => db.set('spare', q))
    .catch(() => {})
    .finally(() => (stocking = null));
};
async function pack(s) {
  const spare = s.mode === 'quick' && s.rules.quick.questions <= 10 && s.teams.length <= 2 && db.get('spare');
  const plain = !s.cats?.length && !s.kids && (s.difficulty || 'mixed') === 'mixed';
  if (spare && plain && !state.server) return (db.del('spare'), spare);
  if (!state.server) {
    update({ busy: 'نجهّز الأسئلة. أول مرة ممكن تاخذ دقيقة' });
    await findServer(navigator.onLine === false ? 1 : 6);
  }
  if (!state.server) {
    if (spare) return (db.del('spare'), spare);
    throw new GameError('بداية مباراة جديدة تحتاج إنترنت');
  }
  try {
    return await request(s);
  } catch (e) {
    if (spare && (!e.status || e.status >= 500)) return (db.del('spare'), spare);
    throw new GameError(e.status ? e.message : 'ما وصلنا للخادم. تأكدوا من الإنترنت وجربوا مرة ثانية');
  }
}

export class LocalMatch {
  constructor(s) {
    this.s = s;
    this.hist = [];
    this.role = 'device';
    this.offset = 0;
    this.schedule();
    this.emit();
  }
  static async create(setup) {
    const qs = await pack(setup);
    load(qs);
    const ctx = LocalMatch.ctx();
    let s = createMatch({ ...setup, seen: db.get('seen', []) }, ctx);
    if (s.phase === 'next') s = apply(s, { type: 'begin' }, ctx);
    db.set('pack', { id: s.id, qs });
    stock();
    return new LocalMatch(s);
  }
  static resume() {
    const s = db.get('match');
    if (s?.v !== 1 || s.phase === 'over') return null;
    const p = db.get('pack');
    load(p?.id === s.id ? p.qs : []);
    const m = new LocalMatch(s);
    if (p?.id !== s.id) m.refill(); // مباراة محفوظة من نسخة أقدم
    return m;
  }
  /** يطلب أسئلة إضافية للجلسات الطويلة */
  refill() {
    if (this.wait || (this.fills = (this.fills || 0) + 1) > 12) return;
    const s = this.s,
      have = state.bank.size;
    this.wait = (async () => {
      if (!(await findServer(have ? 1 : 6))) throw 0;
      const cats = s.board ? Object.keys(s.board) : s.poolCats || [];
      const qs = await request({ ...s, ...s.opt, cats }, [...new Set([...s.used, ...state.bank.keys()])]);
      for (const q of qs) state.bank.set(q.id, q);
      db.set('pack', { id: s.id, qs: [...state.bank.values()] });
    })()
      .catch(() => have || toast('نحتاج إنترنت حتى نكمل هذه المباراة', true))
      .finally(() => (this.wait = null));
  }
  static ctx() {
    return { now: Date.now(), rand: Math.random, bank: state.bank, cats: state.cats, who: { role: 'device' } };
  }
  now() {
    return Date.now();
  }
  emit() {
    this.view = viewFor(this.s, { role: 'device' });
    if (this.s.phase === 'over') {
      db.del('match');
      db.del('pack');
      if (!this.saved) {
        this.saved = true;
        const sum = summarize(this.s);
        saveResult(sum);
        this.onOver?.(sum);
      }
    } else {
      db.set('match', this.s);
      if (this.s.mode === 'party' && state.server && [...state.bank.keys()].filter(id => !this.s.used.includes(id)).length < 15) this.refill();
    }
    update({ match: this });
  }
  schedule() {
    clearTimeout(this.t);
    const d = deadline(this.s);
    if (d)
      this.t = setTimeout(
        () => {
          this.send({ type: 'tick' });
        },
        Math.max(20, d - Date.now() + 15),
      );
  }
  async send(a) {
    if (twice(this, a)) return false;
    if (this.wait && !state.bank.size) await this.wait;
    if (!state.bank.size && ['pick', 'next', 'line'].includes(a.type)) return (this.refill(), false);
    try {
      if (a.type === 'undo') {
        if (!this.hist.length) return toast('ما فيه شي نرجع له', true);
        this.s = this.hist.pop();
        const c = this.s.cur;
        if (c && this.s.phase === 'question' && c.left == null && c.stage === 'ask') {
          c.timeUp = false;
          c.endsAt = Date.now() + Math.max(10000, Math.min(c.time * 1000, (c.endsAt || 0) - Date.now()));
        }
      } else {
        const next = apply(this.s, a, LocalMatch.ctx());
        if (next !== this.s) {
          if (a.type !== 'tick') {
            this.hist.push(this.s);
            if (this.hist.length > 25) this.hist.shift();
          }
          this.s = next;
        }
      }
      this.schedule();
      this.emit();
      return true;
    } catch (e) {
      if (e instanceof GameError) toast(e.message, true);
      else {
        console.error(e);
        toast('حصل خطأ غير متوقع', true);
      }
      return false;
    }
  }
  canUndo() {
    return this.hist.length > 0;
  }
  leave() {
    clearTimeout(this.t);
    update({ match: null });
  }
}

let io;
const nap = ms => new Promise(r => setTimeout(r, ms));
/** رقم عشوائي ثابت لهذا المتصفح. يفيد في منع من أُخرج من الغرفة من الرجوع باسم ثاني */
const device = () => {
  const d = db.get('dev') || Array.from(crypto.getRandomValues(new Uint32Array(3)), x => x.toString(36)).join('');
  db.set('dev', d);
  return d;
};
export class OnlineRoom {
  constructor() {
    this.role = 'player';
    this.offset = 0;
    this.off = false;
  }
  now() {
    return Date.now() + this.offset;
  }
  async connect() {
    io ||= (await import('../vendor/socket.io.js')).io;
    this.sock = io({
      transports: ['polling', 'websocket'],
      /* يبدأ باتصال عادي يعمل على كل الشبكات ثم يترقى إن أمكن */ path: new URL('socket.io', document.baseURI).pathname,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
      forceNew: true,
    });
    this.sock.on('room', r => {
      this.room = r;
      this.role = r.me.role;
      this.code = r.code;
      update({ room: this });
    });
    this.sock.on('view', ({ view, now }) => {
      if (!this.synced) this.offset = now - Date.now();
      this.view = view;
      if (view?.phase === 'over' && view.sum && this.last !== view.id) {
        this.last = view.id;
        saveResult(view.sum, 'online');
        this.onOver?.(view.sum);
      }
      update({ room: this, match: view ? this : null });
    });
    this.sock.on('snap', blob => {
      if (this.cred) this.remember({ ...this.cred, snap: blob });
    });
    this.sock.on('closed', (msg, why) => {
      this.end(msg || 'انقفلت الغرفة', why === 'moved');
    });
    this.sock.on('disconnect', () => {
      if (this.gone) return;
      this.off = true;
      update({});
    });
    this.sock.on('connect', () => {
      if (!this.cred) this.off = false;
      else if (this.off && !this.back) this.back = this.recover().finally(() => (this.back = null));
      update({});
    });
    // رجوع الجوال من الخلفية أو رجوع الشبكة: نتأكد أن الاتصال حي بدل انتظار اكتشاف الانقطاع
    this.wake = async () => {
      if (this.gone || document.visibilityState !== 'visible') return;
      if (!this.sock.connected) return this.sock.connect();
      try {
        await this.sock.timeout(4000).emitWithAck('clock', {});
      } catch {
        this.sock.io.engine?.close();
      }
    };
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
    await new Promise((ok, no) => {
      const t = setTimeout(() => {
        this.stop();
        no(new Error('الخادم ما يرد. إذا كان نايم يحتاج دقيقة، جرّبوا مرة ثانية'));
      }, 65000);
      this.sock.once('connect', () => {
        clearTimeout(t);
        ok();
      });
    });
    this.sync();
  }
  /** ساعة الخادم: نأخذ أسرع رد من أربعة، فيتطابق المؤقت على كل الأجهزة */
  async sync() {
    let best = 1e9;
    for (let i = 0; i < 4 && !this.gone; i++) {
      const t = Date.now();
      try {
        const { now } = await this.sock.timeout(3000).emitWithAck('clock', {}),
          rtt = Date.now() - t;
        if (rtt < best) {
          best = rtt;
          this.offset = now - (t + rtt / 2);
          this.synced = true;
        }
      } catch {}
      await nap(250);
    }
  }
  /** بعد انقطاع: نرجع لمكاننا، ونصبر على الخادم إذا كان توّه قام من النوم */
  async recover() {
    for (const w of [0, 1500, 3000, 6000, 12000, 20000]) {
      await nap(w);
      if (this.gone) return;
      if (!this.sock.connected) return; // ينادينا الاتصال القادم
      try {
        await this.rejoin();
        this.off = false;
        update({});
        this.synced = false;
        this.sync();
        return;
      } catch (e) {
        this.why = e.message;
      }
    }
    this.end(this.why || 'انتهت الغرفة');
  }
  remember(c) {
    this.cred = { code: c.code, pid: c.pid, key: c.key, snap: c.snap };
    seat.set({ ...this.cred, at: Date.now() });
  }
  end(msg, moved) {
    if (!moved) seat.del(); // إذا انتقلت لصفحة ثانية في نفس المتصفح تبقى بياناتها
    this.stop();
    update({ match: null, room: null, screen: 'home' });
    toast(msg, true);
  }
  stop() {
    this.gone = true;
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    try {
      this.sock.disconnect();
    } catch {}
  }
  call(ev, data) {
    return new Promise((ok, no) =>
      this.sock.timeout(12000).emit(ev, data, (err, r) => {
        if (!err && !r?.error) return ok(r);
        no(Object.assign(new Error(err ? 'انقطع الاتصال، حاولوا مرة ثانية' : r.error), { net: !!err, gone: !!r?.gone }));
      }),
    );
  }
  async create(setup, name) {
    const r = await this.call('create', { setup: { ...setup, seen: db.get('seen', []).slice(-1500) }, name, dev: device() });
    this.remember(r);
    return r;
  }
  async join(code, name, role) {
    const r = await this.call('join', { code, name, role, dev: device() });
    this.remember(r);
    return r;
  }
  async rejoin(c = this.cred) {
    const saved = seat.get(),
      snap = c.snap || (saved?.code === c.code ? saved.snap : null),
      r = await this.call('join', { code: c.code, pid: c.pid, key: c.key, snap });
    this.remember({ ...r, snap: this.cred?.snap || snap });
    return r;
  }
  /** ينتظر رجوع الاتصال والغرفة قبل إرسال أي شيء */
  async ready(ms = 12000) {
    const end = Date.now() + ms;
    while ((this.off || this.back) && !this.gone && Date.now() < end) await nap(100);
    return !this.off && !this.gone;
  }
  async lobby(op, data = {}) {
    if (!(await this.ready())) return (toast('الاتصال مقطوع، ننتظر رجوعه', true), false);
    try {
      await this.call('lobby', { op, ...data });
      return true;
    } catch (e) {
      toast(e.message, true);
      return false;
    }
  }
  async send(a) {
    if (twice(this, a)) return false;
    const c = this.view?.cur,
      act = { ...a, aid: Math.random().toString(36).slice(2) + Date.now().toString(36) };
    if (c && a.type !== 'undo') Object.assign(act, { n: c.n, q: c.id }, a.type === 'judge' && !c.race ? { for: c.team } : {});
    // إعادة المحاولة بنفس المعرّف: الخادم يتجاهل المكرر فلا تنحسب النقاط مرتين
    for (let i = 0; i < 3; i++) {
      if (!(await this.ready())) break;
      try {
        await this.call('act', act);
        return true;
      } catch (e) {
        if (!e.net) {
          toast(e.message, true);
          return false;
        }
      }
    }
    if (!this.gone) toast('الاتصال ضعيف، ما وصل اختياركم', true);
    return false;
  }
  canUndo() {
    return this.role === 'host';
  }
  /** خروج بإرادته: ننتظر وصول الخبر للخادم قبل قطع الاتصال. keep يحفظ مكانه للرجوع من الرئيسية */
  leave(keep) {
    this.gone = true;
    if (!keep) seat.del();
    update({ match: null, room: null });
    const done = () => this.stop();
    if (!this.sock.connected) return done();
    this.sock.timeout(1500).emit('leave', {}, done);
  }
}
