// ============================================================================
// Playtest Console PT-D — battle shortcuts (Party tab)
// ----------------------------------------------------------------------------
// Every shortcut uses the game's own path, inside one PT.mutate each:
//   Force victory / defeat / Escape
//       stamps the outcome on the live battle the way content does
//       (dCombat.outcomeOverride, as Run Away's set_battle_outcome and the
//       boss-cycle loss do), latches the end (dCombat.end()) and routes it
//       with the sword button's own api.battleEndManager(). The REAL battle
//       end then runs: its window opens with that outcome chosen (the GM
//       confirms), rewards from the battle's reward snapshot, the return
//       scene, fu.battleEnd → the event's Victory / Defeat rows, field
//       monster marks, follow-up ambushes, undying rules.
//   Restore party HP/MP
//       CampSystem.RestAPI.recoverParty() (the "Recover All" event row).
//   Restart encounter
//       the Battle Director's own rewind to its "Battle Start" history point
//       (battleDirector.rewindTo): actors back as they stood, same payload,
//       so an event's Start Battle row still waits for this fight's end.
//   Field encounters off
//       a GM-local switch read by dp-random-battle.js (random rolls and
//       travel danger; fixed story battles still happen) and
//       time-system/field-monsters.js (the field monsters stand still and
//       never touch the party). Session only: back on at reload or when
//       playtest mode ends.
// Pure rules: battle-core.js.
// ============================================================================
import * as B from "./battle-core.js";

