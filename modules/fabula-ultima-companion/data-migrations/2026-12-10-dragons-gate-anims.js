/**
 * Migration: 2026-12-10-dragons-gate-anims  (the Dragon's Gate's animations + the rule changes made in their review)
 * ---------------------------------------------------------------------------
 * The approved mockup (artifact SrtMG1tZAERWbDLdpUY2Dk, round r7, all eight moves approved 2026-12-10) runs in the game
 * through tools/move-engine: the SAME move files the page runs (moves/dragons-gate/{head,gate}.js). The Gate's look is
 * drawn by dragons-gate-stage.js; the moves steer it through the stage's ANIM hook.
 *
 * On every Dragon's Gate (the world actor and unlinked token copies), by item name:
 *   - Kiln Breath → Petrifying Breath: Earth damage (was Fire); on a hit it inflicts Petrify (the status's own duration).
 *   - Hinge Lash → Tail Lash (same rules).
 *   - Gate Crash: Construct creatures take 200% damage (a Petrified hero counts: Petrify makes it a Construct).
 *     An outgoing adjust_damage multiply, read per target (TARGET_SPECIES_IS_CONSTRUCT).
 *   - Turn (new skill, uses its turn): the Gate turns around, Front and Behind swap, whoever Iron Grasp holds is let go
 *     (conflict event action turnGate). The event's AI picks it (dragons-gate.js pickGateMove, replaces the round-4
 *     About-Face clock); its action pattern row reads the "Gate Move: Turn" marker.
 *   - The action pattern rows follow the renames; every move gets its animation script (timing default).
 * Balance (user 12-10): a Petrified hero in Front when Gate Crash goes off is meant to fall ("Keep as designed").
 * A script field is only written when empty, a donor's lunge, or an older build of these. Idempotent.
 */
import * as S from "./_dragons-gate-anims.js";

export const key = "2026-12-10-dragons-gate-anims";
export const description = "Dragon's Gate: the eight approved mockup animations, Petrifying Breath (Earth + Petrify), Tail Lash, Gate Crash ×2 vs Construct, the new Turn move.";

const M = "fabula-ultima-companion";
const FLAG = "dragonsGate";
const GATE_NAME = "Dragon's Gate";

// ── Text (house style; statuses + keywords explained by their hover links) ───
const J = (id, label) => `<a class="content-link" data-uuid="JournalEntry.${id}" data-id="${id}" data-type="JournalEntry" data-tooltip="Journal Entry"><strong>${label}</strong></a>`;
const DT = (id, label) => `<a class="content-link" data-uuid="Item.${id}" data-id="${id}" data-type="Item" data-tooltip="Item"><strong>${label}</strong></a>`;
const EARTH = DT("ZyOMe6IkUTlBzfjw", "Earth"), PHYSICAL = DT("XpKZuGo3VmT0TlTu", "Physical");
const PETRIFY = J("thBevyZDOURijH8I", "Petrify");
const MULTI3 = `${J("Gm3upxgpUVoLSK5u", "Multi")}<strong>&nbsp;3</strong>`, CRUSH = J("U76k25jMlkIFIVB9", "Crush");
const P = (...ps) => ps.map((p) => `<p>${p}</p>`).join("");
const bullets = (...items) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
const HR = (n) => `<strong>【HR + ${n}】</strong>`;
const TEXT = {
  breath: bullets(MULTI3) + P(`Deals ${HR(80)} ${EARTH}&nbsp;damage to up to three creatures in Front. On a hit, inflicts ${PETRIFY}.`),
  crash: bullets(CRUSH) + P(
    `<strong>Overdrive.</strong> When the Overdrive bar is full, the Gate rushes forward and deals ${HR(205)} ${PHYSICAL}&nbsp;damage to everyone in Front. Construct creatures take 200% damage. Free Action.`,
    "The bar fills over 3 rounds, cannot be broken, and refills after use."),
  turn: P("The Gate turns around. Front and Behind swap. If it holds a creature with Iron Grasp, it lets go."),
};

const rx = (o) => ({ $deleted: false, condition_formula: "", reaction_source: "", reaction_source_skill: "",
  reaction_passive_mode: "force", reaction_effect_ref: "", reaction_trigger: "", ...o });
const fx = (o) => ({ $deleted: false, condition_formula: "", ...o });

