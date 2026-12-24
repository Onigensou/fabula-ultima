// ═══════════ MinimapCore · the minimap's rules + drawing (no Foundry calls) ═══════════
// PORTED EXACTLY from the approved mockup (binder qa/mockups/minimap-r1/src/minimap-core.js, r1.1, D58 APPROVED
// by Oni 2026-12-24): change the mockup first, then copy. Only the module wrapper and DEFAULTS were added here.
// minimap-adapter.js builds the same MAP and
// MODEL objects from the scene (walls -> free() + sight, door/exit event tiles -> places/exits, tokens -> people/monsters,
// an optional authored layout flag -> terrain/roofs/features); this mockup builds them from the town bake.
// One constants block (TUNE, PAL, GLYPH) = the spec.
//
// MAP   { id, name, sub, w, h, sq (map px per square), k (sheet px per map px), free(x,y), art: {day,eve,night}?,
//         terrain:[{t, r:[x,y,w,h]}], water:[[x,y,w,h]], trees:[{x,y,big}], roofs:[{id, r:[x,y,w,h], door:{x,y,face}}],
//         features:[{t, ...}] (landmarks + field symbols, see drawFeature), mask:false (skip the walk-mask ink),
//         sight:[[x,y,w,h]] (what blocks the party's view: buildings, barns, tree rows),
//         lights:[[x,y]], places:[{id,x,y,icon,label,shop,locked,known}], exits:[{x,y,face,label,kind}], indoor, floor }
// MODEL { map, party:{x,y,dir}, people:[{x,y,name,met,hidden}], monsters:[{x,y,alert,hidden}], pings:[{x,y,t0,who}],
//         period: "morning"|"afternoon"|"evening"|"night", fog:boolean, reveal: Reveal|null }
// The SAME rules feed the minimap and the area map: opening M never shows more than the party can know right now.


export const TUNE = {
  sizes: { S: { d: 220, r: 10 }, L: { d: 300, r: 13 } }, // disc diameter (px at 1080p) and squares shown each side
  edge: 18, top: 12,                 // corner gap: right of the disc to the collapsed sidebar strip, and the top edge
  underFade: 0.32, underMargin: 40,  // the party walks under the minimap: fade to this
  fogSq: 4.5,                        // fog: the minimap only shows this far around the party
  sightSq: 16,                       // met people show only while the party can see them: this far, nothing in between
  senseSq: 8,                        // field monsters show inside this many squares (Trails / Tales "sense" ring)
  revealSq: 6,                       // reveal-as-you-walk radius (dungeons)
  pingMs: 4000,                      // a ping stays this long (PM r1: ~4 s)
  cell: 5,                           // walk mask cells per square
  areaText: 1.22,                    // area map label scale (PM r1: +20-25 %)
};
export const PAL = {
  paper: "#f4e6c6", paper2: "#e6d0a3", ink: "#7a5a32", inkDark: "#3b2a1a", blocked: "#c6ad80",
  terrain: { road: "#f7ecd2", plaza: "#f7ecd2", path: "#f1e2bf", stairs: "#ead6ad", bridge: "#d8b98a", quay: "#ecdcb8", yard: "#ecdcb8",
    grass: "#e2d9a6", garden: "#d9d39c", churchyard: "#dcd4a2", bank: "#d6cb98", cliff: "#b99c70", wall: "#a88c62", water: "#a7c2c3" },
  water: "#a7c2c3", waterInk: "#5f8487", roof: "#b77b4e", roofInk: "#6b4a2a", tree: ["#c8662c", "#d89a2c", "#b5482c"], leaf: "#8a8a3c",
  gold: "#e2b13a", stone: "#b9ad97", wood: "#8b6237",
  party: "#ffd56e", people: "#3d7fc4", unknown: "#9a8c78", monster: "#c23b2b", exit: "#7a5a32", region: "#4f7a3a",
  night: "rgba(28,34,62,.42)", lamp: "rgba(255,196,92,", fog: "rgba(236,238,240,", fogNight: "rgba(58,64,80,",
  ping: { me: "#ffb21e", other: "#2fb2a6" },
};
// Font Awesome 6 (Foundry ships it): one glyph per kind of place. Homes have no icon (the area map names them once known).
export const GLYPH = { inn: "\uf236", bakery: "\uf7ec", item: "\uf290", jewel: "\uf3a5", smithy: "\uf6e3", church: "\uf51d", guild: "\uf51e",
  hall: "\uf19c", library: "\uf02d", clinic: "\uf479", barracks: "\uf3ed", warehouse: "\uf494", tea: "\uf7b6", flower: "\uf4d8",
  stairs: "\ue289", door: "\uf52b", home: "\uf015", lock: "\uf023", closed: "\uf186" };
const FA = '900 {s}px "Font Awesome 6 Pro", "Font Awesome 6 Free"'; // Foundry v12 ships the Pro face
const DIR = { Right: 0, DownRight: 45, Down: 90, DownLeft: 135, Left: 180, UpLeft: 225, Up: 270, UpRight: 315 };

