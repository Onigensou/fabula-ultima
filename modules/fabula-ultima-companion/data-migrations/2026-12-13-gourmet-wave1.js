/**
 * Migration: 2026-12-13-gourmet-wave1  (Gourmet class: battle Cooking + its status templates + the IP benefit)
 * ---------------------------------------------------------------------------
 * Natural Fantasy Atlas, Gourmet. Plan + tuning page r2 approved by the user 2026-12-13
 * (https://claude.ai/artifact/KiUswckd5S1Z7wLcCH1Jct).
 *   1. Status templates in the hub containers, used by the dish effects (gourmet-cook.js TEMPLATE):
 *        Debuff: Marinated (Air/Bolt/Earth/Fire/Ice/Poison)  takes 5 extra damage of that type
 *        Buff:   Seasoned (…)  all damage dealt becomes that type · Resist (…)  Resistance to that type
 *      (No Guard / No Spell / No Skill / taunt reuse Stagger / Silence / Paralyzed / Provoked.)
 *   2. Cooking, every copy: Self target, the Kitchen chain (pre_activate = on_activate = ck_go).
 *   3. The Gourmet class sheet: the +2 IP benefit (benefit_dropdown "ip_benefit", as Rogue / Hunter / Tinkerer).
 *   4. The Party Menu's new Class command, granted to players (the GM can still close it in Setup).
 * SEED-ONLY: a template / chain / benefit that is already there is left alone (co-dev edits are never overwritten).
 * Rules text (descriptions) is the book's and is not touched.
 */
export const key = "2026-12-13-gourmet-wave1";
export const description = "Gourmet wave 1: battle Cooking (Kitchen, serve, strike), Marinated / Seasoned / Resist templates, +2 IP class benefit.";

const DEBUFF = "XVOWOq9oUmEECGrU", BUFF = "0rfKFWTyPt7TfUvl";
const COOKING_ID = "0Vih9E0FXoykGEf7";
const CLASS_ACTOR = "jcirGKyrbSZI68Oz";
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Buff%20Icon/";
const TYPES = [
  // type, affinity index, element icon
  ["air", 2, "Wind.png"], ["bolt", 3, "Shock.png"], ["earth", 5, "Earth.png"],
  ["fire", 6, "Burn.png"], ["ice", 7, "Freeze.png"], ["poison", 9, "Poison.png"],
];
const Cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pad = (s) => (s + "0000000000000000").slice(0, 16);
const DUR = (rounds) => ({ combat: null, rounds, seconds: null, startRound: null, startTime: null, startTurn: null, turns: null });

/** The 18 templates: { container, data }. Ids are fixed so a re-run finds them. */
export function templates() {
  const out = [];
  for (const [t, aff, icon] of TYPES) {
    const T = Cap(t);
    out.push({ container: DEBUFF, data: {
      _id: pad(`GmMarinated${T}`), name: `Marinated (${T})`, img: ICON + icon, transfer: false, disabled: false,
      description: `<p>Takes 5 extra damage from ${t}.</p>`,
      changes: [{ key: `flags.fabula-ultima-companion.damage_taken_increased_${t}`, mode: 2, priority: 20, value: "5" }],
      duration: DUR(2), statuses: [], system: { tags: ["debuff"] },
      flags: { "fabula-ultima-companion": { charges: 2, chargesMax: 2, lifetimeMode: "applier_turn_end", gourmet: "marinate" } },
    } });
    out.push({ container: BUFF, data: {
      _id: pad(`GmSeasoned${T}`), name: `Seasoned (${T})`, img: ICON + "AttackUp.png", transfer: false, disabled: false,
      description: `<p>All damage this creature deals becomes ${t}.</p>`,
      changes: [{ key: "override_all_damage_type", mode: 5, priority: 20, value: T }],
      duration: DUR(1), statuses: [], system: { tags: ["buff"] },
      flags: { "fabula-ultima-companion": { charges: 1, chargesMax: 1, lifetimeMode: "target_turn_end", gourmet: "season" } },
    } });
    out.push({ container: BUFF, data: {
      _id: pad(`GmResist${T}`), name: `Resist (${T})`, img: ICON + "DEFENSE%20UP.png", transfer: false, disabled: false,
      description: `<p>Resistant to ${t} damage.</p>`,
      changes: [{ key: `affinity_${aff}`, mode: 5, priority: 20, value: 'aeAffinityFloor("RS")' }],
      duration: DUR(2), statuses: [], system: { tags: ["buff"] },
      flags: { "fabula-ultima-companion": { charges: 2, chargesMax: 2, lifetimeMode: "applier_turn_end", gourmet: "resist" } },
    } });
  }
  return out;
}

