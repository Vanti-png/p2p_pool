// Physics, 8-ball rules and bot. No DOM here, so it also runs in Node tests.
//
// Units: 1 = ball diameter. x runs along the table (-22..22), y across (-11..11).
// The simulation only uses + - * / and Math.sqrt: those are exactly specified, so both
// players' machines compute bit-identical results. Keep trigonometry out of step().

export const R = 0.5;
export const HEAD_X = -11;
export const MAX_SPEED = 130;
export const DT = 1 / 500;
export const MAX_STEPS = 30000; // a minute; real shots take well under half of that

const SLIDE = 34;
const ROLL = 5.5;
const BALL_E = 0.95;
const RAIL_E = 0.78;
const POCKET_R = 1.15;

export const POCKETS = [
  [-22.75, -11.75], [0, -12.25], [22.75, -11.75],
  [-22.75, 11.75], [0, 12.25], [22.75, 11.75],
];

// Cushion noses and pocket jaws, measured from Table.glb.
const SEGMENTS = [];
for (const sx of [-1, 1]) {
  for (const sy of [-1, 1]) {
    const line = [[0.95, 12], [1.18, 11], [20.51, 11], [21.67, 12]];
    for (let i = 0; i < 3; i++) {
      SEGMENTS.push([line[i][0] * sx, line[i][1] * sy, line[i + 1][0] * sx, line[i + 1][1] * sy]);
    }
    SEGMENTS.push([22 * sx, 9.52 * sy, 23 * sx, 10.67 * sy]);
  }
  SEGMENTS.push([22 * sx, -9.52, 22 * sx, 9.52]);
}

export function randomizer(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- physics

/** vx,vy: velocity. rx,ry: the velocity the ball's current spin would roll at. */
const ball = (id, x, y) => ({ id, x, y, vx: 0, vy: 0, rx: 0, ry: 0, in: false });

export const newEvents = () => ({ first: null, potted: [], sounds: [] });

/** Advances all balls by DT. Returns false once everything is at rest. */
export function step(balls, ev) {
  let moving = false;
  for (const b of balls) {
    if (b.in || (b.vx === 0 && b.vy === 0 && b.rx === 0 && b.ry === 0)) continue;
    moving = true;
    const sx = b.vx - b.rx, sy = b.vy - b.ry;
    const slip = Math.sqrt(sx * sx + sy * sy);
    if (slip > 3.5 * SLIDE * DT) {
      const k = (SLIDE * DT) / slip;
      b.vx -= sx * k; b.vy -= sy * k;
      b.rx += sx * k * 2.5; b.ry += sy * k * 2.5;
    } else {
      let vx = (5 * b.vx + 2 * b.rx) / 7, vy = (5 * b.vy + 2 * b.ry) / 7;
      const v = Math.sqrt(vx * vx + vy * vy);
      const k = v <= ROLL * DT ? 0 : 1 - (ROLL * DT) / v;
      vx *= k; vy *= k;
      b.vx = b.rx = vx; b.vy = b.ry = vy;
    }
    b.x += b.vx * DT; b.y += b.vy * DT;
  }
  if (!moving) return false;

  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.in) continue;
    const aStill = a.vx === 0 && a.vy === 0;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.in || (aStill && b.vx === 0 && b.vy === 0)) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (dx > 1 || dx < -1 || dy > 1 || dy < -1) continue;
      if (dx * dx + dy * dy < 1) collide(a, b, ev);
    }
  }

  for (const b of balls) {
    if (b.in || (b.vx === 0 && b.vy === 0)) continue;
    const ax = b.x < 0 ? -b.x : b.x, ay = b.y < 0 ? -b.y : b.y;
    if (ax < 21.5 && ay < 10.5) continue;
    if (pocket(b, ax, ay, ev)) continue;
    for (const s of SEGMENTS) cushion(b, s, ev);
  }
  return true;
}

/** Stops every ball where it is, for a shot that reached MAX_STEPS. */
export function halt(balls) {
  for (const b of balls) b.vx = b.vy = b.rx = b.ry = 0;
}

