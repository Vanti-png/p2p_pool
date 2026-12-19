// All sounds are synthesised, so there are no audio files to load.

import { store } from "./store.js";

let ctx, noise, sleepTimer;
let on = store.get("sound") !== "off";

export const soundOn = () => on;
export function toggleSound() {
  on = !on;
  store.set("sound", on ? "on" : "off");
  return on;
}

/** Browsers only allow audio after a click, so call this from one. */
export function unlockSound() {
  if (ctx) return;
  ctx = new AudioContext();
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function tone(freq, vol, len, at = 0, to = freq) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + len);
}

function hiss(cutoff, vol, len, at = 0) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise;
  f.type = "lowpass"; f.frequency.value = cutoff;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(t); s.stop(t + len);
}

const SOUNDS = {
  ball: (v) => { tone(2300, 0.22 * v, 0.035); tone(3900, 0.1 * v, 0.02); hiss(6000, 0.12 * v, 0.012); },
  rail: (v) => { tone(150, 0.3 * v, 0.09, 0, 90); hiss(500, 0.25 * v, 0.07); },
  pocket: () => { for (const [at, v] of [[0, 0.3], [0.07, 0.2], [0.13, 0.12]]) { tone(210, v, 0.08, at, 120); hiss(900, v * 0.6, 0.05, at); } },
  cue: (v) => { tone(950, 0.25 * v, 0.04, 0, 500); hiss(3000, 0.2 * v, 0.02); },
  turn: () => { tone(660, 0.12, 0.16); tone(880, 0.12, 0.25, 0.12); },
  chat: () => tone(1050, 0.08, 0.12),
};

export function play(name, speed = 60) {
  if (!on || !ctx) return;
  ctx.resume().catch(() => {});
  SOUNDS[name](Math.min(1, 0.08 + speed / 60));
  // A running audio engine costs CPU even in silence.
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => ctx.suspend().catch(() => {}), 1500);
}
