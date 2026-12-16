/**
 * Tamer rules (tamer-rules.js). Run: node tamer-rules.test.mjs
 */
import * as R from "./tamer-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};

// attitude
eq("flag wins", R.attitudeOf({ flag: "Angry", traits: "playful" }).attitude, "angry");
eq("traits: Succubus", R.attitudeOf({ traits: "Patient, Vain, Collects Favours, Never Strikes First" }), { attitude: "sneaky", why: "traits" });
eq("traits: playful fast", R.attitudeFromTraits("Playful, fast"), "eager");
eq("traits: wary cold", R.attitudeFromTraits("Wary, Cold"), "scared");
eq("traits: none → null", R.attitudeFromTraits("Ancient"), null);
const r1 = R.attitudeOf({ traits: "", seed: "tok-a" }), r2 = R.attitudeOf({ traits: "", seed: "tok-a" });
eq("seeded is stable", r1, r2);
eq("seeded is a roll", r1.why, "roll");
const spread = new Set(Array.from({ length: 40 }, (_, i) => R.attitudeOf({ seed: "t" + i }).attitude));
eq("seeded spreads over 4", spread.size, 4);

// DL / pairs
eq("dl", R.negotiationDL(50, 48), 12);
eq("dl min 7", R.negotiationDL(20, 50), 7);
eq("angry pair MIG", R.PAIR.angry, ["MIG", "WLP"]);

// eligibility
const T = { negotiate: 2, elite: false, extra: [] };
eq("soldier demon ok", R.canNegotiate({ species: "DEMON", rank: "soldier" }, T).ok, true);
eq("beast no", R.canNegotiate({ species: "beast", rank: "soldier" }, T).ok, false);
eq("beast with Expanded Party", R.canNegotiate({ species: "Beasts", rank: "soldier" }, { ...T, extra: ["beast"] }).ok, true);
eq("elite needs ER", R.canNegotiate({ species: "undead", rank: "elite" }, T).ok, false);
eq("elite with ER", R.canNegotiate({ species: "undead", rank: "elite" }, { ...T, elite: true }).ok, true);
eq("champion no", R.canNegotiate({ species: "undead", rank: "champion(2)" }, { ...T, elite: true }).ok, false);
eq("never", R.canNegotiate({ species: "demon", rank: "soldier", never: true }, T).ok, false);
eq("unleashed", R.canNegotiate({ species: "demon", rank: "soldier", unleashed: true }, T).ok, false);
eq("no skill", R.canNegotiate({ species: "demon", rank: "soldier" }, { negotiate: 0 }).ok, false);

// sections
eq("fail", R.talkSections({ total: 9, dl: 10 }), 0);
eq("pass", R.talkSections({ total: 10, dl: 10 }), 1);
eq("margin 3", R.talkSections({ total: 13, dl: 10 }), 2);
eq("margin 6", R.talkSections({ total: 16, dl: 10 }), 3);
eq("crit +2", R.talkSections({ total: 12, dl: 10, crit: true }), 3);
eq("crit under DL still passes", R.talkSections({ total: 6, dl: 10, crit: true }), 4);
eq("fumble", R.talkSections({ total: 20, dl: 10, fumble: true }), 0);
eq("verdict", [R.verdictOf({ sections: 2 }), R.verdictOf({ sections: 0 }), R.verdictOf({ sections: 0, fumble: true })], ["recruit", "refuse", "angry"]);

// price
eq("eager price", R.priceOf("eager", 4), { res: "mp", amount: 20, die: 4, label: "Mind Points", elite: false });
eq("sneaky elite", R.priceOf("sneaky", 3, { elite: true }).amount, 300);
eq("scared ip", R.priceOf("scared", 5).amount, 5);
eq("hp floor: equal refused", R.canPay(R.priceOf("angry", 4), { hp: 20 }).ok, false);
eq("hp floor: above ok", R.canPay(R.priceOf("angry", 4), { hp: 21 }).ok, true);
eq("mp exact ok", R.canPay(R.priceOf("eager", 4), { mp: 20 }).ok, true);
eq("zenit short", R.canPay(R.priceOf("sneaky", 6), { zenit: 100 }).ok, false);

