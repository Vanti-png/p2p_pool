import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";

test("the local server survives bad addresses and stays inside app/", async (t) => {
  const server = spawn(process.execPath, [fileURLToPath(new URL("../tools/serve.js", import.meta.url)), "0"]);
  t.after(() => server.kill());
  const port = +String((await once(server.stdout, "data"))[0]).trim().split(":").pop();

  // Written by hand, because fetch() would tidy up the address first.
  const get = async (path) => {
    const s = connect(port, "127.0.0.1");
    s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    let text = "";
    for await (const part of s) text += part;
    return text;
  };
  assert.match(await get("//"), /^HTTP\/1.1 400/);
  for (const path of ["/../package.json", "/..%5cpackage.json", "/%2e%2e/package.json", "/..\\package.json", "/%00"]) {
    assert.match(await get(path), /^HTTP\/1.1 40[34]/, path);
  }
  const page = await get("/");
  assert.match(page, /^HTTP\/1.1 200/);
  assert.match(page, /x-content-type-options: nosniff/i);
});
