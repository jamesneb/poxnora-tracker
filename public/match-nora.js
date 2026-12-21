import { h, num, signed } from "./format.js";
import { many, nameOf, section } from "./match-ui.js";
import { tableView } from "./table.js";

const LEFT_OUT = "Only cards they keep hidden stay out of it, and traps count once they go off.";
const isBot = (m) => /^Bot\d+$/.test(nameOf(m, 1));
const unseen = (m, l) => l.unseen > 0 && `They paid for ${num(l.unseen)} more nora than the board shows them earning, so they had at least that much from somewhere unseen${isBot(m) ? ": the game gives bots extra nora each turn that never appears in the log" : ", such as a hidden card"}.`;
const uncounted = (l) => l.unknown.length > 0 && `These fired but their nora cannot be worked out from what the game shows: ${l.unknown.map((u) => `${u.name}${u.times > 1 ? ` (${u.times} times)` : ""}`).join(", ")}.`;
const byWhy = (l) => [...l.changes.reduce((m, c) => m.set(c.why, (m.get(c.why) ?? 0) + c.amount), new Map())].filter(([, n]) => n !== 0);

export const theirBank = (m, t) => m.nora?.[1].turns[t.n - 1]?.bank ?? null;

function selfCheck(m) {
  const last = m.turns.at(-1);
  const mine = m.nora[0].turns.at(-1);
  if (!last || !mine) return null;
  const off = mine.bank - last.bankEnd;
  return off === 0 ? "Worked out the same way for you, it matches your real bank exactly." : `Worked out the same way for you, it is ${signed(off)} against your real bank. Hidden cards and the last unfinished turn account for differences.`;
}

export function noraNow(m) {
  if (!m.nora) return section("Their nora", "", h("p", { className: "muted", textContent: m.partial ? "Recording began after the match started, so their starting nora is not known." : "Their nora shows once the first turn begins." }));
  const them = m.nora[1];
  const spent = them.spends.reduce((n, s) => n + s.cost, 0);
  const went = m.first === 1 ? "went first, so started with" : "went second, so started with";
  return section("Their nora", "",
    h("div", { className: "facts" }, h("div", { className: "fact" }, h("b", { textContent: `about ${num(them.bank)}` }), h("span", { textContent: m.over ? "left at the end" : "in their bank now" })),
      h("div", { className: "fact" }, h("b", { textContent: num(spent) }), h("span", { textContent: `spent on ${many(them.spends.length, "card")} you saw` }))),
    h("p", { className: "sub", textContent: `${nameOf(m, 1)} ${went} ${them.start}. Each of their turns adds 45 from the shrine (25 once it becomes an avatar) and 12 for each font they held as it began. Nora globes, abilities, relics and spells that make, take or save nora are added as they happen, and discounts such as Camaraderie are taken off what their cards cost.` }),
    byWhy(them).length > 0 && h("p", { className: "muted", textContent: `From abilities and cards: ${byWhy(them).map(([why, n]) => `${why} ${signed(n)}`).join(", ")}.` }),
    h("p", { className: "muted", textContent: [unseen(m, them), LEFT_OUT, uncounted(them), selfCheck(m)].filter(Boolean).join(" ") }));
}

export function noraLedger(m, ctx) {
  if (!m.nora) return null;
  const them = m.nora[1];
  const rows = them.turns.filter((r) => r.income || r.spent || r.globes || r.abilities);
  const spends = (turn) => them.spends.filter((s) => s.turn === turn).map((s) => `${s.name} (${s.cost}${s.saved ? `, ${s.saved} off` : ""})`).join(", ");
  const why = (turn) => them.changes.filter((c) => c.turn === turn).map((c) => `${c.why} ${signed(c.amount)}`).join(", ");
  const gap = (r) => r.unseen > 0 ? `at least ${r.unseen} unseen` : "";
  const body = rows.map((r) => h("tr", {},
    h("td", {}, h("button", { className: "link", textContent: r.turn, onclick: () => ctx.focus({ turn: r.turn }, "turns") })),
    h("td", { className: "num", textContent: r.income ? `+${r.income}` : "–" }), h("td", { className: "num", textContent: r.globes ? `+${r.globes}` : "–" }),
    h("td", { className: "num", textContent: r.abilities ? signed(r.abilities) : "–" }), h("td", { className: "num", textContent: r.spent ? `−${r.spent}` : "–" }),
    h("td", { className: "wrap", textContent: [spends(r.turn), why(r.turn), gap(r)].filter(Boolean).join("; ") }), h("td", { className: "num", textContent: num(r.bank) })));
  return section(`${nameOf(m, 1)}'s nora, turn by turn`, `Worked out from everything that reached the board. ${LEFT_OUT}`,
    h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Turn", "Shrine and fonts", "Globes", "Abilities", "Spent", "What", "Bank"].map((t, i) => h("th", { textContent: t, className: i && i !== 5 ? "num" : "" })))), h("tbody", {}, body))),
    tableView(["Turn", "Income", "Globes", "Abilities", "Spent", "Unseen", "Bank"], rows.map((r) => [r.turn, r.income, r.globes, r.abilities, r.spent, r.unseen, r.bank])));
}
