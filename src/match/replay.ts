import { siteOf, type Site } from "./board.ts";
import { groupsOf, type Action, type Replay, type Side, type Turn } from "./model.ts";
import type { MatchEvent, MatchFile } from "./events.ts";
import { closeTurn, createState, type State } from "./state.ts";
import { applyLog, applyStat, applyUse, type Scene } from "./step.ts";

const blank = (i: number, turn: number, at: number, side: Side | null): Action => ({
  i, turn, at, side, kind: "effects", actor: null, name: "", target: null, spot: null, ap: 0, steps: 0, path: [], result: null, nora: 0, cost: 0,
  hits: [], heals: [], kills: [], notes: [], pickups: [], fired: [], marks: [], shifts: [], lines: [],
});

function describe(a: Action, group: MatchEvent[], state: State, turnSide: Side | null) {
  const set = (kind: Action["kind"], actor: number | null, name: string, cost = 0) => Object.assign(a, { kind, actor, name, cost });
  const spell = group.find((e) => e.k === "spell");
  const equip = group.find((e) => e.k === "equip");
  const deploy = group.find((e) => e.k === "deploy");
  const use = group.find((e) => e.k === "use" && e.mode !== "passive" && state.units.get(e.unit)?.side === turnSide);
  const move = group.find((e) => e.k === "move");
  if (group[0].k === "turn") set("start", null, "Turn begins");
  else if (spell) {
    set("spell", null, spell.name, spell.cost);
    a.side = state.sideOf(spell.owner);
    a.spot = [spell.row, spell.col];
    a.target = state.alive().find((u) => u.row === spell.row && u.col === spell.col && u.kind !== "font")?.id ?? a.marks.find((m) => m.on)?.unit ?? null;
  }
  else if (equip) { set("equip", equip.unit, equip.name, equip.cost); a.side = state.sideOf(equip.owner); }
  else if (use?.k === "use") set(use.mode === "attack" ? "attack" : "ability", use.unit, use.ability);
  else if (deploy) set("deploy", deploy.unit, deploy.name, deploy.cost);
  else if (move) set("move", move.unit, "Move");
  else set("effects", null, "Effects");
  if (a.actor !== null) a.side = state.units.get(a.actor)?.side ?? a.side;
}

function reconcileFonts(state: State, group: MatchEvent[]) {
  const paid = new Set(group.flatMap((e) => (e.k === "nora" && e.by > 0 ? [e.from] : [])));
  for (const [id, side] of state.fonts) if (side === 0 && !paid.has(id)) state.fonts.delete(id);
}

const carry = (into: Action, from: Action) => { into.marks.push(...from.marks); into.shifts.push(...from.shifts); };

const worthShowing = (a: Action) => a.kind === "start" || (a.kind === "deploy" && a.turn > 0) || a.steps > 0 || a.ap > 0 || a.nora !== 0 || a.lines.length > 0 || a.kind === "ability";

