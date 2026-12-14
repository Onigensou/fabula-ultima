/**
 * Chanter — Theme Song music (decision ch-bgm: an optional track, set on the Songbook page, takes over the battle music
 * while the theme plays; the battle music returns when it ends). GM-side (Foundry syncs playlist playback to everyone).
 * The track is a PlaylistSound name (any playlist). What was playing is remembered on the theme's AE so any GM can
 * restore it.
 */
import { NS, THEME_AE } from "./chanter-rules.js";

const TAG = "[FU Chanter]";
const FADE = 1500;

function findSound(name) {
  const n = String(name ?? "").trim().toLowerCase();
  if (!n) return null;
  for (const pl of game.playlists ?? []) {
    const s = pl.sounds.find((x) => String(x.name ?? "").trim().toLowerCase() === n);
    if (s) return { pl, s };
  }
  return null;
}
const playingNow = () => {
  const out = [];
  for (const pl of game.playlists ?? []) for (const s of pl.sounds) if (s.playing) out.push({ pl: pl.id, s: s.id });
  return out;
};

/** The theme's AE was just created: swap the music. */
export async function themeStarted(actor, theme) {
  if (!game.user?.isGM) return;
  const hit = findSound(theme?.track);
  if (!hit) { if (theme?.track) console.warn(TAG, `theme track "${theme.track}" not found in any playlist`); return; }
  const before = playingNow();
  const ae = actor.effects.find((e) => e.name === THEME_AE);
  if (ae) await ae.setFlag(NS, "chanterThemeRestore", before);
  for (const p of before) {
    const pl = game.playlists.get(p.pl); const s = pl?.sounds.get(p.s);
    if (s && !(p.pl === hit.pl.id && p.s === hit.s.id)) await pl.stopSound(s).catch(() => {});
  }
  if (!hit.s.playing) await hit.s.update({ playing: true, fade: FADE }).catch(() => hit.pl.playSound(hit.s));
  console.log(TAG, `theme music: ${hit.s.name}`);
}

/** The theme's AE is gone: back to what played before (only while the battle is still on). */
export async function themeEnded(effect) {
  if (!game.user?.isGM) return;
  const track = effect?.flags?.[NS]?.chanterThemeTrack;
  const hit = findSound(track);
  if (hit?.s?.playing) await hit.pl.stopSound(hit.s).catch(() => {});
  if (!game.combat?.started) return;
  for (const p of effect?.flags?.[NS]?.chanterThemeRestore ?? []) {
    const pl = game.playlists.get(p.pl); const s = pl?.sounds.get(p.s);
    if (s && !s.playing) await s.update({ playing: true, fade: FADE }).catch(() => pl.playSound(s));
  }
}
