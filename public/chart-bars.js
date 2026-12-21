import { h, pct } from "./format.js";

export function barList({ rows, max, describe, empty = "Nothing in this range." }) {
  if (!rows.length) return h("p", { className: "empty", textContent: empty });
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return h("div", { className: "bars", role: "list", "aria-label": describe },
    rows.map((r) =>
      h("div", { className: "bar-row", role: "listitem", tabIndex: 0, title: r.detail ?? "" },
        h("span", { className: "name", textContent: r.name }),
        h("span", { className: "track" }, h("span", { className: "fill", style: `width:${Math.max(0, Math.min(100, (r.value / top) * 100))}%` })),
        h("span", { className: "value", textContent: r.text }),
      ),
    ),
  );
}

/** Win rate per row, with the record beside it so that a rate from three games is not mistaken for a habit. */
export const winRates = (rows, describe, empty) =>
  barList({ rows: rows.map((r) => ({ name: r.label, value: r.wins / r.games, text: `${pct(r.wins, r.games)} · ${r.wins}–${r.games - r.wins}` })), max: 1, describe, empty });
