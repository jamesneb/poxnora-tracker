import { $, h, when } from "./format.js";
import { champions } from "./match-champions.js";
import { improve } from "./match-improve.js";
import { GROUPS, turnSummary } from "./match-lines.js";
import { matchList } from "./match-list.js";
import { recorderCard } from "./match-recorder.js";
import { log } from "./match-log.js";
import { overview } from "./match-overview.js";
import { turns } from "./match-turns.js";
import { clock, hideTip, many, nameOf } from "./match-ui.js";

const TABS = { overview: ["Overview", overview], improve: ["Improve", improve], champions: ["Champions", champions], turns: ["Turns and board", turns], log: ["Combat log", log] };
const LIVE_MS = 1500;
const IDLE_MS = 5000;
const asked = decodeURIComponent(location.pathname.split("/")[2] ?? "");
const tabNow = () => (TABS[location.hash.slice(1)] ? location.hash.slice(1) : "overview");
const view = { tab: tabNow(), turn: null, unit: null, chart: "lead", roster: "0", hitter: "0", table: { sort: "order", desc: false, page: 0 }, search: "", side: "both", words: "short", newest: null, kinds: new Set(GROUPS.map(([id]) => id)), open: new Set() };
let data = null;

function namer(m) {
  const twins = (u, side) => m.units.filter((x) => x.name === u.name && x.side === side);
  const names = new Map(m.units.map((u) => {
    if (u.kind === "shrine") return [u.id, u.side === 0 ? "Your shrine" : "Enemy shrine"];
    const own = twins(u, u.side);
    const number = own.length > 1 ? ` ${own.indexOf(u) + 1}` : "";
    const whose = u.side !== null && twins(u, 1 - u.side).length ? (u.side === 0 ? " (yours)" : " (enemy)") : "";
    return [u.id, `${u.name}${number}${whose}`];
  }));
  return (id) => names.get(id) ?? "Unknown";
}

function keepPlace(draw) {
  const active = document.activeElement?.id;
  const caret = document.activeElement?.selectionStart;
  const across = [...document.querySelectorAll(".scroll, .table-wrap")].map((x) => x.scrollLeft);
  const [y, height] = [scrollY, document.documentElement.scrollHeight];
  const tables = [...document.querySelectorAll(".table-view")].map((x) => x.open);
  draw();
  document.querySelectorAll(".table-view").forEach((x, i) => { x.open = tables[i] ?? false; });
  document.querySelectorAll(".scroll, .table-wrap").forEach((x, i) => { x.scrollLeft = across[i] ?? 0; });
  const field = active && $(active);
  if (field) { field.focus({ preventScroll: true }); if (field.type === "search") field.setSelectionRange(caret, caret); }
  return { y, height };
}

function redraw() {
  hideTip();
  const { y } = keepPlace(draw);
  scrollTo(0, y);
}

const ctx = {
  view,
  set: (change) => { Object.assign(view, change); redraw(); },
  focus: (change, tab) => {
    const next = { turn: null, unit: null, ...change };
    const again = !tab && next.turn === view.turn && next.unit === view.unit;
    Object.assign(view, again ? { turn: null, unit: null } : next);
    if (tab && tab !== view.tab) return openTab(tab);
    redraw();
  },
};

function openTab(tab) {
  view.tab = tab;
  history.replaceState(null, "", `#${tab}`);
  hideTip();
  draw();
  const top = document.querySelector(".tabs").getBoundingClientRect().top + scrollY;
  if (scrollY > top) scrollTo(0, top);
}

function focusBar(m) {
  if (view.turn === null && view.unit === null) return null;
  const t = m.turns[view.turn - 1];
  const s = t && turnSummary(m, t);
  const parts = [view.unit !== null && ctx.name(view.unit), t && `Turn ${t.n} (${nameOf(m, t.side)}): ${s.dealt[t.side]} damage, ${many(s.kills.length, "death")}, ${s.ap} AP`].filter(Boolean);
  const go = (label, tab) => view.tab !== tab && h("button", { type: "button", className: "small", textContent: label, onclick: () => openTab(tab) });
  return h("div", { className: "focus" }, h("b", { textContent: parts.join(" · ") }), view.unit !== null && go("Champion", "champions"), t && go("Board", "turns"), go("Log", "log"),
    h("button", { type: "button", className: "small", textContent: "Show everything", onclick: () => ctx.set({ turn: null, unit: null }) }));
}

