// soul-gifts/keren.mjs - Keren's gift "Soulkinesis" (S4). Replayable: every step is idempotent.
//  1. Master item "Soulkinesis" (folder Unique Skill/Keren) + Keren's copy: passive marker, no rows.
//  2. Keren's Psychic Gifts COPY: Poison option (pg_k_poison / pg_el_poison), gated HAS_SKILL_SOULKINESIS >= 1;
//     the parallel menu lists and both offer reactions are extended.
//  3. Keren's Create Phantasm: Numen COPY: 4th essence "Nidhogg (Poison)" (AE + row), gated the same way.
// Only Keren's PC copies are touched, never masters of class skills nor class-template actors.
import * as L from "./lib.mjs";

const KEREN = "Keren";
const GIFT = "Soulkinesis";
const GATE = "HAS_SKILL_SOULKINESIS >= 1";
const DONOR_MASTER = "017fLL4jHjuyiPO1";   // Thermokinesis master (style donor)
const PG_COPY = "hZF1clWz4uuZixDS";        // Keren's Psychic Gifts copy
const NUMEN_COPY = "icaJRhvENAfbFx3P";     // Keren's Create Phantasm: Numen copy
const clone = (o) => JSON.parse(JSON.stringify(o));

const DESCRIPTION = `<ul><li><strong><em>Trigger:</em></strong> When you deal damage.</li></ul><p>That damage becomes <strong>Poison</strong>, and its source deals extra damage equal to <strong>2 + the number of filled sections in your Brainwave Clock</strong>.</p><p>The cost is <strong>5 MP</strong> (or, if your Brainwave Clock has 2 or more filled sections, <strong>5 MP per filled section</strong>). Using this gift fills <strong>1 section</strong> of your Brainwave Clock.</p><p><em>A gift of the soul Nidhogg left behind: it belongs to you alone, and counts as one of your gifts, so only one of Thermokinesis or Soulkinesis can apply to the same damage.</em></p>`;
const IMPL = "Automated through Psychic Gifts: when you deal damage, pick Poison there (one gift per event; it sits beside Fire / Ice and your other kinesis gifts). Keren's copy only.";
const PG_DESC = "Soulkinesis: becomes Poison; +2 damage (+1 per filled section)";

function rowsOf(table) { return Object.keys(table || {}).sort((a, b) => a - b).map((k) => table[k]); }
function appendList(str, item, sep) {
  const parts = String(str ?? "").split(sep).map((s) => s.trim());
  if (parts.includes(item)) return String(str);
  return (String(str ?? "").trim() ? String(str).trim() + sep : "") + item;
}
// pipe lists must keep entries aligned: descriptions/labels use "|", refs use ",".
function appendAligned(row, key, item, sep, joiner = sep) {
  const cur = String(row[key] ?? "");
  const parts = cur.split(sep).map((s) => s.trim());
  if (parts.includes(item)) return;
  row[key] = cur.trim() ? `${cur}${joiner}${item}` : item;
}

