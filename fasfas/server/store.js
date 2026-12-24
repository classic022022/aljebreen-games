// طبقة التخزين: ذاكرة سريعة + حفظ دائم في PostgreSQL (DATABASE_URL) أو ملفات محلية عند غيابها
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
const J = 'jsonb',
  TX = 'text',
  I = 'integer',
  B = 'bigint',
  BO = 'boolean';
export const TABLES = {
  categories: { id: TX, name: TX, descr: TX, icon: TX, color: TX, image: TX, active: BO, ord: I, per_game: I },
  questions: {
    id: TX,
    cat: TX,
    type: TX,
    level: I,
    q: TX,
    a: TX,
    alts: J,
    opts: J,
    hints: J,
    media: J,
    data: J,
    time: I,
    note: TX,
    source: TX,
    source_url: TX,
    verified: TX,
    recheck: TX,
    status: TX,
    origin: TX,
    updated_by: TX,
    updated_at: B,
  },
  rules: { id: TX, data: J, updated_at: B },
  matches: {
    id: TX,
    mode: TX,
    source: TX,
    title: TX,
    tournament: J,
    started_at: B,
    ended_at: B,
    ms: B,
    winner: TX,
    teams: J,
    lines: J,
    cats: J,
    qs: J,
    count: I,
  },
  match_events: { id: TX, match_id: TX, n: I, t: B, kind: TX, team: TX, info: J },
  tournaments: { id: TX, name: TX, data: J, updated_at: B },
  rooms: { id: TX, data: J, updated_at: B },
  media: { id: TX, name: TX, mime: TX, size: I, created_at: B, created_by: TX },
  admins: { id: TX, name: TX, role: TX, pass: TX, created_at: B },
  sessions: { id: TX, admin_id: TX, exp: B },
  invites: { id: TX, role: TX, exp: B },
  audit: { id: TX, t: B, who: TX, action: TX, target: TX, info: TX },
  visits: { id: TX, day: TX, device: TX, n: I },
  meta: { id: TX, value: TX },
};
const LAZY = new Set(['match_events']),
  LIMIT = { matches: 5000, audit: 1000 };
