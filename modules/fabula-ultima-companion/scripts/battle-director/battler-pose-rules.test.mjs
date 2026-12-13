// ============================================================================
// Battler pose rules — fallback, priority and sizing harness.
//
//     node scripts/battle-director/battler-pose-rules.test.mjs
//
// The promise of the pose system is that an actor with no pose art looks
// EXACTLY as it did before. Every rule here fails silently at the table: a
// wrong fallback shows the wrong art (or none), a wrong priority lets a KO'd
// creature flinch, and a wrong size fix makes a death clip jump or shrink.
// ============================================================================
import assert from "node:assert/strict";
import {
  poseSrc, declaredPoseSrcs, lastingPose, shownPose, actionPose, skillPose,
  effectPoseArt, statePoseSrc,
  poseScaleFix, poseAnchor, isGuardEffect, isCrisisEffect, isKoEffect,
  poseArtOf, flameArtOf,
} from "./battler-pose-rules.js";

const NS = "fabula-ultima-companion";
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok", name); };

console.log("fallbacks");
t("no art anywhere -> own image for every pose", () => {
  for (const p of ["hurt", "ko", "crisis", "guard", "attack", "cast", "idle"]) assert.equal(poseSrc({}, p), null);
});
t("blank and whitespace count as missing", () => {
  assert.equal(poseSrc({ sprite_hurt: "   " }, "hurt"), null);
});
t("a pose uses its own art", () => {
  assert.equal(poseSrc({ sprite_ko: "k.webm" }, "ko"), "k.webm");
});
t("cast falls back to attack, then own image", () => {
  assert.equal(poseSrc({ sprite_attack: "a.webm" }, "cast"), "a.webm");
  assert.equal(poseSrc({ sprite_cast: "c.webm", sprite_attack: "a.webm" }, "cast"), "c.webm");
  assert.equal(poseSrc({}, "cast"), null);
});
t("attack never borrows cast art", () => {
  assert.equal(poseSrc({ sprite_cast: "c.webm" }, "attack"), null);
});
t("a failed URL counts as missing", () => {
  const failed = new Set(["c.webm"]);
  assert.equal(poseSrc({ sprite_cast: "c.webm", sprite_attack: "a.webm" }, "cast", failed), "a.webm");
  assert.equal(poseSrc({ sprite_hurt: "c.webm" }, "hurt", failed), null);
});
t("idle is never swapped (sprite_battle stays on the token)", () => {
  assert.equal(poseSrc({ sprite_battle: "b.webm" }, "idle"), null);
});
t("preload list = distinct declared pose art, no idle/walk", () => {
  const got = declaredPoseSrcs({ sprite_battle: "b", sprite_walk: "w", sprite_hurt: "h", sprite_attack: "a", sprite_cast: "a" });
  assert.deepEqual(got.sort(), ["a", "h"]);
});

console.log("markers");
t("casting pose only with its own art, under KO and Stunned, over Guard", () => {
  const cast = { name: "Casting", flags: { [NS]: { cast: { x: 10 } } } };
  const g = { name: "Guard", flags: { core: { statusId: "guard" } } };
  assert.equal(lastingPose([cast]), "idle");
  assert.equal(lastingPose([cast], { castingArt: true }), "casting");
  assert.equal(lastingPose([cast, g], { castingArt: true }), "casting");
  assert.equal(lastingPose([cast, { flags: { [NS]: { bdDefeated: true } } }], { castingArt: true }), "ko");
  assert.equal(poseSrc({ sprite_attack: "a" }, "casting"), null);
});
const ko = { name: "KO", flags: { [NS]: { bdDefeated: true } } };
const guard = { name: "Guard", statuses: new Set(["guard"]), flags: { core: { statusId: "guard" } } };
const crisis = { name: "Crisis", flags: { [NS]: { bdCrisis: true } } };
t("KO marker is the bdDefeated flag only", () => {
  assert.ok(isKoEffect(ko));
  assert.ok(!isKoEffect({ name: "KO" }));
});
t("Guard by status set, status array, core statusId or name", () => {
  assert.ok(isGuardEffect(guard));
  assert.ok(isGuardEffect({ statuses: ["guard"] }));
  assert.ok(isGuardEffect({ flags: { core: { statusId: "guard" } } }));
  assert.ok(isGuardEffect({ name: "Guard" }));
  assert.ok(!isGuardEffect({ name: "Covered", statuses: new Set(["covered"]) }));
});
t("Crisis recognised like crisis-reactor (flag, legacy flag, name)", () => {
  assert.ok(isCrisisEffect(crisis));
  assert.ok(isCrisisEffect({ flags: { [NS]: { autoCrisis: true } } }));
  assert.ok(isCrisisEffect({ name: " crisis " }));
});
t("disabled effects do not count", () => {
  assert.equal(lastingPose([{ ...guard, disabled: true }, { ...crisis, disabled: true }]), "idle");
});
t("lasting priority: KO > Guard > Crisis > idle", () => {
  assert.equal(lastingPose([crisis, guard, ko]), "ko");
  assert.equal(lastingPose([crisis, guard]), "guard");
  assert.equal(lastingPose([crisis]), "crisis");
  assert.equal(lastingPose([]), "idle");
});

