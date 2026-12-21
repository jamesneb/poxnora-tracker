import { h, num } from "./format.js";
import { dot, many, sum, tipped } from "./match-ui.js";

const VERBS = { attack: "attacked", ability: "used", deploy: "arrived", move: "moved", equip: "equipped" };
export const GROUPS = [["attack", "Attacks"], ["ability", "Abilities"], ["move", "Movement"], ["cards", "Deploys, spells and equipment"], ["effects", "Effects"]];
export const groupOf = (a) => (a.kind === "deploy" || a.kind === "spell" || a.kind === "equip" ? "cards" : a.kind === "start" ? "effects" : a.kind);
export const unitsIn = (a) => new Set([a.actor, a.target, ...a.hits.flatMap((x) => [x.from, x.to]), ...a.heals.flatMap((x) => [x.from, x.to]), ...a.kills.flatMap((x) => [x.victim, x.by]), ...a.notes.map((n) => n.unit)].filter((u) => u !== null));
export const isEmptyStart = (a) => a.kind === "start" && !a.lines.length && !a.nora;

export function sentence(a, name) {
  if (a.kind === "start") return "";
  if (a.kind === "effects") return a.lines.length === 1 ? a.lines[0] : "";
  if (a.kind === "spell") return `cast ${a.name}`;
  if (a.kind === "move") return `moved ${many(a.steps, "square")}`;
  if (a.kind === "attack") return a.target === null ? `used ${a.name}` : `attacked ${name(a.target)}${a.name.startsWith("Attack") ? "" : ` with ${a.name}`}`;
  if (a.kind === "equip") return `was given ${a.name}`;
  if (a.kind === "deploy") return VERBS.deploy;
  return `${VERBS[a.kind]} ${a.name}`;
}

const hitBadge = (x, a, name) => {
  const direct = x.from === a.actor && x.to === a.target;
  const badge = h("span", { className: "badge", tabIndex: 0, textContent: `${direct ? "" : `${name(x.to)} `}−${num(x.amount)}` });
  return tipped(badge, [`${name(x.to)} took ${x.amount} ${x.type}`, `From ${x.label}`, `${x.hp} health left`, x.overkill > 0 && `${x.overkill} more than needed`]);
};

export function badges(a, name) {
  return [
    a.result === "crit" && h("span", { className: "badge crit", textContent: "Critical" }),
    a.result === "miss" && h("span", { className: "badge", textContent: "Missed" }),
    ...a.hits.map((x) => hitBadge(x, a, name)),
    ...a.kills.map((k) => h("span", { className: "badge kill", textContent: `✕ ${name(k.victim)} died` })),
    ...a.heals.map((x) => h("span", { className: "badge", textContent: `${name(x.to)} +${num(x.amount)} health` })),
    a.nora > 0 && h("span", { className: "badge", textContent: `You gained ${num(a.nora)} nora` }),
    a.cost > 0 && h("span", { className: "badge", textContent: `Cost ${num(a.cost)} nora` }),
  ].filter(Boolean);
}

export const actorOf = (a, m, name) => (a.actor !== null ? name(a.actor) : a.kind === "spell" ? m.players.find((p) => p.side === a.side)?.name ?? "" : a.kind === "start" ? "Turn begins" : a.turn === 0 ? "Match begins" : a.lines.length ? "Effects" : "Income");

export function actionRow(a, ctx) {
  const { m, name } = ctx;
  const who = actorOf(a, m, name);
  return [
    h("span", { className: "actor" }, dot(a.kind === "effects" && a.actor === null ? null : a.side),
      a.actor === null ? who : h("button", { className: "link", textContent: who, onclick: (e) => { e.preventDefault(); ctx.focus({ unit: a.actor, turn: ctx.view.turn }); } })),
    h("span", { className: "what" }, sentence(a, name) && h("span", { textContent: sentence(a, name) }), ...badges(a, name)),
    h("span", { className: "cost", textContent: a.ap ? `${a.ap} AP` : "" }),
  ];
}

export function turnSummary(m, t) {
  const actions = m.actions.filter((a) => a.turn === t.n);
  const sides = new Map(m.units.map((u) => [u.id, u.side]));
  const hits = actions.flatMap((a) => a.hits);
  const dealt = (side) => sum(hits.filter((x) => x.side === side && sides.get(x.to) !== side), (x) => x.amount);
  return { actions, dealt: [dealt(0), dealt(1)], kills: actions.flatMap((a) => a.kills), ap: sum(actions, (a) => a.ap) };
}
