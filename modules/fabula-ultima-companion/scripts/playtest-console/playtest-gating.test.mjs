// Gating + Dragonslayer regression for the Playtest Console. No game required:
// the real entry file (playtest-console.js) and the real save-core.js run
// against a fake Foundry (Hooks, game, keybindings, document, FilePicker).
//
// Cells:
//   A  Dragonslayer GM      → no key binding, no DOM, no API, no hooks with effects,
//                             no file reads/writes, no socket handler
//   B  Mistilteinn player   → same as A
//   C  Mistilteinn GM       → F8 binding (restricted), API + "oniPlaytestReady",
//                             state read only (no write until the GM acts), badge
//                             hidden while off, panel opens on F8
//   D  save-core (any profile, console loaded) → save(1)/load(1) write and read
//      slot-1 exactly as before: same notifications, same return values, same
//      slot bounds, _lastLoadReport.slotId === 1; capture()/restore() never
//      touch Storage
//
// What this cannot check: Foundry's real keybinding UI and rendering; the live
// sandbox run in the lane report covers those.
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

// ── a fake Foundry, fresh per cell ──────────────────────────────────────────
function fakeFoundry({ profile, role }) {
  const rec = { hooks: {}, keybindings: [], fetches: [], uploads: [], dirs: [], dom: [], sockets: [], notes: [], called: [] };
  const on = (n, fn) => { (rec.hooks[n] ??= []).push(fn); };
  globalThis.Hooks = { on, once: on, callAll: (n, ...a) => { rec.called.push(n); for (const fn of rec.hooks[n] ?? []) fn(...a); }, off() {} };
  const user = { id: "u1", name: role >= 3 ? "Gamemaster" : "Onigensou", isGM: role >= 3, active: true };
  globalThis.game = {
    userId: "u1",
    user: null,                         // not built at init
    data: { users: [{ _id: "u1", role }] },
    world: { id: profile === "mistilteinn" ? "mystery-of-mistilteinn" : "fabula-ultima-2" },
    modules: new Map([["socketlib", { active: true }]]),
    users: Object.assign([user], { filter: Array.prototype.filter }),
    scenes: { active: { name: "Town Square" }, get: () => null },
    keybindings: { register: (ns, a, d) => rec.keybindings.push({ ns, a, d }) },
  };
  globalThis.FU = { GameProfile: { id: () => profile, is: (p) => p === profile } };
  globalThis.FUCompanion = { isPrimaryGM: () => user.isGM };
  globalThis.canvas = { scene: { name: "Town Square" } };
  globalThis.ui = { notifications: { info: (m) => rec.notes.push(m), warn: (m) => rec.notes.push(m), error: (m) => rec.notes.push(m) } };
  globalThis.window = globalThis;
  delete globalThis.oni;
  globalThis.socketlib = { registerModule: () => ({ register: (n) => rec.sockets.push(n), executeForUsers() {} }) };
  globalThis.fetch = async (u) => { rec.fetches.push(String(u)); return { ok: false, json: async () => null }; };
  globalThis.foundry = { utils: { getRoute: (p) => `/${p}` } };
  globalThis.FilePicker = {
    createDirectory: async (s, d) => { rec.dirs.push(d); },
    upload: async (s, d, f) => { rec.uploads.push(`${d}/${f.name}`); return { path: `${d}/${f.name}` }; },
  };
  globalThis.File = class { constructor(parts, name) { this.name = name; this.parts = parts; } };
  const mkEl = (tag) => {
    const el = { tagName: tag, id: "", children: [], style: {}, dataset: {}, hidden: false, textContent: "", innerHTML: "", classList: { toggle() {}, contains: () => false },
      appendChild(c) { this.children.push(c); rec.dom.push(c.id || c.tagName); return c; }, addEventListener() {}, querySelector: () => mkEl("q"), querySelectorAll: () => [], remove() {}, replaceChildren() {}, insertAdjacentHTML() {} };
    return el;
  };
  const byId = new Map();
  globalThis.document = {
    body: mkEl("body"), head: mkEl("head"),
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (t) => { const e = mkEl(t); return new Proxy(e, { set(o, k, v) { o[k] = v; if (k === "id") byId.set(v, o); return true; } }); },
  };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  return {
    rec,
    async boot(n) {
      await import(pathToFileURL(resolve(HERE, "playtest-console.js")).href + `?cell=${n}`);
      // PT-D (fast-forward, battle shortcuts): loaded after the console, as in module.json.
      await import(pathToFileURL(resolve(HERE, "pt-d", "pt-d.js")).href + `?cell=${n}`);
      for (const fn of rec.hooks.init ?? []) fn();
      game.user = user;                 // Foundry builds the user between init and ready
      for (const fn of rec.hooks.ready ?? []) await fn();
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

const sideEffectHooks = (rec) => Object.keys(rec.hooks).filter((h) => !["init", "ready"].includes(h));

for (const [cell, profile, role, label] of [["A", "dragonslayer", 4, "Dragonslayer GM"], ["B", "mistilteinn", 1, "Mistilteinn player"], ["B2", "dragonslayer", 1, "Dragonslayer player"]]) {
  const F = fakeFoundry({ profile, role });
  let readyFired = false;
  Hooks.on("oniPlaytestReady", () => { readyFired = true; });
  await F.boot(cell);
  const r = F.rec;
  check(`${cell} ${label}: no key binding`, r.keybindings.length === 0);
  check(`${cell} ${label}: no console DOM`, r.dom.length === 0 && !document.getElementById("oni-playtest-console") && !document.getElementById("oni-playtest-badge"));
  check(`${cell} ${label}: no API`, !globalThis.oni?.Playtest);
  check(`${cell} ${label}: oniPlaytestReady never fires`, !readyFired);
  check(`${cell} ${label}: PT-D engine hooks absent (window.oni.PlaytestHooks)`, !globalThis.oni?.PlaytestHooks && !globalThis.oni?.PlaytestPtD);
  check(`${cell} ${label}: no other hooks registered`, sideEffectHooks(r).filter((h) => h !== "oniPlaytestReady").length === 0, sideEffectHooks(r).join());
  check(`${cell} ${label}: no file reads`, r.fetches.length === 0, r.fetches.join());
  check(`${cell} ${label}: no file writes / folders`, r.uploads.length === 0 && r.dirs.length === 0);
  check(`${cell} ${label}: no socket handler`, r.sockets.length === 0);
  check(`${cell} ${label}: no notifications`, r.notes.length === 0);
}

// ── C: Mistilteinn GM ──
{
  const F = fakeFoundry({ profile: "mistilteinn", role: 4 });
  let got = null;
  Hooks.on("oniPlaytestReady", (api) => { got = api; });
  await F.boot("C");
  const r = F.rec;
  const kb = r.keybindings[0];
  check("C Mistilteinn GM: one key binding, F8, restricted", r.keybindings.length === 1 && kb.d.editable[0].key === "F8" && kb.d.restricted === true);
  check("C Mistilteinn GM: API + ready hook", !!globalThis.oni?.Playtest && got === globalThis.oni.Playtest);
  check("C Mistilteinn GM: API is frozen", Object.isFrozen(globalThis.oni.Playtest));
  check("C Mistilteinn GM: mode off at start", globalThis.oni.Playtest.isActive() === false);
  check("C Mistilteinn GM: reads only its own state file", r.fetches.length === 1 && r.fetches[0].startsWith("/worlds/mystery-of-mistilteinn/fu-saves/playtest/state.json"), r.fetches.join());
  check("C Mistilteinn GM: writes nothing until the GM acts", r.uploads.length === 0 && r.dirs.length === 0);
  check("C Mistilteinn GM: no badge while off", !document.getElementById("oni-playtest-badge"));
  check("C Mistilteinn GM: socket refresh handler", r.sockets.includes("playtestRefresh"));
  const H = globalThis.oni?.PlaytestHooks;
  check("C Mistilteinn GM: PT-D hooks installed, inert while mode off", !!H && Object.isFrozen(H) && H.waitMs("x", 800) === 800 && H.beforeRow("x", { type: "startBattle" }, {}) === true && H.encountersOff() === false);
  check("C Mistilteinn GM: PT-D adds no socket handler, writes nothing", r.sockets.length === 1 && r.uploads.length === 0);
  check("C Mistilteinn GM: F8 handled", kb.d.onDown() === true && !!document.getElementById("oni-playtest-console"));
  const m = await globalThis.oni.Playtest.mutate("x", () => {});
  check("C Mistilteinn GM: mutate refused while off", m.reason === "mode-off" && r.uploads.length === 0);
}

// ── D: save-core ordinary behaviour (Dragonslayer world, console loaded) ──
{
  const F = fakeFoundry({ profile: "dragonslayer", role: 4 });
  await F.boot("D");
  game.user = { isGM: true };
  game.scenes = { active: { name: "Ruhig Village", background: { src: "bg.webp" } } };
  globalThis.performance ??= { now: () => 0 };
  globalThis.SaveSystem = undefined;
  const run = (f) => vm.runInThisContext(readFileSync(resolve(HERE, "..", "save-system", f), "utf8"), { filename: f });
  run("save-constants.js");
  run("save-core.js");
  const SS = globalThis.SaveSystem;
  const store = new Map(); const storageCalls = [];
  SS.Storage = {
    setSlot: async (i, b) => { storageCalls.push(`set:${i}`); store.set(i, JSON.parse(JSON.stringify(b))); },
    getSlotFull: async (i) => { storageCalls.push(`get:${i}`); return store.get(i) ?? null; },
  };
  const applied = [];
  SS.registerExtractor({ key: "partyActorData", label: "Party", critical: true, extract: async () => ({ hp: 10 }), apply: async (ctx, d) => applied.push(["party", d]) });
  SS.registerExtractor({ key: "activeScene", label: "Scene", phase: 1, extract: async () => ({ sceneId: "s1" }), apply: async (ctx, d) => applied.push(["scene", d]) });
  SS.Core.findCurrentGameActor = () => null;
  const notes = F.rec.notes; notes.length = 0;

  const s1 = await SS.Core.save(1);
  check("D save(1): ok + label", s1.ok === true && s1.label === "Unknown — Ruhig Village" && Object.keys(s1).join() === "ok,label", JSON.stringify(s1));
  check("D save(1): wrote slot 1 via Storage", storageCalls.join() === "set:1");
  const b = store.get(1);
  check("D save(1): blob shape unchanged", Object.keys(b).join() === "version,savedAt,label,thumbnail,data" && b.thumbnail === "bg.webp" && b.data.partyActorData.hp === 10 && !("playtest" in b));
  check("D save(1): same notification", notes.at(-1) === '[Save System] Saved to Slot 1: "Unknown — Ruhig Village"', notes.at(-1));
  check("D save(0)/save(4): invalid slot", (await SS.Core.save(0)).error === "invalid slot" && (await SS.Core.save(4)).error === "invalid slot");

  const l1 = await SS.Core.load(1);
  check("D load(1): ok", l1.ok === true && l1.label === b.label && Array.isArray(l1.warnings) && l1.warnings.length === 0, JSON.stringify(l1));
  check("D load(1): extractors applied in phase order", applied.map((a) => a[0]).join() === "party,scene");
  check("D load(1): same notification", notes.at(-1) === '[Save System] Loaded Slot 1: "Unknown — Ruhig Village"', notes.at(-1));
  check("D load(1): _lastLoadReport.slotId is 1", SS._lastLoadReport?.slotId === 1);
  check("D load(2) empty: same error", (await SS.Core.load(2)).error === "empty slot");

  storageCalls.length = 0;
  const cap = await SS.Core.capture();
  check("D capture(): blob in memory, Storage untouched", cap.ok && cap.blob.data.activeScene.sceneId === "s1" && storageCalls.length === 0);
  applied.length = 0;
  const rs = await SS.Core.restore(cap.blob, "playtest original session");
  check("D restore(): applies, Storage untouched", rs.ok && applied.length === 2 && storageCalls.length === 0);
  check("D restore(): named in the notification", notes.at(-1) === '[Save System] Loaded playtest original session: "Unknown — Ruhig Village"');

  game.user = { isGM: false };
  check("D guards unchanged: player refused", (await SS.Core.save(1)).error === "GM only" && (await SS.Core.capture()).error === "GM only" && (await SS.Core.restore(cap.blob)).error === "GM only");
  game.user = { isGM: true };
  globalThis.FUCompanion.isPrimaryGM = () => false;
  globalThis.FUCompanion.primaryGM = () => ({ name: "GM 2" });
  check("D guards unchanged: secondary GM refused", (await SS.Core.capture()).error === "Save must be run by the primary GM (GM 2).");
  check("D no playtest files written in a Dragonslayer world", F.rec.uploads.length === 0);
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
