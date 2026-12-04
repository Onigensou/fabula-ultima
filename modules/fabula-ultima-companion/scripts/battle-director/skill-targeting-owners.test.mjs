// node scripts/battle-director/skill-targeting-owners.test.mjs
// target_ref `action_target_owners` + the ordered-choice combinator "a|b" (wb-S3a, 2026-12-05).
// Wailing Inhale's breath mark: the inhaled fragment's owner, else (owner a Nox Servant /
// down / off the field) the highest-HP player character the caster can target, tie =
// roster (party) order; nobody legal -> nothing, and the apply fails (chain stops).
import assert from "node:assert/strict";
globalThis.CONFIG ??= { statusEffects: [] };
globalThis.foundry ??= { utils: { getProperty: (o, p) => String(p).split(".").reduce((a, k) => (a == null ? undefined : a[k]), o) } };
globalThis.game ??= { combat: null, user: { isGM: true }, actors: { get: () => null } };
globalThis.Hooks ??= { once() {}, on() {}, callAll() {} };
const NS = "fabula-ultima-companion";

const { resolveTargetRef, isReservedTargetRef, RESERVED_TARGET_REF_NAMES, conflictObjectOwnerUuid } = await import("./skill-targeting.js");

const servantAE = () => ({ name: "Nox Servant", disabled: false, flags: { [NS]: { noxServant: true } }, changes: [{ key: "cannot_be_targeted_by", mode: 5, value: "opponent" }] });
const byUuid = new Map();
const mk = (name, { hp = 100, disp = 1, rank = "", species = "", flags = {}, tokenFlags = {}, servant = false } = {}) => {
  const effects = servant ? [servantAE()] : [];
  const actor = {
    uuid: `Actor.${name}`, id: name, name, flags: { [NS]: flags },
    system: { props: { current_hp: hp, max_hp: 999, npc_rank: rank, species } },
    effects: { contents: effects }, appliedEffects: effects, prototypeToken: { disposition: disp },
  };
  const td = { id: `t${name}`, uuid: `Scene.s.Token.t${name}`, actor, actorId: name, actorLink: true, disposition: disp, flags: { [NS]: tokenFlags } };
  actor.token = td.flags[NS].isSummon ? td : null;
  byUuid.set(td.uuid, td);
  return td;
};
globalThis.fromUuid = async (u) => byUuid.get(u) ?? null;

const fragOf = (name, ownerTd, hp = 200) => mk(name, { hp, disp: -1, rank: "soldier", species: "ELEMENTAL", flags: { conflictObject: "soul-fragment", bdObject: true }, tokenFlags: ownerTd ? { soulFragmentOwner: ownerTd.actor.uuid } : {} });

const ROWS = {
  0: { effect_kind: "targeting", effect_label: "wi_owner", candidate_source: "action_target_owners", mode: "all", auto_target: "skip", target_filter: "CUR_HP > 0" },
  1: { effect_kind: "targeting", effect_label: "wi_fallback", candidate_source: "combat", category: "enemy", mode: "exact", count: "1", target_sort: "highest_hp", auto_target: "skip", target_filter: "CUR_HP > 0 && IS_PLAYER_CHARACTER == 1" },
  2: { effect_kind: "targeting", effect_label: "empty_ok", candidate_source: "action_targets", mode: "all", auto_target: "skip", target_filter: "CUR_HP < 0", allow_empty: true },
  3: { effect_kind: "targeting", effect_label: "nobody", candidate_source: "action_targets", mode: "all", auto_target: "skip", target_filter: "CUR_HP < 0" },
};
const skill = { system: { props: { effect_table: ROWS } } };
const boss = mk("Nidhogg", { hp: 700, disp: -1, rank: "champion", species: "beast" });
const ctxFor = (roster, targetTds) => ({
  skill, reactorActor: boss.actor, reactorToken: boss,
  dCombat: { combatants: roster.map((td) => ({ tokenDoc: td, actorDoc: td.actor, actorUuid: td.actor.uuid })) },
  actionTargetUuids: targetTds.map((td) => td.uuid),
  payload: { actionIntent: "harmful" },
});
const names = (r) => (r.tokens ?? []).map((t) => t.actor.name);
const BREATH = "wi_owner|wi_fallback";
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("  ok", name); };

await t("reserved: action_target_owners is a reserved ref (lint + resolver agree)", () => {
  assert.equal(isReservedTargetRef("action_target_owners"), true);
  assert.ok(RESERVED_TARGET_REF_NAMES.includes("action_target_owners"));
});

await t("non-Servant owner -> the owner (not the higher-HP PC)", async () => {
  const hina = mk("Hina", { hp: 150 }), blanche = mk("Blanche", { hp: 400 });
  const f = fragOf("F1", hina);
  const r = await resolveTargetRef(BREATH, ctxFor([boss, f, hina, blanche], [f]));
  assert.equal(r.ok, true); assert.deepEqual(names(r), ["Hina"]);
  assert.equal(conflictObjectOwnerUuid(f), "Actor.Hina");
});

