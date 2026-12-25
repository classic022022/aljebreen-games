// الغرف: الخادم وحده يملك حالة المباراة ويتحقق من كل إجراء قبل بثّه
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createMatch, apply, viewFor, deadline, summarize, GameError } from '../public/shared/engine.js';
import { cleanRules, SEGMENTS } from '../public/shared/config.js';
import { clientIp, Limiter } from './net.js';
const MIN = 60e3, IDLE = 12 * 60 * MIN, HOST_GRACE = MIN; // prettier-ignore
const MAX = { rooms: 400, players: 40, others: 20, hist: 15 };
const FIELDS = ['type', 'aid', 'n', 'q', 'for', 'cat', 'i', 'value', 'team', 'line', 'x', 'y', 'ok', 'd', 'ratio'];
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, n); // prettier-ignore
const rand = () => crypto.randomInt(2 ** 40) / 2 ** 40;

export class Rooms {
  constructor(io, content, store, { secret, onEnd, log, limiter = new Limiter(), absentMs = 20e3 }) {
    Object.assign(this, { io, content, store, onEnd, log, limiter, absentMs });
    this.key = crypto.createHash('sha256').update('snap' + secret).digest(); // prettier-ignore
    this.rooms = new Map();
    this.load();
    io.on('connection', s => this.connect(s));
    this.sweep = setInterval(() => this.clean(), MIN);
    this.sweep.unref();
  }

