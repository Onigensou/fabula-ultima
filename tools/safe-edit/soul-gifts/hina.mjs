// soul-gifts/hina.mjs - Hina's gift (slice S2). Spec: tools/handoffs/soul-gifts-spec.md sec 1, plan sec 1.1/5/6/10.
//   Arcanum "Lord of Soul": container + Merge / Pulse / Dismiss / Spend 6 ZP, cloned from the Avatar of Vengeance set.
//   Masters live in folder Unique Skill/Hina; copies on Hina. "Bind and Summon (variant)" is NOT edited: its menu
//   lists every Arcanum container the actor owns (skill-effects.js listBoundArcana).
// Never touches: the Avatar of Vengeance masters/copies, the Arcanum template, other actors, Bind and Summon.
// Animations: none (later pass). Donor animation scripts are cleared (nothing in code waits for one).
// Local additions to the library use: item_skill_active / item_skill_passive are KEYED tables (key = child id), so
// they go through L.setProps (whole-prop replace); L.setTableRows would renumber them 0..n-1.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as L from "./lib.mjs";

const clone = (o) => JSON.parse(JSON.stringify(o));
const HERE = path.dirname(fileURLToPath(import.meta.url));

// Avatar of Vengeance donors (masters)
const D = { container: "i2iiWtzT0FMQHRqj", merge: "UoFV3k6ELMKMLhRB", pulse: "jhd1fKKHvVFuzKqB", dismiss: "exBxZ5rirKCIKQJq", spend: "dnouOqucx5rnWsT4" };
const ICON = "icons/magic/fire/flame-burning-skull-orange.webp"; // PLACEHOLDER: the Avatar's icon, replace in the animation/art pass
const POISON_LINK = '<a class="content-link" data-uuid="Item.tDcCWc67Ary9nVxe" data-id="tDcCWc67Ary9nVxe" data-type="Item">Poison</a>';
const NAME = "Lord of Soul";

const rowsOf = (table) => Object.entries(table ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, r]) => r);
// full reaction-row key set (the shape Ripples / the Avatar rows carry), so no column is left to a template default
const RC = (row) => ({ condition_formula: "", reaction_action_kind: "", reaction_cause_filter: "", reaction_effect_ref: "", reaction_max_per_round: "", reaction_origin_filter: "",
  reaction_passive_mode: "", reaction_requires_weapon_used: false, reaction_resource_filter: "", reaction_responder: "", reaction_source: "", reaction_source_skill: "",
  reaction_status_filter: "", reaction_trigger: "", requires_skill: "", ...row });
const asTable = (rows) => Object.fromEntries(rows.map((r, i) => [String(i), r]));

