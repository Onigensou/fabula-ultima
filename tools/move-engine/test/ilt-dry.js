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
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["ilt", "moves"], ["ilt", "game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "il_play" });
// [label, plan, own targets, phantasm tokens, outcomes]
const hit = (n) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: true, crit: false, amount: 20 }));
const PLANS = [
  ["dread new", { m: "dread", st: 1, ex: 0 }, 1, 0, hit(1)], ["dread existing", { m: "dread", st: 0, ex: 1 }, 1, 1, hit(1)],
  ["mockery new", { m: "mockery", again: 0 }, 1, 0, hit(1)], ["mockery again", { m: "mockery", again: 1 }, 1, 1, [{ tokenUuid: "t0", hit: false }]],
  ["numen", { m: "numen", ess: 2 }, 0, 0, null], ["blitz 3", { m: "blitz" }, 1, 3, hit(1)], ["blitz none", { m: "blitz" }, 1, 0, hit(1)],
  ["spectral", { m: "spectral", st: 0 }, 3, 2, hit(3)], ["vital", { m: "vital" }, 2, 2, null], ["essence", { m: "essence" }, 3, 3, null],
  ["precover", { m: "precover" }, 0, 1, null], ["placebo", { m: "placebo" }, 3, 0, null],
  ["condemn turn", { m: "condemn_turn", st: 1 }, 1, 0, null], ["condemn won", { m: "condemn_won", st: 0 }, 1, 0, null], ["condemn won (none)", { m: "condemn_won", st: 0 }, 0, 0, null],
  ["encourage", { m: "encourage", attr: 3 }, 1, 0, null], ["ally", { m: "ally" }, 1, 0, null],
  ["alchemy self", { m: "alchemy", tier: 0, tgt: 0, eff: 1, self: 1 }, 0, 0, null], ["alchemy enemies", { m: "alchemy", tier: 2, tgt: 3, eff: 2, self: 0 }, 3, 0, null],
  ["alchemy party", { m: "alchemy", tier: 1, tgt: 2, eff: 8, self: 1 }, 2, 0, null], ["alchemy one foe", { m: "alchemy", tier: 0, tgt: 1, eff: 0, self: 0 }, 1, 0, null],
  ["infusion pyro", { m: "infusion", inf: 1 }, 1, 0, hit(1)], ["infusion vampire", { m: "infusion", inf: 8 }, 1, 0, hit(1)],
  ["magicannon hit", { m: "magicannon" }, 1, 0, hit(1)], ["magicannon miss", { m: "magicannon" }, 1, 0, [{ tokenUuid: "t0", hit: false }]],
  ["cannon ready", { m: "cannon_ready" }, 0, 0, null], ["magicsphere", { m: "magicsphere" }, 0, 0, null],
  ["override turn", { m: "override_turn" }, 1, 0, null], ["override end", { m: "override_end" }, 1, 0, null], ["none", { m: "none" }, 0, 0, null],
];
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: {}, sprites: { magicannon: "x" } };
for (const m of inner.matchAll(/\bclip\("([a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };

async function run([label, plan, nOwn, nPh, outcomes]) {
  const n = nOwn + nPh, TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { const ph = i >= nOwn; TOK["t" + i] = { x: ph ? 1050 - i * 30 : 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: plan.m === "override_end" ? [{ name: "Magitech Override", disabled: false }] : [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1214 }, assets, outcomes, strikes: [], variant: JSON.stringify({ ...plan, nt: nOwn }) } };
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
