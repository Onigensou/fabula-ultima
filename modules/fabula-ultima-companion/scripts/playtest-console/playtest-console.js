// ============================================================================
// Playtest Console — entry (Mystery of Mistilteinn, GM only)
// ----------------------------------------------------------------------------
// Wires the pure core + runtime + panel to Foundry. The gate is checked twice:
//   init  : profile is mistilteinn AND this user is a GM (from the raw world
//           data; game.user is not built yet) → register the F8 key binding
//   ready : same check with game.user → build the runtime, the panel, the
//           badge, window.oni.Playtest, then fire "oniPlaytestReady"
// Anywhere else (The Legend of Dragonslayer, any other profile, any player
// client) this file returns before touching anything: no key binding, no
// DOM, no socket handler, no hooks beyond the two inert once-hooks below,
// no file reads or writes.
//
// Lanes PT-B..PT-E build on window.oni.Playtest; see CONTRACT.md here.
// ============================================================================
import * as Core from "./playtest-core.js";
import { createPlaytest } from "./playtest-runtime.js";
import { foundryStorage } from "./playtest-storage.js";
import { createPanel, setBadge, leaveDialog, leftOnDialog, confirmDialog } from "./playtest-panel.js";

const TAG = "[ONI][Playtest]";
const KEY = "playtestConsole";
const SOCKET_REFRESH = "playtestRefresh";

const profileId = () => globalThis.FU?.GameProfile?.id?.() ?? "dragonslayer";
const availableNow = () => Core.isAvailable({ profileId: profileId(), isGM: game.user?.isGM === true });

let RT = null;      // { api, internal }
let panel = null;
let socket = null;

Hooks.once("init", () => {
  if (!Core.isAvailable({ profileId: profileId(), isGM: Core.isGmEarly(game) })) return;
  try {
    game.keybindings.register(Core.MODULE_ID, KEY, {
      name: "Playtest Console (Mistilteinn GM)",
      hint: "Open or close the GM Playtest Console: playtest mode, restore points, test tools.",
      editable: [{ key: "F8" }],
      restricted: true,
      onDown: () => { if (!panel) return false; panel.toggle(); return true; },
    });
  } catch (e) { console.warn(TAG, "key binding failed", e); }
});

Hooks.once("ready", async () => {
  if (!availableNow()) return;
  try { await install(); }
  catch (e) { console.error(TAG, "install failed", e); }
});

// ── wiring ──────────────────────────────────────────────────────────────────
const SS = () => globalThis.SaveSystem?.Core;
const LANE_REDRAW = new Set(["tabs", "sections", "actions", "widgets", "mode", "load"]);

function info() {
  return {
    timeLabel() {
      try { return globalThis.FU?.Time?.enabled ? globalThis.FU.Time.label() : null; } catch { return null; }
    },
    place() {
      const s = canvas?.scene ?? game.scenes?.active;
      return s ? (s.navName || s.name) : null;
    },
    quest() {
      try {
        const Q = globalThis.FU?.Quests;
        if (!Q?.enabled) return null;
        const open = Q.list({ gm: true }).filter((v) => v.status === "active" || v.status === "ready");
        const q = open.find((v) => v.kind === "main") ?? open[0];
        if (!q) return null;
        const cur = q.objectives?.find((o) => o.current);
        return `${q.title}${q.status === "ready" ? ` — ${q.report}` : cur?.text ? ` — ${cur.text}` : ""}`;
      } catch { return null; }
    },
    event() {
      try { return window.oni?.EventSystem?.Flow?.diagnose?.() ?? null; } catch { return null; }
    },
  };
}

function otherGmIds() {
  return game.users.filter((u) => u.isGM && u.active && u.id !== game.user.id).map((u) => u.id);
}

// Other GM clients re-read state.json (badge). Sent to GM user ids only, no data.
function broadcast() {
  try { if (socket) { const ids = otherGmIds(); if (ids.length) socket.executeForUsers(SOCKET_REFRESH, ids); } }
  catch (e) { console.warn(TAG, "refresh send failed", e); }
}

function ensureSocket() {
  if (socket || !game.modules?.get("socketlib")?.active || !window.socketlib) return;
  try {
    socket = window.socketlib.registerModule(Core.MODULE_ID);
    socket.register(SOCKET_REFRESH, () => { if (availableNow() && RT && !RT.api.status().busy) RT.internal.load().catch(() => {}); });
  } catch (e) { console.warn(TAG, "socket setup failed", e); socket = null; }
}

async function onEnter() {
  ui.notifications?.info?.("Playtest: saving the original session…");
  const r = await RT.api.enter();
  if (r.ok) ui.notifications?.info?.("Playtest mode ON. The original session is saved.");
  else ui.notifications?.warn?.(`Playtest: could not enter playtest mode — ${r.error}`);
  return r;
}