const SCHEMA = (process.env.DB_SCHEMA || 'fasfas').replace(/\W/g, '');
export function schemaSQL(s = SCHEMA) {
  const fk = {
    questions: `, constraint questions_cat_fk foreign key (cat) references ${s}.categories(id) on update cascade`,
    match_events: `, constraint events_match_fk foreign key (match_id) references ${s}.matches(id) on delete cascade`,
  };
  return (
    `create schema if not exists ${s};\nrevoke all on schema ${s} from public;\n` +
    Object.entries(TABLES)
      .map(
        ([t, c]) =>
          `create table if not exists ${s}.${t} (${Object.entries(c)
            .map(([k, ty]) => `${k} ${ty}${k === 'id' ? ' primary key' : ''}`)
            .join(', ')}${fk[t] || ''});\nalter table ${s}.${t} enable row level security;`,
      )
      .join('\n') +
    `\ncreate table if not exists ${s}.media_bytes (id text primary key references ${s}.media(id) on delete cascade, bytes bytea not null);\nalter table ${s}.media_bytes enable row level security;\ncreate index if not exists questions_cat_idx on ${s}.questions(cat, status, level);\ncreate index if not exists matches_ended_idx on ${s}.matches(ended_at desc);\ncreate index if not exists events_match_idx on ${s}.match_events(match_id);\n`
  );
}
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.m = Object.fromEntries(Object.keys(TABLES).map(t => [t, new Map()]));
    this.dirty = new Set();
    this.q = Promise.resolve();
    this.mode = 'file';
  }
  async init() {
    const url = process.env.DATABASE_URL;
    if (url) {
      this.pool = new pg.Pool({
        connectionString: url.replace(/[?&]sslmode=\w+/, ''),
        max: 5,
        ssl: /localhost|127\.0\.0\.1|\/var\/run|host=\//.test(url) ? false : { rejectUnauthorized: process.env.DB_SSL_STRICT === '1' },
      });
      this.pool.on('error', e => console.error('قاعدة البيانات:', e.message));
      await this.pool.query(schemaSQL());
      this.mode = 'postgres';
      for (const t in TABLES) {
        if (LAZY.has(t)) continue;
        const { rows } = await this.pool.query(
          `select ${Object.keys(TABLES[t]).join(',')} from ${SCHEMA}.${t}${LIMIT[t] ? ` order by ${t === 'audit' ? 't' : 'ended_at'} desc limit ${LIMIT[t]}` : ''}`,
        );
        for (const r of rows) {
          for (const k in TABLES[t]) if (TABLES[t][k] === B && r[k] != null) r[k] = Number(r[k]);
          this.m[t].set(r.id, r);
        }
      }
    } else {
      fs.mkdirSync(path.join(this.dir, 'media'), { recursive: true });
      for (const t in TABLES) {
        try {
          for (const r of JSON.parse(fs.readFileSync(path.join(this.dir, t + '.json'), 'utf8'))) this.m[t].set(r.id, r);
        } catch {}
      }
    }
    return this;
  }
  all(t) {
    return [...this.m[t].values()];
  }
  get(t, id) {
    return this.m[t].get(id);
  }
  put(t, row) {
    const r = {};
    for (const k in TABLES[t]) r[k] = row[k] ?? null;
    if (!(LAZY.has(t) && this.pool)) this.m[t].set(r.id, r);
    this.save(t, [r]);
    return r;
  }
  putMany(t, rows) {
    const out = rows.map(row => {
      const r = {};
      for (const k in TABLES[t]) r[k] = row[k] ?? null;
      if (!(LAZY.has(t) && this.pool)) this.m[t].set(r.id, r);
      return r;
    });
    for (let i = 0; i < out.length; i += 100) this.save(t, out.slice(i, i + 100));
    return out;
  }
  del(t, id) {
    this.m[t].delete(id);
    if (this.pool) this.run(`delete from ${SCHEMA}.${t} where id=$1`, [id]);
    else this.flush(t);
  }
  save(t, rows) {
    if (!this.pool) return this.flush(t);
    const cols = Object.keys(TABLES[t]),
      vals = [];
    const tuples = rows.map(
      r =>
        '(' +
        cols
          .map(c => {
            vals.push(TABLES[t][c] === J && r[c] != null ? JSON.stringify(r[c]) : r[c]);
            return '$' + vals.length;
          })
          .join(',') +
        ')',
    );
    this.run(
      `insert into ${SCHEMA}.${t} (${cols.join(',')}) values ${tuples.join(',')} on conflict (id) do update set ${cols
        .slice(1)
        .map(c => `${c}=excluded.${c}`)
        .join(',')}`,
      vals,
    );
  }
  // الكتابة متسلسلة مع إعادة المحاولة، حتى لا يضيع شيء عند انقطاع قصير للقاعدة
  run(sql, vals) {
    this.q = this.q.then(async () => {
      for (let i = 0; i < 4; i++)
        try {
          this.dbError = null;
          return await this.pool.query(sql, vals);
        } catch (e) {
          this.dbError = e.message;
          if (/^2[23]|^42/.test(e.code || '')) break;
          await new Promise(r => setTimeout(r, 400 * 2 ** i));
        }
      console.error('تعذّر الحفظ:', this.dbError);
    });
    return this.q;
  }
  flush(t) {
    this.dirty.add(t);
    clearTimeout(this.ft);
    this.ft = setTimeout(() => this.flushNow(), 300);
  }
  flushNow() {
    for (const t of this.dirty) {
      const f = path.join(this.dir, t + '.json');
      try {
        fs.writeFileSync(f + '.tmp', JSON.stringify(this.all(t)));
        fs.renameSync(f + '.tmp', f);
      } catch (e) {
        console.error(e.message);
      }
    }
    this.dirty.clear();
  }
  async putMedia(row, buf) {
    if (this.pool) {
      this.put('media', row);
      await this.run(`insert into ${SCHEMA}.media_bytes(id,bytes) values($1,$2)`, [row.id, buf]);
    } else {
      fs.writeFileSync(path.join(this.dir, 'media', row.id), buf);
      this.put('media', row);
    }
  }
  async getMedia(id) {
    const r = this.get('media', id);
    if (!r) return null;
    if (this.pool) {
      const x = await this.pool.query(`select bytes from ${SCHEMA}.media_bytes where id=$1`, [id]);
      return x.rows[0] ? { ...r, bytes: x.rows[0].bytes } : null;
    }
    try {
      return { ...r, bytes: fs.readFileSync(path.join(this.dir, 'media', id)) };
    } catch {
      return null;
    }
  }
  async close() {
    if (this.pool) {
      await this.q;
      await this.pool.end();
    } else {
      clearTimeout(this.ft);
      this.flushNow();
    }
  }
}
