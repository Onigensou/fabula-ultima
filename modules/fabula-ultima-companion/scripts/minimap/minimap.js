// ============================================================================
// Minimap — the game side (D58, Mystery of Mistilteinn first; any game can switch it on).
//
// On:   game profile feature "minimap" (Dragonslayer: off, nothing registers) and, per scene, the Scene Config
//       field oniFabula.general.minimap = "auto" (default: on for exploration/dungeon/stealth maps, towns known)
//       | "known" | "explore" (reveal as you walk, saved) | "off".
// What it reads (never writes) to build minimap-core's MAP + MODEL, the same objects the approved mockup used:
//   • the map picture: the painted look's variant for the hour (painted-look.js), else the scene background
//   • where you can walk: the scene's movement walls, rasterised + flood-filled from the party once per scene
//   • exits + doors: event tiles with a changeScene row (and the town builder's townName label); a tile flag
//     flags.fabula-ultima-companion.minimap = { icon, label, shop, locked, hidden, exit } overrides any of it
//   • people: NPC tokens tagged with a routine npcId; "met" = the investigation journal's meetings (+ our own list
//     when a game has no journal); a story beat can hide someone (event row "Minimap: hide / show person")
//   • monsters: symbol-encounter tokens (field-monsters.js); the "noticed" ring needs the brains (primary GM) or
//     FU.Field.symbols() once the field system shares them
//   • sight: Foundry's own sight test against the scene's walls
// What it saves (party actor flag "minimap", written by the acting GM only):
//   { visited: [locationCode | sceneId], hidden: [npcId], met: [npcId], reveal: { [sceneId]: base64 bits } }
// Everything a player sees comes from documents every client has (token hidden state, party flags): the GM's own
// view never adds to the map.
// ============================================================================
import * as Core from "./minimap-core.js";
import { registerHandler, request as netRequest, installNet } from "../advancement/advancement-net.js";
import { tokenTag, sceneCode } from "../time-system/time-npc-routines.js";

const MOD = "fabula-ultima-companion";
const TAG = "[FU Minimap]";
const FLAG = "minimap";
const REQ = "FU_MINIMAP_REQ", RES = "FU_MINIMAP_RES";
const SHOW_MODES = new Set(["exploration", "dungeon", "stealth"]);
const GS = () => window.oni?.GameState ?? window.oni?.EventSystem?.GameState;
const partyActor = () => GS()?.partyActor?.() ?? null;
const cfg = () => globalThis.FU?.GameProfile?.config?.("minimap", {}) ?? {};

const S = { enabled: false, maps: new Map(), imgs: new Map(), pings: [], walk: new Map(), lastStreet: null, revealDirty: new Set(), saveT: 0 };

