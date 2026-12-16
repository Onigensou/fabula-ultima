"use strict";
// Hunter: every game take (moves/dl/hunter-game.js) as a DRY RUN of the game runtime in Node, on a stub board, with the
// plans scripts/hunter/hunter-anim.js hands over (variantOf).
//   node test/hunter-dry.js            every take; exit 1 when one throws or never ends
//   node test/hunter-dry.js hn_set -v  one take, its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const XF = require("../build/dl-hunter-xform.js");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["dl", "head"], ["dl", "hunter"], ["dl", "hunter-game"]].map(([fam, f]) => ({ name: f, text: (fam === "dl" && f === "hunter" ? XF.hunterGameText : (s) => s)(rd(path.join(ROOT, "moves", fam, f + ".js"))) }));
const inner = GB.innerSource({ files, key: "hn_play" });
const hit = (n) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: true, crit: false, amount: 20 }));
// [label, plan, targets, outcomes, gated]
const F = (n) => Array.from({ length: n }, (_, i) => "t" + i);
const TK = ["hn_tripwire", "hn_siren", "hn_smoke", "hn_snare", "hn_blind", "hn_mocking", "hn_dart", "hn_snap", "hn_sting", "hn_bear", "hn_moth", "hn_fly", "hn_explosive", "hn_venom", "hn_mirror"];
const PLANS = [["hn_set 3", { m: "hn_set", foes: F(3) }, 3, null, 1],
  ...TK.map((m) => [m + " 3 caught 2", { m, foes: F(3), caught: ["t0", "t2"], v: m === "hn_sting" ? "bolt" : undefined }, 3, null, 1]),
  ["hn_snare flying", { m: "hn_snare", foes: F(3), caught: F(3), flying: ["t1"] }, 3, null, 1], ["hn_fly flying", { m: "hn_fly", foes: F(2), caught: F(2), flying: ["t0"] }, 2, null, 1],
  ["hn_mirror 1", { m: "hn_mirror", foes: F(1), caught: F(1) }, 1, null, 1], ["hn_explosive none caught", { m: "hn_explosive", foes: F(3), caught: [] }, 3, null, 1],
  ["hn_lockon", { m: "hn_lockon", foes: F(1) }, 1, null, 1], ["hn_track", { m: "hn_track", foes: F(1) }, 1, null, 1]];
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
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1215 }, assets, outcomes, strikes: [], variant: VARIANT_OF(plan, "k").variant } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
let VARIANT_OF = null;
(async () => {
  // hunter-anim.js is a browser module (a .js ES module, Hooks at load): a temp .mjs copy with a Hooks stub
  globalThis.Hooks.once = () => {}; const tmp = path.join(require("os").tmpdir(), "hunter-anim-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmp, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "hunter", "hunter-anim.js")));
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