console.log("shown pose");
t("a one-shot plays over a lasting pose", () => {
  assert.equal(shownPose("guard", "hurt"), "hurt");
  assert.equal(shownPose("crisis", "attack"), "attack");
});
t("KO beats every one-shot", () => {
  assert.equal(shownPose("ko", "hurt"), "ko");
  assert.equal(shownPose("ko", "attack"), "ko");
});
t("no one-shot -> lasting pose", () => {
  assert.equal(shownPose("crisis", null), "crisis");
  assert.equal(shownPose(undefined, null), "idle");
});

console.log("action -> pose (user decision 2026-10-16)");
t("Attack and other skills attack; spells cast", () => {
  assert.equal(actionPose({ kind: "Attack" }), "attack");
  assert.equal(actionPose({ kind: "Skill", skillType: "active" }), "attack");
  assert.equal(actionPose({ kind: "Skill", skillType: "Spell" }), "cast");
  assert.equal(actionPose({ kind: "Spell" }), "cast");
});
t("Guard, Study, Objective, Item, Equipment, Hinder have no pose", () => {
  for (const kind of ["Guard", "Study", "Objective", "Item", "Equipment", "Hinder"]) assert.equal(actionPose({ kind }), null);
  assert.equal(actionPose(null), null);
});
t("reaction-path plays pose from the skill type", () => {
  assert.equal(skillPose("spell"), "cast");
  assert.equal(skillPose("active"), "attack");
  assert.equal(skillPose(undefined), "attack");
});

console.log("sizing");
t("same canvas -> no change", () => {
  assert.deepEqual(poseScaleFix("contain", 100, 100, { w: 297, h: 342 }, { w: 297, h: 342 }), [1, 1]);
});
t("bigger KO canvas keeps the idle pixel size (contain)", () => {
  // Dark Priest: idle 291x318, die 591x318. Fitted in a 100x100 box the idle
  // scale is 100/318; the die alone would get 100/591 — the fix restores 100/318.
  const [kx, ky] = poseScaleFix("contain", 100, 100, { w: 291, h: 318 }, { w: 591, h: 318 });
  const idleScale = 100 / 318, dieScale = 100 / 591;
  assert.ok(Math.abs(dieScale * kx - idleScale) < 1e-12);
  assert.ok(Math.abs(dieScale * ky - idleScale) < 1e-12);
});
t("bigger canvas keeps the pixel size under fill", () => {
  const [kx, ky] = poseScaleFix("fill", 100, 200, { w: 50, h: 50 }, { w: 100, h: 80 });
  assert.ok(Math.abs((100 / 100) * kx - 100 / 50) < 1e-12);
  assert.ok(Math.abs((200 / 80) * ky - 200 / 50) < 1e-12);
});
t("anchor keeps bottom-centre on bottom-centre", () => {
  const idle = { w: 231, h: 153 }, pose = { w: 1047, h: 1014 };
  for (const ia of [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0.3, y: 0.7 }]) {
    const a = poseAnchor(ia, idle, pose);
    // offset from anchor to the bottom edge / horizontal centre, in pixels
    assert.ok(Math.abs((1 - a.y) * pose.h - (1 - ia.y) * idle.h) < 1e-9);
    assert.ok(Math.abs((0.5 - a.x) * pose.w - (0.5 - ia.x) * idle.w) < 1e-9);
  }
});
t("same size -> same anchor", () => {
  assert.deepEqual(poseAnchor({ x: 0.5, y: 0.5 }, { w: 10, h: 10 }, { w: 10, h: 10 }), { x: 0.5, y: 0.5 });
});

