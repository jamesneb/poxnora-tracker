import { parse, HTMLElement } from "node-html-parser";
import { Result, ok, err } from "neverthrow";
import { matchKey, type Match } from "../domain.ts";

export const PAGE_SIZE = 20;
const CELLS = ["winners", "losers", "type", "ranked", "map", "rating", "date", "duration"] as const;

const text = (el: HTMLElement) => el.textContent.replace(/\s+/g, " ").trim();
const names = (el: HTMLElement) => el.querySelectorAll("a").map(text).filter(Boolean);
const divs = (row: HTMLElement) => row.childNodes.filter((n): n is HTMLElement => n instanceof HTMLElement && n.tagName === "DIV");

function rating(el: HTMLElement): number | null {
  const digits = text(el).match(/\d+/);
  if (!digits) return null;
  const src = el.querySelector("img")?.getAttribute("src") ?? "";
  return Number(digits[0]) * (src.includes("arrow_red") ? -1 : 1);
}

function duration(el: HTMLElement): number | null {
  const m = text(el).match(/^(?:(\d+)h)?\s*(?:(\d+)m)?$/);
  return m && (m[1] || m[2]) ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number | string) => String(n).padStart(2, "0");

function playedAt(el: HTMLElement): Result<string, string> {
  const t = text(el);
  const iso = t.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/);
  if (iso) return ok(`${iso[1]}T${iso[2]}`);
  const us = t.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)$/);
  const month = us ? MONTHS.indexOf(us[1]) + 1 : 0;
  if (!us || month === 0) return err(`unreadable match date "${t}"`);
  const hour = (Number(us[4]) % 12) + (us[7] === "PM" ? 12 : 0);
  return ok(`${us[3]}-${two(month)}-${two(us[2])}T${two(hour)}:${us[5]}:${us[6]}`);
}

function parseRow(row: HTMLElement, index: number): Result<Match, string> {
  const cells = divs(row);
  if (cells.length !== CELLS.length) return err(`match row ${index + 1} has ${cells.length} columns, expected ${CELLS.length}`);
  const [winners, losers, type, ranked, map, rate, date, dur] = cells;
  return playedAt(date).map((at) => {
    const m = {
      playedAt: at,
      winners: names(winners),
      losers: names(losers),
      type: text(type),
      ranked: /^yes$/i.test(text(ranked)),
      map: text(map),
      ratingChange: rating(rate),
      durationMinutes: duration(dur),
    };
    return { key: matchKey(m), ...m };
  });
}

export function parseHistoryPage(html: string): Result<Match[], string> {
  const root = parse(html);
  if (!root.querySelector("h1.content_h1") || !/Match History/.test(text(root.querySelector("h1.content_h1")!)))
    return err("page is not a match history page");
  return Result.combine(root.querySelectorAll("div.rowBg1, div.rowBg2").map(parseRow));
}
