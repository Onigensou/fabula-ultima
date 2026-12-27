// ============================================================================
// Playtest Console · Story, Travel, Inspect (lane PT-E) — entry + game adapter
// ----------------------------------------------------------------------------
// Mystery of Mistilteinn GM only, through window.oni.Playtest (CONTRACT.md):
//   Story tab   : scenarios (ready-made story moments), story values with plain
//                 names (switches by subject, quests, evidence/leads, day/time),
//                 raw switches/variables, a live story-consistency check and a
//                 staged-changes bar (one restore point per Apply)
//   Travel tab  : every scene grouped by folder, arrival spots from the scene
//                 data (incoming doors, marker tokens, spawn, next to an examine
//                 point / NPC); the jump uses the teleporter's own door path
//   Inspect tab : "Why isn't this working?" for NPCs (routine rules from
//                 content/time.json, resolved by FU.Time.core), event tiles and
//                 NPC talks (EventSystem.Logic on the live GameState reader) and
//                 doors (teleporter requiresSwitch / disabledWhen)
//
// Every write runs inside PT.mutate (recovery snapshot first). Reads are free.
// Dragonslayer / any other profile / any player client: the ready hook below
// returns at once; nothing else is registered, read or drawn.
// ============================================================================
import { replaceFlagData } from "../../time-system/flag-write.js";
import { installStoryUI } from "./story-ui.js";

const TAG = "[ONI][Playtest][Story]";
const MOD = "fabula-ultima-companion";
const PROFILE = "mistilteinn";

const profileId = () => globalThis.FU?.GameProfile?.id?.() ?? "dragonslayer";

Hooks.once("ready", () => {
  if (profileId() !== PROFILE || game.user?.isGM !== true) return;
  if (window.oni?.Playtest) install(window.oni.Playtest);
  else Hooks.once("oniPlaytestReady", install);
});

let installed = false;
function install(PT) {
  if (installed || !PT) return;
  installed = true;
  try {
    const h = installStoryUI(PT, adapter());
    // GM-only test/console handle (exists only where the console does).
    window.oni.PlaytestStory = Object.freeze(h);
    console.info(TAG, "Story / Travel / Inspect ready.");
  }
  catch (e) { console.error(TAG, "install failed", e); }
}

