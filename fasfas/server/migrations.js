// هيكل قاعدة البيانات وترقياته. كل ترقية تُنفَّذ مرة واحدة داخل معاملة، بالترتيب، ولا تُعدَّل بعد نشرها: أضف رقمًا جديدًا.
const J = 'jsonb', TX = 'text', I = 'integer', B = 'bigint', BO = 'boolean'; // prettier-ignore
export const TYPES = { J, TX, I, B, BO };
export const TABLES = {
  categories: { id: TX, name: TX, descr: TX, icon: TX, color: TX, image: TX, active: BO, ord: I, per_game: I },
  // prettier-ignore
  questions: { id: TX, cat: TX, type: TX, level: I, q: TX, a: TX, alts: J, opts: J, hints: J, media: J, data: J, time: I, note: TX, source: TX, source_url: TX, verified: TX, recheck: TX, status: TX, origin: TX, updated_by: TX, updated_at: B },
  rules: { id: TX, data: J, updated_at: B },
  // prettier-ignore
  matches: { id: TX, mode: TX, source: TX, title: TX, tournament: J, started_at: B, ended_at: B, ms: B, winner: TX, teams: J, lines: J, cats: J, qs: J, count: I },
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
const FK = {
  questions: s => `, constraint questions_cat_fk foreign key (cat) references ${s}.categories(id) on update cascade`,
  match_events: s => `, constraint events_match_fk foreign key (match_id) references ${s}.matches(id) on delete cascade`,
};
const table = (s, t, c) =>
  `create table if not exists ${s}.${t} (${Object.entries(c)
    .map(([k, ty]) => `${k} ${ty}${k === 'id' ? ' primary key' : ''}`)
    .join(', ')}${FK[t]?.(s) || ''});\nalter table ${s}.${t} enable row level security;`;
export const MIGRATIONS = [
  {
    v: 1,
    name: 'الهيكل الأساسي',
    sql: s => `${Object.entries(TABLES)
      .map(([t, c]) => table(s, t, c))
      .join('\n')}
create table if not exists ${s}.media_bytes (id text primary key references ${s}.media(id) on delete cascade, bytes bytea not null);
alter table ${s}.media_bytes enable row level security;
create index if not exists questions_cat_idx on ${s}.questions(cat, status, level);
create index if not exists matches_ended_idx on ${s}.matches(ended_at desc);
create index if not exists events_match_idx on ${s}.match_events(match_id);`,
  },
  {
    v: 2,
    name: 'النسخ الاحتياطية وقيود سلامة البيانات',
    sql: s => `create table if not exists ${s}.backups (id text primary key, at bigint not null, kind text not null, size integer not null, info jsonb, bytes bytea not null);
alter table ${s}.backups enable row level security;
delete from ${s}.sessions x where not exists (select 1 from ${s}.admins a where a.id = x.admin_id);
alter table ${s}.sessions add constraint sessions_admin_fk foreign key (admin_id) references ${s}.admins(id) on delete cascade;
alter table ${s}.questions add constraint questions_level_ck check (level between 1 and 5) not valid;
alter table ${s}.questions add constraint questions_status_ck check (status in ('draft','review','approved','stopped')) not valid;
alter table ${s}.matches add constraint matches_mode_ck check (mode in ('classic','party','quick')) not valid;
alter table ${s}.matches add constraint matches_source_ck check (source in ('local','online')) not valid;
alter table ${s}.admins add constraint admins_role_ck check (role in ('owner','editor')) not valid;
create unique index if not exists admins_name_idx on ${s}.admins(name);
create index if not exists sessions_admin_idx on ${s}.sessions(admin_id);
create index if not exists audit_t_idx on ${s}.audit(t desc);
create index if not exists backups_at_idx on ${s}.backups(at desc);`,
  },
];
export const fullSQL = (s = 'fasfas') =>
  `create schema if not exists ${s};\ncreate table if not exists ${s}.migrations (v integer primary key, name text not null, at timestamptz not null default now());\nalter table ${s}.migrations enable row level security;\n\n` +
  MIGRATIONS.map(
    m => `-- الترقية ${m.v}: ${m.name}\n${m.sql(s)}\ninsert into ${s}.migrations(v, name) values (${m.v}, '${m.name}') on conflict do nothing;`,
  ).join('\n\n') +
  '\n';

export async function migrate(client, s) {
  // إنشاء المخطط يحتاج صلاحية على القاعدة كلها، فلا نطلبها إذا كان موجودًا (يسمح بمستخدم محدود الصلاحية)
  if (!(await client.query('select 1 from pg_namespace where nspname=$1', [s])).rowCount) {
    await client.query(`create schema if not exists ${s}`);
    await client.query(`revoke all on schema ${s} from public`);
  }
  await client.query('begin');
  try {
    await client.query('select pg_advisory_xact_lock(hashtext($1))', ['migrate:' + s]);
    await client.query(
      `create table if not exists ${s}.migrations (v integer primary key, name text not null, at timestamptz not null default now())`,
    );
    await client.query(`alter table ${s}.migrations enable row level security`);
    const done = new Set((await client.query(`select v from ${s}.migrations`)).rows.map(r => r.v)), ran = []; // prettier-ignore
    for (const m of MIGRATIONS) {
      if (done.has(m.v)) continue;
      await client.query(m.sql(s));
      await client.query(`insert into ${s}.migrations(v,name) values($1,$2)`, [m.v, m.name]);
      ran.push(m.v);
    }
    await client.query('commit');
    return ran;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  }
}
