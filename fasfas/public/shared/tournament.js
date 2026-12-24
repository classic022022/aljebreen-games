// نظام البطولات: إقصاء مباشر أو مجموعات ثم إقصاء. دوال نقية على كائن البطولة.
const shuffle = (a, rand) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const roundName = n => (n === 1 ? 'النهائي' : n === 2 ? 'نصف النهائي' : n === 4 ? 'ربع النهائي' : n === 8 ? 'دور الستة عشر' : 'التصفيات');

export function createTournament({ name, teams, format = 'knockout', third = true, settings = {} }, rand = Math.random, now = Date.now()) {
  const list = teams.map((t, i) => ({
    id: 'T' + (i + 1),
    name:
      String(t.name || '')
        .trim()
        .slice(0, 24) || `فريق ${i + 1}`,
    color: t.color || '#1F62E0',
    players: t.players || [],
  }));
  if (list.length < 3) throw new Error('البطولة تحتاج 3 فرق على الأقل');
  if (list.length > 16) throw new Error('الحد الأعلى 16 فريق');
  if (new Set(list.map(t => t.name)).size !== list.length) throw new Error('فيه اسمين متطابقين، غيّر واحد منهم');
  const T = {
    id: 'c' + Math.floor(rand() * 1e12).toString(36),
    name: String(name || 'بطولة فصفص').slice(0, 40),
    format,
    third: !!third && list.length >= 4,
    settings,
    teams: list,
    fixtures: [],
    groups: null,
    stage: 'knockout',
    champion: null,
    createdAt: now,
    endedAt: null,
  };
  const order = shuffle(
    list.map(t => t.id),
    rand,
  );
  if (format === 'groups' && list.length >= 6) {
    const g = list.length >= 12 ? 4 : 2;
    T.stage = 'groups';
    T.groups = Array.from({ length: g }, (_, i) => ({ name: 'المجموعة ' + 'أبجد'[i], teams: order.filter((_, k) => k % g === i) }));
    T.groups.forEach((G, gi) => {
      // جدول دوري (طريقة الدائرة) حتى لا يلعب الفريق مباريات متتالية قدر الإمكان
      const a = G.teams.length % 2 ? [...G.teams, null] : [...G.teams];
      for (let r = 0; r < a.length - 1; r++) {
        for (let i = 0; i < a.length / 2; i++) {
          const x = a[i],
            y = a[a.length - 1 - i];
          if (x && y) T.fixtures.push(fx(T, { a: x, b: y, group: gi, round: r, label: G.name }));
        }
        a.splice(1, 0, a.pop());
      }
    });
    T.fixtures.sort((p, q) => p.round - q.round || p.group - q.group);
  } else {
    T.format = 'knockout';
    bracket(T, order);
  }
  return T;
}
let seq = 0;
const fx = (T, o) => ({
  id: `${T.id}-${T.fixtures.length + 1}-${++seq}`,
  a: null,
  b: null,
  sa: null,
  sb: null,
  winner: null,
  matchId: null,
  playedAt: null,
  ...o,
});

