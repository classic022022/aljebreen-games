-- يُنشأ تلقائيًا عند التشغيل. هذا الملف للمراجعة أو التنفيذ اليدوي. المصدر: server/migrations.js
create schema if not exists fasfas;
create table if not exists fasfas.migrations (v integer primary key, name text not null, at timestamptz not null default now());
alter table fasfas.migrations enable row level security;

-- الترقية 1: الهيكل الأساسي
create table if not exists fasfas.categories (id text primary key, name text, descr text, icon text, color text, image text, active boolean, ord integer, per_game integer);
alter table fasfas.categories enable row level security;
create table if not exists fasfas.questions (id text primary key, cat text, type text, level integer, q text, a text, alts jsonb, opts jsonb, hints jsonb, media jsonb, data jsonb, time integer, note text, source text, source_url text, verified text, recheck text, status text, origin text, updated_by text, updated_at bigint, constraint questions_cat_fk foreign key (cat) references fasfas.categories(id) on update cascade);
alter table fasfas.questions enable row level security;
create table if not exists fasfas.rules (id text primary key, data jsonb, updated_at bigint);
alter table fasfas.rules enable row level security;
create table if not exists fasfas.matches (id text primary key, mode text, source text, title text, tournament jsonb, started_at bigint, ended_at bigint, ms bigint, winner text, teams jsonb, lines jsonb, cats jsonb, qs jsonb, count integer);
alter table fasfas.matches enable row level security;
create table if not exists fasfas.match_events (id text primary key, match_id text, n integer, t bigint, kind text, team text, info jsonb, constraint events_match_fk foreign key (match_id) references fasfas.matches(id) on delete cascade);
alter table fasfas.match_events enable row level security;
create table if not exists fasfas.tournaments (id text primary key, name text, data jsonb, updated_at bigint);
alter table fasfas.tournaments enable row level security;
create table if not exists fasfas.rooms (id text primary key, data jsonb, updated_at bigint);
alter table fasfas.rooms enable row level security;
create table if not exists fasfas.media (id text primary key, name text, mime text, size integer, created_at bigint, created_by text);
alter table fasfas.media enable row level security;
create table if not exists fasfas.admins (id text primary key, name text, role text, pass text, created_at bigint);
alter table fasfas.admins enable row level security;
create table if not exists fasfas.sessions (id text primary key, admin_id text, exp bigint);
alter table fasfas.sessions enable row level security;
create table if not exists fasfas.invites (id text primary key, role text, exp bigint);
alter table fasfas.invites enable row level security;
create table if not exists fasfas.audit (id text primary key, t bigint, who text, action text, target text, info text);
alter table fasfas.audit enable row level security;
create table if not exists fasfas.visits (id text primary key, day text, device text, n integer);
alter table fasfas.visits enable row level security;
create table if not exists fasfas.meta (id text primary key, value text);
alter table fasfas.meta enable row level security;
create table if not exists fasfas.media_bytes (id text primary key references fasfas.media(id) on delete cascade, bytes bytea not null);
alter table fasfas.media_bytes enable row level security;
create index if not exists questions_cat_idx on fasfas.questions(cat, status, level);
create index if not exists matches_ended_idx on fasfas.matches(ended_at desc);
create index if not exists events_match_idx on fasfas.match_events(match_id);
insert into fasfas.migrations(v, name) values (1, 'الهيكل الأساسي') on conflict do nothing;

-- الترقية 2: النسخ الاحتياطية وقيود سلامة البيانات
create table if not exists fasfas.backups (id text primary key, at bigint not null, kind text not null, size integer not null, info jsonb, bytes bytea not null);
alter table fasfas.backups enable row level security;
delete from fasfas.sessions x where not exists (select 1 from fasfas.admins a where a.id = x.admin_id);
alter table fasfas.sessions add constraint sessions_admin_fk foreign key (admin_id) references fasfas.admins(id) on delete cascade;
alter table fasfas.questions add constraint questions_level_ck check (level between 1 and 5) not valid;
alter table fasfas.questions add constraint questions_status_ck check (status in ('draft','review','approved','stopped')) not valid;
alter table fasfas.matches add constraint matches_mode_ck check (mode in ('classic','party','quick')) not valid;
alter table fasfas.matches add constraint matches_source_ck check (source in ('local','online')) not valid;
alter table fasfas.admins add constraint admins_role_ck check (role in ('owner','editor')) not valid;
create unique index if not exists admins_name_idx on fasfas.admins(name);
create index if not exists sessions_admin_idx on fasfas.sessions(admin_id);
create index if not exists audit_t_idx on fasfas.audit(t desc);
create index if not exists backups_at_idx on fasfas.backups(at desc);
insert into fasfas.migrations(v, name) values (2, 'النسخ الاحتياطية وقيود سلامة البيانات') on conflict do nothing;
