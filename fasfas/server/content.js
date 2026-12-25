// البنك والفئات والقواعد: قراءة سريعة من الذاكرة وتحقق قبل الاعتماد
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { day as today } from './reports.js';
import { cleanRules } from '../public/shared/config.js';
import { cleanQuestion, problems } from '../public/shared/validate.js';
import { trigrams, similarity, normalize } from '../public/shared/text.js';
const toQ = r => ({
  id: r.id,
  cat: r.cat,
  type: r.type,
  level: r.level,
  q: r.q,
  a: r.a,
  alts: r.alts || [],
  opts: r.opts,
  hints: r.hints,
  media: r.media,
  data: r.data,
  time: r.time,
  note: r.note,
  source: r.source,
  sourceUrl: r.source_url,
  verified: r.verified,
  recheck: r.recheck,
  status: r.status,
  origin: r.origin,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});
const fromQ = q => ({ ...q, source_url: q.sourceUrl, updated_at: q.updatedAt, updated_by: q.updatedBy });
const toC = r => ({
  id: r.id,
  name: r.name,
  desc: r.descr,
  icon: r.icon,
  color: r.color,
  image: r.image,
  active: r.active,
  order: r.ord,
  perGame: r.per_game,
});
const SYS = 'النظام';
const KEY = ['cat', 'type', 'level', 'q', 'a', 'alts', 'opts', 'hints', 'media', 'data', 'time', 'note', 'source', 'sourceUrl'];
const sig = q => JSON.stringify(KEY.map(k => q[k] ?? null));
export class Content {
  constructor(store) {
    this.s = store;
    this.key = 'dev';
    this.files = new Map();
  }
  /** يضيف جديد البنك المرفق إلى القاعدة. ما حذفه المشرف لا يرجع، وما عدّله لا يُستبدل */
  seed(file) {
    const b = JSON.parse(fs.readFileSync(file, 'utf8')), v = this.s.get('meta', 'bank'), known = new Set(v ? JSON.parse(v.value) : []); // prettier-ignore
    const has = id => this.s.get('questions', id), cat = id => this.s.get('categories', id), sys = q => fromQ({ ...q, updatedAt: Date.now(), updatedBy: SYS }); // prettier-ignore
    const oldCats = new Set(b.questions.filter(q => known.has(q.id)).map(q => q.cat));
    this.s.putMany('categories', b.categories.filter(c => !cat(c.id) && !oldCats.has(c.id)).map(c => ({ ...c, descr: c.desc, ord: c.order, per_game: c.perGame }))); // prettier-ignore
    const fresh = b.questions.filter(q => !known.has(q.id) && !has(q.id) && cat(q.cat));
    const stale = b.questions.filter(q => known.has(q.id) && has(q.id)?.updated_by === SYS && sig(toQ(has(q.id))) !== sig(q)); // عدّلناه في البنك ولم يلمسه المشرف
    if (stale.length || fresh.length) this.s.putMany('questions', [...stale, ...fresh].map(sys));
    if (fresh.length) this.s.put('meta', { id: 'bank', value: JSON.stringify([...new Set([...known, ...b.questions.map(q => q.id)])]) });
    this.touch();
  }
  touch() {
    this._live = null;
  }
  cats() {
    return this.s
      .all('categories')
      .map(toC)
      .sort((a, b) => a.order - b.order);
  }
  questions() {
    return this.s.all('questions').map(toQ);
  }
  question(id) {
    const r = this.s.get('questions', id);
    return r && toQ(r);
  }
  rules() {
    return cleanRules(this.s.get('rules', 'default')?.data || {});
  }
  /** أسماء ملفات الصور تكشف الإجابة (jp.svg)، فتصل للاعبين باسم مشفّر */
  mask(m) {
    if (!m?.src || m.src.startsWith('media/u/')) return m;
    const t = crypto.createHmac('sha256', this.key).update(m.src).digest('hex').slice(0, 20) + path.extname(m.src);
    this.files.set(t, m.src);
    return { ...m, src: 'media/x/' + t };
  }
  live() {
    const day = today();
    if (this._live?.day === day) return this._live;
    const cats = this.cats(),
      on = new Set(cats.filter(c => c.active).map(c => c.id));
    const all = this.questions();
    for (const q of all) this.mask(q.media); // حتى الموقوف: قد يكون مفتوحًا في مباراة شغّالة
    const qs = all.filter(q => q.status === 'approved' && on.has(q.cat) && !(q.recheck && q.recheck < day));
    // ما يصل للمتصفح: الفئات وأعداد الأسئلة فقط. لا نص سؤال ولا إجابة
    const n = {};
    for (const q of qs) {
      const k = [q.cat, q.type, q.level, q.opts?.length ? 1 : 0].join('|');
      n[k] = (n[k] || 0) + 1;
    }
    const map = new Map(qs.map(({ updatedAt, updatedBy, origin, verified, recheck, ...q }) => [q.id, { ...q, media: this.mask(q.media) }]));
    const json = JSON.stringify({
      version: 2,
      categories: cats,
      rules: this.rules(),
      total: qs.length,
      index: Object.entries(n).map(([k, c]) => {
        const [cat, type, level, opts] = k.split('|');
        return [cat, type, +level, +opts, c];
      }),
      media: [...new Set([...map.values()].map(q => q.media?.src).filter(s => s && !s.endsWith('.mp4')))].sort(),
    });
    return (this._live = { day, cats, map, json, etag: '"' + crypto.createHash('sha1').update(json).digest('base64url') + '"' });
  }
  saveQuestion(x, who, role) {
    const old = x.id && this.question(x.id),
      q = cleanQuestion({ ...x, origin: old?.origin || x.origin });
    if (old && x.updatedAt && old.updatedAt !== x.updatedAt)
      throw new Error(`عدّل ${old.updatedBy} هذا السؤال بعد ما فتحته. أغلقه وافتحه من جديد حتى لا يضيع تعديله`);
    if (!q.id) q.id = q.cat + '-' + crypto.randomBytes(5).toString('hex');
    const p = problems(q, this.cats());
    if (!q.q) throw new Error('نص السؤال ناقص');
    if (q.status === 'approved' && role !== 'owner') q.status = 'review';
    if (q.status === 'approved' && p.length) throw new Error('ما ينعتمد السؤال: ' + p.join('، '));
    if (!this.s.get('categories', q.cat)) throw new Error('الفئة غير موجودة');
    q.level = Math.min(5, Math.max(1, q.level));
    this.s.put('questions', fromQ({ ...q, updatedAt: Date.now(), updatedBy: who }));
    this.touch();
    return { ...this.question(q.id), problems: p };
  }
  setStatus(ids, status, who) {
    const done = [],
      bad = [];
    for (const id of ids) {
      const q = this.question(id);
      if (!q) continue;
      const p = status === 'approved' ? problems(q, this.cats()) : [];
      if (p.length) bad.push({ id, q: q.q, problems: p });
      else {
        this.s.put('questions', fromQ({ ...q, status, updatedAt: Date.now(), updatedBy: who }));
        done.push(id);
      }
    }
    this.touch();
    return { done, bad };
  }
  /** تغيير الفئة أو المستوى أو الوقت لعدة أسئلة معًا */
  bulk(ids, set, who) {
    const p = {}, done = []; // prettier-ignore
    if (set.cat !== undefined) { if (!this.s.get('categories', set.cat)) throw new Error('الفئة غير موجودة'); p.cat = set.cat; } // prettier-ignore
    if (set.level !== undefined) { if (![1, 2, 3, 4, 5].includes(+set.level)) throw new Error('المستوى من 1 إلى 5'); p.level = +set.level; } // prettier-ignore
    if (set.time !== undefined) p.time = +set.time ? Math.min(300, Math.max(5, Math.round(+set.time))) : null;
    if (!Object.keys(p).length) throw new Error('اختر ما تريد تغييره');
    for (const id of ids) { const q = this.question(id); if (q) { this.s.put('questions', fromQ({ ...q, ...p, updatedAt: Date.now(), updatedBy: who })); done.push(id); } } // prettier-ignore
    this.touch();
    return { done };
  }
  orderCats(ids) {
    const all = this.cats().map(c => c.id), L = [...new Set([...ids.filter(id => all.includes(id)), ...all])]; // prettier-ignore
    this.s.putMany(
      'categories',
      L.map((id, i) => ({ ...this.s.get('categories', id), ord: i })),
    );
    this.touch();
  }
  removeQuestion(id) {
    this.s.del('questions', id);
    this.touch();
  }
  saveCat(x) {
    const id = x.id && this.s.get('categories', x.id) ? x.id : 'c' + crypto.randomBytes(4).toString('hex'),
      old = this.s.get('categories', id) || { ord: this.s.m.categories.size, active: true, per_game: 5, icon: 'star', color: '#0B7A4B' };
    const name = String(x.name ?? old.name ?? '')
      .trim()
      .slice(0, 40);
    if (!name) throw new Error('اسم الفئة ناقص');
    if (this.s.all('categories').some(c => c.id !== id && normalize(c.name) === normalize(name))) throw new Error('فيه فئة بنفس الاسم');
    this.s.put('categories', {
      id,
      name,
      descr: String(x.desc ?? old.descr ?? '').slice(0, 120),
      icon: /^[a-z-]{2,40}$/.test(x.icon || '') ? x.icon : old.icon,
      color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : old.color,
      image: x.image === null ? null : /^media\/u\/[\w.-]+$/.test(x.image || '') ? x.image : old.image,
      active: x.active ?? old.active,
      ord: Number.isFinite(+x.order) ? Math.round(+x.order) : old.ord,
      per_game: Math.min(5, Math.max(1, Math.round(+x.perGame) || old.per_game || 5)),
    });
    this.touch();
    return toC(this.s.get('categories', id));
  }
  removeCat(id) {
    const n = this.questions().filter(q => q.cat === id).length;
    if (n) throw new Error(`الفئة فيها ${n} سؤال. انقلها أو احذفها أول، أو أوقف الفئة`);
    this.s.del('categories', id);
    this.touch();
  }
  saveRules(r) {
    const c = cleanRules(r);
    this.s.put('rules', { id: 'default', data: c, updated_at: Date.now() });
    this.touch();
    return c;
  }
  duplicates(min = 0.72) {
    const L = this.questions(),
      g = L.map(q => trigrams(q.q)),
      out = [];
    for (let i = 0; i < L.length; i++)
      for (let j = i + 1; j < L.length; j++) {
        if (L[i].type !== L[j].type && normalize(L[i].a) !== normalize(L[j].a)) continue;
        const same = normalize(L[i].a) === normalize(L[j].a);
        const media = JSON.stringify(L[i].media) !== JSON.stringify(L[j].media) || JSON.stringify(L[i].data) !== JSON.stringify(L[j].data);
        if (media && L[i].type === L[j].type) continue;
        const s = similarity(g[i], g[j]);
        if (s >= (same ? min : 0.9)) out.push({ a: L[i], b: L[j], score: Math.round(s * 100) });
      }
    return out.sort((x, y) => y.score - x.score).slice(0, 100);
  }
  similar(text, answer, skip) {
    const g = trigrams(text);
    return this.questions()
      .filter(q => q.id !== skip)
      .map(q => ({
        id: q.id,
        q: q.q,
        a: q.a,
        score: Math.round((similarity(g, trigrams(q.q)) + (answer && normalize(q.a) === normalize(answer) ? 0.12 : 0)) * 100),
      }))
      .filter(x => x.score >= 60)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }
}