// ── saved state (party actor) ─────────────────────────────────────────────────
function readState() {
  const raw = partyActor()?.flags?.[MOD]?.[FLAG] ?? {};
  return { visited: Array.isArray(raw.visited) ? raw.visited : [], hidden: Array.isArray(raw.hidden) ? raw.hidden : [],
    met: Array.isArray(raw.met) ? raw.met : [], reveal: raw.reveal && typeof raw.reveal === "object" ? raw.reveal : {} };
}
async function write(st) {
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no_party_actor" };
  await pa.update({ [`flags.${MOD}.-=${FLAG}`]: null }, { render: false, fuMinimapInternal: true });
  await pa.update({ [`flags.${MOD}.${FLAG}`]: st }, { fuMinimapWrite: true });
  return { ok: true };
}
const add = (list, v) => (list.includes(v) ? list : [...list, v]);
async function handle(p) {
  const st = readState();
  switch (p?.op?.kind) {
    case "visit": if (st.visited.includes(p.op.id)) return { ok: true }; st.visited = add(st.visited, p.op.id); break;
    case "meet": if (st.met.includes(p.op.npcId)) return { ok: true }; st.met = add(st.met, p.op.npcId); break;
    case "hide": st.hidden = p.op.hide ? add(st.hidden, p.op.npcId) : st.hidden.filter((x) => x !== p.op.npcId); break;
    case "reveal": { const a = b64ToBits(st.reveal[p.op.sceneId]), b = b64ToBits(p.op.bits), n = Math.max(a.length, b.length), o = new Uint8Array(n);
      for (let i = 0; i < n; i++) o[i] = (a[i] | b[i]) ? 1 : 0; st.reveal = { ...st.reveal, [p.op.sceneId]: bitsToB64(o) }; break; }
    case "forget": st.reveal = { ...st.reveal }; delete st.reveal[p.op.sceneId]; break;
    default: return { ok: false, reason: "unknown op" };
  }
  return write(st);
}
const send = (op) => (S.enabled ? netRequest(REQ, { op }) : Promise.resolve({ ok: false, reason: "minimap is off in this game" }));
function bitsToB64(bits) { const by = new Uint8Array(Math.ceil(bits.length / 8)); for (let i = 0; i < bits.length; i++) if (bits[i]) by[i >> 3] |= 1 << (i & 7);
  let s = ""; for (const b of by) s += String.fromCharCode(b); return btoa(s) + ":" + bits.length; }
function b64ToBits(v) { if (!v) return new Uint8Array(0); const [b, n] = String(v).split(":"); const s = atob(b), len = +n || s.length * 8, out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1; return out; }

// ── which scenes get a minimap ───────────────────────────────────────────────
const general = (scene) => scene?.flags?.[MOD]?.oniFabula?.general ?? {};
const sceneMode = (scene) => window.oni?.FabulaConfig?.readGeneral?.(scene)?.sceneMode ?? general(scene).sceneMode ?? "none";
/** "off" | "known" | "explore" for a scene. */
function modeOf(scene) {
  if (!scene) return "off";
  const v = String(general(scene).minimap ?? "auto");
  if (v === "off" || v === "known" || v === "explore") return SHOW_MODES.has(sceneMode(scene)) ? v : "off";
  return SHOW_MODES.has(sceneMode(scene)) ? "known" : "off";
}

// ── the map picture ──────────────────────────────────────────────────────────
function img(src) { if (!src) return null; let i = S.imgs.get(src); if (!i) { i = new Image(); i.src = src; i.onload = () => Core.clearCache(); S.imgs.set(src, i); } return i; }
function lookOf(scene) { try { return globalThis.FUCompanion?.api?.PaintedLook?.lookOf?.(scene) ?? null; } catch { return null; } }
/** The picture for each time of day, as the painted look would show it now (market day / storm included). */
function artFor(scene, look) {
  const bg = scene.background?.src ?? null;
  if (!look?.variants?.length) return { key: "bg", art: { day: img(bg), eve: img(bg), night: img(bg) } };
  const L = globalThis.FUCompanion?.api?.PaintedLook, T = globalThis.FU?.Time, ctx = T?.enabled ? T.context() : null;
  const src = (period) => { try { const w = L.pick(look, ctx ? { ...ctx, period } : null, (c) => (T?.enabled ? T.matches(c) : false)); return look.variants.find((v) => v.id === w.variant)?.src ?? bg; } catch { return bg; } };
  const s = { day: src("afternoon"), eve: src("evening"), night: src("night") };
  return { key: [s.day, s.eve, s.night].join("|"), art: { day: img(s.day), eve: img(s.eve), night: img(s.night) } };
}

