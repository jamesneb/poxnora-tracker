import { parse, type HTMLElement } from "node-html-parser";
import { Result, ok, err } from "neverthrow";
import { slug } from "../domain.ts";

export type Standing = { rating: number | null; rank: number | null; league: string | null };
export type Profile = ({ kind: "found"; name: string; accountId: number } & Standing) | { kind: "not-found" };

const number = (el: HTMLElement | undefined) => {
  const digits = el?.textContent.replace(/[,\s]/g, "").match(/^\d+$/);
  return digits ? Number(digits[0]) : null;
};

function standing(root: HTMLElement): Standing {
  const badge = root.querySelectorAll("img").find((i) => (i.getAttribute("src") ?? "").includes("/images/leagues/"));
  const leagueBox = badge?.parentNode;
  const row = leagueBox?.parentNode;
  if (!leagueBox || !row) return { rating: null, rank: null, league: null };
  const [rating, rank] = row.querySelectorAll("div.right");
  return { rating: number(rating), rank: number(rank), league: leagueBox.textContent.replace(/\s+/g, " ").trim() || null };
}

export function parseProfile(html: string, requested: string): Result<Profile, string> {
  const root = parse(html);
  const shown = root
    .querySelectorAll("span")
    .find((s) => /font:\s*bold 18px Georgia;\s*color:#c3db65/i.test(s.getAttribute("style") ?? ""))
    ?.textContent.trim();
  if (!shown) return err("profile page has no player name");
  if (slug(shown) !== slug(requested)) return ok({ kind: "not-found" });
  const link = root.querySelectorAll("a").map((a) => a.getAttribute("href") ?? "").find((h) => h.includes("matchhistory.do?i="));
  const id = link?.match(/matchhistory\.do\?i=(\d+)/)?.[1];
  return id ? ok({ kind: "found", name: shown, accountId: Number(id), ...standing(root) }) : err(`profile of ${shown} has no match history link`);
}
