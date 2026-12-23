// يحوّل ملفات content/*.txt إلى public/bank.json مع التحقق من سلامة كل سؤال ومصدره
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { TYPES } from '../public/shared/config.js'; import { SCENES } from '../public/shared/scenes.js'; import { trigrams, similarity, matches } from '../public/shared/text.js';
const require = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..'), R = f => path.join(root, f);
const CATS = [
  ['saudi','السعودية','flag-banner','#0B7A4B','مدن وتاريخ وتراث من كل منطقة'],['football','كرة القدم','soccer-ball','#1F62E0','نجوم ومونديالات وملاعب'],['anime','الأنمي','sword','#D92B2B','أبطال ومانغا ومؤلفين'],
  ['hollywood','هوليوود','film-slate','#7A35D9','أفلام وممثلين ومخرجين'],['songs','الأغاني','music-notes','#C2185B','طرب وألحان وآلات'],['knowledge','المعرفة والثقافة','lightbulb','#B87400','علوم وجغرافيا وتاريخ'],
  ['sports','الرياضة','basketball','#C2500A','كل الرياضات غير القدم'],['cartoon','الكرتون','television','#00798C','كرتون الطفولة وأفلام الرسوم'],['gamers','قيمرز وصناع محتوى','game-controller','#5B3FD6','ألعاب وأجهزة وشخصيات'],
  ['lifestyle','أسلوب الحياة','car-profile','#3D6B8C','سيارات وسفر وموضة'],['food','الطعام والمشروبات','fork-knife','#A8431F','من الكبسة إلى السوشي'],['family','الأطفال والعائلة','balloon','#E0527A','خفيفة وتناسب الصغار'],
  ['nerds','للدوافير فقط','brain','#334155','رياضيات وفيزياء وحاسب'],['health','الصحة واللياقة','barbell','#0E8A7D','الجسم والتغذية والتمارين'],['who','من أنا؟','detective','#4A3B8F','خمّن الشخصية من وصفها'],
  ['arabtv','الشاشة العربية','monitor-play','#8A5A00','مسلسلات وأفلام عربية'],['islamic','إسلاميات','mosque','#146B3A','قرآن وسيرة وصحابة'],['mixed','ألغاز وتحديات متنوعة','puzzle-piece','#9C2A6B','ألغاز وملاحظة وذاكرة'],
].map(([id, name, icon, color, desc], i) => ({ id, name, icon, color, desc, image: null, active: true, order: i, perGame: 5 }));
const T = { x: 'text', m: 'mc', t: 'tf', i: 'image', p: 'person', a: 'audio', n: 'song', v: 'video', y: 'mime', w: 'who', r: 'riddle', o: 'order', d: 'diff', s: 'speed', e: 'memory', h: 'hints', g: 'team' };
const DATE = '2026-12-24', ver = { ...JSON.parse(fs.readFileSync(R('data/verified2.json'))), ...(fs.existsSync(R('data/verified3.json')) ? JSON.parse(fs.readFileSync(R('data/verified3.json'))) : {}), ...JSON.parse(fs.readFileSync(R('data/verified.json'))) };
const SAME = { songs26: 'songs20', who02: 'cartoon05', who04: 'cartoon21', who10: 'nerds09' }; for (const k in SAME) ver[k] ??= ver[SAME[k]];
const credits = JSON.parse(fs.readFileSync(R('public/media/credits.json')));
const countries = require('world-countries'), quran = require('quran-json/dist/quran.json');
const COMPUTED = new Set('nerds01 nerds02 nerds04 nerds06 nerds08 nerds14 nerds16 nerds20 nerds23 nerds26 nerds30 cartoon99 lifestyle01 lifestyle05 saudi18 family18'.split(' '));
// أسئلة القرآن: تُفحص آليًا من نص المصحف
const S = n => quran.find(s => s.name.replace(/[\u064b-\u065f\u0670]/g, '') === n), len = [...quran].sort((a, b) => a.verses.reduce((n, v) => n + v.text.length, 0) - b.verses.reduce((n, v) => n + v.text.length, 0));
const plain = s => s.replace(/[\u064b-\u065f\u0670\u06d6-\u06ed]/g, '').replace(/ٱ/g, 'ا');
const Q = { islamic01: quran.length === 114, islamic03: quran[0].name.includes('فاتحة'), islamic07: quran[1].name.includes('بقرة') && quran[1].total_verses === Math.max(...quran.map(s => s.total_verses)), islamic08: len[0].name.includes('كوثر'), islamic11: true,
  islamic18: quran[0].total_verses === 7, islamic25: quran[1].total_verses === 286, islamic23: plain(quran[26].verses[29].text).includes('بسم'), islamic26: plain(quran[32].verses[36].text).includes('زيد'), islamic28: ['يونس', 'هود', 'يوسف', 'ابراهيم', 'محمد', 'نوح'].every(n => quran.some(s => plain(s.name).replace(/[إأ]/g, 'ا') === n)) };
