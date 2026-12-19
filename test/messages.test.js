import test from "node:test";
import assert from "node:assert/strict";
import { randomizer, newGame, settle, simulate, MAX_SPEED } from "../app/core.js";
import { cleanShot, cleanStart, cleanState, cleanText, limiter } from "../app/messages.js";

const send = (x) => JSON.parse(JSON.stringify(x));

test("every state of a real game is accepted unchanged", () => {
  let finished = 0;
  for (let seed = 0; seed < 25; seed++) {
    const rnd = randomizer(seed), g = newGame(seed, seed % 2);
    assert.deepEqual(cleanState(send(g)), send(g));
    for (let n = 0; n < 80 && g.winner === null; n++) {
      const a = rnd() * 7, v = MAX_SPEED * (0.3 + 0.7 * rnd());
      settle(g, simulate(g, Math.cos(a) * v, Math.sin(a) * v));
      assert.equal(JSON.stringify(cleanState(send(g))), JSON.stringify(g), `seed ${seed} shot ${n}`);
    }
    if (g.winner !== null) finished++;
  }
  assert.ok(finished > 5, "also covers finished games");
});

test("broken or invented states are refused", () => {
  const bad = {
    "spinning ball": (g) => { g.balls[3].rx = 1e308; },
    "moving ball": (g) => { g.balls[3].vx = 1; },
    "ball off the table": (g) => { g.balls[3].x = 25; },
    "balls in one place": (g) => { g.balls[3].x = g.balls[4].x; g.balls[3].y = g.balls[4].y; },
    "null position": (g) => { g.balls[3].x = null; },
    "wrong ball": (g) => { g.balls[3].id = 4; },
    "missing ball": (g) => { g.balls.pop(); },
    "won with the eight on the table": (g) => { g.winner = 1; },
    "eight gone without a winner": (g) => { g.balls[8].in = true; },
    "no cue ball": (g) => { g.balls[0].in = true; },
    "hand is not a boolean": (g) => { g.hand = 1; },
    "breaking is missing": (g) => { delete g.breaking; },
    "both have solids": (g) => { g.groups = [0, 0]; },
    "one group": (g) => { g.groups = [0, null]; },
    "third player": (g) => { g.turn = 2; },
  };
  for (const [name, spoil] of Object.entries(bad)) {
    const g = send(newGame(1, 0));
    spoil(g);
    assert.equal(cleanState(g), null, name);
  }
  for (const g of [null, undefined, 1, "x", [], {}]) assert.equal(cleanState(g), null);
});

test("extra fields are not copied", () => {
  const g = send(newGame(1, 0));
  g.extra = g.balls[0].extra = 1;
  assert.deepEqual(cleanState(g), send(newGame(1, 0)));
});

test("start messages", () => {
  const ok = { t: "start", names: ["A", "B"], wins: [1, 2], limit: 30, seed: 5, breaker: 1, g: null, n: 0 };
  assert.deepEqual(cleanStart(ok), { names: ["A", "B"], wins: [1, 2], limit: 30, seed: 5, breaker: 1, saved: null });
  const back = { ...ok, seed: null, g: send(newGame(1, 0)), n: 7, again: [true, "x"] };
  assert.deepEqual(cleanStart(back).saved, { g: back.g, n: 7, again: [true, false], left: 30000 });
  for (const [left, want] of [[1200, 1200], [-5, 0], [1e9, 30000], [null, 30000], ["5", 30000]]) {
    assert.equal(cleanStart({ ...back, left }).saved.left, want, `left ${left}`);
  }
  for (const change of [
    { names: [] }, { names: "AB" }, { wins: [] }, { wins: [1, NaN] }, { wins: [-1, 0] }, { wins: [0.5, 0] },
    { limit: -5 }, { limit: 1 }, { limit: "30" }, { breaker: 2 }, { seed: null }, { seed: "1" }, { g: {} },
  ]) assert.equal(cleanStart({ ...ok, ...change }), null, JSON.stringify(change));
  for (const n of [-1, 1.5, undefined, "1"]) assert.equal(cleanStart({ ...back, n }), null, `n ${n}`);
});

test("shots need real numbers", () => {
  assert.deepEqual(cleanShot({ x: 1, y: 2, vx: 3, vy: 4, z: 5 }), { x: 1, y: 2, vx: 3, vy: 4 });
  for (const v of [null, NaN, Infinity, "1", undefined]) assert.equal(cleanShot({ x: 1, y: 2, vx: v, vy: 4 }), null);
});

test("text loses invisible characters but keeps letters and emoji", () => {
  assert.equal(cleanText("  \u202eİyi atış 👨‍👩‍👧 ğüşöç\u2066\u0000 ", 200), "İyi atış 👨‍👩‍👧 ğüşöç");
  assert.equal(cleanText(" \u200b\u202e\n ", 200), "");
  assert.equal(cleanText("x".repeat(500), 200).length, 200);
  for (const v of [null, 5, {}, undefined]) assert.equal(cleanText(v, 16), "");
});

test("limiter allows a burst and recovers", () => {
  const ok = limiter(3, 1000);
  assert.deepEqual([0, 1, 2, 3, 500].map((t) => ok(t)), [true, true, true, false, false]);
  assert.deepEqual([1000, 1000].map((t) => ok(t)), [true, false]);
});
