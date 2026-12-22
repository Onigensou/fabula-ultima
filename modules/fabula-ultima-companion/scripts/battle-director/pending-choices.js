// Pending choices — "what is this client waiting on, and answer it" in ONE call.
//
// A playtest stalls on prompts nobody is at the keyboard for. Driving them by hand
// meant a screenshot, finding the right element, then clicking it: several round
// trips per prompt. This lists every open CHOICE surface on this client (menus,
// pickers, dialogs, the action card, reaction menus) with its options, and answers
// one by id. Read-only until answer() is called; inert otherwise (nothing polls).
//
// v1 reads the SCREEN, not the engine — the same surface detection the playtest
// kit's multi-client census uses (tools/fvtt-playwright/lib/surface-census.js), so
// it covers any surface with buttons, including ones added later. If screen
// reading proves unreliable for a kind, that kind can report itself to the engine.
//
// Console (any client; the GM desk is where offline characters' prompts land):
//   FUCompanion.api.test.pending()                       → [{ id, kind, title, for, text, options: [{ n, label }] }]
//   FUCompanion.api.test.answer("p3", "High Speed")       → click the option whose label matches
//   FUCompanion.api.test.answer("p3", 0)                  → or by index
// The CDP watcher (tools/fvtt-playwright/scripts/pending.mjs) calls these.
import { lastDeclarerName } from "./sim/seat-autopilot.js";

const SURFACE_SEL = [
  ".app.window-app.dialog", ".application.dialog", ".dialog",
  "[id^='oni-']", "[class*='oni-'][class*='backdrop']", "[class*='oni-'][class*='overlay']",
  "[class*='oni-'][class*='menu']", "[class*='oni-'][class*='picker']",
  "[class*='fud-'][class*='overlay']", "[class*='fud-'][class*='picker']", "[class*='fud-'][class*='menu']",
  "[class*='fud-lp']", "[class*='fud-bf']",
  "[class*='fu-'][class*='menu']", "[class*='bd-'][class*='menu']",
  "[class*='reaction-menu']", "[class*='target-picker']", "[class*='turn-picker']",
  // A menu DOCKED in a command drawer (a player's plate, the GM desk's console):
  // list-picker's dock mode and the drawer views (drawer-views.js).
  // The whole view: its rows sit in .dhv-main, its Confirm / Back in the footer.
  ".dhv-view",
  // The turn picker: "Take Action" pills over each eligible token (turn-picker.js).
  ".fud-pickturn",
  // The GM desk's Take Turn tiles (gm-desk.js deskArmTakeTurn) — the GM's turn picker.
  "#fud-gm-desk .gmd-tiles",
  // The command menu (Attack / Skill / Guard …): floating on a player's screen,
  // docked in the GM desk (turn-ui.js openCommandMenu).
  ".fud-octopath.is-shown",
].join(",");

const OPTION_SEL = "button, [role='button'], .dialog-button, a.button, [data-fud-lp-idx], [data-action], [data-fud-action], .dhv-btn, .dhv-tile, .fud-pickturn .pill, .gmd-tbtn, .fud-octopath .blade, .dhv-trow, .dhv-row";
// Read-only words on a card (keyword / status tooltips) look like buttons but choose nothing.
const NOT_OPTION_SEL = ".fud-kw-term";

// ── Pure helpers (exported for the unit test) ───────────────────────────────

