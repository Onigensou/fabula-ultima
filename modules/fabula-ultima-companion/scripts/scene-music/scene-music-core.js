// ============================================================================
// Scene Music — pure logic (node-testable). Runtime: scene-music.js.
//
// Content (world data): worlds/<world>/content/music.json
//   {
//     "nightPeriods": ["night"],                  // periods that count as "night" (default ["night"])
//     "tracks": {                                 // named track sets
//       "town":     { "day": "The Autumnland Theme", "night": "Town Night (Starry)" },
//       "interior": "Interior (Calm Moment)"
//     },
//     "scenes": {                                 // scene flags locationCode -> a track set name,
//       "T01": "town",                            //   or a PlaylistSound name directly
//       "T01-ITEM": "interior"
//     }
//   }
// A track set is a sound name, or an object keyed by period (morning,
// afternoon, evening, night) and/or "day" / "night"; "default" catches the rest.
// ============================================================================

export const PERIODS = Object.freeze(["morning", "afternoon", "evening", "night"]);

/** The sound name a track set wants at this period, or null. */
export function pickTrack(set, period, nightPeriods = ["night"]) {
  if (set == null) return null;
  if (typeof set === "string") return set.trim() || null;
  if (typeof set !== "object") return null;
  const isNight = nightPeriods.includes(period);
  const v = set[period] ?? (isNight ? set.night : set.day) ?? set.default ?? null;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** The sound name a scene wants: locationCode -> scenes map -> track set -> period. */
export function wantedTrack(content, locationCode, period) {
  const code = String(locationCode ?? "").trim();
  if (!content || !code) return null;
  const entry = content.scenes?.[code];
  if (entry == null) return null;
  const set = typeof entry === "string" && content.tracks && Object.hasOwn(content.tracks, entry) ? content.tracks[entry] : entry;
  const night = Array.isArray(content.nightPeriods) && content.nightPeriods.length ? content.nightPeriods : ["night"];
  return pickTrack(set, period, night);
}

/** Problems in a music.json: unknown periods, empty sets, sounds the world lacks. */
export function lint(content, soundNames = null) {
  const out = [];
  const have = soundNames ? new Set(soundNames) : null;
  const names = new Set();
  for (const [code, entry] of Object.entries(content?.scenes ?? {})) {
    const set = typeof entry === "string" && Object.hasOwn(content.tracks ?? {}, entry) ? content.tracks[entry] : entry;
    for (const p of PERIODS) {
      const n = pickTrack(set, p, content.nightPeriods ?? ["night"]);
      if (!n) out.push(`${code}: no track at ${p}`);
      else names.add(n);
    }
  }
  for (const n of content?.nightPeriods ?? []) if (!PERIODS.includes(n)) out.push(`nightPeriods: unknown period "${n}"`);
  if (have) for (const n of names) if (!have.has(n)) out.push(`sound not in any playlist: "${n}"`);
  return out;
}
