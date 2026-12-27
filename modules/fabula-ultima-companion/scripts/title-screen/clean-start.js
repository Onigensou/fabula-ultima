// ============================================================================
// Clean start: New Game resets the world's story state from a baked file.
//
// The world as built is a fresh campaign. Play (and testing) leaves state
// behind: story switches, event memory, the clock, quests, leads, the minimap,
// key items, and tokens / tiles / doors that events showed, hid, moved or
// opened. New Game (title-newgame.js) applies this file under its white
// curtain, so every new game starts from the world as it was built.
//
//   File:  worlds/<world>/content/clean-start.json
//   Bake:  FU.CleanStart.bake()   primary GM, on a freshly built world (the
//          build procedure runs it after every real-world build: the file
//          names tokens by id, and builders re-create some with new ids)
//   Apply: FU.CleanStart.apply()  primary GM; New Game calls it
//   Look:  FU.CleanStart.plan()   what apply would change, without writing
//
// What a clean start resets:
//   - party (DB) actor: every story switch gone (as before any event ran), the
//     variables, event memory, and the story flags below; the baked story props
//     (key items, inventory lists, zenit, guests); in a game whose party names
//     itself, the name it had before the first renaming, tokens included;
//   - the clock: Day 1, first period (the time system's own reset);
//   - every scene: token hidden / position / picture, tile hidden / alpha /
//     picture, door states, the background picture, as baked.
// Not touched: routine NPCs (the routines place them from the reset switches
// and clock), field monsters (their own system), party and hero tokens, party
// members' sheets (the M3 lobby owns characters), save slots.
// Anything the file names that no longer exists is skipped and counted;
// anything new since the bake is left as it is. apply() reports both, so a
// stale file shows up instead of breaking the world.
// ============================================================================

const MOD = "fabula-ultima-companion";
const TAG = "[CleanStart]";
export const FILE_NAME = "clean-start.json";
export const VERSION = 1;

/** Party actor system.props a new game starts from (the baked values). */
export const STORY_PROPS = [
  "global_variable_table", "key_list", "inventory_list", "consumable_list", "weapon_list",
  "material_list", "recipe_list", "zenit", "total_zenit", "guest_table", "current_dungeon",
  "itemContainer2", "itemContainer3", "itemContainer4",
];
/** Party actor flags a new game drops (each system starts empty without its flag). */
export const STORY_FLAGS = ["quests", "investigation", "minimap", "fieldTutorialSeen", "fieldMonsters", "eventState"];

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Tokens a clean start leaves alone: routine NPCs, field monsters, party / hero tokens. Plain, for the tests. */
export function skipToken(tok, skipActorIds = []) {
  const f = tok?.flags?.[MOD] ?? {};
  if (f.routine?.npcId || tok?._routine) return "routine";
  if (f.fieldMonster) return "field";
  if (tok?.actorId && skipActorIds.includes(tok.actorId)) return "party";
  return null;
}

const tokenState = (t) => ({ hidden: !!t.hidden, x: t.x, y: t.y, src: t.texture?.src ?? null, scaleX: t.texture?.scaleX ?? 1 });
const tileState = (t) => ({ hidden: !!t.hidden, alpha: t.alpha ?? 1, src: t.texture?.src ?? null });

/**
 * The file, from plain data. Plain, for the tests.
 * props: the party actor's system.props; scenes: [{ id, name, background:{src}, tokens:[], tiles:[], walls:[] }].
 */
export function bakeFrom({ props = {}, scenes = [], world = "", at = "", skipActorIds = [] } = {}) {
  const out = { version: VERSION, world, bakedAt: at, props: {}, scenes: {} };
  for (const k of STORY_PROPS) if (k in props) out.props[k] = clone(props[k]);
  for (const s of scenes) {
    const row = { name: s.name, bg: s.background?.src ?? null, tokens: {}, tiles: {}, doors: {} };
    for (const t of s.tokens ?? []) if (!skipToken(t, skipActorIds)) row.tokens[t.id ?? t._id] = tokenState(t);
    for (const t of s.tiles ?? []) row.tiles[t.id ?? t._id] = tileState(t);
    for (const w of s.walls ?? []) if (w.door > 0) row.doors[w.id ?? w._id] = w.ds ?? 0;
    out.scenes[s.id ?? s._id] = row;
  }
  return out;
}

/**
 * What applying the file to the live world changes. Plain, for the tests.
 * Returns { props, scenes: [{ id, name, bg?, tokens:[upd], tiles:[upd], walls:[upd] }], missing, changed }.
 */
