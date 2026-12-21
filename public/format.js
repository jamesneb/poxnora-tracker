export const $ = (id) => document.getElementById(id);

/** Builds an element. Hyphenated names such as `aria-label` are attributes; everything else is a property. */
export function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => (k.includes("-") ? node.setAttribute(k, v) : (node[k] = v)));
  kids.flat().forEach((k) => k !== null && k !== undefined && k !== false && node.append(k));
  return node;
}

const nf = new Intl.NumberFormat();
const compactNf = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const num = (n) => nf.format(n);
export const compact = (n) => (Math.abs(n) >= 10000 ? compactNf.format(n) : nf.format(n));
export const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
export const signed = (n) => (n > 0 ? `+${num(n)}` : num(n));

export const utc = (iso) => new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
export const when = (iso) => utc(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const day = (iso) => utc(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

export function ago(iso) {
  const mins = Math.round((Date.now() - utc(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  if (mins < 60 * 24 * 60) return `${Math.round(mins / 1440)} days ago`;
  return day(iso);
}

export const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const won = (m, name) => m.winners.some((w) => same(w, name));
export const opponents = (m, name) => (won(m, name) ? m.losers : m.winners);

export const RANGES = [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "1 year"], ["all", "All time"]];

export const playerLink = (name) => h("a", { href: `/p/${encodeURIComponent(name)}`, textContent: name });

export const tile = (value, label) => h("div", { className: "tile" }, h("b", { textContent: value }), h("span", { textContent: label }));

export const card = (title, sub, ...kids) => h("section", { className: "card" }, h("h2", { textContent: title }), h("p", { className: "sub", textContent: sub }), ...kids);
export const bucketLabel = (bucket, start) => (bucket === "day" ? day(start) : `${bucket} of ${day(start)}`);
