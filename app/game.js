import {
  DT, HEAD_X, MAX_SPEED, MAX_STEPS, canPlace, clone, halt, isTarget, newEvents, newGame, raycast, remaining, settle, step,
  strike, think,
} from "./core.js";
import { View } from "./draw.js";
import { language, setLanguage, startLanguage, t } from "./lang.js";
import { cleanShot, cleanStart, cleanState, cleanText, limiter } from "./messages.js";
import { Link, cleanCode } from "./net.js";
import { play, soundOn, toggleSound, unlockSound } from "./sound.js";
import { store } from "./store.js";

/** Address of the published game. The .exe needs it to make invite links; empty = only the code is shown. */
const SITE = "https://vanti-png.github.io/p2p_pool/";

/** Given by the Android app (android/), otherwise undefined. The app has no chat: Google Play asks for reporting and blocking. */
const android = window.Android;

const PULL = 8; // how far the cue is drawn back for full power, in table units
const SHORT_PULL = 1; // the same for a finger with little room before the edge of the screen
const STRIKE_MS = 70;
const DROP_MS = 260;
const GRACE_MS = 5000; // extra time before the turn of a silent opponent is taken away

const $ = (id) => document.getElementById(id);
const view = new View($("stage"), $("canvas"), $("table"));

let g = newGame(Date.now(), 0);
let mode = "menu"; // "menu", "bot" or "online"
let me = 0;
let names = ["", ""];
let wins = [0, 0];
let options = { limit: 0, breaker: 0 };
let botLevel = "medium";

let aim = { dx: 1, dy: 0, power: 0 };
let drag = null; // {kind: "pull" | "aim" | "place", ...}
let shot = null; // the running shot: {ev, start, rolling, pull, steps}
let drops = [];
let shotCount = 0;
let deadline = 0;
let paused = null; // time left on the turn clock while the connection is away
let patience = 0; // when to stop waiting for the opponent's "pass"
let rivalResult = null; // how the opponent's last shot ended here, until their own result arrives
let message = null; // {text, foul}

let link = null;
let isHost = false;
let connected = false;
let roomCode = "";
let retries = 0;
let retryTimer = 0;
let inbox = [];
let wantsAgain = [false, false];
let greeting = false; // a connection was just opened: one "hello" or "start" may follow
let botRun = 0;

const playing = () => mode !== "menu" && g.winner === null;
const myTurn = () => playing() && g.turn === me && !shot && (mode === "bot" || connected);

// ---------------------------------------------------------------- frames

let frameAsked = false;
let lastTime = 0;

/** Asks for one redraw. With nothing moving, no frames run at all. */
function redraw() {
  if (frameAsked) return;
  frameAsked = true;
  requestAnimationFrame(frame);
}

function frame(now) {
  frameAsked = false;
  if (shot) advance(now);
  for (const d of drops) d.k = Math.min(1, (now - d.start) / DROP_MS);
  drops = drops.filter((d) => d.k < 1);
  view.draw(scene());
  if (android) keepBackAway();
  if (shot || drops.length) redraw();
}

let cueHeight = -1;

/** Tells the Android app how far down the screen the cue is (-1: not my turn), so that pulling it is not taken for "back". */
function keepBackAway() {
  const c = g.balls[0];
  const y = myTurn() && view.scale ? Math.round(canvas.getBoundingClientRect().top + view.toStage(c.x, c.y)[1]) : -1;
  if (y !== cueHeight) android.cueAt(cueHeight = y);
}

function scene() {
  const cue = g.balls[0];
  let a = null;
  if (shot && !shot.rolling) {
    a = { x: cue.x, y: cue.y, dx: shot.dx, dy: shot.dy, pull: shot.pull, power: 0 };
  } else if (!shot && playing() && drag?.kind !== "place" && (g.turn === me || aim.shown)) {
    a = { x: cue.x, y: cue.y, dx: aim.dx, dy: aim.dy, pull: aim.power * (drag?.full ?? PULL), power: aim.power };
    if (myTurn()) {
      const hit = raycast(g, cue.x, cue.y, aim.dx, aim.dy);
      a.guide = { ...hit, ok: !hit.ball || isTarget(g, hit.ball.id) };
    }
  }
  return { balls: g.balls, drops, aim: a, hand: g.hand && myTurn() };
}

// ---------------------------------------------------------------- shots

