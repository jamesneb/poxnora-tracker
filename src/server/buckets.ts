export const RANGES = ["7", "30", "90", "365", "all"] as const;
export type Range = (typeof RANGES)[number];
export type Bucket = "day" | "week" | "month";
export type Point = { start: string; matches: number };
/** `n` matches that happened on `day` (YYYY-MM-DD). */
export type DayCount = { day: string; n: number };

const DAY_MS = 864e5;
const DAILY_UP_TO_DAYS = 180;
const WEEKLY_UP_TO_DAYS = 730;

export const dayOf = (iso: string) => iso.slice(0, 10);
export const isRange = (s: string): s is Range => (RANGES as readonly string[]).includes(s);

/** Start of the range as `YYYY-MM-DDTHH:MM:SS`, which sorts correctly against both match times and ISO instants. */
export const rangeStart = (range: Range, now: Date) =>
  range === "all" ? null : new Date(now.getTime() - Number(range) * DAY_MS).toISOString().slice(0, 19);

export function bucketFor(firstDay: string, lastDay: string): Bucket {
  const days = (Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS;
  return days <= DAILY_UP_TO_DAYS ? "day" : days <= WEEKLY_UP_TO_DAYS ? "week" : "month";
}

export function bucketStart(day: string, bucket: Bucket): string {
  if (bucket === "day") return day;
  if (bucket === "month") return `${day.slice(0, 7)}-01`;
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
}

function nextStart(start: string, bucket: Bucket): string {
  const d = new Date(`${start}T00:00:00Z`);
  if (bucket === "month") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCDate(d.getUTCDate() + (bucket === "week" ? 7 : 1));
  return d.toISOString().slice(0, 10);
}

/** One point per bucket from `first` to `last`, with zeros where nothing happened. */
export function series(counts: DayCount[], first: string, last: string, bucket: Bucket): Point[] {
  const byStart = new Map<string, number>();
  for (const { day, n } of counts) byStart.set(bucketStart(day, bucket), (byStart.get(bucketStart(day, bucket)) ?? 0) + n);
  const out: Point[] = [];
  for (let s = bucketStart(first, bucket); s <= last; s = nextStart(s, bucket)) out.push({ start: s, matches: byStart.get(s) ?? 0 });
  return out;
}
