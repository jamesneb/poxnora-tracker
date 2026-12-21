import { h, num } from "./format.js";
import { board } from "./match-board.js";
import { theirBank } from "./match-nora.js";
import { actionLine } from "./match-log.js";
import { isEmptyStart, turnSummary, unitsIn } from "./match-lines.js";
import { many, nameOf, section } from "./match-ui.js";

const fact = (value, label) => h("div", { className: "fact" }, h("b", { textContent: value }), h("span", { textContent: label }));

export function turns(m, ctx) {
  if (!m.turns.length) return h("p", { className: "empty", textContent: "The first turn has not started yet." });
  const last = m.turns.length;
  const n = Math.min(last, ctx.view.turn ?? (m.over ? 1 : last));
  const t = m.turns[n - 1];
  const s = turnSummary(m, t);
  const shown = s.actions.filter((a) => !isEmptyStart(a) && (ctx.view.unit === null || unitsIn(a).has(ctx.view.unit)));
  const go = (turn) => ctx.focus({ turn, unit: ctx.view.unit });
  const stepper = h("div", { className: "stepper" },
    h("button", { type: "button", id: "turn-back", textContent: "← Previous", disabled: n === 1, onclick: () => go(n - 1) }),
    h("input", { type: "range", id: "turn-range", min: 1, max: last, value: n, "aria-label": "Turn", oninput: (e) => go(Number(e.target.value)) }),
    h("button", { type: "button", id: "turn-next", textContent: "Next →", disabled: n === last, onclick: () => go(n + 1) }));
  const facts = h("div", { className: "facts" },
    fact(num(s.dealt[t.side]), "damage dealt"), fact(num(s.kills.length), s.kills.length === 1 ? "death" : "deaths"), fact(num(s.ap), "AP used"), fact(num(t.unspentAp), "AP left over"),
    t.side === 0 && fact(num(t.bankEnd), "nora left"), t.side === 1 && theirBank(m, t) !== null && fact(`about ${num(theirBank(m, t))}`, "nora left (estimate)"), fact(`${t.seconds} s`, "long"));
  const idle = t.side === 0 && t.idle.length > 0 && h("p", { className: "muted", textContent: `Did nothing: ${t.idle.map(ctx.name).join(", ")}` });
  const ready = t.ready.length > 0 && h("p", { className: "muted", textContent: `Nothing was deployed, with ${t.ready.map((r) => `${r.name} (${r.cost})`).join(", ")} ready.` });
  return h("div", { className: "stack" },
    h("div", { className: "card" }, h("h2", { textContent: `Turn ${n} of ${last}: ${nameOf(m, t.side)}` }), stepper, facts, idle, ready),
    board(m, ctx, t, shown),
    section("What happened", many(shown.length, "action"), shown.length ? h("div", { className: "log" }, shown.map((a) => actionLine(a, ctx))) : h("p", { className: "empty", textContent: ctx.view.unit === null ? "Nothing yet." : `${ctx.name(ctx.view.unit)} was not involved in this turn.` })));
}
