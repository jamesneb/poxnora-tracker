import { h } from "./format.js";

const SAYS = {
  off: ["The recorder is not running", "Matches are not being recorded. In the poxnora-history folder, run:", "npm start"],
  listening: ["Ready", "Start a match in Pox Nora and it appears here by itself."],
  "joined-late": ["You are in a match that can't be shown", "The recorder started after this match began, so it missed who and what is in play. Your next match will appear here by itself."],
  "cannot-listen": ["The recorder can't hear the game", "It will keep trying."],
};

export function recorderCard({ state, detail }) {
  const [title, text, command] = SAYS[state];
  return h("section", { className: `card recorder ${state}`, role: "status" }, h("h2", { className: state === "listening" ? "live" : "", textContent: title }), h("p", { textContent: text }),
    command && h("pre", {}, h("code", { textContent: command })), state === "cannot-listen" && detail && h("p", { className: "muted", textContent: detail }));
}