// ── rules ──
// Shops close at night by their KNOWN public hours (the game reads the door tile's availableWhen). A surprise closing
// is not on the map: players find it at the door. Locked premises (spare lots) are never "open" and say so.
const isClosed = (p, period) => !!p.shop && !p.locked && period === "night";
// Line of sight: a segment against the map's sight blockers (shrunk a little so someone at a wall still shows).
function sightBlocked(map, ax, ay, bx, by) {
  for (const r of map.sight || []) { const x0 = r[0] + 12, y0 = r[1] + 12, x1 = r[0] + r[2] - 12, y1 = r[1] + r[3] - 12; if (x1 <= x0 || y1 <= y0) continue;
    let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay, P = [-dx, dx, -dy, dy], Q = [ax - x0, x1 - ax, ay - y0, y1 - ay]; let ok = true;
    for (let i = 0; i < 4; i++) { if (P[i] === 0) { if (Q[i] < 0) { ok = false; break; } continue; } const t = Q[i] / P[i]; if (P[i] < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; } }
    if (ok && t0 <= t1) return true; }
  return false; }
const canSee = (m, x, y, sq) => Math.hypot(x - m.party.x, y - m.party.y) <= sq * m.map.sq && !sightBlocked(m.map, m.party.x, m.party.y, x, y);
// People: named people you have met, while the party can see them (same map, in sight, not in fog), unless a story
// beat hides them (p.hidden: disguises, disappearances, secret meetings). mode: "met" (default) | "met+unknown" | "none"
function shownPeople(m, mode) { if (m.fog || mode === "none") return [];
  return m.people.filter((p) => !p.hidden && (p.met || (mode === "met+unknown" && !p.ambient)) && canSee(m, p.x, p.y, TUNE.sightSq)); }
// Field monsters: inside the sense ring and in sight; never concealed / dormant / ambush ones, never in fog.
// mode: "near" (default) | "all" | "none"
function shownMonsters(m, mode) { if (m.fog || mode === "none") return [];
  return m.monsters.filter((x) => !x.hidden && (mode === "all" || canSee(m, x.x, x.y, TUNE.senseSq))); }

// ── reveal-as-you-walk (dungeons; towns are fully known) ──
function makeReveal(map) { const c = map.sq; return { c, cols: Math.ceil(map.w / c), rows: Math.ceil(map.h / c), bits: new Uint8Array(Math.ceil(map.w / c) * Math.ceil(map.h / c)), ver: 0, canvas: null }; }
function revealAt(rv, x, y, sq) { const R = TUNE.revealSq, cx = Math.floor(x / rv.c), cy = Math.floor(y / rv.c); let ch = 0;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { if (i * i + j * j > R * R) continue; const X = cx + i, Y = cy + j;
    if (X < 0 || Y < 0 || X >= rv.cols || Y >= rv.rows) continue; const k = Y * rv.cols + X; if (!rv.bits[k]) { rv.bits[k] = 1; ch = 1; } }
  if (ch) rv.ver++; }
function revealCanvas(rv) { if (rv.canvas && rv.canvas._v === rv.ver) return rv.canvas;
  const c = rv.canvas || document.createElement("canvas"); c.width = rv.cols; c.height = rv.rows; const g = c.getContext("2d"), id = g.createImageData(rv.cols, rv.rows);
  for (let i = 0; i < rv.bits.length; i++) { const o = i * 4; id.data[o] = 0xc9; id.data[o + 1] = 0xb5; id.data[o + 2] = 0x8c; id.data[o + 3] = rv.bits[i] ? 0 : 255; }
  g.putImageData(id, 0, 0); c._v = rv.ver; rv.canvas = c; return c; }

// ── sheets: the whole map drawn once per look; the minimap and the area map crop it ──
const cache = new Map();
function walkMask(map) { if (map._mask) return map._mask; const cs = map.sq / TUNE.cell, cols = Math.ceil(map.w / cs), rows = Math.ceil(map.h / cs);
  const free = new Uint8Array(cols * rows); for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) free[y * cols + x] = map.free((x + .5) * cs, (y + .5) * cs) ? 1 : 0;
  return (map._mask = { cs, cols, rows, free }); }
function maskCanvas(map, blockedCol, inkCol, inkA = 150, fillA = 175) { const m = walkMask(map), c = document.createElement("canvas"); c.width = m.cols; c.height = m.rows;
  const g = c.getContext("2d"), id = g.createImageData(m.cols, m.rows), hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const B = hex(blockedCol), I = hex(inkCol), at = (x, y) => (x < 0 || y < 0 || x >= m.cols || y >= m.rows ? 0 : m.free[y * m.cols + x]);
  for (let y = 0; y < m.rows; y++) for (let x = 0; x < m.cols; x++) { const o = (y * m.cols + x) * 4, f = at(x, y);
    if (!f) { if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) { id.data.set(I, o); id.data[o + 3] = inkA; } else { id.data.set(B, o); id.data[o + 3] = fillA; } } }
  g.putImageData(id, 0, 0); return c; }
function tiny(map, art) { if (map._tiny) return map._tiny; const c = document.createElement("canvas"); c.width = Math.ceil(map.w / 10); c.height = Math.ceil(map.h / 10);
  const g = c.getContext("2d"); g.drawImage(art, 0, 0, c.width, c.height); let d = null; try { d = g.getImageData(0, 0, c.width, c.height).data; } catch (e) {} return (map._tiny = { c, d, w: c.width }); }
