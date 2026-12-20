// soul-gifts/blanche-kg.mjs - Blanche's gift "Soul Invocation" and the King Gorger changes (S3).
// Replayable: every step is idempotent.
//  blanche 1. Gift item "Soul Invocation" (folder Unique Skill/Blanche) + Blanche's copy: carries the always-on
//             soul (poison) wellspring as a transfer AE.
//          2. Blanche's Invocation COPY: Soul Blast, Soul Hex, Blight, Soul Leech, gated on the gift.
//  kg      3. Element Gorge: Poison joins the name pool of its one draw row. The engine announces the element that
//             landed (creature_status_applied under the drawn effect's own name).
//          4. Elemental Overflow: one reaction per element, fired by that announcement, so it always matches THIS
//             Gorge. Turn-start and MP-gain triggers removed, conflict-start reset kept.
// Touched: Blanche's copies and King Gorger A8vBJMBvMT9ON8O4 only. Never class masters, class-template actors,
// Chiyo, or King Gorger (Wild) LjS3Wbt3kjtr3peY.
import * as L from "./lib.mjs";

const NS = "fabula-ultima-companion";
const clone = (o) => JSON.parse(JSON.stringify(o));
const rowsOf = (t) => Object.keys(t || {}).sort((a, b) => a - b).map((k) => t[k]).filter((r) => r && !r.$deleted);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const SOUL_GREEN = "#6fd88a";
const SOUL_WAVE = "#2ea866";
const ICON = "icons/magic/unholy/strike-body-life-soul-green.webp";

// Replace tables/props of one item in a single staged update. Local because lib.setTableRows cannot pass
// allowKeyRemoval, and the Overflow / Gorge tables lose columns. Call it LAST for a document: a later lib
// update of the same document would drop the option.
async function editItem(ctx, ref, { tables = {}, props = {}, donor, allowColumns = {} }) {
  const [col, key] = L.itemKey(ref);
  await ctx.store.update(col, key, "Item", (doc) => {
    const next = { ...clone(props) };
    for (const [name, rows] of Object.entries(tables)) next[name] = Object.fromEntries(rows.map((r, i) => [String(i), clone(r)]));
    L.assertProps({ name: doc.name, system: { props: next } }, donor, { allowColumns });
    Object.assign(doc.system.props, next);
    return doc;
  }, { allowKeyRemoval: true });
}

function swapOnce(text, from, to, what) {
  const s = String(text);
  if (s.includes(to)) return s;
  if (s.split(from).length !== 2) throw new Error(`${what}: anchor not found exactly once: ${from}`);
  return s.replace(from, () => to);
}

export async function build(ctx) {
  if (ctx.wants("blanche")) await buildBlanche(ctx);
  if (ctx.wants("kg")) await buildKingGorger(ctx);
}

// ======================================================================== Blanche
const INV_COPY = "wecgr398559brY1I";
const GIFT = "Soul Invocation";
const GIFT_DONOR = "DtPQJJvCVSYfFWLF"; // Elegance Showmanship master: a passive whose whole effect is one transfer AE
const GATE = "HAS_SKILL_SOUL_INVOCATION >= 1 && WELLSPRING_POISON_AVAILABLE";

const GIFT_DESC = `<p>The <strong>soul wellspring</strong> is always available to you, wherever you are. When you perform an <strong>invocation</strong>, you may choose one of these:</p><ul><li><strong>Soul Blast:</strong> the target suffers <strong>30 Poison</strong> damage.</li><li><strong>Soul Hex:</strong> the target suffers <strong>5</strong> extra damage from <strong>Poison</strong> and <strong>Dark</strong> sources until the start of your next turn. It is a <strong>“hex” invocation</strong>.</li><li><strong>Blight:</strong> the target suffers <strong>20 Poison</strong> damage and is <strong>Poisoned</strong>.</li><li><strong>Soul Leech:</strong> the target loses <strong>40</strong> Mind Points. You recover <strong>half</strong> of the Mind Points it actually lost (rounded down).</li></ul><p>The amounts are those of a character of level 40 or higher, and follow your level like your other invocations.</p><p><em>A gift of the soul Nidhogg left behind: it belongs to you alone.</em></p>`;
const INV_DESC_ADD = `<p><strong>Soul Invocation</strong> <em>(Nidhogg’s gift)</em>: the <strong>soul wellspring</strong> is always available to you. It offers <strong>Soul Blast</strong>, <strong>Soul Hex</strong>, <strong>Blight</strong> and <strong>Soul Leech</strong>.</p>`;

