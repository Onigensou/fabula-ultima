// ============================================================================
// Battle stage 3D — the pure half (no Foundry globals; tested in bare Node by
// battle-stage-3d-rules.test.mjs).
//
// A battle backdrop is a painting of a floor seen by a camera. Once that
// camera is known, the battlefield has real 3D coordinates, and two things
// follow from it:
//
//   1. Depth scale. A battler standing further back is drawn smaller, by how
//      far its FEET are below the horizon: a pinhole camera draws a thing at
//      (footY - horizon) / (refY - horizon) of its size at the reference row.
//      The full physical ratio is too strong for readability (the back row of
//      the Training Ground would be 45% of the front), so it is softened by a
//      per-backdrop exponent and clamped.
//
//   2. Parallax. Each backdrop ships a depth map (Depth Anything V2, then
//      calibrated against the floor, see tools/battle-depth/). When the camera
//      pans, zooms or idly drifts, scenery behind the fight moves less than
//      the fight and scenery in front moves more, as it would for a real
//      camera. The band of floor the battlers stand on stays rigid, so nobody's
//      feet slide and nothing anchored to a token drifts off it.
//
// ── The depth map ───────────────────────────────────────────────────────────
//
// One grey channel, value = D / 2, where D is disparity (1/distance) scaled so
// the floor reads D = (y - horizon) / (stageBottom - horizon): 0 at infinity,
// 1 at the stage's bottom row, up to 2 for foreground rocks. It covers the
// whole backdrop image, bleed included, so its UVs are the backdrop's UVs.
//
// ── Coordinates ─────────────────────────────────────────────────────────────
//
// Preset rows (horizon, refRow, band) are STAGE-LOCAL on the 1682x788 base the
// formation is authored against (director-init computeLayout). buildCamera
// turns them into canvas space for the live stage rect.
// ============================================================================

export const BASE_STAGE = Object.freeze({ w: 1682, h: 788 });

export const DEPTH_MAP_DIR = "modules/fabula-ultima-companion/assets/battle-depth";

// Shared look. Every key can be overridden per backdrop, and live with
// FUCompanion.api.battleStage3d.tune({...}).
export const DEFAULTS = Object.freeze({
  // Token depth scale
  refRow: 440,          // stage row where a battler is drawn at its authored size
  strength: 0.33,       // exponent on the physical ratio (0 = off, 1 = true perspective)
  minScale: 0.6,
  maxScale: 1.12,
  // Metres (for effects that want real units)
  fovDeg: 40,           // horizontal field of view of the painted camera
  personM: 1.7,         // a one-grid battler at refRow is this tall
  // Parallax
  band: [190, 600],     // stage rows the battle line stands in; held rigid
  pan: 0.3,             // far scenery keeps this much of a camera pan (1 = sky fixed on screen)
  near: 0.6,            // foreground strength relative to `pan`
  dolly: 0.5,           // share of a zoom-in played as a dolly (far shrinks, near grows)
  orbitX: 12,           // idle drift amplitude, canvas px at the battle line
  orbitY: 3,
  orbitPeriodX: 26,     // seconds
  orbitPeriodY: 19,
  maxShift: 120,        // clamp on the camera offset fed to parallax, canvas px (big shifts tear depth edges)
  // Depth of field (mix toward a pre-blurred copy)
  dofFar: 0.4,
  dofNear: 0.55,
  blurPx: 5,
  // 3D camera (experimental, only on backdrops with a `stage3d` block)
  truck: 0.6,           // share of a pan played as the camera physically moving (0 = flat crop)
  camDolly: 0.5,        // share of a zoom played as a dolly (perspective change, framing kept)
  panYaw: 6,            // degrees of swing per stage width of pan
  swayYaw: 0.9,         // idle sway, degrees
  swayTilt: 0.35,
  swayPeriod: 26,       // seconds
});

