// ============================================================================
// Minimap — on screen (D58). The corner minimap (top-right, left of the sidebar), its place-name ribbon, and the
// M area map with the town's streets, the building's floors and table pings. Port of the approved mockup's page
// (binder qa/mockups/minimap-r1/src/page.html: drawMM, drawArea, keys); the drawing itself is minimap-core.js.
//
// Keys (registered only in games whose profile switches the minimap on):  M = area map   Shift+M = small / large / off
// Hidden in battle, events and cutscenes (Hide-the-HUD rows too), while text shows, in the party menu and the pause
// screen; fades when the party walks under it. Publishes its bottom edge for the quest tracker:
//   --fu-minimap-bottom on :root (unset when hidden)  +  Hooks.callAll("fu.minimap.layout", { bottom, visible })
// ============================================================================
import * as Core from "./minimap-core.js";

const MOD = "fabula-ultima-companion";
const SFX = { open: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Book1.ogg",
  close: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Cursor1.ogg",
  ping: "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Bell3.ogg" };
const MM = () => globalThis.FU?.Minimap;
const on = () => !!globalThis.FU?.GameProfile?.feature?.("minimap");
const sfx = (src, volume = 0.5) => { try { foundry.audio.AudioHelper.play({ src, volume, loop: false }, false); } catch { /* decoration */ } };
const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
const size = () => { try { return game.settings.get(MOD, "minimapSize"); } catch { return Core.DEFAULTS.size; } };
const O = () => ({ ...Core.DEFAULTS, ...(globalThis.FU?.GameProfile?.config?.("minimap", {})?.look ?? {}), size: size() === "off" ? "S" : size() });

const CSS = `
#fu-minimap{position:fixed;top:4px;z-index:65;pointer-events:none;transition:opacity .25s;display:none}
#fu-minimap.on{display:block}
#fu-minimap canvas{display:block;cursor:pointer;pointer-events:auto;clip-path:circle(calc(50% - 4px))}
#fu-minimap.thru canvas{pointer-events:none;cursor:default}
#fu-minimap .cap{margin:-2px auto 0;width:max-content;max-width:300px;padding:2px 12px 3px;background:linear-gradient(#f4e6c6,#e6d0a3);border:1.5px solid #7a5a32;border-radius:9px;color:#3b2a1a;font:700 14px/1.15 Cinzel,Georgia,serif;text-align:center;box-shadow:0 2px 6px rgba(30,18,8,.4);pointer-events:none}
#fu-minimap-area{position:fixed;inset:0;z-index:95;display:none;cursor:crosshair}
#fu-minimap-area.on{display:block}
#fu-minimap-area canvas{position:absolute;left:0;top:0;width:100%;height:100%}
@media (prefers-reduced-motion:reduce){#fu-minimap{transition:none}}
`;
const U = { el: null, cv: null, g: null, cap: null, area: null, acv: null, ag: null, AMX: null, open: false, raf: 0, last: 0, bottom: null, m: null };

function ensure() {
  if (U.el) return;
  if (!document.getElementById("fu-minimap-css")) { const s = document.createElement("style"); s.id = "fu-minimap-css"; s.textContent = CSS; document.head.appendChild(s); }
  U.el = document.createElement("div"); U.el.id = "fu-minimap";
  U.cv = document.createElement("canvas"); U.g = U.cv.getContext("2d"); U.cap = document.createElement("div"); U.cap.className = "cap";
  U.el.append(U.cv, U.cap); document.body.appendChild(U.el);
  U.cv.addEventListener("click", () => openArea());
  U.area = document.createElement("div"); U.area.id = "fu-minimap-area"; U.acv = document.createElement("canvas"); U.ag = U.acv.getContext("2d"); U.area.append(U.acv); document.body.appendChild(U.area);
  U.area.addEventListener("click", onAreaClick);
  try { window.oni?.EventSystem?.RowsMedia?.hudSelectors?.add?.("#fu-minimap"); } catch { /* older event system */ }
}