export function replay({ me, events, over }: MatchFile): Replay {
  const state = createState(events, me);
  const turns: Turn[] = [];
  const actions: Action[] = [];
  const income = new Map<string, number>();
  const sites: Site[] = [];
  const fontIds = new Set(events.flatMap((e) => (e.k === "deploy" && e.kind === "font" ? [e.unit] : [])));
  const fontsPay = events.some((e) => e.k === "nora" && e.by > 0 && fontIds.has(e.from));
  let bank = 0;
  let winner: Side | null = null;
  let closed = false;

  const earn = (e: Extract<MatchEvent, { k: "nora" }>, globe: boolean) => {
    const from = state.units.get(e.from);
    const source = !turns.length && !from ? "Starting nora" : globe ? "Nora globes" : from?.kind === "shrine" && from.side === 0 ? "Shrine" : from?.kind === "font" ? "Nora fonts" : "Abilities";
    income.set(source, (income.get(source) ?? 0) + e.by);
  };

  for (const group of groupsOf(events)) {
    const at = group[0].at;
    const before = { bank, ready: state.ready() };
    if (group[0].k === "turn") turns.push({ n: turns.length + 1, side: state.sideOfTeam(group[0].team), at, seconds: 0, bankStart: bank, bankEnd: bank, unspentAp: 0, idle: [], ready: [], startFonts: [0, 0], fonts: [0, 0], value: [0, 0], board: [], deploys: [], spent: 0 });
    const turn = turns.at(-1);
    const action = blank(actions.length, turn?.n ?? 0, at, turn?.side ?? null);
    const scene: Scene = { state, action, group, turn: turn?.n ?? 0, turnSide: turn?.side ?? null, starting: group[0].k === "turn", granted: new Set(), mover: null };
    const globe = group.some((e) => e.k === "log" && e.key.startsWith("effect.noraglobe.recover"));

    for (const e of group) {
      if (e.k === "deploy") { state.deploy(e, scene.turn); if (turn) turn.deploys.push(e.unit); const site = siteOf(e); if (site && !sites.some((x) => x.unit === site.unit)) sites.push(site); }
      else if (e.k === "stat") applyStat(scene, e);
      else if (e.k === "log") applyLog(scene, e);
      else if (e.k === "use") applyUse(scene, e);
      else if (e.k === "dock") state.dock.set(e.rune, e);
      else if (e.k === "effect") { state.effects.set(`${e.unit}:${e.effect}`, e); action.marks.push({ unit: e.unit, effect: e.effect, name: e.name, on: true }); }
      else if (e.k === "uneffect") { action.marks.push({ unit: e.unit, effect: e.effect, name: state.effects.get(`${e.unit}:${e.effect}`)?.name ?? "", on: false }); state.effects.delete(`${e.unit}:${e.effect}`); }
      else if (e.k === "gain") { const u = state.units.get(e.unit); if (u && !u.uses.some((x) => x.name === e.ability)) u.uses.push({ name: e.ability, mode: e.mode, chosen: 0, triggered: 0 }); }
      else if (e.k === "gone") { const u = state.units.get(e.unit); if (u) u.left ??= scene.turn; }
      else if (e.k === "control") { const side = state.sideOf(e.owner); if (side === null) state.fonts.delete(e.unit); else state.fonts.set(e.unit, side); }
      else if (e.k === "nora") {
        bank += e.by; action.nora += e.by;
        if (e.by > 0) earn(e, globe); else if (turn) turn.spent -= e.by;
        if (e.by > 0 && state.units.get(e.from)?.kind === "font") state.fonts.set(e.from, 0);
      }
      else if (e.k === "end") winner = e.winners.some((id) => state.players.some((p) => p.side === 0 && events.some((x) => x.k === "player" && x.id === id && x.name === p.name))) ? 0 : 1;
      else if (e.k === "move") {
        const u = state.units.get(e.unit);
        if (!u) continue;
        [u.row, u.col] = e.to;
        if (!e.walked) continue;
        scene.mover = u.id;
        u.steps++;
        action.steps++;
        if (!action.path.length) action.path.push(e.from);
        action.path.push(e.to);
      }
    }
    if (scene.starting && turn) {
      if (turn.side === 0 && fontsPay) reconcileFonts(state, group);
      turn.startFonts = state.fontCount();
    }
    describe(action, group, state, scene.turnSide);
    if (worthShowing(action)) actions.push(action);
    else if (actions.length && (action.marks.length || action.shifts.length)) carry(actions[actions.length - 1], action);
    const next = events[events.indexOf(group[group.length - 1]) + 1];
    if (turn && next?.k === "turn") closeTurn(state, turn, actions, next.at, next.g === group[0].g ? before : { bank, ready: state.ready() });
    if (turn && !next) { closeTurn(state, turn, actions, group[group.length - 1].at, before, true); closed = true; }
  }
  return {
    players: state.players, units: [...state.units.values()], turns, actions, sites, first: turns[0]?.side ?? null, income: [...income].map(([source, amount]) => ({ source, amount })),
    partial: !events.some((e) => e.k === "start"), rejoined: events.some((e) => e.k === "rejoin"), over: over && closed, winner, startedAt: events[0]?.at ?? 0, endedAt: events.at(-1)?.at ?? 0,
  };
}
