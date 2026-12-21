/**
 * Mutant — the Party Menu class page: Therioform look (user 2026-12-21: "like the Pilot's vehicle, a Therioform sprite
 * with an entry point to wire art in; the current form overlays stay the fallback").
 *  - Pick art: the character's own therioform sprite (actor.flags[NS].tfaFormLook = { img, size }, tfa-flags.js). While
 *    any form is active it stands in for the battler (tfa-layers.js); blank = the form overlays (wings, claws, glows...).
 *  - The template the art follows: the battler itself (same facing, feet at the bottom edge, size % of its height).
 * Code entry point: FUCompanion.api.mutant.setTherioformLook(actor, { img, size }) / .therioformLook(actor).
 */
import { registerClassPage } from "../shared/class-pages.js";
import { NS, FLAG_FORM_LOOK, FORMS, formsOf, formLookOf } from "./tfa-flags.js";

const isMutant = (actor) => actor?.type === "character" && !!actor.items?.some?.((i) => i.name === "Theriomorphosis");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const known = (actor) => FORMS.filter((f) => actor.items.some((i) => i.name.toLowerCase() === f));

export async function setTherioformLook(actor, { img = "", size = 100 } = {}) {
  if (!actor?.isOwner) return false;
  const s = Math.max(40, Math.min(250, Math.round(Number(size) || 100)));
  if (!String(img).trim()) await actor.unsetFlag(NS, FLAG_FORM_LOOK);
  else await actor.setFlag(NS, FLAG_FORM_LOOK, { img: String(img).trim(), size: s });
  return true;
}

function lookLeft(api) {
  const a = api.actor, look = formLookOf(a), battler = a.prototypeToken?.texture?.src || a.img || "";
  const art = look.img
    ? `<img class="mu-art" src="${api.esc(look.img)}" alt="" style="height:${Math.min(100, look.size * .8)}%">`
    : `<img class="mu-art tpl" src="${api.esc(battler)}" alt=""><span class="mu-tag">Template: your battler</span>`;
  return `<div class="fu-cls-mu"><div class="mu-h">Therioform look</div><div class="mu-stage">${art}</div>
    <div class="mu-row"><button type="button" class="mu-b" data-action="mu-pick" ${a.isOwner ? "" : "disabled"}>${look.img ? "Change art" : "Pick art"}</button>
    ${look.img ? `<button type="button" class="mu-b" data-action="mu-clear" ${a.isOwner ? "" : "disabled"}>Use form overlays</button>` : ""}</div>
    ${look.img ? `<label class="mu-size">Size <input type="range" min="40" max="250" step="5" value="${look.size}" data-mu-size ${a.isOwner ? "" : "disabled"}><b>${look.size}%</b></label>` : ""}</div>`;
}
function lookRight(api) {
  const a = api.actor, look = formLookOf(a), live = formsOf(a), have = known(a);
  const chips = have.length ? have.map((f) => `<span class="mu-chip${live.includes(f) ? " on" : ""}">${cap(f)}</span>`).join("") : `<span class="mut">No therioforms learned yet.</span>`;
  return `<div class="fu-cls-mu"><div class="mu-h">${look.img ? "Your art is in" : "Form overlays"}</div>
    <p>${look.img ? "While any form is active, this art takes your battler's place in battle." : "While a form is active, its look is drawn on your battler: wings, claws, scales, glows."}</p>
    <p class="mut">Draw the art facing the same way as your battler, with the feet on the bottom edge. Size 100% = your battler's height.</p>
    <div class="mu-h sm">Your therioforms</div><div class="mu-chips">${chips}</div>
    ${live.length ? `<p class="mut">Highlighted = active now.</p>` : ""}</div>`;
}

function pick(api) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return;
  const cur = formLookOf(api.actor);
  new FP({ type: "image", current: cur.img, callback: async (path) => {
    await setTherioformLook(api.actor, { img: path, size: cur.img ? cur.size : 100 });
    api.toast("Therioform look saved"); api.render();
  } }).render(true);
}

const CSS = `
.fu-cls-mu { display: grid; gap: 8px; }
.fu-cls-mu .mu-h { font: 800 14px var(--pm-ui, Inter, sans-serif); }
.fu-cls-mu .mu-h.sm { font-size: 12px; margin-top: 6px; }
.fu-cls-mu .mu-stage { position: relative; height: 220px; display: flex; align-items: flex-end; justify-content: center; border-radius: 10px;
  background: radial-gradient(ellipse at 50% 92%, rgba(80,60,40,.25) 0 18%, transparent 19%), rgba(255,255,255,.35); border: 2px dashed rgba(122,106,85,.45); }
.fu-cls-mu .mu-art { max-width: 90%; max-height: 92%; border: 0 !important; background: none !important; box-shadow: none !important; margin-bottom: 4px; image-rendering: pixelated; object-fit: contain; }
.fu-cls-mu .mu-art.tpl { height: 80%; opacity: .35; filter: grayscale(1); }
.fu-cls-mu .mu-tag { position: absolute; top: 8px; left: 10px; font: 700 11px Inter, sans-serif; color: #6a5d4c; }
.fu-cls-mu .mu-row { display: flex; gap: 6px; }
.fu-cls-mu .mu-b { flex: 1; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(122,106,85,.5); background: rgba(255,255,255,.5); font-weight: 700; }
.fu-cls-mu .mu-b:hover:not([disabled]) { box-shadow: 0 0 0 2px #c99a3c; }
.fu-cls-mu .mu-b:active:not([disabled]) { transform: scale(1.06,.92); }
.fu-cls-mu .mu-size { display: flex; align-items: center; gap: 8px; font-weight: 700; } .fu-cls-mu .mu-size input { flex: 1; }
.fu-cls-mu .mu-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.fu-cls-mu .mu-chip { padding: 3px 9px; border-radius: 999px; background: rgba(255,255,255,.45); border: 1px solid rgba(122,106,85,.35); font: 700 12px Inter, sans-serif; }
.fu-cls-mu .mu-chip.on { background: linear-gradient(#cfe9a6, #8fc35a); border-color: #6c9a3a; }
.fu-cls-mu .mut { opacity: .7; font-size: 12px; }
`;

registerClassPage({
  id: "mutant",
  label: "Mutant",
  css: CSS,
  applies: isMutant,
  tabs: () => [{ id: "look", label: "Therioform" }],
  left: lookLeft,
  right: lookRight,
  async click(api, action) {
    if (action === "mu-pick") { api.play?.(api.SND?.move); pick(api); return; }
    if (action === "mu-clear") { await setTherioformLook(api.actor, { img: "" }); api.toast("Back to the form overlays"); api.render(); }
  },
  mount(api) {
    const el = api.root()?.querySelector?.("[data-mu-size]");
    if (!el || el.__mu) return;
    el.__mu = true;
    el.addEventListener("input", () => { const b = el.parentElement?.querySelector("b"); if (b) b.textContent = el.value + "%"; });
    el.addEventListener("change", async () => { const cur = formLookOf(api.actor); if (!cur.img) return; await setTherioformLook(api.actor, { img: cur.img, size: el.value }); api.render(); });
  },
});

// loaded by director-boot.js on ready (dynamic import), so attach now
{
  const api = globalThis.FUCompanion?.api;
  if (api) api.mutant = { ...(api.mutant ?? {}), setTherioformLook, therioformLook: formLookOf,
    openClassPage: (actor) => api.partyMenu?.open?.({ view: "class", actorId: actor?.id }) };
}
