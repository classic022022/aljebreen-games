// طبقة التخزين: قراءة من الذاكرة، وكتابة عبر طابور إلى PostgreSQL (DATABASE_URL) أو ملفات محلية عند غيابها.
// قاعدة الطابور: لا يخرج منه سطر إلا إذا كُتب فعلًا، أو رفضته القاعدة لعيب فيه (فيظهر في لوحة الإدارة).
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { TABLES, TYPES, migrate } from './migrations.js';
export { TABLES };
const LAZY = new Set(['match_events']); // تُقرأ عند الطلب فقط
const LIVE = new Set(['matches', 'match_events', 'tournaments', 'visits', 'audit', 'rooms']); // يُسمح بكتابتها والقاعدة متوقفة، ثم تُدمج عند رجوعها
const LIMIT = { matches: ['ended_at', 5000], audit: ['t', 1000] };
const SCHEMA = (process.env.DB_SCHEMA || 'fasfas').replace(/\W/g, '');
const BATCH = 100;
const wait = ms => new Promise(r => setTimeout(r, ms));
const badRow = e => /^2[23]/.test(e?.code || ''); // عيب في السطر نفسه (نوع أو قيد)، لا في الاتصال أو الصلاحيات
const certError = e => /CERT|SELF_SIGNED|ISSUER/.test(e?.code || '') || /certificate/i.test(e?.message || '');
const pick = (t, row) => Object.fromEntries(Object.keys(TABLES[t]).map(k => [k, row[k] ?? null]));
const json = v => JSON.stringify(v).replaceAll('\\u0000', '');

export class Store {
  constructor(dir, { url = process.env.DATABASE_URL, retryMs = 15000 } = {}) {
    Object.assign(this, {
      dir,
      url,
      retryMs,
      mode: url ? 'postgres' : 'file',
      ready: !url,
      queue: new Map(),
      failed: [],
      dirty: new Set(),
      hooks: [],
      tls: null,
      dbError: null,
    });
    this.m = Object.fromEntries(Object.keys(TABLES).map(t => [t, new Map()]));
  }
  onReady(f) {
    this.hooks.push(f);
  }
  async init() {
    if (!this.url) return this.loadFiles();
    try {
      await this.connect();
    } catch (e) {
      // القاعدة متوقفة: اللعب يستمر من البنك المرفق، ونعيد المحاولة في الخلفية
      this.dbError = e.message;
      console.error('قاعدة البيانات غير متاحة، نعمل مؤقتًا بدونها:', e.message);
      this.reconnect();
    }
    return this;
  }

