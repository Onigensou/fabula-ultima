// Gating + Dragonslayer regression for PT-B (chapter select, quick saves,
// rewind). The real entry files (playtest-console.js + pt-b-checkpoints.js)
// run against a fake Foundry, as in ../playtest-gating.test.mjs.
//
// Cells:
//   A  Dragonslayer GM / B Mistilteinn player / B2 Dragonslayer player
//      → PT-B registers nothing but its inert once-hook: no canvasReady /
//        oniEventProgress hooks, no fetches, no writes, no window handle
//   C  Mistilteinn GM → 3 Play-tab sections, 4 quick actions, the two hooks,
//      reads only its own files + the world registry, writes nothing
//   E  engine hooks (event-executeCore.js, director-boot.js): the inserted
//      code is exactly "read window.oni?.Playtest; only if it has before(),
//      await it inside try/catch" (static check of the source), and the
//      guard does nothing when the console is absent (executed copy)
//
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) fail++;
};

function fakeFoundry({ profile, role }) {
  const rec = { hooks: {}, fetches: [], uploads: [], dirs: [], dom: [], notes: [] };
  const on = (n, fn) => { (rec.hooks[n] ??= []).push(fn); };
  globalThis.Hooks = { on, once: on, callAll: (n, ...a) => { for (const fn of rec.hooks[n] ?? []) fn(...a); }, off() {} };
  const user = { id: "u1", name: role >= 3 ? "Gamemaster" : "Onigensou", isGM: role >= 3, active: true };
  globalThis.game = {
    userId: "u1", user: null, data: { users: [{ _id: "u1", role }] },
    world: { id: profile === "mistilteinn" ? "mystery-of-mistilteinn" : "fabula-ultima-2" },
    modules: new Map([["socketlib", { active: true }]]),
    users: Object.assign([user], { filter: Array.prototype.filter }),
    scenes: Object.assign([], { active: { name: "Town Square" }, get: () => null }),
    keybindings: { register() {} },
  };
  globalThis.FU = { GameProfile: { id: () => profile } };
  globalThis.FUCompanion = { isPrimaryGM: () => user.isGM };
  globalThis.canvas = { scene: { name: "Town Square" } };
  globalThis.ui = { notifications: { info: (m) => rec.notes.push(m), warn: (m) => rec.notes.push(m), error: (m) => rec.notes.push(m) } };
  globalThis.window = globalThis;
  delete globalThis.oni;
  globalThis.socketlib = { registerModule: () => ({ register() {}, executeForUsers() {} }) };
  globalThis.fetch = async (u) => { rec.fetches.push(String(u)); return { ok: false, status: 404, json: async () => null }; };
  globalThis.foundry = { utils: { getRoute: (p) => `/${p}` } };
  globalThis.FilePicker = { createDirectory: async (s, d) => { rec.dirs.push(d); }, upload: async (s, d, f) => { rec.uploads.push(`${d}/${f.name}`); return { path: `${d}/${f.name}` }; } };
  globalThis.File = class { constructor(p, n) { this.name = n; } };
  const mkEl = (tag) => ({ tagName: tag, id: "", children: [], style: {}, dataset: {}, classList: { toggle() {} }, appendChild(c) { rec.dom.push(c.id || c.tagName); return c; }, addEventListener() {}, querySelector: () => mkEl("q"), querySelectorAll: () => [], remove() {}, replaceChildren() {}, insertAdjacentHTML() {} });
  globalThis.document = { body: mkEl("body"), head: mkEl("head"), getElementById: () => null, createElement: (t) => mkEl(t), querySelector: () => null };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  return {
    rec,
    async boot(n) {
      await import(pathToFileURL(resolve(HERE, "..", "playtest-console.js")).href + `?ptb=${n}`);
      await import(pathToFileURL(resolve(HERE, "pt-b-checkpoints.js")).href + `?ptb=${n}`);
      for (const fn of rec.hooks.init ?? []) fn();
      game.user = user;
      for (const fn of rec.hooks.ready ?? []) await fn();
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    },
  };
}

for (const [cell, profile, role, label] of [["A", "dragonslayer", 4, "Dragonslayer GM"], ["B", "mistilteinn", 1, "Mistilteinn player"], ["B2", "dragonslayer", 1, "Dragonslayer player"]]) {
  const F = fakeFoundry({ profile, role });
  await F.boot(cell);
  const r = F.rec;
  const extra = Object.keys(r.hooks).filter((h) => !["init", "ready", "oniPlaytestReady"].includes(h));
  check(`${cell} ${label}: no PT-B hooks (canvasReady, oniEventProgress)`, extra.length === 0, extra.join());
  check(`${cell} ${label}: no fetches`, r.fetches.length === 0, r.fetches.join());
  check(`${cell} ${label}: no writes`, r.uploads.length === 0 && r.dirs.length === 0);
  check(`${cell} ${label}: no console API / PT-B handle`, !globalThis.oni?.Playtest && !globalThis.oni?.PlaytestPTB);
  check(`${cell} ${label}: no DOM, no notifications`, r.dom.length === 0 && r.notes.length === 0);
}

