// كل ما يخص القواعد الافتراضية وأسماء الأنواع. القيم قابلة للتعديل من لوحة الإدارة.
export const APP = { name: 'فصفص', tagline: 'فكك السؤال، وخل القشر للخصم' };

export const TYPES = {
  text: { name: 'سؤال مباشر', icon: 'chat-text', auto: true, steal: true, how: 'جاوبوا قبل ما ينتهي الوقت.' },
  mc: { name: 'اختيار من متعدد', icon: 'list-checks', auto: true, steal: true, how: 'اختاروا إجابة وحدة من الخيارات.' },
  tf: { name: 'صح أو خطأ', icon: 'check-square', auto: true, steal: false, how: 'المعلومة صح ولا خطأ؟' },
  image: { name: 'سؤال صورة', icon: 'image', auto: true, steal: true, how: 'شوفوا الصورة وجاوبوا.' },
  person: { name: 'شخصية من صورة', icon: 'identification-card', auto: true, steal: true, how: 'اعرفوا الشخصية من الصورة.' },
  audio: { name: 'سؤال صوتي', icon: 'speaker-high', auto: true, steal: true, sound: true, how: 'اسمعوا المقطع وجاوبوا.' },
  song: { name: 'اعرف اللحن', icon: 'music-notes', auto: true, steal: true, sound: true, how: 'اسمعوا اللحن واعرفوا اسمه.' },
  video: { name: 'سؤال فيديو', icon: 'video', auto: true, steal: true, how: 'ركّزوا في المقطع، ثم جاوبوا.' },
  mime: { name: 'تمثيل صامت', icon: 'mask-happy', auto: false, steal: false, ready: true, how: 'واحد يمثّل بدون كلام، وفريقه يخمّن.' },
  who: { name: 'خمّن الشخصية', icon: 'detective', auto: true, steal: true, how: 'من هو صاحب هذا الوصف؟' },
  riddle: { name: 'لغز', icon: 'puzzle-piece', auto: true, steal: true, how: 'فكّوا اللغز.' },
  order: { name: 'رتّبها', icon: 'sort-ascending', auto: true, steal: false, how: 'اضغطوا العناصر بالترتيب الصحيح.' },
  diff: { name: 'اكتشف الاختلافات', icon: 'images', auto: true, steal: false, how: 'اضغطوا على كل اختلاف في أي من الصورتين.' },
  speed: { name: 'لقطة عين', icon: 'eye', auto: true, steal: false, how: 'اضغطوا على العنصر المختلف بأسرع وقت.' },
  memory: { name: 'تحدي الذاكرة', icon: 'brain', auto: true, steal: true, how: 'احفظوا اللي تشوفونه، بعدها يجيكم السؤال.' },
  hints: { name: 'تلميحات متدرجة', icon: 'stairs', auto: true, steal: true, how: 'كل تلميح إضافي يقلل النقاط.' },
  team: { name: 'تحدي الفريق', icon: 'users-three', auto: false, steal: false, ready: true, how: 'كل الفريق يشارك، وكل إجابة صحيحة تنحسب.' },
};
export const CHOICE = new Set(['mc', 'tf']);
export const JUDGED = new Set(['mime', 'team']);

export const LIFELINES = {
  swap: { name: 'سكب', icon: 'arrows-clockwise', side: 'own', desc: 'سؤال ثاني من نفس الفئة ونفس النقاط.' },
  google: { name: 'قوقلها', icon: 'magnifying-glass', side: 'own', desc: 'ابحثوا في الإنترنت خلال 30 ثانية.' },
  planY: { name: 'الخطة ي', icon: 'shuffle', side: 'own', desc: 'مفاجأة عشوائية: ممكن لكم وممكن عليكم.' },
  pass: { name: 'خذوه ما نبغاه', icon: 'gift', side: 'own', desc: 'السؤال يروح للخصم، ولو ما جاوب تنخصم عليه.' },
  double: { name: 'دبلها', icon: 'coins', side: 'own', desc: 'نقاط مضاعفة إذا جاوبتوا صح.' },
  lock: { name: 'قفل عليه', icon: 'lock-key', side: 'other', desc: 'امنعوا الخصم من وسائله في هذا السؤال.' },
};

