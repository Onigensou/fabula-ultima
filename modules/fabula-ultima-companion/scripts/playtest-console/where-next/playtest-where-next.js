// ============================================================================
// Playtest Console v1.1 · "Where Next?" (lane WN) — GM tab + console handle
// ----------------------------------------------------------------------------
// Mystery of Mistilteinn GM only, through window.oni.Playtest (CONTRACT.md).
// Read-only: it never writes game state, never sends anything to players and
// needs no playtest mode. The answer comes from where-next-core.js (the same
// core Claude's CLI runs: binder tech/where-next/where-next.mjs) over:
//   - the progress map  worlds/<world>/content/where-next.json
//                       (binder tech/where-next/progress-map.json, copied in)
//   - the live state    the party sheet (switches, variables, event memory,
//                       clock, quests) and every scene's event tiles / NPCs
//   - the game's rules  EventSystem.Logic + FU.Time.core / calendar / routines
// Travel stays the console's own Travel tab (no route-finding here).
//
// GM console handle: window.oni.PlaytestWhereNext = { snapshot(), analyze(), text({ full }), refresh() }
// (snapshot() is plain JSON: the CLI's --port mode asks for it through the test bridge).
// ============================================================================
import * as Core from "./where-next-core.js";
import { SWITCH_LABELS } from "../story/story-data.js";   // PT-E's plain switch names

const TAG = "[ONI][Playtest][WhereNext]";
const PROFILE = "mistilteinn";
const TAB = "wherenext";
const profileId = () => globalThis.FU?.GameProfile?.id?.() ?? "dragonslayer";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

Hooks.once("ready", () => {
  if (profileId() !== PROFILE || game.user?.isGM !== true) return;
  if (window.oni?.Playtest) install(window.oni.Playtest);
  else Hooks.once("oniPlaytestReady", install);
});

const S = { map: null, mapError: null, result: null, text: "", at: 0, stale: true, busy: null, full: false };

async function loadMap() {
  if (S.map) return S.map;
  const url = `worlds/${game.world.id}/content/where-next.json`;
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    S.map = await r.json();
    S.mapError = null;
  } catch (e) {
    S.mapError = `No progress map at ${url} (${e.message}). Copy the binder's tech/where-next/progress-map.json there.`;
    S.map = null;
  }
  return S.map;
}

/** The live state as the core's plain snapshot (read only; party sheet + every scene's event tiles / tokens). */
export function liveSnapshot() {
  const pa = window.oni?.GameState?.partyActor?.();
  if (!pa) throw new Error("no party actor (GameState)");
  const party = { system: { props: pa.system?.props ?? {} }, flags: pa.flags ?? {} };
  const plain = (d) => ({ _id: d.id, name: d.name ?? "", hidden: d.hidden === true, flags: { "oni-event-system": d.flags?.["oni-event-system"], "fabula-ultima-companion": d.flags?.["fabula-ultima-companion"] } });
  const scenes = game.scenes.contents.map((s) => ({
    _id: s.id, name: s.name, flags: { "fabula-ultima-companion": { locationCode: s.flags?.["fabula-ultima-companion"]?.locationCode ?? null } },
    tiles: s.tiles.contents.filter((t) => t.flags?.["oni-event-system"]?.eventRows).map(plain),
    tokens: s.tokens.contents.filter((t) => t.flags?.["oni-event-system"]?.eventRows).map(plain),
  }));
  const snap = Core.snapshotFromDocs({ party, scenes, activeSceneId: canvas?.scene?.id ?? game.scenes.active?.id ?? null, label: `live game (${game.world.title ?? game.world.id})` });
  return JSON.parse(JSON.stringify(snap));
}

function deps() {
  const Logic = window.oni?.EventSystem?.Logic;
  const T = globalThis.FU?.Time;
  if (!Logic?.evalCondition) throw new Error("EventSystem.Logic is not loaded");
  if (!T?.core) throw new Error("FU.Time is not loaded");
  return { Logic, Time: T.core, calendar: T.calendar ?? {}, routines: T.routines ?? [] };
}

async function compute() {
  if (S.busy) return S.busy;
  S.busy = (async () => {
    try {
      const map = await loadMap();
      if (!map) return null;
      await new Promise((r) => setTimeout(r, 0));   // let the "Working…" line draw first
      const t0 = performance.now();
      const snap = liveSnapshot();
      S.result = Core.analyze({ map, snapshot: snap, deps: deps() });
      S.text = Core.formatText(S.result, map, { full: false });
      S.at = Date.now();
      S.stale = false;
      console.info(TAG, `answered in ${Math.round(performance.now() - t0)} ms`);
      return S.result;
    } catch (e) {
      console.error(TAG, e);
      S.mapError = `Where Next? failed: ${e.message}`;
      return null;
    } finally { S.busy = null; }
  })();
  return S.busy;
}

