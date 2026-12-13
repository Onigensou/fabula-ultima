// Attribute-Pair Picker — director-native overlay.
//
// Used by actions whose Check formula is decided by the GM at fire time
// rather than baked into the actor or skill (Hinder per RAW Core p.71:
// "the Game Master will determine the relevant Attributes based on your
// description"; Objective per p.72; ad-hoc Open Checks).
//
// Always presented on the GM client. With `spectate` (Hinder), every player
// client watches a read-only copy that echoes the GM's clicks, then shows
// the chosen pair + DL before the check rolls (applyMirrorMessage below).
//
// Lifecycle: Map<combatId, record>, same shape as TurnPicker /
// WeaponModePicker. Despawned by Stopped + boot.stop() + preflight.
//
// Returns Promise<{ ok, cancelled, A1, A2 }>.

import { log, warn } from "./logger.js";
import { SimMode } from "./sim/sim-mode.js";
import { deskAdopt } from "./gm-desk.js";
import { keysBlockedFor } from "./drawer-views.js";
import { playSfx } from "./director-sfx.js";
import { publishPlateWaiting } from "./director-player-hud.js";

const CSS_ID  = "fud-attribute-pair-picker-style";
const ROOT_ID = "fud-attribute-pair-picker-root";
// The players' read-only copy of the GM's card (approved mockup ux-batch-1213,
// tab "1. HINDER"). Own id so it never collides with a real picker.
const MIRROR_ID = "fud-attribute-pair-mirror-root";
const MIRROR_ACTION = "FU_DIRECTOR_ATTR_PAIR_MIRROR";
const MIRROR_WAIT_KEY = "attr-pair-gm";
const MODULE_ID = "fabula-ultima-companion";
const SND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const MIRROR_SFX = Object.freeze({
  tick:  { url: SND + "BattleCursor_1.wav", vol: 0.35 },   // each GM click, echoed
  ready: { url: SND + "check_ready.wav",    vol: 0.5  },   // the GM confirmed
});
const MIRROR_LOCK_HOLD_MS = 900;   // "THE GM CHOSE" stays up this long, then folds away

const _overlays = new Map();

const ATTRS = Object.freeze([
  { key: "MIG", label: "MIG", icon: "fa-dumbbell",       hint: "Might"      },
  { key: "DEX", label: "DEX", icon: "fa-person-running", hint: "Dexterity"  },
  { key: "INS", label: "INS", icon: "fa-book",           hint: "Insight"    },
  { key: "WLP", label: "WLP", icon: "fa-comment-dots",   hint: "Willpower"  },
]);

