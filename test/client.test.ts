import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { okAsync } from "neverthrow";
import { createPoxClient, BLOCKED_RETRY_MS } from "../src/worker/pox-client.ts";

const loginPage = readFileSync(new URL("./fixtures/login.html", import.meta.url), "utf8");
type Seen = { url: string; method: string; cookie: string; body: string };
type Reply = { status: number; body?: string; location?: string; challenge?: boolean; session?: string };

function scripted(replies: Reply[]) {
  const seen: Seen[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const h = init.headers as Record<string, string>;
    seen.push({ url, method: init.method ?? "GET", cookie: h.cookie, body: String(init.body ?? "") });
    const r = replies.shift();
    if (!r) throw new Error(`unexpected request ${url}`);
    const headers = new Headers();
    if (r.location) headers.set("location", r.location);
    if (r.challenge) headers.set("cf-mitigated", "challenge");
    if (r.session) headers.append("set-cookie", `JSESSIONID=${r.session}; Path=/; HttpOnly`);
    return new Response(r.body ?? "", { status: r.status, headers });
  }) as typeof fetch;
  return { seen, doFetch };
}

function client(replies: Reply[], clearances: string[], now?: () => number) {
  const s = scripted(replies);
  let reads = 0;
  const clearance = () => okAsync({ cookie: `cf_clearance=${clearances[Math.min(reads++, clearances.length - 1)]}`, userAgent: "UA" });
  return { ...s, reads: () => reads, pox: createPoxClient({ username: "me", password: "pw", clearance, fetch: s.doFetch, minGapMs: 0, now }) };
}

test("an expired session signs in with the form token and retries the page", async () => {
  const c = client(
    [
      { status: 302, location: "https://www.poxnora.com/security/login.do", session: "anon" },
      { status: 200, body: loginPage },
      { status: 302, location: "https://www.poxnora.com/users/viewprofile.do", session: "signed" },
      { status: 200, body: "history" },
    ],
    ["a"],
  );
  assert.equal((await c.pox.get("/account/matchhistory.do?i=1"))._unsafeUnwrap(), "history");
  const post = c.seen[2];
  assert.equal(post.method, "POST");
  assert.equal(post.url, "https://www.poxnora.com/security/dologin.do;jsessionid=0000");
  assert.deepEqual(Object.fromEntries(new URLSearchParams(post.body)), {
    "org.apache.struts.taglib.html.TOKEN": "fixture-token",
    username: "me",
    password: "pw",
    rememberMe: "on",
  });
  assert.equal(c.seen[3].cookie, "cf_clearance=a; JSESSIONID=signed");
});

test("rejected credentials are a login failure, not a loop", async () => {
  const c = client(
    [
      { status: 302, location: "/security/login.do" },
      { status: 200, body: loginPage },
      { status: 302, location: "/security/login.do?error=1" },
    ],
    ["a"],
  );
  assert.equal((await c.pox.get("/x"))._unsafeUnwrapErr().kind, "login-failed");
  assert.equal((await c.pox.get("/x"))._unsafeUnwrapErr().kind, "login-failed");
  assert.equal(c.seen.length, 3, "a refused password is never sent again");
});

test("a Cloudflare challenge rereads Chrome's clearance and retries once with the new one", async () => {
  const c = client([{ status: 403, challenge: true }, { status: 200, body: "ok" }], ["old", "new"]);
  assert.equal((await c.pox.get("/x"))._unsafeUnwrap(), "ok");
  assert.equal(c.seen[1].cookie, "cf_clearance=new");
});

test("a challenge with no newer clearance in Chrome asks for a Chrome visit instead of retrying", async () => {
  const c = client([{ status: 403, challenge: true }], ["same"]);
  const e = (await c.pox.get("/x"))._unsafeUnwrapErr();
  assert.equal(e.kind, "challenge");
  assert.equal(c.seen.length, 1);
});

test("while blocked, nothing is sent to the site until Chrome has a new clearance", async () => {
  const c = client([{ status: 403, challenge: true }, { status: 200, body: "ok" }], ["old", "old", "old", "old", "new"], () => 1000);
  for (let i = 0; i < 3; i++) assert.equal((await c.pox.get("/x"))._unsafeUnwrapErr().kind, "challenge");
  assert.equal(c.seen.length, 1);
  assert.equal((await c.pox.get("/x"))._unsafeUnwrap(), "ok");
  assert.equal(c.seen[1].cookie, "cf_clearance=new");
});

test("a block is retried after a while even if the clearance is unchanged", async () => {
  let time = 1000;
  const c = client([{ status: 403, challenge: true }, { status: 200, body: "ok" }], ["same"], () => time);
  assert.ok((await c.pox.get("/x")).isErr());
  time += BLOCKED_RETRY_MS;
  assert.equal((await c.pox.get("/x"))._unsafeUnwrap(), "ok");
});
