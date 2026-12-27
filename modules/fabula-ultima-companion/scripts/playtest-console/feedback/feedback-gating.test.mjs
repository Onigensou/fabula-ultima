// Gating + Dragonslayer regression for PT-C (feedback, dialogue history,
// player capture), extending PT-A's playtest-gating.test.mjs to the PT-C
// files. The real entry files (playtest-console.js + playtest-feedback.js, in
// module.json order) and the real event-eventRegistry.js run against a fake
// Foundry.
//
// Cells:
//   A   Dragonslayer GM            → nothing: no key binding, no setting, no hooks,
//                                    no socket handler, no DOM, no file reads/writes
//   A2  Dragonslayer player        → nothing
//   B   Mistilteinn player, opt-in OFF (default)
//                                  → ONE client setting (default false), nothing else:
//                                    no socket handler, no hooks, no DOM, no files
//   B2  Mistilteinn player, opt-in ON
//                                  → one socket handler; refuses a non-GM sender;
//                                    answers a GM with an image or an error only
//   C   Mistilteinn GM             → F8 + F9 (restricted), Feedback sections + widget +
//                                    quick action (mutates false), history from the
//                                    row hook with content ids from the index file,
//                                    notes + package written under
//                                    fu-saves/playtest/feedback/<session>/ only
//   D   event-eventRegistry.js hook → with no console: the hook never fires and the
//                                    row result is the same object; with the console:
//                                    start + done fire once each, result unchanged
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const PTDIR = resolve(HERE, "..");
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