async function buildBlanche(ctx) {
  const blanche = await ctx.actorId("Blanche");

  // ---- 1. gift item ----------------------------------------------------------------
  const masterId = ctx.id("master:" + GIFT);
  const gDonorRef = { kind: "master", id: GIFT_DONOR };
  const gDonor = await ctx.read(gDonorRef);
  if (gDonor?.name !== "Elegance Showmanship") throw new Error("gift donor not found / renamed");
  const bundle = await L.cloneDonor(ctx, gDonorRef, {
    id: masterId, name: GIFT, img: ICON, folder: ctx.folders.blanche, keepEffects: false,
    props: { name: GIFT, class: "Unique", description: GIFT_DESC, level: "1", max_level: "1", isHeroic: false, heroic_requirement: "", skill_type: "Passive" },
  });
  const aeDonor = (await ctx.readEffects(gDonorRef)).find((e) => e.transfer);
  if (!aeDonor) throw new Error("gift AE donor missing");
  const well = clone(aeDonor);
  well._id = ctx.id("ae:master:" + GIFT);
  well.name = GIFT; well.img = ICON; well.origin = null; well.statuses = []; well.transfer = true; well.disabled = false;
  well.description = "<p>The <strong>soul wellspring</strong> is always available to Blanche’s invocations.</p>";
  well.changes = [{ key: `flags.${NS}.wellspring_poison`, mode: 5, priority: 20, value: "1" }];
  well.flags["custom-system-builder"] = { ...well.flags["custom-system-builder"], originalId: well._id, originalParentId: masterId, originalUuid: `Item.${masterId}.ActiveEffect.${well._id}` };
  well._stats = { ...well._stats, createdTime: null };
  bundle.effects.push(well);
  bundle.item.effects = [well._id];
  await L.ensureMaster(ctx, bundle, { folder: ctx.folders.blanche });
  const pcId = await L.ensurePcCopy(ctx, { actorId: blanche, masterId });

  // ---- 2. Invocation copy ----------------------------------------------------------
  const ref = { kind: "pc", actorId: blanche, id: INV_COPY };
  const inv = await ctx.read(ref);
  if (inv?.name !== "Invocation") throw new Error("Blanche's Invocation copy not found");
  const fx = await ctx.readEffects(ref);
  const pyro = fx.find((e) => e.name === "Pyro Hex");
  if (!pyro || pyro.changes.length !== 2) throw new Error("Pyro Hex AE not in the expected shape");
  const newAE = (name) => {
    const ae = clone(pyro);
    ae._id = ctx.id(`ae:pc:Blanche:Invocation:${name}`);
    ae.name = name; ae.img = ICON; ae.origin = null;
    ae._stats = { ...ae._stats, createdTime: null };
    ae.flags["custom-system-builder"] = { ...ae.flags["custom-system-builder"], originalId: ae._id, originalParentId: INV_COPY, originalUuid: `Actor.${blanche}.Item.${INV_COPY}.ActiveEffect.${ae._id}` };
    return ae;
  };
  const hex = newAE("Soul Hex");
  hex.statuses = ["fud-hex-soul"];
  hex.changes = ["poison", "dark"].map((e, i) => ({ ...clone(pyro.changes[i]), key: `flags.${NS}.damage_taken_increased_${e}` }));
  hex.flags[NS].hexElements = ["poison", "dark"];
  await L.ensureAE(ctx, ref, hex);

  // Soul Leech: the drain is a plain negative MP grant (like Smoke). The engine then reports the MP that really
  // left the target as creature_lose_resource, amount = the clamped delta. This AE, on Blanche only while the
  // action resolves, listens for that and pays half. It exists only for Soul Leech, so Smoke, Chill and Thunder
  // (same origin "Invocation") never pay her.
  const leech = newAE("Soul Leech");
  leech.description = "<p>Blanche recovers half of the Mind Points that <strong>Soul Leech</strong> takes from its target (rounded down).</p>";
  leech.statuses = ["fud-soul-leech"];
  leech.changes = [];
  leech.system = { tags: [] };
  delete leech.flags[NS].hexElements; delete leech.flags[NS].hexVulnerability;
  leech.flags[NS].reactionConfig = {
    name: "Soul Leech",
    reaction_config_table: {
      0: { $deleted: false, condition_formula: "CAUSE_IS_SELF == 1", reaction_cause_filter: "grant", reaction_effect_ref: "slc_recover", reaction_origin_filter: "Invocation", reaction_passive_mode: "force", reaction_resource_filter: "mp", reaction_source: "all", reaction_trigger: "creature_lose_resource" },
      1: { $deleted: false, condition_formula: "", reaction_effect_ref: "slc_end", reaction_passive_mode: "force", reaction_source: "self", reaction_trigger: "creature_finishes_action" },
    },
    effect_table: {
      0: { $deleted: false, effect_kind: "grant", effect_label: "slc_recover", grant_amount: "floor(TRIGGER_AMOUNT / 2)", grant_resource: "mp", target_ref: "self" },
      1: { $deleted: false, ae_template_ref: "Soul Leech", count: "all", effect_kind: "remove_ae", effect_label: "slc_end", target_ref: "self" },
    },
  };
  await L.ensureAE(ctx, ref, leech);

  const donor = clone(inv);
  const p = inv.system.props;
  const mine = ["soul_blast", "soul_hex", "blight", "blight_dmg", "blight_status", "soul_leech", "soul_leech_mark", "soul_leech_drain"];
  const rows = rowsOf(p.effect_table).filter((r) => !mine.includes(r.effect_label));
  const take = (label) => {
    const r = rows.find((x) => x.effect_label === label);
    if (!r) throw new Error(`Invocation donor row missing: ${label}`);
    return clone(r);
  };
  const menuText = (text, from, to) => {
    if (!String(text).includes(from)) throw new Error(`menu text changed: ${from}`);
    return String(text).replace(from, to);
  };
  const blast = take("pyro_blast");
  Object.assign(blast, { effect_label: "soul_blast", menu_label: "Soul Blast", menu_color: SOUL_GREEN, damage_element: "poison", condition_formula: GATE, menu_description: menuText(blast.menu_description, "fire damage", "poison damage") });
  const hexRow = take("pyro_hex");
  Object.assign(hexRow, { effect_label: "soul_hex", menu_label: "Soul Hex", menu_color: SOUL_GREEN, ae_template_ref: "Soul Hex", condition_formula: `${GATE} && AE_COUNT_BENDING == 0`, menu_description: menuText(hexRow.menu_description, "earth & ice", "poison & dark") });
  const blight = take("burst");
  Object.assign(blight, { effect_label: "blight", menu_label: "Blight", menu_color: SOUL_GREEN, chain_steps: "blight_dmg, blight_status", condition_formula: GATE, menu_description: menuText(blight.menu_description, "fire damage; target is Shaken", "poison damage; target is Poisoned") });
  const blightDmg = Object.assign(take("burst_dmg"), { effect_label: "blight_dmg", damage_element: "poison" });
  const blightStatus = Object.assign(take("burst_status"), { effect_label: "blight_status", ae_template_ref: "Poisoned" });
  const leechRow = take("smoke");
  Object.assign(leechRow, { effect_label: "soul_leech", menu_label: "Soul Leech", menu_color: SOUL_GREEN, chain_steps: "soul_leech_mark, soul_leech_drain", condition_formula: GATE, menu_description: menuText(leechRow.menu_description, "MP and is Weak.", "MP; you recover half of what it lost.") });
  const leechMark = Object.assign(take("burst_status"), { effect_label: "soul_leech_mark", ae_template_ref: "Soul Leech", ae_duplicate_mode: "replace", ae_duration_rounds: "1", target_ref: "self",
    // In a conflict only (IN_CONFLICT is 1 in the Free Round too, where ROUND is 0): creature_finishes_action (which removes the marker) and the MP event it listens to exist nowhere else,
    // so outside one the marker would linger and her next Smoke would pay her.
    condition_formula: "IN_CONFLICT > 0" });
  const leechDrain = Object.assign(take("smoke_drain"), { effect_label: "soul_leech_drain" });
  const menu = rows.find((r) => r.effect_label === "inv_menu");
  if (!menu) throw new Error("inv_menu missing");
  const options = ["soul_blast", "soul_hex", "blight", "soul_leech"];
  const addTo = (list, items) => { const cur = String(list).split(",").map((s) => s.trim()).filter(Boolean); return [...cur.filter((x) => !items.includes(x)), ...items].join(", "); };
  menu.menu_option_refs = addTo(menu.menu_option_refs, options);
  rows.push(blast, hexRow, blight, blightDmg, blightStatus, leechRow, leechMark, leechDrain);

  const desc = String(p.description).includes(INV_DESC_ADD) ? p.description : `${p.description}${INV_DESC_ADD}`;
  await editItem(ctx, ref, {
    donor, tables: { effect_table: rows },
    props: { description: desc, skill_tags: addTo(p.skill_tags, [...options.map((o) => `wspoison@${o}`), "invhex@soul_hex"]) },
  });
  ctx.log(`blanche: gift master ${masterId} (AE ${well._id}) pc ${pcId}; Invocation ${INV_COPY} AEs Soul Hex ${hex._id}, Soul Leech ${leech._id}`);
}

