/**
 * Migration: 2026-11-30-fey-wanderer-update  (Fey Wanderer: player feedback, user 2026-11-30)
 * ---------------------------------------------------------------------------
 *   Fairy              HP 【5 + level】 → 【40 + ½ level】; takes 50% damage from multi-target attacks.
 *   Fairy's Sacrifice  saves PCs only, one save per scene even if one attack would KO two, works if the
 *                      same attack fells the Fairy (Fairy Presence: damageResolveLast), the heal skips
 *                      creatures that healing hurts (Undead / Zombie).
 *   Fey Regen          10 → 【5 + ¼ level】 (the wearer's level, baked when the effect is applied).
 *   Text               "lowest HP" → "lowest HP %" (what Fey Light always picked).
 *
 * Every copy: world items, each actor's items, the Fairy actor and their effects. The transforms are
 * pure (plain objects), so the save-slot patch shares them. Idempotent.
 */

export const key = "2026-11-30-fey-wanderer-update";
export const description = "Fey Wanderer update: Fairy HP 40 + half level and 50% damage from multi-target attacks, Fairy's Sacrifice fixes, Fey Regen scales.";

const M = "fabula-ultima-companion";
const FAIRY_ID = "FeyWndFairyAct01";
const B = (s) => `<strong>${s}</strong>`;

export const T = { hp: "40 + floor(CHAR_LEVEL / 2)", regen: "5 + floor(CHAR_LEVEL / 4)", multi: "0.5" };
const CALL = `You begin each conflict with the companion ${B("Fairy")}.</p></li>`;
const TOUGH = `<li><p>${B("Fairy")}: has ${B("【40 + ½ your level】")} HP and takes ${B("50%")} damage from multi-target attacks.</p></li>`;
// [old, new, marker that says "already done"]
export const TEXT_SWAPS = [
  [CALL, CALL + TOUGH, TOUGH],
  ["HP to the ally with the lowest HP.", "HP to the ally with the lowest HP %.", null],
  [`: recover ${B("10")} HP at the start of their turn`, `: recover ${B("【5 + ¼ your level】")} HP at the start of their turn`, null],
  [`Once per scene, when an ally would fall to 0 HP, ${B("Fairy")} takes the blow instead. The ally is left at 1 HP, and every ally recovers ${B("【20 + your level】")} HP.`,
    `Once per scene, when a party member would fall to 0 HP, ${B("Fairy")} takes the blow instead, even if the same attack fells it. The target is left at 1 HP, and every non-Undead ally recovers ${B("【20 + your level】")} HP.`, null],
];
export function swapText(s) {
  let out = s;
  for (const [from, to, done] of TEXT_SWAPS) if (out.includes(from) && !(done && out.includes(done))) out = out.split(from).join(to);
  return out;
}

const rowsOf = (t) => Object.entries(t ?? {}).filter(([, r]) => r && !r.$deleted);
const find = (t, label) => rowsOf(t).find(([, r]) => r.effect_label === label)?.[0] ?? null;
const nextKey = (t) => String(Math.max(-1, ...Object.keys(t ?? {}).map(Number).filter(Number.isFinite)) + 1);

