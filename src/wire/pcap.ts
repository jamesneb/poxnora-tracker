/** Reads the capture format `tcpdump -w -` writes, as it arrives, and hands over the TCP segments inside. */
export type Segment = { at: number; stream: string; seq: number; syn: boolean; data: Buffer };

const FILE_HEADER = 24;
const RECORD_HEADER = 16;
const MAX_RECORD = 1 << 20;
const MAGIC: Record<number, { little: boolean; perSecond: number }> = {
  0xd4c3b2a1: { little: true, perSecond: 1e6 }, 0xa1b2c3d4: { little: false, perSecond: 1e6 },
  0x4d3cb2a1: { little: true, perSecond: 1e9 }, 0xa1b23c4d: { little: false, perSecond: 1e9 },
};
/** Bytes before the IP packet, by link type: Ethernet, loopback and VPN tunnels, and bare IP. */
const LINK_HEADER: Record<number, number> = { 1: 14, 0: 4, 108: 4, 12: 0, 101: 0 };
const TCP = 6;
const SYN = 2;

function segment(ip: Buffer, at: number): Segment | null {
  const v6 = ip.length > 0 && ip[0] >> 4 === 6;
  if (ip.length < (v6 ? 40 : 20) || (!v6 && ip[0] >> 4 !== 4) || ip[v6 ? 6 : 9] !== TCP) return null;
  const start = v6 ? 40 : (ip[0] & 15) * 4;
  const end = Math.min(ip.length, v6 ? 40 + ip.readUInt16BE(4) : ip.readUInt16BE(2));
  if (end < start + 20) return null;
  const tcp = ip.subarray(start, end);
  const addresses = ip.subarray(v6 ? 8 : 12, v6 ? 40 : 20).toString("hex");
  return { at, stream: `${addresses}:${tcp.readUInt32BE(0)}`, seq: tcp.readUInt32BE(4), syn: (tcp[13] & SYN) !== 0, data: tcp.subarray((tcp[12] >> 4) * 4) };
}

/** Feed it chunks of any size. Answers null once the bytes turn out not to be a capture, after which it must be replaced. */
export function createPcapReader() {
  let held: Buffer = Buffer.alloc(0);
  let file: { little: boolean; perSecond: number; skip: number } | null = null;
  const u32 = (at: number) => (file?.little ? held.readUInt32LE(at) : held.readUInt32BE(at));

  return (chunk: Buffer): Segment[] | null => {
    held = Buffer.concat([held, chunk]);
    if (!file) {
      if (held.length < FILE_HEADER) return [];
      const kind = MAGIC[held.readUInt32BE(0)];
      if (!kind) return null;
      const skip = LINK_HEADER[(kind.little ? held.readUInt32LE(20) : held.readUInt32BE(20)) & 0xffff];
      if (skip === undefined) return null;
      file = { ...kind, skip };
      held = held.subarray(FILE_HEADER);
    }
    const out: Segment[] = [];
    while (held.length >= RECORD_HEADER) {
      const size = u32(8);
      if (size > MAX_RECORD) return null;
      if (held.length < RECORD_HEADER + size) break;
      const found = segment(held.subarray(RECORD_HEADER + file.skip, RECORD_HEADER + size), (u32(0) + u32(4) / file.perSecond) * 1000);
      if (found) out.push(found);
      held = held.subarray(RECORD_HEADER + size);
    }
    return out;
  };
}
