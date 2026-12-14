// Illusionist · Orator · Tinkerer animations: the migration on the real data, then every take resolved the way the BD resolves
// it (resolveAnimationSpec on a forged action result with real menu-pick labels / soloSpec for the play_animation takes) and
// PLAYED on the real board (playScriptNoGate: the real runtime, tokens, phantasm tokens hidden). Runner only, canvas ON.
//   FVTT_HEADLESS=true node bin/run.mjs --snapshot snap-ilt --port 30331 --code feat/ilt-anims --eval <this> --dump <out>
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEREN = "gdJZ1L1kv5mjTTMr";
const out = { steps: {}, fails: [], errors: [], migration: [], cases: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error, oW = console.warn;
console.error = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.stack ?? x?.message ?? "")).join(" "); if (out.errors.length < 80) out.errors.push("E " + s.slice(0, 400)); } catch {} return oE(...a); };
console.warn = (...a) => { try { const s = a.map((x) => (typeof x === "string" ? x : x?.stack ?? x?.message ?? "")).join(" "); if (/move-engine|BD Anim|ilt/i.test(s) && out.errors.length < 80) out.errors.push("W " + s.slice(0, 400)); } catch {} return oW(...a); };
try {
  for (let i = 0; i < 240 && !(game.ready && canvas?.ready); i++) await wait(250);
  await wait(1500);
  const DA = await import(`/modules/${NS}/scripts/battle-director/director-animation.js`);
  const AT = await import(`/modules/${NS}/scripts/battle-director/attack-takeover.js`);
  const SN = await import(`/modules/${NS}/scripts/battle-director/snapshot.js`);

  // ── 1. the migration
  const keren = game.actors.get(KEREN);
  const kerenBefore = keren ? JSON.stringify(keren.items.map((i) => [i.id, i.flags?.[NS]?.animSolo ?? null, String(i.system?.props?.animation_script ?? "").length])) : null;
  const mig = await import(`/modules/${NS}/data-migrations/2026-12-14-ilt-anims.js`);
  await mig.migrate(game, (l) => out.migration.push(l));
  const again = []; await mig.migrate(game, (l) => again.push(l));
  ok("migration: second run changes nothing", !again.some((l) => l.startsWith("~")), again);
  ok("migration: nothing failed", !out.migration.some((l) => l.startsWith("!")), out.migration.filter((l) => l.startsWith("!")));
  ok("Keren: not one item touched", keren && JSON.stringify(keren.items.map((i) => [i.id, i.flags?.[NS]?.animSolo ?? null, String(i.system?.props?.animation_script ?? "").length])) === kerenBefore);
  const W = (id) => game.items.get(id);
  ok("world Dread: animSolo", W("PdMEWL0xZ4Hqg1D5")?.flags?.[NS]?.animSolo?.move === "dread");
  ok("world Gadgets: vial toss cleared + animSolo", !String(W("1w2LjUOVhlbLR8nn")?.system?.props?.animation_script ?? "").trim() && W("1w2LjUOVhlbLR8nn")?.flags?.[NS]?.animSolo?.move === "gadgets");
  const g = W("1w2LjUOVhlbLR8nn"), gRows = Object.values(g?.system?.props?.effect_table ?? {}).filter((r) => r && !r.$deleted);
  ok("Gadgets: 9 infusion steps + override ending", gRows.filter((r) => /^inf_anim_/.test(r.effect_label) && r.effect_kind === "play_animation").length === 9 && gRows.some((r) => r.effect_label === "mt_ov_anim"),
    gRows.filter((r) => r.effect_kind === "play_animation").map((r) => r.effect_label + "→" + r.action_ref));
  ok("Gadgets: cryo chain", gRows.find((r) => r.effect_label === "inf_cryo")?.chain_steps === "inf_pay,inf_anim_cryo,inf_el_ice,inf_plus5", gRows.find((r) => r.effect_label === "inf_cryo")?.chain_steps);
  const cRows = Object.values(W("NFUSXxaEzGc0wlJb")?.system?.props?.effect_table ?? {}).filter((r) => r && !r.$deleted);
  ok("Condemn: chain", cRows.find((r) => r.effect_label === "cdm_root")?.chain_steps === "cdm_contest, cdm_anim, cdm_mp, cdm_pick", cRows.find((r) => r.effect_label === "cdm_root")?.chain_steps);
  const brk = (it) => /Break\.ogg/.test(String(it?.system?.props?.animation_script ?? ""));
  const ill = game.actors.getName("Illusionist");
  ok("Break gone: world + class Multi Shatter / Illusory Shield", !brk(W("bbEv9kibtZscX9eJ")) && !brk(W("MfBexg3RMmrBmeyO")) && !brk(ill?.items.getName("Multi Shatter")) && !brk(ill?.items.getName("Illusory Shield")));
  ok("Break null-safe line in Illusory Shield", String(W("MfBexg3RMmrBmeyO")?.system?.props?.animation_script ?? "").includes("...(cfg.s.brk ? [{ at: brk"));
  const fafCondemn = game.actors.find((a) => /Fafnir/.test(a.name) && a.items.getName("Condemn"))?.items.getName("Condemn");
  ok("Fafnir's own Condemn untouched", !fafCondemn || !fafCondemn.flags?.[NS]?.animSolo);

  // ── 2. a board: the caster with the class sheets' copies, foes, allies, three phantasm tokens
  const scene = canvas.scene;
  const caster = game.actors.getName("Test Caster");
  const sheets = ["Illusionist", "Orator", "Tinkerer"].map((n) => game.actors.getName(n)).filter(Boolean);
  const NAMES = ["Create Phantasm: Dread", "Create Phantasm: Mockery", "Create Phantasm: Numen", "Mirage Blitz", "Spectral Light", "Vital Sacrifice", "Essence Sacrifice", "Phantasmal Recovery", "Placebo Energy", "Condemn", "Encourage", "Unexpected Ally", "Gadgets"];
  for (const n of NAMES) { if (caster.items.getName(n)) continue; const src = sheets.map((s) => s.items.getName(n)).find(Boolean); if (src) { const d = src.toObject(); delete d._id; await caster.createEmbeddedDocuments("Item", [d]); } }
  await wait(500);
  ok("caster: every class copy carries animSolo", NAMES.every((n) => caster.items.getName(n)?.flags?.[NS]?.animSolo?.family === "ilt"), NAMES.filter((n) => !caster.items.getName(n)?.flags?.[NS]?.animSolo));
  const W0 = scene.dimensions.sceneRect, gs = scene.grid.size;
  const at = (fx, fy) => ({ x: Math.round(W0.x + W0.width * fx), y: Math.round(W0.y + W0.height * fy) });
  const mk = async (actor, p, extra = {}) => { const td = await actor.getTokenDocument({ ...p, ...extra }); const [doc] = await scene.createEmbeddedDocuments("Token", [td.toObject()]); return doc; };
  for (const t of [...scene.tokens]) if (["Test Caster", "Test Target Enemy", "Test Target Ally", "Fox fire"].includes(t.actor?.name)) await t.delete();
  const cT = await mk(caster, at(.62, .55), { disposition: 1 });
  const foe = game.actors.getName("Test Target Enemy"), ally = game.actors.getName("Test Target Ally");
  const foes = [await mk(foe, at(.25, .45), { disposition: -1, actorLink: false }), await mk(foe, at(.22, .6), { disposition: -1, actorLink: false }), await mk(foe, at(.3, .7), { disposition: -1, actorLink: false })];
  const allies = [await mk(ally, at(.72, .42), { disposition: 1, actorLink: false }), await mk(ally, at(.74, .68), { disposition: 1, actorLink: false })];
  const fox = game.actors.getName("Fox fire") ?? ally;   // any body will do: the flags make it a phantasm
  const ph = [];
  if (fox) for (const [fx, fy] of [[.52, .5], [.55, .38], [.5, .66]]) ph.push(await mk(fox, at(fx, fy), { disposition: 1, actorLink: false, flags: { [NS]: { isPhantasm: true, summonedBy: caster.uuid } } }));
  await wait(1500);
  ok("board: 3 phantasm tokens", ph.length === 3);
  const U = (d) => d.uuid;
  const attacker = { tokenUuid: cT.uuid, actorUuid: caster.uuid };

  // ── 3. every turn take: resolveAnimationSpec on a forged action result, then played on the board
  const play = async (label, spec, fallbackTargets) => {
    globalThis.__MOVE_RUNS = []; const e0 = out.errors.length, t0 = performance.now();
    let plan = null; try { plan = JSON.parse(spec?.variant ?? "null"); } catch {}
    const targets = spec?.targetTokenUuids ?? fallbackTargets;
    const res = spec?.hasScript ? await Promise.race([DA.playScriptNoGate({ script: spec.script, casterTokenUuid: cT.uuid, targetTokenUuids: targets, variant: spec.variant }), wait(30000).then(() => ({ played: false, reason: "TIMEOUT" }))]) : { played: false, reason: "no script" };
    for (let i = 0; i < 150 && res?.played && !(globalThis.__MOVE_RUNS || []).some((r) => r.key === "il_play"); i++) await wait(100);   // the outer script fires MOVE_PLAY without awaiting it
    if (res?.played) await wait(500);
    const run = (globalThis.__MOVE_RUNS || []).find((r) => r.key === "il_play");
    const c = { plan, targets: (targets || []).length, res, ms: Math.round(performance.now() - t0), run: run ? { end: run.end, total: run.total, gate: run.gate, warnings: run.warnings, beats: (run.trace || []).filter((e) => e.type === "beat").map((e) => e.name) } : null, errors: out.errors.slice(e0) };
    out.cases[label] = c; await wait(300);
    return c;
  };
  const turn = async (label, name, { picks = {}, vars = {}, ptargets = {}, targets = [], kind = "Skill", weapon = null } = {}) => {
    const it = caster.items.getName(name);
    const ar = { kind, skillUuid: weapon ? null : it.uuid, weapon, attacker, targets: targets.map((u) => ({ tokenUuid: u })), preActivateMenuPicks: picks, preActivateVars: vars, preActivateTargets: ptargets };
    const spec = await DA.resolveAnimationSpec(ar, { allowDefault: true });
    return play(label, spec, targets);
  };
  const expect = (label, c, m, check = () => true) => ok(label, c.res?.played && c.run && c.plan?.m === m && !c.errors.some((e) => e.startsWith("E")) && check(c), { plan: c.plan, res: c.res, run: c.run, errors: c.errors });

  expect("Dread (new, Shaken)", await turn("dread", "Create Phantasm: Dread", { picks: { dread_cx: ["Create a new Phantasm"], dread_status: ["Shaken"] }, targets: [U(foes[0])] }), "dread", (c) => c.plan.st === 1 && c.plan.ex === 0);
  expect("Dread (existing)", await turn("dread-ex", "Create Phantasm: Dread", { picks: { dread_cx: ["Command an existing Phantasm"], dread_status: ["Weak"] }, ptargets: { dread_existing: [U(ph[0])] }, targets: [U(foes[0])] }), "dread", (c) => c.plan.ex === 1 && c.targets === 2);
  expect("Mockery (again)", await turn("mockery", "Create Phantasm: Mockery", { picks: { mock_cx: ["Command an existing Phantasm"] }, ptargets: { mock_existing: [U(ph[1])] }, targets: [U(foes[0])] }), "mockery", (c) => c.plan.again === 1);
  expect("Numen (Diablos)", await turn("numen", "Create Phantasm: Numen", { picks: { numen_essence: ["Diablos (Dark)"] }, targets: [cT.uuid] }), "numen", (c) => c.plan.ess === 2 && c.targets === 0);
  expect("Mirage Blitz (3 field phantasms)", await turn("blitz", "Mirage Blitz", { targets: [U(foes[0])] }), "blitz", (c) => c.targets === 4 && c.plan.nt === 1);
  expect("Spectral Light (Dazed)", await turn("spectral", "Spectral Light", { picks: { sl_status: ["Dazed"] }, targets: foes.map(U) }), "spectral", (c) => c.plan.st === 0 && c.targets === 6);
  expect("Vital Sacrifice (2 picked)", await turn("vital", "Vital Sacrifice", { ptargets: { vs_pick: [U(ph[0]), U(ph[2])] }, targets: allies.map(U) }), "vital", (c) => c.targets === 4);
  expect("Essence Sacrifice", await turn("essence", "Essence Sacrifice", { ptargets: { es_pick: [U(ph[1])] }, targets: [U(allies[0])] }), "essence", (c) => c.targets === 2);
  expect("Phantasmal Recovery", await turn("precover", "Phantasmal Recovery", { ptargets: { prc_pick: [U(ph[2])] }, targets: [cT.uuid] }), "precover", (c) => c.targets === 1 && c.plan.nt === 0);
  expect("Placebo Energy", await turn("placebo", "Placebo Energy", { targets: [...allies.map(U), cT.uuid] }), "placebo", (c) => c.targets === 2);
  expect("Condemn (turn, Dazed)", await turn("condemn", "Condemn", { picks: { cdm_pick: ["Dazed"] }, targets: [U(foes[1])] }), "condemn_turn", (c) => c.plan.st === 0);
  expect("Encourage (Insight)", await turn("encourage", "Encourage", { picks: { enc_pick: ["Insight"] }, targets: [U(allies[0])] }), "encourage", (c) => c.plan.attr === 1);
  expect("Unexpected Ally", await turn("ally", "Unexpected Ally", { targets: [U(foes[2])] }), "ally");
  expect("Gadgets: Superior Alchemy, every enemy, fire", await turn("alchemy", "Gadgets", { picks: { gadget_active_root: ["Alchemy"], alc_mix: ["Superior mix (5 IP · 4d20)"], alc_eff: ["7 — fire damage"] }, vars: { alc_t: 18 }, ptargets: { alc_tgt: foes.map(U) }, targets: [cT.uuid] }),
    "alchemy", (c) => c.plan.tier === 2 && c.plan.tgt === 3 && c.plan.eff === 2 && c.targets === 3);
  expect("Gadgets: Basic Alchemy on self, heal", await turn("alchemy-self", "Gadgets", { picks: { gadget_active_root: ["Alchemy"], alc_mix: ["Basic mix (3 IP · 2d20)"], alc_eff: ["Any — recover 30 HP"] }, vars: { alc_t: 3 }, ptargets: { alc_tgt: [cT.uuid] }, targets: [cT.uuid] }),
    "alchemy", (c) => c.plan.self === 1 && c.plan.eff === 1 && c.targets === 0);
  expect("Gadgets: Magicannon readied", await turn("cannon-ready", "Gadgets", { picks: { gadget_active_root: ["Magitech"], mt_menu: ["Magicannon (3 IP)"], mt_cn_el: ["Fire"] }, targets: [cT.uuid] }), "cannon_ready");
  expect("Gadgets: Magisphere", await turn("sphere", "Gadgets", { picks: { gadget_active_root: ["Magitech"], mt_menu: ["Magisphere (2 IP)"] }, targets: [cT.uuid] }), "magicsphere");
  expect("Gadgets: Magitech Override (clamp)", await turn("override", "Gadgets", { picks: { gadget_active_root: ["Magitech"], mt_menu: ["Magitech Override (10 MP)"] }, ptargets: { mt_ov_pick: [U(foes[0])] }, targets: [cT.uuid] }), "override_turn", (c) => c.targets === 1);
  expect("Gadgets: release (nothing)", await turn("release", "Gadgets", { picks: { gadget_active_root: ["Magitech"], mt_menu: ["Release your construct"] }, targets: [cT.uuid] }), "none");

  // ── 4. the Magicannon attack: a virtual attack from the Gadgets AE plays Gadgets' cannon shot
  const gad = caster.items.getName("Gadgets"), tmpl = gad?.effects?.find((e) => e.name === "Magicannon (Fire)");
  if (tmpl) { const d = tmpl.toObject(); delete d._id; d.disabled = false; d.transfer = false; await caster.createEmbeddedDocuments("ActiveEffect", [d]); await wait(400); }
  const va = SN.resolveVirtualAttacks(caster).find((v) => /Magicannon/.test(v.name));
  ok("Magicannon virtual attack points at Gadgets", va?.animationItemUuid === gad?.uuid, { va: va && { name: va.name, anim: va.animationItemUuid }, gad: gad?.uuid });
  if (va) expect("Magicannon attack", await turn("magicannon", "Gadgets", { kind: "Attack", weapon: { ...va }, targets: [U(foes[0])] }), "magicannon");

  // ── 5. the play_animation takes (later in the action: no action result)
  const solo = async (label, name, variant, targets) => play(label, { hasScript: true, ...(await AT.soloSpec(caster.items.getName(name), variant)) }, targets);
  expect("Condemn won (Shaken stashed by a turn)", (await turn("condemn2", "Condemn", { picks: { cdm_pick: ["Shaken"] }, targets: [U(foes[1])] }), await solo("condemn-won", "Condemn", "condemn_won", [U(foes[1])])), "condemn_won", (c) => c.plan.st === 1);
  expect("Condemn won, no loser (nothing)", await solo("condemn-won-0", "Condemn", "condemn_won", []), "condemn_won", (c) => (c.run.beats || []).length === 0);
  expect("Override end", await solo("override-end", "Gadgets", "override_end", [U(foes[0])]), "override_end");
  for (const inf of ["cryo", "venom", "vampire"]) expect("Infusion " + inf, await solo("inf-" + inf, "Gadgets", "inf_" + inf, [U(foes[0])]), "infusion");

  // ── 6. the phantasm tokens come back after a take that does not spend them (Blitz) — renderable on this client
  out.phantasmsVisible = ph.map((d) => { const t = d.object; return t ? { renderable: t.renderable, meshAlpha: t.mesh?.alpha, alpha: d.alpha } : null; });
} catch (e) { out.fails.push("threw: " + String(e?.stack ?? e).slice(0, 800)); }
return out;
