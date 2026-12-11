/**
 * Data migration — Suspended Bridge walk-map decoration + party depth (user 12-11).
 * ---------------------------------------------------------------------------
 * Approved mockup r1 (claude.ai/artifact/CC5YeM9kaVUG8UxLtwQSuT), every effect
 * at its default. Scene FafnirCastle_Map014 (flag dragonsGate = "bridge"),
 * art Fafnir_Castle_Bridge.webp; weight map + cloud plate in assets/walk-depth/.
 *
 *  1. Depth: perspective, near line y 1440 x1.9, vanishing line y -770,
 *     strength 1, never below x0.9 -> party ~139 px at the stairs, ~114 mid-bridge,
 *     ~92 at the encounter line, ~73 at the doors (was 73 everywhere).
 *  2. Walk parallax on (far .15 / near .09 = the mockup's 50%), clouds only
 *     (the weight map is rigid everywhere else). Churning mist stays off.
 *  3. Ambience (map-ambience + map-storm): 6 brazier glows, 2 door lamps +
 *     4 rail candles, the cloud sea, storm below, motes rising from the
 *     clouds, brazier sparks.
 *  4. The Gate token (cutscene) is depthExempt: it keeps its own size.
 *  5. Right stair wall moved in (x 520 -> 475 below y 1200) so the bigger
 *     party doesn't stand inside the near brazier pillar.
 *  6. Encounter cutscene: spreadParty gap 64 -> 100 px (spread + gather),
 *     so the bigger members don't overlap when they step out.
 *
 * Idempotent: every part checks the current value first. Foundry V12.
 */

export const key = "2026-12-11-bridge-walk-decor";
export const description = "Suspended Bridge: party depth scaling, walk parallax, braziers, cloud sea, storm below, motes, sparks.";

const M = "fabula-ultima-companion";
const EV = "oni-event-system";
const FLAG = "dragonsGate";
const AMBER = 0xffb46e;

export const DEPTH = Object.freeze({
  depthEnabled: true, depthSort: true, depthNearY: 1440, depthNearScale: 1.9,
  depthHorizonY: -770, depthStrength: 1, depthFarScale: 0.9,
  parallaxEnabled: true, parallaxFar: 0.15, parallaxNear: 0.09,
});

const glow = (x, y, r, alpha) => ({ x, y, r, color: AMBER, flicker: true, alpha });
export const AMBIENCE = Object.freeze({
  glows: [
    glow(45, 1075, 110, 0.42), glow(595, 1125, 110, 0.42), glow(325, 640, 75, 0.42),
    glow(745, 655, 75, 0.42), glow(517, 440, 58, 0.42), glow(812, 455, 58, 0.42),
    glow(668, 262, 48, 0.36), glow(880, 262, 48, 0.36), glow(612, 345, 26, 0.36),
    glow(856, 343, 26, 0.36), glow(432, 340, 22, 0.36), glow(572, 330, 22, 0.36),
  ],
  clouds: { pivot: [512, 1689.6], density: 1, flash: 1.3, layers: [
    { s: 4.4, spin: 0.012, dx: 20, dy: -6, a: 0.6 },
    { s: 2.8, spin: -0.018, dx: -24, dy: -2, a: 0.45 },
    { s: 1.8, spin: 0.026, dx: 32, dy: -10, a: 0.3 },
  ] },
  storm: { mode: "below", every: [7, 16], flash: 0.07, mist: 1.1, volume: 0.22, zones: [
    { x: [880, 1020], y: [650, 1450] }, { x: [0, 260], y: [620, 1000] }, { x: [700, 1000], y: [1250, 1500] },
  ] },
  motes: { count: 60, fromMist: true, ember: 0.2 },
  spores: [{ preset: "ember", points: [[45, 1045], [595, 1095], [325, 620], [745, 635], [517, 428], [812, 442]] }],
});

const OLD_WALL = [520, 1536, 520, 1200];
const NEW_WALL = [475, 1536, 475, 1200];
const LINK_WALL = [475, 1200, 520, 1200];
const GAP_OLD = 64, GAP_NEW = 100;
const same = (a, b) => a.length === b.length && a.every((v, i) => Math.round(v) === b[i]);

