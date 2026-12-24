// نسخ احتياطية تلقائية ويدوية، واستعادة تتحقق من كل سطر قبل إدخاله
import zlib from 'node:zlib';
import { cleanQuestion } from '../public/shared/validate.js';
import { cleanRules } from '../public/shared/config.js';
const DAY = 864e5, KEEP = { daily: 14, before: 10, manual: 10 }; // prettier-ignore
const isId = v => typeof v === 'string' && /^[\w.-]{1,60}$/.test(v);

export class Backups {
  constructor(store, content, log) {
    Object.assign(this, { store, content, log });
  }
  data() {
    const s = this.store;
    return { app: 'fasfas', v: 2, at: Date.now(), categories: s.all('categories'), questions: s.all('questions'), rules: [{ id: 'default', data: this.content.rules() }], matches: s.all('matches'), tournaments: s.all('tournaments'), bank: s.get('meta', 'bank')?.value }; // prettier-ignore
  }
  /** نسخة كاملة للتنزيل، مع ملفات الوسائط المرفوعة إذا كان حجمها معقولًا */
  async full(maxMedia = 25e6) {
    const d = this.data(), list = this.store.all('media'); // prettier-ignore
    const size = list.reduce((n, m) => n + (m.size || 0), 0);
    if (size > maxMedia) return { ...d, mediaSkipped: list.length };
    d.media = [];
    for (const m of list) {
      const x = await this.store.getMedia(m.id);
      if (x) d.media.push({ ...m, bytes: x.bytes.toString('base64') });
    }
    return d;
  }
  async make(kind = 'manual', note = '') {
    const d = this.data(), at = Date.now(), id = `${kind}-${new Date(at).toISOString().slice(0, 19).replace(/\D/g, '')}-${Math.random().toString(36).slice(2, 6)}`; // prettier-ignore
    await this.store.addBackup(
      { id, at, kind, info: { note, questions: d.questions.length, categories: d.categories.length, matches: d.matches.length } },
      zlib.gzipSync(JSON.stringify(d)),
    );
    const old = (await this.store.listBackups()).filter(b => b.kind === kind).slice(KEEP[kind] || 10);
    for (const b of old) await this.store.delBackup(b.id);
    return id;
  }
  /** نسخة يومية: تُفحص كل ساعة وعند الإقلاع، لأن الخادم المجاني ينام */
  async daily() {
    if (!this.store.ready) return;
    try {
      const last = (await this.store.listBackups()).find(b => b.kind === 'daily');
      if (!last || Date.now() - last.at > DAY) await this.make('daily');
    } catch (e) {
      this.log(e);
    }
  }
  async restoreSaved(id) {
    const b = await this.store.getBackup(id);
    if (!b) throw new Error('النسخة غير موجودة');
    return this.restore(JSON.parse(zlib.gunzipSync(b).toString('utf8')));
  }
  async restore(d) {
    if (d?.app !== 'fasfas' || !Array.isArray(d.questions) || !Array.isArray(d.categories)) throw new Error('هذا ليس ملف نسخة احتياطية من اللعبة');
    await this.make('before', 'قبل الاستعادة');
    const s = this.store, out = { questions: 0, categories: 0, matches: 0, media: 0, skipped: 0 }; // prettier-ignore
    for (const m of Array.isArray(d.media) ? d.media : []) {
      if (!isId(m?.id) || typeof m.bytes !== 'string' || s.get('media', m.id)) continue;
      await s.putMedia({ ...m, size: Buffer.byteLength(m.bytes, 'base64') }, Buffer.from(m.bytes, 'base64'));
      out.media++;
    }
    const cats = d.categories.filter(c => isId(c?.id) && String(c.name || '').trim());
    s.putMany('categories', cats.map(c => ({ ...c, name: String(c.name).slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#0B7A4B', icon: /^[a-z-]{2,40}$/.test(c.icon || '') ? c.icon : 'star', ord: Math.round(+c.ord) || 0, per_game: Math.min(5, Math.max(1, Math.round(+c.per_game) || 5)), active: c.active !== false }))); // prettier-ignore
    out.categories = cats.length;
    const good = [];
    for (const r of d.questions) {
      const q = r && isId(r.id) && cleanQuestion({ ...r, sourceUrl: r.source_url ?? r.sourceUrl });
      if (!q || !q.q || !s.get('categories', q.cat)) { out.skipped++; continue; } // prettier-ignore
      good.push({
        ...q,
        id: r.id,
        level: Math.min(5, Math.max(1, q.level)),
        source_url: q.sourceUrl,
        updated_by: String(r.updated_by || 'استعادة').slice(0, 30),
        updated_at: Number(r.updated_at) || Date.now(),
      });
    }
    s.putMany('questions', good);
    out.questions = good.length;
    for (const r of d.rules || []) if (r?.id === 'default') s.put('rules', { id: 'default', data: cleanRules(r.data), updated_at: Date.now() });
    const ms = (d.matches || []).filter(
      m => isId(m?.id) && Array.isArray(m.teams) && ['classic', 'party', 'quick'].includes(m.mode) && ['local', 'online'].includes(m.source),
    );
    s.putMany('matches', ms);
    out.matches = ms.length;
    s.putMany(
      'tournaments',
      (d.tournaments || []).filter(t => isId(t?.id) && Array.isArray(t.data?.teams)),
    );
    this.content.touch();
    return out;
  }
}