await t("Servant owner -> highest-HP non-Servant PC (the Servant has the most HP and is still skipped)", async () => {
  const keren = mk("Keren", { hp: 900, servant: true }), blanche = mk("Blanche", { hp: 300 }), zarg = mk("Zarg", { hp: 250 });
  const f = fragOf("F2", keren);
  const ctx = ctxFor([boss, f, keren, zarg, blanche], [f]);
  const owners = await resolveTargetRef("action_target_owners", ctxFor([boss, f, keren, zarg, blanche], [f]));
  assert.equal(owners.ok, false); assert.deepEqual(names(owners), []);           // blocked-target rule
  const r = await resolveTargetRef(BREATH, ctx);
  assert.equal(r.ok, true); assert.deepEqual(names(r), ["Blanche"]);
  // precondition: the SAME board with Keren freed -> Keren is the owner AND would top the fallback.
  const freeKeren = mk("Keren", { hp: 900 });
  const g = fragOf("F2b", freeKeren);
  assert.deepEqual(names(await resolveTargetRef(BREATH, ctxFor([boss, g, freeKeren, zarg, blanche], [g]))), ["Keren"]);
  assert.deepEqual(names(await resolveTargetRef("wi_fallback", ctxFor([boss, g, freeKeren, zarg, blanche], [g]))), ["Keren"]);
});

await t("tie on HP -> roster (party) order", async () => {
  const keren = mk("Keren", { hp: 900, servant: true }), zarg = mk("Zarg", { hp: 300 }), blanche = mk("Blanche", { hp: 300 });
  const f = fragOf("F3", keren);
  assert.deepEqual(names(await resolveTargetRef(BREATH, ctxFor([boss, f, keren, zarg, blanche], [f]))), ["Zarg"]);
  assert.deepEqual(names(await resolveTargetRef(BREATH, ctxFor([boss, f, keren, blanche, zarg], [f]))), ["Blanche"]);
});

await t("guest / summon / persistent summon / fragment / ally never chosen, even with the most HP", async () => {
  const keren = mk("Keren", { hp: 100, servant: true });
  const kalina = mk("Kalina", { hp: 5000, flags: { bdGuest: true } });
  const gorger = mk("Gorger", { hp: 4000, tokenFlags: { isSummon: true } });
  const minion = mk("Minion", { hp: 3000, flags: { isPersistentSummon: true } });
  const hina = mk("Hina", { hp: 120 });
  const f = fragOf("F4", keren, 2500), f2 = fragOf("F5", null, 2600);
  const r = await resolveTargetRef(BREATH, ctxFor([boss, f, f2, keren, kalina, gorger, minion, hina], [f]));
  assert.deepEqual(names(r), ["Hina"]);
});

await t("every PC a Servant -> nothing, ok:false (apply_ae fails, chain stops)", async () => {
  const keren = mk("Keren", { hp: 300, servant: true }), zarg = mk("Zarg", { hp: 250, servant: true });
  const kalina = mk("Kalina", { hp: 5000, flags: { bdGuest: true } });
  const f = fragOf("F6", keren);
  const r = await resolveTargetRef(BREATH, ctxFor([boss, f, keren, zarg, kalina], [f]));
  assert.equal(r.ok, false); assert.deepEqual(names(r), []);
});

await t("owner down (0 HP) or off the field -> fallback", async () => {
  const hina = mk("Hina", { hp: 0 }), blanche = mk("Blanche", { hp: 300 }), ghost = mk("Ghost", { hp: 500 });
  const f = fragOf("F7", hina), g = fragOf("F8", ghost);
  assert.deepEqual(names(await resolveTargetRef(BREATH, ctxFor([boss, f, hina, blanche], [f]))), ["Blanche"]);
  // Ghost is not in the roster.
  assert.deepEqual(names(await resolveTargetRef(BREATH, ctxFor([boss, g, hina, blanche], [g]))), ["Blanche"]);
  // The bare reserved ref keeps a down owner (like action_targets); only the authored filter drops it.
  assert.deepEqual(names(await resolveTargetRef("action_target_owners", ctxFor([boss, f, hina, blanche], [f]))), ["Hina"]);
});

await t("no owner flag -> no owner; two fragments of one owner -> one token", async () => {
  const hina = mk("Hina", { hp: 150 });
  const f = fragOf("F9", null);
  assert.equal((await resolveTargetRef("action_target_owners", ctxFor([boss, f, hina], [f]))).ok, false);
  const a = fragOf("FA", hina), b = fragOf("FB", hina);
  assert.deepEqual(names(await resolveTargetRef("action_target_owners", ctxFor([boss, a, b, hina], [a, b]))), ["Hina"]);
});

