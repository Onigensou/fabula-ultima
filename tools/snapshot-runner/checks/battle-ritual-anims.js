// Rituals in battle animations: the migration (animSolo on the three Objectives, a second run changes nothing), then every
// take resolved the way the BD resolves it (resolveAnimationSpec on a forged Objective action result: the real pick labels,
// a real ritual clock and caster flag, the roll) and PLAYED on the real board (playScriptNoGate). Runner only, canvas ON.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true node ../snapshot-runner/bin/run.mjs --snapshot snap-hfa --port 30343 \
//     --code feat/battle-rituals --fast --eval ../snapshot-runner/checks/battle-ritual-anims.js --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], migration: [], cases: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error, oW = console.warn;
console.error = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.stack ?? x?.message ?? "")).join(" "); if (out.errors.length < 80) out.errors.push("E " + s.slice(0, 400)); } catch {} return oE(...a); };
console.warn = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.stack ?? x?.message ?? (() => { try { return JSON.stringify(x); } catch { return ""; } })())).join(" "); if (/move-engine|BD Anim|ritual/i.test(s) && out.errors.length < 80) out.errors.push("W " + s.slice(0, 400)); } catch {} return oW(...a); };
try {
  for (let i = 0; i < 240 && !(game.ready && canvas?.ready); i++) await wait(250);
  await wait(1500);
  const DA = await import(`/modules/${NS}/scripts/battle-director/director-animation.js`);
  globalThis.__MOVE_TRACE_ON = true;   // the beat-clock trace, for the diff against the mockup's

  // ── 1. the migration
  const mig = await import(`/modules/${NS}/data-migrations/2026-12-14-battle-rituals.js`);
  const r1 = await mig.migrate(game, (l) => out.migration.push(l));
  const r2 = await mig.migrate(game, () => {});
  out.migration.push(r1?.summary, r2?.summary);
  ok("migration: second run changes nothing", !/created|updated/.test(String(r2?.summary ?? "")), r2?.summary);
  const OBJ = (id) => game.items.find((i) => i.flags?.[NS]?.coreAction === "objective:" + id);
  for (const [id, mv] of [["ritual_begin", "begin"], ["ritual_channel", "channel"], ["ritual_complete", "complete"]])
    ok(`${id}: animSolo ${mv}`, OBJ(id)?.flags?.[NS]?.animSolo?.family === "ritual" && OBJ(id)?.flags?.[NS]?.animSolo?.move === mv, OBJ(id)?.flags?.[NS]?.animSolo);

  // ── 2. a board: Keren (the ritual caster), Hina (a helper), a foe; Keren's live Medium Elementalism ritual
  const scene = canvas.scene;
  const keren = game.actors.getName("Keren"), hina = game.actors.getName("Hina");
  const W0 = scene.dimensions.sceneRect;
  const at = (fx, fy) => ({ x: Math.round(W0.x + W0.width * fx), y: Math.round(W0.y + W0.height * fy) });
  const mk = async (actor, p, extra = {}) => { const td = await actor.getTokenDocument({ ...p, ...extra }); const [doc] = await scene.createEmbeddedDocuments("Token", [td.toObject()]); return doc; };
  for (const t of [...scene.tokens]) if (["Keren", "Hina", "Test Target Enemy"].includes(t.actor?.name)) await t.delete();
  const kT = await mk(keren, at(.62, .5), { disposition: 1 });
  const hT = await mk(hina, at(.74, .62), { disposition: 1 });
  await mk(game.actors.getName("Test Target Enemy"), at(.25, .5), { disposition: -1, actorLink: false });
  await wait(1500);
  const clocks = globalThis.FUCompanion.api.clocks;
  await keren.unsetFlag(NS, "battleRitual");
  const clock = await clocks.create(clocks.preset.progress({ name: "Keren's Ritualism Ritual", sections: 6, lifecycle: clocks.LIFECYCLE.COMBAT, requiresAction: true,
    tags: ["ritual", "ritual-caster:" + keren.uuid], check: { attrA: "INS", attrB: "WLP", dl: 10, hiddenDl: false } }));
  await keren.setFlag(NS, "battleRitual", { clockId: clock.id, discipline: "ritualism", potency: "medium", area: "individual", sections: 6, attrs: ["INS", "WLP"] });
  ok("board: Keren's ritual clock", !!clock?.id, clock?.id);

  // ── 3. every take
  const play = async (label, spec, by) => {
    globalThis.__MOVE_RUNS = []; const e0 = out.errors.length, t0 = performance.now();
    let plan = null; try { plan = JSON.parse(spec?.variant ?? "null"); } catch {}
    const targets = spec?.targetTokenUuids ?? [];
    const res = spec?.hasScript ? await Promise.race([DA.playScriptNoGate({ script: spec.script, casterTokenUuid: by.uuid, targetTokenUuids: targets, variant: spec.variant }), wait(30000).then(() => ({ played: false, reason: "TIMEOUT" }))]) : { played: false, reason: "no script" };
    for (let i = 0; i < 150 && res?.played && !(globalThis.__MOVE_RUNS || []).some((r) => r.key === "rt_play"); i++) await wait(100);
    if (res?.played) await wait(500);
    const run = (globalThis.__MOVE_RUNS || []).find((r) => r.key === "rt_play");
    const c = { plan, targets, res, ms: Math.round(performance.now() - t0), run: run ? { end: run.end, total: run.total, gate: run.gate, warnings: run.warnings, beats: (run.trace || []).filter((e) => e.type === "beat").map((e) => e.name), trace: run.trace } : null, errors: out.errors.slice(e0) };
    out.cases[label] = c; await wait(300);
    return c;
  };
  const act = async (label, id, by, { picks = {}, roll = {} } = {}) => {
    const it = OBJ(id);
    const ar = { kind: "Objective", objectiveId: id, skillUuid: it.uuid, attacker: { tokenUuid: by.uuid, actorUuid: by.actor.uuid }, targets: [{ tokenUuid: by.uuid }],
      preActivateMenuPicks: picks, roll: { total: 0, isCrit: false, isFumble: false, ...roll } };
    return play(label, await DA.resolveAnimationSpec(ar, { allowDefault: true }), by);
  };
  // the rune ring's clip is not on Forge until the upload (owed): its load errors are listed apart, not counted
  const FORGE_OWED = /Invalid Asset .*pxfx_aeg_runes_|Access Unauthorized/;
  out.forgeOwed = new Set();
  const expect = (label, c, m, check = () => true) => { for (const e of c.errors) if (FORGE_OWED.test(e)) out.forgeOwed.add((/pxfx_aeg_runes_[a-z]+/.exec(e) || ["forge auth"])[0]);
    return ok(label, c.res?.played && c.run && c.plan?.m === m && !c.errors.some((e) => e.startsWith("E") && !FORGE_OWED.test(e)) && check(c), { plan: c.plan, targets: c.targets, res: c.res, run: c.run && { ...c.run, trace: undefined }, errors: c.errors }); };
  const FILL = ["Fill: Keren's Ritualism Ritual"];

  expect("Begin: Ritualism, 12 (success)", await act("begin-rit-ok", "ritual_begin", kT, { picks: { rb_disc: ["Ritualism"] }, roll: { total: 12 } }), "begin", (c) => c.plan.disc === 4 && c.plan.res === 0);
  expect("Begin: Ritualism, 6 (miss)", await act("begin-rit-miss", "ritual_begin", kT, { picks: { rb_disc: ["Ritualism"] }, roll: { total: 6 } }), "begin", (c) => c.plan.disc === 4 && c.plan.res === 1);
  expect("Begin: Chimerism, first push 12 (success)", await act("begin-ok", "ritual_begin", hT, { picks: { rb_disc: ["Chimerism"], rb_pot: ["Medium"], rb_area: ["Individual"] }, roll: { total: 12 } }), "begin", (c) => c.plan.disc === 1 && c.plan.res === 0);
  expect("Begin: Spiritism, 7 (miss)", await act("begin-miss", "ritual_begin", hT, { picks: { rb_disc: ["Spiritism"] }, roll: { total: 7 } }), "begin", (c) => c.plan.disc === 5 && c.plan.res === 1);
  expect("Begin: a crit at 4 succeeds", await act("begin-crit", "ritual_begin", hT, { picks: { rb_disc: ["Arcanism"] }, roll: { total: 4, isCrit: true } }), "begin", (c) => c.plan.disc === 0 && c.plan.res === 0);
  expect("Channel: Hina into Keren's clock (ally, success)", await act("channel-ally", "ritual_channel", hT, { picks: { rc_pick: FILL }, roll: { total: 13 } }), "channel_ally", (c) => c.plan.disc === 4 && c.plan.res === 0 && c.targets[0] === kT.uuid);
  expect("Channel: Hina, fumble (miss)", await act("channel-ally-miss", "ritual_channel", hT, { picks: { rc_pick: FILL }, roll: { total: 15, isFumble: true } }), "channel_ally", (c) => c.plan.res === 1);
  expect("Channel: Keren herself, 9 (miss)", await act("channel-self", "ritual_channel", kT, { picks: { rc_pick: FILL }, roll: { total: 9 } }), "channel", (c) => c.plan.disc === 4 && c.plan.res === 1 && c.targets.length === 0);
  expect("Complete: 12 vs DL 10 (success)", await act("complete-ok", "ritual_complete", kT, { picks: { rx_mat: ["No material"] }, roll: { total: 12 } }), "complete", (c) => c.plan.disc === 4 && c.plan.res === 0);
  expect("Complete: 8 vs DL 10 (twisted)", await act("complete-twist", "ritual_complete", kT, { roll: { total: 8 } }), "complete", (c) => c.plan.res === 1);
  // beat names: the approved moves' own beats after "the board"
  ok("beats: begin = the mockup's 4", JSON.stringify(out.cases["begin-ok"]?.run?.beats) === JSON.stringify(["the board", "Step forward", "Draw the circle", "First push", "Settle"]), out.cases["begin-ok"]?.run?.beats);
  ok("beats: channel ally = the mockup's 3", JSON.stringify(out.cases["channel-ally"]?.run?.beats) === JSON.stringify(["the board", "Reach out", "The thread", "Settle"]), out.cases["channel-ally"]?.run?.beats);
  ok("beats: complete = the mockup's 4", JSON.stringify(out.cases["complete-ok"]?.run?.beats) === JSON.stringify(["the board", "Hands up", "Charge", "Release", "Settle"]), out.cases["complete-ok"]?.run?.beats);

  out.forgeOwed = [...out.forgeOwed];
  await keren.unsetFlag(NS, "battleRitual");
  try { await clocks.destroy(clock.id); } catch {}
} catch (e) { out.fails.push("threw: " + String(e?.stack ?? e).slice(0, 800)); }
return out;