function heading(m, live) {
  const faction = (side) => m.players.filter((p) => p.side === side).map((p) => p.faction).filter(Boolean).join(" + ");
  const side = (n) => `${nameOf(m, n)}${faction(n) ? ` (${faction(n)})` : ""}`;
  const outcome = m.winner === null ? (live ? h("span", { className: "live", textContent: "Live" }) : h("span", { className: "muted", textContent: "Unfinished" })) : h("span", { className: `result ${m.winner === 0 ? "win" : "loss"}`, textContent: m.winner === 0 ? "Won" : "Lost" });
  return h("div", {}, h("div", { className: "head" }, h("h1", { textContent: `${nameOf(m, 0)} vs ${nameOf(m, 1)}` }), outcome),
    h("p", { className: "sub", textContent: `${side(0)} against ${side(1)} · ${when(new Date(m.startedAt).toISOString())} · ${many(m.turns.length, "turn")} · ${clock(m.endedAt - m.startedAt)}` }),
    (m.partial || m.rejoined) && h("p", { className: "banner", textContent: m.partial ? "Recording began after this match had started, so totals cover only part of it." : "The game reconnected during this match, so anything that happened while it was away is missing." }));
}

function tabBar() {
  const move = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const ids = Object.keys(TABS);
    openTab(ids.at((ids.indexOf(view.tab) + step) % ids.length));
    $(`tab-${view.tab}`).focus();
  };
  return h("div", { className: "tabs", role: "tablist", "aria-label": "Match views", onkeydown: move }, Object.entries(TABS).map(([id, [label]]) =>
    h("button", { type: "button", id: `tab-${id}`, role: "tab", "aria-selected": String(id === view.tab), "aria-controls": "panel", tabIndex: id === view.tab ? 0 : -1, textContent: label, onclick: () => openTab(id) })));
}

function draw() {
  const { match, live } = data;
  ctx.m = match;
  ctx.name = namer(match);
  document.title = `${nameOf(match, 0)} vs ${nameOf(match, 1)}`;
  $("view").replaceChildren(heading(match, live), tabBar(), ...[focusBar(match)].filter(Boolean),
    h("div", { id: "panel", role: "tabpanel", "aria-labelledby": `tab-${view.tab}` }, TABS[view.tab][1](match, ctx, data)));
  const [bar, tab] = [document.querySelector(".tabs"), $(`tab-${view.tab}`)];
  bar.scrollLeft = Math.max(0, tab.offsetLeft - bar.offsetLeft + tab.offsetWidth - bar.clientWidth);
}

const note = (text) => { $("note").hidden = !text; $("note").textContent = text ?? ""; };
async function get(path) {
  const res = await fetch(path);
  const answer = await res.json();
  return res.ok ? answer : Promise.reject(new Error(answer.error));
}

function update(next) {
  const fresh = data?.match.id !== next.match.id;
  if (fresh) { Object.assign(view, { turn: null, unit: null }); view.open.clear(); }
  data = next;
  hideTip();
  const { y, height } = keepPlace(draw);
  const grownAbove = view.tab === "log" && (view.newest ?? !next.match.over) && y > $("panel").offsetTop;
  scrollTo(0, fresh ? 0 : grownAbove ? y + document.documentElement.scrollHeight - height : y);
}

async function follow() {
  const current = asked === "live" && data?.match.over === false ? data.match.id : asked;
  const same = data ? `?version=${encodeURIComponent(data.version)}` : "";
  const next = await get(`/api/matches/${encodeURIComponent(current)}${same}`);
  if (next.match) update(next);
  else if (next.waiting && !data) {
    $("view").replaceChildren(h("div", { className: "stack" }, h("h1", { textContent: "Live match" }), recorderCard(next.recorder), h("a", { href: "/m", textContent: "See earlier matches" })));
  }
  const playing = data?.match.over === false && data.live;
  return playing ? LIVE_MS : asked === "live" ? IDLE_MS : null;
}

async function list() {
  $("view").replaceChildren(matchList(await get("/api/matches")));
  return null;
}

async function loop() {
  const wait = await (asked ? follow() : list()).then((ms) => { note(null); return ms; }, (e) => {
    note(e.message === "no such match" ? "This match was not found." : `Could not load the match: ${e.message}. Trying again.`);
    if (e.message === "no such match") { $("view").replaceChildren(h("p", { className: "empty" }, h("a", { href: "/m", textContent: "See all matches" }))); return null; }
    return IDLE_MS;
  });
  if (wait) setTimeout(loop, wait);
}
addEventListener("hashchange", () => { if (data && tabNow() !== view.tab) openTab(tabNow()); });
loop();
