// Two-weapon damage % (house rule 2026-12-21): the world setting twoWeaponDamagePct scales each
// attack of a two-weapon action, last step before affinity. Zarg (Double Arrow, lone bow) shoots
// the same target with the same forced dice at 100% and at 75%, two-weapon and single.
// Expect: 100% = unchanged; 75% = each arrow ceil(raw × 0.75) with a "Two-weapon fighting 75%"
// line; a single shot (mode main) is the same at both values.
// Run: node ../snapshot-runner/bin/run.mjs --snapshot snap-twf --code <sha> --canvas off --eval <this file>
const NS = "fabula-ultima-companion", KEY = "twoWeaponDamagePct";
const until = async (f, ms = 60000) => { for (let i = 0; i < ms / 100 && !f(); i++) await SC.realSleep(100); return !!f(); };
SC.pre("boot: test harness registered", await until(() => FUCompanion?.api?.test?.runDirectorAttackSimulate), null);
SC.pre("boot: tokens drawn", await until(() => (canvas?.tokens?.placeables?.length ?? 0) >= 3), canvas?.tokens?.placeables?.length ?? 0);
if (game.paused) await game.togglePause(false, true);
const T = FUCompanion.api.test;
SC.pre("setting registered, default 100", game.settings.settings.has(`${NS}.${KEY}`) && game.settings.get(NS, KEY) === 100, game.settings.get(NS, KEY));

const TARGET = "Test Target Enemy";
await SC.place(["Zarg", TARGET]);   // the battle profile does not place them
const zarg = game.actors.getName("Zarg");
SC.pre("Zarg carries Double Arrow and a bow", !!zarg?.items.getName("Double Arrow") && !!zarg?.items.find((i) => i.system?.props?.category === "Bow" && i.system?.props?.isEquipped === true), zarg?.items.map((i) => i.name));

async function shoot(mode) {
  const r = await T.runDirectorAttackSimulate({
    attackerTokenUuid: SC.token("Zarg").uuid, targetTokenUuids: [SC.token(TARGET).uuid],
    mode, force: { rA: 10, rB: 7 },
  });
  return {
    ok: r.ok, reason: r.reason ?? r.resolveError ?? null,
    passes: (r.passes ?? []).map((p) => (p.actionResult?.perTargetResults ?? []).map((x) => ({
      hit: x.hit, raw: x.rawDamage, damage: x.damage, affinity: x.affinity,
      twf: (x.damageModParts ?? []).filter((m) => /Two-weapon fighting/.test(m.source)),
    }))[0]),
  };
}
async function at(pct, mode) { await game.settings.set(NS, KEY, pct); return shoot(mode); }

const da100 = await at(100, "two-weapon");
const da75 = await at(75, "two-weapon");
const one100 = await at(100, "main");
const one75 = await at(75, "main");
await game.settings.set(NS, KEY, 100);
SC.note("results", { da100, da75, one100, one75 });

SC.pre("Double Arrow: two passes, all hit, both runs", da100.ok && da75.ok && da100.passes.length === 2 && da75.passes.length === 2 && [...da100.passes, ...da75.passes].every((p) => p?.hit), { da100, da75 });
SC.expect("100%: no two-weapon line on either arrow", da100.passes.map((p) => p.twf.length), "eq", [0, 0], { path: "real" });
SC.expect("75%: each arrow = ceil(100% raw × 0.75)", da75.passes.map((p) => p.raw), "eq", da100.passes.map((p) => Math.ceil(p.raw * 0.75)), { path: "real", evidence: { da100: da100.passes, da75: da75.passes } });
SC.expect("75%: the card breakdown names it", da75.passes.map((p) => p.twf.map((m) => m.source)), "eq", [["Two-weapon fighting 75%"], ["Two-weapon fighting 75%"]], { path: "real" });
SC.pre("single shot hit at both values", one100.ok && one75.ok && one100.passes[0]?.hit && one75.passes[0]?.hit, { one100, one75 });
SC.expect("single shot: same damage at 100% and 75%", one75.passes[0].raw, "eq", one100.passes[0].raw, { path: "real", evidence: { one100, one75 } });
SC.info("numbers for the user", { arrows100: da100.passes.map((p) => p.raw), arrows75: da75.passes.map((p) => p.raw), single: one100.passes[0].raw });
return await SC.end();