export const PLANY = {
  time_plus: { good: true, name: 'وقت إضافي', text: 'زاد لكم الوقت' },
  first_letter: { good: true, name: 'أول حرف', text: 'انكشف أول حرف من الإجابة' },
  remove2: { good: true, name: 'حذف خيارين', text: 'انحذف خياران خطأ' },
  extra_try: { good: true, name: 'محاولة ثانية', text: 'لو غلطتوا، لكم محاولة ثانية' },
  bonus: { good: true, name: 'نقاط زيادة', text: 'إضافة على قيمة السؤال إذا جاوبتوا صح' },
  steal_points: { good: true, name: 'خطف نقاط', text: 'أخذتوا نقاط من المتصدر بين خصومكم' },
  time_half: { good: false, name: 'نص الوقت', text: 'انقص وقتكم إلى النصف' },
  value_half: { good: false, name: 'نص النقاط', text: 'صارت قيمة السؤال النصف' },
  lose_points: { good: false, name: 'خصم', text: 'انخصمت منكم نقاط' },
  gift: { good: false, name: 'هدية للخصم', text: 'انضافت نقاط للخصم' },
};

export const DEFAULT_RULES = {
  values: [100, 200, 300, 400, 500],
  rounds: 0, // 0 = حتى تنتهي اللوحة
  time: 20, // ثواني الإجابة. قصيرة عمدًا حتى ما يلحق أحد يصوّر السؤال ويبحث عنه
  choiceTime: 10, // الأسئلة اللي خياراتها ظاهرة
  timeByType: { mime: 90, team: 60, diff: 60, speed: 20, order: 30, hints: 40, riddle: 30, video: 30 },
  steal: true,
  stealTime: 10,
  stealFactor: 0.5,
  wrongPenalty: 0, // نسبة من قيمة السؤال تخصم عند الخطأ
  allowNegative: false,
  typedTries: 3,
  hintCost: 0.2,
  memoryShow: 8,
  revealTime: 7,
  lifelines: { swap: 1, google: 1, planY: 1, pass: 1, double: 1, lock: 1 },
  lifelinesPerQuestion: 2,
  googleTime: 30,
  googleOnly: true, // البحث في الإنترنت ممنوع إلا مع «قوقلها»
  doubleWithin: 0, // 0 = في أي وقت قبل الإجابة، وإلا خلال أول كم ثانية
  doubleFactor: 2,
  passPenalty: 1, // نسبة الخصم على من استلم السؤال ولم يجب
  passTurnBack: true, // الدور التالي لصاحب «خذوه» إذا أخطأ الخصم
  planY: Object.fromEntries(Object.keys(PLANY).map(k => [k, true])),
  planYAmount: { time: 20, bonus: 100, steal: 100, lose: 50, gift: 50 },
  tie: 'break', // break = سؤال فاصل، allow = السماح بالتعادل
  quick: { questions: 10, time: 10, points: 100, speedBonus: 50 },
  party: { minutes: 20, surpriseEvery: 5 },
};

export const SEGMENTS = {
  fast: { name: 'تحديات سريعة', types: ['speed', 'diff', 'video'] },
  who: { name: 'تخمين الشخصيات', types: ['who', 'person', 'hints'] },
  image: { name: 'أسئلة الصور', types: ['image'] },
  sound: { name: 'الأغاني والأصوات', types: ['song', 'audio'] },
  mime: { name: 'التمثيل', types: ['mime'] },
  wit: { name: 'سرعة البديهة', types: ['team', 'riddle', 'tf'] },
  mem: { name: 'تحديات الذاكرة', types: ['memory', 'order'] },
  surprise: { name: 'أسئلة المفاجآت', types: ['text', 'mc'] },
};

