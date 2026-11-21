/* وش قالوا؟ — الواجهة كاملة: الرئيسية، المقدّم، شاشة العرض، جوال اللاعب، بنك الأسئلة، السجل */
"use strict";
(() => {
/* ================= أدوات عامة ================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = n => Number(n).toLocaleString("ar-SA");
const toNum = x => +String(x).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const clock = () => new Date().toLocaleTimeString("ar-SA", { hour: "numeric", minute: "2-digit" });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/* ================= بنك الأسئلة ================= */
const CATS = ["البيت والعائلة", "أكل وشرب", "حيوانات", "طرق وسفر", "دوام ودراسة", "صحة وجسم", "تسوق وفلوس", "منوعات", "أسئلة سعودية"];
const LVL = { easy: "سهل", mid: "متوسط", hard: "صعب" };
const toQ = (r, id) => ({ id, q: r[0], a: r[1], c: r[2], l: r[3], real: r[4] });
const BASE = (window.WG_BANK || []).map((r, i) => toQ(r, "b" + i));
const BASE_FM = (window.WG_FM || []).map((r, i) => toQ(r, "f" + i));
const levelOf = a => (a[0] && a[0][1] >= 45) ? "easy" : (a[0] && a[0][1] >= 28 ? "mid" : "hard");
function customQs() { return store.get("wg_custom", []).filter(x => x && x.q && Array.isArray(x.a)); }
function offSet() { return new Set(store.get("wg_off", [])); }
function allQs() { const off = offSet(); return BASE.concat(customQs()).filter(x => !off.has(x.id)); }
function allFm() { const off = offSet(); return BASE_FM.filter(x => !off.has(x.id)); }

/* اختيار أسئلة جديدة لم تُلعب على هذا الجهاز، حسب الفئات والصعوبة */
function pickQs(pool, n, key, prefer) {
  let used = store.get(key, []);
  const fits = prefer ? pool.filter(prefer) : pool;
  const take = (list) => shuffle(list.filter(x => !used.includes(x.id)));
  let out = take(fits);
  if (out.length < n) out = out.concat(take(pool.filter(x => !out.includes(x) && !fits.includes(x))));
  if (out.length < n) { used = used.filter(id => !pool.some(x => x.id === id)); out = out.concat(shuffle(fits.length >= n ? fits : pool).filter(x => !out.includes(x))); }
  out = out.slice(0, n);
  store.set(key, used.concat(out.map(x => x.id)).slice(-2000));
  return out.map(x => ({ id: x.id, q: x.q, a: x.a.slice(0, 8), real: x.real, custom: !!x.custom }));
}

/* فحص الأسئلة الخاصة (نص أو استيراد) */
function parseText(txt) {
  const qs = [], errors = [];
  String(txt || "").split(/\n\s*\n/).map(b => b.split("\n").map(l => l.trim()).filter(Boolean)).filter(b => b.length).forEach((b, bi) => {
    const title = b[0], nm = `السؤال ${fmt(bi + 1)} («${title.slice(0, 30)}»)`;
    if (b.length < 3) { errors.push(`${nm}: يحتاج إجابتين على الأقل تحت السؤال.`); return; }
    const a = [], seen = new Set();
    b.slice(1).forEach(l => {
      const m = l.match(/^(.*?)[\s]*[-–:،,=]\s*([\d٠-٩]+)\s*$/);
      if (!m || !m[1].trim()) { errors.push(`${nm}: السطر «${l}» لازم يكون بالشكل: الإجابة - النقاط.`); return; }
      const t = m[1].trim(), n = toNum(m[2]);
      if (seen.has(t)) { errors.push(`${nm}: الإجابة «${t}» مكررة.`); return; }
      if (!(n > 0)) { errors.push(`${nm}: نقاط «${t}» لازم تكون أكبر من صفر.`); return; }
      seen.add(t); a.push([t, n]);
    });
    if (a.length < 2) { errors.push(`${nm}: ما فيه إجابتين صحيحتين، فما راح يُستخدم.`); return; }
    if (a.length > 8) errors.push(`${nm}: فيه أكثر من ٨ إجابات، بنستخدم أعلى ٨.`);
    qs.push({ q: title, a: a.sort((x, y) => y[1] - x[1]).slice(0, 8) });
  });
  return { qs, errors };
}

/* ================= الصوت ================= */
let audio = null, muted = store.get("wg_muted", false);
function ctx() { if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } return audio; }
function tone(f, t0, d, type = "sine", g = .18) {
  const a = ctx(); if (!a || muted) return;
  const o = a.createOscillator(), v = a.createGain(); o.type = type; o.frequency.value = f;
  v.gain.setValueAtTime(g, a.currentTime + t0); v.gain.exponentialRampToValueAtTime(.001, a.currentTime + t0 + d);
  o.connect(v).connect(a.destination); o.start(a.currentTime + t0); o.stop(a.currentTime + t0 + d + .05);
}
const SND = {
  ding: () => { tone(880, 0, .25); tone(1320, .12, .45); },
  buzz: () => { tone(110, 0, .7, "sawtooth", .22); tone(116, 0, .7, "square", .08); },
  blip: () => tone(660, 0, .08, "square", .06),
  warn: () => { tone(520, 0, .15, "square", .08); tone(520, .2, .15, "square", .08); },
  bell: () => { tone(1046, 0, .35, "triangle", .2); tone(1568, .05, .4, "sine", .12); },
  steal: () => [392, 330, 262].forEach((f, i) => tone(f, i * .14, .3, "sawtooth", .1)),
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .13, .35, "triangle", .16)),
  jackpot: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * .11, .4, "triangle", .17)),
};
/* المقدّم يسجّل كل صوت عشان الشاشة تشغّله بعد */
let FX = [], fxId = Date.now();
function fx(t, n) { FX.push({ id: ++fxId, t, n: n || 0 }); FX = FX.slice(-10); }
function sfx(t) { fx(t); if (SND[t]) SND[t](); }

/* ================= المسارات ================= */
const P = location.pathname.replace(/\/+$/, "") || "/";
const route = (() => {
  let m;
  if (P === "/host") return { view: "host" };
  if ((m = P.match(/^\/tv(?:\/(\d{4,5}))?$/))) return { view: "tv", code: m[1] || "" };
  if ((m = P.match(/^\/join(?:\/(\d{4,5}))?$/))) return { view: "join", code: m[1] || "" };
  if (P === "/bank") return { view: "bank" };
  if (P === "/history") return { view: "history" };
  if (location.hash === "#tv") return { view: "tv", code: "" };
  return { view: "home" };
})();
const app = $("#app");
const go = p => { location.href = p; };

/* ================= الاتصال بالخادم ================= */
const hasIO = typeof window.io === "function";
const sock = hasIO ? window.io({ transports: ["websocket", "polling"] }) : null;
const net = { status: hasIO ? "connecting" : "off", listeners: [] };
let bc = null; try { bc = new BroadcastChannel("wesh-galo"); } catch (e) {}
function netText() {
  return { ok: "الشاشة متصلة", connecting: "جاري الاتصال…", lost: "انقطع الاتصال، نحاول نرجع…", off: "بدون إنترنت: يشتغل على هذا الجهاز فقط", gone: "الغرفة انتهت" }[net.status] || "";
}
function paintNet() { $$(".net").forEach(e => { e.textContent = netText(); e.className = "net stat " + (net.status === "ok" ? "ok" : (net.status === "lost" || net.status === "gone" ? "bad" : "")); }); }
if (sock) {
  sock.on("connect", () => { net.listeners.forEach(f => f("connect")); });
  sock.on("disconnect", () => { net.status = "lost"; paintNet(); });
}
const call = (ev, data) => new Promise(res => { if (!sock || !sock.connected) return res({ ok: false, error: "offline" }); sock.timeout(8000).emit(ev, data, (err, r) => res(err ? { ok: false, error: "timeout" } : r)); });

/* ================================================================
   المقدّم
   ================================================================ */
const DEF_SET = { rounds: 5, mode: "classic", mult: "auto", fo: true, fmOn: true, fmTime: 20, fmTarget: 200, cats: CATS.slice(), lvl: "all", label: "auto" };
function fresh() {
  return { screen: "setup", teams: ["الصقور", "النمور"], set: Object.assign({}, DEF_SET, store.get("wg_set", {})), custom: "", scores: [0, 0], qs: [], r: 0,
    open: [], strikes: 0, active: 0, pot: 0, done: false, winnerRound: null, phase: "play", fo: false, peek: false, fm: null, log: [], stats: null, gid: null };
}
let S = fresh(), HIST = [], RESUME = null, tick = null;
const room = { code: null, token: null, players: [], buzz: { open: false, order: [], seq: 0 } };

function snap() { try { HIST.push(JSON.stringify(S)); if (HIST.length > 80) HIST.shift(); } catch (e) {} }
function undo() {
  if (!HIST.length) return;
  clearInterval(tick); S = JSON.parse(HIST.pop());
  if (S.fm && S.fm.running) S.fm.running = false;
  L("تراجع عن آخر إجراء"); render();
}
function L(m) { if (!S.log) S.log = []; S.log.push({ t: clock(), m }); if (S.log.length > 200) S.log.shift(); }
const team = t => S.teams[t];
const noSteal = () => S.set.mode === "nosteal" || S.set.mode === "kids";
function mult(i) {
  if (S.screen === "tb") return 1;
  const n = S.qs.length, last = i === n - 1, last2 = i >= n - 2, m = S.set.mult;
  if (m === "none") return 1;
  if (m === "last2") return last ? 2 : 1;
  if (m === "lasttwo2") return n >= 3 && last2 ? 2 : 1;
  if (m === "last3") return last ? 3 : 1;
  if (n >= 4 && last) return 3; if (n >= 3 && last2) return 2; return 1;   // auto
}
function labelFor(q) {
  const m = S.set.label;
  if (m === "survey") return "سألنا ١٠٠ شخص";
  if (m === "popular") return "أشهر الإجابات";
  if (m === "none") return "";
  return q.custom ? "أسئلتكم الخاصة" : (q.real ? "سألنا ١٠٠ شخص" : "أشهر الإجابات (تقديرية)");
}
function fmTimes() { const t = S.set.fmTime + (S.set.mode === "kids" ? 10 : 0); return [t, t + 5]; }

/* ---------- بداية اللعبة ---------- */
function readSetup() {
  const v = id => $(id) && $(id).value;
  S.teams = [(v("#tA") || "").trim() || "الفريق الأول", (v("#tB") || "").trim() || "الفريق الثاني"];
  if ($("#custom")) S.custom = $("#custom").value;
  store.set("wg_set", S.set); store.set("wg_teams", S.teams);
}
function startGame(force) {
  readSetup();
  const { qs: custom, errors } = S.custom.trim() ? parseText(S.custom) : { qs: [], errors: [] };
  if (errors.length && !force) { S.customErr = errors; render(); return; }
  S.customErr = null;
  const st = S.set, n = st.rounds;
  const pool = allQs().filter(x => st.cats.includes(x.c) || x.custom);
  const prefer = st.mode === "kids" ? (x => x.l === "easy") : (st.lvl !== "all" ? (x => x.l === st.lvl) : null);
  let qs = custom.slice(0, n).map((x, i) => ({ id: "t" + i, q: x.q, a: x.a, real: 0, custom: true })), note = "";
  if (qs.length < n) {
    const more = pickQs(pool.length ? pool : allQs(), n - qs.length, "wg_used", prefer);
    if (qs.length) note = `أسئلتكم ${fmt(qs.length)}، وكمّلنا الباقي من البنك.`;
    qs = qs.concat(more);
  }
  HIST = [];
  Object.assign(S, { qs, note, scores: [0, 0], r: 0, fm: null, active: 0, tb: false, tbWinner: null, tbQ: null, log: [], saved: false, gid: uid(),
    stats: { rounds: [0, 0], steals: [0, 0], strikes: [0, 0], top: null } });
  L(`بدأت اللعبة: ${team(0)} ضد ${team(1)} (${fmt(n)} جولات)`);
  newRound(); S.screen = "play"; ctx(); fx("bell"); render();
}
function newRound() {
  Object.assign(S, { open: [], strikes: 0, pot: 0, done: false, winnerRound: null, phase: "play", stolen: null, fo: !!S.set.fo });
  if (S.qs[S.r]) L(`الجولة ${fmt(S.r + 1)}: ${S.qs[S.r].q}`);
  if (S.fo && room.code) hostBuzz(false, true);
}
function curQ() { return S.screen === "tb" ? S.tbQ : S.qs[S.r]; }

