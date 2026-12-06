// boards.mjs - named, reusable Staging board setups (T6). NEW module, unused by the existing specs.
// Page side: a spec check does   const B = (0, eval)("(" + params.boardsSrc + ")")(SC);   with   params: boardParams()
// (serialised, so installBoards must stay self-contained). Docs: specs/staging/CHEATSHEET.md.
// Each board does ONE thing, takes a params object and RETURNS a JSON summary. Boards that touch a live battle run inside a
// barrier: B.atR1(label, async (ctx) => B.noxBoard({...})).
export function installBoards(SC) {
  const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", PCS = ["Hina", "Keren", "Blanche", "Zarg"];
  const J = (v) => JSON.parse(JSON.stringify(v ?? null));

  // ── the two shared libs (copied verbatim from _nox-f5.mjs and _end-paths.mjs, which stay untouched) ──
  function noxLib(SC) {
    const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", PCS = ["Hina", "Keren", "Blanche", "Zarg"];
    const L = { NS, NID, PCS };
    L.init = async () => {
      L.BC = await SC.mod("battle-director/boss-rules/boss-cycle.js");
      L.BR = await SC.mod("battle-director/boss-rules/boss-rules.js");
      L.BS = await SC.mod("battle-director/boss-rules/boss-cycle-styles.js");
      L.ND = await SC.mod("battle-director/nox-servant.js");
      return L;
    };
    L.core = () => { try { return L.BC.bossCycleDebug.coreOf(SC.director({ required: false }))?.actorDoc ?? null; } catch { return null; } };
    L.noxAEs = (n) => SC.actor(n).effects.contents.filter((e) => e.flags?.[NS]?.noxServant).length;
    L.zp = () => Number(SC.actor(NID).system.props.zero_power_value) || 0;
    // one comparable board snapshot (JSON)
    L.snap = () => {
      const d = SC.director({ required: false }); const dc = d?.dCombat ?? null; const core = L.core(); const st = core ? L.BC.readState(core) : null;
      const p = core?.system?.props ?? {};
      return JSON.parse(JSON.stringify({
        fsm: dc ? SC.state() : null, round: dc?.round ?? null, ended: !!dc?.ended, outcome: dc?.outcomeOverride ?? null, style: d?.ctx?.battleEndStyle?.style ?? null,
        zp: dc ? L.zp() : null,
        nox: dc ? Object.fromEntries(L.PCS.map((n) => [n, L.noxAEs(n)])) : null,
        isNox: dc ? Object.fromEntries(L.PCS.map((n) => [n, !!L.ND.isNoxServant(SC.actor(n))])) : null,
        hp: dc ? Object.fromEntries(L.PCS.map((n) => [n, Number(SC.actor(n).system.props.current_hp)])) : null,
        nidHp: dc ? Number(SC.actor(NID).system.props.current_hp) : null,
        core: core ? { hp: Number(p.current_hp), max: Number(p.max_hp) } : null,
        cycle: st ? { phase: st.phase ?? null, permanent: st.permanent ?? null, oath: st.oath ?? null, ascTickRound: st.ascTickRound ?? null, ascended: st.ascended ?? null, cycle: st.cycle ?? null } : null,
        floorSeam: dc ? L.BR.bossStage(d) : null,
        floorAE: core ? L.BS.crackFloorOf(core) : null,
        rawStage: core ? L.BS.hpQuarterStage(p.current_hp, p.max_hp) : null,
      }));
    };
    // park the FSM inside Nidhogg's DECLARE forever (the barrier promise never settles): the F5 then lands on a known board
    L.park = () => new Promise(() => {});
    return L;
  }

  function endLib(SC) {
    const NS = "fabula-ultima-companion", NID = "🌟 Nidhogg, Dragon King", PCS = ["Hina", "Keren", "Blanche", "Zarg"];
    const L = { NS, NID, PCS };
    const J = (v) => JSON.parse(JSON.stringify(v ?? null));
    L.init = async () => {
      L.BC = await SC.mod("battle-director/boss-rules/boss-cycle.js");
      L.BR = await SC.mod("battle-director/boss-rules/boss-rules.js");
      L.OI = await SC.mod("battle-director/battle-end/outcome-inference.js");
      L.ND = await SC.mod("battle-director/nox-servant.js");
      L.BO = await SC.mod("battle-director/battlefield-object.js");
      return L;
    };
    L.bd = () => FUCompanion.api.experimental.battleDirector;
    L.core = () => { try { return L.BC.bossCycleDebug.coreOf(SC.director({ required: false }))?.actorDoc ?? null; } catch { return null; } };
    L.isFrag = (c) => c?.tokenDoc?.actor?.flags?.[NS]?.conflictObject === "soul-fragment" || (L.BO.isBattlefieldObject(c?.actorDoc) && /Soul Fragment/i.test(c?.actorDoc?.name ?? ""));
    L.hp = (c) => Number(c?.actorDoc?.system?.props?.current_hp);
    L.guest = () => (SC.dc({ required: false })?.combatants ?? []).find((c) => !!c.actorDoc?.flags?.[NS]?.bdGuest) ?? null;
    L.rows = () => (SC.dc({ required: false })?.combatants ?? []).map((c) => ({ name: SC.base(c.actorDoc?.name ?? c.name), side: c.side, hp: L.hp(c), down: !!c.isDefeatedLive?.(), guest: !!c.actorDoc?.flags?.[NS]?.bdGuest, frag: !!L.isFrag(c), counted: !!L.OI.countsForSideWipe(c), nox: !!L.ND.isNoxServant(c.actorDoc) }));
    L.fragsUp = () => L.rows().filter((r) => r.frag && r.hp > 0);
    L.snap = () => {
      const d = SC.director({ required: false }); const dc = d?.dCombat ?? null; const core = L.core(); const p = core?.system?.props ?? {}; const st = core ? L.BC.readState(core) : null;
      return J({ fsm: dc ? SC.state() : null, round: dc?.round ?? null, ended: !!dc?.ended, outcome: dc?.outcomeOverride ?? null, style: d?.ctx?.battleEndStyle?.style ?? null,
        core: core ? { hp: Number(p.current_hp), max: Number(p.max_hp) } : null, phase: st?.phase ?? null, cycle: st?.cycle ?? null, ascended: st?.ascended ?? null, oath: !!st?.oath,
        zp: dc ? Number(SC.actor(NID).system.props.zero_power_value) || 0 : null, held: (() => { try { return !!L.BC.BossCycle.holdsSideWipe(d, "party"); } catch { return null; } })() });
    };
    // the board A recipe shared by the end specs: lock tears Hina/Keren/Blanche (3 fragments), PCs healed, Nidhogg to 0 (engine does the fall)
    L.lockAndFall = async (ctx, S) => {
      const CER = await SC.mod("conflict-event/conflict-event-runtime.js"); const d = SC.director();
      SC.expect("park is Nidhogg's round-1 turn", [ctx.turn, ctx.round], "eq", [NID, 1], { path: "real" });
      await SC.downSummons();
      for (const n of ["Hina", "Keren", "Blanche"]) await SC.setHp(n, SC.snap(n).max - 40);
      await CER.runConflictEventAction(d, "lock", { tokens: ["Hina", "Keren", "Blanche"].map((n) => SC.combatant(n).tokenDoc) });
      await SC.sleep(1500);
      for (const n of ["Hina", "Keren", "Blanche"]) await SC.setHp(n, SC.snap(n).max);
      S.fragsLocked = L.fragsUp().map((r) => r.name);
      SC.pre("the lock tore 3 Soul Fragments", S.fragsLocked.length === 3, S.fragsLocked);
      await SC.setHp(NID, 0);
      S.A = true;
    };
  
    // ── the real end sequence, observed ─────────────────────────────────────────────────────────────────────────────────
    const E = (L.E = { prompts: [], clicked: null, hook: [], other: [], fsm: [], ends: [], last: null, endSnap: null, endRows: null, armedAt: null, leanBefore: null });
    L.armEnd = async ({ answer = true, delay = 700 } = {}) => {
      const d = SC.director(); const cx = d.ctx?.payload?.context;
      SC.pre("payload.context exists and lean can be switched off", !!cx && typeof cx === "object", { leanBefore: cx?.lean });
      E.leanBefore = cx.lean; cx.lean = false; E.armedAt = Date.now();
      SC.pre("lean is now false (BATTLE_ENDING will run runBattleEndSequence)", cx.lean === false, { was: E.leanBefore });
      SC.log.capture("be", /\[BattleEnd|BATTLE_ENDING|Sequence complete|SummaryUI/);
      SC.on("fu.battleEnd", (p) => { E.hook.push({ t: Date.now(), outcome: p?.outcome ?? null, returnSceneId: p?.returnSceneId ?? null, rounds: p?.totalRounds ?? null }); });
      const seen = new Set(); E._forms = new WeakSet();
      L._iv = setInterval(() => {
        try {
          const f = SC.dc({ required: false }) ? SC.state() : null; if (f && E.fsm[E.fsm.length - 1] !== f) E.fsm.push(f);
          const s = L.snap(); if (s.round != null) { E.last = s; if (s.ended && !E.endSnap) { E.endSnap = s; E.endRows = L.rows(); } }
          for (const el of document.querySelectorAll(".app.dialog, dialog[open], .window-app.dialog")) {
            const title = el.querySelector(".window-title")?.textContent?.trim() ?? el.id; const k = el.id || title;
            if (!seen.has(k) && !el.querySelector("#bdBattleEndForm")) { seen.add(k); E.other.push({ t: Date.now(), title, id: el.id, classes: el.className }); }
          }
          const form = document.querySelector("#bdBattleEndForm");
          if (form && !E._forms.has(form) && !E._pending) {
            E._pending = true; E._forms.add(form);
            const t0 = Date.now();
            setTimeout(() => {
              try {
                const app = form.closest(".app, .window-app, dialog") ?? form;
                const q = (s) => form.querySelector(s);
                const rec = J({ t: t0, sinceArm: t0 - E.armedAt, fsm: SC.dc({ required: false }) ? SC.state() : null, title: app.querySelector?.(".window-title")?.textContent?.trim() ?? null, appId: app.id ?? null, classes: app.className ?? null,
                  mode: q('input[name="mode"]:checked')?.value ?? null, modes: [...form.querySelectorAll('input[name="mode"]')].map((r) => r.value),
                  rewardRows: [...form.querySelectorAll('input[name^="exp_"]')].map((i) => ({ name: i.name, value: i.value, disabled: i.disabled })),
                  music: q('input[name="playMusic"]')?.checked ?? null, anim: q('input[name="playAnimation"]')?.checked ?? null, bgm: q('input[name="bgmName"]')?.value ?? null,
                  returnScene: q("#bd_returnSceneSel")?.selectedOptions?.[0]?.textContent ?? null, aboveBlack: !!app.classList?.contains("fud-battle-end-above-black"), zIndex: getComputedStyle(app).zIndex,
                  buttons: [...(app.querySelectorAll?.("button.dialog-button") ?? [])].map((b) => ({ key: b.dataset.button, cls: b.className, text: b.textContent.trim() })) });
                E.prompts.push(rec);
                if (answer) { const btn = app.querySelector('button.dialog-button[data-button="confirm"]'); if (btn) { btn.click(); E.clicked = Date.now(); } else E.clicked = "no confirm button"; }
              } catch (e) { E.prompts.push({ error: String(e?.message ?? e) }); }
              E._pending = false;
            }, delay);
          }
        } catch {}
      }, 100);
      // sim-run's `finally` calls api().stop() as soon as dc.ended reads true twice; that would tear the sequence down: hold it
      const bd = L.bd(); const hold = [];
      await SC.stub(bd, "stop", function (orig, ...a) { return (async () => { const t0 = Date.now(); try { await SC.until(() => !bd.isRunning?.(), 240000, { label: "director to stop by itself", quiet: true }); } catch {} hold.push(Date.now() - t0); return orig(...a); })(); });
      E.hold = hold;
    };
    L.disarm = () => { try { clearInterval(L._iv); } catch {} };
    L.report = () => J({ prompts: E.prompts, clicked: E.clicked, hook: E.hook, other: E.other, fsm: E.fsm, endSnap: E.endSnap, last: E.last, hold: E.hold, leanBefore: E.leanBefore,
      be: SC.log.lines("be").map((l) => l.s.slice(0, 220)) });
    // common end-path rows. `want` = {mode, outcome, summary:bool}
    L.assertEnd = (b, want, needs) => {
      const N = { path: "real", needs };
      SC.expect("the battle finished (no stall)", b.finished, "eq", true, N);
      SC.expect("the GM got exactly one Battle End prompt", E.prompts.filter((p) => !p.error).length, "eq", 1, { ...N, evidence: E.prompts });
      const p = E.prompts[0] ?? {};
      SC.expect("prompt auto-detected mode (checked radio)", p.mode ?? null, "eq", want.mode, { ...N, evidence: p });
      SC.expect("prompt is the '[BD] Battle End' Dialog with a Confirm button", [p.title ?? null, (p.buttons ?? []).some((x) => x.key === "confirm")], "eq", ["[BD] Battle End", true], { ...N, evidence: p });
      SC.expect("the prompt was answered through the UI (Confirm clicked)", typeof E.clicked === "number", "eq", true, { ...N, evidence: E.clicked });
      SC.expect("fu.battleEnd fired once with the confirmed outcome", E.hook.map((h) => h.outcome), "eq", [want.outcome], { ...N, evidence: E.hook });
      const be = SC.log.lines("be").map((l) => l.s);
      SC.expect("log: [BattleEnd] Sequence complete", be.some((s) => /Sequence complete/.test(s)), "eq", true, { ...N, evidence: be.slice(-12) });
      SC.expect("log: victory summary screen ran iff victory", be.some((s) => /SummaryUI\] Local render complete/.test(s)), "eq", !!want.summary, { ...N, evidence: be.slice(-12) });
      SC.expect("FSM went BATTLE_ENDING and no turn state after it", (() => { const i = E.fsm.indexOf("BATTLE_ENDING"); return i >= 0 && !E.fsm.slice(i + 1).some((s) => ["TURN_START", "DECLARE", "RESOLVE", "ROUND_END", "ROUND_START"].includes(s)); })(), "eq", true, { ...N, evidence: E.fsm.slice(-14) });
      SC.expect("the director is stopped and no directorState is left on any scene", [!!L.bd().isRunning?.(), game.scenes.some((s) => s.getFlag(NS, "directorState")), game.combats?.size ?? 0], "eq", [false, false, 0], { ...N });
      SC.expect("dc.end() was called exactly once", SC.endCalls().length, "eq", 1, { ...N, evidence: SC.endCalls().map((e) => ({ round: e.round })) });
      SC.expect("prompt answered -> sequence done in < 150 s", E.hook[0] && typeof E.clicked === "number" ? (E.hook[0].t - E.clicked) / 1000 : null, "between", [0, 150], { ...N, evidence: { clicked: E.clicked, hook: E.hook[0]?.t ?? null } });
    };
    return L;
  }

  // ── the boards ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const board = { NS, NID, PCS };
  let _nox = null, _end = null, _cut = null;
  /** the Nox lib (snap/core/zp/noxAEs/park), initialised once per page */
  board.nox = async () => (_nox ??= await noxLib(SC).init());
  /** the end-path lib (snap/rows/fragsUp/guest/armEnd/assertEnd/report/E), initialised once per page */
  board.end = async () => (_end ??= await endLib(SC).init());
  const frags = () => Object.fromEntries(PCS.map((n) => { let f = []; try { f = SC.fragmentsOf(n).map(({ _tok, ...r }) => r); } catch { /* none */ } return [n, f]; }));

  /** Register a barrier at Nidhogg's round-1 DECLARE (BEFORE SC.startBattle). `build(ctx)` runs there; its return value is
   *  the summary. Returns a state object {done, summary, error}: `await SC.until(() => st.done || b.finished, 240000)`.
   *  opts: {caster=NID, targets=["Hina"], when, round1=true (asserts the park is round 1)} */
  board.atR1 = (label, build, { caster = NID, targets = ["Hina"], when, round1 = true } = {}) => {
    const st = { done: false, summary: null, error: null };
    SC.atBarrier(label, async (ctx) => {
      if (round1) SC.expect("park is Nidhogg's round-1 turn", [ctx.turn, ctx.round], "eq", [NID, 1], { path: "real" });
      try { st.summary = J(await build(ctx, st)); } catch (e) { st.error = String(e?.message ?? e); st.done = true; throw e; }
      st.done = true;
      return null;
    }, { caster, targets, ...(when ? { when } : {}) });
    return st;
  };
  /** SC.startBattle with the Nidhogg defaults. event:"soul-tithe" | null (= noCrystalBattle). */
  board.battle = ({ event = "soul-tithe", maxRounds = 6, scene = "Valley_Battlemap003", skipAnimations = false, enemies = [NID], ...rest } = {}) =>
    SC.startBattle({ enemies, ...(event ? { conflictEvent: event } : {}), maxRounds, scene, skipAnimations, ...rest });
  /** A battle with NO conflict event = no crystal core at all (Wailing Breath gate etc.). */
  board.noCrystalBattle = (o = {}) => board.battle({ ...o, event: null, skipAnimations: o.skipAnimations ?? true });

  /** In a barrier: down the summons, optionally TEAR some PCs with the REAL Soul Tithe lock (wounded first, healed after),
   *  then convert `servants` to Nox Servants through the real settle. servants: ["Zarg"] = one settle call;
   *  [["Keren","Blanche","Zarg"],["Hina"]] = one call per group, in order (Hina last = the Oath trigger).
   *  opts: {tear:[names], servants:[names|[names]], tearHp=40, downSummons=true}. Returns {fragments, nox, zp}. */
  board.noxBoard = async ({ tear = [], servants = [], tearHp = 40, downSummons = true } = {}) => {
    if (downSummons) await SC.downSummons();
    if (tear.length) {
      const CER = await SC.mod("conflict-event/conflict-event-runtime.js"); const d = SC.director();
      for (const n of tear) await SC.setHp(n, SC.snap(n).max - tearHp);
      await CER.runConflictEventAction(d, "lock", { tokens: tear.map((n) => SC.combatant(n).tokenDoc) });
      await SC.sleep(1500);
    }
    const groups = servants.length && Array.isArray(servants[0]) ? servants : servants.length ? [servants] : [];
    for (const g of groups) await SC.servants(g);
    for (const n of tear) await SC.setHp(n, SC.snap(n).max);
    const L = await board.nox();
    return { fragments: frags(), nox: Object.fromEntries(PCS.map((n) => [n, L.noxAEs(n)])), zp: L.zp(), servants: groups.flat(), torn: tear };
  };
  /** The Army cast board: `fragments` PCs (Hina, Keren, Blanche order) torn by the real lock, `permanent` Servants (Zarg first)
   *  = permanent fragments. Asserts one fragment per owner (permanent only for the Servants). Returns {frag, shape}. */
  board.armyCast = async ({ fragments = 3, permanent = 1 } = {}) => {
    const torn = ["Hina", "Keren", "Blanche"].slice(0, fragments);
    const perm = PCS.filter((n) => !torn.includes(n)).slice(0, permanent);
    if (perm.length < permanent || torn.length < fragments) throw new Error(`armyCast: cannot field ${fragments} fragments + ${permanent} permanent from ${PCS.join(",")}`);
    const r = await board.noxBoard({ tear: torn, servants: perm });
    const owners = [...torn, ...perm];
    const shape = JSON.stringify(owners.map((n) => [n, r.fragments[n].length, r.fragments[n][0]?.permanent ?? null]));
    const want = JSON.stringify(owners.map((n) => [n, 1, perm.includes(n)]));
    SC.pre("one fragment per owner (Servants permanent)", shape === want, { shape, want });
    return { frag: r.fragments, shape, torn, permanent: perm };
  };
  /** Crystal core to pct of max (0-100) / broken (HP 0). Return SC.core's {hp,max,state}. Needs the soul-tithe event. */
  board.crystalAt = (pct) => SC.core(pct);
  board.crystalBroken = () => SC.core({ hp: 0 });
  /** In a barrier, after the lock+fall board: the "held party wipe" state. Core to full (unless coreFull:false), summons down,
   *  one fragment kept up (re-locks a wounded Hina if round 1's are spent), all 4 PCs down through the real settle,
   *  Kalina downed (kalina:true). Does NOT break the crystal (call crystalBroken). Returns {rows, snap, fragsAtB, kalina}. */
  board.heldWipe = async ({ kalina = true, coreFull = true, relockHp = 25 } = {}) => {
    const L = await board.end(); const d = SC.director();
    if (coreFull) await SC.core(100);
    await SC.downSummons();
    if (!L.fragsUp().length) {
      const CER = await SC.mod("conflict-event/conflict-event-runtime.js");
      await SC.setHp("Hina", SC.snap("Hina").max - relockHp);
      await CER.runConflictEventAction(d, "lock", { tokens: [SC.combatant("Hina").tokenDoc] });
      await SC.sleep(1200);
    }
    const fragsAtB = L.fragsUp();
    await SC.fall(PCS, { events: 1, settle: true });
    await SC.sleep(1500);
    const out = { rows: L.rows(), snap: L.snap(), fragsAtB, kalina: null };
    if (kalina) {
      const k = L.guest(); if (!k) throw new Error("heldWipe: Kalina (guest) is not on the board");
      await k.actorDoc.update({ "system.props.current_hp": 0 }, { fuHpFloorBypass: true });
      await SC.sweep(); await SC.sleep(500);
      out.kalina = { hp: L.hp(k), down: !!k.isDefeatedLive?.() };
    }
    return J(out);
  };
  /** Real end sequence + auto-answered "[BD] Battle End" prompt (lean off, stop held). Returns the end lib (L.report(), L.assertEnd,
   *  L.disarm in a finally, L.E). */
  board.armEnd = async (o = {}) => { const L = await board.end(); await L.armEnd(o); return L; };
  /** Hold every cut-in broadcast forever (the engine caps a cut-in at 6 s); the state before the cut-in is parked. */
  board.holdCutin = async () => { const held = []; const h = await SC.stub(FUCompanion.api, "cutinBroadcast", function () { held.push(Date.now()); return new Promise(() => {}); }); _cut = { held, h }; return { held: () => held.length }; };
  board.releaseCutin = () => { const n = _cut?.held.length ?? 0; _cut?.h.restore(); _cut = null; return { held: n }; };
  /** pauseAt + carry: pause when pred() is truthy, carry the gate as `name` (and the dump as a note). pred may return {abort:"why"}.
   *  Returns the pauseAt result {hit, paused, dump}. */
  board.f5At = async (pred, { name = "gate", timeout = 300000, label = "f5At predicate" } = {}) => {
    const gate = await SC.pauseAt(pred, { timeout, label });
    SC.carry(name, { hit: gate?.hit ?? null, state: gate?.dump?.live?.state ?? null, round: gate?.dump?.live?.round ?? null, current: gate?.dump?.live?.current ?? null });
    SC.note(name + "Dump", gate?.dump ?? null);
    return gate;
  };
  return board;
}
/** params for a spec: `params: boardParams()` then in a check `const B = (0, eval)("(" + params.boardsSrc + ")")(SC);` */
export const boardParams = () => ({ boardsSrc: installBoards.toString() });