// ── when to hide ─────────────────────────────────────────────────────────────
function busy() {
  if (game.combat?.started) return true;
  try { if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.isRunning?.()) return true; } catch {}
  // The player cannot move (Oni 12-25): hidden for the whole event, never per text box. The walk runtime's lock class is
  // the signal; Flow.state.active (a Map) is read too, for a client whose walk runtime is not running.
  if (document.body.classList.contains("oni-move-locked")) return true;
  const act = window.oni?.EventSystem?.Flow?.state?.active; if (act?.size) for (const a of act.values()) if (a?.locked) return true;
  if (document.body.classList.contains("oni-event-hud-off") || document.body.classList.contains("fud-pm-open") || document.getElementById("fud-party-menu")) return true;
  // No speech-bubble test: a bubble in a free-walk event (or a townsfolk bark) is not a reason to hide; hiding per bubble is the blink.
  if (document.querySelector("#oni-pause-screen.is-shown")) return true;
  return false;
}

// ── corner placement (same right edge as the quest tracker) ──────────────────
function rightEdge() { const sb = document.getElementById("sidebar"); const r = sb?.getBoundingClientRect?.(); return r && r.width > 0 && r.left < window.innerWidth ? Math.round(window.innerWidth - r.left + 12 - 8) : 14 - 8; }
function publish(bottom) {
  if (bottom === U.bottom) return; U.bottom = bottom;
  const root = document.documentElement.style;
  if (bottom == null) root.removeProperty("--fu-minimap-bottom"); else root.setProperty("--fu-minimap-bottom", `${bottom}px`);
  Hooks.callAll("fu.minimap.layout", { bottom, visible: bottom != null });
}

// ── the corner minimap ───────────────────────────────────────────────────────
function drawCorner(m) {
  const o = O(), hide = !m || size() === "off" || (m.map.indoor && o.indoor === "hide") || U.open || busy();
  if (hide) { U.el.classList.remove("on"); publish(null); return; }
  U.el.classList.add("on");
  const Z = Core.TUNE.sizes[o.size] ?? Core.TUNE.sizes.S, box = Z.d + 16;
  if (U.cv.width !== box) { U.cv.width = U.cv.height = box; U.cv.style.width = U.cv.style.height = `${box}px`; }
  U.el.style.right = `${rightEdge()}px`;
  Core.drawMinimap(U.g, m, o, performance.now());
  U.cap.style.display = o.cap ? "block" : "none";
  const capText = m.map.indoor && m.map.floor ? `${m.map.name} · ${m.map.floor}` : m.map.name;
  if (U.cap.textContent !== capText) U.cap.textContent = capText;
  // the party walks under it, or an exit / door sits under it (a street camera pinned to the map edge): fade and let
  // clicks through to the map (walls session 12-25: the east exits sat under the disc). Only the round disc ever takes
  // a click; its square corners and margin never do.
  const r = U.el.getBoundingClientRect(); let under = false;
  if (m.partyOnScreen && canvas?.stage) { const p = canvas.stage.worldTransform.apply(m.partyOnScreen); const M = Core.TUNE.underMargin;
    under = p.x > r.left - M && p.x < r.right + M && p.y - 190 * (canvas.stage.scale.x || 1) < r.bottom + M; }
  if (!under) under = exitUnder(m, r);
  U.el.style.opacity = under ? Core.TUNE.underFade : 1;
  U.el.classList.toggle("thru", under);
  publish(Math.round(r.bottom));
}

// An exit or door tile of this map whose on-screen box meets the minimap's box. A tile covering a large share of the
// map (a scene-wide trigger, not a door or road end) does not count, or the minimap would stay faded everywhere.
function exitUnder(m, r) {
  const st = canvas?.stage, sc = canvas?.scene; if (!st || !sc) return false;
  const T = st.worldTransform, M = 8, big = (m.map.w * m.map.h) * 0.1;
  for (const it of [...(m.map.exits ?? []), ...(m.map.places ?? [])]) {
    const d = sc.tiles?.get(it.id); if (!d || (d.width || 0) * (d.height || 0) > big) continue;
    const a = T.apply({ x: d.x, y: d.y }), b = T.apply({ x: d.x + (d.width || 0), y: d.y + (d.height || 0) });
    if (a.x < r.right + M && b.x > r.left - M && a.y < r.bottom + M && b.y > r.top - M) return true;
  }
  return false;
}