/* ---------- كشف وأخطاء وسرقة ---------- */
function reveal(i) {
  const q = curQ(); if (!q || !q.a[i] || S.open.includes(i)) return;
  snap(); S.open.push(i);
  const [txt, pts] = q.a[i];
  if (S.screen === "tb" || S.done) { L(`كشف: ${txt}`); sfx("ding"); render(); return; }
  S.pot += pts; L(`كشف إجابة: ${txt} (${fmt(pts)})`);
  if (S.phase === "steal") { sfx("ding"); award(1 - S.active, "win"); return; }
  if (!S.fo && S.open.length >= q.a.length) { sfx("ding"); award(S.active); return; }
  sfx("ding"); render();
}
function strike() {
  if (S.done || S.screen !== "play" || S.fo) return;
  if (S.phase === "steal") { stealFail(); return; }
  if (S.strikes >= 3) return;
  snap(); S.strikes++; S.stats.strikes[S.active]++;
  sfx("buzz"); fx("x", S.strikes); L(`خطأ ${["", "أول", "ثاني", "ثالث"][S.strikes]} على ${team(S.active)}`);
  if (S.strikes >= 3) {
    if (noSteal()) { render(); showX(3); setTimeout(() => { if (!S.done) award(S.active, "nosteal"); }, 900); return; }
    S.phase = "steal"; fx("steal"); L(`فرصة السرقة لـ ${team(1 - S.active)}`);
  }
  render(); showX(S.strikes);
}
function stealFail() { if (S.done || S.phase !== "steal") return; snap(); sfx("buzz"); fx("x", 1); showX(1); L("السرقة فشلت"); award(S.active, "fail"); }
function stealWin() { if (S.done || S.phase !== "steal") return; snap(); L("سرقة ناجحة"); award(1 - S.active, "win"); }
function showX(n) { const o = document.createElement("div"); o.className = "xover"; o.innerHTML = "<div>" + "✕".repeat(n) + "</div>"; document.body.appendChild(o); setTimeout(() => o.remove(), 950); }
/* المكان الوحيد اللي تنضاف فيه نقاط الجولة — S.done يمنع التكرار */
function award(t, how) {
  if (S.done) return;
  const pts = S.pot * mult(S.r);
  S.scores[t] += pts; S.done = true; S.winnerRound = t; S.phase = "done"; S.stolen = how || null; S.fo = false;
  S.stats.rounds[t]++; if (how === "win") S.stats.steals[t]++;
  if (!S.stats.top || pts > S.stats.top.pts) S.stats.top = { pts, team: t, r: S.r };
  L(`${fmt(pts)} نقطة لـ ${team(t)}`);
  sfx(how === "win" ? "jackpot" : "fanfare"); render();
}
function manualAward(t) { if (S.done) return; snap(); L("توزيع يدوي"); award(t, "manual"); }
function adjust(t, d) { snap(); S.scores[t] = Math.max(0, S.scores[t] + d); L(`تعديل يدوي: ${team(t)} ${d > 0 ? "+" : ""}${fmt(d)}`); render(); }
function revealRest() { const q = curQ(); snap(); q.a.forEach((_, i) => { if (!S.open.includes(i)) S.open.push(i); }); L("كشف باقي الإجابات"); sfx("ding"); render(); }
function nextRound() { if (!S.done) return; snap(); if (S.r >= S.qs.length - 1) { S.screen = "end"; sfx("fanfare"); L("انتهت الجولات"); render(); return; } S.r++; S.active = 1 - S.active; newRound(); render(); }
function setActive(t) { if (S.done || S.phase !== "play" || (S.active === t && !S.fo)) return; snap(); S.active = t; if (S.fo) { S.fo = false; L(`المواجهة: الجولة لـ ${team(t)}`); if (room.code) hostBuzz(false); } render(); }
function startTB() { snap(); const q = pickQs(allQs(), 1, "wg_used")[0]; Object.assign(S, { tbQ: q, open: [], screen: "tb" }); L("الجولة الحاسمة"); render(); }
function tbWin(t) { snap(); S.tbWinner = t; S.screen = "end"; L(`الجولة الحاسمة لـ ${team(t)}`); sfx("fanfare"); render(); }
function winnerIdx() { const [a, b] = S.scores; if (a !== b) return a > b ? 0 : 1; return S.tbWinner != null ? S.tbWinner : -1; }

/* ---------- المال السريع ---------- */
function startFM(t) {
  snap();
  const [t1] = fmTimes();
  S.fm = { team: t, qs: pickQs(allFm(), 5, "wg_fm_used"), p: 0, picks: [[null, null, null, null, null], [null, null, null, null, null]], cur: 0, t: t1, running: false,
    phase: "names", shown: 0, names: ["", ""], added: false, target: S.set.fmTarget };
  S.screen = "fm"; L(`المال السريع لفريق ${team(t)}`); render();
}
function fmBegin() {
  const n1 = ($("#fmN1").value || "").trim() || "اللاعب الأول", n2 = ($("#fmN2").value || "").trim() || "اللاعب الثاني";
  snap(); S.fm.names = [n1.slice(0, 20), n2.slice(0, 20)]; S.fm.phase = "play"; render();
}
function fmTotal(upTo) { const f = S.fm; let t = 0, k = 0; for (let p = 0; p < 2; p++) for (let i = 0; i < 5; i++) { if (upTo != null && k >= upTo) return t; const v = f.picks[p][i]; if (v && v.pts) t += v.pts; k++; } return t; }
function fmSum(p) { return S.fm.picks[p].reduce((s, v) => s + (v ? v.pts : 0), 0); }
function fmStartClock() {
  const f = S.fm; if (f.running || f.t <= 0) return; f.running = true; f.endsAt = Date.now() + f.t * 1000; ctx();
  clearInterval(tick); tick = setInterval(() => {
    if (!S.fm || !S.fm.running) { clearInterval(tick); return; }
    S.fm.t--;
    if (S.fm.t === 10) SND.warn(); else if (S.fm.t <= 5 && S.fm.t > 0) SND.blip();
    if (S.fm.t <= 0) { S.fm.t = 0; S.fm.running = false; clearInterval(tick); sfx("buzz"); L("انتهى وقت " + S.fm.names[S.fm.p]); render(); return; }
    const c = $("#clock"); if (c) { c.textContent = fmt(S.fm.t); c.classList.toggle("low", S.fm.t <= 5); }
  }, 1000);
  render();
}
function fmPause() { if (!S.fm) return; S.fm.running = false; clearInterval(tick); render(); }
const fmLocked = () => S.fm && S.fm.t <= 0;
function fmPick(qi, ai) {
  const f = S.fm, p = f.p; if (fmLocked() || f.phase !== "play") return;
  if (ai !== -1 && p === 1 && f.picks[0][qi] && f.picks[0][qi].ai === ai && !f.allowDup) { SND.buzz(); flash(qi); return; }
  snap(); f.allowDup = false;
  if (ai === -1) { f.picks[p][qi] = { txt: "إجابة غير موجودة", pts: 0 }; SND.buzz(); }
  else { const a = f.qs[qi].a[ai]; f.picks[p][qi] = { txt: a[0], pts: a[1], ai }; SND.ding(); }
  const nx = f.picks[p].findIndex(v => !v); f.cur = nx === -1 ? qi : nx; render();
}
function fmTyped(qi) {
  const f = S.fm, inp = $(`#fmType${qi}`); if (fmLocked() || !inp) return;
  const txt = inp.value.trim(); if (!txt) return;
  const norm = s => s.replace(/^ال/, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ً-ْ]/g, "").trim();
  const ai = f.qs[qi].a.findIndex(a => norm(a[0]).includes(norm(txt)) || norm(txt).includes(norm(a[0])));
  if (ai >= 0) fmPick(qi, ai);
  else { snap(); f.picks[f.p][qi] = { txt: txt.slice(0, 30), pts: 0 }; SND.buzz(); const nx = f.picks[f.p].findIndex(v => !v); f.cur = nx === -1 ? qi : nx; render(); }
}
function flash(qi) { const e = document.querySelector(`.fmq[data-q="${qi}"] .got`); if (e) { e.innerHTML = `مكررة! خله يجاوب غيرها <button class="mini" data-dup="${qi}">اقبلها</button>`; e.style.color = "var(--strike)"; const b = e.querySelector("button"); if (b) b.onclick = () => { S.fm.allowDup = true; L("قبول إجابة مكررة"); }; } }
function fmClear(qi) { if (fmLocked()) return; snap(); S.fm.picks[S.fm.p][qi] = null; S.fm.cur = qi; render(); }
function fmDone() {
  const f = S.fm; snap(); f.running = false; clearInterval(tick);
  if (f.p === 0) { f.phase = "handover"; L(`${f.names[0]} جمع ${fmt(fmSum(0))}`); } else { f.phase = "reveal"; f.shown = 0; }
  render();
}
function fmNextPlayer() { snap(); const f = S.fm; f.p = 1; f.cur = 0; f.t = fmTimes()[1]; f.phase = "play"; render(); }
function fmRevealNext() {
  const f = S.fm; if (f.shown >= 10) return;
  snap(); const p = f.shown < 5 ? 0 : 1, i = f.shown % 5, v = f.picks[p][i];
  f.shown++; if (v && v.pts) sfx("ding"); else sfx("buzz");
  if (f.shown >= 10) {
    const tot = fmTotal(); if (!f.added) { S.scores[f.team] += tot; f.added = true; L(`المال السريع: ${fmt(tot)} نقطة`); }
    setTimeout(() => { sfx(tot >= f.target ? "jackpot" : "fanfare"); pushTV(); }, 400);
  }
  render();
}
function fmRows(f) { const out = []; for (let k = 0; k < 10; k++) { const v = f.picks[k < 5 ? 0 : 1][k % 5]; out.push(k < f.shown ? [v ? v.txt : "ما جاوب", v ? v.pts : 0] : null); } return out; }

/* ---------- الحفظ والسجل ---------- */
function saveGame() {
  try {
    if (S.screen === "final") store.del("wg_save");
    else if (S.screen !== "setup") store.set("wg_save", S);
  } catch (e) {}
  const w = winnerIdx();
  if (!S.saved && w >= 0 && (S.screen === "final" || (S.screen === "end" && !S.set.fmOn))) {
    S.saved = true;
    const h = store.get("wg_hist", []);
    h.unshift({ at: Date.now(), teams: S.teams.slice(), scores: S.scores.slice(), w, rounds: S.qs.length, steals: S.stats ? S.stats.steals : [0, 0],
      fm: S.fm && S.fm.shown >= 10 ? { team: S.fm.team, total: fmTotal(), big: fmTotal() >= S.fm.target, names: S.fm.names } : null });
    store.set("wg_hist", h.slice(0, 100));
  }
}
function dropSave() { store.del("wg_save"); RESUME = null; }

