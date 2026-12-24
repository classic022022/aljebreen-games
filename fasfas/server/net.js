// عنوان الزائر الحقيقي، وحدود الطلبات، وترويسات الحماية
/** على Render يمر الطلب عبر Cloudflare الذي يكتب العنوان الحقيقي بنفسه. ترويسة x-forwarded-for وحدها يستطيع الزائر تزويرها */
export function clientIp(headers, fallback) {
  const cf = process.env.RENDER && (headers['cf-connecting-ip'] || headers['true-client-ip']);
  if (cf) return String(cf).trim().slice(0, 60);
  const hops = String(headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean); // prettier-ignore
  return hops.at(-1) || fallback || '?'; // آخر عنوان كتبه الوسيط الأقرب إلينا
}
export class Limiter {
  constructor() {
    this.hits = new Map();
    this.t = setInterval(() => this.sweep(), 6e4);
    this.t.unref();
  }
  sweep(now = Date.now()) {
    for (const [k, h] of this.hits) if (now - h.t > h.ms) this.hits.delete(k);
  }
  /** يسجل محاولة ويعيد true إذا تجاوزت الحد */
  hit(k, n, ms) {
    const now = Date.now(), h = this.hits.get(k); // prettier-ignore
    if (!h || now - h.t > ms) return (this.hits.set(k, { t: now, n: 1, ms }), n < 1);
    return ++h.n > n;
  }
  /** هل تجاوز الحد بدون تسجيل محاولة جديدة */
  over(k, n) {
    const h = this.hits.get(k);
    return !!h && Date.now() - h.t <= h.ms && h.n >= n;
  }
  guard(name, n, ms) {
    return (q, r, next) =>
      this.hit(name + '|' + q.realIp, n, ms)
        ? r
            .set('Retry-After', String(Math.ceil(ms / 1000)))
            .status(429)
            .json({ error: 'طلبات كثيرة، انتظر قليلًا' })
        : next();
  }
}
export function security(portal) {
  return (q, r, next) => {
    q.realIp = clientIp(q.headers, q.socket.remoteAddress);
    const own = /admin/.test(q.path); // الإدارة لا تُعرض داخل أي إطار خارجي
    if (own) r.set('X-Frame-Options', 'SAMEORIGIN');
    if (q.secure) r.set('Strict-Transport-Security', 'max-age=31536000');
    r.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'${own ? '' : ' ' + portal}`,
    });
    next();
  };
}
export const S = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, n); // prettier-ignore
export const I = (v, a, b) => Math.min(b, Math.max(a, Math.round(+v) || 0));
