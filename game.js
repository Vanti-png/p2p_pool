import {
  DT, HEAD_X, MAX_SPEED, canPlace, clone, isTarget, newEvents, newGame, raycast, remaining, settle, step, strike, think,
} from "./core.js";
import { View } from "./draw.js";
import { language, setLanguage, startLanguage, t } from "./lang.js";
import { Link, cleanCode } from "./net.js";
import { play, soundOn, toggleSound, unlockSound } from "./sound.js";

/** Address of the published game. The .exe needs it to make invite links; empty = only the code is shown. */
const SITE = "";

const PULL = 8; // how far the cue is drawn back for full power, in table units
const STRIKE_MS = 70;
const DROP_MS = 260;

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
let shot = null; // the running shot: {ev, start, rolling, pull}
let drops = [];
let shotCount = 0;
let deadline = 0;
let message = null; // {text, foul}

let link = null;
let isHost = false;
let connected = false;
let roomCode = "";
let retries = 0;
let retryTimer = 0;
let inbox = [];
let wantsAgain = [false, false];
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
  if (shot || drops.length) redraw();
}

function scene() {
  const cue = g.balls[0];
  let a = null;
  if (shot && !shot.rolling) {
    a = { x: cue.x, y: cue.y, dx: shot.dx, dy: shot.dy, pull: shot.pull, power: 0 };
  } else if (!shot && playing() && drag?.kind !== "place" && (g.turn === me || aim.shown)) {
    a = { x: cue.x, y: cue.y, dx: aim.dx, dy: aim.dy, pull: aim.power * PULL, power: aim.power };
    if (myTurn()) {
      const hit = raycast(g, cue.x, cue.y, aim.dx, aim.dy);
      a.guide = { ...hit, ok: !hit.ball || isTarget(g, hit.ball.id) };
    }
  }
  return { balls: g.balls, drops, aim: a, hand: g.hand && myTurn() };
}

// ---------------------------------------------------------------- shots

function shoot(vx, vy) {
  const speed = Math.hypot(vx, vy);
  shot = { ev: newEvents(), vx, vy, dx: vx / speed, dy: vy / speed, speed, pullFrom: aim.power * PULL, rolling: false, owed: 0 };
  shot.pull = shot.pullFrom;
  shotCount++;
  aim.power = 0; aim.shown = false;
  drag = null;
  message = null;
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
    moving = step(g.balls, shot.ev);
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
  while (step(g.balls, shot.ev)) shot.ev.sounds.length = 0;
  endShot();
  redraw();
}