/* ---------- غرفة المقدّم ---------- */
let sendBusy = false, sendPending = null, lastKey = "";
async function ensureRoom() {
  if (!sock) { net.status = "off"; paintNet(); return; }
  const saved = store.get("wg_room", null);
  if (saved && saved.code) {
    const r = await call("host:join", saved);
    if (r.ok) { Object.assign(room, saved); room.players = r.players || []; room.buzz = r.buzz || room.buzz; net.status = "ok"; afterRoom(); return; }
    if (r.error === "offline" || r.error === "timeout") { net.status = "lost"; paintNet(); return; }
  }
  const r = await call("host:create", {});
  if (r.ok) { room.code = r.code; room.token = r.token; room.players = []; store.set("wg_room", { code: r.code, token: r.token }); net.status = "ok"; afterRoom(); }
  else { net.status = "lost"; paintNet(); }
}
function afterRoom() { paintNet(); lastKey = ""; pushTV(true); if (route.view === "host") render(); }
function newRoomCode() { store.del("wg_room"); room.code = null; room.token = null; ensureRoom(); }
function tvState() {
  const st = { v: 2, at: Date.now(), gid: S.gid, screen: S.screen, teams: S.teams, scores: S.scores, fx: FX, code: room.code, mode: S.set.mode };
  if (S.screen === "play" || S.screen === "tb") {
    const tb = S.screen === "tb", q = curQ(), slots = q.a.length > 6 ? 8 : (q.a.length > 4 ? 6 : 4);
    st.screen = "play";
    st.play = { q: q.q, label: labelFor(q), tb, round: S.r, total: S.qs.length, mult: mult(S.r), pot: tb ? 0 : S.pot, strikes: tb ? 0 : S.strikes,
      done: tb ? false : S.done, winner: S.winnerRound, active: S.active, fo: !tb && S.fo, steal: !tb && S.phase === "steal" && !S.done, stolen: S.stolen || null,
      tiles: Array.from({ length: slots }, (_, i) => !q.a[i] ? "e" : (S.open.includes(i) ? q.a[i] : "h")) };
  }
  if (S.screen === "fm" && S.fm) {
    const f = S.fm;
    st.fm = { phase: f.phase, p: f.p, team: f.team, names: f.names, running: f.running, endsAt: f.endsAt || 0, t: f.t, target: f.target,
      answered: f.picks[f.p].filter(Boolean).length, p1: fmSum(0), rows: f.phase === "reveal" ? fmRows(f) : null };
  }
  if (S.screen === "end" || S.screen === "final") {
    const w = winnerIdx();
    st.end = { tie: w < 0, w: Math.max(0, w), tb: S.tbWinner != null && S.scores[0] === S.scores[1], final: S.screen === "final" || !S.set.fmOn,
      big: !!(S.fm && S.fm.shown >= 10 && fmTotal() >= S.fm.target), fmTotal: S.fm && S.fm.shown >= 10 ? fmTotal() : null, stats: S.stats };
  }
  return st;
}
function pushTV(force) {
  if (route.view !== "host") return;
  const st = tvState(), key = JSON.stringify(Object.assign({}, st, { at: 0 }));
  if (key === lastKey && !force) return; lastKey = key;
  try { bc && bc.postMessage(st); } catch (e) {}
  sendPending = st; flushTV();
}
async function flushTV() {
  if (sendBusy || !sendPending || !room.code) return;
  sendBusy = true; const st = sendPending; sendPending = null;
  const r = await call("host:state", { code: room.code, token: room.token, state: st });
  sendBusy = false;
  if (r.ok) { if (net.status !== "ok") { net.status = "ok"; paintNet(); } }
  else if (r.error === "auth") { net.status = "gone"; paintNet(); newRoomCode(); }
  else { net.status = "lost"; paintNet(); sendPending = sendPending || st; }
  if (sendPending) setTimeout(flushTV, 150);
}
function hostBuzz(open, quiet) { if (!room.code) return; call("host:buzz", { code: room.code, token: room.token, open }); if (!quiet) L(open ? "فتح الجرس" : "قفل الجرس"); }
if (sock && route.view === "host") {
  net.listeners.push(() => ensureRoom());
  sock.on("players", list => { room.players = list; const box = $("#playersBox"); if (box) box.innerHTML = playersHTML(); else if (S.screen === "setup") render(); bindPlayers(); });
  sock.on("buzz", b => {
    const firstNew = b.order.length > (room.buzz.order || []).length && b.seq === room.buzz.seq;
    room.buzz = b; if (firstNew) SND.bell();
    if (S.screen === "play" && S.fo && b.order.length && firstNew && b.order.length === 1) L(`الجرس: ${b.order[0].name} (${team(b.order[0].team)})`);
    const box = $("#buzzBox"); if (box) { box.outerHTML = buzzHTML(); bindBuzz(); }
  });
}

