/**
 * _harness-menu-picks.js — how the test harness hands option-menu picks to a candidate.
 *
 * Live play never stamps `chosenMenuPicks` by hand: the apply-click runs `previewReactionMenu`
 * (action-card.js) and caches what it returns. That path REFUSES a pick the chooser cannot pay for
 * (menu options dimmed by their cost). Stamping the caller's picks straight onto the candidate looks
 * like a replay to the engine and skips that check, so a test could accept a pick live play refuses.
 * All four harness sites go through this helper instead.
 *
 * The same click also asks every prompt_number / interactive roll_dice row and stores the answer in
 * `payloadAtFire._chainVars`, which RESOLVE reuses. `harnessNumbers` ({ prompt_var: n }) goes into that
 * preview, so the number is read there, once. The returned candidate carries its OWN copy of the payload:
 * scanned candidates share one object, and a var stored for one would answer the next one's prompt.
 * Fire the candidate with `candidate.payloadAtFire`, or the captured numbers are lost.
 * Numbers WITHOUT picks are not applied here (no preview runs without picks).
 *
 * `stampMenuPicks(cand, picks, { casterActor, payload, dCombat, harnessNumbers })` resolves to
 *   { candidate, refused: null }                      — use `candidate` (a copy; `cand` is untouched)
 *   { candidate: cand, refused: {candidate, picks} }  — the menu refused: do NOT apply the candidate,
 *                                                       and report `refused` in the harness output.
 * No picks (or a candidate whose chain opens no menu): behaves as the old direct stamp / no stamp.
 */
export async function stampMenuPicks(cand, picks, { casterActor = null, payload = null, dCombat = null, harnessNumbers = null, previewReactionMenu = null } = {}) {
  if (!Array.isArray(picks) || !picks.length) return { candidate: cand, refused: null };
  const preview = previewReactionMenu ?? (await import("./skill-effects.js")).previewReactionMenu;
  const src = payload ?? cand?.payloadAtFire ?? null;
  const own = src ? { ...src, ...(src._chainVars ? { _chainVars: { ...src._chainVars } } : {}) } : null;
  const probe = { ...cand, payloadAtFire: own };
  // Nobody is there to answer: a prompt_number with no number handed in takes its default, as it does at
  // RESOLVE, instead of opening its dialog (not every probe installs the harness's headless gate itself).
  const prevHeadless = globalThis.__FU_HARNESS_HEADLESS__;
  globalThis.__FU_HARNESS_HEADLESS__ = true;
  let res;
  try { res = await preview({
    casterActor, candidate: probe, payload: own,
    dCombat: dCombat ?? globalThis.__fudActiveDCombat ?? null, picks: [...picks],
    // Never null: that is what tells an interactive roll_dice row not to open the roll window.
    harnessNumbers: { ...(harnessNumbers ?? {}) },
  }); } finally {
    if (prevHeadless === undefined) delete globalThis.__FU_HARNESS_HEADLESS__;
    else globalThis.__FU_HARNESS_HEADLESS__ = prevHeadless;
  }
  if (res?.cancelled) {
    return { candidate: cand, refused: { candidate: cand?.carrierName ?? cand?.ref ?? "?", ref: cand?.ref ?? null, picks: [...picks] } };
  }
  // A chain with no menu the preview can see: keep the requested picks (RESOLVE may still open one).
  const stamped = res?.hasMenu && Array.isArray(res.picks) ? res.picks : [...picks];
  return { candidate: { ...probe, chosenMenuPicks: stamped }, refused: null };
}
