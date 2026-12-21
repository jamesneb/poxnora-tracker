import { h, num, pct, signed, when, day, ago, utc, tile, card, bucketLabel } from "./format.js";
import { timeChart } from "./chart-time.js";
import { winRates } from "./chart-bars.js";
import { factionCards } from "./player-factions.js";
import { habitCards, opponentsCard } from "./player-habits.js";
import { matchList } from "./player-matches.js";
import { tableView } from "./table.js";

function stateText(p) {
  if (p.state === "not-found") return "No player by that name on poxnora.com.";
  if (p.state === "queued") return "Waiting for the fetcher to start on this player…";
  if (p.state === "syncing" || !p.complete) return `Copying history from poxnora.com… ${num(p.matchesTotal)} matches so far.`;
  return `${num(p.matchesTotal)} matches on file. Updated ${p.syncedAt ? ago(p.syncedAt) : "never"}.`;
}
export const playerStatus = ({ player: p }) => [p.league, p.rank && `rank #${num(p.rank)}`, stateText(p)].filter(Boolean).join(" · ");
export const isCopying = ({ player: p }) => p.state !== "not-found" && !p.complete;
export const playerSignature = ({ player: p, stats }) => [stats.range, p.state, p.syncedAt, p.matchesTotal, stats.waiting, stats.games, JSON.stringify(stats.factions), JSON.stringify(stats.habits.strength)].join("|");

function cards(p, s, matches, reload) {
  const rating = s.rating.map((r) => ({ t: utc(r.at.length === 10 ? `${r.at}T00:00:00` : r.at).getTime(), y: r.rating, label: s.bucket === "day" ? when(r.at) : bucketLabel(s.bucket, r.at) }));
  const activity = s.activity.map((a) => ({ t: utc(`${a.start}T00:00:00`).getTime(), y: a.matches, label: bucketLabel(s.bucket, a.start) }));
  const xLabel = (t) => day(new Date(t).toISOString());
  return h("div", { className: "grid2" },
    factionCards(p.name, s, reload),
    card("Rating over time", "Worked backwards from today's rating using each ranked match's change, as far back as those changes add up.",
      timeChart({ points: rating, mark: "line", zeroBased: false, xLabel, yValue: (pt) => `${num(pt.y)} rating`, describe: "Rating over time",
        empty: p.rating === null ? "This appears once the fetcher has read the player's current rating." : undefined }),
      rating.length > 0 && tableView(["When", "Rating"], rating.map((pt) => [pt.label, num(pt.y)]))),
    card(`Games per ${s.bucket}`, "How often this player played.",
      timeChart({ points: s.games ? activity : [], mark: "column", zeroBased: true, xLabel, yValue: (pt) => `${num(pt.y)} games`, describe: `Games per ${s.bucket}` }),
      s.games > 0 && tableView([s.bucket[0].toUpperCase() + s.bucket.slice(1), "Games"], s.activity.map((a) => [day(a.start), num(a.matches)]))),
    card("Win rate by map", "Most-played maps first.", winRates(s.maps.map((m) => ({ label: m.map, ...m })), "Win rate by map")),
    opponentsCard(s.opponents),
    s.games > 0 && habitCards(p.name, s, matches));
}

const currentStreak = (c) => (c && c.length > 1 ? `, now ${num(c.length)} ${c.won ? "wins" : "losses"} in a row` : "");

export function renderPlayer(root, { player: p, stats: s, matches }, { ranges, status, reload }) {
  const heading = h("h1", { textContent: p.name });
  if (p.state === "not-found") return root.replaceChildren(heading, status);
  root.replaceChildren(
    heading, status, ranges,
    h("div", { className: "tiles" },
      tile(p.rating === null ? "–" : num(p.rating), "current rating"),
      tile(s.games ? pct(s.wins, s.games) : "–", `win rate (${num(s.wins)}–${num(s.games - s.wins)})`),
      tile(signed(s.ratingDelta), "rating change in range"),
      tile(s.peak ? num(s.peak.rating) : "–", s.peak ? `highest rating, ${day(s.peak.at)}` : "highest rating"),
      tile(`${num(s.habits.streaks.win)} / ${num(s.habits.streaks.loss)}`, `longest win / losing streak${currentStreak(s.habits.streaks.current)}`),
      tile(`${s.last7.wins}–${s.last7.games - s.last7.wins}`, "last 7 days")),
    cards(p, s, matches, reload),
    ...matchList(p.name, matches),
  );
}
