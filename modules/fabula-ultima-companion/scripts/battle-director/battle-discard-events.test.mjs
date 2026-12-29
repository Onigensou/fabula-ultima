// A save loaded over a battle with a conflict event: what the event put on the
// combatants must go with the battle (battle-discard.js, conflict-event-runtime.js).
// Real events and real runtime; the battle's stop is a stand-in that does what
// director-boot stopNow does in this order: halt, afterHalt, delete the tokens.
// Run: node scripts/battle-director/battle-discard-events.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createBattleDiscard, END_BUDGET_MS, CLEAR_BUDGET_MS } from "./battle-discard.js";

const NS = "fabula-ultima-companion";
const say = console.log;
let n = 0, failed = 0;
const t = async (name, fn) => {
  const keep = [console.log, console.warn, console.error, console.debug, console.info];
  console.log = console.warn = console.error = console.debug = console.info = () => {};
  try { await fn(); n++; say("  ok", name); }
  catch (e) { failed++; say("  FAIL", name, "\n   ", e?.stack ?? e); }
  finally { [console.log, console.warn, console.error, console.debug, console.info] = keep; }
};

const deep = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? function* () {} : deep), apply: () => deep, construct: () => deep });
const actorsById = new Map();
Object.assign(globalThis, {
  Hooks: { on() {}, once() {}, off() {}, callAll() {} }, foundry: deep, CONFIG: deep, CONST: deep, ui: deep, Actor: class {}, Item: class {}, ActiveEffect: class {}, Token: class {}, ChatMessage: deep, PIXI: deep, Handlebars: deep, Roll: deep,
  Application: class {}, FormApplication: class {}, Dialog: class {}, AudioHelper: deep, KeyboardManager: deep,
  canvas: { ready: true, scene: null, tokens: { placeables: [], get(id) { return this.placeables.find((x) => x.id === id) ?? null; } }, stage: null, animatePan() {} },
  document: { createElement: () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {} }, addEventListener() {}, appendChild() {}, getContext: () => deep }), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, head: { appendChild() {} }, body: { appendChild() {} } },
  game: { user: { id: "gm", isGM: true }, users: { contents: [], activeGM: { id: "gm" } }, settings: { get: () => null, set: async () => {}, register() {} }, modules: { get: () => null }, scenes: { get: () => null, contents: [] },
    actors: { get: (id) => actorsById.get(id) ?? null, contents: [] }, items: { contents: [], getName: () => null }, socket: { on() {}, emit() {} }, playlists: [], combats: [] },
  fromUuid: async (u) => [...actorsById.values()].find((a) => a.uuid === u) ?? null,
  fromUuidSync: (u) => [...actorsById.values()].find((a) => a.uuid === u) ?? null,
});
globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });

// ── the battlefield ─────────────────────────────────────────────────────────
let k = 0;
function hero(name, { hp = 40, max = 50 } = {}) {
  const id = `a${++k}`;
  const a = { id, uuid: `Actor.${id}`, name, items: [], flags: {}, effects: [], system: { props: { current_hp: hp, max_hp: max, current_mp: 30, max_mp: 40 } },
    async deleteEmbeddedDocuments(_t, ids) { for (const x of ids) if (!a.effects.some((e) => e.id === x)) throw new Error(`ActiveEffect ${x} does not exist!`); a.effects = a.effects.filter((e) => !ids.includes(e.id)); },
    async update(d) { for (const [p, v] of Object.entries(d)) if (p.startsWith("system.props.")) a.system.props[p.slice(13)] = v; } };
  a.effects.get = undefined;
  actorsById.set(id, a);
  return a;
}
const ae = (name, flags = {}) => ({ id: `e${++k}`, name, flags: { [NS]: { directorPermanent: true, ...flags } }, statuses: [], changes: [], system: { tags: [] } });
function battle(eventId, actors, { state = "DECLARE" } = {}) {
  const scene = { id: "field", tokens: { get: () => null, contents: [] }, unset: [], async unsetFlag(_n, key) { scene.unset.push(key); }, flags: { [NS]: { oniFabula: { general: { conflictEvent: eventId } } } } };
  canvas.scene = scene;
  canvas.tokens.placeables = actors.map((a) => ({ id: `t-${a.id}`, actor: a, document: { id: `t-${a.id}`, actor: a, flags: {} } }));
  const combatants = actors.map((a) => ({ id: `c-${a.id}`, tokenId: `t-${a.id}`, actorUuid: a.uuid, actorDoc: a }));
  return { state, _entriesInFlight: 0, ctx: { payload: null }, dCombat: { scene, started: true, combatants } };
}
const never = () => new Promise(() => {});

