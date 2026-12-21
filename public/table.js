import { h } from "./format.js";

export function tableView(headers, rows) {
  return h("details", { className: "table-view" },
    h("summary", { textContent: "Show as table" }),
    h("div", { className: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, headers.map((t, i) => h("th", { textContent: t, className: i ? "num" : "" })))),
      h("tbody", {}, rows.map((r) => h("tr", {}, r.map((v, i) => h("td", { textContent: String(v), className: i ? "num" : "" }))))),
    )));
}

const sameCell = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const sortedBy = (rows, key, desc) => rows.toSorted((a, b) => sameCell(key(a), key(b)) * (desc ? -1 : 1));

/** Draws one page of `list` into `box`, with buttons that redraw only `box`. `view.page` remembers the page. */
export function drawPaged(box, { list, perPage, view, head, row, empty, words: [back, forward], redraw }) {
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  view.page = Math.min(view.page, pages - 1);
  const rows = list.slice(view.page * perPage, (view.page + 1) * perPage).map(row);
  const button = (label, step, disabled) => h("button", { textContent: label, disabled, onclick: () => ((view.page += step), redraw()) });
  box.replaceChildren(
    h("div", { className: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, head)),
      h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { className: "empty", colSpan: head.length, textContent: empty }))))),
    ...(pages > 1 ? [h("nav", { className: "pager", "aria-label": "Pages" },
      button(back, -1, view.page === 0), `Page ${view.page + 1} of ${pages}`, button(forward, 1, view.page >= pages - 1))] : []),
  );
}

/**
 * A paged table whose headings sort it. A column is `{ id, label, key, cell }`, plus `text` for left-aligned, `up` to sort
 * upwards first, and `tone` for a colour class. `view` remembers the sort and page between draws.
 */
export function drawSortable(box, { columns, list, view, ...rest }) {
  const redraw = () => drawSortable(box, { columns, list, view, ...rest });
  const head = columns.map((c) => {
    const on = view.sort === c.id;
    const sort = () => {
      view.desc = on ? !view.desc : !c.up;
      Object.assign(view, { sort: c.id, page: 0 });
      redraw();
    };
    return h("th", { className: c.text ? "" : "num", "aria-sort": on ? (view.desc ? "descending" : "ascending") : "none" },
      h("button", { textContent: `${c.label}${on ? (view.desc ? " ↓" : " ↑") : ""}`, onclick: sort }));
  });
  drawPaged(box, {
    list: sortedBy(list, columns.find((c) => c.id === view.sort).key, view.desc), view, head, redraw, words: ["Previous", "Next"],
    row: (r) => h("tr", {}, columns.map((c) => h("td", { className: `${c.text ? "" : "num"} ${c.tone?.(r) ?? ""}` }, c.cell(r)))),
    ...rest,
  });
}
