/** Spell Mimic battle flow, pure parts (mimic-flow.js). Run: node mimic-flow.test.mjs */
import * as F from "./mimic-flow.js";
import * as R from "./mimic-rules.js";

let failed = 0, passed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`); }
};

// ── outcome: crit always passes, fumble always fails
eq("pass on total", F.outcomeOf({ total: 12 }, 10), { pass: true, crit: false, fumble: false });
eq("fail on total", F.outcomeOf({ total: 9 }, 10), { pass: false, crit: false, fumble: false });
eq("crit under the DL passes", F.outcomeOf({ total: 14, isCrit: true }, 19), { pass: true, crit: true, fumble: false });
eq("fumble fails even over the DL", F.outcomeOf({ total: 12, isFumble: true, isCrit: true }, 2), { pass: false, crit: false, fumble: true });

// ── who casts
eq("enemy spell", F.castOffers({ kind: "Skill", disposition: -1 }), true);
eq("enemy attack", F.castOffers({ kind: "Attack", disposition: -1 }), false);
eq("Spell kind", F.castOffers({ kind: "Spell", disposition: -1 }), true);
eq("ally creature", F.castOffers({ kind: "Skill", disposition: 1 }), false);
eq("neutral", F.castOffers({ kind: "Skill", disposition: 0 }), false);
eq("a PC", F.castOffers({ kind: "Skill", disposition: -1, casterIsCharacter: true }), false);
eq("sim", F.castOffers({ kind: "Skill", disposition: -1, sim: true }), false);

// ── learners
eq("KO and refused are left out", F.learnersOf([
  { id: "a", check: { ok: true } }, { id: "b", ko: true, check: { ok: true } }, { id: "c", check: { ok: false } }, null,
]).map((c) => c.id), ["a"]);

// ── die sizes
eq("die from the sheet", F.dieOf({ ins_current: 12, wlp_current: 10 }, "WLP"), 10);
eq("die capped at d12", F.dieOf({ ins_current: 20 }, "INS"), 12);
eq("die missing = d8", F.dieOf({}, "MIG"), 8);

// ── the prompt (mockup wording)
const props = { cost: "30 MP", damage_bonus: "45", check_bonus: "5", skill_target: "Up to three creature", type_damage: "fire",
  effect_table: { 0: { effect_kind: "apply_ae", effect_label: "b", ae_template_ref: "Burn" } } };
const verdict = R.classify({ name: "Flame Breath", system: { props: { ...props, skill_type: "Spell" } } }, "BEAST");
const t = F.promptText({ learner: "Keren", creature: { name: "Hellhound", species: "BEAST", level: 35 }, spell: { name: "Flame Breath", props },
  verdict, dl: 10, attrs: { attr1: "INS", attr2: "WLP" }, dice: { dA: 12, dB: 10 }, used: 5, cap: 7 });
eq("saw", t.saw, "Keren saw a Hellhound (Beast, Lv 35) cast Flame Breath.");
eq("theirs", t.theirs, "The Hellhound's: 30 MP · HR + 45 · check + 5.");
eq("yours", t.yours, "Yours (Greater): 30 × T MP · up to three · HR + 35 Fire · Burn.");
eq("memory", t.memory, "Memory 5 / 7.");
eq("learn tile", t.learn, { primary: "Learn · DL 10", secondary: "INS d12 + WLP d10 · 70%" });
const full = F.promptText({ learner: "Keren", creature: { name: "Imp", species: "demon", level: 9 }, spell: { name: "Flame Breath", props }, verdict, dl: 10,
  attrs: { attr1: "MIG", attr2: "WLP" }, dice: { dA: 8, dB: 10 }, used: 7, cap: 7 });
eq("an Imp", full.saw.startsWith("Keren saw an Imp (Demon, Lv 9)"), true);
eq("full memory", [full.full, full.memory], [true, "Memory 7 / 7, full: a pass asks what to forget."]);

// ── lines
eq("result fail", F.resultLine({ pass: false, crit: false, fumble: false }, 9, 10).cls, "fail");
eq("result crit", F.resultLine({ pass: true, crit: true, fumble: false }, 14, 19).html.startsWith("<b>Critical!"), true);
eq("system line spell", F.learnedLine("Keren", "Flame Breath", "Spell"), "Keren learns the {w:Flame Breath} Spell!");
eq("system line skill", F.learnedLine("Keren", "Volt Stinger", "Active"), "Keren learns the {w:Volt Stinger} Skill!");

// ── Camera Obscura (decided 12-03: Study 13+, no extra check, Species limits kept by canLearn)
const cam = { kind: "Study", total: 13, hasCamera: true, sl: 1, targetDisposition: -1, studierDisposition: 1 };
eq("camera: Study 13 on an enemy", F.cameraOffers(cam), true);
eq("camera: 12 is not enough", F.cameraOffers({ ...cam, total: 12 }), false);
eq("camera: a fumble never", F.cameraOffers({ ...cam, total: 20, isFumble: true }), false);
eq("camera: not equipped", F.cameraOffers({ ...cam, hasCamera: false }), false);
eq("camera: no Spell Mimic", F.cameraOffers({ ...cam, sl: 0 }), false);
eq("camera: studying an ally", F.cameraOffers({ ...cam, targetDisposition: 1 }), false);
eq("camera: an enemy studying", F.cameraOffers({ ...cam, studierDisposition: -1 }), false);
eq("camera: not a Study", F.cameraOffers({ ...cam, kind: "Spell" }), false);
eq("camera: sims never stop", F.cameraOffers({ ...cam, sim: true }), false);

const g0 = F.promptText({ learner: "K", creature: { name: "Nox Priest", species: "undead", level: 46 }, spell: { name: "Gravis Alta", props: { cost: "30 MP", damage_bonus: "0" } },
  verdict: { learnable: true, kind: "profile", tier: "Ultimate", cost: "40 MP", hr: null }, dl: 10, attrs: { attr1: "INS", attr2: "WLP" }, dice: { dA: 8, dB: 8 }, used: 3, cap: 5 });
eq("no HR + 0 in theirs", g0.theirs, "The Nox Priest's: 30 MP.");

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
