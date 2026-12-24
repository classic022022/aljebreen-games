// شروط اعتماد السؤال: لا يُنشر سؤال ناقص أو بلا مصدر أو انتهت صلاحية معلومته
import { TYPES } from './config.js';
import { SCENES } from './scenes.js';
export const STATUS = { draft: 'مسودة', review: 'مراجعة', approved: 'معتمد', stopped: 'موقوف' };
export const ORIGINAL = new Set(['riddle', 'mime', 'team', 'speed', 'diff', 'memory']);
export const weakSource = q => /facebook|youtube|instagram|tiktok|ebay|reddit|brainly|blogspot/.test(q.sourceUrl || ''); // مصدر غير مرجعي: يستحق مراجعة أدق
const MEDIA = { image: ['image', 'map'], person: ['image', 'symbols'], audio: ['audio'], song: ['audio'], video: ['video'] };
export function problems(q, cats = null, today = new Date().toISOString().slice(0, 10)) {
  const e = [],
    s = v => typeof v === 'string' && v.trim();
  if (!TYPES[q.type]) return ['نوع السؤال غير معروف'];
  if (cats && !cats.some(c => c.id === q.cat)) e.push('الفئة غير موجودة');
  if (!s(q.q)) e.push('نص السؤال ناقص');
  if (!s(q.a)) e.push('الإجابة ناقصة');
  if (!(q.level >= 1 && q.level <= 5)) e.push('مستوى الصعوبة من 1 إلى 5');
  const o = q.opts || [];
  if (q.type === 'mc' && o.length < 2) e.push('الاختيار من متعدد يحتاج خيارين خاطئين على الأقل');
  if (new Set([q.a, ...o]).size !== o.length + 1) e.push('فيه خيارات مكررة أو تساوي الإجابة');
  if (q.type === 'tf' && !['صح', 'خطأ'].includes(q.a)) e.push('إجابة صح أو خطأ لازم تكون «صح» أو «خطأ»');
  if (MEDIA[q.type] && !(q.media && MEDIA[q.type].includes(q.media.kind) && (q.media.src || q.media.items?.length)))
    e.push('هذا النوع يحتاج ملف وسائط');
  if (q.type === 'hints' && !(q.hints?.filter(s).length >= 2)) e.push('تحتاج تلميحين على الأقل');
  if (q.type === 'order' && !(q.data?.items?.length >= 3)) e.push('الترتيب يحتاج 3 عناصر على الأقل');
  if (q.type === 'team' && !(q.data?.target >= 1)) e.push('حدد العدد المطلوب من الفريق');
  if (q.type === 'memory' && !(q.data?.grid?.length >= 3)) e.push('الذاكرة تحتاج 3 عناصر على الأقل');
  if (q.type === 'diff' && !(SCENES[q.data?.scene] && q.data.diffs?.length && q.data.diffs.every(d => SCENES[q.data.scene].items[d])))
    e.push('مشهد الاختلافات غير صحيح');
  if (q.type === 'speed' && !(q.data?.size >= 3 && q.data.size <= 10)) e.push('حجم الشبكة من 3 إلى 10');
  if (!ORIGINAL.has(q.type) && !s(q.source)) e.push('مصدر المعلومة ناقص');
  if (!ORIGINAL.has(q.type) && !q.verified) e.push('تاريخ آخر تحقق ناقص');
  if (q.sourceUrl && !/^https?:\/\//.test(q.sourceUrl)) e.push('رابط المصدر غير صحيح');
  if (q.recheck && q.recheck < today) e.push('المعلومة متغيرة وانتهى موعد التحقق منها');
  return e;
}
const str = (v, n) =>
    v == null
      ? null
      : String(v)
          .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
          .trim()
          .slice(0, n) || null,
  arr = (v, n, l = 160) =>
    Array.isArray(v)
      ? v
          .map(x => str(x, l))
          .filter(Boolean)
          .slice(0, n)
      : [];
/** تنظيف سؤال وارد من لوحة الإدارة أو ملف */
export function cleanQuestion(x) {
  const d = x.data && typeof x.data === 'object' ? x.data : null,
    m = x.media && typeof x.media === 'object' ? x.media : null;
  let data = null,
    media = null;
  if (d) {
    if (x.type === 'order') data = { items: arr(d.items, 8) };
    if (x.type === 'team') data = { target: Math.min(50, Math.max(1, +d.target || 1)) };
    if (x.type === 'memory') data = { grid: arr(d.grid, 16, 24), show: Math.min(60, Math.max(2, +d.show || 8)) };
    if (x.type === 'diff') data = { scene: str(d.scene, 20), diffs: arr(d.diffs, 12, 20) };
    if (x.type === 'speed')
      data =
        d.kind === 'char'
          ? { kind: 'char', size: +d.size || 6, a: str(d.a, 3), b: str(d.b, 3) }
          : { kind: 'shade', size: +d.size || 6, hue: +d.hue || 0, delta: +d.delta || 10 };
  }
  if (m) {
    if (m.kind === 'symbols') media = { kind: 'symbols', items: arr(m.items, 6, 12) };
    else if (['image', 'map', 'audio', 'video'].includes(m.kind) && /^media\/[\w./-]+$/.test(m.src || '') && !m.src.includes('..'))
      media = { kind: m.kind, src: m.src, ...(m.credit ? { credit: str(m.credit, 160) } : {}) };
  }
  return {
    id: str(x.id, 40),
    cat: str(x.cat, 40),
    type: x.type,
    level: Math.round(+x.level) || 1,
    q: str(x.q, 400) || '',
    a: str(x.a, 200) || '',
    alts: arr(x.alts, 20),
    opts: arr(x.opts, 7).length ? arr(x.opts, 7) : null,
    hints: arr(x.hints, 8).length ? arr(x.hints, 8) : null,
    media,
    data,
    time: x.time ? Math.min(300, Math.max(5, Math.round(+x.time) || 45)) : null,
    note: str(x.note, 300),
    source: str(x.source, 200),
    sourceUrl: str(x.sourceUrl, 500),
    verified: /^\d{4}-\d\d-\d\d$/.test(x.verified || '') ? x.verified : null,
    recheck: /^\d{4}-\d\d-\d\d$/.test(x.recheck || '') ? x.recheck : null,
    status: STATUS[x.status] ? x.status : 'draft',
    origin: str(x.origin, 20) || 'admin',
  };
}