// ==================================================================== King Gorger
const KG = "A8vBJMBvMT9ON8O4";
const GORGE = "y1tW2wC0N3fPHPy8";
const OVERFLOW = "qOTsQhU2UyRBAuLu";
const ELEMS = ["fire", "ice", "earth", "bolt", "air", "poison"];

async function buildKingGorger(ctx) {
  const kg = await ctx.readActor(KG);
  if (!kg || !/^King Gorger/.test(kg.name) || /wild/i.test(kg.name)) throw new Error(`King Gorger ${KG} not found (${kg?.name})`);

  // ---- 3. Element Gorge --------------------------------------------------------------
  {
    const ref = { kind: "pc", actorId: KG, id: GORGE };
    const it = await ctx.read(ref);
    if (it?.name !== "Element Gorge") throw new Error("Element Gorge not found");
    const fx = await ctx.readEffects(ref);
    const air = fx.find((e) => e.name === "Element Gorge (Air)");
    if (!air) throw new Error("Element Gorge (Air) missing");
    const poisonAE = clone(air);
    poisonAE._id = ctx.id("ae:kg:Element Gorge (Poison)");
    poisonAE.name = "Element Gorge (Poison)";
    poisonAE.description = air.description.replace("<strong>Air</strong>", "<strong>Poison</strong>");
    poisonAE.changes = [{ ...clone(air.changes[0]), key: "affinity_9" }];
    poisonAE.flags[NS].elementGorge = "poison";
    for (const e of ELEMS) if (e !== "poison" && !fx.some((x) => x.name === `Element Gorge (${cap(e)})`)) throw new Error(`Element Gorge AE missing: ${e}`);
    poisonAE.statuses = ["fud-element-gorge-poison"];
    await L.ensureAE(ctx, ref, poisonAE);

    const donor = clone(it);
    const p = it.system.props;
    const rows = rowsOf(p.effect_table).map(clone);
    const draw = rows.find((r) => r.effect_label === "eg_shift");
    if (!draw || !draw.ae_pool_skip_existing) throw new Error("Element Gorge: eg_shift pool row not in the expected shape");
    // Elements the target already carries are skipped; with all six on it, one of the six is refreshed.
    draw.ae_name_pool = ELEMS.map((e) => `Element Gorge (${cap(e)})`).join("|");
    await editItem(ctx, ref, {
      donor, tables: { effect_table: rows },
      props: {
        description: swapOnce(p.description, "(air, bolt, earth, fire or ice)", "(air, bolt, earth, fire, ice or poison)", "Gorge description"),
        animation_script: swapOnce(p.animation_script, `air: "#5fd3c6" }`, `air: "#5fd3c6", poison: "${SOUL_GREEN}" }`, "Gorge animation palette"),
      },
    });
    ctx.log(`kg: Element Gorge ${GORGE} AE Poison ${poisonAE._id}`);
  }

  // ---- 4. Elemental Overflow -----------------------------------------------------------
  {
    const ref = { kind: "pc", actorId: KG, id: OVERFLOW };
    const it = await ctx.read(ref);
    if (it?.name !== "Elemental Overflow") throw new Error("Elemental Overflow not found");
    const ice = (await ctx.readEffects(ref)).find((e) => e.name === "Elemental Overflow (Ice)");
    if (!ice) throw new Error("Elemental Overflow (Ice) missing");
    const ae = clone(ice);
    ae._id = ctx.id("ae:kg:Elemental Overflow (Poison)");
    ae.name = "Elemental Overflow (Poison)";
    ae.description = "<p>King Gorger belches a <strong>Soul Wellspring</strong> onto the battlefield. Every creature's <strong>Poison</strong> damage is increased by 10 until the start of King Gorger's next turn.</p>";
    ae.changes = [{ ...clone(ice.changes[0]), key: `flags.${NS}.wellspring_poison` }];
    ae.statuses = ["fud-elemental-overflow-poison"];
    const f = ae.flags[NS];
    f.wellspring = "poison"; f.tokenTint = SOUL_GREEN; f.waveColor = SOUL_WAVE;
    f.reactionConfig.effect_table[0].effect_label = "eo_poison_bonus";
    f.reactionConfig.reaction_config_table[0].reaction_effect_ref = "eo_poison_bonus";
    f.reactionConfig.reaction_config_table[0].condition_formula = "TRIGGER_DAMAGE_IS_POISON == 1";
    await L.ensureAE(ctx, ref, ae);

    const donor = clone(it);
    const p = it.system.props;
    const old = (label) => { const r = rowsOf(p.effect_table).find((x) => x.effect_label === label); if (!r) throw new Error(`Overflow row missing: ${label}`); return clone(r); };
    const reset = rowsOf(p.reaction_config_table).find((r) => r.reaction_trigger === "conflict_start" && r.reaction_effect_ref === "eo_reset");
    if (!reset) throw new Error("conflict_start reset row missing");
    const chains = ELEMS.map((e) => ({ $deleted: false, chain_steps: `eo_spend,eo_surge_${e},eo_wave`, effect_kind: "chain", effect_label: `eo_chain_${e}` }));
    const surges = ELEMS.map((e) => ({
      $deleted: false, ae_duplicate_mode: "replace_family", ae_duration_rounds: "1", ae_family: "elemental-overflow",
      ae_template_ref: `Elemental Overflow (${cap(e)})`, effect_kind: "apply_ae", effect_label: `eo_surge_${e}`, target_ref: "field",
    }));
    const reactions = ELEMS.map((e) => ({
      $deleted: false, condition_formula: "CAUSE_IS_SELF == 1 && CUR_MP >= 50", reaction_effect_ref: `eo_chain_${e}`, reaction_passive_mode: "force",
      reaction_source: "all", reaction_source_skill: "Element Gorge", reaction_status_filter: `Element Gorge (${cap(e)})`, reaction_trigger: "creature_status_applied",
    }));
    await editItem(ctx, ref, {
      donor, allowColumns: { reaction_config_table: ["reaction_source_skill", "reaction_status_filter"] },
      tables: { effect_table: [old("eo_spend"), ...chains, ...surges, old("eo_wave"), old("eo_reset")], reaction_config_table: [...reactions, clone(reset)] },
      props: {
        description: `<p>After King Gorger hits with <strong>Element Gorge</strong>, if it has <strong>50</strong> or more Mind Points, it spends 50 Mind Points to create a <strong>Wellspring</strong> of the same element it just gorged on (air, bolt, earth, fire, ice, or soul for poison): all damage of that type is increased by <strong>10</strong> until the start of King Gorger's next turn. Only one of King Gorger's Wellsprings can exist at a time.</p><p>If Element Gorge misses, King Gorger keeps its Mind Points.</p><p>King Gorger starts each conflict with <strong>0</strong> Mind Points.</p>`,
        animation_script: swapOnce(p.animation_script, `air: "#20c4a8" }`, `air: "#20c4a8", poison: "${SOUL_WAVE}" }`, "Overflow animation palette"),
      },
    });
    ctx.log(`kg: Elemental Overflow ${OVERFLOW} AE Poison ${ae._id}`);
  }
}
