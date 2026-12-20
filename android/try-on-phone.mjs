// Plays the app on a connected phone or emulator and takes the store screenshots:
// node android/try-on-phone.mjs <app.apk> <screenshot folder>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const APP = "com.cloudfelt.p2ppool";
const [apk, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const adb = (...args) => execFileSync("adb", args, { maxBuffer: 1e8 });
const shell = (cmd) => adb("shell", cmd).toString().trim();
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function until(what, check, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
    try { if (await check()) return console.log("ok:", what); } catch { /* not ready yet */ }
  }
  picture("failed");
  console.log(shell("logcat -d -t 300"));
  throw new Error(`timed out: ${what}`);
}

const picture = (name) => writeFileSync(`${out}/${name}.png`, adb("exec-out", "screencap", "-p"));
const back = () => shell("input keyevent 4");
const inFront = () => /topResumedActivity.*/.exec(shell("dumpsys activity activities"))?.[0].includes(APP);

let socket, count = 0;
const answers = new Map();

/** Connects to the page through the WebView's debugging port, which only the test build opens. */
async function attach() {
  const pid = shell(`pidof ${APP}`);
  adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
  const page = (await (await fetch("http://127.0.0.1:9333/json")).json()).find((p) => p.type === "page");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  socket.onmessage = (e) => { const m = JSON.parse(e.data); answers.get(m.id)?.(m); };
  return true;
}