// Column check (the template registry does not list every effect_table column, e.g. targeting ones are declared elsewhere):
// every column I write must appear in the same table on SOME exported item, or be declared in template-field-registry.js.
let corpus = null;
function loadCorpus() {
  if (corpus) return corpus;
  corpus = { effect_table: new Set(), reaction_config_table: new Set() };
  const root = path.resolve(HERE, "../../../worlds/fabula-ultima-2/_authored-export");
  const eat = (props) => {
    for (const t of Object.keys(corpus)) for (const r of Object.values(props?.[t] ?? {})) if (r && typeof r === "object") Object.keys(r).forEach((c) => corpus[t].add(c));
  };
  for (const f of fs.readdirSync(path.join(root, "items"))) {
    const d = JSON.parse(fs.readFileSync(path.join(root, "items", f), "utf8"));
    eat(d?.system?.props);
  }
  // columns the template registry declares (battle-director/template-field-registry.js: selectCol("x") / textCol("x"))
  const reg = fs.readFileSync(path.resolve(HERE, "../../../modules/fabula-ultima-companion/scripts/battle-director/template-field-registry.js"), "utf8");
  for (const m of reg.matchAll(/\b\w*Col\(\s*"([a-z0-9_]+)"/g)) for (const t of Object.keys(corpus)) corpus[t].add(m[1]);
  return corpus;
}
function assertColumns(label, props) {
  const c = loadCorpus();
  for (const t of Object.keys(c)) for (const r of Object.values(props?.[t] ?? {})) {
    for (const col of Object.keys(r ?? {})) if (!c[t].has(col)) throw new Error(`${label}: column "${col}" in ${t} is not used by any exported item (undeclared template column?)`);
  }
}

export async function build(ctx) {
  if (!ctx.wants("hina")) return;
  const hina = await ctx.actorId("Hina");
  const folder = ctx.folders.hina;
  const mRef = (id) => ({ kind: "master", id });

  const id = {
    container: ctx.id("master:Lord of Soul"),
    merge: ctx.id("master:Lord of Soul: Merge"),
    pulse: ctx.id("master:Lord of Soul: Pulse"),
    dismiss: ctx.id("master:Lord of Soul: Dismiss"),
    spend: ctx.id("master:Lord of Soul: Spend 6 ZP"),
  };
  const N = { merge: `${NAME}: Merge`, pulse: `${NAME}: Pulse`, dismiss: `${NAME}: Dismiss`, spend: `${NAME}: Spend 6 ZP` };

  // ---------- player-facing text (Avatar's style) ----------
  const T = {
    containerDesc:
      "<p><strong>Merge:</strong> whenever an enemy takes Poison damage, the ally with the lowest HP percentage (you included) recovers 3% of their Max HP.</p>" +
      "<p><strong>Pulse:</strong> uses your action, no MP. Up to three creatures suffer Envenomed.</p>" +
      "<p><strong>Dismiss:</strong> free, at the start or end of your turn. 50 Poison damage to all enemies, then the merge ends. For 6 ZP, every ally also recovers 80 HP.</p>",
    mergeDesc:
      `<p>You <strong>merge</strong> with the Lord of Soul. While merged, whenever an <strong>enemy</strong> takes ${POISON_LINK} damage, the <strong>ally with the lowest HP percentage</strong> (you included, never one at 0 HP) recovers <strong>【3% of their Max HP】</strong> <em>(rounded up)</em>. Envenomed damage counts. The Dismiss blast does not.</p>`,
    pulseDesc: "<p><strong>Uses your action.</strong> Up to three creatures you can see suffer Envenomed.</p>",
    pulseProj: "<p>You call on the Lord of Soul's venom, inflicting <strong>Envenomed</strong> on up to <strong>three creatures</strong> you can see.</p>",
    dismissDesc:
      `<p>Release the Lord of Soul: <strong>50 ${POISON_LINK} damage</strong> to all enemies, and the merge ends.</p>` +
      "<p>You can spend <strong>6 ZP</strong> to have every ally recover 80 HP.</p>",
    dismissProj:
      `<p><em>As a free action, before or after your action on your turn,</em> you release the Lord of Soul in a final surge, dealing <strong>【50】 ${POISON_LINK} damage</strong> to <strong>all enemies</strong> and ending the merge.</p>` +
      "<p>As you do, you may spend <strong>【6 Zero Power】</strong> so that <strong>every ally</strong>, you included, recovers <strong>【80 HP】</strong>. Allies at 0 HP are not revived.</p>",
    spendDesc:
      "<p>Every ally, you included, recovers <strong>80 HP</strong> on this Dismiss. Allies at 0 HP are not revived.</p><p>Pass to deal only the 50 damage.</p>",
    mergeAe: "<p>Merged with the <strong>Lord of Soul</strong>. Whenever an enemy takes Poison damage, the ally with the lowest HP percentage recovers 3% of their Max HP.</p>",
  };

  // ---------- container ----------
  const cB = await L.cloneDonor(ctx, mRef(D.container), { id: id.container, name: NAME, folder });
  {
    const P = cB.item.system.props;
    Object.assign(P, { name: NAME, description: T.containerDesc, domain: "Soul, Poison", element: "poison", id: id.container, uuid: `Item.${id.container}` });
    // master projection tables: master child ids (the donor's master copy was stale, Dismiss only)
    P.item_skill_active = {
      [id.pulse]: { id: "${item.id}", name: N.pulse, skill_cost: "", skill_description: T.pulseProj, skill_maxLevel: 1, uuid: `Item.${id.pulse}` },
      [id.dismiss]: { id: "${item.id}", name: N.dismiss, skill_cost: "", skill_description: T.dismissProj, skill_maxLevel: 1, uuid: `Item.${id.dismiss}` },
    };
    P.item_skill_passive = {
      [id.merge]: { id: "${item.id}", name: N.merge, skill_cost: "", skill_description: T.mergeDesc, skill_maxLevel: 1, uuid: `Item.${id.merge}` },
    };
  }
  cB.allow = { allowProps: ["item_skill_passive"] }; // the donor master predates the passive projection; the Avatar PC copy carries it
  const cM = await L.ensureMaster(ctx, cB, { folder });
  const cPc = await L.ensurePcCopy(ctx, { actorId: hina, masterId: cM.id });

  // ---------- Merge ----------
  const mgB = await L.cloneDonor(ctx, mRef(D.merge), { id: id.merge, name: N.merge, folder, container: id.container });
  {
    const P = mgB.item.system.props;
    Object.assign(P, { name: N.merge, class: "Unique", description: T.mergeDesc, id: id.merge, uuid: `Item.${id.merge}`, on_activate_effect_ref: "los_merge_apply" });
    P.effect_table = asTable([
      { ae_duplicate_mode: "replace", ae_template_ref: NAME, effect_kind: "apply_ae", effect_label: "los_merge_apply", target_ref: "self" },
      { chain_steps: "los_pick,los_heal", effect_kind: "chain", effect_label: "los_regen" },
      // lowest HP percentage among living allies (Hina included); passive reaction auto-picks, no prompt
      { allow_empty: true, auto_target: "skip", candidate_source: "combat", category: "ally", count: "1", effect_kind: "targeting", effect_label: "los_pick",
        exclude_self: false, mode: "exact", skip_when_passive: true, target_filter: "CUR_HP >= 1", target_sort: "lowest_hp_pct" },
      // recipient-relative amount (S1): TARGET_MAX_HP is the RECIPIENT's Max HP
      { effect_kind: "grant", effect_label: "los_heal", grant_amount: "ceil(TARGET_MAX_HP * 0.03)", grant_resource: "hp", target_ref: "los_pick" },
    ]);
    P.reaction_config_table = asTable([
      RC({ condition_formula: "TRIGGER_DAMAGE_IS_POISON == 1", reaction_effect_ref: "los_regen", reaction_origin_filter: "!" + N.dismiss,
        reaction_passive_mode: "force", reaction_resource_filter: "hp", reaction_source: "enemy", reaction_trigger: "creature_lose_resource" }),
    ]);
    // the merge AE (cloned from the Avatar's; rewritten)
    if (mgB.effects.length !== 1) throw new Error("Avatar Merge master should carry exactly 1 AE, found " + mgB.effects.length);
    const ae = mgB.effects[0];
    ae.name = NAME;
    ae.img = ICON;
    ae.description = T.mergeAe;
    ae.flags["fabula-ultima-companion"].arcanumUniqueId = id.container; // the engine tells Arcana apart by this (skill-effects.js ARCANUM_UID_FLAG)
    mgB.allow = { allowColumns: { effect_table: "*", reaction_config_table: "*" } };
    assertColumns("Merge", P);
  }
  const mgM = await L.ensureMaster(ctx, mgB, { folder });
  const mgPc = await L.ensurePcCopy(ctx, { actorId: hina, masterId: mgM.id, containerPcId: cPc });

  // ---------- Pulse ----------
  const pB = await L.cloneDonor(ctx, mRef(D.pulse), { id: id.pulse, name: N.pulse, folder, container: id.container });
  {
    const P = pB.item.system.props;
    Object.assign(P, { name: N.pulse, class: "Unique", description: T.pulseDesc, id: id.pulse, uuid: `Item.${id.pulse}`, on_activate_effect_ref: "los_pulse",
      skill_animation_mode: "default", animation_script: "", animation_preload_urls: "" });
    P.effect_table = asTable([
      { ae_duplicate_mode: "replace", ae_template_ref: "Envenomed", effect_kind: "apply_ae", effect_label: "los_pulse", target_ref: "action_targets" },
    ]);
    pB.allow = { allowColumns: { effect_table: "*", reaction_config_table: "*" } };
    assertColumns("Pulse", P);
  }
  const pM = await L.ensureMaster(ctx, pB, { folder });
  const pPc = await L.ensurePcCopy(ctx, { actorId: hina, masterId: pM.id, containerPcId: cPc });

  // ---------- Dismiss ----------
  const dB = await L.cloneDonor(ctx, mRef(D.dismiss), { id: id.dismiss, name: N.dismiss, folder, container: id.container });
  {
    const P = dB.item.system.props;
    Object.assign(P, { name: N.dismiss, class: "Unique", description: T.dismissDesc, id: id.dismiss, uuid: `Item.${id.dismiss}`,
      damage_bonus: "50", type_damage: "poison", skill_target: "All enemies", on_activate_effect_ref: "los_dismiss_unmerge",
      skill_animation_mode: "default", animation_script: "" });
    if ("animation_preload_urls" in P) P.animation_preload_urls = "";
    // donor row (remove_tagged_ae arcanum-merge) re-labelled; every key kept (full key set)
    const rows = rowsOf(P.effect_table).map(clone);
    if (rows.length !== 1 || rows[0].effect_label !== "aov_dismiss_unmerge") throw new Error("unexpected Avatar Dismiss effect_table");
    rows[0].effect_label = "los_dismiss_unmerge";
    P.effect_table = asTable(rows);
    dB.allow = { allowColumns: { effect_table: "*", reaction_config_table: "*" } };
    assertColumns("Dismiss", P);
  }
  const dM = await L.ensureMaster(ctx, dB, { folder });
  const dPc = await L.ensurePcCopy(ctx, { actorId: hina, masterId: dM.id, containerPcId: cPc });

  // ---------- Spend 6 ZP ----------
  const sB = await L.cloneDonor(ctx, mRef(D.spend), { id: id.spend, name: N.spend, folder, container: id.container });
  {
    sB.item.ownership = { default: 0, JQGNzKpDPHJmcUIW: 3 }; // the donor master carries a stale per-user entry; same ownership as the other Avatar masters
    const P = sB.item.system.props;
    Object.assign(P, { name: N.spend, class: "Unique", description: T.spendDesc });
    const donorRows = rowsOf(P.effect_table).map(clone);
    const cost = donorRows.find((r) => r.effect_label === "aov_overload_cost");
    const chain = donorRows.find((r) => r.effect_label === "aov_overload");
    if (!cost || !chain) throw new Error("unexpected Avatar Spend effect_table");
    // cost row: the donor row, re-labelled (adjust_cost zero_power 6 composes ONCE into ar.costOverride)
    cost.effect_label = "los_overload_cost";
    chain.effect_label = "los_overload";
    chain.chain_steps = "los_overload_cost,los_overload_pool,los_overload_heal";
    P.effect_table = asTable([
      chain,
      cost,
      // every ally including Hina; allies at 0 HP are excluded (a heal on a 0 HP creature is a revive: skill-effects.js:8091)
      { auto_target: "skip", candidate_source: "combat", category: "ally", effect_kind: "targeting", effect_label: "los_overload_pool", exclude_self: false, mode: "all", target_filter: "CUR_HP >= 1" },
      { effect_kind: "grant", effect_label: "los_overload_heal", grant_amount: "80", grant_resource: "hp", target_ref: "los_overload_pool" },
    ]);
    const donorRc = rowsOf(P.reaction_config_table)[0];
    if (!donorRc || donorRc.reaction_trigger !== "creature_will_deal_damage") throw new Error("unexpected Avatar Spend reaction row");
    P.reaction_config_table = asTable([
      { ...clone(donorRc), condition_formula: "", reaction_effect_ref: "los_overload", reaction_source_skill: N.dismiss },
    ]);
    sB.allow = { allowColumns: { effect_table: "*", reaction_config_table: "*" } };
    assertColumns("Spend", P);
  }
  const sM = await L.ensureMaster(ctx, sB, { folder });
  const sPc = await L.ensurePcCopy(ctx, { actorId: hina, masterId: sM.id, containerPcId: cPc });

  // ---------- PC container: projection tables keyed by the PC child ids ----------
  const pcUuid = (cid) => `Actor.${hina}.Item.${cid}`;
  await L.setProps(ctx, { kind: "pc", actorId: hina, id: cPc }, {
    item_skill_active: {
      [pPc]: { id: "${item.id}", name: N.pulse, skill_cost: "", skill_description: T.pulseProj, skill_maxLevel: 1, uuid: pcUuid(pPc) },
      [dPc]: { id: "${item.id}", name: N.dismiss, skill_cost: "", skill_description: T.dismissProj, skill_maxLevel: 1, uuid: pcUuid(dPc) },
    },
    item_skill_passive: {
      [mgPc]: { id: "${item.id}", name: N.merge, skill_cost: "", skill_description: T.mergeDesc, skill_maxLevel: 1, uuid: pcUuid(mgPc) },
    },
  }, { donor: await ctx.read({ kind: "master", id: id.container }) });

  // ---------- leftover check: nothing may still point at the Avatar ----------
  const docs = [];
  for (const [role, mid] of Object.entries(id)) {
    const mr = { kind: "master", id: mid };
    docs.push({ tag: `master ${role}`, doc: await ctx.read(mr) });
    for (const e of await ctx.readEffects(mr)) docs.push({ tag: `master ${role} AE`, doc: e });
  }
  for (const [role, pid] of Object.entries({ container: cPc, merge: mgPc, pulse: pPc, dismiss: dPc, spend: sPc })) {
    const pr = { kind: "pc", actorId: hina, id: pid };
    docs.push({ tag: `pc ${role}`, doc: await ctx.read(pr) });
    for (const e of await ctx.readEffects(pr)) docs.push({ tag: `pc ${role} AE`, doc: e });
  }
  const bad = new RegExp("avatar|vengeance|burn|aov_|flame|\\bfire\\b|" + [...Object.values(D), "RY0zLg4kFC5ayOtd", "UHYsH5KfgNmSzywt", "J73bonzoQZBStwbl", "BlUyFnoWm15YzRgB", "W9XLWch5BdPXVNXA", "j87E0Ygherc0t2Zb", "0sFCVCoM6FRrQP2f"].join("|"), "i");
  for (const { tag, doc } of docs) {
    if (!doc) throw new Error("leftover check: missing doc " + tag);
    const c = clone(doc);
    delete c.img; // the placeholder icon path contains "flame"
    if (c.system?.props) delete c.system.props.img;
    const s = JSON.stringify(c);
    const m = s.match(bad);
    if (m) throw new Error(`leftover reference to the Avatar in ${tag} (${doc.name}): ...${s.slice(Math.max(0, m.index - 40), m.index + 60)}...`);
  }
  ctx.log(`hina: Lord of Soul master ${id.container} (+4 children), PC copies ${cPc} / ${mgPc} / ${pPc} / ${dPc} / ${sPc}`);
}
