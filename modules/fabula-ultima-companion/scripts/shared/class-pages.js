/**
 * Class pages — the Party Menu's "Class" command (decision 10: one command, each class registers its own page).
 *
 * A class module calls registerClassPage(def) at load. The menu's Class view (party-menu/party-menu-view-class.js)
 * shows the page of the character under the hand; a character with no page gets a short note.
 *
 * def = {
 *   id, label,                              // "gourmet", "Gourmet"
 *   applies(actor) → bool,                  // this character has the class
 *   tabs(actor) → [{ id, label }],          // Tab cycles them
 *   enter?(api),                            // fresh page state (api.pv is {} on first enter)
 *   left(api) → html, right(api) → html,    // the list window and the detail window (bodies only)
 *   body?(api) → html, bodyClass?(api),     // OR the whole body (several windows, e.g. the Pilot Garage) + classes on it
 *   actions?(api) → [{ key, label, icon, disabled }],   // nav bar buttons; a click sends `key` to key()
 *   key?(api, k, ev) → bool,                // true = handled
 *   click?(api, action, el, ev),            // data-action values the page owns (prefix them with the page id)
 *   input?(api, ev),
 *   overlay?(api) → html,                   // drawn over the page (a picker); open = page handles Esc
 *   mount?(api),                            // after each render (listeners on api.root())
 *   css: "...",                             // injected once as <style id="fu-class-page-<id>">
 * }
 * api = { actor, pv, tab, render(), toast(msg), root(), busy(b), esc, play, SND }
 */
const PAGES = new Map();

export function registerClassPage(def) {
  if (!def?.id) return;
  PAGES.set(def.id, def);
  if (def.css && typeof document !== "undefined") {
    const id = `fu-class-page-${def.id}`;
    let el = document.getElementById(id);
    if (!el) { el = document.createElement("style"); el.id = id; document.head.appendChild(el); }
    el.textContent = def.css;
  }
}

/** The pages this character has, in registration order. */
export function pagesFor(actor) {
  if (!actor) return [];
  const out = [];
  for (const p of PAGES.values()) {
    try { if (p.applies(actor)) out.push(p); } catch (e) { console.warn("[ClassPages]", p.id, e); }
  }
  return out;
}

export const classPage = (id) => PAGES.get(id) ?? null;