function bracket(T, seeds) {
  let size = 1;
  while (size < seeds.length) size *= 2;
  // توزيع قياسي للبذور بحيث لا تتقابل الفرق المعفاة مبكرًا
  let pos = [0, 1];
  while (pos.length < size) {
    const m = pos.length * 2 - 1;
    pos = pos.flatMap(p => [p, m - p]);
  }
  let prev = null;
  for (let n = size / 2, r = 0; n >= 1; n /= 2, r++) {
    const row = [];
    for (let i = 0; i < n; i++) {
      const f = fx(T, { ko: r, pos: i, label: r === 0 && size !== seeds.length && n > 1 ? 'التصفيات' : roundName(n) });
      T.fixtures.push(f);
      row.push(f);
    }
    if (prev)
      prev.forEach((f, i) => {
        f.next = row[i >> 1].id;
        f.slot = i % 2 ? 'b' : 'a';
      });
    else
      row.forEach((f, i) => {
        f.a = seeds[pos[i * 2]] ?? null;
        f.b = seeds[pos[i * 2 + 1]] ?? null;
        if (!f.b || !f.a) {
          f.bye = true;
          f.winner = f.a || f.b;
        }
      });
    if (n === 1 && T.third && prev) {
      const t = fx(T, { ko: r, pos: 1, third: true, label: 'المركز الثالث' });
      T.fixtures.splice(T.fixtures.length - 1, 0, t);
      prev.forEach((f, i) => {
        f.loser = t.id;
        f.lslot = i % 2 ? 'b' : 'a';
      });
    }
    prev = row;
  }
  T.fixtures.filter(f => f.bye).forEach(f => put(T, f));
}
function put(T, f) {
  if (f.next) T.fixtures.find(x => x.id === f.next)[f.slot] = f.winner;
  if (f.loser && !f.bye) T.fixtures.find(x => x.id === f.loser)[f.lslot] = f.winner === f.a ? f.b : f.a;
}
/** تسجيل نتيجة مواجهة. يعيد نسخة جديدة من البطولة */
export function record(T0, fid, { sa, sb, winner, matchId = null, stats = null }, now = Date.now()) {
  const T = structuredClone(T0),
    f = T.fixtures.find(x => x.id === fid);
  if (!f || !f.a || !f.b) throw new Error('المواجهة غير جاهزة');
  if (f.playedAt) throw new Error('نتيجة المواجهة مسجلة');
  if (f.ko != null && !winner) winner = sa > sb ? f.a : sb > sa ? f.b : null;
  if (f.ko != null && !winner) throw new Error('مواجهات الإقصاء لازم لها فائز');
  if (winner && winner !== f.a && winner !== f.b) throw new Error('الفائز غير صحيح');
  Object.assign(f, { sa, sb, winner: winner || (sa > sb ? f.a : sb > sa ? f.b : null), matchId, stats, playedAt: now });
  if (f.ko != null) put(T, f);
  if (T.stage === 'groups' && T.fixtures.every(x => x.playedAt)) {
    const tables = T.groups.map((_, i) => table(T, i)),
      n = T.groups.length;
    // أول كل مجموعة يقابل ثاني مجموعة أخرى
    const seeds = [...tables.map(t => t[0].id), ...tables.map(t => t[1].id).reverse()];
    if (n === 2) {
      seeds.splice(0, 4, tables[0][0].id, tables[1][0].id, tables[0][1].id, tables[1][1].id);
    }
    T.stage = 'knockout';
    bracket(T, seeds);
  }
  const fin = T.fixtures.filter(x => x.ko != null && !x.third).at(-1);
  if (fin?.winner && T.fixtures.every(x => x.bye || x.playedAt)) {
    T.champion = fin.winner;
    T.endedAt = now;
  }
  return T;
}
export function table(T, gi = null) {
  const ids = gi == null ? T.teams.map(t => t.id) : T.groups[gi].teams;
  const rows = Object.fromEntries(ids.map(id => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const f of T.fixtures) {
    if (!f.playedAt || (gi != null && f.group !== gi)) continue;
    for (const [me, x, y] of [
      [f.a, f.sa, f.sb],
      [f.b, f.sb, f.sa],
    ]) {
      const r = rows[me];
      if (!r) continue;
      r.p++;
      r.gf += x;
      r.ga += y;
      if (f.winner === me) {
        r.w++;
        r.pts += 3;
      } else if (!f.winner) {
        r.d++;
        r.pts++;
      } else r.l++;
    }
  }
  return Object.values(rows).sort((a, b) => b.pts - a.pts || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || a.id.localeCompare(b.id));
}
export const nextFixture = T => T.fixtures.find(f => f.a && f.b && !f.playedAt && !f.bye) || null;
export function tourStats(T) {
  const played = T.fixtures.filter(f => f.playedAt),
    pts = played.flatMap(f => [
      [f.a, f.sa],
      [f.b, f.sb],
    ]);
  const top = pts.sort((a, b) => b[1] - a[1])[0],
    close = [...played].sort((x, y) => Math.abs(x.sa - x.sb) - Math.abs(y.sa - y.sb))[0];
  return {
    played: played.length,
    total: T.fixtures.filter(f => !f.bye).length,
    points: pts.reduce((n, p) => n + p[1], 0),
    top: top ? { team: top[0], score: top[1] } : null,
    close: close || null,
  };
}