/* ---------- عرض المقدّم ---------- */
const seenOpen = new Set();
function flipNew() { $$(".tile[data-flip]").forEach(el => { seenOpen.add(el.dataset.flip); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("open"))); }); }
function tileHTML(i, a, open, key, peek, btn) {
  if (!a) return `<div class="tile empty"></div>`;
  const isNew = open && !seenOpen.has(key), tag = btn ? "button" : "div";
  return `<${tag} class="tile ${open && !isNew ? "open" : ""}" ${isNew ? `data-flip="${key}"` : ""} data-i="${i}" ${btn ? `aria-label="${open ? esc(a[0]) + " " + a[1] + " نقطة" : "الإجابة رقم " + (i + 1)}"` : ""}>
    <span class="face front"><span class="num">${fmt(i + 1)}</span>${peek ? `<span class="peek">${esc(a[0])} · ${a[1]}</span>` : ""}</span>
    <span class="face back"><span class="ans">${open ? esc(a[0]) : ""}</span><span class="pts">${open ? fmt(a[1]) : ""}</span></span></${tag}>`;
}
function header(extra) {
  return `<header class="brand"><a class="logo" href="/">وش قالوا؟</a>
   <div class="tiny">${extra || ""}${S.screen !== "setup" ? `<button id="undo" ${HIST.length ? "" : "disabled"} title="اختصار: U">↶ تراجع</button>` : ""}<button id="mute" aria-pressed="${muted}">${muted ? "🔇" : "🔊"}</button>${S.screen !== "setup" ? '<button id="home">لعبة جديدة</button>' : ""}</div></header>`;
}
function render() {
  if (route.view !== "host") return;
  const v = { setup: setupView, play: playView, tb: playView, end: endView, fm: fmView, final: finalView }[S.screen] || setupView;
  app.className = "app host";
  app.innerHTML = header(`<span class="net stat"></span>`) + v() + (S.screen !== "setup" ? logHTML() : "");
  paintNet(); bindHost(); flipNew(); pushTV(); saveGame();
}
function chips(id, opts, cur) { return `<div class="seg" role="radiogroup" id="${id}">${opts.map(([v, t]) => `<button type="button" role="radio" aria-checked="${String(v) === String(cur)}" data-v="${v}">${t}</button>`).join("")}</div>`; }
function roomHTML() {
  if (!sock) return `<div class="tvlink"><p><b>شاشة العرض:</b> افتح هذي الصفحة في نافذة ثانية على نفس الجهاز واختر «شاشة العرض».</p></div>`;
  if (!room.code) return `<div class="tvlink"><p>جاري تجهيز غرفة اللعبة…</p><span class="net stat"></span></div>`;
  const base = location.origin;
  return `<section class="roombox">
    <div class="rcode"><span class="hint">رقم الغرفة</span><b dir="ltr">${room.code}</b><button class="mini" id="newRoom">رقم جديد</button></div>
    <div class="qrs">
      <figure><img src="/qr.svg?p=/tv/${room.code}" alt="رمز شاشة العرض" width="120" height="120"><figcaption><b>شاشة العرض</b><br><span dir="ltr">${esc(base.replace(/^https?:\/\//, ""))}/tv/${room.code}</span></figcaption></figure>
      <figure><img src="/qr.svg?p=/join/${room.code}" alt="رمز دخول اللاعبين" width="120" height="120"><figcaption><b>اللاعبين (اختياري)</b><br>يدخلون من جوالاتهم للجرس</figcaption></figure>
    </div>
    <div id="playersBox">${playersHTML()}</div>
  </section>`;
}
function playersHTML() {
  if (!room.code) return "";
  const ps = room.players || [];
  if (!ps.length) return `<p class="hint">ما دخل أحد من جواله. هذا اختياري: بدونه تلعبون عادي، والجوالات تفيد في جرس المواجهة.</p>`;
  return `<div class="plist">${ps.map(p => `<div class="pl ${p.team === 0 ? "ta" : p.team === 1 ? "tb" : ""} ${p.online ? "" : "off"}"><span>${esc(p.name)}</span>
     <button class="mini" data-pteam="${p.pid}" data-t="0">${esc(S.teams[0])}</button><button class="mini" data-pteam="${p.pid}" data-t="1">${esc(S.teams[1])}</button>
     <button class="mini x" data-kick="${p.pid}" aria-label="إخراج ${esc(p.name)}">✕</button></div>`).join("")}</div>
     <button class="mini" id="shuffleTeams">🎲 قرعة الفرق</button>`;
}
function setupView() {
  const st = S.set;
  const res = RESUME ? `<div class="resume"><p>عندك لعبة ما خلصت: <b>${esc(RESUME.teams[0])}</b> ${fmt(RESUME.scores[0])} – ${fmt(RESUME.scores[1])} <b>${esc(RESUME.teams[1])}</b></p>
     <div class="btns"><button class="primary" id="resume">استكمل اللعبة</button><button id="dropSave">تجاهلها</button></div></div>` : "";
  const errs = S.customErr ? `<div class="banner steal" style="text-align:start"><b>فيه ملاحظات على أسئلتكم الخاصة:</b><ul class="errs">${S.customErr.map(e => `<li>${esc(e)}</li>`).join("")}</ul>
     <div class="btns" style="margin-top:10px"><button id="goAnyway">ابدأ وتجاهل الأسطر الغلط</button></div></div>` : "";
  const pool = allQs().filter(x => st.cats.includes(x.c)).length;
  const mins = Math.round(st.rounds * 5 + (st.fmOn ? 6 : 0));
  return `${res}<section class="panel">
   <h1 class="h">جهّز اللعبة</h1>
   <div class="row">
    <label for="tA">الفريق الأول<input id="tA" class="ta-in" value="${esc(S.teams[0])}" maxlength="20"></label>
    <label for="tB">الفريق الثاني<input id="tB" class="tb-in" value="${esc(S.teams[1])}" maxlength="20"></label>
   </div>
   <div class="field"><span class="lbl2">عدد الجولات</span>${chips("rounds", [[3, "٣"], [5, "٥"], [7, "٧"], [10, "١٠"]], st.rounds)}<span class="hint">تقريبًا ${fmt(mins)} دقيقة</span></div>
   <div class="field"><span class="lbl2">نوع اللعب</span>${chips("mode", [["classic", "كلاسيكي"], ["nosteal", "بدون سرقة"], ["kids", "أطفال"]], st.mode)}</div>
   <details class="more"><summary>خيارات إضافية</summary>
    <div class="field"><span class="lbl2">فئات الأسئلة</span><div class="cats">${CATS.map(c => `<label class="check"><input type="checkbox" data-cat="${esc(c)}" ${st.cats.includes(c) ? "checked" : ""}> ${esc(c)}</label>`).join("")}</div>
      <span class="hint">${fmt(pool)} سؤال في الفئات المختارة. «أسئلة سعودية» إجاباتها تقديرية، والباقي من استفتاءات البرنامج الأصلي.</span></div>
    <div class="field"><span class="lbl2">الصعوبة</span>${chips("lvl", [["all", "خليط"], ["easy", "سهل"], ["mid", "متوسط"], ["hard", "صعب"]], st.lvl)}</div>
    <div class="field"><span class="lbl2">المضاعفات</span>${chips("mult", [["auto", "تلقائي (×٢ ثم ×٣)"], ["none", "بدون"], ["last2", "الأخيرة ×٢"], ["lasttwo2", "آخر جولتين ×٢"], ["last3", "الأخيرة ×٣"]], st.mult)}</div>
    <label class="check" for="fo"><input type="checkbox" id="fo" ${st.fo ? "checked" : ""}> المواجهة في بداية كل جولة (أسرع فريق يكسب الدور)</label>
    <label class="check" for="fmOn"><input type="checkbox" id="fmOn" ${st.fmOn ? "checked" : ""}> جولة «المال السريع» للفريق الفائز</label>
    <div class="field"><span class="lbl2">وقت المال السريع</span>${chips("fmTime", [[15, "١٥ ث"], [20, "٢٠ ث"], [25, "٢٥ ث"], [30, "٣٠ ث"]], st.fmTime)}<span class="hint">اللاعب الثاني ياخذ ٥ ثواني زيادة.</span></div>
    <div class="field"><span class="lbl2">هدف الجائزة الكبرى</span>${chips("fmTarget", [[150, "١٥٠"], [200, "٢٠٠"], [250, "٢٥٠"], [300, "٣٠٠"]], st.fmTarget)}</div>
    <div class="field"><span class="lbl2">العبارة فوق السؤال</span>${chips("label", [["auto", "حسب مصدر السؤال"], ["survey", "سألنا ١٠٠ شخص"], ["popular", "أشهر الإجابات"], ["none", "بدون"]], st.label)}</div>
    <details ${S.custom ? "open" : ""}><summary>أسئلتكم الخاصة لهذي اللعبة</summary>
     <p class="hint">السؤال في سطر، وتحته كل إجابة ونقاطها، وسطر فاضي بين الأسئلة. إذا أسئلتكم أقل من عدد الجولات نكمّل من البنك. ولحفظ أسئلة دائمة استخدم <a href="/bank">بنك الأسئلة</a>.</p>
     <textarea id="custom" placeholder="شي تلقاه في ثلاجة أي بيت&#10;ماي - 35&#10;حليب - 25&#10;بيض - 18">${esc(S.custom)}</textarea>
    </details>
   </details>
   ${errs}
   <button class="primary big" id="go">ابدأ اللعب</button>
  </section>
  ${roomHTML()}`;
}
function buzzHTML() {
  const b = room.buzz || { order: [] }, ps = (room.players || []).filter(p => p.team != null).length;
  const order = (b.order || []).map((o, i) => `<span class="bz ${o.team ? "tb" : "ta"}">${i === 0 ? "🔔 الأول" : "الثاني"}: ${esc(o.name)} (${esc(team(o.team))})</span>`).join("");
  return `<div id="buzzBox" class="fobox"><b>المواجهة:</b> لاعب من كل فريق يجاوب، والأسرع يبدأ. اكشف إجاباتهم، وبعدها اختر مين يلعب الجولة.
    ${room.code && ps ? `<div class="btns">${b.open ? `<span class="stat ok">الجرس مفتوح…</span><button class="mini" id="buzzClose">قفل الجرس</button>` : `<button class="mini" id="buzzOpen">🔔 افتح الجرس للجوالات</button>`}</div>` : ""}
    ${order ? `<div class="bzrow">${order}</div>` : ""}
    <div class="controls"><button class="award-a" data-ctrl="0">يلعبها ${esc(team(0))}</button><button class="award-b" data-ctrl="1">يلعبها ${esc(team(1))}</button></div></div>`;
}
let tipsOff = store.get("wg_tips", {});
function tip(k, text) { if (tipsOff[k]) return ""; return `<div class="tip" data-tip="${k}"><span>💡 ${text}</span><button class="mini" data-hidetip="${k}">لا تعرضها مرة ثانية</button></div>`; }
function playView() {
  const tb = S.screen === "tb", q = curQ(), m = mult(S.r), slots = q.a.length > 6 ? 8 : (q.a.length > 4 ? 6 : 4), rows = Math.ceil(slots / 2);
  let tiles = ""; for (let i = 0; i < slots; i++) tiles += tileHTML(i, q.a[i], S.open.includes(i), (tb ? "tb" : "h" + S.r) + "-" + i + "-" + q.id, S.peek, true);
  const other = 1 - S.active, A = team(S.active), O = team(other), allOpen = S.open.length >= q.a.length;
  const peek = `<label class="check" for="peek"><input type="checkbox" id="peek" ${S.peek ? "checked" : ""}> وضع المقدّم</label>`;
  const lab = labelFor(q);
  if (tb) return `${scoreCards(-1)}
  <div class="qbar"><span class="chip tb">الجولة الحاسمة</span>${peek}</div>
  ${lab ? `<p class="survey">${lab}</p>` : ""}<h2 class="question">${esc(q.q)}</h2>
  <div class="board" style="grid-template-rows:repeat(${rows},auto)">${tiles}</div>
  <div class="banner done">كل فريق يقول إجابة وحدة. اكشف إجاباتهم، والفريق اللي إجابته أعلى نقاط يفوز. ما تنضاف نقاط.</div>
  <div class="controls sticky"><button class="award-a" data-tb="0">الفوز لـ ${esc(team(0))}</button><button class="award-b" data-tb="1">الفوز لـ ${esc(team(1))}</button><button id="tbNew">ما أحد صاب، سؤال ثاني</button></div>`;
  let banner = "", controls = "";
  if (S.done) {
    const pts = fmt(S.pot * m), W = esc(team(S.winnerRound));
    banner = S.stolen === "win" ? `<div class="banner win">سرقة ناجحة! فريق <b>${W}</b> خطف <b>${pts}</b> نقطة.</div>`
      : S.stolen === "fail" ? `<div class="banner done">السرقة فشلت، والنقاط رجعت لفريق <b>${W}</b>: <b>${pts}</b> نقطة.</div>`
      : S.stolen === "nosteal" ? `<div class="banner done">ثلاث أخطاء وانتهت الجولة. <b>${pts}</b> نقطة لفريق <b>${W}</b>.</div>`
      : `<div class="banner done">ذهبت <b>${pts}</b> نقطة لفريق <b>${W}</b>.</div>`;
    controls = `<button id="rest" ${allOpen ? "disabled" : ""}>اكشف الباقي</button><button class="primary" id="next">${S.r >= S.qs.length - 1 ? "النتيجة" : "الجولة التالية ←"}</button>`;
  } else if (S.fo) {
    banner = buzzHTML();
  } else if (S.phase === "steal") {
    banner = `<div class="banner steal"><b>فرصة السرقة لفريق ${esc(O)}</b><br>عندهم إجابة وحدة. لو موجودة اضغط عليها في اللوحة، ولو غلط اضغط «سرقة فاشلة».</div>`;
    controls = `<button class="danger" id="stealFail">سرقة فاشلة ✕</button><button class="primary" id="stealWin">سرقة ناجحة</button>`;
  } else {
    controls = `<button class="danger big" id="x">✕ إجابة خاطئة</button>`;
  }
  const manual = `<details class="manual"><summary>تعديل يدوي</summary>
     ${S.done ? "" : `<div class="controls"><button class="award-a" data-award="0" ${S.pot ? "" : "disabled"}>نقاط الجولة لـ ${esc(team(0))}</button><button class="award-b" data-award="1" ${S.pot ? "" : "disabled"}>نقاط الجولة لـ ${esc(team(1))}</button></div>`}
     <div class="controls">${[0, 1].map(t => `<span class="adj">${esc(team(t))} <button class="mini" data-adj="${t}" data-d="-10">−١٠</button><button class="mini" data-adj="${t}" data-d="10">+١٠</button></span>`).join("")}</div></details>`;
  const turn = t => S.done ? "" : S.fo ? "اضغط لتعطيه الدور" : S.phase === "steal" ? (S.active === t ? "خلصت محاولاتهم" : "يحاولون السرقة") : (S.active === t ? "الدور عليهم" : "");
  return `<section class="scores">
    ${[0, 1].map(t => `<button class="team ${t ? "b" : "a"} ${S.active === t && !S.fo ? "active" : ""}" data-team="${t}"><span class="nm">${esc(team(t))}</span><span class="sc">${fmt(S.scores[t])}</span><span class="turn">${turn(t)}</span></button>`).join("")}
    <div class="pot" aria-live="polite"><span class="lbl">نقاط الجولة</span><span class="val">${fmt(S.pot)}</span><span class="mult">${m > 1 ? "×" + fmt(m) : "&nbsp;"}</span></div>
  </section>
  ${S.note && S.r === 0 && !S.open.length ? `<p class="hint" style="text-align:center">${esc(S.note)}</p>` : ""}
  <div class="qbar"><span class="chip">الجولة ${fmt(S.r + 1)} من ${fmt(S.qs.length)}</span>${m > 1 ? `<span class="chip x2">×${fmt(m)}</span>` : ""}${noSteal() ? `<span class="chip">بدون سرقة</span>` : ""}${peek}</div>
  ${S.r === 0 && !S.open.length ? tip("reveal", "اضغط على المربع إذا قال الفريق إجابة موجودة، وإذا ما هي موجودة اضغط ✕. وأي غلطة تقدر ترجعها بزر «تراجع».") : ""}
  ${lab ? `<p class="survey">${lab}</p>` : ""}<h2 class="question">${esc(q.q)}</h2>
  <div class="board" style="grid-template-rows:repeat(${rows},auto)">${tiles}</div>
  <div class="strikes" aria-label="الأخطاء ${S.strikes} من 3">${[0, 1, 2].map(i => `<span class="${i < S.strikes ? "on" : ""}">✕</span>`).join("")}</div>
  ${banner}
  ${controls ? `<div class="controls sticky">${controls}</div>` : ""}
  ${manual}
  <p class="keys">اختصارات: <kbd>1</kbd>–<kbd>8</kbd> كشف · <kbd>X</kbd> خطأ · <kbd>U</kbd> تراجع · <kbd>N</kbd> التالي</p>`;
}
function scoreCards(hl, sc, teams) { sc = sc || S.scores; teams = teams || S.teams; return `<div class="final">${[0, 1].map(t => `<div class="team ${t ? "b" : "a"} ${hl === t ? "active" : ""}"><span class="nm">${esc(teams[t])}</span><span class="sc">${fmt(sc[t])}</span></div>`).join("")}</div>`; }
function statsHTML(st, teams) {
  if (!st) return "";
  const row = (lbl, v) => `<tr><th>${lbl}</th><td>${fmt(v[0])}</td><td>${fmt(v[1])}</td></tr>`;
  return `<table class="stats"><thead><tr><th></th><th>${esc(teams[0])}</th><th>${esc(teams[1])}</th></tr></thead><tbody>
    ${row("جولات فازوا فيها", st.rounds)}${row("سرقات ناجحة", st.steals)}${row("أخطاء", st.strikes)}</tbody></table>
    ${st.top ? `<p class="hint">أعلى جولة: ${fmt(st.top.pts)} نقطة لفريق ${esc(teams[st.top.team])} في الجولة ${fmt(st.top.r + 1)}.</p>` : ""}`;
}
function endView() {
  const w = winnerIdx();
  if (w < 0) return `<section class="panel winner"><span class="hint">انتهت الجولات</span><div class="crown">تعادل!</div>${scoreCards(-1)}
   <p class="hint">جولة حاسمة: سؤال واحد، كل فريق يقول إجابة، واللي إجابته أعلى يفوز.</p>
   <div class="btns"><button class="primary" id="tiebreak">الجولة الحاسمة</button><button id="again">لعبة جديدة</button></div></section>`;
  return `<section class="panel winner">
   <span class="hint">${S.tbWinner != null && S.scores[0] === S.scores[1] ? "حُسمت بالجولة الحاسمة" : "انتهت الجولات"}</span>
   <div class="crown">🏆 الفوز لفريق ${esc(team(w))}</div>${scoreCards(w)}${statsHTML(S.stats, S.teams)}
   ${S.set.fmOn ? `<p class="hint" style="max-width:46ch">الحين المال السريع: يختار فريق ${esc(team(w))} لاعبين.</p>
   <div class="btns"><button class="primary big" id="fmGo">ابدأ المال السريع</button><button id="again">لعبة جديدة</button></div>`
   : `<div class="btns"><button class="primary big" id="again">العب مرة ثانية</button><a class="btn" href="/history">سجل الألعاب</a></div>`}
  </section>`;
}
function fmView() {
  const f = S.fm, tm = team(f.team), [t1, t2] = fmTimes();
  if (f.phase === "names") {
    const mine = (room.players || []).filter(p => p.team === f.team);
    return `<section class="panel"><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2 class="h">مين يلعب؟</h2>
     <div class="row"><label for="fmN1">اللاعب الأول<input id="fmN1" maxlength="20" value="${esc(f.names[0])}" placeholder="اكتب الاسم"></label>
     <label for="fmN2">اللاعب الثاني<input id="fmN2" maxlength="20" value="${esc(f.names[1])}" placeholder="اكتب الاسم"></label></div>
     ${mine.length ? `<div class="btns">${mine.map(p => `<button class="mini" data-pick="${esc(p.name)}">${esc(p.name)}</button>`).join("")}<button class="mini" id="randPick">🎲 اختيار عشوائي</button></div>` : ""}
     <p class="hint">الأول وقته ${fmt(t1)} ثانية، والثاني ${fmt(t2)}. الهدف ${fmt(f.target)} نقطة. اللاعب الثاني يطلع وما يسمع إجابات الأول.</p>
     <button class="primary big" id="fmBegin">جاهزين</button></section>`;
  }
  if (f.phase === "handover") return `<section class="panel winner"><span class="hint">المال السريع · فريق ${esc(tm)}</span>
    <div class="crown" style="font-size:clamp(32px,7vw,54px)">دور ${esc(f.names[1])}</div>
    <p class="hint" style="max-width:48ch">${esc(f.names[0])} جمع <b style="color:var(--tile)">${fmt(fmSum(0))}</b> نقطة. خلّ ${esc(f.names[1])} يدخل، وإذا كرر إجابة الأول تسمع صوت خطأ ويجاوب غيرها. وقته ${fmt(t2)} ثانية.</p>
    <button class="primary big" id="fmP2">جاهز، ابدأ</button></section>`;
  if (f.phase === "reveal") {
    const done = f.shown >= 10;
    return `<div class="fmhead"><div><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2>كشف النتائج</h2></div></div>
     ${revealBoardHTML(fmRows(f), tm, f.names, f.target)}
     <div class="controls sticky">${done ? `<button class="primary" id="toFinal">النتيجة النهائية</button>` : `<button class="primary" id="fmReveal">اكشف التالي</button><button id="fmAll">اكشف الكل</button>`}</div>`;
  }
  const p = f.p, picks = f.picks[p], answered = picks.filter(Boolean).length, lock = f.t <= 0;
  return `<div class="fmhead"><div><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2>${esc(f.names[p])}</h2>
     <p class="hint">اقرأ الأسئلة بسرعة واضغط الإجابة اللي قالها، أو اكتبها. جاوب ${fmt(answered)} من ٥.</p></div>
     <div class="clock ${f.t <= 5 ? "low" : ""}" id="clock">${fmt(f.t)}</div></div>
   ${lock ? `<div class="timeup"><b>انتهى الوقت!</b> التسجيل مقفل. اضغط «${p ? "اكشف النتائج" : "خلص " + esc(f.names[0])}»، ولو سجّلت شي بالغلط استخدم «تراجع».</div>` : ""}
   <div class="controls sticky">
     ${f.running ? `<button id="clockBtn" data-act="pause">⏸ أوقف الوقت</button>` : `<button class="primary" id="clockBtn" data-act="start" ${lock ? "disabled" : ""}>▶ ${f.t === fmTimes()[p] ? "ابدأ الوقت" : "كمّل الوقت"}</button>`}
     <button id="fmDone" class="${lock ? "primary" : ""}" ${answered || lock ? "" : "disabled"}>${p ? "اكشف النتائج" : "خلص " + esc(f.names[0])}</button>
   </div>
   ${f.qs.map((q, i) => { const v = picks[i], other = p ? f.picks[0][i] : null;
     return `<div class="fmq ${f.cur === i && !v ? "cur" : ""}" data-q="${i}">
       <div class="qt"><span class="n">${fmt(i + 1)}</span><span>${esc(q.q)}</span><span class="got">${v ? esc(v.txt) + " · " + fmt(v.pts) : ""}</span></div>
       <div class="opts">${q.a.map((a, ai) => `<button data-fm="${i}" data-ai="${ai}" ${lock ? "disabled" : ""} class="${v && v.ai === ai ? "sel" : ""} ${other && other.ai === ai ? "dup" : ""}">${esc(a[0])}<span class="p">${fmt(a[1])}</span></button>`).join("")}
         <button class="zero ${v && v.pts === 0 ? "sel" : ""}" data-fm="${i}" data-ai="-1" ${lock ? "disabled" : ""}>غير موجودة (٠)</button>
         ${v && !lock ? `<button data-clear="${i}">امسح</button>` : ""}</div>
       ${!v && !lock ? `<form class="typed" data-typed="${i}"><input id="fmType${i}" placeholder="أو اكتب إجابته" autocomplete="off"><button class="mini">سجّل</button></form>` : ""}</div>`; }).join("")}`;
}
function revealBoardHTML(rows, teamName, names, target) {
  const tot = rows.reduce((s, r) => s + (r ? r[1] : 0), 0), pct = Math.min(100, tot / target * 100), done = rows.every(Boolean);
  const col = p => `<div class="fmcol"><h3>${esc(names[p])}</h3>${[0, 1, 2, 3, 4].map(i => { const r = rows[p * 5 + i];
     return `<div class="fmrow ${r ? "shown" : ""} ${r && !r[1] ? "zero" : ""}"><span class="ans">${r ? esc(r[0]) : ""}</span><span class="pts">${r ? fmt(r[1]) : ""}</span></div>`; }).join("")}</div>`;
  let res = "";
  if (done) res = tot >= target ? `<div class="banner win">فريق <b>${esc(teamName)}</b> جمع <b>${fmt(tot)}</b> نقطة وفاز بالجائزة الكبرى! 🏆</div>`
    : `<div class="banner done">قريبين! جمعوا <b>${fmt(tot)}</b> من ${fmt(target)}. النقاط انضافت لرصيد الفريق.</div>`;
  return `<div class="fmboard">${col(0)}${col(1)}</div>
   <div class="total"><span class="big">${fmt(tot)}</span><span class="of">من ${fmt(target)} نقطة</span></div>
   <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${tot}"><i class="${pct >= 100 ? "full" : ""}" style="width:${pct}%"></i></div>${res}`;
}
function finalView() {
  const w = winnerIdx(), tie = w < 0, f = S.fm, big = f && f.shown >= 10 && fmTotal() >= f.target;
  return `<section class="panel winner"><span class="hint">النتيجة النهائية</span>
   <div class="crown">${tie ? "تعادل!" : "🏆 أبطال الليلة: " + esc(team(w))}</div>
   ${big ? `<div class="banner win">ومعهم الجائزة الكبرى من المال السريع</div>` : ""}
   ${scoreCards(tie ? -1 : w)}${statsHTML(S.stats, S.teams)}
   ${f && f.shown >= 10 ? `<p class="hint">المال السريع: ${esc(f.names[0])} ${fmt(fmSum(0))} + ${esc(f.names[1])} ${fmt(fmSum(1))} = ${fmt(fmTotal())}</p>` : ""}
   <div class="btns"><button class="primary big" id="again">العب مرة ثانية</button><a class="btn" href="/history">سجل الألعاب</a></div></section>`;
}
function logHTML() {
  const lg = (S.log || []).slice().reverse();
  return `<details class="log"><summary>سجل أحداث اللعبة (${fmt(lg.length)})</summary><ol>${lg.map(e => `<li><time>${esc(e.t)}</time> ${esc(e.m)}</li>`).join("")}</ol></details>`;
}
function bindPlayers() {
  $$("[data-pteam]").forEach(b => b.onclick = () => call("host:team", { code: room.code, token: room.token, pid: b.dataset.pteam, team: +b.dataset.t }));
  $$("[data-kick]").forEach(b => b.onclick = () => call("host:kick", { code: room.code, token: room.token, pid: b.dataset.kick }));
  const sh = $("#shuffleTeams"); if (sh) sh.onclick = () => call("host:shuffle", { code: room.code, token: room.token });
}
function bindBuzz() {
  const o = $("#buzzOpen"), c = $("#buzzClose");
  if (o) o.onclick = () => hostBuzz(true); if (c) c.onclick = () => hostBuzz(false);
  $$("[data-ctrl]").forEach(b => b.onclick = () => setActive(+b.dataset.ctrl));
}
function bindHost() {
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
  on("mute", () => { muted = !muted; store.set("wg_muted", muted); render(); });
  on("home", () => { clearInterval(tick); dropSave(); HIST = []; const t = S.teams, c = S.custom, st = S.set; S = fresh(); S.teams = t; S.custom = c; S.set = st; render(); });
  on("go", () => startGame(false)); on("goAnyway", () => startGame(true));
  on("undo", undo); on("newRoom", newRoomCode);
  on("resume", () => { const g = RESUME; RESUME = null; HIST = []; S = g; if (S.fm) S.fm.running = false; render(); });
  on("dropSave", () => { dropSave(); render(); });
  on("x", strike); on("rest", revealRest); on("next", nextRound);
  on("stealFail", stealFail); on("stealWin", stealWin);
  on("tiebreak", startTB); on("tbNew", startTB);
  on("fmGo", () => startFM(Math.max(0, winnerIdx())));
  on("fmBegin", fmBegin); on("fmDone", fmDone); on("fmP2", fmNextPlayer); on("fmReveal", fmRevealNext);
  on("fmAll", () => { while (S.fm.shown < 10) fmRevealNext(); });
  on("toFinal", () => { snap(); S.screen = "final"; render(); });
  on("again", () => { clearInterval(tick); dropSave(); HIST = []; Object.assign(S, { fm: null, customErr: null, screen: "setup" }); render(); });
  on("randPick", () => { const mine = shuffle((room.players || []).filter(p => p.team === S.fm.team)); if (mine[0]) $("#fmN1").value = mine[0].name; if (mine[1]) $("#fmN2").value = mine[1].name; });
  $$("[data-pick]").forEach(b => b.onclick = () => { const a = $("#fmN1"), c = $("#fmN2"); if (!a.value.trim()) a.value = b.dataset.pick; else c.value = b.dataset.pick; });
  const cb = $("#clockBtn"); if (cb) cb.onclick = () => cb.dataset.act === "start" ? fmStartClock() : fmPause();
  const pk = $("#peek"); if (pk) pk.onchange = () => { S.peek = pk.checked; render(); };
  /* إعدادات */
  $$(".seg").forEach(g => g.querySelectorAll("button").forEach(b => b.onclick = () => {
    readSetup(); const k = g.id, v = b.dataset.v; S.set[k] = /^\d+$/.test(v) ? +v : v;
    if (k === "mode" && v === "kids") { S.set.lvl = "easy"; }
    store.set("wg_set", S.set); render();
  }));
  $$("[data-cat]").forEach(c => c.onchange = () => { readSetup(); const k = c.dataset.cat; S.set.cats = c.checked ? S.set.cats.concat(k) : S.set.cats.filter(x => x !== k); if (!S.set.cats.length) S.set.cats = CATS.slice(); store.set("wg_set", S.set); render(); });
  ["fo", "fmOn"].forEach(id => { const e = $("#" + id); if (e) e.onchange = () => { readSetup(); S.set[id] = e.checked; store.set("wg_set", S.set); }; });
  ["tA", "tB"].forEach(id => { const e = $("#" + id); if (e) e.oninput = () => { S.teams[id === "tA" ? 0 : 1] = e.value.trim() || S.teams[id === "tA" ? 0 : 1]; store.set("wg_teams", S.teams); pushTV(); }; });
  /* اللعب */
  $$(".tile[data-i]").forEach(t => t.onclick = () => reveal(+t.dataset.i));
  $$("button[data-team]").forEach(t => t.onclick = () => setActive(+t.dataset.team));
  $$("[data-award]").forEach(t => t.onclick = () => manualAward(+t.dataset.award));
  $$("[data-adj]").forEach(t => t.onclick = () => adjust(+t.dataset.adj, +t.dataset.d));
  $$("[data-tb]").forEach(b => b.onclick = () => tbWin(+b.dataset.tb));
  $$("[data-fm]").forEach(t => t.onclick = () => fmPick(+t.dataset.fm, +t.dataset.ai));
  $$("[data-clear]").forEach(t => t.onclick = () => fmClear(+t.dataset.clear));
  $$("form[data-typed]").forEach(f => f.onsubmit = e => { e.preventDefault(); fmTyped(+f.dataset.typed); });
  $$("[data-hidetip]").forEach(b => b.onclick = () => { tipsOff[b.dataset.hidetip] = 1; store.set("wg_tips", tipsOff); b.closest(".tip").remove(); });
  bindPlayers(); bindBuzz();
}
document.addEventListener("keydown", e => {
  if (route.view !== "host" || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = e.key;
  if ((k === "u" || k === "U" || k === "ع") && S.screen !== "setup") { undo(); return; }
  if (S.screen === "play" || S.screen === "tb") {
    const d = k.replace(/[٠-٩]/g, c => "٠١٢٣٤٥٦٧٨٩".indexOf(c));
    if (/^[1-8]$/.test(d)) reveal(+d - 1);
    else if (k === "x" || k === "X" || k === "ء") strike();
    else if ((k === "n" || k === "N" || k === "ى") && S.done) nextRound();
  } else if (S.screen === "fm" && S.fm) {
    if (S.fm.phase === "reveal" && (k === " " || k === "Enter")) { e.preventDefault(); fmRevealNext(); }
    else if (S.fm.phase === "play" && (k === "p" || k === "P" || k === "ح")) { S.fm.running ? fmPause() : fmStartClock(); }
  }
});

/* ================================================================
   شاشة العرض (التلفزيون)
   ================================================================ */
let D = null, lastFx = null, soundOn = false, tvTick = null, lastRem = null, tvCode = route.code, tvPlayers = [], tvBuzz = { open: false, order: [] }, lastGid = null, idleT = null;
const tvSeen = new Set();
function applyTV(st) {
  if (!st || !st.v) return;
  if (D && st.at < D.at) return;
  const first = lastFx === null;
  (st.fx || []).forEach(e => { if (!first && e.id > lastFx) { if (e.t === "x") showX(e.n); else if (soundOn && SND[e.t]) SND[e.t](); } });
  lastFx = Math.max(lastFx || 0, ...(st.fx || []).map(e => e.id), 0);
  const newGame = st.gid && st.gid !== lastGid && st.screen === "play" && st.play && st.play.round === 0 && st.play.tiles.every(t => t === "h" || t === "e");
  if (st.gid) lastGid = st.gid;
  const wasWinner = D && D.play && !D.play.done && st.play && st.play.done;
  D = st; renderTV();
  if (newGame && !first) countdown();
  if (wasWinner) pulse();
  if (st.screen === "end" && st.end && (st.end.final || st.end.big)) confetti();
}
function countdown() {
  const o = document.createElement("div"); o.className = "cd"; document.body.appendChild(o);
  let n = 3; const step = () => { if (n === 0) { o.textContent = "يلا!"; setTimeout(() => o.remove(), 700); return; } o.textContent = fmt(n); if (soundOn) SND.blip(); n--; setTimeout(step, 800); };
  step();
}
function pulse() { const p = $(".pot"); if (p) p.classList.add("pulse"); }
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || $("canvas.conf")) return;
  const c = document.createElement("canvas"); c.className = "conf"; document.body.appendChild(c);
  const g = c.getContext("2d"), W = c.width = innerWidth, H = c.height = innerHeight;
  const cols = ["#f4b63f", "#43d1c4", "#ff8fc7", "#6ee07a", "#fff"];
  const bits = Array.from({ length: 160 }, () => ({ x: Math.random() * W, y: -Math.random() * H, s: 4 + Math.random() * 6, v: 2 + Math.random() * 4, r: Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)] }));
  let t = 0; const draw = () => { g.clearRect(0, 0, W, H); bits.forEach(b => { b.y += b.v; b.x += Math.sin((t + b.r) / 20); g.fillStyle = b.c; g.fillRect(b.x, b.y, b.s, b.s * .6); }); if (++t < 260) requestAnimationFrame(draw); else c.remove(); }; draw();
}
function tvTeamsHTML(active, pot, mlt) {
  return `<section class="scores">${[0, 1].map(t => `<div class="team ${t ? "b" : "a"} ${active === t ? "active" : ""}"><span class="nm">${esc(D.teams[t])}</span><span class="sc">${fmt(D.scores[t])}</span></div>`).join("")}
   <div class="pot"><span class="lbl">نقاط الجولة</span><span class="val">${fmt(pot || 0)}</span><span class="mult">${mlt > 1 ? "×" + fmt(mlt) : "&nbsp;"}</span></div></section>`;
}
function tvBuzzHTML() {
  const o = tvBuzz.order || []; if (!o.length && !tvBuzz.open) return "";
  return `<div class="bzrow big">${tvBuzz.open && !o.length ? `<span class="bz">🔔 الجرس مفتوح… مين الأسرع؟</span>` : ""}${o.map((b, i) => `<span class="bz ${b.team ? "tb" : "ta"}">${i === 0 ? "🔔 " : ""}${esc(b.name)} · ${esc(D ? D.teams[b.team] : "")}</span>`).join("")}</div>`;
}
function renderTV() {
  app.className = "app tv";
  const bar = `<div class="tvbar"><span class="logo">وش قالوا؟</span><span class="tvctl">
    ${soundOn ? "" : '<button class="primary" id="tvSound">🔊 شغّل الصوت</button>'}<button id="tvFull">⛶ ملء الشاشة</button><a class="btn" href="/">خروج</a></span></div>
    ${net.status === "lost" ? `<div class="conn">انقطع الاتصال بالمقدّم، نحاول نرجع تلقائيًا… <button class="mini" id="tvRetry">إعادة الاتصال</button></div>` : ""}`;
  let body = "";
  if (!tvCode) {
    body = `<section class="tvwait"><div class="logo">وش قالوا؟</div><p>اكتب رقم الغرفة اللي يظهر عند المقدّم</p>
      <form id="tvForm" class="codeform"><input id="tvIn" inputmode="numeric" maxlength="5" placeholder="١٢٣٤" autocomplete="off"><button class="primary">اعرض</button></form></section>`;
  } else if (net.status === "gone") {
    body = `<section class="tvwait"><div class="logo">وش قالوا؟</div><p>الغرفة ${tvCode} انتهت أو الرقم غلط.</p><a class="btn primary" href="/tv">أدخل رقم ثاني</a></section>`;
  } else if (!D || D.screen === "setup") {
    const teams = D ? D.teams : null;
    body = `<section class="tvwait"><div class="logo">وش قالوا؟</div>
      ${teams ? `<div class="vs"><span class="ta">${esc(teams[0])}</span><i>ضد</i><span class="tb">${esc(teams[1])}</span></div>` : ""}
      <p>استعدوا! اللعبة تبدأ من جوال المقدّم.</p>
      <div class="joinbox"><img src="/qr.svg?p=/join/${tvCode}" alt="رمز دخول اللاعبين" width="150" height="150"><div><b>تبي تلعب من جوالك؟</b><br>امسح الرمز، أو افتح <span dir="ltr">${esc(location.host)}/join/${tvCode}</span>
      ${tvPlayers.length ? `<div class="pnames">${tvPlayers.map(p => `<span class="${p.team === 0 ? "ta" : p.team === 1 ? "tb" : ""}">${esc(p.name)}</span>`).join("")}</div>` : ""}</div></div>
      <span class="net stat"></span></section>`;
  } else if (D.screen === "play") {
    const Pl = D.play, key = (Pl.tb ? "tb" : "t" + Pl.round) + "|" + Pl.q;
    const tiles = Pl.tiles.map((t, i) => { if (t === "e") return `<div class="tile empty"></div>`;
      const open = Array.isArray(t), k = key + "-" + i, isNew = open && !tvSeen.has(k); if (open) tvSeen.add(k);
      return `<div class="tile ${open && !isNew ? "open" : ""}" ${isNew ? 'data-tvflip="1"' : ""}><span class="face front"><span class="num">${fmt(i + 1)}</span></span>
        <span class="face back"><span class="ans">${open ? esc(t[0]) : ""}</span><span class="pts">${open ? fmt(t[1]) : ""}</span></span></div>`; }).join("");
    let banner = "";
    if (Pl.tb) banner = `<div class="banner done">كل فريق يقول إجابة وحدة، والأعلى يفوز</div>`;
    else if (Pl.done && Pl.winner != null) banner = Pl.stolen === "win" ? `<div class="banner win big">سرقة ناجحة! فريق <b>${esc(D.teams[Pl.winner])}</b> خطف <b>${fmt(Pl.pot * Pl.mult)}</b> نقطة</div>`
      : `<div class="banner done big">🏅 <b>${fmt(Pl.pot * Pl.mult)}</b> نقطة لفريق <b>${esc(D.teams[Pl.winner])}</b></div>`;
    else if (Pl.steal) banner = `<div class="banner steal big">ثلاث أخطاء! فرصة فريق <b>${esc(D.teams[1 - Pl.active])}</b> يسرق النقاط</div>`;
    else if (Pl.fo) banner = `<div class="banner done">المواجهة! مين أسرع فريق؟</div>`;
    body = tvTeamsHTML(Pl.tb || Pl.fo ? -1 : Pl.active, Pl.pot, Pl.mult) + `<div class="qbar">${Pl.tb ? '<span class="chip tb">الجولة الحاسمة</span>' : `<span class="chip">الجولة ${fmt(Pl.round + 1)} من ${fmt(Pl.total)}</span>`}${Pl.mult > 1 ? `<span class="chip x2">نقاط مضاعفة ×${fmt(Pl.mult)}</span>` : ""}</div>
      ${Pl.label ? `<p class="survey">${esc(Pl.label)}</p>` : ""}<h2 class="question">${esc(Pl.q)}</h2>
      <div class="board" style="grid-template-rows:repeat(${Math.ceil(Pl.tiles.length / 2)},auto)">${tiles}</div>
      ${Pl.fo ? tvBuzzHTML() : `<div class="strikes">${[0, 1, 2].map(i => `<span class="${i < Pl.strikes ? "on" : ""}">✕</span>`).join("")}</div>`}${banner}`;
  } else if (D.screen === "fm") {
    const F = D.fm, tm = D.teams[F.team];
    if (F.phase === "reveal") body = `<div class="tvfm" style="padding-block:0"><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2>كشف النتائج</h2></div>${revealBoardHTML(F.rows, tm, F.names, F.target)}`;
    else if (F.phase === "names") body = `<section class="tvfm"><span class="hint">المال السريع</span><h2>فريق ${esc(tm)}</h2><p class="hint">لاعبين، خمس أسئلة، والهدف ${fmt(F.target)} نقطة</p></section>`;
    else if (F.phase === "handover") body = `<section class="tvfm"><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2>دور ${esc(F.names[1])}</h2><p class="hint">${esc(F.names[0])} جمع</p><div class="total"><span class="big">${fmt(F.p1)}</span><span class="of">نقطة</span></div></section>`;
    else body = `<section class="tvfm"><span class="hint">المال السريع · فريق ${esc(tm)}</span><h2>${esc(F.names[F.p])}</h2>
      <div class="clock" id="tvclock">${fmt(tvRemaining())}</div><div class="dots">${[0, 1, 2, 3, 4].map(i => `<i class="${i < F.answered ? "on" : ""}"></i>`).join("")}</div>
      <p class="hint">${F.running ? "الوقت يمشي!" : (F.t <= 0 ? "انتهى الوقت" : "استعد…")}</p></section>`;
  } else {
    const E = D.end;
    body = `<section class="winner"><span class="hint">${E.final ? "النتيجة النهائية" : (E.tb ? "حُسمت بالجولة الحاسمة" : "انتهت الجولات")}</span>
      <div class="crown">${E.tie ? "تعادل!" : (E.final ? "🏆 أبطال الليلة: " : "الفوز لفريق ") + esc(D.teams[E.w])}</div>
      ${E.big ? '<div class="banner win">ومعهم الجائزة الكبرى من المال السريع 🏆</div>' : ""}
      ${scoreCards(E.tie ? -1 : E.w, D.scores, D.teams)}${E.final ? statsHTML(E.stats, D.teams) : ""}</section>`;
  }
  app.innerHTML = bar + body;
  paintNet();
  $$("[data-tvflip]").forEach(el => requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("open"))));
  const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
  on("tvSound", () => { const a = ctx(); if (a && a.resume) a.resume(); soundOn = true; muted = false; SND.ding(); renderTV(); });
  on("tvFull", () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {} });
  on("tvRetry", () => { if (sock) { sock.disconnect(); sock.connect(); } });
  const f = $("#tvForm"); if (f) f.onsubmit = e => { e.preventDefault(); const v = toNum($("#tvIn").value.trim()); if (v) go("/tv/" + v); };
  clockTV();
}
function tvRemaining() { const F = D && D.fm; if (!F) return 0; return F.running ? Math.max(0, Math.ceil((F.endsAt - Date.now()) / 1000)) : F.t; }
function clockTV() {
  clearInterval(tvTick);
  if (!D || D.screen !== "fm" || D.fm.phase !== "play" || !D.fm.running) return;
  tvTick = setInterval(() => { const r = tvRemaining(), c = $("#tvclock"); if (c) { c.textContent = fmt(r); c.classList.toggle("low", r <= 5); }
    if (r !== lastRem && soundOn) { if (r === 10) SND.warn(); else if (r <= 5 && r > 0) SND.blip(); } lastRem = r; if (r <= 0) clearInterval(tvTick); }, 250);
}
async function tvJoin() {
  if (!tvCode || !sock) return;
  const r = await call("tv:join", { code: tvCode });
  if (!r.ok) { net.status = r.error === "gone" ? "gone" : "lost"; renderTV(); return; }
  net.status = "ok"; tvPlayers = r.players || []; tvBuzz = r.buzz || tvBuzz;
  if (r.state) applyTV(r.state); else renderTV();
}
function idleHide() { document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add("idle"), 4000); }

