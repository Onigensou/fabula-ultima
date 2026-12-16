// Scripted Action — the skill-under-test hook for the automated playtest.
//
// The autopilot normally lets a brain (profiles.js / player-brain.js for PCs,
// ActionReader pattern tables for NPCs) choose every turn. That is exactly what
// you want for a BALANCE run and exactly what you DON'T want when the question is
// "does THIS skill behave correctly?" — you can't observe a skill the AI never
// decides to cast.
//
// A scripted directive pins that down: a named combatant (PC or monster) is FORCED
// to cast a named skill on chosen targets, with an optional forced dice outcome —
// and it runs through the REAL live FSM, so you see the actual action card, the
// real reaction auto-resolution, the real AE application and the real HP writes.
// That is the fidelity the isolated `runDirectorSkillCompute/Simulate` harness
// cannot give you (it fakes the director); this is the same skill under the whole
// pipeline instead.
//
// Consumed from ONE place — the top of `autopilotDecideAction` (enemy-autopilot.js),
// which is the single hands-free DECLARE chokepoint for BOTH sides. So a directive
// can name a party PC (Iceberg) or a boss (Geist's death skill) with no other change.
//
// Directives are registered on SimMode by the runner (sim-run.js `scripts` option /
// `testSkill`) and cleared with the run. See [[reference_director_test_harness]].

import { log, warn } from "../logger.js";
import { SimMode } from "./sim-mode.js";
import { canAffordItem } from "./cost.js";
import { attrDieSize, readPropNum } from "../snapshot.js";
import { getLinkedSkillUuid } from "../item-resource.js";
import { freeActions } from "../free-actions.js";
import { splitKindRefs, matchesSkillKinds } from "../skill-picker.js";
import { isOutOfPlay } from "../out-of-play.js";

// Strip the sim clone's " [SIM]" suffix so a directive keyed by the real actor name
// matches the clone on the field. Mirrors profiles.js `profileFor`.
const baseName = (n) => String(n ?? "").replace(/\s*\[SIM\]\s*$/i, "").trim().toLowerCase();

// ── The combatant the acting `snap` belongs to ──────────────────────────────
function selfCombatant(director, snap) {
  return director?.dCombat?.combatants?.find?.((c) => c.tokenId === snap?.tokenId) ?? null;
}

const tokenUuidOf = (dc) => dc?.tokenUuid ?? dc?.tokenDoc?.uuid ?? null;

// Living combatants split relative to the acting side, so "enemies"/"allies" in a
// directive are read from the CASTER's point of view (a monster's "enemies" are the
// party; a PC's "enemies" are the monsters). Mirrors player-brain `sides`.
function sides(director, self) {
  const mine = self?.side ?? "party";
  const all = (director?.dCombat?.combatants ?? []).filter((c) => !c.isDefeatedLive?.());
  return {
    allies: all.filter((c) => c.side === mine),
    // out-of-play foes (untargetable) are never directive targets
    foes: all.filter((c) => c.side !== mine && !isOutOfPlay(c.actorDoc)),
  };
}

// ── Skill lookup ────────────────────────────────────────────────────────────
// A directive names the skill by UUID (exact) or by name (case-insensitive, matched
// against the caster's own items — the same item the player would click).
async function resolveSkillItem(actorDoc, skillRef) {
  const ref = String(skillRef ?? "").trim();
  if (!ref) return null;
  if (ref.includes(".")) {
    const byUuid = await fromUuid(ref).catch(() => null);
    // Accept a UUID that resolves to an item the caster actually owns, or a bare
    // world skill we can still fire (the caster is the performer regardless).
    if (byUuid) return byUuid;
  }
  const want = ref.toLowerCase();
  const hits = (actorDoc?.items?.contents ?? Array.from(actorDoc?.items ?? [])).filter((i) => String(i.name).trim().toLowerCase() === want);
  if (!hits.length) return null;
  // A consumable carrier and its linked activation copy share a name; the
  // carrier is the top-level one (no `system.container`). Prefer it so the
  // directive goes through the Item path and spends the item.
  return hits.find((i) => !String(i.system?.container ?? "").trim()) ?? hits[0];
}

