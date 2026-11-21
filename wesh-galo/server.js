/* وش قالوا؟ — خادم الغرف
   المقدّم يدير اللعبة من جواله ويرسل "الحالة العامة" (بدون الإجابات المخفية) للخادم،
   والخادم يوصلها لشاشة العرض وجوالات اللاعبين في نفس الغرفة.
   الخادم ما يثق بأحد غير صاحب رمز المقدّم (token). */
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const QRCode = require("qrcode");

const PORT = process.env.PORT || 3000;
const MAX_STATE = 200 * 1024;          // أكبر حجم لحالة اللعبة
const ROOM_IDLE_MS = 12 * 3600 * 1000; // الغرفة تنحذف بعد ١٢ ساعة بدون نشاط
const MAX_PLAYERS = 40;

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 300 * 1024, cors: { origin: false } });

/* ---------- الغرف ---------- */
const rooms = new Map(); // code -> room
function newCode() {
  for (let i = 0; i < 200; i++) {
    const c = String(1000 + crypto.randomInt(9000));
    if (!rooms.has(c)) return c;
  }
  return String(10000 + crypto.randomInt(90000));
}
function makeRoom() {
  const code = newCode();
  const room = {
    code, token: crypto.randomBytes(16).toString("hex"),
    state: null, players: new Map(), // pid -> {pid,name,team,online}
    buzz: { open: false, order: [], seq: 0 },
    created: Date.now(), touched: Date.now(),
  };
  rooms.set(code, room);
  return room;
}
const clean = (s, n = 24) => String(s == null ? "" : s).replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, n);
const getRoom = code => rooms.get(clean(code, 6));
const isHost = (room, token) => room && typeof token === "string" &&
  token.length === room.token.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(room.token));
const playerList = room => [...room.players.values()].map(p => ({ pid: p.pid, name: p.name, team: p.team, online: p.online }));
function sendPlayers(room) { io.to("h:" + room.code).to("v:" + room.code).to("p:" + room.code).emit("players", playerList(room)); }
function sendBuzz(room) {
  const b = { open: room.buzz.open, seq: room.buzz.seq, order: room.buzz.order };
  io.to("h:" + room.code).emit("buzz", b); io.to("v:" + room.code).emit("buzz", b); io.to("p:" + room.code).emit("buzz", b);
}

setInterval(() => {
  const now = Date.now();
  for (const [c, r] of rooms) if (now - r.touched > ROOM_IDLE_MS) rooms.delete(c);
}, 30 * 60 * 1000).unref();

