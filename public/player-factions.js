import { h, num, pct, when, card } from "./format.js";
import { winRates } from "./chart-bars.js";
import { deckRunes, runeCards } from "./runes.js";
import { drawPaged, drawSortable } from "./table.js";

const DECKS_SHOWN = 10;
const MATCHUPS_SHOWN = 8;
const matchupView = { sort: "games", desc: true, page: 0 };
const MATCHUP_COLUMNS = [
  { id: "mine", label: "Playing", key: (r) => r.mine, up: true, text: true, cell: (r) => r.mine },
  { id: "theirs", label: "Against", key: (r) => r.theirs, up: true, text: true, cell: (r) => r.theirs },
  { id: "record", label: "Record", key: (r) => 2 * r.wins - r.games, cell: (r) => `${num(r.wins)}–${num(r.games - r.wins)}` },
  { id: "rate", label: "Win rate", key: (r) => r.wins / r.games, cell: (r) => pct(r.wins, r.games) },
  { id: "games", label: "Games", key: (r) => r.games, cell: (r) => num(r.games) },
];
const HEAD = [["Deck"], ["Factions"], ["Games", "num"], ["Record", "num"], ["Win rate", "num"], ["Battlegroup"]];
const view = { page: 0 };

const save = (name, label) =>
  fetch(`/api/players/${encodeURIComponent(name)}/decks`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(label) })
    .then((res) => (res.ok ? "" : res.json().then((b) => b.error)))
    .catch(() => "Could not reach the server, so the faction was not saved.");

function factionPicker(name, deck, choices, saved) {
  const picks = [0, 1].map((i) => {
    const none = i ? "No second faction" : "Choose a faction";
    const select = h("select", { id: `deck-${i}-${deck.deck}`, "aria-label": `${i ? "Second faction" : "Faction"} of ${deck.deck}` },
      ["", ...choices].map((value) => h("option", { value, textContent: value || none })));
    select.value = deck.factions[i] ?? "";
    return select;
  });
  const send = () => save(name, { deck: deck.deck, factions: [...new Set(picks.map((p) => p.value).filter(Boolean))] }).then(saved);
  picks.forEach((p) => p.addEventListener("change", send));
  return h("td", {}, h("div", { className: "picks" }, picks, deck.source === "guess" && deck.factions.length > 0 && h("span", { className: "muted", textContent: "guessed from its name" })));
}

const deckFactions = (name, deck, choices, saved) =>
  deck.source === "game" ? h("td", { textContent: deck.factions.join(" + ") }) : factionPicker(name, deck, choices, saved);

const waitingText = (n) => n && `${num(n)} more ${n === 1 ? "game is" : "games are"} known only by deck, until poxnora.com gives the result.`;

/** Nothing for players with no such games: the site does not say what anybody played. */
export function factionCards(name, { factions: f, waiting }, reload) {
  if (!f.since && !waiting) return [];
  const box = h("div");
  const problem = h("p", { className: "loss", role: "alert", hidden: true });
  const saved = (error) => { Object.assign(problem, { hidden: !error, textContent: error }); if (!error) reload(); };
  const draw = () => drawPaged(box, {
    list: f.decks, perPage: DECKS_SHOWN, view, words: ["Previous", "Next"], empty: "No deck names in this range.", redraw: () => draw(),
    head: HEAD.map(([textContent, className = ""]) => h("th", { textContent, className })),
    row: (deck) => h("tr", {}, h("td", { textContent: deck.deck }), deckFactions(name, deck, f.choices, saved),
      [num(deck.games), `${deck.wins}–${deck.games - deck.wins}`, pct(deck.wins, deck.games)].map((textContent) => h("td", { className: "num", textContent })), h("td", {}, deckRunes(deck))),
  });
  draw();
  const matchups = h("div");
  const later = "This fills in as matches are played while the fetcher is listening.";
  drawSortable(matchups, { columns: MATCHUP_COLUMNS, list: f.matchups, view: matchupView, perPage: MATCHUPS_SHOWN, empty: later });
  return [
    card("Win rate by faction played", [f.since && `From games played on the fetcher's computer since ${when(f.since)}. A split deck counts for both factions.`, waitingText(waiting)].filter(Boolean).join(" "), winRates(f.played, "Win rate by faction played", later)),
    card("Win rate against each faction", "What opponents played, read from the game as each match ends.", winRates(f.faced, "Win rate against each faction", later)),
    card("Faction match-ups", "Record sorts by wins minus losses. Split decks count once for each faction.", matchups),
    f.decks.length > 0 && card("Decks", "Where the game has not said which factions a deck uses, they are guessed from its name and can be changed here.", box, problem),
    f.runes.theirs.length + f.runes.mine.length > 0 && runeCards(f.runes),
  ].flat();
}
