/**
 * [CheckRoller] Core — Foundry VTT v12
 * -----------------------------------------------------------------------------
 * Purpose:
 * - Registers the "computeRoll" adapter for ONI.CheckRoller Manager.
 * - Takes a payload (validated/normalized), rolls dice, computes totals and flags.
 *
 * Output:
 * - Returns { payload, result } where:
 *   - payload.result is filled
 *   - result mirrors payload.result for convenience
 *
 * Notes:
 * - Dice are capped at d12, and crit / fumble follow the character's own
 *   critical range: shared/check-rules.js, the same rule battle uses.
 * - MANAGER.rollDie / MANAGER.scoreCheck are shared with checkRoller-host.js
 *   (rerolls), so a reroll is scored exactly like the first roll.
 *
 * - DL pass/fail is only computed if:
 *   - payload.check.dl exists AND payload.meta.dlVisibility === "shown"
 *   Otherwise we still store dl (if any), but we do not mark pass/fail for players.
 */

(() => {
  const TAG = "[ONI][CheckRoller:Core]";
  const MANAGER = globalThis.ONI?.CheckRoller;

  if (!MANAGER || !MANAGER.__isCheckRollerManager) {
    ui?.notifications?.error("Check Roller: Manager not found. Run [CheckRoller] Manager first.");
    console.error(`${TAG} Manager not found at ONI.CheckRoller`);
    return;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const safeStr = (v, fb = "") => (typeof v === "string" ? v : (v == null ? fb : String(v)));
  const safeInt = (v, fb = 0) => {
    const n = typeof v === "number" ? v : parseInt(String(v ?? "").replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(n) ? n : fb;
  };

  const Rules = globalThis.ONI.CheckRules;

  const rollDie = async (faces) => {
  // Foundry roll expression, e.g. "1d8"
  const f = Rules.capDie(faces);

  // ------------------------------------------------------------
  // TEST OVERRIDE (optional)
  // If you set: globalThis.ONI.__CR_TEST_ROLLS = [2, 2]
  // then the next two dice rolled by CheckRoller will be forced.
  // Values are clamped to [1..faces]. Auto-clears when empty.
  // ------------------------------------------------------------
  try {
    const q = globalThis.ONI?.__CR_TEST_ROLLS;
    if (Array.isArray(q) && q.length) {
      const forcedRaw = q.shift();
      const forced = safeInt(forcedRaw, 1);
      if (!q.length && globalThis.ONI) delete globalThis.ONI.__CR_TEST_ROLLS;
      return Math.max(1, Math.min(f, forced));
    }
  } catch (_) {}

  const roll = new Roll(`1d${f}`);

  // Foundry v12: evaluate is async-capable without the async option
  await roll.evaluate();

  return safeInt(roll.total, 0);
};

  /** Fill payload.result from two faces, with the character's own critical range. */
  const scoreCheck = (p, actor, rA, rB) => {
    const dieA = Rules.capDie(p?.check?.dice?.A), dieB = Rules.capDie(p?.check?.dice?.B);
    const crit = Rules.critOf(actor);
    const r = Rules.score(rA, rB, p?.check?.modifier?.parts ?? [], crit);
    // Pass / fail only when a caller set a DL and shows it (the button never does).
    const hasDL = Number.isFinite(Number(p?.check?.dl)) && safeStr(p?.meta?.dlVisibility, "hidden") === "shown";
    p.result = {
      dieA, dieB, rollA: rA, rollB: rB, base: r.base,
      modifierTotal: r.modifierTotal, modifierDeclared: r.modifierTotal,
      total: r.total, hr: r.hr, critMin: crit.critMin, critRange: crit.critRange,
      critDelta: Math.abs(rA - rB), isCrit: r.isCrit, isFumble: r.isFumble,
      pass: hasDL ? r.total >= safeInt(p.check.dl, 0) : null,
    };
    return p.result;
  };
  MANAGER.rollDie = rollDie;
  MANAGER.scoreCheck = scoreCheck;

  // ---------------------------------------------------------------------------
  // Adapter: computeRoll
  // ---------------------------------------------------------------------------
  MANAGER.registerAdapter("computeRoll", async (payload, ctx) => {
    const p = payload; // already cloned by manager
    const actor = await Rules.actorFrom(p?.meta?.actorUuid);

    // Inject actor check modifiers (check_mod_all + context-specific + the
    // rolled attribute pair, which `check.attrs` already carries as [A, B])
    // A manual roll typed "Opposed" is an Opposed Check: opposed-scoped
    // bonuses (check_mod_opposed_*) apply, same as contest_check.
    const _ctx = p?.check?.context
      ?? (String(p?.check?.type ?? "").toLowerCase() === "opposed" ? "opposed" : null);
    const _actorMods = globalThis.ONI?.CheckModifiers?.resolve?.(
      actor, _ctx, { attributes: p?.check?.attrs ?? null, checkType: p?.check?.type ?? null },
    ) ?? [];
    if (_actorMods.length) {
      p.check = p.check ?? {};
      p.check.modifier = p.check.modifier ?? {};
      p.check.modifier.parts = [..._actorMods, ...(p.check.modifier.parts ?? [])];
    }

    // Gear that helps EVERY check (Cat Ears "+1 to any check"). Battle adds its own to
    // Accuracy and Magic. Bonuses to one kind of check are offered on the result card.
    if (!["accuracy", "magic"].includes(String(p?.check?.type ?? "").toLowerCase())) {
      const every = await Rules.equippedBuffs(actor, ["any"]);
      if (every.length) p.check.modifier.parts = [...every, ...(p.check.modifier.parts ?? [])];
    }

    const rA = await rollDie(p?.check?.dice?.A);
    const rB = await rollDie(p?.check?.dice?.B);
    const { dieA, dieB, hr, modifierTotal, total, isCrit, isFumble, pass } = scoreCheck(p, actor, rA, rB);

    // Helpful computed fields that your UI will likely want
    p.meta = p.meta || {};
    p.meta.computedAt = Date.now();

    console.log(`${TAG} Computed`, {
      actor: p?.meta?.actorName,
      attrs: p?.check?.attrs,
      dice: `d${dieA}+d${dieB}`,
      rolls: [rA, rB],
      hr,
      mod: modifierTotal,
      total,
      isCrit,
      isFumble,
      pass
    });

    return { payload: p, result: p.result };
  });
  console.debug(`${TAG} Adapter installed: computeRoll`);
})();
