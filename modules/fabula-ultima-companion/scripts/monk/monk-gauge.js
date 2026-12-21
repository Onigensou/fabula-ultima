/**
 * Monk — the bead string on the battle HUD (approved mockup monk-hud.js chipHTML / partyCard) + the auto-open rule.
 * ---------------------------------------------------------------------------
 * Plate (row 3): the bead string (Core white-gold, Resolve blue, empty rings up to the limit), "Soul Beads ▸  core · resolve / limit",
 * the lit Clarity benefits as small icons, Crystal Clear and the Beaded Weapon mark. Out of battle: a quiet chip, no beads.
 * Party card: the tiny bead string. Click: the Bead panel peek (Clarity, monk-panel.js), click again to close.
 * Auto-open (decision mk-autoopen "pair"): the panel opens by itself ONLY when a new Resolve pair forms (view.pairPing goes up),
 * on the owning player's client (a GM-only client only when no active player owns the Monk).
 */
import { isMonk, viewOf, touchesState } from "./monk-store.js";
import { registerClassGauge, peekReadOnly } from "../shared/class-gauges.js";
import { ICON, esc, KIND, optIcon, optName, stringHTML, ensureBeadCss } from "./monk-panel-shared.js";
import * as R from "./monk-rules.js";

const TAG = "[FU Monk]";
const benefitTxt = (p) => R.benefitLine(p);

function tip(actor, v) {
  if (!v.active) return `Soul Beads · limit ${v.limit}. A battle starts with a full string of Core beads. Click to see your Clarity setup.`;
  const parts = [`Soul Beads: ${v.core} Core · ${v.resolve} Resolve · limit ${v.limit}`];
  if (v.lit.length) parts.push(`Clarity: ${v.lit.map(benefitTxt).join(", ")}`);
  if (v.shared.length) parts.push(`Shared: ${v.shared.map((p) => optName(p.k, p.v)).join(", ")}`);
  if (v.crystal) parts.push("Crystal Clear: +2 DEF, M.DEF and Accuracy");
  if (v.beaded) parts.push(`Beaded: ${v.beaded.weaponName || "weapon"}`);
  parts.push("Click to see your Clarity setup.");
  return parts.join(" · ");
}
const lastSig = new Map();
function plate(actor) {
  ensureBeadCss();
  const v = viewOf(actor);
  if (!v.active) {
    return `<div class="dhud-ritem fu-mkg mk-chip quiet" data-monk-gauge role="button" tabindex="0" data-tooltip="${esc(tip(actor, v))}">`
      + `<span class="mk-q"><img src="${ICON.beads}" alt=""></span><span class="mk-ctx"><b>Soul Beads ▸</b><small>limit ${v.limit}</small></span></div>`;
  }
  const sig = `${v.core}|${v.resolve}|${v.limit}|${v.lit.length}|${!!v.beaded}`, prev = lastSig.get(actor.id);
  lastSig.set(actor.id, sig);
  const pop = prev != null && prev !== sig;
  const wpn = v.beaded ? actor.items?.get?.(v.beaded.weaponId) : null;
  const icons = v.lit.map((p) => `<img class="mk-lit" src="${optIcon(p.k, p.v)}" alt="" style="--kc:${KIND[p.k]?.col ?? "#8a7457"}">`).join("")
    + (v.crystal ? `<img class="mk-lit cc" src="${ICON.crystal}" alt="">` : "")
    + (v.beaded ? `<img class="mk-lit bw" src="${esc(wpn?.img || ICON.beaded)}" alt="">` : "");
  return `<div class="dhud-ritem fu-mkg mk-chip${pop ? " pop" : ""}" data-monk-gauge role="button" tabindex="0" aria-label="Soul Beads: ${v.core} Core, ${v.resolve} Resolve. Open the Bead panel" data-tooltip="${esc(tip(actor, v))}">`
    + stringHTML({ core: v.core, res: v.resolve, lim: v.limit, w: 132, size: 15, sag: 5, mini: true })
    + `<span class="mk-ctx"><b>Soul Beads ▸</b><small><em class="c">${v.core}</em> · <em class="r">${v.resolve}</em> / ${v.limit}</small></span>`
    + (icons ? `<span class="mk-lits">${icons}</span>` : "") + `</div>`;
}
function card(actor) {
  ensureBeadCss();
  const v = viewOf(actor);
  if (!v.active) return "";
  return `<span class="fu-mkg mk-cstr" data-monk-gauge data-tooltip="${esc(tip(actor, v))}">${stringHTML({ core: v.core, res: v.resolve, lim: v.limit, w: 74, size: 10, sag: 4, mini: true })}</span>`;
}
const CSS = `
.fu-mkg.mk-chip { display: inline-flex; align-items: center; gap: 8px; padding: 0 8px 0 2px; border-radius: 18px; cursor: pointer; height: 34px; pointer-events: auto; }
.fu-mkg.mk-chip:hover, .fu-mkg.mk-chip.open { background: rgba(255,255,255,.4); }
.fu-mkg.mk-chip:focus-visible { outline: 2px solid #e8a43a; }
.fu-mkg.mk-chip.pop .mk-string { animation: fuMkJelly .55s cubic-bezier(.3,1.6,.5,1); }
@keyframes fuMkJelly { 0% { transform: scale(1); } 35% { transform: scale(1.08, .9); } 65% { transform: scale(.97, 1.04); } 100% { transform: none; } }
.fu-mkg .mk-ctx { display: flex; flex-direction: column; line-height: 1.1; }
.fu-mkg .mk-ctx b { font: 800 12.5px var(--dhud-ui, Inter, sans-serif); white-space: nowrap; color: var(--dhud-ink, #3a3228); }
.fu-mkg .mk-ctx small { font: 700 11px var(--dhud-ui, Inter, sans-serif); color: #6b5a3c; }
.fu-mkg .mk-ctx em { font-style: normal; } .fu-mkg .mk-ctx em.c { color: #b4862a; } .fu-mkg .mk-ctx em.r { color: #3a78d8; }
.fu-mkg .mk-lits { display: inline-flex; gap: 3px; padding-left: 6px; border-left: 1px dashed rgba(122,106,85,.45); }
.fu-mkg .mk-lit { width: 20px; height: 20px; border-radius: 5px; image-rendering: pixelated; box-shadow: 0 0 0 2px var(--kc, #8a7457); background: #2a2440; border: 0; }
.fu-mkg .mk-lit.cc { --kc: #8fe0f0; image-rendering: auto; }
.fu-mkg .mk-lit.bw { --kc: #ffd56a; }
.fu-mkg.quiet .mk-q img { width: 24px; height: 24px; border-radius: 6px; border: 0; filter: grayscale(.7); opacity: .65; box-shadow: 0 0 0 1px rgba(122,106,85,.5); display: block; }
.fu-mkg.quiet .mk-ctx b { color: #7a6a55; }
.fu-mkg.mk-cstr { display: inline-flex; align-self: center; padding-left: 6px; border-left: 1px dashed rgba(122,106,85,.45); pointer-events: auto; cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .fu-mkg.mk-chip.pop .mk-string { animation: none; } }
`;