function ensureStyles() {
  if (document.getElementById(CSS_ID)) return;
  const css = document.createElement("style");
  css.id = CSS_ID;
  css.textContent = `
    #${ROOT_ID}, #${MIRROR_ID} {
      position: fixed;
      top: 50%; left: 50%;
      transform: translate(-50%, -50%) scale(0.92);
      opacity: 0;
      z-index: 96;
      pointer-events: none;
      transition: transform 200ms cubic-bezier(.2,.7,.2,1), opacity 200ms ease-out;
    }
    #${ROOT_ID}.is-visible, #${MIRROR_ID}.is-visible { transform: translate(-50%, -50%) scale(1); opacity: 1; }
    #${ROOT_ID}.is-resolving, #${MIRROR_ID}.is-resolving {
      transform: translate(-50%, -50%) scale(0.96);
      opacity: 0;
      transition: transform 180ms ease-out, opacity 180ms ease-out;
    }

    .fud-app-card {
      pointer-events: auto;
      width: 360px;
      max-width: 92vw;
      padding: 12px 14px 10px;
      border: 2px solid var(--fud-stroke, #7a6a55);
      border-radius: 14px;
      background: linear-gradient(180deg, var(--fud-parchment-top, #f6f1e6), var(--fud-parchment-bot, #ebe3d0));
      box-shadow:
        0 16px 48px rgba(0, 0, 0, 0.55),
        0 0 0 1px rgba(255, 255, 255, 0.5) inset;
      color: var(--fud-ink, #3a3228);
      font-family: "Inter", "Signika", "Segoe UI", system-ui, sans-serif;
      letter-spacing: 0.2px;
    }
    .fud-app-card .fud-app-tag {
      align-self: flex-start;
      display: inline-block;
      font-size: 9.5px; font-weight: 900; letter-spacing: 0.5px;
      color: var(--fud-stroke, #7a6a55);
      padding: 2px 8px;
      border: 1px solid var(--fud-stroke, #7a6a55);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.45);
      margin-bottom: 4px;
    }
    .fud-app-card .fud-app-title {
      font-size: 14px; font-weight: 900; letter-spacing: 0.32px; text-transform: uppercase;
      text-align: center;
      padding-bottom: 7px;
      border-bottom: 2px solid var(--fud-stroke, #7a6a55);
      margin-bottom: 8px;
    }
    .fud-app-card .fud-app-hint {
      font-size: 11px; text-align: center; opacity: 0.85;
      margin-bottom: 8px; line-height: 1.4;
    }
    .fud-app-card .fud-app-row {
      display: flex; flex-direction: column;
      gap: 4px;
      margin-bottom: 8px;
    }
    .fud-app-card .fud-app-row-label {
      font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; text-transform: uppercase;
      color: var(--fud-ink-soft, #4b4338);
      padding-left: 2px;
    }
    .fud-app-card .fud-app-attr-buttons {
      display: grid; grid-template-columns: 1fr 1fr 1fr 1fr;
      gap: 5px;
    }
    .fud-app-card .fud-app-attr-btn {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 8px 4px;
      border-radius: 8px;
      border: 2px solid var(--fud-stroke, #7a6a55);
      background: linear-gradient(180deg, #f7ecd9, #e7d8b6);
      color: var(--fud-ink, #3a3228);
      cursor: pointer; user-select: none;
      font-weight: 800; letter-spacing: 0.32px;
      font-size: 12px;
      box-shadow: 0 2px 0 var(--fud-shadow, rgba(24,28,41,0.55));
      transition: transform 80ms ease, filter 80ms ease, background 100ms ease, border-color 100ms ease;
    }
    .fud-app-card .fud-app-attr-btn i.fa-solid {
      font-size: 14px;
      margin-bottom: 3px;
      opacity: 0.78;
    }
    .fud-app-card .fud-app-attr-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
    .fud-app-card .fud-app-attr-btn:active { transform: translateY(0); }
    .fud-app-card .fud-app-attr-btn.is-selected {
      background: linear-gradient(180deg, var(--fud-gold-1, #d5b67a), var(--fud-gold-2, #b7935a));
      color: #221b14;
      border-color: var(--fud-stroke, #7a6a55);
      box-shadow:
        0 0 0 2px rgba(255, 255, 255, 0.45) inset,
        0 3px 0 var(--fud-shadow, rgba(24, 28, 41, 0.55));
    }

    /* Difficulty Level input row (optional via includeDL). The DL is a
       single integer; we expose ±1 buttons + a preset chip row so the GM
       can mouse-only pick the common Fabula thresholds (5/7/10/13/16/20)
       without touching the number field directly. Number input still
       accepts typing for any custom value. */
    .fud-app-card .fud-app-dl-row {
      display: flex; flex-direction: column;
      gap: 6px;
      margin-bottom: 10px;
    }
    .fud-app-card .fud-app-dl-input-wrap {
      display: flex; align-items: center; gap: 6px;
      justify-content: center;
    }
    .fud-app-card .fud-app-dl-step {
      width: 28px; height: 28px;
      border-radius: 8px;
      border: 2px solid var(--fud-stroke, #7a6a55);
      background: linear-gradient(180deg, #f7ecd9, #e7d8b6);
      color: var(--fud-ink, #3a3228);
      font-weight: 900; font-size: 14px; line-height: 1;
      cursor: pointer; user-select: none;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 2px 0 var(--fud-shadow, rgba(24,28,41,0.55));
      transition: filter 80ms ease, transform 80ms ease;
    }
    .fud-app-card .fud-app-dl-step:hover { filter: brightness(1.05); transform: translateY(-1px); }
    .fud-app-card .fud-app-dl-input {
      width: 64px; height: 30px;
      text-align: center;
      font-size: 16px; font-weight: 900;
      border: 2px solid var(--fud-stroke, #7a6a55);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.55);
      color: var(--fud-ink, #3a3228);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
    }
    .fud-app-card .fud-app-dl-input:focus { outline: 2px solid var(--fud-gold-2, #b7935a); outline-offset: -1px; }
    .fud-app-card .fud-app-dl-presets {
      display: flex; gap: 4px;
      flex-wrap: wrap; justify-content: center;
    }
    .fud-app-card .fud-app-dl-preset {
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--fud-stroke, #7a6a55);
      background: rgba(255, 255, 255, 0.45);
      color: var(--fud-ink-soft, #4b4338);
      font-size: 10.5px; font-weight: 800;
      cursor: pointer; user-select: none;
      transition: background 80ms ease, color 80ms ease;
    }
    .fud-app-card .fud-app-dl-preset:hover { background: rgba(255, 255, 255, 0.7); }
    .fud-app-card .fud-app-dl-preset.is-selected {
      background: linear-gradient(180deg, var(--fud-gold-1, #d5b67a), var(--fud-gold-2, #b7935a));
      color: #221b14;
    }

    .fud-app-card .fud-app-btn-row {
      display: flex; gap: 8px;
      margin-top: 4px;
    }
    .fud-app-card .fud-app-btn {
      flex: 1;
      padding: 8px 10px;
      border-radius: 8px;
      border: 2px solid var(--fud-stroke, #7a6a55);
      font-weight: 800; letter-spacing: 0.32px; text-transform: uppercase;
      font-size: 11.5px;
      cursor: pointer; user-select: none; text-align: center;
      box-shadow: 0 3px 0 var(--fud-shadow, rgba(24,28,41,0.55)), 0 0 0 1px rgba(255,255,255,0.5) inset;
      transition: transform 100ms ease, filter 100ms ease;
    }
    .fud-app-card .fud-app-btn.confirm {
      background: linear-gradient(180deg, var(--fud-gold-1, #d5b67a), var(--fud-gold-2, #b7935a));
      color: #221b14;
    }
    .fud-app-card .fud-app-attr-btn.is-locked { opacity: .28; cursor: not-allowed; }
    .fud-app-card .fud-app-btn.cancel {
      background: linear-gradient(180deg, #e5d6c5, #c9b294);
      color: var(--fud-ink, #3a3228);
    }
    .fud-app-card .fud-app-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
    .fud-app-card .fud-app-btn.is-disabled {
      filter: grayscale(0.6) brightness(0.85);
      opacity: 0.55;
      cursor: not-allowed;
      transform: none !important;
    }

    /* Players' read-only copy of the GM's card (approved mockup ux-batch-1213). */
    #${MIRROR_ID}.is-mirror .fud-app-attr-btn, #${MIRROR_ID}.is-mirror .fud-app-dl-preset, #${MIRROR_ID}.is-mirror .fud-app-dl-step { pointer-events: none; }
    #${MIRROR_ID}.is-mirror .fud-app-card { box-shadow: 0 16px 48px rgba(0,0,0,.55), 0 0 0 3px rgba(31,90,160,.35); }
    #${MIRROR_ID}.is-mirror .fud-app-tag { color:#1f5aa0; border-color:#1f5aa0; }
    #${MIRROR_ID}.is-mirror .fud-app-dl-input { pointer-events:none; }
    #${MIRROR_ID}.is-locked .fud-app-card { box-shadow: 0 16px 48px rgba(0,0,0,.55), 0 0 0 4px #d5b67a, 0 0 30px 8px rgba(255,211,107,.55); }
    #${MIRROR_ID} .mirror-foot { display:flex; align-items:center; justify-content:center; gap:8px; margin-top:10px; padding-top:8px; border-top:1px dashed #7a6a55; font-weight:700; font-size:12.5px; color:#6a5d4c; }
    #${MIRROR_ID} .mirror-foot .eye { background:#3a3228; color:#f6f1e6; border-radius:6px; padding:1px 6px; font-size:10px; letter-spacing:.5px; box-shadow:0 0 8px 2px rgba(224,165,38,.55); animation:fudAppMirrorPulse 1s infinite alternate; }
    #${MIRROR_ID} .mirror-foot.ok { color:#2f7a3c; }
    @keyframes fudAppMirrorPulse { from { opacity: .4; } to { opacity: 1; } }
  `;
  document.head.appendChild(css);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

// Common Fabula Open Check DL thresholds (RAW Core p.45).
const DL_PRESETS = Object.freeze([5, 7, 10, 13, 16, 20]);

// Open the picker. The caller awaits the chosen configuration.
//   `titleText`   — banner title (e.g. "Hinder Skeleton: pick attribute pair")
//   `subtitle`    — optional explanatory hint (e.g. RAW snippet)
//   `defaults`    — optional { A1, A2 } to preselect; same keys as ATTRS
//   `includeDL`   — when true, also surface a DL input row
//   `defaultDL`   — initial DL value (only meaningful when includeDL)
//   `lockPair`    — only the `defaults` pair can be picked (a status's own check, e.g. Stunned MIG + WLP)
//   `noCancel`    — no Cancel button / Escape: the check is not optional (it still resolves on confirm)
//
// Returns Promise<{ ok, cancelled, A1, A2, dl? }>.
// `dl` is included only when includeDL was true (clamped to ≥ 1).
// Cancel returns { ok: false, cancelled: true }.
export async function pickAttributePair({
  director,
  titleText = "Pick Attribute Pair",
  subtitle = null,
  defaults = null,
  includeDL = false,
  defaultDL = 10,
  // Set when the picker renders on a client with no director (a player answering
  // through remote-pick.js).
  combatId = null,
  tag = "GM: CONFIGURE CHECK",
  // At least one of the pair must be one of these. A player has no GM reading the
  // pair over their shoulder, so a rule like Break Free's has to be enforced here.
  requireAnyOf = null,
  externalCancel = null,
  lockPair = false,
  noCancel = false,
  // { heroName, targetName, action }: every player client watches a read-only
  // copy of this card while the GM chooses (Hinder). GM side only.
  spectate = null,
} = {}) {
  // Sim harness: this is the GM's judgement call on a Hinder check (RAW Core
  // p.71 — the GM picks the pair that matches the described approach). With
  // nobody at the keyboard there is no approach to judge, so take the caller's
  // defaults, which are the item's own authored pair + DL.
  if (SimMode.active) {
    const A1 = defaults?.A1 ?? "DEX";
    const A2 = defaults?.A2 ?? "INS";
    log(`[SIM] attribute-pair: auto-answering with defaults ${A1}+${A2}${includeDL ? ` DL${defaultDL}` : ""}`);
    return { ok: true, cancelled: false, A1, A2, ...(includeDL ? { dl: Math.max(1, Number(defaultDL) || 10) } : {}) };
  }

  // No GM gate: attribute-pair picker is client-local.
  ensureStyles();

  // Despawn any prior.
  const overlayKey = director?.combatId ?? combatId ?? "remote";
  const prior = _overlays.get(overlayKey);
  if (prior) { try { prior.cleanup(); } catch {} _overlays.delete(overlayKey); }

  const initialDL = Math.max(1, Number(defaultDL) || 10);
  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.innerHTML = cardHTML({ tag, titleText, subtitle, defaults, includeDL, initialDL, lockPair, noCancel });
  document.body.appendChild(root);
  // GM Battle Desk: the check is configured in the console.
  try { deskAdopt(root, { crumb: titleText }); } catch (e) { warn("AttributePairPicker: desk adopt threw", e); }
  requestAnimationFrame(() => root.classList.add("is-visible"));

  log("AttributePairPicker spawned", titleText);

  // Players watch the GM choose (spectate = { heroName, targetName, action }):
  // a read-only copy of this card on every player client, the plate's
  // "Waiting on the GM" tab, and a live echo of each click.
  const spec = spectate && game.user?.isGM ? {
    id: foundry.utils.randomID(8),
    action: String(spectate.action ?? "Hinder"),
    heroName: String(spectate.heroName ?? ""),
    targetName: String(spectate.targetName ?? "target"),
  } : null;
  if (spec) {
    sendMirror({ op: "open", ...spec, defaults: defaults ?? null, includeDL, dl: initialDL, lockPair });
    try { publishPlateWaiting(MIRROR_WAIT_KEY, { label: `${spec.action}: ${spec.targetName}` }); } catch (e) { warn("AttributePairPicker: waiting tab failed", e); }
  }

  return new Promise((resolve) => {
    let resolved = false;
    let despawnTid = null;
    let keyListener = null;

    const selected = {
      A1: defaults?.A1 ?? null,
      A2: defaults?.A2 ?? null,
      dl: initialDL,
    };
    const confirmBtn = root.querySelector(".fud-app-btn.confirm");
    const dlInput = root.querySelector('[data-fud-dl-input="1"]');
    let lastSent = `${selected.A1}|${selected.A2}|${selected.dl}`;
    const echo = () => {
      if (!spec) return;
      const sig = `${selected.A1}|${selected.A2}|${selected.dl}`;
      if (sig === lastSent) return;
      lastSent = sig;
      sendMirror({ op: "sel", id: spec.id, A1: selected.A1, A2: selected.A2, dl: selected.dl });
    };

    const pairAllowed = () => !requireAnyOf?.length || requireAnyOf.includes(selected.A1) || requireAnyOf.includes(selected.A2);
    function refreshConfirmEnabled() {
      const dlOk = !includeDL || (Number.isFinite(Number(selected.dl)) && Number(selected.dl) >= 1);
      if (selected.A1 && selected.A2 && dlOk && pairAllowed()) confirmBtn.classList.remove("is-disabled");
      else confirmBtn.classList.add("is-disabled");
    }
    refreshConfirmEnabled();

    function setRow(row, attrKey) {
      const host = root.querySelector(`[data-fud-row-host="${row}"]`);
      if (!host) return;
      for (const b of host.querySelectorAll(".fud-app-attr-btn")) {
        if (b.dataset.fudAttr === attrKey) b.classList.add("is-selected");
        else b.classList.remove("is-selected");
      }
      selected[row === 1 ? "A1" : "A2"] = attrKey;
      refreshConfirmEnabled();
      echo();
    }

    function setDL(value, source) {
      const n = Math.max(1, Math.floor(Number(value) || 0));
      selected.dl = n;
      if (dlInput && source !== "input") dlInput.value = String(n);
      // Highlight the matching preset chip; clear any other selected chip.
      for (const chip of root.querySelectorAll(".fud-app-dl-preset")) {
        const v = Number(chip.dataset.fudDlPreset);
        if (v === n) chip.classList.add("is-selected");
        else chip.classList.remove("is-selected");
      }
      refreshConfirmEnabled();
      echo();
    }

    const finish = (result) => {
      if (resolved) return;
      resolved = true;
      root.classList.remove("is-visible");
      root.classList.add("is-resolving");
      despawnTid = setTimeout(() => {
        try { root.remove(); } catch {}
        _overlays.delete(overlayKey);
      }, 200);
      if (keyListener) {
        try { window.removeEventListener("keydown", keyListener, true); } catch {}
        keyListener = null;
      }
      endSpectate(result);
      resolve(result);
    };

    const endSpectate = (result) => {
      if (!spec) return;
      if (result?.ok) sendMirror({ op: "locked", id: spec.id, A1: result.A1, A2: result.A2, dl: result.dl ?? null });
      else sendMirror({ op: "close", id: spec.id });
      try { publishPlateWaiting(MIRROR_WAIT_KEY, null); } catch { /* cosmetic */ }
    };

    const buildResult = (ok) => {
      const out = ok
        ? { ok: true, cancelled: false, A1: selected.A1, A2: selected.A2 }
        : { ok: false, cancelled: true };
      if (ok && includeDL) out.dl = Math.max(1, Number(selected.dl) || 1);
      return out;
    };

    const onClick = (ev) => {
      const attrBtn = ev.target?.closest?.(".fud-app-attr-btn");
      if (attrBtn) {
        ev.stopPropagation();
        const row = Number(attrBtn.dataset.fudRow);
        const attr = attrBtn.dataset.fudAttr;
        if (attrBtn.classList.contains("is-locked")) return;
        if (row && attr) setRow(row, attr);
        return;
      }
      const dlStep = ev.target?.closest?.("[data-fud-dl-step]");
      if (dlStep) {
        ev.stopPropagation();
        const delta = Number(dlStep.dataset.fudDlStep) || 0;
        setDL((Number(selected.dl) || initialDL) + delta);
        return;
      }
      const dlPreset = ev.target?.closest?.("[data-fud-dl-preset]");
      if (dlPreset) {
        ev.stopPropagation();
        setDL(Number(dlPreset.dataset.fudDlPreset));
        return;
      }
      const actionBtn = ev.target?.closest?.("[data-fud-action]");
      if (!actionBtn) return;
      ev.stopPropagation();
      const action = actionBtn.dataset.fudAction;
      if (action === "cancel") {
        if (noCancel) return;
        finish(buildResult(false));
      } else if (action === "confirm") {
        if (actionBtn.classList.contains("is-disabled")) {
          ui.notifications?.warn(selected.A1 && selected.A2 && !pairAllowed()
            ? `The pair must include ${requireAnyOf.join(" or ")}.`
            : includeDL
              ? "Pick one attribute from each row, and a Difficulty Level."
              : "Pick one attribute from each row.");
          return;
        }
        finish(buildResult(true));
      }
    };
    root.addEventListener("click", onClick);

    // Live-edit the DL input field as the GM types; commits each change
    // through setDL() so the preset chips stay in sync.
    if (dlInput) {
      dlInput.addEventListener("input", (ev) => {
        ev.stopPropagation();
        setDL(dlInput.value, "input");
      });
    }

    keyListener = (ev) => {
      if (resolved) return;
      if (keysBlockedFor(root)) return;
      // Don't steal Enter/Esc while the DL input is focused — the GM might
      // be typing a custom value.
      if (document.activeElement === dlInput) return;
      // Swallow the key: an Escape that also reached Foundry opened its main menu.
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); finish(buildResult(false)); }
      else if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (selected.A1 && selected.A2 && pairAllowed()) finish(buildResult(true));
      }
    };
    window.addEventListener("keydown", keyListener, true);

    const cleanup = () => {
      try { clearTimeout(despawnTid); } catch {}
      try { window.removeEventListener("keydown", keyListener, true); } catch {}
      try { root.remove(); } catch {}
      _overlays.delete(overlayKey);
      if (!resolved) {
        resolved = true;
        endSpectate(null);
        resolve({ ok: false, cancelled: true });
      }
    };

    _overlays.set(overlayKey, { cleanup, root });
    if (externalCancel && typeof externalCancel.then === "function") {
      externalCancel.then(() => finish(buildResult(false))).catch(() => {});
    }
  });
}

