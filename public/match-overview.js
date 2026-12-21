import { h, num, pct, signed } from "./format.js";
import { findingCard } from "./match-improve.js";
import { turnSummary } from "./match-lines.js";
import { noraLedger, noraNow, theirBank } from "./match-nora.js";
import { lifelines } from "./match-timeline.js";
import { choices, nameOf, section, sideLegend, sum, tipped } from "./match-ui.js";
import { barList } from "./chart-bars.js";
import { tableView } from "./table.js";

const DUEL = [
  ["Kills", (t) => t.kills], ["Nora destroyed", (t) => t.killValue], ["Damage dealt", (t) => t.damage], ["Healing", (t) => t.healing],
  ["Champions played", (t) => t.deployed], ["Nora spent", (t) => t.noraSpent], ["Available AP used", (t) => (t.gained ? Math.min(1, (t.moved + t.attacked + t.ability) / t.gained) : 0), (n) => pct(n, 1)],
  ["Nora globes", (t) => t.globes], ["Font turns held", (t) => t.fontTurns], ["Shrine health", (t) => t.shrineHp],
];

const duel = (m) => h("div", { className: "duel" }, DUEL.map(([label, of, text = num]) => {
  const [a, b] = m.totals.map(of);
  const top = Math.max(a, b) || 1;
  const bar = (n, side) => h("span", { className: `bar ${side}` }, n > 0 && h("i", { style: `width:${(n / top) * 100}%` }));
  return h("div", { className: "row" }, h("b", { textContent: text(a) }), bar(a, "me"), h("span", { className: "label", textContent: label }), bar(b, "them"), h("b", { textContent: text(b) }));
}));

const played = (m, t, side) => sum(m.units.filter((u) => u.turn === t.n && u.side === side && !u.summoned), (u) => u.cost)
  + sum(m.actions.filter((a) => a.turn === t.n && a.side === side && (a.kind === "spell" || a.kind === "equip")), (a) => a.cost);

const VIEWS = {
  lead: { label: "Board value lead", sub: "Nora cost of your champions and relics in play, minus theirs, at the end of each turn. Blue means you are ahead.", up: (m, t) => Math.max(0, t.value[0] - t.value[1]), down: (m, t) => Math.max(0, t.value[1] - t.value[0]), tip: (m, t) => [`${signed(t.value[0] - t.value[1])} nora`, `You ${num(t.value[0])}, them ${num(t.value[1])}`] },
  damage: { label: "Damage", sub: "Damage to the other side each turn: yours above the line, theirs below.", up: (m, t) => turnSummary(m, t).dealt[0], down: (m, t) => turnSummary(m, t).dealt[1], tip: (m, t) => { const d = turnSummary(m, t).dealt; return [`You ${num(d[0])}, them ${num(d[1])}`]; } },
  spent: { label: "Nora spent", sub: "The cost of champions, relics, spells and equipment played each turn: yours above the line, theirs below.", up: (m, t) => played(m, t, 0), down: (m, t) => played(m, t, 1), tip: (m, t) => [`You ${num(played(m, t, 0))}, them ${num(played(m, t, 1))}`] },
  banks: { label: "Both banks", sub: "Nora in each bank when every turn ended: yours above the line as the game reports it, theirs below as estimated.", up: (m, t) => t.bankEnd, down: (m, t) => theirBank(m, t) ?? 0, tip: (m, t) => [`You ${num(t.bankEnd)}, them about ${num(theirBank(m, t) ?? 0)}`] },
  bank: { label: "Your unspent nora", sub: "What was still in your bank when each turn ended. Tall columns are champions you could have had in play.", up: (m, t) => t.bankEnd, tip: (m, t) => [`${num(t.bankEnd)} nora`, t.ready.length ? `${t.ready[0].name} (${t.ready[0].cost}) was ready` : ""] },
};

