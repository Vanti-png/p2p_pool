import test from "node:test";
import assert from "node:assert/strict";
import {
  DT, MAX_SPEED, MAX_STEPS, canPlace, clone, groupOf, newEvents, newGame, raycast, randomizer, remaining, settle, simulate, step,
  strike, think,
} from "../app/core.js";

/** A game with only the listed balls on the table: {id: [x, y]}. */
function setup(positions, extra = {}) {
  const g = newGame(1, 0);
  for (const b of g.balls) {
    const p = positions[b.id];
    if (p) [b.x, b.y] = p;
    else b.in = true;
  }
  return Object.assign(g, { hand: false, breaking: false }, extra);
}
const play = (g, vx, vy) => settle(g, simulate(g, vx, vy));
const energy = (g) => g.balls.reduce((s, b) => s + b.vx ** 2 + b.vy ** 2 + 0.4 * (b.rx ** 2 + b.ry ** 2), 0);

test("rack: 15 balls, eight in the middle, no overlaps", () => {
  for (let seed = 0; seed < 50; seed++) {
    const { balls } = newGame(seed, 0);
    assert.deepEqual(balls.map((b) => b.id), [...Array(16).keys()]);
    assert.ok(Math.abs(balls[8].y) < 0.1);
    for (const a of balls) for (const b of balls) {
      if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 1, `${a.id}-${b.id}`);
    }
  }
});

test("energy never grows, balls stay on the table, shots end", () => {
  for (let seed = 0; seed < 40; seed++) {
    const rnd = randomizer(seed), g = newGame(seed, 0), a = rnd() * 7;
    strike(g, Math.cos(a) * MAX_SPEED, Math.sin(a) * MAX_SPEED);
    const ev = newEvents();
    let e = energy(g), n = 0;
    while (step(g.balls, ev)) {
      const now = energy(g);
      assert.ok(now <= e + 1e-6, `energy grew at step ${n}`);
      e = now;
      assert.ok(++n * DT < 30, "shot took too long");
    }
    for (const b of g.balls) if (!b.in) assert.ok(Math.abs(b.x) < 22.8 && Math.abs(b.y) < 12.2, `${b.id} ${b.x} ${b.y}`);
  }
});

test("same shot gives exactly the same result", () => {
  const a = newGame(7, 0), b = JSON.parse(JSON.stringify(a));
  simulate(a, 120, 3); simulate(b, 120, 3);
  assert.deepEqual(a, b);
});

test("ghost-ball aim really pots a cut shot", () => {
  const g = setup({ 0: [0, 0], 1: [12, 4], 9: [-15, 5] });
  const bx = 22.2 - 12, by = 11.2 - 4, d = Math.hypot(bx, by);
  const gx = 12 - bx / d, gy = 4 - by / d, c = Math.hypot(gx, gy);
  assert.deepEqual(simulate(g, (gx / c) * 45, (gy / c) * 45).potted, [1]);
});

test("first potted ball decides the groups and keeps the turn", () => {
  const g = setup({ 0: [15, 8], 10: [20, 9.8], 1: [0, 0], 8: [-5, 0] });
  const r = play(g, 37, 13.3);
  assert.ok(g.balls[10].in);
  assert.deepEqual([r.grouped, r.foul, g.turn, g.groups], [true, null, 0, [1, 0]]);
});

test("fouls: miss, wrong ball, scratch give ball in hand", () => {
  let g = setup({ 0: [0, 0], 1: [10, 5], 9: [-10, 5], 8: [0, 8] });
  assert.equal(play(g, 0, -3).foul, "miss");
  assert.deepEqual([g.turn, g.hand], [1, true]);

  g = setup({ 0: [0, 0], 1: [10, 5], 9: [5, 0], 8: [0, 8] }, { groups: [0, 1] });
  assert.equal(play(g, 20, 0).foul, "wrong");

  g = setup({ 0: [20, 9], 1: [0, 0], 8: [0, 8] });
  assert.equal(play(g, 30, 30).foul, "cue");
  assert.equal(g.balls[0].in, false);
  assert.equal(g.turn, 1);
});

test("eight ball: early loses, last wins, scratching on it loses", () => {
  let g = setup({ 0: [15, 5], 8: [20, 9.5], 1: [0, 0], 9: [-9, 0] }, { groups: [0, 1] });
  play(g, 30, 27);
  assert.equal(g.winner, 1);

  g = setup({ 0: [15, 5], 9: [-9, 0] }, { groups: [0, 1] });
  assert.equal(settle(g, { first: 8, potted: [8] }).winner, 0);

  g = setup({ 0: [0, 0], 8: [10, 0], 9: [-9, 0] }, { groups: [0, 1] });
  g.balls[8].in = true;
  assert.equal(settle(g, { first: 8, potted: [8, 0] }).winner, 1);
});

test("eight on the break is put back", () => {
  const g = newGame(3, 0);
  g.balls[8].in = true;
  settle(g, { first: 1, potted: [8] });
  assert.equal(g.winner, null);
  assert.equal(g.balls[8].in, false);
});

