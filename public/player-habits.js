import { h, num, pct, card, utc, won, playerLink } from "./format.js";
import { drawSortable } from "./table.js";
import { winRates } from "./chart-bars.js";

const OPPONENTS_SHOWN = 12;
const HOURS_PER_ROW = 3;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const view = { sort: "games", desc: true, page: 0 };
const losses = (o) => o.games - o.wins;
const OPPONENT_COLUMNS = [
  { id: "name", label: "Opponent", key: (o) => o.name.toLowerCase(), up: true, text: true, cell: (o) => playerLink(o.name) },
  { id: "games", label: "Games", key: (o) => o.games, cell: (o) => num(o.games) },
  { id: "net", label: "Record", key: (o) => o.wins - losses(o), cell: (o) => `${num(o.wins)}–${num(losses(o))}` },
  { id: "rate", label: "Win rate", key: (o) => o.wins / o.games, cell: (o) => pct(o.wins, o.games) },
];

/** Counted here rather than on the server, because only the browser knows the reader's time zone. */
function byClock(matches, name, labels, slotOf) {
  const rows = labels.map((label) => ({ label, games: 0, wins: 0 }));
  for (const m of matches) {
    const row = rows[slotOf(utc(m.playedAt))];
    row.games++;
    if (won(m, name)) row.wins++;
  }
  return rows.filter((r) => r.games);
}
const hour = (n) => new Date(2000, 0, 1, n).toLocaleTimeString(undefined, { hour: "numeric" });
const HOURS = Array.from({ length: 24 / HOURS_PER_ROW }, (_, i) => `${hour(i * HOURS_PER_ROW)} – ${hour((i + 1) * HOURS_PER_ROW)}`);

export function opponentsCard(opponents) {
  const box = h("div");
  drawSortable(box, { columns: OPPONENT_COLUMNS, list: opponents, view, perPage: OPPONENTS_SHOWN, empty: "No matches in this range." });
  return card("Opponents", "Everyone faced in this range. Record sorts by wins minus losses, so it finds best and worst match-ups.", box);
}

export function habitCards(name, { habits }, matches) {
  const rates = (title, sub, rows, empty) => card(title, sub, winRates(rows, title, empty));
  return [
    rates("Win rate by how the last game went", "A new sitting starts after 30 minutes without a game.", habits.momentum),
    rates("Win rate by game length", "From the length the site gives for each game.", habits.lengths),
    rates("Win rate by time of day", "When the game ended, in your time zone.", byClock(matches, name, HOURS, (d) => Math.floor(d.getHours() / HOURS_PER_ROW))),
    rates("Win rate by day of the week", "In your time zone.", byClock(matches, name, DAYS, (d) => (d.getDay() + 6) % 7)),
    rates("Win rate by opponent's rating", "Compared by both players' ratings today, not on the day of the game.", habits.strength, "This needs the leaderboard, and ratings for both players."),
    habits.years.length > 1 && rates("Win rate by year", "Latest year first.", habits.years.toSorted((a, b) => b.label.localeCompare(a.label))),
  ];
}