async function onLeave() {
  const st = RT.api.status();
  const pick = await leaveDialog({ hasOrigin: !!st.origin, originLabel: st.origin?.label });
  if (!pick) return null;
  return finishLeave(pick === "restore");
}

async function finishLeave(restore) {
  if (restore && !(await confirmDialog("Restore original session", "<p>Replace the current game state with the original session saved when playtest mode started?</p><p>The current state is kept as a restore point first.</p>"))) return null;
  ui.notifications?.info?.(restore ? "Playtest: restoring the original session…" : "Playtest: leaving playtest mode…");
  const r = await RT.api.leave({ restore });
  if (r.ok) ui.notifications?.info?.(restore ? "Playtest mode OFF. Original session restored." : "Playtest mode OFF. Current state kept.");
  else ui.notifications?.error?.(`Playtest: leaving failed — ${r.error}`);
  return r;
}

// Before any console load: end a running event (GM chip End path, Flow.abort) and a
// running battle, so neither carries on over the loaded state. Waits up to 10 s for
// the events to settle (the same bound as PT-B's stopForLoad).
async function stopActivity() {
  const F = window.oni?.EventSystem?.Flow;
  if (F?.state?.running?.size) {
    for (const id of [...F.state.running.keys()]) { try { F.abort(id); } catch { /* gone */ } }
    for (let i = 0; i < 40 && F.state.running.size; i++) await new Promise((r) => setTimeout(r, 250));
  }
  const BD = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  // The save system's own way out of a battle: asks nobody, has a time limit.
  if (BD?.discard) { await BD.discard.end(); return; }
  const d = BD?.getActiveDirector?.();
  if (d && d.state !== "STOPPED" && !d._stopped) await BD.stop?.({ reason: "playtest load" });
}

async function install() {
  const inf = info();
  RT = createPlaytest({
    storage: foundryStorage(),
    saves: {
      capture: () => SS()?.capture?.() ?? { ok: false, error: "save system not loaded" },
      restore: (blob, name) => SS()?.restore?.(blob, name) ?? { ok: false, error: "save system not loaded" },
      blockedReason: (op) => (SS() ? SS().blockedReason(op) : "save system not loaded"),
    },
    isAvailable: availableNow,
    userName: () => game.user?.name ?? null,
    sceneName: () => canvas?.scene?.name ?? game.scenes?.active?.name ?? null,
    stopActivity,
    // An event asked for during a load, judged once the load is done: stale when its map is no
    // longer the active scene (presets play anywhere and are never stale).
    eventStale: (i) => !i?.preset && !!i?.sceneId && !!game.scenes?.active && game.scenes.active.id !== i.sceneId,
    onChange: (why) => {
      setBadge(RT?.api.isActive() ?? false, () => panel?.open("play"));
      panel?.render({ lanes: LANE_REDRAW.has(why) });
      if (why === "mode") broadcast();
    },
  });
  const { api, internal } = RT;
  api.onModeChange((m) => Hooks.callAll("oniPlaytestModeChange", m));

  panel = createPanel({ api, internal, info: inf, onEnter, onLeave });

  // Public object: the contract API plus panel controls.
  const pub = Object.freeze({
    ...api,
    open: (tab) => panel.open(tab),
    close: () => panel.close(),
    toggle: (tab) => panel.toggle(tab),
    isOpen: () => panel.isOpen(),
  });
  window.oni = window.oni ?? {};
  window.oni.Playtest = pub;

  // Home boxes follow the running event.
  const homeTick = () => { if (panel.isOpen() && panel.tab === "play") panel.render(); };
  for (const h of ["oniEventExecuteStart", "oniEventExecuteDone", "oniEventProgress", "oniGameStateChanged"]) Hooks.on(h, homeTick);

  ensureSocket();
  await internal.load();
  console.info(TAG, `Ready (F8). Playtest mode ${api.isActive() ? "ON" : "off"}.`);
  Hooks.callAll("oniPlaytestReady", pub);

  if (api.isActive()) await warnLeftOn();
}

// World loaded with the mode still on: the primary GM decides; others see the badge.
async function warnLeftOn() {
  const st = RT.api.status();
  const primary = globalThis.FUCompanion?.isPrimaryGM?.() ?? true;
  if (!primary) { ui.notifications?.warn?.("Playtest mode is ON in this world (the primary GM decides whether to restore)."); return; }
  const pick = await leftOnDialog({ enteredAt: st.enteredAt, enteredBy: st.enteredBy, hasOrigin: !!st.origin });
  if (pick === "restore") await finishLeave(true);
  else if (pick === "keep") await finishLeave(false);
}
