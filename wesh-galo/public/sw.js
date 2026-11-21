/* يخلي الصفحة تفتح بسرعة وتنثبت على الشاشة الرئيسية. الاتصال بالغرفة يحتاج إنترنت دائمًا. */
const C = "wg-v1";
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => c.addAll(["/", "/app.js?v=1", "/bank.js?v=1", "/manifest.json", "/icon.svg"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/socket.io") || u.pathname.startsWith("/qr")) return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match("/"))));
});