// ── where you can walk: movement walls rasterised, flood-filled from the party ──
function walkGrid(scene, R, sq, from) {
  const cs = sq / Core.TUNE.cell, cols = Math.ceil(R.width / cs), rows = Math.ceil(R.height / cs);
  const cv = document.createElement("canvas"); cv.width = cols; cv.height = rows; const g = cv.getContext("2d");
  g.strokeStyle = "#000"; g.lineWidth = 1.4; g.lineCap = "round";
  const NONE = CONST.WALL_SENSE_TYPES?.NONE ?? 0, OPEN = CONST.WALL_DOOR_STATES?.OPEN ?? 1;
  for (const w of scene.walls) { if ((w.move ?? 20) === NONE) continue; if (w.door && w.ds === OPEN) continue;
    const [x0, y0, x1, y1] = w.c; g.beginPath(); g.moveTo((x0 - R.x) / cs, (y0 - R.y) / cs); g.lineTo((x1 - R.x) / cs, (y1 - R.y) / cs); g.stroke(); }
  const px = g.getImageData(0, 0, cols, rows).data, wall = new Uint8Array(cols * rows); for (let i = 0; i < wall.length; i++) wall[i] = px[i * 4 + 3] > 90 ? 1 : 0;
  const free = new Uint8Array(cols * rows);
  let sx = Math.floor((from.x - R.x) / cs), sy = Math.floor((from.y - R.y) / cs);
  const ok = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && !wall[y * cols + x];
  if (!ok(sx, sy)) { let best = null; for (let r = 1; r < 12 && !best; r++) for (let j = -r; j <= r && !best; j++) for (let i = -r; i <= r; i++) if (ok(sx + i, sy + j)) { best = [sx + i, sy + j]; break; } if (best) [sx, sy] = best; }
  if (!ok(sx, sy) || !scene.walls.size) { free.fill(1); return { cs, cols, rows, free, open: true }; }
  const q = [sy * cols + sx]; free[q[0]] = 1;
  while (q.length) { const k = q.pop(), x = k % cols, y = (k / cols) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (!ok(X, Y)) continue; const kk = Y * cols + X; if (!free[kk]) { free[kk] = 1; q.push(kk); } } }
  let n = 0; for (const f of free) n += f; if (n < free.length * 0.03) { free.fill(1); return { cs, cols, rows, free, open: true }; } // the party started in a pocket: don't paint the map black
  return { cs, cols, rows, free, open: false };
}

// ── doors + exits from event tiles ───────────────────────────────────────────
const GLYPH_BY_WORD = [[/\binn\b/i, "inn"], [/bakery|crumb|bread/i, "bakery"], [/item shop|general store/i, "item"], [/accessor|jewel/i, "jewel"], [/smith|forge\b/i, "smithy"],
  [/church|chapel|nave/i, "church"], [/guild/i, "guild"], [/town hall|mayor/i, "hall"], [/library/i, "library"], [/clinic|doctor/i, "clinic"], [/barracks/i, "barracks"],
  [/warehouse/i, "warehouse"], [/tea ?house|café|cafe/i, "tea"], [/flower|florist/i, "flower"]];
