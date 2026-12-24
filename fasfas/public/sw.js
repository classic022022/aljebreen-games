// يخزّن ملفات اللعبة للعمل بدون إنترنت. الشبكة أولًا للملفات المتغيرة، والمخزن أولًا للوسائط.
const V = 'fasfas-3';
const CORE = [
  './',
  'style.css',
  'app.js',
  'bank.json',
  'manifest.webmanifest',
  'vendor/preact.js',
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
self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(V)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', e =>
  e.waitUntil(
    caches
      .keys()
      .then(k => Promise.all(k.filter(x => x.startsWith('fasfas-') && x !== V).map(x => caches.delete(x))))
      .then(() => self.clients.claim())
      .then(media),
  ),
);
const media = async () => {
  try {
    const c = await caches.open(V),
      b = await (await c.match('bank.json')).json();
    for (const s of new Set(b.questions.map(q => q.media?.src).filter(s => s && !s.includes('/video/'))))
      if (!(await c.match(s))) {
        const r = await fetch(s);
        if (r.ok && r.status === 200) await c.put(s, r);
      }
  } catch {}
};
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== 'GET' ||
    u.origin !== location.origin ||
    /\/(api|socket\.io)\//.test(u.pathname) ||
    /admin/.test(u.pathname) ||
    e.request.headers.has('range')
  )
    return;
  const isMedia = /\/(media|fonts|icons)\//.test(u.pathname),
    key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(
    (async () => {
      const c = await caches.open(V),
        hit = await c.match(key, { ignoreSearch: true });
      if (isMedia && hit) return hit;
      try {
        const r = await fetch(e.request);
        if (r.ok && r.status === 200) c.put(key, r.clone());
        return r;
      } catch (err) {
        if (hit) return hit;
        throw err;
      }
    })(),
  );
});