/** Every spreadParty row with the old gap, in rows and nested branches. */
function bumpGaps(rows) {
  let n = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== "object") continue;
    if (r.type === "spreadParty" && Number(r.gapPx) === GAP_OLD) { r.gapPx = GAP_NEW; n++; }
    for (const k of Object.keys(r)) if (/Rows$/.test(k) && Array.isArray(r[k])) n += bumpGaps(r[k]);
  }
  return n;
}

export async function migrate(game, log) {
  const out = [];
  const scene = game.scenes.find((s) => s.flags?.[M]?.[FLAG] === "bridge");
  if (!scene) { log?.("bridge scene not found (skipped)"); return { applied: true, summary: "bridge scene not found" }; }

  // 1-3. scene flags
  const g = scene.flags?.[M]?.oniFabula?.general ?? {};
  const depthPatch = {};
  for (const [k, v] of Object.entries(DEPTH)) if (g[k] !== v) depthPatch[`flags.${M}.oniFabula.general.${k}`] = v;
  const amb = scene.flags?.[M]?.ambience;
  const ambPatch = JSON.stringify(amb ?? null) === JSON.stringify(AMBIENCE) ? {} : { [`flags.${M}.ambience`]: foundry.utils.deepClone(AMBIENCE) };
  if (amb && Object.keys(ambPatch).length) await scene.update({ [`flags.${M}.-=ambience`]: null });   // replace, never deep-merge
  const patch = { ...depthPatch, ...ambPatch };
  if (Object.keys(patch).length) { await scene.update(patch); out.push(`scene: ${Object.keys(depthPatch).length} depth/parallax keys, ambience ${Object.keys(ambPatch).length ? "written" : "same"}`); }
  else out.push("scene: already set");

  // 4. Gate token keeps its own size
  const gate = scene.tokens.find((t) => t.flags?.[M]?.[FLAG] === "gate-token");
  if (!gate) out.push("Gate token: not found");
  else if (gate.flags?.[M]?.depthExempt === true) out.push("Gate token: already depthExempt");
  else { await gate.update({ [`flags.${M}.depthExempt`]: true }); out.push(`Gate token ${gate.id}: depthExempt`); }

  // 5. right stair wall
  const old = scene.walls.find((w) => same(w.c, OLD_WALL));
  if (old) { await old.update({ c: NEW_WALL, [`flags.${M}.draftWalls`]: "claude-2026-12-11-bridge" }); out.push(`wall ${old.id}: x 520 -> 475`); }
  else out.push(scene.walls.some((w) => same(w.c, NEW_WALL)) ? "stair wall: already moved" : "stair wall: not found (hand-edited?), left alone");
  if (scene.walls.some((w) => same(w.c, NEW_WALL)) && !scene.walls.some((w) => same(w.c, LINK_WALL))) {
    await scene.createEmbeddedDocuments("Wall", [{ c: LINK_WALL, move: CONST.WALL_SENSE_TYPES.NORMAL, sight: CONST.WALL_SENSE_TYPES.NONE,
      light: CONST.WALL_SENSE_TYPES.NONE, sound: CONST.WALL_SENSE_TYPES.NONE, flags: { [M]: { draftWalls: "claude-2026-12-11-bridge" } } }]);
    out.push("link wall created");
  }

  // 6. encounter step-out gap
  const tile = scene.tiles.find((t) => t.flags?.[M]?.[FLAG] === "encounter");
  const rows = tile ? foundry.utils.deepClone(tile.flags?.[EV]?.eventRows ?? []) : null;
  const n = rows ? bumpGaps(rows) : 0;
  if (!tile) out.push("encounter tile: not found");
  else if (!n) out.push("encounter gap: already set");
  else {
    await tile.update({ [`flags.${EV}.eventRows`]: rows, [`flags.${EV}.eventRowsJsonPreview`]: JSON.stringify(rows).slice(0, 2000) });
    out.push(`encounter gap ${GAP_OLD} -> ${GAP_NEW} on ${n} rows`);
  }

  log?.(out.join(" | "));
  return { applied: true, summary: out.join("; ") };
}
