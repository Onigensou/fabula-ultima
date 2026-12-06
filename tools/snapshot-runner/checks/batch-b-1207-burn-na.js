// batch-b-1207 #4 on an NA bearer: a registry-applied Burn (Opportunity: Affliction path)
// must land with the template's charges/lifetime/reactionConfig (Deva is RS since 12-05,
// so the main check only proved the RS path).
const NS = "fabula-ultima-companion";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1500);
if (game.paused) await game.togglePause(false, true);
const SE = await import("/modules/fabula-ultima-companion/scripts/battle-director/skill-effects.js");
const deva = game.actors.getName("Deva");
const party = ["Hina", "Blanche", "Keren", "Zarg"].map((n) => game.actors.getName(n));
const director = () => FUCompanion.api.experimental.battleDirector.getActiveDirector();
const reg = FUCompanion.api.activeEffectRegistry;
const burnStatus = (CONFIG.statusEffects ?? []).find((s) => /^burn$/i.test(String(s.name ?? s.label ?? "")));
const tpl = SE.resolveCanonicalConditionTemplate([burnStatus.id]);
out.template = { charges: tpl?.flags?.[NS]?.charges ?? null, lifetime: tpl?.flags?.[NS]?.lifetimeMode ?? null };
const all = []; let done = false;
globalThis.__bdLog = [];
const drain = setInterval(async () => {
  const b = globalThis.__bdLog; if (!b?.length) return;
  globalThis.__bdLog = []; all.push(...b.map((l) => String(l).slice(0, 240)));
  if (!done && b.some((l) => /TURN_START/.test(l))) {
    done = true;
    try {
      const dc = (director()?.dCombat?.combatants ?? []).find((c) => /^Keren/.test(c.name));
      const actor = dc?.tokenDoc?.actor ?? dc?.actorDoc;
      out.aff = SE.getConditionAffinityFor(actor, { statuses: [burnStatus.id], name: "Burn" });
      const { effectData } = reg.cloneEffectDataForApplication("status:" + burnStatus.id) ?? {};
      const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [effectData]);
      const f = ae.flags?.[NS] ?? {};
      out.burnAe = { on: actor.name, charges: f.charges ?? null, lifetime: f.directorAppliedBy?.lifetimeMode ?? null, adopted: !!f.bdAdopted, hasReaction: !!f.reactionConfig };
    } catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 500)); }
  }
}, 30);
try {
  await Promise.race([wait(600000).then(() => { throw new Error("sim timeout"); }),
    FUCompanion.api.experimental.sim.run({ enemies: [{ uuid: deva.uuid, quantity: 1 }], party: party.map((a) => a.uuid), maxRounds: 2, reactions: "apply", guests: false, startingZp: 0, pace: "fast" })]);
} catch (e) { out.errors.push("sim " + String(e?.stack ?? e).slice(0, 400)); }
clearInterval(drain);
out.ticks = all.filter((l) => /burn_dmg/.test(l)).slice(0, 5);
ok("#4 NA bearer (no Burn affinity)", out.aff == null, out.aff);
ok("#4 registry Burn on an NA bearer carries the template's charges + lifetime + reaction", out.burnAe && out.burnAe.adopted && out.burnAe.hasReaction && out.burnAe.charges === out.template.charges && out.burnAe.lifetime === (out.template.lifetime || "target_turn_end"), { ae: out.burnAe, tpl: out.template });
ok("#4 Burn ticked", out.ticks.length > 0, out.ticks);
return out;
