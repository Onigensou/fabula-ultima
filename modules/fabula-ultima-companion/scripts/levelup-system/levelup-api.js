/**
 * Character Level-Up System — backend
 * ---------------------------------------------------------------------------
 * One Skill Point buys ONE class level and ONE skill level in that class.
 * Refunds reverse it. Heroic Skills are free picks earned by mastering a class.
 *
 * AUTHORITY
 * ---------
 * Every mutation runs GM-side. A player's window emits a request and awaits a
 * result; the GM re-validates everything — including the spend gate — because
 * the client's copy of the rules is a convenience, not a guarantee. In a
 * dual-GM world only the primary GM acts, or both would apply the same spend.
 *
 * ORDERING AND ROLLBACK
 * ---------------------
 * A spend touches three things (class row, skill item, point counter). A
 * half-applied spend is worse than a failed one — a player who paid a point and
 * got no skill has no way to recover it — so the point is debited LAST, after
 * the two writes that can fail have succeeded. A refund credits the point last
 * for the same reason.
 */

import { LEVELUP, idKey, num, log, warn, err, heroicTakes, REPEATABLE_HEROICS } from "./levelup-const.js";
import { runSkillChange } from "./levelup-hooks.js";
import {
  getRegistry, resolveClass, readActorClasses, sumClassLevels,
  unspentPoints, expectedPoints, invalidate as invalidateRegistry, companionKeysOf,
} from "./class-registry.js";
import {
  evaluate, availableHeroics, indexActorSkills, heroicsBrokenBy, changeBlockers,
  isContained, readStash, stashUuid,
} from "./requirement-eval.js";
import { gateState } from "./levelup-gate.js";
import { readChoices, checkPicks, checkGiveBack, setPicks, choiceViewOf, choiceTarget, recordTake, lastTakePicks, dropLastTake } from "./levelup-choices.js";
import { isActingGM, registerHandler, request, installNet } from "../advancement/advancement-net.js";
import { isAdvancementSubject, subjectFailure } from "../advancement/advancement-subject.js";

const PROP = LEVELUP.PROP;
const RULE = LEVELUP.RULE;

// ── helpers ────────────────────────────────────────────────────────────────

