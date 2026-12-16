// ============================================================================
// Battle rituals — Rituals during Conflicts (core p.121) + Fast Rituals (HFA).
//
// The out-of-battle Ritual window (scripts/ritual-system) casts in one step.
// Inside a conflict the book splits it in three, and each step is one Objective
// option (authored by data-migrations/2026-12-14-battle-rituals.js):
//
//   Begin Ritual    (objective:ritual_begin)    pick discipline, potency, area
//                   pre-card; a Ritual Clock is made (sections by potency) and
//                   the action's own check pushes it at once.
//   Channel Ritual  (objective:ritual_channel)  anyone: a check pushes a
//                   Ritual Clock (Clock Interaction no longer lists them).
//   The pushes roll the ritual's own Magic Check pair (book: the GM picks the
//   Attributes; user ruling 12-14: Arcanism WLP + WLP, the rest INS + WLP, and
//   Chimerism the pair its Ritual Chimerism skill chose) vs DL 10.
//   Complete Ritual (objective:ritual_complete) caster only, clock full: offer a
//                   material (or none), the check rolls the discipline's pair vs
//                   the potency DL, and the MP + material are paid now.
//
// Nothing is paid before the cast: the book's MP is spent at step 3. A battle
// that ends first sweeps the clock (lifecycle "combat") and costs nothing.
//
// Fast Rituals: a caster who knows it gets a clock two sections smaller, never
// below four (Minor 4, Medium 4, Major 4, Extreme 6).
//
// State: the clock (tags "ritual" + "ritual-caster:<actorUuid>") and one flag on
// the caster, flags[NS].battleRitual = { clockId, discipline, potency, area,
// sections }. The flag is only trusted while its clock still exists, so a swept
// clock needs no clean-up.
// ============================================================================

import { POTENCY, AREA, POTENCY_ORDER, AREA_ORDER, disciplineById, discountForRarity } from "../ritual-system/ritual-const.js";
import { computeCost, currentMp, ritualPairFor, chimerismAltChoice, ritualChimerismSkill } from "../ritual-system/ritual-cost.js";
import { disciplinesForActor } from "../ritual-system/ritual-actor.js";
import { isMaterial, quantityOf, rarityOf, resolvePartyActor, resolveMaterial, consumeMaterial } from "../ritual-system/ritual-materials.js";
import { outcomeCard } from "../ritual-system/ritual-cast.js";
import { debitCost } from "./skill-cost.js";
import { SimMode } from "./sim/sim-mode.js";
import { log, warn } from "./logger.js";

const NS = "fabula-ultima-companion";
const FLAG = "battleRitual";
export const RITUAL_CLOCK_TAG = "ritual";
const CASTER_TAG = "ritual-caster:";
const CHANNEL_DL = 10;
const FAST_CUT = 2;
const FAST_MIN = 4;

const clocksApi = () => globalThis.FUCompanion?.api?.clocks ?? null;
const potencyById = (id) => Object.values(POTENCY).find((p) => p.id === String(id ?? "").toLowerCase()) ?? null;
const areaById = (id) => Object.values(AREA).find((a) => a.id === String(id ?? "").toLowerCase()) ?? null;

// ── Fast Rituals ────────────────────────────────────────────────────────────

// The world item is "Fast Ritual"; the High Fantasy Atlas prints "Fast Rituals".
const FAST_RITUAL_NAMES = new Set(["Fast Ritual", "Fast Rituals"].map((n) => n.toLowerCase()));

/** True when the actor knows Fast Rituals (either spelling). */
export function hasFastRituals(actor) {
  return !!actor?.items?.some?.((i) => FAST_RITUAL_NAMES.has(String(i?.name ?? "").trim().toLowerCase()));
}

/** Ritual Clock size for this caster and potency. */
export function ritualSections(actor, potencyId) {
  const p = potencyById(potencyId);
  if (!p) return 0;
  return hasFastRituals(actor) ? Math.max(FAST_MIN, p.sections - FAST_CUT) : p.sections;
}

// ── State ───────────────────────────────────────────────────────────────────

export function isRitualClock(clock) {
  return Array.isArray(clock?.tags) && clock.tags.includes(RITUAL_CLOCK_TAG);
}

