/**
 * Migration: 2026-12-15-tfa-pilot  (Techno Fantasy Atlas: Pilot automated)
 * ---------------------------------------------------------------------------
 * Asked 2026-12-15 (user: Esper / Mutant / Pilot tuning page r1–r6 all approved, "build it end-to-end":
 * https://claude.ai/artifact/GnBjtmzuCSVT1QLV65DRqA). Book text is untouched; only rows, AEs, flags, names and
 * implementation_note are written. Every copy (world, class sheets, actors, unlinked tokens), by name.
 * The runtime lives in scripts/pilot/ (vehicle state = actor flag pilot, mirrored to tfaVehicle for the animations).
 *  - Personal Vehicle: conflict_start → "Board before the Initiative Check?" (pv_start); grants the Board / Leave
 *    Objective options (transfer AE "Pilot Vehicle Actions"). Frame + learned modules are picked in the Garage.
 *  - Objective options (Battle Director / Common): Board (objective action), Leave (free), Call Vehicle
 *    (Compression Tech: 2 IP, Exoskeleton free, +1 FP after an Overload Burst), Stow Vehicle (free), Board a Vehicle
 *    (passengers; offered while a Pilot drives with a free seat).
 *  - Heart in the Engine: turn start while driving → the panel's ask (hie_go). Flexible Configuration: Equipment or
 *    Guard while driving → the panel's swap (fc_go). Strong Grip: check_die_swap to MIG while driving (ask).
 *  - Steel Witch (sw_go), Overload Burst (ob_go: cap the hit at 1 HP, then the burst), Dynamic Synchronization (dsy_go).
 *  - Data fix: "Module: Advance Targeting" → "Module: Advanced Targeting" (book spelling).
 * Updates and creates only, no deletes. Idempotent.
 */
import { ensureCoreActionSkill } from "./_action-skill-author.js";

export const key = "2026-12-15-tfa-pilot";
export const description = "Pilot automated: vehicle Objective options (Board / Leave / Call / Stow / Board a Vehicle), Personal Vehicle battle-start boarding, Heart in the Engine, Flexible Configuration, Strong Grip, Steel Witch, Overload Burst, Dynamic Synchronization; Advanced Targeting renamed.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const normChanges = (list) => (list ?? []).map((c) => [String(c.key ?? ""), Number(c.mode ?? 0), String(c.value ?? ""), Number(c.priority ?? 0)]);
const GEAR = ["weapon", "armor", "shield", "accessory", "consumable"];

