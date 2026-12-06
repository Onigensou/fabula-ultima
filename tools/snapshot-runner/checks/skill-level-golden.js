// Golden record of every skill level in the world, for before/after diffs of the gear-skill-level
// rule (12-06). Uses only entry points that exist on BOTH sides (main v1.0.747 and the branch):
//   - battle SL:        skill-formulas evaluateFormula("SL") + "SL_<NAME>"
//   - reaction SL:      window["oni.ReactionFormula"].evaluate("SL")
//   - reaction in play: skill-effects containerReactionInPlay (reaction carriers only)
//   - party menu:       party-menu-core skillSummary level + level bonuses
//   - passives:         every numeric system.props value on the actor (derived stats)
//   - skill menu:       skill-picker gatherSkillsForActor names (actors holding gear skills + party)
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile full --snapshot snap-gsl-full
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gsl-full --port 30199 --code <ref> --eval <this> --dump <out>
//   node <checks>/skill-level-golden-diff.cjs before.json after.json
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { actors: {}, errors: [], meta: {} };
for (let i = 0; i < 480 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
const M = "/modules/fabula-ultima-companion/scripts/";
const SF = await import(M + "battle-director/skill-formulas.js");
const SE = await import(M + "battle-director/skill-effects.js");
const SP = await import(M + "battle-director/skill-picker.js");
const PM = await import(M + "party-menu/party-menu-core.js");
const PE = await import(M + "party-menu/party-menu-effects.js");
const RF = window["oni.ReactionFormula"];
const GEAR = new Set(["accessory", "armor", "weapon", "shield"]);
const isSkill = (i) => String(i.system?.props?.skill_type ?? "").trim() !== "";
const ident = (name) => "SL_" + String(name).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const safe = (f) => { try { const v = f(); return typeof v === "number" && !Number.isFinite(v) ? String(v) : v; } catch (e) { return "ERR:" + String(e?.message ?? e).slice(0, 80); } };
const PARTY = new Set(["Hina", "Keren", "Blanche", "Zarg", "Kalina", "Hako", "RaiRai", "Solveig", "Pomme", "Willy", "Brandr"]);
let nSkills = 0;
for (const actor of game.actors.contents) {
  try {
    const a = { skills: {}, props: {}, menu: null };
    for (const [k, v] of Object.entries(actor.system?.props ?? {})) {
      if (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) && v.length < 16)) a.props[k] = Number(v);
    }
    let holdsGearSkill = false;
    for (const item of actor.items.contents) {
      if (!isSkill(item)) continue;
      nSkills++;
      const holder = actor.items.get(String(item.system?.container ?? ""));
      const gear = !!holder && GEAR.has(String(holder.system?.props?.item_type ?? "").toLowerCase());
      if (gear) holdsGearSkill = true;
      const resolver = SF.buildSkillResolver({ actor, skill: item });
      const rc = item.system?.props?.reaction_config_table;
      const s = safe(() => PM.skillSummary(item));
      a.skills[`${item.name}#${item.id}`] = {
        gear: gear ? `${holder.name}${holder.system?.props?.isEquipped ? " (worn)" : ""}` : null,
        sl: safe(() => SF.evaluateFormula("SL", resolver, -99)),
        slName: safe(() => SF.evaluateFormula(ident(item.name), resolver, -99)),
        rsl: safe(() => RF?.evaluate?.("SL", { reactorActor: actor, firingSkill: item })),
        inPlay: rc && typeof rc === "object" ? safe(() => SE.containerReactionInPlay(item, actor, {})) : null,
        pm: s && typeof s === "object" ? { level: s.level, bonus: (s.levelBonuses ?? []).reduce((n, b) => n + (Number(b.amount) || 0), 0), from: (s.levelBonuses ?? []).map((b) => `${b.source}:${b.amount}`).sort().join(",") } : s,
      };
      // gear copies: the item's own sheet fields except `level` (catches a CSB field computed from ${level}$)
      if (gear) {
        const ip = {};
        for (const [k, v] of Object.entries(item.system?.props ?? {})) {
          if (k === "level") continue;
          if (v === null || ["number", "boolean"].includes(typeof v)) ip[k] = v;
          else if (typeof v === "string") ip[k] = v.length > 160 ? `${v.length}:${v.slice(0, 60)}…${v.slice(-60)}` : v;
          else { const j = JSON.stringify(v) ?? ""; let h = 0; for (let i = 0; i < j.length; i++) h = (h * 31 + j.charCodeAt(i)) | 0; ip[k] = `obj:${j.length}:${h}`; }
        }
        a.skills[`${item.name}#${item.id}`].iprops = ip;
      }
    }
    // Status page rows (party menu, battle HUD, GM desk, unit inspect all read effectRowsOf)
    try {
      a.status = PE.effectRowsOf(actor).map((r) => `${r.name}|${(r.chips ?? []).map((c) => typeof c === "object" ? `${c.k ?? ""}${c.v ?? ""}` : String(c)).join(",")}|${r.inactive ? "off" : "on"}`).sort();
    } catch (e) { a.status = "ERR:" + String(e?.message ?? e).slice(0, 80); }
    if (holdsGearSkill || PARTY.has(actor.name)) {
      try {
        const cands = await SP.gatherSkillsForActor(actor);
        a.menu = cands.map((c) => `${c.name}|${c.source ?? ""}`).sort();
      } catch (e) { a.menu = "ERR:" + String(e?.message ?? e).slice(0, 80); }
    }
    out.actors[`${actor.name}#${actor.id}`] = a;
  } catch (e) { out.errors.push(`${actor.name}: ${String(e?.stack ?? e).slice(0, 300)}`); }
}
out.meta = { actors: game.actors.size, skills: nSkills, gateApi: Object.keys(FUCompanion.api.activeEffectConditionalGate ?? {}) };
return out;
