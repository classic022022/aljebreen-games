// الغرف: الخادم وحده يملك حالة المباراة ويتحقق من كل إجراء قبل بثّه
import crypto from 'node:crypto';
import { createMatch, apply, viewFor, deadline, summarize, GameError } from '../public/shared/engine.js';
import { cleanRules, SEGMENTS, APP } from '../public/shared/config.js';
const MAX = { rooms: 400, players: 40, others: 20 },
  IDLE = 12 * 3600e3,
  sha = s => crypto.createHash('sha256').update(s).digest('hex'),
  str = (v, n) =>
    String(v ?? '')
      .replace(/[\u0000-\u001f<>]/g, '')
      .trim()
      .slice(0, n);
const rand = () => crypto.randomInt(2 ** 40) / 2 ** 40;
export class Rooms {
  constructor(io, content, store, { secret, onEnd, log }) {
    Object.assign(this, { io, content, store, onEnd, log });
    this.key = crypto
      .createHash('sha256')
      .update('snap' + secret)
      .digest();
    this.rooms = new Map();
    this.hits = new Map();
    for (const r of store.all('rooms'))
      if (Date.now() - r.updated_at < IDLE) this.adopt(r.data);
      else store.del('rooms', r.id);
    io.on('connection', s => this.connect(s));
    this.sweep = setInterval(() => this.clean(), 60e3);
    this.sweep.unref();
  }
  adopt(d) {
    const r = { ...d, socks: new Map(), hist: [] };
    for (const m of r.members) m.on = false;
    this.rooms.set(r.code, r);
    this.arm(r);
    return r;
  }
  data(r) {
    const { socks, hist, timer, ...d } = r;
    return d;
  }
  seal(r) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv('aes-256-gcm', this.key, iv),
      b = Buffer.concat([c.update(JSON.stringify(this.data(r))), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64');
  }
  open(t) {
    try {
      const b = Buffer.from(t, 'base64'),
        d = crypto.createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString());
    } catch {
      return null;
    }
  }
  limit(k, n, ms) {
    const now = Date.now(),
      h = this.hits.get(k) || { t: now, n: 0 };
    if (now - h.t > ms) {
      h.t = now;
      h.n = 0;
    }
    h.n++;
    this.hits.set(k, h);
    return h.n > n;
  }
  clean() {
    const now = Date.now();
    for (const [k, h] of this.hits) if (now - h.t > 6e5) this.hits.delete(k);
    for (const r of this.rooms.values())
      if (now - r.active > (r.phase === 'lobby' ? 2 * 3600e3 : IDLE) || (r.match?.phase === 'over' && now - r.active > 2 * 3600e3))
        this.close(r, 'انتهت مدة الغرفة');
  }
  close(r, msg) {
    clearTimeout(r.timer);
    for (const s of r.socks.values()) {
      s.emit('closed', msg);
      s.data.room = null;
    }
    this.rooms.delete(r.code);
    this.store.del('rooms', r.code);
  }
  connect(s) {
    s.data.ip = String(s.handshake.headers['x-forwarded-for'] || s.handshake.address)
      .split(',')[0]
      .trim();
    const on = (ev, f) =>
      s.on(ev, async (d, ack) => {
        if (typeof d === 'function') {
          ack = d;
          d = {};
        }
        const reply = typeof ack === 'function' ? ack : () => {};
        if (this.limit('s' + s.id, 120, 10e3)) return reply({ error: 'طلبات كثيرة، انتظر ثواني' });
        try {
          reply({ ok: true, ...(await f(d && typeof d === 'object' ? d : {})) });
        } catch (e) {
          if (!(e instanceof GameError || e.soft)) {
            this.log(e);
            reply({ error: 'حصل خطأ في الخادم' });
          } else reply({ error: e.message });
        }
      });
    on('create', d => this.create(s, d));
    on('join', d => this.join(s, d));
    on('lobby', d => this.lobby(s, d));
    on('act', d => this.act(s, d));
    on('leave', () => this.drop(s));
    s.on('disconnect', () => this.drop(s));
  }
  soft(m) {
    return Object.assign(new Error(m), { soft: true });
  }
  create(s, { setup = {}, name }) {
    if (this.limit('c' + s.data.ip, 15, 6e5)) throw this.soft('أنشأت غرف كثيرة، انتظر دقائق');
    if (this.rooms.size >= MAX.rooms) throw this.soft('الخادم ممتلئ الآن، جرّب بعد شوي');
    if (s.data.room) this.drop(s);
    let code;
    do code = String(crypto.randomInt(100000, 1e6));
    while (this.rooms.has(code));
    const mode = ['classic', 'party', 'quick'].includes(setup.mode) ? setup.mode : 'classic',
      teams = (Array.isArray(setup.teams) ? setup.teams : [])
        .slice(0, mode === 'classic' ? 4 : 8)
        .map((t, i) => ({
          id: 't' + (i + 1),
          name: str(t?.name, 24) || `الفريق ${i + 1}`,
          color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#1F62E0',
        }));
    if (teams.length < 2) throw this.soft('تحتاج المباراة فريقين على الأقل');
    const auto = setup.playAs === 'player',
      st = {
        mode,
        hostMode: auto ? 'auto' : 'presenter',
        cats: (setup.cats || []).map(String).slice(0, 30),
        difficulty: setup.difficulty,
        kids: !!setup.kids,
        noSound: !!setup.noSound,
        noMime: !!setup.noMime,
        segments: (setup.segments || []).filter(k => SEGMENTS[k]),
        rules: cleanRules(setup.rules),
        simul: mode === 'quick',
        title: str(setup.title, 60),
        seen: (Array.isArray(setup.seen) ? setup.seen : []).map(String).slice(-2000),
      };
    const r = {
      code,
      phase: 'lobby',
      assign: setup.assign === 'random' ? 'random' : 'choose',
      setup: st,
      teams,
      members: [],
      match: null,
      active: Date.now(),
      n: 0,
      socks: new Map(),
      hist: [],
    };
    this.rooms.set(code, r);
    const c = this.add(r, s, { name: str(name, 20) || 'المقدم', role: 'host', team: auto && r.assign === 'choose' ? 't1' : null });
    this.push(r);
    return c;
  }
  add(r, s, { name, role, team = null }) {
    const key = crypto.randomBytes(18).toString('base64url'),
      m = { pid: 'p' + ++r.n, key: sha(key), name, role, team, on: true, left: null };
    r.members.push(m);
    this.attach(r, s, m);
    return { code: r.code, pid: m.pid, key };
  }
  attach(r, s, m) {
    const old = r.socks.get(m.pid);
    if (old && old !== s) {
      old.data.room = null;
      old.emit('closed', 'فتحت الغرفة من جهاز أو صفحة ثانية');
    }
    m.on = true;
    m.left = null;
    s.data.room = r.code;
    s.data.pid = m.pid;
    r.socks.set(m.pid, s);
    r.active = Date.now();
  }
  join(s, { code, name, role, pid, key, snap }) {
    if (this.limit('j' + s.data.ip, 40, 6e5)) throw this.soft('محاولات كثيرة، انتظر عشر دقائق');
    code = String(code || '');
    let r = this.rooms.get(code);
    if (!r && snap) {
      const d = this.open(String(snap).slice(0, 3e6));
      if (d?.code === code && Date.now() - d.active < IDLE) r = this.adopt(d);
    } // الخادم أُعيد تشغيله: نستعيد من نسخة المنشئ المشفرة
    if (!r) throw this.soft('ما لقينا غرفة بهذا الرمز');
    if (pid) {
      const m = r.members.find(m => m.pid === pid);
      if (!m || m.key !== sha(String(key))) throw this.soft('انتهت مشاركتك في هذه الغرفة، ادخل برمز جديد');
      if (s.data.room && s.data.room !== code) this.drop(s);
      this.attach(r, s, m);
      this.push(r);
      return { code, pid, key };
    }
    role = ['player', 'screen', 'viewer'].includes(role) ? role : 'player';
    const n = r.members.filter(m => (m.role === 'player') === (role === 'player')).length;
    if (n >= (role === 'player' ? MAX.players : MAX.others)) throw this.soft('الغرفة ممتلئة');
    let nm = str(name, 20);
    if (role === 'player' && !nm) throw this.soft('اكتب اسمك');
    if (r.members.some(m => m.name === nm && m.role === 'player')) {
      if (role === 'player') {
        let i = 2;
        while (r.members.some(m => m.name === `${nm} ${i}`)) i++;
        nm = `${nm} ${i}`;
      }
    }
    if (s.data.room) this.drop(s);
    const c = this.add(r, s, { name: nm || 'شاشة', role });
    const m = r.members.at(-1);
    if (role === 'player' && r.match && r.match.phase !== 'over') {
      m.team = this.small(r);
      this.sync(r);
    }
    this.push(r);
    return c;
  }
  small(r) {
    return r.teams.map(t => [r.members.filter(m => m.team === t.id).length, t.id]).sort((a, b) => a[0] - b[0])[0][1];
  }
  sync(r) {
    if (r.match) for (const t of r.match.teams) t.players = r.members.filter(m => m.team === t.id).map(m => ({ id: m.pid, name: m.name }));
  }
  me(s) {
    const r = this.rooms.get(s.data.room),
      m = r?.members.find(m => m.pid === s.data.pid);
    if (!m) throw this.soft('لست في غرفة');
    return { r, m };
  }
  drop(s) {
    const r = this.rooms.get(s.data.room);
    if (!r) return;
    const m = r.members.find(m => m.pid === s.data.pid);
    if (m && r.socks.get(m.pid) === s) {
      r.socks.delete(m.pid);
      m.on = false;
      m.left = Date.now();
      if (r.phase === 'lobby' && m.role !== 'host' && m.role !== 'player') r.members = r.members.filter(x => x !== m);
    }
    s.data.room = null;
    this.push(r);
    if (m?.role === 'host') setTimeout(() => this.rooms.get(r.code) === r && this.push(r), 61e3).unref();
  }
  hostGone(r) {
    const h = r.members.find(m => m.role === 'host');
    return !h || (!h.on && Date.now() - (h.left || 0) > 60e3);
  }
  lobby(s, d) {
    const { r, m } = this.me(s),
      host = m.role === 'host',
      need = () => {
        if (!host) throw this.soft('هذا الخيار لمنشئ الغرفة');
      },
      tm = id =>
        r.teams.find(t => t.id === id) ||
        (() => {
          throw this.soft('الفريق غير موجود');
        })();
    switch (d.op) {
      case 'team':
        if (m.role !== 'player' && !(host && r.setup.hostMode === 'auto')) throw this.soft('الدور ما يسمح بالانضمام لفريق');
        if (r.phase !== 'lobby') throw this.soft('المباراة بدأت');
        if (r.assign === 'random') throw this.soft('التوزيع عشوائي');
        m.team = tm(d.team).id;
        break;
      case 'move': {
        need();
        const x = r.members.find(x => x.pid === d.pid && x.role !== 'screen' && x.role !== 'viewer');
        if (!x) throw this.soft('اللاعب غير موجود');
        x.team = tm(d.team).id;
        this.sync(r);
        break;
      }
      case 'shuffle':
        need();
        if (r.phase !== 'lobby') throw this.soft('المباراة بدأت');
        this.shuffle(r);
        break;
      case 'kick': {
        need();
        const x = r.members.find(x => x.pid === d.pid && x !== m);
        if (!x) throw this.soft('اللاعب غير موجود');
        const so = r.socks.get(x.pid);
        r.members = r.members.filter(y => y !== x);
        r.socks.delete(x.pid);
        if (so) {
          so.data.room = null;
          so.emit('closed', 'أخرجك منشئ الغرفة');
        }
        this.sync(r);
        break;
      }
      case 'claim': {
        if (!this.hostGone(r)) throw this.soft('منشئ الغرفة موجود');
        if (m.role !== 'player') throw this.soft('للاعبين فقط');
        for (const h of r.members)
          if (h.role === 'host') {
            h.role = 'player';
            h.team ||= this.small(r);
          }
        m.role = 'host';
        if (r.setup.hostMode === 'presenter') m.team = null;
        this.sync(r);
        break;
      }
      case 'start':
      case 'again': {
        need();
        if (d.op === 'again' ? r.match?.phase !== 'over' : r.phase !== 'lobby') throw this.soft('المباراة شغّالة');
        const auto = r.setup.hostMode === 'auto';
        if (r.assign === 'random' && d.op === 'start' && r.members.some(x => (x.role === 'player' || (auto && x.role === 'host')) && !x.team))
          this.shuffle(r);
        for (const x of r.members) if (!x.team && (x.role === 'player' || (auto && x.role === 'host'))) x.team = this.small(r);
        const empty = r.teams.filter(t => !r.members.some(x => x.team === t.id));
        if (empty.length)
          throw this.soft(`«${empty[0].name}» ما فيه لاعبين. ${auto ? 'كل فريق يحتاج لاعب على الأقل' : 'أضيفوا لاعب أو العبوا على جهاز واحد'}`);
        if (r.match) r.setup.seen = [...r.setup.seen, ...r.match.used].slice(-2500);
        const ctx = this.ctx(null);
        r.match = createMatch(
          {
            ...r.setup,
            id: 'o' + crypto.randomBytes(6).toString('hex'),
            teams: r.teams.map(t => ({ ...t, players: r.members.filter(x => x.team === t.id).map(x => ({ id: x.pid, name: x.name })) })),
          },
          ctx,
        );
        if (r.match.phase === 'next') r.match = apply(r.match, { type: 'begin' }, ctx);
        r.phase = 'play';
        r.hist = [];
        r.saved = false;
        this.arm(r);
        break;
      }
      default:
        throw this.soft('إجراء غير معروف');
    }
    r.active = Date.now();
    this.push(r);
  }
  shuffle(r) {
    const auto = r.setup.hostMode === 'auto',
      L = r.members.filter(x => x.role === 'player' || (auto && x.role === 'host'));
    for (let i = L.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [L[i], L[j]] = [L[j], L[i]];
    }
    L.forEach((x, i) => (x.team = r.teams[i % r.teams.length].id));
  }
  ctx(who) {
    const l = this.content.live();
    return { now: Date.now(), rand, bank: l.map, cats: l.cats, who };
  }
  act(s, a) {
    const { r, m } = this.me(s);
    if (!r.match) throw this.soft('المباراة ما بدأت');
    const who = { role: m.role, team: m.team, pid: m.pid };
    if (['tick', 'begin'].includes(a.type)) throw this.soft('إجراء غير معروف');
    if (a.type === 'undo') {
      if (m.role !== 'host') throw this.soft('هذا الخيار لمنشئ الغرفة');
      if (a.aid && r.match.done.includes(a.aid)) return;
      const p = r.hist.pop();
      if (!p) throw this.soft('ما فيه شي نرجع له');
      const done = r.match.done;
      r.match = p;
      r.match.done = [...done, a.aid].slice(-300);
      r.saved = false;
      const c = p.cur;
      if (c && p.phase === 'question' && c.stage === 'ask' && c.left == null) {
        c.timeUp = false;
        c.endsAt = Date.now() + 15e3;
      }
      this.sync(r);
    } else {
      const nx = apply(r.match, a, this.ctx(who));
      if (nx === r.match) return;
      r.hist.push(r.match);
      if (r.hist.length > 15) r.hist.shift();
      r.match = nx;
    }
    r.active = Date.now();
    this.arm(r);
    this.push(r);
  }
  arm(r) {
    clearTimeout(r.timer);
    const d = r.match && deadline(r.match);
    if (d) {
      r.timer = setTimeout(
        () => {
          try {
            r.match = apply(r.match, { type: 'tick' }, this.ctx(null));
          } catch (e) {
            this.log(e);
          }
          this.arm(r);
          this.push(r);
        },
        Math.max(15, d - Date.now() + 10),
      );
      r.timer.unref();
    }
  }
  push(r) {
    const over = r.match?.phase === 'over',
      members = r.members.map(({ pid, name, role, team, on }) => ({ pid, name, role, team, on })),
      gone = this.hostGone(r);
    if (over && !r.saved) {
      r.saved = true;
      try {
        this.onEnd(summarize(r.match), r.match.log);
      } catch (e) {
        this.log(e);
      }
    }
    for (const m of r.members) {
      const s = r.socks.get(m.pid);
      if (!s) continue;
      s.emit('room', {
        code: r.code,
        phase: r.phase,
        assign: r.assign,
        hostMode: r.setup.hostMode,
        mode: r.setup.mode,
        teams: r.teams,
        members,
        canClaim: gone && m.role === 'player',
        me: { pid: m.pid, role: m.role, team: m.team },
      });
      if (r.match) {
        const v = viewFor(r.match, { role: m.role, team: m.team, pid: m.pid });
        if (over) v.sum = summarize(r.match);
        s.emit('view', { view: v, now: Date.now() });
      }
    }
    const h = r.members.find(m => m.role === 'host'),
      hs = h && r.socks.get(h.pid),
      k = r.phase + (r.match?.phase || '') + (r.match?.qn || 0) + r.members.length + (r.match?.cur?.lines?.length || 0) + (r.match?.cur?.team || '');
    if (k !== r.last || !r.sent) {
      r.last = k;
      r.sent = true;
      hs?.emit('snap', this.seal(r));
      this.store.put('rooms', { id: r.code, data: this.data(r), updated_at: Date.now() });
    } else if (hs && !hs.data.snapped) hs.emit('snap', this.seal(r));
    if (hs) hs.data.snapped = true;
  }
  stats() {
    const socks = [...this.io.sockets.sockets.values()];
    return {
      live: socks.filter(s => s.conn.transport.name === 'websocket').length,
      rooms: this.rooms.size,
      playing: [...this.rooms.values()].filter(r => r.phase === 'play' && r.match?.phase !== 'over').length,
      online: [...this.rooms.values()].reduce((n, r) => n + r.socks.size, 0),
    };
  }
  list() {
    return [...this.rooms.values()].map(r => ({
      code: r.code,
      phase: r.phase,
      mode: r.setup.mode,
      members: r.members.length,
      online: r.socks.size,
      active: r.active,
    }));
  }
}
