import type { EventOf } from "./events.ts";

export type Cell = [row: number, col: number];
export type Square = [x: number, y: number];
export type SiteKind = "font" | "shrine";
export type Site = { unit: number; kind: SiteKind; cells: Cell[]; zone: Cell[] };

export const ZONE_STEPS = 3;
const WIDTH: Record<SiteKind, number> = { font: 1, shrine: 2 };

export const squareOf = ([row, col]: Cell): Square => [col + Math.ceil(row / 2), Math.floor(row / 2) - col];
export const cellOf = ([x, y]: Square): Cell => [x + y, x - Math.ceil((x + y) / 2)];
export const steps = (a: Cell, b: Cell) => {
  const [[ax, ay], [bx, by]] = [squareOf(a), squareOf(b)];
  return Math.abs(ax - bx) + Math.abs(ay - by);
};

const gap = (from: number, width: number, to: number) => Math.max(0, from - to, to - (from + width - 1));

export function siteOf(e: EventOf<"deploy">): Site | null {
  if (e.kind !== "font" && e.kind !== "shrine") return null;
  const width = WIDTH[e.kind];
  const [x, y] = squareOf([e.row, e.col]);
  const cells: Cell[] = [];
  const zone: Cell[] = [];
  for (let dx = -ZONE_STEPS; dx < width + ZONE_STEPS; dx++) {
    for (let dy = -ZONE_STEPS; dy < width + ZONE_STEPS; dy++) {
      const far = gap(x, width, x + dx) + gap(y, width, y + dy);
      if (far > ZONE_STEPS) continue;
      (far === 0 ? cells : zone).push(cellOf([x + dx, y + dy]));
    }
  }
  return { unit: e.unit, kind: e.kind, cells, zone };
}
