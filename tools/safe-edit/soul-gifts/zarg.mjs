// soul-gifts/zarg.mjs - Zarg's gifts (slice S5). Spec: tools/handoffs/soul-gifts-spec.md sec 4.
//   1. "Soul Infusion"  gift item (passive marker; master in folder Unique Skill/Zarg + copy on Zarg)
//      + a "Soul" option in HIS Gadgets copy's infusion menu (3 IP; others keep 2), + the AE it applies.
//   2. "Nidhogg Dance"  (master + copy), same pattern as Bat Dance.
// Never touches: the Gadgets / Bat Dance MASTERS, class templates, other actors. Animations: none (later pass).
import * as L from "./lib.mjs";

const clone = (o) => JSON.parse(JSON.stringify(o));
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Lithia/FortuneFinderSkill3.png";
const GADGETS_PC = "H663NG14lmAbBtzp";     // Zarg's Gadgets copy (uniqueId 1w2LjUOVhlbLR8nn)
const BAT_PC = "Q1cdHygweV51GezS";         // Zarg's Bat Dance copy (donor shape for Nidhogg Dance)
const DEEP_POCKETS_PC = "h5VodYIZl8f6ZPM1"; // clean passive-marker donor shape
const ZERO_DURATION = { combat: null, rounds: null, seconds: null, startRound: null, startTime: null, startTurn: null, turns: null };
const STATS = { compendiumSource: null, coreVersion: "12.343", createdTime: null, duplicateSource: null, systemId: "custom-system-builder", systemVersion: "4.8.5" };

const rowsOf = (table) => Object.entries(table ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, r]) => r);

/** Replace the row with the same effect_label, else append. Returns the array (mutated). */
function upsert(rows, row) {
  const i = rows.findIndex((r) => r && r.effect_label === row.effect_label);
  if (i >= 0) rows[i] = row; else rows.push(row);
  return rows;
}