  /* ── PostgreSQL ── */
  makePool(ssl) {
    const u = this.url.replace(/([?&])(sslmode|channel_binding|sslrootcert)=[^&]*/g, '$1').replace(/[?&]+$/, '');
    const pool = new pg.Pool({
      connectionString: u,
      max: 5,
      ssl,
      connectionTimeoutMillis: 10000,
      query_timeout: 30000,
      idleTimeoutMillis: 30000,
      keepAlive: true,
    });
    pool.on('error', e => (this.dbError = e.message));
    return pool;
  }
  async connect() {
    const local = /@(localhost|127\.0\.0\.1)|\/var\/run|host=\//.test(this.url), ca = process.env.DB_CA; // prettier-ignore
    let pool = this.makePool(local ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) }), c; // prettier-ignore
    this.tls = local ? 'local' : 'verified';
    try {
      c = await pool.connect();
    } catch (e) {
      await pool.end().catch(() => {});
      if (!certError(e) || process.env.DB_SSL_STRICT === '1') throw e;
      // شهادة خاصة بالمزود (مثل Supabase): الاتصال مشفر، ونوضح في الإدارة أن الشهادة لم تُتحقق. لتحقق كامل ضع شهادة المزود في DB_CA
      pool = this.makePool({ rejectUnauthorized: false });
      this.tls = 'unverified';
      try {
        c = await pool.connect();
      } catch (x) {
        await pool.end().catch(() => {});
        throw x;
      }
    }
    try {
      await migrate(c, SCHEMA);
      for (const t in TABLES) {
        if (LAZY.has(t)) continue;
        const [by, n] = LIMIT[t] || [], { rows } = await c.query(`select ${Object.keys(TABLES[t]).join(',')} from ${SCHEMA}.${t}${by ? ` order by ${by} desc limit ${n}` : ''}`); // prettier-ignore
        const mine = LIVE.has(t) ? new Map(this.m[t]) : new Map();
        this.m[t].clear();
        for (const r of rows) {
          for (const k in TABLES[t]) if (TABLES[t][k] === TYPES.B && r[k] != null) r[k] = Number(r[k]);
          this.m[t].set(r.id, r);
        }
        for (const [k, r] of mine) this.m[t].set(k, r); // ما سُجّل أثناء التوقف أحدث
      }
    } catch (e) {
      c.release(true);
      await pool.end().catch(() => {});
      throw e;
    }
    c.release();
    Object.assign(this, { pool, ready: true, dbError: null });
    for (const f of this.hooks) await f();
    this.kick();
  }
  reconnect() {
    this.rt = setTimeout(async () => {
      if (this.closed) return;
      try {
        await this.connect();
        console.log('رجعت قاعدة البيانات');
      } catch (e) {
        this.dbError = e.message;
        this.reconnect();
      }
    }, this.retryMs);
    this.rt.unref();
  }
  enqueue(key, op) {
    if (op.kind !== 'put') this.queue.delete(key); // الحذف يأتي بعد ما سبقه، والتحديث يحافظ على مكانه (الفئة قبل أسئلتها)
    this.queue.set(key, op);
    this.kick();
  }
  kick() {
    if (this.pool && !this.pumping && !this.closed)
      this.pumping = this.pump().finally(() => ((this.pumping = null), this.queue.size && !this.stalled && this.kick()));
  }
  async pump() {
    let fails = 0;
    await wait(5); // نجمع الكتابات المتقاربة في عملية واحدة
    while (this.queue.size) {
      const batch = [];
      for (const [key, op] of this.queue) {
        if (batch.length && (batch[0][1].t !== op.t || batch[0][1].kind !== op.kind || batch.length >= BATCH)) break;
        batch.push([key, op]);
        if (op.kind === 'delWhere') break;
      }
      try {
        await this.exec(batch.map(x => x[1]));
        this.done(batch);
        fails = 0;
        this.dbError = null;
      } catch (e) {
        if (badRow(e)) {
          await this.oneByOne(batch);
          continue;
        }
        this.dbError = e.message;
        if (this.closing && Date.now() > this.closing) return void (this.stalled = true);
        await wait(Math.min(this.retryMs, 300 * 2 ** Math.min(fails++, 7)));
      }
    }
  }
  done(batch) {
    for (const [k, op] of batch) if (this.queue.get(k) === op) this.queue.delete(k); // إذا تغيّر السطر أثناء الكتابة يُكتب مرة ثانية
  }
  async oneByOne(batch) {
    // سطر معيب واحد لا يُسقط جيرانه
    for (const x of batch) {
      try {
        await this.exec([x[1]]);
      } catch (e) {
        if (!badRow(e)) return;
        if (e.code === '23503' && (x[1].tries = (x[1].tries || 0) + 1) < 4) {
          // يعتمد على سطر ما زال خلفه في الطابور (سؤال نُقل إلى فئة جديدة): نؤخره بدل رفضه
          if (this.queue.get(x[0]) === x[1]) (this.queue.delete(x[0]), this.queue.set(x[0], x[1]));
          continue;
        }
        this.failed.unshift({ at: Date.now(), table: x[1].t, id: x[1].id, error: e.message });
        this.failed.length = Math.min(this.failed.length, 50);
        console.error('سطر مرفوض من القاعدة:', x[1].t, x[1].id, e.message);
      }
      this.done([x]);
    }
  }
  exec(ops) {
    const { t, kind } = ops[0], tb = `${SCHEMA}.${t}`; // prettier-ignore
    if (kind === 'del') return this.pool.query(`delete from ${tb} where id = any($1)`, [ops.map(o => o.id)]);
    if (kind === 'delWhere') return this.pool.query(`delete from ${tb} where ${ops[0].col} = $1`, [ops[0].val]);
    if (kind === 'sql') return this.pool.query(ops[0].sql, ops[0].vals);
    const cols = Object.keys(TABLES[t]), vals = []; // prettier-ignore
    const tuples = ops.map(
      ({ row }) =>
        '(' +
        cols
          .map(
            c =>
              `$${vals.push(TABLES[t][c] === TYPES.J && row[c] != null ? json(row[c]) : typeof row[c] === 'string' ? row[c].replaceAll('\0', '') : row[c])}`,
          )
          .join(',') +
        ')',
    );
    const set = cols.slice(1).map(c => `${c}=excluded.${c}`); // prettier-ignore
    return this.pool.query(`insert into ${tb} (${cols.join(',')}) values ${tuples.join(',')} on conflict (id) do update set ${set.join(',')}`, vals);
  }
  /** ينتظر حتى تُكتب كل التغييرات. يعيد false إذا انتهت المهلة وهي ما زالت في الطابور */
  async sync(ms = 5000) {
    if (!this.url) return (this.flushNow(), true);
    const end = Date.now() + ms;
    while (this.queue.size && Date.now() < end) await wait(10);
    return !this.queue.size;
  }

  /* ── الملفات ── */
  loadFiles() {
    for (const d of ['media', 'backups']) fs.mkdirSync(path.join(this.dir, d), { recursive: true });
    for (const t in TABLES) {
      const f = path.join(this.dir, t + '.json');
      if (!fs.existsSync(f)) continue;
      try {
        for (const r of JSON.parse(fs.readFileSync(f, 'utf8'))) this.m[t].set(r.id, r);
      } catch (e) {
        fs.renameSync(f, `${f}.bad-${Date.now()}`); // لا نكتب فوق ملف تالف
        console.error('ملف تالف حُفظ جانبًا:', t, e.message);
      }
    }
    return this;
  }
  flush(t) {
    this.dirty.add(t);
    clearTimeout(this.ft);
    this.ft = setTimeout(() => this.flushNow(), 300);
  }
  flushNow() {
    clearTimeout(this.ft);
    for (const t of this.dirty) {
      const f = path.join(this.dir, t + '.json');
      try {
        fs.writeFileSync(f + '.tmp', JSON.stringify(this.all(t)));
        fs.renameSync(f + '.tmp', f);
        this.dirty.delete(t);
        this.dbError = null;
      } catch (e) {
        this.dbError = e.message;
        console.error('تعذّر الحفظ في الملف:', t, e.message);
      }
    }
  }

  /* ── الواجهة العامة ── */
  all(t) {
    return [...this.m[t].values()];
  }
  get(t, id) {
    return this.m[t].get(id);
  }
  put(t, row) {
    return this.putMany(t, [row])[0];
  }
  putMany(t, rows) {
    return rows.map(x => {
      const row = pick(t, x);
      if (!(LAZY.has(t) && this.url)) this.m[t].set(row.id, row);
      if (!this.url) this.flush(t);
      else if (this.ready || LIVE.has(t)) this.enqueue(t + ':' + row.id, { t, kind: 'put', id: row.id, row });
      return row;
    });
  }
  del(t, id) {
    this.m[t].delete(id);
    if (!this.url) this.flush(t);
    else if (this.ready || LIVE.has(t)) this.enqueue(t + ':' + id, { t, kind: 'del', id });
  }
  delWhere(t, col, val) {
    for (const [k, r] of this.m[t]) if (r[col] === val) this.m[t].delete(k);
    if (!this.url) return this.flush(t);
    for (const [k, op] of this.queue) if (op.t === t && op.kind === 'put' && op.row[col] === val) this.queue.delete(k);
    this.enqueue(`${t}?${col}=${val}`, { t, kind: 'delWhere', id: val, col, val });
  }
  async events(matchId) {
    if (!this.url) return this.all('match_events').filter(e => e.match_id === matchId).sort((a, b) => a.n - b.n); // prettier-ignore
    await this.sync(3000);
    const { rows } = await this.pool.query(`select n,t,kind,team,info from ${SCHEMA}.match_events where match_id=$1 order by n`, [matchId]);
    return rows.map(r => ({ ...r, t: Number(r.t) }));
  }
  async putMedia(row, buf) {
    if (!this.url) {
      fs.writeFileSync(path.join(this.dir, 'media', row.id), buf);
      return this.put('media', row);
    }
    // الملف وبياناته في معاملة واحدة، فلا يظهر ملف بلا محتوى
    const c = await this.pool.connect(), r = pick('media', row), cols = Object.keys(TABLES.media); // prettier-ignore
    try {
      await c.query('begin');
      await c.query(
        `insert into ${SCHEMA}.media (${cols.join(',')}) values (${cols.map((_, i) => '$' + (i + 1))}) on conflict (id) do nothing`,
        Object.values(r),
      );
      await c.query(`insert into ${SCHEMA}.media_bytes(id,bytes) values($1,$2) on conflict (id) do update set bytes=excluded.bytes`, [r.id, buf]);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    this.m.media.set(r.id, r);
    return r;
  }
  async getMedia(id) {
    const r = this.get('media', id);
    if (!r) return null;
    if (this.url) {
      const x = await this.pool.query(`select bytes from ${SCHEMA}.media_bytes where id=$1`, [id]);
      return x.rows[0] ? { ...r, bytes: x.rows[0].bytes } : null;
    }
    try {
      return { ...r, bytes: fs.readFileSync(path.join(this.dir, 'media', path.basename(id))) };
    } catch {
      return null;
    }
  }
  delMedia(id) {
    this.del('media', id);
    if (!this.url) fs.rmSync(path.join(this.dir, 'media', path.basename(id)), { force: true });
  }

  /* ── النسخ الاحتياطية (مضغوطة) ── */
  async addBackup({ id, at, kind, info }, bytes) {
    if (this.url)
      return void (await this.pool.query(`insert into ${SCHEMA}.backups(id,at,kind,size,info,bytes) values($1,$2,$3,$4,$5,$6)`, [
        id,
        at,
        kind,
        bytes.length,
        json(info),
        bytes,
      ]));
    fs.writeFileSync(path.join(this.dir, 'backups', id + '.gz'), bytes);
    fs.writeFileSync(path.join(this.dir, 'backups', id + '.json'), JSON.stringify({ id, at, kind, info, size: bytes.length }));
  }
  async listBackups() {
    if (this.url)
      return this.ready
        ? (await this.pool.query(`select id,at,kind,size,info from ${SCHEMA}.backups order by at desc`)).rows.map(r => ({ ...r, at: Number(r.at) }))
        : [];
    const d = path.join(this.dir, 'backups');
    return fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))).sort((a, b) => b.at - a.at); // prettier-ignore
  }
  async getBackup(id) {
    id = String(id).replace(/[^\w-]/g, '');
    if (this.url) return (await this.pool.query(`select bytes from ${SCHEMA}.backups where id=$1`, [id])).rows[0]?.bytes || null;
    const f = path.join(this.dir, 'backups', id + '.gz');
    return fs.existsSync(f) ? fs.readFileSync(f) : null;
  }
  async delBackup(id) {
    if (this.url) return void (await this.pool.query(`delete from ${SCHEMA}.backups where id=$1`, [id]));
    for (const x of ['.gz', '.json']) fs.rmSync(path.join(this.dir, 'backups', path.basename(id) + x), { force: true });
  }

  status() {
    return {
      mode: this.mode,
      ready: this.ready,
      pending: this.url ? this.queue.size : this.dirty.size,
      failed: this.failed,
      error: this.dbError,
      tls: this.tls,
    };
  }
  async close(ms = 8000) {
    clearTimeout(this.rt);
    if (!this.url) return this.flushNow();
    this.closing = Date.now() + ms;
    if (this.pool) {
      const ok = await this.sync(ms);
      if (!ok) console.error(`أُغلق الخادم وفي الطابور ${this.queue.size} تغييرًا لم يُكتب`);
      this.closed = true;
      await Promise.race([this.pool.end().catch(() => {}), wait(2000)]);
    }
    this.closed = true;
  }
}