const SHOPS = new Set(["bakery", "item", "jewel", "smithy", "tea", "flower"]);
function rowsOf(list, out = []) {
  for (const r of list ?? []) { if (!r || typeof r !== "object") continue; out.push(r);
    for (const k of ["thenRows", "elseRows", "rows", "children"]) if (Array.isArray(r[k])) rowsOf(r[k], out);
    if (Array.isArray(r.choices)) for (const c of r.choices) rowsOf(c?.rows, out); }
  return out;
}
const findScene = (ref) => (ref ? game.scenes.get(ref) ?? game.scenes.getName(ref) ?? null : null);
// "T01-TEA Tea House" / "R-SOUTH Southern Approach" -> the name players read (a code has a digit or a hyphen)
const stripCode = (n) => String(n ?? "").replace(/^(?=[A-Z0-9-]*[\d-])[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\s+(?=\S)/, "").trim();
const cleanSceneName = (s) => stripCode(s?.navName || s?.name || "");
function placesAndExits(scene, R, map) {
  const places = [], exits = [], townCodes = new Set(cfg().town ?? []);
  for (const t of scene.tiles) {
    const ev = t.flags?.["oni-event-system"], mm = t.flags?.[MOD]?.minimap ?? {}, tn = String(t.flags?.[MOD]?.townName ?? "");
    if (mm.hidden) continue;
    const cs = ev?.isEventTile || ev?.eventRows ? rowsOf(ev.eventRows).find((r) => r.type === "changeScene") : null;
    const tp = t.flags?.[MOD]?.teleporter, tpTo = tp && (tp.enabled === true || tp.enabled === "true") ? game.scenes.get(tp.destination?.sceneId) : null;
    const to = cs ? findScene(cs.scene) : tpTo;
    const isDoor = /^door\b/i.test(tn) || (!!to && isIndoor(to)) || mm.icon;
    const isExit = !isDoor && (mm.exit || /^exit\b/i.test(tn) || (!!to && !isIndoor(to)));
    if (!isDoor && !isExit) continue;
    const x = t.x + (t.width || 0) / 2 - R.x, y = t.y + (t.height || 0) / 2 - R.y;
    let label = mm.label ?? stripCode(tn.includes("→") ? tn.split("→").pop().trim() : cleanSceneName(to)) ?? "";
    if (map.indoor && to && !mm.icon && !mm.exit) {
      // inside a building every way out is a door on the floor plan: another floor = stairs, the street = the door out
      const toIndoor = isIndoor(to), f = (sc) => Number(String(sc?.name).match(/\b(\d+)F\b/i)?.[1] ?? 1);
      if (!mm.label) label = toIndoor ? (f(to) > f(scene) ? "Stairs up" : f(to) < f(scene) ? "Stairs down" : cleanSceneName(to)) : `Out to the ${cleanSceneName(to)}`;
      places.push({ id: t.id, x, y, icon: toIndoor ? "stairs" : "door", label, shop: false, locked: false, toId: to.id, known: true });
      continue;
    }
    if (isDoor) {
      const icon = mm.icon ?? GLYPH_BY_WORD.find(([re]) => re.test(label) || re.test(to?.name ?? ""))?.[1] ?? null;
      if (!icon && !to) continue; // an unmarked shut door: nothing to show
      const locked = mm.locked ?? (!!icon && !to && /^door\b/i.test(tn));
      places.push({ id: t.id, x, y, icon, label, shop: mm.shop ?? SHOPS.has(icon), locked, toId: to?.id ?? null,
        get known() { return !!icon || (to && visitedHas(to)); } });
    } else {
      const code = to ? sceneCode(to) : null, inTown = !!code && townCodes.has(code);
      const blocked = !to && !/not built/i.test(tn) && !!mm.closed;
      const face = y < map.h * .18 ? "N" : y > map.h * .82 ? "S" : x < map.w / 2 ? "W" : "E";
      const nm = mm.label ?? (to ? cleanSceneName(to) : tn.replace(/^exit\s*(→)?\s*/i, "").replace(/\(.*\)/, "").trim());
      exits.push({ id: t.id, x, y, face, kind: blocked ? "closed" : inTown || (!townCodes.size && to) ? "street" : "region", toId: to?.id ?? null,
        get label() { return this.kind === "street" || mm.signposted || (to && visitedHas(to)) ? nm.replace(/^[A-Z]\d+[A-Za-z0-9-]*\s+/, "") : "Unexplored road"; },
        get note() { return this.kind === "region" && townCodes.size ? "leaves town" : null; } });
    }
  }
  return { places, exits };
}
function visitedHas(scene) { const v = readState().visited; return v.includes(sceneCode(scene) ?? scene.id) || v.includes(scene.id); }

// A room: the scene flag says so, else the painted look, else the map is room-sized (12 squares or less across).
function isIndoor(sc) {
  if (!sc) return false; const f = sc.getFlag?.(MOD, "minimapIndoor"); if (f != null) return !!f;
  const lk = lookOf(sc); if (lk?.interior != null) return !!lk.interior;
  const d = sc.dimensions, sq = d?.size || sc.grid?.size || 100; return Math.max(d?.sceneWidth ?? sc.width, d?.sceneHeight ?? sc.height) / sq <= 12;
}

// ── MAP for a scene (cached per scene + picture) ─────────────────────────────
function mapFor(scene, partyPos) {
  const R = canvas.dimensions?.sceneRect ?? { x: 0, y: 0, width: scene.width, height: scene.height };
  const look = lookOf(scene), { key, art } = artFor(scene, look), sq = scene.grid?.size || canvas.dimensions?.size || 100;
  const id = `${scene.id}|${key}`;
  let m = S.maps.get(scene.id);
  if (m && m.id === id) return m;
  let grid = S.walk.get(scene.id); if (!grid) { grid = walkGrid(scene, R, sq, partyPos ?? { x: R.x + R.width / 2, y: R.y + R.height / 2 }); S.walk.set(scene.id, grid); }
  const free = (x, y) => { const X = Math.floor(x / grid.cs), Y = Math.floor(y / grid.cs); return X >= 0 && Y >= 0 && X < grid.cols && Y < grid.rows && !!grid.free[Y * grid.cols + X]; };
  const indoor = isIndoor(scene);
  m = { id, sceneId: scene.id, name: cleanSceneName(scene) || scene.name, sub: cfg().title ?? "", w: R.width, h: R.height, sq, k: 30 / sq, free, art,
    terrain: [], water: [], trees: [], roofs: [], lights: [], features: [], sight: [], places: [], exits: [], indoor,
    floor: (String(scene.name).match(/\b(\d+)F\b/i)?.[1] ?? (indoor ? "1" : "")) + (indoor ? "F" : ""), R };
  // building footprints that block sight on streets (town builder: flags[MOD].minimap.layout.roofs = [[x,y,w,h]] in scene px)
  const lay = scene.getFlag?.(MOD, "minimap")?.layout;
  if (!indoor && Array.isArray(lay?.roofs)) m.sight = lay.roofs.filter((r) => r?.length === 4).map((r) => [r[0] - R.x, r[1] - R.y, r[2], r[3]]);
  if (grid.open) m.mask = false;
  Object.assign(m, placesAndExits(scene, R, m));
  S.maps.set(scene.id, m); Core.clearCache();
  return m;
}

// ── live things ──────────────────────────────────────────────────────────────
const toMap = (m, x, y) => ({ x: x - m.R.x, y: y - m.R.y });
const centre = (t) => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 });
function partyToken() {
  const pa = partyActor(), toks = canvas.tokens?.placeables ?? [];
  return toks.find((t) => pa && t.document?.actorId === pa.id) ?? toks.find((t) => t.actor?.system?.props?.isParty_boolean === true) ?? null;
}
function blockedSight(from, to) {
  try { const B = CONFIG.Canvas.polygonBackends?.sight; return !!B?.testCollision?.(from, to, { type: "sight", mode: "any" }); } catch { return false; }
}
function metSet() {
  const s = new Set(readState().met);
  for (const mm of globalThis.FU?.Investigation?.state?.()?.meetings ?? []) if (mm?.npcId) s.add(String(mm.npcId));
  return s;
}
function people(m, party) {
  const met = metSet(), hidden = new Set(readState().hidden), out = [];
  for (const t of canvas.tokens?.placeables ?? []) {
    const d = t.document; if (!d || d.hidden) continue; const tag = tokenTag(d); if (!tag) continue;
    const c = centre(t), p = toMap(m, c.x, c.y);
    out.push({ id: tag.npcId, name: d.name, x: p.x, y: p.y, met: met.has(tag.npcId), ambient: false,
      hidden: hidden.has(tag.npcId) || !!d.flags?.[MOD]?.minimapHidden || (party && !m.indoor && blockedSight(party, c)) });
  }
  return out;
}
function monsters(m, party) {
  const brains = new Map((globalThis.FU?.Field?.brains?.() ?? []).map((b) => [b.id, b]));
  const shared = new Map((globalThis.FU?.Field?.symbols?.() ?? []).map((s) => [s.id, s]));
  const groups = globalThis.FU?.Field?.groups ?? {}, out = [];
  for (const t of canvas.tokens?.placeables ?? []) {
    const d = t.document, f = d?.flags?.[MOD]?.fieldMonster; if (!f?.group || d.hidden || d.flags?.[MOD]?.fieldOff) continue;
    const s = shared.get(d.id), b = brains.get(d.id); if (s?.fading) continue;
    const c = centre(t), p = toMap(m, c.x, c.y);
    const alert = s ? !!s.alert : b ? ["notice", "chase", "tired"].includes(b.state) : false;
    out.push({ id: d.id, x: p.x, y: p.y, alert, hidden: !!(s?.hidden || groups[f.group]?.hidden) || (party && !m.indoor && blockedSight(party, c)) });
  }
  return out;
}

