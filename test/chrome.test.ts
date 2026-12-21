import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCipheriv, createHash, pbkdf2Sync } from "node:crypto";
import { errAsync, okAsync } from "neverthrow";
import { chromeUserAgent, createClearanceReader, decryptCookie } from "../src/worker/chrome.ts";

function chromeEncrypt(value: string, secret: string, hashHost: boolean) {
  const key = pbkdf2Sync(secret, "saltysalt", 1003, 16, "sha1");
  const c = createCipheriv("aes-128-cbc", key, Buffer.alloc(16, " "));
  const plain = Buffer.concat([hashHost ? createHash("sha256").update(".poxnora.com").digest() : Buffer.alloc(0), Buffer.from(value)]);
  return Buffer.concat([Buffer.from("v10"), c.update(plain), c.final()]);
}

test("a cookie from a current Chrome database drops the 32-byte host hash", () => {
  assert.equal(decryptCookie(chromeEncrypt("clearance-value", "secret", true), "secret", 24)._unsafeUnwrap(), "clearance-value");
});

test("a cookie from an older Chrome database has no host hash", () => {
  assert.equal(decryptCookie(chromeEncrypt("clearance-value", "secret", false), "secret", 23)._unsafeUnwrap(), "clearance-value");
});

test("the wrong Keychain secret is an error, not garbage", () => {
  assert.ok(decryptCookie(chromeEncrypt("clearance-value", "secret", true), "wrong", 24).isErr());
});

const SECRET = "keychain-secret";
const cookieRow = (value: string) => ({ encrypted_value: chromeEncrypt(value, SECRET, true), creation_utc: 1n, version: 24 });

test("the Keychain is asked once however often the cookie is reread", async () => {
  let asked = 0, reads = 0;
  const read = createClearanceReader({
    row: () => okAsync(cookieRow(`v${++reads}`)), userAgent: () => okAsync("UA"), secret: () => (asked++, okAsync(SECRET)),
  });
  const cookies = [await read(), await read(), await read()].map((r) => r._unsafeUnwrap().cookie);
  assert.deepEqual(cookies, ["cf_clearance=v1", "cf_clearance=v2", "cf_clearance=v3"]);
  assert.equal(asked, 1);
});

test("a refused Keychain request is never repeated", async () => {
  let asked = 0;
  const read = createClearanceReader({ row: () => okAsync(cookieRow("v")), userAgent: () => okAsync("UA"), secret: () => (asked++, errAsync("denied")) });
  for (let i = 0; i < 5; i++) assert.equal((await read())._unsafeUnwrapErr().kind, "keychain");
  assert.equal(asked, 1);
});

test("with no cookie to decrypt, the Keychain is not asked at all", async () => {
  let asked = 0;
  const read = createClearanceReader({ row: () => errAsync("no cookie"), userAgent: () => okAsync("UA"), secret: () => (asked++, okAsync(SECRET)) });
  assert.equal((await read())._unsafeUnwrapErr().kind, "clearance");
  assert.equal(asked, 0);
});

test("the version claimed is that of the Chrome last started, not of an update waiting on disk", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pox-chrome-"));
  await writeFile(join(dir, "Last Version"), "158.0.8127.108");
  assert.match((await chromeUserAgent(dir))._unsafeUnwrap(), /Chrome\/158\.0\.0\.0 /);
});