export const TEAM_COLORS = ['#1F62E0', '#D92B2B', '#0B8A4F', '#7A35D9', '#C2185B', '#00798C', '#B85C00', '#3D4451'];

export function mergeRules(over) {
  const out = structuredClone(DEFAULT_RULES);
  const deep = (a, b) => {
    for (const k of Object.keys(b || {})) {
      const obj = a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]);
      if (k === '__proto__' || k === 'constructor' || b[k] === undefined) continue;
      if (!Object.hasOwn(a, k) && a !== out.timeByType) continue; // مفتاح لا نعرفه لا يُخزَّن ولا يُبث
      if (obj) b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && deep(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  };
  return deep(out, over);
}

const clamp = (v, lo, hi, d) => {
  v = Number(v);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
};
/** يضبط أي قواعد واردة ضمن حدود آمنة */
export function cleanRules(input) {
  const D = DEFAULT_RULES,
    r = mergeRules(input && typeof input === 'object' ? input : {});
  r.values = (Array.isArray(r.values) ? r.values : D.values).slice(0, 5).map((v, i) => Math.round(clamp(v, 10, 5000, D.values[i])));
  while (r.values.length < 5) r.values.push(D.values[r.values.length]);
  r.rounds = Math.round(clamp(r.rounds, 0, 30, 0));
  r.time = Math.round(clamp(r.time, 5, 300, D.time));
  r.choiceTime = Math.round(clamp(r.choiceTime, 5, 300, D.choiceTime));
  for (const k of Object.keys(r.timeByType)) {
    if (!TYPES[k]) delete r.timeByType[k];
    else r.timeByType[k] = Math.round(clamp(r.timeByType[k], 5, 300, 60));
  }
  r.stealTime = Math.round(clamp(r.stealTime, 5, 120, D.stealTime));
  r.stealFactor = clamp(r.stealFactor, 0, 1, 0.5);
  r.wrongPenalty = clamp(r.wrongPenalty, 0, 1, 0);
  r.typedTries = Math.round(clamp(r.typedTries, 1, 10, 3));
  r.hintCost = clamp(r.hintCost, 0, 0.4, 0.2);
  r.memoryShow = Math.round(clamp(r.memoryShow, 3, 60, 8));
  r.revealTime = Math.round(clamp(r.revealTime, 3, 60, 7));
  for (const k of Object.keys(LIFELINES)) r.lifelines[k] = Math.round(clamp(r.lifelines[k], 0, 9, 1));
  r.lifelinesPerQuestion = Math.round(clamp(r.lifelinesPerQuestion, 1, 6, 2));
  r.googleTime = Math.round(clamp(r.googleTime, 5, 180, 30));
  r.doubleWithin = Math.round(clamp(r.doubleWithin, 0, 120, 0));
  r.doubleFactor = clamp(r.doubleFactor, 1.5, 5, 2);
  r.passPenalty = clamp(r.passPenalty, 0, 1, 1);
  for (const k of Object.keys(r.planYAmount)) r.planYAmount[k] = Math.round(clamp(r.planYAmount[k], 0, 1000, D.planYAmount[k] ?? 50));
  for (const k of ['steal', 'allowNegative', 'googleOnly', 'passTurnBack']) r[k] = !!r[k];
  r.tie = r.tie === 'allow' ? 'allow' : 'break';
  r.quick.questions = Math.round(clamp(r.quick.questions, 2, 40, 10));
  r.quick.time = Math.round(clamp(r.quick.time, 5, 60, D.quick.time));
  r.quick.points = Math.round(clamp(r.quick.points, 10, 1000, 100));
  r.quick.speedBonus = Math.round(clamp(r.quick.speedBonus, 0, 1000, 50));
  r.party.minutes = Math.round(clamp(r.party.minutes, 3, 180, 20));
  r.party.surpriseEvery = Math.round(clamp(r.party.surpriseEvery, 0, 20, 5));
  return r;
}