// ── Target resolution ───────────────────────────────────────────────────────
// `targets` is one of:
//   - "enemy" / "foe" / "focus"   → the party's called target if set, else the
//                                    lowest-HP living foe (single)
//   - "enemies" / "foes" / "all-enemies" → every living foe
//   - "self"                      → the caster
//   - "ally" / "allies"           → every living ally (self included)
//   - "other-allies"              → living allies except the caster
//   - string[] of token UUIDs / actor names → matched against living combatants
// Returns an array of token UUIDs (may be empty → caller falls through).
function resolveTargets(director, self, targets) {
  const { allies, foes } = sides(director, self);
  const selfUuid = tokenUuidOf(self);

  const lowestHp = (list) =>
    list.slice().sort((a, b) =>
      readPropNum(a.actorDoc, ["current_hp", "hp"]) - readPropNum(b.actorDoc, ["current_hp", "hp"]))[0] ?? null;

  // Semantic selectors.
  if (typeof targets === "string" || targets == null) {
    const sel = String(targets ?? "enemy").trim().toLowerCase();
    switch (sel) {
      case "self":
        return [selfUuid].filter(Boolean);
      case "ally":
      case "allies":
        return allies.map(tokenUuidOf).filter(Boolean);
      case "other-allies":
        return allies.filter((c) => tokenUuidOf(c) !== selfUuid).map(tokenUuidOf).filter(Boolean);
      case "enemies":
      case "foes":
      case "all-enemies":
        return foes.map(tokenUuidOf).filter(Boolean);
      case "enemy":
      case "foe":
      case "focus":
      default: {
        // The party's called target, if it is still a living foe; else lowest-HP foe.
        const focusUuid = SimMode.focus();
        const called = foes.find((c) => tokenUuidOf(c) === focusUuid);
        const pick = called ?? lowestHp(foes);
        return pick ? [tokenUuidOf(pick)].filter(Boolean) : [];
      }
    }
  }

  // Explicit list — UUIDs pass through; names are matched against living combatants.
  if (Array.isArray(targets)) {
    const everyone = [...allies, ...foes];
    const out = [];
    for (const t of targets) {
      const s = String(t ?? "").trim();
      if (!s) continue;
      if (s.includes(".")) { out.push(s); continue; }   // a token/actor UUID
      const want = s.toLowerCase();
      const hit = everyone.find((c) => baseName(c.name) === want || String(c.name).trim().toLowerCase() === want);
      const uuid = hit ? tokenUuidOf(hit) : null;
      if (uuid) out.push(uuid);
    }
    return out.filter(Boolean);
  }

  return [];
}

// ── Forced dice ─────────────────────────────────────────────────────────────
// Convert a `force` shorthand into the two accuracy-die faces the live COMPUTE
// should roll, then arm them on SimMode so the very next check roll uses them.
//
// This mirrors the isolated harness's `expandForceSemantics` (see
// _test-harness-director.js) — the SAME crit/fumble/hit/miss rules — but resolves
// the caster's dice + the target's DEF/MDEF live off the board. Fabula Ultima's
// accuracy check draws exactly two dice and damage carries no separate roll (HR is
// the higher die), so two armed faces is the whole check.
//
// Best-effort by construction: it feeds the NEXT two randomUniform draws. In the
// sim's controlled flow the next draw after a declaration is this action's accuracy
// check, so it lands — but a reaction that rolls in between would consume them
// first. Logged either way.
function armForcedDice({ force, skill, casterActor, targetActors }) {
  if (!force) return;
  const p = skill?.system?.props ?? {};

  // No check → no dice to force. Say so rather than silently arming a no-op.
  const a1 = String(p.rolled_atr1 ?? "").toUpperCase();
  const a2 = String(p.rolled_atr2 ?? "").toUpperCase();
  const hasCheck = !!p.isCheck || (a1 && a2);
  if (!hasCheck) {
    log(`[SIM] scripted: "${skill?.name}" has no accuracy check — force ignored`);
    return;
  }

  const dA = attrDieSize(casterActor, a1) || 8;
  const dB = attrDieSize(casterActor, a2) || 8;
  const checkBonus = Number(p.check_bonus ?? 0) || 0;
  const fumbleThreshold = readPropNum(casterActor, ["fumble_threshold"], 1);

  // DEF vs MDEF: the skill's explicit defense_target_type wins; else a Spell checks
  // vs MDEF and everything else vs DEF (mirrors buildInitialActionResult).
  const dtt = String(p.defense_target_type ?? "").toLowerCase();
  const isSpell = String(p.skill_type ?? "").toLowerCase() === "spell";
  // Same selector as snapshot.js resolvesVsMagicDefense: explicit mdef/def wins;
  // blank / "default" / anything else falls back to the action kind.
  const vsMdef = dtt === "mdef" ? true : dtt === "def" ? false : isSpell;
  const defs = (targetActors ?? []).map((t) =>
    vsMdef ? readPropNum(t, ["magic_defense", "current_mdef", "mdef"]) : readPropNum(t, ["defense", "current_def", "def"]));
  const minDef = defs.length ? Math.min(...defs) : 0;
  const maxDef = defs.length ? Math.max(...defs) : 0;   // force.hit sizes to the HIGHEST defense (hit every target)

  const faces = expandForce(force, { dA, dB, fumbleThreshold, checkBonus, minDef, maxDef });
  if (!faces) return;

  SimMode.armDice(faces.rA, dA, faces.rB, dB);
  log(`[SIM] scripted: forced ${describeForce(force)} → ${a1}=${faces.rA}(d${dA}) ${a2}=${faces.rB}(d${dB}) vs ${vsMdef ? "MDEF" : "DEF"} ${minDef}`);
}

