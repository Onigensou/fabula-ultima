/**
 * Class gauges — a general slot on the battle HUD for a class's own tracker (Gourmet decision 9).
 * ---------------------------------------------------------------------------
 * A class registers one gauge; the HUD (director-player-hud.js renderResources) draws every gauge that applies to
 * the actor, next to the Clocks: the plate's row 3 shelf for your own hero, the compact card's grid for the others.
 *
 *   registerClassGauge({
 *     id,                       unique key (also the <style> id suffix)
 *     applies(actor) → bool,    does this actor have the gauge at all
 *     sig(actor) → any,         JSON-able; the HUD re-draws only when it changes
 *     plate(actor) → html,      your own plate (row 3)
 *     card(actor) → html,       a party member's compact card
 *     css,                      injected once, scoped by the gauge itself
 *     touches(diff) → bool,     an updateActor diff that changes the gauge (flag writes do not re-render cards)
 *     mount?(hostEl, actor, kind)  wire clicks after a draw
 *   })
 *
 * Between-turns peek (user 12-17, universal for every class with state worth planning around: Ace hand, Floralist
 * garden clocks, Monk beads, Tamer stock, Hunter traps…): clicking a gauge chip opens the class HUD as a LOOK, never a
 * play. Your own plate chip = your own state (above your plate; anything that is a decision stays on your turn). A
 * party member's card chip = that ally's state, read only, above their card (a GM: docked in the desk, read only).
 * A peek is a local look (not mirrored to the other clients) and any real prompt replaces it.
 */
/** True when a peek from this chip must be read only (an ally's card, or a hero this client doesn't play). */
export function peekReadOnly(actor, kind) { return kind !== "plate" || !actor?.isOwner || !!game.user?.isGM; }
const gauges = new Map();

export function registerClassGauge(g) {
  if (!g?.id) return;
  gauges.set(g.id, g);
  if (g.css && typeof document !== "undefined" && !document.getElementById(`fu-class-gauge-${g.id}`)) {
    const s = document.createElement("style");
    s.id = `fu-class-gauge-${g.id}`;
    s.textContent = g.css;
    document.head.appendChild(s);
  }
}

const safe = (fn, fb) => { try { return fn(); } catch (e) { console.warn("[FU class gauge]", e); return fb; } };

/** Every gauge that applies, drawn for this surface: { sig, html }. */
export function gaugesFor(actor, kind) {
  const out = [];
  for (const g of gauges.values()) {
    if (!safe(() => g.applies(actor), false)) continue;
    const html = safe(() => (kind === "plate" ? g.plate(actor) : g.card(actor)), "");
    if (html) out.push({ id: g.id, sig: safe(() => g.sig(actor), null), html });
  }
  return { sig: out.map((x) => [x.id, x.sig]), html: out.map((x) => x.html).join("") };
}

/** After a draw: let each gauge wire its clicks. */
export function mountGauges(host, actor, kind) {
  for (const g of gauges.values()) if (g.mount && safe(() => g.applies(actor), false)) safe(() => g.mount(host, actor, kind));
}

/** Does this updateActor diff touch any gauge? */
export function gaugeTouched(diff) {
  for (const g of gauges.values()) if (safe(() => g.touches?.(diff), false)) return true;
  return false;
}