/* ---------- الاتصالات ---------- */
io.on("connection", socket => {
  let my = { code: null, role: null, pid: null };
  const ack = (cb, v) => { if (typeof cb === "function") cb(v); };

  /* المقدّم ينشئ غرفة جديدة */
  socket.on("host:create", (_, cb) => {
    const room = makeRoom();
    my = { code: room.code, role: "host" };
    socket.join("h:" + room.code);
    ack(cb, { ok: true, code: room.code, token: room.token });
  });

  /* المقدّم يرجع لغرفته (بعد انقطاع أو إعادة فتح) */
  socket.on("host:join", ({ code, token } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false, error: "gone" });
    room.touched = Date.now();
    my = { code: room.code, role: "host" };
    socket.join("h:" + room.code);
    ack(cb, { ok: true, code: room.code, players: playerList(room), buzz: room.buzz });
  });

  /* المقدّم يرسل الحالة العامة للعبة */
  socket.on("host:state", ({ code, token, state } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false, error: "auth" });
    let json;
    try { json = JSON.stringify(state); } catch (e) { return ack(cb, { ok: false, error: "bad" }); }
    if (!json || json.length > MAX_STATE) return ack(cb, { ok: false, error: "size" });
    room.state = JSON.parse(json);
    room.touched = Date.now();
    socket.to("v:" + room.code).to("p:" + room.code).emit("state", room.state);
    ack(cb, { ok: true });
  });

  /* أوامر المقدّم: الجرس، توزيع الفرق، طرد لاعب */
  socket.on("host:buzz", ({ code, token, open } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false });
    room.buzz = { open: !!open, order: [], seq: room.buzz.seq + 1 };
    sendBuzz(room); ack(cb, { ok: true });
  });
  socket.on("host:team", ({ code, token, pid, team } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false });
    const p = room.players.get(clean(pid, 40));
    if (p) p.team = team === 0 || team === 1 ? team : null;
    sendPlayers(room); ack(cb, { ok: true });
  });
  socket.on("host:shuffle", ({ code, token } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false });
    const list = [...room.players.values()];
    for (let i = list.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
    list.forEach((p, i) => { p.team = i % 2; });
    sendPlayers(room); ack(cb, { ok: true });
  });
  socket.on("host:kick", ({ code, token, pid } = {}, cb) => {
    const room = getRoom(code);
    if (!room || !isHost(room, token)) return ack(cb, { ok: false });
    room.players.delete(clean(pid, 40));
    io.to("p:" + room.code).emit("kicked", clean(pid, 40));
    sendPlayers(room); ack(cb, { ok: true });
  });

  /* شاشة العرض: قراءة فقط */
  socket.on("tv:join", ({ code } = {}, cb) => {
    const room = getRoom(code);
    if (!room) return ack(cb, { ok: false, error: "gone" });
    my = { code: room.code, role: "tv" };
    socket.join("v:" + room.code);
    ack(cb, { ok: true, state: room.state, players: playerList(room), buzz: room.buzz });
  });

  /* اللاعب من جواله */
  socket.on("player:join", ({ code, pid, name } = {}, cb) => {
    const room = getRoom(code);
    if (!room) return ack(cb, { ok: false, error: "gone" });
    pid = clean(pid, 40); name = clean(name, 20);
    if (!pid || !name) return ack(cb, { ok: false, error: "name" });
    let p = room.players.get(pid);
    if (!p) {
      if (room.players.size >= MAX_PLAYERS) return ack(cb, { ok: false, error: "full" });
      p = { pid, name, team: null, online: true };
      room.players.set(pid, p);
    }
    p.name = name; p.online = true;
    my = { code: room.code, role: "player", pid };
    socket.join("p:" + room.code);
    room.touched = Date.now();
    sendPlayers(room);
    ack(cb, { ok: true, state: room.state, buzz: room.buzz, me: p });
  });
  socket.on("player:buzz", (_, cb) => {
    const room = my.role === "player" && rooms.get(my.code);
    if (!room) return ack(cb, { ok: false });
    const p = room.players.get(my.pid);
    if (!p || p.team == null || !room.buzz.open) return ack(cb, { ok: false });
    if (room.buzz.order.some(o => o.team === p.team)) return ack(cb, { ok: false, error: "teamDone" });
    room.buzz.order.push({ pid: p.pid, name: p.name, team: p.team, at: Date.now() });
    if (room.buzz.order.length >= 2) room.buzz.open = false;
    sendBuzz(room); ack(cb, { ok: true });
  });

  socket.on("disconnect", () => {
    if (my.role === "player") {
      const room = rooms.get(my.code), p = room && room.players.get(my.pid);
      if (p) { p.online = false; sendPlayers(room); }
    }
  });
});

/* ---------- صفحات وخدمات ---------- */
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "same-origin");
  next();
});
app.get("/health", (req, res) => res.json({ ok: true, rooms: rooms.size }));
/* رمز QR لرابط من نفس الموقع فقط */
app.get("/qr.svg", async (req, res) => {
  const p = String(req.query.p || "/");
  if (!/^\/(tv|join)\/\d{4,5}$/.test(p)) return res.status(400).end();
  const url = `${req.protocol}://${req.get("host")}${p}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#13143a", light: "#ffffff" } });
  res.type("image/svg+xml").set("Cache-Control", "public, max-age=3600").send(svg);
});
app.use(express.static(path.join(__dirname, "public"), {
  setHeaders: (res, file) => {
    if (file.endsWith(".html") || file.endsWith("sw.js")) res.set("Cache-Control", "no-cache");
  },
}));
/* كل المسارات (المقدّم، الشاشة، اللاعب، البنك) صفحة واحدة */
app.get(["/", "/host", "/tv", "/tv/:code", "/join", "/join/:code", "/bank", "/history"], (req, res) => {
  res.set("Cache-Control", "no-cache").sendFile(path.join(__dirname, "public", "index.html"));
});

if (require.main === module) server.listen(PORT, () => console.log("wesh-galo on " + PORT));
module.exports = { server, rooms };
