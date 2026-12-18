"use strict";
// Tailor: every game take (moves/tailor/game.js) as a DRY RUN of the game runtime in Node, on a stub board (caster + the plan's
// targets), with the plans scripts/tailor/tailor-anim.js hands over (foes first, then the Model, then the puppet).
//   node test/tailor-dry.js              every take; exit 1 when one throws, never ends, plays a stand-in, misses a clip / sound,
//                                        has no gate, or its length differs from the expected (an open-ended particle)
//   node test/tailor-dry.js tl_spindle -v one take (label prefix), its events
const path = require("path");
const fs = require("fs");
const GB = require("../build/game-build.js");
const XF = require("../build/tailor-xform.js");
const ROOT = path.join(__dirname, "..");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["tailor", "head"], ["tailor", "tailor"], ["tailor", "game"]].map(([fam, f]) => {
  let text = rd(path.join(ROOT, "moves", fam, f + ".js")); if (fam === "tailor" && f === "tailor") text = XF.tailorGameText(text); return { name: f, text }; });
const inner = GB.innerSource({ files, key: "tl_play" });
const B = require("../build/tailor-anims.js");   // the shipped asset maps (also rebuilds scripts/tailor/tailor-anims.js)
const L = (foes, model, pup = 0) => ({ foes: [0, foes], model: [foes, foes + model], pup: [foes + model, foes + model + pup] });
// [label, plan, targets, gated]
const PLANS = [
  ["tl_measure", { m: "tl_measure", L: L(0, 1), dir: -1 }, 1, 1],
  ["tl_mark model", { m: "tl_mark", L: L(1, 1) }, 2, 1], ["tl_mark self", { m: "tl_mark", L: L(1, 0) }, 1, 1],
  ["tl_rider", { m: "tl_rider", L: L(1, 0) }, 1, 1],
  ["tl_thread", { m: "tl_thread", L: L(1, 1) }, 2, 1], ["tl_thread nofoe", { m: "tl_thread", L: L(0, 1), dir: 1 }, 1, 1],
  ["tl_marionette ip2", { m: "tl_marionette", L: L(0, 0), cfg: { ip: 2 }, dir: -1 }, 0, 1],
  ["tl_marionette ip6 spot", { m: "tl_marionette", L: L(0, 0), cfg: { ip: 6 }, spot: { x: 900, y: 600 }, img: "worlds/x/marionette.webp" }, 0, 1],
  ["tl_marionette token", { m: "tl_marionette", L: L(0, 0, 1), cfg: { ip: 4 } }, 1, 1],
  ["tl_downsize 1", { m: "tl_downsize", L: L(1, 0), cfg: { steps: 1 } }, 1, 1], ["tl_downsize 2", { m: "tl_downsize", L: L(1, 0), cfg: { steps: 2 } }, 1, 1],
  ["tl_downsize 9 (clamped)", { m: "tl_downsize", L: L(1, 0), cfg: { steps: 9 } }, 1, 1],
  ["tl_spindle 1", { m: "tl_spindle", L: L(0, 1), cfg: { copies: 1 } }, 1, 1],
  ["tl_spindle 4 cols", { m: "tl_spindle", L: L(0, 1), cfg: { copies: 4 }, cols: ["255,0,0", "0,255,0", "bad", "0,0,255"] }, 1, 1],
  ["tl_spindle 7 (clamped)", { m: "tl_spindle", L: L(0, 1), cfg: { copies: 7 } }, 1, 1],
  ["tl_bondpay", { m: "tl_bondpay", L: L(0, 1) }, 1, 1],
  // no L: a play_animation row / the action's own turn (targets by position)
  ["tl_measure row", { m: "tl_measure" }, 1, 1], ["tl_thread row", { m: "tl_thread" }, 2, 1], ["tl_downsize row", { m: "tl_downsize" }, 1, 1],
  ["tl_marionette row", { m: "tl_marionette", cfg: { ip: 3 } }, 1, 1], ["tl_marionette row none", { m: "tl_marionette" }, 0, 1],
  ["tl_mark no foe",{ m: "tl_mark", L: L(0, 1) }, 1, 0], ["tl_measure no model", { m: "tl_measure", L: L(0, 0) }, 0, 0],
  ["unknown", { m: "zzz" }, 0, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: B.clips, sfx: B.sfx, sprites: B.sprites };

async function run([label, plan, n]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 260, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1218 }, assets, outcomes: null, strikes: [], variant: JSON.stringify(plan) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
(async () => {
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const stand = beats.filter((b) => /^Stand-in/.test(b)), noGate = p[3] && rep.gate == null, miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      const silentOk = miss.filter((k) => k !== "Magic2");   // silent on the approved page too (build/tailor-anims.js SILENT)
      const plays = beats.length > 0, wantPlay = !!p[3], open = rep.total > rep.end + 1500;
      const ok = !stand.length && !noGate && !silentOk.length && plays === wantPlay && !open; if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + p[0].padEnd(26) + " end " + String(rep.end).padStart(5) + " ms · total " + String(rep.total).padStart(5) + " · gate " + String(rep.gate).padStart(5) + " · " + rep.trace.length + " events · " + beats.length + " beats"
        + (stand.length ? " · STAND-IN " + stand.join(", ") : "") + (noGate ? " · NO GATE" : "") + (silentOk.length ? " · missing " + [...new Set(silentOk)].join(", ") : "")
        + (plays !== wantPlay ? " · " + (plays ? "PLAYED (should not)" : "PLAYED NOTHING") : "") + (open ? " · HELD OPEN" : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(26) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
