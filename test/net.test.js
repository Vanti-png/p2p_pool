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
  constructor(id) { super(); this.id = id; this.destroyed = false; this.reconnects = 0; peers.push(this); }
  destroy() { this.destroyed = true; }
  reconnect() { this.reconnects++; }
  connect() { return (this.conn = new Conn()); }
}
globalThis.window = { Peer };
globalThis.sessionStorage = { getItem: () => "seat", setItem() {} };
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
  const a = new Conn("guest");
  peer.emit("connection", a);
  a.emit("open");
  a.close();
  dropServer(peer);
  // The server may still think the old registration is alive; that must not change the code.
  peer.emit("error", { type: "unavailable-id" });
  const b = new Conn("guest");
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

test("the seat belongs to the first guest", async () => {
  const { l, log, peer } = await room();
  peer.emit("open");
  const a = new Conn("guest"), stranger = new Conn("other"), again = new Conn("guest");
  for (const c of [a, stranger, again]) { peer.emit("connection", c); c.emit("open"); }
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

test("codes are read from links and typed text", () => {
  assert.equal(cleanCode("https://x.io/p/#ab2cd"), "AB2CD");
  assert.equal(cleanCode(" ab2 cd "), "AB2CD");
});