// ── the model the UI draws ───────────────────────────────────────────────────
const DIRS = ["Right", "DownRight", "Down", "DownLeft", "Left", "UpLeft", "Up", "UpRight"];
let lastPos = null, lastDir = "Down";
function partyDir(t, c) {
  if (lastPos) { const dx = c.x - lastPos.x, dy = c.y - lastPos.y; if (Math.hypot(dx, dy) > 1.5) lastDir = DIRS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8]; }
  else { try { const v = globalThis.FUCompanion?.api?.spriteFacing?.facingVector?.(t); if (v) lastDir = DIRS[(Math.round(Math.atan2(v.y, v.x) / (Math.PI / 4)) + 8) % 8]; } catch {} }
  lastPos = c; return lastDir;
}
/** null when this scene shows no minimap. */
function model() {
  if (!S.enabled || !canvas?.ready) return null;
  const scene = canvas.scene, mode = modeOf(scene); if (mode === "off") return null;
  const t = partyToken(), c = t ? centre(t) : null;
  if (!c) return null; // no party on this map (a GM looking around): nothing to orient on
  const m = mapFor(scene, c); const party = toMap(m, c.x, c.y);
  const now = performance.now(); S.pings = S.pings.filter((p) => p.sceneId === scene.id && now - p.t0 < Core.TUNE.pingMs);
  const T = globalThis.FU?.Time, ctx = T?.enabled ? T.context() : null;
  let reveal = null;
  if (mode === "explore") { reveal = revealFor(m); if (c) { const v = reveal.ver; Core.revealAt(reveal, party.x, party.y, m.sq); if (reveal.ver !== v) { S.revealDirty.add(scene.id); saveSoon(); } } }
  return { map: m, mode, party: { x: party.x, y: party.y, dir: t ? partyDir(t, c) : "Down" }, people: people(m, c), monsters: monsters(m, c), pings: S.pings,
    period: ctx?.period ?? "afternoon", fog: !!ctx?.fog, reveal, partyOnScreen: c };
}
const revealCache = new Map();
function revealFor(m) {
  let rv = revealCache.get(m.sceneId);
  if (!rv) { rv = Core.makeReveal(m); const saved = b64ToBits(readState().reveal[m.sceneId]); for (let i = 0; i < Math.min(saved.length, rv.bits.length); i++) rv.bits[i] = saved[i]; rv.ver++; revealCache.set(m.sceneId, rv); }
  return rv;
}
function saveSoon() { if (S.saveT) return; S.saveT = setTimeout(() => { S.saveT = 0; for (const id of S.revealDirty) { const rv = revealCache.get(id); if (rv) send({ kind: "reveal", sceneId: id, bits: bitsToB64(rv.bits) }); } S.revealDirty.clear(); }, 5000); }