test("a ball goes back to a free place even when the middle line is full", () => {
  const g = newGame(1, 0);
  // Leaves no gap on the middle line within reach of the eight's spot.
  g.balls[0].x = -14;
  g.balls.slice(1).forEach((b, i) => { if (b.id !== 8) { b.x = 11 + (i - 7) * 1.5; b.y = 0; } });
  g.balls[8].in = true;
  settle(g, { first: 1, potted: [8] });
  const e = g.balls[8];
  assert.ok(Math.abs(e.x) <= 21.5 && Math.abs(e.y) <= 10.5);
  for (const b of g.balls) if (b !== e && !b.in) assert.ok(Math.hypot(b.x - e.x, b.y - e.y) >= 1, `on top of ${b.id}`);
});

test("a shot with absurd speed or spin still ends", () => {
  for (const spin of [1e6, 1e308, NaN]) {
    const g = newGame(1, 0);
    g.balls[0].rx = spin;
    g.balls[3].ry = -spin;
    let n = 0;
    const ev = newEvents();
    simulate(g, 10, 0);
    while (step(g.balls, ev)) assert.ok(++n < MAX_STEPS);
    assert.equal(n, 0);
  }
});

test("last own ball and the eight in one shot wins, unless it is a foul or another own ball is left", () => {
  const end = (ev, left = {}) => settle(setup({ 0: [0, 0], 9: [5, 5], ...left }, { groups: [0, 1] }), ev);
  assert.equal(end({ first: 1, potted: [1, 8] }).winner, 0);
  assert.equal(end({ first: 1, potted: [8, 1] }).winner, 0);
  assert.equal(end({ first: 1, potted: [1, 8, 0] }).winner, 1);
  assert.equal(end({ first: 8, potted: [8, 1] }).winner, 1);
  assert.deepEqual(end({ first: 1, potted: [1, 8] }, { 2: [9, 5] }), { foul: null, winner: 1, early: true });
});

test("placing the cue ball", () => {
  const g = newGame(1, 0);
  assert.ok(canPlace(g, -15, 3));
  assert.ok(!canPlace(g, -5, 3), "in front of the line on the break");
  g.breaking = false;
  assert.ok(canPlace(g, -5, 3));
  assert.ok(!canPlace(g, g.balls[1].x + 0.3, g.balls[1].y));
  assert.ok(!canPlace(g, 22, 0) && !canPlace(g, NaN, 0));
});

test("raycast finds the ball in the way", () => {
  const g = setup({ 0: [0, 0], 3: [10, 0.5] });
  const hit = raycast(g, 0, 0, 1, 0);
  assert.equal(hit.ball.id, 3);
  assert.ok(Math.abs(hit.t - (10 - Math.sqrt(0.75))) < 1e-9);
  assert.equal(raycast(g, 0, 0, -1, 0).ball, null);
});

function botGame(seed, levels) {
  const rnd = randomizer(seed), g = newGame(seed, seed % 2);
  const stats = { shots: [0, 0], pots: [0, 0], fouls: [0, 0], ms: 0 };
  for (let n = 0; n < 400 && g.winner === null; n++) {
    const me = g.turn, t = performance.now(), it = think(clone(g), levels[me], rnd);
    let r;
    do r = it.next(); while (!r.done);
    stats.ms = Math.max(stats.ms, performance.now() - t);
    const { x, y, vx, vy } = r.value;
    assert.ok(Math.hypot(vx, vy) <= MAX_SPEED + 1e-9);
    if (g.hand) { assert.ok(canPlace(g, x, y)); g.balls[0].x = x; g.balls[0].y = y; }
    const out = play(g, vx, vy);
    stats.shots[me]++; stats.pots[me] += out.keeps ? 1 : 0; stats.fouls[me] += out.foul ? 1 : 0;
  }
  return { winner: g.winner, stats };
}

test("bot finishes games and harder levels win more", () => {
  const wins = { hardEasy: 0, mediumEasy: 0 };
  const N = 10;
  const total = { easy: [0, 0, 0], medium: [0, 0, 0], hard: [0, 0, 0] };
  let ms = 0;
  for (const [key, a] of [["hardEasy", "hard"], ["mediumEasy", "medium"]]) {
    for (let s = 0; s < N; s++) {
      const r = botGame(s + 1, [a, "easy"]);
      assert.notEqual(r.winner, null, "game never ended");
      if (r.winner === 0) wins[key]++;
      [a, "easy"].forEach((l, i) => {
        total[l][0] += r.stats.shots[i]; total[l][1] += r.stats.pots[i]; total[l][2] += r.stats.fouls[i];
      });
      ms = Math.max(ms, r.stats.ms);
    }
  }
  for (const [l, [n, p, f]] of Object.entries(total)) {
    console.log(`${l}: ${n} shots, ${((100 * p) / n).toFixed(0)}% potted, ${((100 * f) / n).toFixed(0)}% fouls`);
  }
  console.log(wins, `slowest decision ${ms.toFixed(0)} ms`);
  assert.ok(wins.hardEasy >= 8);
  assert.ok(wins.mediumEasy >= 6);
});

test("remaining and groups", () => {
  const g = setup({ 0: [0, 0], 1: [5, 5], 9: [3, 3], 8: [1, 7] }, { groups: [0, 1] });
  assert.deepEqual(remaining(g, 0), [1]);
  assert.deepEqual([groupOf(8), groupOf(0), groupOf(7), groupOf(9)], [null, null, 0, 1]);
});