function shoot(vx, vy, full = PULL) {
  const speed = Math.hypot(vx, vy);
  shot = { ev: newEvents(), vx, vy, dx: vx / speed, dy: vy / speed, speed, pullFrom: aim.power * full, rolling: false, owed: 0, steps: 0 };
  shot.pull = shot.pullFrom;
  shotCount++;
  aim.power = 0; aim.shown = false;
  drag = null;
  message = null;
  rivalResult = null;
  canvas.style.cursor = "";
  deadline = 0;
  lastTime = shot.start = performance.now();
  updateBars();
  watch();
  if (document.hidden) finishNow(); else redraw();
}

function launch() {
  shot.rolling = true;
  play("cue", shot.speed);
  strike(g, shot.vx, shot.vy);
}

/** One step of the running shot. Both players stop a shot that never ends after the same number of steps. */
function stepShot() {
  if (shot.steps++ < MAX_STEPS) return step(g.balls, shot.ev);
  halt(g.balls);
  return false;
}

function advance(now) {
  const dt = Math.max(0, (now - lastTime) / 1000);
  lastTime = Math.max(lastTime, now);
  if (!shot.rolling) {
    const k = (now - shot.start) / STRIKE_MS;
    shot.pull = shot.pullFrom * Math.max(0, 1 - k);
    if (k < 1) return;
    launch();
  }
  const before = g.balls.map((b) => ({ x: b.x, y: b.y, in: b.in }));
  const turned = g.balls.map(() => [0, 0]);
  let moving = true;
  for (shot.owed += dt; shot.owed >= DT && moving; shot.owed -= DT) {
    moving = stepShot();
    for (const b of g.balls) { turned[b.id][0] += b.rx * DT; turned[b.id][1] += b.ry * DT; }
  }
  for (const b of g.balls) {
    view.roll(b.id, ...turned[b.id]);
    if (b.in && !before[b.id].in) drops.push({ id: b.id, x: b.x, y: b.y, k: 0, start: now });
  }
  shot.ev.sounds.sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([name, v]) => play(name, v));
  shot.ev.sounds.length = 0;
  if (!moving) endShot();
}

/** Browsers stop frames in hidden tabs, so there the shot is worked out at once. */
function finishNow() {
  if (!shot) return;
  if (!shot.rolling) launch();
  while (stepShot()) shot.ev.sounds.length = 0;
  endShot();
  redraw();
}

function endShot() {
  const shooter = g.turn, ev = shot.ev;
  // Worked out at once in a hidden tab: the opponent may still be watching this shot roll.
  const ahead = Math.max(0, shot.steps * DT * 1000 - (performance.now() - shot.start));
  shot = null;
  const r = settle(g, ev);
  message = describe(r, shooter);
  if (mode === "online") {
    if (shooter === me) link.send({ t: "end", n: shotCount, g });
    else rivalResult = JSON.stringify(g);
  }
  afterChange(ahead);
}

const GROUPS = ["solids", "stripes"];
const FOULS = { cue: "foulCue", miss: "foulMiss", wrong: "foulWrong" };

function describe(r, shooter) {
  if (g.winner !== null) {
    if (r.early) return { text: t("eightEarly") };
    return { text: r.foul ? t("eightFoul", { why: t(FOULS[r.foul]) }) : t("eightIn") };
  }
  if (r.foul) return { text: t("foul", { why: t(FOULS[r.foul]) }), foul: true };
  if (r.grouped) {
    const group = t(GROUPS[g.groups[shooter]]);
    return { text: shooter === me ? t("myGroup", { group }) : t("theirGroup", { name: names[shooter], group }) };
  }
  return null;
}

/** Runs whenever a turn starts or the game ends. */
function afterChange(ahead, left) {
  shot = null;
  drag = null;
  canvas.style.cursor = "";
  aim.power = 0;
  aim.shown = false;
  if (g.winner !== null) {
    wins[g.winner]++;
    showResult();
  } else {
    pointAtNearest();
    startClock(ahead, left);
    if (g.turn === me) play("turn");
    else if (mode === "bot") runBot();
  }
  updateBars();
  watch();
  redraw();
  drainInbox();
}

/** A sensible starting direction, so the cue never points at nothing. */
function pointAtNearest() {
  const c = g.balls[0];
  let best = Infinity;
  for (const b of g.balls) {
    if (b.in || !isTarget(g, b.id)) continue;
    const d = Math.hypot(b.x - c.x, b.y - c.y);
    if (d < best) { best = d; aim.dx = (b.x - c.x) / d; aim.dy = (b.y - c.y) / d; }
  }
}

