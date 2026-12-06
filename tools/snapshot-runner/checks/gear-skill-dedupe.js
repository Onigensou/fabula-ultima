// Gear-granted skills (12-06, v1.0.747): A = a gear child reaction sleeps while the wearer knows
// the skill; B = level-up counts only own copies.
//   cd Data/tools/fvtt-playwright
//   node ../snapshot-runner/bin/build-snapshot.mjs --profile valleyboss --snapshot snap-gsd
//   FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gsd --port 30198 --code fix/gear-skill-dedupe --eval <this> --dump <out>
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(1000);
const M = "/modules/fabula-ultima-companion/scripts/";
const SE = await import(M + "battle-director/skill-effects.js");
const SF = await import(M + "battle-director/skill-formulas.js");
const req = await import(M + "levelup-system/requirement-eval.js");
const LU = await import(M + "levelup-system/levelup-api.js");
try {
  const hina = game.actors.getName("Hina"), bl = game.actors.getName("Blanche");
  const armor = hina.items.get("SCdL3yGW9VO3LnOC");
  const own = hina.items.get("2wtmJwJBfSFmwHq8");
  const child = hina.items.find((i) => i.name === "Protect" && i.system.container === armor.id);
  ok("setup: Selfless child Protect present", !!child && !!own, { child: child?.id, own: own?.id });
  await armor.update({ "system.props.isEquipped": true });
  out.a1 = { child: SE.containerReactionInPlay(child, hina, {}), own: SE.containerReactionInPlay(own, hina, {}) };
  ok("A: armor on + own Protect → armor's copy sleeps, own live", out.a1.child === false && out.a1.own === true, out.a1);
  // Blanche: cape Provoke child, no own Provoke → the child stays live; SL = 1 + cape bonus
  const cape = bl.items.find((i) => /Matador Cape/.test(i.name));
  const prov = bl.items.find((i) => i.name === "Provoke" && i.system.container === cape?.id);
  out.bl = { live: prov ? SE.containerReactionInPlay(prov, bl, {}) : null, bonus: SF.skillLevelBonus(bl, prov), equipped: cape?.system.props.isEquipped };
  ok("A: Blanche (no own Provoke) keeps the cape's Provoke live, SL bonus +1", out.bl.live === true && out.bl.bonus === 1, out.bl);
  // B: read model with the own copy
  const protectRows = () => (LU.getState(hina.uuid)?.classes ?? []).flatMap((c) => (c.skills ?? []).filter((s) => /^protect$/i.test(s.name)).map((s) => ({ cls: c.name, key: s.key, level: s.level })));
  out.rows0 = protectRows();
  const guardianSkills = () => protectRows();
  const lvlWith = (guardianSkills()[0]?.level ?? null);
  out.idx = { own: req.indexActorSkills(hina).get("protect")?.item?.id, all: req.indexActorSkills(hina, { excludeContained: false }).get("protect")?.item?.id };
  // the 12-05 shape: no own copy, only the armor's
  await hina.deleteEmbeddedDocuments("Item", [own.id]);
  const lvlArmorOnly = (guardianSkills()[0]?.level ?? null); out.rows1 = protectRows();
  out.b = { lvlWith, lvlArmorOnly, held: req.indexActorSkills(hina).has("protect"), heldGear: req.indexActorSkills(hina, { excludeContained: false }).has("protect"),
    childLiveNow: SE.containerReactionInPlay(child, hina, {}) };
  ok("B: level-up window shows own Protect as learned", lvlWith === 1, out.b);
  ok("B: armor-only Protect shows as NOT learned (level 0)", lvlArmorOnly === 0 && out.b.held === false && out.b.heldGear === true, out.b);
  ok("A: with no own copy, the worn armor's Protect is live", out.b.childLiveNow === true, out.b);
  ok("B: indexActorSkills default skips the gear copy", out.idx.own === own.id, out.idx);
  const v = await LU.previewChange?.(hina.uuid, {});
  out.preview = v ? Object.keys(v) : null;
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 700)); }
return out;