function collide(a, b, ev) {
  let dx = b.x - a.x, dy = b.y - a.y;
  const wx = b.vx - a.vx, wy = b.vy - a.vy;
  const w2 = wx * wx + wy * wy, dw = dx * wx + dy * wy;
  if (dw >= 0) return separate(a, b);

  // Rewind to the exact moment of contact; otherwise thin cuts leave at the wrong angle.
  let t = (dw + Math.sqrt(dw * dw - w2 * (dx * dx + dy * dy - 1))) / w2;
  if (t > DT) t = DT;
  a.x -= a.vx * t; a.y -= a.vy * t; b.x -= b.vx * t; b.y -= b.vy * t;
  dx = b.x - a.x; dy = b.y - a.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = dx / d, ny = dy / d;
  const vn = wx * nx + wy * ny;
  if (vn < 0) {
    const p = (vn * (1 + BALL_E)) / 2;
    a.vx += p * nx; a.vy += p * ny; b.vx -= p * nx; b.vy -= p * ny;
    if (a.id === 0 && ev.first === null) ev.first = b.id;
    if (-vn > 0.6) ev.sounds.push(["ball", -vn]);
  }
  a.x += a.vx * t; a.y += a.vy * t; b.x += b.vx * t; b.y += b.vy * t;
  separate(a, b);
}

function separate(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d >= 1 || d === 0) return;
  const k = (1 - d) / 2 / d;
  a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k;
}

function pocket(b, ax, ay, ev) {
  for (let i = 0; i < 6; i++) {
    const dx = b.x - POCKETS[i][0], dy = b.y - POCKETS[i][1];
    if (dx * dx + dy * dy < POCKET_R * POCKET_R) return drop(b, i, ev);
  }
  if (ax > 23.6 || ay > 12.6) {
    const i = (b.y < 0 ? 0 : 3) + (b.x < -11 ? 0 : b.x < 11 ? 1 : 2);
    return drop(b, i, ev);
  }
  return false;
}

function drop(b, i, ev) {
  ev.sounds.push(["pocket", Math.sqrt(b.vx * b.vx + b.vy * b.vy)]);
  b.in = true;
  b.x = POCKETS[i][0]; b.y = POCKETS[i][1];
  b.vx = b.vy = b.rx = b.ry = 0;
  ev.potted.push(b.id);
  return true;
}

function cushion(b, [x1, y1, x2, y2], ev) {
  const ex = x2 - x1, ey = y2 - y1;
  let t = ((b.x - x1) * ex + (b.y - y1) * ey) / (ex * ex + ey * ey);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = b.x - (x1 + ex * t), dy = b.y - (y1 + ey * t);
  const d2 = dx * dx + dy * dy;
  if (d2 >= R * R || d2 === 0) return;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
  b.x += nx * (R - d); b.y += ny * (R - d);
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return;
  b.vx -= (1 + RAIL_E) * vn * nx; b.vy -= (1 + RAIL_E) * vn * ny;
  // The cushion nose also turns the ball's spin around, so it does not stall after the bounce.
  const rn = b.rx * nx + b.ry * ny;
  b.rx -= 1.5 * rn * nx; b.ry -= 1.5 * rn * ny;
  if (-vn > 1) ev.sounds.push(["rail", -vn]);
}

// ---------------------------------------------------------------- rules

/** Player 0 is the host (or the human against the bot), player 1 the other one. */
export function newGame(seed, breaker) {
  const rnd = randomizer(seed);
  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7]), stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const corners = shuffle([solids.pop(), stripes.pop()]);
  const rest = shuffle([...solids, ...stripes]);
  const balls = [ball(0, -14, 0)];
  let n = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++, n++) {
      const id = n === 4 ? 8 : n === 10 ? corners[0] : n === 14 ? corners[1] : rest.pop();
      balls.push(ball(id, 11 + row * 0.872 + rnd() * 0.004, (i - row / 2) * 1.006 + rnd() * 0.004));
    }
  }
  balls.sort((a, b) => a.id - b.id);
  return { balls, turn: breaker, groups: [null, null], hand: true, breaking: true, winner: null };
}

export const groupOf = (id) => (id === 0 || id === 8 ? null : id < 8 ? 0 : 1);

export const remaining = (g, player) =>
  g.balls.filter((b) => !b.in && g.groups[player] !== null && groupOf(b.id) === g.groups[player]).map((b) => b.id);

/** May the player to move hit this ball first? */
export function isTarget(g, id) {
  if (id === 0) return false;
  if (g.groups[g.turn] === null) return id !== 8;
  return remaining(g, g.turn).length ? groupOf(id) === g.groups[g.turn] : id === 8;
}

export function canPlace(g, x, y) {
  if (!(Math.abs(x) <= 21.5 && Math.abs(y) <= 10.5)) return false;
  if (g.breaking && x > HEAD_X) return false;
  return g.balls.every((b) => b.id === 0 || b.in || (b.x - x) ** 2 + (b.y - y) ** 2 >= 1.0001);
}

