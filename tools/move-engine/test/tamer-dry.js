"use strict";
// Tamer: the game takes (moves/dl/tamer-game.js) as DRY RUNS of the game runtime in Node, on a stub board. Negotiate r3 (tm_talk)
// runs with every moveAsk answered at once through cfg.onAsk (what scripts/tamer/tamer-play.js would release):
//   node test/tamer-dry.js          every case; exit 1 when one throws, never ends, or misses a wait / an op it must show
//   node test/tamer-dry.js talk -v  the cases whose label starts with "talk", with their message-window ops
const path = require("path"), fs = require("fs");
const GB = require("../build/game-build.js");
const ROOT = path.join(__dirname, "..");
const rd = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const files = [["core-martial", "head"], ["core-martial", "takeover"], ["dl", "head"]].map(([fam, f]) => ({ name: f, text: rd(path.join(ROOT, "moves", fam, f + ".js")) }))
  .concat([{ name: "tamer block", text: "{\n" + rd(path.join(ROOT, "moves", "dl", "tamer.js")) + "\n" + rd(path.join(ROOT, "moves", "dl", "tamer-talk.js")) + "\n" + rd(path.join(ROOT, "moves", "dl", "tamer-game.js")) + "\n}" }]);
const inner = GB.innerSource({ files, key: "tm_play" });
globalThis.Image = class { constructor() { this.complete = false; } set src(v) { this._s = v; } get src() { return this._s; } };
const el = () => ({ setAttribute() {}, style: {}, getContext: () => null, appendChild() {}, innerHTML: "" });
globalThis.document = { getElementById: () => null, createElementNS: el, createElement: el, body: { appendChild() {} }, querySelector: () => null };
globalThis.Hooks = { callAll() {}, once() {} };
const assets = { clips: {}, sfx: new Proxy({}, { get: (o, k) => (typeof k === "string" ? "x.ogg" : undefined), has: () => true }), sprites: {} };
for (const m of inner.matchAll(/(?:\bclip\(|\[)"(\d{3}_[a-z_0-9]+|[a-zA-Z0-9]+_[a-zA-Z0-9_]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
for (const m of inner.matchAll(/: "(\d{3}_[a-z_0-9]+)"/g)) assets.clips[m[1]] = { url: "x", w: 100, h: 100, dur: 600, ax: .5, ay: .5, k: .55, impact: 200 };
for (const m of inner.matchAll(/\b(?:bbFx|pxTint|piFx)\("([a-z0-9_]+)"/g)) for (const L of ["front", "back", "light"]) assets.clips["px_" + m[1] + "_" + L] = { url: "x", w: 300, h: 300, dur: 900, ax: .5, ay: .8, k: .55, impact: 300 };

const H = { ask: "h.ask", gm: "h.gm", card: "h.card", crit: "h.crit", pay: "h.pay" };
const roll = (tier, sections, total = 12, dl = 10) => ({ a: { attr: "MIG", size: 8, v: 6 }, b: { attr: "WLP", size: 8, v: 4 }, bonus: [{ label: "Your answer: In tune", value: 2 }], total, dl, margin: total - dl, tier, sections, crit: tier === "crit", fumble: tier === "fumble" });
// [label, plan cfg, answers by hook, ops that must show, asks that must be reached]
const T = (label, cfg, ans, ops, asks) => [label, { m: "tm_talk", cfg: { att: 1, q: 1, before: 1, ...cfg }, name: "Looker", hooks: H }, ans, ops, asks];
const CASES = [
  T("talk in tune · pass", {}, { ask: { pick: 0 }, card: { roll: roll("pass", 1), before: 1, pd: [3, 5], pmul: 5 } }, ["open", "ask", "picked", "check", "clock", "close"], ["h.ask", "h.card"]),
  T("talk clash · miss", { q: 2 }, { ask: { pick: 0 }, card: { roll: roll("miss", 0, 8), before: 1, pd: [3, 5], pmul: 5 } }, ["ask", "check"], ["h.ask", "h.card"]),
  T("talk roleplay · strong", {}, { ask: { pick: 2 }, gm: { go: true }, card: { roll: roll("strong", 2, 14), before: 0, pd: [3, 5], pmul: 5 } }, ["ask", "gm", "check", "clock"], ["h.ask", "h.gm", "h.card"]),
  T("talk fumble · drain", {}, { ask: { pick: 1 }, card: { roll: roll("fumble", -1, 2), before: 2, pd: [3, 5], pmul: 5 } }, ["check", "drain"], ["h.ask", "h.card"]),
  T("talk crit · +2", { before: 0 }, { ask: { pick: 0 }, card: { roll: roll("crit", 1, 14), before: 0, pd: [3, 5], pmul: 5 }, crit: { pick: 0 } }, ["check", "clock"], ["h.ask", "h.card", "h.crit"]),
  T("talk crit · haggle → full · pay", { before: 3 }, { ask: { pick: 0 }, card: { roll: roll("crit", 1, 14), before: 3, pd: [5, 2], pmul: 5 }, pay: { pick: 0 } }, ["clock", "choice", "picked"], ["h.ask", "h.card", "h.pay"]),
  T("talk crit · haggle pick", { before: 1 }, { ask: { pick: 0 }, card: { roll: roll("crit", 1, 14), before: 1, pd: [5, 2], pmul: 5 }, crit: { pick: 1 } }, ["clock"], ["h.ask", "h.card", "h.crit"]),
  T("talk strong6 → full · refuse", { before: 2 }, { ask: { pick: 0 }, card: { roll: roll("strong", 3, 18), before: 2, pd: [4, 4], pmul: 5 }, pay: { pick: 1 } }, ["choice", "picked"], ["h.ask", "h.card", "h.pay"]),
  T("talk cancelled card", {}, { ask: { pick: 0 }, card: { cancel: true } }, ["ask", "close"], ["h.ask", "h.card"]),
  ...[0, 2, 3].map((a) => T("talk attitude " + a, { att: a }, { ask: { pick: 0 }, card: { roll: roll("pass", 1), before: 1, pd: [1, 1], pmul: 50 } }, ["check"], ["h.ask", "h.card"])),
];
async function run(plan, answers, VARIANT_OF) {
  const TOK = { k: { x: 1200, y: 520, w: 90, h: 130, foot: 1, flip: 1, token: {} }, t0: { x: 480, y: 500, w: 90, h: 130, foot: 1, flip: 1, token: {} } };
  const targetTokens = [{ center: {}, document: { uuid: "t0" }, actor: { effects: [] } }];
  const TL = { STAGE: { x: 0, y: 0, w: 1682, h: 788 }, TOK, POSE: {}, load: async () => {}, feet: (T) => ({ x: T.x, y: T.y - T.h / 2 + T.h * T.foot }), art: () => null, depthS: () => 1, depthRatio: () => 1,
    mk: (T) => ({ clip(key, t0, o) { T.push({ t0, t1: t0 + 1000, clip: {}, o }); return {}; }, flash() {}, shake() {}, hold(t0, t1, fn) { T.push({ t0, t1, fn }); } }) };
  const asked = [], ops = [];
  globalThis.__FU_TAMER_DATA = {};
  const onAsk = (hook) => { asked.push(hook); const k = Object.keys(H).find((x) => H[x] === hook); if (k && answers[k]) globalThis.__FU_TAMER_DATA[hook] = answers[k]; };
  const ctx = { casterToken: { center: {}, document: { uuid: "k" } }, targetTokens, params: { cfg: { dryOnly: true, trace: true, seed: 1218, camera: true, onAsk }, assets, outcomes: null, strikes: [], variant: JSON.stringify(VARIANT_OF(plan)) } };
  const oni = { timeline: () => TL, fireDone() {}, hit() {}, sfx() {} };
  const fn = new Function("ctx", "canvas", "PIXI", "FAudioHelper", "loadTexture", "fromUuid", "wait", "foundry", "oni", "Sequence", '"use strict"; return (async () => {\n' + inner + "\n})();");
  const rep = await Promise.race([fn(ctx, { tokens: { placeables: [] }, app: null }, {}, null, null, null, null, {}, oni, undefined), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 30000))]);
  for (const e of rep.trace) if (e.type === "msg") ops.push(e.op);
  return { rep, asked, ops };
}
(async () => {
  globalThis.Hooks.once = () => {}; const tmp = path.join(require("os").tmpdir(), "tamer-anim-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmp, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "tamer", "tamer-anim.js")).replace(/^import \* as R from "\.\/tamer-rules\.js";$/m, "const R = { normElement: (e) => e };"));
  const VARIANT_OF = (await import(require("url").pathToFileURL(tmp).href)).variantOf; fs.unlinkSync(tmp);
  // the rules' answer table must match the page's lines (TN_LINES[att].q[i].fit)
  const tmpR = path.join(require("os").tmpdir(), "tamer-rules-dry-" + process.pid + ".mjs");
  fs.writeFileSync(tmpR, rd(path.join(ROOT, "..", "..", "modules", "fabula-ultima-companion", "scripts", "tamer", "tamer-rules.js")));
  const RULES = await import(require("url").pathToFileURL(tmpR).href); fs.unlinkSync(tmpR);
  const TN = new Function(rd(path.join(ROOT, "moves", "dl", "tamer-talk.js")).split("const TN_RP_LABEL")[0] + "; return TN_LINES;")();
  let bad = 0;
  for (const [k, L] of Object.entries(TN)) { const want = L.q.map((q) => q.fit), got = RULES.TALK_FIT[k];
    if (JSON.stringify(want) !== JSON.stringify(got)) { bad++; console.log("✗ TALK_FIT." + k + " " + JSON.stringify(got) + " ≠ the page's " + JSON.stringify(want)); } }
  if (!bad) console.log("✓ TALK_FIT matches the page's lines");
  const only = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : null, verbose = process.argv.includes("-v");
  for (const [label, plan, ans, wantOps, wantAsks] of CASES) { if (only && !label.startsWith(only)) continue;
    try { const { rep, asked, ops } = await run(plan, ans, VARIANT_OF);
      const stand = rep.trace.filter((e) => e.type === "beat" && /^Stand-in/.test(e.name)).map((e) => e.name), miss = rep.trace.filter((e) => e.missing).map((e) => e.key);
      const lackOps = wantOps.filter((o) => !ops.includes(o)), lackAsks = wantAsks.filter((h) => !asked.includes(h)), extraAsks = asked.filter((h) => !wantAsks.includes(h));
      const nothing = /nothing/.test(rep.key) || rep.trace.filter((e) => e.type === "beat").length < 3;
      const ok = !stand.length && !miss.length && !lackOps.length && !lackAsks.length && !extraAsks.length && !nothing; if (!ok) bad++;
      console.log((ok ? "✓ " : "✗ ") + label.padEnd(34) + " end " + String(rep.end).padStart(6) + " ms · asks " + asked.join(",") + (lackOps.length ? " · NO OP " + lackOps : "") + (lackAsks.length ? " · NOT ASKED " + lackAsks : "")
        + (extraAsks.length ? " · EXTRA ASK " + extraAsks : "") + (miss.length ? " · missing " + [...new Set(miss)] : "") + (stand.length ? " · STAND-IN" : "") + (nothing ? " · NO MOVE" : "") + (rep.warnings.length ? " · warn " + rep.warnings.join("; ") : ""));
      if (verbose) console.log("    ops: " + ops.join(" "));
    } catch (e) { bad++; console.log("✗ " + label.padEnd(34) + " " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e)); } }
  process.exit(bad ? 1 : 0);
})();
