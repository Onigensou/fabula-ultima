/**
 * Gourmet rules (gourmet-rules.js): pantry, cap, gains, pairs, d12 discovery, cook plans, dishes, the House.
 * Run: node gourmet-rules.test.mjs
 */
import * as R from "./gourmet-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};
const seq = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };   // fake rng
const die = (face, sides) => (face - 0.5) / sides;                              // rng value that rolls `face`

// ── pairs
eq("pairs 2", R.pairsOf(["sweet", "bitter"]), ["bitter+sweet"]);
eq("pairs same", R.pairsOf(["sweet", "sweet"]), ["sweet+sweet"]);
eq("pairs 3", R.pairsOf(["bitter", "sweet", "umami"]), ["bitter+sweet", "bitter+umami", "sweet+umami"]);
eq("pairs 3 dup", R.pairsOf(["sweet", "sweet", "umami"]), ["sweet+sweet", "sweet+umami"]);
eq("pairs 4 = 6", R.pairsOf(["bitter", "salty", "sour", "sweet"]).length, 6);
eq("all pairs 15", R.allPairs().length, 15);
eq("pairKey order", R.pairKey("umami", "bitter"), "bitter+umami");

// ── cap and gains
eq("cap SL5", R.capOf(5), 35);
eq("cap SL1", R.capOf(1), 15);
eq("taste die 6 = pick", R.rollTaste(() => die(6, 6)), "pick");
eq("taste die 1 = bitter", R.rollTaste(() => die(1, 6)), "bitter");
{
  const g = R.gain(R.emptyState(), 3, 35, seq(die(4, 6), die(4, 6), die(6, 6)));
  eq("gain got", g.got, ["sweet", "sweet", "pick"]);
  eq("gain pantry", [g.state.pantry.sweet, g.state.pantry.pick], [2, 1]);
  const full = R.normalize({ pantry: { bitter: 14 } });
  const g2 = R.gain(full, 3, 15, () => 0);
  eq("gain cap", [g2.got.length, g2.lost, R.heldOf(g2.state)], [1, 2, 15]);
}
{
  const p = R.setPick(R.normalize({ pantry: { pick: 1 } }), "umami");
  eq("pick set", [p.ok, p.state.pantry.umami, p.state.pantry.pick], [true, 1, 0]);
  eq("pick none", R.setPick(R.emptyState(), "umami").ok, false);
  const b = R.putFromBag(R.normalize({ pantry: { bitter: 13 } }), "sour", 5, 15);
  eq("bag fits cap", [b.added, b.state.pantry.sour], [2, 2]);
}

// ── d12 discovery
{
  const book = { "bitter+bitter": { roll: 3, pick: "" } };
  eq("free no-choice taken", R.freeChoices(book, 3), []);
  eq("free choice", R.freeChoices({ "a+b": { roll: 2, pick: "Dazed" } }, 2), ["Shaken", "Slow", "Weak"]);
  const r = R.rollNew(book, seq(die(3, 12), die(3, 12), die(7, 12)));
  eq("reroll taken", [r.roll, r.rerolls], [7, 2]);
  const l = R.learnPair({}, "sweet+bitter", 5, "fire");
  eq("learn", l.state.book["bitter+sweet"], { roll: 5, pick: "fire" });
  eq("learn dup effect refused", R.learnPair(l.state, "salty+salty", 5, "fire").ok, false);
  eq("learn same pair refused", R.learnPair(l.state, "bitter+sweet", 5, "ice").ok, false);
  eq("learn bad pick refused", R.learnPair({}, "bitter+sweet", 2, "Enraged").ok, false);
}

// ── effect text / spec (level 30 step)
eq("text hp lv20", R.effectText({ roll: 3 }, 20), "Restores 40 HP");
eq("text hp lv40", R.effectText({ roll: 3 }, 40), "Restores 50 HP");
eq("spec dmg", R.effectSpec({ roll: 5, pick: "fire" }, 40), { kind: "damage", type: "fire", amount: 30 });
eq("spec attr", R.effectSpec({ roll: 11, pick: "Insight" }, 10), { kind: "attr", attr: "ins" });
eq("house heal", R.specialtySpec("sheal", 30, "light"), { kind: "hpmp", amount: 40 });
eq("house text", R.specialtyText("sdmg", 20, "dark"), "Deals 20 Dark damage");

// ── normalize drops damage
{
  const st = R.normalize({ pantry: { sweet: -3, umami: "2" }, book: { "x+y": { roll: 1 }, "sweet+bitter": { roll: 1, pick: "Dazed" }, "salty+salty": { roll: 2, pick: "Enraged" } }, dishes: [{ id: "a", tastes: ["sweet"] }, { id: "b", tastes: ["sweet", "umami"], name: "" }] });
  eq("norm pantry", [st.pantry.sweet, st.pantry.umami], [0, 2]);
  eq("norm book", Object.keys(st.book), ["bitter+sweet"]);
  eq("norm dishes", st.dishes.map((d) => d.name), ["Sweet-Umami Bite"]);
}

