/**
 * Migration: 2026-12-16-dl-slayer  (Dark Fantasy Atlas: Slayer, automated)
 * ---------------------------------------------------------------------------
 * Plan page WPgviRWzzYxhiWC2wKH3uh (Dark/Low classes), r1-r5, every skill + decision approved. Book text untouched;
 * the logic is code (scripts/slayer/*): these rows only call it. Every copy is patched: the world master, the class-sheet
 * copies Level Up grants (Slayer; Sharpshooter for Weak Point; Loremaster / Wayfarer for Harvester; Guardian for
 * Protective Strike) and any other holder found by name (a PC, a stash entry: notes only there).
 *  - Protective Strike (Heroic): an ask on creature_completes_attack (a melee hit, not Grappled): pick an ally, the
 *    approved take, then Guard's own "Covered" (one cover per Slayer, Grappled ends it, Paladin Armor hears it).
 *    A copy joins the Guardian class sheet (decision dl-ps-guardian "add").
 *  - Weak Point (Heroic): the mark now asks AFTER the ranged hit (creature_deals_damage; the book's "when you hit"), so
 *    the marking hit can never cash its own mark; the approved mark take plays, the mark AE carries the lasting
 *    crosshair cue (aeCue weakNotch), the Spotter AEs carry the cash-in take (riderCosmetic). Mark stays until an
 *    ally pays (decision sl-wp-consume "keep").
 *  - Exploit: a Trait pick in the pill (menu_dynamic_source subject_traits), the Villain's 2 UP cancel on the GM's
 *    screen (flag villainCancelUp, slayer-confirm.js), the approved cue at CONFIRM.
 *  - Harvester (Heroic): the approved pouch take between the pick and the IP.
 *  - Wildlife Expert: a camp-rest Encyclopedia reveal (slayer-wildlife.js); the note says so.
 *  - Paladin Armor: its "When you Cover an ally" row also hears creature_covers (decision dl-paladin "yes").
 * Updates + one create (the Guardian copy), no deletes. Idempotent.
 */
export const key = "2026-12-16-dl-slayer";
export const description = "Slayer automated: Protective Strike (cover + Guardian copy), Weak Point after the hit + mark cue, Exploit Trait pick + Villain cancel, Harvester take, Wildlife Expert camp reveal, Paladin Armor hears Protective Strike.";

const NS = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const BAD_TYPES = ["weapon", "armor", "shield", "accessory", "consumable"];
function copies(name, { gear = false } = {}) {
  const out = [...game.items].filter((i) => i.name === name && i.type === "equippableItem");
  for (const a of game.actors) out.push(...a.items.filter((i) => i.name === name));
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) out.push(...t.actor.items.filter((i) => i.name === name));
  return gear ? out : out.filter((i) => !BAD_TYPES.includes(String(i.system?.props?.item_type ?? "").toLowerCase()));
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;
const live = (t) => Object.keys(t ?? {}).filter((k) => t[k] && typeof t[k] === "object" && t[k].$deleted !== true);
function upsertRows(item, field, rows, upd, keyOf) {
  const t = item.system?.props?.[field] ?? {};
  const L = live(t);
  let next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
  for (const row of rows) {
    const k = L.find((x) => keyOf(t[x]) === keyOf(row));
    if (k == null) { upd[`system.props.${field}.${next++}`] = { $deleted: false, ...row }; continue; }
    for (const [f, v] of Object.entries(row)) if (!same(t[k]?.[f], v)) upd[`system.props.${field}.${k}.${f}`] = v;
  }
}
const byLabel = (r) => String(r?.effect_label ?? "").trim();
const byRef = (r) => String(r?.reaction_effect_ref ?? "").trim();

/** props / reaction rows (keyed by effect ref: a trigger change UPDATES the row) / effect rows / item flags / AE flags */
async function applyTo(list, s, out) {
  for (const it of list) {
    const upd = {};
    for (const [k, v] of Object.entries(s.props ?? {})) if (!same(it.system?.props?.[k], v)) upd[`system.props.${k}`] = v;
    if (s.reactions) upsertRows(it, "reaction_config_table", s.reactions, upd, byRef);
    if (s.effects) upsertRows(it, "effect_table", s.effects, upd, byLabel);
    for (const [k, v] of Object.entries(s.flags ?? {})) if (!same(it.flags?.[NS]?.[k], v)) upd[`flags.${NS}.${k}`] = v;
    try {
      const n = Object.keys(upd).length;
      if (n) { await it.update(upd); out.push(`~ ${where(it)}: ${n} change(s)`); }
    } catch (e) { out.push(`! ${where(it)}: ${e.message}`); }
    if (s.aeFlags) {
      const changes = [];
      for (const ae of it.effects ?? []) {
        const want = s.aeFlags[ae.name];
        if (!want) continue;
        const u = { _id: ae.id };
        for (const [k, v] of Object.entries(want)) if (!same(ae.flags?.[NS]?.[k], v)) u[`flags.${NS}.${k}`] = v;
        if (Object.keys(u).length > 1) changes.push(u);
      }
      if (changes.length) {
        try { await it.updateEmbeddedDocuments("ActiveEffect", changes); out.push(`~ ${where(it)}: ${changes.length} AE flag change(s)`); }
        catch (e) { out.push(`! ${where(it)} AE: ${e.message}`); }
      }
    }
  }
}
const anim = (move) => ({ animSolo: { family: "sly", move, turn: "none" } });

