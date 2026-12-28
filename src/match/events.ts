import { z } from "zod";

const Id = z.number().int();
const Text = z.string().max(400);
const event = <K extends string, S extends z.ZodRawShape>(k: K, shape: S) => z.object({ k: z.literal(k), at: z.number(), g: Id, ...shape });

export const STATS = ["hp", "ap", "damage", "defense", "attack", "speed", "range", "minRange", "attacks", "level", "zone", "presence", "relicZone", "class", "race", "maxAp", "cost", "charges", "deckLimit", "points"] as const;
export const KINDS = ["champion", "relic", "shrine", "font"] as const;
export const RUNE_KINDS = ["champion", "spell", "relic", "equipment"] as const;
export const MODES = ["attack", "active", "passive"] as const;
const Arg = z.object({ t: Text, unit: Id.optional() });

export const EventSchema = z.discriminatedUnion("k", [
  event("player", { id: Id, name: Text, faction: Text.nullable() }),
  event("team", { id: Id, players: z.array(Id).max(8) }),
  event("start", {}),
  event("rejoin", {}),
  event("turn", { team: Id }),
  event("deploy", {
    unit: Id, kind: z.enum(KINDS), name: Text, code: Text, owner: Text, row: Id, col: Id, summoned: z.boolean(),
    cost: Id, hp: Id, ap: Id, maxAp: Id, speed: Id, damage: Id, range: Id, defense: Id.optional(), minRange: Id.optional(), size: Id.optional(),
  }),
  event("move", { unit: Id, from: z.tuple([Id, Id]), to: z.tuple([Id, Id]), walked: z.boolean() }),
  event("gain", { unit: Id, ability: Text, mode: z.enum(MODES), rank: Id.optional() }),
  event("use", { unit: Id, ability: Text, mode: z.enum(MODES), status: Id, row: Id, col: Id, rank: Id.optional() }),
  event("lose", { unit: Id, abilities: z.array(Text).max(40) }),
  event("ground", { row: Id, col: Id, flags: z.number().int().min(0) }),
  event("place", { effect: Id, name: Text, owner: Text, row: Id, col: Id, size: Id, radius: Id, turns: Id, good: z.boolean() }),
  event("unplace", { effect: Id }),
  event("gap", {}),
  event("map", { name: Text }),
  event("stat", { unit: Id, stat: z.enum(STATS), by: Id, now: z.boolean() }),
  event("nora", { by: Id, from: Id }),
  event("dock", { rune: Id, kind: z.enum(RUNE_KINDS), name: Text, cost: Id, status: Id }),
  event("spell", { owner: Text, name: Text, rune: Id, cost: Id, row: Id, col: Id }),
  event("equip", { owner: Text, name: Text, unit: Id, cost: Id }),
  event("effect", { unit: Id, effect: Id, name: Text, good: z.boolean(), category: Id, turns: Id }),
  event("uneffect", { unit: Id, effect: Id }),
  event("control", { unit: Id, owner: Text }),
  event("gone", { unit: Id }),
  event("log", { key: Text, text: z.string().max(1000), args: z.array(Arg).max(12) }),
  event("end", { winners: z.array(Id), losers: z.array(Id) }),
]);
export type MatchEvent = z.infer<typeof EventSchema>;
export type EventOf<K extends MatchEvent["k"]> = Extract<MatchEvent, { k: K }>;

export const MATCH_ID = /^\d{8}-\d{9}$/;
export const matchId = (at: number) => new Date(at).toISOString().replace(/[-:.Z]/g, "").replace("T", "-");
export const startOf = (id: string) => `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}T${id.slice(9, 11)}:${id.slice(11, 13)}:${id.slice(13, 15)}.${id.slice(15)}Z`;

export const MatchFileSchema = z.object({ id: z.string().regex(MATCH_ID), me: z.string().min(1).max(100), over: z.boolean(), events: z.array(EventSchema).max(100_000) });
export type MatchFile = z.infer<typeof MatchFileSchema>;

export const MatchPartSchema = MatchFileSchema.extend({ from: z.number().int().min(0) });
export type MatchPart = z.infer<typeof MatchPartSchema>;
