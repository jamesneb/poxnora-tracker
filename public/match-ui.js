import { h, num, pct } from "./format.js";

export const SIDE = ["me", "them"];
export const one = (n) => (Math.round(n * 10) / 10).toFixed(1);
export const FORMATS = { pct: (n) => pct(n, 1), one, two: (n) => (Math.round(n * 100) / 100).toFixed(2), int: (n) => num(Math.round(n)) };
export const shown = (n, format) => (n === null || n === undefined ? "–" : FORMATS[format](n));
export const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
export const many = (n, word, more = `${word}s`) => `${num(n)} ${n === 1 ? word : more}`;
export const sum = (list, of) => list.reduce((n, x) => n + of(x), 0);
export const section = (title, sub, ...kids) => h("section", { className: "card" }, h("h2", { textContent: title }), sub && h("p", { className: "sub", textContent: sub }), ...kids);
export const dot = (side) => h("i", { className: `dot ${SIDE[side] ?? "none"}`, "aria-hidden": "true" });
export const choice = (label, on, onclick, props = {}) => h("button", { type: "button", textContent: label, "aria-pressed": String(on), onclick, ...props });
export const choices = (label, list, current, pick) =>
  h("div", { className: "filters", role: "group", "aria-label": label }, list.map(([id, text]) => choice(text, id === current, () => pick(id))));

const tip = () => document.getElementById("tip");
const hide = () => { tip().hidden = true; };
function show(node, lines) {
  const box = tip();
  box.replaceChildren(h("b", { textContent: lines[0] }), ...lines.slice(1).filter(Boolean).map((t) => h("span", { textContent: t })));
  box.hidden = false;
  const at = node.getBoundingClientRect();
  const own = box.getBoundingClientRect();
  const left = Math.max(6, Math.min(innerWidth - own.width - 6, at.left + at.width / 2 - own.width / 2));
  box.style.left = `${left}px`;
  box.style.top = `${at.top - own.height - 8 > 0 ? at.top - own.height - 8 : at.bottom + 8}px`;
}
export function tipped(node, lines) {
  node.addEventListener("pointerenter", () => show(node, lines));
  node.addEventListener("focus", () => show(node, lines));
  node.addEventListener("pointerleave", hide);
  node.addEventListener("blur", hide);
  return node;
}
export const hideTip = hide;

export function apBar(u, { labels = false } = {}) {
  const parts = [["moving", u.moved], ["attacking", u.attacked], ["abilities", u.ability]].filter(([, n]) => n > 0);
  const all = sum(parts, ([, n]) => n);
  if (!all) return h("span", { className: "muted", textContent: "–" });
  const bar = h("span", { className: "split", tabIndex: 0, role: "img", "aria-label": parts.map(([k, n]) => `${k} ${n} AP`).join(", ") },
    parts.map(([k, n]) => h("i", { className: `ap-${k}`, style: `flex:${n}` })));
  tipped(bar, [`${all} AP spent`, ...parts.map(([k, n]) => `${n} ${k} (${pct(n, all)})`)]);
  return labels ? h("div", {}, bar, apLegend()) : bar;
}
export const apLegend = () => h("p", { className: "legend" }, ["moving", "attacking", "abilities"].map((k) => h("span", {}, h("i", { className: `key ap-${k}` }), k[0].toUpperCase() + k.slice(1))));
export const sideLegend = (m) => h("p", { className: "legend" }, [0, 1].map((s) => h("span", {}, dot(s), nameOf(m, s))));
export const nameOf = (m, side) => m.players.filter((p) => p.side === side).map((p) => p.name).join(" & ") || (side ? "Opponent" : "You");
