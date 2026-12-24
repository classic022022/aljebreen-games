// التقارير. نستخدم Map وكائنات بلا سلالة لأن أسماء الفرق يكتبها أي زائر
const DAY = 864e5;
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' });
/** اليوم بتوقيت الرياض */
export const day = (t = Date.now()) => fmt.format(new Date(t));
const dict = () => Object.create(null);
const since = (M, days) => (days > 0 ? M.filter(m => m.ended_at >= Date.now() - days * DAY) : M);

export function listMatches(store, { days = 0, mode = '', source = '', page = 0, size = 30 } = {}) {
  const M = since(store.all('matches'), days).filter(m => (!mode || m.mode === mode) && (!source || m.source === source)).sort((a, b) => b.ended_at - a.ended_at); // prettier-ignore
  return {
    total: M.length,
    page,
    size,
    rows: M.slice(page * size, (page + 1) * size).map(m => ({
      id: m.id,
      mode: m.mode,
      source: m.source,
      title: m.title,
      at: m.ended_at,
      ms: m.ms,
      winner: m.winner,
      count: m.count,
      teams: (m.teams || []).map(t => ({ id: t.id, name: t.name, color: t.color, score: t.score, correct: t.correct, wrong: t.wrong })),
    })),
  };
}
export function report(store, content, days = 0) {
  const M = since(store.all('matches'), days).sort((a, b) => b.ended_at - a.ended_at),
    cat = dict(),
    q = dict(),
    line = dict(),
    team = dict(),
    byDay = dict();
  let ok = 0,
    n = 0,
    ms = 0;
  for (const m of M) {
    ms += m.ms || 0;
    const d = day(m.ended_at);
    byDay[d] = (byDay[d] || 0) + 1;
    for (const [k, c] of Object.entries(m.cats || {})) cat[k] = (cat[k] || 0) + c;
    for (const [k, c] of Object.entries(m.lines || {})) line[k] = (line[k] || 0) + c;
    for (const x of m.qs || []) {
      n++;
      if (x.ok) ok++;
      const y = (q[x.id] ||= { n: 0, ok: 0 });
      y.n++;
      if (x.ok) y.ok++;
    }
    for (const t of m.teams || []) {
      const x = (team[t.name] ||= { p: 0, w: 0, best: 0, ok: 0, n: 0 });
      x.p++;
      if (m.winner === t.id) x.w++;
      x.best = Math.max(x.best, t.score);
      x.ok += t.correct;
      x.n += t.correct + t.wrong;
    }
  }
  const cats = Object.fromEntries(content.cats().map(c => [c.id, c.name])),
    Q = content.questions(),
    status = dict();
  for (const x of Q) status[x.status] = (status[x.status] || 0) + 1;
  const T = store.all('tournaments').map(t => t.data);
  return {
    matches: M.length,
    online: M.filter(m => m.source === 'online').length,
    avgMs: M.length ? ms / M.length : 0,
    right: n ? ok / n : 0,
    answered: n,
    cats: Object.entries(cat)
      .map(([k, c]) => ({ name: cats[k] || 'فئة محذوفة', n: c }))
      .sort((a, b) => b.n - a.n),
    hardest: Object.entries(q)
      .filter(([, x]) => x.n >= 2)
      .map(([id, x]) => ({ id, q: content.question(id)?.q || 'سؤال محذوف', n: x.n, rate: x.ok / x.n }))
      .sort((a, b) => a.rate - b.rate || b.n - a.n)
      .slice(0, 15),
    lines: Object.entries(line)
      .map(([k, c]) => ({ k, n: c }))
      .sort((a, b) => b.n - a.n),
    teams: Object.entries(team)
      .map(([name, x]) => ({ name, ...x }))
      .sort((a, b) => b.w - a.w || b.p - a.p)
      .slice(0, 20),
    days: byDay,
    tournaments: {
      n: T.length,
      done: T.filter(t => t.champion).length,
      played: T.reduce((s, t) => s + (t.fixtures || []).filter(f => f.playedAt).length, 0),
      last: T.slice(-8)
        .reverse()
        .map(t => ({ name: t.name, teams: t.teams.length, champion: t.teams.find(x => x.id === t.champion)?.name || null })),
    },
    status,
    total: Q.length,
    recheck: Q.filter(x => x.recheck && x.recheck < day()).length,
    visits: store
      .all('visits')
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, 60),
    recent: M.slice(0, 12).map(m => ({ id: m.id, mode: m.mode, source: m.source, at: m.ended_at, teams: m.teams.map(t => [t.name, t.score]) })),
  };
}
