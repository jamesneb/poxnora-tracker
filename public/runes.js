import { h, num, pct, card, playerLink } from "./format.js";
import { drawSortable } from "./table.js";

const RUNES_SHOWN = 10;
const KINDS = [["champion", "Champions"], ["spell", "Spells"], ["relic", "Relics"], ["equipment", "Equipment"]];
const FULL_BATTLEGROUP = 30;
const COLUMNS = [
  { id: "name", label: "Rune", key: (r) => r.name.toLowerCase(), up: true, text: true, cell: (r) => r.name },
  { id: "kind", label: "Type", key: (r) => r.kind, up: true, text: true, cell: (r) => r.kind[0].toUpperCase() + r.kind.slice(1) },
  { id: "games", label: "Games", key: (r) => r.games, cell: (r) => num(r.games) },
  { id: "record", label: "Record", key: (r) => 2 * r.wins - r.games, cell: (r) => `${num(r.wins)}–${num(r.games - r.wins)}` },
  { id: "rate", label: "Win rate", key: (r) => r.wins / r.games, cell: (r) => pct(r.wins, r.games) },
];
const views = { mine: { sort: "games", desc: true, page: 0 }, theirs: { sort: "games", desc: true, page: 0 } };

/** The runes of one kind by name, with "×2" for copies. */
function runeNames(runes, kind) {
  const copies = new Map();
  runes.filter((r) => r.kind === kind).forEach((r) => copies.set(r.name, (copies.get(r.name) ?? 0) + 1));
  return [...copies].sort(([a], [b]) => a.localeCompare(b)).map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
}

const seenText = (n) => (n >= FULL_BATTLEGROUP ? `All ${num(n)} runes` : `${num(n)} ${n === 1 ? "rune" : "runes"} seen`);

function runeList(title, runes) {
  const lists = KINDS.map(([kind, label]) => [label, runeNames(runes, kind)]).filter(([, names]) => names.length);
  return h("div", { className: "runes" }, h("h3", {}, title), h("p", { className: "sub", textContent: seenText(runes.length) }),
    lists.map(([label, names]) => h("div", {}, h("h4", { textContent: label }), h("ul", {}, names.map((textContent) => h("li", { textContent }))))));
}

/** A button that opens the given battlegroups in a row of their own, under the row it sits in. */
function runesButton(lists) {
  const button = h("button", { className: "small", textContent: "Runes", "aria-expanded": "false" });
  let opened = null;
  button.onclick = () => {
    const row = button.closest("tr");
    if (opened) opened.remove();
    opened = opened ? null : h("tr", {}, h("td", { className: "groups", colSpan: row.cells.length }, h("div", { className: "groups-side" }, lists())));
    if (opened) row.after(opened);
    button.setAttribute("aria-expanded", String(opened !== null));
  };
  return button;
}

const groupTitle = (g) => [playerLink(g.name), g.factions.length ? ` · ${g.factions.join(" + ")}` : ""];
export const matchRunes = (m) =>
  m.groups?.some((g) => g.runes.length) ? runesButton(() => m.groups.map((g) => runeList(groupTitle(g), g.runes))) : "–";
export const deckRunes = (deck) => (deck.runes.length ? runesButton(() => [runeList("As last played", deck.runes)]) : "–");

function runeCard(title, sub, rows, view) {
  const box = h("div");
  drawSortable(box, { columns: COLUMNS, list: rows, view, perPage: RUNES_SHOWN, empty: "This fills in as matches are recorded." });
  return card(title, sub, box);
}

export const runeCards = ({ mine, theirs }) => [
  runeCard("Runes faced", "Win rate in matches where an opponent revealed the rune. Runes they never revealed are not known.", theirs, views.theirs),
  runeCard("Runes played", "Win rate in matches with the rune in the battlegroup.", mine, views.mine),
];
