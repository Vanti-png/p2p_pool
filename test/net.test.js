import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

// net.js runs unchanged against a fake PeerJS that the tests can break on purpose.
const peers = [];
class Conn extends EventEmitter {
  constructor(seat) { super(); this.open = true; this.metadata = { seat }; this.sent = []; }
  send(d) { this.sent.push(d); }
  close() { if (this.open) { this.open = false; this.emit("close"); } }
}
class Peer extends EventEmitter {
  constructor(id) { super(); this.id = id; this.destroyed = this.disconnected = false; this.reconnects = 0; peers.push(this); }
  destroy() { this.destroyed = true; }
  reconnect() {
    if (!this.disconnected) throw new Error("not disconnected"); // as PeerJS does
    this.disconnected = false;
    this.reconnects++;
  }
  connect() { return (this.conn = new Conn()); }
}
globalThis.window = { Peer };
const saved = new Map();
Object.defineProperty(globalThis, "localStorage", {
  value: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) },
});
const GUEST = "guest-key-1", OTHER = "other-key-2";
globalThis.document = { createElement: () => ({}), head: { append: (s) => queueMicrotask(() => s.onload()) } };
const { Link, cleanCode } = await import("../app/net.js");

function link() {
  const log = [];
  const l = new Link({
    code: () => log.push("code"), open: () => log.push("open"), message: (m) => log.push(m.t),
    lost: () => log.push("lost"), error: (k) => log.push(`error ${k}`),
  });
  return { l, log };
}

async function room() {
  const { l, log } = link();
  await l.host();
  return { l, log, peer: peers.at(-1) };
}

function dropServer(peer) {
  peer.emit("error", { type: "network" });
  peer.disconnected = true;
  peer.emit("disconnected");
}

test("room survives losing the server while waiting", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { log, peer } = await room();
  peer.emit("open");
  dropServer(peer);
  t.mock.timers.tick(3000);
  peer.emit("open");
  assert.deepEqual(log, ["code"]);
  assert.equal(peer.reconnects, 1);
  assert.equal(peer.destroyed, false);
});

test("room survives both connections dropping, and the opponent can return", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { l, log, peer } = await room();
  peer.emit("open");
  const a = new Conn(GUEST);
  peer.emit("connection", a);
  a.emit("open");
  a.close();
  dropServer(peer);
  // The server may still think the old registration is alive; that must not change the code.
  peer.emit("error", { type: "unavailable-id" });
  const b = new Conn(GUEST);
  peer.emit("connection", b);
  b.emit("open");
  assert.deepEqual(log, ["code", "open", "lost", "open"]);
  assert.equal(l.conn, b);
  assert.equal(peer.destroyed, false);
});

test("a room that never opened reports the problem", async () => {
  const { log, peer } = await room();
  peer.emit("error", { type: "network" });
  assert.deepEqual(log, ["error network"]);
});

test("a taken code is replaced by a new one", async () => {
  const { log, peer } = await room();
  peer.emit("error", { type: "unavailable-id" });
  await new Promise(setImmediate);
  assert.notEqual(peers.at(-1), peer);
  peers.at(-1).emit("open");
  assert.deepEqual(log, ["code"]);
});

test("the seat belongs to the first guest", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { l, log, peer } = await room();
  peer.emit("open");
  const a = new Conn(GUEST), stranger = new Conn(OTHER), again = new Conn(GUEST);
  for (const c of [a, stranger, again]) { peer.emit("connection", c); c.emit("open"); }
  t.mock.timers.tick(500);
  assert.deepEqual(stranger.sent, [{ t: "full" }]);
  assert.equal(l.conn, again);
  assert.equal(a.open, false);
  assert.deepEqual(log, ["code", "open", "open"]);
});

test("giving up while connecting reports nothing later", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { l, log } = link();
  await l.join("ABCDE");
  l.close();
  t.mock.timers.tick(30000);
  assert.deepEqual(log, []);
});

function arrive(peer, seat) {
  const c = new Conn(seat);
  peer.emit("connection", c);
  c.emit("open");
  return c;
}

test("nobody can take the seat while the guest is away", async () => {
  const { l, peer } = await room();
  peer.emit("open");
  arrive(peer, GUEST).close();
  const stranger = arrive(peer, OTHER);
  assert.equal(l.conn, null);
  assert.deepEqual(stranger.sent, [{ t: "full" }]);
  assert.equal(arrive(peer, GUEST), l.conn);
});

test("a guest who says goodbye frees the seat", async () => {
  const { l, peer } = await room();
  peer.emit("open");
  arrive(peer, GUEST);
  l.drop();
  assert.equal(arrive(peer, OTHER), l.conn);
});

test("connections that never open or bring no proper key get no seat", async () => {
  const { l, peer } = await room();
  peer.emit("open");
  peer.emit("connection", new Conn(OTHER));
  for (const bad of [undefined, "", "short", {}, "x".repeat(129)]) arrive(peer, bad);
  assert.equal(l.conn, null);
  assert.equal(arrive(peer, GUEST), l.conn);
});

test("taken codes are not retried forever", async () => {
  const { log } = await room();
  const before = peers.length;
  for (let i = 0; i < 20; i++) {
    const p = peers.at(-1);
    if (!p.destroyed) p.emit("error", { type: "unavailable-id" });
    await new Promise(setImmediate);
  }
  assert.equal(peers.length - before, 4);
  assert.deepEqual(log, ["error network"]);
});

test("no reconnect when the server is already back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { peer } = await room();
  peer.emit("open");
  dropServer(peer);
  peer.disconnected = false;
  t.mock.timers.tick(3000);
  assert.equal(peer.reconnects, 0);
});

test("a cancelled join does not connect late", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { l, log } = link();
  await l.join("ABCDE");
  l.close();
  peers.at(-1).emit("open");
  assert.equal(peers.at(-1).conn, undefined);
  assert.deepEqual(log, []);
});

test("a returning guest shows the same key, another room gets a new one", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const keys = [];
  for (const code of ["AAAAA", "AAAAA", "BBBBB"]) {
    const { l } = link();
    await l.join(code);
    peers.at(-1).emit("open");
    keys.push(saved.get("seat"));
    l.close();
  }
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1].split(":")[1], keys[2].split(":")[1]);
});

test("codes are read from links and typed text", () => {
  assert.equal(cleanCode("https://x.io/p/#ab2cd"), "AB2CD");
  assert.equal(cleanCode(" ab2 cd "), "AB2CD");
});
