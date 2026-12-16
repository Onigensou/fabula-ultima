/**
 * Tamer — the Tether Seal chip on the battle HUD (approved mockup tamer-hud.js chipHTML): plate row 3 = the seal, "Stock N/M",
 * one round head per creature (attitude ring, gold ring for elites, grey when spent), empty rings up to the cap, and the live
 * Negotiation clock (4 slanted bars, "Talks n/4") while a talk runs. Party card: the heads only. Click: open / close the docked
 * stock window (tamer-panel.js). CLOSED by default: nothing opens on its own except the recruit / fusion picks.
 */
import * as R from "./tamer-rules.js";
import { isTamer, liveView, touchesState } from "./tamer-store.js";
import { registerClassGauge, peekReadOnly } from "../shared/class-gauges.js";

const TAG = "[FU Tamer]";
const CSS_ID = "fu-tamer-panel-css";
const CSS_URL = "modules/fabula-ultima-companion/scripts/tamer/tamer-panel.css";
const SEAL = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Lu/LuCielSkill22.png";
const ATT_C = { eager: "#f0ad3e", angry: "#e0574c", sneaky: "#a77ae6", scared: "#5fb2e0" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function css() { if (document.getElementById(CSS_ID)) return; const l = document.createElement("link"); l.id = CSS_ID; l.rel = "stylesheet"; l.href = CSS_URL; document.head.appendChild(l); }

function tip(v) {
  const parts = [`Tether Seal: ${v.used} of ${v.cap} slots`];
  const spent = v.creatures.filter((c) => c.spentNow).length;
  if (spent) parts.push(`${spent} spent until the scene ends`);
  if (v.lend) parts.push(`wearing ${v.lend.name}'s affinities`);
  if (v.talk) parts.push(`talking to ${v.talk.name}: ${Number(v.talk.filled) || 0}/4`);
  parts.push("Click to open your stock.");
  return parts.join(" · ");
}
const heads = (v, max = 99) => v.creatures.slice(0, max).map((c) => `<i class="tm-hd${R.slotsOf(c) === 2 ? " el" : ""}${c.spentNow ? " sp" : ""}" style="--ac:${ATT_C[c.attitude] ?? "#ccc"}"><img src="${esc(c.img || c.battler || SEAL)}" alt=""></i>`).join("")
  + Array.from({ length: Math.max(0, v.cap - v.used) }, () => '<i class="tm-hd em"></i>').join("");
function plate(actor) {
  css();
  const v = liveView(actor), t = v.talk;
  let open = false; try { open = globalThis.FUCompanion?.api?.tamer?.panelOpenFor?.() === actor.uuid; } catch { /* */ }
  return `<div class="dhud-ritem fu-tm fu-tmg" data-tamer-gauge data-tooltip="${esc(tip(v))}"><span class="tm-chip${open ? " open" : ""}" role="button" tabindex="0" aria-label="Tether Stock: ${v.used} of ${v.cap}. Click to ${open ? "close" : "open"}.">
    <span class="tm-seal"><img src="${SEAL}" alt=""></span><span class="tm-chipn"><small>Stock</small><b>${v.used}/${v.cap}</b></span><span class="tm-heads">${heads(v)}</span>
    ${t ? `<span class="tm-chiptalk" style="--ac:${ATT_C[t.attitude] ?? "#f0ad3e"}"><span class="tm-segs sm" style="--ac:${ATT_C[t.attitude] ?? "#f0ad3e"}">${[0, 1, 2, 3].map((i) => `<i class="${i < (Number(t.filled) || 0) ? "on" : ""}"></i>`).join("")}</span><small>Talks ${Number(t.filled) || 0}/4</small></span>` : ""}</span></div>`;
}
function card(actor) {
  css();
  const v = liveView(actor);
  if (!v.creatures.length) return "";
  return `<span class="fu-tm fu-tmg tm-cheads" data-tamer-gauge data-tooltip="${esc(tip(v))}"><span class="tm-heads">${heads(v, 6)}</span></span>`;
}
const CSS = `
.fu-tmg { display: inline-flex; align-items: center; pointer-events: auto; }
.fu-tmg.tm-cheads { align-self: center; padding-left: 6px; cursor: pointer; }
.fu-tmg.tm-cheads .tm-hd { width: 16px; height: 16px; } .fu-tmg.tm-cheads .tm-hd img { width: 26px; height: 26px; }
`;
async function toggle(actor, kind) {
  try { (await import("./tamer-panel.js")).toggle(actor.uuid, { readOnly: peekReadOnly(actor, kind) }); } catch (e) { console.warn(TAG, "open", e); }
}
export function installGauge() {
  registerClassGauge({
    id: "tamer",
    applies: (actor) => isTamer(actor),
    sig: (actor) => { const v = liveView(actor); return [v.used, v.cap, v.creatures.map((c) => `${c.key}:${c.spentNow ? 1 : 0}:${c.attitude}`), v.talk ? `${v.talk.name}:${v.talk.filled}` : null, v.lend?.key ?? null]; },
    plate, card, css: CSS,
    touches: (diff) => touchesState(diff),
    mount(host, actor, kind) {
      host.querySelectorAll("[data-tamer-gauge]").forEach((el) => {
        el.addEventListener("click", (e) => { e.stopPropagation(); toggle(actor, kind); });
        el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); toggle(actor, kind); } });
      });
    },
  });
}