console.log("effect art");
const artFx = (src, extra = {}) => ({ name: "Supercharge", flags: { [NS]: { poseArt: src } }, ...extra });
t("an effect with art gives the state pose", () => assert.equal(lastingPose([artFx("a.png")]), "state"));
t("no art flag, blank or disabled effect -> not the state pose", () => {
  assert.equal(lastingPose([{ name: "Supercharge" }]), "idle");
  assert.equal(lastingPose([artFx("  ")]), "idle");
  assert.equal(lastingPose([artFx("a.png", { disabled: true })]), "idle");
});
t("KO and Guard beat the state, the state beats Crisis", () => {
  assert.equal(lastingPose([artFx("a.png"), ko]), "ko");
  assert.equal(lastingPose([artFx("a.png"), guard]), "guard");
  assert.equal(lastingPose([crisis, artFx("a.png")]), "state");
});
t("statePoseSrc reads the effect, skips failed art", () => {
  assert.equal(statePoseSrc([crisis, artFx("a.png")]), "a.png");
  assert.equal(statePoseSrc([artFx("a.png")], new Set(["a.png"])), null);
  assert.equal(effectPoseArt(crisis), null);
});

console.log("combo art (Asura's element Marks)");
const ORDER = ["fire", "bolt", "ice", "air"];
const ART = { "1000": "f.webm", "1010": "fi.webm", "1111": "all.webm" };
const mark = (key, extra = {}) => ({ name: `${key} Mark`, flags: { [NS]: { poseCombo: { key, order: ORDER, art: ART } } }, ...extra });
t("one mark -> its single art, state pose", () => {
  assert.equal(lastingPose([mark("fire")]), "state");
  assert.equal(statePoseSrc([mark("fire")]), "f.webm");
});
t("the exact set picks the art, in any effect order", () => {
  assert.equal(statePoseSrc([mark("ice"), mark("fire")]), "fi.webm");
  assert.equal(statePoseSrc([mark("air"), mark("ice"), crisis, mark("bolt"), mark("fire")]), "all.webm");
});
t("a disabled mark drops out of the set", () => {
  assert.equal(statePoseSrc([mark("fire"), mark("ice", { disabled: true })]), "f.webm");
});
t("a set with no art (or failed art) -> idle, not a blank state", () => {
  assert.equal(lastingPose([mark("bolt")]), "idle");
  assert.equal(statePoseSrc([mark("fire")], new Set(["f.webm"])), null);
});
t("a direct poseArt effect still wins over a combo", () => {
  assert.equal(statePoseSrc([mark("fire"), artFx("a.png")]), "a.png");
});

console.log("stunned (held hurt)");
const stun = { name: "Stunned", flags: { [NS]: { holdPose: "hurt" } } };
t("holdPose hurt gives the stunned pose", () => assert.equal(lastingPose([stun]), "stunned"));
t("KO beats Stunned; Stunned beats Guard, state art and Crisis", () => {
  assert.equal(lastingPose([stun, ko]), "ko");
  assert.equal(lastingPose([guard, artFx("a.png"), crisis, stun]), "stunned");
});
t("a disabled Stunned does not hold", () => assert.equal(lastingPose([{ ...stun, disabled: true }]), "idle"));
t("stunned shows the hurt art, else the own image", () => {
  assert.equal(poseSrc({ sprite_hurt: "h.webm" }, "stunned"), "h.webm");
  assert.equal(poseSrc({}, "stunned"), null);
});
t("a one-shot plays over stunned and hands back", () => {
  assert.equal(shownPose("stunned", "hurt"), "hurt");
  assert.equal(shownPose("stunned", null), "stunned");
});

