import { at, colorOf, COLOR, floor, mapBounds, sites, svg, viewBox } from "./match-map.js";
import { section, sideLegend, tipped } from "./match-ui.js";

const R = 0.2;
const initials = (name) => name.replace(/'s\b/g, "").split(/[\s-]+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

function piece(p, u, ctx) {
  const [x, y] = at([p.row, p.col]);
  const champion = u.kind === "champion";
  const shape = champion
    ? svg("circle", { class: "ring", cx: x, cy: y - 0.06, r: R, fill: colorOf(u.side), stroke: "var(--surface)", "stroke-width": 0.03 })
    : svg("rect", { class: "ring", x: x - 0.16, y: y - 0.22, width: 0.32, height: 0.32, rx: 0.05, fill: colorOf(u.side), stroke: "var(--surface)", "stroke-width": 0.03 });
  const label = svg("text", { x, y: y - 0.06 });
  label.textContent = initials(u.name);
  const health = p.maxHp > 0 && [
    svg("rect", { x: x - 0.22, y: y + 0.17, width: 0.44, height: 0.06, fill: "var(--grid)" }),
    svg("rect", { x: x - 0.22, y: y + 0.17, width: 0.44 * Math.max(0, Math.min(1, p.hp / p.maxHp)), height: 0.06, fill: "var(--good)" }),
  ];
  const node = svg("g", { class: `unit ${ctx.view.unit === u.id ? "picked" : ""}`, tabindex: 0, role: "button", "aria-label": ctx.name(u.id) }, shape, label, ...(health || []));
  const pick = () => ctx.focus({ unit: u.id, turn: ctx.view.turn });
  node.addEventListener("click", pick);
  node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  return tipped(node, [ctx.name(u.id), p.maxHp > 0 && `${Math.max(0, p.hp)} of ${p.maxHp} health`, champion && `${p.ap} AP left`]);
}

function walks(actions) {
  return actions.filter((a) => a.path.length).map((a) => svg("polyline", {
    points: a.path.map((s) => at(s).join(",")).join(" "), fill: "none", stroke: colorOf(a.side), "stroke-width": 0.07, "stroke-dasharray": "0.03 0.14", "stroke-linecap": "round", "stroke-linejoin": "round",
  }));
}

function strikes(actions) {
  return actions.flatMap((a) => a.hits).filter((x) => x.line && x.from !== x.to).map((x) => {
    const [[ax, ay], [cx, cy]] = x.line.map(at);
    const far = Math.hypot(cx - ax, cy - ay) || 1;
    const [bx, by] = [cx - ((cx - ax) / far) * 0.25, cy - ((cy - ay) / far) * 0.25];
    return svg("line", { x1: ax, y1: ay, x2: bx, y2: by, stroke: colorOf(x.side), "stroke-width": 0.05, "marker-end": `url(#arrow-${x.side === 0 ? "me" : "them"})` });
  });
}

function deaths(actions, turn, ctx) {
  const taken = new Set(turn.board.map((p) => `${p.row}:${p.col}`));
  return actions.flatMap((a) => a.kills).map((k) => {
    const shared = taken.has(k.place.join(":"));
    const [x, y] = at(k.place).map((v, i) => v + (shared ? [0.2, -0.2][i] : 0));
    const r = shared ? 0.08 : 0.15;
    const cross = svg("path", { d: `M${x - r},${y - r} L${x + r},${y + r} M${x + r},${y - r} L${x - r},${y + r}`, stroke: "var(--bad)", "stroke-width": shared ? 0.06 : 0.09, "stroke-linecap": "round" });
    return tipped(svg("g", { tabindex: 0, role: "img", "aria-label": `${ctx.name(k.victim)} died here` }, svg("rect", { x: x - r - 0.05, y: y - r - 0.05, width: 2 * r + 0.1, height: 2 * r + 0.1, fill: "transparent" }), cross), [`${ctx.name(k.victim)} died here`, `Killed by ${k.label}`]);
  });
}

export function board(m, ctx, turn, actions) {
  const bounds = mapBounds(m);
  const units = new Map(m.units.map((u) => [u.id, u]));
  const arrow = (id, fill) => svg("marker", { id: `arrow-${id}`, viewBox: "0 0 6 6", refX: 5, refY: 3, markerWidth: 4, markerHeight: 4, orient: "auto" }, svg("path", { d: "M0,0 L6,3 L0,6 Z", fill }));
  const placed = turn.board.flatMap((p) => { const u = units.get(p.unit); return u && u.kind !== "font" && u.kind !== "shrine" ? [[p, u]] : []; }).sort(([a], [b]) => a.row - b.row);
  const root = svg("svg", { class: "board", viewBox: viewBox(bounds), role: "group", "aria-label": `Board at the end of turn ${turn.n}` },
    svg("defs", {}, arrow("me", COLOR[0]), arrow("them", COLOR[1])), floor(bounds), ...sites(m, turn, ctx), ...walks(actions), ...strikes(actions), ...placed.map(([p, u]) => piece(p, u, ctx)), ...deaths(actions, turn, ctx));
  return section("Board", "Where everything stood when the turn ended, laid out as in the game. Shaded areas are the 3 steps around each font and shrine where its holder can deploy and capture, in the holder's colour. Dots show walks, arrows show hits, ✕ marks a death. Circles are champions, squares are relics.", root, sideLegend(m));
}