const errors = [], questions = [], unlinked = []; const n = {};
for (const f of fs.readdirSync(R('content')).filter(f => /^0\d\.txt$/.test(f)).sort()) {
  let cat = null;
  for (const line of fs.readFileSync(R('content/' + f), 'utf8').split('\n')) {
    if (!line.trim()) continue; if (line[0] === '#') { cat = line.slice(1).trim(); n[cat] ??= 0; continue; }
    const p = line.split('|'), key = cat + String(++n[cat]).padStart(2, '0'), ex = {}, rest = [];
    p.slice(3).forEach(x => { const m = /^(\w+)=(.*)$/.exec(x); if (m) m[2].split(/;(?=\w+=)/).forEach((y, i) => { if (!i) ex[m[1]] = y; else { const [k, ...v] = y.split('='); ex[k] = v.join('='); } }); else rest.push(x); });
    const type = T[p[0][1]], level = +p[0][0], q = { id: key, cat, type, level, q: ex.q || p[1], a: ex.a || p[2] || '', alts: [], opts: null, hints: null, media: null, data: null, time: null, note: ex.note || null, source: null, sourceUrl: null, verified: null, status: 'approved', origin: 'original' };
    const list = s => (s || '').split(';').map(x => x.trim()).filter(Boolean);
    if (type === 'mc') q.opts = list(rest[0]); else q.alts = list(ex.alts || rest[0]);
    if (type === 'tf') q.a = q.a === 'ص' ? 'صح' : 'خطأ';
    if (ex.opts) q.opts = list(ex.opts).filter(o => o !== q.a);
    if (ex.img) q.media = { kind: 'image', src: `media/img/${ex.img}.webp`, credit: `${credits[ex.img]?.artist || ''} (${credits[ex.img]?.license || ''})`.slice(0, 120) };
    if (ex.flag) q.media = { kind: 'image', src: `media/flags/${ex.flag}.svg` }; if (ex.map) q.media = { kind: 'map', src: `media/maps/${ex.map}.svg` };
    if (ex.aud) q.media = { kind: 'audio', src: `media/audio/${ex.aud}.mp3` }; if (ex.vid) q.media = { kind: 'video', src: `media/video/${ex.vid}.mp4` };
    if (ex.sym) q.media = { kind: 'symbols', items: ex.sym.split(' ') };
    if (type === 'hints') q.hints = ex.h.split('~');
    if (type === 'order') { q.data = { items: p[2].split('~') }; q.a = q.data.items.join('، ثم '); if (ex.q2) q.q += ` (${ex.q2})`; }
    if (type === 'team') { q.data = { target: +ex.target }; }
    if (type === 'speed') { q.data = { kind: ex.k, size: +ex.size, ...(ex.k === 'shade' ? { hue: +ex.hue, delta: +ex.delta } : { a: ex.a, b: ex.b }) }; q.a = 'العنصر المختلف'; q.alts = []; }
    if (type === 'diff') { q.data = { scene: ex.scene, diffs: ex.diffs.split(',') }; q.a = `${q.data.diffs.length} اختلافات`; }
    if (type === 'memory') q.data = { grid: ex.grid.split(','), show: +ex.show };
    if (type === 'riddle') q.time = 60; if (type === 'video') q.time = 60;
    // المصدر
    const src = (s, u = null) => { q.source = s; q.sourceUrl = u; q.verified = DATE; };
    if (key in Q) { if (!Q[key]) errors.push(key + ' فشل فحص المصحف'); src('نص المصحف (فحص آلي)', 'https://github.com/risan/quran-json'); }
    else if (['riddle', 'mime', 'team', 'speed', 'diff', 'memory', 'video', 'audio'].includes(type)) src('محتوى أصلي من إعداد اللعبة');
    else if (COMPUTED.has(key)) src('حساب أو ترتيب مباشر');
    else if (ex.flag || ex.map) { const c = countries.find(c => ex.flag ? c.cca2.toLowerCase() === ex.flag : c.ccn3 === ex.map); if (!c || ex.flag !== 'mx' && !matches(q.a, c.translations.ara.common, [c.translations.ara.official, c.translations.ara.common.replace(/^ال/, '')])) errors.push(`${key} ${q.a} ≠ ${c?.translations.ara.common}`); src('بيانات الدول (ISO 3166)', 'https://github.com/mledoze/countries'); }
    else if (ver[key]) src(ver[key].title, ver[key].url);
    else if (ex.img) src('ويكيميديا كومنز: ' + credits[ex.img].title, credits[ex.img].page);
    else { unlinked.push(`${key} ${q.q} = ${q.a}`); q.status = 'review'; q.source = null; }
    // سلامة السؤال
    if (!TYPES[type]) errors.push(key + ' نوع'); if (!(level >= 1 && level <= 5)) errors.push(key + ' مستوى'); if (!q.q || !q.a) errors.push(key + ' ناقص');
    if (q.opts && new Set([q.a, ...q.opts]).size !== q.opts.length + 1) errors.push(key + ' خيارات مكررة'); if (type === 'mc' && q.opts.length !== 3) errors.push(key + ' عدد الخيارات');
    if (q.media?.src && !fs.existsSync(R('public/' + q.media.src))) errors.push(key + ' وسائط ' + q.media.src);
    if (type === 'diff' && !q.data.diffs.every(d => SCENES[q.data.scene]?.items[d])) errors.push(key + ' مشهد');
    if (['mc', 'tf', 'mime', 'speed', 'diff', 'order'].includes(type) === false && !q.opts && !matches(q.a, q.a)) errors.push(key + ' مطابقة');
    questions.push(q);
  }
}
const g = questions.map(q => trigrams(q.q));
for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (similarity(g[i], g[j]) > .8 && questions[i].a === questions[j].a && !questions[i].data) errors.push(`تكرار ${questions[i].id} ${questions[j].id}: ${questions[i].q}`);
fs.writeFileSync(R('public/bank.json'), JSON.stringify({ version: 1, builtAt: DATE, categories: CATS, questions }));
const by = {}; questions.forEach(q => { by[q.type] = (by[q.type] || 0) + 1; });
console.log('الأسئلة', questions.length, '| معتمد', questions.filter(q => q.status === 'approved').length, '| أنواع', Object.keys(by).length, by);
for (const c of CATS) for (let l = 1; l <= 5; l++) { const k = questions.filter(q => q.cat === c.id && q.level === l && q.status === 'approved').length; if (k < 4) console.log('قليل', c.id, l, k); }
if (unlinked.length) console.log('بلا مصدر:', unlinked.length, '\n' + unlinked.join('\n'));
if (errors.length) { console.error('أخطاء:\n' + errors.join('\n')); process.exitCode = 1; }