/** Puts a ball back on the table: at (x0, 0) or the nearest free place, along the middle line first. */
function putBack(g, ball, x0) {
  for (let row = 0; row <= 42; row++) {
    const y = (row % 2 ? -1 : 1) * Math.ceil(row / 2) * 0.5;
    for (let i = 0; i < 300; i++) {
      const x = x0 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.1;
      if (Math.abs(x) > 21.5) continue;
      if (!g.balls.every((b) => b.in || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) >= 1.0001)) continue;
      ball.x = x; ball.y = y; ball.in = false;
      return;
    }
  }
}

export function strike(g, vx, vy) {
  const c = g.balls[0];
  c.vx = vx; c.vy = vy; c.rx = c.ry = 0;
}

/** Applies the rules to a finished shot. Mutates g and returns what happened. */
export function settle(g, ev) {
  const me = g.turn, other = 1 - me;
  const onEight = g.groups[me] !== null &&
    remaining(g, me).length + ev.potted.filter((id) => groupOf(id) === g.groups[me]).length === 0;
  const wanted = (id) => g.groups[me] === null ? id !== 8 : onEight ? id === 8 : groupOf(id) === g.groups[me];

  let foul = null;
  if (ev.potted.includes(0)) foul = "cue";
  else if (ev.first === null) foul = "miss";
  else if (!wanted(ev.first)) foul = "wrong";

  const wasBreak = g.breaking;
  g.breaking = false;

  if (ev.potted.includes(8)) {
    if (!wasBreak) {
      // The last own ball and the eight may go in with the same shot.
      const cleared = g.groups[me] !== null && remaining(g, me).length === 0;
      g.winner = cleared && !foul ? me : other;
      g.hand = false;
      return { foul, winner: g.winner, early: !cleared };
    }
    putBack(g, g.balls[8], 11);
  }

  let grouped = false;
  const firstIn = ev.potted.find((id) => groupOf(id) !== null);
  if (!foul && g.groups[me] === null && firstIn !== undefined) {
    g.groups[me] = groupOf(firstIn);
    g.groups[other] = 1 - g.groups[me];
    grouped = true;
  }

  const keeps = !foul && ev.potted.some((id) => groupOf(id) !== null && groupOf(id) === g.groups[me]);
  if (!keeps) g.turn = other;
  g.hand = !!foul;
  if (g.balls[0].in) putBack(g, g.balls[0], HEAD_X);
  return { foul, grouped, keeps };
}

/** Runs a shot to the end without drawing it. */
export function simulate(g, vx, vy) {
  const ev = newEvents();
  strike(g, vx, vy);
  for (let i = 0; i < MAX_STEPS && step(g.balls, ev); i++) ev.sounds.length = 0;
  halt(g.balls);
  return ev;
}

export const clone = (g) => ({ ...g, groups: [...g.groups], balls: g.balls.map((b) => ({ ...b })) });

/** What the cue ball meets first when sent from (x,y) along the unit vector (dx,dy). */
export function raycast(g, x, y, dx, dy) {
  let best = Infinity, hit = null;
  for (const b of g.balls) {
    if (b.id === 0 || b.in) continue;
    const ox = b.x - x, oy = b.y - y, along = ox * dx + oy * dy;
    if (along <= 0) continue;
    const off = ox * ox + oy * oy - along * along;
    if (off >= 1) continue;
    const t = along - Math.sqrt(1 - off);
    if (t < best) { best = t; hit = b; }
  }
  if (!hit) {
    const tx = dx > 0 ? (21.5 - x) / dx : dx < 0 ? (-21.5 - x) / dx : Infinity;
    const ty = dy > 0 ? (10.5 - y) / dy : dy < 0 ? (-10.5 - y) / dy : Infinity;
    best = Math.max(0, Math.min(tx, ty));
  }
  return { t: Math.max(0, best), ball: hit };
}

// ---------------------------------------------------------------- bot

export const LEVELS = {
  easy: { error: 0.035, tries: 5, speeds: [38], position: 0 },
  medium: { error: 0.011, tries: 10, speeds: [32, 55], position: 0.3 },
  hard: { error: 0.0018, tries: 20, speeds: [24, 38, 62], position: 1 },
};

// Where to aim so the ball drops, slightly in front of the hole.
const MOUTHS = POCKETS.map(([x, y]) => (x === 0 ? [0, y * 0.955] : [x * 0.975, y * 0.955]));

