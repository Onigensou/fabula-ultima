// ============================================================================
// Painted look — a painted street that follows the game clock (Mystery of Mistilteinn town).
//
// Port of the approved town review page (binder qa/mockups/town-r1, "town r5"). The page is the spec: the
// constants below are copied from it; change them there first.
//
// A map opts in with a scene flag (written by the binder's tech/town/build-town.mjs):
//   flags.fabula-ultima-companion.paintedLook = {
//     v: 1,
//     variants: [{ id, src }],   day | eve | night, m-day | m-eve | m-night (market day), storm (Day 1)
//     market: <time condition>,  when the m-* art shows (e.g. { weekday: "Harvestday" })
//     storm:  <time condition>,  when the storm art shows (e.g. { day: 1 }); as on the page, the storm
//                                look wins over the time of day (Day 1 is the storm aftermath all day)
//     w, h:   the art's pixel size;  lights / lightsMarket: [{ kind: "lamp"|"lantern"|"candle", x, y, foot?, sx?, sy?, u? }] art px
//   }
//     interior: true             an interior (binder tech/interiors), lit as the interiors page (qa/mockups/interiors-r1)
//                                draws it: see "interiors" below.
//     charLights: [[x, y, r, "c" | "f" | "w"]]  an interior's lamps (art px): at night they light the characters
// Maps without the flag are never touched (Dragonslayer, battle maps, interiors built before the flag).
//
// What each client does, locally (no document writes):
//  1. Art: swaps the map picture for the variant of this time of day (the baked page art: ground, shadows,
//     every building and prop). The walk-behind data (foreground-occluder.js) follows the variant.
//  2. Light: the page's grade over the map (morning cool, evening golden, night blue + vignette, storm grey),
//     as screen-space layers with CSS blend modes, so soft-light matches the page exactly.
//  3. Lamps: street lamps, the Great Mistletoe's lanterns and the café candles glow at evening (half) and night,
//     additive, drawn after the grade (as on the page).
//  4. Night: characters get the page's night filter (slightly darker and greyer).
// Market stalls and Day-1 storm pieces are in the variant art; their examine spots and NPCs use the time
// system's own conditions (event tiles' "available when", NPC routines).
//  5. Market walls: walls flagged marketWall (the stalls' footprint) block movement only while the market
//     art shows. One GM (the primary) writes them, for every painted map, whenever the clock moves.
//  6. Cutscene look: on a map that also has its own screen morning (flags ambience.screenMorning, the CS001
//     opening's town arrival), the grade and lamps step aside while an event has the game HUD hidden, so the
//     cutscene shows its approved mockup look alone (Oni 12-24). They fade back in (2 s) when the HUD returns.
// ============================================================================

const MOD = "fabula-ultima-companion";
const TAG = "[FU.PaintedLook]";
const T = () => globalThis.FU?.Time;
const occluder = () => globalThis.__ONI_FOREGROUND_OCCLUDER__ ?? globalThis.FUCompanion?.api?.ForegroundOccluder ?? null;
// 6. the event system's "game HUD hidden" body class (event-rows-media.js HUD.bodyClass)
const HUD_OFF_CLASS = "oni-event-hud-off";
const YIELD_FADE_MS = 2000;
/** True while a cutscene owns the screen on a map with its own screen morning: grade and lamps hide. */
export const cutsceneOwnsLook = (hudOff, scene) => !!hudOff && !!scene?.flags?.[MOD]?.ambience?.screenMorning;
const yieldNow = () => cutsceneOwnsLook(document.body?.classList.contains(HUD_OFF_CLASS), canvas?.scene);

// ── constants from the page (grade(), lampLight(), drawPC()) ─────────────────
const LIGHT = { warm: 0.2, cool: 0.2, vig: 0.3 };
const NIGHT_PARTY = { brightness: 0.88, saturate: 0.85 };   // page: brightness(.88) saturate(.85) drop-shadow(0 0 2px rgba(175,195,255,.6))
const PERIOD_TOD = { morning: 0, afternoon: 1, evening: 2, night: 3 };

export const lookOf = (scene) => {
  const d = scene?.flags?.[MOD]?.paintedLook;
  return d?.v === 1 && Array.isArray(d.variants) && d.variants.length ? d : null;
};