/** saved: {g, n, again, left} of a running game, for a player who comes back to it. */
function startGame(seed, breaker, saved) {
  g = saved?.g ?? newGame(seed, breaker);
  options.breaker = breaker;
  shotCount = saved?.n ?? 0;
  wantsAgain = saved?.again ?? [false, false];
  if (g.winner !== null) wins[g.winner]--; // afterChange() counts it again
  rivalResult = null;
  message = null;
  drops = [];
  view.resetBalls();
  show(null);
  $("hud").hidden = $("bar").hidden = false;
  $("chatButton").hidden = mode !== "online" || !!android;
  view.resize();
  afterChange(0, saved?.left);
}

// ---------------------------------------------------------------- bot

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function runBot() {
  const run = ++botRun;
  const began = performance.now();
  const it = think(clone(g), botLevel);
  let r;
  for (let slice = performance.now(); !(r = it.next()).done;) {
    if (performance.now() - slice < 8) continue;
    await wait(0);
    if (run !== botRun) return;
    slice = performance.now();
  }
  const { x, y, vx, vy } = r.value;
  if (g.hand) { g.balls[0].x = x; g.balls[0].y = y; }
  const speed = Math.hypot(vx, vy);
  aim = { dx: vx / speed, dy: vy / speed, power: 0, shown: true };
  redraw();
  await wait(Math.max(500, 900 - (performance.now() - began)));
  if (run !== botRun) return;
  aim.power = powerOf(speed);
  redraw();
  await wait(300);
  if (run === botRun) shoot(vx, vy);
}

// ---------------------------------------------------------------- aiming

const speedOf = (power) => MAX_SPEED * power ** 1.5;
const powerOf = (speed) => (speed / MAX_SPEED) ** (1 / 1.5);

const canvas = $("canvas");

function pointer(e) {
  const r = canvas.getBoundingClientRect();
  return view.toTable(e.clientX - r.left, e.clientY - r.top);
}

function aimAt(x, y) {
  const c = g.balls[0], d = Math.hypot(x - c.x, y - c.y);
  if (d > 0.6) { aim.dx = (x - c.x) / d; aim.dy = (y - c.y) / d; }
}

/** How far a finger at (x, y) has to pull for full power: less when the edge of the screen is close behind it. */
function pullLength(x, y) {
  const r = canvas.getBoundingClientRect();
  const [ax, ay] = view.toTable(-r.left, -r.top), [bx, by] = view.toTable(innerWidth - r.left, innerHeight - r.top);
  const room = (from, d, a, b) => d ? ((d > 0 ? Math.max(a, b) : Math.min(a, b)) - from) / d : Infinity;
  const left = Math.min(room(x, -aim.dx, ax, bx), room(y, -aim.dy, ay, by));
  return Math.max(SHORT_PULL, Math.min(PULL, left - 0.4));
}

function pullTo(x, y) {
  const back = (drag.x - x) * aim.dx + (drag.y - y) * aim.dy;
  aim.power = Math.max(0, Math.min(1, back / drag.full));
}

function dragTo(x, y) {
  const c = g.balls[0];
  if (drag.kind === "pull") {
    pullTo(x, y);
  } else if (drag.kind === "aim") {
    const a = Math.atan2(y - c.y, x - c.x) - drag.angle;
    aim.dx = Math.cos(a); aim.dy = Math.sin(a);
  } else {
    const nx = Math.max(-21.5, Math.min(g.breaking ? HEAD_X : 21.5, x - drag.ox));
    const ny = Math.max(-10.5, Math.min(10.5, y - drag.oy));
    if (canPlace(g, nx, ny)) { c.x = nx; c.y = ny; }
  }
}