function endShot() {
  const shooter = g.turn, ev = shot.ev;
  shot = null;
  const r = settle(g, ev);
  message = describe(r, shooter);
  if (mode === "online" && shooter === me) link.send({ t: "end", n: shotCount, g });
  afterChange();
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
function afterChange() {
  shot = null;
  drag = null;
  aim.power = 0;
  aim.shown = false;
  if (g.winner !== null) {
    wins[g.winner]++;
    showResult();
  } else {
    pointAtNearest();
    if (options.limit) deadline = Date.now() + options.limit * 1000;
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

function startGame(seed, breaker, state) {
  g = state ?? newGame(seed, breaker);
  options.breaker = breaker;
  shotCount = 0;
  wantsAgain = [false, false];
  message = null;
  drops = [];
  view.resetBalls();
  show(null);
  $("hud").hidden = $("bar").hidden = false;
  $("chatButton").hidden = mode !== "online";
  view.resize();
  afterChange();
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
  else if (!touch || onCue) drag = { kind: "pull", x, y };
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
  } else if (drag.kind === "pull") {
    const back = (drag.x - x) * aim.dx + (drag.y - y) * aim.dy;
    aim.power = Math.max(0, Math.min(1, back / PULL));
  } else if (drag.kind === "aim") {
    const a = Math.atan2(y - c.y, x - c.x) - drag.angle;
    aim.dx = Math.cos(a); aim.dy = Math.sin(a);
  } else {
    const nx = Math.max(-21.5, Math.min(g.breaking ? HEAD_X : 21.5, x - drag.ox));
    const ny = Math.max(-10.5, Math.min(10.5, y - drag.oy));
    if (canPlace(g, nx, ny)) { c.x = nx; c.y = ny; }
  }
  sendAim();
  redraw();
});

canvas.addEventListener("pointerup", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const { kind } = drag, power = aim.power;
  drag = null;
  if (kind === "pull" && power > 0.06 && myTurn()) {
    const c = g.balls[0], v = speedOf(power), vx = aim.dx * v, vy = aim.dy * v;
    if (mode === "online") link.send({ t: "shot", n: shotCount + 1, x: c.x, y: c.y, vx, vy, power });
    shoot(vx, vy);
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

function tick() {
  // Covered or minimised windows get few frames or none; the shot must still go on.
  if (shot && performance.now() - lastTime > 400) advance(performance.now());
  if (!deadline || !playing() || (mode === "online" && !connected)) return;
  const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if ($("clock").textContent !== String(left)) {
    $("clock").textContent = left;
    $("clock").classList.toggle("low", left <= 5);
  }
  if (left === 0 && myTurn()) {
    link.send({ t: "pass", n: shotCount });
    passTurn();
  }
}

function passTurn() {
  message = { text: g.turn === me ? t("myTimeout") : t("theirTimeout", { name: names[g.turn] }) };
  g.turn = 1 - g.turn;
  afterChange();
}

// ---------------------------------------------------------------- online

const ERRORS = { "no-room": "noRoom", timeout: "timeout", network: "network", full: "full" };

const finite = (...v) => v.every(Number.isFinite);

function validState(s) {
  return s && Array.isArray(s.balls) && s.balls.length === 16 && (s.turn === 0 || s.turn === 1) &&
    [null, 0, 1].includes(s.winner) && Array.isArray(s.groups) && s.groups.length === 2 &&
    s.groups.every((v) => [null, 0, 1].includes(v)) &&
    s.balls.every((b, i) => b && b.id === i && finite(b.x, b.y, b.vx, b.vy, b.rx, b.ry) && typeof b.in === "boolean");
}

function openRoom() {
  isHost = true;
  me = 0;
  const limit = +document.querySelector("[name=limit]:checked").value;
  options = { limit, first: document.querySelector("[name=first]:checked").value };
  wins = [0, 0];
  names = [myName(), t("opponent")];
  showLobby(t("makingRoom"), "", "");
  link = new Link({
    code(code) {
      roomCode = code;
      showLobby(t("roomCode"), code, t("waiting"));
    },
    open() {},
    message: receive,
    lost: () => dropped(t("opponentLost")),
    error: fail,
  });
  link.host().catch(() => fail("network"));
}

function joinRoom(code) {
  if (code.length !== 5) return showError(t("codeLength"));
  isHost = false;
  me = 1;
  roomCode = code;
  retries = 0;
  showLobby(t("connecting"), code, "");
  link = new Link({
    open() { retries = 0; link.send({ t: "hello", name: myName() }); },
    message: receive,
    lost: reconnect,
    error: (kind) => (mode === "online" ? reconnect() : fail(kind)),
  });
  link.join(code).catch(() => fail("network"));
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
  connected = false;
  cancelDrag();
  if (mode === "online") setMessage(text);
}

function fail(kind) {
  toMenu();
  showError(t(ERRORS[kind]));
}

function receive(m) {
  if (m.t === "full") return fail("full");
  if (m.t === "chat") return typeof m.text === "string" && addChat(names[1 - me], m.text.slice(0, 200), false);
  if (m.t === "aim") return receiveAim(m);
  if (m.t === "bye") return opponentLeft();
  // Everything that changes the game waits until the running shot has come to rest here too.
  inbox.push(m);
  if (inbox.length > 50) inbox.shift();
  drainInbox();
}

function drainInbox() {
  while (inbox.length && !shot) handle(inbox.shift());
}

function receiveAim(m) {
  if (mode !== "online" || shot || g.turn === me || m.n !== shotCount || !finite(m.x, m.y, m.dx, m.dy, m.power)) return;
  if (g.hand && canPlace(g, m.x, m.y)) { g.balls[0].x = m.x; g.balls[0].y = m.y; }
  const l = Math.hypot(m.dx, m.dy) || 1;
  aim = { dx: m.dx / l, dy: m.dy / l, power: Math.max(0, Math.min(1, m.power)), shown: true };
  redraw();
}

function handle(m) {
  if (m.t === "hello" && isHost) {
    names = [myName(), cleanName(m.name) || t("opponent")];
    connected = true;
    if (mode === "online") {
      sendStart(null, g);
      setMessage(t("back", { name: names[1] }));
      if (options.limit && playing()) deadline = Date.now() + options.limit * 1000;
      watch();
    } else {
      mode = "online";
      const first = { me: 0, them: 1, random: Math.random() < 0.5 ? 0 : 1 }[options.first];
      begin(first);
    }
  } else if (m.t === "start" && !isHost) {
    if (!Array.isArray(m.names) || !Array.isArray(m.wins) || !finite(m.limit, m.breaker, ...m.wins)) return;
    if (m.g ? !validState(m.g) : !finite(m.seed)) return;
    connected = true;
    mode = "online";
    names = m.names.map((n) => cleanName(n) || t("opponent"));
    wins = m.wins.slice(0, 2);
    options = { limit: m.limit };
    startGame(m.seed, m.breaker === 1 ? 1 : 0, m.g);
    if (m.g) { shotCount = m.n; if (g.winner !== null) wins[g.winner]--; updateBars(); }
  } else if (mode !== "online") {
    return;
  } else if (m.t === "shot") {
    if (g.turn === me || m.n !== shotCount + 1 || g.winner !== null || !finite(m.x, m.y, m.vx, m.vy)) return;
    const speed = Math.hypot(m.vx, m.vy);
    if (speed === 0 || speed > MAX_SPEED * 1.001) return;
    if (g.hand && canPlace(g, m.x, m.y)) { g.balls[0].x = m.x; g.balls[0].y = m.y; }
    aim.power = powerOf(speed);
    shoot(m.vx, m.vy);
  } else if (m.t === "end") {
    // Both sides compute the same result; if they ever differ, the shooter's counts.
    if (m.n !== shotCount || !validState(m.g) || JSON.stringify(m.g) === JSON.stringify(g)) return;
    console.warn("shot results differ, using the shooter's", m.n);
    if (g.winner !== null) wins[g.winner]--;
    g = m.g;
    show(null);
    afterChange();
  } else if (m.t === "pass") {
    if (m.n === shotCount && g.turn !== me && g.winner === null) passTurn();
  } else if (m.t === "again" && g.winner !== null) {
    wantsAgain[1 - me] = true;
    $("resultText").textContent = t("wantsRematch", { name: names[1 - me] });
    rematchIfReady();
  }
}

function begin(breaker) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  if (mode === "online") sendStart(seed, null, breaker);
  startGame(seed, breaker);
}

function sendStart(seed, state, breaker = options.breaker) {
  link.send({ t: "start", names, wins, limit: options.limit, seed, breaker, g: state, n: shotCount });
}

function opponentLeft() {
  link.drop();
  connected = false;
  if (mode !== "online") return isHost ? undefined : toMenu();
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

const cleanName = (s) => (typeof s === "string" ? s.trim().slice(0, 16) : "");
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
    const [ox, oy] = (win.style.translate || "0px 0px").split(" ").map(parseFloat);
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove = (m) => {
      const dx = Math.max(60 - r.right, Math.min(innerWidth - 60 - r.left, m.clientX - e.clientX));
      const dy = Math.max(-r.top, Math.min(innerHeight - 30 - r.top, m.clientY - e.clientY));
      win.style.translate = `${ox + dx}px ${(oy || 0) + dy}px`;
    };
    bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
  });
}