// item name (current, then the names it may still carry) → what it becomes
const MOVES = [
  { name: "Gate Fang", script: S.FANG_SCRIPT },
  { name: "Petrifying Breath", was: ["Kiln Breath"], script: S.BREATH_SCRIPT,
    props: { type_damage: "earth", description: TEXT.breath },
    reactions: [rx({ reaction_trigger: "creature_deals_damage", reaction_source: "self", reaction_source_skill: "Petrifying Breath", reaction_effect_ref: "pb_pet" })],
    rows: [fx({ effect_label: "pb_pet", effect_kind: "apply_ae", ae_template_ref: "Petrify", ae_duplicate_mode: "skip", target_ref: "trigger_subject" })] },
  { name: "Iron Grasp", script: S.GRASP_SCRIPT },
  { name: "Tail Lash", was: ["Hinge Lash"], script: S.LASH_SCRIPT, renameSkillRef: true },
  { name: "Rubble Spit", script: S.SPIT_SCRIPT },
  { name: "Settle", script: S.SETTLE_SCRIPT },
  { name: "Turn", script: S.TURN_SCRIPT },
  { name: "Gate Crash", script: S.CRASH_SCRIPT, props: { description: TEXT.crash },
    reactions: [rx({ reaction_trigger: "creature_will_deal_damage", reaction_source: "self", reaction_source_skill: "Gate Crash", reaction_passive_mode: "on", reaction_effect_ref: "gc_construct" })],
    rows: [fx({ effect_label: "gc_construct", effect_kind: "adjust_damage", damage_stage: "outgoing", damage_operation: "multiply", damage_amount: "1 + TARGET_SPECIES_IS_CONSTRUCT" })] },
];
const RENAME = Object.fromEntries(MOVES.flatMap((m) => (m.was ?? []).map((w) => [w, m.name])));

// empty, a donor's lunge / any non-Gate script that came with the donor items, or an older build of these
const replaceable = (s, it) => { const t = String(s ?? "").replace(/<[^>]*>/g, "").trim();
  return !t || /move-engine "(fang|breath|grasp|lash|spit|settle|turn|crash)"/.test(t) || !it.getFlag?.(M, "moveEngine"); };

const isGate = (a) => a && (a.getFlag?.(M, FLAG) === "actor" || a.name === GATE_NAME);
function gates() {
  const out = game.actors.filter((a) => a.type !== "_template" && isGate(a));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor && isGate(t.actor)) out.push(t.actor);
  return out;
}
const nextKey = (tbl) => String(Object.keys(tbl ?? {}).reduce((m, k) => Math.max(m, Number(k) + 1 || 0), 0));

// the Turn skill: a copy of Settle (same donor shape: self, no check), its own text and event action
function turnData(settle) {
  const d = settle.toObject();
  delete d._id; delete d.sort; delete d._stats; delete d.folder;
  d.name = "Turn";
  d.flags = foundry.utils.mergeObject(d.flags ?? {}, { [M]: { [FLAG]: "Turn" } }, { inplace: false });
  const p = d.system.props;
  Object.assign(p, { name: "Turn", description: TEXT.turn, on_activate_effect_ref: "tn_turn",
    effect_table: { 0: fx({ effect_label: "tn_turn", effect_kind: "conflict_event_action", conflict_action: "turnGate", target_ref: "self" }) },
    reaction_config_table: {}, isReaction: false, animation_script: S.TURN_SCRIPT, animation_damage_timing_options: "default" });
  d.effects = [];
  return d;
}

