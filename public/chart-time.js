import { h, compact } from "./format.js";

const NS = "http://www.w3.org/2000/svg";
const MAX_W = 500, CARD_EDGES = 62;
const H = 220, L = 44, R = 12, T = 12, B = 26;
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  return n;
};

function niceTicks(lo, hi, count = 4) {
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const out = [];
  for (let v = start; v <= hi + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  return out;
}

/**
 * A single-series chart. Points are `{ t, y, label }`, oldest first. Lines place each point by its time `t` (ms), so a
 * year without games looks like a year; columns are one evenly spaced bucket each.
 */
export function timeChart({ points, mark, xLabel, yValue, zeroBased, describe, empty = "Nothing in this range." }) {
  if (!points.length) return h("p", { className: "empty", textContent: empty });
  const W = Math.max(280, Math.min(MAX_W, window.innerWidth - CARD_EDGES));
  const wrap = h("div", { className: "chart" });
  const ys = points.map((p) => p.y);
  const ticks = niceTicks(zeroBased ? 0 : Math.min(...ys), Math.max(...ys, zeroBased ? 1 : -Infinity));
  const [y0, y1] = [ticks[0], ticks[ticks.length - 1]];
  const n = points.length;
  const band = (W - L - R) / n;
  const [t0, t1] = [points[0].t, points[n - 1].t];
  const xAt = (t) => L + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - L - R);
  const x = (i) => (mark === "column" ? L + band * (i + 0.5) : xAt(points[i].t));
  const y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: 0, "aria-label": describe });

  ticks.forEach((t) => {
    root.append(svg("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: t === y0 && zeroBased ? "var(--axis)" : "var(--grid)", "stroke-width": 1 }));
    const label = svg("text", { x: L - 6, y: y(t) + 4, "text-anchor": "end" });
    label.textContent = compact(t);
    root.append(label);
  });
  const steps = Math.min(n - 1, W < 400 ? 2 : 3);
  const xTicks = Array.from({ length: steps + 1 }, (_, k) => {
    if (mark === "line") return [xAt(t0 + ((t1 - t0) * k) / (steps || 1)), t0 + ((t1 - t0) * k) / (steps || 1)];
    const i = steps ? Math.round(((n - 1) * k) / steps) : 0;
    return [x(i), points[i].t];
  });
  xTicks.forEach(([at, t], k) => {
    const anchor = !steps ? "middle" : k === 0 ? "start" : k === steps ? "end" : "middle";
    const label = svg("text", { x: anchor === "start" ? L : anchor === "end" ? W - R : at, y: H - 6, "text-anchor": anchor });
    label.textContent = xLabel(t);
    root.append(label);
  });

  if (mark === "column") {
    const bw = Math.max(1, Math.min(24, band - 2));
    points.forEach((p, i) => {
      if (p.y <= y0) return;
      const top = y(p.y), base = y(y0), r = Math.min(4, bw / 2, base - top);
      root.append(svg("path", {
        d: `M${x(i) - bw / 2},${base} V${top + r} Q${x(i) - bw / 2},${top} ${x(i) - bw / 2 + r},${top} H${x(i) + bw / 2 - r} Q${x(i) + bw / 2},${top} ${x(i) + bw / 2},${top + r} V${base} Z`,
        fill: "var(--series)",
      }));
    });
  } else {
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.y)}`).join(" ");
    if (zeroBased) root.append(svg("path", { d: `${line} L${x(n - 1)},${y(y0)} L${x(0)},${y(y0)} Z`, fill: "var(--series-wash)" }));
    root.append(svg("path", { d: line, fill: "none", stroke: "var(--series)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    root.append(svg("circle", { cx: x(n - 1), cy: y(points[n - 1].y), r: 4, fill: "var(--series)", stroke: "var(--surface)", "stroke-width": 2 }));
  }

  const cross = svg("line", { y1: T, y2: H - B, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" });
  const dot = svg("circle", { r: 4, fill: "var(--series)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" });
  const hit = svg("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
  root.append(cross, dot, hit);
  const tip = h("div", { className: "tip", hidden: true });
  wrap.append(root, tip);

  /** The points are in time order, so the closest to a pixel is found by halving. */
  const nearest = (px) => {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x(mid) < px) lo = mid; else hi = mid; }
    return px - x(lo) <= x(hi) - px ? lo : hi;
  };
  let at = -1;
  const show = (i) => {
    at = Math.max(0, Math.min(n - 1, i));
    const p = points[at];
    [cross, dot].forEach((e) => e.setAttribute("visibility", "visible"));
    cross.setAttribute("x1", x(at)); cross.setAttribute("x2", x(at));
    dot.setAttribute("cx", x(at)); dot.setAttribute("cy", y(p.y));
    tip.replaceChildren(h("b", { textContent: yValue(p) }), h("span", { textContent: p.label }));
    tip.hidden = false;
    const scale = root.getBoundingClientRect().width / W;
    const left = x(at) * scale;
    tip.style.left = `${Math.min(left + 10, root.getBoundingClientRect().width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(0, y(p.y) * scale - tip.offsetHeight - 8)}px`;
  };
  const hide = () => { at = -1; tip.hidden = true; [cross, dot].forEach((e) => e.setAttribute("visibility", "hidden")); };
  root.addEventListener("pointermove", (e) => {
    const px = ((e.clientX - root.getBoundingClientRect().left) / root.getBoundingClientRect().width) * W;
    show(mark === "column" ? Math.floor((px - L) / band) : nearest(px));
  });
  root.addEventListener("pointerleave", hide);
  root.addEventListener("blur", hide);
  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); show((at < 0 ? n - 1 : at) + (e.key === "ArrowLeft" ? -1 : 1)); }
  });
  return wrap;
}
