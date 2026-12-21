// ============================================================================
// Weighted keyword — pure rules.
//
//     node scripts/battle-director/weighted-rules.test.mjs
//
// "You can only perform one attack per turn with this weapon. You cannot
//  perform attacks without HR with this weapon."
// Pure module, so no Foundry globals are needed.
// ============================================================================

const {
  keywordListHasWeighted, isWeightedWeapon, weaponKey, weightedActorKey, weaponsForMode,
  modeDropsHighRoll, weightedBlockReason, weightedModeBlock, weightedAttackCommandBlock,
  WEIGHTED_REASON_ONCE: ONCE, WEIGHTED_REASON_HR: HR,
} = await import("./weighted-rules.js");

let failed = 0, passed = 0;
function eq(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { passed++; return; }
  failed++;
  console.log(`FAIL  ${label}\n      got  ${g}\n      want ${w}`);
}

const club   = { name: "Giant Club", uuid: "Actor.a.Item.club", actionKeywords: "Weighted" };
const morn   = { name: "Morning Star", uuid: "Actor.a.Item.ms", actionKeywords: "crush, weighted" };
const sword  = { name: "Sword", uuid: "Actor.a.Item.sw", actionKeywords: "pierce" };
const dagger = { name: "Dagger", uuid: "Actor.a.Item.dg", actionKeywords: "" };
const shieldGranted = { name: "Sword", uuid: "Actor.a.Item.sw2", actionKeywords: "", weighted: true };

// ── keyword ──────────────────────────────────────────────────────────────────
eq("bare",            keywordListHasWeighted("weighted"), true);
eq("case + list",     keywordListHasWeighted("Crush, WEIGHTED\npierce"), true);
eq("array",           keywordListHasWeighted(["pierce", " weighted "]), true);
eq("substring no",    keywordListHasWeighted("overweighted"), false);
eq("empty",           keywordListHasWeighted(""), false);
eq("weapon kw",       isWeightedWeapon(club), true);
eq("weapon stamp",    isWeightedWeapon(shieldGranted), true);
eq("plain weapon",    isWeightedWeapon(sword), false);
eq("null weapon",     isWeightedWeapon(null), false);
eq("key uuid",        weaponKey(club), "Actor.a.Item.club");
eq("key name",        weaponKey({ name: "Claw" }), "Claw");
eq("actor key token", weightedActorKey({ tokenUuid: "Scene.s.Token.t", actorId: "a" }), "Scene.s.Token.t");
eq("actor key id",    weightedActorKey({ actorId: "a" }), "a");

// ── mode mapping (mirrors state-handlers weaponsUsed) ────────────────────────
const kit = { mainWeapon: club, offWeapon: dagger, multiAttack: { count: 3, keepHr: true }, virtualAttacks: [sword] };
eq("main",      weaponsForMode("main", kit).map((w) => w.name), ["Giant Club"]);
eq("off",       weaponsForMode("off", kit).map((w) => w.name), ["Dagger"]);
eq("twf",       weaponsForMode("two-weapon", kit).map((w) => w.name), ["Giant Club", "Dagger"]);
eq("twf off1",  weaponsForMode("two-weapon-off-first", kit).map((w) => w.name), ["Dagger", "Giant Club"]);
eq("multi x3",  weaponsForMode("two-weapon-multi", kit).length, 3);
eq("virtual",   weaponsForMode("virtual:0", kit).map((w) => w.name), ["Sword"]);
eq("hr twf",    modeDropsHighRoll("two-weapon"), true);
eq("hr multi keep", modeDropsHighRoll("two-weapon-multi", { keepHr: true }), false);
eq("hr multi drop", modeDropsHighRoll("two-weapon-multi", { keepHr: false }), true);
eq("hr main",   modeDropsHighRoll("main"), false);

// ── clause 1: one attack per turn ───────────────────────────────────────────
eq("first swing ok",       weightedModeBlock("main", { mainWeapon: club }), null);
eq("second swing blocked", weightedModeBlock("main", { mainWeapon: club, usedKeys: [club.uuid] }), ONCE);
eq("other weapon ok",      weightedModeBlock("off", { mainWeapon: club, offWeapon: dagger, usedKeys: [club.uuid] }), null);
eq("non-weighted repeat",  weightedModeBlock("main", { mainWeapon: sword, usedKeys: [sword.uuid] }), null);
eq("multi keepHr blocked", weightedModeBlock("two-weapon-multi", { mainWeapon: club, multiAttack: { count: 2, keepHr: true } }), ONCE);
eq("multi plain ok",       weightedModeBlock("two-weapon-multi", { mainWeapon: sword, multiAttack: { count: 2 } }), null);