function roofColour(map, art, r) { const t = art && art.naturalWidth ? tiny(map, art) : null; if (!t || !t.d) return PAL.roof; let R = 0, G = 0, B = 0, n = 0;
  for (let y = Math.max(0, Math.floor((r[1] - map.sq * 2.4) / 10)); y < (r[1] - map.sq * .6) / 10; y++) for (let x = Math.floor((r[0] + r[2] * .15) / 10); x < (r[0] + r[2] * .85) / 10; x++) { const o = (y * t.w + x) * 4; R += t.d[o]; G += t.d[o + 1]; B += t.d[o + 2]; n++; }
  if (!n) return PAL.roof; const mix = (v, p) => Math.round(v / n * .7 + p * .3); // pull toward the parchment so the map stays one family
  return `rgb(${mix(R, 190)},${mix(G, 140)},${mix(B, 100)})`; }
const shade = (rgb, f) => rgb.replace(/\d+/g, (v) => Math.round(+v * f));
// paper grain: fibres + speckles, tiled once over the drawn sheet
let GRAIN = null;
function grain() { if (GRAIN) return GRAIN; const c = document.createElement("canvas"); c.width = c.height = 160; const g = c.getContext("2d");
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() < .5 ? "rgba(122,90,50,.10)" : "rgba(255,250,235,.16)"; g.fillRect(rnd() * 160, rnd() * 160, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
  g.strokeStyle = "rgba(122,90,50,.07)"; g.lineWidth = .8; for (let i = 0; i < 40; i++) { const x = rnd() * 160, y = rnd() * 160, a = rnd() * 6.28, L = 6 + rnd() * 14; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
  return (GRAIN = c); }
// an illustrated tree crown: lobes + a light side + a soft ink line (autumn town palette)
function crown(g, x, y, r, col, seed) { const lobes = 5 + (seed % 3); g.save();
  g.fillStyle = "rgba(70,40,15,.22)"; g.beginPath(); g.ellipse(x + r * .18, y + r * .3, r * 1.02, r * .9, 0, 0, 7); g.fill(); // shadow
  g.beginPath(); for (let i = 0; i < lobes; i++) { const a = (i / lobes) * 6.283 + seed, lx = x + Math.cos(a) * r * .5, ly = y + Math.sin(a) * r * .45; g.moveTo(lx + r * .55, ly); g.arc(lx, ly, r * .55, 0, 7); }
  g.fillStyle = col; g.fill(); g.lineWidth = Math.max(.8, r * .07); g.strokeStyle = "rgba(90,48,18,.55)"; g.stroke();
  g.fillStyle = "rgba(255,236,180,.35)"; g.beginPath(); g.arc(x - r * .25, y - r * .25, r * .38, 0, 7); g.fill(); g.restore(); }
// ── features: landmarks + field symbols (an authored layout flag can carry these; the field builds them from its walls) ──
function drawFeature(g, f, k, sq) { const S = sq * k, X = (v) => v * k;
  g.save();
  switch (f.t) {
    case "forest": { const [x, y, w, h] = f.r.map(X); g.fillStyle = "#b9a874"; g.fillRect(x, y, w, h); for (let i = 0, n = Math.ceil(w / (S * .8)); i <= n; i++) crown(g, x + i * S * .8, y + h * (.45 + .25 * Math.sin(i * 1.7)), S * .62, PAL.tree[i % 3], i); break; }
    case "hedge": { const [x, y, w, h] = f.r.map(X); g.fillStyle = "#a9a46a"; g.beginPath(); g.roundRect(x, y, w, h, Math.min(w, h) / 2); g.fill(); g.strokeStyle = "rgba(80,70,30,.45)"; g.lineWidth = 1; g.stroke();
      const along = w > h, L = along ? w : h, n = Math.ceil(L / (S * .5)); g.fillStyle = "rgba(140,140,70,.7)"; for (let i = 0; i < n; i++) { g.beginPath(); g.arc(along ? x + (i + .5) * S * .5 : x + w / 2, along ? y + h / 2 : y + (i + .5) * S * .5, Math.min(w, h) * .42, 0, 7); g.fill(); } break; }
    case "ditch": { const [x, y, w, h] = f.r.map(X); g.fillStyle = PAL.water; g.fillRect(x, y + h * .2, w, h * .6); g.strokeStyle = "rgba(95,132,135,.7)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y + h * .2); g.lineTo(x + w, y + h * .2); g.moveTo(x, y + h * .8); g.lineTo(x + w, y + h * .8); g.stroke(); break; }
    case "plank": { const [x, y, w, h] = f.r.map(X); g.fillStyle = PAL.terrain.bridge; g.fillRect(x, y, w, h); g.strokeStyle = "rgba(107,74,42,.55)"; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + (w * i) / 4, y); g.lineTo(x + (w * i) / 4, y + h); g.stroke(); } break; }
    case "fence": { const [ax, ay] = f.a.map(X), [bx, by] = f.b.map(X), L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / (S * .7)));
      g.strokeStyle = PAL.wood; g.lineWidth = Math.max(1.2, S * .06); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.fillStyle = PAL.wood; for (let i = 0; i <= n; i++) { g.beginPath(); g.arc(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, Math.max(1.4, S * .08), 0, 7); g.fill(); } break; }
    case "hay": { const x = X(f.x), y = X(f.y), r = S * .55; g.fillStyle = "#dcb45c"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = "rgba(120,80,30,.7)"; g.lineWidth = 1; g.stroke();
      g.beginPath(); for (let a = 0; a < 12; a += .3) g.lineTo(x + Math.cos(a) * r * a / 14, y + Math.sin(a) * r * a / 14); g.stroke(); break; }
    case "cart": { const [x, y, w, h] = f.r.map(X); g.fillStyle = "#b08455"; g.fillRect(x + w * .1, y + h * .1, w * .55, h * .7); g.fillStyle = "#c9a578"; g.fillRect(x + w * .7, y + h * .2, w * .25, h * .5);
      g.strokeStyle = PAL.roofInk; g.lineWidth = 1; g.strokeRect(x + w * .1, y + h * .1, w * .55, h * .7); g.fillStyle = PAL.inkDark; for (const wx of [.2, .55]) { g.beginPath(); g.arc(x + w * wx, y + h * .85, h * .16, 0, 7); g.fill(); } break; }
    case "well": { const x = X(f.x), y = X(f.y), r = S * (f.size || .75); g.fillStyle = PAL.stone; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.lineWidth = Math.max(1.2, r * .14); g.strokeStyle = "#7d725f"; g.stroke();
      g.fillStyle = "#6f9aa0"; g.beginPath(); g.arc(x, y, r * .55, 0, 7); g.fill(); g.strokeStyle = PAL.wood; g.lineWidth = Math.max(1.2, r * .16); g.beginPath(); g.moveTo(x - r * 1.05, y); g.lineTo(x + r * 1.05, y); g.stroke(); break; }
    case "board": { const x = X(f.x), y = X(f.y), w = S * .9, h = S * .55; g.fillStyle = PAL.wood; g.fillRect(x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2); g.fillStyle = "#efe2c4"; g.fillRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h - 4);
      g.fillStyle = "rgba(122,90,50,.6)"; for (let i = 0; i < 3; i++) g.fillRect(x - w / 2 + 5 + i * w * .28, y - h / 4, w * .2, h * .45); break; }
    case "greattree": { const x = X(f.x), y = X(f.y), r = S * (f.size || 1.45); // the Great Mistletoe (D42): gold crown, mistletoe clumps, ribbons, stone bench ring
      g.strokeStyle = "#8f8470"; g.lineWidth = Math.max(2, S * .16); g.setLineDash([S * .35, S * .12]); g.beginPath(); g.arc(x, y + r * .15, r * 1.08, 0, 7); g.stroke(); g.setLineDash([]);
      crown(g, x, y, r, PAL.gold, 3); crown(g, x + r * .1, y - r * .12, r * .62, "#f0c54a", 1);
      g.fillStyle = "#6f8a3a"; for (const [a, d] of [[.4, .55], [2.1, .62], [3.9, .5], [5.2, .66], [1.2, .2]]) { g.beginPath(); g.arc(x + Math.cos(a) * r * d, y + Math.sin(a) * r * d, r * .13, 0, 7); g.fill(); }
      g.fillStyle = "#c23b2b"; for (const a of [.9, 2.8, 4.6]) { g.beginPath(); g.arc(x + Math.cos(a) * r * .8, y + Math.sin(a) * r * .76, r * .07, 0, 7); g.fill(); }
      g.lineWidth = Math.max(1.4, S * .08); g.strokeStyle = "rgba(90,48,18,.7)"; g.beginPath(); g.arc(x, y, r * 1.02, 0, 7); g.stroke(); break; }
    case "sails": { const x = X(f.x), y = X(f.y), r = S * (f.size || 1.4); g.strokeStyle = PAL.wood; g.lineWidth = Math.max(2, S * .14);
      for (const a of [.6, 2.17, 3.74, 5.31]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
      g.fillStyle = "rgba(240,228,200,.85)"; for (const a of [.6, 2.17, 3.74, 5.31]) { g.save(); g.translate(x, y); g.rotate(a); g.fillRect(r * .3, 0, r * .62, r * .22); g.restore(); }
      g.fillStyle = PAL.inkDark; g.beginPath(); g.arc(x, y, S * .14, 0, 7); g.fill(); break; }
  }
  g.restore(); }