// A lasting record of every spend (2026-11-07 bug list): the console line dies
// with the page, and working out which skills the players bought needed item
// timestamps. One chat line per change, whispered to the GMs, so the table's
// chat is not cluttered and the log survives a reload. Never fails the change
// it records.
async function recordLedger(actor, text, requesterUserId) {
  try {
    const gms = game.users.filter((u) => u.isGM).map((u) => u.id);
    if (!gms.length) return;
    const who = game.users.get(requesterUserId)?.name ?? game.user?.name ?? "";
    const esc = foundry.utils.escapeHTML ?? ((s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
    await ChatMessage.create({
      content: `<div class="fu-levelup-ledger"><strong>Level-up</strong> · ${esc(actor.name)}: ${esc(text)}`
        + `${who ? ` <span style="opacity:.7">(${esc(who)})</span>` : ""}</div>`,
      whisper: gms,
      speaker: { alias: "Level-up ledger" },
      flags: { "fabula-ultima-companion": { levelupLedger: { actorUuid: actor.uuid, text, requesterUserId: requesterUserId ?? null, at: Date.now() } } },
    });
  } catch (e) { warn("level-up ledger line failed", e); }
}

/**
 * Grant the companion skills a just-taken skill brings with it.
 *
 * A COMPANION comes WITH its parent instead of being bought — Birth of the
 * Cruel's "Dismiss" is the release for the Minion the parent raises, and RAW
 * hands it over as part of the same Heroic Skill. `class-registry` withholds
 * companions from `skills` / `heroics` / `facets` so they can never be
 * purchased; this is the only path that hands one out.
 *
 * WHEN THIS RUNS, precisely — it is NOT a general backfill, and an earlier
 * version of this comment wrongly claimed it was:
 *   - every purchase of a base-skill parent, including a level-up of one the
 *     actor already holds (applySpend step 2b), EXCEPT once that skill is at
 *     max SL, where validateSpend answers `skill_maxed` before step 2b;
 *   - the moment a heroic parent is taken, and never again — `availableHeroics`
 *     skips a heroic the actor already holds (`if (held.has(h.key)) continue`),
 *     so applyHeroic cannot re-run for it.
 * So a character who ALREADY holds a parent when a companion is first declared
 * on it may never receive that companion. Declaring a companion on an existing
 * skill therefore needs an explicit backfill for current holders — check them,
 * do not assume the next level-up will heal it. (For Birth of the Cruel it was
 * a no-op: Keren is the only holder and already carried the Dismiss.)
 *
 * Companions stay when a base skill is refunded (unlearning a Heroic is the one
 * exception; see applyUnlearn). Nothing mirrors this on refund: a
 * companion was never bought, so there is no point to give back, and deleting it
 * would destroy a document the player may have since customised. A refund of the
 * parent therefore leaves the companion in place — harmless, since a companion's
 * own availability gate simply stops passing (the Dismiss greys out with "You
 * have no Minion to destroy"). Refunding the COMPANION is refused with
 * `skill_not_found`, which is correct: it is not in `cls.skills` to refund.
 *
 * Anything already held is skipped, which also makes a re-run inert.
 *
 * Non-fatal by design, resolve AND write alike: the parent skill is already
 * written by the time this runs and the Skill Point has not yet been debited, so
 * letting anything throw out of here would surface as a failed spend that had in
 * fact half-applied — the exact case the ORDERING note at the top of this file
 * exists to prevent. A miss is logged instead.
 *
 * `classes` is a LIST because a Heroic Skill can be offered by more than one
 * class (`availableHeroics` collects them into `offer.from`), and the companion
 * document lives on whichever class actor declares it — not necessarily the
 * first one that happened to offer the parent.
 *
 * @returns {Promise<string[]>} names actually granted
 */
async function grantCompanions(actor, classes, skill) {
  try {
    return await grantCompanionsInner(actor, classes, skill);
  } catch (e) {
    // Everything here is best-effort — see the "Non-fatal by design" note above.
    err("grantCompanions threw", e);
    return [];
  }
}

async function grantCompanionsInner(actor, classes, skill) {
  const wanted = skill?.companions ?? [];
  if (!wanted.length) return [];
  const from = (Array.isArray(classes) ? classes : [classes]).filter(Boolean);

  const held = indexActorSkills(actor);
  const seen = new Set();
  const create = [];
  const granted = [];

  for (const key of wanted) {
    if (!key || seen.has(key) || held.has(key)) continue;
    seen.add(key);
    let src = null;
    for (const cls of from) {
      src = cls.companions?.find((c) => c.key === key);
      if (src) break;
    }
    // A companion unlearned with its parent comes back from the stash, which
    // also covers a parent no class offers.
    if (!src && !readStash(actor)[key]) {
      warn(`companion "${key}" named by ${skill.name} is on no offering class `
        + `(${from.map((c) => c.name).join(", ") || "none"}) — skipped`);
      continue;
    }
    const data = await skillDataFor(actor, key, src?.uuid);
    if (!data) { warn(`companion ${src?.name ?? key} (${src?.uuid}) did not resolve — skipped`); continue; }
    create.push(data);
    granted.push(data.name);
  }

  if (create.length) {
    await actor.createEmbeddedDocuments("Item", create);
    await clearStash(actor, [...seen]);
    log(`companions: ${actor.name} ← ${granted.join(", ")} (with ${skill.name})`);
  }
  return granted;
}

// ── the stash ──────────────────────────────────────────────────────────────
//
// A skill given back is deleted from the sheet, so its copy is kept on an actor
// flag and restored if it is taken again. Rebuying from the class actor instead
// would silently lose whatever only the character's copy has: 9 of the party's
// copies carry animations or effects the class copies lack, and Prophetic
// Defender is on no class at all.

const stashPath = (key) => `flags.${LEVELUP.MODULE_ID}.${LEVELUP.STASH_FLAG}.${key}`;

/** Keep copies of these items. Call before deleting them. */
async function stashItems(actor, items) {
  if (!items.length) return;
  const update = {};
  for (const item of items) update[stashPath(idKey(item.name))] = item.toObject();
  await actor.update(update);
}

/**
 * The data to create this skill from: the character's stashed copy if there is
 * one, otherwise the class's. Null if neither exists.
 */
// Class levels are counted on the character's own skill copies, never on a
// copy that lives inside equipment (see indexActorSkills excludeContained).
const OWN_COPY = Object.freeze({ excludeContained: true });

async function skillDataFor(actor, key, sourceUuid) {
  const kept = readStash(actor)[key];
  let data = kept ? foundry.utils.deepClone(kept) : null;
  if (!data && sourceUuid) data = (await fromUuid(sourceUuid))?.toObject() ?? null;
  if (!data) return null;
  delete data._id;
  // A class copy is the character's own: never inside a piece of gear (a stashed
  // copy could still carry the link from a gear-granted original).
  if (data.system && "container" in data.system) data.system.container = null;
  if (data.system?.props && "container" in data.system.props) data.system.props.container = null;
  foundry.utils.setProperty(data, "system.props.level", 1);
  foundry.utils.setProperty(data, `flags.${LEVELUP.MODULE_ID}.${LEVELUP.GRANT_FLAG}`, true);
  return data;
}

// ── save load ──────────────────────────────────────────────────────────────
//
// A load restores `skill_point` and `class_list` with the actor, so the skills
// those points bought must roll back with them. Otherwise a purchase made after
// the save (the title screen allows it) is half undone: the point comes back and
// the skill stays (Blanche, 2026-11-28).

/** Is this a skill the level-up system owns (a class's skill, Heroic, Facet or companion)? */
export function isProgressSkill(item) {
  const p = item?.system?.props ?? {};
  if (!p.skill_type || String(item?.system?.container ?? "").trim()) return false;
  const key = idKey(item.name);
  const reg = getRegistry();
  return [...reg.list, ...(reg.universal ? [reg.universal] : [])].some((c) =>
    [c.skills, c.heroics, c.facets, c.companions].some((l) => l.some((s) => s.key === key)));
}

/** Did this system put it on the sheet? Only these may be removed by a load. */
export const isGrantedSkill = (item) =>
  item?.flags?.[LEVELUP.MODULE_ID]?.[LEVELUP.GRANT_FLAG] === true && isProgressSkill(item);

const heldChoiceKeys = (x) => (readChoices(x)?.options ?? []).filter((o) => o.held).map((o) => o.key).sort();

/** Do the save's per-level choices (Bane Oils' species) differ from the sheet's? */
export function choicesDiffer(item, saved) {
  return !!readChoices(item) && !!readChoices(saved) &&
    heldChoiceKeys(item).join() !== heldChoiceKeys(saved).join();
}

/** Per-level choices back to what the save held. */
export async function restoreChoices(item, saved) {
  if (!choicesDiffer(item, saved)) return 0;
  const want = new Set(heldChoiceKeys(saved));
  const { options } = readChoices(item);
  const on = options.filter((o) => !o.held && want.has(o.key));
  const off = options.filter((o) => o.held && !want.has(o.key));
  await setPicks(item, on, true);
  await setPicks(item, off, false);
  return on.length + off.length;
}

/** Keep a copy (nothing chosen) of skills a load is about to remove. */
export async function stashForRollback(actor, items) {
  for (const item of items) {
    const held = (readChoices(item)?.options ?? []).filter((o) => o.held);
    if (held.length) await setPicks(item, held, false);
  }
  await stashItems(actor, items);
}

/** Drop stash entries now the skills are back on the sheet. */
async function clearStash(actor, keys) {
  const stash = readStash(actor);
  const update = {};
  for (const key of keys) {
    if (stash[key]) update[`flags.${LEVELUP.MODULE_ID}.${LEVELUP.STASH_FLAG}.-=${key}`] = null;
  }
  if (Object.keys(update).length) await actor.update(update);
}

const resolveActor = (uuid) => {
  const doc = (typeof fromUuidSync === "function" ? fromUuidSync(uuid) : null) ?? null;
  if (doc?.documentName === "Actor") return doc;
  return game.actors?.get(String(uuid ?? "").replace(/^Actor\./, "")) ?? null;
};

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * May this requester change this character?
 *
 * The window only offers characters the player owns, but this runs on the GM, so
 * a request naming someone else's actor must be refused here. `requesterUserId`
 * comes from the socket's sender, and is absent only when the acting GM called
 * directly.
 */
function requesterFailure(actor, requesterUserId) {
  if (!requesterUserId) return null;
  const user = game.users?.get(requesterUserId);
  if (user?.isGM) return null;
  return user && actor.testUserPermission(user, "OWNER") ? null : "not_owner";
}

// `isActingGM` now lives in the shared transport — see the socket section below
// for why this system must not keep its own copy.

/** Next free numeric row key for a CSB dynamicTable. */
function nextRowKey(table) {
  let max = -1;
  for (const k of Object.keys(table ?? {})) {
    const n = Number(k);
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return String(max + 1);
}

/**
 * Heroic Skill slots. One is earned per mastered class; only heroics the
 * character actually PICKED consume one.
 *
 * The discriminator is CSB's own grant mechanism, not the skill's name. A skill
 * granted by a piece of equipment is stored as a contained sub-item — its
 * `container` prop points at the holder — which is exactly how Zarg's
 * "Maid cap (Passive)" hangs off the "Maid cap" accessory. It is flagged
 * isHeroic because it is a heroic-grade passive, but it was never a pick, and
 * counting it silently ate the slot he earned for mastering Dancer.
 *
 * Matching against the class catalogues instead would be wrong: they are
 * incomplete. Illusionist has no heroics authored at all, Tinkerer and Esper
 * have one each, yet Keren legitimately holds "Create Phantasm: Numen" and Zarg
 * holds "Deep Pockets", both authored straight onto the character. That
 * approach handed Keren two phantom slots she had already spent.
 *
 * `granted` is reported so a GM can see which heroics were excluded and why.
 */
export function heroicSlots(actor) {
  // gear copies too: they are reported in `granted` and kept out of `used` below
  const heldAll = [...indexActorSkills(actor, { excludeContained: false }).entries()].filter(([, h]) => h.isHeroic);
  const held = heldAll.map(([, h]) => h);
  // a repeatable Heroic (Chimeric Mastery) fills one slot per take
  const used = heldAll.filter(([, h]) => !isContained(h.item)).reduce((n, [key, h]) => n + heroicTakes(key, h.level), 0);
  const earned = readActorClasses(actor).filter((c) => c.mastered).length;

  return {
    earned,
    used,
    open: Math.max(0, earned - used),
    granted: held.filter((h) => isContained(h.item)).map((h) => h.item.name),
  };
}

// ── Forget me Nut ──────────────────────────────────────────────────────────
//
// Giving a Skill level back costs one nut, taken from the character doing it —
// never from a party pool, since it is their level being unwound.

const isNut = (item) => idKey(item?.name) === idKey(LEVELUP.NUT.NAME);

/** Every nut stack the actor holds, and the total across them. */
export function readNuts(actor) {
  const stacks = (actor?.items?.contents ?? []).filter(isNut);
  const count = stacks.reduce((n, i) => n + Math.max(0, num(i.system?.props?.[LEVELUP.NUT.QTY_PROP], 0)), 0);
  return { count, stacks };
}

/**
 * Consume one nut. Follows the convention in action-execution-core's
 * consumeItemIfNeeded: decrement the stack, delete it when it empties.
 */
async function consumeNut(actor) {
  const { stacks } = readNuts(actor);
  const stack = stacks.find((i) => num(i.system?.props?.[LEVELUP.NUT.QTY_PROP], 0) > 0);
  if (!stack) return false;
  const left = num(stack.system?.props?.[LEVELUP.NUT.QTY_PROP], 0) - 1;
  if (left > 0) await stack.update({ [`system.props.${LEVELUP.NUT.QTY_PROP}`]: left });
  else await actor.deleteEmbeddedDocuments("Item", [stack.id]);
  return true;
}

/** Non-mastered classes, for the p.227 "at most three" rule. */
const unmasteredCount = (actor) => readActorClasses(actor).filter((c) => !c.mastered).length;

// ── read model ─────────────────────────────────────────────────────────────

/**
 * Everything the window needs for one actor. Pure read — safe on any client.
 */
export function getState(actorUuid) {
  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const reg = getRegistry();
  const held = indexActorSkills(actor);
  const taken = readActorClasses(actor);
  const takenByKey = new Map(taken.map((c) => [c.class ? c.class.key : c.key, c]));

  const classes = reg.list.map((cls) => {
    const mine = takenByKey.get(cls.key) ?? null;
    return {
      key: cls.key,
      id: cls.id,
      name: cls.name,
      img: cls.img,
      folder: cls.folder,
      // The registry benefit is what the CLASS fixes; a class that lets the
      // player choose reports null there, and the answer lives on the actor
      // row instead. Falling through to it means a written choice is visible
      // rather than silently absent.
      benefit: cls.benefit ?? (mine?.benefit || null),
      free: cls.free,
      // Authored prose for the class browser: the quote, the body, the alt
      // names, and the Unique Mechanic (present on 21 of 42 classes).
      flavor: cls.flavor,
      lore: cls.lore,
      also: cls.also,
      mechanic: cls.mechanic,
      level: mine?.level ?? 0,
      mastered: !!mine?.mastered,
      taken: !!mine,
      skills: cls.skills.map((s) => {
        const h = held.get(s.key);
        return {
          uuid: s.uuid, key: s.key, name: s.name, img: s.img, type: s.type,
          cost: s.cost, description: s.description,
          maxLevel: s.maxLevel,
          level: h ? h.level : 0,
          atMax: (h ? h.level : 0) >= s.maxLevel,
          // >0 → taking a level also awards this many Facets. Zero when the
          // class has none authored, so Pilot's Personal Vehicle never prompts.
          facetGrant: cls.facets.length ? s.facetGrant : 0,
          // "Each time you take this Skill, choose …" (levelup-choices.js). The
          // options come from the character's copy when held, else the class's.
          choice: choiceView(h ? h.item : (typeof fromUuidSync === "function" ? fromUuidSync(s.uuid) : null), h ? h.level : 0),
        };
      }),
      facets: cls.facets.map((f) => ({
        uuid: f.uuid, key: f.key, name: f.name, img: f.img,
        description: f.description, cost: f.cost, tier: f.tier ?? 0,
        held: held.has(f.key),
        // Facet swap (12-07): the Heroic that granted this spell (Extra Spells), and gear-granted copies, which the
        // window does not offer to swap.
        heroicGrant: held.has(f.key) ? heroicGrantOf(held.get(f.key).item) : null,
        fromGear: held.has(f.key) ? isContained(held.get(f.key).item) : false,
      })),
    };
  });

  const stored = unspentPoints(actor);
  const expected = expectedPoints(actor);

  return {
    ok: true,
    // Whether this actor is a subject of advancement at all. NPCs carry levels
    // and classes, so every number below computes for them too — the flag is
    // what stops the window offering to spend on one.
    eligible: isAdvancementSubject(actor),
    actor: { uuid: actor.uuid, id: actor.id, name: actor.name, img: actor.img },
    level: num(actor.system?.props?.[PROP.LEVEL], 0),
    classLevelTotal: sumClassLevels(actor),
    points: { stored, expected, drift: stored !== expected },
    gate: gateState(),
    nuts: { count: readNuts(actor).count, name: LEVELUP.NUT.NAME, img: LEVELUP.NUT.IMG },
    rules: { maxClassLevel: RULE.MAX_CLASS_LEVEL, maxCharLevel: RULE.MAX_CHAR_LEVEL, maxUnmastered: RULE.MAX_UNMASTERED_CLASSES },
    unmastered: unmasteredCount(actor),
    heroic: {
      ...heroicSlots(actor),
      // + the choice a take asks for (Chimeric Mastery: two Species), read from the held copy on a re-take
      available: availableHeroics(actor).map((o) => {
        const mine = held.get(o.skill.key);
        const src = mine ? mine.item : (typeof fromUuidSync === "function" ? fromUuidSync(o.skill.uuid) : null);
        return { ...o, choice: choiceView(src, mine ? mine.level : 0) };
      }),
      // Heroics already on the sheet, for the collection view.
      //
      // Equipment-granted ones are excluded outright, not merely flagged. A
      // Heroic Skill in this system is something earned by mastering a class;
      // a heroic-grade passive hanging off an accessory (Zarg's "Maid cap
      // (Passive)") is a property of the item, arrives and leaves with it, and
      // is neither a pick nor a thing this window can act on. It is already
      // excluded from slot accounting — listing it anyway just invited the
      // question of why four entries showed against three taken.
      owned: [...held.entries()]
        .filter(([, h]) => h.isHeroic && !isContained(h.item))
        .map(([key, h]) => ({
          key,
          uuid: h.item.uuid,
          name: h.item.name,
          img: h.item.img,
          description: h.item.system?.props?.description ?? "",
          cost: h.item.system?.props?.cost ?? "",
          from: h.item.system?.props?.class ?? "",
          // a repeatable Heroic's takes, and its per-take choice (Chimeric Mastery's Species) for the catch-up button
          level: h.level,
          takes: heroicTakes(key, h.level),
          choice: choiceView(h.item, h.level),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
    classes,
    duplicates: reg.duplicates,
  };
}

/** The window's view of a skill's per-level choice, or null. */
const choiceView = (item, level) => choiceViewOf(item, level);

// ── validation ─────────────────────────────────────────────────────────────

function validateSpend(actor, cls, skill) {
  if (unspentPoints(actor) < 1) return fail("no_points");

  const taken = readActorClasses(actor);
  const mine = taken.find((c) => (c.class ? c.class.key : c.key) === cls.key) ?? null;
  const classLevel = mine?.level ?? 0;

  if (classLevel >= RULE.MAX_CLASS_LEVEL) return fail("class_maxed", { classLevel });
  if (num(actor.system?.props?.[PROP.LEVEL], 0) > RULE.MAX_CHAR_LEVEL) return fail("char_level_cap");

  // p.227 — never more than three non-mastered classes. Taking a level in a
  // class already held cannot break it; only opening a NEW one can.
  if (!mine && unmasteredCount(actor) >= RULE.MAX_UNMASTERED_CLASSES) {
    return fail("too_many_unmastered", { limit: RULE.MAX_UNMASTERED_CLASSES });
  }

  const owned = cls.skills.find((s) => s.uuid === skill.uuid || s.key === skill.key);
  if (!owned) return fail("skill_not_in_class");

  const held = indexActorSkills(actor, OWN_COPY).get(owned.key);
  const level = held ? held.level : 0;
  if (level >= owned.maxLevel) return fail("skill_maxed", { level, maxLevel: owned.maxLevel });

  return { ok: true, mine, classLevel, owned, skillLevel: level };
}

// ── mutations (GM-side) ────────────────────────────────────────────────────

async function applySpend({ actorUuid, classKey, skillUuid, benefit, facetUuids, choiceKeys, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  // Advancement is a player-character system. The window filters its target,
  // but this handler is the authority — see advancement-subject.js.
  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const cls = resolveClass(classKey);
  if (!cls) return fail("class_not_found");

  const skill = cls.skills.find((s) => s.uuid === skillUuid) ?? null;
  if (!skill) return fail("skill_not_found");

  const v = validateSpend(actor, cls, skill);
  if (!v.ok) return v;

  // `class_list` carries ONE benefit column per class row, not one per level,
  // so the HP/MP/IP choice is only made when the class is first opened. A class
  // whose `benefit_dropdown` names a fixed benefit never asks at all.
  const isNewClass = !v.mine;
  const chosenBenefit = cls.benefit ?? (["hp", "mp", "ip"].includes(benefit) ? benefit : null);
  if (isNewClass && !chosenBenefit) return fail("benefit_required", { classBenefit: cls.benefit });

  // The window asks for exactly the skill's grant, but only the count stated by
  // the skill is honoured here. Fewer is allowed: the pool can run out.
  const grant = cls.facets.length ? skill.facetGrant : 0;
  if (Array.isArray(facetUuids) && new Set(facetUuids).size > grant) {
    return fail("facet_count", { need: grant });
  }
  // Tiered facets (Hunter traps): a level teaches only facets of the tier it opens.
  if (Array.isArray(facetUuids) && facetUuids.some((u) => { const t = cls.facets.find((f) => f.uuid === u)?.tier ?? 0; return t > 0 && t !== v.skillLevel + 1; })) {
    return fail("facet_tier", { tier: v.skillLevel + 1 });
  }

  // Everything that can fail to resolve is resolved BEFORE the first write. This
  // used to happen after the class row was raised, so a missing source item left
  // a free class level behind with no point charged.
  const heldBefore = indexActorSkills(actor, OWN_COPY).get(skill.key);
  const skillData = heldBefore ? null : await skillDataFor(actor, skill.key, skill.uuid);
  if (!heldBefore && !skillData) return fail("skill_source_missing");

  // Per-level choices (Bane Oils' species), validated against the copy the
  // character will end up with: theirs if held, else the data about to be made.
  const choiceCheck = checkPicks(readChoices(heldBefore ? heldBefore.item : skillData, v.skillLevel), choiceKeys, v.skillLevel + 1);
  if (!choiceCheck.ok) return fail(choiceCheck.reason, { need: choiceCheck.need, key: choiceCheck.key });

  let rowKey = null;
  try {
    // 1. Class row — create or increment. CSB dynamicTables are keyed objects,
    //    so a new row is a new numeric key rather than an array push.
    const table = foundry.utils.duplicate(actor.system?.props?.[PROP.CLASS_LIST] ?? {});
    if (isNewClass) {
      // Refunding a class to zero leaves a $deleted tombstone (CSB's own
      // convention for dynamicTable rows). Re-take the same class and we must
      // revive that row rather than append a fresh key, or a player cycling a
      // class in and out grows class_list without bound.
      const tomb = Object.entries(table).find(
        ([, r]) => r?.$deleted && idKey(r.class_name) === cls.key
      );
      rowKey = tomb ? tomb[0] : nextRowKey(table);
      table[rowKey] = {
        $deleted: false,
        class_name: cls.name, // canonical spelling, not whatever was typed before
        level: 1,
        benefit: chosenBenefit,
      };
    } else {
      rowKey = v.mine.rowKey;
      const row = table[rowKey];
      if (!row) return fail("class_row_vanished");
      row.level = v.classLevel + 1;
      if (!row.benefit) row.benefit = chosenBenefit;
    }
    await actor.update({ [`system.props.${PROP.CLASS_LIST}`]: table });

    // 2. Skill — grant a copy (see skillDataFor), or raise the held one.
    if (heldBefore) {
      await heldBefore.item.update({ "system.props.level": v.skillLevel + 1 });
    } else {
      await actor.createEmbeddedDocuments("Item", [skillData]);
      await clearStash(actor, [skill.key]);
    }
    rowKey = null;   // the skill landed, so the class row now stands

    // 2a. The level's choice — switched on the character's copy, which on a
    //     first take is the item just created.
    if (choiceCheck.picks.length) {
      await setPicks(indexActorSkills(actor, OWN_COPY).get(skill.key)?.item, choiceCheck.picks, true);
    }

    // 2b. Companion skills that come WITH this one (see grantCompanions). Runs
    //     on a raise as well as a first take, so a character who took the parent
    //     before its companion existed picks it up without a migration.
    await grantCompanions(actor, [cls], skill);

    // 3. Facets. Skills like Dance or Elemental Magic award a spell/dance/
    //    symbol per level ("see Facet"); the window asks which and passes the
    //    chosen uuids. Anything already held is skipped rather than duplicated.
    if (Array.isArray(facetUuids) && facetUuids.length) {
      const heldNow = indexActorSkills(actor);
      const create = [];
      const keys = [];
      for (const uuid of new Set(facetUuids)) {
        const src = cls.facets.find((f) => f.uuid === uuid);
        if (!src || heldNow.has(src.key)) continue;
        const data = await skillDataFor(actor, src.key, uuid);
        if (!data) continue;
        create.push(data);
        keys.push(src.key);
      }
      if (create.length) {
        await actor.createEmbeddedDocuments("Item", create);
        await clearStash(actor, keys);
      }
    }

    // 4. Free benefits on a brand-new class. Only the martial-armor flag is
    //    modelled on the character sheet; the ritual/discipline flags do not
    //    follow from class ownership in this world and stay hand-managed.
    if (isNewClass && cls.free.martialArmor) {
      await actor.update({ "system.props.is_martialarmor": true });
    }

    // 4. Debit LAST — everything above has now succeeded.
    await actor.update({
      [`system.props.${PROP.SKILL_POINT}`]: Math.max(0, unspentPoints(actor) - 1),
    });

    log(`spend: ${actor.name} → ${cls.name} ${v.classLevel + 1}, ${skill.name} ${v.skillLevel + 1}`);
    await recordLedger(actor, `spent a Skill Point: ${cls.name} ${v.classLevel + 1}, ${skill.name} SL ${v.skillLevel + 1}${choiceCheck.picks.length ? ` (chose ${choiceCheck.picks.map((p) => p.label).join(", ")})` : ""}`, requesterUserId);
    await runSkillChange({ actor, key: skill.key, op: "spend", level: v.skillLevel + 1, prevLevel: v.skillLevel });
    return {
      ok: true,
      classLevel: v.classLevel + 1,
      skillLevel: v.skillLevel + 1,
      mastered: v.classLevel + 1 >= RULE.MAX_CLASS_LEVEL,
      pointsLeft: unspentPoints(actor),
    };
  } catch (e) {
    err("applySpend threw", e);
    // The class row went up but the skill did not land. Put the row back, or the
    // character keeps a level nobody paid for.
    if (rowKey !== null) {
      try {
        const table = foundry.utils.duplicate(actor.system?.props?.[PROP.CLASS_LIST] ?? {});
        if (isNewClass) table[rowKey].$deleted = true;
        else table[rowKey].level = v.classLevel;
        await actor.update({ [`system.props.${PROP.CLASS_LIST}`]: table });
      } catch (undoError) {
        err("applySpend could not restore the class row", undoError);
      }
    }
    return fail("error", { message: String(e?.message ?? e) });
  }
}

async function applyRefund({ actorUuid, classKey, skillUuid, facetUuids, choiceKeys, asideKeys = null, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const cls = resolveClass(classKey);
  if (!cls) return fail("class_not_found");

  const taken = readActorClasses(actor);
  const mine = taken.find((c) => (c.class ? c.class.key : c.key) === cls.key) ?? null;
  if (!mine || mine.level < 1) return fail("class_not_held");

  const skill = cls.skills.find((s) => s.uuid === skillUuid) ?? null;
  if (!skill) return fail("skill_not_found");

  const held = indexActorSkills(actor, OWN_COPY).get(skill.key);
  if (!held || held.level < 1) return fail("skill_not_held");

  // A level gives back everything it granted, up to what is still held. Taking
  // back fewer would let a character keep the difference: Symbolism grants two
  // symbols a level, so returning one would net a free symbol each cycle.
  const heldSkills = indexActorSkills(actor);
  // spells a Heroic granted (Extra Spells) are not this class's levels to give back
  const byClass = (f) => heldSkills.has(f.key) && !heroicGrantOf(heldSkills.get(f.key)?.item);
  const facetsBack = [...new Set(Array.isArray(facetUuids) ? facetUuids : [])]
    .map((uuid) => cls.facets.find((f) => f.uuid === uuid))
    .filter((f) => f && byClass(f));
  const facetsHeld = cls.facets.filter(byClass).length;
  const facetsOwed = Math.min(skill.facetGrant ?? 0, facetsHeld);
  if (facetsBack.length !== facetsOwed) return fail("facet_count", { need: facetsOwed });

  // Per-level choices go back with the level, exactly as many as it can no longer hold.
  const choiceBack = checkGiveBack(readChoices(held.item, held.level), choiceKeys, held.level - 1);
  if (!choiceBack.ok) return fail(choiceBack.reason, { need: choiceBack.need, key: choiceBack.key });

  // Refuse rather than cascade. A player who unlearns one skill should never
  // watch three others disappear with it.
  const { broken, slotsOver, earned, used } = changeBlockers(actor, {
    classLevels: { [cls.key]: mine.level - 1 },
    skillLevels: { [skill.key]: held.level - 1 },
    removed: facetsBack.map((f) => f.key),
  });
  if (broken.length) return fail("would_orphan_heroic", { broken });
  if (slotsOver) return fail("would_exceed_heroic_slots", { earned, used });

  // The price, checked before anything moves. Charged after the level is
  // actually given back, so a failure part-way cannot bill for nothing.
  const nutsBefore = readNuts(actor).count;
  if (nutsBefore < 1) return fail("no_nuts", { have: nutsBefore, need: 1 });

  try {
    // 00. Choices handed back — switched off BEFORE the stash copy is taken, so
    //     a skill refunded to zero is stashed with nothing chosen.
    if (choiceBack.picks.length) await setPicks(held.item, choiceBack.picks, false);

    // 0. Keep a copy of whatever is about to leave the sheet (see the stash).
    const leaving = facetsBack.map((f) => heldSkills.get(f.key).item);
    await stashItems(actor, held.level <= 1 ? [...leaving, held.item] : leaving);

    // 0b. Facets handed back with the level.
    if (leaving.length) await actor.deleteEmbeddedDocuments("Item", leaving.map((i) => i.id));

    // 1. Skill down, removed entirely at zero.
    if (held.level <= 1) await held.item.delete();
    else await held.item.update({ "system.props.level": held.level - 1 });

    // 2. Class row down; CSB deletes a dynamicTable row via $deleted, not by
    //    dropping the key.
    const table = foundry.utils.duplicate(actor.system?.props?.[PROP.CLASS_LIST] ?? {});
    const row = table[mine.rowKey];
    if (row) {
      if (mine.level <= 1) row.$deleted = true;
      else row.level = mine.level - 1;
      await actor.update({ [`system.props.${PROP.CLASS_LIST}`]: table });
    }

    // 3. Revoke the martial flag only when no OTHER held class still grants it.
    if (mine.level <= 1 && cls.free.martialArmor) {
      const stillGranted = readActorClasses(actor).some(
        (c) => c.class && c.class.key !== cls.key && c.class.free.martialArmor
      );
      if (!stillGranted) await actor.update({ "system.props.is_martialarmor": false });
    }

    // 4. Pay the nut, then credit the point. Both last, after the writes that
    //    could fail — the same ordering the spend path uses.
    const paid = await consumeNut(actor);
    await actor.update({
      [`system.props.${PROP.SKILL_POINT}`]: unspentPoints(actor) + 1,
    });

    log(`refund: ${actor.name} → ${cls.name} ${mine.level - 1}, ${skill.name} ${held.level - 1} (nut paid: ${paid})`);
    await recordLedger(actor, `refunded a Skill Point: ${cls.name} ${mine.level - 1}, ${skill.name} SL ${held.level - 1}${paid ? " (1 nut paid)" : ""}${choiceBack.picks.length ? ` (gave back ${choiceBack.picks.map((p) => p.label).join(", ")})` : ""}`, requesterUserId);
    await runSkillChange({ actor, key: skill.key, op: "refund", level: held.level - 1, prevLevel: held.level, asideKeys });
    return {
      ok: true,
      classLevel: mine.level - 1,
      skillLevel: held.level - 1,
      pointsLeft: unspentPoints(actor),
      nutsLeft: readNuts(actor).count,
    };
  } catch (e) {
    err("applyRefund threw", e);
    return fail("error", { message: String(e?.message ?? e) });
  }
}

/**
 * Give a picked Heroic Skill back, freeing its slot.
 *
 * Costs one nut, like a level. This is what makes "unlearn X first" something a
 * player can actually do: without it, every mastered class with a Heroic hanging
 * off it could never be refunded at all.
 *
 * Companions go with the parent here, unlike a refund (see grantCompanions): the
 * stash keeps them, so nothing is lost and a re-pick brings them back.
 */
async function applyUnlearn({ actorUuid, skillKey, asideKeys = null, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const held = indexActorSkills(actor, { excludeContained: false }); // sees gear, to refuse with heroic_from_gear
  const heroic = held.get(skillKey);
  if (!heroic?.isHeroic) return fail("heroic_not_held");
  // Equipment grants this one. It arrives and leaves with the item.
  if (isContained(heroic.item)) return fail("heroic_from_gear");

  // A repeatable Heroic taken more than once gives back ONE take: its level drops, the picks that came with that take
  // are switched off (Chimeric Mastery: that pair of Species), and the skill stays, so nothing depends-on breaks.
  if (REPEATABLE_HEROICS.has(skillKey) && heroic.level > 1) {
    if (readNuts(actor).count < 1) return fail("no_nuts", { have: readNuts(actor).count, need: 1 });
    try {
      const c = readChoices(heroic.item, heroic.level);
      const back = c ? lastTakePicks(heroic.item, Math.max(0, c.held - choiceTarget(c.spec, heroic.level - 1))) : [];
      if (back.length) await setPicks(heroic.item, back, false);
      await dropLastTake(heroic.item);
      await heroic.item.update({ "system.props.level": heroic.level - 1 });
      await consumeNut(actor);
      const gave = back.length ? ` (gave back ${back.map((p) => p.label).join(", ")})` : "";
      log(`unlearn: ${actor.name} → ${heroic.item.name} take ${heroic.level}${gave}`);
      await recordLedger(actor, `unlearned one take of the Heroic Skill ${heroic.item.name}${gave}`, requesterUserId);
      await runSkillChange({ actor, key: skillKey, op: "unlearn", level: heroic.level - 1, prevLevel: heroic.level, asideKeys });
      return { ok: true, name: heroic.item.name, slots: heroicSlots(actor), nutsLeft: readNuts(actor).count };
    } catch (e) {
      err("applyUnlearn (one take) threw", e);
      return fail("error", { message: String(e?.message ?? e) });
    }
  }

  const broken = heroicsBrokenBy(actor, { removed: [skillKey] });
  if (broken.length) return fail("would_orphan_heroic", { broken });

  const nutsBefore = readNuts(actor).count;
  if (nutsBefore < 1) return fail("no_nuts", { have: nutsBefore, need: 1 });

  try {
    const companions = companionKeysOf(heroic.item)
      .map((key) => held.get(key)?.item)
      .filter(Boolean);
    // the spells it granted (Extra Spells) leave with it, into the stash like companions
    const owned = actor.items?.contents ?? (Array.isArray(actor.items) ? actor.items : [...(actor.items?.values?.() ?? [])]);
    for (const it of owned) if (heroicGrantOf(it) === skillKey && !companions.includes(it)) companions.push(it);
    const leaving = [heroic.item, ...companions];
    await stashItems(actor, leaving);
    await actor.deleteEmbeddedDocuments("Item", leaving.map((i) => i.id));
    await consumeNut(actor);

    log(`unlearn: ${actor.name} → ${heroic.item.name}`);
    await recordLedger(actor, `unlearned the Heroic Skill ${heroic.item.name}`, requesterUserId);
    await runSkillChange({ actor, key: skillKey, op: "unlearn", level: 0, prevLevel: heroic.level, asideKeys });
    return { ok: true, name: heroic.item.name, slots: heroicSlots(actor), nutsLeft: readNuts(actor).count };
  } catch (e) {
    err("applyUnlearn threw", e);
    return fail("error", { message: String(e?.message ?? e) });
  }
}

/**
 * Catch-up: make the per-level choices a held skill still owes, with no point
 * spent. For a character who had the skill before choices were asked at
 * level-up (Zarg's Bane Oils SL 2 with no species), or who skipped the ask.
 */
async function applyChoose({ actorUuid, skillKey, choiceKeys, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const held = indexActorSkills(actor).get(skillKey);
  if (!held || held.level < 1) return fail("skill_not_held");

  const choices = readChoices(held.item, held.level);
  if (!choices) return fail("choice_not_offered");
  if (!Array.isArray(choiceKeys) || !choiceKeys.length) return fail("choice_count", { need: choices.owed });
  const check = checkPicks(choices, choiceKeys, held.level);
  if (!check.ok) return fail(check.reason, { need: check.need, key: check.key });

  try {
    await setPicks(held.item, check.picks, true);
    if (REPEATABLE_HEROICS.has(skillKey)) await recordTake(held.item, check.picks.map((p) => p.key));
    const names = check.picks.map((p) => p.label).join(", ");
    log(`choose: ${actor.name} → ${held.item.name}: ${names}`);
    await recordLedger(actor, `chose ${choices.spec.label} for ${held.item.name}: ${names}`, requesterUserId);
    await runSkillChange({ actor, key: skillKey, op: "choose", level: held.level, prevLevel: held.level });
    return { ok: true, name: held.item.name, chosen: check.picks.map((p) => p.label), owed: readChoices(held.item, held.level)?.owed ?? 0 };
  } catch (e) {
    err("applyChoose threw", e);
    return fail("error", { message: String(e?.message ?? e) });
  }
}

/**
 * Heroics that teach spells when picked (core book universal Heroic "Extra Spells": any two spells of ONE list, Elementalist,
 * Entropist or Spiritist). Keyed by idKey of the Heroic. The window asks for the spells (facetUuids); every granted spell
 * carries flags.<module>.grantedByHeroic = <that key>, so unlearning the Heroic takes them along and a class refund
 * never counts them as that class's own.
 */
const HEROIC_SPELL_GRANTS = LEVELUP.HEROIC_SPELL_GRANTS;
export const heroicGrantOf = (item) => item?.flags?.[LEVELUP.MODULE_ID]?.grantedByHeroic ?? null;

/** The spell pools a spell-granting Heroic offers this actor: [{ cls, spells: [facet…] }], held spells left out. */
export function heroicSpellPools(actor, heroicKey) {
  const g = HEROIC_SPELL_GRANTS[heroicKey];
  if (!g) return null;
  const held = indexActorSkills(actor);
  return g.fromClasses.map((n) => resolveClass(n)).filter(Boolean)
    .map((cls) => ({ cls, spells: cls.facets.filter((f) => !held.has(f.key)) }));
}

/**
 * Swap one learned Facet (or one per-level choice) for another, for 1 Forget me Nut (Keren's ask, 12-07).
 * Class level, skill level and Skill Points stay as they are: only WHICH Facet the level bought changes.
 *
 *   kind "facet":  { classKey, outKey, inUuid }  a Facet of that class this character learned → one they have not.
 *                  A spell a Heroic granted (Extra Spells) swaps only within that Heroic's lists and keeps its mark.
 *   kind "choice": { skillKey, outKey, inKey }   one per-level pick switched off, another switched on (Bane Oils,
 *                  Heroic Companion, Spell Mimic, Chimeric Mastery, Expanded Party).
 *
 * The Facet that leaves is stashed like a refund's, so learning it again later brings back the same copy.
 */
async function applySwap({ actorUuid, kind, classKey, skillKey, outKey, inUuid, inKey, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const nutsBefore = readNuts(actor).count;

  if (kind === "choice") {
    const held = indexActorSkills(actor, OWN_COPY).get(skillKey);
    if (!held || held.level < 1) return fail("skill_not_held");
    if (isContained(held.item)) return fail("skill_from_gear");
    const c = readChoices(held.item, held.level);
    if (!c) return fail("choice_not_offered");
    const out = c.options.find((o) => o.key === String(outKey));
    const inn = c.options.find((o) => o.key === String(inKey));
    if (!out || !inn) return fail("choice_unknown", { key: !out ? outKey : inKey });
    if (!out.held) return fail("choice_not_held", { key: out.key });
    if (inn.held) return fail("choice_already_held", { key: inn.key });
    // grouped choices (Personal Vehicle): a module for a module, never the frame (fixed until its level is refunded)
    const grp = (c.spec.groups ?? []).find((g) => g.id === out.group);
    if ((out.group ?? "") !== (inn.group ?? "") || grp?.swap === false) return fail("choice_no_swap", { key: out.key });
    if (nutsBefore < 1) return fail("no_nuts", { have: nutsBefore, need: 1 });
    try {
      await setPicks(held.item, [out], false);
      await setPicks(held.item, [inn], true);
      // a repeatable Heroic remembers which picks came with which take: the new pick takes the old one's place
      const takes = held.item.flags?.[LEVELUP.MODULE_ID]?.choiceTakes;
      if (REPEATABLE_HEROICS.has(skillKey) && Array.isArray(takes)) {
        const next = takes.map((t) => (Array.isArray(t) ? t.map((k) => (k === out.key ? inn.key : k)) : t));
        await held.item.update({ [`flags.${LEVELUP.MODULE_ID}.choiceTakes`]: next });
      }
      await consumeNut(actor);
      log(`swap: ${actor.name} → ${held.item.name}: ${out.label} → ${inn.label}`);
      await recordLedger(actor, `swapped a ${c.spec.label} of ${held.item.name}: ${out.label} → ${inn.label} (1 nut paid)`, requesterUserId);
      await runSkillChange({ actor, key: skillKey, op: "swap", level: held.level, prevLevel: held.level });
      return { ok: true, out: out.label, in: inn.label, nutsLeft: readNuts(actor).count };
    } catch (e) {
      err("applySwap (choice) threw", e);
      return fail("error", { message: String(e?.message ?? e) });
    }
  }

  if (kind !== "facet") return fail("swap_kind", { kind });
  const cls = resolveClass(classKey);
  if (!cls) return fail("class_not_found");
  const heldSkills = indexActorSkills(actor);
  const outFacet = cls.facets.find((f) => f.key === outKey) ?? null;
  if (!outFacet) return fail("facet_not_found");
  const outHeld = heldSkills.get(outFacet.key);
  if (!outHeld) return fail("facet_not_held");
  if (isContained(outHeld.item)) return fail("facet_from_gear");
  const inFacet = cls.facets.find((f) => f.uuid === inUuid) ?? null;
  if (!inFacet) return fail("facet_not_in_class");
  if (heldSkills.has(inFacet.key)) return fail("facet_already_held");

  const grant = heroicGrantOf(outHeld.item);
  if (grant) {
    // Extra Spells: only spells of the lists that Heroic offers
    const pools = heroicSpellPools(actor, grant) ?? [];
    if (!pools.some((p) => p.cls.key === cls.key && p.spells.some((f) => f.key === inFacet.key))) {
      return fail("facet_not_in_heroic_pool", { heroic: grant });
    }
  } else {
    // a class Facet must be one this class's levels bought
    const mine = readActorClasses(actor).find((c) => (c.class ? c.class.key : c.key) === cls.key);
    if (!mine || mine.level < 1) return fail("class_not_held");
  }

  const { broken } = changeBlockers(actor, { removed: [outFacet.key] });
  if (broken.length) return fail("would_orphan_heroic", { broken });
  if (nutsBefore < 1) return fail("no_nuts", { have: nutsBefore, need: 1 });

  try {
    // the new copy is built BEFORE anything leaves, so a missing source cannot cost the old Facet
    const data = await skillDataFor(actor, inFacet.key, inFacet.uuid);
    if (!data) return fail("facet_source_missing");
    // keeps (or drops) the Heroic's mark: a stashed copy could carry one from an earlier Extra Spells take
    if (grant) foundry.utils.setProperty(data, `flags.${LEVELUP.MODULE_ID}.grantedByHeroic`, grant);
    else if (data.flags?.[LEVELUP.MODULE_ID]) delete data.flags[LEVELUP.MODULE_ID].grantedByHeroic;
    await stashItems(actor, [outHeld.item]);
    await actor.deleteEmbeddedDocuments("Item", [outHeld.item.id]);
    await actor.createEmbeddedDocuments("Item", [data]);
    await clearStash(actor, [inFacet.key]);
    await consumeNut(actor);
    log(`swap: ${actor.name} → ${cls.name}: ${outFacet.name} → ${inFacet.name}`);
    await recordLedger(actor, `swapped a Facet: ${outFacet.name} → ${inFacet.name} (1 nut paid)`, requesterUserId);
    await runSkillChange({ actor, key: inFacet.key, op: "swap", level: 1, prevLevel: 0 });
    await runSkillChange({ actor, key: outFacet.key, op: "swap", level: 0, prevLevel: 1 });
    return { ok: true, out: outFacet.name, in: inFacet.name, nutsLeft: readNuts(actor).count, pointsLeft: unspentPoints(actor) };
  } catch (e) {
    err("applySwap (facet) threw", e);
    return fail("error", { message: String(e?.message ?? e) });
  }
}

async function applyHeroic({ actorUuid, skillUuid, facetUuids = null, choiceKeys = null, requesterUserId }) {
  const gate = gateState();
  if (!gate.open) return fail("gate_closed", { gate });

  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");

  const wrongSubject = subjectFailure(actor) ?? requesterFailure(actor, requesterUserId);
  if (wrongSubject) return fail(wrongSubject);

  const slots = heroicSlots(actor);
  if (slots.open < 1) return fail("no_heroic_slot", { slots });

  const offer = availableHeroics(actor).find((o) => o.skill.uuid === skillUuid);
  if (!offer) return fail("heroic_not_available");
  if (!offer.evaluable) return fail("requirement_unevaluable", { prose: offer.prose });
  if (!offer.met) {
    return fail("requirement_not_met", { missing: offer.clauses.filter((c) => !c.met).map((c) => c.label) });
  }

  // a spell-granting Heroic (Extra Spells): exactly `count` spells, all from ONE of its lists, none already held
  const grant = HEROIC_SPELL_GRANTS[offer.skill.key];
  let spellSrc = [];
  if (grant) {
    const ids = [...new Set(Array.isArray(facetUuids) ? facetUuids : [])];
    const pools = heroicSpellPools(actor, offer.skill.key) ?? [];
    const pool = pools.find((p) => ids.length && ids.every((u) => p.spells.some((f) => f.uuid === u)));
    if (ids.length !== grant.count || !pool) return fail("facet_count", { need: grant.count, lists: grant.fromClasses });
    spellSrc = ids.map((u) => pool.spells.find((f) => f.uuid === u));
  }

  // A re-take (a repeatable Heroic, Chimeric Mastery) raises the held copy by one level. Its per-take choice
  // (two Species) is checked against the copy the character will hold: theirs on a re-take, else the data to grant.
  const heldCopy = offer.retake ? indexActorSkills(actor).get(offer.skill.key) : null;
  if (offer.retake && !heldCopy) return fail("heroic_not_available");
  const fromStash = skillUuid === stashUuid(offer.skill.key);
  const data = heldCopy ? null : await skillDataFor(actor, offer.skill.key, fromStash ? null : skillUuid);
  if (!heldCopy && !data) return fail("skill_source_missing");
  const levelBefore = heldCopy ? heldCopy.level : 0;
  const choiceCheck = checkPicks(readChoices(heldCopy ? heldCopy.item : data, levelBefore), choiceKeys, levelBefore + 1);
  if (!choiceCheck.ok) return fail(choiceCheck.reason, { need: choiceCheck.need, key: choiceCheck.key });

  try {
    if (heldCopy) {
      await heldCopy.item.update({ "system.props.level": levelBefore + 1 });
    } else {
      await actor.createEmbeddedDocuments("Item", [data]);
      await clearStash(actor, [offer.skill.key]);
    }
    if (choiceCheck.picks.length) {
      const copy = indexActorSkills(actor).get(offer.skill.key)?.item;
      await setPicks(copy, choiceCheck.picks, true);
      await recordTake(copy, choiceCheck.picks.map((p) => p.key));
    }
    if (spellSrc.length) {
      const create = [];
      for (const f of spellSrc) {
        const d = await skillDataFor(actor, f.key, f.uuid);
        if (!d) continue;
        d.flags = foundry.utils.mergeObject(d.flags ?? {}, { [LEVELUP.MODULE_ID]: { grantedByHeroic: offer.skill.key } });
        create.push(d);
      }
      if (create.length) await actor.createEmbeddedDocuments("Item", create);
      await clearStash(actor, spellSrc.map((f) => f.key));
    }

    // Companions ride along with the heroic that names them — Birth of the Cruel
    // brings its Dismiss. Searched across every class that offered this heroic,
    // since the companion lives on whichever one declares it.
    await grantCompanions(actor, offer.from, offer.skill);

    const chose = choiceCheck.picks.length ? ` (chose ${choiceCheck.picks.map((p) => p.label).join(", ")})` : "";
    log(`heroic: ${actor.name} → ${offer.skill.name}${heldCopy ? ` (take ${levelBefore + 1})` : ""}${chose}`);
    await recordLedger(actor, `${heldCopy ? `took the Heroic Skill ${offer.skill.name} again (take ${levelBefore + 1})` : `learned the Heroic Skill ${offer.skill.name}`}${chose}`, requesterUserId);
    await runSkillChange({ actor, key: offer.skill.key, op: "heroic", level: levelBefore + 1, prevLevel: levelBefore });
    // Heroic picks are free — no Skill Point moves.
    return { ok: true, name: offer.skill.name, slots: heroicSlots(actor) };
  } catch (e) {
    err("applyHeroic threw", e);
    return fail("error", { message: String(e?.message ?? e) });
  }
}

// ── socket plumbing ────────────────────────────────────────────────────────
//
// The transport is SHARED with the attribute system (advancement-net.js) and is
// deliberately not duplicated here. This system once shipped with two live
// channels and listeners on both, so every player request applied twice —
// invisible from the GM seat, because the GM path short-circuits and never
// touches the socket. A second system copy-pasting this would recreate it.
//
// Message types stay namespaced ("levelup.*") so domains cannot collide on the
// single channel.

registerHandler(LEVELUP.MSG.SPEND_REQ,  LEVELUP.MSG.SPEND_RES,  applySpend);
registerHandler(LEVELUP.MSG.REFUND_REQ, LEVELUP.MSG.REFUND_RES, applyRefund);
registerHandler(LEVELUP.MSG.HEROIC_REQ, LEVELUP.MSG.HEROIC_RES, applyHeroic);
registerHandler(LEVELUP.MSG.UNLEARN_REQ, LEVELUP.MSG.UNLEARN_RES, applyUnlearn);
registerHandler(LEVELUP.MSG.CHOOSE_REQ, LEVELUP.MSG.CHOOSE_RES, applyChoose);
registerHandler(LEVELUP.MSG.SWAP_REQ, LEVELUP.MSG.SWAP_RES, applySwap);

const REQ_OPTS = { timeoutMs: LEVELUP.REQUEST_TIMEOUT_MS };

// ── public API ─────────────────────────────────────────────────────────────

/**
 * Grant every companion this actor's HELD skills declare but that they lack.
 *
 * This is the BACKFILL lever, and it exists because `grantCompanions` only fires
 * on a purchase: a heroic is never re-offered once held (`availableHeroics` skips
 * it) and a base skill at max SL fails `validateSpend` before the grant runs. So
 * declaring a companion on a skill characters ALREADY hold reaches none of them.
 * Run this once after declaring one:
 *
 *   FUCompanion.api.levelUp.reconcileCompanions(actor)
 *
 * Idempotent — anything already held is skipped, so a second run grants nothing.
 * Returns the names granted, so an empty array is a real "nothing was missing".
 */
export async function reconcileCompanions(actor) {
  if (!actor) return [];
  const granted = [];
  const reg = getRegistry();
  for (const cls of [...reg.list, ...(reg.universal ? [reg.universal] : [])]) {
    for (const skill of [...cls.skills, ...cls.heroics, ...cls.facets]) {
      if (!skill.companions?.length) continue;
      // Only parents this actor actually holds. `held` is re-read inside
      // grantCompanions on every call, so grants made earlier in this loop are
      // seen by later ones and nothing is created twice.
      if (!indexActorSkills(actor).has(skill.key)) continue;
      granted.push(...(await grantCompanions(actor, [cls], skill)));
    }
  }
  if (granted.length) log(`reconcileCompanions: ${actor.name} ← ${granted.join(", ")}`);
  return granted;
}

export const spendPoint  = (p) => request(LEVELUP.MSG.SPEND_REQ,  p, REQ_OPTS);
export const refundPoint = (p) => request(LEVELUP.MSG.REFUND_REQ, p, REQ_OPTS);
export const pickHeroic  = (p) => request(LEVELUP.MSG.HEROIC_REQ, p, REQ_OPTS);
export const unlearnHeroic = (p) => request(LEVELUP.MSG.UNLEARN_REQ, p, REQ_OPTS);
export const chooseOptions = (p) => request(LEVELUP.MSG.CHOOSE_REQ, p, REQ_OPTS);
export const swapSkill = (p) => request(LEVELUP.MSG.SWAP_REQ, p, REQ_OPTS);

/**
 * What would refuse this change? Pure read, for the window's − buttons.
 * @see changeBlockers
 */
export function previewChange(actorUuid, change) {
  const actor = resolveActor(actorUuid);
  return actor ? changeBlockers(actor, change) : { broken: [], slotsOver: false };
}

/** GM-only: reconcile a drifted counter to the derived value. */
export async function healPoints(actorUuid) {
  if (!game.user?.isGM) return fail("gm_only");
  const actor = resolveActor(actorUuid);
  if (!actor) return fail("actor_not_found");
  const expected = expectedPoints(actor);
  await actor.update({ [`system.props.${PROP.SKILL_POINT}`]: expected });
  return { ok: true, skill_point: expected };
}

function registerApi() {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.levelUp = {
    getState, spendPoint, refundPoint, pickHeroic, unlearnHeroic, chooseOptions, swapSkill, previewChange, healPoints,
    heroicSlots, gateState, invalidateRegistry,
    // Used by save-extractors.js (see "save load" above).
    isProgressSkill, isGrantedSkill, choicesDiffer, restoreChoices, stashForRollback,
    // The companion backfill lever — see reconcileCompanions. Exposed because
    // declaring a companion on an already-held skill reaches nobody otherwise,
    // and a GM needs a way to run it without a level-up.
    reconcileCompanions,
  };
}

Hooks.once("init", registerApi);
Hooks.once("ready", () => {
  installNet();
  // Class actors are authored rarely, but when they are the cache must go.
  for (const hook of ["createItem", "updateItem", "deleteItem", "updateActor"]) {
    Hooks.on(hook, (doc) => {
      const actor = doc?.documentName === "Actor" ? doc : doc?.parent;
      if (actor?.type === "character" && actor?.folder) invalidateRegistry();
    });
  }
  log("ready");
});