async function copyText(text) {
  try {
    if (game.clipboard?.copyPlainText) { await game.clipboard.copyPlainText(text); return true; }
    await navigator.clipboard.writeText(text); return true;
  } catch (e) {
    console.warn(TAG, "clipboard refused", e);
    new Dialog({ title: "Where Next? · current progress", content: `<textarea style="width:100%;height:320px;font:11px monospace">${esc(text)}</textarea>`, buttons: { ok: { label: "Close" } } }).render(true);
    return false;
  }
}

// ── drawing ─────────────────────────────────────────────────────────────────
const STATUS_CLS = { available: "", later: "pt-muted", completed: "pt-muted", missed: "pt-muted", blocked: "pt-warn" };
const placeOf = (b) => {
  const m = S.map?.places ?? {};
  if (b.where?.kind === "token") return b.where.code ? (m[b.where.code] ?? b.where.scene) : b.where.scene;
  return b.place ? (m[b.place] ?? b.place) : (b.where?.scene ?? "");
};
const plainLabel = (u) => (u.kind === "switch" && SWITCH_LABELS.get(u.name) ? ` <span class="pt-muted">(${esc(SWITCH_LABELS.get(u.name))})</span>` : "");
const unmetList = (b, n = 6) => (b.unmet?.length ? `<ul class="pt-list wn-unmet">${b.unmet.slice(0, n).map((u) => `<li><span class="grow" title="${esc(Core.unmetText(u))}">${esc(Core.unmetText(u))}${plainLabel(u)}</span></li>`).join("")}</ul>` : "");

function render(el, ctx) {
  const PT = ctx.PT;
  if (!el.querySelector("style.wn-style")) {
    const st = document.createElement("style"); st.className = "wn-style";
    st.textContent = `.wn-rec{border-left:3px solid #6ea8fe;padding-left:6px;margin:4px 0}.wn-unmet{margin:2px 0 4px 12px !important;font-size:11px}.wn-unmet li{display:list-item !important;list-style:disc}.wn-beat{padding:1px 0}.wn-st{font-size:10px;padding:0 5px;border-radius:8px;background:#30343c;margin-right:4px}.wn-st.blocked{background:#6b4b12;color:#ffd27a}.wn-st.available{background:#1f4d2e;color:#9be7b0}.wn-st.completed{opacity:.6}`;
    el.appendChild(st);
  }
  const body = document.createElement("div");
  el.appendChild(body);
  const draw = () => {
    const R = S.result;
    const parts = [];
    parts.push(`<div class="pt-actions"><button class="pt-btn primary" data-a="refresh">${S.busy ? "Working…" : "Refresh"}</button><button class="pt-btn" data-a="copy" ${R ? "" : "disabled"}>Copy current progress</button><button class="pt-btn" data-a="full">${S.full ? "Short list" : "All beats"}</button><button class="pt-btn" data-a="travel" title="Open the console's Travel tab (jumps go through its own explicit action)">Travel…</button></div>`);
    if (S.mapError) parts.push(`<div class="pt-err">${esc(S.mapError)}</div>`);
    if (!R) { parts.push(`<div class="pt-muted">${S.busy ? "Reading the game…" : "Press Refresh."}</div>`); body.innerHTML = parts.join(""); return; }
    const w = R.where;
    parts.push(`<div>Day ${w.day}${w.weekday ? ` (${esc(w.weekday)})` : ""}, ${esc(w.period)}${w.fog ? ", <b>fog</b>" : ""} · ${esc(w.placeName ?? w.scene ?? "?")}${w.code ? ` <span class="pt-muted">[${esc(w.code)}]</span>` : ""}</div>`);
    if (w.lastMilestone) parts.push(`<div class="pt-muted">Last: ${esc(w.lastMilestone.id)} ${esc(w.lastMilestone.title)}${w.phase ? ` · ${esc(w.phase)}` : ""}</div>`);
    if (S.stale) parts.push(`<div class="pt-warn">The game changed since this answer: Refresh.</div>`);
    const rec = R.recommended;
    parts.push(rec ? `<div class="wn-rec"><b>Recommended next</b> (complete path): ${esc(rec.id)} ${esc(rec.action)}${placeOf(rec) && !String(rec.action).includes(placeOf(rec)) ? ` <span class="pt-muted">(${esc(placeOf(rec))})</span>` : ""}${rec.steps?.length ? `<div class="pt-muted">then ${esc(rec.steps.slice(0, 2).join(", "))}</div>` : ""}</div>` : `<div class="wn-rec">Nothing is open right now: see Upcoming.</div>`);
    if (R.nextDirect) parts.push(`<div class="pt-muted">Direct route: ${esc(R.nextDirect.id)} ${esc(R.nextDirect.action)} — ${esc(Core.STATUS_LABEL[R.nextDirect.status])}${R.nextDirect.opensAt ? ` (${esc(Core.slotLabel(R.nextDirect.opensAt.day, R.nextDirect.opensAt.period))})` : ""}</div>`);
    for (const b of R.blocked) parts.push(`<div class="pt-warn">⚠ ${esc(b.id)} ${esc(b.title)} should be available, but its event is unexpectedly blocked${b.where ? ` <span class="pt-muted">(${esc(b.where.scene)}: ${esc(b.where.source)})</span>` : ""} <button class="pt-btn" data-a="inspect" title="Open the console's Inspect tab ('Why isn't this working?') for the current scene">Why? (Inspect)</button></div>${unmetList(b)}`);
    const also = R.available.filter((b) => b.id !== rec?.id && b.id !== R.nextDirect?.id);
    if (also.length) parts.push(`<h4>Also available (${also.length})</h4><ul class="pt-list">${also.map((b) => `<li><span class="grow" title="${esc(b.title)}">${esc(b.id)} ${esc(b.action)}${placeOf(b) ? ` <span class="pt-muted">· ${esc(placeOf(b))}</span>` : ""}</span></li>`).join("")}</ul>`);
    if (R.upcoming.length) parts.push(`<h4>Upcoming</h4><ul class="pt-list">${R.upcoming.slice(0, 6).map((u) => `<li><span class="grow">${esc(u.text)}</span></li>`).join("")}</ul>`);
    if (S.full) {
      parts.push(`<h4>All beats</h4>`);
      for (const b of [...R.beats].sort((a, c) => a.order - c.order)) {
        parts.push(`<div class="wn-beat ${STATUS_CLS[b.status] ?? ""}"><span class="wn-st ${b.status}">${esc(Core.STATUS_LABEL[b.status])}</span>${esc(b.id)} ${esc(b.title)}${b.opensAt ? ` <span class="pt-muted">· ${esc(Core.slotLabel(b.opensAt.day, b.opensAt.period))}</span>` : ""}${b.note ? ` <span class="pt-muted">· ${esc(b.note)}</span>` : ""}</div>${b.status === "later" || b.status === "blocked" ? unmetList(b, 4) : ""}`);
      }
    } else {
      parts.push(`<div class="pt-muted">${R.counts.completed} completed · ${R.counts.available} available · ${R.counts.later} later · ${R.counts.missed} missed · ${R.counts.blocked} blocked</div>`);
    }
    body.innerHTML = parts.join("");
  };
  body.addEventListener("click", async (ev) => {
    const a = ev.target?.closest?.("[data-a]")?.dataset?.a;
    if (!a) return;
    if (a === "refresh") { const p = compute(); draw(); await p; draw(); }
    else if (a === "copy") { if (S.result && S.map) { const ok = await copyText(Core.formatText(S.result, S.map, { full: S.full })); if (ok) ui.notifications?.info?.("Where Next?: current progress copied."); } }
    else if (a === "full") { S.full = !S.full; draw(); }
    else if (a === "travel") PT.open?.("travel");
    else if (a === "inspect") PT.open?.("inspect");
  });
  draw();
  if (S.stale && !S.busy) compute().then(draw);
  const onChange = () => { S.stale = true; draw(); };
  const h1 = Hooks.on("oniGameStateChanged", onChange), h2 = Hooks.on("fuTimeChanged", onChange), h3 = Hooks.on("canvasReady", onChange);
  return () => { Hooks.off("oniGameStateChanged", h1); Hooks.off("fuTimeChanged", h2); Hooks.off("canvasReady", h3); };
}

