// الملفات الثابتة وبنك الأسئلة والوسائط المرفوعة
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export function assets(app, { pub, content, store, log }) {
  app.get('/health', (q, r) => r.send('ok'));
  app.get('/bank.json', (q, r) => {
    const l = content.live(), enc = q.get('accept-encoding') || ''; // prettier-ignore
    r.set({ 'Cache-Control': 'no-cache', ETag: l.etag, Vary: 'Accept-Encoding' });
    if (q.get('if-none-match')?.includes(l.etag.slice(1, -1))) return r.status(304).end();
    r.type('json');
    // مضغوط مرة واحدة عند تغيّر البنك بدل ضغطه مع كل زائر
    if (/\bbr\b/.test(enc)) return r.set('Content-Encoding', 'br').end(l.br());
    if (/\bgzip\b/.test(enc)) return r.set('Content-Encoding', 'gzip').end(l.gz());
    r.end(l.json);
  });
  // بصمة كل ملفات الواجهة = رقم نسخة المخزن على أجهزة اللاعبين
  const h = crypto.createHash('sha1');
  for (const f of fs
    .readdirSync(pub, { recursive: true })
    .map(String)
    .filter(f => /\.(js|css|html|webmanifest)$/.test(f))
    .sort())
    h.update(f).update(fs.readFileSync(path.join(pub, f)));
  const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8').replace("'fasfas-dev'", `'fasfas-${h.digest('hex').slice(0, 10)}'`);
  app.get('/sw.js', (q, r) => r.set('Cache-Control', 'no-cache').type('js').send(sw));
  app.get('/media/u/:id', async (q, r) => {
    try {
      const m = /^[\w.]{5,60}$/.test(q.params.id) && (await store.getMedia(q.params.id));
      if (!m) return r.status(404).end();
      const n = m.bytes.length, g = /^bytes=(\d*)-(\d*)$/.exec(q.get('range') || ''); // prettier-ignore
      r.set({ 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' });
      if (g && (g[1] || g[2])) {
        const a = g[1] ? +g[1] : Math.max(0, n - +g[2]), b = g[1] && g[2] ? Math.min(+g[2], n - 1) : n - 1; // prettier-ignore
        if (a > b) return r.status(416).set('Content-Range', `bytes */${n}`).end();
        return r.status(206).set({ 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }).end(m.bytes.subarray(a, b + 1)); // prettier-ignore
      }
      r.end(m.bytes);
    } catch (e) {
      log(e);
      r.status(503).end();
    }
  });
  app.use(
    express.static(pub, { setHeaders: (r, f) => r.set('Cache-Control', /\/(media|fonts|icons)\//.test(f) ? 'public, max-age=2592000' : 'no-cache') }),
  );
  app.use((q, r) => (/\.\w{2,5}$/.test(q.path) ? r.status(404).end() : r.status(404).sendFile(path.join(pub, 'index.html'))));
}
