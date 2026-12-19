// Makes the upload key for Google Play and gives it to the GitHub build:
// node android/make-key.mjs
// The key stays in yedek/android-key/, which is never committed. Run again to send the same key once more.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const [folder = join(root, "yedek", "android-key"), only] = process.argv.slice(2);
const key = join(folder, "upload.p12"), password = join(folder, "password.txt");

/** Git for Windows brings its own openssl. */
function openssl(args, env) {
  const git = execFileSync("git", ["--exec-path"]).toString().trim();
  const places = ["../../bin/openssl.exe", "../../../usr/bin/openssl.exe"].map((p) => resolve(git, p));
  execFileSync(places.find(existsSync) ?? "openssl", args, { cwd: folder, env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "pipe"] });
}

if (!existsSync(key)) {
  mkdirSync(folder, { recursive: true });
  const secret = randomBytes(24).toString("hex");
  openssl(["req", "-x509", "-newkey", "rsa:4096", "-sha256", "-days", "18250", "-nodes", "-subj", "/CN=p2p_pool", "-keyout", "key.pem", "-out", "cert.pem"]);
  openssl(["pkcs12", "-export", "-name", "upload", "-inkey", "key.pem", "-in", "cert.pem", "-out", "upload.p12", "-passout", "env:SECRET"], { SECRET: secret });
  for (const f of ["key.pem", "cert.pem"]) rmSync(join(folder, f));
  writeFileSync(password, secret);
  console.log(`New key: ${key}`);
}

if (only !== "--local") {
  const give = (name, value) => execFileSync("gh", ["secret", "set", name], { cwd: root, input: value, stdio: ["pipe", "inherit", "inherit"] });
  give("ANDROID_KEY", readFileSync(key).toString("base64"));
  give("ANDROID_KEY_PASSWORD", readFileSync(password, "utf8"));
  console.log("GitHub has the key. Keep a copy of the yedek/android-key folder somewhere safe.");
}