async function patchGate(actor, out) {
  const who = `${actor.name}${actor.isToken ? ` (token ${actor.token?.id})` : ` (${actor.id})`}`;
  // 1. the Turn skill (world actor; a token copy inherits it unless it overrides items)
  if (!actor.items.some((i) => i.name === "Turn")) {
    const settle = actor.items.find((i) => i.name === "Settle");
    if (settle) {
      const [it] = await actor.createEmbeddedDocuments("Item", [turnData(settle)]);
      const row = actor.system?.props?.skill_active_list?.[settle.id];
      if (it && row) await actor.update({ [`system.props.skill_active_list.${it.id}`]: { ...row, name: "Turn", id: "${item.id}", uuid: it.uuid, active_target: "Self", active_description: TEXT.turn } });
      out.push(`+ ${who}: Turn`);
    } else out.push(`! ${who}: no Settle to copy Turn from`);
  }
  // 2. moves: renames, rules, scripts
  for (const it of actor.items) {
    const mv = MOVES.find((m) => m.name === it.name || (m.was ?? []).includes(it.name));
    if (!mv) continue;
    const props = it.system?.props ?? {};
    const upd = {};
    if (it.name !== mv.name) { upd.name = mv.name; upd["system.props.name"] = mv.name; upd[`flags.${M}.${FLAG}`] = mv.name; }
    for (const [k, v] of Object.entries(mv.props ?? {})) if (props[k] !== v) upd[`system.props.${k}`] = v;
    // reactions: a renamed skill's own rows read its new name; the new rows added once (by effect ref)
    const rc = props.reaction_config_table ?? {};
    if (mv.renameSkillRef) for (const [k, r] of Object.entries(rc)) if (r && RENAME[r.reaction_source_skill]) upd[`system.props.reaction_config_table.${k}.reaction_source_skill`] = mv.name;
    let rk = Number(nextKey(rc));
    for (const r of mv.reactions ?? []) if (!Object.values(rc).some((x) => x && x.reaction_effect_ref === r.reaction_effect_ref)) { upd[`system.props.reaction_config_table.${rk++}`] = r; upd["system.props.isReaction"] = true; }
    const et = props.effect_table ?? {};
    let ek = Number(nextKey(et));
    for (const r of mv.rows ?? []) if (!Object.values(et).some((x) => x && x.effect_label === r.effect_label)) upd[`system.props.effect_table.${ek++}`] = r;
    // the animation
    if (!(props.animation_script === mv.script && it.getFlag(M, "moveEngine") === S.ENGINE_VERSION)) {
      if (replaceable(props.animation_script, it)) { upd["system.props.animation_script"] = mv.script; upd[`flags.${M}.moveEngine`] = S.ENGINE_VERSION; }
      else out.push(`= ${who} / ${it.name}: has its own script, left`);
    }
    if ((props.animation_damage_timing_options ?? "default") !== "default") upd["system.props.animation_damage_timing_options"] = "default";
    if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${who} / ${mv.name}: ${Object.keys(upd).map((k) => k.replace("system.props.", "")).join(", ")}`); }
  }
  // 3. the skill lists' mirrored names + texts, the action pattern rows
  const p = actor.system?.props ?? {};
  const upd = {};
  for (const list of ["attack_list", "skill_active_list"]) for (const [id, row] of Object.entries(p[list] ?? {})) {
    const it = actor.items.get(id);
    if (!it || !row) continue;
    if (row.name !== it.name) upd[`system.props.${list}.${id}.name`] = it.name;
    const dk = list === "attack_list" ? "attack_description" : "active_description";
    if (row[dk] !== it.system?.props?.description) upd[`system.props.${list}.${id}.${dk}`] = it.system?.props?.description ?? "";
  }
  const ap = p.action_pattern_table ?? {};
  for (const [k, r] of Object.entries(ap)) {
    if (!r) continue;
    if (RENAME[r.action_pattern_name]) upd[`system.props.action_pattern_table.${k}.action_pattern_name`] = RENAME[r.action_pattern_name];
    const mark = String(r.action_pattern_string ?? "").replace("Gate Move: ", "");
    if (RENAME[mark]) upd[`system.props.action_pattern_table.${k}.action_pattern_string`] = `Gate Move: ${RENAME[mark]}`;
  }
  if (!Object.values(ap).some((r) => r && r.action_pattern_name === "Turn")) {
    upd[`system.props.action_pattern_table.${nextKey(ap)}`] = {
      $deleted: false, action_pattern_name: "Turn", action_pattern_condition: "self_has_status",
      action_pattern_value_1: "0", action_pattern_value_2: "100", action_pattern_string: "Gate Move: Turn",
      action_pattern_priority: "10", action_pattern_target_focus: "auto", action_pattern_focus_status: "", action_pattern_cooldown: "0",
      action_pattern_hp_reserve: "0", action_pattern_hp_ceiling: "0", action_pattern_chance: "" };
  }
  if (Object.keys(upd).length) { await actor.update(upd); out.push(`~ ${who}: lists / AI (${Object.keys(upd).length})`); }
}

export async function migrate(game, log = () => {}) {
  const out = [];
  for (const a of gates()) await patchGate(a, out);
  if (!out.length) out.push("= Dragon's Gate already set (or not in this world)");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