// ── the area map (M) ─────────────────────────────────────────────────────────
function openArea() { if (U.open || !U.m || busy() || typing()) return false; U.open = true; U.area.classList.add("on"); sfx(SFX.open, .45); return true; }
function closeArea() { if (!U.open) return false; U.open = false; U.area.classList.remove("on"); U.AMX = null; sfx(SFX.close, .35); return true; }
function areaScale() { const W = window.innerWidth, H = window.innerHeight, s = Math.min(W / 1920, H / 1080); return { s, ox: (W - 1920 * s) / 2, oy: (H - 1080 * s) / 2, W, H }; }
function drawArea(m) {
  if (!U.open) return; if (!m) { closeArea(); return; }
  const { s, ox, oy, W, H } = areaScale(), dpr = window.devicePixelRatio || 1;
  if (U.acv.width !== Math.round(W * dpr) || U.acv.height !== Math.round(H * dpr)) { U.acv.width = Math.round(W * dpr); U.acv.height = Math.round(H * dpr); }
  const ag = U.ag; ag.setTransform(dpr, 0, 0, dpr, 0, 0); ag.clearRect(0, 0, W, H); ag.fillStyle = "rgba(10,7,4,.7)"; ag.fillRect(0, 0, W, H);
  ag.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
  const P = [130, 60, 1660, 960]; ag.save(); ag.shadowColor = "rgba(0,0,0,.6)"; ag.shadowBlur = 30; ag.fillStyle = "#f2e3c1"; ag.beginPath(); ag.roundRect(...P, 18); ag.fill(); ag.restore();
  ag.lineWidth = 2; ag.strokeStyle = "#7a5a32"; ag.beginPath(); ag.roundRect(P[0] + 8, P[1] + 8, P[2] - 16, P[3] - 16, 12); ag.stroke();
  ag.fillStyle = "#3b2a1a"; ag.font = "700 36px Cinzel, serif"; ag.textAlign = "left"; ag.textBaseline = "alphabetic"; ag.fillText(m.map.name, 180, 122);
  ag.font = "600 15px Signika"; ag.fillStyle = "#7a5a32"; ag.fillText(String(m.map.indoor && m.map.floor ? `${m.map.floor}${m.map.sub ? " · " + m.map.sub : ""}` : m.map.sub || "").toUpperCase(), 182, 146);
  const fl = MM()?.floors?.(), G = MM()?.graph?.(), side = !!(fl || G);
  U.AMX = Core.drawAreaMap(ag, m, O(), side ? [170, 170, 1190, 810] : [170, 170, 1580, 810], performance.now());
  const X0 = 1395, Y0 = 170; let y = Y0 + 4;
  if (G && G.nodes.length) {
    ag.font = "700 20px Cinzel, serif"; ag.fillStyle = "#3b2a1a"; ag.fillText(G.title || "", X0, Y0 + 4);
    ag.save(); ag.translate(X0 - 30, Y0 + 30); ag.strokeStyle = "#a88c62"; ag.lineWidth = 3;
    const at = Object.fromEntries(G.nodes.map((n) => [n.code, n.at]));
    for (const e of G.edges) { ag.setLineDash(e.walked ? [] : [6, 6]); ag.beginPath(); ag.moveTo(...at[e.a]); ag.lineTo(...at[e.b]); ag.stroke(); }
    ag.setLineDash([]);
    for (const n of G.nodes) { const [x, yy] = n.at, cur = n.code === G.here;
      ag.beginPath(); ag.arc(x, yy, cur ? 15 : 11, 0, 7); ag.fillStyle = cur ? "#ffd56e" : n.visited ? "#f6ead0" : "#e4d6b6"; ag.fill(); ag.lineWidth = cur ? 3 : 2; ag.strokeStyle = cur ? "#3b2a1a" : "#7a5a32"; ag.stroke();
      ag.font = `${cur ? 700 : 600} 17px Signika`; ag.fillStyle = n.visited ? "#3b2a1a" : "#6b5a3e"; ag.textAlign = "center";
      const words = n.name.split(" "), ly = yy < 80 ? -42 : 34;
      words.forEach((w, i) => { const tw = ag.measureText(w).width; ag.save(); ag.fillStyle = "#f2e3c1"; ag.fillRect(x - tw / 2 - 3, yy + ly + i * 19 - 15, tw + 6, 19); ag.restore(); ag.fillText(w, x, yy + ly + i * 19); }); }
    ag.restore(); ag.textAlign = "left"; y = Y0 + 470;
  }
  if (fl) { ag.font = "700 22px Cinzel, serif"; ag.fillStyle = "#3b2a1a"; ag.fillText(fl.building, X0, y); y += 14;
    for (const f of fl.list) { y += 38; ag.fillStyle = f.here ? "#ffd56e" : "rgba(122,90,50,.12)"; ag.beginPath(); ag.roundRect(X0, y - 25, 320, 34, 6); ag.fill();
      ag.font = "700 18px Signika"; ag.fillStyle = f.been ? "#3b2a1a" : "#7d7263"; ag.fillText(`${f.f}  ${f.been ? f.label : "Not visited"}${f.here ? "  ← you" : ""}`, X0 + 12, y - 2); }
    y += 50; }
  ag.font = "400 17px Signika"; ag.fillStyle = "#6b5232";
  for (const t of ["Click the map to ping it for everyone.", "M or Esc to close."]) { ag.fillText(t, side ? X0 : 180, side ? y : 1000); if (side) y += 24; else break; }
}
function onAreaClick(e) {
  if (!U.AMX) return closeArea();
  const { s, ox, oy } = areaScale(), sx = (e.clientX - ox) / s, sy = (e.clientY - oy) / s;
  if (!U.AMX.inside(sx, sy)) return closeArea();
  const [x, y] = U.AMX.toMap(sx, sy); MM()?.ping?.(x, y);
}