function fakeFoundry({ profile, role, optIn = false }) {
  const rec = { hooks: {}, keybindings: [], settings: [], fetches: [], uploads: [], dirs: [], dom: [], sockets: [], socketFns: new Map(), notes: [], requests: [] };
  const disk = new Map();
  const on = (n, fn) => { (rec.hooks[n] ??= []).push(fn); };
  globalThis.Hooks = { on, once: on, callAll: (n, ...a) => { for (const fn of rec.hooks[n] ?? []) fn(...a); }, off() {} };
  const user = { id: "u1", name: role >= 3 ? "Gamemaster" : "Onigensou", isGM: role >= 3, active: true };
  const other = role >= 3 ? { id: "u2", name: "Onigensou", isGM: false, active: true } : { id: "u2", name: "Gamemaster", isGM: true, active: true };
  const users = [user, other];
  const settingsStore = new Map([[`fabula-ultima-companion.playtestCaptureOptIn`, optIn]]);
  globalThis.game = {
    userId: "u1",
    user: null,
    version: "12.331",
    system: { id: "custom-system-builder", version: "3.x" },
    data: { users: [{ _id: "u1", role }] },
    world: { id: profile === "mistilteinn" ? "mystery-of-mistilteinn" : "fabula-ultima-2", version: "1.0" },
    modules: new Map([["socketlib", { active: true }], ["fabula-ultima-companion", { active: true, version: "1.0.887" }]]),
    users: Object.assign(users, { get: (id) => users.find((u) => u.id === id) }),
    scenes: { active: { id: "sc1", name: "Town Square" }, get: () => null },
    keybindings: { register: (ns, a, d) => rec.keybindings.push({ ns, a, d }) },
    settings: {
      register: (ns, k, cfg) => rec.settings.push({ ns, k, cfg }),
      get: (ns, k) => { if (!rec.settings.some((s) => s.ns === ns && s.k === k)) throw new Error("not registered"); return settingsStore.get(`${ns}.${k}`); },
    },
  };
  globalThis.FU = { GameProfile: { id: () => profile, is: (p) => p === profile } };
  globalThis.FUCompanion = { isPrimaryGM: () => user.isGM };
  globalThis.canvas = { scene: { id: "sc1", name: "Town Square" }, ready: false };
  globalThis.ui = { notifications: { info: (m) => rec.notes.push(m), warn: (m) => rec.notes.push(m), error: (m) => rec.notes.push(m) } };
  globalThis.window = globalThis;
  delete globalThis.oni;
  globalThis.socketlib = { registerModule: () => ({
    register: (n, fn) => { rec.sockets.push(n); if (!rec.socketFns.has(n)) rec.socketFns.set(n, fn); },
    executeAsUser: async (n, uid, ...a) => { rec.requests.push({ n, uid, a }); throw new Error("Executing the handler 'ptcCaptureView' has been refused by Onigensou's client, because this handler hasn't been registered on that client."); },
    executeForUsers() {},
  }) };
  globalThis.fetch = async (u) => {
    rec.fetches.push(String(u));
    const p = String(u).replace(/^\//, "").replace(/\?.*$/, "");
    if (!disk.has(p)) return { ok: false, json: async () => null };
    return { ok: true, json: async () => JSON.parse(disk.get(p)) };
  };
  globalThis.foundry = { utils: { getRoute: (p) => `/${p}`, deepClone: (o) => structuredClone(o), randomID: () => "rnd" } };
  globalThis.FilePicker = {
    createDirectory: async (s, d) => { rec.dirs.push(d); },
    upload: async (s, d, f) => { rec.uploads.push(`${d}/${f.name}`); disk.set(`${d}/${f.name}`, f.parts[0]); return { path: `${d}/${f.name}` }; },
  };
  globalThis.File = class { constructor(parts, name, o) { this.name = name; this.parts = parts; this.type = o?.type; } };
  const mkEl = (tag) => ({ tagName: tag, id: "", children: [], style: {}, dataset: {}, hidden: false, textContent: "", innerHTML: "", classList: { toggle() {}, contains: () => false },
    appendChild(c) { this.children.push(c); rec.dom.push(c.id || c.tagName); return c; }, addEventListener() {}, querySelector: () => mkEl("q"), querySelectorAll: () => [], remove() {}, replaceChildren() {}, insertAdjacentHTML() {} });
  const byId = new Map();
  globalThis.document = {
    body: mkEl("body"), head: mkEl("head"),
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (t) => { const e = mkEl(t); return new Proxy(e, { set(o, k, v) { o[k] = v; if (k === "id") byId.set(v, o); return true; } }); },
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return {
    rec, disk, user,
    async boot(n) {
      await import(pathToFileURL(resolve(PTDIR, "playtest-console.js")).href + `?cell=${n}`);
      const fbMod = await import(pathToFileURL(resolve(HERE, "playtest-feedback.js")).href + `?cell=${n}`);
      for (const fn of rec.hooks.init ?? []) fn();
      game.user = user;
      for (const fn of rec.hooks.ready ?? []) await fn();
      await new Promise((r) => setTimeout(r, 0));
      return fbMod;
    },
  };
}

const sideHooks = (rec) => Object.keys(rec.hooks).filter((h) => !["init", "ready"].includes(h));

// ── A / A2 / B: nothing (B: only the opt-in setting) ──
for (const [cell, profile, role, label] of [["A", "dragonslayer", 4, "Dragonslayer GM"], ["A2", "dragonslayer", 1, "Dragonslayer player"], ["B", "mistilteinn", 1, "Mistilteinn player, opt-in off"]]) {
  const F = fakeFoundry({ profile, role });
  const mod = await F.boot(cell);
  const r = F.rec;
  check(`${cell} ${label}: no key binding`, r.keybindings.length === 0);
  if (cell === "B") {
    const s = r.settings[0];
    check(`${cell} ${label}: exactly one setting, the opt-in (client, default off)`, r.settings.length === 1 && s.k === "playtestCaptureOptIn" && s.cfg.scope === "client" && s.cfg.default === false && s.cfg.type === Boolean);
  } else check(`${cell} ${label}: no setting`, r.settings.length === 0);
  check(`${cell} ${label}: no hooks beyond init/ready`, sideHooks(r).filter((h) => h !== "oniPlaytestReady").length === 0, sideHooks(r).join());
  check(`${cell} ${label}: no socket handler`, r.sockets.length === 0, r.sockets.join());
  check(`${cell} ${label}: no DOM`, r.dom.length === 0, r.dom.join());
  check(`${cell} ${label}: no file reads / writes`, r.fetches.length === 0 && r.uploads.length === 0 && r.dirs.length === 0);
  check(`${cell} ${label}: no API, no feedback controller`, !globalThis.oni?.Playtest && mod._forTests.gm() === null);
  check(`${cell} ${label}: no notifications`, r.notes.length === 0);
}

// ── B2: Mistilteinn player, opt-in ON ──
{
  const F = fakeFoundry({ profile: "mistilteinn", role: 1, optIn: true });
  const mod = await F.boot("B2");
  const r = F.rec;
  check("B2 opt-in on: one socket handler, nothing else", r.sockets.join() === "ptcCaptureView" && r.keybindings.length === 0 && r.dom.length === 0 && r.uploads.length === 0 && r.fetches.length === 0);
  check("B2 opt-in on: no hooks beyond init/ready", sideHooks(r).filter((h) => h !== "oniPlaytestReady").length === 0, sideHooks(r).join());
  check("B2 opt-in on: no console, no history", !globalThis.oni?.Playtest && mod._forTests.gm() === null);
  const fn = r.socketFns.get("ptcCaptureView");
  const fromPlayer = await fn.call({ socketdata: { userId: "u1" } }, {});
  check("B2 refuses a non-GM sender", fromPlayer.ok === false && /GM/.test(fromPlayer.error));
  const fromGm = await fn.call({ socketdata: { userId: "u2" } }, { maxWidth: 1280 });
  check("B2 answers a GM with an image or an error only", fromGm.ok === false && Object.keys(fromGm).join() === "ok,error", JSON.stringify(fromGm));
}

// ── C: Mistilteinn GM ──
let gmCtl = null;
{
  const F = fakeFoundry({ profile: "mistilteinn", role: 4 });
  // The binder's line index, as build-line-index.cjs writes it.
  F.disk.set("worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/lines-index.json", JSON.stringify({ v: 1, contentVersion: "9117b60", entries: [["WR_BN_MS3", "say", "Benedict", "...Habit, I suppose.", "reacts-town.js"], ["IN_01", "line", "Mary", "Oh! Oh, my dears, come in, come in. You're letting the cold in.", "first-visits.js"]] }));
  const mod = await F.boot("C");
  await new Promise((r) => setTimeout(r, 10));
  const r = F.rec;
  const kb = Object.fromEntries(r.keybindings.map((k) => [k.a, k.d]));
  check("C GM: F8 console + F9 feedback, both restricted", kb.playtestConsole?.editable[0].key === "F8" && kb.playtestFeedbackNote?.editable[0].key === "F9" && kb.playtestFeedbackNote.restricted === true);
  check("C GM: no player setting on the GM", r.settings.length === 0);
  const G = mod._forTests.gm();
  gmCtl = G;
  check("C GM: feedback controller installed", !!G);
  check("C GM: row hook listening", (r.hooks.oniPlaytestRow ?? []).length === 1);
  check("C GM: F9 handled", kb.playtestFeedbackNote.onDown !== undefined);
  check("C GM: index loaded", G.history.index?.size === 2);
  const PTo = globalThis.oni.Playtest;

  // Rows as the registry hook sends them.
  const ctx = { tileId: "tok1", sceneId: "sc1", sourceDoc: { name: "Benedict" } };
  Hooks.callAll("oniPlaytestRow", { phase: "start", row: { id: "ev000a1", type: "showText", speaker: "This", text: "...Habit, I suppose." }, context: ctx });
  Hooks.callAll("oniPlaytestRow", { phase: "done", row: { id: "ev000a1", type: "showText", speaker: "This", text: "...Habit, I suppose." }, context: ctx, result: { ok: true, payload: { speakerName: "Benedict Baker" } } });
  Hooks.callAll("oniPlaytestRow", { phase: "start", row: { id: "ev000a2", type: "setSwitch", name: "x" }, context: ctx });
  Hooks.callAll("oniPlaytestRow", { phase: "start", row: { id: "ev000a3", type: "showText", speaker: "Mary", text: "Not an authored line at all." }, context: ctx });
  const h = G.history.list();
  check("C history: shown lines only", h.length === 2, String(h.length));
  check("C history: content id + runtime row id", h[0].contentId === "WR_BN_MS3" && h[0].rowId === "ev000a1" && h[0].sourceName === "Benedict");
  check("C history: speaker patched from the resolver", h[0].speaker === "Benedict Baker");
  check("C history: unknown line keeps the runtime id", h[1].contentId === null && h[1].rowId === "ev000a3");

  // Save a note (GM capture fails headless: recorded as a problem; a fake image for the player).
  const before = r.uploads.length;
  const context = G.gather();
  check("C gather: versions + scene + dialogue + playtest", context.versions.engine === "1.0.887" && context.versions.content === "9117b60" && context.scene?.name === "Town Square" && context.dialogue.length === 2 && context.playtest.active === false);
  const gm = await G.captureGm();
  const blob = { type: "image/webp", size: 1234 };
  const s1 = await G.saveNote({ session: "2026-12-27_1530", note: "Benedict line too calm", category: "dialogue", line: h[0], context, captures: { gm, player: { ok: true, blob, width: 1280, height: 720, user: "Onigensou" } } });
  check("C saveNote ok", s1.ok === true, s1.error);
  const s2 = await G.saveNote({ session: "2026-12-27_1530", note: "second", category: "bug", context, captures: {} });
  const ups = r.uploads.slice(before);
  const base = "worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/";
  check("C writes only under fu-saves/playtest/feedback/", ups.every((u) => u.startsWith(base)), ups.join(" "));
  check("C note files", ups.includes(`${base}2026-12-27_1530/N-001.json`) && ups.includes(`${base}2026-12-27_1530/N-001-player.webp`) && ups.includes(`${base}2026-12-27_1530/N-002.json`) && ups.includes(`${base}2026-12-27_1530/session.json`) && ups.includes(`${base}sessions.json`));
  check("C no slot/index/review writes", !r.uploads.some((u) => /slot-\d|\/index\.json$|\/review\//.test(u)));
  const it1 = JSON.parse(F.disk.get(`${base}2026-12-27_1530/N-001.json`));
  check("C item: local id, line, images, problems", it1.localId === "N-001" && it1.line.contentId === "WR_BN_MS3" && it1.images.length === 1 && it1.images[0].file === "N-001-player.webp" && it1.problems.some((p) => /gm screenshot/.test(p)));
  check("C item: log entry", PTo.getLog(5).some((e) => e.kind === "feedback" && /N-001/.test(e.text)));
  const ex = await G.exportSession("2026-12-27_1530");
  const pkg = JSON.parse(F.disk.get(`${base}2026-12-27_1530/package.json`));
  check("C export: package with both items + folder path", ex.ok && pkg.count === 2 && pkg.items[1].localId === "N-002" && ex.folder === `${base}2026-12-27_1530`, JSON.stringify(ex));
  // A player without the opt-in never answers (socketlib refuses: no handler there).
  const pr = await G.capturePlayer("u2");
  check("C capture from a player without opt-in → refused, no image", pr.ok === false && /not opted in/.test(pr.error) && !pr.blob, pr.error);
  check("C capture request carries no story data", JSON.stringify(r.requests.at(-1).a) === JSON.stringify([{ maxWidth: 1280 }]));
  check("C capture from a GM user refused locally", (await G.capturePlayer("u1")).ok === false && r.requests.length === 1);
}

// ── D: the registry hook ──
{
  const fired = [];
  globalThis.Hooks = { on() {}, once() {}, callAll: (n, p) => { if (n === "oniPlaytestRow") fired.push(p.phase); }, off() {} };
  globalThis.foundry = { utils: { deepClone: (o) => structuredClone(o), randomID: () => "rnd", mergeObject: (a, b) => ({ ...a, ...b }) } };
  globalThis.window = globalThis;
  globalThis.oni = { EventSystem: {
    Constants: { EVENT_TYPES: {}, normalizeEventType: (t) => String(t || "showText") },
    Debug: { log() {}, verboseLog() {}, warn() {}, error() {}, group() {}, groupEnd() {} },
    Logic: {}, ShowText: { Execute: { execute: async () => ({ ok: true }) } },
  } };
  try { vm.runInThisContext(readFileSync(resolve(HERE, "..", "..", "event-system", "event-eventRegistry.js"), "utf8"), { filename: "event-eventRegistry.js" }); }
  catch (e) { console.log("  (registry built-ins needed more stubs: " + (e.message ?? e) + ")"); }
  const R = globalThis.oni.EventSystem.EventRegistry;
  check("D registry loaded", !!R?.executeRow);
  const out = { ok: true, marker: 1 };
  R.register({ type: "ptcProbe", label: "Probe", category: "Test", defaultData: {}, execute: async () => out });
  const r1 = await R.executeRow({ id: "x", type: "ptcProbe" }, {});
  check("D no console: hook never fires, same result object", fired.length === 0 && r1 === out);
  globalThis.oni.Playtest = {};
  const r2 = await R.executeRow({ id: "x", type: "ptcProbe" }, {});
  check("D console present: start + done once each, same result object", fired.join() === "start,done" && r2 === out);
  globalThis.Hooks.callAll = () => { throw new Error("listener blew up"); };
  const r3 = await R.executeRow({ id: "x", type: "ptcProbe" }, {});
  check("D a throwing hook never changes the row's result", r3 === out);
  delete globalThis.oni.Playtest;
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