function describeForce(force) {
  if (Number.isFinite(force.rA) && Number.isFinite(force.rB)) return `dice ${force.rA}/${force.rB}`;
  return ["crit", "fumble", "hit", "miss"].find((k) => force[k]) ?? "custom";
}

// Same decision rules as the isolated harness. Raw {rA,rB} wins; then crit, fumble,
// hit (cheapest passing pair), miss (largest failing pair, avoiding crit/fumble).
function expandForce(force, { dA, dB, fumbleThreshold, checkBonus, minDef, maxDef = minDef }) {
  if (Number.isFinite(force.rA) && Number.isFinite(force.rB)) {
    return { rA: force.rA, rB: force.rB };
  }
  if (force.crit) return { rA: dA, rB: dA === dB ? dB : dA };
  if (force.fumble) return { rA: 1, rB: 1 };
  if (force.hit) {
    for (let a = 1; a <= dA; a++) {
      for (let b = 1; b <= dB; b++) {
        if (a === b && a >= 6) continue;                        // skip crit
        if (a <= fumbleThreshold && b <= fumbleThreshold) continue;  // skip fumble
        if (a + b + checkBonus >= maxDef) return { rA: a, rB: b };
      }
    }
    return { rA: dA, rB: dB };   // even max can't hit — caller sees the miss
  }
  if (force.miss) {
    for (let a = dA; a >= 1; a--) {
      for (let b = dB; b >= 1; b--) {
        if (a === b && a >= 6) continue;
        if (a <= fumbleThreshold && b <= fumbleThreshold) continue;
        if (a + b + checkBonus < minDef) return { rA: a, rB: b };
      }
    }
    return { rA: 1, rB: 2 };   // target too weak to miss without fumbling
  }
  return null;
}

// ── Bundle ──────────────────────────────────────────────────────────────────
// The compose bundle the FSM's DECLARE consumes. Skill vs Spell is read off the
// item exactly as player-brain's castBundle does; `_name` rides along for the
// transcript + the re-declare guard.
function scriptedBundle(item, targetUuids) {
  const p = item?.system?.props ?? {};
  // A consumable CARRIER (item_type consumable with a linked activation skill) is
  // an Item action, not a Skill: mirror player-brain's useItem bundle so DECLARE's
  // Item branch resolves the linked skill and resolveAction spends the item. Lets a
  // directive test a consumable ("Smoke Bomb") through the real Item path.
  const isConsumable = String(p.item_type ?? "").trim().toLowerCase() === "consumable";
  // A UUID STRING (what composeItem passes): DECLARE runs it through fromUuid().
  const linked = isConsumable ? getLinkedSkillUuid(item) : null;
  // A consumable WITHOUT a linked skill is still an Item action: the real Item
  // menu (gatherConsumables) lists every consumable and DECLARE's Item branch
  // falls back to the consumable itself (a Polymorph Potion is one). Before,
  // these were scripted as a Skill and skipped the Item path entirely.
  if (isConsumable) {
    return {
      command: "Item", skillUuid: item.uuid, sourceItemUuid: item.uuid,
      linkedSkillUuid: linked ?? null, itemMode: "use", itemKey: item.id, itemCost: 0,
      targetUuids, _name: item.name, _scripted: true,
    };
  }
  const st = String(p.skill_type ?? "").trim().toLowerCase();
  // A monster ATTACK item is an Attack, not a Skill: the real AI sends it as
  // command Attack / attackMode "npc" (enemy-autopilot buildGrantBundle,
  // player-brain npcAttackBundle), which prices it off the pseudo-weapon.
  // Before 2026-12-03 these were scripted as a Skill and priced wrong.
  if (st === "attack") {
    return { command: "Attack", attackMode: "npc", npcAttackItemUuid: item.uuid, targetUuids, _name: item.name, _scripted: true };
  }
  const command = st === "spell" ? "Spell" : "Skill";
  return { command, skillUuid: item.uuid, sourceItemUuid: item.uuid, targetUuids, _name: item.name, _scripted: true };
}