// ── clause 2: no attacks without HR ─────────────────────────────────────────
eq("twf weighted main",    weightedModeBlock("two-weapon", { mainWeapon: club, offWeapon: dagger }), HR);
eq("twf weighted off",     weightedModeBlock("two-weapon-off-first", { mainWeapon: dagger, offWeapon: morn }), HR);
eq("twf plain ok",         weightedModeBlock("two-weapon", { mainWeapon: sword, offWeapon: dagger }), null);
eq("multi drops HR",       weightedModeBlock("two-weapon-multi", { mainWeapon: club, multiAttack: { count: 2 } }), HR);
eq("free hrAsZero",        weightedModeBlock("main", { mainWeapon: club, grant: { hrAsZero: true } }), HR);
eq("free hrAsZero plain",  weightedModeBlock("main", { mainWeapon: sword, grant: { hrAsZero: true } }), null);
eq("free attack w/ HR ok", weightedModeBlock("main", { mainWeapon: club, grant: { hrAsZero: false } }), null);
eq("free attack 2nd swing", weightedModeBlock("main", { mainWeapon: club, grant: {}, usedKeys: [club.uuid] }), ONCE);
eq("chain strike exempt",  weightedModeBlock("main", { mainWeapon: club, grant: { chain: true, hrAsZero: true }, usedKeys: [club.uuid] }), null);
eq("shield-granted",       weightedModeBlock("main", { mainWeapon: shieldGranted, usedKeys: [shieldGranted.uuid] }), ONCE);
eq("raw list",             weightedBlockReason({ weapons: [club, club] }), ONCE);
eq("npc pseudo",           weightedModeBlock("npc", { mainWeapon: { name: "Smash", uuid: "Item.x", actionKeywords: "weighted" }, usedKeys: ["Item.x"] }), ONCE);

// ── whole Attack command ────────────────────────────────────────────────────
eq("cmd all blocked",  weightedAttackCommandBlock({ mainWeapon: club, usedKeys: [club.uuid] }), ONCE);
eq("cmd off rescues",  weightedAttackCommandBlock({ mainWeapon: club, offWeapon: dagger, usedKeys: [club.uuid] }), null);
eq("cmd virtual rescues", weightedAttackCommandBlock({ mainWeapon: club, virtualAttacks: [sword], usedKeys: [club.uuid] }), null);
eq("cmd hr grant",     weightedAttackCommandBlock({ mainWeapon: club, grant: { hrAsZero: true } }), HR);
eq("cmd fresh",        weightedAttackCommandBlock({ mainWeapon: club }), null);
eq("cmd no weapons",   weightedAttackCommandBlock({}), null);
eq("cmd solo double",  weightedAttackCommandBlock({ mainWeapon: club, offWeapon: club, usedKeys: [club.uuid] }), ONCE);

