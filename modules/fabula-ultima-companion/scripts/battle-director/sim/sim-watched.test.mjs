// Run: node scripts/battle-director/sim/sim-watched.test.mjs   (from modules/fabula-ultima-companion)
// Watched sim (2026-12-13): SimMode.presents / stripsPresentation, the watched config,
// dwell suppression, the CheckRequester shim in both modes, and attach()/detach().
// Decision branches keep reading SimMode.active; only presentation reads the new getters.
import assert from "node:assert/strict";

const P = () => new Proxy(function () {}, {
  get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : P(),
  apply: () => P(), construct: () => P(), set: () => true,
});
for (const k of ["PIXI", "canvas", "ui", "Handlebars", "Dialog", "Application", "FormApplication", "ApplicationV2", "CONST", "document", "window", "localStorage"]) globalThis[k] = P();
globalThis.CONFIG = { statusEffects: [], Dice: { randomUniform: () => 0.5 } };
globalThis.foundry = { utils: { randomID: () => "rid" } };
globalThis.game = { combat: null, user: { id: "gm1", isGM: true }, users: { activeGM: { id: "gm1", name: "GM" }, contents: [] }, actors: { get: () => null }, items: [] };
globalThis.fromUuidSync = () => null;
const uploads = [];
globalThis.FilePicker = { createDirectory: async () => {}, upload: async (src, dir, file) => { uploads.push(`${dir}/${file.name}`); } };
const hooks = new Map(); let hookSeq = 0;
globalThis.Hooks = {
  on: (name, fn) => { const id = ++hookSeq; hooks.set(id, { name, fn }); return id; },
  once: (name, fn) => { const id = ++hookSeq; hooks.set(id, { name, fn, once: true }); return id; },
  off: (name, id) => { hooks.delete(id); },
  callAll: (name, ...a) => { for (const [id, h] of [...hooks]) if (h.name === name) { if (h.once) hooks.delete(id); h.fn(...a); } },
};
const hooksNamed = (name) => [...hooks.values()].filter((h) => h.name === name).length;
const bdState = { running: true, amHost: true };
globalThis.FUCompanion = { api: { experimental: { battleDirector: {
  isRunning: () => bdState.running,
  host: () => ({ amHost: bdState.amHost, hostName: bdState.amHost ? "GM" : "Other" }),
} } } };

// ONI stubs: the real CheckRequester's three calls, recorded.
const calls = [];
const realCR = {
  request: async (a, o) => { calls.push(["request", o]); return []; },
  requestOne: async (a, o) => { calls.push(["requestOne", o]); return null; },
  rollCost: async (o) => { calls.push(["rollCost", o]); return { total: 4 }; },
};
globalThis.ONI = { CheckRequester: realCR, Dice: { roll: async (c, f) => { calls.push(["dice", c, f]); return { total: 3 }; } } };

const SM = await import("./sim-mode.js");
const { SimMode, watchedFlags, WATCH_PANEL_HOLD_MS } = SM;
const { isDwellSuppressed } = await import("../presentation-clock.js");
const A = await import("./sim-attach.js");

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("watchedFlags: outside a sim both are false (real play untouched)", () => {
  assert.deepEqual(watchedFlags(false, { present: true }), { presents: false, stripsPresentation: false });
  assert.deepEqual(watchedFlags(false, {}), { presents: false, stripsPresentation: false });
});
t("watchedFlags: balance run strips, watched run presents", () => {
  assert.deepEqual(watchedFlags(true, { pace: "fast" }), { presents: false, stripsPresentation: true });
  assert.deepEqual(watchedFlags(true, { pace: "watch" }), { presents: false, stripsPresentation: true });
  assert.deepEqual(watchedFlags(true, { present: true }), { presents: true, stripsPresentation: false });
  assert.deepEqual(watchedFlags(true, { present: "yes" }), { presents: false, stripsPresentation: true });   // only literal true
});
t("default config: present is off (every existing run unchanged)", () => {
  assert.equal(SM.DEFAULT_SIM_CONFIG.present, false);
});
t("watchedConfig: run-23 policy, present forced on, overrides pass through", () => {
  const c = A.watchedConfig();
  assert.equal(c.present, true); assert.equal(c.pace, "watch");
  assert.equal(c.reactions, "apply"); assert.equal(c.opportunities, "advantage");
  assert.equal(c.maxRounds, null); assert.equal(c.expectedRounds, null); assert.equal(c.enemyZp, null);
  const o = A.watchedConfig({ present: false, reactions: "skip", forceReactions: ["Protect"] });
  assert.equal(o.present, true); assert.equal(o.reactions, "skip"); assert.deepEqual(o.forceReactions, ["Protect"]);
});