/** Which art and light this map shows now. Pure: { variant, tod, storm }. */
export function pick(look, ctx, matches) {
  const has = (id) => look.variants.some((v) => v.id === id);
  const period = ctx?.period ?? "afternoon";
  const night = period === "night";
  if (look.storm && has("storm") && ctx && matches(look.storm)) return { variant: "storm", tod: 0, storm: true };
  const base = period === "evening" ? "eve" : night ? "night" : "day";
  const market = !!(look.market && ctx && has(`m-${base}`) && matches(look.market));
  const variant = market ? `m-${base}` : has(base) ? base : look.variants[0].id;
  return { variant, tod: PERIOD_TOD[period] ?? 1, storm: false };
}

const state = { sceneId: null, look: null, shown: null, want: null, seq: 0, layers: null, lamp: null, ticker: null, nightFilter: null, filtered: new Set() };

// ── 1. art ────────────────────────────────────────────────────────────────────
async function showArt(want) {
  const look = state.look, v = look.variants.find((x) => x.id === want.variant);
  const bg = canvas?.primary?.background;
  if (!v || !bg) return;
  const seq = ++state.seq;
  if (state.shown?.variant !== want.variant) {
    const cur = String(bg.texture?.baseTexture?.resource?.src ?? bg.texture?.baseTexture?.cacheId ?? "");
    if (!cur.includes(String(v.src).split("?")[0].split("/").pop())) {
      let tex = null;
      try { tex = await loadTexture(v.src); } catch (e) { console.warn(TAG, "art failed to load", v.src, e); }
      if (seq !== state.seq || canvas?.scene?.id !== state.sceneId) return;   // a newer change or another map
      if (tex?.valid) {
        if (tex.width !== bg.texture?.width || tex.height !== bg.texture?.height) console.warn(TAG, `variant ${v.id} is ${tex.width}x${tex.height}, the map ${bg.texture?.width}x${bg.texture?.height}`);
        bg.texture = tex;
      }
    }
    try { occluder()?.setVariant?.(want.variant); } catch (e) { console.warn(TAG, "occluder variant", e); }
  }
  state.shown = want;
  applyGrade(want);
  if (interiorOf()) applyInterior(want); else applyNight(want);
}

// ── 2. grade: screen-space layers (page grade(), same order, same blend modes) ─
// ── interiors (look.interior): the interiors page's light, split as the page draws it ──────────────────
// The page tints the MAP (mapCanvas: morning screen wash, evening multiply, night = the painted night art untouched,
// or a tint + vignette where a room has none) and the CHARACTERS on their own (TOKTINT: lighter tints; at night
// litDraw: each lit by the lamps near their feet). So interiors use no screen-space layers: a colour matrix on the
// map picture and on the walk-behind overlays (foreground-occluder.js paints the map back over tokens; its pixels
// must match), and one per token. Lamp glows, motes and the rose window follow the time of day (map-ambience.js).
const INT_MAP = [
  { screen: [150, 180, 255, 0.14] },     // morning
  null,                                  // afternoon
  { mul: [255, 196, 150] },              // evening
  { mul: [98, 106, 160] },               // night, only where the room has no painted night art
];
const INT_CHAR = [[226, 236, 255], null, [255, 214, 182], null];
const INT_LEVEL = [0.7, 0.7, 1, 1.2];
const LIT_SHADE = [178, 164, 188], LIT_WARM = [255, 222, 184];
const interiorOf = () => !!state.look?.interior;