// ── pings: one click on the area map, everyone at the table sees it ─────────
function ping(x, y) {
  const sceneId = canvas.scene?.id; if (!sceneId) return;
  S.pings.push({ x, y, t0: performance.now(), who: "me", sceneId });
  game.socket.emit(`module.${MOD}`, { type: "fuMinimapPing", sceneId, x, y, userId: game.user.id });
  Hooks.callAll("fu.minimap.ping", { sceneId, x, y, userId: game.user.id, mine: true });
}
function onSocket(msg) {
  if (msg?.type !== "fuMinimapPing" || msg.sceneId !== canvas.scene?.id) return;
  S.pings.push({ x: msg.x, y: msg.y, t0: performance.now(), who: "other", sceneId: msg.sceneId });
  Hooks.callAll("fu.minimap.ping", { ...msg, mine: false });
}

// ── the town graph for the area map (profile config) ─────────────────────────
function graph() {
  const G = cfg().graph; if (!G?.nodes) return null;
  const st = readState(), town = new Set(cfg().town ?? []), here = sceneCode(canvas.scene) ?? S.lastStreet;
  const nameOf = (code) => { const sc = game.scenes.find((s) => sceneCode(s) === code && !isIndoor(s)); return G.names?.[code] ?? (sc ? cleanSceneName(sc) : code); };
  const shown = (code) => town.has(code) || st.visited.includes(code);
  return { title: G.title ?? cfg().title ?? "", here: G.nodes[here] ? here : S.lastStreet,
    nodes: Object.entries(G.nodes).filter(([c]) => shown(c)).map(([code, at]) => ({ code, at, name: nameOf(code), visited: st.visited.includes(code) })),
    edges: (G.edges ?? []).filter(([a, b]) => shown(a) && shown(b)).map(([a, b]) => ({ a, b, walked: st.visited.includes(a) && st.visited.includes(b) })) };
}
/** Floors of the building you're in: interiors linked to this one by doors/stairs, plus this one. */
function floors() {
  const m = S.maps.get(canvas.scene?.id); if (!m?.indoor) return null;
  const seen = new Map(), st = readState(), stack = [canvas.scene];
  while (stack.length) { const s = stack.pop(); if (!s || seen.has(s.id) || seen.size > 8) continue; if (!isIndoor(s)) continue; seen.set(s.id, s);
    for (const t of s.tiles) { const cs = rowsOf(t.flags?.["oni-event-system"]?.eventRows).find((r) => r.type === "changeScene"); const to = cs && findScene(cs.scene); if (to && !seen.has(to.id)) stack.push(to); } }
  const list = [...seen.values()].map((s) => ({ id: s.id, f: (String(s.name).match(/\b(\d+)F\b/i)?.[1] ?? "1") + "F", label: cleanSceneName(s).replace(/\s*\b\d+F\b\s*/i, " ").trim(),
    here: s.id === canvas.scene.id, been: s.id === canvas.scene.id || st.visited.includes(s.id) || st.visited.includes(sceneCode(s) ?? "-"), secret: !!s.flags?.[MOD]?.minimapSecret }))
    .filter((f) => !f.secret || f.been).sort((a, b) => parseInt(b.f) - parseInt(a.f));
  return list.length > 1 ? { building: cleanSceneName(canvas.scene).replace(/\s*\b\d+F\b\s*/i, " ").trim(), list } : null;
}