canvas.addEventListener("pointerdown", (e) => {
  unlockSound();
  if (!myTurn() || drag || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = pointer(e), c = g.balls[0];
  const ox = x - c.x, oy = y - c.y, near = Math.hypot(ox, oy);
  const touch = e.pointerType === "touch";
  const along = ox * aim.dx + oy * aim.dy, side = Math.abs(ox * aim.dy - oy * aim.dx);
  const onCue = near < 2.5 || (along < 0 && side < 2);
  if (g.hand && near < (touch ? 1.6 : 0.8)) drag = { kind: "place", ox, oy };
  else if (!touch || onCue) drag = { kind: "pull", x, y, full: touch ? pullLength(x, y) : PULL };
  else drag = { kind: "aim", angle: Math.atan2(oy, ox) - Math.atan2(aim.dy, aim.dx) };
  drag.id = e.pointerId;
  redraw();
});

canvas.addEventListener("pointermove", (e) => {
  if (!myTurn() || (drag && drag.id !== e.pointerId)) return;
  const [x, y] = pointer(e), c = g.balls[0];
  if (!drag) {
    if (e.pointerType === "touch") return;
    aimAt(x, y);
    canvas.style.cursor = g.hand && Math.hypot(x - c.x, y - c.y) < 0.8 ? "grab" : "crosshair";
  } else {
    dragTo(x, y);
  }
  sendAim();
  redraw();
});

canvas.addEventListener("pointerup", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  // A busy phone can skip the last moves, so the place where the finger left counts.
  if (myTurn()) dragTo(...pointer(e));
  const { kind, full } = drag, power = aim.power;
  drag = null;
  if (giveUpTurn()) return;
  if (kind === "pull" && power > 0.06 && myTurn()) {
    const c = g.balls[0], v = speedOf(power), vx = aim.dx * v, vy = aim.dy * v;
    if (mode === "online") link.send({ t: "shot", n: shotCount + 1, x: c.x, y: c.y, vx, vy, power });
    shoot(vx, vy, full);
    return;
  }
  aim.power = 0;
  if (kind === "place") pointAtNearest();
  sendAim(true);
  redraw();
});

function cancelDrag() {
  if (!drag) return;
  drag = null;
  aim.power = 0;
  sendAim(true);
  redraw();
}
canvas.addEventListener("pointercancel", cancelDrag);
canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); cancelDrag(); });
addEventListener("keydown", (e) => { if (e.key === "Escape") cancelDrag(); });

let aimSent = 0;
function sendAim(force) {
  if (mode !== "online" || (!force && performance.now() - aimSent < 80)) return;
  aimSent = performance.now();
  const c = g.balls[0];
  link.send({ t: "aim", n: shotCount, x: c.x, y: c.y, dx: aim.dx, dy: aim.dy, power: aim.power });
}

// ---------------------------------------------------------------- turn clock

let watcher = 0;

/** Keeps a slow timer alive only while a shot runs or the turn clock ticks. */
function watch() {
  const needed = shot || (deadline && playing());
  if (needed && !watcher) watcher = setInterval(tick, 500);
  else if (!needed && watcher) { clearInterval(watcher); watcher = 0; }
}

/** left: milliseconds for this turn. It stands still while the opponent is away. */
function startClock(ahead = 0, left = options.limit * 1000) {
  deadline = options.limit ? Date.now() + left : 0;
  patience = deadline + ahead + GRACE_MS;
  paused = deadline && mode === "online" && !connected ? left : null;
}

const timeLeft = () => paused ?? deadline - Date.now();

function showClock() {
  const left = Math.max(0, Math.ceil(timeLeft() / 1000));
  if ($("clock").textContent !== String(left)) $("clock").textContent = left;
  $("clock").classList.toggle("low", left <= 5);
}

function tick() {
  // Covered or minimised windows get few frames or none; the shot must still go on.
  if (shot && performance.now() - lastTime > 400) advance(performance.now());
  if (!deadline || !playing() || (mode === "online" && !connected)) return;
  showClock();
  // A frozen opponent passes on their own too once they wake up, so both games stay the same.
  if (!giveUpTurn() && !shot && g.turn !== me && Date.now() > patience) passTurn();
}

/** Passes the turn once my own time is up. */
function giveUpTurn() {
  if (!deadline || Date.now() < deadline || !myTurn()) return false;
  link.send({ t: "pass", n: shotCount });
  passTurn();
  return true;
}

/** Running out of time is a foul: the other player gets ball in hand. */
function passTurn() {
  message = { text: g.turn === me ? t("myTimeout") : t("theirTimeout", { name: names[g.turn] }), foul: true };
  g.turn = 1 - g.turn;
  g.hand = true;
  rivalResult = null;
  afterChange();
}

// ---------------------------------------------------------------- online

const ERRORS = { "no-room": "noRoom", timeout: "timeout", network: "network", full: "full" };

const chatAllowed = limiter(5, 1000);
const chatSoundAllowed = limiter(1, 1000);
const noChatAllowed = limiter(1, 60000);
const aimAllowed = limiter(30, 1000); // an honest player sends about 13 per second

/** Ends any earlier connection and opens the room or joins it with a new one. */
function connect(on, start) {
  dropLink();
  const l = (link = new Link(on));
  start(l).catch(() => l === link && fail("network"));
}

