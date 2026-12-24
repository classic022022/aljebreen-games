export function report(store, content) {
  const M = store.all('matches').sort((a, b) => b.ended_at - a.ended_at),
    cat = {},
    q = {},
    line = {},
    team = {},
    day = {};
  let ok = 0,
    n = 0,
    ms = 0;
  for (const m of M) {
    ms += m.ms || 0;
    const d = new Date(m.ended_at).toISOString().slice(0, 10);
    day[d] = (day[d] || 0) + 1;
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
    status = {};
  for (const x of Q) status[x.status] = (status[x.status] || 0) + 1;
  const T = store.all('tournaments').map(t => t.data);
  return {
    matches: M.length,
    online: M.filter(m => m.source === 'online').length,
    avgMs: M.length ? ms / M.length : 0,
    right: n ? ok / n : 0,
    answered: n,
    cats: Object.entries(cat)
      .map(([k, c]) => ({ name: cats[k] || k, n: c }))
      .sort((a, b) => b.n - a.n),
    hardest: Object.entries(q)
      .filter(([, x]) => x.n >= 2)
      .map(([id, x]) => ({ id, q: content.question(id)?.q || id, n: x.n, rate: x.ok / x.n }))
      .sort((a, b) => a.rate - b.rate || b.n - a.n)
      .slice(0, 15),
    lines: Object.entries(line)
      .map(([k, c]) => ({ k, n: c }))
      .sort((a, b) => b.n - a.n),
    teams: Object.entries(team)
      .map(([name, x]) => ({ name, ...x }))
      .sort((a, b) => b.w - a.w || b.p - a.p)
      .slice(0, 20),
    days: day,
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
    recheck: Q.filter(x => x.recheck && x.recheck < new Date().toISOString().slice(0, 10)).length,
    visits: store
      .all('visits')
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, 60),
    recent: M.slice(0, 12).map(m => ({ id: m.id, mode: m.mode, source: m.source, at: m.ended_at, teams: m.teams.map(t => [t.name, t.score]) })),
  };
}