// ── scene arrival: remember where the party has been ─────────────────────────
function onCanvasReady() {
  S.walk.delete(canvas.scene?.id); S.maps.delete(canvas.scene?.id); lastPos = null;
  const sc = canvas.scene; if (!sc || modeOf(sc) === "off") return;
  const code = sceneCode(sc), id = code ?? sc.id;
  if (!isIndoor(sc) && cfg().graph?.nodes?.[code]) S.lastStreet = code;
  if (game.user.isGM && !readState().visited.includes(id)) send({ kind: "visit", id });
  if (isIndoor(sc) && game.user.isGM && !readState().visited.includes(sc.id)) send({ kind: "visit", id: sc.id });
}

// ── event row: a story beat takes someone off (or back onto) the map ─────────
function registerRow() {
  const R = window.oni?.EventSystem?.EventRegistry; if (!R?.register || !S.enabled) return;
  R.register({
    type: "minimapPerson", label: "Minimap: hide / show person", category: "Story",
    defaultData: { type: "minimapPerson", npcId: "", hide: true },
    summary: (row) => `${row.hide !== false ? "Hide" : "Show"} ${row.npcId || "?"} on the minimap`,
    buildFields: (row, kit) => kit.fields(
      kit.field("NPC id", `<input type="text" class="mm-npc" value="${kit.escapeHTML(row.npcId ?? "")}" placeholder="NPC03_GOLDWYN" />`),
      kit.field("Map", `<select class="mm-hide">${kit.options([["true", "Hide from the map"], ["false", "Show again"]], String(row.hide !== false))}</select>`),
      kit.field("Note", "<span>For story beats: a secret meeting, a disguise, someone gone missing. They stay in the world; only the map stops showing them. Uses the routine npcId on their token.</span>")),
    collectFields: (el, kit) => ({ npcId: kit.own(el, ".mm-npc")?.value?.trim() ?? "", hide: (kit.own(el, ".mm-hide")?.value ?? "true") !== "false" }),
    execute: async (row) => { if (!row.npcId) return { ok: false, type: "minimapPerson", error: "no npc id" }; const r = await send({ kind: "hide", npcId: row.npcId, hide: row.hide !== false }); return r?.ok ? { ok: true, type: "minimapPerson" } : { ok: false, type: "minimapPerson", error: r?.reason ?? "failed" }; },
  });
}

