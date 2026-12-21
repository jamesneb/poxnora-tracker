import { all, readFields, type Fields } from "./protobuf.ts";

/** The frame that carries what happens in a match, as a list of small messages. */
export const GAME_ACTIONS = 0x40000;
export type Action = { kind: number; fields: Fields };

/** Each entry names its kind in field 1 and holds one message, under that message's own number. Unreadable ones are skipped. */
export const actionsIn = (body: Buffer): Action[] =>
  readFields(body).map((f) => all(f, 1)).unwrapOr([]).flatMap((entry) =>
    readFields(entry).map((e) => [...e.bytes].flatMap(([kind, values]) => values.flatMap((v) => readFields(v).map((fields) => [{ kind, fields }]).unwrapOr([])))).unwrapOr([]));
