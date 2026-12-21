import { barList } from "./chart-bars.js";
import { h, num, pct } from "./format.js";
import { drawSortable } from "./table.js";
import { apBar, apLegend, choices, dot, nameOf, one, section, sum } from "./match-ui.js";

const used = (u) => u.moved + u.attacked + u.ability;
const per = (a, b) => (b > 0 ? a / b : -1);
const text = (n, show = one) => (n < 0 ? "–" : show(n));
const two = (n) => n.toFixed(2);

const columns = (ctx) => [
  { id: "order", label: "#", key: (u) => u.order, cell: (u) => u.place, up: true },
  { id: "name", label: "Champion", key: (u) => u.name, text: true, up: true, cell: (u) => h("button", { className: "link", onclick: () => ctx.focus({ unit: u.id }) }, dot(u.side), ctx.name(u.id)) },
  { id: "turn", label: "Arrived", key: (u) => u.turn, cell: (u) => `T${u.turn}`, up: true },
  { id: "died", label: "Died", key: (u) => u.died ?? Infinity, cell: (u) => (u.died === null ? "–" : `T${u.died}`), up: true },
  { id: "cost", label: "Nora", key: (u) => u.cost, cell: (u) => (u.summoned ? "free" : num(u.cost)) },
  { id: "dealt", label: "Damage", key: (u) => u.dealt, cell: (u) => num(u.dealt) },
  { id: "kills", label: "Kills", key: (u) => u.kills, cell: (u) => num(u.kills) },
  { id: "value", label: "Nora destroyed", key: (u) => u.killValue, cell: (u) => num(u.killValue) },
  { id: "taken", label: "Taken", key: (u) => u.taken, cell: (u) => num(u.taken) },
  { id: "healing", label: "Healing", key: (u) => u.healing, cell: (u) => num(u.healing) },
  { id: "ap", label: "AP used", key: used, cell: (u) => num(used(u)) },
  { id: "moving", label: "Moving", key: (u) => per(u.moved, used(u)), cell: (u) => pct(u.moved, used(u)) },
  { id: "split", label: "AP split", key: (u) => per(u.attacked, used(u)), text: true, cell: (u) => apBar(u) },
  { id: "perAp", label: "Damage per AP", key: (u) => per(u.dealt, used(u)), cell: (u) => text(per(u.dealt, used(u))) },
  { id: "perNora", label: "Damage per nora", key: (u) => (u.summoned ? -1 : per(u.dealt, u.cost)), cell: (u) => text(u.summoned ? -1 : per(u.dealt, u.cost), two) },
  { id: "first", label: "First damage", key: (u) => u.firstDamage ?? Infinity, cell: (u) => (u.firstDamage === null ? "–" : `T${u.firstDamage}`), up: true },
  { id: "capped", label: "AP wasted", key: (u) => u.capped, cell: (u) => num(u.capped) },
];

function detail(m, ctx, u) {
  const hits = m.actions.flatMap((a) => a.hits);
  const tally = (list, key, amount) => [...list.reduce((all, x) => all.set(key(x), (all.get(key(x)) ?? 0) + amount(x)), new Map())].sort((a, b) => b[1] - a[1]);
  const bars = (rows, describe, empty) => barList({ rows: rows.map(([name, value]) => ({ name, value, text: num(value) })), describe, empty });
  const uses = u.uses.filter((x) => x.mode !== "passive").toSorted((a, b) => b.chosen - a.chosen);
  const passives = u.uses.filter((x) => x.mode === "passive").toSorted((a, b) => b.triggered - a.triggered);
  const facts = [
    [num(u.dealt), "damage"], [num(u.kills), "kills"], [num(u.taken), "taken"], [num(u.steps), "squares walked"], [one(used(u) ? u.steps / used(u) : 0), "squares per AP"], [num(u.attacks), "attacks"],
    [`${num(u.crits)} / ${num(u.misses)}`, "criticals / misses"], [num(u.overkill), "overkill"], [num(u.friendly), "hit own side"], [num(u.globes), "globes taken"], [`${num(u.idle)} of ${num(u.turns)}`, "turns idle"],
  ];
  const block = (title, body) => h("div", {}, h("h3", { textContent: title }), body);
  return section(ctx.name(u.id), `${nameOf(m, u.side)}. Arrived on turn ${u.turn}${u.died === null ? "" : `, died on turn ${u.died}`}.`,
    h("div", { className: "facts" }, facts.map(([value, label]) => h("div", { className: "fact" }, h("b", { textContent: value }), h("span", { textContent: label })))),
    h("button", { type: "button", textContent: "See everything it did in the log", onclick: () => ctx.focus({ unit: u.id }, "log") }),
    h("div", { className: "three" },
      block("Who it damaged", bars(tally(hits.filter((x) => x.from === u.id), (x) => ctx.name(x.to), (x) => x.amount), "Damage by target", "Nobody.")),
      block("What damaged it", bars(tally(hits.filter((x) => x.to === u.id), (x) => (x.from === null ? x.label : ctx.name(x.from)), (x) => x.amount), "Damage by source", "Nothing.")),
      block("Abilities used", uses.length ? h("div", {}, bars(uses.map((x) => [x.name, x.chosen]), "Times used", ""), passives.length > 0 && h("p", { className: "muted" }, `Passive: ${passives.map((x) => (x.triggered ? `${x.name} (${x.triggered}×)` : x.name)).join(", ")}`)) : h("p", { className: "empty", textContent: "None." }))));
}

