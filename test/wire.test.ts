import { test } from "node:test";
import assert from "node:assert/strict";
import { okAsync, errAsync } from "neverthrow";
import type { Rune, SeenMatch } from "../src/domain.ts";
import { createFramer } from "../src/wire/frames.ts";
import { createPcapReader, type Segment } from "../src/wire/pcap.ts";
import { readFields, ints } from "../src/wire/protobuf.ts";
import { createRecorder } from "../src/wire/recorder.ts";
import { namesIn, withRuneNames } from "../src/wire/rune-names.ts";
import { createOutbox } from "../src/worker/outbox.ts";

const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
/** Builds a message from [field, value] pairs; zeros are left out, as protobuf does. */
const pb = (...fields: [number, number | string | Buffer][]): Buffer =>
  Buffer.concat(fields.filter(([, v]) => v !== 0).map(([f, v]) => {
    if (typeof v === "number") return Buffer.from([...varint(f * 8), ...varint(v)]);
    const b = Buffer.from(v);
    return Buffer.concat([Buffer.from([...varint(f * 8 + 2), ...varint(b.length)]), b]);
  }));
const frame = (body: Buffer, type = 0x40000) => {
  const head = Buffer.alloc(12);
  head.writeUInt32BE(body.length + 8, 0);
  head.writeInt32BE(-1, 4);
  head.writeUInt32BE(type, 8);
  return Buffer.concat([head, body]);
};
const actions = (...list: [number, Buffer][]) => frame(pb(...list.map(([kind, b]): [number, Buffer] => [1, pb([1, kind], [kind, b])])));
const player = (name: string, faction: number, id: number): [number, Buffer] => [40, pb([1, name], [3, faction], [4, id])];
const card = (message: number, factionField: number) => (owner: string, number: number, name: string, ...factions: number[]): [number, Buffer] =>
  [message, pb([1, owner], [2, number], [3, name], [factionField, Buffer.from(factions)])];
const [champion, spell] = [card(4, 10), card(5, 8)];
const docked = (runeId: number, cardNumber: number): [number, Buffer] => [3, pb([1, runeId], [3, cardNumber])];
const logged = (runeId: number, name: string): [number, Buffer] => [29, pb([1, pb([2, `<info type="idol" id="7" rune="${runeId}">${name}</info>`])])];
const over = (winner: number, loser: number): [number, Buffer] => [32, pb([1, pb([1, winner], [2, 188])], [2, pb([1, loser], [2, 739])])];

const match = Buffer.concat([
  frame(pb([1, "hello"]), 0x20001), actions(player("Them", 8, 0), player("Me", 5, 1)),
  actions(docked(33, 32), docked(34, 32), docked(35, 30)),
  actions(champion("Them", 60, "Shrine", 8), champion("", 61, "Wild Nora Font"), champion("Me", 30, "champion.name.9", 5), champion("Me", 31, "champion.name.9", 5), spell("Me", 32, "spell.name.4", 5, 4)),
  actions(champion("Them", 3, "champion.name.7", 4, 8)), actions(champion("Them", 4, "relic.name.7", 4)), actions(champion("Them", 62, "champion.name.8", 1)),
  actions(logged(5, "relic.name.7"), logged(5, "relic.name.7"), logged(8, "relic.name.7"), logged(64, "relic.name.7"), logged(-1, "champion.name.8")), frame(Buffer.alloc(0), 0x400c8), actions(over(1, 0)),
]);
const rune = (kind: Rune["kind"], id: number): Rune => ({ kind, id, name: `${kind}.name.${id}` });
const players = {
  winners: [{ name: "Me", factions: ["K'thir Forest"], runes: [rune("champion", 9), rune("champion", 9), rune("spell", 4), rune("spell", 4)] }],
  losers: [{ name: "Them", factions: ["Shattered Peaks", "Underdepths"], runes: [rune("champion", 7), rune("relic", 7), rune("relic", 7)] }],
};
const sides = (found: SeenMatch[]) => found.map(({ winners, losers }) => ({ winners, losers }));

const FIRST = 2 ** 32 - 100;
const segments = (data: Buffer, size = 40): Segment[] =>
  Array.from({ length: Math.ceil(data.length / size) }, (_, i) => ({ at: 1000 * i, stream: "s", syn: false, seq: (FIRST + i * size) % 2 ** 32, data: data.subarray(i * size, (i + 1) * size) }));
const play = (list: Segment[]) => {
  const [framer, record] = [createFramer(), createRecorder()];
  return list.flatMap(framer).flatMap(record);
};

test("a match is reported once, when it ends, with a split deck's second faction and only the runes each side brought", () => {
  assert.deepEqual(sides(play(segments(match))), [players]);
  assert.deepEqual(play(segments(match).slice(0, -2)), []);
});

test("segments repeated, overlapping or out of order change nothing, even as the sequence number wraps", () => {
  const s = segments(match);
  const overlap = { ...s[2], data: Buffer.concat([s[2].data, s[3].data.subarray(0, 10)]) };
  assert.deepEqual(sides(play([s[0], s[2], s[1], s[1], overlap, s[4], s[3], ...s.slice(5), s[2]])), [players]);
});

test("joining in the middle of a message, it picks up at the next one", () => {
  const tail = { at: 0, stream: "s", syn: false, seq: 1, data: Buffer.alloc(30, 0xee) };
  assert.deepEqual(sides(play([tail, { ...tail, seq: 31, data: match }])), [players]);
});

