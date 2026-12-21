import { h } from "./format.js";
import { many, section, shown } from "./match-ui.js";

export function findingCard(f, ctx, limit = 6) {
  const list = f.evidence.slice(0, limit);
  return h("article", { className: `card finding ${f.tone}` }, h("h3", { textContent: f.title }), h("p", { className: "muted", textContent: f.detail }), f.tip && h("p", { textContent: f.tip }),
    list.length > 0 && h("ul", { className: "evidence" }, list.map((e) => h("li", {}, h("button", { type: "button", onclick: () => ctx.focus({ turn: e.turn, unit: null }, "turns") }, h("b", { textContent: `Turn ${e.turn}` }), e.text)))),
    f.evidence.length > limit && h("p", { className: "sub", textContent: `and ${f.evidence.length - limit} more` }));
}

const verdict = (d, mine, usual) => {
  if (mine === null || usual === null || usual === undefined) return null;
  const change = mine - usual;
  if (Math.abs(change) < Math.max(0.005, Math.abs(usual) * 0.05)) return { text: "about the same", tone: "muted" };
  const better = (d.better === "up") === change > 0;
  return { text: better ? "▲ better" : "▼ worse", tone: better ? "win" : "loss" };
};

function scorecard(m, usual) {
  const cell = (v, d) => h("td", { className: "num", textContent: shown(v, d.format) });
  const rows = m.definitions.map((d) => {
    const [mine, theirs] = m.metrics.map((x) => x[d.id]);
    const past = usual.metrics?.[d.id];
    const change = verdict(d, mine, past);
    return h("tr", {}, h("td", { textContent: d.group, className: "muted" }), h("td", {}, h("b", { textContent: d.label })), cell(mine, d), cell(theirs, d), cell(past, d),
      h("td", { className: change?.tone ?? "muted", textContent: change?.text ?? "–" }), h("td", { className: "wrap muted", textContent: `${d.better === "up" ? "Higher" : "Lower"} is better. ${d.help}` }));
  });
  const head = ["Area", "Measure", "You", "Opponent", "Your usual", "This match", "What it means"];
  const sub = usual.metrics ? `“Your usual” is the average of your last ${usual.matches} matches before this one.` : `“Your usual” appears after three finished matches; ${many(usual.matches, "earlier match", "earlier matches")} recorded so far.`;
  return section("Efficiency scorecard", sub, h("div", { className: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((t, i) => h("th", { textContent: t, className: i > 1 && i < 5 ? "num" : "" })))), h("tbody", {}, rows))));
}

export function improve(m, ctx, { usual }) {
  const of = (tone) => m.coach.filter((f) => f.tone === tone);
  const block = (title, list, empty) => h("div", {}, h("h2", { textContent: title }), list.length ? h("div", { className: "findings" }, list.map((f) => findingCard(f, ctx))) : h("p", { className: "empty", textContent: empty }));
  return h("div", { className: "stack" }, block("What to work on", of("fix"), "Nothing stands out yet."), block("What went well", of("good"), "Nothing stands out yet."), scorecard(m, usual));
}