// The card's markup, shared by the GM picker and the players' read-only copy.
// `mirrorFoot` (HTML) replaces the Cancel / Confirm row.
function cardHTML({ tag, titleText, subtitle, defaults, includeDL, initialDL, lockPair, noCancel, mirrorFoot = null }) {
  const locked = (row, key) => lockPair && (row === 1 ? defaults?.A1 : defaults?.A2) !== key;
  const a1Buttons = ATTRS.map((a) => `
    <div class="fud-app-attr-btn ${defaults?.A1 === a.key ? "is-selected" : ""}${locked(1, a.key) ? " is-locked" : ""}"
         data-fud-row="1" data-fud-attr="${a.key}"
         role="button" tabindex="0" title="${escapeHtml(a.hint)}">
      <i class="fa-solid ${a.icon}" aria-hidden="true"></i>
      ${a.label}
    </div>
  `).join("");
  const a2Buttons = ATTRS.map((a) => `
    <div class="fud-app-attr-btn ${defaults?.A2 === a.key ? "is-selected" : ""}${locked(2, a.key) ? " is-locked" : ""}"
         data-fud-row="2" data-fud-attr="${a.key}"
         role="button" tabindex="0" title="${escapeHtml(a.hint)}">
      <i class="fa-solid ${a.icon}" aria-hidden="true"></i>
      ${a.label}
    </div>
  `).join("");

  const dlRowHTML = includeDL ? `
    <div class="fud-app-row fud-app-dl-row">
      <div class="fud-app-row-label">Difficulty Level</div>
      <div class="fud-app-dl-input-wrap">
        <div class="fud-app-dl-step" data-fud-dl-step="-1" role="button" tabindex="0" title="Decrease DL">−</div>
        <input type="number" min="1" step="1" value="${initialDL}" class="fud-app-dl-input" data-fud-dl-input="1" aria-label="Difficulty Level"${mirrorFoot ? " readonly tabindex=\"-1\"" : ""}>
        <div class="fud-app-dl-step" data-fud-dl-step="1" role="button" tabindex="0" title="Increase DL">+</div>
      </div>
      <div class="fud-app-dl-presets">
        ${DL_PRESETS.map((n) => `<div class="fud-app-dl-preset ${n === initialDL ? "is-selected" : ""}" data-fud-dl-preset="${n}" role="button" tabindex="0">${n}</div>`).join("")}
      </div>
    </div>
  ` : "";

  const foot = mirrorFoot ?? `
      <div class="fud-app-btn-row">
        ${noCancel ? "" : `<div class="fud-app-btn cancel" data-fud-action="cancel" role="button" tabindex="0">Cancel</div>`}
        <div class="fud-app-btn confirm is-disabled" data-fud-action="confirm" role="button" tabindex="0">Confirm</div>
      </div>`;
  return `
    <div class="fud-app-card" role="dialog" aria-label="Attribute Pair">
      <div class="fud-app-tag">${escapeHtml(tag)}</div>
      <div class="fud-app-title">${escapeHtml(titleText)}</div>
      ${subtitle ? `<div class="fud-app-hint">${subtitle}</div>` : ""}
      <div class="fud-app-row">
        <div class="fud-app-row-label">First Attribute</div>
        <div class="fud-app-attr-buttons" data-fud-row-host="1">
          ${a1Buttons}
        </div>
      </div>
      <div class="fud-app-row">
        <div class="fud-app-row-label">Second Attribute</div>
        <div class="fud-app-attr-buttons" data-fud-row-host="2">
          ${a2Buttons}
        </div>
      </div>
      ${dlRowHTML}
      ${foot}
    </div>
  `;
}