// ── API ─────────────────────────────────────────────────────────────────────
const API = {
  get enabled() { return S.enabled; },
  core: Core, model, modeOf, ping, graph, floors, readState,
  /** Story control from macros: FU.Minimap.hidePerson("NPC03_GOLDWYN", true) */
  hidePerson: (npcId, hide = true) => send({ kind: "hide", npcId, hide }),
  meet: (npcId) => send({ kind: "meet", npcId }),
  forgetReveal: (sceneId = canvas.scene?.id) => { revealCache.delete(sceneId); return send({ kind: "forget", sceneId }); },
  /** Rebuild the current scene's minimap (after editing walls or tiles). */
  refresh: () => { const id = canvas.scene?.id; S.walk.delete(id); S.maps.delete(id); Core.clearCache(); },
};

Hooks.once("init", () => { globalThis.FU = globalThis.FU ?? {}; globalThis.FU.Minimap = API; });
Hooks.once("ready", () => {
  S.enabled = !!globalThis.FU?.GameProfile?.feature?.("minimap");
  if (!S.enabled) return;
  installNet();
  registerHandler(REQ, RES, handle);
  game.socket?.on(`module.${MOD}`, onSocket);
  Hooks.on("canvasReady", onCanvasReady);
  if (canvas?.ready) onCanvasReady();
  // walls, tiles or the scene changed: rebuild this map
  for (const h of ["createWall", "updateWall", "deleteWall", "createTile", "updateTile", "deleteTile"]) Hooks.on(h, (doc) => { if (doc?.parent?.id === canvas.scene?.id) API.refresh(); });
  Hooks.on("updateScene", (sc) => { if (sc.id === canvas.scene?.id) { S.maps.delete(sc.id); Core.clearCache(); } });
  Hooks.on("fuTimeChanged", () => { S.maps.clear(); });
  if (window.oni?.EventSystem?.EventRegistry) registerRow(); else Hooks.once("oniEventSystemReady", registerRow);
  console.log(TAG, "on");
  Hooks.callAll("fuMinimapReady");
});