/* ================================================================
   جوال اللاعب
   ================================================================ */
let me = store.get("wg_me", { pid: uid(), name: "" }), J = null, jBuzz = { open: false, order: [] }, jJoined = false, jCode = route.code;
store.set("wg_me", me);
function renderJoin() {
  app.className = "app join";
  let body;
  if (!jCode) body = `<section class="panel"><h1 class="h">ادخل اللعبة</h1><form id="jCodeF" class="codeform"><input id="jCode" inputmode="numeric" maxlength="5" placeholder="رقم الغرفة"><button class="primary">التالي</button></form></section>`;
  else if (net.status === "gone") body = `<section class="panel"><h1 class="h">الغرفة ${jCode} مو موجودة</h1><p class="hint">تأكد من الرقم عند المقدّم.</p><a class="btn primary" href="/join">رقم ثاني</a></section>`;
  else if (!jJoined) body = `<section class="panel"><h1 class="h">الغرفة ${jCode}</h1><form id="jNameF" class="codeform"><input id="jName" maxlength="20" placeholder="اسمك" value="${esc(me.name)}" autocomplete="nickname"><button class="primary">دخول</button></form>
      <p class="hint">المقدّم يوزعكم على الفريقين، وبعدها تقدر تضغط الجرس في المواجهة.</p></section>`;
  else {
    const myT = me.team, teams = J ? J.teams : ["الفريق الأول", "الفريق الثاني"];
    const done = (jBuzz.order || []).find(o => o.team === myT), mine = (jBuzz.order || []).find(o => o.pid === me.pid);
    const can = jBuzz.open && myT != null && !done;
    const Pl = J && J.screen === "play" && J.play;
    body = `<section class="jhead"><span class="hint">الغرفة ${jCode}</span><b class="${myT === 0 ? "ta" : myT === 1 ? "tb" : ""}">${esc(me.name)} · ${myT == null ? "بانتظار توزيع الفرق" : esc(teams[myT])}</b><span class="net stat"></span></section>
      ${J && J.scores ? `<div class="mini-scores"><span class="ta">${esc(teams[0])} ${fmt(J.scores[0])}</span><span class="tb">${esc(teams[1])} ${fmt(J.scores[1])}</span></div>` : ""}
      ${Pl ? `<h2 class="question">${esc(Pl.q)}</h2>` : `<p class="hint" style="text-align:center">تابع الشاشة الكبيرة</p>`}
      <button id="buzzer" class="buzzer ${myT === 1 ? "tb" : "ta"} ${mine && jBuzz.order[0].pid === me.pid ? "won" : ""}" ${can ? "" : "disabled"}>${mine ? (jBuzz.order[0].pid === me.pid ? "أنت الأسرع! 🔔" : "ضغطت ✔") : done ? "فريقك ضغط" : jBuzz.open ? "اضغط!" : "الجرس مقفل"}</button>
      ${(jBuzz.order || []).length ? `<div class="bzrow">${jBuzz.order.map((o, i) => `<span class="bz ${o.team ? "tb" : "ta"}">${i === 0 ? "🔔 " : ""}${esc(o.name)}</span>`).join("")}</div>` : ""}`;
  }
  app.innerHTML = `<header class="brand"><a class="logo" href="/">وش قالوا؟</a></header>` + body;
  paintNet();
  const cf = $("#jCodeF"); if (cf) cf.onsubmit = e => { e.preventDefault(); const v = toNum($("#jCode").value.trim()); if (v) go("/join/" + v); };
  const nf = $("#jNameF"); if (nf) nf.onsubmit = e => { e.preventDefault(); const n = $("#jName").value.trim(); if (!n) return; me.name = n.slice(0, 20); store.set("wg_me", me); joinRoom(); };
  const bz = $("#buzzer"); if (bz) bz.onclick = async () => { bz.disabled = true; ctx(); const r = await call("player:buzz", {}); if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {} if (!r.ok) renderJoin(); };
}
async function joinRoom() {
  if (!sock || !jCode || !me.name) { renderJoin(); return; }
  const r = await call("player:join", { code: jCode, pid: me.pid, name: me.name });
  if (!r.ok) { if (r.error === "gone") net.status = "gone"; renderJoin(); return; }
  jJoined = true; net.status = "ok"; me.team = r.me.team; J = r.state; jBuzz = r.buzz || jBuzz; renderJoin();
}

