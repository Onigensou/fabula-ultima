// Loading a save while a battle runs (battle-discard.js, save-core.js, save-ui.js).
//   A. the decisions: no battle, running, ending, stuck, elsewhere, only stored
//   B. save-core: scripted loads end it unasked, "ask" changes nothing, bad slots end nothing
//   C. save menu: the question, Cancel as the default, the answer
//   D. a dropped battle's ending sequence and scene change do nothing any more
// Run: node scripts/battle-director/battle-discard.test.mjs
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createBattleDiscard, END_BUDGET_MS, CLEAR_BUDGET_MS, HOST_BUDGET_MS, STOP_LIMIT_MS, ASK_LIVE_MS, DISCARD_REASON } from "./battle-discard.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
let n = 0, failed = 0;
const say = console.log;
const t = async (name, fn) => {
  const keep = [console.log, console.warn, console.error, console.debug, console.info];
  console.log = console.warn = console.error = console.debug = console.info = () => {};
  try { await fn(); n++; say("  ok", name); }
  catch (e) { failed++; say("  FAIL", name, "\n   ", e?.stack ?? e); }
  finally { [console.log, console.warn, console.error, console.debug, console.info] = keep; }
};
const never = () => new Promise(() => {});

// ── A virtual clock: sleeps resolve in order, nothing really waits ──────────
function clock() {
  let at = 0; const q = [];
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  return {
    now: () => at,
    sleep: (ms) => new Promise((r) => q.push({ due: at + ms, r })),
    async run(p) {
      let done = false, out, err;
      p.then((v) => { done = true; out = v; }, (e) => { done = true; err = e; });
      for (let i = 0; i < 5000; i++) {
        await flush();
        if (done) { if (err) throw err; return out; }
        if (!q.length) throw new Error("nothing left to wait for, and not done: the load would hang");
        q.sort((a, b) => a.due - b.due);
        const e = q.shift(); at = Math.max(at, e.due); e.r();
      }
      throw new Error("never finished");
    },
  };
}

function rig(over = {}) {
  const c = clock(), log = [];
  const w = { inst: null, stored: false, mounting: false, host: null, stopping: false };
  const d = createBattleDiscard({
    instance: () => w.inst, isStopping: () => w.stopping, stoppingSince: () => w.since ?? null, askHostLive: async () => w.hostLive, isMounting: () => w.mounting, otherHost: () => w.host,
    askHost: async () => { log.push("askHost"); w.host = null; return { ok: true, forced: false }; },
    closePrompts: () => log.push("closePrompts"),
    endEvent: async () => { log.push("endEvent"); },
    stop: async ({ reason, afterHalt }) => { log.push(`stop:${reason}`); await afterHalt?.(); log.push("swept"); w.inst = null; },
    teardownEvent: async () => { log.push("teardown"); },
    force: async () => { log.push("force"); w.inst = null; },
    hasStored: () => w.stored,
    clearStored: async () => { log.push("clear"); w.stored = false; },
    sleep: c.sleep, now: c.now, ...over,
  });
  return { c, log, w, d };
}
const battle = (state = "DECLARE", more = {}) => ({ state, _entriesInFlight: 0, ...more });