function mulMatrix(rgb) { const [r, g, b] = rgb.map((v) => v / 255); return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0]; }
function screenMatrix([r, g, b, a]) { const c = [r, g, b].map((v) => (v / 255) * a); return [1 - c[0], 0, 0, 0, c[0], 0, 1 - c[1], 0, 0, c[1], 0, 0, 1 - c[2], 0, c[2], 0, 0, 0, 1, 0]; }
function mapMatrix(want) {
  const m = want.tod === 3 && want.variant === "night" ? null : INT_MAP[want.tod];
  return m ? (m.screen ? screenMatrix(m.screen) : mulMatrix(m.mul)) : null;
}
// page lightAt(): how much lamp light falls on a point (art px), 0..1
function lightAt(x, y) {
  let w = 0;
  for (const [lx, ly, r1, kind] of state.look?.charLights ?? []) {
    const r0 = r1 * 1.3, r = kind === "f" ? r0 * 2.4 : kind === "c" ? r0 * 4.6 : r0 * 3.6, k = kind === "f" ? 1.25 : kind === "c" ? 0.75 : 0.45;
    w += Math.max(0, 1 - Math.hypot(lx - x, ly - y) / r) ** 1.4 * k;
  }
  return Math.min(1, w);
}
function charMatrix(token, want) {
  if (want.tod !== 3) return INT_CHAR[want.tod] ? mulMatrix(INT_CHAR[want.tod]) : null;
  const d = token.document, R = canvas.dimensions.sceneRect, look = state.look, g = canvas.grid.size;
  const kx = (look.w || R.width) / R.width, ky = (look.h || R.height) / R.height;
  const fx = (d.x + (d.width * g) / 2 - R.x) * kx, fy = (d.y + d.height * g - R.y) * ky;   // feet, art px
  const w = lightAt(fx, fy - 70);
  return mulMatrix(LIT_SHADE.map((v, i) => Math.round(v + (LIT_WARM[i] - v) * w)));
}
const intState = { mapFilter: null, tokFilters: new Map(), ticker: null };
function setFilter(obj, f, on) {
  if (!obj || obj.destroyed) return;
  const list = obj.filters ?? [];
  if (on && !list.includes(f)) obj.filters = [...list, f];
  if (!on && list.includes(f)) { const n = list.filter((x) => x !== f); obj.filters = n.length ? n : null; }
}
// The interior grade also goes on open-state tiles (flag stateSwitch: a door / cell drawn open over the painting),
// or they show ungraded at morning / evening / night (Lane N5, 12-27).
function stateTileMeshes() {
  return (canvas?.tiles?.placeables ?? []).filter((t) => t?.document?.flags?.["fabula-ultima-companion"]?.stateSwitch && t.mesh && !t.mesh.destroyed).map((t) => t.mesh);
}
function overlays() { return [...(canvas?.primary?.children ?? []).filter((c) => String(c.name ?? "").startsWith("oniOccluderOverlay:")), ...stateTileMeshes()]; }
function applyInterior(want) {
  const mm = mapMatrix(want);
  if (mm) { intState.mapFilter ??= new PIXI.ColorMatrixFilter(); intState.mapFilter.matrix = mm; }
  const bg = canvas?.primary?.background;
  if (intState.mapFilter) { setFilter(bg, intState.mapFilter, !!mm); for (const o of overlays()) setFilter(o, intState.mapFilter, !!mm); }
  for (const t of canvas?.tokens?.placeables ?? []) interiorToken(t, want);
  // the walk-behind overlays come and go with the tokens: keep them in step
  if (!intState.ticker) { intState.ticker = () => { try { const on = !!(intState.mapFilter && state.shown && mapMatrix(state.shown)); for (const o of overlays()) setFilter(o, intState.mapFilter, on); } catch (e) { /* never throw in a ticker */ } }; canvas.app.ticker.add(intState.ticker); }
  const night = want.tod === 3, art = want.variant === "night";
  try { globalThis.oni?.MapAmbience?.setInteriorLook?.({ level: INT_LEVEL[want.tod] * (night && art ? 0.5 : 1), radius: night ? 1.3 : 1, moteAlpha: night ? 0.35 : 1, rose: !night }); } catch (e) { console.warn(TAG, "interior ambience", e); }
}
function interiorToken(token, want) {
  const mesh = token?.mesh; if (!mesh) return;
  const m = want ? charMatrix(token, want) : null;
  let f = intState.tokFilters.get(token.id);
  if (!m) { if (f) setFilter(mesh, f, false); return; }
  if (!f) { f = new PIXI.ColorMatrixFilter(); intState.tokFilters.set(token.id, f); }
  f.matrix = m; setFilter(mesh, f, true);
}
function dropInterior() {
  if (intState.ticker) { try { canvas?.app?.ticker?.remove(intState.ticker); } catch {} intState.ticker = null; }
  if (intState.mapFilter) { setFilter(canvas?.primary?.background, intState.mapFilter, false); for (const o of overlays()) setFilter(o, intState.mapFilter, false); }
  for (const [id, f] of intState.tokFilters) setFilter(canvas?.tokens?.get?.(id)?.mesh, f, false);
  intState.tokFilters.clear();
}
function interiorGrade(want) {
  // the page's night vignette sits on the map only where a room has no painted night art; it stays a screen layer
  if (want.tod !== 3 || want.variant === "night") return [];
  const W = innerWidth, H = innerHeight;
  return [["multiply", `radial-gradient(circle at 50% 55%, rgba(20,14,30,0) ${Math.min(W, H) * 0.35}px, rgba(20,14,30,.32) ${Math.max(W, H) * 0.7}px)`]];
}