  /* ── الحفظ والاستعادة ── */
  load() {
    for (const x of this.store.all('rooms')) {
      if (this.rooms.has(x.id)) continue;
      if (Date.now() - x.updated_at < IDLE && x.data?.code === x.id) this.adopt(x.data);
      else this.store.del('rooms', x.id);
    }
  }
  adopt(d) {
    const r = { ...d, socks: new Map(), hist: [], restored: true };
    for (const m of r.members) Object.assign(m, { on: false, left: Date.now() });
    this.rooms.set(r.code, r);
    this.arm(r);
    return r;
  }
  data(r) {
    const { socks, hist, timer, absent, saveT, restored, bad, ...d } = r;
    return d;
  }
  /** نسخة الغرفة مضغوطة ومشفرة. تُحفظ على أجهزة اللاعبين احتياطًا لو ضاعت من الخادم، ولا يستطيعون قراءتها أو تعديلها */
  seal(r) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv); // prettier-ignore
    const b = Buffer.concat([c.update(zlib.deflateRawSync(JSON.stringify(this.data(r)))), c.final()]);
    return 'z' + Buffer.concat([iv, c.getAuthTag(), b]).toString('base64');
  }
  open(t) {
    try {
      const z = t[0] === 'z', b = Buffer.from(z ? t.slice(1) : t, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)); // prettier-ignore
      d.setAuthTag(b.subarray(12, 28));
      const x = Buffer.concat([d.update(b.subarray(28)), d.final()]);
      return JSON.parse((z ? zlib.inflateRawSync(x, { maxOutputLength: 5e6 }) : x).toString());
    } catch {
      return null;
    }
  }
  recover(code, snap) {
    const r = this.rooms.get(code);
    if (!snap || (r && !r.restored)) return r;
    const d = this.open(String(snap).slice(0, 9e5));
    if (d?.code !== code || Date.now() - d.active > IDLE) return r;
    if (!r) return this.rooms.size < MAX.rooms ? this.adopt(d) : r;
    if ((d.rev || 0) > (r.rev || 0)) {
      // رجع لاعب بنسخة أحدث قبل أن يكمل أحد اللعب
      for (const m of d.members) Object.assign(m, r.socks.has(m.pid) ? { on: true, left: null } : { on: false, left: Date.now() });
      const extra = r.members.filter(m => !d.members.some(x => x.pid === m.pid));
      Object.assign(r, d, { members: [...d.members, ...extra], n: Math.max(d.n, r.n) });
      this.arm(r);
    }
    return r;
  }
  persist(r) {
    if (r.saveT || !this.rooms.has(r.code)) return;
    r.saveT = setTimeout(() => {
      r.saveT = null;
      if (this.rooms.get(r.code) === r) this.store.put('rooms', { id: r.code, data: this.data(r), updated_at: Date.now() });
    }, 250);
    r.saveT.unref();
  }
  stop() {
    clearInterval(this.sweep);
    for (const r of this.rooms.values()) {
      for (const t of [r.timer, r.absent, r.saveT]) clearTimeout(t);
      this.store.put('rooms', { id: r.code, data: this.data(r), updated_at: Date.now() });
    }
  }
  clean() {
    const now = Date.now();
    for (const r of this.rooms.values()) {
      const limit = r.phase === 'lobby' || r.match?.phase === 'over' ? 120 * MIN : IDLE;
      if (now - r.active > limit) { this.close(r, 'انتهت مدة الغرفة'); continue; } // prettier-ignore
      const keep = r.members.filter(
        m => m.on || m.role === 'host' || (m.role === 'player' && r.phase !== 'lobby') || now - (m.left || now) < 10 * MIN,
      );
      if (keep.length !== r.members.length) { r.members = keep; this.push(r); } // prettier-ignore
    }
  }
  close(r, msg) {
    for (const t of [r.timer, r.absent, r.saveT]) clearTimeout(t);
    for (const s of r.socks.values()) { s.data.room = null; s.emit('closed', msg); } // prettier-ignore
    this.rooms.delete(r.code);
    this.store.del('rooms', r.code);
  }
  closeCode(code) {
    const r = this.rooms.get(code);
    if (r) this.close(r, 'أُغلقت الغرفة من الإدارة');
    return !!r;
  }

  /* ── الاتصال ── */
  soft(m) {
    return Object.assign(new Error(m), { soft: true });
  }
  connect(s) {
    s.data.ip = clientIp(s.handshake.headers, s.handshake.address);
    const on = (ev, f) => s.on(ev, async (d, ack) => {
      if (typeof d === 'function') [d, ack] = [{}, d];
      const reply = typeof ack === 'function' ? ack : () => {};
      if (this.limiter.hit('sock|' + s.id, 120, 10e3)) return reply({ error: 'طلبات كثيرة، انتظر ثواني' });
      try {
        reply({ ok: true, ...(await f(d && typeof d === 'object' ? d : {})) });
      } catch (e) {
        if (e instanceof GameError || e.soft) return reply({ error: e.message, ...(e.gone ? { gone: true } : {}) });
        this.log(e);
        reply({ error: 'حصل خطأ في الخادم' });
      }
    }); // prettier-ignore
    on('create', d => this.create(s, d));
    on('join', d => this.join(s, d));
    on('lobby', d => this.lobby(s, d));
    on('act', d => this.act(s, d));
    on('clock', () => ({ now: Date.now() }));
    on('leave', () => this.drop(s, true));
    s.on('disconnect', () => this.drop(s));
  }
  create(s, { setup, name, dev }) {
    setup = setup && typeof setup === 'object' ? setup : {};
    if (this.limiter.hit('create|' + s.data.ip, 30, 10 * MIN)) throw this.soft('أنشأت غرف كثيرة، انتظر دقائق');
    if (this.rooms.size >= MAX.rooms) throw this.soft('الخادم ممتلئ الآن، جرّب بعد شوي');
    const list = v => (Array.isArray(v) ? v : []);
    const mode = ['classic', 'party', 'quick'].includes(setup.mode) ? setup.mode : 'classic';
    const teams = list(setup.teams).slice(0, mode === 'classic' ? 4 : 8).map((t, i) => ({ id: 't' + (i + 1), name: str(t?.name, 24) || `الفريق ${i + 1}`, color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#1F62E0' })); // prettier-ignore
    if (teams.length < 2) throw this.soft('تحتاج المباراة فريقين على الأقل');
    if (s.data.room) this.drop(s);
    let code;
    do code = String(crypto.randomInt(100000, 1e6)); while (this.rooms.has(code)); // prettier-ignore
    const auto = setup.playAs === 'player';
    const st = {
      mode, hostMode: auto ? 'auto' : 'presenter', simul: mode === 'quick', title: str(setup.title, 60), difficulty: String(setup.difficulty || ''),
      cats: list(setup.cats).map(x => str(x, 40)).slice(0, 30), segments: list(setup.segments).filter(k => Object.hasOwn(SEGMENTS, k)),
      kids: !!setup.kids, noSound: !!setup.noSound, noMime: !!setup.noMime, rules: cleanRules(setup.rules), seen: list(setup.seen).map(x => str(x, 40)).slice(-2000),
    }; // prettier-ignore
    const r = {
      code,
      phase: 'lobby',
      assign: setup.assign === 'random' ? 'random' : 'choose',
      locked: false,
      banned: [],
      setup: st,
      teams,
      members: [],
      match: null,
      active: Date.now(),
      n: 0,
      rev: 0,
      socks: new Map(),
      hist: [],
    };
    this.rooms.set(code, r);
    const c = this.add(r, s, { name: str(name, 20) || 'المقدم', role: 'host', dev, team: auto && r.assign === 'choose' ? 't1' : null });
    this.push(r);
    return c;
  }
  add(r, s, { name, role, team = null, dev }) {
    const key = crypto.randomBytes(18).toString('base64url');
    const m = { pid: 'p' + ++r.n, key: sha(key), dev: dev ? sha(str(dev, 60)).slice(0, 16) : null, name, role, team, on: true, left: null };
    r.members.push(m);
    this.attach(r, s, m);
    return { code: r.code, pid: m.pid, key };
  }
  attach(r, s, m) {
    const old = r.socks.get(m.pid);
    if (old && old !== s) { old.data.room = null; old.emit('closed', 'فتحت الغرفة من صفحة أو جهاز ثاني', 'moved'); } // prettier-ignore
    Object.assign(m, { on: true, left: null, gone: false });
    Object.assign(s.data, { room: r.code, pid: m.pid, snapped: false });
    r.socks.set(m.pid, s);
    r.active = Date.now();
  }
  join(s, { code, name, role, pid, key, snap, dev }) {
    const guess = 'code|' + s.data.ip, miss = m => { this.limiter.hit(guess, 20, 10 * MIN); return Object.assign(this.soft(m), { gone: true }); }; // prettier-ignore
    // نعدّ المحاولات الفاشلة فقط، فبيت كامل على شبكة واحدة يدخل ويرجع بلا حظر
    if (this.limiter.over(guess, 20)) throw this.soft('محاولات كثيرة، انتظر عشر دقائق');
    code = String(code || '').slice(0, 6);
    const r = this.recover(code, pid && snap);
    if (!r) throw miss('ما لقينا غرفة بهذا الرمز');
    if (pid) {
      const m = r.members.find(m => m.pid === pid);
      if (!m || m.key !== sha(key)) throw miss('انتهت مشاركتك في هذه الغرفة، ادخل بالرمز من جديد');
      if (s.data.room && s.data.room !== code) this.drop(s);
      this.attach(r, s, m);
      this.arm(r);
      this.push(r);
      return { code, pid, key };
    }
    const d = dev ? sha(str(dev, 60)).slice(0, 16) : null;
    if (d && r.banned?.includes(d)) throw this.soft('أخرجك منشئ الغرفة، اطلب منه يسمح لك');
    if (r.locked) throw this.soft('الغرفة مقفلة. اطلب من المنشئ يفتحها');
    role = ['player', 'screen', 'viewer'].includes(role) ? role : 'player';
    const player = role === 'player', n = r.members.filter(m => (m.role === 'player') === player && (player || m.on)).length; // prettier-ignore
    if (n >= (player ? MAX.players : MAX.others)) throw this.soft('الغرفة ممتلئة');
    let nm = str(name, 20);
    if (player && !nm) throw this.soft('اكتب اسمك');
    if (player) for (let i = 2, base = nm.slice(0, 17); r.members.some(m => m.role !== 'screen' && m.name === nm); i++) nm = `${base} ${i}`;
    if (s.data.room) this.drop(s);
    const c = this.add(r, s, { name: nm || (role === 'screen' ? 'شاشة العرض' : 'مشاهد'), role, dev }), m = r.members.at(-1); // prettier-ignore
    if (player && r.match && r.match.phase !== 'over') { m.team = this.small(r); this.sync(r); } // prettier-ignore
    this.arm(r);
    this.push(r);
    return c;
  }
  /** انقطاع مؤقت (يبقى مكانه)، أو خروج بإرادته (left) */
  drop(s, left = false) {
    const r = this.rooms.get(s.data.room), m = r?.members.find(m => m.pid === s.data.pid); // prettier-ignore
    s.data.room = null;
    if (!m || r.socks.get(m.pid) !== s) return;
    r.socks.delete(m.pid);
    Object.assign(m, { on: false, left: Date.now(), gone: left });
    if (left && m.role !== 'host' && (m.role !== 'player' || r.phase === 'lobby')) r.members = r.members.filter(x => x !== m);
    this.arm(r);
    this.push(r);
    if (m.role === 'host' && !left) setTimeout(() => this.rooms.get(r.code) === r && this.push(r), HOST_GRACE + 1000).unref();
  }
  hostGone(r) {
    const h = r.members.find(m => m.role === 'host');
    return !h || (!h.on && (h.gone || Date.now() - (h.left || 0) > HOST_GRACE));
  }
  me(s) {
    const r = this.rooms.get(s.data.room), m = r?.members.find(m => m.pid === s.data.pid); // prettier-ignore
    if (!m) throw Object.assign(this.soft('لست في غرفة'), { gone: true });
    return { r, m };
  }

  /* ── الفرق وغرفة الانتظار ── */
  plays(r, x) {
    return x.role === 'player' || (x.role === 'host' && r.setup.hostMode === 'auto');
  }
  small(r) {
    const n = id => r.members.filter(m => m.team === id && m.on).length;
    return r.teams.map(t => [n(t.id), t.id]).sort((a, b) => a[0] - b[0])[0][1]; // prettier-ignore
  }
  /** كابتن كل فريق: من اختير أو أول من دخل. لو انقطع ينوب عنه زميل متصل، ويرجع له دوره إذا رجع */
  caps(r) {
    r.caps ||= {};
    const out = {};
    for (const { id } of r.teams) {
      const L = r.members.filter(m => m.team === id && this.plays(r, m));
      let c = L.find(m => m.pid === r.caps[id]);
      if (!c && (c = L.find(m => m.on) || L[0])) r.caps[id] = c.pid;
      if (!c) delete r.caps[id];
      else out[id] = (c.on ? c : L.find(m => m.on) || c).pid;
    }
    return out;
  }
  sync(r) {
    if (r.match) for (const t of r.match.teams) t.players = r.members.filter(m => m.team === t.id).map(m => ({ id: m.pid, name: m.name }));
  }
  shuffle(r) {
    const L = r.members.filter(x => this.plays(r, x));
    for (let i = L.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [L[i], L[j]] = [L[j], L[i]]; } // prettier-ignore
    L.forEach((x, i) => (x.team = r.teams[i % r.teams.length].id));
  }
  lobby(s, d) {
    const { r, m } = this.me(s), host = m.role === 'host'; // prettier-ignore
    const need = () => { if (!host) throw this.soft('هذا الخيار لمنشئ الغرفة'); }; // prettier-ignore
    const waiting = () => { if (r.phase !== 'lobby') throw this.soft('المباراة بدأت'); }; // prettier-ignore
    const tm = id => r.teams.find(t => t.id === id) || (() => { throw this.soft('الفريق غير موجود'); })(); // prettier-ignore
    const who = f => r.members.find(x => x.pid === d.pid && f(x)) || (() => { throw this.soft('اللاعب غير موجود'); })(); // prettier-ignore
    switch (d.op) {
      case 'team':
        if (!this.plays(r, m)) throw this.soft('الدور ما يسمح بالانضمام لفريق');
        waiting();
        if (r.assign === 'random') throw this.soft('التوزيع عشوائي');
        m.team = tm(d.team).id;
        break;
      case 'move':
        need();
        who(x => this.plays(r, x)).team = tm(d.team).id;
        this.sync(r);
        break;
      case 'captain': {
        const x = who(x => x.team && this.plays(r, x));
        if (!host && !(m.team === x.team && this.caps(r)[m.team] === m.pid)) throw this.soft('يغيّره الكابتن أو منشئ الغرفة');
        this.caps(r);
        r.caps[x.team] = x.pid;
        break;
      }
      case 'shuffle':
        need();
        waiting();
        this.shuffle(r);
        break;
      case 'lock':
        need();
        r.locked = !!d.on;
        if (!r.locked) r.banned = [];
        break;
      case 'kick': {
        need();
        const x = who(x => x !== m), so = r.socks.get(x.pid); // prettier-ignore
        r.members = r.members.filter(y => y !== x);
        r.socks.delete(x.pid);
        if (x.dev && x.dev !== m.dev) r.banned = [...(r.banned || []), x.dev].slice(-40);
        if (so) { so.data.room = null; so.emit('closed', 'أخرجك منشئ الغرفة'); } // prettier-ignore
        this.sync(r);
        break;
      }
      case 'claim':
        if (!this.hostGone(r)) throw this.soft('منشئ الغرفة موجود');
        if (m.role !== 'player') throw this.soft('للاعبين فقط');
        for (const h of r.members) if (h.role === 'host') { h.role = 'player'; h.team ||= this.small(r); } // prettier-ignore
        m.role = 'host';
        if (r.setup.hostMode === 'presenter') m.team = null;
        this.sync(r);
        break;
      case 'start':
      case 'again':
        need();
        this.begin(r, d.op === 'again');
        break;
      default:
        throw this.soft('إجراء غير معروف');
    }
    this.touch(r);
  }
  begin(r, again) {
    if (again ? r.match?.phase !== 'over' : r.phase !== 'lobby') throw this.soft('المباراة شغّالة');
    // من انقطع قبل البداية لا نحسبه ضمن الفرق، حتى لا يبدأ فريق بلا أحد
    const here = r.members.filter(x => this.plays(r, x) && x.on);
    if (r.assign === 'random' && !again && here.some(x => !x.team)) this.shuffle(r);
    for (const x of here) x.team ||= this.small(r);
    const empty = r.teams.find(t => !here.some(x => x.team === t.id));
    if (empty)
      throw this.soft(
        `«${empty.name}» ما فيه لاعبين متصلين. ${r.setup.hostMode === 'auto' ? 'كل فريق يحتاج لاعب على الأقل' : 'أضيفوا لاعب أو العبوا على جهاز واحد'}`,
      );
    if (r.match) r.setup.seen = [...r.setup.seen, ...r.match.used].slice(-2500);
    const ctx = this.ctx(null), teams = r.teams.map(t => ({ ...t, players: r.members.filter(x => x.team === t.id).map(x => ({ id: x.pid, name: x.name })) })); // prettier-ignore
    r.match = createMatch({ ...r.setup, id: 'o' + crypto.randomBytes(6).toString('hex'), teams }, ctx);
    if (r.match.phase === 'next') r.match = apply(r.match, { type: 'begin' }, ctx);
    Object.assign(r, { phase: 'play', hist: [], saved: false });
  }

  /* ── اللعب ── */
  ctx(who) {
    const l = this.content.live();
    return { now: Date.now(), rand, bank: l.map, cats: l.cats, who };
  }
  act(s, raw) {
    const { r, m } = this.me(s);
    if (!r.match) throw this.soft('المباراة ما بدأت');
    const a = {};
    for (const k of FIELDS) if (raw[k] !== undefined) a[k] = raw[k];
    if (a.aid !== undefined) a.aid = str(a.aid, 40);
    if (['tick', 'begin'].includes(a.type)) throw this.soft('إجراء غير معروف');
    if (a.type === 'undo') {
      if (m.role !== 'host') throw this.soft('هذا الخيار لمنشئ الغرفة');
      const done = r.match.done;
      if (a.aid && done.includes(a.aid)) return;
      const p = r.hist.pop();
      if (!p) throw this.soft('ما فيه شي نرجع له');
      r.match = { ...p, done: [...done, a.aid].slice(-300) };
      r.saved = false;
      const c = r.match.cur;
      if (c && p.phase === 'question' && c.stage === 'ask' && c.left == null) r.match.cur = { ...c, timeUp: false, endsAt: Date.now() + 15e3 };
      this.sync(r);
    } else {
      const nx = apply(r.match, a, this.ctx({ role: m.role, team: m.team, pid: m.pid, cap: !m.team || this.caps(r)[m.team] === m.pid }));
      if (nx === r.match) return;
      r.hist.push(r.match);
      if (r.hist.length > MAX.hist) r.hist.shift();
      r.match = nx;
    }
    r.restored = false;
    this.touch(r);
  }
  touch(r) {
    r.active = Date.now();
    r.rev = (r.rev || 0) + 1;
    this.arm(r);
    this.push(r);
  }
  /** المؤقتات: نهاية وقت السؤال، وغياب الفريق صاحب الدور */
  arm(r) {
    clearTimeout(r.timer);
    clearTimeout(r.absent);
    r.absent = null;
    const d = r.match && deadline(r.match);
    if (d) {
      const back = r.bad ? Math.min(30e3, 1000 * 2 ** r.bad) : 0; // عطل متكرر لا يستهلك الخادم
      r.timer = setTimeout(() => this.tick(r), Math.max(15, d - Date.now() + 10, back));
      r.timer.unref();
    }
    if (this.missing(r)) {
      r.absent = setTimeout(() => {
        if (!this.missing(r)) return;
        r.match = apply(r.match, { type: 'skipTurn', to: this.nextOnline(r) }, this.ctx(null));
        this.touch(r);
      }, this.absentMs);
      r.absent.unref();
    }
  }
  tick(r) {
    try {
      r.match = apply(r.match, { type: 'tick' }, this.ctx(null));
      r.bad = 0;
    } catch (e) {
      r.bad = (r.bad || 0) + 1;
      this.log(e);
    }
    this.touch(r);
  }
  online(r, team) {
    return r.members.some(m => m.team === team && m.on);
  }
  nextOnline(r) {
    const T = r.match.teams;
    for (let i = 1; i <= T.length; i++) { const t = T[(r.match.turn + i) % T.length]; if (this.online(r, t.id)) return t.id; } // prettier-ignore
  }
  missing(r) {
    const s = r.match;
    return s?.phase === 'board' && s.hostMode === 'auto' && !this.online(r, s.teams[s.turn].id) && !!this.nextOnline(r);
  }

  /* ── البث: لكل جهاز ما يحق له رؤيته فقط ── */
  push(r) {
    const s = r.match, over = s?.phase === 'over'; // prettier-ignore
    if (over && !r.saved) {
      r.saved = true;
      try { this.onEnd(summarize(s), s.log); } catch (e) { this.log(e); } // prettier-ignore
    }
    const caps = this.caps(r);
    const members = r.members.map(({ pid, name, role, team, on }) => ({ pid, name, role, team, on }));
    const base = {
      code: r.code,
      phase: r.phase,
      assign: r.assign,
      hostMode: r.setup.hostMode,
      mode: r.setup.mode,
      teams: r.teams,
      locked: !!r.locked,
      members,
      caps,
      screen: r.members.some(m => m.role === 'screen' && m.on),
      absent: this.missing(r) ? s.teams[s.turn].id : null,
    };
    const gone = this.hostGone(r), sum = over ? summarize(s) : null, now = Date.now(); // prettier-ignore
    const k = [r.phase, s?.phase, s?.id, s?.qn, r.members.length].join(), fresh = k !== r.last; // prettier-ignore
    r.last = k;
    let blob;
    for (const m of r.members) {
      const so = r.socks.get(m.pid);
      if (!so) continue;
      so.emit('room', { ...base, canClaim: gone && m.role === 'player', hostGone: gone, me: { pid: m.pid, role: m.role, team: m.team } });
      if (s) {
        const view = viewFor(s, { role: m.role, team: m.team, pid: m.pid, cap: !m.team || caps[m.team] === m.pid });
        view.caps = caps;
        if (sum) view.sum = sum;
        so.emit('view', { view, now });
      }
      if ((m.role === 'host' || m.role === 'player') && (fresh || !so.data.snapped)) {
        so.emit('snap', (blob ||= this.seal(r)));
        so.data.snapped = true;
      }
    }
    this.persist(r);
  }
  stats() {
    const R = [...this.rooms.values()], socks = [...this.io.sockets.sockets.values()]; // prettier-ignore
    return {
      live: socks.filter(s => s.conn.transport.name === 'websocket').length,
      rooms: R.length,
      playing: R.filter(r => r.phase === 'play' && r.match?.phase !== 'over').length,
      online: R.reduce((n, r) => n + r.socks.size, 0),
    };
  }
  list() {
    return [...this.rooms.values()].map(r => ({
      code: r.code,
      phase: r.match?.phase === 'over' ? 'over' : r.phase,
      mode: r.setup.mode,
      members: r.members.length,
      online: r.socks.size,
      active: r.active,
    }));
  }
}
