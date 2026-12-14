"use strict";
// Illusionist · Orator · Tinkerer: every game take (moves/ilt/game.js) as a DRY RUN of the game runtime in Node, on a stub board
// (caster + the plan's targets + phantasm tokens), with the plans scripts/ilt/ilt-anim.js hands over.
//   node test/ilt-dry.js            every take; exit 1 when one throws or never ends
//   node test/ilt-dry.js dread -v   one take, its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["hfa", "moves"], ["hfa", "game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "hf_play" });
// [label, plan, targets, outcomes]  (L: [from, to) ranges into the targets)
const hit = (n) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: true, crit: false, amount: 20 }));
const KEY = { name: "Hope", type: "dark", col: "#e07ab8", st: "Shaken", attr: "Willpower", rec: "HP", spot: "pink" };
const FLAME = { name: "Flame", type: "fire", col: "#e8603c", st: "Shaken", attr: "Might", rec: "HP", spot: "amber" };
const PLANS = [
  ["bishop tithe", { m: "bishop", br: 0, L: { allies: [0, 2], foes: [2, 5] } }, 5, null], ["bishop zeal", { m: "bishop", br: 1, L: { allies: [0, 2], foes: [2, 5] } }, 5, null],
  ["castle siege", { m: "castle", br: 0, L: { allies: [0, 2], foes: [2, 5] } }, 5, null], ["castle supply", { m: "castle", br: 1, L: { allies: [0, 3], foes: [3, 4] } }, 4, null],
  ["cavalry", { m: "cavalry", L: { allies: [0, 1], foes: [1, 3] } }, 3, null],
  ["gambit turn", { m: "gambit_turn" }, 1, null], ["gambit heal", { m: "gambit_heal", L: { allies: [0, 1] } }, 1, null], ["gambit cmd", { m: "gambit_cmd" }, 0, null],
  ["tabula", { m: "tabula", L: { foes: [0, 3] } }, 3, null],
  ...["banshee", "kraken", "maenad", "nightmare", "peacock", "satyr"].map((d) => ["dance " + d, { m: d, res: 0 }, 1, null]),
  ["dance satyr no", { m: "satyr", res: 1 }, 1, null],
  ...["hydra", "phoenix", "yeti"].map((d) => ["dance " + d, { m: d, opt: 1, fml: 1, L: { allies: [1, 2] } }, 2, null]),
  ["dance yeti alone", { m: "yeti", opt: 0, fml: 0 }, 1, null],
  ["dance showstopper", { m: "nightmare", res: 0, k: 1.3, sp: 1 }, 1, null],
  ["show open", { m: "show_open" }, 0, null], ["show close", { m: "show_close" }, 0, null],
  ...["Calm", "Energetic", "Lively", "Solemn"].map((t) => ["verse " + t + " medium", { m: "verse", tone: t, vol: 1, key: KEY, L: { verse: [0, 3], allies: [0, 3] } }, 3, null]),
  ...["Frantic", "Haunting", "Menacing"].map((t) => ["verse " + t + " high", { m: "verse", tone: t, vol: 2, key: FLAME, L: { verse: [0, 3], allies: [3, 5] } }, 5, hit(3)]),
  ["verse Frantic low", { m: "verse", tone: "Frantic", vol: 0, key: FLAME, L: { verse: [0, 1], allies: [1, 2] } }, 2, hit(1)],
  ["verse chord high", { m: "verse", tone: "Frantic", vol: 2, chord: true, key: FLAME, L: { verse: [0, 2], allies: [2, 4] } }, 4, hit(2)],
  ["theme", { m: "theme", key: KEY }, 0, null], ["none", { m: "none" }, 0, null], ["unknown", { m: "zzz" }, 0, null],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: {}, sprites: { cm_sword: "data:image/png;base64,iVBORw0KGgo=" } };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };

async function run([label, plan, n, outcomes]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1214 }, assets, outcomes, strikes: [], variant: JSON.stringify(plan) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  const rep = await Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
  return rep;
}
(async () => {
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      console.log("✓ " + p[0].padEnd(20) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " · " + rep.trace.length + " events · " + beats.length + " beats" + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(20) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
