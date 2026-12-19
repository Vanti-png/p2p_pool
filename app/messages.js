// Checks on everything the other player sends. A changed copy of the game can send anything,
// so only known fields with sane values are copied out; null means "ignore this message".

const LIMITS = [0, 30, 60]; // shot timer choices, in seconds

const finite = (...v) => v.every(Number.isFinite);
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const side = (v) => v === 0 || v === 1;

/** Removes control characters and the invisible ones that can reverse or hide text. */
export const cleanText = (s, max) => typeof s !== "string" ? "" :
  s.slice(0, 1000).replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim().slice(0, max);

export const cleanShot = (m) => finite(m.x, m.y, m.vx, m.vy) ? { x: m.x, y: m.y, vx: m.vx, vy: m.vy } : null;

/** A game between two shots: every ball on the table and at rest. Keys keep the order newGame() uses. */
export function cleanState(s) {
  if (!s || !Array.isArray(s.balls) || s.balls.length !== 16 || !Array.isArray(s.groups) || s.groups.length !== 2) return null;
  if (!side(s.turn) || typeof s.hand !== "boolean" || typeof s.breaking !== "boolean") return null;
  if (s.winner !== null && !side(s.winner)) return null;
  const [a, b] = s.groups;
  if (!(a === null && b === null) && !(side(a) && b === 1 - a)) return null;
  for (const [i, p] of s.balls.entries()) {
    if (!p || p.id !== i || typeof p.in !== "boolean" || !finite(p.x, p.y)) return null;
    if (Math.abs(p.x) > 24 || Math.abs(p.y) > 13) return null;
    if (p.vx !== 0 || p.vy !== 0 || p.rx !== 0 || p.ry !== 0) return null;
  }
  // The eight ball is down exactly when the game is over, and the cue ball always comes back.
  const over = s.winner !== null;
  if (s.balls[8].in !== over || (s.balls[0].in && !over)) return null;
  const out = s.balls.filter((p) => !p.in);
  if (out.some((p, i) => out.slice(i + 1).some((q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < 0.01))) return null;
  return {
    balls: s.balls.map((p) => ({ id: p.id, x: p.x, y: p.y, vx: 0, vy: 0, rx: 0, ry: 0, in: p.in })),
    turn: s.turn, groups: [a, b], hand: s.hand, breaking: s.breaking, winner: s.winner,
  };
}

/** A new game (seed) or, for a returning player, the running one (g with n shots played). */
export function cleanStart(m) {
  if (!Array.isArray(m.names) || m.names.length !== 2) return null;
  if (!Array.isArray(m.wins) || m.wins.length !== 2 || !m.wins.every(count)) return null;
  if (!LIMITS.includes(m.limit) || !side(m.breaker)) return null;
  const g = m.g ? cleanState(m.g) : null;
  if (m.g ? !g || !count(m.n) : !count(m.seed)) return null;
  const full = m.limit * 1000, left = Number.isFinite(m.left) ? Math.max(0, Math.min(full, m.left)) : full;
  return {
    names: m.names.map((n) => cleanText(n, 16)), wins: [...m.wins], limit: m.limit, breaker: m.breaker, seed: m.seed,
    saved: g && { g, n: m.n, again: [0, 1].map((i) => m.again?.[i] === true), left },
  };
}

/** Returns a function that says yes at most `max` times in any `ms` milliseconds. */
export function limiter(max, ms) {
  let times = [];
  return (now = performance.now()) => {
    times = times.filter((t) => now - t < ms);
    return times.length < max && times.push(now) > 0;
  };
}