export function planApply(file, { props = {}, scenes = [], skipActorIds = [] } = {}) {
  const missing = { scenes: 0, tokens: 0, tiles: 0, doors: 0 };
  const changed = { props: 0, tokens: 0, tiles: 0, doors: 0, backgrounds: 0 };
  const plan = { props: {}, scenes: [], missing, changed };
  if (!file || file.version !== VERSION) return { ...plan, error: "no usable clean-start file" };

  for (const [k, v] of Object.entries(file.props ?? {})) {
    if (k === "global_variable_table") continue;   // through GameState.restore
    if (!same(props[k], v)) { plan.props[k] = clone(v); changed.props++; }
  }

  const live = new Map(scenes.map((s) => [s.id ?? s._id, s]));
  for (const [sid, want] of Object.entries(file.scenes ?? {})) {
    const s = live.get(sid);
    if (!s) { missing.scenes++; continue; }
    const row = { id: sid, name: s.name, tokens: [], tiles: [], walls: [] };
    if (want.bg && (s.background?.src ?? null) !== want.bg) { row.bg = want.bg; changed.backgrounds++; }
    const toks = new Map((s.tokens ?? []).map((t) => [t.id ?? t._id, t]));
    for (const [id, w] of Object.entries(want.tokens ?? {})) {
      const t = toks.get(id);
      if (!t) { missing.tokens++; continue; }
      if (skipToken(t, skipActorIds)) continue;
      const u = { _id: id };
      if (!!t.hidden !== w.hidden) u.hidden = w.hidden;
      if (t.x !== w.x) u.x = w.x;
      if (t.y !== w.y) u.y = w.y;
      if (w.src && (t.texture?.src ?? null) !== w.src) u["texture.src"] = w.src;
      if ((t.texture?.scaleX ?? 1) !== w.scaleX) u["texture.scaleX"] = w.scaleX;
      if (Object.keys(u).length > 1) { row.tokens.push(u); changed.tokens++; }
    }
    const tiles = new Map((s.tiles ?? []).map((t) => [t.id ?? t._id, t]));
    for (const [id, w] of Object.entries(want.tiles ?? {})) {
      const t = tiles.get(id);
      if (!t) { missing.tiles++; continue; }
      const u = { _id: id };
      if (!!t.hidden !== w.hidden) u.hidden = w.hidden;
      if ((t.alpha ?? 1) !== w.alpha) u.alpha = w.alpha;
      if (w.src && (t.texture?.src ?? null) !== w.src) u["texture.src"] = w.src;
      if (Object.keys(u).length > 1) { row.tiles.push(u); changed.tiles++; }
    }
    const walls = new Map((s.walls ?? []).map((w) => [w.id ?? w._id, w]));
    for (const [id, ds] of Object.entries(want.doors ?? {})) {
      const w = walls.get(id);
      if (!w) { missing.doors++; continue; }
      if ((w.ds ?? 0) !== ds) { row.walls.push({ _id: id, ds }); changed.doors++; }
    }
    if (row.bg || row.tokens.length || row.tiles.length || row.walls.length) plan.scenes.push(row);
  }
  return plan;
}

// ── runtime (Foundry) ────────────────────────────────────────────────────────
const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user?.isGM && game.users.activeGM?.id === game.user.id);
const GS = () => globalThis.window?.oni?.EventSystem?.GameState ?? globalThis.window?.oni?.GameState ?? null;
const partyActor = () => GS()?.partyActor?.() ?? null;
const fileUrl = () => `worlds/${game.world.id}/content/${FILE_NAME}`;

/** Actors whose tokens are the party itself: the party actor and its members. */
function partyActorIds() {
  const pa = partyActor();
  if (!pa) return [];
  const ids = new Set([pa.id]);
  const props = pa.system?.props ?? {};
  for (const [k, v] of Object.entries(props)) {
    if (!/^(party_member_|bench_member_|member_id_|bench_id_)\d+$/.test(k) || !v) continue;
    const raw = String(v).replace(/^Actor\./, "");
    if (game.actors.get(raw)) ids.add(raw);
  }
  for (const a of game.actors) if (a.hasPlayerOwner && a.type === "character") ids.add(a.id);
  return [...ids];
}

