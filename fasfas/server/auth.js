// دخول الإدارة: كلمات المرور بـ scrypt (بلا حجز الخادم)، والجلسات برموز مجزّأة في كعكة httpOnly
import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt), DAY = 864e5, SESSION = 14 * DAY; // prettier-ignore
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
async function hash(p) {
  const s = crypto.randomBytes(16);
  return s.toString('hex') + ':' + (await scrypt(p, s, 64)).toString('hex');
}
async function check(p, h) {
  const [s, k] = String(h).split(':');
  return same(await scrypt(String(p).slice(0, 200), Buffer.from(s, 'hex'), 64), Buffer.from(k, 'hex'));
}
const NOBODY = '00:' + '00'.repeat(64); // نفس زمن التحقق حتى لو الاسم غير موجود

export class Auth {
  constructor(store, setupHash) {
    this.s = store;
    this.setupHash = setupHash;
  }
  needsSetup() {
    return !this.s.all('admins').some(a => a.role === 'owner');
  }
  validPass(p) {
    p = String(p || '');
    if (p.length < 8) throw new Error('كلمة المرور 8 أحرف على الأقل');
    if (new Set(p).size < 4 || /^(12345678|password|qwertyui)/i.test(p)) throw new Error('كلمة المرور سهلة التخمين، اختر أقوى منها');
    return p.slice(0, 200);
  }
  name(n) {
    n = String(n || '').trim().slice(0, 30); // prettier-ignore
    if (n.length < 2) throw new Error('اكتب اسم المستخدم');
    if (this.s.all('admins').some(a => a.name === n)) throw new Error('الاسم مستخدم');
    return n;
  }
  async setup({ code, name, pass }) {
    if (!this.needsSetup()) throw new Error('تم إعداد الإدارة من قبل');
    const got = Buffer.from(sha(String(code || '').trim().toUpperCase())), want = Buffer.from(String(this.setupHash || '')); // prettier-ignore
    if (!this.setupHash || !same(got, want)) throw new Error('رمز الإعداد غير صحيح');
    if (this.setting) throw new Error('الإعداد جارٍ');
    this.setting = true; // طلبان متزامنان لا ينشئان مالكين
    try {
      return await this.make(name, pass, 'owner');
    } finally {
      this.setting = false;
    }
  }
  async make(name, pass, role) {
    this.name(name);
    const h = await hash(this.validPass(pass));
    const a = { id: 'a' + crypto.randomBytes(6).toString('hex'), name: this.name(name), role, pass: h, created_at: Date.now() }; // الاسم يُفحص مرة ثانية بعد الانتظار
    this.s.put('admins', a);
    return a;
  }
  invite(role) {
    const c = crypto.randomBytes(9).toString('base64url');
    this.s.put('invites', { id: sha(c), role: role === 'owner' ? 'owner' : 'editor', exp: Date.now() + 3 * DAY });
    return c;
  }
  async accept({ code, name, pass }) {
    const i = this.s.get('invites', sha(String(code || '').trim()));
    if (!i || i.exp < Date.now()) throw new Error('رمز الدعوة غير صحيح أو منتهي');
    this.name(name);
    this.validPass(pass);
    this.s.del('invites', i.id); // يُستهلك قبل الانتظار حتى لا يُستخدم مرتين
    try {
      return await this.make(name, pass, i.role);
    } catch (e) {
      this.s.put('invites', i);
      throw e;
    }
  }
  async login({ name, pass }) {
    const a = this.s.all('admins').find(a => a.name === String(name || '').trim());
    if (!(await check(pass || '', a?.pass || NOBODY)) || !a) throw new Error('الاسم أو كلمة المرور غير صحيحة');
    return a;
  }
  open(a) {
    const t = crypto.randomBytes(32).toString('base64url');
    this.s.put('sessions', { id: sha(t), admin_id: a.id, exp: Date.now() + SESSION });
    return t;
  }
  who(t) {
    const x = t && this.s.get('sessions', sha(t));
    if (!x) return null;
    if (x.exp < Date.now()) return (this.s.del('sessions', x.id), null);
    return this.s.get('admins', x.admin_id) || null;
  }
  close(t) {
    if (t) this.s.del('sessions', sha(t));
  }
  kick(id) {
    for (const x of this.s.all('sessions')) if (x.admin_id === id) this.s.del('sessions', x.id);
  }
  remove(id) {
    const a = this.s.get('admins', id);
    if (!a) return;
    if (a.role === 'owner' && this.s.all('admins').filter(x => x.role === 'owner').length < 2) throw new Error('لازم يبقى مالك واحد على الأقل');
    this.kick(id);
    this.s.del('admins', id);
  }
  async password(a, { old, pass }) {
    if (!(await check(old || '', a.pass))) throw new Error('كلمة المرور الحالية غير صحيحة');
    this.s.put('admins', { ...a, pass: await hash(this.validPass(pass)) });
    this.kick(a.id);
  }
}
