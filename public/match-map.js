import { tipped } from "./match-ui.js";

const NS = "http://www.w3.org/2000/svg";
export const svg = (tag, attrs = {}, ...kids) => {
  const node = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  node.append(...kids.filter(Boolean));
  return node;
};
export const COLOR = ["var(--me)", "var(--them)"];
export const colorOf = (side) => COLOR[side] ?? "var(--axis)";

const HALF_W = 0.5;
const HALF_H = 0.25;
const odd = (row) => ((row % 2) + 2) % 2;
export const at = ([row, col]) => [col + odd(row) * HALF_W, row * HALF_H];
const diamond = (cell) => { const [x, y] = at(cell); return `M${x},${y - HALF_H}L${x + HALF_W},${y}L${x},${y + HALF_H}L${x - HALF_W},${y}Z`; };
const shape = (cells) => cells.map(diamond).join("");

export function mapBounds(m) {
  const cells = [...m.sites.flatMap((s) => [...s.cells, ...s.zone]), ...m.turns.flatMap((t) => t.board.map((p) => [p.row, p.col])), ...m.actions.flatMap((a) => a.path)];
  if (!cells.length) return { rows: [0, 1], cols: [0, 1] };
  const span = (i) => [Math.min(...cells.map((c) => c[i])) - 1, Math.max(...cells.map((c) => c[i])) + 1];
  return { rows: span(0), cols: span(1) };
}

export function viewBox({ rows, cols }) {
  const [x0, y0] = [cols[0] - HALF_W, rows[0] * HALF_H - HALF_H];
  return `${x0} ${y0} ${cols[1] - cols[0] + 1 + HALF_W * 2} ${(rows[1] - rows[0]) * HALF_H + HALF_H * 2}`;
}

export function floor({ rows, cols }) {
  const cells = [];
  for (let r = rows[0]; r <= rows[1]; r++) for (let c = cols[0]; c <= cols[1]; c++) cells.push([r, c]);
  return svg("path", { d: shape(cells), fill: "var(--surface)", stroke: "var(--grid)", "stroke-width": 0.012 });
}

const SITE_NAME = { font: "Nora font", shrine: "Shrine" };

export function sites(m, turn, ctx) {
  const holders = new Map(turn.board.map((p) => [p.unit, p.side]));
  const zones = m.sites.map((s) => {
    const side = holders.get(s.unit) ?? null;
    return svg("path", { d: shape(s.zone), fill: colorOf(side), "fill-opacity": side === null ? 0.06 : 0.16, stroke: colorOf(side), "stroke-opacity": side === null ? 0.15 : 0.35, "stroke-width": 0.015 });
  });
  const marks = m.sites.map((s) => {
    const side = holders.get(s.unit) ?? null;
    const whose = side === null ? "held by nobody" : side === 0 ? "yours" : "theirs";
    const node = svg("g", { tabindex: 0, role: "img", "aria-label": `${SITE_NAME[s.kind]}, ${whose}` },
      svg("path", { d: shape(s.cells), fill: colorOf(side), "fill-opacity": side === null ? 0.35 : 0.85, stroke: "var(--ink)", "stroke-width": 0.03 }));
    return tipped(node, [`${SITE_NAME[s.kind]}, ${whose}`, `Its deploy and capture area is the ${s.zone.length} squares within 3 steps.`, s.kind === "font" ? "Pays 12 nora at the start of each of its holder's turns." : ctx.name(s.unit)]);
  });
  return [svg("g", {}, ...zones), svg("g", {}, ...marks)];
}
