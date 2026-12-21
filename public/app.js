import { $, h, ago, RANGES } from "./format.js";
import { overviewSignature, overviewStatus, renderOverview } from "./overview.js";
import { isCopying, playerSignature, playerStatus, renderPlayer } from "./player.js";

const COPYING_POLL_MS = 5000;
const POLL_MS = 60000;
const OFFLINE_AFTER_MS = 3 * 60000;
const TITLE = "Pox Nora Match History";
const PAUSED = {
  "needs-chrome-visit": "Updates are paused: open www.poxnora.com in Chrome on the fetcher's computer, and they will carry on by themselves.",
  "needs-keychain": "Updates are paused: the fetcher needs Chrome's cookie key. Choose Allow in the macOS password window on its computer. If you refused it, restart the fetcher to be asked again.",
  "login-failed": "Updates are paused: poxnora.com refused the fetcher's username or password. Correct .env and restart the fetcher.",
  "site-error": "poxnora.com is not answering as expected. The fetcher will keep trying.",
};

function workerText(w) {
  if (!w.seenAt) return "The fetcher has not connected yet, so nothing new will arrive until it does.";
  if (w.state === "needs-keychain") return PAUSED[w.state];
  if (Date.now() - Date.parse(w.seenAt) > OFFLINE_AFTER_MS) return `The fetcher is offline (last seen ${ago(w.seenAt)}), so this may be out of date.`;
  return PAUSED[w.state] ?? "";
}

const nameIn = (path) => {
  try { return decodeURIComponent(path.match(/^\/p\/([^/]+)$/)?.[1] ?? ""); } catch { return ""; }
};

const name = nameIn(location.pathname);
const page = name
  ? { api: `/api/players/${encodeURIComponent(name)}`, range: "all", render: renderPlayer, status: playerStatus, signature: playerSignature, busy: isCopying, title: (b) => `${b.player.name} · ${TITLE}` }
  : { api: "/api/overview", range: "30", render: renderOverview, status: overviewStatus, signature: overviewSignature, busy: () => false, title: () => TITLE };
const asked = new URLSearchParams(location.search).get("range");
const now = { range: RANGES.some(([id]) => id === asked) ? asked : page.range, drawn: "", timer: 0, turn: 0 };
const status = h("p", { className: "sub", role: "status" });

const rangePicker = () =>
  h("div", { className: "filters", role: "group", "aria-label": "Time range" }, RANGES.map(([id, textContent]) =>
    h("button", { id: `range-${id}`, textContent, "aria-pressed": String(id === now.range), onclick: () => pick(id) })));

/** Replacing the page drops the cursor out of whichever box it was in, so it is put back. */
function keepingFocus(draw) {
  const { id, selectionStart, selectionEnd } = document.activeElement ?? {};
  draw();
  const again = id && $(id);
  if (!again) return;
  again.focus({ preventScroll: true });
  if (typeof selectionStart === "number") again.setSelectionRange(selectionStart, selectionEnd);
}

function show(body) {
  const banner = workerText(body.worker);
  $("worker").hidden = !banner;
  $("worker").textContent = banner;
  status.textContent = page.status(body);
  document.title = page.title(body);
  const signature = page.signature(body);
  if (signature === now.drawn) return;
  now.drawn = signature;
  keepingFocus(() => page.render($("view"), body, { ranges: rangePicker(), status, reload: load }));
}

function showError(text) {
  now.drawn = "";
  $("view").replaceChildren(h("p", { className: "empty", role: "alert", textContent: text }));
}

const fetchPage = () =>
  fetch(`${page.api}?range=${now.range}`).then((res) => res.json().catch(() => ({ error: `The server answered ${res.status}.` })), () => ({ error: "Could not reach the server. Trying again shortly." }));

async function load() {
  clearTimeout(now.timer);
  const turn = ++now.turn;
  const body = await fetchPage();
  if (turn !== now.turn) return;
  $("view").classList.remove("dim");
  if (body.error) showError(body.error);
  else show(body);
  now.timer = setTimeout(load, !body.error && page.busy(body) ? COPYING_POLL_MS : POLL_MS);
}

function pick(range) {
  now.range = range;
  $("view").classList.add("dim");
  history.replaceState(null, "", range === page.range ? location.pathname : `?range=${range}`);
  document.querySelectorAll("[aria-pressed]").forEach((b) => b.setAttribute("aria-pressed", String(b.id === `range-${range}`)));
  load();
}

$("name").value = name;
$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  const wanted = $("name").value.trim();
  if (wanted) location.assign(`/p/${encodeURIComponent(wanted)}`);
});
load();
