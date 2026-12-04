/**
 * Migration: 2026-11-29-symbolist-wave1  (Symbolism + Symbols of Truth, Forbiddance, Metamorphosis, Rebirth)
 * ---------------------------------------------------------------------------
 * High Fantasy Atlas p.146-151. Plan + mockups approved by the user 2026-11-29.
 *   - world "Symbol of ..." items: the effect templates a bearer carries (one per choice), tagged "symbol" (hidden from the
 *     Skill menu: they are created through Symbolism), glyph icon. Actor copies get the tag and icon only.
 *   - Symbolism, every copy: an Active skill that counts as the Inventory action, its rows (_symbolist-data.js).
 *   - two animation carriers (Item.SymbolistFx00001 / 00002, folder of "FX: Revive"): the approved mockup moves.
 * Rules text (descriptions) is the book's and is not touched. Idempotent.
 */
import { SYMBOLS, WAVE1, symbolEffects, ownerRows, symbolismRows, SYMBOLISM_PROPS, SYMBOLISM_ID, GLYPH, FX_ID, FX_CAM_ID } from "./_symbolist-data.js";
import * as S from "./_symbolist-anims.js";

export const key = "2026-11-29-symbolist-wave1";
export const description = "Symbolist wave 1: Symbolism and Zarg's four symbols automated, with the approved animations.";

const M = "fabula-ultima-companion";
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function copiesOf(id, name) {
  const out = [], w = game.items.get(id);
  if (w) out.push(w);
  const scan = (items) => { for (const it of items) if (it.name === name && (it.system?.uniqueId === id || !it.system?.uniqueId)) out.push(it); };
  for (const a of game.actors) scan(a.items);
  for (const s of game.scenes) for (const t of s.tokens) if (!t.actorLink && t.actor) scan(t.actor.items);
  return out;
}
const where = (it) => `${it.parent ? `${it.parent.name} / ` : ""}${it.name} (${it.id})`;

export async function migrate(game, log = () => {}) { return install(game, log, WAVE1, "Symbolist wave 1"); }