// stock
const A = { key: "a", name: "Pip", attitude: "eager", rank: "soldier", rs: "fire", vu: "ice", attacks: [{ name: "Jab", element: "physical" }] };
const B = { key: "b", name: "Succubus", attitude: "sneaky", rank: "elite", rs: "dark", vu: "light", attacks: [{ name: "Rake", element: "dark" }, { name: "Kiss", element: "light" }] };
const C = { key: "c", name: "Hollow", attitude: "eager", rank: "soldier", spent: "scene1", attacks: [] };
eq("slots", R.usedSlots([A, B, C]), 4);
eq("cap", R.capOf({ negotiate: 3, expanded: 2 }), 5);
eq("room", R.roomFor([A, B], { rank: "soldier" }, 4), true);
eq("no room elite", R.roomFor([A, B], { rank: "elite" }, 4), false);
eq("room after release", R.roomFor([A, B], { rank: "elite" }, 4, ["b"]), true);
eq("attitudes (spent excluded)", R.attitudesCount([A, B, C], "scene1"), 2);
eq("attitudes (other scene counts)", R.attitudesCount([A, B, C], "scene2"), 2);
eq("max same (spent excluded)", R.attitudeMax([A, B, C], "scene1"), 1);
eq("max same", R.attitudeMax([A, B, C], "scene2"), 2);
eq("all-out dmg", R.allOutDamage([A, B, C], "scene2"), 4);
eq("intercept", R.interceptAmount(3, A, "Fire"), 24);
eq("intercept plain", R.interceptAmount(3, A, "ice"), 12);
eq("aff choices", R.affinityChoices({ fire: "RS", ice: "VU", dark: "IM", light: "AB", bolt: "RS" }), { rs: ["bolt", "fire"], vu: ["ice"] });
eq("aff from props", R.affinitiesFromProps({ affinity_4: "RS", affinity_8: "VU" }).dark, "RS");
eq("dmg bonus", [R.creatureDamageBonus(10), R.creatureDamageBonus(20), R.creatureDamageBonus(50)], [5, 10, 15]);

// fuse
const f = R.fuse(A, B, { parent: 1, attacks: [[0, 0], [1, 0]], name: "", key: "f" });
eq("fuse ok", f.ok, true);
eq("fuse parent", [f.creature.attitude, f.creature.rs, f.creature.vu, f.creature.rank], ["sneaky", "dark", "light", "soldier"]);
eq("fuse attacks", f.creature.attacks.map((x) => x.name), ["Jab", "Rake"]);
eq("fuse too many", R.fuse(A, B, { attacks: [[0, 0], [1, 0], [1, 1]] }).ok, false);
const fe = R.fuse(A, B, { attacks: [[0, 0], [1, 0], [1, 1]], eliteRecruitment: true });
eq("fuse elite 3", [fe.ok, fe.creature.rank], [true, "elite"]);
eq("fuse same", R.fuse(A, A, { attacks: [[0, 0]] }).ok, false);
eq("default name", R.defaultFuseName({ name: "Nox Hound" }, { name: "Imp" }), "Nomp");

// unleash
eq("cap book", R.unleashCap(10, 2), 10);
eq("cap house", R.unleashCap(50, 4), 50);
eq("cap house sl1", R.unleashCap(50, 1), 35);
eq("eligible", R.unleashEligible({ species: "undead", rank: "soldier", level: 30 }, 35), true);
eq("over cap", R.unleashEligible({ species: "undead", rank: "soldier", level: 40 }, 35), false);
eq("beast no", R.unleashEligible({ species: "beast", rank: "soldier", level: 10 }, 35), false);
eq("elite no", R.unleashEligible({ species: "demon", rank: "elite", level: 10 }, 35), false);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