// ── Players watch the GM choose (approved mockup ux-batch-1213, "1. HINDER") ──
//
// GM (the host running the director): sendMirror broadcasts
//   { op: "open", id, action, heroName, targetName, defaults, includeDL, dl, lockPair }
//   { op: "sel",  id, A1, A2, dl }        every change the GM clicks
//   { op: "locked", id, A1, A2, dl }      the GM confirmed
//   { op: "close", id }                   the GM cancelled / the picker was torn down
// Players: applyMirrorMessage renders a read-only copy, centred like the GM's
// card. GM clients ignore it (they have the real picker, or another GM's desk).

let _mirrorSocket = null;
let _mirror = null;   // { id, root, timers: [] }

function sendMirror(msg) {
  try { _mirrorSocket?.executeForOthers?.(MIRROR_ACTION, msg); }
  catch (e) { warn("AttributePairPicker: mirror broadcast failed", e); }
}

function mirrorTexts({ action, heroName, targetName }) {
  return {
    tag: "GM IS CHOOSING THE CHECK",
    title: `${action} ${targetName}: the GM is choosing`,
    hint: `The GM picks the two attributes that fit how ${heroName || "the hero"} described the ${action}.`,
  };
}

function dropMirror({ animate = false } = {}) {
  const m = _mirror;
  if (!m) return;
  _mirror = null;
  for (const t of m.timers) clearTimeout(t);
  if (!animate) { try { m.root.remove(); } catch { /* gone */ } return; }
  m.root.classList.remove("is-visible");
  m.root.classList.add("is-resolving");
  setTimeout(() => { try { m.root.remove(); } catch { /* gone */ } }, 200);
}