// ── Protective Strike ────────────────────────────────────────────────────────
const PS = {
  props: {
    isReaction: true,
    implementation_note: "Automated: after a melee attack of yours hits, the game asks \"Protective Strike?\" (not while you are Grappled). Pick an ally: they are Covered as if you had Guarded (melee can't target them) until the start of your next turn. You don't gain Guard's other benefits, and Guard riders (Bodyguard, Hawkeye) stay off. One cover per Slayer: a new strike moves it. Paladin Armor counts it as a Cover.",
  },
  reactions: [{ reaction_effect_ref: "ps_do", reaction_trigger: "creature_completes_attack", reaction_passive_mode: "ask", reaction_source: "self",
    condition_formula: "ATTACK_IS_MELEE == 1 && HIT_COUNT > 0 && HAS_STATUS_GRAPPLED == 0" }],
  effects: [
    { effect_label: "ps_do", effect_kind: "chain", chain_steps: "ps_pick, ps_anim, ps_cover", menu_label: "Protective Strike", menu_description: "Cover an ally as though you took the Guard action." },
    { effect_label: "ps_pick", effect_kind: "targeting", candidate_source: "combat", category: "ally", count: "1", mode: "exact", exclude_self: true,
      target_filter: "CUR_HP >= 1", allow_empty: true, skip_when_passive: false, target_prompt: "Protective Strike: cover an ally" },
    { effect_label: "ps_anim", effect_kind: "slayer_anim", action_ref: "sl_protect", target_ref: "ps_pick" },
    { effect_label: "ps_cover", effect_kind: "slayer_cover", target_ref: "ps_pick" },
  ],
  flags: anim("sl_protect"),
};
// ── Weak Point ──────────────────────────────────────────────────────────────
const WP = {
  props: {
    implementation_note: "Automated: after a ranged attack of yours hits, the game asks \"Weak Point?\": pay 10 MP to mark the target (a small crimson crosshair stays on it). The next ally (you included) who hits it may pay 10 MP: 15 extra damage (25 if the Slayer who marked it is level 40+) and Dazed, Shaken, Slow or Weak, their choice. The mark stays until someone pays, for the rest of the conflict.",
  },
  reactions: [{ reaction_effect_ref: "wp_do", reaction_trigger: "creature_deals_damage", reaction_passive_mode: "ask", reaction_source: "self", reaction_action_kind: "Attack",
    condition_formula: "ATTACK_IS_RANGED == 1 && CUR_MP >= 10 && TARGET_AE_COUNT_WEAK_POINT == 0 && TARGET_CURRENT_HP > 0" }],
  effects: [
    { effect_label: "wp_do", effect_kind: "chain", chain_steps: "wp_pay, wp_anim, wp_mark, wp_team, wp_spot, wp_spot40" },
    { effect_label: "wp_anim", effect_kind: "slayer_anim", action_ref: "sl_weakpt" },
  ],
  flags: anim("sl_weakpt"),
  aeFlags: {
    "Weak Point": { aeCue: { kind: "weakNotch" } },
    "Weak Point Spotter": { riderCosmetic: { variant: "sl_weakhit" } },
    "Weak Point Spotter (Lv 40)": { riderCosmetic: { variant: "sl_weakhit" } },
  },
};
// ── Exploit ─────────────────────────────────────────────────────────────────
const EX = {
  props: {
    implementation_note: "Automated: on a single-target Attack, Skill or Spell Check (not a free cast), the action card offers Exploit: pay 1 Fabula Point and pick the Trait you invoke (the target's Traits once Study has revealed them, else \"A Trait you can see\"): +SL to this Check. A Villain with 2 Ultima Points may cancel it: the GM is asked on Confirm, and a cancelled Exploit costs nothing. Contested Checks outside the action card are resolved at the table.",
  },
  effects: [
    { effect_label: "ex_root", effect_kind: "chain", chain_steps: "ex_cost, ex_acc, ex_trait" },
    { effect_label: "ex_trait", effect_kind: "open_action_menu", menu_dynamic_source: "subject_traits", menu_option_refs: "ex_named", menu_pick_count: "1",
      menu_title: "Exploit", menu_subtitle: "Which of the target's Traits do you invoke?" },
    { effect_label: "ex_named", effect_kind: "slayer_trait" },
  ],
  flags: { ...anim("sl_exploit"), villainCancelUp: 2 },
};
// ── Harvester ───────────────────────────────────────────────────────────────
const HV = {
  props: { implementation_note: "Automated: after an attack whose Accuracy Check is a critical success, choose yourself or an ally missing IP: a pouch pops off the target and they recover 1 IP (once per check). Everyone at full IP: nothing happens." },
  effects: [
    { effect_label: "hv_do", effect_kind: "chain", chain_steps: "hv_pick, hv_anim, hv_ip" },
    // a reaction ctx is passive: without this the pick took EVERY ally missing IP (book: "you or an ally")
    { effect_label: "hv_pick", skip_when_passive: false, target_prompt: "Harvester: who recovers 1 IP?" },
    { effect_label: "hv_anim", effect_kind: "slayer_anim", action_ref: "sl_harvest", target_ref: "hv_pick" },
  ],
  flags: anim("sl_harvest"),
};
const WE_NOTE = "Automated: after a camp rest (camps are always outside towns), once the party is up, you pick up to SL creatures from the area where you made camp (its Encounter and Enemies tables). The Monster Encyclopedia fills in everything about each one (Details). No table there: \"No tracks here\".";
const WE = { props: { implementation_note: WE_NOTE } };