/** Cooking's chain (gourmet-cook.js runs the gourmet_* kinds). */
export const COOKING_ROWS = [
  { effect_label: "ck_go", effect_kind: "chain", chain_steps: "ck_kitchen, ck_tgt, ck_pay, ck_ip, ck_mp, ck_anim, ck_serve, ck_strike, ck_knife" },
  { effect_label: "ck_kitchen", effect_kind: "gourmet_kitchen" },
  { effect_label: "ck_tgt", effect_kind: "targeting", candidate_source: "combat", category: "ally", count: "VAR_CK_N", mode: "exact",
    condition_formula: "VAR_CK_MODE == 1", on_condition_fail: "skip", target_prompt: "Serve the dish to", auto_confirm_when_obvious: false },
  { effect_label: "ck_pay", effect_kind: "gourmet_pay" },
  { effect_label: "ck_ip", effect_kind: "consume_resource", consume_resource: "ip", consume_amount: "VAR_CK_IP", target_ref: "self",
    condition_formula: "VAR_CK_IP > 0", on_condition_fail: "skip", on_empty: "abort" },
  { effect_label: "ck_mp", effect_kind: "consume_resource", consume_resource: "mp", consume_amount: "VAR_CK_MP", target_ref: "self",
    condition_formula: "VAR_CK_MP > 0", on_condition_fail: "skip", on_empty: "abort" },
  // the approved move for the plan (gourmet_anim; 2026-12-13-gourmet-anims writes the script): the dish lands at its gate
  { effect_label: "ck_anim", effect_kind: "gourmet_anim", target_ref: "ck_tgt" },
  { effect_label: "ck_serve", effect_kind: "gourmet_serve", target_ref: "ck_tgt", condition_formula: "VAR_CK_MODE == 1", on_condition_fail: "skip" },
  { effect_label: "ck_strike", effect_kind: "free_action", action_ref: "Attack", free_no_damage: true, on_hit_effect_refs: "ck_hit", free_anim_ref: "self#{ck_anim_hit}",
    condition_formula: "VAR_CK_MODE == 2", on_condition_fail: "skip" },
  { effect_label: "ck_knife", effect_kind: "free_action", action_ref: "Attack", free_hr_as_zero: true, on_hit_effect_refs: "ck_hit", free_anim_ref: "self#{ck_anim_hit}",
    condition_formula: "VAR_CK_MODE == 3", on_condition_fail: "skip" },
  { effect_label: "ck_hit", effect_kind: "gourmet_dish", target_ref: "hit_action_targets" },
];
export const COOKING_PROPS = {
  skill_target: "Self",
  pre_activate_effect_ref: "ck_go",
  on_activate_effect_ref: "ck_go",
  implementation_note: "Automated (gourmet/gourmet-cook.js): the Kitchen opens on the cook's screen. Ingredients live in the Pantry (actor flag), not the bag. Knife and Fork, Made with Love, Salt and Pepper, All You Can Eat and Specialty of the House are read inside the Kitchen.",
};

function copiesOf(id, name) {
  const out = [], w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items) => { for (const it of items) if (it.name === name && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it); };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const hasChain = (it) => Object.values(it.system?.props?.effect_table ?? {}).some((r) => r?.effect_label === "ck_go");

export async function migrate(game, log = () => {}) {
  const out = [];
  // 1. templates
  for (const { container, data } of templates()) {
    const box = game.items.get(container);
    if (!box) { out.push(`! no container ${container} for ${data.name}`); continue; }
    if (box.effects.get(data._id) || box.effects.find((e) => e.name === data.name)) continue;
    await box.createEmbeddedDocuments("ActiveEffect", [data], { keepId: true });
    out.push(`+ ${box.name}: ${data.name}`);
  }
  // 2. Cooking
  for (const it of copiesOf(COOKING_ID, "Cooking")) {
    if (hasChain(it)) continue;
    const p = it.system?.props ?? {}, upd = {};
    for (const [k, v] of Object.entries(COOKING_PROPS)) if (p[k] !== v) upd[`system.props.${k}`] = v;
    const old = p.effect_table && typeof p.effect_table === "object" ? p.effect_table : {};
    for (const k of Object.keys(old)) if (Number(k) >= COOKING_ROWS.length) upd[`system.props.effect_table.-=${k}`] = null;
    COOKING_ROWS.forEach((r, i) => { upd[`system.props.effect_table.${i}`] = r; });
    await it.update(upd);
    out.push(`~ ${where(it)}: Kitchen chain`);
  }
  // 3. the class sheet's IP benefit
  const cls = game.actors.get(CLASS_ACTOR);
  if (!cls) out.push("! no Gourmet class sheet");
  else if (!String(cls.system?.props?.benefit_dropdown ?? "").trim()) {
    await cls.update({ "system.props.benefit_dropdown": "ip_benefit" });
    out.push("~ Gourmet class: +2 IP benefit");
  }
  // 4. The Party Menu's Class command, granted to players once (as the Trade command was, 2026-12-07).
  try {
    const M = "fabula-ultima-companion", K = "partyMenuPlayerCommands";
    const cur = game.settings.get(M, K);
    if (Array.isArray(cur) && !cur.includes("class")) {
      const at = cur.indexOf("status");
      const next = [...cur];
      next.splice(at >= 0 ? at + 1 : next.length, 0, "class");
      await game.settings.set(M, K, next);
      out.push("+ Class command granted");
    }
  } catch (e) { log(`class grant: ${e?.message ?? e}`); }
  if (!out.length) out.push("= Gourmet wave 1 already in place");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