let RT = null;
await t("(modules load)", async () => {
  RT = await import("../conflict-event/conflict-event-runtime.js");
  for (const f of ["lightning-storm", "draconic-presence", "dragons-gate", "updraft"]) await import(`../conflict-event/events/${f}.js`);
});

function rig(d, over = {}) {
  const w = { inst: d }, log = [];
  const discard = createBattleDiscard({
    instance: () => w.inst, isStopping: () => false, isMounting: () => false, otherHost: () => null, askHost: async () => null,
    closePrompts() {}, endEvent: async () => {},
    stop: async ({ afterHalt }) => {
      log.push("halt"); d._stopped = true;
      await afterHalt?.();
      log.push("tokens deleted"); canvas.tokens.placeables = [];
      d.state = "STOPPED"; w.inst = null;
    },
    teardownEvent: async (x) => { log.push(`teardown (${canvas.tokens.placeables.length} tokens)`); await RT.teardownConflictEvent(x); },
    force: async () => { log.push("force"); w.inst = null; },
    hasStored: () => false, clearStored: async () => { log.push("clear"); },
    sleep: (ms) => new Promise((r) => setTimeout(r, over.quick ? ms / over.quick : ms)), now: () => Date.now(), ...over,
  });
  return { discard, log };
}

// ── each event ──────────────────────────────────────────────────────────────
const EVENTS = {
  "lightning-storm": () => ae("Lightning Rod"),
  "draconic-presence": () => ae("Draconic Presence", { draconicPresence: { combatId: "c", optionId: "x", cut: { hp: 5, mp: 0 } } }),
  "dragons-gate": () => ae("Gate side", { dragonsGateSide: { home: 1 } }),
  updraft: () => ae("Flying", { updraft: true }),
};
if (RT) {
  say("each event, on a standing hero and on one who is down");
  for (const [id, make] of Object.entries(EVENTS)) {
    await t(`${id}: gone after the discard; the heroes' own effects stay`, async () => {
      const up = hero("Up"), down = hero("Down", { hp: 0 }), other = hero("Other");
      up.effects.push(make(), ae("Wet")); down.effects.push(make()); other.effects.push(ae("Lucky Number"));
      const r = rig(battle(id, [up, down, other]));
      assert.deepEqual(await r.discard.end(), { ended: true, forced: false, forgot: true });
      assert.deepEqual([up, down, other].map((a) => a.effects.map((e) => e.name)), [["Wet"], [], ["Lucky Number"]]);
      assert.deepEqual(r.log, ["halt", "teardown (3 tokens)", "tokens deleted", "clear"]);
    });
    await t(`${id}: gone even when no token is on this screen (the GM looks at another map)`, async () => {
      const up = hero("Up"); up.effects.push(make());
      const d = battle(id, [up]); canvas.tokens.placeables = [];
      await rig(d).discard.end();
      assert.deepEqual(up.effects.map((e) => e.name), []);
    });
  }
  await t("draconic-presence: what the smaller maximum had cut off comes back, once", async () => {
    const a = hero("Up"); a.effects.push(EVENTS["draconic-presence"]());
    const d = battle("draconic-presence", [a]);
    await Promise.all([RT.teardownConflictEvent(d), RT.teardownConflictEvent(d)]); await RT.teardownConflictEvent(d);
    assert.equal(a.system.props.current_hp, 45); assert.deepEqual(a.effects.map((e) => e.name), []);
  });
  await t("no conflict event: nothing is touched", async () => {
    const a = hero("Up"); a.effects.push(EVENTS["lightning-storm"]());
    await rig(battle("none", [a])).discard.end(); assert.equal(a.effects.length, 1);
  });

  say("the limits");
  await t("a teardown that throws: the battle ends all the same, not by force", async () => {
    const r = rig(battle("updraft", [hero("Up")]), { teardownEvent: async () => { throw new Error("boom"); } });
    assert.deepEqual(await r.discard.end(), { ended: true, forced: false, forgot: true }); assert.ok(r.log.includes("tokens deleted"));
  });
  await t("a teardown that hangs: given up after its limit, the stop still runs", async () => {
    const r = rig(battle("updraft", [hero("Up")]), { teardownEvent: never, quick: 50 });
    assert.deepEqual(await r.discard.end(), { ended: true, forced: false, forgot: true }); assert.ok(r.log.includes("tokens deleted"));
  });
  await t("a battle whose ending was cut short before its own teardown is torn down too", async () => {
    const a = hero("Up"); a.effects.push(EVENTS["lightning-storm"]());
    await rig(battle("lightning-storm", [a], { state: "BATTLE_ENDING" })).discard.end();
    assert.deepEqual(a.effects.map((e) => e.name), []);
  });
  await t("a stop somebody else had begun, and a stop that hangs: torn down all the same", async () => {
    for (const stop of [async () => {}, never]) {
      const a = hero("Up"); a.effects.push(EVENTS["lightning-storm"]());
      await rig(battle("lightning-storm", [a]), { stop, quick: 50 }).discard.end();
      assert.deepEqual(a.effects.map((e) => e.name), []);
    }
  });
  await t("what the save itself holds is put back after the discard and stays", async () => {
    const a = hero("Up"); a.effects.push(EVENTS["lightning-storm"]());
    const r = rig(battle("lightning-storm", [a])); await r.discard.end();
    a.effects.push(EVENTS["lightning-storm"]());   // the load's own write
    await new Promise((x) => setTimeout(x, 50)); assert.equal(a.effects.length, 1);
  });
}
await t("director-boot: the teardown runs after the halt and before anything is swept or deleted", () => {
  const src = readFileSync(new URL("./director-boot.js", import.meta.url), "utf8"), body = src.slice(src.indexOf("async function stopNow("));
  const at = ["_instance.halt()", "afterHalt?.()", "battleEndForms(", "sweepTransientAEsAtSceneEnd()", "_instance.stop({ reason })", "cleanupDirectorSpawnedTokens(battleScene)"].map((s) => body.indexOf(s));
  assert.ok(at.every((x) => x > 0), JSON.stringify(at)); assert.deepEqual(at, [...at].sort((a, b) => a - b));
});
// ── what else only the normal battle end puts back ──────────────────────────
say("the other leftovers");
await t("the tidying runs after the stop and before the load; a hang or a throw blocks nothing", async () => {
  const d = battle("none", [hero("Up")]);
  const r = rig(d, { tidy: async (x) => { assert.equal(x, d); r.log.push("tidy"); } });
  assert.equal((await r.discard.end()).forced, false); assert.deepEqual(r.log, ["halt", "teardown (1 tokens)", "tokens deleted", "tidy", "clear"]);
  for (const tidy of [never, () => { throw new Error("boom"); }]) assert.equal((await rig(battle("none", [hero("Up")]), { tidy, quick: 50 }).discard.end()).ended, true);
});
await t("hidden items are back in the bag, in one write; nothing is equipped", async () => {
  const { unhideItems } = await import("./skill-effects.js"), writes = [];
  const item = (id, flags) => ({ id, name: id, flags: { [NS]: flags } });
  const a = { items: [item("book", { hiddenUntilBattleEnd: true }), item("fist", { hiddenUntilBattleEnd: "action", hiddenFromSlot: "main" }), item("sword", {})], updateEmbeddedDocuments: async (_t, u) => writes.push(u) };
  assert.equal(await unhideItems(a), 2); assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].map((u) => [u._id, u[`flags.${NS}.hiddenUntilBattleEnd`], u[`flags.${NS}.hiddenFromSlot`]]), [["book", false, null], ["fist", false, null]]);
  a.items = [a.items[2]]; assert.equal(await unhideItems(a), 0); assert.equal(writes.length, 1);
});
const track = () => { const played = [], stopped = [], snd = { name: "Victory" }, pl = { name: "P", playing: [], sounds: { getName: (x) => (x === "Victory" ? snd : null) }, stopAll: async () => {}, playSound: async () => { played.push(1); pl.playing = [snd]; }, stopSound: async () => { stopped.push(1); pl.playing = []; } }; game.playlists = [pl]; return { played, stopped, pl }; };
await t("the victory music: noted when it starts, stopped by name; never started once the battle is dropped", async () => {
  const { runBattleEndFx } = await import("./battle-end/battle-end-fx.js"), { stopTrackFromAnyPlaylist } = await import("./battle-end/battle-end-transition.js");
  const end = (director) => ({ director, outcome: "victory", promptResult: { bgm: { playMusic: true, name: "Victory" }, fx: { playAnimation: false } } });
  const live = { ctx: {} }; let m = track(); await runBattleEndFx(end(live));
  assert.equal(m.played.length, 1); assert.equal(live._victoryTrack, "Victory"); await stopTrackFromAnyPlaylist(live._victoryTrack); assert.deepEqual(m.pl.playing, []);
  const dropped = { ctx: {}, _discarded: true }; m = track(); await runBattleEndFx(end(dropped)); assert.equal(m.played.length, 0);
  assert.match(readFileSync(new URL("./director-boot.js", import.meta.url), "utf8"), /tidy: tidyDroppedBattle,/);
});
// the two listeners sit in files that need a whole game: their hook, cut out and run on its own
const hookOf = (file) => { const src = readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n"); const at = src.search(/Hooks\.on\("fu-director-stopped", \(\{ reason \} = \{\}\) => \{\n\s*if \(reason !== "save-load"/); assert.ok(at > 0, file); const body = src.slice(src.indexOf("({ reason }", at)); return body.slice(0, body.search(/\n *\}\);/) + body.match(/\n *\}\);/)[0].length - 2); };
await t("field monsters can start a battle again; any other end is left to its result", () => {
  const S = { battle: true, pendingTag: { tag: "x" }, lastP: 1, graceUntil: 0 }, hook = new Function("S", "GRACE_MS", `return ${hookOf("../time-system/field-monsters.js")}`)(S, 1500);
  hook({ reason: "manual" }); assert.equal(S.battle, true); hook({ reason: "save-load" }); assert.equal(S.battle, false); assert.equal(S.pendingTag, null); assert.ok(S.graceUntil > 1000);
});
await t("a stealth map forgets the dropped fight; other maps are not written", () => {
  const scene = (f) => ({ flags: { [NS]: f }, unset: [], unsetFlag(_n, key) { this.unset.push(key); return Promise.resolve(); } }), a = scene({ stealthPendingConflict: { participants: ["t"] } }), b = scene({});
  const hook = new Function("game", "MODULE_ID", "PENDING_FLAG", "TAG", `return ${hookOf("../stealth-system/sm-boot.js")}`)({ user: { isGM: true }, scenes: { contents: [a, b] } }, NS, "stealthPendingConflict", "");
  hook({ reason: "manual" }); assert.deepEqual(a.unset, []); hook({ reason: "save-load" }); assert.deepEqual(a.unset, ["stealthPendingConflict"]); assert.deepEqual(b.unset, []);
});
assert.ok(END_BUDGET_MS > CLEAR_BUDGET_MS);

say(`\n${n} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
