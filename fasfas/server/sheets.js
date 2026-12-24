// استيراد وتصدير بنك الأسئلة (Excel وCSV)
import Excel from 'exceljs';
import { TYPES } from '../public/shared/config.js';
import { STATUS, cleanQuestion, problems } from '../public/shared/validate.js';
import { trigrams, similarity, normalize } from '../public/shared/text.js';
const COLS = [
  ['id', 'المعرف', 14],
  ['cat', 'الفئة', 18],
  ['type', 'النوع', 18],
  ['level', 'المستوى', 9],
  ['q', 'السؤال', 60],
  ['a', 'الإجابة', 26],
  ['alts', 'إجابات بديلة', 30],
  ['opts', 'خيارات خاطئة', 34],
  ['hints', 'التلميحات', 40],
  ['time', 'الوقت', 8],
  ['note', 'ملاحظة', 24],
  ['media', 'الوسائط', 28],
  ['data', 'بيانات التحدي', 30],
  ['source', 'المصدر', 30],
  ['sourceUrl', 'رابط المصدر', 36],
  ['verified', 'آخر تحقق', 13],
  ['recheck', 'إعادة التحقق', 13],
  ['status', 'الحالة', 10],
];
const SEP = ' ؛ ',
  inv = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v.name || v, k])),
  T = inv(TYPES),
  S = inv(STATUS);
const media = m => (!m ? '' : m.kind === 'symbols' ? 'symbols:' + m.items.join(' ') : m.kind + ':' + m.src),
  safe = v => (typeof v === 'string' && /^[=+\-@\t]/.test(v) ? "'" + v : v);