// ── loop ─────────────────────────────────────────────────────────────────────
function frame(now) {
  U.raf = requestAnimationFrame(frame);
  if (now - U.last < 33) return; U.last = now; // ~30 fps is plenty for a map
  try { const m = MM()?.enabled ? MM().model() : null; U.m = m; drawCorner(m); drawArea(m); }
  catch (e) { console.error("[FU Minimap]", e); }
}

// ── keys + settings (only in games that use the minimap) ─────────────────────
Hooks.once("init", () => {
  if (!on()) return;
  game.settings.register(MOD, "minimapSize", { name: "Minimap size", hint: "Small, large or hidden (Shift+M).", scope: "client", config: true, type: String,
    choices: { S: "Small", L: "Large", off: "Hidden" }, default: Core.DEFAULTS.size, onChange: () => publish(U.bottom) });
  game.keybindings.register(MOD, "minimapArea", { name: "Area map", hint: "Open or close the map of this area.", editable: [{ key: "KeyM" }],
    onDown: () => { if (!MM()?.enabled || typing()) return false; return U.open ? closeArea() : openArea(); } });
  game.keybindings.register(MOD, "minimapCycle", { name: "Minimap size", hint: "Small, large, hidden.", editable: [{ key: "KeyM", modifiers: ["Shift"] }],
    onDown: () => { if (!MM()?.enabled || typing()) return false; const next = { S: "L", L: "off", off: "S" }[size()] ?? "S"; game.settings.set(MOD, "minimapSize", next);
      ui.notifications?.info?.(`Minimap: ${{ S: "small", L: "large", off: "hidden" }[next]}`); return true; } });
});
Hooks.once("ready", () => {
  if (!on()) return;
  ensure();
  addEventListener("keydown", (e) => { if (e.key === "Escape" && U.open) { e.stopPropagation(); e.preventDefault(); closeArea(); } }, true);
  Hooks.on("fu.minimap.ping", (p) => { if (p.sceneId === canvas.scene?.id) sfx(SFX.ping, .5); });
  Hooks.on("canvasReady", () => { if (U.open) closeArea(); });
  U.raf = requestAnimationFrame(frame);
});