// wave 2 (2026-11-29-symbolist-wave2) runs the same install over all 19 symbols
export async function install(game, log, symbols = SYMBOLS, label = "Symbolist", skills = []) {
  const out = [];
  // 1. animation carriers
  const model = game.items.get("FxShared0Revive1");
  for (const [id, name, script, text] of [
    [FX_ID, "FX: Symbolist", S.FX_SCRIPT, "Shared animation: the Symbolist's symbols (paint, stamp, break, Truth, Forbiddance, Metamorphosis). Played through play_animation variants."],
    [FX_CAM_ID, "FX: Symbolist (camera)", S.CAM_SCRIPT, "Shared animation: Symbol of Rebirth. Played through play_animation variants."],
  ]) {
    const have = game.items.get(id);
    if (!have) {
      if (!model) { out.push(`! ${name}: no "FX: Revive" item to model it on`); continue; }
      const data = model.toObject();
      Object.assign(data, { _id: id, name, img: GLYPH("sorcery"), effects: [], flags: { [M]: { moveEngine: S.ENGINE_VERSION } } });
      data.system.uniqueId = id;
      Object.assign(data.system.props, { id, uuid: "Item." + id, name, img: GLYPH("sorcery"), description: `<p>${text}</p>`, skill_type: "Item", cost: "-", skill_target: "", effect_table: {}, reaction_config_table: {}, on_activate_effect_ref: "",
        animation_script: script, animation_preload_urls: "", animation_damage_timing_options: "default", animation_damage_timing_offset: "0" });
      await Item.createDocuments([data], { keepId: true });
      out.push(`+ ${name}`);
    } else if (have.system?.props?.animation_script !== script) {
      await have.update({ "system.props.animation_script": script, [`flags.${M}.moveEngine`]: S.ENGINE_VERSION });
      out.push(`~ ${name}: script`);
    }
  }
  // 2. the symbols
  for (const s of symbols) {
    for (const it of copiesOf(s.id, s.name)) {
      const upd = {};
      if (it.system?.props?.skill_tags !== "symbol") upd["system.props.skill_tags"] = "symbol";
      if (it.img !== GLYPH(s.key)) { upd.img = GLYPH(s.key); upd["system.props.img"] = GLYPH(s.key); }
      const own = ownerRows(s);
      if (own) for (const [field, rows] of [["effect_table", own.effects], ["reaction_config_table", own.reactions]]) {
        const old = it.system?.props?.[field] ?? {};
        if (Object.keys(old).length === rows.length && rows.every((r, i) => Object.entries(r).every(([k, v]) => same(old[String(i)]?.[k], v)))) continue;
        rows.forEach((r, i) => { upd[`system.props.${field}.${i}`] = r; });
      }
      if (own && it.system?.props?.isReaction !== true) upd["system.props.isReaction"] = true;
      if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${where(it)}`); }
    }
    const master = game.items.get(s.id);
    if (!master) { out.push(`! ${s.name}: no world item`); continue; }
    for (const want of symbolEffects(s)) {
      const ae = master.effects.get(want._id);
      if (!ae) { await master.createEmbeddedDocuments("ActiveEffect", [want], { keepId: true }); out.push(`+ ${s.name}: ${want.name}`); continue; }
      const now = { name: ae.name, img: ae.img, changes: ae.changes?.map?.((c) => ({ key: c.key, mode: c.mode, priority: c.priority, value: c.value })), description: ae.description, fu: ae.flags?.[M] };
      if (same(now, { name: want.name, img: want.img, changes: want.changes, description: want.description, fu: want.flags[M] })) continue;
      const { _id, ...rest } = want;
      await ae.update({ ...rest, [`flags.${M}.-=reactionConfig`]: null });
      await ae.update({ [`flags.${M}`]: want.flags[M] });
      out.push(`~ ${s.name}: ${want.name}`);
    }
  }
  // 3. Symbolism
  const rows = symbolismRows(symbols);
  for (const it of copiesOf(SYMBOLISM_ID, "Symbolism")) {
    const p = it.system?.props ?? {}, upd = {};
    for (const [k, v] of Object.entries(SYMBOLISM_PROPS)) if (p[k] !== v) upd[`system.props.${k}`] = v;
    const old = p.effect_table && typeof p.effect_table === "object" ? p.effect_table : {};
    // compare only what the rows say (the sheet adds blank columns)
    const matches = Object.keys(old).length === rows.length && rows.every((r, i) => Object.entries(r).every(([k, v]) => same(old[String(i)]?.[k], v)));
    if (!matches) {
      for (const k of Object.keys(old)) if (Number(k) >= rows.length) upd[`system.props.effect_table.-=${k}`] = null;
      rows.forEach((r, i) => { upd[`system.props.effect_table.${i}`] = r; });
    }
    if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${where(it)}: ${matches ? "fields" : "rows"}`); }
  }
  // 4. class and Heroic Skills (wave 3)
  for (const k of skills) {
    for (const it of copiesOf(k.id, k.name)) {
      const p = it.system?.props ?? {}, upd = {};
      for (const [f, v] of Object.entries(k.props ?? {})) if (p[f] !== v) upd[`system.props.${f}`] = v;
      for (const [f, rows] of [["effect_table", k.effects], ["reaction_config_table", k.reactions]]) {
        if (!rows) continue;
        const old = p[f] && typeof p[f] === "object" ? p[f] : {};
        if (Object.keys(old).length === rows.length && rows.every((r, i) => Object.entries(r).every(([c, v]) => same(old[String(i)]?.[c], v)))) continue;
        for (const o of Object.keys(old)) if (Number(o) >= rows.length) upd[`system.props.${f}.-=${o}`] = null;
        rows.forEach((r, i) => { upd[`system.props.${f}.${i}`] = r; });
      }
      if (Object.keys(upd).length) { await it.update(upd); out.push(`~ ${where(it)}`); }
      if (k.ae && !it.effects.some((e) => e.name === k.ae.name)) { await it.createEmbeddedDocuments("ActiveEffect", [{ ...k.ae, img: it.img }], { keepId: true }); out.push(`+ ${where(it)}: ${k.ae.name}`); }
    }
  }
  if (!out.length) out.push(`= ${label} already in place`);
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
