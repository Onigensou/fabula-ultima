/**
 * Beyond Death (Reaper Heroic): a bloodied red screen edge that beats like a heart, on the Reaper's OWN player's screen
 * only, while their character carries the "Beyond Death" status (approved mockup round 2, artifact a1a16b00).
 * Everyone else sees only the token's status. The GM never gets it (they own every actor).
 */
const ID = "fu-reaper-beyond-edge";
const NAME = "beyond death";

function myReapers() {
  if (game.user?.isGM) return [];
  const out = new Set();
  if (game.user?.character) out.add(game.user.character);
  for (const t of canvas?.tokens?.placeables ?? []) { const a = t.actor; if (a?.isOwner && a.hasPlayerOwner) out.add(a); }
  return [...out];
}
const inState = (a) => !!a?.effects?.some((e) => !e.disabled && String(e.name ?? "").trim().toLowerCase() === NAME);

function ensureStyle() {
  if (document.getElementById(ID + "-style")) return;
  const s = document.createElement("style"); s.id = ID + "-style";
  s.textContent = `#${ID}{position:fixed;inset:0;pointer-events:none;z-index:9990;opacity:0;transition:opacity .5s ease;
    background:radial-gradient(ellipse at center,rgba(120,0,16,0) 52%,rgba(120,0,16,.28) 72%,rgba(90,0,10,.82) 100%);}
  #${ID}.on{opacity:1;animation:${ID}-beat .95s infinite;}
  @keyframes ${ID}-beat{0%,100%{filter:brightness(1)}12%{filter:brightness(1.35)}24%{filter:brightness(1)}36%{filter:brightness(1.2)}48%{filter:brightness(1)}}`;
  document.head.appendChild(s);
}
function refresh() {
  try {
    const on = myReapers().some(inState);
    let el = document.getElementById(ID);
    if (!on) { if (el) { el.classList.remove("on"); setTimeout(() => { if (!el.classList.contains("on")) el.remove(); }, 600); } return; }
    ensureStyle();
    if (!el) { el = document.createElement("div"); el.id = ID; document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("on")); }
    else el.classList.add("on");
  } catch (e) { console.warn("[FU Reaper] edge refresh failed", e); }
}
Hooks.once("ready", refresh);
for (const h of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect", "canvasReady"]) Hooks.on(h, () => refresh());