function dropLink() {
  clearTimeout(retryTimer);
  retryTimer = 0;
  link?.close();
  link = null;
  connected = greeting = false;
  inbox = [];
}

/** Keeps the room being played in the address, so that a page refresh leads back to it. */
function setHash(code) {
  if (location.hash || code) history.replaceState(null, "", location.pathname + location.search + (code && `#${code}`));
}

function openRoom() {
  setHash("");
  isHost = true;
  me = 0;
  const limit = +document.querySelector("[name=limit]:checked").value;
  options = { limit, first: document.querySelector("[name=first]:checked").value };
  wins = [0, 0];
  names = [myName(), t("opponent")];
  showLobby(t("makingRoom"), "", "");
  connect({
    code(code) {
      roomCode = code;
      showLobby(t("roomCode"), code, t("waiting"));
    },
    open() { greeting = true; },
    message: receive,
    lost: () => dropped(t("opponentLost")),
    error: fail,
  }, (l) => l.host());
}

function joinRoom(code) {
  if (code.length !== 5) return showError(t("codeLength"));
  isHost = false;
  me = 1;
  roomCode = code;
  retries = 0;
  setHash(code);
  $("code").value = code;
  showLobby(t("connecting"), code, "");
  connect({
    open() { retries = 0; greeting = true; link.send({ t: "hello", name: myName() }); },
    message: receive,
    lost: reconnect,
    error: (kind) => (mode === "online" ? reconnect() : fail(kind)),
  }, (l) => l.join(code));
}

/** Keeps trying until the opponent is back or the player leaves. */
function reconnect() {
  if (mode !== "online") return fail("timeout");
  if (retryTimer) return;
  dropped(t(++retries <= 5 ? "retrying" : "stillRetrying"));
  const l = link;
  retryTimer = setTimeout(() => {
    retryTimer = 0;
    if (l === link && !l.closed) l.join(roomCode).catch(() => {});
  }, retries <= 5 ? 3000 : 8000);
}

function dropped(text) {
  if (connected && deadline && playing()) paused = timeLeft();
  connected = greeting = false;
  cancelDrag();
  if (mode === "online") setMessage(text);
}

function fail(kind) {
  toMenu();
  showError(t(ERRORS[kind]));
}

function receive(m) {
  if (m.t === "full") return isHost ? undefined : fail("full");
  if (m.t === "chat") {
    if (android) return noChatAllowed() ? link.send({ t: "chat", text: t("noChat") }) : undefined;
    const text = chatAllowed() && cleanText(m.text, 200);
    return text ? addChat(names[1 - me], text, false) : undefined;
  }
  if (m.t === "aim") return aimAllowed() ? receiveAim(m) : undefined;
  if (m.t === "bye") return opponentLeft();
  // Everything that changes the game waits until the running shot has come to rest here too.
  inbox.push(m);
  if (inbox.length > 50) inbox.shift();
  drainInbox();
}

function drainInbox() {
  while (inbox.length && !shot) {
    // After a frozen tab wakes up, my turn may be long over: pass first, then read what happened since.
    if (!giveUpTurn()) handle(inbox.shift());
  }
}

/** The two games went apart. The guest comes back and takes over the host's. */
function resync() {
  console.warn("games differ, reconnecting");
  inbox = [];
  link.restart();
}

function receiveAim(m) {
  if (mode !== "online" || shot || g.turn === me || m.n !== shotCount) return;
  if (![m.x, m.y, m.dx, m.dy, m.power].every(Number.isFinite)) return;
  if (g.hand && canPlace(g, m.x, m.y)) { g.balls[0].x = m.x; g.balls[0].y = m.y; }
  const l = Math.hypot(m.dx, m.dy) || 1;
  aim = { dx: m.dx / l, dy: m.dy / l, power: Math.max(0, Math.min(1, m.power)), shown: true };
  redraw();
}

