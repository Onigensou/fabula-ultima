"use strict";
// Monk: every game take (moves/monk/game.js) as a DRY RUN of the game runtime in Node, on a stub board (caster + the plan's
// targets), with the plans scripts/monk/monk-anim.js hands over (variantOf).
//   node test/monk-dry.js            every take; exit 1 when one throws, never ends, plays a stand-in, or a gated take has no gate
//   node test/monk-dry.js mk_shot -v one take (label prefix), its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["monk", "head"], ["monk", "monk"], ["monk", "game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "mk_play" });
// [label, plan, targets (the runtime's: the caster already dropped), gated]
const PLANS = [
  ["mk_renewal page default", { m: "mk_renewal", lim: 6, kinds: "ccc", split: [{ hp: 1, mp: 1 }, { hp: 1 }] }, 2, 1],
  ["mk_renewal 3 beads 2 tgt MP", { m: "mk_renewal", lim: 5, kinds: "ccr", split: [{ hp: 1 }, { mp: 2 }] }, 2, 1],
  ["mk_renewal self+ally MP", { m: "mk_renewal", lim: 5, kinds: "crr", split: [{ hp: 2 }, { mp: 1 }], me: 0 }, 1, 1],
  ["mk_renewal self only", { m: "mk_renewal", lim: 4, kinds: "cc", split: [{ hp: 1, mp: 1 }], me: 0 }, 0, 1],
  ["mk_shot page default", { m: "mk_shot", lim: 6, kinds: "cccc", split: [{ hp: 2 }, { hp: 1, mp: 1 }] }, 2, 1],
  ["mk_shot 4 beads 3 foes misses", { m: "mk_shot", lim: 6, kinds: "ccrr", split: [{ hp: 1, mp: 1, hpHit: true, mpHit: false }, { hp: 1, hpHit: false }, { mp: 1, mpHit: true }] }, 3, 1],
  ["mk_shot all miss", { m: "mk_shot", lim: 6, kinds: "cc", split: [{ hp: 1, hpHit: false }, { mp: 1, mpHit: false }] }, 2, 1],
  ["mk_fortress raise page", { m: "mk_fortress", lim: 6, kinds: "cccc", split: [{ n: 2 }, { n: 2 }], me: 0 }, 1, 1],
  ["mk_fortress raise 3 allies", { m: "mk_fortress", lim: 6, kinds: "ccr", split: [{ n: 1 }, { n: 1 }, { n: 1 }] }, 3, 1],
  ["mk_fortress absorb", { m: "mk_fortress", take: "absorb", sl: 3, split: [{ n: 2 }, { n: 2 }], me: 0 }, 1, 1],
  ["mk_fortress absorb 1", { m: "mk_fortress", take: "absorb", sl: 2, split: [{ n: 3 }] }, 1, 1],
  ["mk_beaded sword atk", { m: "mk_beaded", n: 6, kinds: "ccccrr", wpn: "Sword", atk: true }, 1, 1],
  ["mk_beaded bow atk", { m: "mk_beaded", n: 6, kinds: "cccccc", wpn: "Bow", atk: true }, 1, 1],
  ["mk_beaded heavy miss", { m: "mk_beaded", n: 5, kinds: "ccccc", wpn: "Heavy", atk: true, hit: false }, 1, 1],
  ["mk_beaded spear crit", { m: "mk_beaded", n: 6, wpn: "Spear", atk: true, crit: true }, 1, 1],
  ["mk_beaded no atk", { m: "mk_beaded", n: 6, kinds: "ccccrr", atk: false }, 0, 1],
  ["mk_beaded atk, no target", { m: "mk_beaded", n: 6, wpn: "Sword", atk: true }, 0, 1],
  // = the page's own sliders (parity with the mockup run): renewal mp 2 · renewal n 3 + self · shot n 3 "second dodges" · shot "MP beads miss"
  ["= page renewal mp 2", { m: "mk_renewal", split: [{ hp: 1, mp: 1 }, { mp: 1 }] }, 2, 1],
  ["= page renewal self n 3", { m: "mk_renewal", split: [{ hp: 1 }, { hp: 1 }, { mp: 1 }], me: 0 }, 2, 1],
  ["= page shot 3 foes dodge", { m: "mk_shot", split: [{ hp: 1, mp: 1 }, { hp: 1, hpHit: false }, { hp: 1 }] }, 3, 1],
  ["= page shot MP beads miss", { m: "mk_shot", split: [{ hp: 2 }, { hp: 1, mp: 1, mpHit: false }] }, 2, 1],
  ["mk_shot no foes", { m: "mk_shot", split: [] }, 0, 0],
  ["bare take mk_shot", "mk_shot", 2, 1],
  ["unknown", { m: "zzz" }, 0, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
for (const m of inner.matchAll(/\bclip: "(\d{3}_[a-z_0-9]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
for (const m of inner.matchAll(/\b(?:bbFx|pxTint)\("([a-z0-9_]+)"/g)) for (const L of ["front", "back", "light"]) assets.clips["px_" + m[1] + "_" + L] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };

async function run([label, plan, n]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1216 }, assets, outcomes: null, strikes: [], variant: JSON.stringify(VARIANT_OF(plan)) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
let VARIANT_OF = null;
(async () => {
  // monk-anim.js is a browser module (a .js ES module, Hooks at load): a temp .mjs copy with a Hooks stub
  globalThis.Hooks.once = () => {}; const tmp = path.join(require("os").tmpdir(), "monk-anim-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmp, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "monk", "monk-anim.js")));
  VARIANT_OF = (await import(require("url").pathToFileURL(tmp).href)).variantOf; fs.unlinkSync(tmp);
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const stand = beats.filter((b) => /^Stand-in/.test(b)), noGate = p[3] && rep.markGate == null && rep.firstHit == null, miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      const ok = !stand.length && !noGate && !miss.length; if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + p[0].padEnd(30) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " (mark " + rep.markGate + ", 1st num " + rep.firstHit + ") · " + rep.trace.length + " events · beats " + beats.join(" > ")
        + (stand.length ? " · STAND-IN " + stand.join(", ") : "") + (noGate ? " · NO GATE" : "") + (miss.length ? " · missing " + [...new Set(miss)].join(", ") : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num", "hit"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(30) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