say("A. decisions");
await t("no battle, nothing stored: nothing is touched, no time passes", async () => {
  const r = rig();
  assert.equal(r.d.current(), null);
  assert.deepEqual(await r.c.run(r.d.end()), { ended: false, forced: false, forgot: false });
  assert.deepEqual(r.log, []); assert.equal(r.c.now(), 0);
});
await t("a battle that is only stored is forgotten without counting as one", async () => {
  const r = rig(); r.w.stored = true;
  assert.equal(r.d.current(), null);
  assert.deepEqual(await r.c.run(r.d.end()), { ended: false, forced: false, forgot: true });
  assert.deepEqual(r.log, ["clear"]);
});
await t("running: stopped the cancelled way, then forgotten", async () => {
  const r = rig(); const b = r.w.inst = battle(); r.w.stored = true;
  assert.deepEqual(r.d.current(), { phase: "running", here: true, hostName: null });
  assert.deepEqual(await r.c.run(r.d.end()), { ended: true, forced: false, forgot: true });
  assert.equal(b._discarded, true);
  assert.deepEqual(r.log, ["closePrompts", "endEvent", `stop:${DISCARD_REASON}`, "teardown", "swept", "clear"]);
  assert.ok(r.c.now() < 1000, "quick");
});
await t("ending: waits until the last step is really over", async () => {
  const r = rig(); const b = r.w.inst = battle("BATTLE_ENDING", { _entriesInFlight: 1 });
  assert.equal(r.d.current().phase, "ending");
  r.c.sleep(6000).then(() => { r.log.push("sequence over"); b._entriesInFlight = 0; });
  const out = await r.c.run(r.d.end());
  assert.equal(out.forced, false);
  assert.ok(r.log.indexOf("sequence over") < r.log.indexOf("clear"));
  assert.ok(r.log.includes("teardown"), "torn down here as well: the ending may have been cut short before its own");
});
await t("ending: a stop already under way counts as ending", async () => {
  const r = rig(); r.w.inst = battle("DECLARE"); r.w.stopping = true;
  assert.equal(r.d.current().phase, "ending");
});
await t("stuck: a stop that never returns is dropped by force after the limit", async () => {
  const r = rig({ stop: never }); r.w.inst = battle("DECLARE", { _entriesInFlight: 1 }); r.w.stored = true;
  const out = await r.c.run(r.d.end());
  assert.deepEqual(out, { ended: true, forced: true, forgot: true });
  assert.deepEqual(r.log.slice(-2), ["force", "clear"]);
  assert.ok(r.c.now() >= END_BUDGET_MS && r.c.now() < END_BUDGET_MS + 1000, `took ${r.c.now()}`);
});
await t("stuck: a step still running after the stop is forced too", async () => {
  const r = rig(); r.w.inst = battle("RESOLVE", { _entriesInFlight: 1 });
  assert.equal((await r.c.run(r.d.end())).forced, true); assert.ok(r.log.includes("force"));
});
await t("a stop that throws: forced, still answered", async () => {
  const r = rig({ stop: async () => { throw new Error("boom"); } }); r.w.inst = battle();
  assert.equal((await r.c.run(r.d.end())).forced, true);
});
await t("everything hangs at once: the answer still comes, inside the sum of the limits", async () => {
  const r = rig({ stop: never, endEvent: never, teardownEvent: never, force: never, clearStored: never }); r.w.inst = battle();
  assert.equal((await r.c.run(r.d.end())).ended, true);
  assert.ok(r.c.now() <= END_BUDGET_MS + 3 * CLEAR_BUDGET_MS + 1000, `took ${r.c.now()}`);
});
await t("a page still mounting the saved battle: waits for it, then ends it", async () => {
  const r = rig(); r.w.mounting = true;
  assert.equal(r.d.current().phase, "running");
  r.c.sleep(2000).then(() => { r.w.mounting = false; r.w.inst = battle("TURN_START"); });
  await r.c.run(r.d.end());
  assert.ok(r.log.includes(`stop:${DISCARD_REASON}`));
});
await t("hosted by another GM: that client is asked, by name", async () => {
  const r = rig(); r.w.host = { name: "GM 2" };
  assert.deepEqual(r.d.current(), { phase: "running", here: false, hostName: "GM 2" });
  assert.equal((await r.c.run(r.d.end())).forced, false);
  assert.deepEqual(r.log, ["askHost", "clear"]);
});
await t("the other GM never answers: loads all the same", async () => {
  const r = rig({ askHost: never }); r.w.host = { name: "GM 2" };
  assert.equal((await r.c.run(r.d.end())).forced, true);
  assert.ok(r.c.now() <= HOST_BUDGET_MS + 1000); assert.ok(r.log.includes("clear"));
});

