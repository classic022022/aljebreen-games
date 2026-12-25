import { h, html, render, useState, useEffect, useRef, useMemo, useLayoutEffect } from '../vendor/preact.js';
import { ICONS } from './icons.js';
export { h, html, render, useState, useEffect, useRef, useMemo, useLayoutEffect };

/* ── تخزين محلي آمن ── */
const mem = {};
export const db = {
  get(k, d = null) {
    try {
      const v = localStorage.getItem('fasfas.' + k);
      return v == null ? (k in mem ? mem[k] : d) : JSON.parse(v);
    } catch {
      return k in mem ? mem[k] : d;
    }
  },
  set(k, v) {
    mem[k] = v;
    try {
      localStorage.setItem('fasfas.' + k, JSON.stringify(v));
    } catch {
      /* الذاكرة ممتلئة أو ممنوعة */
    }
  },
  del(k) {
    delete mem[k];
    try {
      localStorage.removeItem('fasfas.' + k);
    } catch {}
  },
};

/* ── مكاني في الغرفة ──
   لكل نافذة هويتها (sessionStorage)، ونسخة عامة للرجوع بعد إغلاق المتصفح. فالمقدم والشاشة يعملان من نافذتين في نفس اللابتوب */
const wins = 'BroadcastChannel' in window ? new BroadcastChannel('fasfas') : null;
export const seat = {
  get() {
    try {
      const v = sessionStorage.getItem('fasfas.room');
      if (v) return JSON.parse(v);
    } catch {}
    return db.get('room');
  },
  set(v) {
    try {
      sessionStorage.setItem('fasfas.room', JSON.stringify(v));
    } catch {}
    db.set('room', v);
  },
  del() {
    const me = seat.get();
    try {
      sessionStorage.removeItem('fasfas.room');
    } catch {}
    if (!me || db.get('room')?.pid === me.pid) db.del('room');
  },
  /** هل هذا المكان مفتوح الآن في نافذة ثانية من نفس المتصفح؟ */
  busy(c) {
    if (!wins || !c) return Promise.resolve(false);
    return new Promise(ok => {
      const done = v => (wins.removeEventListener('message', hear), clearTimeout(t), ok(v)),
        hear = e => e.data?.here === c.code + c.pid && done(true),
        t = setTimeout(done, 400, false);
      wins.addEventListener('message', hear);
      wins.postMessage({ who: c.code + c.pid });
    });
  },
};
wins?.addEventListener('message', e => {
  const c = state.room?.cred;
  if (c && e.data?.who === c.code + c.pid) wins.postMessage({ here: e.data.who });
});

/* ── حالة عامة صغيرة ── */
const subs = new Set();
let ver = 0;
export const state = {
  screen: 'home',
  params: {},
  bank: new Map(), // أسئلة المباراة الحالية على هذا الجهاز فقط
  index: [], // أعداد الأسئلة لكل فئة ونوع ومستوى
  total: 0,
  cats: [],
  rules: null,
  server: false,
  match: null,
  room: null,
  toast: null,
  dialog: null,
  prefs: { theme: 'auto', sound: true, volume: 0.7, fx: true, ...db.get('prefs', {}) },
};
export const update = p => {
  Object.assign(state, p);
  ver++;
  subs.forEach(f => f());
};
export function useApp() {
  const [seen, f] = useState(ver);
  useLayoutEffect(() => {
    const g = () => f(ver);
    subs.add(g);
    if (seen !== ver) g();
    return () => subs.delete(g);
  }, []);
  return state;
} // أي تحديث وصل قبل الاشتراك لا يضيع
export function setPref(k, v) {
  state.prefs = { ...state.prefs, [k]: v };
  db.set('prefs', state.prefs);
  applyPrefs();
  update({});
}
export function applyPrefs() {
  const r = document.documentElement,
    p = state.prefs;
  if (p.theme === 'auto') delete r.dataset.mode;
  else r.dataset.mode = p.theme;
  r.dataset.fx = p.fx ? 'on' : 'off';
}