function renderHome(el, ctx) {
  const R = S.result;
  const line = R?.recommended ? `${R.recommended.id} ${R.recommended.action}` : S.mapError ? S.mapError : "Open the tab for the answer.";
  el.innerHTML = `<div class="pt-row"><span class="grow" title="${esc(line)}">${esc(line)}</span><button class="pt-btn" data-a="open">Where Next?</button></div>${R?.counts?.blocked ? `<div class="pt-warn">⚠ ${R.counts.blocked} beat(s) unexpectedly blocked</div>` : ""}`;
  el.querySelector("[data-a=open]")?.addEventListener("click", () => ctx.PT.open?.(TAB));
}

let installed = false;
function install(PT) {
  if (installed || !PT) return;
  installed = true;
  try {
    PT.registerTab({ id: TAB, label: "Where Next?", order: 15 });
    PT.registerSection({ id: "wn.answer", tab: TAB, title: "Where Next? (read-only)", order: 10, render });
    PT.registerHomeWidget({ id: "wn.home", title: "Where Next?", order: 5, render: renderHome });
    PT.registerQuickAction({ id: "wn.open", label: "Where next?", icon: "fa-solid fa-compass", hint: "What the game state says to do next (read-only)", order: 5, mutates: false, run: () => { PT.open?.(TAB); return { ok: true }; } });
    window.oni.PlaytestWhereNext = Object.freeze({
      snapshot: () => liveSnapshot(),
      analyze: async () => { await compute(); return S.result; },
      text: async ({ full = false } = {}) => { await compute(); return S.result && S.map ? Core.formatText(S.result, S.map, { full }) : (S.mapError ?? "no answer"); },
      refresh: () => compute(),
    });
    console.info(TAG, "ready.");
  } catch (e) { console.error(TAG, "install failed", e); }
}
