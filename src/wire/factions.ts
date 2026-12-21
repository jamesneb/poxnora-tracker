import type { Faction } from "../domain.ts";

/** In the order of the game's own list, which starts at 1. */
const BY_NUMBER: (Faction | undefined)[] = [
  undefined, "Forsaken Wastes", "Sundered Lands", "Ironfist Stronghold", "Underdepths", "K'thir Forest", "Forglar Swamp", "Savage Tundra", "Shattered Peaks",
];
export const named = (numbers: number[]) => numbers.flatMap((n) => BY_NUMBER[n] ?? []);
