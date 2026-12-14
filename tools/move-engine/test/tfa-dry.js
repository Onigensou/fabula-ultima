"use strict";
// Esper · Mutant · Pilot: every game take (moves/tfa/game.js) as a DRY RUN of the game runtime in Node, on a stub board
// (caster + the plan's targets), with the plans scripts/tfa/tfa-anim.js hands over.
//   node test/tfa-dry.js            every take; exit 1 when one throws, never ends, or a gated take has no gate
//   node test/tfa-dry.js es_atmo -v one take (label prefix), its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["tfa", "head"], ["tfa", "esper"], ["tfa", "mutant"], ["tfa", "pilot"], ["tfa", "game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "tf_play" });
const hit = (n) => Array.from({ length: n }, (_, i) => ({ tokenUuid: "t" + i, hit: true, crit: false, amount: 20 }));
// [label, plan, targets, outcomes, gated]
const PLANS = [
  ["es_atmo air", { m: "es_atmo", el: "air", sec: 0 }, 1, hit(1), 1], ["es_atmo bolt s4", { m: "es_atmo", el: "bolt", sec: 4 }, 1, hit(1), 1],
  ["es_atmo ally (Field)", { m: "es_atmo", el: "air", sec: 2, ally: 1, field: 1, L: { foes: [0, 1], dealer: [1, 2] } }, 2, hit(1), 1],
  ["es_gravito earth", { m: "es_gravito", el: "earth", sec: 1, land: 0 }, 1, hit(1), 1], ["es_gravito land", { m: "es_gravito", el: "physical", sec: 1, land: 1 }, 1, hit(1), 1],
  ["es_photo dark", { m: "es_photo", el: "dark", sec: 2 }, 1, hit(1), 1], ["es_photo light", { m: "es_photo", el: "light", sec: 3 }, 1, hit(1), 1],
  ["es_thermo fire", { m: "es_thermo", el: "fire", sec: 1 }, 1, hit(1), 1], ["es_thermo ice", { m: "es_thermo", el: "ice", sec: 0 }, 1, hit(1), 1],
  ["es_clair", { m: "es_clair", focus: 1 }, 1, null, 1], ["es_backlash dazed", { m: "es_backlash", st: "Dazed", lvl: 0, sec: 1 }, 1, null, 1],
  ["es_backlash shaken lvl2", { m: "es_backlash", st: "Shaken", lvl: 2, sec: 3 }, 1, null, 1],
  ["es_shield", { m: "es_shield", sec: 2 }, 1, null, 1], ["es_shield field", { m: "es_shield", sec: 1, field: 1, L: { allies: [0, 2] } }, 2, null, 1],
  ["es_gravito land ally", { m: "es_gravito", el: "earth", sec: 2, land: 1, ally: 1, L: { foes: [0, 2], dealer: [2, 3] } }, 3, hit(2), 1], ["es_reassure", { m: "es_reassure", lvl: 1, sec: 1, L: { allies: [0, 1] } }, 1, null, 1],
  ["mu_therio 2 forms", { m: "mu_therio", forms: ["pterotheria", "pyrophora"] }, 1, null, 1],
  ["mu_therio greater 3", { m: "mu_therio", forms: ["amphibia", "electrophora", "tachytheria"], greater: true }, 1, null, 1],
  ...["arpaktida", "dynamotheria", "neurophagodia", "placophora", "pneumophora", "polypoda", "toxicophora"].map((f) => ["mu_therio " + f, { m: "mu_therio", forms: [f] }, 1, null, 1]),
  ["mu_geno", { m: "mu_geno", forms: ["arpaktida", "toxicophora"] }, 1, hit(1), 1], ["mu_ecdysis", { m: "mu_ecdysis", el: "fire" }, 1, null, 1],
  ["mu_biophagy", { m: "mu_biophagy" }, 1, hit(1), 1], ["mu_strike bolt", { m: "mu_strike", el: "bolt", dmg: 24 }, 1, hit(1), 1],
  ["mu_strike pyro 9", { m: "mu_strike", form: "pyrophora", dmg: 9 }, 1, hit(1), 1], ["mu_strike polypoda", { m: "mu_strike", form: "polypoda", L: { foes: [0, 3] } }, 3, hit(3), 1],
  ["mu_ecdysis greater ice", { m: "mu_ecdysis", el: "ice", greater: true }, 1, null, 1],
  ...["steed", "exo", "mecha"].flatMap((f) => [
    ["pi_summon " + f, { m: "pi_summon", frame: f }, 1, null, 1], ["pi_board in " + f, { m: "pi_board", frame: f, opt: 0 }, 1, null, 1], ["pi_board out " + f, { m: "pi_board", frame: f, opt: 1 }, 1, null, 1],
    ["pi_overload " + f, { m: "pi_overload", frame: f, el: "fire", dmg: 27 }, 1, hit(1), 1], ["pi_atk_mg " + f, { m: "pi_atk_mg", frame: f, L: { foes: [0, 2] } }, 2, hit(2), 1]]),
  ["pi_heart 0", { m: "pi_heart", frame: "steed", opt: 0 }, 1, null, 1], ["pi_heart 2", { m: "pi_heart", frame: "mecha", opt: 2 }, 1, null, 1],
  ["pi_config", { m: "pi_config", frame: "exo", swaps: 2 }, 1, null, 1], ["pi_witch", { m: "pi_witch", frame: "mecha", opt: 1 }, 1, null, 1],
  ["pi_sync", { m: "pi_sync", frame: "steed", partner: 0, L: { allies: [1, 2] } }, 2, null, 1], ["pi_counter", { m: "pi_counter", frame: "exo" }, 1, hit(1), 1],
  ["pi_atk_cannon", { m: "pi_atk_cannon", frame: "mecha" }, 1, hit(1), 1], ["pi_atk_blade", { m: "pi_atk_blade", frame: "steed" }, 1, hit(1), 1],
  ["pi custom look", { m: "pi_atk_cannon", frame: "steed", look: "Character/x.png", lk: 120 }, 1, hit(1), 1],
  ["none", { m: "none" }, 0, null, 0], ["unknown", { m: "zzz" }, 0, null, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
// the pixelfx the moves name through their own helpers (piFx / muFx / bbFx …): every layer
for (const m of inner.matchAll(/\b(?:bbFx|pxTint|piFx|muFx|esFx)\("([a-z0-9_]+)"/g)) for (const L of ["front", "back", "light"]) assets.clips["px_" + m[1] + "_" + L] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };
for (const k of ["pilot_steed", "pilot_exo_back", "pilot_exo_front", "pilot_mecha", "pilot_mod_axe", "pilot_mod_gun", "pilot_mod_plating", "pilot_mod_sensor", "pilot_mod_shield", "pilot_mod_wrench"]) assets.sprites[k] = "x.png";

async function run([label, plan, n, outcomes]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1215 }, assets, outcomes, strikes: [], variant: JSON.stringify(plan) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
(async () => {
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
