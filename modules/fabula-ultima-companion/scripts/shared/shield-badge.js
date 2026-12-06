// scripts/shared/shield-badge.js
//
// One look for a Shield (temp HP: system.props.shield_value / shield_type)
// everywhere it shows: the heraldic badge with its number (steel blue) that
// leads a monster's name row, and the shield segment on an HP bar right after
// the green fill. A shield is plain temporary HP in this game: it soaks every
// damage type (skill-effects.js: "shield_type is cosmetic"), so there is ONE
// look, no physical / magical colour (user 12-06, mockup r1).
//
// 12-05 live: Hina's Shield 10 (Brief Respite) was invisible to players: the
// party HUDs never read shield_value. Used by battle-director/npc-status-strip.js
// (monsters), battle-director/director-player-hud.js (plate + compact cards) and
// dungeon-pathing-system/dp-status-hud.js (exploring: camp Mending and food grant
// shields too).
//
// Classic script (the dungeon HUD is not a module): globalThis.FUShieldBadge.
// Pure parts tested by shield-badge.test.mjs through node:vm.

(() => {
  const SVG = `<svg viewBox="0 0 24 28" aria-hidden="true">`
    + `<path d="M12 1.5 2.5 4.6v8.3c0 6 4.1 10.6 9.5 13.6 5.4-3 9.5-7.6 9.5-13.6V4.6z" style="fill:var(--sh-rim)"/>`
    + `<path d="M12 3.6 4.4 6.1v6.8c0 4.9 3.3 8.7 7.6 11.2 4.3-2.5 7.6-6.3 7.6-11.2V6.1z" style="fill:var(--sh-bot)"/>`
    + `<path d="M12 3.6 4.4 6.1v6.8c0 4.9 3.3 8.7 7.6 11.2V3.6z" style="fill:var(--sh-top)" opacity=".55"/>`
    + `<path d="M12 3.6 4.4 6.1v6.8c0 1.6.4 3.1 1 4.4C8 9.5 12 7 19.6 6.1z" fill="#fff" opacity=".18"/></svg>`;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /** { v } for a positive shield, else null. Takes an actor or its props. */
  function read(actorOrProps) {
    const p = actorOrProps?.system?.props ?? actorOrProps ?? {};
    const v = Math.round(Number(p.shield_value) || 0);
    return v > 0 ? { v } : null;
  }

  /** The tooltip (status-tip markup, same as the monster badge). */
  function tipHTML(s) {
    return `<div class="fu-st-tip t-buff"><div class="th fold"><div><strong>Shield ${s.v}</strong><small>Temporary HP</small></div></div>`
      + `<div class="tb"><div class="desc">Takes damage before Hit Points do.</div></div></div>`;
  }

  /** Badge markup, or "" with no shield. `cls` = the caller's class (its size/colour rules). */
  function html(actorOrProps, { cls = "fu-shb", tipDir = "UP" } = {}) {
    const s = read(actorOrProps);
    if (!s) return "";
    return `<span class="${cls}" data-st="shield" data-tooltip="${esc(tipHTML(s))}" data-tooltip-direction="${tipDir}">${SVG}<b>${s.v}</b></span>`;
  }

  /**
   * How an HP bar whose scale is `full` (Max HP) draws HP + shield. Percent numbers:
   * `fill` = the green fill's width, `seg` = the white segment (null with no shield).
   * The segment always shows while there is a shield, even at full HP (user, mockup r3).
   * When HP + shield would run past the bar's end:
   *   "squeeze" (default): the bar's scale grows to HP + shield, so the green shrinks
   *              a little and the segment fits at the end (the MOBA convention);
   *   "cover":   the scale stays Max HP and the segment covers the last stretch of the green.
   */
  function barLayout({ hp, shield, full, fit = "squeeze" } = {}) {
    const f = Number(full), h = Math.max(0, Number(hp) || 0), s = Math.max(0, Number(shield) || 0);
    if (!(f > 0)) return { fill: 0, seg: null };
    const pct = (x) => +(x * 100).toFixed(4);
    const hc = Math.min(h, f);
    if (s <= 0) return { fill: pct(hc / f), seg: null };
    if (hc + s <= f) return { fill: pct(hc / f), seg: { left: pct(hc / f), width: pct(s / f) } };
    if (fit === "cover") {
      const left = Math.max(0, f - s) / f;
      return { fill: pct(hc / f), seg: { left: pct(left), width: pct(1 - left) } };
    }
    const scale = hc + s;
    return { fill: pct(hc / scale), seg: { left: pct(hc / scale), width: pct(s / scale) } };
  }

  // Shared rules for the generic badge (`fu-shb`) and the bar segment (`fu-shseg`).
  const CSS = `
.fu-shb { position: relative; display: inline-block; flex: none; width: 18px; height: 21px; vertical-align: middle; pointer-events: auto;
  --sh-rim: #dfe8f7; --sh-top: #6d86c4; --sh-bot: #2d3f78; filter: drop-shadow(0 1px 2px rgba(0,0,0,.6)); }
.fu-shb svg { display: block; width: 100%; height: 100%; }
.fu-shb b { position: absolute; left: 0; right: 0; top: 18%; text-align: center; font: 800 10px/12px "Signika", sans-serif; color: #ffffff !important;
  -webkit-text-stroke: 0; text-shadow: 0 1px 1px rgba(8,6,20,.95), 0 0 3px rgba(8,6,20,.8); pointer-events: none; }
.fu-shb.is-pop { animation: fuShbPop .5s ease-out; }
@keyframes fuShbPop { 0% { transform: scale(1.35); } 100% { transform: scale(1); } }
/* White with a distinct dark border on every side and a shimmer (mockup r2-r4): it is the
   shield's own stretch of the bar that stands out, not the whole bar. */
.fu-shseg { position: absolute; top: 0; bottom: 0; left: 0; width: 0; display: none; z-index: 1; pointer-events: none; overflow: hidden;
  background: var(--shseg-bg, linear-gradient(to bottom, #ffffff 0%, #eef1f5 50%, #c9d0da 100%));
  box-shadow: inset 0 0 0 var(--shseg-bw, 1.5px) var(--shseg-edge, #2b3446); border-radius: 2px;
  transition: left 240ms ease, width 240ms ease; }
.fu-shseg.is-on { display: block; }
.fu-shseg::after { content: ""; position: absolute; top: 0; bottom: 0; left: -60%; width: 50%; display: var(--shseg-shimmer, block);
  background: linear-gradient(100deg, transparent, rgba(255,255,255,.75), transparent); animation: fuShsegShine 2.4s ease-in-out infinite; }
@keyframes fuShsegShine { 0% { left: -60%; } 60%, 100% { left: 120%; } }
@media (prefers-reduced-motion: reduce) { .fu-shseg::after { animation: none; display: none; } }
`;

  const STYLE_ID = "fu-shield-badge-styles";
  function ensureStyles() {
    if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /**
   * Paint a `.fu-shseg` element for this actor on a bar of scale `full`.
   * Returns the layout: the caller sets its green fill to `fill`% (it shrinks under "squeeze").
   */
  function paintSegment(el, actorOrProps, { hp, full, fit } = {}) {
    const s = read(actorOrProps);
    const lay = barLayout({ hp, shield: s ? s.v : 0, full, fit });
    if (!el) return lay;
    el.classList.toggle("is-on", !!lay.seg);
    if (lay.seg) {
      el.style.left = `${lay.seg.left}%`;
      el.style.width = `${lay.seg.width}%`;
    }
    return lay;
  }

  /** Replace a badge host's content; a new or changed number pops. */
  function paintBadge(host, actorOrProps, opts = {}) {
    if (!host) return;
    const s = read(actorOrProps);
    const key = s ? String(s.v) : "";
    if (host.dataset.sh === key) return;
    const was = host.dataset.sh;
    host.dataset.sh = key;
    host.innerHTML = s ? html(actorOrProps, opts) : "";
    host.classList.toggle("is-empty", !s);
    if (s && was !== undefined) host.firstElementChild?.classList.add("is-pop");
  }

  globalThis.FUShieldBadge = { SVG, read, html, tipHTML, barLayout, paintSegment, paintBadge, ensureStyles, CSS };
})();