// What forbids saving: a battle that is alive, never what is left over of one.
await t("saving: closed while a battle runs, ends or is being mounted; open without one", async () => {
  const r = rig(); assert.equal(r.d.live(), null); r.w.stored = true; assert.equal(r.d.live(), null, "only stored: nobody runs it");
  r.w.inst = battle(); assert.equal(r.d.live().phase, "running"); r.w.inst = battle("BATTLE_ENDING"); assert.equal(r.d.live().phase, "ending", "the victory screen is still the battle");
  r.w.inst = null; r.w.mounting = true; assert.ok(r.d.live()); r.w.mounting = false; assert.equal(r.d.live(), null);
});
await t("saving: a battle that stopped by itself and that nobody cleans up is not one; a load still clears it", async () => {
  for (const b of [battle("STOPPED"), battle("RESOLVE", { _stopped: true })]) { const r = rig(); r.w.inst = b; assert.equal(r.d.live(), null); assert.equal(await r.d.liveAnywhere(), null); assert.ok(r.d.current()); assert.equal((await r.c.run(r.d.end())).ended, true); }
});
await t("saving: closed during the clean-up, open again when the clean-up hangs", async () => {
  const r = rig(); r.w.inst = battle("STOPPED", { _stopped: true }); r.w.stopping = true; r.w.since = 0;
  assert.ok(r.d.live()); await r.c.run(r.c.sleep(STOP_LIMIT_MS - 1)); assert.ok(r.d.live()); await r.c.run(r.c.sleep(2)); assert.equal(r.d.live(), null);
});
await t("saving: another GM's battle counts only when that client says it runs one", async () => {
  const r = rig(); r.w.host = { name: "GM 2" }; r.w.hostLive = true; assert.equal((await r.c.run(r.d.liveAnywhere())).hostName, "GM 2");
  r.w.hostLive = false; assert.equal(await r.c.run(r.d.liveAnywhere()), null);
  for (const ask of [never, async () => { throw new Error("no handler"); }, () => { throw new Error("no socket"); }]) { const q = rig({ askHostLive: ask }); q.w.host = { name: "GM 2" }; assert.equal(await q.c.run(q.d.liveAnywhere()), null); assert.ok(q.c.now() <= ASK_LIVE_MS); }
});

// ── B. save-core ────────────────────────────────────────────────────────────
function core({ discard = null, gm = true, slots = {}, onApply = null } = {}) {
  const log = [];
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, performance,
    ui: { notifications: { info() {}, warn() {}, error() {} } },
    Hooks: { callAll: (h) => log.push(`hook:${h}`) },
    game: { user: { isGM: gm }, actors: Object.assign([], { get: () => null }), scenes: { active: null } },
  });
  ctx.globalThis = ctx;
  ctx.FUCompanion = { isPrimaryGM: () => gm, primaryGM: () => null, api: { experimental: { battleDirector: discard ? { discard } : {} } } };
  ctx.SaveSystem = {
    MODULE_ID: "m", SAVE_VERSION: 3, SLOT_COUNT: 9,
    getExtractors: () => [{ key: "x", critical: true, extract: async () => 1, apply: async (_c, v) => { log.push(`apply:${v}`); await onApply?.(); } }],
    Storage: { getSlotFull: async (i) => slots[i] ?? null, setSlot: async () => log.push("write") },
  };
  vm.runInContext(readFileSync(here("../save-system/save-core.js"), "utf8"), ctx);
  return { Core: ctx.SaveSystem.Core, log, ctx };
}
const good = { 1: { version: 3, label: "One", data: { x: "slot1" } }, 2: { version: 99, label: "Newer", data: {} } };
const fakeDiscard = (log, on = true, over = {}) => ({
  current: () => (on ? { phase: "running", here: true, hostName: null } : null),
  end: async () => { log.push("end"); return { ended: on, forced: false, forgot: on }; },
  forget: async () => { log.push("forget"); return true; }, ...over,
});
const plain = (v) => JSON.parse(JSON.stringify(v));

