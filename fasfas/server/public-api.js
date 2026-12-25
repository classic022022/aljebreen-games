// الواجهة العامة: الصحة، رمز QR، ونتائج اللعب على جهاز واحد
import express from 'express';
import QR from 'qrcode';
import { S, I } from './net.js';
import { LIFELINES } from '../public/shared/config.js';
import { day } from './reports.js';
import crypto from 'node:crypto';
import { deal } from './deal.js';
import { GameError } from '../public/shared/engine.js';
const device = ua =>
  /iPhone|iPad/.test(ua) ? 'iPhone' : /TV|Tizen|Web0S/i.test(ua) ? 'TV' : /Android/.test(ua) ? 'Android' : /Mozilla/.test(ua) ? 'كمبيوتر' : null;

/** يحفظ نتيجة مباراة. نتيجة الخادم (أونلاين) تُستبدل إذا تراجع المقدم وأعاد الإنهاء، ونتيجة الأجهزة لا تُستبدل */
export function saveMatch(store, m, source, events) {
  if (!m.qs.length && m.teams.every(t => !t.score)) return; // انتهت قبل أي إجابة: لا نحسبها في التقارير
  const old = store.get('matches', m.id);
  if (old && (source !== 'online' || old.source !== 'online')) return;
  // لا نحفظ أسماء اللاعبين الأفراد، بل عددهم فقط
  const teams = m.teams.map(({ players, ...t }) => ({ ...t, players: Array.isArray(players) ? players.length : 0 }));
  store.put('matches', { ...m, teams, source, started_at: m.startedAt, ended_at: m.endedAt });
  if (!events) return;
  if (old) store.delWhere('match_events', 'match_id', m.id);
  store.putMany('match_events', events.map((e, i) => { const { t, k, team, ...info } = e; return { id: m.id + '-' + i, match_id: m.id, n: i, t, kind: k, team: team || null, info }; })); // prettier-ignore
}

export function publicApi({ store, content, rooms, limiter }) {
  const api = express.Router();
  api.get('/health', (q, r) => {
    const dev = device(q.get('user-agent') || '');
    if (dev && q.get('sec-fetch-site')) {
      const d = day(), id = d + dev; // prettier-ignore
      store.put('visits', { id, day: d, device: dev, n: (store.get('visits', id)?.n || 0) + 1 });
    }
    r.set('Cache-Control', 'no-store').json({ app: 'fasfas', ok: true, storage: store.mode, db: store.ready, ...rooms.stats() });
  });
  api.get('/qr', limiter.guard('qr', 120, 6e4), async (q, r) => {
    const t = S(q.query.text, 300);
    if (!t) return r.status(400).end();
    r.set('Cache-Control', 'private, max-age=3600').type('svg').send(await QR.toString(t, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })); // prettier-ignore
  });
  api.post('/deal', limiter.guard('deal', 60, 36e5), (q, r) => {
    try {
      r.set('Cache-Control', 'no-store').json({ questions: deal(q.body || {}, content.live(), () => crypto.randomInt(2 ** 40) / 2 ** 40) });
    } catch (e) {
      if (!(e instanceof GameError)) throw e;
      r.status(400).json({ error: e.message });
    }
  });
  api.post('/matches', limiter.guard('match', 60, 36e5), (q, r) => {
    const m = q.body || {}, live = content.live(), t = Date.now(); // prettier-ignore
    if (!/^m[a-z0-9]{4,40}$/.test(m.id) || !Array.isArray(m.teams) || m.teams.length < 2 || m.teams.length > 8)
      return r.status(400).json({ error: 'بيانات غير صحيحة' });
    const num = (o, ok) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k]) => ok(k)).slice(0, 40).map(([k, v]) => [k, I(v, 0, 500)])); // prettier-ignore
    const ended = I(m.endedAt, 0, t) > t - 30 * 864e5 ? I(m.endedAt, 0, t) : t; // نتيجة لُعبت بلا إنترنت ووصلت متأخرة تحتفظ بوقتها
    saveMatch(store, {
      id: m.id,
      mode: ['classic', 'party', 'quick'].includes(m.mode) ? m.mode : 'classic',
      title: S(m.title, 60),
      tournament: m.tournament && typeof m.tournament === 'object' ? { id: S(m.tournament.id, 40), fixture: S(m.tournament.fixture, 80) } : null,
      startedAt: I(m.startedAt, 0, ended),
      endedAt: ended,
      ms: I(m.ms, 0, 864e5),
      winner: /^t[1-8]$/.test(m.winner || '') ? m.winner : null,
      teams: m.teams.map(x => ({ id: S(x?.id, 6), name: S(x?.name, 24), color: /^#[0-9a-f]{6}$/i.test(x?.color || '') ? x.color : '#666666', score: I(x?.score, -1e6, 1e6), correct: I(x?.correct, 0, 999), wrong: I(x?.wrong, 0, 999), players: Array.isArray(x?.players) ? x.players.slice(0, 20) : [] })), // prettier-ignore
      lines: num(m.lines, k => Object.hasOwn(LIFELINES, k)),
      cats: num(m.cats, k => !!store.get('categories', k)),
      qs: (Array.isArray(m.qs) ? m.qs : []).slice(0, 300).filter(x => x && live.map.has(x.id)).map(x => ({ id: x.id, cat: S(x.cat, 40), ok: !!x.ok, team: S(x.team, 6), d: I(x.d, -1e5, 1e5) })), // prettier-ignore
      count: I(m.count, 0, 999),
    }, 'local'); // prettier-ignore
    r.json({ ok: true });
  });
  api.post('/tournaments', limiter.guard('tour', 120, 36e5), (q, r) => {
    const t = q.body || {};
    if (
      !/^c[a-z0-9]{4,40}$/.test(t.id) ||
      !Array.isArray(t.teams) ||
      t.teams.length > 16 ||
      !Array.isArray(t.fixtures) ||
      t.fixtures.length > 200 ||
      JSON.stringify(t).length > 1e5
    )
      return r.status(400).json({ error: 'بيانات غير صحيحة' });
    const teams = t.teams.map(x => ({ id: S(x?.id, 6), name: S(x?.name, 24), color: S(x?.color, 9) })); // بلا أسماء لاعبين
    store.put('tournaments', {
      id: t.id,
      name: S(t.name, 40),
      data: {
        id: t.id,
        name: S(t.name, 40),
        format: S(t.format, 12),
        teams,
        fixtures: t.fixtures,
        groups: t.groups || null,
        champion: t.champion ? S(t.champion, 6) : null,
      },
      updated_at: Date.now(),
    });
    r.json({ ok: true });
  });
  return api;
}