// ── Spider's Web (mode "two-weapon-flail") ──────────────────────────────────
{
  const { FLAIL_TWIN_MODE, isMeleeFlail, flailTwinWeapon } = await import("./weighted-rules.js");
  const flail   = { name: "Flail", uuid: "Actor.a.Item.fl", weaponType: "Flail", range: "Melee", actionKeywords: "" };
  const flail2  = { name: "Chain Whip", uuid: "Actor.a.Item.fl2", weaponType: "Flail", range: "Melee", actionKeywords: "" };
  const rflail  = { name: "Bolas", uuid: "Actor.a.Item.bo", weaponType: "Flail", range: "Ranged", actionKeywords: "" };
  const wflail  = { name: "Morning Flail", uuid: "Actor.a.Item.mf", weaponType: "Flail", range: "Melee", actionKeywords: "weighted" };
  const msword  = { name: "Sword", uuid: "Actor.a.Item.sw", weaponType: "Sword", range: "Melee", actionKeywords: "" };
  const unarmed = { name: "Unarmed Strike", uuid: "Item.unarmed", weaponType: "Brawling", range: "Melee", unarmed: true };
  const quick   = { count: 3, keepHr: false };   // a quick / multi-strike flail

  eq("sw mode id",           FLAIL_TWIN_MODE, "two-weapon-flail");
  eq("sw melee flail",       isMeleeFlail(flail), true);
  eq("sw ranged flail no",   isMeleeFlail(rflail), false);
  eq("sw sword no",          isMeleeFlail(msword), false);
  eq("sw sword alias flail", isMeleeFlail(msword, ["flail"]), true);
  eq("sw unarmed no",        isMeleeFlail({ ...unarmed, weaponType: "Flail" }), false);

  // legality: one melee flail, no other weapon
  eq("sw lone flail main",   flailTwinWeapon({ mainWeapon: flail })?.name, "Flail");
  eq("sw lone flail off",    flailTwinWeapon({ offWeapon: flail })?.name, "Flail");
  eq("sw + unarmed off ok",  flailTwinWeapon({ mainWeapon: flail, offWeapon: unarmed })?.name, "Flail");
  eq("sw two-handed (same item both slots)", flailTwinWeapon({ mainWeapon: flail, offWeapon: { ...flail, hand: "off" } })?.name, "Flail");
  eq("sw + sword no",        flailTwinWeapon({ mainWeapon: flail, offWeapon: msword }), null);
  eq("sw + 2nd flail no",    flailTwinWeapon({ mainWeapon: flail, offWeapon: flail2 }), null);
  eq("sw + armor-slot no",   flailTwinWeapon({ mainWeapon: flail, thirdWeapon: msword }), null);
  eq("sw non-flail no",      flailTwinWeapon({ mainWeapon: msword }), null);
  eq("sw ranged flail no",   flailTwinWeapon({ mainWeapon: rflail }), null);
  eq("sw nothing held",      flailTwinWeapon({ mainWeapon: unarmed, offWeapon: unarmed }), null);
  eq("sw isFlail override",  flailTwinWeapon({ mainWeapon: msword, isFlail: () => true })?.name, "Sword");

  // passes: exactly two, same weapon, whatever multi-strike the weapon has (quick)
  eq("sw two passes",        weaponsForMode(FLAIL_TWIN_MODE, { mainWeapon: unarmed, flailWeapon: flail }).map((w) => w.name), ["Flail", "Flail"]);
  eq("sw quick still two",   weaponsForMode(FLAIL_TWIN_MODE, { mainWeapon: flail, flailWeapon: flail, multiAttack: quick }).length, 2);
  eq("sw no flail no passes", weaponsForMode(FLAIL_TWIN_MODE, { mainWeapon: flail }).length, 0);
  // two-weapon rules: HR 0 (no keepHr escape), and the prefix the multi / Chain blocks key on
  eq("sw drops HR",          modeDropsHighRoll(FLAIL_TWIN_MODE), true);
  eq("sw drops HR quick keepHr", modeDropsHighRoll(FLAIL_TWIN_MODE, { count: 3, keepHr: true }), true);
  eq("sw two-weapon prefix", FLAIL_TWIN_MODE.startsWith("two-weapon"), true);
  // Weighted: a Weighted flail cannot swing without HR
  eq("sw weighted flail",    weightedModeBlock(FLAIL_TWIN_MODE, { flailWeapon: wflail }), HR);
  eq("sw plain flail ok",    weightedModeBlock(FLAIL_TWIN_MODE, { flailWeapon: flail }), null);
}

// ── Two-weapon damage % (house rule 2026-12-21) ─────────────────────────
{
  const { modeTakesTwoWeaponDamagePct: takes, applyTwoWeaponDamagePct: apply,
    normalizeTwoWeaponDamagePct: norm, TWO_WEAPON_DAMAGE_PCT_DEFAULT: DEF } = await import("./weighted-rules.js");
  eq("twd default 100", DEF, 100);
  // Which modes take it: every two-weapon pass but combo weapons.
  eq("twd two-weapon",   takes("two-weapon"), true);
  eq("twd off-first",    takes("two-weapon-off-first"), true);
  eq("twd triple",       takes("two-weapon-triple"), true);
  eq("twd flail twin",   takes("two-weapon-flail"), true);
  eq("twd combo weapon", takes("two-weapon-multi"), false);
  eq("twd main",         takes("main"), false);
  eq("twd off",          takes("off"), false);
  eq("twd npc",          takes("npc"), false);
  eq("twd virtual",      takes("virtual:0"), false);
  eq("twd null",         takes(null), false);
  // 100 = no change (the shipped value)
  eq("twd 100 keeps",    apply(38, "two-weapon", 100), 38);
  // 75%: Zarg's arrow 38 → 28.5 → 29 (rounded up, like efficiency)
  eq("twd 75 zarg",      apply(38, "two-weapon", 75), 29);
  eq("twd 75 even",      apply(40, "two-weapon", 75), 30);
  eq("twd 75 triple",    apply(15, "two-weapon-triple", 75), 12);
  eq("twd 50",           apply(38, "two-weapon", 50), 19);
  // Not two-weapon / combo weapon / zero damage: untouched
  eq("twd main untouched",  apply(38, "main", 75), 38);
  eq("twd combo untouched", apply(38, "two-weapon-multi", 75), 38);
  eq("twd zero stays 0",    apply(0, "two-weapon", 75), 0);
  // Bad settings fall back / clamp
  eq("twd NaN → 100",    norm("abc"), 100);
  eq("twd null → 100",   norm(undefined), 100);
  eq("twd clamp low",    norm(-5), 0);
  eq("twd clamp high",   norm(500), 200);
  eq("twd bad pct keeps", apply(38, "two-weapon", "abc"), 38);
}

console.log(`\nweighted-rules: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