// The Octopath label the directive's action would occupy — what a free-action
// grant's `enabledLabels` allow-list is matched against.
function commandLabelFor(item) {
  const p = item?.system?.props ?? {};
  if (String(p.item_type ?? "").trim().toLowerCase() === "consumable") return "Item";
  const st = String(p.skill_type ?? "").trim().toLowerCase();
  if (st === "attack") return "Attack";
  return st === "spell" ? "Spell" : "Skill";
}

// ── The hook ────────────────────────────────────────────────────────────────
// Returns a compose bundle when a scripted directive applies to THIS combatant's
// turn, or null to let the normal brain decide. Called at the top of
// autopilotDecideAction (before the free-action and ActionReader paths).
export async function scriptedBundleFor(director, snap) {
  if (!SimMode.active || !SimMode.hasScripts()) return null;

  const self = selfCombatant(director, snap);
  const actorDoc = self?.actorDoc ?? null;
  if (!actorDoc) return null;

  const directive = SimMode.scriptFor({ name: actorDoc.name, uuid: actorDoc.uuid });
  if (!directive) return null;

  // Re-declare guard. If we already scripted this action THIS turn and we're back
  // here, the declaration bounced (an invisible precondition — see SimMode's guard).
  // Retire the directive for this turn and let the brain choose, rather than pinning
  // a skill the FSM keeps rejecting into an infinite loop.
  const turnKey = `${director?.dCombat?.round ?? 0}:${snap?.combatantId ?? snap?.tokenId ?? "?"}:scripted`;
  const sig = `scripted:${directive.skill}`;
  if (SimMode.declaredThisTurn(turnKey, sig)) {
    SimMode.note("scripted", `"${directive.skill}" bounced for ${baseName(actorDoc.name)} — handing this turn to the brain`);
    return null;
  }

  // `objective: "<id>"` — take that Objective option, through the same validation
  // DECLARE's backstop runs (objectives.js). Not offered (gated, wrong scope) →
  // hand the turn to the brain, as a bounced skill does.
  if (directive.objective) {
    if (freeActions.get?.(snap?.actorId)) return null;
    const { validateObjectivePick } = await import("../objectives.js");
    const row = validateObjectivePick({ actor: actorDoc, director, id: directive.objective }) ?? null;
    if (!row) {
      SimMode.note("scripted", `${baseName(actorDoc.name)}: Objective "${directive.objective}" not available — brain's turn`);
      return null;
    }
    SimMode.recordDeclaration(turnKey, sig);
    if (directive.once) SimMode.exhaustScript(directive);
    if (director?.ctx) director.ctx.objectiveRow = row;
    SimMode.note("scripted", `${baseName(actorDoc.name)} → Objective: ${row.name}`);
    return { command: "Objective", objectiveId: row.id, _name: row.name, _scripted: true };
  }

  // `guard: true` — take the real Guard action, no cover. A free-action frame does
  // not admit Guard, so hold the directive for the real turn.
  if (directive.guard) {
    if (freeActions.get?.(snap?.actorId)) return null;
    if (directive.once) SimMode.exhaustScript(directive);
    SimMode.note("scripted", `${baseName(actorDoc.name)} → Guard`);
    // `cover: true` covers the first other ally, a choice the real picker offers.
    const cover = directive.cover
      ? (resolveTargets(director, self, "other-allies")[0] ?? null)
      : null;
    return { command: "Guard", coverTokenUuid: cover };
  }

  // `attack: true` — a main-hand Attack on the directive's targets, for a test that
  // needs a chosen target list ("all-enemies": a mixed multi-target hit). Skipped
  // inside a free-action frame that does not admit an Attack.
  if (directive.attack) {
    const grant = freeActions.get?.(snap?.actorId) ?? null;
    const labels = Array.isArray(grant?.enabledLabels) ? grant.enabledLabels : [];
    if (grant && labels.length && !labels.includes("Attack")) return null;
    const targetUuids = resolveTargets(director, self, directive.targets);
    if (!targetUuids.length) {
      SimMode.note("scripted", "no valid target for an Attack — brain decides");
      return null;
    }
    SimMode.recordDeclaration(turnKey, sig);
    if (directive.once) SimMode.exhaustScript(directive);
    // The hand the brain would swing with (main → off → virtual), so a character with
    // no weapon in the main hand — Blanche's two shields → the Twin Shields virtual
    // attack — doesn't abort COMPUTE with "no weapon in queue". `attackMode` on the
    // directive overrides it.
    let attackMode = directive.attackMode || null;
    if (!attackMode) {
      try { attackMode = (await import("./player-brain.js")).resolveAttackMode(actorDoc); } catch { attackMode = null; }
    }
    attackMode ||= "main";
    SimMode.note("scripted", `${baseName(actorDoc.name)} → Attack (${attackMode}) on ${targetUuids.length} target(s)`);
    return { command: "Attack", attackMode, targetUuids };
  }

  // `create: true` — CREATE the named item on the spot, paying IP (an Elemental
  // Shard), through the same recipe list and bundle the player brain uses, so the
  // real Item create path runs (itemMode "create", the IP debit, and the
  // creature_uses_item / creature_will_deal_damage scans).
  if (directive.create) {
    // Same free-action frame rule as a cast (below): an Item may not be declared
    // inside a window that doesn't admit one. Hold the directive for the real turn.
    try {
      const grant = freeActions.get?.(snap?.actorId) ?? null;
      if (grant) {
        const labels = Array.isArray(grant.enabledLabels) ? grant.enabledLabels : [];
        const refs = Array.isArray(grant.allowedSkillRefs) ? grant.allowedSkillRefs.map((r) => String(r).trim().toLowerCase()).filter(Boolean) : [];
        const want = String(directive.skill ?? "").trim().toLowerCase();
        if ((labels.length && !labels.includes("Item")) || (refs.length && !refs.includes(want))) {
          SimMode.note("scripted", `free-action frame (${grant.sourceLabel ?? "grant"}) does not admit creating "${directive.skill}" — holding the directive for the real turn`);
          return null;
        }
      }
    } catch (e) { warn("[SIM] scripted: free-action grant check threw", e); }
    const { fetchCreatables } = await import("./player-brain.js");
    const want = String(directive.skill ?? "").trim().toLowerCase();
    const recipe = (await fetchCreatables(actorDoc)).find((c) => String(c.name ?? "").trim().toLowerCase() === want);
    // linkedSkillUuid may be null: a BD-canon recipe's item IS its activation skill.
    if (!recipe?.itemUuid) {
      SimMode.note("scripted", `${baseName(actorDoc.name)} can't create "${directive.skill}" — brain decides`);
      return null;
    }
    const ip = Number(actorDoc.system?.props?.current_ip ?? 0) || 0;
    if (ip < recipe.ipCost) {
      SimMode.note("scripted", `${baseName(actorDoc.name)} has ${ip} IP, "${recipe.name}" costs ${recipe.ipCost} — brain decides`);
      return null;
    }
    const targetUuids = resolveTargets(director, self, directive.targets);
    if (!targetUuids.length) {
      SimMode.note("scripted", `no valid target for "${recipe.name}" — brain decides`);
      return null;
    }
    SimMode.recordDeclaration(turnKey, sig);
    SimMode.note("scripted", `${baseName(actorDoc.name)} → creates ${recipe.name} on ${targetUuids.length} target(s)`);
    if (directive.once) SimMode.exhaustScript(directive);
    return {
      command: "Item", skillUuid: recipe.itemUuid, sourceItemUuid: recipe.itemUuid,
      linkedSkillUuid: recipe.linkedSkillUuid, itemMode: "create", itemKey: recipe.key, itemCost: recipe.ipCost,
      targetUuids, _name: recipe.name, _scripted: true,
    };
  }

  const item = await resolveSkillItem(actorDoc, directive.skill);
  if (!item?.uuid) {
    SimMode.note("scripted", `${baseName(actorDoc.name)} has no skill "${directive.skill}" — brain decides`);
    return null;
  }

  // FREE-ACTION FRAME: a live grant restricts this DECLARE to what it permits
  // (High Speed → Attack/Hinder; Dance → tag:dance skills). The directive must
  // not be spent inside a frame that cannot legally host it — it fired an Item
  // inside High Speed's window on 2026-10-27 and the FSM declared it anyway.
  // Step aside WITHOUT exhausting the directive; the real turn comes next.
  try {
    const grant = freeActions.get?.(snap?.actorId) ?? null;
    // `free: true` — this directive is FOR a free-action frame (Paladin Armor's
    // spell after a Protect): on an ordinary turn it steps aside unspent.
    if (directive.free && !grant) {
      SimMode.note("scripted", `"${directive.skill}" waits for a free-action frame — the brain takes ${baseName(actorDoc.name)}'s turn`);
      return null;
    }
    if (grant) {
      const label = commandLabelFor(item);
      const labels = Array.isArray(grant.enabledLabels) ? grant.enabledLabels : [];
      // `allowedSkillRefs` narrows further ("tag:dance", a skill name or uuid,
      // and the `kind:` class filters the real picker applies).
      const { kinds, refs: listRefs } = splitKindRefs(grant.allowedSkillRefs);
      const refs = listRefs.map((r) => String(r).trim().toLowerCase()).filter(Boolean);
      const itemTags = String(item.system?.props?.skill_tags ?? "").split(/[\s,]+/).map((t) => t.trim().toLowerCase().split("@")[0]).filter(Boolean);
      const refAdmits = (!refs.length || refs.some((r) => r === item.uuid.toLowerCase() || r === String(item.name).trim().toLowerCase()
        || (r.startsWith("tag:") && itemTags.includes(r.slice(4)))))
        && (!kinds.length || matchesSkillKinds(item.system?.props ?? {}, kinds));
      if (!refAdmits || (labels.length && !labels.includes(label))) {
        SimMode.note("scripted", `free-action frame (${grant.sourceLabel ?? "grant"}) does not admit ${label} "${item.name}" — holding the directive for the real turn`);
        return null;
      }
    }
  } catch (e) { warn("[SIM] scripted: free-action grant check threw", e); }

  // Same board-state gate the skill picker dims on (availability_formula —
  // "Sword form only", "Numen already active"). The picker never offers such a
  // skill to a player, so a directive must not cast it either.
  try {
    const af = String(item.system?.props?.availability_formula ?? "").trim();
    if (af) {
      // the picker's own gate (its reason reads live numbers: "{{MONK_BEADS}} / {{MONK_BEAD_LIMIT}}")
      const { evaluateSkillAvailability } = await import("../skill-formulas.js");
      const av = evaluateSkillAvailability({ actor: actorDoc, skill: item });
      if (av && av.available === false) {
        SimMode.note("scripted", `${baseName(actorDoc.name)} can't use "${item.name}" (${av.reason || "unavailable"}) — brain decides`);
        return null;
      }
    }
  } catch (e) { warn("[SIM] scripted: availability check threw", e); }

  if (!canAffordItem(actorDoc, item).ok) {
    SimMode.note("scripted", `${baseName(actorDoc.name)} can't afford "${item.name}" — brain decides`);
    return null;
  }

  const targetUuids = resolveTargets(director, self, directive.targets);
  if (!targetUuids.length) {
    SimMode.note("scripted", `no valid target for "${item.name}" — brain decides`);
    return null;
  }

  // Arm forced dice for the accuracy roll COMPUTE is about to make.
  if (directive.force) {
    try {
      const targetActors = targetUuids
        .map((u) => (director?.dCombat?.combatants ?? []).find((c) => tokenUuidOf(c) === u)?.actorDoc)
        .filter(Boolean);
      armForcedDice({ force: directive.force, skill: item, casterActor: actorDoc, targetActors });
    } catch (e) { warn("[SIM] scripted: arming forced dice threw", e); }
  }

  SimMode.recordDeclaration(turnKey, sig);
  SimMode.note("scripted", `${baseName(actorDoc.name)} → ${item.name} on ${targetUuids.length} target(s)${directive.force ? ` [${describeForce(directive.force)}]` : ""}`);

  // A one-shot directive fires this turn then steps aside for the rest of the run.
  if (directive.once) SimMode.exhaustScript(directive);

  return scriptedBundle(item, targetUuids);
}