function matrix(m, ctx) {
  const side = Number(ctx.view.hitter);
  const sides = new Map(m.units.map((u) => [u.id, u.side]));
  const sums = new Map();
  for (const x of m.actions.flatMap((a) => a.hits)) if (x.side === side && x.from !== null && sides.get(x.to) !== side) sums.set(`${x.from}:${x.to}`, (sums.get(`${x.from}:${x.to}`) ?? 0) + x.amount);
  const pick = (i) => m.units.filter((u) => [...sums.keys()].some((k) => Number(k.split(":")[i]) === u.id));
  const [from, to] = [pick(0), pick(1)];
  const top = Math.max(1, ...sums.values());
  const cell = (n) => h("td", { textContent: n ? num(n) : "", style: n ? `background:color-mix(in srgb, var(${side ? "--them" : "--me"}) ${Math.round(12 + (n / top) * 48)}%, var(--surface))` : "" });
  const table = h("table", { className: "matrix" }, h("thead", {}, h("tr", {}, h("th", { textContent: "Attacker" }), to.map((u) => h("th", { textContent: ctx.name(u.id) })), h("th", { textContent: "Total" }))),
    h("tbody", {}, from.map((f) => h("tr", {}, h("th", { textContent: ctx.name(f.id) }), to.map((t) => cell(sums.get(`${f.id}:${t.id}`) ?? 0)), h("td", {}, h("b", { textContent: num(sum(to, (t) => sums.get(`${f.id}:${t.id}`) ?? 0)) }))))));
  return section("Who hit whom", "Damage by attacker and target. Stronger colour means more.", choices("Attacking side", [["0", nameOf(m, 0)], ["1", nameOf(m, 1)]], ctx.view.hitter, (hitter) => ctx.set({ hitter })),
    from.length ? h("div", { className: "scroll" }, table) : h("p", { className: "empty", textContent: "No damage yet." }));
}

function types(m, side) {
  const sides = new Map(m.units.map((u) => [u.id, u.side]));
  const all = new Map();
  for (const x of m.actions.flatMap((a) => a.hits)) if (x.side === side && sides.get(x.to) !== side) all.set(x.type, (all.get(x.type) ?? 0) + x.amount);
  const total = sum([...all.values()], (n) => n);
  const rows = [...all].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name: name[0].toUpperCase() + name.slice(1), value, text: `${num(value)} · ${pct(value, total)}` }));
  return section(`Damage types: ${nameOf(m, side)}`, "", h("div", { className: side ? "theirs" : "" }, barList({ rows, describe: "Damage by type", empty: "No damage yet." })));
}

export function champions(m, ctx) {
  const fighters = [0, 1].flatMap((side) => m.units.filter((u) => u.kind === "champion" && u.side === side).map((u, i) => ({ ...u, place: i + 1 })));
  const list = fighters.filter((u) => ctx.view.roster === "both" || u.side === Number(ctx.view.roster));
  const box = h("div");
  drawSortable(box, { columns: columns(ctx), list, view: ctx.view.table, perPage: 60, empty: "No champions yet." });
  const picked = m.units.find((u) => u.id === ctx.view.unit);
  return h("div", { className: "stack" }, picked && detail(m, ctx, picked),
    section("Scorecard", "# is the order each side deployed in. Select a heading to sort, or a champion to look closer.", choices("Side", [["0", nameOf(m, 0)], ["1", nameOf(m, 1)], ["both", "Both"]], ctx.view.roster, (roster) => ctx.set({ roster })), box, apLegend()),
    matrix(m, ctx), h("div", { className: "two" }, types(m, 0), types(m, 1)));
}