// ── the game, read and written through its own APIs ─────────────────────────
export function adapter() {
  const G = () => window.oni?.GameState;
  const L = () => window.oni?.EventSystem?.Logic;
  const T = () => globalThis.FU?.Time;
  const I = () => globalThis.FU?.Investigation;
  const Q = () => globalThis.FU?.Quests;

  const isOn = (n) => { try { return !!G()?.getSwitch?.(n); } catch { return false; } };
  const ctx = () => { try { return T()?.enabled ? T().context() : { day: 1, period: "morning" }; } catch { return { day: 1, period: "morning" }; } };

  /** All switch writes in ONE party-actor update (same table rows GameState.setSwitch writes). */
  async function writeSwitches(map) {
    const names = Object.keys(map ?? {});
    if (!names.length) return 0;
    const Gs = G(), Lg = L();
    const actor = (await Gs?.refresh?.()) ?? Gs?.partyActor?.();
    if (!actor || !Lg) throw new Error("no party actor / game state");
    const tbl = foundry.utils.deepClone(actor.system?.props?.global_switch_table ?? {});
    const upd = {};
    for (const name of names) {
      const stored = map[name] ? "on" : "off";
      const key = Lg.findTableKey(tbl, "global_switch_name", name);
      if (key === null) {
        if (!map[name]) continue;             // an unknown switch is already off
        const k = Lg.nextTableKey(tbl);
        tbl[k] = { $deleted: false, global_switch_name: name, global_switch_boolean: stored };
        upd[`system.props.global_switch_table.${k}`] = tbl[k];
      } else if (Lg.isOn(tbl[key]?.global_switch_boolean) !== !!map[name]) {
        tbl[key].global_switch_boolean = stored;
        upd[`system.props.global_switch_table.${key}.global_switch_boolean`] = stored;
      }
    }
    if (Object.keys(upd).length) await actor.update(upd);
    return Object.keys(upd).length;
  }

  async function writeVariables(map) {
    for (const [n, v] of Object.entries(map ?? {})) await G()?.setVariable?.(n, "set", Number(v) || 0);
  }

  /** Investigation: add/remove evidence and leads in ONE write of the party flag (the writer FU.Investigation uses). */
  async function writeInvestigation({ evidence = {}, leads = {} } = {}) {
    const actor = G()?.partyActor?.();
    if (!actor) throw new Error("no party actor");
    const cur = I()?.state?.() ?? { leads: {}, evidence: {}, meetings: [] };
    const next = { leads: { ...(cur.leads ?? {}) }, evidence: { ...(cur.evidence ?? {}) }, meetings: [...(cur.meetings ?? [])] };
    const c = ctx();
    const stamp = { day: c.day ?? 1, period: c.period ?? "morning", source: "playtest" };
    let n = 0;
    for (const [id, on] of Object.entries(evidence)) {
      if (on && !next.evidence[id]) { next.evidence[id] = { ...stamp }; n++; }
      else if (!on && next.evidence[id]) { delete next.evidence[id]; n++; }
    }
    for (const [id, on] of Object.entries(leads)) {
      if (on && !next.leads[id]) { next.leads[id] = { ...stamp, met: null }; n++; }
      else if (!on && next.leads[id]) { delete next.leads[id]; n++; }
    }
    if (n) await actor.update(replaceFlagData(actor, MOD, "investigation", next), { fuInvReason: "playtest" });
    return n;
  }

  async function questOps(ops) {
    const res = [];
    for (const op of ops ?? []) {
      try { const r = await Q()?.op?.(op); res.push({ op, ok: r?.ok !== false, reason: r?.reason }); }
      catch (e) { res.push({ op, ok: false, reason: e?.message ?? String(e) }); }
    }
    return res;
  }

  async function setTime(day, period) {
    const r = await T()?.request?.("setTo", { target: { day: Number(day) || 1, period } });
    if (r && r.ok === false) throw new Error(`time: ${r.reason ?? "refused"}`);
  }
  async function setWeather(weather) {
    const c = ctx();
    const r = await T()?.request?.("setWeather", { day: c.day, period: c.period, weather: weather || null });
    if (r && r.ok === false) throw new Error(`weather: ${r.reason ?? "refused"}`);
  }

  // ── travel: the party token, and the teleporter's own path ──
  function partyActorId() { return G()?.partyActor?.()?.id ?? null; }
  function partyTokenDoc() {
    const id = partyActorId();
    const sc = canvas?.scene ?? game.scenes?.active;
    return (id && sc?.tokens?.find?.((t) => t.actorId === id)) ?? null;
  }
  async function travel(sceneId, spot) {
    const TP = globalThis.TeleporterSystem?.api;
    if (!TP) throw new Error("teleporter system not loaded");
    const tok = partyTokenDoc();
    const dest = spot.tileId ? { type: "tile", tileId: spot.tileId, sceneId } : { type: "coords", x: spot.x, y: spot.y, sceneId };
    if (tok) await TP.teleportToken(tok, dest);
    else {
      const actorId = partyActorId();
      if (!actorId) throw new Error("no party actor");
      await TP.executeCrossSceneTeleport(actorId, canvas?.scene?.id ?? null, sceneId, spot.x, spot.y);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      if (canvas?.ready && canvas?.scene?.id === (globalThis.oni?.Place?.redirectId?.(sceneId) ?? sceneId)) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("the scene did not finish loading");
  }

  return { G, L, T, I, Q, isOn, ctx, writeSwitches, writeVariables, writeInvestigation, questOps, setTime, setWeather, travel, partyTokenDoc, MOD };
}