await t("combinator: first non-empty wins; all empty -> ok:false; an allow_empty alternative -> ok:true []", async () => {
  const hina = mk("Hina", { hp: 150 }), blanche = mk("Blanche", { hp: 400 });
  const f = fragOf("FC", hina);
  const roster = [boss, f, hina, blanche];
  assert.deepEqual(names(await resolveTargetRef("nobody|wi_fallback", ctxFor(roster, [f]))), ["Blanche"]);
  const allEmpty = await resolveTargetRef("nobody|nobody", ctxFor(roster, [f]));
  assert.equal(allEmpty.ok, false);
  const emptyOk = await resolveTargetRef("nobody|empty_ok", ctxFor(roster, [f]));
  assert.equal(emptyOk.ok, true); assert.deepEqual(names(emptyOk), []);
  // "|" binds looser than ",": (wi_owner,wi_fallback) is non-empty, so the union wins.
  assert.deepEqual(names(await resolveTargetRef("wi_owner,wi_fallback|nobody", ctxFor(roster, [f]))).sort(), ["Blanche", "Hina"]);
  // an unknown alternative is skipped, never permissive
  assert.deepEqual(names(await resolveTargetRef("no_such_row|wi_owner", ctxFor(roster, [f]))), ["Hina"]);
});
// ── Provoked Nidhogg (wb-fix1, user ruling 2026-12-05: "Inhale ignore provoke") ──────────────────────
// skill-targeting 3d-bis narrows a row of his OWN action that reaches enemies to the provoker. Without
// `ignore_provoke` the fallback mark goes to a living provoker, and EMPTIES when the provoker is down or a
// Servant (getMustIncludeAppliers keeps the applier whatever its state; the filter / target block then drop
// it). With the keyword (the author script writes it on Wailing Inhale) the stated rule holds.
await t("Provoked caster: fallback follows the provoker without ignore_provoke, the stated rule with it", async () => {
  const provokedBy = (provokerTd) => [{ name: "Provoked", disabled: false, changes: [{ key: "must_include_applier", mode: 5, value: "attack spell" }], flags: { [NS]: { directorAppliedBy: { reactorActorUuid: provokerTd.actor.uuid } } } }];
  const pctx = (roster, targetTds, provokerTd, keywords) => {
    const nid = mk(`NidP${n}${keywords ? "k" : ""}${provokerTd.actor.name}`, { hp: 700, disp: -1, rank: "champion", species: "beast" });
    nid.actor.appliedEffects = provokedBy(provokerTd);
    nid.actor.effects = { contents: nid.actor.appliedEffects };
    const sk = { id: "wi", uuid: "Actor.Nid.Item.wi", system: { props: { effect_table: ROWS, action_keywords: keywords } } };
    return { skill: sk, reactorActor: nid.actor, reactorToken: nid, isPassive: false, firePoints: {},
      dCombat: { combatants: [nid, ...roster].map((td) => ({ tokenDoc: td, actorDoc: td.actor, actorUuid: td.actor.uuid })) },
      actionTargetUuids: targetTds.map((td) => td.uuid), payload: { actionIntent: "harmful" } };
  };
  const keren = mk("KerenS", { hp: 1, servant: true }), blanche = mk("BlancheP", { hp: 400 });
  const zarg = mk("ZargP", { hp: 120 }), downZarg = mk("ZargDown", { hp: 0 }), servantZarg = mk("ZargServ", { hp: 1, servant: true });
  const f = fragOf("FP", keren);
  // without the keyword: the living provoker takes the mark; a down / Servant provoker empties the row
  assert.deepEqual(names(await resolveTargetRef(BREATH, pctx([f, keren, blanche, zarg], [f], zarg, ""))), ["ZargP"]);
  assert.equal((await resolveTargetRef(BREATH, pctx([f, keren, blanche, downZarg], [f], downZarg, ""))).ok, false);
  assert.equal((await resolveTargetRef(BREATH, pctx([f, keren, blanche, servantZarg], [f], servantZarg, ""))).ok, false);
  // with ignore_provoke: always the highest-HP non-Servant PC
  for (const p of [zarg, downZarg, servantZarg]) {
    assert.deepEqual(names(await resolveTargetRef(BREATH, pctx([f, keren, blanche, p], [f], p, "ignore_provoke"))), ["BlancheP"], `provoker ${p.actor.name}`);
  }
  // a living non-Servant owner is the mark either way (wi_owner is not a "combat" row: never narrowed)
  const hinaP = mk("HinaP", { hp: 150 }), g = fragOf("GP", hinaP);
  assert.deepEqual(names(await resolveTargetRef(BREATH, pctx([g, hinaP, blanche, zarg], [g], zarg, ""))), ["HinaP"]);
});
console.log(`${n} passed`);
