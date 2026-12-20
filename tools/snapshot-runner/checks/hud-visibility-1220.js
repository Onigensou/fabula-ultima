// Run: FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-gourmet --port 30141 --code <ref> --eval ../snapshot-runner/checks/hud-visibility-1220.js --dump <out>
// HUD visibility batch (12-20) runner check. One client (GM).
//  (A) turn-ui setUnavailable: Skill greyed "Low MP" -> refreshed to enabled in place (#18)
//  (B) cost roll: GM watching a player's roll sees the die after a COSTROLL_REVEAL (#5), linger before close
//  (C) modules load: gm-desk / unit-inspect / out-of-play-render / class-gauges import cleanly
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], notes: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error;
console.error = (...a) => { try { out.errors.push(a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" ").slice(0, 300)); } catch {} return oE(...a); };
try {
  for (let i = 0; i < 240 && !globalThis.ONI?.CheckRequester?.rollCost; i++) await wait(250);
  await wait(1000);
  // (C)
  for (const p of ["battle-director/gm-desk.js", "battle-director/unit-inspect/unit-inspect.js", "battle-director/out-of-play-render.js", "shared/class-gauges.js", "battle-director/compose-action.js", "tamer/tamer-play.js"]) {
    try { await import(`/modules/${NS}/scripts/${p}`); ok(`load:${p}`, true); } catch (e) { ok(`load:${p}`, false, String(e?.message ?? e)); }
  }
  // (A)
  {
    const { TurnUI } = await import(`/modules/${NS}/scripts/battle-director/turn-ui.js`);
    const actor = game.actors.find((a) => a.type === "character") ?? game.actors.contents[0];
    const fakeTok = { id: "zzzfake", name: actor?.name ?? "X", actor, document: { name: actor?.name, actorId: actor?.id } };
    let picked = [];
    const rec = TurnUI.spawn({ director: null, token: fakeTok, combatId: "hudvis", actorUuid: actor?.uuid, onPick: (c) => picked.push(c),
      unavailableLabels: [{ label: "Skill", reason: "You can't pay for any skill right now (not enough MP).", tag: "Low MP" }] });
    const blade = () => [...rec.root.querySelectorAll(".item")].find((w) => w.querySelector(".label")?.textContent === "Skill");
    const b0 = blade();
    const before = { disabled: b0?.classList.contains("is-disabled"), unavail: b0?.querySelector(".blade")?.classList.contains("is-unavailable") };
    await wait(50);
    const stamp0 = b0?.querySelector(".blade-stamp")?.textContent ?? null;
    const changed = rec.setUnavailable([]);
    const b1 = blade();
    const after = { disabled: b1?.classList.contains("is-disabled"), unavail: b1?.querySelector(".blade")?.classList.contains("is-unavailable"), stamp: b1?.querySelector(".blade-stamp")?.textContent ?? null };
    b1?.querySelector(".blade")?.click();
    ok("A1 Skill greyed at open (Low MP)", before.disabled && before.unavail && stamp0 === "Low MP", { before, stamp0 });
    ok("A2 setUnavailable([]) re-enables Skill, stamp gone", changed && !after.disabled && !after.unavail && !after.stamp, after);
    ok("A3 re-enabled Skill clicks through", picked.includes("Skill"), picked);
    const changed2 = rec.setUnavailable([{ label: "Spell", reason: "x", tag: "Low MP" }]);
    const sp = [...rec.root.querySelectorAll(".item")].find((w) => w.querySelector(".label")?.textContent === "Spell");
    ok("A4 a later greying applies too", changed2 && sp?.classList.contains("is-disabled"), null);
    TurnUI.despawn({ combatId: "hudvis" });
  }
  // (B)
  {
    const player = game.users.find((u) => !u.isGM);
    const actor = game.actors.find((a) => a.type === "character") ?? game.actors.contents[0];
    await actor.update({ [`ownership.${player.id}`]: 3 });
    const emits = [];
    const origEmit = game.socket.emit.bind(game.socket);
    game.socket.emit = (ch, msg, ...rest) => { if (msg?.type?.startsWith?.("COSTROLL_")) emits.push({ t: msg.type, at: performance.now() }); return origEmit(ch, msg, ...rest); };
    const listeners = game.socket.listeners?.("module.fabula-ultima-companion") ?? [];
    out.notes.listeners = listeners.length;
    const t0 = performance.now();
    const p = ONI.CheckRequester.rollCost({ actorUuid: actor.uuid, faces: 6, count: 1, label: "Bodyguard Recovery", title: "Stubborn Scion", timeoutMs: 120000 });
    await wait(400);
    const bd = document.querySelector(".oni-cr-backdrop[data-crc]");
    const sid = bd?.dataset.crc;
    const waitingShown = bd?.querySelector('[data-zone="waiting"]')?.style.display !== "none";
    // The player's client presses Roll: their REVEAL then ROLL reach the GM.
    for (const fn of listeners) { try { await fn({ type: "COSTROLL_REVEAL", payload: { sessionId: sid } }); } catch {} }
    await wait(100);
    const diceShown = bd?.querySelector('[data-zone="dice"]')?.style.display !== "none";
    const waitingHidden = bd?.querySelector('[data-zone="waiting"]')?.style.display === "none";
    for (let i = 0; i < 100 && !bd?.querySelector(".oni-cr-die-num.is-landing"); i++) await wait(250);
    const landed = bd?.querySelector(".oni-cr-die-num")?.textContent;
    for (const fn of listeners) { try { await fn({ type: "COSTROLL_ROLL", payload: { sessionId: sid } }); } catch {} }
    const tRoll = performance.now();
    const stillUpAfter300 = await wait(300).then(() => !!document.querySelector(`.oni-cr-backdrop[data-crc="${sid}"]`));
    const r = await p;
    const tDone = performance.now();
    game.socket.emit = origEmit;
    ok("B1 panel up on the GM (GM is an owner: Roll button, no Waiting)", !!bd, { sid, waitingShown });
    ok("B2 REVEAL animates the die on the watcher", diceShown && waitingHidden, null);
    ok("B3 landed value = rolled total", String(landed) === String(r?.total), { landed, total: r?.total });
    ok("B4 panel lingers after ROLL then closes", stillUpAfter300 && !document.querySelector(`.oni-cr-backdrop[data-crc="${sid}"]`) && tDone - tRoll >= 1300, { lingerMs: Math.round(tDone - tRoll), emits: emits.map((e) => e.t) });
    // Timeout path: nobody rolls -> GM broadcasts REVEAL itself.
    emits.length = 0;
    game.socket.emit = (ch, msg, ...rest) => { if (msg?.type?.startsWith?.("COSTROLL_")) emits.push({ t: msg.type }); return origEmit(ch, msg, ...rest); };
    const r2 = await ONI.CheckRequester.rollCost({ actorUuid: actor.uuid, faces: 6, count: 1, label: "x", timeoutMs: 3000 });
    game.socket.emit = origEmit;
    ok("B5 timeout path broadcasts REVEAL then CLOSE", emits.map((e) => e.t).join(",") === "COSTROLL_OPEN,COSTROLL_REVEAL,COSTROLL_CLOSE" && Number.isFinite(r2?.total), emits.map((e) => e.t));
    out.notes.t = Math.round(tDone - t0);
  }
} catch (e) { out.fails.push("threw"); out.errors.push(String(e?.stack ?? e)); }
console.error = oE;
return out;