function gradeLayers(want) {
  if (state.look?.interior) return interiorGrade(want);
  const W = innerWidth, H = innerHeight;
  // canvas createLinearGradient(0,0,W,H): stops along the diagonal; CSS gets the same line from its angle
  const ang = 90 + (Math.atan2(H, W) * 180) / Math.PI;
  const out = [];
  out.push(["soft-light", `linear-gradient(${ang}deg, rgba(255,214,150,${want.storm ? 0.08 : LIGHT.warm}) 0%, rgba(255,214,150,0) 55%)`]);
  out.push(["multiply", `linear-gradient(${ang + 180}deg, rgba(70,80,130,${LIGHT.cool}) 0%, rgba(70,80,130,0) 60%)`]);
  const td = want.tod;
  if (td === 0 && !want.storm) out.push(["screen", "rgba(150,180,255,.16)"]);
  if (td === 2) { out.push(["multiply", "rgb(255,210,176)"]); out.push(["soft-light", "rgba(255,150,90,.21)"]); }
  if (td === 3) out.push(["multiply", "rgba(60,72,130,.22)"]);
  if (want.storm) { out.push(["multiply", "rgba(170,182,205,.55)"]); out.push(["screen", "rgba(60,70,90,.10)"]); }
  const r0 = Math.min(W, H) * 0.45, r1 = Math.hypot(W, H) * 0.58, va = td === 3 ? 0.62 : td === 2 ? 0.42 : LIGHT.vig;
  out.push(["multiply", `radial-gradient(circle at 50% 50%, rgba(20,15,30,0) ${r0}px, rgba(20,15,30,${va}) ${r1}px)`]);
  return out;
}

