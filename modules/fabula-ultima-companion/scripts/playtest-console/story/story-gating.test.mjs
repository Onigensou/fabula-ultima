// Gating + Dragonslayer regression for PT-E (story editor, travel, inspector),
// extending PT-A's playtest-gating.test.mjs and PT-C's feedback-gating.test.mjs
// to the PT-E files. The real entry files (playtest-console.js,
// playtest-feedback.js, story/playtest-story.js, in module.json order) run
// against a fake Foundry (fake copied from feedback-gating.test.mjs).
//
// Cells:
//   A   Dragonslayer GM        → PT-E registers nothing: no hooks beyond init/ready,
//                                no sections, no DOM, no files, no PlaytestStory handle
//   A2  Dragonslayer player    → same
//   B   Mistilteinn player     → same (only PT-C's opt-in setting exists)
//   C   Mistilteinn GM         → Story (4), Travel (1), Inspect (1) sections through the
//                                contract; no writes at boot; no socket handler; module.json
//                                lists the entry after playtest-console.js
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
      const fbMod = await import(pathToFileURL(resolve(PTDIR, "feedback/playtest-feedback.js")).href + `?cell=${n}`);
      await import(pathToFileURL(resolve(HERE, "playtest-story.js")).href + `?cell=${n}`);
      for (const fn of rec.hooks.init ?? []) fn();
      game.user = user;
      for (const fn of rec.hooks.ready ?? []) await fn();
      await new Promise((r) => setTimeout(r, 0));
      return fbMod;
    },
  };
}

const sideHooks = (rec) => Object.keys(rec.hooks).filter((h) => !["init", "ready"].includes(h));

for (const [cell, profile, role, label] of [["A", "dragonslayer", 4, "Dragonslayer GM"], ["A2", "dragonslayer", 1, "Dragonslayer player"], ["B", "mistilteinn", 1, "Mistilteinn player"]]) {
  const F = fakeFoundry({ profile, role });
  await F.boot(cell);
  const r = F.rec;
  check(`${cell} ${label}: no hooks beyond init/ready`, sideHooks(r).filter((h) => h !== "oniPlaytestReady").length === 0, sideHooks(r).join());
  check(`${cell} ${label}: PT-E never waits for the console`, (r.hooks.oniPlaytestReady ?? []).length === 0);
  check(`${cell} ${label}: no PT-E handle, no console API`, !globalThis.oni?.PlaytestStory && !globalThis.oni?.Playtest);
  check(`${cell} ${label}: no DOM`, r.dom.length === 0, r.dom.join());
  check(`${cell} ${label}: no file reads / writes`, r.fetches.length === 0 && r.uploads.length === 0 && r.dirs.length === 0);
  check(`${cell} ${label}: no socket handler`, r.sockets.length === 0);
  check(`${cell} ${label}: no notifications`, r.notes.length === 0);
}

{
  const F = fakeFoundry({ profile: "mistilteinn", role: 4 });
  await F.boot("C");
  await new Promise((r) => setTimeout(r, 10));
  const r = F.rec;
  const H = globalThis.oni?.PlaytestStory;
  check("C GM: PT-E installed on the console", !!H && Object.isFrozen(H));
  const secs = H?.sections ?? [];
  check("C GM: 4 Story sections", secs.filter((s) => s.startsWith("story:pt-e.")).length === 4, secs.join());
  check("C GM: 1 Travel section", secs.filter((s) => s.startsWith("travel:pt-e.")).length === 1);
  check("C GM: 1 Inspect section", secs.filter((s) => s.startsWith("inspect:pt-e.")).length === 1);
  check("C GM: no writes at boot", r.uploads.length === 0 && r.dirs.length === 0, r.uploads.join());
  check("C GM: PT-E adds no socket handler", !r.sockets.some((s) => /story|pte|travel|inspect/i.test(s)), r.sockets.join());
  check("C GM: no PT-E key binding", r.keybindings.every((k) => ["playtestConsole", "playtestFeedbackNote"].includes(k.a)));
  // a mutate while playtest mode is off is refused before any game write
  let wrote = false;
  const m = await globalThis.oni.Playtest.mutate("x", async () => { wrote = true; return { ok: true }; });
  check("C GM: writes refused while playtest mode is off", m.ok === false && m.reason === "mode-off" && !wrote);
}

const mj = JSON.parse(readFileSync(resolve(PTDIR, "../../module.json"), "utf8"));
const es = mj.esmodules ?? [];
const iStory = es.indexOf("scripts/playtest-console/story/playtest-story.js"), iCon = es.indexOf("scripts/playtest-console/playtest-console.js");
check("module.json: story entry after playtest-console.js", iStory > iCon && iCon >= 0, `${iCon} < ${iStory}`);

console.log(fail ? `\n${fail} FAILED` : "\nALL PASS");
process.exit(fail ? 1 : 0);
