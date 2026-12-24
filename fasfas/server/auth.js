// دخول الإدارة: كلمات المرور بـ scrypt، والجلسات برموز مجزّأة في كعكة httpOnly
import crypto from 'node:crypto';
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex'),
  DAY = 864e5;
const hash = p => {
  const s = crypto.randomBytes(16);
  return s.toString('hex') + ':' + crypto.scryptSync(p, s, 64).toString('hex');
};
const check = (p, h) => {
  const [s, k] = String(h).split(':');
  const a = crypto.scryptSync(String(p), Buffer.from(s, 'hex'), 64),
    b = Buffer.from(k, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
export class Auth {
  constructor(store, setupHash) {
    this.s = store;
    this.setupHash = setupHash;
  }
  needsSetup() {
    return !this.s.all('admins').some(a => a.role === 'owner');
  }
  validPass(p) {
    if (String(p || '').length < 8) throw new Error('كلمة المرور 8 أحرف على الأقل');
    return String(p).slice(0, 200);
  }
  name(n) {
    n = String(n || '')
      .trim()
      .slice(0, 30);
    if (n.length < 2) throw new Error('اكتب اسم المستخدم');
    if (this.s.all('admins').some(a => a.name === n)) throw new Error('الاسم مستخدم');
    return n;
  }
  setup({ code, name, pass }) {
    if (!this.needsSetup()) throw new Error('تم إعداد الإدارة من قبل');
    const h = Buffer.from(
        sha(
          String(code || '')
            .trim()
            .toUpperCase(),
        ),
      ),
      w = Buffer.from(
        String(this.setupHash || '')
          .padEnd(64)
          .slice(0, 64),
      );
    if (!this.setupHash || !crypto.timingSafeEqual(h, w)) throw new Error('رمز الإعداد غير صحيح');
    return this.make(name, pass, 'owner');
  }
  make(name, pass, role) {
    const a = {
      id: 'a' + crypto.randomBytes(6).toString('hex'),
      name: this.name(name),
      role,
      pass: hash(this.validPass(pass)),
      created_at: Date.now(),
    };
    this.s.put('admins', a);
    return a;
  }
  invite(role) {
    const c = crypto.randomBytes(9).toString('base64url');
    this.s.put('invites', { id: sha(c), role: role === 'owner' ? 'owner' : 'editor', exp: Date.now() + 3 * DAY });
    return c;
  }
  accept({ code, name, pass }) {
    const i = this.s.get('invites', sha(String(code || '').trim()));
    if (!i || i.exp < Date.now()) throw new Error('رمز الدعوة غير صحيح أو منتهي');
    const a = this.make(name, pass, i.role);
    this.s.del('invites', i.id);
    return a;
  }
  login({ name, pass }) {
    const a = this.s.all('admins').find(a => a.name === String(name || '').trim());
    if (!check(pass || '', a?.pass || '00:' + '00'.repeat(64)) || !a) throw new Error('الاسم أو كلمة المرور غير صحيحة');
    return a;
  }
  open(a) {
    const t = crypto.randomBytes(32).toString('base64url');
    this.s.put('sessions', { id: sha(t), admin_id: a.id, exp: Date.now() + 14 * DAY });
    return t;
  }
  who(t) {
    const x = t && this.s.get('sessions', sha(t));
    if (!x) return null;
    if (x.exp < Date.now()) {
      this.s.del('sessions', x.id);
      return null;
    }
    return this.s.get('admins', x.admin_id) || null;
  }
  close(t) {
    if (t) this.s.del('sessions', sha(t));
  }
  remove(id) {
    const a = this.s.get('admins', id);
    if (!a) return;
    if (a.role === 'owner' && this.s.all('admins').filter(x => x.role === 'owner').length < 2) throw new Error('لازم يبقى مالك واحد على الأقل');
    for (const x of this.s.all('sessions')) if (x.admin_id === id) this.s.del('sessions', x.id);
    this.s.del('admins', id);
  }
  password(a, { old, pass }) {
    if (!check(old || '', a.pass)) throw new Error('كلمة المرور الحالية غير صحيحة');
    this.s.put('admins', { ...a, pass: hash(this.validPass(pass)) });
    for (const x of this.s.all('sessions')) if (x.admin_id === a.id) this.s.del('sessions', x.id);
  }
}