function pathClear(g, x1, y1, x2, y2, skip) {
  const ex = x2 - x1, ey = y2 - y1, l2 = ex * ex + ey * ey;
  return g.balls.every((b) => {
    if (b.in || skip.includes(b.id)) return true;
    const t = Math.max(0, Math.min(1, ((b.x - x1) * ex + (b.y - y1) * ey) / l2));
    return (b.x - x1 - ex * t) ** 2 + (b.y - y1 - ey * t) ** 2 > 0.98;
  });
}

/** Direct pots from (x,y), easiest first. */
function candidates(g, x, y) {
  const out = [];
  for (const b of g.balls) {
    if (b.in || !isTarget(g, b.id)) continue;
    for (const [px, py] of MOUTHS) {
      const bx = px - b.x, by = py - b.y, bd = Math.hypot(bx, by);
      const gx = b.x - bx / bd, gy = b.y - by / bd;
      const cx = gx - x, cy = gy - y, cd = Math.hypot(cx, cy) || 1e-6;
      const cut = (cx * bx + cy * by) / (cd * bd);
      if (cut < 0.25) continue;
      if (px === 0 && Math.abs(by) / bd < 0.45) continue;
      if (!pathClear(g, b.x, b.y, px, py, [0, b.id]) || !pathClear(g, x, y, gx, gy, [0, b.id])) continue;
      out.push({ dx: cx / cd, dy: cy / cd, score: cut / ((4 + bd) * (8 + cd)) });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function rate(g, shot, level) {
  const me = g.turn, after = clone(g);
  if (shot.x !== undefined) { after.balls[0].x = shot.x; after.balls[0].y = shot.y; }
  const ev = simulate(after, shot.dx * shot.speed, shot.dy * shot.speed);
  const r = settle(after, ev);
  if (after.winner !== null) return after.winner === me ? 1000 : -1000;
  const left = candidates(after, after.balls[0].x, after.balls[0].y);
  const leave = left.length ? Math.min(1, left[0].score * 120) : 0;
  if (r.foul) return -50 - leave * 10;
  if (r.keeps) return 50 + leave * 40 * level.position;
  return -leave * 20 * level.position;
}

/**
 * Generator: yields between simulations so the caller can spread the work over time,
 * returns {x, y, vx, vy} with the cue ball position to shoot from.
 */
export function* think(g, levelName, rnd = Math.random) {
  const level = LEVELS[levelName];
  const cue = g.balls[0];

  if (g.breaking) {
    const y = (rnd() - 0.5) * 6, d = Math.hypot(25, y), v = MAX_SPEED * (0.85 + rnd() * 0.15);
    return { x: -14, y, vx: (25 / d) * v, vy: (-y / d) * v };
  }

  let shots = [];
  if (g.hand) {
    for (const b of g.balls) {
      if (b.in || !isTarget(g, b.id)) continue;
      for (const [px, py] of MOUTHS) {
        const d = Math.hypot(px - b.x, py - b.y), ux = (px - b.x) / d, uy = (py - b.y) / d;
        for (const back of [3, 5, 8]) {
          const x = b.x - ux * back, y = b.y - uy * back;
          if (!canPlace(g, x, y)) continue;
          shots.push(...candidates(g, x, y).slice(0, 1).map((c) => ({ ...c, x, y })));
        }
      }
    }
    shots.sort((a, b) => b.score - a.score);
  } else {
    shots = candidates(g, cue.x, cue.y);
  }
  shots = shots.slice(0, level.tries).flatMap((s) => level.speeds.map((speed) => ({ ...s, speed })));

  let best = null, bestRate = -Infinity;
  for (const s of shots) {
    const r = rate(g, s, level);
    if (r > bestRate) { bestRate = r; best = s; }
    yield;
  }
  // Nothing drops directly: look for any legal shot, cushions included.
  if (bestRate < 0) {
    for (let i = 0; i < level.tries * 8 && bestRate < 0; i++) {
      const a = rnd() * Math.PI * 2;
      const s = { dx: Math.cos(a), dy: Math.sin(a), speed: 25 + rnd() * 50 };
      const r = rate(g, s, level);
      if (r > bestRate) { bestRate = r; best = s; }
      yield;
    }
  }

  const error = (rnd() + rnd() + rnd() - 1.5) * 1.6 * level.error;
  const c = Math.cos(error), s = Math.sin(error);
  return {
    x: best.x ?? cue.x, y: best.y ?? cue.y,
    vx: (best.dx * c - best.dy * s) * best.speed,
    vy: (best.dx * s + best.dy * c) * best.speed,
  };
}
