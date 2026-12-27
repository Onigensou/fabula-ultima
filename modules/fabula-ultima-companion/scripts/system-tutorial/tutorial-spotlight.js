// ============================================================================
// System Tutorial — spotlight: a glowing, shimmering outline around the HUD
// element a tutorial card is talking about.
//
// Rule (Oni, playtest 12-27): the first time a tutorial introduces a HUD
// element, that element is outlined while the card is up. The card's dim gets a
// hole over the element (so it reads at full brightness) and a gold ring with a
// light running around it sits on top. Nothing is added to or moved inside the
// element itself: no layout shift, and the HUD's own code never sees it.
//
//   Tutorial def / page field:  spotlight: "objective-clock"            a registered HUD id
//                                spotlight: ".some-hud .css-selector"    any CSS selector
//                                spotlight: ["hp", "mp"]                 several at once
//   A page's own `spotlight` wins over the card's (a page may set null = none).
//
//   registerSpotlightTarget(id, selector | () => Element | Element[])
//   resolveSpotlight(spec) → Element[]   (visible ones only)
//
// The ring follows the element every frame while the card is open (HUD panels
// slide in, resize with the HUD scale), and goes with the card. Every client
// draws its own: tutorials open on each screen from the same registered def.
// prefers-reduced-motion: a still glow, no pulse, no running light.
// ============================================================================

const STYLE_ID = "fu-tut-spot-style";
const PAD = 6;            // px of air between the element and the ring
const RADIUS = 10;

/** Known HUD pieces, by a stable id (tutorial text never carries raw selectors). */
const TARGETS = new Map(Object.entries({
  // clock-system/clock-ui-bar.js: one bar per clock, top right
  "objective-clock": ".oni-clock",
  // battle-director/director-player-hud.js: party cards bottom left (.dhud-root), the acting
  // character's plate bottom right (.dhud-plate-root: Take Turn handle, HP / MP / ZP, DEF)
  "party-cards": ".dhud-root .dhud-card",
  "plate": ".dhud-plate-root .dhud-unit",
  "take-turn": ".dhud-plate-root .dhud-take",
  "hp": ".dhud-plate-root .dhud-res.hp, .dhud-root .dhud-card .dhud-hpnum",
  "mp": ".dhud-plate-root .dhud-res.mp, .dhud-root .dhud-card .dhud-hpline .mp",
  "defense": ".dhud-plate-root .dhud-def",
  // battle-director/reaction-deck.js: the Reactions / Spent card piles beside the plate
  "reaction-piles": ".rxd-pile",
  // check-requester/cr-contest-hud.js: the Contest window (both cards, their dice, the Fabula Point pill)
  "contest-sides": "#oni-ct-root .cp",
  "contest-attributes": "#oni-ct-root .cp .attrs",
  "contest-points": "#oni-ct-root .cp .res:not(.none)",
}));

export function registerSpotlightTarget(id, target) {
  if (!id || !target) return;
  TARGETS.set(String(id), target);
}