export async function build(ctx) {
  if (!ctx.wants("zarg")) return;
  const zarg = await ctx.actorId("Zarg");
  const gad = { kind: "pc", actorId: zarg, id: GADGETS_PC };
  const gadDoc = await ctx.read(gad);
  if (!gadDoc || gadDoc.name !== "Gadgets") throw new Error("Zarg's Gadgets copy not found at " + GADGETS_PC);

  // ================= 1. SOUL INFUSION: gift item =========================================
  const siDesc =
    "<p><strong>Gift of Nidhogg's soul.</strong> You can infuse your attacks with a stolen soul. " +
    "When you use <strong>Gadgets</strong> to produce an infusion, <strong>Soul</strong> joins the list. " +
    "It costs <strong>3 Inventory Points</strong> instead of 2 (discounts such as Deep Pockets still apply, to a minimum of 1).</p>" +
    "<ul><li>The attack deals <strong>5 extra damage</strong> and its damage becomes <strong>poison</strong>.</li>" +
    "<li>Each creature the attack hits is <strong>Vulnerable to poison until the start of your next turn</strong> " +
    "(Neutral and Resistant become Vulnerable; Immunity and Absorption are unaffected). " +
    "The infused hit itself does not benefit from the Vulnerability.</li>" +
    "<li>The usual infusion rules apply: only one infusion per attack, and it applies to each target of a multi attack.</li></ul>";
  const siBundle = await L.cloneDonor(ctx, { kind: "pc", actorId: zarg, id: DEEP_POCKETS_PC }, {
    id: ctx.id("master:Soul Infusion"), name: "Soul Infusion", img: ICON, folder: ctx.folders.zarg, keepEffects: false,
    props: {
      name: "Soul Infusion", class: "Unique", description: siDesc, level: "1", max_level: "1",
      skill_type: "Passive", isHeroic: false, heroic_requirement: "", ignore_hr: false,
      isFacet: false, isReaction: false, duration: "", skill_target: "-", skill_range: "",
    },
  });
  siBundle.ownership = { default: 0 };   // the PC-copy donors are owned by everyone; a master is not
  const siMaster = await L.ensureMaster(ctx, siBundle, { folder: ctx.folders.zarg });
  await L.ensurePcCopy(ctx, { actorId: zarg, masterId: siMaster.id });

  // ================= 2. SOUL INFUSION: option in Zarg's Gadgets copy =====================
  const table = rowsOf(gadDoc.system.props.effect_table).map(clone);
  const find = (label) => table.find((r) => r && r.effect_label === label);
  const payRow = find("inf_pay"), venomRow = find("inf_venom"), poisonRow = find("inf_poison"), menuRow = find("inf_offer");
  if (!payRow || !venomRow || !poisonRow || !menuRow) throw new Error("Gadgets copy is missing inf_pay / inf_venom / inf_poison / inf_offer");

  const AE_NAME = "Soul Infusion (Poison Vulnerable)";
  // inf_pay3: the 2 IP payment row with a 3. consume_resource applies ip_reduction_value (Deep Pockets) to the amount
  // and the affordability check, so 3 IP behaves like the 2 IP rows (3 - discount, minimum 1). No raw CUR_IP gate.
  upsert(table, { ...clone(payRow), effect_label: "inf_pay3", consume_amount: "3" });
  // Chain order: pay, retype, +5, then the Vulnerability rider (a post-damage row; see handoff for the hit-order proof).
  upsert(table, { ...clone(venomRow), effect_label: "inf_soul", menu_label: "Soul",
    chain_steps: "inf_pay3,inf_el_poison,inf_plus5,inf_soul_vu",
    condition_formula: "SL_SOUL_INFUSION >= 1" });
  upsert(table, { ...clone(poisonRow), effect_label: "inf_soul_vu", ae_template_ref: AE_NAME,
    ae_duplicate_mode: "replace", target_ref: "hit_action_targets" });

  // menu row: label/ref/description lists stay aligned (9 -> 10), subtitle states the 3 IP cost
  const m = find("inf_offer");
  const labels = String(m.menu_option_labels).split("|").filter((s) => !/^Soul\b/.test(s));
  const refs = String(m.menu_option_refs).split(",").filter((s) => s.trim() !== "inf_soul");
  const descs = String(m.menu_option_descriptions).split("|").slice(0, labels.length);
  if (!(labels.length === refs.length && refs.length === descs.length && labels.length === 9)) {
    throw new Error(`inf_offer lists out of step: ${labels.length}/${refs.length}/${descs.length} (expected 9/9/9)`);
  }
  labels.push("Soul (3 IP)");
  refs.push("inf_soul");
  descs.push("+5; becomes Poison; each creature hit is Vulnerable to Poison until your next turn. Costs 3 IP");
  m.menu_option_labels = labels.join("|");
  m.menu_option_refs = refs.join(",");
  m.menu_option_descriptions = descs.join("|");
  let sub = String(m.menu_subtitle).replace(/ \(Soul: 3 IP\)/, "");
  if (!sub.includes("Spend 2 IP")) throw new Error("inf_offer subtitle changed shape: " + sub);
  m.menu_subtitle = sub.replace("Spend 2 IP", "Spend 2 IP (Soul: 3 IP)");

  await L.setTableRows(ctx, gad, "effect_table", table, { donor: gadDoc });

  // Gadgets description: one extra bullet (replaces a previous run's bullet, so a re-run is a no-op)
  const SOUL_LI = "<li><strong>Soul</strong> <em>(gift of Nidhogg's soul, costs <strong>3 Inventory Points</strong>)</em>: deal 5 extra damage; the attack's damage becomes <strong>poison</strong>; each creature hit is <strong>Vulnerable to poison</strong> until the start of your next turn (Immunity and Absorption are unaffected; the infused hit itself does not benefit).</li>";
  let desc = String(gadDoc.system.props.description).replace(/<li><strong>Soul<\/strong>.*?<\/li>/s, "");
  if (!desc.includes("</ul>")) throw new Error("Gadgets description has no </ul> to extend");
  desc = desc.replace("</ul>", SOUL_LI + "</ul>");
  await L.setProps(ctx, gad, { description: desc }, { donor: gadDoc });

  // The AE the rider applies. Lives on Zarg's Gadgets copy (apply_ae resolves ae_template_ref by name on the carrier).
  // Duration form = the Bat Dance / hex form: duration.rounds 1 -> 1 charge -> ticked off at the APPLIER's turn start.
  const vuId = ctx.id("ae:pc:Zarg:Gadgets:" + AE_NAME);
  await L.ensureAE(ctx, gad, {
    _id: vuId, _stats: clone(STATS),
    changes: [{ key: "affinity_9", mode: 5, priority: 90, value: 'aeAffinityBreak("VU")' }],
    description: "Until the start of the soul-infuser's next turn, this creature is Vulnerable to poison (Immunity and Absorption are unaffected).",
    disabled: false, duration: { ...ZERO_DURATION, rounds: 1 },
    flags: {
      "custom-system-builder": { isFromTemplate: false, originalId: vuId, originalParentId: GADGETS_PC, originalUuid: `Actor.${zarg}.Item.${GADGETS_PC}.ActiveEffect.${vuId}` },
      "fabula-ultima-companion": { tags: ["debuff"] },
      statuscounter: { config: { multiplyEffect: true, type: "default" }, value: 1, visible: false },
    },
    img: ICON, name: AE_NAME, origin: null, sort: 0, statuses: ["fud-soul-infusion"],
    system: { tags: ["debuff"] }, tint: "#ffffff", transfer: false, type: "base",
  });

  // ================= 3. NIDHOGG DANCE =====================================================
  const ndBundle = await L.cloneDonor(ctx, { kind: "pc", actorId: zarg, id: BAT_PC }, {
    id: ctx.id("master:Nidhogg Dance"), name: "Nidhogg Dance", img: ICON, folder: ctx.folders.zarg,
  });
  const P = ndBundle.item.system.props;
  const poisonLink = "poison";
  Object.assign(P, {
    name: "Nidhogg Dance", class: "Unique",
    description: `<p><strong>Choose one option:</strong></p>\n<ul>\n    <li>You gain Resistance to ${poisonLink}</li>\n    <li>All damage dealt by your attacks and spells becomes ${poisonLink}</li>\n</ul>`,
    on_activate_effect_ref: "nd_pick", pre_activate_effect_ref: "nd_pick",
    // no animation yet (later pass): clear Bat Dance's script/assets
    skill_animation_mode: "default", animation_script: "", animation_preload_urls: "",
  });
  const ndRows = rowsOf(P.effect_table).map(clone);
  const ren = { bat_pick: "nd_pick", bat_resist: "nd_resist", bat_element: "nd_element" };
  for (const r of ndRows) r.effect_label = ren[r.effect_label] ?? (() => { throw new Error("unexpected Bat Dance row " + r.effect_label); })();
  const pick = ndRows.find((r) => r.effect_label === "nd_pick");
  pick.menu_title = "Nidhogg Dance";
  pick.menu_option_labels = "Gain Resistance to Poison|All your damage becomes Poison";
  pick.menu_option_refs = "nd_resist, nd_element";
  pick.menu_subtitle = "Choose one benefit (until the start of your next turn).";
  ndRows.find((r) => r.effect_label === "nd_resist").ae_template_ref = "Nidhogg Dance (Poison Resist)";
  ndRows.find((r) => r.effect_label === "nd_element").ae_template_ref = "Nidhogg Dance (Poison Element)";
  P.effect_table = Object.fromEntries(ndRows.map((r, i) => [String(i), r]));

  // AEs: keep the donor docs' shape, rewrite names / values (re-ided by cloneDonor)
  for (const e of ndBundle.effects) {
    const isEl = /Element/.test(e.name);
    e.name = isEl ? "Nidhogg Dance (Poison Element)" : "Nidhogg Dance (Poison Resist)";
    e.img = ICON;
    e.statuses = ["fud-nidhogg-dance-poison"];
    e.description = isEl
      ? "Until the start of your next turn, all damage from your attacks and spells becomes poison."
      : "Until the start of your next turn, you have Resistance to poison damage.";
    const f = e.flags["fabula-ultima-companion"];
    if (isEl) {
      f.reactionConfig.name = "Nidhogg Dance (Poison)";
      f.reactionConfig.effect_table = { 0: { change_element: "poison", effect_kind: "change_damage_element", effect_label: "nd_poison_override" } };
      f.reactionConfig.reaction_config_table[0].reaction_effect_ref = "nd_poison_override";
    } else {
      e.changes = [{ key: "affinity_9", mode: 5, priority: 3, value: 'aeAffinityFloor("RS")' }];
    }
  }
  ndBundle.ownership = { default: 0 };
  const ndMaster = await L.ensureMaster(ctx, ndBundle, { folder: ctx.folders.zarg });
  await L.ensurePcCopy(ctx, { actorId: zarg, masterId: ndMaster.id });
}
