import { h } from "./format.js";
import { dot, many, nameOf, section, tipped } from "./match-ui.js";

const heat = (n, top) => (n ? 30 + (n / top) * 70 : 12);

export function lifelines(m, ctx) {
  const dealt = new Map();
  const killed = new Map();
  const sides = new Map(m.units.map((u) => [u.id, u.side]));
  for (const a of m.actions) {
    for (const x of a.hits) if (x.from !== null && sides.get(x.to) !== x.side) dealt.set(`${x.from}:${x.turn}`, (dealt.get(`${x.from}:${x.turn}`) ?? 0) + x.amount);
    for (const k of a.kills) if (k.by !== null) killed.set(`${k.by}:${k.turn}`, [...(killed.get(`${k.by}:${k.turn}`) ?? []), ctx.name(k.victim)]);
  }
  const top = Math.max(1, ...dealt.values());
  const last = m.turns.length;
  const left = (u) => u.died ?? u.left ?? last;

  const cell = (u, t) => {
    if (t < Math.max(1, u.turn) || t > left(u)) return h("span", {});
    const n = dealt.get(`${u.id}:${t}`) ?? 0;
    const kills = killed.get(`${u.id}:${t}`) ?? [];
    const dead = u.died === t;
    const gone = !dead && u.left === t;
    const mark = dead ? "✕" : gone ? "○" : kills.length ? "★".repeat(Math.min(2, kills.length)) : t === u.turn ? "●" : "";
    const node = h("button", {
      type: "button", className: `cell on ${u.side === 0 ? "me" : "them"} ${n / top > 0.55 ? "hot" : ""} ${ctx.view.turn === t ? "picked" : ""}`, style: `--heat:${heat(n, top)}%`, textContent: mark,
      "aria-label": `${u.name}, turn ${t}: ${n} damage${dead ? ", died" : gone ? ", left play" : ""}`, onclick: () => ctx.focus({ unit: u.id, turn: t }),
    });
    return tipped(node, [`${u.name}, turn ${t}`, t === u.turn && "Deployed", `${n} damage dealt`, kills.length && `Killed ${kills.join(", ")}`, dead && "Died", gone && "Left play without dying"]);
  };
  const row = (u) => [
    h("span", { className: "who" }, h("button", { type: "button", onclick: () => ctx.focus({ unit: u.id }, "champions") }, dot(u.side), ctx.name(u.id))),
    ...m.turns.map((t) => cell(u, t.n)),
  ];
  const group = (side) => {
    const units = m.units.filter((u) => u.side === side && u.kind === "champion" && !u.summoned);
    return [h("span", { className: "gap", textContent: `${nameOf(m, side)}: ${many(units.length, "champion")}, in the order they arrived` }), ...units.flatMap(row)];
  };
  return section("Every champion, every turn", "Stronger colour means more damage that turn. ● arrived, ★ made a kill, ✕ died, ○ left play. Select a square to look closer.",
    h("div", { className: "scroll" }, h("div", { className: "life", style: `grid-template-columns:max-content repeat(${last}, minmax(20px, 1fr))` },
      h("span", { className: "who" }), ...m.turns.map((t) => h("small", { textContent: t.n })), ...group(0), ...group(1))));
}