say("B. save-core");
await t("no battle: the load is what it was", async () => {
  const seen = []; const c = core({ slots: good, discard: fakeDiscard(seen, false) });
  assert.deepEqual(plain(await c.Core.load(1)), { ok: true, label: "One", warnings: [] });
  assert.deepEqual(c.log, ["apply:slot1", "hook:fuSaveApplied"]);
  assert.ok(!seen.includes("forget"));
});
await t("an engine without the battle part: loads as before", async () => {
  const c = core({ slots: good }); assert.equal((await c.Core.load(1)).ok, true);
});
await t("scripted load with a battle: ended first, nobody asked, forgotten again after", async () => {
  const c = core({ slots: good }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.equal((await c.Core.load(1)).ok, true);
  assert.deepEqual(c.log, ["end", "apply:slot1", "forget", "hook:fuSaveApplied"]);
});
await t("restore() of a held blob (playtest console) goes the same way", async () => {
  const c = core({}); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.equal((await c.Core.restore({ version: 3, label: "Blob", data: { x: "blob" } })).ok, true);
  assert.deepEqual(c.log, ["end", "apply:blob", "forget", "hook:fuSaveApplied"]);
});
await t("\"ask\" with a battle: loads nothing, ends nothing, and a second try works", async () => {
  const c = core({ slots: good }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  const r = await c.Core.load(1, { battle: "ask" });
  assert.equal(r.ok, false); assert.equal(r.battle.phase, "running"); assert.deepEqual(c.log, []);
  assert.equal((await c.Core.load(1, { battle: "end" })).ok, true);
});
await t("an empty slot or a save from a newer version ends no battle", async () => {
  const c = core({ slots: good }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.equal((await c.Core.load(5)).error, "empty slot");
  assert.equal((await c.Core.load(2)).ok, false); assert.deepEqual(c.log, []);
});
await t("ending the battle throws: the save still loads", async () => {
  const c = core({ slots: good });
  c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log, true, { end: async () => { throw new Error("no"); } });
  assert.equal((await c.Core.load(1)).ok, true); assert.ok(c.log.includes("apply:slot1"));
});
await t("a player page: refused before the battle is looked at", async () => {
  const c = core({ slots: good, gm: false }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.equal((await c.Core.load(1)).error, "GM only"); assert.deepEqual(c.log, []);
});
await t("saving during a battle: refused with one line, nothing written, the battle untouched", async () => {
  const c = core({ slots: good }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.deepEqual(plain(await c.Core.save(1)), { ok: false, error: "You can't save during a battle." });
  assert.equal(c.Core.blockedReason("save"), "You can't save during a battle."); assert.equal(c.Core.blockedReason("load"), null); assert.deepEqual(c.log, []);
});
await t("saving works again the moment the battle is over, whatever ended it", async () => {
  const c = core({ slots: good }), w = { on: true }; c.ctx.FUCompanion.api.experimental.battleDirector.discard = { live: () => (w.on ? { here: true } : null), liveAnywhere: async () => (w.on ? { here: true } : null), current: () => ({ here: true }), end: async () => { w.on = false; return {}; }, forget: async () => true };
  assert.equal((await c.Core.save(1)).ok, false); assert.equal((await c.Core.save(1)).error, "You can't save during a battle.", "a refusal leaves nothing locked");
  w.on = false; assert.equal(c.Core.blockedReason("save"), null); assert.equal((await c.Core.save(1)).ok, true, "live() decides, not what is left over");
  w.on = true; assert.equal((await c.Core.load(1)).ok, true); assert.equal((await c.Core.save(1)).ok, true, "after a load that ended a battle");
});
await t("another GM's battle: asked for at the save, never greyed out on a guess", async () => {
  const c = core({ slots: good }), w = { on: true }, far = { here: false, hostName: "GM 2" }; c.ctx.FUCompanion.api.experimental.battleDirector.discard = { live: () => far, liveAnywhere: async () => (w.on ? far : null) };
  assert.equal(c.Core.blockedReason("save"), null); assert.equal(await c.Core.saveRefused(), "You can't save during a battle."); assert.equal((await c.Core.save(1)).ok, false);
  w.on = false; assert.equal(await c.Core.saveRefused(), null); assert.equal((await c.Core.save(1)).ok, true);
});
await t("the battle state cannot be read: saving is open", async () => {
  const c = core({ slots: good }), boom = () => { throw new Error("broken"); }; c.ctx.FUCompanion.api.experimental.battleDirector.discard = { live: boom, liveAnywhere: boom, current: boom };
  assert.equal(c.Core.blockedReason("save"), null); assert.equal((await c.Core.save(1)).ok, true);
});
await t("a battle that begins while the heroes are read: nothing is written", async () => {
  const c = core({ slots: good }), w = { on: false }; c.ctx.FUCompanion.api.experimental.battleDirector.discard = { live: () => (w.on ? { here: true } : null), liveAnywhere: async () => null };
  c.ctx.SaveSystem.getExtractors = () => [{ key: "x", critical: true, extract: async () => { w.on = true; return 1; } }];
  assert.equal((await c.Core.save(1)).error, "You can't save during a battle."); assert.deepEqual(c.log, []);
});
await t("a snapshot in memory (restore points, feedback notes) is still taken during a battle", async () => {
  const c = core({ slots: good }); c.ctx.FUCompanion.api.experimental.battleDirector.discard = fakeDiscard(c.log);
  assert.equal(c.Core.blockedReason("capture"), null); assert.equal((await c.Core.capture()).ok, true); assert.deepEqual(c.log, []);
});
await t("without a battle, or in an engine without the battle part, saving is what it was", async () => {
  const c = core({ slots: good, discard: fakeDiscard([], false) }); assert.equal((await c.Core.save(1)).ok, true); assert.deepEqual(c.log, ["write"]);
  const d = core({ slots: good }); assert.equal((await d.Core.save(1)).ok, true);
  const p = core({ slots: good, gm: false }); assert.equal((await p.Core.save(1)).error, "GM only");
});

// ── An event without a battle ──
const flowOf = (log, { stuck = false } = {}) => {
  const running = new Map([["mine", {}]]), active = new Map([["mine", {}], ["otherGm", {}]]);
  return { state: { running, active }, abort: (id, o) => { log.push(`abort:${id}:${o.reason}`); if (id === "mine" && !stuck) setTimeout(() => { log.push("event over"); running.delete(id); }, 60); return running.has(id); } };
};
await t("a running event is ended, and is over, before anything of the save is written", async () => {
  const c = core({ slots: good }); c.ctx.oni = { EventSystem: { Flow: flowOf(c.log) } };
  assert.equal((await c.Core.load(1)).ok, true);
  assert.deepEqual(c.log, ["abort:mine:load", "abort:otherGm:load", "event over", "apply:slot1", "hook:fuSaveApplied"]);
});
await t("an event that does not let go: the save still loads", async () => {
  const c = core({ slots: good }); c.ctx.oni = { EventSystem: { Flow: flowOf(c.log, { stuck: true }) } };
  assert.equal((await c.Core.load(1)).ok, true); assert.ok(c.log.includes("apply:slot1"));
});
await t("an empty slot ends no event", async () => {
  const c = core({ slots: good }); c.ctx.oni = { EventSystem: { Flow: flowOf(c.log) } };
  assert.equal((await c.Core.load(5)).error, "empty slot"); assert.deepEqual(c.log, []);
});

// ── C. save menu ────────────────────────────────────────────────────────────
function menu(loadImpl, save = null) {
  const calls = [];
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, addEventListener() {}, focus() {}, remove() {}, querySelector: () => null, querySelectorAll: () => [], innerHTML: "", getBoundingClientRect: () => ({}) });
  const deep = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : deep), apply: () => deep, construct: () => deep });
  let at = 0;
  const ctx = vm.createContext({
    console, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 1)), clearTimeout, performance: { now: () => at },
    requestAnimationFrame: (f) => setTimeout(() => f(at += 500), 0), cancelAnimationFrame: clearTimeout,
    document: { createElement: el, getElementById: () => null, body: { appendChild() {} }, head: { appendChild() {} }, addEventListener() {}, removeEventListener() {} },
    game: { user: { isGM: true }, scenes: { get: () => null }, actors: { get: () => null } },
    AudioHelper: deep, foundry: deep, Audio: deep, Hooks: { on() {}, once() {} }, ui: deep,
  });
  ctx.globalThis = ctx;
  ctx.SaveSystem = { SLOT_COUNT: 3, Storage: { getSlot: () => ({ label: "One", savedAt: 0, data: {} }) }, Core: { load: async (s, o) => { calls.push([s, o.battle]); return loadImpl(o); }, ...(save ?? {}) } };
  vm.runInContext(readFileSync(here("../shared/menu-keys.js"), "utf8"), ctx);   // loaded before the save picker in the game too
  vm.runInContext(readFileSync(here("../save-system/save-ui.js"), "utf8"), ctx);
  const U = ctx.SaveSystem.UI;
  U.openInMode(save ? "save" : "load"); U._sel = 1;
  const key = (k) => U._onKey({ key: k, preventDefault() {}, stopImmediatePropagation() {} });
  const settle = async () => { for (let i = 0; i < 60 && U._busy; i++) await new Promise((r) => setTimeout(r, 5)); };
  return { U, calls, key, settle, html: () => U._el.innerHTML };
}
const withBattle = (o) => (o.battle === "ask" ? { ok: false, error: "a battle is running", battle: { phase: "running" } } : { ok: true, label: "One" });

