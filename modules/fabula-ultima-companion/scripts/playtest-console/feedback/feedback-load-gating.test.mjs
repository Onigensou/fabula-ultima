// Gating + safety for PT-F (Console v2: load a feedback note's attached save),
// extending feedback-gating.test.mjs to feedback-load.js / feedback-load-core.js.
// The real entry files (playtest-console.js + playtest-feedback.js, which
// imports the loader) run against a fake Foundry with a fake save system.
//
// Cells:
//   A   Dragonslayer GM / player, Mistilteinn player → no loader handle, no DOM,
//       no hooks beyond init/ready(/oniPlaytestReady once-hook), no file reads/writes
//   C1  Mistilteinn GM: a note with "attach save" writes a STAMPED save (world, engine,
//       content, save format, cheats) and is marked restorable; without it, diagnostic
//   C2  a diagnostic note cannot be loaded (no restore call)
//   C3  playtest mode off: load refuses (mode-off) unless asked to enter first;
//       entering saves the origin, then loads
//   C4  warnings (cheats at capture) need a yes; with it: a restore point is
//       written BEFORE the save system's restore, which gets the saved data
//   C5  a doctored older engine version → compatibility warning; another world → blocked
//   C6  only fu-saves/playtest/ is written: never slot-N, index.json or review/
//   C7  a reference pasted from a report ("<session>/N-001", a save path) loads
//
// Run: node <this file>
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PTDIR = resolve(HERE, "..");
let fail = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