export const go = (screen, params = {}) => {
  update({ screen, params, dialog: null });
  try {
    history.pushState({ screen, params }, '', '#' + (screen === 'settings' ? 'prefs' : screen));
  } catch {}
  scrollTo(0, 0);
};
let tt;
export const toast = (text, bad = false) => {
  update({ toast: { text, bad } });
  clearTimeout(tt);
  tt = setTimeout(() => update({ toast: null }), bad ? 4200 : 2600);
};
export const ask = o =>
  new Promise(res =>
    update({
      dialog: {
        ...o,
        done: v => {
          update({ dialog: null });
          res(v);
        },
      },
    }),
  );

/* ── مكونات ── */
export const Icon = ({ n, s = 22, c = '' }) =>
  html`<svg class=${'ic ' + c} width=${s} height=${s} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[n] || ICONS.question }}></svg>`;
export const Btn = ({ icon, kind = '', children, on, ...p }) =>
  html`<button type="button" class=${'btn ' + kind} onClick=${on} ...${p}>${icon && html`<${Icon} n=${icon}/>`}${children && html`<span>${children}</span>`}</button>`;
export const Logo = ({ s = 54 }) =>
  html`<svg class="logo" width=${s} height=${s * 1.25} viewBox="0 0 80 100" aria-hidden="true"><path d="M40 2C58 26 74 44 74 64A34 34 0 0 1 6 64C6 44 22 26 40 2Z" fill="var(--husk)"/><path d="M40 14C35 34 24 48 24 66q0 14 6 24M40 14c5 20 16 34 16 52q0 14-6 24M40 14v82" stroke="var(--kernel)" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M52 6l22 20" stroke="var(--field)" stroke-width="5"/></svg>`;
export const Switch = ({ label, hint, value, on }) =>
  html`<label class="switch"><span><b>${label}</b>${hint && html`<small>${hint}</small>`}</span><input type="checkbox" checked=${value} onChange=${e => on(e.target.checked)}/><i></i></label>`;
export const Seg = ({ value, options, on, label }) =>
  html`<div class="seg" role="radiogroup" aria-label=${label}>${options.map(([v, t]) => html`<button type="button" role="radio" aria-checked=${v === value} class=${v === value ? 'on' : ''} onClick=${() => on(v)}>${t}</button>`)}</div>`;
export const Step = ({ label, value, on, min = 0, max = 99, step = 1, fmt = v => v }) =>
  html`<div class="step"><b>${label}</b><div><button type="button" aria-label=${'أنقص ' + label} disabled=${value <= min} onClick=${() => on(Math.max(min, value - step))}><${Icon} n="minus" s=${16}/></button><output>${fmt(value)}</output><button type="button" aria-label=${'زد ' + label} disabled=${value >= max} onClick=${() => on(Math.min(max, value + step))}><${Icon} n="plus" s=${16}/></button></div></div>`;
export const Page = ({ title, back = 'home', actions, children, wide }) =>
  html`<main class=${'page' + (wide ? ' wide' : '')}><header class="top"><button class="iconbtn" type="button" aria-label="رجوع" onClick=${() => (typeof back === 'function' ? back() : go(back))}><${Icon} n="arrow-right"/></button><h1>${title}</h1><div class="acts">${actions}</div></header>${children}</main>`;
export const Empty = ({ icon, title, text, children }) =>
  html`<div class="empty"><${Icon} n=${icon} s=${44}/><h2>${title}</h2><p>${text}</p>${children}</div>`;
export function Dialog() {
  const d = useApp().dialog,
    ref = useRef(),
    inp = useRef();
  useEffect(() => {
    if (d) (inp.current || ref.current)?.focus();
  }, [d]);
  if (!d) return null;
  const ok = () => d.done(d.input ? inp.current.value : true);
  return html`<div class="veil" onClick=${e => e.target === e.currentTarget && d.done(d.input ? null : false)} onKeyDown=${e => e.key === 'Escape' && d.done(d.input ? null : false)}><div class="dialog" role="dialog" aria-modal="true" aria-label=${d.title}><h2>${d.title}</h2>${d.text && html`<p>${d.text}</p>`}
    ${d.input && html`<input ref=${inp} value=${d.value || ''} placeholder=${d.input} onKeyDown=${e => e.key === 'Enter' && ok()}/>`}${d.body}
    ${!d.bare && html`<div class="row"><button type="button" ref=${ref} class=${'btn ' + (d.danger ? 'danger' : 'main')} onClick=${ok}>${d.yes || 'نعم'}</button><button type="button" class="btn" onClick=${() => d.done(d.input ? null : false)}>${d.no || 'إلغاء'}</button></div>`}</div></div>`;
}