// Flat { path: value } for one item's props (paths under system.props).
export function itemPatch(item) {
  const p = item?.system?.props ?? {};
  const out = {};
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (typeof v === "string") { const n = swapText(v); if (n !== v) out[`${path}.${k}`] = n; }
      else if (v && typeof v === "object") walk(v, `${path}.${k}`);
    }
  };
  walk(p, "system.props");
  const et = p.effect_table ?? {}, rt = p.reaction_config_table ?? {};
  const E = "system.props.effect_table", R = "system.props.reaction_config_table";

  // Glimmerwing Robe (Passive): the summon row.
  const call = find(et, "gr_call");
  if (call) {
    const want = JSON.stringify({ max_hp: T.hp, current_hp: T.hp });
    if (et[call].summon_overrides !== want) out[`${E}.${call}.summon_overrides`] = want;
  }
  // Fey Light: half damage from multi-target attacks.
  if (find(et, "fl_heal") && !find(et, "fl_ward")) {
    out[`${E}.${nextKey(et)}`] = { effect_label: "fl_ward", effect_kind: "adjust_damage", damage_stage: "incoming", damage_operation: "multiply", damage_amount: T.multi };
    out[`${R}.${nextKey(rt)}`] = { reaction_trigger: "creature_targeted_by_action", reaction_source: "self", reaction_passive_mode: "force", reaction_effect_ref: "fl_ward",
      condition_formula: "ACTION_TARGET_COUNT >= 2", reaction_resource_filter: "", reaction_cause_filter: "", reaction_max_per_round: "", reaction_requires_weapon_used: false };
  }
  // Fairy's Sacrifice: PCs only.
  const aura = find(et, "fs_aura");
  if (aura && !find(et, "fs_do")) {
    const n = Number(nextKey(et));
    out[`${E}.${aura}.target_ref`] = "fs_who";
    out[`${E}.${n}`] = { effect_label: "fs_who", effect_kind: "targeting", candidate_source: "combat", category: "party", mode: "all", auto_target: "skip",
      exclude_defeated: true, allow_empty: true, skip_when_passive: false, target_filter: "IS_SUMMON == 0 && IS_GUEST == 0" };
    out[`${E}.${n + 1}`] = { effect_label: "fs_do", effect_kind: "chain", chain_steps: "fs_who, fs_aura" };
    for (const [k, r] of rowsOf(rt)) if (r.reaction_effect_ref === "fs_aura") out[`${R}.${k}.reaction_effect_ref`] = "fs_do";
  }
  return out;
}

// Flat { path: value } for one effect (paths under flags); {} when it is not ours or already done.
export function effectPatch(ae) {
  const out = {};
  const et = ae?.flags?.[M]?.reactionConfig?.effect_table;
  const P = `flags.${M}.reactionConfig.effect_table`;
  if (ae?.name === "Fairy's Grace" && et && !find(et, "fg_who")) {
    const save = find(et, "fg_save"), cap = find(et, "fg_cap"), heal = find(et, "fg_heal");
    if (save && cap && heal) {
      out[`${P}.${save}.chain_steps`] = "fg_cap, fg_card, fg_who, fg_heal, fg_fairy, fg_dismiss, fg_clear";
      out[`${P}.${cap}.consume_shared`] = true;
      out[`${P}.${heal}.target_ref`] = "fg_who";
      out[`${P}.${nextKey(et)}`] = { effect_label: "fg_who", effect_kind: "targeting", candidate_source: "combat", category: "party", mode: "all", auto_target: "skip",
        exclude_defeated: true, allow_empty: true, skip_when_passive: false, target_filter: "HEAL_REVERSED == 0" };
    }
  }
  if (ae?.name === "Fey Regen" && et) {
    for (const [k, r] of rowsOf(et)) if (r.effect_kind === "grant" && r.grant_amount === "10") out[`${P}.${k}.grant_amount`] = T.regen;
  }
  if (ae?.name === "Fairy Presence" && ae.flags?.[M]?.damageResolveLast !== true) out[`flags.${M}.damageResolveLast`] = true;
  return out;
}

const FEY = /FeyWnd|Fairy|Fey Regen|Glimmerwing/;

export async function migrate(game, log = () => {}) {
  let items = 0, effects = 0;
  const fixEffects = async (doc) => {
    for (const ae of [...doc.effects]) {
      const up = effectPatch(ae.toObject());
      if (Object.keys(up).length) { await ae.update(up); effects++; }
    }
  };
  for (const it of [...game.items, ...[...game.actors].flatMap((a) => [...a.items])]) {
    const src = it.toObject();
    if (!FEY.test(JSON.stringify(src))) continue;
    const up = itemPatch(src);
    if (Object.keys(up).length) { await it.update(up); items++; }
    await fixEffects(it);
  }
  const fairy = game.actors.get(FAIRY_ID);
  if (fairy) await fixEffects(fairy);
  else log("! Fairy actor missing");
  log(`Fey Wanderer update: ${items} item(s), ${effects} effect(s)`);
  return { applied: true, summary: `${items} item(s), ${effects} effect(s)` };
}
