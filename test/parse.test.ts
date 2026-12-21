import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHistoryPage, PAGE_SIZE } from "../src/parse/history.ts";
import { parseProfile } from "../src/parse/profile.ts";
import { parseLoginForm } from "../src/parse/login.ts";
import { parseLeaderboardPage } from "../src/parse/leaderboard.ts";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("a full history page yields every row, newest first, with signed rating changes", () => {
  const rows = parseHistoryPage(fixture("history-page0.html"))._unsafeUnwrap();
  assert.equal(rows.length, PAGE_SIZE);
  assert.deepEqual(rows[0], {
    key: "2026-12-14t06:11:00|imbagosu|stickman12345|underdepths",
    playedAt: "2026-12-14T06:11:00",
    winners: ["ImbaGosu"],
    losers: ["stickman12345"],
    type: "1v1",
    ranked: true,
    map: "Underdepths",
    ratingChange: 3,
    durationMinutes: 0,
  });
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].playedAt >= r.playedAt));
  const losses = rows.filter((r) => r.losers.includes("ImbaGosu"));
  assert.ok(losses.length > 0);
  assert.ok(losses.every((r) => (r.ratingChange ?? 0) < 0));
});

test("sessions that print dates as 'Dec 14, 2026 6:11:00 AM' give the same times and keys as the ISO layout", () => {
  const iso = parseHistoryPage(fixture("history-page0.html"))._unsafeUnwrap();
  const toUs = (_: string, d: string, h: string, rest: string) => {
    const [y, mo, day] = d.split("-").map(Number);
    const hour = Number(h);
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][mo - 1];
    return `${month} ${day}, ${y} ${hour % 12 || 12}:${rest} ${hour < 12 ? "AM" : "PM"}`;
  };
  const us = fixture("history-page0.html").replace(/(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}:\d{2})\.0/g, toUs);
  assert.match(us, /Dec 14, 2026 6:11:00 AM/);
  assert.deepEqual(parseHistoryPage(us)._unsafeUnwrap(), iso);
});

test("midnight and noon in the 12-hour layout map to 00 and 12", () => {
  const page = (d: string) => fixture("history-page0.html").replace("2026-12-14 06:11:00.0", d);
  assert.equal(parseHistoryPage(page("Dec 14, 2026 12:05:00 AM"))._unsafeUnwrap()[0].playedAt, "2026-12-14T00:05:00");
  assert.equal(parseHistoryPage(page("Dec 14, 2026 12:05:00 PM"))._unsafeUnwrap()[0].playedAt, "2026-12-14T12:05:00");
});

test("a page past the end of the history has no rows", () => {
  assert.deepEqual(parseHistoryPage(fixture("history-past-end.html"))._unsafeUnwrap(), []);
});

test("a page that is not a match history is an error, not an empty history", () => {
  assert.ok(parseHistoryPage(fixture("login.html")).isErr());
});

test("a found profile gives the display name and account id", () => {
  assert.deepEqual(parseProfile(fixture("profile-found.html"), "STICKMAN12345")._unsafeUnwrap(), {
    kind: "found",
    name: "stickman12345",
    accountId: 5448123,
    rating: 574,
    rank: 256,
    league: "Standard I - Solo League",
  });
});

test("an unknown name, which the site answers with the viewer's own profile, is not found", () => {
  assert.deepEqual(parseProfile(fixture("profile-unknown.html"), "zz_no_such_player_zz")._unsafeUnwrap(), { kind: "not-found" });
});

test("the login form gives its action and its one-time token", () => {
  assert.deepEqual(parseLoginForm(fixture("login.html"))._unsafeUnwrap(), {
    action: "/security/dologin.do;jsessionid=0000",
    fields: { "org.apache.struts.taglib.html.TOKEN": "fixture-token" },
  });
});

test("a leaderboard page gives every row's rank, name, rating and career record", () => {
  const rows = parseLeaderboardPage(fixture("leaderboard-page0.html"))._unsafeUnwrap();
  assert.equal(rows.length, 40);
  assert.deepEqual(rows[0], { rank: 1, name: "Elf4ntGun", rating: 1438, wins: 12282, losses: 4668 });
});

test("a leaderboard player still in placement has no rating, not a broken row", () => {
  const rows = parseLeaderboardPage(fixture("leaderboard-page5.html"))._unsafeUnwrap();
  assert.deepEqual(rows.find((r) => r.name === "LessThanNothing"), { rank: 225, name: "LessThanNothing", rating: null, wins: 866, losses: 1354 });
});
