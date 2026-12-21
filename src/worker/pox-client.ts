import { ResultAsync, okAsync, errAsync } from "neverthrow";
import { parseLoginForm } from "../parse/login.ts";
import type { Clearance, ReadClearance } from "./chrome.ts";

export const BASE = "https://www.poxnora.com";
export type PoxError = { kind: "challenge" | "login-failed" | "http" | "network" | "clearance" | "keychain"; detail: string };
export type PoxClient = { get: (path: string) => ResultAsync<string, PoxError> };

type Options = {
  username: string;
  password: string;
  clearance: ReadClearance;
  fetch?: typeof fetch;
  minGapMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

type Reply = { status: number; location: string; challenged: boolean; body: string };
/** While Cloudflare is blocking us, how long to leave the site alone if Chrome's cookie has not changed. */
export const BLOCKED_RETRY_MS = 10 * 60_000;
const BLOCKED = "Cloudflare challenged the worker and Chrome has no newer clearance; open www.poxnora.com in Chrome";
const REJECTED = "poxnora.com rejected the username or password; correct .env and restart the worker";

const fail = (kind: PoxError["kind"], detail: string): PoxError => ({ kind, detail });
const isLogin = (location: string) => location.includes("/security/login");

export function createPoxClient(o: Options): PoxClient {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const gap = o.minGapMs ?? 1500;
  const now = o.now ?? Date.now;
  let clearance: Clearance | null = null;
  let session = "";
  let nextAt = 0;
  let blockedUntil = 0;
  let rejected = false;

  const loadClearance = () =>
    o.clearance().map((c) => {
      const changed = c.cookie !== clearance?.cookie || c.userAgent !== clearance?.userAgent;
      clearance = c;
      return changed;
    });

  const wait = () => {
    const started = now();
    const at = Math.max(started, nextAt);
    nextAt = at + gap;
    return at > started ? sleep(at - started) : Promise.resolve();
  };

  const block = (): ResultAsync<never, PoxError> => {
    blockedUntil = now() + BLOCKED_RETRY_MS;
    return errAsync(fail("challenge", BLOCKED));
  };

  /** Stops a request that is known to fail before it reaches the site: a refused password, or an unchanged blocked cookie. */
  const allowed = (): ResultAsync<void, PoxError> => {
    if (rejected) return errAsync(fail("login-failed", REJECTED));
    if (!blockedUntil) return okAsync(undefined);
    return loadClearance().andThen((changed) => {
      if (!changed && now() < blockedUntil) return errAsync(fail("challenge", BLOCKED));
      blockedUntil = 0;
      return okAsync(undefined);
    });
  };

  function request(path: string, init: { method?: string; body?: string } = {}): ResultAsync<Reply, PoxError> {
    const ready = clearance ? okAsync(false) : loadClearance();
    return ready.andThen(() =>
      ResultAsync.fromPromise(
        wait().then(async () => {
          const res = await doFetch(path.startsWith("http") ? path : `${BASE}${path}`, {
            method: init.method ?? "GET",
            body: init.body,
            redirect: "manual",
            headers: {
              "user-agent": clearance!.userAgent,
              accept: "text/html,application/xhtml+xml",
              "accept-language": "en-US,en;q=0.9",
              cookie: [clearance!.cookie, session && `JSESSIONID=${session}`].filter(Boolean).join("; "),
              ...(init.body ? { "content-type": "application/x-www-form-urlencoded", origin: BASE, referer: `${BASE}/security/login.do` } : {}),
            },
          });
          const fresh = res.headers.getSetCookie().map((c) => c.match(/^JSESSIONID=([^;]+)/)?.[1]).find(Boolean);
          if (fresh) session = fresh;
          return { status: res.status, location: res.headers.get("location") ?? "", challenged: res.headers.get("cf-mitigated") === "challenge", body: await res.text() };
        }),
        (e) => fail("network", e instanceof Error ? e.message : String(e)),
      ),
    );
  }

  const passed = (path: string, init?: { method?: string; body?: string }): ResultAsync<Reply, PoxError> =>
    request(path, init).andThen((r) =>
      !r.challenged
        ? okAsync(r)
        : loadClearance().andThen((changed) =>
            changed
              ? request(path, init).andThen((again) => (again.challenged ? block() : okAsync(again)))
              : block(),
          ),
    );

  const login = (): ResultAsync<void, PoxError> =>
    passed("/security/login.do")
      .andThen((page) => parseLoginForm(page.body).mapErr((e) => fail("login-failed", e)))
      .andThen((form) =>
        passed(form.action, { method: "POST", body: new URLSearchParams({ ...form.fields, username: o.username, password: o.password, rememberMe: "on" }).toString() }),
      )
      .andThen((r) =>
        r.status === 302 && !isLogin(r.location) ? okAsync(undefined) : ((rejected = true), errAsync(fail("login-failed", REJECTED))),
      );

  const settle = (r: Reply): ResultAsync<string, PoxError> =>
    r.status === 200 ? okAsync(r.body) : errAsync(fail("http", `poxnora.com answered ${r.status}${r.location ? ` → ${r.location}` : ""}`));

  return {
    get: (path) =>
      allowed().andThen(() => passed(path)).andThen((r) =>
        r.status === 302 && isLogin(r.location)
          ? login().andThen(() => passed(path)).andThen((again) =>
              again.status === 302 && isLogin(again.location) ? errAsync(fail("login-failed", "signed in but still sent to the login page")) : settle(again),
            )
          : settle(r),
      ),
  };
}