const TAG = "[ONI][Playtest][PT-D]";
const MID = "fabula-ultima-companion";
const BD = () => globalThis.FUCompanion?.api?.experimental?.battleDirector ?? null;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installBattle(PT, hooks) {
  const S = { encountersOff: false, views: new Set() };
  const redraw = () => { for (const fn of [...S.views]) { try { fn(); } catch { /* gone */ } } };
  let t = null;
  const redrawSoon = () => { if (!t) t = setTimeout(() => { t = null; redraw(); }, 200); };

  const director = () => { try { return BD()?.getActiveDirector?.() ?? null; } catch { return null; } };

  async function forceOutcome(outcome) {
    const d = director();
    const why = B.forceBlocked(d);
    if (why) return { ok: false, error: why };
    const info = B.describeBattle(d);
    const label = `${B.OUTCOME_LABELS[outcome]} (round ${info?.round ?? "?"}${info?.enemyNames?.length ? ` vs ${info.enemyNames.join(", ")}` : ""})`;
    return PT.mutate(label, async () => {
      const live = director();
      const again = B.forceBlocked(live);
      if (again) return { ok: false, error: again };
      const dc = live.dCombat;
      dc.outcomeOverride = outcome;
      dc.end();
      const mgr = game.modules.get(MID)?.api?.battleEndManager;
      if (typeof mgr !== "function") return { ok: false, error: "battleEndManager missing" };
      const r = await mgr();
      // "already in progress": the FSM latched the end itself first; it runs the same sequence.
      if (r?.ok === false && !/already in progress/i.test(String(r.error ?? ""))) return { ok: false, error: r.error ?? "battle end refused" };
      ui.notifications?.info?.(`Playtest: ${B.OUTCOME_LABELS[outcome]} — confirm the battle-end window.`);
      return { ok: true, outcome };
    }, { source: "pt-d.battle" });
  }

  async function restoreParty() {
    const api = globalThis.CampSystem?.RestAPI;
    if (typeof api?.recoverParty !== "function") return { ok: false, error: "Camp system not loaded." };
    return PT.mutate("Restore party HP/MP (Recover All)", async () => {
      const n = await api.recoverParty();
      return n > 0 ? { ok: true, members: n } : { ok: false, error: "nobody recovered (primary GM only)" };
    }, { source: "pt-d.battle" });
  }

  async function restartEncounter() {
    const bd = BD();
    const d = director();
    if (!d?.dCombat?.started) return { ok: false, error: "No battle is running." };
    if (d.state === "BATTLE_ENDING" || d.dCombat.ended) return { ok: false, error: "The battle is already ending." };
    const pick = B.pickRestartPoint(bd?.history?.() ?? []);
    if (!pick) return { ok: false, error: "This battle has no saved start point." };
    const label = pick.isStart ? `Restart encounter (${pick.entry.label || "Battle Start"})` : `Restart encounter — start not kept, oldest point: ${pick.entry.label}`;
    return PT.mutate(label, async () => {
      // rewindTo resolves only once the remounted battle has moved on from
      // its first state, and at round 0 that is the conflict-start reaction
      // window, which waits for the players. Holding the console's one-
      // operation lock across player input would lock every other button,
      // so the rewind counts as done once the Director announces the fresh
      // director (fu-director-started, fired before that wait); a later
      // failure is still logged.
      const old = director();
      let hookId = null;
      const mounted = new Promise((resolve) => {
        hookId = Hooks.on("fu-director-started", (d) => { if (d && d !== old) resolve({ ok: true }); });
      });
      const run = Promise.resolve(bd.rewindTo(pick.entry.id)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
      run.then((r) => { if (r?.ok === false) PT.log({ kind: "pt-d.battle", ok: false, text: `Restart encounter failed after the rewind: ${r.error ?? "?"}`, source: "pt-d.battle" }); });
      let r;
      try { r = await Promise.race([run, mounted]); }
      finally { Hooks.off("fu-director-started", hookId); }
      return r?.ok ? { ok: true, point: pick.entry.label, isStart: pick.isStart } : { ok: false, error: r?.error ?? "rewind failed" };
    }, { source: "pt-d.battle" });
  }

  function setEncounters(off) {
    if (off && !PT.isActive()) return { ok: false, error: "Enter playtest mode first." };
    if (S.encountersOff === !!off) return { ok: true };
    S.encountersOff = !!off;
    PT.log({ kind: "pt-d.override", text: off ? "Field encounters OFF (random battles and field monsters)" : "Field encounters back ON", source: "pt-d" });
    redraw();
    return { ok: true };
  }

  hooks.encountersOff = () => S.encountersOff === true && PT.isActive();

  PT.onModeChange(({ active }) => { if (!active && S.encountersOff) { S.encountersOff = false; redrawSoon(); } });
  for (const h of ["fu-director-started", "fu-director-stopped", "fu-director-state", "fu.battleEnd"]) Hooks.on(h, redrawSoon);

  function render(el) {
    const draw = () => {
      const active = PT.isActive();
      const busy = !!PT.status().busy;
      const d = director();
      const info = B.describeBattle(d);
      const blocked = B.forceBlocked(d);
      el.innerHTML = info
        ? `<div class="pt-row"><span class="grow"><b>Battle</b> round ${esc(info.round)} · party ${esc(info.party)} up · enemies ${esc(info.enemies)} up${info.enemyNames.length ? ` <span class="pt-muted">(${esc(info.enemyNames.join(", "))})</span>` : ""}</span></div>`
        : `<div class="pt-row"><span class="grow pt-muted">No battle running.</span></div>`;
      const row = document.createElement("div");
      row.className = "pt-actions";
      const btn = (text, title, disabled, fn, cls = "") => {
        const b = document.createElement("button");
        b.type = "button"; b.className = `pt-btn ${cls}`.trim(); b.textContent = text; b.title = title; b.disabled = disabled;
        b.addEventListener("click", async () => {
          b.disabled = true;
          let r;
          try { r = await fn(); } catch (e) { r = { ok: false, error: e?.message ?? e }; }
          if (r && r.ok === false) ui.notifications?.warn?.(`Playtest: ${text} — ${r.error?.message ?? r.error ?? r.reason}`);
          draw();
        });
        row.appendChild(b);
      };
      const off = !active ? "Enter playtest mode first." : null;
      btn("Force victory", off ?? blocked ?? "Ends the fight as a win through the real battle end: its window opens with Victory chosen; rewards, return scene and the event's Victory rows follow.", !!(off || blocked) || busy, () => forceOutcome("victory"), "primary");
      btn("Force defeat", off ?? blocked ?? "Ends the fight as a loss through the real battle end: the event's Defeat rows (retry, wake-up scene, story loss) follow.", !!(off || blocked) || busy, () => forceOutcome("defeat"), "danger");
      btn("Escape", off ?? blocked ?? "Ends the fight as Escaped, as Run Away does (no rewards; an event takes its Defeat rows).", !!(off || blocked) || busy, () => forceOutcome("escaped"));
      btn("Restart encounter", off ?? (info ? "Rewinds this battle to its start (the Battle Director's own rewind)." : "No battle is running."), !!off || !info || busy, restartEncounter);
      btn("Restore party HP/MP", off ?? "Full HP and MP, debuffs cured (the Recover All event action).", !!off || busy, restoreParty);
      el.appendChild(row);

      const enc = document.createElement("div");
      enc.className = "pt-row";
      enc.innerHTML = `<span class="grow">Field encounters: <b class="${S.encountersOff ? "pt-warn" : ""}">${S.encountersOff ? "OFF (playtest)" : "on"}</b></span>`;
      const tb = document.createElement("button");
      tb.type = "button"; tb.className = "pt-btn"; tb.textContent = S.encountersOff ? "Turn back on" : "Turn off";
      tb.title = "Random battles and field monsters. Fixed story battles still happen. Back on at reload or when playtest mode ends.";
      tb.disabled = !S.encountersOff && !active;
      tb.addEventListener("click", () => { const r = setEncounters(!S.encountersOff); if (!r.ok) ui.notifications?.warn?.(`Playtest: ${r.error}`); });
      enc.appendChild(tb);
      el.appendChild(enc);

      const note = document.createElement("div");
      note.className = "pt-muted";
      note.textContent = "Forced outcomes run the game's own battle end, so the log shows them as forced: a forced fight is not a playtested fight.";
      el.appendChild(note);
    };
    draw();
    S.views.add(draw);
    return () => S.views.delete(draw);
  }

  const offs = [PT.registerSection({ id: "pt-d.battle", tab: "party", title: "Battle shortcuts", order: 10, render })];
  console.debug(TAG, "battle shortcuts ready");
  return {
    forceOutcome, restoreParty, restartEncounter, setEncounters,
    state: () => ({ encountersOff: S.encountersOff, battle: B.describeBattle(director()) }),
    uninstall: () => offs.forEach((f) => f()),
  };
}
