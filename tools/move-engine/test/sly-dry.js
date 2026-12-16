"use strict";
// Slayer: every game take (moves/dl/slayer-game.js) as a DRY RUN of the game runtime in Node, on a stub board (caster + the
// plan's targets), with the plans scripts/slayer/slayer-anim.js hands over (variantOf).
//   node test/sly-dry.js            every take; exit 1 when one throws, never ends, or a gated take has no gate
//   node test/sly-dry.js sl_weakpt -v one take (label prefix), its events
const path = require("path");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const fs = require("fs");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["dl", "head"], ["dl", "slayer"], ["dl", "slayer-game"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }));
// the notch probe: after the dry pass, its control object must read ALIVE at its own start (playback) and dead at the end
const PROBE = `
;(() => { const o = slNotch; slNotch = function (t, x) { const ctl = o(t, x); (globalThis.__SLY_NOTCH = globalThis.__SLY_NOTCH || []).push({ ctl, e: ME_PARTS[ME_PARTS.length - 1] }); return ctl; }; globalThis.__SLY_PROBE_PLAY = () => { PHASE = "play"; }; })();
`;
files[4].text = files[4].text.replace(/def\("sl_play"/, PROBE + 'def("sl_play"');
const inner = GB.innerSource({ files, key: "sl_play" });
// [label, plan, foes, allies, gated]
const PLANS = [
  ["sl_protect", { m: "sl_protect" }, 1, 1, 1], ["sl_protect no ally", { m: "sl_protect" }, 1, 0, 0],
  ["sl_weakpt", { m: "sl_weakpt" }, 1, 0, 1],
  ["sl_weakhit dazed +25", { m: "sl_weakhit", st: "dazed", cfg: { lvl: 1 } }, 1, 0, 1], ["sl_weakhit weak +15", { m: "sl_weakhit", st: "weak", cfg: { lvl: 0 } }, 1, 0, 1],
  ["sl_exploit", { m: "sl_exploit" }, 1, 0, 1],
  ["sl_harvest ally", { m: "sl_harvest" }, 1, 1, 1], ["sl_harvest self", { m: "sl_harvest" }, 1, 0, 1],
  ["unknown", { m: "zzz" }, 0, 0, 0],
];
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {}, once() {} };
const assets = { clips: {}, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
for (const m of inner.matchAll(/\b(?:bbFx|pxTint|piFx|muFx|esFx)\("([a-z0-9_]+)"/g)) for (const L of ["front", "back", "light"]) assets.clips["px_" + m[1] + "_" + L] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };

async function run([label, plan, nf, na]) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const uu = [...Array.from({ length: nf }, (_, i) => "f" + i), ...Array.from({ length: na }, (_, i) => "a" + i)];
  const targetTokens = [];
  uu.forEach((u, i) => { TOK["t" + i] = { x: u[0] === "f" ? 420 : 1300, y: 470 + i * 60, w: 90, h: 130, foot: 1, flip: 1, token: {} }; targetTokens.push({ center: {}, document: { uuid: u }, actor: { effects: [] } }); });
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }),
    art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const built = VARIANT_OF({ ...plan, foes: uu.filter((u) => u[0] === "f"), allies: uu.filter((u) => u[0] === "a") }, "k");
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1217 }, assets, outcomes: null, strikes: [], variant: built ? built.variant : JSON.stringify(plan) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const canvas = { tokens: { placeables: [] }, app: null };
  globalThis.__SLY_NOTCH = [];
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  return Promise.race([fn(ctx, canvas, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
}
let VARIANT_OF = null;
(async () => {
  const tmp = path.join(require("os").tmpdir(), "sly-anim-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmp, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "slayer", "slayer-anim.js")));
  VARIANT_OF = (await import(require("url").pathToFileURL(tmp).href)).variantOf; fs.unlinkSync(tmp);
  let bad = 0;
  for (const p of PLANS) { if (only && !p[0].startsWith(only)) continue;
    try { const rep = await run(p); const beats = rep.trace.filter((e) => e.type === "beat").map((e) => e.name);
      const stand = beats.filter((b) => /^Stand-in/.test(b)), noGate = p[4] && rep.gate == null, miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      // the notch: the dry pass ended it (dead = true); at playback its draw must see it alive on its first frames
      let notch = "";
      for (const { ctl, e } of globalThis.__SLY_NOTCH) {
        const dryDead = ctl.dead; let seen = null;
        try { e.p.t = 10; const c = new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : c), apply: () => c, set: () => true }); globalThis.__SLY_PROBE_PLAY && globalThis.__SLY_PROBE_PLAY(); e.p.draw(c, e.p, 0); seen = !e.p.dead; } catch (x) { seen = "threw " + x.message; }
        notch += ` · notch dry-end dead=${dryDead}, first frame alive=${seen}`;
      }
      const ok = !stand.length && !noGate && !miss.length; if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + p[0].padEnd(24) + " end " + String(rep.end).padStart(5) + " ms · gate " + String(rep.gate).padStart(5) + " · " + rep.trace.length + " events · " + beats.length + " beats"
        + (stand.length ? " · STAND-IN " + stand.join(", ") : "") + (noGate ? " · NO GATE" : "") + (miss.length ? " · missing " + [...new Set(miss)].join(", ") : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : "") + notch);
      if (verbose) for (const e of rep.trace) if (["clip", "sfx", "gate", "beat", "num"].includes(e.type)) console.log("    " + String(e.at).padStart(6) + " " + e.type + " " + (e.key || e.name || e.kind || ""));
    } catch (e) { bad++; console.log("✗ " + p[0].padEnd(24) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
