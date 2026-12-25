// أسئلة مباراة على جهاز واحد: يصل للجهاز ما تحتاجه المباراة فقط، ويبقى بنك الأسئلة على الخادم
import { createMatch, apply, choose } from '../public/shared/engine.js';
const MAX = 120, PACE = 20e3; // prettier-ignore
export function deal(d, live, rand) {
  const list = (v, n) => (Array.isArray(v) ? v : []).slice(-n).map(x => String(x).slice(0, 40));
  const n = Math.min(8, Math.max(2, Math.round(+d.teams) || 2)), used = new Set(list(d.used, 1500)), seen = new Set(list(d.seen, 2000)); // prettier-ignore
  const bank = used.size ? new Map([...live.map].filter(([id]) => !used.has(id))) : live.map;
  const ctx = { now: 1, rand, bank, cats: live.cats, who: { role: 'device' } }, ids = new Set(); // prettier-ignore
  const add = o => {
    const q = choose(bank, { used: ids, seen, rand, ...o });
    if (q && (!o.same || q.level === o.level)) ids.add(q.id);
  };
  let s = createMatch(
    { mode: d.mode, cats: list(d.cats, 30), segments: list(d.segments, 10), difficulty: d.difficulty, kids: !!d.kids, noSound: !!d.noSound, noMime: !!d.noMime, rules: d.rules, seen: [...seen], teams: Array.from({ length: n }, () => ({})) }, // prettier-ignore
    ctx,
  );
  s.rules.tie = 'allow';
  if (s.mode === 'classic') {
    const cells = Object.entries(s.board).flatMap(([cat, a]) => a.filter(x => x.qid).map(x => ({ cat, level: bank.get(x.qid).level, id: x.qid })));
    for (const c of cells) ids.add(c.id);
    if (s.rules.lifelines.swap) for (const c of cells) add({ cat: c.cat, level: c.level, opt: s.opt, same: true }); // بديل لكل خانة لوسيلة «سكب»
  } else {
    // نلعبها تخيليًا بسرعة، فتطلع نفس نسب الفئات والأنواع والمستويات
    s = apply(s, { type: 'begin' }, ctx);
    while (s.phase === 'question' && ids.size < MAX) {
      ids.add(s.cur.q.id);
      ctx.now += PACE;
      s = apply(apply(s, { type: 'skip' }, ctx), { type: 'next' }, ctx);
    }
  }
  const own = s.poolCats || (s.board && Object.keys(s.board));
  for (let i = 0; i < 5; i++) add({ cat: own ? own[i % own.length] : undefined, level: s.kids ? 2 : 3, opt: { types: ['mc', 'text'] } }); // للسؤال الفاصل
  return [...ids].map(id => bank.get(id));
}