export async function build(ctx) {
  if (!ctx.wants("keren")) return;
  const keren = await ctx.actorId(KEREN);
  const kf = ctx.folders.keren;

  // ---- 1. gift item ------------------------------------------------------------------
  const masterId = ctx.id("master:Soulkinesis");
  const donorMaster = await ctx.read({ kind: "master", id: DONOR_MASTER });
  if (!donorMaster || donorMaster.name !== "Thermokinesis") throw new Error("Thermokinesis master donor not found/renamed");
  const flags = clone(donorMaster.flags || {});
  if (flags["fabula-ultima-companion"]) delete flags["fabula-ultima-companion"].animSolo; // animations: later pass
  const bundle = await L.cloneDonor(ctx, { kind: "master", id: DONOR_MASTER }, {
    id: masterId, name: GIFT, folder: kf, keepEffects: false,
    props: {
      name: GIFT, description: DESCRIPTION, implementation_note: IMPL,
      effect_table: {}, reaction_config_table: {}, isReaction: false, isFacet: true, class: "Unique",
      level: "1", max_level: "1", skill_type: "Passive", skill_target: "Self", skill_range: "Any",
      skill_animation_default: "", skill_animation_mode: "default",
    },
  });
  bundle.item.flags = flags;
  bundle.item.system.props.class = "Unique";
  const m = await L.ensureMaster(ctx, bundle, { folder: kf });
  const pcId = await L.ensurePcCopy(ctx, { actorId: keren, masterId: m.id });

  // ---- 2. Psychic Gifts copy ---------------------------------------------------------
  const pgRef = { kind: "pc", actorId: keren, id: PG_COPY };
  const pg0 = await ctx.read(pgRef);
  if (!pg0 || pg0.name !== "Psychic Gifts") throw new Error("Keren Psychic Gifts copy not found");
  const donorPg = clone(pg0);
  {
    const p = pg0.system.props;
    const rct = rowsOf(p.reaction_config_table);
    for (const r of rct) {
      if (r.reaction_effect_ref === "pg_kin_offer" && !String(r.condition_formula).includes("HAS_SKILL_SOULKINESIS")) {
        if (!r.condition_formula.includes("HAS_SKILL_PHOTOKINESIS >= 1")) throw new Error("unexpected offer gate: " + r.condition_formula);
        r.condition_formula = r.condition_formula.replace("HAS_SKILL_PHOTOKINESIS >= 1", "HAS_SKILL_PHOTOKINESIS + HAS_SKILL_SOULKINESIS >= 1");
      }
    }
    const rows = rowsOf(p.effect_table);
    const byLabel = (l) => rows.find((r) => r.effect_label === l);
    const offer = byLabel("pg_kin_offer");
    if (!offer) throw new Error("pg_kin_offer missing");
    // keep the three parallel lists aligned: all append at the END
    const n = String(offer.menu_option_refs).split(",").length;
    if (String(offer.menu_option_labels).split("|").length !== n || String(offer.menu_option_descriptions).split("|").length !== n) {
      if (!String(offer.menu_option_refs).includes("pg_k_poison")) throw new Error("offer lists misaligned before edit");
    }
    appendAligned(offer, "menu_option_refs", "pg_k_poison", ",");
    appendAligned(offer, "menu_option_labels", "Poison", "|");
    appendAligned(offer, "menu_option_descriptions", PG_DESC, "|");
    // gated off = hidden: open_action_menu drops a failed-gate option unless disable_ui_type is "dim"/"disabled" (skill-effects.js ~11474)
    const tmplChain = byLabel("pg_k_light"), tmplEl = byLabel("pg_el_light");
    if (!tmplChain || !tmplEl) throw new Error("light option rows missing");
    const chain = clone(tmplChain), el = clone(tmplEl);
    chain.effect_label = "pg_k_poison"; chain.menu_label = "Poison"; chain.condition_formula = GATE;
    chain.chain_steps = "pg_pay, pg_el_poison, pg_bonus, pg_fill";
    el.effect_label = "pg_el_poison"; el.change_element = "poison";
    const out = rows.filter((r) => r.effect_label !== "pg_k_poison" && r.effect_label !== "pg_el_poison");
    out.push(chain, el);
    await L.setTableRows(ctx, pgRef, "effect_table", out, { donor: donorPg });
    await L.setTableRows(ctx, pgRef, "reaction_config_table", rct, { donor: donorPg });
  }

  // ---- 3. Numen copy -----------------------------------------------------------------
  const nRef = { kind: "pc", actorId: keren, id: NUMEN_COPY };
  const n0 = await ctx.read(nRef);
  if (!n0 || n0.name !== "Create Phantasm: Numen") throw new Error("Keren Numen copy not found");
  const donorN = clone(n0);
  const diablosAE = (await ctx.readEffects(nRef)).find((e) => e.name === "Numen Essence: Diablos");
  if (!diablosAE) throw new Error("Diablos essence AE not found on Numen copy");
  const ae = clone(diablosAE);
  ae._id = ctx.id("ae:pc:Keren:Numen Essence: Nidhogg (Poison)");
  ae.name = "Numen Essence: Nidhogg (Poison)";
  ae.changes = [{ ...clone(diablosAE.changes[0]), value: "Poison" }];
  ae.description = "<p>This Numen was shaped from the <strong>Nidhogg</strong> essence: its damage is <strong>poison</strong>.</p>";
  ae._stats = { ...clone(diablosAE._stats), createdTime: null };
  const csb = ae.flags?.["custom-system-builder"];
  if (csb) { csb.originalId = ae._id; csb.originalParentId = NUMEN_COPY; csb.originalUuid = `Actor.${keren}.Item.${NUMEN_COPY}.ActiveEffect.${ae._id}`; }
  await L.ensureAE(ctx, nRef, ae);
  {
    const p = n0.system.props;
    const rows = rowsOf(p.effect_table);
    const menu = rows.find((r) => r.effect_label === "numen_essence");
    const dia = rows.find((r) => r.effect_label === "numen_ess_diablos");
    if (!menu || !dia) throw new Error("numen essence rows missing");
    appendAligned(menu, "menu_option_refs", "numen_ess_nidhogg", ",", ", "); // existing Numen list is ", "-joined
    appendAligned(menu, "menu_option_labels", "Nidhogg (Poison)", "|");
    const row = clone(dia);
    row.effect_label = "numen_ess_nidhogg"; row.ae_template_ref = "Numen Essence: Nidhogg (Poison)"; row.condition_formula = GATE;
    const out = rows.filter((r) => r.effect_label !== "numen_ess_nidhogg");
    out.push(row);
    await L.setTableRows(ctx, nRef, "effect_table", out, { donor: donorN });
    // description: extend the essence list
    let d = String(p.description);
    if (!d.includes("Nidhogg")) {
      const anchor = /(<li><strong>Diablos<\/strong>[^]*?<\/li>)/;
      if (!anchor.test(d)) throw new Error("Diablos <li> anchor not found in Numen description");
      d = d.replace(anchor, `$1\n  <li><strong>Nidhogg</strong> — <strong>Poison</strong> <em>(only for those who carry Nidhogg’s gift, Soulkinesis)</em></li>`);
      await L.setProps(ctx, nRef, { description: d }, { donor: donorN });
    }
  }
  ctx.log(`keren: master ${masterId} pc ${pcId} Soulkinesis; PG ${PG_COPY}; Numen ${NUMEN_COPY} AE ${ae._id}`);
}
