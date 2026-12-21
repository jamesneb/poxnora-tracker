import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/match/analyze.ts";
import { cellOf, siteOf, squareOf, steps } from "../src/match/board.ts";
import type { MatchEvent } from "../src/match/events.ts";
import { recorded } from "./match-fixture.ts";

const file = recorded();
const match = analyze(file);
const deploys = file.events.filter((e): e is Extract<MatchEvent, { k: "deploy" }> => e.k === "deploy");

test("the game's rows and columns turn into true squares and back", () => {
  for (let row = -5; row < 40; row++) for (let col = -5; col < 30; col++) assert.deepEqual(cellOf(squareOf([row, col])), [row, col]);
});

test("every walking step in a real match is one square", () => {
  const walks = file.events.filter((e) => e.k === "move" && e.walked);
  assert.ok(walks.length > 50);
  for (const e of walks) if (e.k === "move") assert.equal(steps(e.from, e.to), 1);
});

test("a font covers one square and a shrine four, each with the 3-step area around it", () => {
  const kinds = match.sites.map((s) => [s.kind, s.cells.length, s.zone.length]);
  assert.deepEqual(kinds.filter(([k]) => k === "font"), [["font", 1, 24], ["font", 1, 24]]);
  assert.deepEqual(kinds.filter(([k]) => k === "shrine"), [["shrine", 4, 36], ["shrine", 4, 36]]);
  for (const s of match.sites) for (const c of s.zone) assert.ok(Math.min(...s.cells.map((f) => steps(f, c))) <= 3);
});

test("every champion is deployed inside the area of its own shrine or a font", () => {
  const areas = deploys.flatMap((e) => { const s = siteOf(e); return s ? [s] : []; });
  const champions = deploys.filter((e) => e.kind === "champion" && !e.summoned);
  assert.ok(champions.length > 5);
  for (const e of champions) assert.ok(areas.some((s) => s.zone.some(([r, c]) => r === e.row && c === e.col)), `${e.name} at ${e.row},${e.col}`);
});
