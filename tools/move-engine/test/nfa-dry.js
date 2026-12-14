"use strict";
// Floralist · Invoker · Merchant: every game take (moves/nfa/game.js) as a DRY RUN of the game runtime in Node, on a stub board
// (caster + the take's targets), with the variants scripts/nfa/nfa-anim.js hands over.
//   node test/nfa-dry.js             every take; exit 1 when one throws or never ends
//   node test/nfa-dry.js iv_blast -v one take (label prefix), its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["nfa", "head"], ["nfa", "floralist"], ["nfa", "invoker"], ["nfa", "merchant"], ["nfa", "game"]]
  .map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
const inner = GB.innerSource({ files, key: "nf_play" });
const WS = ["air", "earth", "fire", "bolt", "ice", "dark", "light"];
// [label, variant (k = the take), targets, expect an empty play]
const PLANS = [
  ["fl_plant", { k: "fl_plant", seed: "s-chrys" }, 0],
  ["fl_graft", { k: "fl_graft", seed: "s-lily", from: "s-aspho", t: 2 }, 0],
  ...[0, 1, 2, 3].map((mode) => ["fl_grow mode " + mode, { k: "fl_grow", seed: "s-lily", t: 1, mode }, 0]),
  ["fl_aura res T2", { k: "fl_aura", seed: "s-narc", t: 2 }, 3], ["fl_aura boost T1", { k: "fl_aura", seed: "s-prot", t: 1 }, 3], ["fl_aura boost T3", { k: "fl_aura", seed: "s-lotus", t: 3 }, 3], ["fl_aura alone", { k: "fl_aura", seed: "s-haw", t: 3 }, 0],
  ["fl_retype", { k: "fl_retype", seed: "s-chrys", t: 2, el: "fire" }, 3], ["fl_retype same", { k: "fl_retype", seed: "s-dand", t: 1, el: "bolt", same: 1 }, 3],
  ["fl_status T1", { k: "fl_status", seed: "s-aspho", t: 1 }, 1], ["fl_status T2", { k: "fl_status", seed: "s-orch", t: 2 }, 3], ["fl_status T1 none", { k: "fl_status", seed: "s-rose", t: 1 }, 0, true],
  ["fl_bloom", { k: "fl_bloom", seed: "s-rose" }, 2], ["fl_bloom dark", { k: "fl_bloom", seed: "s-aspho" }, 1], ["fl_bloom poison", { k: "fl_bloom", seed: "s-orch" }, 3], ["fl_bloom light", { k: "fl_bloom", seed: "s-peony" }, 1],
  ["fl_heal cure", { k: "fl_heal", seed: "s-lily", t: 1 }, 3], ["fl_heal mp", { k: "fl_heal", seed: "s-ginkgo", t: 3 }, 3],
  ["fl_iris T1", { k: "fl_iris", t: 1 }, 1], ["fl_iris T3", { k: "fl_iris", t: 3 }, 1],
  ["fl_gaz T1", { k: "fl_gaz", t: 1 }, 1], ["fl_gaz T3", { k: "fl_gaz", t: 3 }, 3],
  ["fl_hook T2 first", { k: "fl_hook", t: 2, first: 1 }, 1], ["fl_hook T1", { k: "fl_hook", t: 1, first: 0 }, 1],
  ["fl_ward T2", { k: "fl_ward", t: 2 }, 1], ["fl_ward T3", { k: "fl_ward", t: 3 }, 1],
  ["fl_carn", { k: "fl_carn" }, 1],
  ["fl_leave", { k: "fl_leave", seed: "s-lily", tree: 0 }, 0], ["fl_leave tree", { k: "fl_leave", seed: "s-chrys", tree: 1, greater: 1 }, 1],
  ...WS.map((ws) => ["iv_blast " + ws, { k: "iv_blast", ws, n: 2 }, 2]),
  ...WS.map((ws) => ["iv_hex " + ws, { k: "iv_hex", ws, n: 1 }, 1]),
  ["iv_hex ally dark", { k: "iv_hex", ws: "dark", ally: 1 }, 1], ["iv_hex ally light", { k: "iv_hex", ws: "light", ally: 1 }, 2],
  ...["air", "earth", "dark", "light"].map((ws) => ["iv_restore " + ws, { k: "iv_restore", ws }, 1]),
  ...["air", "earth", "fire", "bolt", "ice"].map((ws) => ["iv_strike " + ws, { k: "iv_strike", ws }, 2]),
  ...["fire", "bolt", "ice"].map((ws) => ["iv_drain " + ws, { k: "iv_drain", ws }, 1]),
  ["iv_bend", { k: "iv_bend", ws: "bolt" }, 1], ["iv_ripples", { k: "iv_ripples", ws: "ice" }, 1],
  ["iv_five", { k: "iv_five", ws: "fire", ally: 1 }, 1], ["iv_five alone", { k: "iv_five", ws: "dark", ally: 0 }, 0],
  ["iv_blast no target", { k: "iv_blast", ws: "air" }, 0, true],
  ["me_stock", { k: "me_stock" }, 1], ["me_expire", { k: "me_expire", n: 0 }, 1], ["me_expire 2 dish", { k: "me_expire", n: 1, dish: 1 }, 2],
  ["me_nap", { k: "me_nap" }, 0], ["me_nap wake", { k: "me_nap", wake: 1 }, 0], ["me_nap_wake", { k: "me_nap_wake" }, 0],
  ["unknown", { k: "zzz" }, 0, true],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {} };
const assets = { clips: {}, sfx: {}, sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[|: )"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };

async function run([label, plan, n]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [];
  for (let i = 0; i < n; i++) { TOK["t" + i] = { x: 420 + i * 60, y: 470 + (i % 3) * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} };
    targetTokens.push({ center: {}, document: { uuid: "t" + i }, actor: { effects: [] } }); }
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1215 }, assets, outcomes: null, strikes: [], variant: JSON.stringify(plan) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return await Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
(async () => {
  let bad = 0; const seen = new Set();
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const empty = !beats.length, want = !!p[3];
      const gateOk = empty || rep.gate != null;
      if (empty !== want || !gateOk) { bad++; console.log("✗ " + p[0].padEnd(22) + (empty !== want ? (empty ? " played nothing" : " should be empty") : " no gate")); continue; }
      if (!empty) seen.add(p[1].k);
      console.log("✓ " + p[0].padEnd(22) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " · " + rep.trace.length + " events · " + beats.length + " beats" + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(22) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  if (!only) { const all = [...inner.matchAll(/^def\("((?:fl|iv|me)_[a-z]+)"/gm)].map((m) => m[1]).concat(["me_nap_wake"]); const miss = all.filter((k) => !seen.has(k));
    console.log(seen.size + " / " + all.length + " takes played" + (miss.length ? " · NOT played: " + miss.join(", ") : "")); if (miss.length) bad++; }
  process.exit(bad ? 1 : 0);
})();
