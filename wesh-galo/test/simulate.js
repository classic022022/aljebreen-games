/* اختبار الخادم: غرفة، مقدّم، شاشة، لاعبين، جرس، صلاحيات */
const { server, rooms } = require("../server");
const { io } = require("socket.io-client");
const assert = require("assert");

const PORT = 3999, URL = "http://localhost:" + PORT;
const mk = () => io(URL, { transports: ["websocket"], forceNew: true });
const call = (s, ev, data) => new Promise(r => s.emit(ev, data, r));
const wait = (s, ev) => new Promise(r => s.once(ev, r));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const host = mk(), tv = mk(), p1 = mk(), p2 = mk(), p3 = mk(), bad = mk();

  const room = await call(host, "host:create", {});
  assert(room.ok && /^\d{4}$/.test(room.code), "room created");
  const { code, token } = room;

  // TV joins before any state
  let r = await call(tv, "tv:join", { code });
  assert(r.ok && r.state === null, "tv joins empty room");
  assert(!(await call(tv, "tv:join", { code: "0000" })).ok, "unknown room refused");

  // state relay
  const got = wait(tv, "state");
  r = await call(host, "host:state", { code, token, state: { screen: "play", play: { q: "سؤال", tiles: ["h", "h"] } } });
  assert(r.ok, "host state accepted");
  assert.equal((await got).play.q, "سؤال", "tv receives state");

  // wrong token refused
  r = await call(bad, "host:state", { code, token: "x".repeat(32), state: { screen: "hack" } });
  assert(!r.ok, "bad token refused");
  r = await call(bad, "host:buzz", { code, token: "nope", open: true });
  assert(!r.ok, "bad token buzz refused");
  assert.equal(rooms.get(code).state.screen, "play", "state not overwritten");

  // oversized state refused
  r = await call(host, "host:state", { code, token, state: { big: "x".repeat(250 * 1024) } });
  assert(!r.ok, "oversized refused");

  // players join
  r = await call(p1, "player:join", { code, pid: "a1", name: "عبدالرحمن" });
  assert(r.ok && r.state.screen === "play", "player gets state");
  await call(p2, "player:join", { code, pid: "a2", name: "عبدالعزيز" });
  await call(p3, "player:join", { code, pid: "a3", name: "<b>نايف</b>" });
  assert.equal(rooms.get(code).players.get("a3").name, "bنايف/b", "name cleaned");
  assert(!(await call(p3, "player:join", { code, pid: "a9", name: "" })).ok, "empty name refused");

  // shuffle teams
  await call(host, "host:shuffle", { code, token });
  const teams = [...rooms.get(code).players.values()].map(p => p.team);
  assert(teams.every(t => t === 0 || t === 1), "everyone has a team");

  // set teams explicitly
  await call(host, "host:team", { code, token, pid: "a1", team: 0 });
  await call(host, "host:team", { code, token, pid: "a2", team: 1 });
  await call(host, "host:team", { code, token, pid: "a3", team: 0 });

  // buzz closed -> refused
  assert(!(await call(p1, "player:buzz")).ok, "buzz refused while closed");
  await call(host, "host:buzz", { code, token, open: true });
  // simultaneous buzz: a3 and a1 same team, a2 other team
  const res = await Promise.all([call(p3, "player:buzz"), call(p1, "player:buzz"), call(p2, "player:buzz")]);
  const b = rooms.get(code).buzz;
  assert.equal(b.order.length, 2, "one buzz per team");
  assert.notEqual(b.order[0].team, b.order[1].team, "two different teams");
  assert.equal(b.open, false, "buzz closes after both teams");
  assert.equal(res.filter(x => x.ok).length, 2, "exactly two accepted");

  // host reconnect
  const host2 = mk();
  r = await call(host2, "host:join", { code, token });
  assert(r.ok && r.players.length === 3, "host rejoins with players");
  assert(!(await call(host2, "host:join", { code, token: "0".repeat(32) })).ok, "host rejoin needs token");

  // kick
  await call(host, "host:kick", { code, token, pid: "a2" });
  assert(!rooms.get(code).players.has("a2"), "player kicked");

  // player reconnect keeps team
  p1.disconnect(); await sleep(100);
  assert.equal(rooms.get(code).players.get("a1").online, false, "offline flagged");
  const p1b = mk();
  r = await call(p1b, "player:join", { code, pid: "a1", name: "عبدالرحمن" });
  assert(r.ok && r.me.team === 0 && r.me.online, "player rejoins with same team");

  // http
  const h = await fetch(URL + "/health").then(x => x.json());
  assert(h.ok, "health ok");
  assert.equal((await fetch(URL + "/qr.svg?p=/tv/" + code)).status, 200, "qr ok");
  assert.equal((await fetch(URL + "/qr.svg?p=https://evil.com")).status, 400, "qr refuses outside links");
  for (const p of ["/", "/tv/" + code, "/join/" + code, "/bank", "/history", "/host"]) {
    assert.equal((await fetch(URL + p)).status, 200, "page " + p);
  }

  [host, host2, tv, p1b, p2, p3, bad].forEach(s => s.disconnect());
  server.close();
  console.log("✔ كل اختبارات الخادم نجحت");
  process.exit(0);
})().catch(e => { console.error("✘", e.message); process.exit(1); });