const isShown = (el) => {
  if (!el?.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
};

/** The visible elements a spotlight spec points at. */
export function resolveSpotlight(spec) {
  const out = [];
  for (const one of [spec].flat(Infinity)) {
    if (!one) continue;
    let t = typeof one === "string" ? (TARGETS.get(one) ?? one) : one;
    let els = [];
    try {
      if (typeof t === "function") els = [t()].flat().filter(Boolean);
      else if (typeof t === "string") els = [...document.querySelectorAll(t)];
      else if (t instanceof Element) els = [t];
    } catch { els = []; }   // a bad selector draws nothing, never throws into the card
    for (const el of els) if (!out.includes(el) && isShown(el)) out.push(el);
  }
  return out;
}

/** The spotlight a page asks for: its own field, else the card's. */
export const spotlightFor = (cardSpec, page) => (page && Object.prototype.hasOwnProperty.call(page, "spotlight") ? page.spotlight : cardSpec) ?? null;

/** Pure: the hole/ring rectangle for an element's client rect (padded, clamped to the screen). */
export function ringRect(r, vw, vh, pad = PAD) {
  const x = Math.max(2, r.left - pad), y = Math.max(2, r.top - pad);
  const w = Math.min(vw - 2, r.right + pad) - x, h = Math.min(vh - 2, r.bottom + pad) - y;
  return { x: Math.round(x), y: Math.round(y), w: Math.max(0, Math.round(w)), h: Math.max(0, Math.round(h)) };
}

/** An element's box plus its direct children's (a clock's name tab overhangs its panel).
 *  Only what shows: the Contest card keeps an invisible WIN! stamp above itself. */
function outerRect(el) {
  const r = el.getBoundingClientRect();
  let { left, top, right, bottom } = r;
  for (const c of el.children) {
    if (!isShown(c)) continue;
    const q = c.getBoundingClientRect();
    left = Math.min(left, q.left); top = Math.min(top, q.top); right = Math.max(right, q.right); bottom = Math.max(bottom, q.bottom);
  }
  return { left, top, right, bottom };
}

// ── The overlay inside a tutorial veil ───────────────────────────────────────

/**
 * Attach a spotlight layer to a veil. Returns { set(spec), stop() }.
 * With a spec the veil's own flat dim is swapped for an SVG dim with holes.
 */
export function attachSpotlight(veil, dim = "rgba(8,6,4,.74)") {
  ensureStyle();
  const NS = "http://www.w3.org/2000/svg";
  const maskId = `fu-tut-spot-mask-${Math.random().toString(36).slice(2, 8)}`;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "fu-tut-spot-dim");
  svg.innerHTML = `<defs><mask id="${maskId}"><rect x="0" y="0" width="100%" height="100%" fill="white"/><g class="holes"></g></mask></defs>
    <rect x="0" y="0" width="100%" height="100%" fill="${dim}" mask="url(#${maskId})"/>`;
  const holes = svg.querySelector(".holes");
  const rings = document.createElement("div");
  rings.className = "fu-tut-spot-rings";
  let spec = null, raf = 0, sig = "";

  const draw = () => {
    raf = 0;
    if (!veil.isConnected || !spec) return;
    const vw = innerWidth, vh = innerHeight;
    const rects = resolveSpotlight(spec).map((el) => ringRect(outerRect(el), vw, vh)).filter((r) => r.w > 0 && r.h > 0);
    const now = rects.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join(";");
    if (now !== sig) {
      sig = now;
      holes.innerHTML = rects.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${RADIUS}" fill="black"/>`).join("");
      while (rings.children.length > rects.length) rings.lastChild.remove();
      while (rings.children.length < rects.length) { const d = document.createElement("div"); d.className = "fu-tut-spot"; rings.appendChild(d); }
      rects.forEach((r, i) => Object.assign(rings.children[i].style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }));
    }
    raf = requestAnimationFrame(draw);
  };

  return {
    set(next) {
      spec = next && [next].flat(Infinity).some(Boolean) ? next : null;
      sig = "";
      if (!spec) {
        veil.classList.remove("fu-tut-has-spot");
        svg.remove(); rings.remove(); holes.innerHTML = ""; rings.replaceChildren();
        if (raf) cancelAnimationFrame(raf); raf = 0;
        return;
      }
      veil.classList.add("fu-tut-has-spot");
      if (!svg.isConnected) veil.prepend(svg);
      if (!rings.isConnected) veil.appendChild(rings);
      if (!raf) raf = requestAnimationFrame(draw);
    },
    stop() { spec = null; if (raf) cancelAnimationFrame(raf); raf = 0; },
  };
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
@property --fu-spot-a { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
.fu-tut-has-spot { background: transparent !important; }
.fu-tut-spot-dim { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 0; }
.fu-tut-has-spot > .tut { position: relative; z-index: 2; }
.fu-tut-spot-rings { position: fixed; inset: 0; pointer-events: none; z-index: 1; }
.fu-tut-spot { position: fixed; border-radius: ${RADIUS}px; pointer-events: none; box-sizing: border-box;
  border: 2px solid rgba(255,215,106,.95);
  box-shadow: 0 0 0 1px rgba(90,60,10,.55), 0 0 12px 3px rgba(255,205,90,.75), 0 0 30px 8px rgba(255,180,60,.35), inset 0 0 14px 2px rgba(255,215,106,.35);
  animation: fu-tut-spot-pulse 1.6s ease-in-out infinite; }
.fu-tut-spot::before { content: ""; position: absolute; inset: -2px; border-radius: inherit; padding: 3px;
  background: conic-gradient(from var(--fu-spot-a), transparent 0deg, transparent 250deg, rgba(255,250,225,.0) 270deg, rgba(255,250,225,1) 320deg, rgba(255,236,170,.0) 360deg);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  animation: fu-tut-spot-run 2.4s linear infinite; }
@keyframes fu-tut-spot-pulse {
  0%, 100% { box-shadow: 0 0 0 1px rgba(90,60,10,.55), 0 0 10px 2px rgba(255,205,90,.6), 0 0 24px 6px rgba(255,180,60,.25), inset 0 0 12px 2px rgba(255,215,106,.3); }
  50% { box-shadow: 0 0 0 1px rgba(90,60,10,.55), 0 0 16px 5px rgba(255,215,106,.95), 0 0 40px 12px rgba(255,180,60,.45), inset 0 0 18px 3px rgba(255,215,106,.45); } }
@keyframes fu-tut-spot-run { to { --fu-spot-a: 360deg; } }
@media (prefers-reduced-motion: reduce) {
  .fu-tut-spot { animation: none; }
  .fu-tut-spot::before { animation: none; display: none; }
}`;
  document.head.appendChild(st);
}

/** The registered HUD ids (tests, tooling). */
export const spotlightIds = () => [...TARGETS.keys()];