function momentum(m, ctx) {
  const view = VIEWS[ctx.view.chart];
  const rows = m.turns.map((t) => ({ t, up: view.up(m, t), down: view.down?.(m, t) ?? 0 }));
  const top = Math.max(1, ...rows.flatMap((r) => [r.up, r.down]));
  const bar = (n, side) => n > 0 && h("i", { className: `fill ${side}`, style: `height:${Math.max(2, (n / top) * 100)}%` });
  const plot = h("div", { className: `plot ${view.down ? "" : "up"}` }, rows.map(({ t, up, down }) => {
    const [first, ...rest] = view.tip(m, t);
    return tipped(h("button", { type: "button", "aria-pressed": String(ctx.view.turn === t.n), "aria-label": `Turn ${t.n}: ${first}`, onclick: () => ctx.focus({ turn: t.n }) },
      h("span", { className: "half" }, bar(up, "me")), view.down && h("span", { className: "half low" }, bar(down, "them")), h("small", { textContent: t.n })), [first, ...rest, `Turn ${t.n}, ${nameOf(m, t.side)}`]);
  }));
  return section("How the match went", view.sub, choices("Chart", Object.entries(VIEWS).map(([id, v]) => [id, v.label]), ctx.view.chart, (chart) => ctx.set({ chart })),
    h("div", { className: "scroll" }, plot), view.down && sideLegend(m),
    tableView(["Turn", "You", ...(view.down ? ["Them"] : [])], rows.map((r) => [r.t.n, num(r.up), ...(view.down ? [num(r.down)] : [])])));
}

function swings(m, ctx) {
  if (!m.swings.length) return null;
  return section("Turning points", "The turns that moved the board value most.", h("ul", { className: "evidence" }, m.swings.map((s) =>
    h("li", {}, h("button", { type: "button", onclick: () => ctx.focus({ turn: s.turn }, "turns") }, h("b", { textContent: `Turn ${s.turn}` }), `${signed(s.change)} nora for you. ${s.text}`)))));
}

function cards(m, ctx) {
  const played = m.actions.filter((a) => a.kind === "spell" || a.kind === "equip");
  if (!played.length) return null;
  const result = (a) => {
    const parts = [a.hits.length && `${sum(a.hits, (x) => x.amount)} damage`, a.kills.length && `${a.kills.map((k) => ctx.name(k.victim)).join(", ")} died`, a.actor !== null && `on ${ctx.name(a.actor)}`, a.notes.length && a.notes.map((n) => n.text).join(" ")];
    return parts.filter(Boolean).join(", ") || "No direct damage";
  };
  return section("Spells and equipment", "", h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Turn", "Player", "Card", "Nora", "Result"].map((t) => h("th", { textContent: t })))),
    h("tbody", {}, played.map((a) => h("tr", {}, h("td", {}, h("button", { className: "link", textContent: a.turn, onclick: () => ctx.focus({ turn: a.turn }, "log") })), h("td", { textContent: nameOf(m, a.side) }), h("td", { textContent: a.name }), h("td", { textContent: a.cost || "–" }), h("td", { className: "wrap", textContent: result(a) })))))));
}

const income = (m) => section("Where your nora came from", "Your own income, as the game reports it.",
  barList({ rows: m.income.toSorted((a, b) => b.amount - a.amount).map((i) => ({ name: i.source, value: i.amount, text: num(i.amount) })), describe: "Nora by source", empty: "No nora yet." }));

export function overview(m, ctx) {
  const best = m.coach.filter((f) => f.tone === "fix").slice(0, 3);
  return h("div", { className: "stack" },
    h("div", { className: "two" }, section("Side by side", "", sideLegend(m), duel(m)), momentum(m, ctx)),
    best.length > 0 && h("div", {}, h("h2", { textContent: "Biggest things to improve" }), h("div", { className: "findings" }, best.map((f) => findingCard(f, ctx, 2)))),
    h("div", { className: "two" }, noraNow(m), income(m)), lifelines(m, ctx), swings(m, ctx), cards(m, ctx), noraLedger(m, ctx));
}