async function peek(actor, kind) {
  try { await (await import("./monk-panel.js")).peekPanel(actor, { readOnly: peekReadOnly(actor, kind) }); }
  catch (e) { console.warn(TAG, "peek failed", e); }
}

// ───────── auto-open: a new Resolve pair (pairPing up) on a Monk this client plays
const seen = new Map();   // actorId → { ping, res }
function remember(actor) { const v = viewOf(actor); seen.set(actor.id, { ping: v.pairPing, res: v.resolve }); return v; }
function opensHere(actor) {
  if (!actor?.isOwner) return false;
  if (!game.user?.isGM) return true;
  return !(game.users?.contents ?? []).some((u) => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
}
async function onUpdate(actor, diff) {
  if (!touchesState(diff) || !isMonk(actor)) return;
  const prev = seen.get(actor.id), v = remember(actor);
  // user 12-22: a new pair asks for its Clarity benefit in the engine option menu (monk-clarity.js); the panel no longer
  // opens by itself. Kept behind this flag for a quick A/B.
  if (!globalThis.__FU_MONK_PAIR_AUTOOPEN) return;
  if (!prev || !v.active || v.pairPing <= prev.ping || !opensHere(actor)) return;
  try {
    const P = await import("./monk-panel.js");
    const mode = P.openPanelMode();
    if (mode && mode !== "clarity") return;          // a bead skill is being placed: never replace it
    if (mode === "clarity") return;                  // already open: it follows the actor live
    const spec = await P.specFor(actor, "clarity", { reason: "pair", landed: Math.max(0, v.resolve - prev.res) });
    await P.openBeadPanel({ spec, mirror: !game.user?.isGM });
  } catch (e) { console.warn(TAG, "auto-open failed", e); }
}

export function installGauge() {
  registerClassGauge({
    id: "monk",
    applies: (actor) => isMonk(actor),
    sig: (actor) => { const v = viewOf(actor); return [v.active, v.core, v.resolve, v.limit, v.lit.map((p) => `${p.k}:${p.v}`), v.crystal, v.beaded?.weaponId ?? null]; },
    plate, card, css: CSS,
    touches: (diff) => touchesState(diff),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-monk-gauge]").forEach((el) => {
        el.addEventListener("click", (e) => { e.stopPropagation(); peek(actor, kind); });
        el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); peek(actor, kind); } });
      });
    },
  });
  Hooks.once("ready", () => { for (const a of game.actors ?? []) { try { if (isMonk(a)) remember(a); } catch { /* skip */ } } });
  Hooks.on("updateActor", (actor, diff) => { onUpdate(actor, diff).catch((e) => console.warn(TAG, e)); });
}