function sheet(map, look, variant) {
  const key = `${map.id}|${look}|${variant}`; if (cache.has(key)) return cache.get(key);
  const W = Math.round(map.w * map.k), H = Math.round(map.h * map.k), c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), k = map.k, R = (r) => [r[0] * k, r[1] * k, r[2] * k, r[3] * k];
  const art = map.art && (map.art[variant] || map.art.day), day = map.art && map.art.day, ready = !day || (day.complete && day.naturalWidth > 0);
  if (look === "drawn" || !art) {
    g.fillStyle = PAL.paper; g.fillRect(0, 0, W, H);
    const top = new Set(["bridge", "stairs"]);
    for (const a of map.terrain || []) { if (top.has(a.t)) continue; g.fillStyle = PAL.terrain[a.t] || PAL.paper; g.fillRect(...R(a.r)); }
    if (!(map.terrain || []).length && ready && day) { g.save(); g.globalAlpha = map.mask === false ? .42 : .5; g.filter = "sepia(.6) saturate(.9) blur(1.5px)"; g.drawImage(day, 0, 0, W, H); g.restore();
      if (map.mask === false) { g.fillStyle = "rgba(244,230,198,.35)"; g.fillRect(0, 0, W, H); } }
    g.imageSmoothingEnabled = true; if (map.mask !== false) { g.save(); g.filter = "blur(.6px)"; g.drawImage(maskCanvas(map, PAL.blocked, PAL.ink), 0, 0, W, H); g.restore(); }
    for (const w of map.water || []) { g.fillStyle = PAL.water; g.fillRect(...R(w)); g.strokeStyle = "rgba(95,132,135,.7)"; g.lineWidth = 1; g.strokeRect(...R(w)); }
    // bridges + stairs over the water and roads: decking and steps, so the crossing reads (PM r1, D56)
    for (const a of map.terrain || []) { if (!top.has(a.t)) continue; const [x, y, w, h] = R(a.r);
      if (a.t === "bridge") { const over = (map.water || []).find((wr) => wr[1] < a.r[1] + a.r[3] && wr[1] + wr[3] > a.r[1]); const y0 = over ? Math.max(y, over[1] * k - 4) : y, y1 = over ? Math.min(y + h, (over[1] + over[3]) * k + 4) : y + h;
        g.fillStyle = PAL.terrain.bridge; g.fillRect(x + w * .08, y0, w * .84, y1 - y0); g.strokeStyle = "rgba(107,74,42,.5)"; g.lineWidth = 1;
        for (let yy = y0 + 4; yy < y1; yy += Math.max(4, map.sq * k * .22)) { g.beginPath(); g.moveTo(x + w * .08, yy); g.lineTo(x + w * .92, yy); g.stroke(); }
        g.strokeStyle = PAL.roofInk; g.lineWidth = 2; g.beginPath(); g.moveTo(x + w * .08, y0); g.lineTo(x + w * .08, y1); g.moveTo(x + w * .92, y0); g.lineTo(x + w * .92, y1); g.stroke(); }
      else { g.fillStyle = PAL.terrain.stairs; g.fillRect(x, y, w, h); g.strokeStyle = "rgba(122,90,50,.55)"; g.lineWidth = 1.2;
        for (let yy = y + 3; yy < y + h; yy += Math.max(4, map.sq * k * .28)) { g.beginPath(); g.moveTo(x + 2, yy); g.lineTo(x + w - 2, yy); g.stroke(); }
        g.strokeStyle = PAL.ink; g.lineWidth = 1.4; g.strokeRect(x + 1, y + 1, w - 2, h - 2); } }
    for (const f of map.features || []) if (!["greattree", "well", "board", "sails"].includes(f.t)) drawFeature(g, f, k, map.sq);
    for (const t of map.trees || []) { if (!isFinite(t.x)) continue; crown(g, t.x * k, t.y * k, (t.big ? .85 : .45) * map.sq * k, PAL.tree[(Math.round(t.x + t.y) / 7 | 0) % 3], Math.round(t.x) % 5); }
    for (const b of map.roofs || []) { const [x, y, w, h] = R(b.r), col = ready ? roofColour(map, day, b.r) : PAL.roof;
      g.fillStyle = "rgba(70,40,15,.18)"; g.fillRect(x + 3, y + 3, w, h); // soft drop shadow
      g.fillStyle = col; g.fillRect(x, y, w, h); g.fillStyle = shade(col, .8); g.fillRect(x, y + h * .58, w, h * .42); // eave side in shade
      g.strokeStyle = "rgba(255,240,215,.5)"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + 3, y + h * .3); g.lineTo(x + w - 3, y + h * .3); g.stroke(); // ridge
      g.strokeStyle = "rgba(107,74,42,.75)"; g.lineWidth = 1.3; g.strokeRect(x + .8, y + .8, w - 1.6, h - 1.6);
      if (b.door) { const d = b.door, s = map.sq * k * .5; g.fillStyle = PAL.paper; const dx = d.x * k, dy = d.y * k;
        if (d.face === "S" || d.face === "N") g.fillRect(dx - s / 2, d.face === "S" ? y + h - 3 : y, s, 3); else g.fillRect(d.face === "E" ? x + w - 3 : x, dy - s / 2, 3, s); } }
    for (const f of map.features || []) if (["greattree", "well", "board", "sails"].includes(f.t)) drawFeature(g, f, k, map.sq);
    g.fillStyle = g.createPattern(grain(), "repeat"); g.fillRect(0, 0, W, H);
  } else {
    g.filter = look === "sepia" ? "sepia(.7) saturate(.75) brightness(1.06) contrast(.92)" : "none"; g.drawImage(art, 0, 0, W, H); g.filter = "none";
    if (look === "sepia") { g.globalAlpha = .55; g.drawImage(maskCanvas(map, "#000000", PAL.inkDark, 235, 215), 0, 0, W, H); g.globalAlpha = 1;
      g.fillStyle = "rgba(244,230,198,.18)"; g.fillRect(0, 0, W, H); }
  }
  if (ready) cache.set(key, c); return c;
}
// Indoors the room painting is already a floor plan: rooms always use it (sepia stays sepia).
const lookFor = (map, o) => (map.indoor ? (o.look === "sepia" ? "sepia" : "painting") : o.look);
const variantFor = (period) => (period === "night" ? "night" : period === "evening" ? "eve" : "day");