function boardZ() {
  const z = parseInt(getComputedStyle(document.getElementById("board") ?? document.body).zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

function applyGrade(want) {
  dropGrade();
  const board = document.getElementById("board"); if (!board) return;
  const z = boardZ();
  const els = gradeLayers(want).map(([mode, bg], i) => {
    const el = document.createElement("div");
    el.className = "fu-painted-grade";
    el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:${z};mix-blend-mode:${mode};background:${bg.includes("gradient") ? bg : bg};transition:opacity ${YIELD_FADE_MS}ms ease;opacity:${yieldNow() ? 0 : 1};`;
    if (!bg.includes("gradient")) el.style.background = bg;
    return el;
  });
  let after = board;
  for (const el of els) { after.after(el); after = el; }
  state.layers = { els, want };
  ensureLamp(after, z);
}

function dropGrade() {
  for (const el of state.layers?.els ?? []) el.remove();
  state.layers = null;
}

// ── 3. lamps (page lampLight(), additive, after the grade) ────────────────────
function ensureLamp(after, z) {
  const want = state.shown ?? state.want;
  if (!want || want.tod < 2 || !(state.look.lights?.length)) { dropLamp(); return; }
  if (!state.lamp) {
    const c = document.createElement("canvas");
    c.className = "fu-painted-lamps";
    c.style.cssText = `position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:${z};mix-blend-mode:plus-lighter;transition:opacity ${YIELD_FADE_MS}ms ease;opacity:${yieldNow() ? 0 : 1};`;
    state.lamp = { el: c, ctx: c.getContext("2d") };
  }
  after.after(state.lamp.el);
  if (!state.ticker) { state.ticker = () => { try { drawLamps(); } catch (e) { /* a ticker that throws stops PIXI */ } }; canvas.app.ticker.add(state.ticker); }
}

function dropLamp() {
  if (state.ticker) { try { canvas?.app?.ticker?.remove(state.ticker); } catch {} state.ticker = null; }
  state.lamp?.el.remove(); state.lamp = null;
}

function drawLamps() {
  const L = state.lamp, want = state.shown; if (!L || !want) return;
  const dpr = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
  if (L.el.width !== Math.round(W * dpr) || L.el.height !== Math.round(H * dpr)) { L.el.width = Math.round(W * dpr); L.el.height = Math.round(H * dpr); }
  const g = L.ctx; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, L.el.width, L.el.height);
  if (want.tod < 2) return;
  const k = want.tod === 3 ? 1 : 0.5, ms = performance.now();
  const m = canvas.stage.worldTransform;    // scene px -> CSS px
  g.setTransform(m.a * dpr, m.b * dpr, m.c * dpr, m.d * dpr, m.tx * dpr, m.ty * dpr);
  const R = canvas.dimensions.sceneRect, look = state.look;   // art px -> scene px
  g.transform(R.width / (look.w || R.width), 0, 0, R.height / (look.h || R.height), R.x, R.y);
  g.globalCompositeOperation = "lighter";
  const market = String(want.variant).startsWith("m-");
  const lights = market && state.look.lightsMarket ? state.look.lightsMarket : state.look.lights;
  for (const f of lights) {
    if (f.kind === "candle") {
      const fl = 1 + 0.08 * Math.sin(ms / 110 + f.sx * 5) + 0.05 * Math.sin(ms / 67 + f.sy * 3);
      const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, 85 * fl);
      gr.addColorStop(0, `rgba(255,210,140,${0.75 * k})`); gr.addColorStop(0.35, `rgba(255,165,80,${0.32 * k})`); gr.addColorStop(1, "rgba(255,150,60,0)");
      g.fillStyle = gr; g.fillRect(f.x - 95, f.y - 95, 190, 190); continue;
    }
    if (f.kind === "lantern") {
      const fl = 1 + 0.06 * Math.sin(ms / 140 + f.u * 9);
      const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, 70 * fl);
      gr.addColorStop(0, `rgba(255,215,140,${0.85 * k})`); gr.addColorStop(0.3, `rgba(255,170,80,${0.4 * k})`); gr.addColorStop(1, "rgba(255,150,60,0)");
      g.fillStyle = gr; g.fillRect(f.x - 80, f.y - 80, 160, 160); continue;
    }
    const fl = 1 + 0.04 * Math.sin(ms / 160 + f.sx * 3) + 0.03 * Math.sin(ms / 97 + f.sy);
    let gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, 80 * fl);
    gr.addColorStop(0, `rgba(255,220,150,${0.8 * k})`); gr.addColorStop(0.35, `rgba(255,180,90,${0.35 * k})`); gr.addColorStop(1, "rgba(255,160,70,0)");
    g.fillStyle = gr; g.fillRect(f.x - 90, f.y - 90, 180, 180);
    g.save(); g.translate(f.x, f.foot); g.scale(1, 0.45);
    gr = g.createRadialGradient(0, 0, 0, 0, 0, 280 * fl);
    gr.addColorStop(0, `rgba(255,190,110,${0.34 * k})`); gr.addColorStop(1, "rgba(255,160,80,0)");
    g.fillStyle = gr; g.fillRect(-290, -290, 580, 580); g.restore();
  }
}

// ── 4. night filter on the characters ────────────────────────────────────────
function cssSaturate(s) {
  return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
}
function nightFilter() {
  if (state.nightFilter) return state.nightFilter;
  const b = NIGHT_PARTY.brightness, s = cssSaturate(NIGHT_PARTY.saturate);
  const f = new PIXI.ColorMatrixFilter();
  f.matrix = [s[0] * b, s[1] * b, s[2] * b, 0, 0, s[3] * b, s[4] * b, s[5] * b, 0, 0, s[6] * b, s[7] * b, s[8] * b, 0, 0, 0, 0, 0, 1, 0];
  return (state.nightFilter = f);
}
function filterToken(token, on) {
  const mesh = token?.mesh; if (!mesh) return;
  const f = nightFilter(), list = mesh.filters ?? [];
  if (on && !list.includes(f)) { mesh.filters = [...list, f]; state.filtered.add(token.id); }
  if (!on && list.includes(f)) { mesh.filters = list.filter((x) => x !== f); if (!mesh.filters.length) mesh.filters = null; state.filtered.delete(token.id); }
}
function applyNight(want) {
  const on = !!want && want.tod === 3;
  for (const t of canvas?.tokens?.placeables ?? []) filterToken(t, on);
}

// ── lifecycle ─────────────────────────────────────────────────────────────────
function teardown() {
  state.seq++;
  dropGrade(); dropLamp(); dropInterior();
  for (const id of [...state.filtered]) filterToken(canvas?.tokens?.get?.(id), false);
  state.filtered.clear();
  state.look = null; state.shown = null; state.want = null; state.sceneId = null;
}

function wantNow(look) {
  const Time = T();
  const ctx = Time?.enabled ? Time.context() : null;
  return pick(look, ctx, (cond) => (Time?.enabled ? Time.matches(cond) : false));
}

// The scene-change curtain (screen-transition.js) waits for this map's art: no day map with the storm art popping
// in after the reveal (Oni 12-27, town square after the opening). Does nothing when no curtain is up.
const holdReveal = (label, p) => { try { globalThis.oni?.ScreenTransition?.hold?.(label, p); } catch (e) { console.warn(TAG, "reveal hold", e); } };

function refresh(why) {
  const scene = canvas?.scene, look = lookOf(scene);
  if (!look) { if (state.look) teardown(); return; }
  state.sceneId = scene.id; state.look = look;
  const want = wantNow(look);
  state.want = want;
  holdReveal(`painted look ${want.variant} (${why})`, showArt(want).catch((e) => console.warn(TAG, `refresh (${why}) failed`, e)));
}

// Start the variant art downloading as the new map begins to draw (with Foundry's own textures), not after it:
// the curtain lifts sooner. showArt() finds it in Foundry's texture cache.
function prefetch(scene) {
  const look = lookOf(scene);
  if (!look) return;
  const v = look.variants.find((x) => x.id === wantNow(look).variant);
  if (!v?.src || String(scene.background?.src ?? "") === v.src) return;
  holdReveal(`painted look ${v.id} art`, loadTexture(v.src).catch((e) => console.warn(TAG, "art prefetch failed", v.src, e)));
}

// ── 5. market walls (primary GM, all painted maps; the only document writes here) ─
const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user.isGM && game.users.activeGM?.id === game.user.id);
let marketSyncing = false;
async function syncMarketWalls(why) {
  if (marketSyncing || !isPrimary()) return;
  const Time = T();
  if (!Time?.enabled) return;
  marketSyncing = true;
  try {
    const ctx = Time.context();
    for (const scene of game.scenes ?? []) {
      const look = lookOf(scene);
      if (!look?.market) continue;
      const market = pick(look, ctx, (cond) => Time.matches(cond)).variant.startsWith("m-");
      const want = market ? 20 : 0;   // CONST.WALL_SENSE_TYPES.NORMAL : NONE
      const fix = scene.walls.filter((w) => w.flags?.[MOD]?.marketWall && w.move !== want).map((w) => ({ _id: w.id, move: want }));
      if (fix.length) await scene.updateEmbeddedDocuments("Wall", fix);
    }
  } catch (e) {
    console.warn(TAG, `market walls (${why}) failed`, e);
  } finally {
    marketSyncing = false;
  }
}

Hooks.on("canvasInit", (c) => { try { prefetch(c?.scene ?? canvas?.scene); } catch (e) { console.warn(TAG, "prefetch", e); } });
Hooks.on("canvasReady", () => { teardown(); refresh("canvasReady"); });
Hooks.on("canvasTearDown", () => teardown());
Hooks.on("fuTimeChanged", () => { refresh("time"); syncMarketWalls("time"); });
Hooks.once("fuTimeReady", () => { refresh("timeReady"); syncMarketWalls("timeReady"); });
Hooks.on("updateScene", (scene, change) => {
  if (scene.id === canvas?.scene?.id && foundry.utils.hasProperty(change, `flags.${MOD}`)) { teardown(); refresh("scene"); }
});
Hooks.on("refreshToken", (token) => {
  if (interiorOf()) { if (state.shown) interiorToken(token, state.shown); return; }   // night light follows the feet
  if (state.shown?.tod === 3 && !state.filtered.has(token.id)) filterToken(token, true);
});
addEventListener("resize", () => { if (state.layers?.want) applyGrade(state.layers.want); });
// 6. follow the event system's HUD class: grade + lamps fade out / back in (CSS transition on each layer)
let yielded = null;
function syncYield() {
  const y = yieldNow();
  if (y === yielded) return;
  yielded = y;
  for (const el of [...(state.layers?.els ?? []), state.lamp?.el]) if (el) el.style.opacity = y ? "0" : "1";
}
Hooks.once("ready", () => {
  try { new MutationObserver(syncYield).observe(document.body, { attributes: true, attributeFilter: ["class"] }); }
  catch (e) { console.warn(TAG, "HUD watch failed", e); }
});
Hooks.on("canvasReady", () => { yielded = null; syncYield(); });

globalThis.FUCompanion ??= {};
globalThis.FUCompanion.api ??= {};
globalThis.FUCompanion.api.PaintedLook = {
  syncMarketWalls: () => syncMarketWalls("api"),
  status: () => ({ scene: canvas?.scene?.name ?? null, active: !!state.look, shown: state.shown, layers: state.layers?.els.length ?? 0, lamps: !!state.lamp, nightTokens: state.filtered.size, yieldedToCutscene: yieldNow() }),
  refresh: () => refresh("manual"),
  pick, lookOf,
};