function paintMirrorSel(root, { A1, A2, dl }) {
  for (const b of root.querySelectorAll(".fud-app-attr-btn")) {
    const want = b.dataset.fudRow === "1" ? A1 : A2;
    b.classList.toggle("is-selected", !!want && b.dataset.fudAttr === want);
  }
  const n = Number(dl);
  if (Number.isFinite(n) && n >= 1) {
    const input = root.querySelector('[data-fud-dl-input="1"]');
    if (input) input.value = String(n);
    for (const chip of root.querySelectorAll(".fud-app-dl-preset")) chip.classList.toggle("is-selected", Number(chip.dataset.fudDlPreset) === n);
  }
}

/**
 * Render / update / close the players' read-only copy on THIS client. Socket
 * entry point; also callable directly (tests) with { force: true } on a GM.
 */
export function applyMirrorMessage(msg = {}, { force = false } = {}) {
  if (!msg?.op) return null;
  if (game.user?.isGM && !force) return null;
  if (msg.op === "open") {
    ensureStyles();
    dropMirror();
    const t = mirrorTexts(msg);
    const root = document.createElement("div");
    root.id = MIRROR_ID;
    root.className = "is-mirror";
    root.setAttribute("aria-live", "polite");
    root.innerHTML = cardHTML({
      tag: t.tag, titleText: t.title, subtitle: escapeHtml(t.hint),
      defaults: msg.defaults ?? null, includeDL: !!msg.includeDL,
      initialDL: Math.max(1, Number(msg.dl) || 10), lockPair: !!msg.lockPair, noCancel: true,
      mirrorFoot: `<div class="mirror-foot"><span class="eye">GM</span> choosing…</div>`,
    });
    document.body.appendChild(root);
    requestAnimationFrame(() => root.classList.add("is-visible"));
    _mirror = { id: msg.id ?? null, root, timers: [], sel: `${msg.defaults?.A1}|${msg.defaults?.A2}|${msg.dl}`, ...msg };
    return root;
  }
  const m = _mirror;
  if (!m || (msg.id && m.id && msg.id !== m.id)) return null;
  if (msg.op === "sel") {
    const sig = `${msg.A1}|${msg.A2}|${msg.dl}`;
    if (sig === m.sel) return m.root;
    m.sel = sig;
    paintMirrorSel(m.root, msg);
    try { playSfx(MIRROR_SFX.tick.url, MIRROR_SFX.tick.vol); } catch { /* cosmetic */ }
    return m.root;
  }
  if (msg.op === "locked") {
    paintMirrorSel(m.root, msg);
    const root = m.root;
    root.classList.add("is-locked");
    const set = (sel, text) => { const n = root.querySelector(sel); if (n) n.textContent = text; };
    set(".fud-app-tag", "THE GM CHOSE");
    set(".fud-app-title", `${m.action} ${m.targetName}: ${msg.A1} + ${msg.A2}`);
    const dl = Number(msg.dl);
    const hint = root.querySelector(".fud-app-hint");
    if (Number.isFinite(dl) && dl >= 1) {
      if (hint) hint.textContent = `Difficulty Level ${dl}`;
    } else hint?.remove();
    const foot = root.querySelector(".mirror-foot");
    if (foot) { foot.classList.add("ok"); foot.textContent = "Rolling the check…"; }
    try { playSfx(MIRROR_SFX.ready.url, MIRROR_SFX.ready.vol); } catch { /* cosmetic */ }
    m.timers.push(setTimeout(() => { if (_mirror === m) dropMirror({ animate: true }); }, MIRROR_LOCK_HOLD_MS));
    return root;
  }
  if (msg.op === "close") { dropMirror({ animate: true }); return null; }
  return null;
}

/** Every client, on ready: the socket handler for the players' copy. */
export function initAttributePairMirror() {
  try {
    if (typeof socketlib === "undefined" || !game.modules.get("socketlib")?.active) return;
    _mirrorSocket = socketlib.registerModule(MODULE_ID);
    _mirrorSocket.register(MIRROR_ACTION, (msg) => {
      try { applyMirrorMessage(msg); } catch (e) { warn("AttributePairPicker: mirror message threw", e); }
    });
    log("AttributePairPicker: mirror ready");
  } catch (e) { warn("AttributePairPicker: mirror init failed", e); }
}

export const AttributePairPicker = {
  despawn({ director }) {
    const rec = _overlays.get(director.combatId);
    if (!rec) return;
    try { rec.cleanup(); } catch {}
    _overlays.delete(director.combatId);
  },
  despawnAll() {
    for (const rec of _overlays.values()) {
      try { rec.cleanup(); } catch {}
    }
    _overlays.clear();
  },
};
