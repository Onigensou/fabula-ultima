// Perf slice F: per-item URL memo in animation-asset-cache.js. The file is an IIFE that needs Hooks/game,
// so it is run with stubs and the API is read from globalThis.FUCompanion.api.animationCache.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let toScriptCalls = 0;
let initCb = null;
globalThis.Hooks = { once: (n, cb) => { if (n === "init") initCb = cb; }, on() {} };
globalThis.game = { modules: { get: () => ({ api: { richText: { toScript: (s) => { toScriptCalls++; return String(s); } } } }) } };
globalThis.ui = { notifications: {} };
const src = readFileSync(new URL("./animation-asset-cache.js", import.meta.url), "utf8");
(0, eval)(src);
initCb();
const api = globalThis.FUCompanion.api.animationCache;

const mk = (over = {}) => ({
  uuid: "Item.a", img: "icons/x.png", _stats: { modifiedTime: 1 },
  system: { props: { animation_script: 'play("modules/jb2a/fx.webm"); sound("worlds/w/hit.ogg")' } },
  ...over
});

test("same item twice -> one extraction, equal result, copy returned", () => {
  const it = mk();
  toScriptCalls = 0;
  const r1 = api.extractAssetUrlsFromItem(it);
  const calls1 = toScriptCalls;
  assert.ok(calls1 > 0);
  assert.ok(r1.some((u) => u.includes("fx.webm")));
  const r2 = api.extractAssetUrlsFromItem(it);
  assert.equal(toScriptCalls, calls1);
  assert.deepEqual(r2, r1);
  r2.push("mutated");
  assert.ok(!api.extractAssetUrlsFromItem(it).includes("mutated"));
});

test("modifiedTime change -> re-extract with new content", () => {
  const it = mk({ uuid: "Item.b" });
  api.extractAssetUrlsFromItem(it);
  it._stats.modifiedTime = 2;
  it.system = { props: { animation_script: 'play("modules/jb2a/other.webm")' } };
  toScriptCalls = 0;
  const r = api.extractAssetUrlsFromItem(it);
  assert.ok(toScriptCalls > 0);
  assert.ok(r.some((u) => u.includes("other.webm")) && !r.some((u) => u.includes("fx.webm")));
});

test("no uuid / no modifiedTime -> never memoized", () => {
  const it = mk({ uuid: "Item.c", _stats: {} });
  api.extractAssetUrlsFromItem(it);
  toScriptCalls = 0;
  api.extractAssetUrlsFromItem(it);
  assert.ok(toScriptCalls > 0);
});

test("dot-less text short-circuits to []", () => {
  assert.deepEqual(api.extractAssetUrlsFromText("no extension here"), []);
  assert.ok(api.extractAssetUrlsFromText('x "modules/a/b.png" y').length > 0);
});

test("a .gif is never handed to loadTexture (PIXI has no GIF loader: 'Invalid Asset')", async () => {
  let calls = 0;
  globalThis.loadTexture = async () => { calls++; return {}; };
  const r = await api.preloadTexture("https://assets.forge-vtt.com/x/Item%20Icon/Mirror%20Shield.gif");
  assert.equal(r.skipped, true); assert.equal(r.reason, "gif_not_a_texture"); assert.equal(calls, 0);
  const p = await api.preloadTexture("https://assets.forge-vtt.com/x/Item%20Icon/cloak.png?v=2");
  assert.equal(p.ok, true); assert.equal(calls, 1);
  delete globalThis.loadTexture;
});
