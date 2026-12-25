// يخزّن ملفات اللعبة كاملة، فتفتح فورًا حتى والخادم نايم أو بدون إنترنت.
// الخادم يستبدل رقم النسخة ببصمة الملفات: أي تعديل = نسخة جديدة كاملة، فلا تختلط ملفات نسختين.
const V = 'fasfas-dev';
const CORE = [
  './',
  'style.css',
  'app.js',
  'bank.json',
  'manifest.webmanifest',
  'vendor/preact.js',
  'vendor/socket.io.js',
  'ui/lib.js',
  'ui/icons.js',
  'ui/driver.js',
  'ui/play.js',
  'ui/setup.js',
  'ui/room.js',
  'ui/pages.js',
  'shared/config.js',
  'shared/engine.js',
  'shared/scenes.js',
  'shared/text.js',
  'shared/tournament.js',
  'fonts/lalezar-arabic-400-normal.woff2',
  'fonts/lalezar-latin-400-normal.woff2',
  'fonts/alexandria-arabic-wght-normal.woff2',
  'fonts/alexandria-latin-wght-normal.woff2',
  'icons/icon.svg',
];
const MEDIA = 'fasfas-media'; // الصور والأصوات أسماؤها ثابتة، فلا تُنزّل من جديد مع كل نسخة
self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(V)
      .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', e =>
  e.waitUntil(
    caches
      .keys()
      .then(k => Promise.all(k.filter(x => x.startsWith('fasfas-') && x !== V && x !== MEDIA).map(x => caches.delete(x))))
      .then(() => self.clients.claim())
      .then(media),
  ),
);
// صفحة «الخادم يصحى» ترجع مكان الصورة أحيانًا: لا تُحفظ ولا تُستعمل كأنها صورة
const page = r => /text\/html/.test(r.headers.get('content-type') || '');
const media = async () => {
  try {
    const c = await caches.open(MEDIA),
      b = await (await (await caches.open(V)).match('bank.json')).json();
    for (const s of new Set(b.questions.map(q => q.media?.src).filter(s => s && !s.includes('/video/')))) {
      const old = await c.match(s);
      if (old && !page(old)) continue;
      const r = await fetch(s);
      if (r.ok && r.status === 200 && !page(r)) await c.put(s, r);
    }
  } catch {}
};
const fresh = async (c, key, req, isMedia) => {
  const r = await fetch(req);
  if (r.ok && r.status === 200 && !(isMedia && page(r))) await c.put(key, r.clone());
  return r;
};
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== 'GET' ||
    u.origin !== location.origin ||
    /\/(api|socket\.io)\//.test(u.pathname) ||
    /admin|sw\.js/.test(u.pathname) ||
    e.request.headers.has('range')
  )
    return;
  const isMedia = /\/media\//.test(u.pathname),
    isBank = u.pathname.endsWith('/bank.json'),
    key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(
    (async () => {
      const c = await caches.open(isMedia ? MEDIA : V),
        hit = await c.match(key, { ignoreSearch: true });
      if (!hit || (isMedia && page(hit))) return fresh(c, key, e.request, isMedia);
      if (!isBank) return hit;
      // الأسئلة: الأحدث من الخادم إذا رد خلال ثانية تقريبًا، وإلا المحفوظة (ويتحدّث المخزن في الخلفية)
      const net = fresh(c, key, e.request).catch(() => hit);
      e.waitUntil(net);
      return Promise.race([net, new Promise(r => setTimeout(() => r(hit), 1200))]);
    })(),
  );
});
