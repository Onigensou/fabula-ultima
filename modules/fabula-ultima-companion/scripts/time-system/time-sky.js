// ============================================================================
// Time System — the sky on the map (games with the time system only).
//
// A map opts in with a scene flag:
//   flags.fabula-ultima-companion.sky = "outdoor" | "indoor" | "painted"
// Outdoor maps get Foundry's weather effect for the day's weather (rain,
// storm, snow, fog) and darken through evening and night; indoor maps only
// dim a little at night. Maps without the flag are never touched, so
// Dragonslayer scenes and battle maps keep their own lighting.
// flags.fabula-ultima-companion.skyFogFree = true: the map shows the natural weather under the fog (core.skyContext).
//
// The primary GM writes the scene look (weather + darkness) whenever the clock
// moves, once at load, and when a map's sky flag changes. Global light stays
// on for these maps so a night street is dim, not black.
// ============================================================================

const MOD = "fabula-ultima-companion";
const T = () => globalThis.FU?.Time;
const isPrimary = () => (globalThis.FUCompanion?.isPrimaryGM ? FUCompanion.isPrimaryGM() : game.user.isGM && game.users.activeGM?.id === game.user.id);

export const skyMode = (scene) => {
  const m = String(scene?.flags?.[MOD]?.sky ?? "").trim();
  return m === "outdoor" || m === "indoor" || m === "painted" ? m : null;
};

async function applyScene(scene, ctx) {
  const look = T().core.skyLook(T().core.skyContext(ctx, scene?.flags?.[MOD]?.skyFogFree === true), skyMode(scene),
    { roofed: scene?.flags?.[MOD]?.paintedLook?.interior === true });
  if (!look) return false;
  const env = scene.environment ?? {};
  const change = {};
  if ((scene.weather ?? "") !== look.weatherFx) change.weather = look.weatherFx;
  if (Math.abs((env.darknessLevel ?? 0) - look.darkness) > 0.001) change["environment.darknessLevel"] = look.darkness;
  if (env.globalLight?.enabled !== true) change["environment.globalLight.enabled"] = true;
  if ((env.globalLight?.darkness?.max ?? 0) < 1) change["environment.globalLight.darkness.max"] = 1;
  if (!Object.keys(change).length) return false;
  await scene.update(change, { fuSky: true });
  return true;
}

let busy = false, again = false;
async function apply(why) {
  const Time = T();
  if (!Time?.enabled || !game.user.isGM || !isPrimary()) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    const ctx = Time.context();
    let n = 0;
    for (const scene of game.scenes) if (skyMode(scene) && await applyScene(scene, ctx)) n++;
    if (n) console.log(`[FU.Time] sky: ${n} map(s) updated (${why})`);
  } catch (e) { console.warn("[FU.Time] sky update failed", e); }
  finally { busy = false; if (again) { again = false; apply("queued"); } }
}

Hooks.once("fuTimeReady", () => {
  const Time = T(); if (!Time?.enabled) return;
  Time.applySky = () => apply("manual");
  /** GM: mark a map "outdoor" | "indoor" | null (null = hands off). */
  Time.setSky = async (scene, mode) => {
    if (!game.user.isGM) return false;
    const s = typeof scene === "string" ? (game.scenes.get(scene) ?? game.scenes.getName(scene)) : scene;
    if (!s) return false;
    if (mode === "outdoor" || mode === "indoor" || mode === "painted") await s.update({ [`flags.${MOD}.sky`]: mode });
    else await s.update({ [`flags.${MOD}.-=sky`]: null });
    return true;
  };
  apply("load");
});
Hooks.on("fuTimeChanged", () => apply("time"));
Hooks.on("updateScene", (scene, change, opts) => {
  if (!opts?.fuSky && foundry.utils.hasProperty(change, `flags.${MOD}`)) apply("scene");
});