/** The caster's live ritual { ...flag, clock }, or null (no flag, or its clock is gone). */
export function battleRitualOf(actor) {
  const f = actor?.flags?.[NS]?.[FLAG];
  if (!f?.clockId) return null;
  const clocks = clocksApi();
  const clock = clocks?.get?.(f.clockId) ?? null;
  if (!clock || clock.state === clocks.CLOCK_STATE?.DISCARDED) return null;
  return { ...f, clock };
}

/** 1 when the caster's Ritual Clock is full. */
export function ritualReady(actor) {
  const r = battleRitualOf(actor);
  if (!r) return false;
  return r.clock.value >= r.clock.sections || r.clock.state === clocksApi()?.CLOCK_STATE?.RESOLVED;
}

/** ACTIVE ritual clocks the viewer may push. */
export function ritualClockCount() {
  try {
    const clocks = clocksApi();
    if (!clocks?.list) return 0;
    const isGM = !!globalThis.game?.user?.isGM;
    return (clocks.list({ state: clocks.CLOCK_STATE.ACTIVE }) ?? [])
      .filter(isRitualClock)
      .filter((c) => isGM || c.visibility !== clocks.VISIBILITY?.GM)
      .length;
  } catch { return 0; }
}

/**
 * Check override for an Objective whose pair/DL depends on the caster's ritual.
 * Complete Ritual rolls the discipline's Magic Check pair against the potency DL.
 */
export function ritualCheckOverride(objectiveId, actor) {
  if (objectiveId !== "ritual_complete") return null;
  const r = battleRitualOf(actor);
  if (!r) return null;
  const [a1, a2] = (Array.isArray(r.attrs) && r.attrs.length === 2) ? r.attrs : ritualPairFor(actor, r.discipline);
  const p = potencyById(r.potency);
  log(`battle_ritual.complete: Magic Check ${a1} + ${a2} vs DL ${p?.dl ?? 0}`);
  return { rolledA1: a1, rolledA2: a2, dl: p?.dl ?? 0 };
}

/**
 * The Magic Check pair for a Begin / Channel push, read from the pre-roll picks
 * (labels, as they replay): Begin = the picked discipline's pair for this actor;
 * Channel = the picked clock's own pair (set at Begin). null = not a ritual push.
 */