const liveScenes = () => game.scenes.map((s) => ({
  id: s.id, name: s.name, background: { src: s.background?.src ?? null },
  tokens: s.tokens.map((t) => ({ ...t.toObject(), id: t.id, _routine: !!t.actor?.flags?.[MOD]?.routine?.npcId })),
  tiles: s.tiles.map((t) => t.toObject()).map((t) => ({ ...t, id: t._id })),
  walls: s.walls.map((w) => ({ id: w.id, door: w.door, ds: w.ds })),
}));

async function readFile() {
  try {
    const r = await fetch(`${fileUrl()}?v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

/** Write the file from the world as it stands now. Primary GM, on a freshly built world. */
async function bake({ write = true } = {}) {
  if (!isPrimary()) return { ok: false, reason: "primary GM only" };
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no party actor" };
  const file = bakeFrom({ props: pa.system?.props ?? {}, scenes: liveScenes(), world: game.world.id, at: new Date().toISOString(), skipActorIds: partyActorIds() });
  const counts = { scenes: Object.keys(file.scenes).length, tokens: 0, tiles: 0, doors: 0 };
  for (const s of Object.values(file.scenes)) { counts.tokens += Object.keys(s.tokens).length; counts.tiles += Object.keys(s.tiles).length; counts.doors += Object.keys(s.doors).length; }
  if (write) {
    const blob = new File([JSON.stringify(file, null, 1)], FILE_NAME, { type: "application/json" });
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
    await FP.upload("data", `worlds/${game.world.id}/content`, blob, {}, { notify: false });
  }
  console.log(TAG, "baked", counts);
  return { ok: true, counts, file: write ? undefined : file };
}

async function plan() {
  const file = await readFile();
  const pa = partyActor();
  return planApply(file, { props: pa?.system?.props ?? {}, scenes: liveScenes(), skipActorIds: partyActorIds() });
}

/** Reset the world's story state from the file. Primary GM. */
async function apply() {
  if (!isPrimary()) return { ok: false, reason: "primary GM only" };
  const file = await readFile();
  if (!file) return { ok: false, reason: "noFile" };
  const pa = partyActor();
  if (!pa) return { ok: false, reason: "no party actor" };
  const p = planApply(file, { props: pa.system?.props ?? {}, scenes: liveScenes(), skipActorIds: partyActorIds() });
  if (p.error) return { ok: false, reason: p.error };

  // 1. Switches, variables, event memory: as before any event ran.
  await GS().restore({ partyActorId: pa.id, switches: {}, variables: clone(file.props?.global_variable_table) ?? {}, memory: {} });
  // 2. Story props back to the baked values; story flags dropped.
  const upd = {};
  for (const [k, v] of Object.entries(p.props)) upd[`system.props.${k}`] = v;
  for (const f of STORY_FLAGS) if (f !== "eventState" && pa.flags?.[MOD]?.[f] !== undefined) upd[`flags.${MOD}.-=${f}`] = null;
  if (Object.keys(upd).length) await pa.update(upd);
  // The party is called what it was called before it named itself.
  await GS().resetPartyName?.(pa);
  // 3. The clock.
  try { if (globalThis.FU?.Time?.enabled) await FU.Time.request("reset"); } catch (e) { console.warn(TAG, "clock reset failed", e); }
  // 4. Scenes.
  for (const row of p.scenes) {
    const s = game.scenes.get(row.id);
    if (!s) continue;
    if (row.tokens.length) await s.updateEmbeddedDocuments("Token", row.tokens, { animate: false, fuCleanStart: true });
    if (row.tiles.length) await s.updateEmbeddedDocuments("Tile", row.tiles, { fuCleanStart: true });
    if (row.walls.length) await s.updateEmbeddedDocuments("Wall", row.walls, { fuCleanStart: true });
    if (row.bg) await s.update({ "background.src": row.bg }, { fuCleanStart: true });
  }
  // 5. Routine NPCs follow the reset clock and switches.
  try { await FU.Time?.applyRoutines?.("clean start"); } catch (e) { console.warn(TAG, "routines failed", e); }
  Hooks.callAll("fuCleanStart", { changed: p.changed, missing: p.missing });
  const stale = Object.values(p.missing).some((n) => n > 0);
  console.log(TAG, "applied", p.changed, stale ? { missing: p.missing } : "");
  return { ok: true, changed: p.changed, missing: p.missing, stale, bakedAt: file.bakedAt };
}

if (globalThis.Hooks) {
  Hooks.once("init", () => {
    globalThis.FU ??= {};
    FU.CleanStart = { bake, apply, plan, has: async () => !!(await readFile()), _test: { bakeFrom, planApply, skipToken } };
  });
}
