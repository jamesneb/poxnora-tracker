import { parse, HTMLElement } from "node-html-parser";
import { Result, ok, err } from "neverthrow";
import type { Leader } from "../domain.ts";

const CELLS = 7;

const text = (el: HTMLElement) => el.textContent.replace(/\s+/g, " ").trim();
const int = (el: HTMLElement) => Number(text(el).replace(/[,%]/g, ""));

function parseRow(row: HTMLElement, i: number): Result<Leader, string> {
  const cells = row.childNodes.filter((n): n is HTMLElement => n instanceof HTMLElement && n.tagName === "DIV");
  if (cells.length !== CELLS) return err(`leaderboard row ${i + 1} has ${cells.length} columns, expected ${CELLS}`);
  const [rank, player, rating, wins, losses] = cells;
  const name = player.querySelector("a");
  const values = [int(rank), int(wins), int(losses)];
  if (!name || values.some((v) => !Number.isFinite(v))) return err(`leaderboard row ${i + 1} is unreadable`);
  const rated = int(rating);
  return ok({ rank: values[0], name: text(name), rating: Number.isFinite(rated) ? rated : null, wins: values[1], losses: values[2] });
}

export function parseLeaderboardPage(html: string): Result<Leader[], string> {
  const root = parse(html);
  if (!/Solo League Leaders/.test(root.querySelector("h1.content_h1")?.textContent ?? "")) return err("page is not the solo leaderboard");
  return Result.combine(root.querySelectorAll("div.rowBg1, div.rowBg2").map(parseRow));
}