say("C. save menu");
await t("no battle: the menu loads straight away, as before", async () => {
  const m = menu(() => ({ ok: true, label: "One" })); m.key("Enter"); assert.match(m.html(), /Load this save file\?/); assert.match(m.html(), />YES</);
  m.key("Enter"); await m.settle(); assert.deepEqual(m.calls, [[1, "ask"]]); assert.match(m.U._status, /DATA LOADED/);
});
await t("battle: the question, both answers, Cancel focused", async () => {
  const m = menu(withBattle); m.key("Enter"); m.key("Enter"); await m.settle();
  const h = m.html(); assert.match(h, /A battle is running\. End it and load this save\?/); assert.match(h, /End battle and load/); assert.match(h, /is-no is-focus" data-act="choice" data-choice="no" >Cancel/);
});
await t("Enter on the question cancels: nothing loaded, back on the slot list", async () => {
  const m = menu(withBattle); m.key("Enter"); m.key("Enter"); await m.settle(); m.key("Enter"); await m.settle();
  assert.deepEqual(m.calls, [[1, "ask"]]); assert.equal(m.U._screen, "file");
  m.key("Enter"); assert.match(m.html(), /Load this save file\?/, "the next pick starts from the normal question");
});
await t("Escape on the question cancels too", async () => {
  const m = menu(withBattle); m.key("Enter"); m.key("Enter"); await m.settle(); m.key("Escape");
  assert.deepEqual(m.calls, [[1, "ask"]]); assert.equal(m.U._screen, "file");
});
await t("End battle and load: loads with the battle ended", async () => {
  const m = menu(withBattle); m.key("Enter"); m.key("Enter"); await m.settle(); m.key("ArrowLeft"); m.key("Enter"); await m.settle();
  assert.deepEqual(m.calls, [[1, "ask"], [1, "end"]]); assert.match(m.U._status, /DATA LOADED/);
});
await t("saving during a battle: the menu says why and writes nothing; after the battle the same menu saves", async () => {
  const w = { on: true, wrote: 0 }, m = menu(null, { saveRefused: async () => (w.on ? "You can't save during a battle." : null), save: async () => { w.wrote++; return { ok: true, label: "One" }; } });
  await m.U._execute(); assert.equal(w.wrote, 0); assert.equal(m.U._status, "You can't save during a battle."); assert.equal(m.U._busy, false); assert.match(m.html(), /can't save during a battle/);
  w.on = false; await m.U._execute(); assert.equal(w.wrote, 1); assert.match(m.U._status, /DATA WRITTEN/);
});

// ── D. the ending sequence of a dropped battle ──────────────────────────────
say("D. a dropped battle's ending");
const deep = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === Symbol.iterator ? function* () {} : deep), apply: () => deep, construct: () => deep });
const hooks = [], activated = [], pulled = [], dialogs = [];
let curtain = 0;
const scenes = { get: (id) => (id ? { id, name: id, activate: async () => activated.push(id) } : null), contents: [] };
Object.assign(globalThis, {
  Hooks: { on() {}, once() {}, off() {}, callAll: (h) => hooks.push(h) }, foundry: deep, CONFIG: deep, CONST: deep, ui: deep, Actor: deep, Item: deep, ChatMessage: deep, PIXI: deep, Handlebars: deep, Roll: deep,
  canvas: { loading: false, scene: null, stage: null, animatePan() {} },
  document: { createElement: () => ({ style: {}, addEventListener() {}, appendChild() {}, getContext: () => deep }), getElementById: () => null, addEventListener() {}, head: { appendChild() {} }, body: { appendChild() {} } },
  game: { user: { id: "gm", isGM: true }, users: { contents: [{ id: "p", active: true, isGM: false }] }, settings: { get: () => null, set: async () => {}, register() {} }, modules: { get: () => null }, scenes, actors: { get: () => null }, socket: { emit: (...a) => pulled.push(a[0]) }, playlists: [] },
  FUCompanion: { api: { animationCache: { raiseCurtain: async () => { curtain++; }, dropCurtain: async () => { curtain--; } } } },
  Dialog: class { constructor(d) { this.d = d; dialogs.push(this); } render() { this.open = true; } close() { this.open = false; this.d.close?.(); } },
});
globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
let mods = null;
await t("(modules load)", async () => {
  mods = { O: await import("./battle-end/battle-end-orchestrator.js"), P: await import("./battle-end/battle-end-prompt.js"), T: await import("./battle-end/battle-end-transition.js") };
});
const director = () => ({ ctx: { payload: { meta: { tag: "x" } } }, dCombat: { combatants: [], sourceSceneId: "home", scene: { id: "field" }, round: 1 } });
const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 2)); assert.ok(f(), "waited in vain"); };
if (mods) {
  await t("the result prompt is taken down, and nothing after it runs", async () => {
    const d = director(); const p = mods.O.runBattleEndSequence(d);
    await until(() => dialogs.at(-1)?.open);
    d._discarded = true; mods.P.closeBattleEndPrompts(); await p;
    assert.equal(dialogs.at(-1).open, false); assert.deepEqual(activated, []); assert.ok(!hooks.includes("fu.battleEnd"));
  });
  await t("control: a kept battle does go home and report its result", async () => {
    const d = director(); d.ctx.battleEndPromptResult = { ok: true, outcome: "defeat", debug: true, returnSceneId: "home", bgm: {}, fx: {}, expByActorId: {}, zenitByActorId: {} };
    await mods.O.runBattleEndSequence(d);
    assert.deepEqual(activated, ["home"]); assert.ok(hooks.includes("fu.battleEnd")); assert.ok(pulled.includes("pullToScene"));
  });
  await t("dropped with the result already picked: no scene change, no result", async () => {
    activated.length = hooks.length = pulled.length = 0;
    const d = director(); d._discarded = true; d.ctx.battleEndPromptResult = { ok: true, outcome: "defeat", debug: true, returnSceneId: "home", bgm: {}, fx: {} };
    await mods.O.runBattleEndSequence(d);
    assert.deepEqual(activated, []); assert.ok(!hooks.includes("fu.battleEnd")); assert.ok(!pulled.includes("pullToScene"));
  });
  await t("dropped under the black curtain: the curtain goes, the old map does not come up", async () => {
    activated.length = pulled.length = 0; curtain = 0;
    await mods.T.runBattleEndTransition({ director: { _discarded: true }, promptResult: { returnSceneId: "home", bgm: {}, outcome: "victory" }, battleSceneId: "field" });
    assert.deepEqual(activated, []); assert.ok(!pulled.includes("pullToScene")); assert.equal(curtain, 0);
  });
}
await t("wiring: no question at the stop, no late battle save, New Game and the console use the same way out", async () => {
  const src = (p) => readFileSync(here(p), "utf8");
  assert.match(src("./mutant-forms.js"), new RegExp(`"${DISCARD_REASON}"\\]\\.includes`));
  assert.equal(src("./persistence.js").split("director._discarded) return;").length - 1, 2);
  assert.match(src("../title-screen/title-newgame.js"), /bd\.discard\.end\(\)/);
  assert.match(src("../playtest-console/playtest-console.js"), /BD\.discard\.end\(\)/);
  assert.match(src("./director-boot.js"), /discard: \{ current: battleDiscard\.current, live: battleDiscard\.live, liveAnywhere: battleDiscard\.liveAnywhere/);
  assert.match(src("./director-boot.js"), /isMounting: \(\) => _askingToResume \|\| mountingLocally\(\)/); assert.match(src("./director-boot.js"), /claimHost\(\)\.finally\(\(\) => \{ _askingToResume = false; \}\)/);   // the seconds after a reload into a battle
  assert.match(src("./director-boot.js"), /register\(LIVE_ACTION, /); assert.match(src("./director-boot.js"), /stoppingSince: \(\) => _stoppingSince/);
  assert.equal(src("../playtest-console/checkpoints/pt-b-checkpoints.js").split("await saveRefused()").length - 1, 2);
});

say(`\n${n} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