// ── glyph helpers ──
// mark: a small corner badge (lock = locked premises, closed = shut for the night)
function badge(g, x, y, r, glyph, { fill = PAL.paper, ink = PAL.inkDark, ring = PAL.ink, dim = false, mark = null } = {}) {
  g.save(); if (dim) g.globalAlpha = .55; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = dim ? "#cfc6b6" : fill; g.fill(); g.lineWidth = 1.6; g.strokeStyle = ring; g.stroke();
  g.fillStyle = dim ? "#6d6253" : ink; g.font = FA.replace("{s}", Math.round(r * 1.05)); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(glyph, x, y + .5); g.restore();
  if (mark) { const mx = x + r * .78, my = y + r * .72, mr = r * .55; g.save(); g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fillStyle = mark === "lock" ? "#5b4a3a" : "#3a4a78"; g.fill(); g.lineWidth = 1.2; g.strokeStyle = "#f4e6c6"; g.stroke();
    g.fillStyle = "#f8eed6"; g.font = FA.replace("{s}", Math.round(mr * 1.05)); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(GLYPH[mark], mx, my + .5); g.restore(); } }
function partyArrow(g, x, y, dir, s) { g.save(); g.translate(x, y); g.rotate(((DIR[dir] ?? 90) * Math.PI) / 180);
  g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * .7, -s * .72); g.lineTo(-s * .35, 0); g.lineTo(-s * .7, s * .72); g.closePath();
  g.lineJoin = "round"; g.lineWidth = 6; g.strokeStyle = "rgba(255,250,236,.95)"; g.stroke(); // light halo: reads on dark ground and at night
  g.fillStyle = PAL.party; g.fill(); g.lineWidth = 2.4; g.strokeStyle = PAL.inkDark; g.stroke(); g.restore(); }