t("balance begin: strips presentation, dwell suppressed; end clears everything", async () => {
  SimMode.begin({ pace: "fast" });
  try {
    assert.equal(SimMode.active, true); assert.equal(SimMode.stripsPresentation, true); assert.equal(SimMode.presents, false);
    assert.equal(isDwellSuppressed(), true);
    assert.equal(globalThis.__FU_HARNESS_ACCEPT_PASSIVES__, true);
  } finally { SimMode.end(); }
  assert.equal(SimMode.active, false); assert.equal(SimMode.stripsPresentation, false); assert.equal(SimMode.presents, false);
  assert.equal(isDwellSuppressed(), false);
  assert.equal(globalThis.__FU_HARNESS_ACCEPT_PASSIVES__, undefined);
  assert.equal(ONI.CheckRequester, realCR);
});
t("watched begin: presents, dwell NOT suppressed even at fast pace; decision shims still installed", async () => {
  SimMode.begin({ pace: "fast", present: true });
  try {
    assert.equal(SimMode.active, true); assert.equal(SimMode.presents, true); assert.equal(SimMode.stripsPresentation, false);
    assert.equal(isDwellSuppressed(), false);
    assert.equal(globalThis.__FU_HARNESS_ACCEPT_PASSIVES__, true);
    assert.notEqual(ONI.CheckRequester, realCR);
    assert.equal(SimMode.panelHoldMs(), WATCH_PANEL_HOLD_MS);
  } finally { SimMode.end(); }
  assert.equal(ONI.CheckRequester, realCR);
});
t("CheckRequester: checks are silent in BOTH modes; cost roll shows its overlay only when watched", async () => {
  calls.length = 0;
  SimMode.begin({ pace: "fast" });
  try {
    await ONI.CheckRequester.request([], { dl: 10 });
    await ONI.CheckRequester.requestOne({}, { dl: 12 });
    const r = await ONI.CheckRequester.rollCost({ faces: 6, count: 2, actorUuid: "A" });
    assert.equal(r.total, 3);
  } finally { SimMode.end(); }
  assert.deepEqual(calls.map((c) => c[0]), ["request", "requestOne", "dice"]);
  assert.equal(calls[0][1].mode, "silent"); assert.equal(calls[1][1].mode, "silent");
  assert.deepEqual(calls[2].slice(1), [2, 6]);

  calls.length = 0;
  SimMode.begin({ present: true, pace: "watch" });
  try {
    await ONI.CheckRequester.request([], { dl: 10 });
    const r = await ONI.CheckRequester.rollCost({ faces: 6, count: 2, actorUuid: "A", timeoutMs: 90000 });
    assert.equal(r.total, 4);
  } finally { SimMode.end(); }
  assert.deepEqual(calls.map((c) => c[0]), ["request", "rollCost"]);
  assert.equal(calls[0][1].mode, "silent");
  assert.equal(calls[1][1].timeoutMs, 3000); assert.equal(calls[1][1].faces, 6); assert.equal(calls[1][1].count, 2);
});

t("attach on the host of a running battle: watched sim, ended by fu-director-stopped", async () => {
  bdState.running = true; bdState.amHost = true;
  const stopBefore = hooksNamed("fu-director-stopped"), startBefore = hooksNamed("fu-director-started");   // other modules' own
  const cfg = await A.attach();
  try {
    assert.equal(cfg.present, true);
    assert.equal(SimMode.presents, true); assert.equal(A.isAttached(), true);
    assert.equal(hooksNamed("fu-director-stopped") - stopBefore, 1);
    assert.equal(hooksNamed("fu-director-started") - startBefore, 0);   // already running: no arm
    assert.equal(await A.attach(), null);                  // second attach refused
    Hooks.callAll("fu-director-stopped", { reason: "test" });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(SimMode.active, false); assert.equal(A.isAttached(), false);
    assert.equal(hooksNamed("fu-director-stopped") - stopBefore, 0);
  } finally { await A.detach("cleanup"); SimMode.end(); }
});
t("attach refused on a client that does not host the battle", async () => {
  bdState.running = true; bdState.amHost = false;
  assert.equal(await A.attach(), null);
  assert.equal(SimMode.active, false);
  bdState.amHost = true;
});
t("attach before the battle (main GM): armed, start hook clears the arm timer; detach is idempotent", async () => {
  bdState.running = false;
  const before = hooksNamed("fu-director-started");   // other modules' own listeners
  const cfg = await A.attach({}, { armTimeoutMs: 60000 });
  try {
    assert.ok(cfg); assert.equal(SimMode.presents, true);
    assert.equal(hooksNamed("fu-director-started") - before, 1);
    Hooks.callAll("fu-director-started", {});
    assert.equal(SimMode.active, true);   // the start does not end it
    const r = await A.detach("manual");
    assert.equal(r.reason, "manual");
    assert.match(String(r.journalPath), /sim-logs\/sim-.*\.json$/);
    assert.equal(SimMode.active, false);
    assert.equal(await A.detach("again"), null);
  } finally { await A.detach("cleanup"); SimMode.end(); }
});
t("attach before the battle refused when another GM is the main GM", async () => {
  bdState.running = false;
  game.users.activeGM = { id: "gm2", name: "Other GM" };
  try { assert.equal(await A.attach(), null); assert.equal(SimMode.active, false); }
  finally { game.users.activeGM = { id: "gm1", name: "GM" }; }
});
t("armed attach with no battle starting ends the sim (no leaked flag)", async () => {
  bdState.running = false;
  await A.attach({}, { armTimeoutMs: 1000 });
  assert.equal(SimMode.active, true);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(SimMode.active, false); assert.equal(A.isAttached(), false);
});
t("detach never ends a sim it did not start (a balance run)", async () => {
  SimMode.begin({ pace: "fast" });
  try {
    assert.equal(await A.detach("stray"), null);
    assert.equal(SimMode.active, true);
  } finally { SimMode.end(); }
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n   ", e?.stack?.split("\n").slice(0, 3).join("\n    ") ?? e); }
}
console.log(`${pass} passed, ${fail} failed`);
// SimMode.begin's lazy skill-effects import leaves module timers behind on a fake Foundry: exit explicitly.
process.exit(fail ? 1 : 0);