async function page(expression) {
  const id = ++count;
  const m = await new Promise((ok) => {
    answers.set(id, ok);
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (m.result.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails));
  return m.result.result.value;
}

const shown = (id) => page(`document.getElementById("${id}").getClientRects().length > 0`);
const click = (id) => page(`document.getElementById("${id}").click()`);

let top;
/** Where the page starts below the status bar, with the phone upright. */
const pageTop = () => top ??= +/WebView"[^>]*bounds="\[\d+,(\d+)\]/.exec(adb("exec-out", "uiautomator", "dump", "/dev/tty").toString())[1];

/** Taps an element with a real finger. The phone must be upright. */
async function tap(id) {
  const { x, y } = JSON.parse(await page(`(() => {
    const r = document.getElementById("${id}").getBoundingClientRect(), d = devicePixelRatio;
    return JSON.stringify({ x: (r.left + r.width / 2) * d, y: (r.top + r.height / 2) * d });
  })()`));
  shell(`input tap ${Math.round(x)} ${Math.round(pageTop() + y)}`);
}

adb("install", "-r", apk);
shell("settings put system accelerometer_rotation 0");
shell(`am start -W -n ${APP}/.MainActivity`);
await until("the page opens", attach, 60);
await until("the menu shows its texts", async () => (await shown("menu")) && (await page(`document.querySelector("#create").textContent`)) !== "");
assert.equal(await page("isSecureContext"), true);
console.log("WebView:", await page("navigator.userAgent"));
await page(`document.querySelector("#name").value = "Player"`);
await wait(1500);
picture("1-menu");

console.log("-- a game against the bot");
await page(`document.querySelector("[data-level=hard]").click()`);
await until("the table is drawn", () => page(`(() => {
  const c = document.getElementById("canvas");
  return c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v);
})()`));
await wait(1000);
picture("2-break");

// The cue is pulled back with a real finger. With the phone upright the rack is down the screen, so back is up.
const stage = JSON.parse(await page(`(() => {
  const r = document.getElementById("canvas").getBoundingClientRect(), d = devicePixelRatio;
  return JSON.stringify({ x: (r.left + r.width / 2) * d, y: (r.top + r.height / 2) * d, unit: Math.min(r.height / 51, r.width / 28.6) * d });
})()`));
stage.y += pageTop();
const touch = (at) => `${Math.round(stage.x)} ${Math.round(stage.y + at * stage.unit)}`;
const before = await page(`document.getElementById("status").textContent`);
shell(`input swipe ${touch(-16)} ${touch(-23)} 700`);
await until("the shot changes the game", async () => (await page(`document.getElementById("status").textContent`)) !== before);
await wait(1500);
picture("3-shot");
await until("the balls stop", async () => (await page(`document.getElementById("status").textContent`)) !== "", 40);
await wait(500);
picture("4-after-break");

shell("settings put system user_rotation 1");
await until("the game turns sideways", () => page("innerWidth > innerHeight && !document.getElementById('hud').hidden"));
await wait(1500);
picture("5-sideways");
shell("settings put system user_rotation 0");
await until("and back", () => page("innerWidth < innerHeight"));

back();
await until("back asks before quitting", () => page(`document.getElementById("popup").open`));
back();
await until("back closes the question", async () => !(await page(`document.getElementById("popup").open`)) && !(await shown("menu")));
back();
await until("the question is back", () => page(`document.getElementById("popup").open`));
await click("popupYes");
await until("the menu is back", () => shown("menu"));

console.log("-- a full shot with the cue ball on the edge");
await page(`document.querySelector("[data-level=easy]").click()`);
await wait(1500);
const at = (x, y) => `${Math.round(stage.x - y * stage.unit)} ${Math.round(stage.y + x * stage.unit)}`;
const status = () => page(`document.getElementById("status").textContent`);
shell(`input swipe ${at(-15, 0)} ${at(-15, 10.5)} 700`); // carries the ball to the left cushion
await wait(300);
shell(`input swipe ${at(-7.6, 7.4)} ${at(-15, 2.5)} 700`); // turns the cue from the rack towards the right cushion
await wait(300);
picture("edge-aim");
const breaking = await status();
shell(`input motionevent DOWN ${at(-15, 12.6)}`);
for (const y of [13, 13.4, 13.8]) shell(`input motionevent MOVE ${at(-15, y)}`);
shell(`input motionevent MOVE ${at(-15, 14.2)}`);
await wait(300);
picture("edge-pull");
shell(`input motionevent UP ${at(-15, 14.2)}`);
await until("the shot from the edge is played", async () => (await status()) !== breaking);
assert.equal(await page(`document.getElementById("popup").open`), false, "pulling to the edge is not Android's back gesture");
await until("the balls stop again", async () => (await status()) !== "", 40);
back();
await until("back asks before quitting", () => page(`document.getElementById("popup").open`));
await click("popupYes");
await until("the menu is back", () => shown("menu"));

console.log("-- online");
await click("create");
await until("a room gets its code", async () => (await page(`document.getElementById("roomCode").textContent`)).length === 5, 40);
await wait(1000);
picture("6-room");
assert.ok(!(await page(`document.getElementById("copy").textContent`)).includes("undefined"));
await tap("copy");
await until("the share sheet opens", () => !inFront());
await wait(2000);
picture("share-sheet");
back();
await until("the app is in front again", inFront);
assert.equal((await page(`document.getElementById("roomCode").textContent`)).length, 5, "the room is still open");
// The guest runs in the same page, but through the real connection service and WebRTC.
const guest = page(`(async () => {
  const { Link } = await import("./net.js");
  return new Promise((ok) => {
    const got = [];
    const l = window.testGuest = new Link({
      open() { l.send({ t: "hello", name: "Guest" }); },
      message(m) {
        got.push(m);
        if (m.t === "start") l.send({ t: "chat", text: "hi" });
        if (m.t === "chat") ok(JSON.stringify(got.filter((x) => x.t !== "aim")));
      },
      lost() { ok("lost"); },
      error(kind) { ok("error: " + kind); },
    });
    l.join(document.getElementById("roomCode").textContent);
  });
})()`);
const messages = await Promise.race([guest, wait(60000).then(() => "no answer")]);
console.log(messages);
assert.match(messages, /"t":"start".*"t":"chat"/, "a guest joins over WebRTC and is told that there is no chat");
assert.equal(await shown("chatButton"), false);
assert.equal(await shown("bubble"), false);
await wait(1000);
picture("7-online");

back();
await until("back asks before quitting online", () => page(`document.getElementById("popup").open`));
await click("popupYes");
await until("the menu is back", () => shown("menu"));

console.log("-- the About window, its links and leaving");
await tap("aboutOpen");
await until("the About window opens", () => shown("about"));
await wait(500);
picture("8-about");
back();
await until("back closes it", () => shown("menu"));
await tap("aboutOpen");
for (const id of ["source", "privacy", "support"]) {
  await tap(id);
  await until(`the ${id} link opens outside the app`, () => !inFront());
  await wait(2000);
  shell("am force-stop com.android.chrome"); // heavy sites slow the emulated phone down
  shell(`am start -W -n ${APP}/.MainActivity`);
  await until("the app is in front again", inFront);
  await wait(1000);
}
assert.equal(await shown("about"), true);
back();
await until("the menu is back", () => shown("menu"));
back();
await until("back in the menu leaves the app", () => !inFront());
console.log("all good");