// ── planCook
const base = (o = {}) => ({
  state: R.normalize({ pantry: { bitter: 3, salty: 2, sour: 2, sweet: 4, umami: 3, pick: 1 }, book: { "bitter+sweet": { roll: 9, pick: "" }, "bitter+umami": { roll: 8, pick: "" }, "sweet+umami": { roll: 6, pick: "air" } } }),
  counter: ["bitter", "sweet", "umami"], skills: { cooking: 5, knife: 1, love: 2, salt: 1, ayce: 1, specialty: 1 }, lv: 40, conflict: true, mode: "serve", ip: 8, mp: 100, sceneKey: "c1", ...o,
});
{
  const p = R.planCook(base());
  eq("plan ok", [p.ok, p.active.map((a) => a.e.roll)], [true, [9, 8, 6]]);
  eq("plan order", R.planCook(base({ order: ["sweet+umami"] })).active.map((a) => a.e.roll), [6, 9, 8]);
  eq("plan off", R.planCook(base({ off: { "bitter+umami": true } })).active.map((a) => a.why), ["", "left out", ""]);
  eq("plan no conflict", R.planCook(base({ conflict: false })).active.filter((a) => !a.why).length, 0);
  eq("plan one cook needs 2", R.planCook(base({ counter: ["sweet"] })).ok, false);
  eq("plan 4 with ayce", R.planCook(base({ counter: ["bitter", "sweet", "umami", "salty"] })).ok, true);
  eq("plan 4 ayce used", R.planCook(base({ counter: ["bitter", "sweet", "umami", "salty"], state: { ...base().state, ayce: { scene: "c1" } } })).ok, false);
  eq("plan 4 ayce other scene", R.planCook(base({ counter: ["bitter", "sweet", "umami", "salty"], state: { ...base().state, ayce: { scene: "old" } } })).ok, true);
  eq("plan short jar", R.planCook(base({ counter: ["sour", "sour", "sour"] })).errors, ["Not enough Sour."]);
  const s = R.planCook(base({ counter: ["bitter", "salty"], season: { i: 1, to: "sweet" } }));
  eq("season", [s.ok, s.tastes, s.cost.ip, s.active[0].e.roll], [true, ["bitter", "sweet"], 2, 9]);
  eq("season no IP", R.planCook(base({ counter: ["bitter", "salty"], season: { i: 1, to: "sweet" }, ip: 1 })).ok, false);
  eq("knife 3 refused", R.planCook(base({ mode: "strike", knife: true })).ok, false);
  eq("knife 2 ok", R.planCook(base({ mode: "strike", knife: true, counter: ["bitter", "sweet"] })).ok, true);
  eq("love mp", R.planCook(base({ extra: 2 })).cost.mp, 20);
  eq("love too many", R.planCook(base({ extra: 3 })).ok, false);
  eq("love strike ignored", R.planCook(base({ extra: 2, mode: "strike" })).cost.mp, 0);
  // one damage / one season per delicacy
  const two = R.planCook(base({ state: R.normalize({ pantry: { bitter: 3, sweet: 3, umami: 3 }, book: { "bitter+sweet": { roll: 5, pick: "fire" }, "bitter+umami": { roll: 5, pick: "ice" } } }) }));
  eq("one damage", two.active.map((a) => a.why), ["", "only one damage effect"]);
  eq("unknown listed", base() && R.planCook(base({ counter: ["salty", "sour"] })).unknown, ["salty+sour"]);
}
// ── the House
{
  const h = R.setHouse(base().state, { tastes: ["umami", "bitter", "sweet"], effects: ["sdmg", "sheal", "senrage"], type: "dark" });
  eq("house set", h.state.house, { tastes: ["bitter", "sweet", "umami"], effects: ["sdmg", "sheal", "senrage"], type: "dark" });
  eq("house bad", R.setHouse(base().state, { tastes: ["umami"], effects: [] }).ok, false);
  const p = R.planCook(base({ state: h.state, spec: true, specOn: { sheal: false } }));
  eq("house use", [p.ok, p.useHouse, p.house.map((x) => x.id), p.active.length], [true, true, ["sdmg", "senrage"], 0]);
  eq("house not in peace", R.planCook(base({ state: h.state, spec: true, conflict: false })).ok, false);
  eq("house wrong tastes", R.planCook(base({ state: h.state, spec: true, counter: ["bitter", "sweet", "salty"] })).ok, false);
}
// ── consume and dishes
{
  const st = R.consume(base().state, ["sweet", "sweet", "umami"], { ayce: true, sceneKey: "c9" });
  eq("consume", [st.pantry.sweet, st.pantry.umami, st.ayce], [2, 2, { scene: "c9" }]);
  eq("auto name", R.autoName(["umami", "sweet", "sweet"]), "Sweet-Umami Stew");
  let d = R.saveDish(R.emptyState(), { id: "d1", tastes: ["umami", "sweet", "sweet"], name: "Honey Miso Glaze", icon: "x.webp" });
  eq("save dish", d.state.dishes[0], { id: "d1", tastes: ["sweet", "sweet", "umami"], name: "Honey Miso Glaze", icon: "x.webp" });
  eq("dish for", R.dishFor(d.state, ["sweet", "umami", "sweet"])?.id, "d1");
  d = R.saveDish(d.state, { id: "d2", tastes: ["sweet", "umami", "sweet"], name: "Again" });
  eq("same tastes replaces", d.state.dishes.map((x) => x.id), ["d2"]);
  eq("rename", R.editDish(d.state, "d2", { name: "  Glaze  " }).state.dishes[0].name, "Glaze");
  eq("rename blank kept", R.editDish(d.state, "d2", { name: "  " }).state.dishes[0].name, "Again");
  eq("delete", R.deleteDish(d.state, "d2").state.dishes.length, 0);
  eq("last kept", R.normalize({ last: { tastes: ["umami", "bitter"] } }).last, { tastes: ["bitter", "umami"] });
  eq("last bad dropped", R.normalize({ last: { tastes: ["umami", "nope"] } }).last, null);
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