test("a segment that never arrives costs only what was around it, even when the game sends little", () => {
  const s = segments(Buffer.concat([frame(Buffer.alloc(60), 0x20001), match]), 72);
  assert.deepEqual(sides(play([{ ...s[0], data: s[0].data.subarray(0, 30) }, ...s.slice(1).map((x) => ({ ...x, at: x.at * 10 }))])), [players]);
});

test("a match joined too late to know the players is not reported, and the next one is", () => {
  assert.deepEqual(sides(play([{ at: 0, stream: "s", syn: false, seq: 1, data: Buffer.concat([actions(over(0, 1)), match]) }])), [players]);
});

test("a stretch the capture missed is marked on the first message after it", () => {
  const first = actions(player("Them", 8, 0)), second = actions(player("Me", 5, 1)), third = actions(over(1, 0));
  const framer = createFramer();
  const at = (ms: number, seq: number, data: Buffer): Segment => ({ at: ms, stream: "s", syn: false, seq, data });
  const seq2 = 1 + first.length, seq3 = seq2 + second.length;
  const read = [at(0, 1, first), at(1000, seq3, third), at(7000, seq3 + third.length, first)].flatMap(framer);
  assert.deepEqual(read.map((f) => Boolean(f.lost)), [false, true, false]);
});

test("rejoining a match keeps its start; a new pair of players starts a new one", () => {
  const start = actions(player("Them", 8, 0), player("Me", 5, 1));
  const at = (ms: number, seq: number, data: Buffer): Segment => ({ at: ms, stream: String(seq), syn: false, seq, data });
  assert.equal(play([at(0, 1, start), at(5000, 2, start), at(9000, 3, actions(over(1, 0)))])[0].startedAt, "1970-01-01T00:00:00.000Z");
  const other = play([at(0, 1, start), at(5000, 2, actions(player("New", 1, 0), player("Me", 5, 1))), at(9000, 3, actions(over(0, 1)))]);
  assert.deepEqual([other.length, other[0].startedAt, other[0].winners[0].name], [1, "1970-01-01T00:00:05.000Z", "New"]);
});

test("a capture is read the same whatever size its pieces arrive in, over Wi-Fi, a VPN or the Windows helper", () => {
  const packet = (link: Buffer) => {
    const tcp = Buffer.alloc(20); tcp.writeUInt16BE(32322, 0); tcp.writeUInt32BE(7, 4); tcp[12] = 5 << 4;
    const ip = Buffer.alloc(20); ip[0] = 0x45; ip.writeUInt16BE(45, 2); ip[9] = 6;
    const body = Buffer.concat([link, ip, tcp, Buffer.from("hello"), Buffer.alloc(3)]);
    const head = Buffer.alloc(16); head.writeUInt32LE(10, 0); head.writeUInt32LE(500_000, 4); head.writeUInt32LE(body.length, 8);
    return Buffer.concat([head, body]);
  };
  const capture = (type: number, link: Buffer) => {
    const head = Buffer.alloc(24); head.writeUInt32LE(0xa1b2c3d4, 0); head.writeUInt32LE(type, 20);
    return Buffer.concat([head, packet(link), packet(link)]);
  };
  for (const file of [capture(1, Buffer.alloc(14)), capture(0, Buffer.alloc(4)), capture(101, Buffer.alloc(0))]) {
    const read = createPcapReader();
    const found = [...file].flatMap((b) => read(Buffer.from([b])) ?? []);
    assert.deepEqual(found.map((s) => [s.at, s.seq, s.data.toString()]), [[10_500, 7, "hello"], [10_500, 7, "hello"]]);
  }
  assert.equal(createPcapReader()(Buffer.alloc(24, 1)), null);
});

test("broken protobuf is refused, and a list of numbers reads the same packed or not", () => {
  assert.ok(readFields(Buffer.from([0x0a, 50, 1])).isErr());
  assert.deepEqual(ints(readFields(pb([7, Buffer.from([5, 4])]))._unsafeUnwrap(), 7), [5, 4]);
  assert.deepEqual(ints(readFields(pb([7, 5], [7, 4]))._unsafeUnwrap(), 7), [5, 4]);
});

test("the outbox keeps what the server has not accepted", async () => {
  let up = false;
  const sent: number[][] = [];
  const box = createOutbox<number>((items) => (up ? (sent.push(items), okAsync(undefined)) : errAsync("down")));
  box.add(1);
  assert.ok((await box.flush()).isErr());
  box.add(2);
  up = true;
  assert.deepEqual([(await box.flush())._unsafeUnwrap(), (await box.flush())._unsafeUnwrap(), sent], [2, 0, [[1, 2]]]);
});

test("rune codes become names from the game's text, and unknown ones stay as they are", () => {
  const names = namesIn("\u0000junk champion.name.9=Elsari Mason\r\nchampion.desc.9=Builds.\r\nspell.name.4=Fire for Effect\r\n");
  const [m] = play(segments(match)).map((found) => withRuneNames(found, names));
  assert.deepEqual(m.winners[0].runes.map((r) => r.name), ["Elsari Mason", "Elsari Mason", "Fire for Effect", "Fire for Effect"]);
  assert.equal(m.losers[0].runes[0].name, "champion.name.7");
});