function handle(m) {
  if (m.t === "hello" && isHost) {
    if (!greeting) return;
    greeting = false;
    names = [myName(), cleanName(m.name) || t("opponent")];
    connected = true;
    if (mode === "online") {
      // The clock goes on where it stopped, even below zero: coming back must not earn extra time.
      if (playing() && deadline) startClock(0, timeLeft());
      sendStart(null, g);
      setMessage(t("back", { name: names[1] }));
      watch();
    } else {
      mode = "online";
      const first = { me: 0, them: 1, random: Math.random() < 0.5 ? 0 : 1 }[options.first];
      begin(first);
    }
  } else if (m.t === "start" && !isHost) {
    const s = cleanStart(m);
    if (!s) return;
    if (!greeting) {
      // Within a connection only an agreed rematch may start a game, and it keeps the score and the rules.
      if (connected && g.winner !== null && wantsAgain[me] && !s.saved) startGame(s.seed, s.breaker);
      return;
    }
    greeting = false;
    connected = true;
    mode = "online";
    names = s.names.map((n) => n || t("opponent"));
    wins = s.wins;
    options = { limit: s.limit };
    startGame(s.seed, s.breaker, s.saved);
  } else if (mode !== "online") {
    return;
  } else if (m.t === "shot") {
    const s = cleanShot(m);
    if (!s || g.winner !== null) return;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed === 0 || speed > MAX_SPEED * 1.001) return;
    if (g.turn === me || m.n !== shotCount + 1) return resync();
    if (g.hand && canPlace(g, s.x, s.y)) { g.balls[0].x = s.x; g.balls[0].y = s.y; }
    aim.power = powerOf(speed);
    shoot(s.vx, s.vy);
  } else if (m.t === "end") {
    // Both sides compute the same result; if they ever differ, the shooter's counts. But it counts
    // once per shot, and nobody can win or avoid losing just by saying so.
    if (m.n !== shotCount || !rivalResult) return;
    const s = cleanState(m.g), same = s && JSON.stringify(s) === rivalResult;
    rivalResult = null;
    if (!s || same) return;
    console.warn("shot results differ", m.n);
    if (s.winner !== g.winner || s.breaking !== g.breaking) return;
    if (g.winner !== null) wins[g.winner]--;
    g = s;
    message = null;
    show(null);
    afterChange();
  } else if (m.t === "pass") {
    if (m.n === shotCount && g.turn !== me && g.winner === null) passTurn();
  } else if (m.t === "again" && g.winner !== null) {
    wantsAgain[1 - me] = true;
    showRematch();
    rematchIfReady();
  }
}

function begin(breaker) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  if (mode === "online") sendStart(seed, null, breaker);
  startGame(seed, breaker);
}

function sendStart(seed, state, breaker = options.breaker) {
  link.send({ t: "start", names, wins, limit: options.limit, seed, breaker, g: state, n: shotCount, again: wantsAgain, left: Math.max(0, timeLeft()) });
}

function opponentLeft() {
  link.drop();
  wantsAgain[1 - me] = false;
  if (mode !== "online") return isHost ? undefined : toMenu();
  if (g.winner !== null) showRematch();
  if (isHost) return dropped(t("left", { name: names[1], code: roomCode }));
  dropped("");
  popup(t("hostLeft", { name: names[0] }), { title: t("gameOver"), onYes: toMenu });
}

function rematchIfReady() {
  if (mode === "online" && !wantsAgain.every(Boolean)) return;
  if (mode === "bot" || isHost) begin(1 - options.breaker);
}

addEventListener("pagehide", () => link?.send({ t: "bye" }));

document.addEventListener("visibilitychange", () => {
  if (document.hidden) finishNow();
  else redraw();
});

// ---------------------------------------------------------------- panels and bars

const cleanName = (s) => cleanText(s, 16);
const myName = () => cleanName($("name").value) || t("player");

function show(id) {
  for (const p of document.querySelectorAll(".panel")) {
    if (p.hidden && p.id === id) p.style.translate = "";
    p.hidden = p.id !== id;
  }
}

let popupDone = () => {};

/** Message box. With `question`, onYes runs only on "Evet"; otherwise whenever it is closed. */
function popup(text, { title = "p2p_pool", kind = "info", question = false, onYes = () => {} } = {}) {
  const box = $("popup");
  $("popupTitle").textContent = title;
  $("popupText").textContent = text;
  $("popupIcon").className = kind;
  $("popupIcon").textContent = { error: "✕", info: "i", ask: "?" }[kind];
  $("popupYes").textContent = t(question ? "yes" : "ok");
  $("popupNo").hidden = !question;
  popupDone = (yes) => { box.close(); if (yes || !question) onYes(); };
  if (!box.open) box.showModal();
  $("popupYes").focus();
}

const showError = (text) => popup(text, { title: t("connectionError"), kind: "error" });

function askToLeave() {
  if (!playing()) return toMenu();
  popup(t("quitQuestion"), { title: t("quit"), kind: "ask", question: true, onYes: toMenu });
}

