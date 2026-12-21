import { h, signed, when, won, opponents, playerLink } from "./format.js";
import { matchRunes } from "./runes.js";
import { drawPaged } from "./table.js";

const PER_PAGE = 50;
const view = { page: 0, q: "", kind: "all" };
const KINDS = [["all", "All games"], ["ranked", "Ranked only"], ["unranked", "Unranked only"]];
const tone = (r) => (r > 0 ? "win" : r < 0 ? "loss" : "");
const HEAD = [["Result"], ["Opponent"], ["Map"], ["Type"], ["Rating", "num"], ["Played"], ["Length", "num"]];
const PLAYED = [["Played with"], ["Against"], ["Battlegroups"]];
const playedWith = (m) => [m.mine?.join(" + "), m.deck && `(${m.deck})`].filter(Boolean).join(" ") || "–";

const matchRow = (name, known) => (m) => {
  const w = won(m, name);
  return h("tr", {},
    h("td", { className: w ? "win" : "loss", textContent: w ? "Win" : "Loss" }),
    h("td", {}, opponents(m, name).flatMap((o, i) => (i ? [", ", playerLink(o)] : [playerLink(o)]))),
    h("td", { textContent: m.map || "–" }),
    h("td", { textContent: `${m.type}${m.unlisted ? " · not on the site yet" : m.ranked ? "" : " · unranked"}` }),
    h("td", { className: `num ${tone(m.ratingChange)}`, textContent: m.ratingChange === null ? "–" : signed(m.ratingChange) }),
    h("td", { textContent: when(m.playedAt) }),
    h("td", { className: "num", textContent: m.durationMinutes === null ? "–" : `${m.durationMinutes}m` }),
    known && h("td", { textContent: playedWith(m) }),
    known && h("td", { textContent: m.theirs?.join(" + ") ?? "–" }),
    known && h("td", {}, matchRunes(m)));
};

function drawMatches(box, name, matches) {
  const known = matches.some((m) => m.deck || m.mine || m.theirs);
  const q = view.q.trim().toLowerCase();
  const fits = (m) => (view.kind === "all" || (!m.unlisted && (view.kind === "ranked") === m.ranked))
    && (m.map.toLowerCase().includes(q) || [m.deck, ...(m.mine ?? []), ...(m.theirs ?? []), ...(m.groups ?? []).flatMap((g) => g.runes.map((r) => r.name))].some((t) => t?.toLowerCase().includes(q)) || opponents(m, name).some((o) => o.toLowerCase().includes(q)));
  drawPaged(box, {
    list: matches.filter(fits), perPage: PER_PAGE, view, words: ["Newer", "Older"], row: matchRow(name, known),
    head: [...HEAD, ...(known ? PLAYED : [])].map(([textContent, className = ""]) => h("th", { textContent, className })),
    empty: matches.length ? "No matches fit the filter." : "No matches in this range.",
    redraw: () => drawMatches(box, name, matches),
  });
}

export function matchList(name, matches) {
  const box = h("div");
  const draw = (change) => { Object.assign(view, change, { page: 0 }); drawMatches(box, name, matches); };
  const search = h("input", { id: "match-filter", placeholder: "Filter by opponent, map or rune", value: view.q, "aria-label": "Filter matches by opponent, map, deck, faction or rune" });
  const kind = h("select", { id: "match-kind", "aria-label": "Ranked or unranked" }, KINDS.map(([value, textContent]) => h("option", { value, textContent })));
  kind.value = view.kind;
  search.addEventListener("input", () => draw({ q: search.value }));
  kind.addEventListener("change", () => draw({ kind: kind.value }));
  drawMatches(box, name, matches);
  return [h("h2", { textContent: "Matches" }), h("div", { className: "filters" }, search, kind), box];
}