export function cleanText(s, max = 200) {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Pick an option by index or label (exact, then word-start, then substring; case-insensitive). */
export function matchOption(options, want) {
  if (!Array.isArray(options) || !options.length) return null;
  if (typeof want === "number" || /^\d+$/.test(String(want ?? ""))) {
    return options.find((o) => o.n === Number(want)) ?? null;
  }
  const w = cleanText(want).toLowerCase();
  if (!w) return null;
  const lc = (o) => cleanText(o.label).toLowerCase();
  return options.find((o) => lc(o) === w)
    ?? options.find((o) => new RegExp(`(^|\\W)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(lc(o)))
    ?? options.find((o) => lc(o).includes(w))
    ?? null;
}

/** Which combatant a surface is about: the first roster name its title/text mentions (longest name wins ties). */
export function guessFor(title, text, names) {
  const hay = `${title ?? ""} ${text ?? ""}`;
  const hits = (names ?? []).filter((n) => n && hay.includes(n)).sort((a, b) => b.length - a.length);
  return hits[0] ?? null;
}

// ── In-page scan ─────────────────────────────────────────────────────────────

const _ids = new WeakMap();
let _seq = 0;
const _byId = new Map();   // id → WeakRef(element)

function visible(el) {
  if (!el?.isConnected) return false;
  const cs = globalThis.getComputedStyle?.(el);
  if (cs && (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0)) return false;
  // display:contents has no box of its own (the docked command menu, drawer views):
  // it is visible when one of its children is.
  if (cs?.display === "contents") return Array.from(el.children ?? []).some((ch) => visible(ch));
  return el.getClientRects ? el.getClientRects().length > 0 : true;
}

function disabled(el) {
  return !!(el.disabled || el.getAttribute?.("aria-disabled") === "true"
    || /\b(is-disabled|disabled|is-dim|is-blocked|is-unavailable|fud-disabled|is-excl|is-dis|is-off)\b/.test(String(el.className?.baseVal ?? el.className ?? "")));
}

// An action card whose Confirm is padlocked: reaction pills are still open, or a
// player is invoking. Confirm does nothing until they are answered (or the GM unlocks).
function lockReason(el) {
  const card = el.matches?.(".fud-bf-card") ? el : el.querySelector?.(".fud-bf-card");
  if (!card) return null;
  if (card.hasAttribute("data-fud-gm-unlocked")) return null;
  if (card.hasAttribute("data-fud-reactions-pending")) return "reaction pills are still open (answer them, Skip All, or Unlock confirm)";
  if (card.getAttribute("data-fud-invoke-hud") === "remote") return "a player is deciding an invoke";
  return null;
}

function optionLabel(el) {
  // GM desk Take Turn button: name the character from its tile.
  if (el.matches?.(".gmd-tbtn")) {
    const tile = el.closest(".gmd-tile");
    const who = cleanText(tile?.querySelector(".gmd-nm, .nm, .name, b, strong")?.textContent ?? String(tile?.innerText ?? "").split("\n")[0], 30);
    return `${who} takes turn`;
  }
  // Turn picker pill: who takes the action.
  if (el.matches?.(".fud-pickturn .pill")) return `${cleanText(el.querySelector(".director-tag")?.textContent ?? "", 40)} takes action`;
  // GM desk card-reactions list: "Keren · Stubborn Scion: Apply".
  if (el.matches?.(".gmd-crx-b")) {
    const row = el.closest(".gmd-crx-row");
    const grid = row?.closest(".gmd-crx-grid");
    let sec = grid?.previousElementSibling;
    while (sec && !sec.matches?.(".gmd-crx-sec")) sec = sec.previousElementSibling;
    const owner = cleanText(sec?.querySelector("b")?.textContent ?? "", 30);
    const nm = cleanText(row?.querySelector(".nm")?.textContent ?? "", 40);
    const verb = cleanText(el.textContent ?? "", 20);
    return `${owner ? owner + " · " : ""}${nm}: ${verb}`;
  }
  // Docked target row: the creature's name; a picked one says so.
  if (el.matches?.(".dhv-trow")) return `${cleanText(el.querySelector(".nm")?.textContent ?? "", 40)}${el.classList.contains("is-sel") ? " [picked]" : ""}`;
  // Docked reaction / list row.
  if (el.matches?.(".dhv-row")) return cleanText(el.querySelector(".nm")?.textContent ?? el.textContent ?? "", 60);
  // Docked drawer row: its title line.
  if (el.matches?.(".dhv-tile")) return cleanText(el.querySelector(".t")?.textContent ?? el.textContent ?? "", 60);
  // Check panel: each die is its own Roll button.
  if (el.matches?.(".oni-cr-roll-btn")) return `Roll ${cleanText(el.innerText ?? el.textContent ?? "", 12) || "die"}`;
  const primary = el.querySelector?.(".primary, .label, .name, .fud-lp-name, .gl");
  return cleanText(primary?.innerText ?? primary?.textContent ?? el.innerText ?? el.textContent ?? el.title ?? el.getAttribute?.("aria-label") ?? "", 60)
    || cleanText(el.getAttribute?.("data-action") ?? "", 40);
}

function rosterNames() {
  try {
    const d = globalThis.FUCompanion?.api?.experimental?.battleDirector?.getActiveDirector?.();
    const list = d?.dCombat?.combatants ?? [];
    if (list.length) return list.map((c) => c.name ?? c.actorDoc?.name).filter(Boolean);
  } catch {}
  try { return (globalThis.game?.actors?.contents ?? []).filter((a) => a.hasPlayerOwner).map((a) => a.name); } catch { return []; }
}

// The command menu names no one: it belongs to whoever is acting now.
function actingName() {
  try { return lastDeclarerName(); } catch { return null; }
}

// Whose choice it is. Read from the surface where it says so; the text guess
// (a roster name in the text) is the last resort — a card's text names targets too.
function forOf(el, cls, kind, title, text, names) {
  if (kind === "turn-picker") return null;   // the party's (GM's) pick, not one character's
  if (/fud-octopath/.test(cls) || el.querySelector?.(".dhv-tcols")) return actingName() ?? guessFor(title, text, names);
  const card = el.matches?.("[data-fud-actor-uuid]") ? el : el.querySelector?.("[data-fud-actor-uuid]");
  const uuid = card?.getAttribute?.("data-fud-actor-uuid");
  if (uuid) {
    try { const a = globalThis.fromUuidSync?.(uuid); if (a?.name) return a.name; } catch {}
  }
  return guessFor(title, text, names);
}

function idFor(el) {
  let id = _ids.get(el);
  if (!id) { id = `p${++_seq}`; _ids.set(el, id); }
  _byId.set(id, new WeakRef(el));
  return id;
}

// Never a choice: the page itself (the battle stamps fud-* classes on <body>),
// Foundry's own chrome, and the GM's always-on toolbar buttons.
const CHROME_SEL = "#ui-left, #ui-top, #ui-bottom, #ui-right, #sidebar, #hotbar, #controls, #navigation, #players, #chat, #board";
function isChrome(el) {
  const doc = globalThis.document;
  if (el === doc?.body || el === doc?.documentElement) return true;
  if (el.matches?.(CHROME_SEL) || el.closest?.(CHROME_SEL)) return true;
  if (el.querySelector?.("#board, #sidebar, #ui-left")) return true;   // a page-level wrapper
  return false;
}

function surfaces() {
  const doc = globalThis.document;
  if (!doc) return [];
  const all = Array.from(doc.querySelectorAll(SURFACE_SEL)).filter((el) => visible(el) && !isChrome(el));
  // Top-most only: a button row inside a menu is not its own surface.
  return all.filter((el) => !all.some((p) => p !== el && p.contains(el)));
}

function optionsOf(el) {
  const seen = new Set();
  const out = [];
  // Undecided ask-mode reaction pills on an action card — listed by owner and
  // reaction even while their side tray is collapsed (then they are not visible,
  // but they are exactly what a locked Confirm waits on).
  for (const pill of el.querySelectorAll?.(".fud-bf-reaction-pill.is-ask") ?? []) {
    // Owner and reaction live in separate spans: join the leaf texts ("Hina · Protect").
    const leaves = Array.from(pill.querySelectorAll("*"))
      .filter((n) => !n.children.length && !n.closest(".fud-btn-reaction-apply, .fud-btn-reaction-skip"))
      .map((n) => cleanText(n.textContent, 40)).filter(Boolean);
    const name = (leaves.length ? leaves.join(" · ") : cleanText(pill.textContent, 60)).replace(/\s*·?\s*Apply\s*·?\s*Skip\s*$/i, "").trim();
    for (const [sel, verb] of [[".fud-btn-reaction-apply", "Apply"], [".fud-btn-reaction-skip", "Skip"]]) {
      const b = pill.querySelector(sel);
      if (!b || disabled(b) || seen.has(b)) continue;
      seen.add(b);
      out.push({ el: b, label: `${name || "reaction"}: ${verb}` });
    }
  }
  for (const o of el.querySelectorAll(OPTION_SEL)) {
    if (!visible(o) || disabled(o) || o.matches?.(NOT_OPTION_SEL)) continue;
    // Skip a button nested inside another option (an icon inside a row).
    if (o.parentElement?.closest?.(OPTION_SEL) && el.contains(o.parentElement.closest(OPTION_SEL))) continue;
    const label = optionLabel(o);
    if (!label || seen.has(o)) continue;
    // A bare data-action id ("configureCell") is a module's internal control, not an option a person reads.
    if (!o.matches?.("button, [role='button'], .dialog-button, a.button, [data-fud-lp-idx], [data-fud-action], .dhv-btn") && label === o.getAttribute?.("data-action")) continue;
    // The GM padlock is an icon-only control; name it so it can be answered.
    if (o.matches?.(".fud-gm-confirm-lock")) { if (!seen.has(o)) { seen.add(o); out.push({ el: o, label: "Unlock confirm (GM)" }); } continue; }
    seen.add(o);
    out.push({ el: o, label });
  }
  return out;
}

/** Every open choice on this client. */
export function pending({ all = false } = {}) {
  const names = rosterNames();
  const out = [];
  for (const el of surfaces()) {
    const opts = optionsOf(el);
    if (!opts.length && !all) continue;
    // One lone button that is the whole surface is a toolbar button (Start Battle, Clocks…), not a prompt.
    if (!all && opts.length === 1 && !/dialog|fud-lp|fud-bf|picker|reaction|menu|dhv|pickturn|gmd-tiles|octopath/.test(String(el.className?.baseVal ?? el.className ?? ""))) continue;
    const title = cleanText(el.querySelector?.(".window-title, header h1, header h2, .title, .fud-lp-title, h1, h2, h3")?.textContent ?? "", 80);
    const text = cleanText(el.innerText ?? el.textContent ?? "", 240);
    const cls = String(el.className?.baseVal ?? el.className ?? "");
    const kind = /fud-pickturn|gmd-tiles/.test(cls) ? "turn-picker"
      : /fud-octopath/.test(cls) ? "command-menu"
      : /dhv-(main|view)/.test(cls) ? (el.closest?.("#fud-gm-desk") ? "gm-desk-menu" : "drawer-menu")
      : /dialog/.test(cls) ? "dialog"
      : /fud-bf|action-card/.test(cls) ? "action-card"
      : /reaction/.test(cls) ? "reaction-menu"
      : /picker|fud-lp/.test(cls) ? "picker"
      : /menu/.test(cls) ? "menu" : "overlay";
    out.push({
      id: idFor(el),
      kind,
      title: title || null,
      // The command menu and a target list name the targets, not the chooser: use who is acting.
      for: forOf(el, cls, kind, title, text, names),
      text,
      options: opts.map((o, n) => ({ n, label: o.label })),
      locked: lockReason(el),
    });
  }
  return out;
}

/** Answer an open choice: click the option matching `want` (index or label). */
export function answer(id, want) {
  const el = _byId.get(String(id))?.deref?.() ?? null;
  if (!el || !visible(el)) return { ok: false, reason: `no open choice ${id} (call pending() again)` };
  const opts = optionsOf(el);
  const pick = matchOption(opts.map((o, n) => ({ n, label: o.label, el: o.el })), want);
  if (!pick) return { ok: false, reason: `no option "${want}" — options: ${opts.map((o, n) => `${n}:${o.label}`).join(" | ")}` };
  const lock = lockReason(el);
  if (lock && /^confirm$/i.test(pick.label)) return { ok: false, reason: `Confirm is locked: ${lock}` };
  try {
    pick.el.focus?.();
    pick.el.click();
  } catch (e) {
    return { ok: false, reason: `click threw: ${e?.message ?? e}` };
  }
  return { ok: true, id, clicked: pick.label, n: pick.n };
}

export function installPendingChoices() {
  const root = (globalThis.FUCompanion ??= {});
  root.api ??= {};
  root.api.test ??= {};
  root.api.test.pending = (o) => pending(o);
  root.api.test.answer = (id, want) => answer(id, want);
}