/** Windows can be moved by their title bar. */
for (const bar of document.querySelectorAll(".title")) {
  bar.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const win = bar.parentElement, r = win.getBoundingClientRect();
    const grabX = e.clientX - r.left, grabY = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove = (m) => {
      const now = win.getBoundingClientRect();
      moveWindow(win, m.clientX - grabX - now.left, m.clientY - grabY - now.top);
    };
    bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
  });
}

/** Moves a window, but never so far that its title bar cannot be reached. */
function moveWindow(win, dx, dy) {
  const r = win.getBoundingClientRect();
  const [ox, oy = 0] = (win.style.translate || "0px 0px").split(" ").map(parseFloat);
  const x = Math.max(60 - r.right, Math.min(innerWidth - 60 - r.left, dx));
  const y = Math.max(-r.top, Math.min(innerHeight - 30 - r.top, dy));
  win.style.translate = `${ox + x}px ${oy + y}px`;
}

function toMenu() {
  botRun++;
  dropLink();
  setHash("");
  canvas.style.cursor = "";
  shot = drag = null;
  drops = [];
  deadline = 0;
  paused = null;
  mode = "menu";
  g = newGame(Date.now(), 0);
  view.resetBalls();
  $("hud").hidden = $("bar").hidden = $("chat").hidden = $("bubble").hidden = true;
  $("log").replaceChildren();
  $("invited").hidden = true;
  $("choices").hidden = false;
  watch();
  document.title = "p2p_pool";
  show("menu");
  view.resize();
  redraw();
}

const onWindows = "__TAURI_INTERNALS__" in window || location.hostname.endsWith("tauri.localhost");
const inApp = onWindows || !!android;
const inviteLink = () => {
  const base = inApp ? SITE : location.origin + location.pathname;
  return base && `${base}#${roomCode}`;
};

function showLobby(title, code, text) {
  $("lobbyTitle").textContent = title;
  $("roomCode").textContent = code;
  $("roomCode").hidden = !code;
  $("lobbyText").textContent = text;
  $("copy").hidden = !isHost || !code;
  $("copy").textContent = t(android ? "sendLink" : inviteLink() ? "copyLink" : "copyCode");
  show("lobby");
}

function showResult() {
  const won = g.winner === me;
  $("resultTitle").textContent = t(won ? "youWin" : "youLose");
  showRematch();
  show("result");
}

function showRematch() {
  const asked = mode === "online" && wantsAgain[me];
  $("resultText").textContent = wantsAgain[1 - me] ? t("wantsRematch", { name: names[1 - me] }) : message?.text ?? "";
  $("again").disabled = asked;
  $("again").textContent = t(asked ? "waitingRematch" : "rematch");
}

const icons = [];

function updateBars() {
  for (const p of [0, 1]) {
    const el = $(`p${p}`), [name, score, balls] = el.children;
    name.textContent = names[p];
    score.textContent = wins[p];
    el.classList.toggle("turn", playing() && g.turn === p);
    const left = remaining(g, p);
    const list = g.groups[p] === null ? [] : left.length ? left : g.balls[8].in ? [] : [8];
    balls.replaceChildren(...list.map((id) => {
      const img = new Image(22, 22);
      img.src = icons[id] ||= view.icon(id);
      img.alt = id;
      return img;
    }));
    if (g.groups[p] === null) balls.textContent = t("noGroups");
  }
  $("clock").hidden = !options.limit || mode !== "online" || !playing();
  if (deadline) showClock();

  const s = $("status");
  s.className = message?.foul ? "foul" : myTurn() ? "mine" : "";
  s.textContent = [message?.text, turnText()].filter(Boolean).join(" ");
  document.title = myTurn() ? `● ${t("titleTurn")} – p2p_pool` : "p2p_pool";
}

function setMessage(text) {
  message = { text };
  updateBars();
}

const coarse = matchMedia("(pointer: coarse)").matches;

function turnText() {
  if (!playing() || shot) return "";
  if (mode === "online" && !connected) return "";
  if (g.turn !== me) return t("theirTurn", { name: names[g.turn] });
  if (g.breaking) return t(coarse ? "breakTouch" : "breakMouse");
  return t(g.hand ? "yourTurnHand" : "yourTurn");
}

function addLine(p) {
  $("log").append(p);
  if ($("log").children.length > 100) $("log").firstChild.remove();
  $("log").scrollTop = $("log").scrollHeight;
}

function addNote(text) {
  if ($("log").lastChild?.textContent === text) return;
  const p = document.createElement("p");
  p.className = "note";
  p.textContent = text;
  addLine(p);
}