// Per backdrop, keyed by the image's file name without extension. A `stage3d`
// block enables the 3D camera: either a floor + back wall (`wallRow`, an
// enclosed arena) or `relief: true` (the depth map pushed out into 3D, for
// open scenery). Its colours are optional; the camera samples the painting. Horizons
// come from tools/battle-depth/encode.py (floor fit of the depth model);
// the Training Ground one agrees with the earlier hand solve (row ~85).
// `strength` is set so the back row (feet ~row 217) lands near 0.72.
export const PRESETS = Object.freeze({
  // Training Ground (Eisendrache arena, v2 with bleed)
  Eisendrache_Battlemap001_v2: {
    horizon: 84.8, strength: 0.335,
    // Floor + back wall model for the 3D camera (stage rows). Colours fill
    // whatever the painting does not cover once the camera turns.
    stage3d: { wallRow: 114, backRow: 222, frontRow: 547, floorAvg: [0.40, 0.207, 0.158], wallAvg: [0.30, 0.21, 0.19], void: [0.071, 0.051, 0.043] },
  },
  // Overworld random battles (legacy scene, no bleed). Low camera, so the raw
  // perspective is steep; a gentle exponent keeps the back row readable.
  // Open country: a relief model (the depth map pushed out into 3D), not a wall.
  Eisendrache_Battlemap002: { horizon: 175.3, strength: 0.178, orbitX: 8, orbitY: 2, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  // Valley of the Dragon - Battle (v2)
  Valley_Battlemap001: { horizon: 52.0, strength: 0.386, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  // The Great Seal (Battle) — the Nidhogg fight (docs/nidhogg-boss-design.md). Horizon from two independent
  // reads that agree: the depth model's floor fit (encode.py: -67 with the back wall as "far", -75 with zero
  // shift; residual 0.028) and the seal's concentric rings fitted as floor circles through the painted camera
  // (fov 40: the two best-fitting rings give -80 and -86). The cave wall and its rock pillars have real depth, so
  // a relief model like the other Valley maps, not a flat wall. Strength by the usual rule (back row ~0.72).
  Valley_Battlemap003: { horizon: -78, strength: 0.583, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  // Legacy arenas extended to the v2 canvas (2026-11-15). Each `_v2` image is the ORIGINAL
  // 1682x788 painting placed unchanged on the stage, with outpainted bleed around it, so the
  // stage rows match the old art. Horizons: floor fit of Depth Anything V2 (the encoder
  // reproduces the shipped Highroad map at r 0.994 when given its 175.3); strength by the
  // usual rule, back row (feet ~row 217) drawn at 0.72. All open/relief models.
  // Highroad and the Stepped hall are raised 110 px (Waterwheel 120 px) on the v2 canvas so the back row stands on the floor
  // (the old art put the horizon / back ledge at the back-row feet). Horizons measured on the raised art.
  Eisendrache_Battlemap002_v2: { horizon: 65.3, strength: 0.363, orbitX: 8, orbitY: 2, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  Eisendrache_Battlemap004_v2: { horizon: 47.1, strength: 0.392, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"flame",n:12,at:[[140,230,110],[330,420,90],[260,600,70],[560,120,80],[1300,250,120],[1560,250,110],[1800,220,90],[2050,300,110],[2300,420,110],[2450,180,100],[380,640,50],[1900,1010,50]],color:"#ff6a1f"},
      {k:"embers",n:26,from:[[300,400,300],[2250,400,320],[1430,220,300]],color:"#ff9a3c"},
      {k:"smoke",n:4,at:[[300,40],[1000,20],[1700,30],[2350,60]],color:"#22140f",alpha:0.4},
    ] } },
  Hideout_Battlemap001_v2: { horizon: 139.7, strength: 0.242, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"torch",n:6,at:[[585,225,1],[1035,330,0.6],[1965,185,1]],color:"#ffa13d"},
      {k:"ripple",n:2,at:[[530,1140,60],[1930,1210,60]],color:"#ffcf8a"},
      {k:"mist",n:3,y0:230,y1:420,x0:1050,x1:1600,speed:10,color:"#6a5a4a",alpha:0.18},
    ] } },
  // Waterwheel: the cut-off top of the wheel was completed by a second ChatGPT pass (2026-11-15).
  Hideout_Battlemap002_v2: { horizon: -56.4, strength: 0.551, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"puff",n:10,at:[[860,430],[990,380],[1640,300],[2370,400]],color:"#e4ecef"},
      {k:"ripple",n:4,at:[[150,450,80],[380,470,70],[260,520,60],[2400,470,60]],color:"#cfe3ea"},
      {k:"torch",n:2,at:[[1810,505,0.7]],color:"#ffa13d"},
      {k:"dust",n:10,from:[[1280,650,700]],color:"#f2e6c8"},
    ] } },
  // The original's heavy right/bottom vignette was relit from a second ChatGPT pass (stage edge only).
  Hideout_Battlemap003_v2: { horizon: -171, strength: 0.723, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"wash",n:1,at:[[1250,640,760,260]],color:"#ffd690",alpha:0.13},
      {k:"wash",n:1,at:[[1000,180,420,130]],color:"#ffcf80",alpha:0.1},
    ] } },
  Hideout_Battlemap004_v2: { horizon: -242.7, strength: 0.831, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"shaft",n:1,at:[[1250,0,640,760]],color:"#ffd99a",alpha:0.12},
      {k:"dust",n:16,from:[[1250,350,500]],color:"#e8d6b0",fall:true},
      {k:"mist",n:3,y0:300,y1:520,speed:8,color:"#6b5a44",alpha:0.16},
    ] } },
  Hideout_Battlemap005_v2: { horizon: 69.4, strength: 0.357, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"torch",n:9,at:[[440,130,0.5],[470,250,0.5],[530,195,0.5],[560,195,0.5],[1030,265,0.6],[1930,150,0.5],[1970,125,0.5],[2005,150,0.5]],color:"#ffbd55"},
      {k:"wash",n:1,at:[[1100,470,900,150]],color:"#ffc35a",alpha:0.12},
      {k:"glint",n:10,x0:300,x1:1950,y0:330,y1:560,color:"#fff4c8"},
      {k:"dust",n:10,from:[[1100,400,600]],color:"#ffe2a0"},
    ] } },
  Ruhig_Battlemap001_v2: { horizon: 35.3, strength: 0.41, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"smoke",n:2,at:[[905,95],[1965,125]],color:"#e8e6e2",alpha:0.32,thin:true},
      {k:"cloud",n:2,speed:22,alpha:0.16},
      {k:"leaves",n:6,x0:0,x1:520,y0:0,colors:["#8db04a","#b9c95a","#d7c46a"]},
      {k:"flutter",n:2,at:[[300,520],[2300,560]],colors:["#fff3a8","#d8c4ff"]},
    ] } },
  // Misty Field is all fog with no readable floor; the fit is soft, so it stays gentle.
  Ruhig_Battlemap002_v2: { horizon: 150.8, strength: 0.223, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"mist",n:14,y0:80,y1:1250,speed:20,color:"#c2bae6",alpha:0.24,big:true},
      {k:"fogbank",n:3,at:[[560,0.24],[860,0.3],[1150,0.34]],color:"#cfc8ee"},
    ] } },
  Vastwind_Battlemap001_v2: { horizon: 98.8, strength: 0.31, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"gust",n:6,y0:300,y1:1150,speed:340,alpha:0.13},
    ] } },
  Vastwind_Battlemap002_v2: { horizon: 23.4, strength: 0.429, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"puff",n:8,x0:950,x1:1500,y:370,color:"#dfe9f2"},
      {k:"mist",n:6,y0:300,y1:520,speed:26,color:"#9fb4c8",alpha:0.16},
      {k:"drip",n:3,points:[[300,330],[420,370],[560,300],[700,260],[1640,330],[1760,380],[1900,330],[2080,250],[2200,220]],fall:[280,560]},
    ] } },
  Wyrmwood_Battlemap001_v2: { horizon: -69.3, strength: 0.57, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"bark",n:8,at:[[150,190,70,170],[95,360,50,120],[230,300,40,110],[470,120,40,90],[1960,120,40,90],[2230,170,55,140],[2410,330,50,130],[2330,90,35,80]],color:"#ff8a2a"},
      {k:"wash",n:2,at:[[260,560,380,120],[2200,520,360,110]],color:"#ff9a3c",alpha:0.14},
      {k:"embers",n:14,from:[[150,330,120],[2260,300,140],[480,200,60],[1980,200,60]],color:"#ffb35c"},
      {k:"leaves",n:14,x0:0,x1:2560,y0:-40,colors:["#d0562a","#e88a2e","#b8431f","#f0b04a"]},
    ] } },
  Wyrmwood_Battlemap002_v2: { horizon: -68.1, strength: 0.569, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"flame",n:11,at:[[110,240,90],[400,420,60],[600,50,70],[1680,380,70],[1760,420,60],[2100,390,80],[2290,320,90],[2360,110,90],[1960,800,50],[2150,850,55],[430,890,45]],color:"#ff7a26"},
      {k:"embers",n:22,from:[[300,300,260],[1300,120,700],[2200,300,300],[2100,860,120]],color:"#ffa04a"},
      {k:"smoke",n:4,at:[[300,60],[1100,30],[1800,50],[2400,80]],color:"#2a1a14",alpha:0.35},
      {k:"leaves",n:8,x0:0,x1:2560,y0:200,colors:["#f3e2c4","#f6d6b0"],up:true},
    ] } },
  // Valley boss arenas (2026-11-20, "Valley Boss Arenas" mockup, approved as-is). New ChatGPT paintings placed so
  // their floor line lands at canvas y ~420, bleed outpainted. Horizons: floor fit of the depth model, strength by the
  // usual rule. Effects are the mockup's, coordinates in canvas px on each image.
  // Asura's room: Abandoned Monastery Interior (statue already sliced by his entrance).
  Valley_Battlemap005: { horizon: 94.7, strength: 0.317, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"beam",n:3,at:[[1240,0,120,470,-0.25],[1420,0,90,430,-0.32],[1080,0,70,380,-0.2]],color:"#c8c3ff",alpha:0.1},
      {k:"pulse",n:2,at:[[690,190,150],[1930,190,150]],color:"#ffaa46",alpha:0.12},
      {k:"motes",n:46,area:[1000,40,640,420],color:"#dcd7ff"},
    ] } },
  // Rakshasa's room: Feeding Pit rim.
  Valley_Battlemap006: { horizon: 36, strength: 0.409, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"pulse",n:2,at:[[580,300,130],[1970,300,130]],color:"#ff7828",alpha:0.18},
      {k:"embers",n:28,from:[[580,250,30],[1970,250,30]],color:"#ffa040"},
      {k:"haze",n:9,area:[820,170,920,230],color:"#786496",alpha:0.16,rise:-4.8},
      {k:"flash",n:1,every:7.5},
    ] } },
  // Deva's room: Ruined Monument (plaza at the Kneeling Colossus).
  Valley_Battlemap007: { horizon: 69.4, strength: 0.357, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"rain",n:1,drops:150},
      {k:"splash",n:1,count:10,area:[120,470,2320,760]},
      {k:"haze",n:8,area:[0,300,2560,200],color:"#9682c8",alpha:0.12},
      {k:"flash",n:1,every:6.5},
    ] } },
  // Mystery of Mistilteinn, CS001 tutorial battle: Ravenfall Bridge in the storm (bridge map A, 2026-12-23).
  // Horizon + strength from the depth model's floor fit (Map Generation Experiment 21, depth/bridge_A_v2:
  // horizonStageRow -160.1, strength for a 0.72 back row 0.707). Storm: rain, lightning, low cloud in the gorge,
  // and a fog bank drawn OVER the enemy half of the battle line so the appendages stay shapes in the mist
  // (CS001 r1 note: "a monster in the fog"). Only this Mistilteinn backdrop uses it.
  "bg_ravenfall-bridge-battle_storm_01": { horizon: -160.1, strength: 0.707, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"haze",n:10,area:[0,330,2560,220],color:"#56607a",alpha:0.14,rise:-2},
      {k:"rain",n:1,drops:170},
      {k:"splash",n:1,count:10,area:[300,520,1960,620]},
      {k:"haze",n:12,area:[300,380,900,520],color:"#2c3346",alpha:0.22,low:true},
      {k:"flash",n:1,every:6},
    ] } },
  // Sealed Cavern (Valley_Map010, the Nox Legion dungeon): poison cavern. Before this it reused the Underground art
  // (Valley_Battlemap002.webp); a save slot that restores that URL just gets the Underground look back.
  // 2026-11-20 rev 2 (user): slime drips removed; churning noxious gas = the altar/castle cloud sea in green,
  // rolling outward from the glowing cave mouth like the painted plume. First, so the haze and glows sit over it.
  Valley_Battlemap004: { horizon: 58.6, strength: 0.374, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { fx: [
      {k:"cloudsea",n:1,ox:1320,oy:380,cx:1300,cy:230,rx:980,ry:330,floor0:330,floor1:450,rgb:[92,168,52],speed:1,alpha:1,size:1},
      {k:"haze",n:12,area:[760,150,1040,260],color:"#78dc3c",alpha:0.13,rise:-1.8},
      {k:"haze",n:16,area:[-100,520,2760,640],color:"#5aaa32",alpha:0.08,low:true},
      {k:"bubble",n:1,at:[460,470,300,50],count:9},
      {k:"bubble",n:1,at:[2140,480,300,50],count:9},
      {k:"pulse",n:2,at:[[460,470,190],[2140,480,190]],color:"#96ff3c",alpha:0.22},
      {k:"pulse",n:2,at:[[220,380,110],[2330,240,110]],color:"#8cff50",alpha:0.15},
      {k:"pulse",n:2,at:[[1860,260,90],[580,260,90]],color:"#8cff50",alpha:0.12},
    ] } },
  // Fafnir Castle arenas were already v2 size; depth map + preset only.
  FafnirCastle_Battlemap001: { horizon: -1.9, strength: 0.468, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  FafnirCastle_Battlemap002: { horizon: -43.2, strength: 0.531, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  // Dragon's Gate bridge (12-10): the 4000x1333 battle area around the usual stage; same camera as
  // FafnirCastle_Battlemap001. The painting keeps the hall placeholder's floor line (0.345), so the depth map is the
  // hall's floor unchanged, with railing + far castle as one plane above the line.
  // Decoration (12-10, "Suspended Bridge battle map decoration" mockup r2, approved): canvas px on the 4000 x 1333
  // painting (scene padding 0). The side views cut through the lantern flames at the top and end at the bridge lip,
  // so everything sits on the lanterns, the rail, the floor and the air in front of the party.
  DragonsGate_Bridge: { horizon: -1.9, strength: 0.468, stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: { size: [4000, 1333], fx: [
      {k:"cloudsea",n:1,ox:2000,oy:120,cx:2000,cy:300,rx:2700,ry:300,floor0:330,floor1:440,rgb:[150,118,214],speed:0.8,alpha:0.65,size:1},
      {k:"torch",n:10,at:[[250,222,1.07],[1130,222,1.07],[2000,222,1.07],[2880,222,1.07],[3756,222,1.07]],color:"#ffa64a"},
      {k:"haze",n:12,area:[0,390,4000,100],color:"#9b7ad6",alpha:0.2,rise:-1.2},
      {k:"haze",n:6,area:[-100,960,4200,180],color:"#7a58c0",alpha:0.14,rise:-7,low:true},
      {k:"gust",n:5,y0:480,y1:1000,speed:340,alpha:0.1},
      {k:"motes",n:12,area:[0,330,4000,420],color:"#cdb6ff"},
      {k:"embers",n:6,from:[[250,225,18],[1130,225,18],[2000,225,18],[2880,225,18],[3756,225,18]],color:"#ffc070"},
      {k:"flash",n:1,every:10,color:"#c8b2ff",alpha:0.12},
    ] } },
  // The mockup's hall placeholder (Version C). Kept only so a save slot that still points at it renders right.
  DragonsGate_Hall: { horizon: -1.9, strength: 0.468, stage3d: { relief: true, backRow: 222, frontRow: 547 } },
  // Valley of the Dragon - Underground Area (Battle). `ambient` = the scene effects
  // pinned to the painting (battle-stage-ambient.js), in canvas px on this image.
  Valley_Battlemap002: {
    horizon: -5, strength: 0.472,
    stage3d: { relief: true, backRow: 222, frontRow: 547 },
    ambient: {
      crystals: [[70,283,100],[225,202,46],[179,80,30],[502,130,44],[657,202,40],[948,225,70],[1648,198,36],[1917,130,52],[2235,101,48],[2366,201,50],[2503,361,70],[71,973,48],[405,1131,26],[2266,944,46],[2400,1071,46]],
      pools: [[310,375,120,26],[2262,408,120,28]],
      arcSheet: { src: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Animation/Guilty%20Gear%20Strive/sheets/spark_anim01.png", cols: 3, rows: 2, frames: 6, ms: 300 },
      mistTexture: "modules/fxmaster/assets/particle-effects/effects/clouds/cloud1.webp",
    },
  },
});

const finite = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** "https://…/Battlemap/Valley_Battlemap001.webp?v=2" -> "Valley_Battlemap001" */
export function backdropKey(src) {
  if (typeof src !== "string" || !src) return null;
  let s = src.split(/[?#]/)[0];
  s = s.slice(s.lastIndexOf("/") + 1);
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  const dot = s.lastIndexOf(".");
  return (dot > 0 ? s.slice(0, dot) : s) || null;
}

/**
 * The resolved settings for a backdrop, or null when it has no 3D preset.
 * `override` (live tuning) is merged on top of preset and defaults.
 */
export function resolvePreset(src, override = null) {
  const key = backdropKey(src);
  const preset = key ? PRESETS[key] : null;
  if (!preset) return null;
  return {
    ...DEFAULTS,
    ...preset,
    ...(override ?? {}),
    key,
    depthMap: `${DEPTH_MAP_DIR}/${key}.webp`,
  };
}

/**
 * The camera in canvas space.
 *
 * @param {object} cfg    resolvePreset() output
 * @param {object} stage  {x, y, w, h} canvas-space stage rect
 * @param {number} grid   scene grid size (px of one battler)
 */
export function buildCamera(cfg, stage, grid = 100) {
  const ky = stage.h / BASE_STAGE.h;
  const kx = stage.w / BASE_STAGE.w;
  const row = (r) => stage.y + r * ky;
  const hz = row(cfg.horizon);
  const refY = row(cfg.refRow);
  const bottomY = stage.y + stage.h;
  const f = (stage.w / 2) / Math.tan((cfg.fovDeg * Math.PI) / 360);
  const ppmRef = (grid * Math.max(kx, ky)) / cfg.personM;
  // Pinhole: px-per-metre at a floor row is f / Z = (y - hz) / camH.
  const camH = (refY - hz) / ppmRef;
  return {
    hz, refY, bottomY, f, camH, ppmRef,
    cx: stage.x + stage.w / 2,
    strength: cfg.strength, minScale: cfg.minScale, maxScale: cfg.maxScale,
    band: [row(cfg.band[0]), row(cfg.band[1])],
  };
}

/** Physical size ratio of something standing at footY vs. the reference row. */
export function physicalRatio(footY, cam) {
  const den = cam.refY - cam.hz;
  if (!(den > 0)) return 1;
  // Never at or above the horizon: hold a sliver of floor so the ratio stays positive.
  const num = Math.max(footY - cam.hz, den * 0.05);
  return num / den;
}

/** Draw scale for a battler whose feet are at footY. */
export function tokenScaleAt(footY, cam) {
  if (!finite(footY)) return 1;
  const s = Math.pow(physicalRatio(footY, cam), cam.strength);
  return clamp(s, cam.minScale, cam.maxScale);
}

/**
 * Draw scale for a battler on a backdrop with a 3D model (`P`, buildProjector):
 * the projector's own size ratio to the reference row, so a battler's 2D size is
 * exactly what the 3D camera assumes it is. tokenScaleAt's softened curve meets
 * the projector only at its two calibration rows; between and beyond them the two
 * drift apart (the party's back row came out 3.3% small under the camera,
 * 2026-10-31). Same clamps; tokenScaleAt when there is no model.
 */
export function battlerScaleAt(footY, cam, P = null) {
  if (!P) return tokenScaleAt(footY, cam);
  if (!finite(footY)) return 1;
  if (!(cam.strength > 0)) return 1;
  const s = restPxPerMetre(footY, P) / restPxPerMetre(cam.refY, P);
  return clamp(finite(s) ? s : 1, cam.minScale, cam.maxScale);
}

/** Calibrated floor disparity D at a canvas row (0 = horizon, 1 = stage bottom). */
export function floorDisparityAt(y, cam) {
  return Math.max(0, (y - cam.hz) / (cam.bottomY - cam.hz));
}

/** Pixels per metre on the floor at a canvas row (true perspective, not softened). */
export function pxPerMetreAt(y, cam) {
  return Math.max(0, y - cam.hz) / cam.camH;
}

/** Canvas point on the floor -> world metres {X across, Z away from camera}. */
export function floorToWorld({ x, y }, cam) {
  const dy = Math.max(1e-3, y - cam.hz);
  const Z = (cam.f * cam.camH) / dy;
  return { X: ((x - cam.cx) * Z) / cam.f, Z };
}

/**
 * World metres -> canvas point. Y is height above the floor. `scale` is the
 * TRUE perspective size factor relative to the reference row.
 */
export function worldToCanvas({ X = 0, Y = 0, Z }, cam) {
  const z = Math.max(1e-3, Z);
  return {
    x: cam.cx + (cam.f * X) / z,
    y: cam.hz + (cam.f * (cam.camH - Y)) / z,
    scale: cam.f / z / cam.ppmRef,
  };
}

/**
 * Parallax uniforms for this frame.
 *
 * view   {x, y, scale} live camera (canvas.stage pivot + scale)
 * rest   {x, y, scale} the director's rest framing on this client
 * t      seconds, for the idle drift
 * sceneRect {x, y, w, h} the backdrop's canvas rect
 * orbit  false to hold the idle drift (reduced motion)
 *
 * Returns offsetUV (camera offset in backdrop UV), pivotUV, dolly and the band
 * in D units, ready for the shader.
 */
export function parallaxUniforms({ view, rest, t = 0, cfg, cam, sceneRect, orbit = true }) {
  let ox = (Number(view?.x) || 0) - (Number(rest?.x) || 0);
  let oy = (Number(view?.y) || 0) - (Number(rest?.y) || 0);
  if (!finite(ox)) ox = 0;
  if (!finite(oy)) oy = 0;
  if (orbit) {
    ox += cfg.orbitX * Math.sin((2 * Math.PI * t) / cfg.orbitPeriodX);
    oy += cfg.orbitY * Math.sin((2 * Math.PI * t) / cfg.orbitPeriodY + 1.3);
  }
  const m = cfg.maxShift;
  ox = clamp(ox, -m, m);
  oy = clamp(oy, -m, m);
  const zoomRatio = (Number(view?.scale) || 1) / (Number(rest?.scale) || 1);
  const dolly = finite(zoomRatio) && zoomRatio > 0 ? cfg.dolly * (1 - 1 / zoomRatio) : 0;
  return {
    offsetUV: [(ox * cfg.pan) / sceneRect.w, (oy * cfg.pan) / sceneRect.h],
    pivotUV: [((Number(view?.x) || 0) - sceneRect.x) / sceneRect.w, ((Number(view?.y) || 0) - sceneRect.y) / sceneRect.h],
    dolly: clamp(dolly, -0.3, 0.3),
    band: [floorDisparityAt(cam.band[0], cam), floorDisparityAt(cam.band[1], cam)],
  };
}

/**
 * Where a point painted on the backdrop is drawn right now, for objects laid over
 * the painting. Both take the depth map's disparity D at that point and give the
 * same answer the backdrop gives, so an object stays on what it was placed on.
 * paintedParallax is the mesh's displacement (shiftUV: a source texel at uv lands
 * at uv + shift); paintedLive pushes the point out on the relief and through the
 * live camera, with s = how large it is drawn relative to rest.
 */
export function paintedParallax(pt, D, u, cfg, rect) {
  const [sx, sy] = shiftUV([(pt.x - rect.x) / rect.w, (pt.y - rect.y) / rect.h], D, u, cfg);
  return { x: pt.x + sx * rect.w, y: pt.y + sy * rect.h, s: 1 };
}

export function paintedLive(pt, D, P, rig) {
  const Z = reliefDepth(pt.y, D, P);
  const a = projectLive(reliefPoint(pt, Z, P), rig);
  return { x: a.x, y: a.y, s: clamp((rig.f / P.f) * (Z / a.depth), 0.3, 3) };
}

/* ── 3D camera (experimental) ─────────────────────────────────────────────
 *
 * The backdrop becomes real geometry (a floor and a back wall) textured by
 * projecting the painting from a "projector" camera. The projector is the
 * painted camera with its depth compressed by the preset's `strength`, so the
 * sizes it implies match the depth scale battlers already get. At rest the
 * live camera IS the projector, and the render reproduces the painting
 * pixel for pixel.
 *
 * World: metres, X right, Y up, Z toward the viewer (the floor runs to -Z).
 * Geometry is either a floor + back wall (`wallRow`) or a relief: every
 * painting pixel pushed out along the projector's ray to its depth-map
 * distance (reliefDepth). Any geometry along those rays reproduces the
 * painting exactly at rest; they differ only once the camera moves.
 * The projector sits at (0, Hp, 0) looking down -Z, level.
 *
 * Canvas tokens stay where Foundry puts them; each frame they are displaced to
 * where the live camera sees their feet, and scaled by how much nearer or
 * further it has brought them (see projectLive / liveScaleAt).
 */

/**
 * Which treatment a scene gets, given the client setting and the backdrop's
 * resolved preset (null = no preset). Every scene degrades to what its
 * backdrop supports, ending at plain 2D:
 *   "camera" needs a `stage3d` model (floor + wall, or relief), else "full";
 *   "full" (parallax) and "scale" need a preset; no preset = "off" (plain 2D).
 */
export function stageModeFor(setting, cfg) {
  if (!cfg || setting === "off") return "off";
  if (setting === "camera") return cfg.stage3d ? "camera" : "full";
  return setting === "scale" ? "scale" : "full";
}

export const STAGE_LABEL = Object.freeze({ camera: "3d", full: "parallax", scale: "scale", off: "2d" });

/** Projector for a backdrop with a `stage3d` block, or null. */
export function buildProjector(cfg, cam, stage) {
  const g = cfg?.stage3d;
  if (!g) return null;
  const ky = stage.h / BASE_STAGE.h;
  const row = (r) => stage.y + r * ky;
  const front = row(g.frontRow), back = row(g.backRow);
  const s = cfg.strength;
  // Compressed horizon: the size ratio between the two rows becomes R^s.
  const R = Math.pow((front - cam.hz) / (back - cam.hz), s);
  const hz = s >= 0.999 || Math.abs(R - 1) < 1e-6 ? cam.hz : (front - R * back) / (1 - R);
  const Hp = (cam.refY - hz) / cam.ppmRef;
  const P = {
    hz, Hp, f: cam.f, cx: cam.cx,
    stageW: stage.w,
    relief: !!g.relief,
    wallY: g.wallRow == null ? null : row(g.wallRow),
    bottomY: cam.bottomY,
    bandY: cam.band,
    // Relief: the painted horizon (depth-map disparity 0) and how far it lies
    // once compressed; with no compression it is infinitely far, so it is
    // capped a sliver below the horizon instead.
    trueHz: cam.hz,
    blendPx: RELIEF_BLEND * ky,
    floorAvg: g.floorAvg ?? null,
    wallAvg: g.wallAvg ?? null,
    void: g.void ?? [0.05, 0.05, 0.05],
  };
  P.farZ = hz < cam.hz - 1e-6 ? floorDepth(cam.hz, P) : floorDepth(cam.hz + 0.03 * (cam.bottomY - cam.hz), P);
  return P;
}

// Stage rows over which the relief eases into the rigid floor of the battle band.
const RELIEF_BLEND = 40;

/**
 * Relief model: how far (m, along -Z) the projector ray through canvas row `y`
 * travels before it meets the scenery, given the depth map's disparity D there
 * (0 = the painted horizon, 1 = the stage's bottom row; see the header).
 *
 * The depth map is read through the painted camera, so a pixel of disparity D
 * sits as far away as the floor row where the PAINTED floor has that
 * disparity, then measured through the compressed projector. The floor plane
 * wins wherever it is nearer (the model never sinks below the ground), the
 * horizon caps it, and inside the battle band it IS the floor, so nobody's
 * feet move; the band's edges blend over RELIEF_BLEND rows.
 */
export function reliefDepth(y, D, P) {
  const zf = y > P.hz ? floorDepth(y, P) : Infinity;
  const yEq = P.trueHz + Math.max(0, Number(D) || 0) * (P.bottomY - P.trueHz);
  const zd = yEq > P.hz ? floorDepth(yEq, P) : Infinity;
  const z = Math.min(zf, zd, P.farZ);
  const [b0, b1] = P.bandY, bl = Math.max(1e-3, P.blendPx);
  const w = clamp(Math.min((y - (b0 - bl)) / bl, (b1 + bl - y) / bl), 0, 1);
  return w > 0 ? z + (Math.min(zf, P.farZ) - z) * w : z;
}

/**
 * A coordinate past the painting's edge folded back into it, mirror-wise (a triangle wave over 0..1): 1.2 -> 0.8,
 * -0.3 -> 0.3, 2.4 -> 0.4. What the backdrop draws BEYOND the painting (2026-11-19): the painting continues as its
 * own mirror image (texture and relief alike), so a camera swung far round (the battle opening's 35-degree reveal)
 * sees painted surface with depth instead of the edge pixels smeared into streaks and a flat average colour.
 * The fold is continuous at every edge (no seam). The shader (battle-stage-3d-camera.js BG_FRAG) does the same.
 */
export function mirrorUnit(u) {
  const t = (((Number(u) || 0) % 2) + 2) % 2;
  return t <= 1 ? t : 2 - t;
}

/**
 * The fold the backdrop uses past each edge: across (x) the whole painting is mirrored; up and down only the edge's
 * own BAND is (the top 22 % above the top, the bottom 25 % below the bottom), so above a painting's top the camera
 * sees more of its sky / back wall, never its floor turned upside down in the sky (the first try, mirrorUnit both
 * ways, put the Great Seal's floor rings over the cave). edgeFold(u, lo, hi): u in 0..1 unchanged, continuous at 0
 * and 1. The shader (battle-stage-3d-camera.js BG_FRAG) mirrors this with the same numbers.
 */
export const EDGE_FOLD = Object.freeze({ x: Object.freeze([1, 1]), y: Object.freeze([0.22, 0.25]) });
export function edgeFold(u, lo = 1, hi = 1) {
  u = Number(u) || 0;
  if (u < 0) return lo * mirrorUnit(u / lo);
  if (u > 1) return 1 - hi * mirrorUnit((u - 1) / hi);
  return u;
}

/**
 * How far the relief model reaches past the painting, in painting widths (left / right) and heights (top / bottom).
 * Was 0.8 / 0.8 / 0.3 / 0.6 with the far part eased flat: a camera swung 35 degrees round the Great Seal's boss saw
 * past it (the clear colour) and past the painting (a flat wedge). Far enough now that the camera's whole window
 * lands on it for the placed shots and the orbit's swings (battle-stage-3d-rules.test.mjs: screen coverage).
 */
export const RELIEF_EXTENT = Object.freeze({ left: 2.5, right: 2.5, top: 1.2, bottom: 0.8 });

/**
 * The relief model's vertex grid (pure): canvas columns xs / rows ys over the painting `rect` and `ext` past it, each
 * vertex pushed out along the projector's ray to its relief depth. Past the painting the depth map is read MIRRORED
 * (mirrorUnit), matching the mirrored texture, so the scenery continues with its own shape. depthAt(u, v) -> disparity
 * (null = bare floor + horizon). The fold is edgeFold / EDGE_FOLD. -> { xs, ys, nx, ny, pos: Float32Array (X, Y, Z per vertex, row-major) }.
 */
export function reliefGrid(P, rect, depthAt, ext = RELIEF_EXTENT) {
  const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const L = rect.w * ext.left, Rr = rect.w * ext.right, T = rect.h * ext.top, B = rect.h * ext.bottom;
  const sideN = (d, per) => Math.max(4, Math.ceil(d / per));
  const xs = [...span(rect.x - L, rect.x, sideN(L, rect.w / 18)).slice(0, -1), ...span(rect.x, rect.x + rect.w, 220), ...span(rect.x + rect.w, rect.x + rect.w + Rr, sideN(Rr, rect.w / 18)).slice(1)];
  const ys = [...span(rect.y - T, rect.y, sideN(T, rect.h / 24)).slice(0, -1), ...span(rect.y, rect.y + rect.h, 150), ...span(rect.y + rect.h, rect.y + rect.h + B, sideN(B, rect.h / 20)).slice(1)];
  const nx = xs.length, ny = ys.length;
  const pos = new Float32Array(nx * ny * 3);
  let k = 0;
  for (const y of ys) {
    const v = edgeFold((y - rect.y) / rect.h, ...EDGE_FOLD.y);
    for (const x of xs) {
      const D = depthAt ? depthAt(edgeFold((x - rect.x) / rect.w, ...EDGE_FOLD.x), v) : 0;
      const p = reliefPoint({ x, y }, reliefDepth(y, D, P), P);
      pos[k++] = p.X; pos[k++] = p.Y; pos[k++] = p.Z;
    }
  }
  return { xs, ys, nx, ny, pos };
}

/**
 * Where the live camera's ray through window point `pt` (canvas px of the drawn frame) meets the scenery's outer
 * shell, as a point of the painted canvas: the floor (Y = 0) when the ray falls toward it in front of the far
 * distance, else the far wall (Z = -P.farZ). Null when the ray points away from both. For coverage checks: the relief
 * grid must reach every such point the camera can see.
 */
export function screenRayCanvas(rig, pt, P) {
  const sx = (pt.x - rig.c0.x) / rig.f, sy = (rig.c0.y - pt.y) / rig.f;
  const R = rig.R, d = [R[0][0] * sx + R[0][1] * sy - R[0][2], R[1][0] * sx + R[1][1] * sy - R[1][2], R[2][0] * sx + R[2][1] * sy - R[2][2]];
  const C = rig.C;
  const toCanvas = (X, Y, Z) => (Z < -1e-3 ? { x: P.cx + (P.f * X) / -Z, y: P.hz + (P.f * (P.Hp - Y)) / -Z } : null);
  if (d[1] < -1e-6) {
    const t = -C[1] / d[1], X = C[0] + d[0] * t, Z = C[2] + d[2] * t;
    if (Z > -P.farZ && t > 0) return toCanvas(X, 0, Z);
  }
  if (d[2] < -1e-6) {
    const t = (-P.farZ - C[2]) / d[2];
    if (t > 0) return toCanvas(C[0] + d[0] * t, C[1] + d[1] * t, -P.farZ);
  }
  return null;
}

/** Canvas point pushed out to distance Z (m) along the projector's ray -> world {X, Y, Z}. */
export function reliefPoint({ x, y }, Z, P) {
  return { X: ((x - P.cx) * Z) / P.f, Y: P.Hp - ((y - P.hz) * Z) / P.f, Z: -Z };
}

/** Distance (m) to the floor at a canvas row, as the projector sees it. */
export function floorDepth(y, P) {
  return (P.f * P.Hp) / Math.max(1e-3, y - P.hz);
}

/** Canvas floor point -> world {X, Y: 0, Z}. */
export function floorPoint3({ x, y }, P) {
  const Z = floorDepth(y, P);
  return { X: ((x - P.cx) * Z) / P.f, Y: 0, Z: -Z };
}

/** Floor px per metre at a canvas row, in the projector (the rest view). */
export function restPxPerMetre(y, P) {
  return Math.max(1e-3, y - P.hz) / P.Hp;
}

const rotYX = (yawDeg, tiltDeg) => {
  // R = Ry(yaw) * Rx(-tilt); columns are the camera's right / up / back axes.
  const a = (yawDeg * Math.PI) / 180, b = (-tiltDeg * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return [
    [ca, sa * sb, sa * cb],
    [0, cb, -sb],
    [-sa, ca * sb, ca * cb],
  ];
};
const mulRv = (R, v) => [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]];
const mulRtv = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];

/** Camera-space ray slope of a world point: (x/-z, y/-z), and its depth -z. */
function camSlope(p, rig) {
  const c = mulRtv(rig.R, [p.X - rig.C[0], p.Y - rig.C[1], p.Z - rig.C[2]]);
  const d = Math.max(1e-3, -c[2]);
  return { sx: c[0] / d, sy: c[1] / d, d };
}

/**
 * The live camera for this frame.
 *
 * view   {x, y, scale}   PIXI camera (stage pivot + scale)
 * rest   {x, y, scale}   the director's rest framing
 * shot   {yaw, tilt, push}  scripted extras (degrees, degrees, distance factor)
 *        + a placed shot, blended in by `stand` 0..1 (see placedCamera):
 *        {stand, standX, standY, eye, lookX, lookY, lookH, lens} — the camera
 *        stands on the floor at canvas point (standX, standY), `eye` metres up,
 *        and looks at the point `lookH` metres above floor point (lookX, lookY);
 *        `lens` scales the painted focal length (<1 = wider). Optional
 *        (faceX, faceY): the floor point it FACES, when that is not the look
 *        point; the look point is then held at the view centre by shifting the
 *        lens sideways (a shift lens), so the camera's heading can be squared
 *        to something (a line of battlers seen straight on). The orbit shot
 *        above can only swing round the view centre at the painted camera's
 *        distance; this puts the camera anywhere in the arena (in front of the
 *        party, looking at a boss).
 * t      seconds (idle sway); sway false holds it
 * neutral  0..1: how far to fold every 3D move back out (1 = the painted
 *        camera behind the 2D view, i.e. exact 2D: no truck, no dolly, no pan
 *        swing, no sway, no scripted shot)
 *
 * Returns { C, R, f, c0, yaw, tilt, k } where a world point lands on canvas at
 * c0 + f * slope. The floor point under the view centre is locked to the view
 * centre, so pans and zooms frame exactly as the 2D camera asked; what changes
 * is the perspective around it.
 */
export function rigCamera({ view, rest, shot = {}, t = 0, sway = true, neutral = 0 }, P, cfg) {
  const live = 1 - clamp(Number(neutral) || 0, 0, 1);
  const rowClamp = (y) => clamp(y, P.bandY[0], P.bottomY);
  const restC = { x: Number(rest?.x) || P.cx, y: rowClamp(Number(rest?.y) || P.bandY[1]) };
  const viewC = { x: Number(view?.x) || restC.x, y: rowClamp(Number(view?.y) || restC.y) };
  const truck = cfg.truck * live;
  const camC = { x: restC.x + (viewC.x - restC.x) * truck, y: restC.y + (viewC.y - restC.y) * truck };
  const T0 = floorPoint3(restC, P), Tc = floorPoint3(camC, P), Tv = floorPoint3(viewC, P);

  const z = (Number(view?.scale) || 1) / (Number(rest?.scale) || 1);
  const kD = clamp(Math.pow(finite(z) && z > 0 ? z : 1, -cfg.camDolly * live), 0.3, 1.6);
  const push = 1 + (clamp(Number(shot.push) || 1, 0.25, 2) - 1) * live;
  const k = kD * push;

  const panNorm = (viewC.x - restC.x) / P.stageW;
  const ph = (2 * Math.PI * t) / cfg.swayPeriod;
  let yaw = ((Number(shot.yaw) || 0) + cfg.panYaw * panNorm + (sway ? cfg.swayYaw * Math.sin(ph) : 0)) * live;
  let tilt = ((Number(shot.tilt) || 0) + (sway ? cfg.swayTilt * Math.sin(ph * 0.73 + 1.1) : 0)) * live;

  const R = rotYX(yaw, tilt);
  const off = mulRv(R, [(0 - T0.X) * k, (P.Hp - 0) * k, (0 - T0.Z) * k]);
  const C = [Tc.X + off[0], Math.max(0.3, Tc.Y + off[1]), Tc.Z + off[2]];
  // The dolly part is lens-compensated (framing kept, perspective changes);
  // a scripted push is not (it really moves in).
  const rig = { C, R, yaw, tilt, k, stand: 0, f: P.f * kD };
  const s = camSlope(Tv, rig);
  rig.c0 = { x: viewC.x - rig.f * s.sx, y: viewC.y + rig.f * s.sy };

  const pl = placedCamera(shot, P);
  const stand = pl ? clamp(Number(shot.stand) || 0, 0, 1) * live : 0;
  return stand > 0 ? placedRig(rig, pl, stand, viewC) : rig;
}

/**
 * The camera on its way into a placed shot (stand 0..1 from `from`, the camera
 * it leaves). A real camera, like the painted one: it travels ROUND the look
 * point from where it was to where it stands, its angle around it, its height
 * angle and its distance (in proportion) all moving together, so the move reads
 * as ONE movement. (A straight line read as two: from far away it barely
 * changes the angle to the subject, so it dove in first and did all its turning
 * and dropping in the last moment.) It stays LEVEL (it turns, it never
 * tips up or down, so upright things stay upright and the view never swings up
 * and back down), and keeps its subject in view: it pans so the look point
 * moves in a straight line across the screen from where it was to the view
 * centre, and its lens shifts up or down to hold the look point at that
 * height. The lens follows the look point's depth, so the subject's size on
 * screen changes steadily from start to end.
 */
function placedRig(from, pl, stand, viewC) {
  const L = pl.L;
  const dist = (c) => Math.hypot(L.X - c[0], L.Y - c[1], L.Z - c[2]);
  const S0 = projectLive(L, from);
  const S = { x: S0.x + (viewC.x - S0.x) * stand, y: S0.y + (viewC.y - S0.y) * stand };
  const C = orbitPath(from.C, pl.C, L, stand);
  C[1] = Math.max(0.3, C[1]);
  const per0 = from.f / dist(from.C);
  const f = (per0 + (pl.f / dist(pl.C) - per0) * stand) * dist(C);
  const tilt = from.tilt * (1 - stand);
  // Pan: the look point's bearing from the camera, turned by the angle that
  // puts it at S.x on screen (no sideways lens shift by the end).
  const c0x = from.c0.x + (viewC.x - from.c0.x) * stand;
  const az = (Math.atan2(-(L.X - C[0]), -(L.Z - C[2])) * 180) / Math.PI;
  const want = az + (Math.atan((S.x - c0x) / f) * 180) / Math.PI;
  let yaw = from.yaw + (((((want - from.yaw) % 360) + 540) % 360) - 180);
  // A face point turns the heading away from the look point by the end; the
  // lens shift below keeps the look point where it was going on screen.
  if (pl.face != null) yaw += (((((pl.face - pl.yaw) % 360) + 540) % 360) - 180) * stand;
  // The lens, final: the subject's size on screen is f over its DEPTH along the
  // camera's view (not its straight-line distance, which drifts from the depth
  // as the camera turns), so blend that ratio from start to end: the subject
  // grows or shrinks steadily, never swells and dips on the way.
  const R = rotYX(yaw, tilt);
  const d0 = camSlope(L, from).d, d1 = camSlope(L, { C: pl.C, R: rotYX(pl.face ?? pl.yaw, 0) }).d, dC = camSlope(L, { C, R }).d;
  const fL = (from.f / d0 + (pl.f / d1 - from.f / d0) * stand) * dC;
  const rig = { C, R, yaw, tilt, k: from.k, stand, f: fL };
  const s = camSlope(L, rig);
  rig.c0 = { x: S.x - fL * s.sx, y: S.y + fL * s.sy };
  return rig;
}

/**
 * A point u (0..1) of the way from camera position A to B, travelling round L:
 * the bearing around L (the short way), the height angle seen from L, and the
 * distance from L (geometrically, so it closes in at a steady rate) all move in
 * step. u 0 = A, u 1 = B exactly.
 */
export function orbitPath(A, B, L, u) {
  if (u <= 0) return [...A];
  if (u >= 1) return [...B];
  const polar = (C) => {
    const dx = C[0] - L.X, dy = C[1] - L.Y, dz = C[2] - L.Z, h = Math.hypot(dx, dz);
    return { az: Math.atan2(dx, dz), el: Math.atan2(dy, h), r: Math.max(1e-3, Math.hypot(h, dy)) };
  };
  const a = polar(A), b = polar(B);
  let dAz = b.az - a.az;
  dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
  const az = a.az + dAz * u, el = a.el + (b.el - a.el) * u, r = a.r * Math.pow(b.r / a.r, u);
  return [L.X + r * Math.cos(el) * Math.sin(az), L.Y + r * Math.sin(el), L.Z + r * Math.cos(el) * Math.cos(az)];
}

/**
 * The placed part of a shot, or null when it does not name both points: the
 * camera at (standX, standY) on the floor, `eye` m up (default 1.7), looking at
 * the point `lookH` m (default 1) above floor point (lookX, lookY), with the
 * painted focal length times `lens` (default 1). Returns { C, yaw, f, L, face }:
 * the camera stands level, facing the look point (the look point's height is
 * framed by the lens, see placedRig), or facing floor point (faceX, faceY)
 * when given (face = that heading in degrees, else null).
 */
export function placedCamera(shot, P) {
  if (!shot) return null;
  const sx = Number(shot.standX), sy = Number(shot.standY), lx = Number(shot.lookX), ly = Number(shot.lookY);
  if (![sx, sy, lx, ly].every(finite)) return null;
  const at = floorPoint3({ x: sx, y: Math.max(sy, P.hz + 2) }, P), lf = floorPoint3({ x: lx, y: Math.max(ly, P.hz + 2) }, P);
  const eye = finite(Number(shot.eye)) ? Math.max(0.3, Number(shot.eye)) : 1.7;
  const lookH = finite(Number(shot.lookH)) ? Number(shot.lookH) : 1;
  const C = [at.X, eye, at.Z], L = { X: lf.X, Y: lookH, Z: lf.Z };
  const a = lookAngles(C, L);
  if (!a) return null;
  const lens = finite(Number(shot.lens)) && Number(shot.lens) > 0 ? Number(shot.lens) : 1;
  const fx = Number(shot.faceX), fy = Number(shot.faceY);
  let face = null;
  if (finite(fx) && finite(fy)) {
    const fp = floorPoint3({ x: fx, y: Math.max(fy, P.hz + 2) }, P), fa = lookAngles(C, { X: fp.X, Y: eye, Z: fp.Z });
    if (fa) face = fa.yaw;
  }
  return { C, yaw: a.yaw, f: P.f * lens, L, face };
}

/** The rig's {yaw, tilt} (degrees) for a camera at C looking at point L, or null when they coincide. */
function lookAngles(C, L) {
  const d = [L.X - C[0], L.Y - C[1], L.Z - C[2]], len = Math.hypot(d[0], d[1], d[2]);
  if (!(len > 1e-6)) return null;
  // Forward is -Z of the camera: (-sin yaw cos t', -sin t', -cos yaw cos t') with t' = -tilt.
  return {
    yaw: (Math.atan2(-d[0], -d[2]) * 180) / Math.PI,
    tilt: (-Math.asin(clamp(d[1] / len, -1, 1)) * 180) / Math.PI,
  };
}

/** World point -> canvas point through the live camera. */
export function projectLive(p, rig) {
  const s = camSlope(p, rig);
  return { x: rig.c0.x + rig.f * s.sx, y: rig.c0.y - rig.f * s.sy, depth: s.d };
}

/**
 * Where a battler with feet at canvas point `foot` is drawn by the live camera,
 * and how much larger than at rest.
 */
export function liveBattler(foot, P, rig) {
  const y = Math.max(foot.y, P.hz + 2);
  const p = floorPoint3({ x: foot.x, y }, P);
  const a = projectLive(p, rig);
  const b = projectLive({ X: p.X, Y: 1, Z: p.Z }, rig);
  const ppm = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: a.x, y: a.y, scale: ppm / restPxPerMetre(y, P), depth: a.depth };
}

/**
 * How much larger than at rest a battler is DRAWN, from liveBattler's scale.
 * The orbit camera holds it to 0.2..4. A placed shot is a real camera standing
 * among the battlers: one it walks past is drawn as large as it really is (one
 * nearer than the camera's near limit is hidden instead), so only the floor
 * of 0.2 stays.
 */
export function battlerDrawScale(scale, rig) {
  const s = finite(scale) ? scale : 1;
  return Math.max(0.2, rig && rig.stand > 0 ? s : Math.min(4, s));
}

/**
 * Where a point in the arena near a battler with feet at canvas point `foot` is
 * drawn by the live camera. `off` = {x, h, z} in rest canvas px at the feet's
 * row: x along the canvas X, h straight up, z along the floor toward the
 * camera. Returns the drawn point {x, y}, the drawn feet {fx, fy}, and s = how
 * large it is drawn relative to the feet (nearer > 1). For effects whose paths
 * live in the arena rather than on the battler's card.
 */
export function projectNearFoot(foot, off, P, rig) {
  const y = Math.max(foot.y, P.hz + 2);
  const F = floorPoint3({ x: foot.x, y }, P);
  const u = 1 / restPxPerMetre(y, P);   // metres per rest px on this row
  const a = projectLive(F, rig);
  const b = projectLive({ X: F.X + (Number(off?.x) || 0) * u, Y: (Number(off?.h) || 0) * u, Z: F.Z + (Number(off?.z) || 0) * u }, rig);
  return { x: b.x, y: b.y, fx: a.x, fy: a.y, s: clamp(a.depth / Math.max(1e-3, b.depth), 0.2, 4) };
}

/**
 * The shader's displacement, in UV, for a pixel at `uv` with disparity D.
 * Mirrors the GLSL exactly so the maths is testable without a GPU.
 */
export function shiftUV(uv, D, u, cfg) {
  const [dBack, dFront] = u.band;
  const far = clamp(1 - D / Math.max(dBack, 1e-4), 0, 1);
  const near = clamp((D - dFront) / Math.max(dFront, 1e-4), 0, 1.5);
  const w = far - cfg.near * near;
  return [
    w * (u.offsetUV[0] + (u.pivotUV[0] - uv[0]) * u.dolly),
    w * (u.offsetUV[1] + (u.pivotUV[1] - uv[1]) * u.dolly),
  ];
}