/* ================================================================
   الرئيسية، بنك الأسئلة، السجل
   ================================================================ */
function renderHome() {
  app.className = "app home";
  const sv = store.get("wg_save", null), canResume = sv && sv.screen && sv.screen !== "setup" && sv.screen !== "final" && sv.teams;
  app.innerHTML = `<section class="hero"><h1 class="logo">وش قالوا؟</h1><p>لعبة عائلية بين فريقين: خمّنوا أشهر إجابات الناس، وتجنّبوا الأخطاء الثلاث.</p></section>
   <nav class="menu">
    <a class="card main" href="/host"><b>🎮 ابدأ لعبة جديدة</b><span>جهّز الفريقين من جوالك وابدأ</span></a>
    ${canResume ? `<a class="card" href="/host?resume=1"><b>↺ استكمل اللعبة</b><span>${esc(sv.teams[0])} ${fmt(sv.scores[0])} – ${fmt(sv.scores[1])} ${esc(sv.teams[1])}</span></a>` : ""}
    <a class="card" href="/tv"><b>📺 شاشة العرض</b><span>افتحها على التلفزيون واكتب رقم الغرفة</span></a>
    <a class="card" href="/join"><b>📱 العب من جوالك</b><span>ادخل الغرفة واضغط الجرس في المواجهة</span></a>
    <a class="card" href="/bank"><b>📚 بنك الأسئلة</b><span>${fmt(allQs().length)} سؤال: تصفح وأضف وصدّر</span></a>
    <a class="card" href="/history"><b>🏆 السجل والترتيب</b><span>نتائج الألعاب السابقة على هذا الجهاز</span></a>
   </nav>
   <details class="how"><summary>طريقة اللعب</summary><ol>
    <li>المقدّم يفتح «ابدأ لعبة جديدة» من جواله، ويكتب أسماء الفريقين.</li>
    <li>على التلفزيون: افتح «شاشة العرض» واكتب رقم الغرفة، أو امسح الرمز اللي عند المقدّم.</li>
    <li>كل جولة سؤال ولوحة إجابات مخفية. الفريق يقول إجابات، والمقدّم يكشف الصحيحة.</li>
    <li>ثلاث أخطاء، وبعدها الفريق الثاني عنده فرصة وحدة يسرق النقاط.</li>
    <li>الفريق الفائز يلعب «المال السريع»: لاعبين، خمس أسئلة، وهدف للجائزة الكبرى.</li></ol>
    <p class="hint">لتثبيتها على الجوال: من المتصفح اختر «إضافة إلى الشاشة الرئيسية».</p></details>`;
}
let bankQ = "", bankCat = "all", bankMsg = "";
function renderBank() {
  app.className = "app bank";
  const off = offSet(), cs = customQs();
  const list = BASE.concat(cs).filter(x => (bankCat === "all" || x.c === bankCat || (bankCat === "custom" && x.custom)) && (!bankQ || x.q.includes(bankQ) || x.a.some(a => a[0].includes(bankQ))));
  app.innerHTML = `<header class="brand"><a class="logo" href="/">وش قالوا؟</a><div class="tiny"><a class="btn" href="/host">ابدأ لعبة</a></div></header>
   <section class="panel"><h1 class="h">بنك الأسئلة</h1>
    <p class="hint">${fmt(BASE.length)} سؤال جاهز + ${fmt(cs.length)} من أسئلتكم + ${fmt(BASE_FM.length)} للمال السريع. الأسئلة الموقفة ما تطلع في اللعب. التعديلات محفوظة على هذا الجهاز.</p>
    <div class="row"><label for="bq">بحث<input id="bq" value="${esc(bankQ)}" placeholder="كلمة من السؤال أو الإجابة"></label>
    <label for="bc">الفئة<select id="bc"><option value="all">الكل</option>${CATS.map(c => `<option ${bankCat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}<option value="custom" ${bankCat === "custom" ? "selected" : ""}>أسئلتكم</option></select></label></div>
    <details><summary>➕ أضف أسئلة</summary>
     <p class="hint">السؤال في سطر، وتحته كل إجابة ونقاطها (مثل: ماي - 35)، وسطر فاضي بين الأسئلة.</p>
     <textarea id="newQ" placeholder="شي تلقاه في ثلاجة أي بيت&#10;ماي - 35&#10;حليب - 25"></textarea>
     <div class="row"><label for="newC">الفئة<select id="newC">${CATS.map(c => `<option>${esc(c)}</option>`).join("")}</select></label></div>
     <div class="btns"><button class="primary" id="addQ">احفظ الأسئلة</button></div></details>
    <details><summary>⇅ استيراد وتصدير</summary>
     <p class="hint">استيراد ملف JSON (من التصدير) أو CSV بالأعمدة: السؤال، الإجابة، النقاط، الفئة. كل إجابة في سطر، والسطور اللي لها نفس السؤال تنجمع.</p>
     <div class="btns"><label class="btn" for="imp">اختر ملف</label><input id="imp" type="file" accept=".json,.csv,.txt" hidden><button id="exp">صدّر أسئلتكم (JSON)</button><button id="expAll">صدّر البنك كامل</button></div></details>
    ${bankMsg ? `<div class="banner done" style="text-align:start">${bankMsg}</div>` : ""}
   </section>
   <p class="hint" style="text-align:center">${fmt(list.length)} نتيجة</p>
   <div class="qlist">${list.slice(0, 300).map(x => `<article class="qcard ${off.has(x.id) ? "off" : ""}"><div class="qh"><b>${esc(x.q)}</b>
     <span class="tags"><span class="chip">${esc(x.c)}</span><span class="chip">${LVL[x.l] || ""}</span>${x.real ? '<span class="chip">استفتاء حقيقي</span>' : ""}</span></div>
     <p class="ans">${x.a.map(a => `${esc(a[0])} <b>${fmt(a[1])}</b>`).join(" · ")}</p>
     <div class="btns"><button class="mini" data-off="${x.id}">${off.has(x.id) ? "تشغيل" : "إيقاف"}</button>${x.custom ? `<button class="mini x" data-del="${x.id}">حذف</button>` : ""}</div></article>`).join("")}</div>`;
  const bq = $("#bq"); bq.oninput = () => { bankQ = bq.value.trim(); clearTimeout(bq._t); bq._t = setTimeout(() => { renderBank(); const n = $("#bq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $("#bc").onchange = e => { bankCat = e.target.value; renderBank(); };
  $$("[data-off]").forEach(b => b.onclick = () => { const s = offSet(); s.has(b.dataset.off) ? s.delete(b.dataset.off) : s.add(b.dataset.off); store.set("wg_off", [...s]); renderBank(); });
  $$("[data-del]").forEach(b => b.onclick = () => { if (b.dataset.sure) { store.set("wg_custom", customQs().filter(x => x.id !== b.dataset.del)); renderBank(); } else { b.dataset.sure = 1; b.textContent = "متأكد؟ اضغط مرة ثانية"; } });
  $("#addQ").onclick = () => { const { qs, errors } = parseText($("#newQ").value); addCustom(qs, $("#newC").value, errors); };
  $("#imp").onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => importText(String(rd.result), f.name); rd.readAsText(f); };
  $("#exp").onclick = () => download("wesh-galo-custom.json", JSON.stringify(customQs().map(x => ({ q: x.q, a: x.a, c: x.c })), null, 1));
  $("#expAll").onclick = () => download("wesh-galo-bank.json", JSON.stringify(BASE.concat(customQs()).map(x => ({ q: x.q, a: x.a, c: x.c, l: x.l, real: x.real })), null, 1));
}
function addCustom(qs, cat, errors) {
  const have = new Set(BASE.concat(customQs()).map(x => x.q.trim()));
  const fresh = [], dup = [];
  qs.forEach(x => { if (have.has(x.q.trim())) dup.push(x.q); else { have.add(x.q.trim()); fresh.push({ id: "c" + uid(), q: x.q, a: x.a, c: CATS.includes(x.c) ? x.c : cat || "منوعات", l: levelOf(x.a), real: 0, custom: true }); } });
  store.set("wg_custom", customQs().concat(fresh));
  bankMsg = `انضاف ${fmt(fresh.length)} سؤال.` + (dup.length ? `<br>تجاهلنا ${fmt(dup.length)} مكرر: ${dup.slice(0, 5).map(esc).join("، ")}` : "") + (errors && errors.length ? `<ul class="errs">${errors.slice(0, 15).map(e => `<li>${esc(e)}</li>`).join("")}</ul>` : "");
  renderBank();
}
function importText(txt, nm) {
  let qs = [], errors = [];
  try {
    if (/\.json$/i.test(nm) || /^\s*[\[{]/.test(txt)) {
      const arr = JSON.parse(txt); (Array.isArray(arr) ? arr : []).forEach((x, i) => {
        const a = Array.isArray(x.a) ? x.a.filter(p => Array.isArray(p) && p[0] && +p[1] > 0).map(p => [String(p[0]).slice(0, 40), +p[1]]) : [];
        if (!x.q || a.length < 2) errors.push(`العنصر ${fmt(i + 1)}: ناقص سؤال أو إجابتين.`); else qs.push({ q: String(x.q).slice(0, 120), a: a.sort((p, q) => q[1] - p[1]).slice(0, 8), c: x.c });
      });
    } else {
      const groups = new Map();
      txt.split(/\r?\n/).forEach((line, i) => {
        if (!line.trim()) return; const cells = line.split(/[,;\t]/).map(s => s.replace(/^"|"$/g, "").trim());
        if (i === 0 && /سؤال|question/i.test(cells[0])) return;
        const [q, a, p, c] = cells, n = toNum(p);
        if (!q || !a || !(n > 0)) { errors.push(`السطر ${fmt(i + 1)}: لازم يكون فيه سؤال وإجابة ونقاط.`); return; }
        if (!groups.has(q)) groups.set(q, { q, a: [], c }); groups.get(q).a.push([a, n]);
      });
      groups.forEach(g => { if (g.a.length < 2) errors.push(`«${g.q}»: إجابة وحدة بس.`); else qs.push({ q: g.q, a: g.a.sort((x, y) => y[1] - x[1]).slice(0, 8), c: g.c }); });
    }
  } catch (e) { errors.push("الملف مو بالصيغة المتوقعة."); }
  addCustom(qs, "منوعات", errors);
}
function download(fn, text) { const b = new Blob([text], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = fn; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function renderHistory() {
  app.className = "app hist";
  const h = store.get("wg_hist", []), tbl = new Map();
  h.forEach(g => g.teams.forEach((t, i) => { const r = tbl.get(t) || { t, p: 0, w: 0, pts: 0 }; r.p++; if (g.w === i) r.w++; r.pts += g.scores[i]; tbl.set(t, r); }));
  const rows = [...tbl.values()].sort((a, b) => b.w - a.w || b.pts - a.pts);
  app.innerHTML = `<header class="brand"><a class="logo" href="/">وش قالوا؟</a><div class="tiny"><a class="btn" href="/host">ابدأ لعبة</a></div></header>
   <section class="panel"><h1 class="h">الترتيب العام</h1>
   ${rows.length ? `<div class="scroll"><table class="stats"><thead><tr><th>الفريق</th><th>لعب</th><th>فاز</th><th>مجموع النقاط</th></tr></thead><tbody>${rows.map((r, i) => `<tr><th>${i === 0 ? "🥇 " : i === 1 ? "🥈 " : i === 2 ? "🥉 " : ""}${esc(r.t)}</th><td>${fmt(r.p)}</td><td>${fmt(r.w)}</td><td>${fmt(r.pts)}</td></tr>`).join("")}</tbody></table></div>
     <p class="hint">الترتيب بعدد مرات الفوز. استخدموا نفس أسماء الفرق كل مرة عشان يصير دوري.</p>` : `<p class="hint">ما فيه ألعاب محفوظة على هذا الجهاز للحين. تنحفظ النتيجة تلقائيًا بعد كل لعبة.</p>`}</section>
   ${h.length ? `<section class="panel"><h2 class="h">آخر الألعاب</h2><ol class="games">${h.map(g => `<li><time>${new Date(g.at).toLocaleDateString("ar-SA", { day: "numeric", month: "long" })}</time>
     <span class="${g.w === 0 ? "win" : ""}">${esc(g.teams[0])} ${fmt(g.scores[0])}</span> – <span class="${g.w === 1 ? "win" : ""}">${fmt(g.scores[1])} ${esc(g.teams[1])}</span>
     ${g.fm ? `<small>${g.fm.big ? "🏆 الجائزة الكبرى" : "المال السريع"} ${fmt(g.fm.total)}</small>` : ""}</li>`).join("")}</ol>
     <button class="mini x" id="clrH">امسح السجل</button></section>` : ""}`;
  const c = $("#clrH"); if (c) c.onclick = () => { if (c.dataset.sure) { store.del("wg_hist"); renderHistory(); } else { c.dataset.sure = 1; c.textContent = "متأكد؟ اضغط مرة ثانية"; } };
}

/* ================= التشغيل ================= */
function boot() {
  if (route.view === "host") {
    const t = store.get("wg_teams", null); if (t) S.teams = t;
    const g = store.get("wg_save", null);
    if (g && g.screen && g.screen !== "setup" && g.screen !== "final" && g.teams) {
      if (/resume=1/.test(location.search)) { S = g; if (S.fm) S.fm.running = false; history.replaceState(null, "", "/host"); } else RESUME = g;
    }
    render(); if (sock) { if (sock.connected) ensureRoom(); } else { net.status = "off"; paintNet(); }
    if (bc) bc.onmessage = () => {};
  } else if (route.view === "tv") {
    document.addEventListener("pointermove", idleHide); idleHide();
    if (bc) bc.onmessage = e => applyTV(e.data);
    if (sock) {
      net.listeners.push(() => tvJoin());
      sock.on("state", st => applyTV(st));
      sock.on("players", l => { tvPlayers = l; if (!D || D.screen === "setup") renderTV(); });
      sock.on("buzz", b => { const isNew = (b.order || []).length > (tvBuzz.order || []).length; tvBuzz = b; if (isNew && soundOn) SND.bell(); if (D && D.screen === "play") renderTV(); });
    }
    renderTV(); if (sock && sock.connected) tvJoin();
  } else if (route.view === "join") {
    if (sock) {
      net.listeners.push(() => { if (me.name && jCode) joinRoom(); });
      sock.on("state", st => { J = st; renderJoin(); });
      sock.on("buzz", b => { jBuzz = b; renderJoin(); });
      sock.on("players", l => { const m = l.find(p => p.pid === me.pid); if (m) { me.team = m.team; renderJoin(); } });
      sock.on("kicked", pid => { if (pid === me.pid) { jJoined = false; renderJoin(); } });
    }
    if (me.name && jCode && sock && sock.connected) joinRoom(); else renderJoin();
  } else if (route.view === "bank") renderBank();
  else if (route.view === "history") renderHistory();
  else renderHome();
}
if (sock) sock.on("connect", () => { if (net.status !== "ok") { net.status = route.view === "host" ? "connecting" : net.status; paintNet(); } });
boot();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});

/* للاختبار فقط */
window.WG = { get S() { return S; }, set S(v) { S = v; }, room, award, reveal, strike, render, fmPick, fmLocked, winnerIdx, get HIST() { return HIST; } };
})();