{
  const F = fakeFoundry({ profile: "mistilteinn", role: 4 });
  await F.boot("C");
  const r = F.rec;
  const PT = globalThis.oni?.Playtest;
  check("C Mistilteinn GM: PT-B installed", !!globalThis.oni?.PlaytestPTB && !!PT);
  check("C Mistilteinn GM: canvasReady + oniEventProgress hooks", (r.hooks.canvasReady?.length ?? 0) === 1 && (r.hooks.oniEventProgress?.length ?? 0) === 2 && (r.hooks.oniEventExecuteStart?.length ?? 0) === 2 && (r.hooks.oniEventExecuteDone?.length ?? 0) === 2)   // + the shell's home refresh;
  const want = ["/worlds/mystery-of-mistilteinn/fu-saves/playtest/state.json", "/worlds/mystery-of-mistilteinn/fu-saves/playtest/rewind/journal.json",
    "/worlds/mystery-of-mistilteinn/fu-saves/playtest/quick/index.json", "/worlds/mystery-of-mistilteinn/content/playtest-checkpoints.json"];
  const got = r.fetches.map((u) => u.split("?")[0]);
  check("C Mistilteinn GM: reads only its files + the registry", got.every((u) => want.includes(u)) && want.every((u) => got.includes(u)), got.join(" "));
  check("C Mistilteinn GM: writes nothing at boot", r.uploads.length === 0 && r.dirs.length === 0);
  check("C Mistilteinn GM: no registry → says so (no crash)", globalThis.oni.PlaytestPTB.state().registry.errors.some((e) => /No checkpoint registry/.test(e)));
  check("C Mistilteinn GM: mode off → before() inert", await PT.before("event", { sourceId: "x" }) === undefined && r.uploads.length === 0);
}

// ── E: engine hooks ──
{
  const files = [["scripts/event-system/event-executeCore.js", "event"], ["scripts/battle-director/director-boot.js", "battle"]];
  for (const [f, kind] of files) {
    const src = readFileSync(resolve(ROOT, f), "utf8").replace(/\r\n/g, "\n");
    const i = src.indexOf("// Playtest Console (Mistilteinn GM only");
    const lines = i < 0 ? [] : src.slice(i).split("\n");
    const end = lines.findIndex((l) => l.trim() === "}");
    const block = end < 0 ? "" : lines.slice(0, end + 1).join("\n");
    const code = block.split("\n").filter((l) => !l.trim().startsWith("//")).map((l) => l.trim()).join(" ");
    // PT-QA: the event hook may also cancel a start, on an explicit `false` only (stale start after a console load).
    const okShape = kind === "event"
      ? /^const playtest = window\.oni\?\.Playtest; if \(playtest\?\.before\) \{ let cancel = false; try \{ cancel = \(await playtest\.before\("event", \{[^}]*\}\)\) === false; \} catch \(_\) \{\} if \(cancel\) return \{ ok: false, reason: "playtestStale", tileId: safeTileId \}; \}$/.test(code)
      : new RegExp(`^const playtest = window\\.oni\\?\\.Playtest; if \\(playtest\\?\\.before\\) \\{ try \\{ await playtest\\.before\\("${kind}", \\{[^}]*\\}\\); \\} catch \\(_\\) \\{\\} \\}$`).test(code);
    if (kind === "event") {
      // Executed copy of the cancel rule: only `false` cancels; undefined / anything else / a throw run the event.
      const run = new Function("window", `return (async () => { const playtest = window.oni?.Playtest; if (playtest?.before) { let cancel = false; try { cancel = (await playtest.before("event", {})) === false; } catch (_) {} if (cancel) return "cancelled"; } return "runs"; })();`);
      const outs = await Promise.all([run({}), run({ oni: { Playtest: { before: async () => undefined } } }), run({ oni: { Playtest: { before: async () => 0 } } }), run({ oni: { Playtest: { before: async () => { throw new Error("x"); } } } }), run({ oni: { Playtest: { before: async () => false } } })]);
      check("E event hook: only an explicit false cancels", outs.join() === "runs,runs,runs,runs,cancelled", outs.join());
    }
    check(`E ${f}: hook is the guarded one-liner`, okShape, code);
    check(`E ${f}: exactly one Playtest reference`, (src.match(/oni\?\.Playtest\b/g) ?? []).length === 1);   // \b: PT-D's window.oni?.PlaytestHooks is a different object
    // Executed copy of the guard: absent console → no call, no await (sync return).
    const fn = new Function("window", `return (async () => { let n = 0; const playtest = window.oni?.Playtest; if (playtest?.before) { n++; } return n; })();`);
    check(`E ${f}: absent console → guard skips`, (await fn({})) === 0 && (await fn({ oni: {} })) === 0 && (await fn({ oni: { Playtest: { before() {} } } })) === 1);
  }
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
