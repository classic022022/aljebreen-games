// تطبيع العربية ومطابقة الإجابات المكتوبة
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩',
  FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const NUM_WORDS = {
  واحد: 1,
  اثنان: 2,
  اثنين: 2,
  ثنين: 2,
  ثلاثه: 3,
  ثلاث: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  ثمانيه: 8,
  ثمان: 8,
  ثماني: 8,
  تسعه: 9,
  تسع: 9,
  عشره: 10,
  عشر: 10,
};

export function normalize(s) {
  let t = String(s ?? '')
    .toLowerCase()
    .replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d))
    .replace(/[۰-۹]/g, d => FA_DIGITS.indexOf(d))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ء/g, '')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/گ/g, 'ك')
    .replace(/ڤ/g, 'ف')
    .replace(/پ/g, 'ب')
    .replace(/چ/g, 'ج')
    .replace(/ظ/g, 'ض')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  t = t
    .split(' ')
    .map(w => {
      if (/^(وال|بال|لل)/.test(w) && w.length > 5) w = w.replace(/^(وال|بال|لل)/, '');
      else if (w.startsWith('ال') && w.length > 3) w = w.slice(2);
      return NUM_WORDS[w] ?? w;
    })
    .join(' ');
  return t;
}

export function distance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** هل تطابق الإجابة المكتوبة الإجابة الصحيحة أو أحد بدائلها؟ يتسامح مع خطأ إملائي بسيط في الكلمات الطويلة فقط */
export function matches(input, answer, alts = []) {
  const x = normalize(input);
  if (!x) return false;
  const fillers = /^(هو|هي|انه|انها|مدينه|دوله|نهر|جبل|بحر|سوره|لاعب|نادي|فريق|مسلسل|فلم|فيلم) /;
  for (const c of [answer, ...(alts || [])]) {
    const y = normalize(c);
    if (!y) continue;
    if (x === y || x.replace(/ /g, '') === y.replace(/ /g, '')) return true;
    if (x.replace(fillers, '') === y.replace(fillers, '')) return true;
    if (/\d/.test(y) || /\d/.test(x)) continue;
    const d = distance(x, y);
    if ((y.length >= 5 && d <= 1) || (y.length >= 10 && d <= 2)) return true;
  }
  return false;
}

/** تشابه نصّين بالمقاطع الثلاثية (0..1) لاكتشاف التكرار */
export function similarity(a, b) {
  const g = s => {
    const t = ' ' + normalize(s) + ' ',
      r = new Set();
    for (let i = 0; i < t.length - 2; i++) r.add(t.slice(i, i + 3));
    return r;
  };
  const A = a instanceof Set ? a : g(a),
    B = b instanceof Set ? b : g(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return (2 * n) / (A.size + B.size);
}
export const trigrams = s => {
  const t = ' ' + normalize(s) + ' ',
    r = new Set();
  for (let i = 0; i < t.length - 2; i++) r.add(t.slice(i, i + 3));
  return r;
};
