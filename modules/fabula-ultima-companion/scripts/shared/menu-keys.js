/**
 * Menu keys — one rule for who gets a key press in our own windows.
 *
 *   1. A text box being typed in owns the keyboard: Z and X are letters there.
 *   2. Otherwise Z = Confirm and X = Back, by physical key like the game's own
 *      bindings (event-input.js), with Enter / Escape as the other way.
 *
 * Our windows read keys before the page does (capture phase), so a text box
 * cannot claim its keys by itself: each handler asks here first.
 *
 *   FUMenuKeys.field(e)   the text box this key goes to, or null
 *   FUMenuKeys.of(e)      "Enter", "Escape", or the key itself
 *   FUMenuKeys.leave(e)   in a window with its own text boxes: Enter / Escape
 *                         step out of the box and keep the text (Enter stays a
 *                         new line in a long one). True = the key was the box's.
 *   FUMenuKeys.take()     a menu opens: the keyboard leaves any text box
 *
 * Classic script, loaded early: everything stays inside the IIFE.
 */
(() => {
  const NOT_TEXT = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);
  const box = (el) => {
    const f = el?.closest?.("input,textarea,select,[contenteditable=''],[contenteditable=true]");
    return !f || f.disabled || (f.tagName === "INPUT" && NOT_TEXT.has(f.type)) ? null : f;
  };
  const field = (e) => box(e.target);

  function of(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return e.key;
    return e.code === "KeyZ" || e.key === "Enter" ? "Enter" : e.code === "KeyX" ? "Escape" : e.key;
  }

  function leave(e) {
    const f = field(e);
    if (!f) return false;
    if (e.isComposing) return true;   // Enter / Escape belong to a Thai, Japanese … input window
    if (e.key === "Escape" || (e.key === "Enter" && f.tagName !== "TEXTAREA" && !f.isContentEditable)) {
      e.preventDefault(); e.stopImmediatePropagation();
      f.blur();   // the box saves itself on "change", as with a click elsewhere
    }
    return true;
  }

  const take = () => { box(document.activeElement)?.blur(); };

  globalThis.FUMenuKeys = Object.freeze({ field, of, leave, take });
})();