function addChat(who, text, mine) {
  const p = document.createElement("p"), b = document.createElement("b");
  b.textContent = `${who}: `;
  p.append(b, text);
  p.classList.toggle("mine", mine);
  addLine(p);
  if (mine || !$("chat").hidden) return;
  if (chatSoundAllowed()) play("chat");
  $("bubble").textContent = `${who}: ${text}`;
  $("bubble").hidden = false;
  clearTimeout(addChat.timer);
  addChat.timer = setTimeout(() => ($("bubble").hidden = true), 6000);
}

function openChat(open) {
  $("chat").hidden = !open;
  $("bubble").hidden = true;
  if (open && $("chat").style.translate) moveWindow($("chat"), 0, 0);
  if (open) { $("log").scrollTop = $("log").scrollHeight; $("text").focus(); }
}

$("name").value = cleanName(store.get("name"));
$("name").addEventListener("change", () => store.set("name", cleanName($("name").value)));
addEventListener("click", unlockSound, { once: true });

$("create").onclick = openRoom;
$("join").onsubmit = (e) => { e.preventDefault(); joinRoom(cleanCode($("code").value)); };
$("bots").onclick = (e) => {
  if (!e.target.dataset.level) return;
  botLevel = e.target.dataset.level;
  mode = "bot";
  me = 0;
  names = [myName(), `Bot (${e.target.textContent})`];
  wins = [0, 0];
  options = { limit: 0 };
  begin(0);
};
$("accept").onclick = () => joinRoom(cleanCode(location.hash));
$("decline").onclick = toMenu;
$("cancel").onclick = $("lobbyClose").onclick = toMenu;
$("leave").onclick = $("resultClose").onclick = toMenu;
$("quit").onclick = askToLeave;
$("chatClose").onclick = () => openChat(false);
$("popupYes").onclick = () => popupDone(true);
$("popupNo").onclick = $("popupClose").onclick = () => popupDone(false);
$("popup").oncancel = (e) => { e.preventDefault(); popupDone(false); };
$("copy").onclick = async () => {
  const text = inviteLink() || roomCode;
  if (android) return android.share(text);
  try {
    await navigator.clipboard.writeText(text);
    $("copy").textContent = t("copied");
  } catch {
    $("lobbyText").textContent = t("copyFailed", { text });
  }
};
$("again").onclick = () => {
  wantsAgain[me] = true;
  if (mode === "online") {
    link.send({ t: "again" });
    showRematch();
  }
  rematchIfReady();
};
$("sound").onclick = () => showSound(toggleSound());
$("chatButton").onclick = () => openChat($("chat").hidden);
$("bubble").onclick = () => openChat(true);
$("say").onsubmit = (e) => {
  e.preventDefault();
  const text = cleanText($("text").value, 200);
  if (!text) return;
  if (!connected) return addNote(t("notSent"));
  link.send({ t: "chat", text });
  addChat(names[me], text, true);
  $("text").value = "";
};

function showSound(on) {
  $("sound").textContent = t(on ? "soundOn" : "soundOff");
  $("sound").setAttribute("aria-pressed", on);
}

$("aboutOpen").onclick = () => show("about");
$("aboutBack").onclick = $("aboutClose").onclick = () => show("menu");

/** Android's back button. Returns false in the main menu, where it closes the app. */
window.onAndroidBack = () => {
  if ($("popup").open) popupDone(false);
  else if (!$("about").hidden) show("menu");
  else if (mode !== "menu" && $("result").hidden) askToLeave();
  else if ($("choices").hidden || $("menu").hidden) toMenu();
  else return false;
  return true;
};

startLanguage();
showSound(soundOn());
for (const option of document.querySelectorAll("[name=language]")) {
  option.checked = option.value === language();
  option.onchange = () => {
    setLanguage(option.value);
    store.set("language", option.value);
    showSound(soundOn());
  };
}

function checkInvite() {
  const code = cleanCode(location.hash);
  if (mode !== "menu" || !location.hash || code.length !== 5) return;
  $("invited").hidden = false;
  $("choices").hidden = true;
  if (!$("about").hidden) show("menu");
}
addEventListener("hashchange", checkInvite);
checkInvite();

new ResizeObserver(() => {
  view.resize();
  for (const win of document.querySelectorAll(".window")) {
    if (win.style.translate && win.getClientRects().length) moveWindow(win, 0, 0);
  }
  redraw();
}).observe($("stage"));

// The menu already works while the pictures load; a game started meanwhile is drawn once they are here.
await view.load();
if (mode !== "menu") updateBars();
redraw();
