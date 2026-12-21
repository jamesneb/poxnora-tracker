import { h, num, pct, tile, when } from "./format.js";
import { drawSortable } from "./table.js";
import { recorderCard } from "./match-recorder.js";
import { clock, one, section, shown, sum } from "./match-ui.js";

const people = (list) => list.map((p) => `${p.name}${p.faction ? ` (${p.faction})` : ""}`).join(" & ");
const result = (d) => (d.won === null ? ["Unfinished", "muted"] : d.won ? ["Won", "win"] : ["Lost", "loss"]);
const iso = (ms) => new Date(ms).toISOString();
const views = { matches: { sort: "when", desc: true, page: 0 }, champions: { sort: "deploys", desc: true, page: 0 } };
const open = (d, label) => h("a", { href: `/m/${d.id}`, textContent: label });

const MATCHES = [
  { id: "when", label: "Played", text: true, key: (d) => d.startedAt, cell: (d) => open(d, when(iso(d.startedAt))) },
  { id: "won", label: "Result", text: true, key: (d) => result(d)[0], cell: (d) => result(d)[0], tone: (d) => result(d)[1] },
  { id: "foe", label: "Opponent", text: true, up: true, key: (d) => people(d.theirs), cell: (d) => people(d.theirs) },
  { id: "turns", label: "Turns", key: (d) => d.turns, cell: (d) => num(d.turns) },
  { id: "time", label: "Length", key: (d) => d.endedAt - d.startedAt, cell: (d) => clock(d.endedAt - d.startedAt) },
  { id: "kills", label: "Kills / losses", key: (d) => d.kills - d.lost, cell: (d) => `${d.kills} / ${d.lost}` },
  { id: "damage", label: "Damage dealt / taken", key: (d) => d.damage - d.taken, cell: (d) => `${num(d.damage)} / ${num(d.taken)}` },
  { id: "perAp", label: "Damage per AP", key: (d) => d.metrics.damagePerAp ?? -1, cell: (d) => shown(d.metrics.damagePerAp, "one") },
  { id: "unspent", label: "Nora left per turn", key: (d) => d.metrics.unspent ?? -1, cell: (d) => shown(d.metrics.unspent, "int") },
];
const CHAMPIONS = [
  { id: "name", label: "Champion", text: true, up: true, key: (c) => c.name, cell: (c) => c.name },
  { id: "matches", label: "Matches", key: (c) => c.matches, cell: (c) => num(c.matches) },
  { id: "wins", label: "Win rate", key: (c) => (c.decided ? c.wins / c.decided : -1), cell: (c) => `${pct(c.wins, c.decided)} · ${c.wins}–${c.decided - c.wins}` },
  { id: "deploys", label: "Deployed", key: (c) => c.deploys, cell: (c) => num(c.deploys) },
  { id: "turn", label: "Average turn", up: true, key: (c) => c.turn, cell: (c) => one(c.turn) },
  { id: "dealt", label: "Damage each", key: (c) => c.dealt, cell: (c) => num(Math.round(c.dealt)) },
  { id: "perNora", label: "Damage per nora", key: (c) => c.perNora, cell: (c) => c.perNora.toFixed(2) },
  { id: "perAp", label: "Damage per AP", key: (c) => c.perAp ?? -1, cell: (c) => shown(c.perAp, "one") },
  { id: "moving", label: "AP moving", key: (c) => c.moving, cell: (c) => pct(c.moving, 1) },
  { id: "kills", label: "Kills / deaths", key: (c) => c.kills - c.deaths, cell: (c) => `${c.kills} / ${c.deaths}` },
  { id: "trade", label: "Nora destroyed / lost", key: (c) => c.killValue - c.lostValue, cell: (c) => `${num(c.killValue)} / ${num(c.lostValue)}` },
  { id: "healing", label: "Healing each", key: (c) => c.healing, cell: (c) => num(Math.round(c.healing)) },
];

export function matchList({ matches, champions, live, recorder }) {
  const decided = matches.filter((d) => d.won !== null);
  const [games, units] = [h("div"), h("div")];
  drawSortable(games, { columns: MATCHES, list: matches, view: views.matches, perPage: 20, empty: "No matches recorded yet. Play one while the recorder is running and it will appear here." });
  drawSortable(units, { columns: CHAMPIONS, list: champions, view: views.champions, perPage: 30, empty: "Your champions appear after the first finished match." });
  const wins = decided.filter((d) => d.won).length;
  return h("div", { className: "stack" },
    h("h1", { textContent: "Match analysis" }),
    !live && recorderCard(recorder),
    live && h("a", { className: "card livecard", href: "/m/live" }, h("span", { className: "live", textContent: "A match is being played now" }), "Open it beside the game"),
    matches.length > 0 && h("div", { className: "tiles" }, tile(num(matches.length), matches.length === 1 ? "match recorded" : "matches recorded"), tile(pct(wins, decided.length), `won (${wins}–${decided.length - wins})`), tile(num(sum(matches, (d) => d.kills)), "kills"), tile(num(sum(matches, (d) => d.damage)), "damage dealt")),
    section("Matches", "Select a match to open it.", games), section("Your champions across matches", "Finished matches that were recorded from the start.", units));
}
