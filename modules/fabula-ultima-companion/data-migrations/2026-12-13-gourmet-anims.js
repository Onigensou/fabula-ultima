/**
 * Migration: 2026-12-13-gourmet-anims  (Gourmet's battle animations)
 * ---------------------------------------------------------------------------
 * The approved mockup moves (tuning artifact KiUswckd5S1Z7wLcCH1Jct, anims round r3, all 6 approved 2026-12-13) run in the
 * game through tools/move-engine: the SAME move file the page runs (moves/gourmet/moves.js) + moves/gourmet/game.js.
 * ONE script on Cooking; the plan picks the take (Serve, Made with Love, All You Can Eat, Specialty of the House, and a
 * Strike / Knife and Fork split into Cooking's cooking half and the free attack's hit half).
 *   - animation_script = the script; timing "resolve" (the turn's ANIMATION state skips it: the chain's gourmet_anim
 *     step plays it after the Pantry is paid, with the plan as the variant and the served creatures as targets)
 *   - the chain: ck_anim (gourmet_anim) before ck_serve; ck_strike / ck_knife free_anim_ref "self#{ck_anim_hit}"
 *     (rows from 2026-12-13-gourmet-wave1 COOKING_ROWS, written whole when ck_anim is missing)
 * Clips: Forge Animation/pixelfx/pxfx_gm_* (+ dark_eruption, bb_slash). Every copy of Cooking: the world item, actor items
 * (class sheet, party), unlinked tokens' own copies. A script field is only written when empty or an older build. Idempotent.
 */
import * as S from "./_gourmet-anims.js";
import { COOKING_ROWS } from "./2026-12-13-gourmet-wave1.js";

export const key = "2026-12-13-gourmet-anims";
export const description = "Gourmet: the approved battle animations (cooking, serving, Made with Love, All You Can Eat, Specialty of the House, Strike) on Cooking.";

const M = "fabula-ultima-companion";
const COOKING_ID = "0Vih9E0FXoykGEf7";
const NAME = "Cooking";
const rows = (it) => Object.values(it.system?.props?.effect_table ?? {});
const isOurs = (it) => rows(it).some((r) => r?.effect_label === "ck_go");
const replaceable = (s, it) => { const t = String(s ?? "").replace(/<[^>]*>/g, "").trim();
  return !t || (/move-engine "gm_play"/.test(t) && !!it.getFlag?.(M, "moveEngine")); };

function copies() {
  const out = [], w = game.items.get(COOKING_ID);
  if (w) out.push(["world item " + w.id, w]);
  const scan = (items, who) => { for (const it of items) if (it.name === NAME && (it.system?.uniqueId === COOKING_ID || !it.system?.uniqueId)) out.push([who, it]); };
  for (const a of game.actors) scan(a.items, `${a.name} (${a.id})`);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) {
    const own = new Set((t.delta?.items ?? []).map((d) => d.id ?? d._id));
    scan(t.actor.items.filter((i) => own.has(i.id)), `${t.actor.name} (token ${t.id})`);
  }
  return out;
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const [who, it] of copies()) {
    if (!isOurs(it)) { out.push(`= ${who}: no Kitchen chain yet (wave 1 runs first), left`); continue; }
    const p = it.system?.props ?? {}, upd = {};
    // the chain: ck_anim + the free attacks' animation (an item chained before this step)
    if (!rows(it).some((r) => r?.effect_label === "ck_anim")) {
      const old = p.effect_table && typeof p.effect_table === "object" ? p.effect_table : {};
      for (const k of Object.keys(old)) if (Number(k) >= COOKING_ROWS.length) upd[`system.props.effect_table.-=${k}`] = null;
      COOKING_ROWS.forEach((r, i) => { upd[`system.props.effect_table.${i}`] = r; });
    }
    const scriptOk = p.animation_script === S.GOURMET_SCRIPT && it.getFlag(M, "moveEngine") === S.ENGINE_VERSION;
    if (!scriptOk) {
      if (!replaceable(p.animation_script, it)) out.push(`= ${who}: has its own script, left`);
      else { upd["system.props.animation_script"] = S.GOURMET_SCRIPT; upd[`flags.${M}.moveEngine`] = S.ENGINE_VERSION; }
    }
    if ((p.animation_damage_timing_options ?? "default") !== "resolve") upd["system.props.animation_damage_timing_options"] = "resolve";
    if (!Object.keys(upd).length) continue;
    await it.update(upd);
    out.push(`~ ${who}: ${upd["system.props.animation_script"] ? "animation" : ""}${upd["system.props.effect_table.0"] ? " + chain" : ""}`.trim());
  }
  if (!out.length) out.push("= Gourmet animations already set (or Cooking not in this world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
