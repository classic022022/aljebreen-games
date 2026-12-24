// يربط الواجهة بالمحرك: محليًا في المتصفح، أو عبر الخادم في اللعب أونلاين. الواجهة نفسها لا تعرف الفرق.
import { createMatch, apply, viewFor, deadline, summarize, GameError } from '../shared/engine.js';
import { db, state, update, toast, api } from './lib.js';

export function saveResult(sum, source = 'local') {
  const list = db.get('history', []);
  if (list.some(m => m.id === sum.id)) return;
  const { qs, used, ...rest } = sum;
  const byCat = {};
  qs.forEach(q => {
    const c = (byCat[q.cat] ||= [0, 0]);
    c[q.ok ? 0 : 1]++;
  });
  db.set('history', [{ ...rest, byCat, source }, ...list].slice(0, 200));
  db.set('seen', [...new Set([...db.get('seen', []), ...used])].slice(-2500));
  if (state.server && source === 'local') api('matches', { method: 'POST', body: sum }).catch(() => {});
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
  static create(setup) {
    const ctx = LocalMatch.ctx();
    let s = createMatch({ ...setup, seen: db.get('seen', []) }, ctx);
    if (s.phase === 'next') s = apply(s, { type: 'begin' }, ctx);
    return new LocalMatch(s);
  }
  static resume() {
    const s = db.get('match');
    return s?.v === 1 && s.phase !== 'over' ? new LocalMatch(s) : null;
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
      if (!this.saved) {
        this.saved = true;
        const sum = summarize(this.s);
        saveResult(sum);
        this.onOver?.(sum);
      }
    } else db.set('match', this.s);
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
export class OnlineRoom {
  constructor() {
    this.role = 'player';
    this.offset = 0;
    this.pending = 0;
  }
  now() {
    return Date.now() + this.offset;
  }
  async connect() {
    io ||= (await import('../vendor/socket.io.js')).io;
    this.sock = io({
      transports: ['polling', 'websocket'],
      /* يبدأ باتصال عادي يعمل على كل الشبكات ثم يترقى إن أمكن */ path: new URL('socket.io', document.baseURI).pathname,
      reconnectionDelayMax: 4000,
    });
    this.sock.on('room', r => {
      this.room = r;
      this.role = r.me.role;
      this.code = r.code;
      update({ room: this });
    });
    this.sock.on('view', ({ view, now }) => {
      this.offset = now - Date.now();
      this.view = view;
      if (view?.phase === 'over' && view.sum && this.last !== view.id) {
        this.last = view.id;
        saveResult(view.sum, 'online');
        this.onOver?.(view.sum);
      }
      update({ room: this, match: view ? this : null });
    });
    this.sock.on('snap', blob => {
      if (this.cred) db.set('room', { ...this.cred, snap: blob, at: Date.now() });
    });
    this.sock.on('closed', msg => {
      db.del('room');
      this.leave(true);
      toast(msg || 'انقفلت الغرفة', true);
      update({ screen: 'home' });
    });
    this.sock.on('disconnect', () => {
      this.off = true;
      update({});
    });
    this.sock.on('connect', () => {
      const was = this.off;
      this.off = false;
      if (was && this.cred) this.rejoin().catch(e => toast(e.message, true));
      update({});
    });
    await new Promise((ok, no) => {
      const t = setTimeout(() => {
        this.sock.disconnect();
        no(new Error('الخادم ما يرد. إذا كان نايم يحتاج دقيقة، جرّبوا مرة ثانية'));
      }, 65000);
      this.sock.once('connect', () => {
        clearTimeout(t);
        ok();
      });
    });
  }
  call(ev, data) {
    return new Promise((ok, no) =>
      this.sock
        .timeout(12000)
        .emit(ev, data, (err, r) => (err ? no(new Error('انقطع الاتصال، حاولوا مرة ثانية')) : r?.error ? no(new Error(r.error)) : ok(r))),
    );
  }
  keep(r) {
    this.cred = { code: r.code, pid: r.pid, key: r.key, snap: db.get('room')?.code === r.code ? db.get('room')?.snap : null };
    db.set('room', { ...this.cred, at: Date.now() });
  }
  async create(setup, name) {
    const r = await this.call('create', { setup: { ...setup, seen: db.get('seen', []).slice(-1500) }, name });
    this.keep(r);
    return r;
  }
  async join(code, name, role) {
    const r = await this.call('join', { code, name, role });
    this.keep(r);
    return r;
  }
  async rejoin(c = this.cred) {
    const r = await this.call('join', { ...c, snap: c.snap || db.get('room')?.snap });
    this.keep(r);
    return r;
  }
  async lobby(op, data = {}) {
    try {
      await this.call('lobby', { op, ...data });
      return true;
    } catch (e) {
      toast(e.message, true);
      return false;
    }
  }
  async send(a) {
    const act = { ...a, aid: Math.random().toString(36).slice(2) + Date.now().toString(36) };
    if (this.view?.cur && a.type !== 'undo') act.n = this.view.cur.n;
    // إعادة المحاولة بنفس المعرّف: الخادم يتجاهل المكرر فلا تنحسب النقاط مرتين
    for (let i = 0; i < 3; i++)
      try {
        await this.call('act', act);
        return true;
      } catch (e) {
        if (!/انقطع/.test(e.message)) {
          toast(e.message, true);
          return false;
        }
      }
    toast('الاتصال ضعيف، ما وصل اختياركم', true);
    return false;
  }
  canUndo() {
    return this.role === 'host';
  }
  leave(silent) {
    try {
      if (!silent) this.sock.emit('leave');
      this.sock.disconnect();
    } catch {}
    db.del('room');
    update({ match: null, room: null });
  }
}
