import { h, num, compact, pct, signed, day, when, ago, utc, playerLink, tile, card, bucketLabel } from "./format.js";
import { tableView, drawSortable } from "./table.js";
import { timeChart } from "./chart-time.js";
import { barList } from "./chart-bars.js";

const PER_PAGE = 50;
const NAMES_SHOWN = 3;
const games = (p) => p.wins + p.losses;
const tone = (n) => (n > 0 ? "win" : n < 0 ? "loss" : "muted");
const COLUMNS = [
  { id: "rank", label: "Rank", key: (p) => p.rank, up: true, cell: (p) => num(p.rank) },
  { id: "name", label: "Player", key: (p) => p.name.toLowerCase(), up: true, text: true, cell: (p) => playerLink(p.name) },
  { id: "rating", label: "Rating", key: (p) => p.rating ?? -1, cell: (p) => (p.rating === null ? "–" : num(p.rating)) },
  { id: "change", label: "Change", key: (p) => p.ratingDelta, cell: (p) => (p.ratingDelta ? signed(p.ratingDelta) : "–"), tone: (p) => tone(p.ratingDelta) },
  { id: "recent", label: "Played", key: (p) => p.games, cell: (p) => (p.games ? num(p.games) : "–") },
  { id: "wins", label: "Career wins", key: (p) => p.wins, cell: (p) => num(p.wins) },
  { id: "losses", label: "Career losses", key: (p) => p.losses, cell: (p) => num(p.losses) },
  { id: "rate", label: "Win rate", key: (p) => (games(p) ? p.wins / games(p) : -1), cell: (p) => pct(p.wins, games(p)) },
];
const view = { sort: "rank", desc: false, page: 0, q: "" };

function drawPlayers(box, players) {
  const q = view.q.trim().toLowerCase();
  drawSortable(box, {
    columns: COLUMNS, list: players.filter((p) => p.name.toLowerCase().includes(q)), view, perPage: PER_PAGE,
    empty: players.length ? "No players match." : "The leaderboard has not been read yet.",
  });
}

const mapSource = (names) =>
  !names.length ? "Look a player up to start filling this in."
    : `Only from players who have been looked up: ${names.slice(0, NAMES_SHOWN).join(", ")}${names.length > NAMES_SHOWN ? ` and ${num(names.length - NAMES_SHOWN)} more` : ""}.`;

export const overviewStatus = ({ overview: o }) =>
  o.readAt ? `${num(o.totals.players)} ranked players. Leaderboard read ${ago(o.readAt)}, once an hour.` : "Waiting for the fetcher to read the leaderboard for the first time.";
export const overviewSignature = ({ overview: o }) => [o.range, o.readAt, o.maps.matches, o.maps.from.length].join("|");

export function renderOverview(root, { overview: o }, { ranges, status }) {
  const trending = o.readings > 1;
  const soon = "This fills in from the second hourly reading onwards.";
  const search = h("input", { id: "player-filter", placeholder: "Filter players by name", value: view.q, "aria-label": "Filter players by name" });
  const box = h("div");
  search.addEventListener("input", () => { Object.assign(view, { q: search.value, page: 0 }); drawPlayers(box, o.players); });
  drawPlayers(box, o.players);
  root.replaceChildren(
    h("h1", { textContent: "All players" }), status, ranges,
    h("div", { className: "tiles" },
      tile(compact(o.totals.players), "ranked players"),
      tile(trending ? compact(o.totals.matches) : "–", "league matches in this range"),
      tile(trending ? compact(o.totals.active) : "–", "players who played")),
    h("div", { className: "grid2" },
      card(`League matches per ${o.bucket}`,
        o.trackedSince ? `Counted since readings began, ${when(o.trackedSince)}. Games played while the fetcher was off land on the day it came back.` : soon,
        timeChart({
          points: trending ? o.activity.map((a) => ({ t: utc(`${a.start}T00:00:00`).getTime(), y: a.matches, label: bucketLabel(o.bucket, a.start) })) : [],
          mark: "column", zeroBased: true, xLabel: (t) => day(new Date(t).toISOString()), yValue: (p) => `${num(p.y)} matches`, describe: `League matches per ${o.bucket}`, empty: soon,
        }),
        trending && tableView([o.bucket[0].toUpperCase() + o.bucket.slice(1), "Matches"], o.activity.map((a) => [day(a.start), num(a.matches)]))),
      card("Maps", mapSource(o.maps.from),
        barList({ rows: o.maps.top.map((m) => ({ name: m.map, value: m.matches, text: num(m.matches) })), describe: "Matches per map" }),
        o.maps.top.length > 0 && tableView(["Map", "Matches"], o.maps.top.map((m) => [m.map, num(m.matches)])))),
    h("h2", { textContent: "Leaderboard" }),
    h("p", { className: "sub", textContent: "Change and Played cover the range above. Open a player to copy their full match history." }),
    h("div", { className: "filters" }, search),
    box,
  );
}