export async function migrate(game, log = () => {}) {
  const out = [];
  await applyTo(copies("Protective Strike"), PS, out);
  await applyTo(copies("Weak Point"), WP, out);
  await applyTo(copies("Exploit"), EX, out);
  await applyTo(copies("Harvester"), HV, out);
  await applyTo(copies("Wildlife Expert"), WE, out);

  // Protective Strike joins the Guardian class sheet (Level Up grants the class-sheet copy)
  const master = game.items.find((i) => i.name === "Protective Strike" && i.type === "equippableItem") ?? null;
  const guardian = game.actors.find((a) => a.name === "Guardian" && a.type === "character" && (a.items ?? []).some((i) => String(i.system?.props?.class ?? "").toLowerCase() === "guardian")) ?? null;
  if (master && guardian && !guardian.items.some((i) => i.name === "Protective Strike")) {
    try {
      const data = master.toObject(); delete data._id;
      data.flags = data.flags ?? {}; data.flags[NS] = { ...(data.flags[NS] ?? {}), ...anim("sl_protect") };
      const [made] = await guardian.createEmbeddedDocuments("Item", [data]);
      out.push(`+ ${guardian.name} / Protective Strike (${made?.id}): Guardian class-sheet copy`);
    } catch (e) { out.push(`! Guardian / Protective Strike: ${e.message}`); }
  }

  // stash copies (Level Up refunds): notes only, so a re-pick reads right
  const NOTES = { "Protective Strike": PS.props.implementation_note, "Weak Point": WP.props.implementation_note, "Exploit": EX.props.implementation_note, "Harvester": HV.props.implementation_note, "Wildlife Expert": WE_NOTE };
  for (const a of game.actors) {
    const st = a.flags?.[NS]?.levelupStash;
    if (!st || typeof st !== "object") continue;
    const upd = {};
    for (const [k, v] of Object.entries(st)) {
      const note = v && typeof v === "object" ? NOTES[v.name] : null;
      if (note && !same(v.system?.props?.implementation_note, note)) upd[`flags.${NS}.levelupStash.${k}.system.props.implementation_note`] = note;
    }
    if (Object.keys(upd).length) { try { await a.update(upd); out.push(`~ ${a.name} stash: ${Object.keys(upd).length} note(s)`); } catch (e) { out.push(`! ${a.name} stash: ${e.message}`); } }
  }

  // Paladin Armor: "When you Cover ... an ally" also hears Protective Strike's cover (creature_covers)
  const PAL_ROW = { $deleted: false, condition_formula: "DID_COVER_ALLY == 1", reaction_effect_ref: "paladin_spell_covered", reaction_passive_mode: "ask", reaction_source: "self", reaction_trigger: "creature_covers" };
  // every copy, upgraded ones too ("+5 Paladin Armor" on Blanche)
  const paladins = [...game.items.filter((i) => !i.parent), ...game.actors.contents.flatMap((a) => a.items.contents),
    ...game.scenes.contents.flatMap((s) => s.tokens.contents.filter((t) => !t.actorLink && t.actor).flatMap((t) => t.actor.items.contents))]
    .filter((i) => /^(\+\d+\s+)?Paladin Armor$/.test(String(i.name ?? "").trim()));
  for (const it of paladins) {
    const ae = [...(it.effects ?? [])].find((e) => { const t = e.flags?.[NS]?.reactionConfig?.reaction_config_table; return live(t).some((k) => t[k].reaction_effect_ref === "paladin_spell_covered"); });
    if (!ae) continue;
    const t = ae.flags[NS].reactionConfig.reaction_config_table;
    if (live(t).some((k) => t[k].reaction_trigger === "creature_covers")) continue;
    const next = Math.max(-1, ...Object.keys(t).map(Number).filter(Number.isFinite)) + 1;
    try { await it.updateEmbeddedDocuments("ActiveEffect", [{ _id: ae.id, [`flags.${NS}.reactionConfig.reaction_config_table.${next}`]: PAL_ROW }]); out.push(`~ ${where(it)}: Paladin Armor hears creature_covers`); }
    catch (e) { out.push(`! ${where(it)} Paladin: ${e.message}`); }
  }
  for (const l of out) log(l);
  return { applied: true, summary: `${out.length} change line(s)` };
}
