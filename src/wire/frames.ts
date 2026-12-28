import type { Segment } from "./pcap.ts";

/** One message from the game server: four bytes of length, then a sequence number, a type and a protobuf body.
 * `lost` marks the first message after some were lost, because the capture missed part of the stream. */
export type Frame = { at: number; type: number; body: Buffer; lost?: boolean };

const HEADER = 12;
const MAX_FRAME = 8 * 1024 * 1024;
/** Types seen run from 0x2 to 0x400d4; anything far above means these bytes are not the start of a message. */
const MAX_TYPE = 0xfffff;
/** A lost segment is sent again within a second or two, so after this long it was missed by the capture, not the network. */
const GIVE_UP_MS = 5000;
const WRAP = 2 ** 32;

type Stream = { next: number; held: Buffer; waiting: Segment[]; synced: boolean; lost: boolean };

const startsFrame = (b: Buffer) => b.length >= HEADER && b.readUInt32BE(0) >= 8 && b.readUInt32BE(0) <= MAX_FRAME && b.readUInt32BE(8) <= MAX_TYPE;
/** How far `seq` is past `next`, allowing for the counter wrapping round. Negative means already seen. */
const ahead = (seq: number, next: number) => ((seq - next + WRAP * 1.5) % WRAP) - WRAP / 2;

/**
 * Puts TCP segments back in order and cuts them into messages.
 *
 * It usually joins a connection that is already open, so it starts at the first segment that looks like the start of a
 * message. When a missing segment never turns up it starts again the same way, losing only the messages in between.
 */
export function createFramer() {
  const streams = new Map<string, Stream>();

  const cut = (s: Stream, at: number): Frame[] => {
    const out: Frame[] = [];
    while (s.held.length >= HEADER) {
      if (!startsFrame(s.held)) {
        Object.assign(s, { held: Buffer.alloc(0), synced: false, lost: true });
        break;
      }
      const end = 4 + s.held.readUInt32BE(0);
      if (s.held.length < end) break;
      out.push({ at, type: s.held.readUInt32BE(8), body: s.held.subarray(HEADER, end), ...(s.lost ? { lost: true } : {}) });
      s.lost = false;
      s.held = s.held.subarray(end);
    }
    return out;
  };

  const take = (s: Stream, g: Segment): Frame[] => {
    const fresh = g.data.subarray(-ahead(g.seq, s.next));
    s.next = (g.seq + g.data.length) % WRAP;
    if (!s.synced && !startsFrame(fresh)) return [];
    s.synced = true;
    s.held = Buffer.concat([s.held, fresh]);
    return cut(s, g.at);
  };

  return (g: Segment): Frame[] => {
    if (g.syn) {
      streams.set(g.stream, { next: (g.seq + 1) % WRAP, held: Buffer.alloc(0), waiting: [], synced: true, lost: false });
      return [];
    }
    if (!g.data.length) return [];
    const s = streams.get(g.stream) ?? { next: g.seq, held: Buffer.alloc(0), waiting: [], synced: false, lost: false };
    streams.set(g.stream, s);
    s.waiting.push(g);
    s.waiting.sort((a, b) => ahead(a.seq, s.next) - ahead(b.seq, s.next));
    if (g.at - Math.min(...s.waiting.map((w) => w.at)) > GIVE_UP_MS) Object.assign(s, { next: s.waiting[0].seq, held: Buffer.alloc(0), synced: false, lost: true });
    const out: Frame[] = [];
    while (s.waiting.length && ahead(s.waiting[0].seq, s.next) <= 0) {
      const first = s.waiting.shift();
      if (first && ahead(first.seq + first.data.length, s.next) > 0) out.push(...take(s, first));
    }
    return out;
  };
}
