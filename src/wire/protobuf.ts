import { Result, err, ok } from "neverthrow";

/** A message's fields by number, each holding every value it was given. Only the two kinds the game uses here are kept. */
export type Fields = { ints: Map<number, number[]>; bytes: Map<number, Buffer[]> };

const VARINT = 0, FIXED64 = 1, BYTES = 2, FIXED32 = 5;
const MAX_VARINT_BYTES = 10;

const negative = (b: Buffer) => Number(BigInt.asIntN(64, b.reduceRight((sum, byte) => (sum << 7n) | BigInt(byte & 127), 0n)));

function varint(b: Buffer, from: number): { value: number; next: number } | null {
  let value = 0;
  for (let i = 0; i < MAX_VARINT_BYTES && from + i < b.length; i++) {
    value += (b[from + i] & 127) * 2 ** (7 * i);
    if (b[from + i] < 128) return { value: i === MAX_VARINT_BYTES - 1 ? negative(b.subarray(from, from + i + 1)) : value, next: from + i + 1 };
  }
  return null;
}

const add = <T>(to: Map<number, T[]>, key: number, value: T) => void to.set(key, [...(to.get(key) ?? []), value]);

export function readFields(b: Buffer): Result<Fields, string> {
  const out: Fields = { ints: new Map(), bytes: new Map() };
  for (let i = 0; i < b.length; ) {
    const key = varint(b, i);
    if (!key) return err("cut short in a field number");
    const [field, kind] = [Math.floor(key.value / 8), key.value % 8];
    i = key.next;
    if (kind === FIXED64 || kind === FIXED32) {
      i += kind === FIXED64 ? 8 : 4;
      continue;
    }
    const v = varint(b, i);
    if (!v || (kind !== VARINT && kind !== BYTES)) return err(`unreadable field ${field}`);
    i = v.next;
    if (kind === VARINT) {
      add(out.ints, field, v.value);
      continue;
    }
    if (i + v.value > b.length) return err(`field ${field} runs past the end`);
    add(out.bytes, field, b.subarray(i, i + v.value));
    i += v.value;
  }
  return ok(out);
}

/** Protobuf leaves a zero out altogether, so a missing number is 0. */
export const int = (f: Fields, field: number) => f.ints.get(field)?.at(-1) ?? 0;
export const text = (f: Fields, field: number) => f.bytes.get(field)?.at(-1)?.toString("utf8") ?? "";
export const all = (f: Fields, field: number) => f.bytes.get(field) ?? [];

/** A list of numbers, which may be packed into one value or sent one at a time. */
export function ints(f: Fields, field: number): number[] {
  const out = [...(f.ints.get(field) ?? [])];
  for (const b of all(f, field))
    for (let v = varint(b, 0); v; v = varint(b, v.next)) out.push(v.value);
  return out;
}
