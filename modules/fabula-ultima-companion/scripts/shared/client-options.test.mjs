// The option rules, with a small stand-in for Foundry's settings.
import test from "node:test";
import assert from "node:assert/strict";

const defs = new Map(), store = new Map(), hooks = {}, fired = [];
const raw = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
const el = { requestFullscreen: async () => { if (globalThis.deny) throw new TypeError("denied"); document.fullscreenElement = el; }, dataset: {}, style: { setProperty() {} } };
globalThis.document = { fullscreenElement: null, documentElement: el, hidden: false, addEventListener: (n, f) => { hooks[n] = [f]; }, exitFullscreen: async () => { document.fullscreenElement = null; hooks.fullscreenchange?.[0](); },
  getElementById: () => ({}), head: { appendChild() {} }, createElement: () => ({}) };
globalThis.Hooks = { once: (n, f) => (hooks[n] ??= []).push(f), on: (n, f) => (hooks[n] ??= []).push(f), callAll: (n, ...a) => { fired.push([n, ...a]); for (const f of hooks[n] ?? []) f(...a); } };
globalThis.PIXI = { Ticker: { shared: { maxFPS: 60 }, system: { maxFPS: 60 } } };
globalThis.canvas = { performance: { mode: 2, fps: 60 }, app: { ticker: { maxFPS: 60 } } };
globalThis.game = { settings: {
  storage: { get: () => raw },
  register: (ns, k, d) => defs.set(`${ns}.${k}`, d),
  get: (ns, k) => { const id = `${ns}.${k}`, v = raw.getItem(id); if (v !== null) return JSON.parse(v); if (ns === "core") return { maxFPS: 60, performanceMode: 2 }[k]; if (!defs.has(id)) throw new Error(`not registered: ${id}`); return defs.get(id).default; },
  set: async (ns, k, v) => { const id = `${ns}.${k}`, old = raw.getItem(id), next = JSON.stringify(v); if (old === next) return; raw.setItem(id, next); defs.get(id)?.onChange?.(v); },
} };
const O = await import("./client-options.js");
for (const f of hooks.init) f();
const get = O.getClientOption, set = O.setClientOption;

test("the retired options follow their new owner", async () => {
  assert.equal(get("reactionUi"), "card"); assert.equal(get("crystalHeartbeat"), "on"); assert.equal(get("fxFrameRate"), "60");
  fired.length = 0; await set("frameRate", "30");
  assert.equal(get("fxFrameRate"), "30"); assert.equal(canvas.app.ticker.maxFPS, 30);
  assert.ok(fired.some(([n, a]) => n === "fuClientOptionChanged" && a.key === "fxFrameRate" && a.value === "30"));
  await set("frameRate", "60"); assert.equal(PIXI.Ticker.shared.maxFPS, 60);
});
test("Lite mode sets four options and gives the old choices back", async () => {
  await set("battleStage3d", "scale");
  assert.equal(await set("liteMode", "on"), true);
  for (const [k, v] of Object.entries(O.LITE)) assert.equal(get(k), v, k);
  assert.equal(get("crystalHeartbeat"), "off"); assert.equal(get("fxFrameRate"), "30"); assert.equal(get("liteMode"), "on");
  await set("liteMode", "on");   // twice: must not save the light values as "before"
  await set("liteMode", "off");
  assert.deepEqual(["graphicsQuality", "frameRate", "battleStage3d", "walkParallax"].map(get), ["high", "60", "scale", "on"]);
});
test("changing one of its options ends Lite mode and keeps the rest", async () => {
  await set("liteMode", "on"); await set("frameRate", "60");
  assert.equal(get("liteMode"), "off"); assert.equal(get("frameRate"), "60"); assert.equal(get("battleStage3d"), "off");
});
test("quality waits for a reload; unknown values are refused", async () => {
  const D = await import("./display-control.js");
  await set("graphicsQuality", "high"); assert.equal(D.qualityNeedsReload(), false);
  await set("graphicsQuality", "low"); assert.equal(D.qualityNeedsReload(), true); assert.equal(canvas.performance.mode, 2);
  assert.equal(await set("graphicsQuality", "ultra"), false); assert.equal(await set("nope", "x"), false);
});
test("full screen: refused, entered, left with Esc", async () => {
  globalThis.deny = true; assert.equal(await set("screenMode", "full"), false); assert.equal(get("screenMode"), "window");
  globalThis.deny = false; assert.equal(await set("screenMode", "full"), true); assert.equal(get("screenMode"), "full");
  document.fullscreenElement = null; hooks.fullscreenchange[0](); await null;
  assert.equal(get("screenMode"), "window");
});
test("defaults", async () => {
  await set("screenMode", "full"); await set("liteMode", "on"); await set("windowColor", "custom"); await O.setWindowMix({ r: 40, g: -3, b: 7.4 });
  assert.deepEqual(O.getWindowMix(), { r: 31, g: 0, b: 7 });
  await O.resetClientOptions();
  for (const o of O.OPTION_GROUPS.flatMap((g) => g.options)) assert.equal(get(o.key), o.default, o.key);
  assert.deepEqual(O.getWindowMix(), { r: 12, g: 4, b: 18 }); assert.equal(document.fullscreenElement, null);
});
test("text rate", async () => { assert.equal(O.textRate(), 1); await set("textSpeed", "fast"); assert.equal(O.textRate(), 2); await set("textSpeed", "instant"); assert.equal(O.textRate(), Infinity); });