// street exits: one chevron; roads out of town: a double chevron (shape, not only colour); closed: grey
function chevron(g, x, y, face, s, col, double = false) { const a = { N: -90, S: 90, E: 0, W: 180 }[face] ?? 0; g.save(); g.translate(x, y); g.rotate((a * Math.PI) / 180);
  const one = (dx) => { g.beginPath(); g.moveTo(s * .55 + dx, 0); g.lineTo(-s * .45 + dx, -s * .6); g.lineTo(-s * .45 + dx, s * .6); g.closePath(); g.fillStyle = col; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#f8eed6"; g.stroke(); };
  if (double) { one(-s * .38); one(s * .38); } else one(0); g.restore(); }
function dot(g, x, y, r, col, ring = "#fff8ea") { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = col; g.fill(); g.lineWidth = 1.8; g.strokeStyle = ring; g.stroke(); }
function pingRing(g, x, y, p, now, scale) { const t = (now - p.t0) / 1000, life = TUNE.pingMs / 1000; if (t > life) return; const col = PAL.ping[p.who] || PAL.ping.me, fade = Math.min(1, (life - t) / .8);
  g.save(); g.globalAlpha = fade; for (let i = 0; i < 2; i++) { const f = ((t + i * .5) % 1.2) / 1.2; g.beginPath(); g.arc(x, y, (4 + f * 16) * scale, 0, 7); g.lineWidth = 2.4 * scale; g.strokeStyle = col; g.globalAlpha = fade * (1 - f); g.stroke(); }
  g.globalAlpha = fade; dot(g, x, y, 4 * scale, col); g.restore(); }
const exitCol = (e) => (e.kind === "region" ? PAL.region : e.kind === "closed" ? "#9a8c78" : PAL.exit);

// ── the corner minimap ──
// o: { look, shape:"round"|"square", size:"S"|"L", people, monsters }
// Window half-width in map px. Streets: TUNE radius in squares. Rooms are smaller than a street window,
// so a room zooms in until it fills the disc (never past the street scale, never under 3 squares).
const half = (map, Z) => (map.indoor ? Math.min(Z.r * map.sq, Math.max(3 * map.sq, Math.max(map.w, map.h) * 0.55)) : Z.r * map.sq);
function drawMinimap(g, m, o, now) {
  const Z = TUNE.sizes[o.size] || TUNE.sizes.S, d = Z.d, map = m.map, sq = map.sq, s = d / (2 * half(map, Z)); // screen px per map px
  const hw = half(map, Z);
  const ox = m.party.x - hw, oy = m.party.y - hw, P = (x, y) => [(x - ox) * s, (y - oy) * s];
  g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.save(); g.translate(8, 8);
  const clip = () => { g.beginPath(); if (o.shape === "square") { const r = 22; g.roundRect(0, 0, d, d, r); } else g.arc(d / 2, d / 2, d / 2, 0, 7); };
  g.save(); clip(); g.clip();
  g.fillStyle = PAL.blocked; g.fillRect(0, 0, d, d);
  const look = lookFor(map, o), sh = sheet(map, look, variantFor(m.period)), k = map.k;
  g.imageSmoothingEnabled = true; g.drawImage(sh, ox * k, oy * k, 2 * hw * k, 2 * hw * k, 0, 0, d, d);
  if (m.reveal) g.drawImage(revealCanvas(m.reveal), ox / m.reveal.c, oy / m.reveal.c, (2 * hw) / m.reveal.c, (2 * hw) / m.reveal.c, 0, 0, d, d);
  if (m.period === "night" && look === "drawn") { g.fillStyle = PAL.night; g.fillRect(0, 0, d, d);
    for (const [lx, ly] of map.lights || []) { const [x, y] = P(lx, ly); if (x < -20 || y < -20 || x > d + 20 || y > d + 20) continue;
      const gr = g.createRadialGradient(x, y, 0, x, y, 1.6 * sq * s); gr.addColorStop(0, PAL.lamp + ".55)"); gr.addColorStop(1, PAL.lamp + "0)"); g.fillStyle = gr; g.fillRect(x - 2 * sq * s, y - 2 * sq * s, 4 * sq * s, 4 * sq * s); } }
  else if (m.period === "evening" && look === "drawn") { g.fillStyle = "rgba(150,70,30,.12)"; g.fillRect(0, 0, d, d); }
  const hid = (x, y) => m.reveal && !m.reveal.bits[Math.floor(y / m.reveal.c) * m.reveal.cols + Math.floor(x / m.reveal.c)];
  // exits
  for (const e of map.exits || []) { if (hid(e.x, e.y)) continue; const [x, y] = P(e.x, e.y); if (x < -10 || y < -10 || x > d + 10 || y > d + 10) continue; chevron(g, x, y, e.face, 14, exitCol(e), e.kind === "region"); }
  // places
  for (const p of map.places || []) { if (!p.icon || hid(p.x, p.y)) continue; const [x, y] = P(p.x, p.y); if (x < -12 || y < -12 || x > d + 12 || y > d + 12) continue;
    const closed = isClosed(p, m.period); badge(g, x, y, 11, GLYPH[p.icon], { dim: closed || p.locked, mark: p.locked ? "lock" : closed ? "closed" : null }); }
  // people, monsters
  for (const p of shownPeople(m, o.people)) { const [x, y] = P(p.x, p.y); dot(g, x, y, 5, p.met ? PAL.people : PAL.unknown); }
  for (const x of shownMonsters(m, o.monsters)) { const [px, py] = P(x.x, x.y); if (x.alert) { g.beginPath(); g.arc(px, py, 9, 0, 7); g.strokeStyle = "rgba(194,59,43,.6)"; g.lineWidth = 2; g.stroke(); } dot(g, px, py, x.alert ? 6 : 5, PAL.monster, "#2a1208"); }
  // pings (outside the disc: an arrow on the rim)
  for (const p of m.pings) { let [x, y] = P(p.x, p.y); const cx = d / 2, cy = d / 2, dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy), lim = d / 2 - 12;
    if (L > lim) { x = cx + (dx / L) * lim; y = cy + (dy / L) * lim; } pingRing(g, x, y, p, now, .8); }
  // fog: the map mists over beyond a few squares
  if (m.fog) { const r0 = TUNE.fogSq * sq * s; const gr = g.createRadialGradient(d / 2, d / 2, r0 * .55, d / 2, d / 2, r0 * 1.25);
    const fc = m.period === "night" ? PAL.fogNight : PAL.fog; gr.addColorStop(0, fc + "0)"); gr.addColorStop(1, fc + ".97)"); g.fillStyle = gr; g.fillRect(0, 0, d, d); }
  partyArrow(g, d / 2, d / 2, m.party.dir, 11);
  g.restore();
  // frame: parchment ring + ink line, like the time chip
  g.save(); clip(); g.lineWidth = 7; g.strokeStyle = PAL.paper2; g.stroke(); g.lineWidth = 1.6; g.strokeStyle = PAL.ink; g.stroke(); g.restore();
  g.save(); g.font = '700 13px Cinzel, Georgia, serif'; g.textAlign = "center"; g.textBaseline = "middle"; const nx = d / 2, ny = o.shape === "square" ? 9 : 8;
  g.fillStyle = PAL.paper; g.beginPath(); g.arc(nx, ny, 10, 0, 7); g.fill(); g.lineWidth = 1.3; g.strokeStyle = PAL.ink; g.stroke(); g.fillStyle = PAL.inkDark; g.fillText("N", nx, ny + 1); g.restore();
  g.restore();
  return { d };
}

