import { h, num } from "./format.js";
import { actionRow, actorOf, GROUPS, groupOf, isEmptyStart, sentence, turnSummary, unitsIn } from "./match-lines.js";
import { choice, choices, dot, many, nameOf } from "./match-ui.js";

export function actionLine(a, ctx) {
  const row = actionRow(a, ctx);
  if (!a.lines.length) return h("div", { className: "line" }, row);
  const node = h("details", { className: "line", open: ctx.view.open.has(a.i) }, h("summary", {}, row), h("ul", { className: "raw" }, a.lines.map((t) => h("li", { textContent: t }))));
  node.addEventListener("toggle", () => ctx.view.open[node.open ? "add" : "delete"](a.i));
  return node;
}

const textOf = (a, ctx) => [actorOf(a, ctx.m, ctx.name), sentence(a, ctx.name), ...[...unitsIn(a)].map(ctx.name), ...a.lines].join(" ").toLowerCase();

function matching(m, ctx) {
  const { view } = ctx;
  const words = view.search.toLowerCase().split(/\s+/).filter(Boolean);
  return m.actions.filter((a) => !isEmptyStart(a) && view.kinds.has(groupOf(a)) && (view.side === "both" || a.side === Number(view.side))
    && (view.turn === null || a.turn === view.turn) && (view.unit === null || unitsIn(a).has(view.unit)) && words.every((w) => textOf(a, ctx).includes(w)));
}

function turnBlock(m, ctx, n, actions) {
  const t = m.turns[n - 1];
  const s = t && turnSummary(m, t);
  const head = h("h3", {}, dot(t?.side), t ? `Turn ${n} · ${nameOf(m, t.side)}` : "Before the first turn",
    s && h("small", { textContent: [s.dealt[t.side] > 0 && `${num(s.dealt[t.side])} damage`, s.kills.length > 0 && many(s.kills.length, "death"), s.ap > 0 && `${s.ap} AP`].filter(Boolean).join(" · ") }));
  const body = ctx.view.words === "game"
    ? h("ul", { className: "raw whole" }, actions.flatMap((a) => a.lines).map((line) => h("li", { textContent: line })))
    : actions.map((a) => actionLine(a, ctx));
  return h("section", { className: "turn" }, head, body);
}

export function log(m, ctx) {
  const { view } = ctx;
  const newest = view.newest ?? !m.over;
  const found = matching(m, ctx).filter((a) => view.words !== "game" || a.lines.length);
  const order = [...new Set(found.map((a) => a.turn))];
  if (newest) order.reverse();
  const blocks = order.map((n) => { const list = found.filter((a) => a.turn === n); return turnBlock(m, ctx, n, newest ? list.reverse() : list); });
  const toggle = (id) => { const kinds = new Set(view.kinds); if (!kinds.delete(id)) kinds.add(id); ctx.set({ kinds }); };
  const all = { search: "", side: "both", kinds: new Set(GROUPS.map(([id]) => id)), turn: null, unit: null };
  return h("div", { className: "card logcard" },
    h("div", { className: "filters" },
      h("input", { type: "search", id: "log-search", placeholder: "Search champions, abilities, effects…", "aria-label": "Search the log", value: view.search, oninput: (e) => ctx.set({ search: e.target.value }) }),
      GROUPS.map(([id, label]) => choice(label, view.kinds.has(id), () => toggle(id)))),
    h("div", { className: "logopts" },
      choices("Player", [["both", "Both players"], ["0", nameOf(m, 0)], ["1", nameOf(m, 1)]], view.side, (side) => ctx.set({ side })),
      choices("Wording", [["short", "One line per action"], ["game", "Game's own wording"]], view.words, (words) => ctx.set({ words })),
      choices("Order", [[true, "Newest first"], [false, "Oldest first"]], newest, (value) => ctx.set({ newest: value }))),
    h("p", { className: "sub", "aria-live": "polite", textContent: view.words === "game" ? many(found.reduce((n, a) => n + a.lines.length, 0), "line") : `${many(found.length, "action")}. Select a line to see everything the game said about it.` }),
    blocks.length ? h("div", { className: "log" }, blocks) : h("div", { className: "empty" }, h("p", { textContent: "Nothing matches these filters." }), h("button", { type: "button", textContent: "Clear filters", onclick: () => ctx.set(all) })));
}
