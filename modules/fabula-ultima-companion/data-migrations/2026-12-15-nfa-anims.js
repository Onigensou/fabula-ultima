/**
 * Migration: 2026-12-15-nfa-anims  (Natural Fantasy Atlas: Invocation plays the approved Invoker takes)
 * ---------------------------------------------------------------------------
 * Approved mockup class-design/nfa-classes/anim (invoker.js, all takes approved 2026-12-15). Animation only, no rule change.
 * Invocation (world master FXRrLrmoHtcMN5s6 + every copy: Blanche, Chiyo, the Invoker class sheet, tokens) played one generated
 * pillar + fire shot for every option. It now plays the take of the picked inv_menu option (scripts/nfa/nfa-anim.js soloSpec):
 *   *_blast → iv_blast · *_hex → iv_hex · breeze / growth → iv_restore (heal) · midnight / midday → iv_restore (cleanse) ·
 *   twister / quicksand / burst / static / frostbite → iv_strike · smoke / thunder / chill → iv_drain ·
 *   whisper / laughter → iv_hex on an ally (the blessing); the wellspring from the option (aero air, geo earth, pyro fire,
 *   electro bolt, hydro ice, moon dark, sun light). Linked Invocation: every target, 90 ms apart.
 * Party-owned: ONLY the animation changes: system.props.animation_script is emptied (the old generated shot) and
 * flags.animSolo = { family: "nfa", move: "invocation", turn: "invocation" }. A copy without the inv_menu row is not the
 * Invoker's skill and is left alone. Updates only, idempotent.
 */
export const key = "2026-12-15-nfa-anims";
export const description = "Invocation plays the approved Invoker takes (Blast / Hex / Restore / Strike / Drain in the picked wellspring) instead of the one fire shot.";

const M = "fabula-ultima-companion";
const NAME = "Invocation";
const SOLO = { family: "nfa", move: "invocation", turn: "invocation" };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !["weapon", "armor", "shield", "accessory", "consumable"].includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const hasMenu = (it) => Object.values(it.system?.props?.effect_table ?? {}).some((r) => r && typeof r === "object" && r.$deleted !== true && String(r.effect_label ?? "").trim() === "inv_menu");

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const it of copies(NAME)) {
    if (!hasMenu(it)) { out.push(`- ${where(it)}: no inv_menu row, left alone`); continue; }
    const upd = {};
    if (String(it.system?.props?.animation_script ?? "").trim()) upd["system.props.animation_script"] = "";
    if (!same(it.flags?.[M]?.animSolo, SOLO)) upd[`flags.${M}.animSolo`] = SOLO;
    const n = Object.keys(upd).length;
    if (!n) continue;
    try { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
  for (const l of out) log(l);
  return out;
}