function toMenu() {
  botRun++;
  clearTimeout(retryTimer);
  retryTimer = 0;
  link?.close();
  link = null;
  connected = false;
  inbox = [];
  shot = drag = null;
  drops = [];
  deadline = 0;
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

const inApp = "__TAURI_INTERNALS__" in window || location.hostname.endsWith("tauri.localhost");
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
  $("copy").textContent = t(inviteLink() ? "copyLink" : "copyCode");
  show("lobby");
}

function showResult() {
  const won = g.winner === me;
  $("resultTitle").textContent = t(won ? "youWin" : "youLose");
  $("resultText").textContent = message?.text ?? "";
  $("again").disabled = false;
  $("again").textContent = t("rematch");
  show("result");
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
      img.src = icons[id] ??= view.icon(id);
      img.alt = id;
      return img;
    }));
    if (g.groups[p] === null) balls.textContent = t("noGroups");
  }
  $("clock").hidden = !options.limit || mode !== "online" || !playing();
  if (deadline) $("clock").textContent = Math.ceil((deadline - Date.now()) / 1000);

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
  play("chat");
  $("bubble").textContent = `${who}: ${text}`;
  $("bubble").hidden = false;
  clearTimeout(addChat.timer);
  addChat.timer = setTimeout(() => ($("bubble").hidden = true), 6000);
}

function openChat(open) {
  $("chat").hidden = !open;
  $("bubble").hidden = true;
  if (open) { $("log").scrollTop = $("log").scrollHeight; $("text").focus(); }
}

$("name").value = localStorage.getItem("name") ?? "";
$("name").addEventListener("change", () => localStorage.setItem("name", cleanName($("name").value)));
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
$("decline").onclick = () => { history.replaceState(null, "", location.pathname); toMenu(); };
$("cancel").onclick = $("lobbyClose").onclick = toMenu;
$("leave").onclick = $("resultClose").onclick = toMenu;
$("quit").onclick = askToLeave;
$("chatClose").onclick = () => openChat(false);
$("popupYes").onclick = () => popupDone(true);
$("popupNo").onclick = $("popupClose").onclick = () => popupDone(false);
$("popup").oncancel = (e) => { e.preventDefault(); popupDone(false); };
$("copy").onclick = async () => {
  const text = inviteLink() || roomCode;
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
    $("again").disabled = true;
    $("again").textContent = t("waitingRematch");
  }
  rematchIfReady();
};
$("sound").onclick = () => showSound(toggleSound());
$("chatButton").onclick = () => openChat($("chat").hidden);
$("bubble").onclick = () => openChat(true);
$("say").onsubmit = (e) => {
  e.preventDefault();
  const text = $("text").value.trim();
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

startLanguage();
showSound(soundOn());
for (const option of document.querySelectorAll("[name=language]")) {
  option.checked = option.value === language();
  option.onchange = () => {
    setLanguage(option.value);
    localStorage.setItem("language", option.value);
    showSound(soundOn());
  };
}

function checkInvite() {
  const code = cleanCode(location.hash);
  if (mode !== "menu" || !location.hash || code.length !== 5) return;
  $("invited").hidden = false;
  $("choices").hidden = true;
}
addEventListener("hashchange", checkInvite);
checkInvite();

await view.load();
new ResizeObserver(() => { view.resize(); redraw(); }).observe($("stage"));
redraw();