/* ── الأصوات: مولّدة بالكامل ── */
let ac;
const beep = (f, t0, d, type = 'sine', v = 0.25, to) => {
  const o = ac.createOscillator(),
    g = ac.createGain(),
    t = ac.currentTime + t0;
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(v * state.prefs.volume, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0008, t + d);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + d + 0.02);
};
const crack = (t0 = 0, v = 0.5) => {
  const n = ac.createBufferSource(),
    b = ac.createBuffer(1, 2200, ac.sampleRate),
    x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.exp(-i / 260);
  n.buffer = b;
  const g = ac.createGain();
  g.gain.value = v * state.prefs.volume;
  const f = ac.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 1400;
  n.connect(f).connect(g).connect(ac.destination);
  n.start(ac.currentTime + t0);
};
const FX = {
  pick: () => {
    crack(0);
    crack(0.07, 0.3);
  },
  start: () => {
    beep(440, 0, 0.12, 'triangle');
    beep(660, 0.12, 0.18, 'triangle');
  },
  tick: () => beep(980, 0, 0.06, 'square', 0.08),
  last: () => beep(1320, 0, 0.09, 'square', 0.12),
  right: () => {
    [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.09, 0.28, 'triangle', 0.28));
  },
  wrong: () => {
    beep(220, 0, 0.28, 'sawtooth', 0.14, 150);
    beep(165, 0.2, 0.4, 'sawtooth', 0.14, 98);
  },
  timeup: () => {
    [0, 0.22, 0.44].forEach(t => beep(330, t, 0.18, 'square', 0.12));
  },
  line: () => {
    beep(500, 0, 0.3, 'sine', 0.25, 1500);
    crack(0.18, 0.3);
  },
  turn: () => {
    beep(700, 0, 0.1, 'sine', 0.15);
    beep(520, 0.1, 0.14, 'sine', 0.15);
  },
  win: () => {
    [523, 523, 523, 698, 880, 784, 698, 880, 1047].forEach((f, i) =>
      beep(f, [0, 0.13, 0.26, 0.39, 0.6, 0.8, 0.93, 1.06, 1.28][i], 0.32, 'triangle', 0.3),
    );
  },
  lose: () => {
    [392, 349, 330, 262].forEach((f, i) => beep(f, i * 0.2, 0.3, 'triangle', 0.2));
  },
  tap: () => beep(600, 0, 0.05, 'sine', 0.1),
};
export function play(n) {
  if (!state.prefs.sound) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    FX[n]?.();
  } catch {}
}
export const n2 = n => new Intl.NumberFormat('en').format(n);
export const when = t =>
  new Date(t).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const copy = async t => {
  try {
    await navigator.clipboard.writeText(t);
    toast('انتسخ');
  } catch {
    ask({ title: 'انسخ النص', text: t, yes: 'تم', no: 'إغلاق' });
  }
};
export const api = async (path, opt = {}) => {
  const r = await fetch('api/' + path, {
    headers: opt.body && !(opt.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {},
    ...opt,
    body: opt.body && !(opt.body instanceof Blob) ? JSON.stringify(opt.body) : opt.body,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'تعذّر الاتصال بالخادم'), { status: r.status });
  return j;
};
/** هل الخادم موجود؟ (نسخة الجهاز الواحد تعمل بدونه، والمجاني يحتاج وقتًا ليصحى) */
let probing;
export const findServer = (tries = 2) =>
  state.server ||
  (probing ||= (async () => {
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetch('api/health', { cache: 'no-store' });
        if (r.status === 404) break;
        if ((await r.json())?.app === 'fasfas') {
          update({ server: true });
          return true;
        }
      } catch {}
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
    return false;
  })().finally(() => (probing = null)));