function copies(name) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return out.filter((i) => !GEAR.includes(String(i.system?.props?.item_type ?? "").toLowerCase()) && !i.flags?.[M]?.coreAction);
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
function upsertRows(item, field, keyField, rows, upd) {
  const t = item.system?.props?.[field] ?? {};
  const live = Object.keys(t).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = live.find((x) => String(t[x]?.[keyField] ?? "").trim() === row[keyField]);
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
async function syncAes(it, aes) {
  const create = [];
  let n = 0;
  for (const ae of aes ?? []) {
    const have = it.effects.find((e) => e.name === ae.name);
    if (!have) { create.push({ name: ae.name, img: ae.img ?? it.img ?? null, changes: ae.changes, transfer: ae.transfer, disabled: false, flags: ae.flags }); continue; }
    const u = {};
    if (!same(normChanges(have.changes), normChanges(ae.changes))) u.changes = ae.changes;
    if (have.transfer !== ae.transfer) u.transfer = ae.transfer;
    for (const [k, v] of Object.entries(ae.flags?.[M] ?? {})) if (!same(have.flags?.[M]?.[k], v)) u[`flags.${M}.${k}`] = v;
    if (Object.keys(u).length) { await have.update(u); n++; }
  }
  if (create.length) { await it.createEmbeddedDocuments("ActiveEffect", create); n += create.length; }
  return n;
}

const DRIVING = "AE_COUNT_DRIVING > 0";
const grantAe = (name, value) => ({ name, img: "icons/svg/wing.svg", transfer: true, changes: [{ key: "grant_objective", mode: 0, value, priority: 0 }],
  flags: { [M]: { hidden: true, category: "marker" } } });

export const SPEC = {
  "Personal Vehicle": {
    props: { isReaction: true, implementation_note: "Automated: your vehicle (frame, name, colour, look, modules) is set up on the Party Menu's Garage page. In battle: Board is an Objective action (asked once before the Initiative Check if the vehicle is here), Leave is free on your turn. While you drive, the weapon modules take your hands and the armor module your armor slot." },
    reactions: [{ reaction_effect_ref: "pv_start", reaction_trigger: "conflict_start", reaction_passive_mode: "force", reaction_source: "self" }],
    effects: [{ effect_label: "pv_start", effect_kind: "pilot_battle_start" }],
    aes: [grantAe("Pilot Vehicle Actions", "pilot_board, pilot_leave")],
  },
  "Compression Tech": {
    props: { implementation_note: "Automated: Stow Vehicle (free, nobody aboard) and Call Vehicle (an action, 2 IP, free with an Exoskeleton; you're aboard at once) are Objective options." },
    aes: [grantAe("Compression Tech Actions", "pilot_stow")],
  },
  "Heart in the Engine": {
    props: { isReaction: true, implementation_note: "Automated: at the start of your turn while driving, the vehicle panel asks (10 MP, free with a Steed): Overdrive (next damage this turn +SL×2), Brace (next damage taken before your next turn −SL×2, before Affinities) or Purge (slow or weak)." },
    reactions: [{ reaction_effect_ref: "hie_go", reaction_trigger: "turn_start", reaction_passive_mode: "force", reaction_source: "self", condition_formula: DRIVING }],
    effects: [{ effect_label: "hie_go", effect_kind: "pilot_heart" }],
  },
  "Flexible Configuration": {
    props: { isReaction: true, implementation_note: "Automated: when you perform the Equipment or Guard action while driving, the vehicle panel opens its swap: up to SL modules off, then as many or fewer on. Every drop is checked against the vehicle rules." },
    reactions: [{ reaction_effect_ref: "fc_go", reaction_trigger: "creature_performs_action", reaction_passive_mode: "force", reaction_source: "self",
      reaction_action_kind: "Equipment,Guard", condition_formula: DRIVING }],
    effects: [{ effect_label: "fc_go", effect_kind: "pilot_flex" }],
  },
  "Strong Grip": {
    props: { implementation_note: "Automated: while driving, your Accuracy Checks offer to roll Might in place of one Attribute (not on spells)." },
    effects: [{ effect_label: "sg_swap", effect_kind: "check_die_swap", swap_mode: "ask", swap_to_attribute: "MIG", condition_formula: `${DRIVING} && ACTION_IS_SPELL == 0` }],
  },
  "Steel Witch": {
    props: { isReaction: true, implementation_note: "Automated: after the first spell of your turn while driving, you're asked: swap one module, the next damaging spell this scene +5, or the next healing spell this scene +10 HP to each creature." },
    reactions: [{ reaction_effect_ref: "sw_go", reaction_trigger: "creature_completes_spell", reaction_passive_mode: "force", reaction_source: "self",
      condition_formula: `${DRIVING} && AE_COUNT_STEEL_WITCH_USED == 0` }],
    effects: [{ effect_label: "sw_go", effect_kind: "pilot_witch" }],
  },
  "Overload Burst": {
    props: { isReaction: true, implementation_note: "Automated: the first time in a scene a hit would drop you to 0 HP while driving, you're asked. Yes: 1 HP, everyone leaves the vehicle, it disappears, and one creature you pick suffers damage equal to your Crisis score (the type set on the Garage page). Your next Call Vehicle costs 1 more Fabula Point." },
    reactions: [{ reaction_effect_ref: "ob_go", reaction_trigger: "creature_takes_damage", reaction_passive_mode: "ask", reaction_source: "self",
      reaction_resource_filter: "hp", condition_formula: `${DRIVING} && AE_COUNT_OVERLOAD_SPENT == 0 && INCOMING_DAMAGE >= CUR_HP && CUR_HP > 0` }],
    effects: [
      { effect_label: "ob_go", effect_kind: "chain", chain_steps: "ob_cap, ob_burst", menu_label: "Overload Burst", menu_description: "Stay at 1 HP: eject, the vehicle disappears, Crisis-score damage to one creature." },
      { effect_label: "ob_cap", effect_kind: "adjust_damage", damage_stage: "incoming", damage_operation: "cap", damage_amount: "CUR_HP - 1" },
      { effect_label: "ob_burst", effect_kind: "pilot_overload" },
    ],
  },
  "Dynamic Synchronization": {
    props: { isReaction: true, implementation_note: "Automated: at the start of your turn while driving, you may synchronize with a PC who drives their own vehicle or rides yours. Both deal extra damage equal to your two Bond strengths, and at the end of your turn they may act right after you. Ends when either leaves a vehicle, syncs with someone else, or the conflict ends." },
    reactions: [{ reaction_effect_ref: "dsy_go", reaction_trigger: "turn_start", reaction_passive_mode: "force", reaction_source: "self", condition_formula: DRIVING }],
    effects: [{ effect_label: "dsy_go", effect_kind: "pilot_sync" }],
  },
};

// ── Objective options (Battle Director / Common), grant-only
const OPT = (coreAction, name, img, root, kind, { free = false, gate = "", reason = "", text }) => ({
  coreAction, name, img, flags: { objectiveScope: "none", ...(gate ? { objectiveGate: gate, objectiveGateReason: reason } : {}) },
  props: { skill_type: "Active", isCheck: false, isReaction: false, skill_target: "Self", skill_free_action: free, cost: "", max_level: "1",
    on_activate_effect_ref: root, description: text, effect_table: { 0: { effect_label: root, effect_kind: kind, target_ref: "self" } } },
  activeEffects: [],
});
export const OPTIONS = [
  OPT("objective:pilot_board", "Board", "icons/svg/door-exit.svg", "pi_board", "pilot_board", { gate: "AE_COUNT_DRIVING == 0 && AE_COUNT_VEHICLE_STOWED == 0", reason: "Already aboard, or the vehicle is stowed",
    text: "<p>Enter your personal vehicle. Its weapon modules take your hand slots and its armor module your armor slot until you leave.</p>" }),
  OPT("objective:pilot_leave", "Leave Vehicle", "icons/svg/door-exit.svg", "pi_leave", "pilot_leave", { free: true, gate: "AE_COUNT_DRIVING > 0 || AE_COUNT_ABOARD > 0", reason: "Not aboard a vehicle",
    text: "<p>Leave the vehicle. <strong>Free</strong>: you still take your action this turn. Your own weapons and armor come back.</p>" }),
  OPT("objective:pilot_call", "Call Vehicle", "icons/svg/upgrade.svg", "pi_call", "pilot_call", { text: "<p>Compression Tech: your vehicle appears near you and you enter it for free. 2 Inventory Points (none with an Exoskeleton); 1 Fabula Point more after an Overload Burst.</p>" }),
  OPT("objective:pilot_stow", "Stow Vehicle", "icons/svg/downgrade.svg", "pi_stow", "pilot_stow", { free: true, gate: "AE_COUNT_DRIVING == 0 && AE_COUNT_VEHICLE_STOWED == 0", reason: "Leave it first, or it is already stowed",
    text: "<p>Compression Tech: with nobody aboard, your vehicle safely disappears. <strong>Free</strong>.</p>" }),
  OPT("objective:pilot_ride", "Board a Vehicle", "icons/svg/door-exit.svg", "pi_ride", "pilot_ride", { text: "<p>Board an ally's personal vehicle that has a free seat. Only its Pilot drives it.</p>" }),
];

async function renameTargeting(out) {
  const list = [...game.items].filter((i) => i.name === "Module: Advance Targeting");
  for (const a of game.actors) list.push(...a.items.filter((i) => i.name === "Module: Advance Targeting"));
  for (const it of list) {
    try {
      const upd = { name: "Module: Advanced Targeting" };
      if (it.system?.props?.name === "Module: Advance Targeting") upd["system.props.name"] = "Module: Advanced Targeting";
      await it.update(upd); out.push(`~ ${where(it)}: renamed`);
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
  }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await renameTargeting(out);
  for (const o of OPTIONS) {
    try { const r = await ensureCoreActionSkill(game, o, log); if (r.created || r.touched) out.push(`~ Common / ${o.name}: ${r.created ? "created" : "updated"}`); }
    catch (e) { out.push(`! Common / ${o.name}: ${e.message}`); }
  }
  for (const [name, s] of Object.entries(SPEC)) {
    const list = copies(name);
    if (!list.length) { out.push(`! ${name}: not in the world`); continue; }
    for (const it of list) {
      const upd = {};
      for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
      if (s.reactions) upsertRows(it, "reaction_config_table", "reaction_effect_ref", s.reactions, upd);
      if (s.effects) upsertRows(it, "effect_table", "effect_label", s.effects, upd);
      try {
        let n = Object.keys(upd).length;
        if (n) await it.update(upd);
        n += await syncAes(it, s.aes);
        if (n) out.push(`~ ${where(it)}: ${n} change(s)`);
      } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    }
  }
  for (const l of out) log(l);
  return out;
}