const row = (q, cats) => ({
  ...q,
  cat: cats.find(c => c.id === q.cat)?.name || q.cat,
  type: TYPES[q.type]?.name || q.type,
  status: STATUS[q.status],
  alts: (q.alts || []).join(SEP),
  opts: (q.opts || []).join(SEP),
  hints: (q.hints || []).join(SEP),
  media: media(q.media),
  data: q.data ? JSON.stringify(q.data) : '',
});
export async function toXlsx(qs, cats) {
  const wb = new Excel.Workbook(),
    ws = wb.addWorksheet('الأسئلة', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map(([key, header, width]) => ({ key, header, width }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B6B43' } };
  qs.forEach(q => {
    const r = row(q, cats);
    for (const k in r) r[k] = safe(r[k]);
    ws.addRow(r);
  });
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLS.length } };
  const n = Math.max(500, qs.length + 200),
    list = (c, a) => ws.dataValidations.add(`${c}2:${c}${n}`, { type: 'list', allowBlank: true, formulae: [a] });
  const L = wb.addWorksheet('القوائم', { state: 'hidden' });
  cats.forEach((c, i) => (L.getCell(i + 1, 1).value = c.name));
  Object.values(TYPES).forEach((t, i) => (L.getCell(i + 1, 2).value = t.name));
  Object.values(STATUS).forEach((t, i) => (L.getCell(i + 1, 3).value = t));
  list('B', `القوائم!$A$1:$A$${cats.length}`);
  list('C', `القوائم!$B$1:$B$${Object.keys(TYPES).length}`);
  list('R', 'القوائم!$C$1:$C$4');
  const h = wb.addWorksheet('تعليمات', { views: [{ rightToLeft: true }] });
  h.getColumn(1).width = 100;
  [
    'اترك «المعرف» فارغًا للسؤال الجديد. إذا كتبت معرفًا موجودًا يتحدّث السؤال نفسه.',
    'افصل بين الإجابات البديلة والخيارات والتلميحات بفاصلة منقوطة عربية (؛).',
    'المستوى من 1 (الأسهل، 100 نقطة) إلى 5 (الأصعب، 500 نقطة).',
    'كل الأسئلة المستوردة تدخل بحالة «مراجعة» ولا تظهر في اللعب إلا بعد اعتمادها.',
    'السؤال المعلوماتي يحتاج مصدرًا وتاريخ تحقق (مثال: 2026-12-24) حتى يقبل الاعتماد.',
    'المعلومة المتغيرة: اكتب تاريخ «إعادة التحقق»، وبعده يتوقف السؤال تلقائيًا حتى تراجعه.',
    'الوسائط: ارفع الملف من لوحة الإدارة ثم الصق رابطه هنا، مثال image:media/u/abc.webp',
  ].forEach(t => h.addRow([t]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const esc = v => {
  v = String(safe(v ?? ''));
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
};
const MODE = { classic: 'لوحة الفئات', party: 'جلسة', quick: 'سريعة' };
export const matchesCsv = rows =>
  '\ufeff' +
  ['التاريخ,الوضع,النوع,المدة بالدقائق,عدد الأسئلة,الفائز,الفرق والنقاط']
    .concat(
      rows.map(m =>
        [
          new Date(m.at).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }),
          MODE[m.mode],
          m.source === 'online' ? 'أونلاين' : 'جهاز واحد',
          Math.round(m.ms / 6e3) / 10,
          m.count,
          m.teams.find(t => t.id === m.winner)?.name || 'تعادل',
          m.teams.map(t => `${t.name} ${t.score}`).join('، '),
        ]
          .map(esc)
          .join(','),
      ),
    )
    .join('\r\n');
export const toCsv = (qs, cats) =>
  '\ufeff' +
  [
    COLS.map(c => c[1]).join(','),
    ...qs.map(q => {
      const r = row(q, cats);
      return COLS.map(c => esc(r[c[0]])).join(',');
    }),
  ].join('\r\n');
function parseCsv(t) {
  t = t.replace(/^\ufeff/, '');
  const head = t.slice(0, t.indexOf('\n') + 1 || t.length),
    D = (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ',';
  const out = [];
  let r = [],
    f = '',
    q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === D) {
      r.push(f);
      f = '';
    } else if (c === '\n') {
      r.push(f.replace(/\r$/, ''));
      out.push(r);
      r = [];
      f = '';
    } else f += c;
  }
  if (f || r.length) {
    r.push(f);
    out.push(r);
  }
  return out;
}
export async function parse(buf, content) {
  let rows;
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const wb = new Excel.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets.find(w => w.name === 'الأسئلة') || wb.worksheets[0];
    rows = [];
    ws.eachRow(r => {
      const v = [];
      for (let i = 1; i <= ws.columnCount; i++) {
        let c = r.getCell(i).value;
        if (c instanceof Date) c = c.toISOString().slice(0, 10);
        else if (c && typeof c === 'object')
          c = c.richText
            ? c.richText.map(x => x.text).join('')
            : c.text?.richText
              ? c.text.richText.map(x => x.text).join('')
              : (c.text ?? c.result ?? '');
        v.push(c == null ? '' : String(c));
      }
      rows.push(v);
    });
  } else rows = parseCsv(buf.toString('utf8'));
  if (rows.length > 5001) throw new Error('الحد 5000 سؤال في الملف الواحد');
  const head = (rows.shift() || []).map(h => normalize(h)),
    at = {};
  COLS.forEach(([k, h]) => {
    const i = head.findIndex(x => x === normalize(h) || x === k.toLowerCase());
    if (i >= 0) at[k] = i;
  });
  for (const k of ['cat', 'q', 'a']) if (at[k] == null) throw new Error(`العمود «${COLS.find(c => c[0] === k)[1]}» غير موجود في الملف`);
  const cats = content.cats(),
    exist = content.questions(),
    g = new Map(exist.map(q => [q.id, trigrams(q.q)])),
    out = [],
    seen = [],
    list = v =>
      String(v || '')
        .split(/\s*[؛;|]\s*/)
        .filter(Boolean);
  rows.forEach((r, i) => {
    if (!r.some(x => String(x).trim())) return;
    const v = k =>
        at[k] == null
          ? ''
          : String(r[at[k]] ?? '')
              .trim()
              .replace(/^'(?=[=+\-@])/, ''),
      e = [];
    const cat = cats.find(c => c.id === v('cat') || normalize(c.name) === normalize(v('cat')));
    if (!cat) e.push(`الفئة «${v('cat')}» غير معروفة`);
    let type = T[v('type')] || (TYPES[v('type')] ? v('type') : null);
    if (!type) {
      if (v('type')) e.push(`النوع «${v('type')}» غير معروف`);
      type = list(v('opts')).length ? 'mc' : 'text';
    }
    let data = null;
    if (v('data'))
      try {
        data = JSON.parse(v('data'));
      } catch {
        e.push('بيانات التحدي غير صحيحة');
      }
    const mm = /^(image|map|audio|video|symbols):(.+)$/.exec(v('media'));
    if (v('media') && !mm) e.push('صيغة الوسائط غير صحيحة');
    const q = cleanQuestion({
      id: v('id') || null,
      cat: cat?.id,
      type,
      level: v('level') || 1,
      q: v('q'),
      a: v('a'),
      alts: list(v('alts')),
      opts: list(v('opts')),
      hints: list(v('hints')),
      time: v('time'),
      note: v('note'),
      data,
      media: mm && (mm[1] === 'symbols' ? { kind: 'symbols', items: mm[2].split(' ') } : { kind: mm[1], src: mm[2] }),
      source: v('source'),
      sourceUrl: v('sourceUrl'),
      verified: v('verified'),
      recheck: v('recheck'),
      status: 'review',
      origin: 'import',
    });
    if (!(+v('level') >= 1 && +v('level') <= 5) && v('level')) e.push('المستوى من 1 إلى 5');
    if (!q.q) e.push('نص السؤال ناقص');
    if (!q.a) e.push('الإجابة ناقصة');
    const upd = q.id && exist.some(x => x.id === q.id);
    let dup = null;
    if (q.q && !upd && !q.media && !q.data) {
      const t = trigrams(q.q);
      for (const x of exist)
        if (similarity(t, g.get(x.id)) > 0.85) {
          dup = x.q;
          break;
        }
      if (!dup)
        for (const s of seen)
          if (similarity(t, s.t) > 0.85) {
            dup = s.q;
            break;
          }
      seen.push({ t, q: q.q });
    }
    out.push({ row: i + 2, q, errors: e, dup, update: !!upd, warn: e.length ? [] : problems({ ...q, status: 'approved' }, cats) });
  });
  return out;
}