// ── the area map (M): the whole current map, everything the party KNOWS named in place ──
// Remembered geography (streets, doors, roads, landmarks) stays; live things (people, monsters) follow the same rules
// as the minimap, and fog mists the map beyond the party. box: [x,y,w,h]; returns the transform for pings.
function drawAreaMap(g, m, o, box, now) {
  const map = m.map, look = lookFor(map, o), sh = sheet(map, look, variantFor(m.period)), T = TUNE.areaText;
  const s = Math.min(box[2] / map.w, box[3] / map.h), W = map.w * s, H = map.h * s, X = box[0] + (box[2] - W) / 2, Y = box[1] + (box[3] - H) / 2, P = (x, y) => [X + x * s, Y + y * s];
  g.save(); g.beginPath(); g.roundRect(X, Y, W, H, 10); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(sh, X, Y, W, H);
  if (m.reveal) { g.imageSmoothingEnabled = true; g.drawImage(revealCanvas(m.reveal), X, Y, W, H); }
  if (m.period === "night" && look === "drawn") { g.fillStyle = PAL.night; g.fillRect(X, Y, W, H); }
  if (m.fog) { const [px, py] = P(m.party.x, m.party.y), r0 = TUNE.fogSq * map.sq * s; const gr = g.createRadialGradient(px, py, r0 * .55, px, py, r0 * 1.25);
    const fc = m.period === "night" ? PAL.fogNight : PAL.fog; gr.addColorStop(0, fc + "0)"); gr.addColorStop(1, fc + ".72)"); g.fillStyle = gr; g.fillRect(X, Y, W, H); }
  g.restore();
  g.save(); g.lineWidth = 2; g.strokeStyle = PAL.ink; g.beginPath(); g.roundRect(X, Y, W, H, 10); g.stroke(); g.restore();
  // labels never sit on each other: a label that would overlap one already placed steps down, then up (real towns pack doors close to exits)
  const placed = [], hits = (a) => placed.some((b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]);
  const fit = (bx, y, w, h) => { for (const k of [0, 1, -1, 2, -2, 3]) { const r = [bx, y - h / 2 + k * (h + 3), w, h]; if (!hits(r) && r[1] >= Y + 2 && r[1] + h <= Y + H - 2) return r; } return [bx, y - h / 2, w, h]; };
  const label = (t, x, y, { size = 15, col = PAL.inkDark, bold = true, bg = "rgba(246,234,208,.9)", align = "center", italic = false, at = null } = {}) => { size = Math.round(size * T);
    g.font = `${italic ? "italic " : ""}${bold ? 600 : 400} ${size}px Signika, sans-serif`; const w = g.measureText(t).width + 12, h = size + 8; const bx = Math.max(X + 3, Math.min(X + W - w - 3, align === "center" ? x - w / 2 : align === "left" ? x : x - w));
    const r = at || fit(bx, y, w, h); if (!at) placed.push(r); y = r[1] + h / 2;
    g.fillStyle = bg; g.beginPath(); g.roundRect(r[0], y - h / 2, w, h, 6); g.fill(); g.fillStyle = col; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(t, r[0] + 6, y + 1); };
  // "You are here" claims its spot first, so the other labels step around it
  const [px, py] = P(m.party.x, m.party.y); g.font = `600 ${Math.round(13 * T)}px Signika, sans-serif`;
  const youW = g.measureText("You are here").width + 12, youH = Math.round(13 * T) + 8, youAt = [Math.max(X + 3, Math.min(X + W - youW - 3, px - youW / 2)), py + 34 - youH / 2, youW, youH]; placed.push(youAt, [px - 18, py - 18, 36, 36]);
  const hidden = (x, y) => m.reveal && !m.reveal.bits[Math.floor(y / m.reveal.c) * m.reveal.cols + Math.floor(x / m.reveal.c)];
  for (const f of map.features || []) { if (!f.label || hidden(f.x, f.y)) continue; const [x, y] = P(f.x, f.y); label(f.label, x, y + (f.labelDy || 0) * s, { size: 13, bold: false, italic: true, col: "#5a3c12", bg: "rgba(246,234,208,.78)" }); }
  for (const e of map.exits || []) { if (hidden(e.x, e.y)) continue; const [x, y] = P(e.x, e.y); chevron(g, x, y, e.face, 22, exitCol(e), e.kind === "region");
    const off = { N: [0, 30], S: [0, -30], E: [-22, 0], W: [22, 0] }[e.face] || [0, 0]; label(e.label + (e.note ? ` (${e.note})` : e.kind === "closed" ? " (closed)" : ""), x + off[0], y + off[1], { size: 14, align: e.face === "E" ? "right" : e.face === "W" ? "left" : "center", col: e.kind === "region" ? PAL.region : PAL.inkDark }); }
  for (const p of map.places || []) { if (hidden(p.x, p.y)) continue; const [x, y] = P(p.x, p.y); const closed = isClosed(p, m.period);
    if (p.icon) badge(g, x, y, 17, GLYPH[p.icon], { dim: closed || p.locked, mark: p.locked ? "lock" : closed ? "closed" : null });
    if (p.label && (p.known !== false)) label(p.label + (p.locked ? " · locked" : closed ? " · closed for the night" : ""), x, y + (p.icon ? 34 : 0), { size: 14, bold: !!p.icon, col: closed || p.locked ? "#6d6253" : PAL.inkDark }); }
  for (const p of shownPeople(m, o.people)) { const [x, y] = P(p.x, p.y); dot(g, x, y, 7, p.met ? PAL.people : PAL.unknown); if (p.met) label(p.name, x + 10, y - 18, { size: 13, bold: false, align: "left", col: "#1f4f86" }); }
  for (const x of shownMonsters(m, o.monsters)) { const [px, py] = P(x.x, x.y); dot(g, px, py, 7, PAL.monster, "#2a1208"); }
  for (const p of m.pings) { const [x, y] = P(p.x, p.y); pingRing(g, x, y, p, now, 1.3); }
  partyArrow(g, px, py, m.party.dir, 16); label("You are here", px, py + 34, { size: 13, col: "#5a3c12", bg: "rgba(255,213,110,.95)", at: youAt });
  return { X, Y, s, toMap: (sx, sy) => [(sx - X) / s, (sy - Y) / s], inside: (sx, sy) => sx >= X && sy >= Y && sx <= X + W && sy <= Y + H };
}


// Oni's approved configuration (D58): Look C sepia painting, round, small, ribbon on, indoors shown, met people,
// monsters near the party, towns fully known. Players may change size/visibility for themselves (client setting).
export const DEFAULTS = Object.freeze({ look: "sepia", shape: "round", size: "S", cap: true, indoor: "show", people: "met", monsters: "near", reveal: "known" });

const clearCache = () => cache.clear();
export { isClosed, sightBlocked, shownPeople, shownMonsters, makeReveal, revealAt, sheet, drawMinimap, drawAreaMap, clearCache, lookFor, variantFor };