// (ascension-flame-pose) A soul fire baked off a hero's silhouette must be
// shaped from the art the pose system SHOWS, through the same chain render()
// uses (poseArtOf), not from a fixed sprite prop.
console.log("flame art = the art shown");
const KEREN = { sprite_battle: "Keren_Battler.webm", sprite_crisis: "Keren_Crisis.webm", sprite_hurt: "Keren_Hurt.webm", sprite_ko: "Keren_KO.webm" };
const OWN = "Keren_Token.webm";
const flame = (o) => flameArtOf({ ownSrc: OWN, ...o });
t("idle -> the token's own image, settled", () => {
  assert.deepEqual(flame({ props: KEREN, lasting: lastingPose([]) }), { pose: "idle", src: OWN, settled: true });
});
t("crisis (1 HP) -> the Crisis clip, settled once it is on the mesh", () => {
  const lasting = lastingPose([crisis]);
  assert.deepEqual(flame({ props: KEREN, lasting, shownSrc: "Keren_Crisis.webm" }), { pose: "crisis", src: "Keren_Crisis.webm", settled: true });
  // still loading: the mesh shows the own image meanwhile -> not settled (nothing is baked from a stand-in)
  assert.equal(flame({ props: KEREN, lasting, shownSrc: null }).settled, false);
});
t("held hurt (Stunned) -> the hurt art", () => {
  assert.deepEqual(flame({ props: KEREN, lasting: lastingPose([stun]), shownSrc: "Keren_Hurt.webm" }), { pose: "stunned", src: "Keren_Hurt.webm", settled: true });
});
t("a hurt one-shot -> the hurt art, but NOT settled (a bake outlasts a flinch)", () => {
  const r = flame({ props: KEREN, lasting: "crisis", oneShot: "hurt", shownSrc: "Keren_Hurt.webm" });
  assert.equal(r.src, "Keren_Hurt.webm");
  assert.equal(r.settled, false);
});
t("no sprite_crisis / no sprite_hurt -> the own image, as battler-pose shows", () => {
  assert.deepEqual(flame({ props: { sprite_battle: "b.webm" }, lasting: "crisis" }), { pose: "crisis", src: OWN, settled: true });
  assert.deepEqual(flame({ props: {}, lasting: "stunned" }), { pose: "stunned", src: OWN, settled: true });
  assert.equal(poseArtOf({ props: {}, lasting: "crisis" }).src, null);   // render(): null = showOwnImage
});
t("a failed clip falls back like render() does", () => {
  const failed = new Set(["Keren_Crisis.webm"]);
  assert.deepEqual(flame({ props: KEREN, lasting: "crisis", failed }), { pose: "crisis", src: OWN, settled: true });
});
t("sprite_battle is never the flame source by itself (the prop is not the shown art)", () => {
  assert.notEqual(flame({ props: KEREN, lasting: "crisis", shownSrc: "Keren_Crisis.webm" }).src, KEREN.sprite_battle);
});
t("state art (an effect's poseArt) is read lazily, only for the state pose", () => {
  let reads = 0;
  const fx = () => { reads++; return [artFx("s.png")]; };
  assert.equal(poseArtOf({ props: KEREN, lasting: "crisis", effects: fx }).src, "Keren_Crisis.webm");
  assert.equal(reads, 0);
  assert.equal(poseArtOf({ props: KEREN, lasting: "state", effects: fx }).src, "s.png");
  assert.equal(reads, 1);
});
t("KO beats a one-shot; KO art shown -> settled", () => {
  assert.deepEqual(flame({ props: KEREN, lasting: "ko", oneShot: "hurt", shownSrc: "Keren_KO.webm" }), { pose: "ko", src: "Keren_KO.webm", settled: true });
});

console.log(`\n${n} passed`);
