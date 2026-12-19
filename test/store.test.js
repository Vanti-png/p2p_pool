import test from "node:test";
import assert from "node:assert/strict";
import { store } from "../app/store.js";

test("settings still work for the visit when the browser blocks storage", () => {
  Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("SecurityError"); } });
  assert.equal(store.get("name"), null);
  store.set("name", "Ali");
  assert.equal(store.get("name"), "Ali");
});
