import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEXTS, language, setLanguage, startLanguage } from "../app/lang.js";

const gaps = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("both languages have the same texts with the same gaps", () => {
  assert.deepEqual(Object.keys(TEXTS.tr).sort(), Object.keys(TEXTS.en).sort());
  for (const key of Object.keys(TEXTS.en)) assert.deepEqual(gaps(TEXTS.tr[key]), gaps(TEXTS.en[key]), key);
});

test("a damaged saved language falls back to a real one", () => {
  let saved;
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => saved } });
  Object.defineProperty(globalThis, "navigator", { value: { language: "tr-TR" } });
  globalThis.document = { documentElement: {}, querySelectorAll: () => [] };
  for (saved of ["toString", "constructor", "__proto__", "xx", null]) {
    startLanguage();
    assert.equal(language(), "tr", String(saved));
  }
  setLanguage("toString");
  assert.equal(language(), "tr");
  saved = "en";
  startLanguage();
  assert.equal(language(), "en");
});

test("every text the game asks for exists, and none is left over", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const game = readFileSync(new URL("../app/game.js", import.meta.url), "utf8");
  const asked = [...html.matchAll(/data-t(?:-[a-z-]+)?="(\w+)"/g)].map((m) => m[1]);
  for (const key of asked) assert.ok(key in TEXTS.en, key);
  for (const [, key] of game.matchAll(/\bt\("(\w+)"/g)) assert.ok(key in TEXTS.en, key);
  for (const key of Object.keys(TEXTS.en)) assert.ok(asked.includes(key) || game.includes(`"${key}"`), `unused: ${key}`);
});