function fakeFoundry({ profile, role }) {
  const rec = { hooks: {}, keybindings: [], settings: [], fetches: [], uploads: [], dirs: [], dom: [], notes: [], seq: [], restores: [] };
  const disk = new Map();
  const on = (n, fn) => { (rec.hooks[n] ??= []).push(fn); };
  globalThis.Hooks = { on, once: on, callAll: (n, ...a) => { for (const fn of rec.hooks[n] ?? []) fn(...a); }, off() {} };
  const user = { id: "u1", name: role >= 3 ? "Gamemaster" : "Onigensou", isGM: role >= 3, active: true };
  const other = role >= 3 ? { id: "u2", name: "Onigensou", isGM: false, active: true } : { id: "u2", name: "Gamemaster", isGM: true, active: true };
  const users = [user, other];
  const sc1 = { id: "sc1", name: "Town Square", background: { src: "maps/town.webp" }, flags: {}, activate: async () => {} };
  const sceneList = [sc1];
  globalThis.game = {
    userId: "u1", user: null, version: "12.331",
    system: { id: "custom-system-builder", version: "3.x" },
    data: { users: [{ _id: "u1", role }] },
    world: { id: profile === "mistilteinn" ? "mystery-of-mistilteinn" : "fabula-ultima-2", version: "1.0" },
    modules: new Map([["socketlib", { active: true }], ["fabula-ultima-companion", { active: true, version: "1.0.891" }]]),
    users: Object.assign(users, { get: (id) => users.find((u) => u.id === id) }),
    scenes: Object.assign(sceneList, { active: sc1, get: (id) => sceneList.find((s) => s.id === id) ?? null }),
    keybindings: { register: (ns, a, d) => rec.keybindings.push({ ns, a, d }) },
    settings: { register: (ns, k, cfg) => rec.settings.push({ ns, k, cfg }), get: () => false },
  };
  globalThis.FU = { GameProfile: { id: () => profile, is: (p) => p === profile } };
  globalThis.FUCompanion = { isPrimaryGM: () => user.isGM };
  globalThis.canvas = { scene: sc1, ready: false };
  globalThis.ui = { notifications: { info: (m) => rec.notes.push(m), warn: (m) => rec.notes.push(m), error: (m) => rec.notes.push(m) } };
  globalThis.window = globalThis;
  delete globalThis.oni;
  // The save system: a "world" whose state is one switch, captured and restored.
  const world = { switchOn: false, partyX: 100 };
  globalThis.SaveSystem = {
    SAVE_VERSION: 1,
    Core: {
      blockedReason: () => null,
      capture: async () => ({ ok: true, blob: { version: 1, savedAt: new Date().toISOString(), label: "Mistilteinn — Town Square", thumbnail: "", data: { activeScene: { sceneId: "sc1", sceneName: "Town Square" }, sceneBackgrounds: { sc1: "maps/town.webp" }, world: { ...world } } } }),
      restore: async (blob, name) => { rec.seq.push(`restore:${name}`); rec.restores.push({ name, data: structuredClone(blob.data) }); Object.assign(world, blob.data.world ?? {}); return { ok: true, label: blob.label, warnings: [] }; },
    },
  };
  globalThis.socketlib = { registerModule: () => ({ register() {}, executeAsUser: async () => ({ ok: false }), executeForUsers() {} }) };
  globalThis.fetch = async (u) => {
    rec.fetches.push(String(u));
    const p = String(u).replace(/^\//, "").replace(/\?.*$/, "");
    if (!disk.has(p)) return { ok: false, json: async () => null };
    return { ok: true, json: async () => JSON.parse(disk.get(p)) };
  };
  globalThis.foundry = { utils: { getRoute: (p) => `/${p}`, deepClone: (o) => structuredClone(o), randomID: () => "rnd" } };
  globalThis.FilePicker = {
    createDirectory: async (s, d) => { rec.dirs.push(d); },
    upload: async (s, d, f) => { rec.uploads.push(`${d}/${f.name}`); rec.seq.push(`write:${f.name}`); disk.set(`${d}/${f.name}`, f.parts[0]); return { path: `${d}/${f.name}` }; },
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
    rec, disk, user, world,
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

const sideHooks = (rec) => Object.keys(rec.hooks).filter((h) => !["init", "ready", "oniPlaytestReady"].includes(h));

// ── A: nothing anywhere but a Mistilteinn GM ──
for (const [cell, profile, role, label] of [["A1", "dragonslayer", 4, "Dragonslayer GM"], ["A2", "dragonslayer", 1, "Dragonslayer player"], ["A3", "mistilteinn", 1, "Mistilteinn player"]]) {
  const F = fakeFoundry({ profile, role });
  await F.boot(cell);
  const r = F.rec;
  check(`${cell} ${label}: no loader handle, no console`, !globalThis.oni?.PlaytestPtF && !globalThis.oni?.Playtest);
  check(`${cell} ${label}: no loader DOM / style`, !r.dom.includes("oni-pt-feedback-load-style") && r.dom.length === 0, r.dom.join());
  check(`${cell} ${label}: no extra hooks`, sideHooks(r).length === 0, sideHooks(r).join());
  check(`${cell} ${label}: no file reads / writes, no save-system calls`, r.fetches.length === 0 && r.uploads.length === 0 && r.restores.length === 0);
}

// ── C: Mistilteinn GM ──
{
  const F = fakeFoundry({ profile: "mistilteinn", role: 4 });
  const mod = await F.boot("C");
  await new Promise((r) => setTimeout(r, 10));
  const r = F.rec;
  const G = mod._forTests.gm();
  const PT = globalThis.oni.Playtest;
  const L = globalThis.oni.PlaytestPtF;
  check("C GM: loader installed (handle + style)", !!L && !!G?.loader && r.dom.includes("oni-pt-feedback-load-style"));
  const S = "2026-12-27_1530";
  const base = "worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/";

  // C1 — capture with and without a save (mode off: a table note).
  const s1 = await G.saveNote({ session: S, note: "inn door wrong", category: "bug", context: G.gather(), captures: {}, withSave: true });
  const s2 = await G.saveNote({ session: S, note: "just a thought", category: "idea", context: G.gather(), captures: {} });
  const save1 = JSON.parse(F.disk.get(`${base}${S}/N-001-save.json`) ?? "null");
  check("C1 note with save: restorable, save stamped with world/engine/save format", s1.ok && s1.item.snapshot === "restorable" && s1.item.save.kind === "restorable"
    && save1?.playtest?.kind === "feedback-save" && save1.playtest.v === 2 && save1.playtest.made.worldId === "mystery-of-mistilteinn" && save1.playtest.made.engine === "1.0.891" && save1.playtest.made.saveVersion === 1, JSON.stringify(save1?.playtest));
  check("C1 note with save: cheats recorded (mode off → none)", save1?.playtest?.cheats?.active === false && s1.item.context.cheats?.active === false);
  check("C1 note without save: diagnostic, no save file", s2.ok && s2.item.snapshot === "diagnostic" && !s2.item.save && !F.disk.has(`${base}${S}/N-002-save.json`));

  // C2 — diagnostic can't load.
  const d = await L.load({ session: S, localId: "N-002" }, { acceptWarnings: true, enterIfOff: true });
  check("C2 diagnostic note → refused, nothing restored, mode untouched", d.ok === false && d.reason === "diagnostic" && r.restores.length === 0 && !PT.isActive());
  const lsN = await L.listNotes(S);
  check("C2 list marks both kinds", lsN.map((x) => `${x.item.localId}:${x.kind}`).join() === "N-001:restorable,N-002:diagnostic");

  // C3 — mode off.
  const off = await L.load({ session: S, localId: "N-001" }, { acceptWarnings: true });
  check("C3 mode off → refused (mode-off), nothing restored", off.ok === false && off.reason === "mode-off" && r.restores.length === 0);

  // Change the world after the capture.
  F.world.switchOn = true; F.world.partyX = 999;
  r.seq.length = 0;
  const on = await L.load({ session: S, localId: "N-001" }, { acceptWarnings: true, enterIfOff: true });
  const iOrigin = r.seq.indexOf("write:origin.json");
  const iRp = r.seq.findIndex((x) => /^write:rp-\d+\.json$/.test(x));
  const iRestore = r.seq.findIndex((x) => x.startsWith("restore:"));
  check("C3 enterIfOff: origin saved, then a restore point, then the load", on.ok === true && PT.isActive() && iOrigin >= 0 && iOrigin < iRp && iRp < iRestore, r.seq.join(" "));
  check("C3 the loaded state = the captured state", F.world.switchOn === false && F.world.partyX === 100 && r.restores.at(-1).name === `playtest: Load attached save ${S}/N-001`);
  check("C3 the restore point holds the state before the load", (() => { const f = r.seq[iRp].slice(6); const rp = JSON.parse(F.disk.get(`worlds/mystery-of-mistilteinn/fu-saves/playtest/${f}`)); return rp.data.world.switchOn === true && rp.data.world.partyX === 999 && rp.playtest.kind === "restore-point"; })());
  check("C3 log: mutate + feedback-load entries", PT.getLog(10).some((e) => e.kind === "mutate" && /Load attached save/.test(e.text)) && PT.getLog(10).some((e) => e.kind === "feedback-load" && e.source === "pt-f"));

  // C4 — cheats at capture → warning, needs a yes.
  PT.log({ kind: "pt-d.skip", text: "Skip dialogue started in Mary (row 2)", source: "pt-d" });
  PT.log({ kind: "mutate", text: "Set switch MS_FIRST_FOG on", source: "pt-e.story" });
  await new Promise((res) => setTimeout(res, 5));
  F.world.partyX = 300;
  const s3 = await G.saveNote({ session: S, note: "after skip", category: "bug", context: G.gather(), captures: {}, withSave: true });
  const save3 = JSON.parse(F.disk.get(`${base}${S}/N-003-save.json`));
  check("C4 cheats in the stamp and the note", save3.playtest.cheats.active === true && save3.playtest.cheats.skipped.length === 1 && save3.playtest.cheats.storyEdits.length === 1 && s3.item.context.cheats.skipped.length === 1, JSON.stringify(save3.playtest.cheats));
  const insp3 = await L.inspect({ session: S, localId: "N-003" });
  check("C4 inspect: warn, cheats listed", insp3.ok && insp3.compat.level === "warn" && insp3.compat.warnings.some((w) => /Console overrides/.test(w)));
  F.world.partyX = 777;
  const n0 = r.restores.length;
  const noYes = await L.load({ session: S, localId: "N-003" });
  check("C4 without a yes → needs-confirm, nothing restored", noYes.ok === false && noYes.reason === "needs-confirm" && r.restores.length === n0);
  r.seq.length = 0;
  const yes = await L.load({ session: S, localId: "N-003" }, { acceptWarnings: true });
  check("C4 with a yes → restore point then load; state = capture", yes.ok && r.seq.findIndex((x) => /^write:rp-/.test(x)) < r.seq.findIndex((x) => x.startsWith("restore:")) && F.world.partyX === 300, r.seq.join(" "));

  // C5 — doctored versions.
  const doc = JSON.parse(F.disk.get(`${base}${S}/N-001-save.json`));
  doc.playtest.made.engine = "1.0.500";
  F.disk.set(`${base}${S}/N-001-save.json`, JSON.stringify(doc));
  const old = await L.inspect({ session: S, localId: "N-001" });
  check("C5 older engine → warning naming both versions", old.ok && old.compat.level === "warn" && old.compat.warnings.some((w) => /1\.0\.500.*1\.0\.891/.test(w)), JSON.stringify(old.compat?.warnings));
  doc.playtest.made.worldId = "fabula-ultima-2";
  F.disk.set(`${base}${S}/N-001-save.json`, JSON.stringify(doc));
  const n1 = r.restores.length;
  const other = await L.load({ session: S, localId: "N-001" }, { acceptWarnings: true });
  check("C5 another world → blocked, nothing restored", other.ok === false && other.reason === "incompatible" && /fabula-ultima-2/.test(other.error) && r.restores.length === n1);

  // C7 — references from a report.
  const byRef = await L.load(`save \`worlds/mystery-of-mistilteinn/fu-saves/playtest/feedback/${S}/N-003-save.json\``, { acceptWarnings: true });
  check("C7 load by a save path pasted from a report", byRef.ok === true);
  const bad = await L.load("nonsense", { acceptWarnings: true });
  check("C7 an unreadable reference → refused", bad.ok === false && bad.reason === "bad-ref");
  const missing = await L.load(`${S}/N-099`, { acceptWarnings: true });
  check("C7 a note not in this world → refused with how to copy it", missing.ok === false && missing.reason === "missing" && /copy the exported package/.test(missing.error));

  // Leave with restore → the original (before playtest mode) comes back.
  const lv = await PT.leave({ restore: true });
  check("C leave with restore → the origin state (taken at enter) is back", lv.ok && F.world.switchOn === true && F.world.partyX === 999 && !PT.isActive(), JSON.stringify(F.world));

  // C6 — writes.
  check("C6 writes only under fu-saves/playtest/", r.uploads.every((u) => u.startsWith("worlds/mystery-of-mistilteinn/fu-saves/playtest/")), r.uploads.filter((u) => !u.includes("/fu-saves/playtest/")).join());
  check("C6 never slot-N / index.json / review/", !r.uploads.some((u) => /slot-\d|\/index\.json$|\/review\//.test(u)));
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
