"use strict";
// Ace of Cards: every game take (moves/ace/game.js) as a DRY RUN of the game runtime in Node, on a stub board (caster +
// the plan's targets), with the plans scripts/ace/ace-anim.js hands over (variantOf: card order, semantic keys).
//   node test/ace-dry.js            every take; exit 1 when one throws, never ends, or a gated take has no gate
//   node test/ace-dry.js ac_trap -v one take (label prefix), its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["ace", "head"], ["ace", "ace"], ["ace", "game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "ac_play" });
const hit = (n) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: true, crit: false, amount: 20 }));
// [label, plan, targets, outcomes, gated]
const PLANS = [
  ["ac_draw 2", { m: "ac_draw", cards: ["H2", "S6"] }, 0, null, 1], ["ac_draw 5", { m: "ac_draw", cards: ["H2", "S6", "D1", "C7", "J2"] }, 0, null, 1],
  ["ac_pair fire", { m: "ac_pair", cards: ["H5", "S5"], elem: "fire" }, 0, null, 1], ["ac_pair air", { m: "ac_pair", cards: ["D5", "J1"], elem: "air", faces: { J1: { v: 5, s: "C" } } }, 0, null, 1],
  ["ac_trouble", { m: "ac_trouble", cards: ["H6", "S3", "D6", "C3"], elem: "earth" }, 2, hit(2), 1], ["ac_trouble 1 foe joker", { m: "ac_trouble", cards: ["J1", "S3", "D6", "C3"], elem: "dark" }, 1, hit(1), 1],
  ["ac_triple", { m: "ac_triple", cards: ["H4", "D4", "S4"] }, 3, null, 1], ["ac_triple solo", { m: "ac_triple", cards: ["H4", "D4", "J2"] }, 0, null, 1],
  ["ac_bflush light", { m: "ac_bflush", cards: ["S6", "D3", "H5", "C4"], elem: "light" }, 3, hit(3), 1], ["ac_bflush dark", { m: "ac_bflush", cards: ["S7", "D4", "J1", "C6"], elem: "dark", faces: { J1: { v: 5, s: "H" } } }, 3, hit(3), 1],
  ["ac_mflush ice", { m: "ac_mflush", cards: ["S2", "S3", "S4", "S5"], elem: "ice" }, 3, hit(3), 1], ["ac_mflush air", { m: "ac_mflush", cards: ["D2", "D3", "D4", "D5"], elem: "air" }, 2, hit(2), 1],
  ["ac_full inflict", { m: "ac_full", cards: ["H5", "D5", "C5", "S2", "H2"], mode: "inflict", st: ["shaken", "weak"] }, 3, null, 1], ["ac_full cleanse", { m: "ac_full", cards: ["H6", "D6", "C6", "S2", "H2"], mode: "cleanse" }, 3, null, 1],
  ["ac_jackpot", { m: "ac_jackpot", cards: ["D7", "C7", "H7", "S7"] }, 3, null, 1],
  ["ac_monarch dark", { m: "ac_monarch", cards: ["J1", "D7", "C7", "H7", "S7"], elem: "dark" }, 3, hit(3), 1], ["ac_monarch light 1", { m: "ac_monarch", cards: ["D6", "C6", "H6", "S6", "J2"], elem: "light" }, 1, hit(1), 1],
  ["ac_trap sprung", { m: "ac_trap", cards: ["J1"], sprung: true }, 1, null, 1], ["ac_trap miss", { m: "ac_trap", cards: ["C2"], sprung: false }, 1, null, 1],
  ["ac_vg_set", { m: "ac_vg_set", cards: ["H4"] }, 0, null, 1],
  ["ac_vg_block match", { m: "ac_vg_block", cards: ["S3"], elem: "ice", blocks: true }, 0, null, 1], ["ac_vg_block none", { m: "ac_vg_block", cards: ["C3"], elem: "ice", blocks: false }, 0, null, 1],
  ["ac_don crit", { m: "ac_don", crit: true }, 1, hit(1), 1], ["ac_don miss", { m: "ac_don", crit: false }, 1, null, 1],
  ["ac_don_coin", { m: "ac_don_coin", crit: true }, 1, null, 0], ["ac_don_hit", { m: "ac_don_hit", crit: true }, 1, hit(1), 1],
  ["no foes (monarch)", { m: "ac_monarch", cards: ["D6", "C6", "H6", "S6", "J2"], elem: "light" }, 0, null, 0],
  ["unknown", { m: "zzz" }, 0, null, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
// the element hit table (NF_HIT: air: "091_wind_one_1", …) names its clips by string
for (const m of inner.matchAll(/: "(\d{3}_[a-z_0-9]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
// the pixelfx the moves name through their own helpers (piFx / muFx / bbFx …): every layer
for (const m of inner.matchAll(/\b(?:bbFx|pxTint|piFx|muFx|esFx)\("([a-z0-9_]+)"/g)) for (const L of ["front", "back", "light"]) assets.clips["px_" + m[1] + "_" + L] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };

async function run([label, plan, n, outcomes, , o = {}]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: o.ko ? { k: { ko: { img: { width: 90, height: 60 }, foot: 1, w: 90, h: 60 } } } : {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1215 }, assets, outcomes, strikes: [], variant: JSON.stringify(VARIANT_OF(plan)) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
let VARIANT_OF = null;
(async () => {
  // ace-anim.js is a browser module (a .js ES module, Hooks at load): a temp .mjs copy with a Hooks stub
  globalThis.Hooks.once = () => {}; const tmp = path.join(require("os").tmpdir(), "ace-anim-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmp, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "ace", "ace-anim.js")));
  VARIANT_OF = (await import(require("url").pathToFileURL(tmp).href)).variantOf; fs.unlinkSync(tmp);
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const stand = beats.filter((b) => /^Stand-in/.test(b)), noGate = p[4] && rep.gate == null, miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      const ok = !stand.length && !noGate && !miss.length; if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + p[0].padEnd(26) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " · " + rep.trace.length + " events · " + beats.length + " beats"
        + (stand.length ? " · STAND-IN " + stand.join(", ") : "") + (noGate ? " · NO GATE" : "") + (miss.length ? " · missing " + [...new Set(miss)].join(", ") : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(26) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