export function ritualPushPair(ar, menuPicks, actor) {
  const id = String(ar?.objectiveId ?? "");
  const picked = (k) => (menuPicks?.[k] ?? []).map((v) => String(v).trim());
  if (id === "ritual_begin") {
    const label = picked("rb_disc")[0] ?? "";
    const d = disciplinesForActor(actor).find((x) => label === x.label || label.startsWith(`${x.label} (`));
    if (!d) return null;
    const alt = d.id === "chimerism" && /\(MIG\b/i.test(label) ? true : d.id === "chimerism" && /\(INS\b/i.test(label) ? false : null;
    return ritualPairFor(actor, d.id, alt);
  }
  if (id === "ritual_channel") {
    const clocks = clocksApi();
    if (!clocks?.list) return null;
    const want = picked("rc_pick").map((v) => v.replace(/^(Fill|Erase):\s*/i, "").trim());
    const live = (clocks.list({ state: clocks.CLOCK_STATE.ACTIVE }) ?? []).filter(isRitualClock);
    const c = live.find((x) => want.includes(String(x.name ?? "").trim())) ?? (live.length === 1 ? live[0] : null);
    const a = String(c?.check?.attrA ?? "").toUpperCase(), b = String(c?.check?.attrB ?? "").toUpperCase();
    return a && b ? [a, b] : null;
  }
  return null;
}

// ── Materials (sync: menus are built synchronously) ─────────────────────────

let _partyId = null;
async function primeParty() {
  try { _partyId = (await resolvePartyActor())?.id ?? _partyId; } catch { /* keep the last */ }
}
Hooks.once?.("ready", () => { primeParty(); });

function materialsFor(actor) {
  const out = [];
  const add = (owner, party = false) => {
    for (const i of owner?.items ?? []) {
      if (!isMaterial(i) || quantityOf(i) <= 0 || i.name === "(Empty)") continue;
      out.push({ actorUuid: owner.uuid, itemId: i.id, name: i.name, img: i.img, party, rarity: rarityOf(i), discount: discountForRarity(rarityOf(i)) });
    }
  };
  add(actor);
  const party = _partyId ? game.actors?.get(_partyId) : null;
  if (party && party.id !== actor?.id) add(party, true);
  return out.sort((a, b) => (b.discount - a.discount) || a.name.localeCompare(b.name));
}

// ── Menus (open_action_menu dynamic sources) ────────────────────────────────

const setRow = (base, key, value) => ({
  effect_kind: "battle_ritual", ritual_op: "set", ritual_key: key, ritual_value: String(value),
  effect_label: `${base}:${value}`,
});

/** `menu_dynamic_source: ritual_discipline | ritual_potency | ritual_area | ritual_material`. */
export function buildRitualMenuOptions(source, row, ctx) {
  const options = [];
  const optionRows = [];
  const actor = ctx?.reactorActor ?? null;
  const base = row.effect_label ?? source;

  if (source === "ritual_discipline") {
    for (const d of disciplinesForActor(actor)) {
      // Chimerism before its Ritual Chimerism pick: offer both pairs; the one
      // taken is kept on the skill from then on (the book's "when you acquire").
      const full = disciplineById(d.id);   // the actor list carries id/label only
      if (d.id === "chimerism" && full?.altAttrs && chimerismAltChoice(actor) == null) {
        for (const [alt, pair] of [[false, full.attrs], [true, full.altAttrs]]) {
          options.push({ label: `${d.label} (${pair.join(" + ")})`, description: `Magic Check ${pair.join(" + ")} • Ritual Chimerism keeps this pair from now on`, icon: d.icon ?? null, disabled: false });
          optionRows.push(setRow(base, "rit_disc", `${d.id}|${alt ? "alt" : "std"}`));
        }
        continue;
      }
      const [a1, a2] = ritualPairFor(actor, d.id);
      options.push({ label: d.label, description: `Magic Check ${a1} + ${a2}`, icon: d.icon ?? null, disabled: false });
      optionRows.push(setRow(base, "rit_disc", d.id));
    }
  } else if (source === "ritual_potency") {
    const fast = hasFastRituals(actor);
    for (const id of POTENCY_ORDER) {
      const p = potencyById(id);
      const n = ritualSections(actor, id);
      const clockTxt = fast && n !== p.sections ? `Clock ${p.sections} → ${n} (Fast Rituals)` : `Clock ${n}`;
      options.push({ label: p.label, description: `${clockTxt} • ${p.mp} MP • DL ${p.dl}`, disabled: false, badge: `${n}` });
      optionRows.push(setRow(base, "rit_pot", id));
    }
  } else if (source === "ritual_area") {
    for (const id of AREA_ORDER) {
      const a = areaById(id);
      options.push({ label: a.label, description: `MP ×${a.multiplier} • ${a.example ?? ""}`.trim(), disabled: false });
      optionRows.push(setRow(base, "rit_area", id));
    }
  } else if (source === "ritual_material") {
    const r = battleRitualOf(actor);
    const mp = currentMp(actor);
    const full = r ? computeCost({ potency: r.potency, area: r.area }) : null;
    if (full) {
      options.push({ label: "No material", description: `${full.mp} MP`, disabled: mp < full.mp, badge: mp < full.mp ? `Not enough MP (${mp}/${full.mp})` : null });
      optionRows.push(setRow(base, "rit_mat", "none"));
      for (const m of materialsFor(actor)) {
        const c = computeCost({ potency: r.potency, area: r.area, materialRarity: m.rarity });
        // The party bag's copy is labelled apart: picks replay by LABEL, so two
        // identical labels would let the replay spend the wrong bag's item.
        options.push({ label: `${m.name} (${m.rarity}${m.party ? ", party bag" : ""})`, description: `${c.mp} MP • ${Math.round(c.discount * 100)}% off`, icon: m.img ?? null, disabled: mp < c.mp, badge: mp < c.mp ? `Not enough MP (${mp}/${c.mp})` : null });
        optionRows.push(setRow(base, "rit_mat", `${m.actorUuid}|${m.itemId}`));
      }
    }
  }
  return { options, optionRows };
}

/** Clock Interaction skips ritual clocks; Channel Ritual (menu_clock_tag "ritual") lists only them. */
export function clockPassesTagFilter(clock, row) {
  const want = String(row?.menu_clock_tag ?? "").trim();
  return want ? (Array.isArray(clock?.tags) && clock.tags.includes(want)) : !isRitualClock(clock);
}

// ── The effect row: { effect_kind: "battle_ritual", ritual_op: set | begin | cast } ─

export async function applyBattleRitualEffect(row, ctx) {
  const op = String(row.ritual_op ?? "").trim().toLowerCase();
  if (ctx?.mode === "preview") return { ok: true, kind: "battle_ritual", applied: [], reason: "preview" };
  ctx.payload ??= {};
  ctx.payload._chainVars ??= {};
  const vars = ctx.payload._chainVars;
  const actor = ctx?.reactorActor ?? null;

  if (op === "set") {
    vars[String(row.ritual_key ?? "").toLowerCase()] = String(row.ritual_value ?? "");
    return { ok: true, kind: "battle_ritual", applied: [] };
  }
  if (!actor) return { ok: false, kind: "battle_ritual", reason: "no-actor" };
  if (op === "begin") return beginRitual(actor, vars, ctx);
  if (op === "cast") return castRitual(actor, vars, ctx);
  warn(`battle_ritual: unknown ritual_op "${op}"`);
  return { ok: false, kind: "battle_ritual", reason: "bad-op" };
}

function rollOf(ctx) {
  const p = ctx?.payload ?? {};
  const nested = p.actionRoll ?? p.roll ?? null;
  return {
    total: Number(p.total ?? nested?.total ?? NaN),
    isCrit: !!(p.isCrit ?? nested?.isCrit),
    isFumble: !!(p.isFumble ?? nested?.isFumble),
    doubleOrNothing: !!p.doubleOrNothing,
  };
}

async function beginRitual(actor, vars, ctx) {
  const clocks = clocksApi();
  if (!clocks) return { ok: false, kind: "battle_ritual", reason: "no-clock-api" };
  const [discId, pairPick] = String(vars.rit_disc ?? "").split("|");
  const disc = disciplineById(discId);
  const pot = potencyById(vars.rit_pot);
  const area = areaById(vars.rit_area);
  if (!disc || !pot || !area) {
    warn(`battle_ritual.begin: missing picks (disc=${vars.rit_disc} pot=${vars.rit_pot} area=${vars.rit_area})`);
    return { ok: false, kind: "battle_ritual", reason: "missing-picks" };
  }
  if (!disciplinesForActor(actor).some((d) => d.id === disc.id)) {
    return { ok: false, kind: "battle_ritual", reason: "discipline-not-known" };
  }
  if (battleRitualOf(actor)) {
    ui.notifications?.warn(`${actor.name} is already performing a Ritual.`);
    return { ok: false, kind: "battle_ritual", reason: "already-active" };
  }
  primeParty();

  const sections = ritualSections(actor, pot.id);
  const useAlt = pairPick === "alt" ? true : pairPick === "std" ? false : null;
  // First Chimerism ritual: the pair picked now is Ritual Chimerism's choice.
  if (disc.id === "chimerism" && useAlt != null && chimerismAltChoice(actor) == null) {
    const skill = ritualChimerismSkill(actor);
    if (skill) {
      try { await skill.setFlag(NS, "ritualPair", useAlt ? "MIG" : "INS"); }
      catch (e) { warn("battle_ritual.begin: could not store the Ritual Chimerism pick", e); }
    }
  }
  const [a1, a2] = ritualPairFor(actor, disc.id, useAlt);
  const spec = clocks.preset.progress({
    name: `${actor.name}'s ${disc.label} Ritual`,
    description: `${pot.label} ${disc.label} Ritual, ${area.label} area. Fill it, then ${actor.name} can complete the Ritual.`,
    sections,
    lifecycle: clocks.LIFECYCLE.COMBAT,
    requiresAction: true,
    tags: [RITUAL_CLOCK_TAG, `${CASTER_TAG}${actor.uuid}`],
    check: { attrA: a1, attrB: a2, dl: CHANNEL_DL, hiddenDl: false },
    successLabel: "Ready to cast",
  });
  const clock = await clocks.create(spec);
  if (!clock?.id) return { ok: false, kind: "battle_ritual", reason: "clock-refused" };

  // Tamer Unleash (rit_disc "chimerism||unleash"): a fixed Medium / Individual Chimerism ritual whose success calls a creature
  const unleash = String(vars.rit_disc ?? "").split("|")[2] === "unleash";
  await actor.setFlag(NS, FLAG, { clockId: clock.id, discipline: disc.id, potency: pot.id, area: area.id, sections, attrs: [a1, a2], ...(unleash ? { unleash: true } : {}) });
  log(`battle_ritual.begin: ${actor.name} — ${pot.label} ${disc.label} (${area.label}), clock ${sections}${hasFastRituals(actor) ? " (Fast Rituals)" : ""}`);
  SimMode.note?.("ritual", `${actor.name} begins a ${pot.label} ${disc.label} Ritual — clock ${sections}`);

  // The Objective action that began it also makes the first push (p.121 step 3).
  const roll = rollOf(ctx);
  if (Number.isFinite(roll.total) && roll.total > 0) {
    const res = await clocks.applyRoll(clock.id, {
      direction: clocks.POLE.HIGH, result: roll.total, difficulty: CHANNEL_DL,
      isCritical: roll.isCrit, isFumble: roll.isFumble, doubleOrNothing: roll.doubleOrNothing,
      actorUuid: actor.uuid, cause: `${actor.name}: Begin Ritual`,
    });
    const now = clocks.get(clock.id);
    log(`battle_ritual.begin: first push ${roll.total} vs DL ${CHANNEL_DL} → ${now?.value ?? "?"}/${sections} ${res ? "" : "(refused)"}`);
  }
  return { ok: true, kind: "battle_ritual", applied: [actor.uuid], clockId: clock.id };
}

async function castRitual(actor, vars, ctx) {
  const clocks = clocksApi();
  const r = battleRitualOf(actor);
  if (!r) return { ok: false, kind: "battle_ritual", reason: "no-ritual" };
  if (!ritualReady(actor)) {
    ui.notifications?.warn(`${actor.name}'s Ritual Clock is not full yet.`);
    return { ok: false, kind: "battle_ritual", reason: "not-ready" };
  }
  const disc = disciplineById(r.discipline);
  const pot = potencyById(r.potency);

  let material = null;
  const pick = String(vars.rit_mat ?? "none");
  if (pick !== "none") {
    const [actorUuid, itemId] = pick.split("|");
    material = await resolveMaterial({ actorUuid, itemId });
    if (!material) warn(`battle_ritual.cast: offered material ${pick} is gone — casting without it`);
  }
  const cost = computeCost({ potency: r.potency, area: r.area, materialRarity: material?.rarity ?? null });
  let mpOff = 0;
  if (!SimMode.active) {
    try { mpOff = (await globalThis.FUCompanion?.api?.campBuffs?.askMpDiscount?.(actor, cost.mp, { ritual: true })) ?? 0; }
    catch (e) { warn("battle_ritual.cast: camp buff question failed", e); }
  }
  const pay = Math.max(0, cost.mp - mpOff);
  if (currentMp(actor) < pay) {
    ui.notifications?.warn(`${actor.name} has ${currentMp(actor)} MP; the Ritual costs ${pay}.`);
    return { ok: false, kind: "battle_ritual", reason: "mp-short" };
  }
  // Pay first: a failed Ritual still costs its MP and material.
  const debit = await debitCost(actor, new Map([["mp", pay]]));
  if (!debit?.ok) return { ok: false, kind: "battle_ritual", reason: "debit-failed" };
  if (material) await consumeMaterial(material);

  const roll = rollOf(ctx);
  const pass = roll.isFumble ? false : (roll.isCrit ? true : roll.total >= pot.dl);
  try {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: outcomeCard({
        performerImg: actor.img ?? "", performerName: actor.name, discipline: disc,
        spec: { potency: pot.label, area: areaById(r.area)?.label ?? r.area, description: "" },
        cost: { ...cost, mp: pay }, result: { total: roll.total }, pass, helpers: [], material,
      }),
    });
  } catch (e) { warn("battle_ritual.cast: outcome card failed", e); }

  try { await clocks.discard(r.clockId, { cause: pass ? "ritual cast" : "ritual twisted" }); } catch { /* swept already */ }
  await actor.unsetFlag(NS, FLAG);
  log(`battle_ritual.cast: ${actor.name} — ${disc.label} ${pot.label}, paid ${pay} MP${material ? ` + ${material.name}` : ""}, ${roll.total} vs DL ${pot.dl} → ${pass ? "SUCCESS" : "FAIL"}`);
  SimMode.note?.("ritual", `${actor.name} completes the Ritual: ${roll.total} vs DL ${pot.dl} → ${pass ? "success" : "twisted"} (paid ${pay} MP)`);
  if (pass && r.unleash) {
    try { await (await import("../tamer/tamer-unleash.js")).unleash(actor, ctx); } catch (e) { warn("battle_ritual.cast: Unleash threw", e); }
  }
  return { ok: true, kind: "battle_ritual", applied: [actor.uuid], pass };
}
