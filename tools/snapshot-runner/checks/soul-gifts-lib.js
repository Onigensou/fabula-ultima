// Shared helper of the soul-gifts-*.js checks (not a check itself). The runner's server serves the Data/ tree, so a
// check loads it in the page: (await import("/tools/snapshot-runner/checks/soul-gifts-lib.js")).make(SC).
// Built on SC (lib/scenario): a false SC.pre makes every later row of its section VOID = NOT PROVEN.
// A battle is a list of STEPS. Each opens a window at its caster's DECLARE (after the setup) and closes it at that
// turn's TURN_END; the window keeps the board before/after and every HP/MP/IP/ZP write and effect add/remove.
// Rows are asserted AFTER the battle from the windows, so a late effect is never read too early.
const NS = "fabula-ultima-companion";
export const ID = {
  hina: { self: "dafTLBUscCDNgq8H", container: "Z1zAEoJzju6VNy7J", merge: "r1PqHGBld0lA41Hh", pulse: "qmrK0lnMFrfH0NgT", dismiss: "AWH5jG7Ffva2nh23", spend: "l4FtYlAAbRCwAkTu", bind: "wDBlzFRY5Advy8lD" },
  blanche: { self: "uJFaNQCSvwwsr2AW", gift: "6qk41xBfbQ7xv41Y", inv: "wecgr398559brY1I" },
  kg: { self: "A8vBJMBvMT9ON8O4", gorge: "y1tW2wC0N3fPHPy8", overflow: "qOTsQhU2UyRBAuLu" },
  keren: { self: "gdJZ1L1kv5mjTTMr", gift: "2wJ82l2GxbyGPZqQ", gifts: "hZF1clWz4uuZixDS", numen: "icaJRhvENAfbFx3P" },
  zarg: { self: "Z4CFy505cD3nzl1W", gift: "ZRHrAliPFGJfdpb6", dance: "07rXfOoc8gEceq6e", gadgets: "H663NG14lmAbBtzp" },
};
export const MOBS = ["Training Dummy", "Dire Orc", "Imp"];
export const PCS = ["Hina", "Keren", "Blanche", "Zarg"];
const num = (v) => (v === null || v === undefined || v === "" ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
// The sheet stores "NA" for neutral, the engine's hit rows say "NE" (card-mutations.js, "Normalize"): one word here.
const grade = (a) => (a === "NE" ? "NA" : a);
const RES = { current_hp: "hp", current_mp: "mp", current_ip: "ip", zero_power_value: "zp" };

export async function make(SC) {
  const until = async (f, ms = 60000) => { for (let i = 0; i < ms / 100 && !f(); i++) await SC.realSleep(100); return !!f(); };
  SC.pre("boot: test harness + sim registered", await until(() => FUCompanion?.api?.test?.runDirectorSkillSimulate && FUCompanion.api.experimental?.sim?.run), null);
  SC.pre("boot: scene tokens drawn (the harness target pools read the canvas)", await until(() => (canvas?.tokens?.placeables?.length ?? 0) >= 7), canvas?.tokens?.placeables?.length ?? 0);
  if (game.paused) await game.togglePause(false, true);
  const SE = await SC.mod("battle-director/skill-effects.js");
  const SF = await SC.mod("battle-director/skill-formulas.js");
  const { SimMode } = await SC.mod("battle-director/sim/sim-mode.js");
  const { freeActions } = await SC.mod("battle-director/free-actions.js");
  const T = FUCompanion.api.test;
  SC.log.capture("engineErrors", /skill-effects.*(threw|not found)|not a function|is not defined|TypeError|no matching effect_table row/i, { limit: 300 });
  const base = (n) => String(n ?? "?").replace(/ \[SIM\]$/, "");
  const actor = (n) => SC.actor(n);
  const prop = (n, k) => actor(n)?.system?.props?.[k];
  const aff = (n, i = 9) => String(prop(n, `affinity_${i}`) ?? "") || null;
  const uuid = (n) => SC.token(n).uuid;
  const ability = (a, formula, payload = {}, round = 1, skill = null) => SF.evaluateFormula(formula, SF.buildSkillResolver({ actor: a, payload, skill, round }), -999);
  const rowOf = (item, label) => Object.values(item?.system?.props?.effect_table ?? {}).find((r) => r && !r.$deleted && r.effect_label === label) ?? null;
  const field = () => game.actors.find((a) => a.flags?.[NS]?.isField) ?? null;
  const tpl = (item, name) => { const e = item.effects.find((x) => x.name === name); if (!e) throw new Error(`${item.name} has no effect "${name}"`); const d = e.toObject(); delete d._id; return d; };
  const set = async (n, o) => { for (const [k, v] of Object.entries(o)) await SC.setProp(n, { hp: "current_hp", mp: "current_mp", ip: "current_ip", zp: "zero_power_value" }[k] ?? k, v); };
  const setAff = async (n, v, i = 9) => { await actor(n).update({ [`system.props.affinity_${i}`]: v }); return aff(n, i); };
  const dropAes = async (a, rx) => { const ids = a.effects.filter((e) => rx.test(e.name)).map((e) => e.id); if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids); };
  const deepPockets = () => game.actors.get(ID.zarg.self).items.find((i) => i.name === "Deep Pockets")?.effects.contents[0];

  // One menu option asked for BY LABEL through the real apply-click path. offered = the menu returned exactly it.
  // (An unknown label falls back to the first option, so "not offered" shows as another label or no pick.)
  async function pick(a, item, ref, label, payload = {}) {
    const had = globalThis.__FU_HARNESS_HEADLESS__; globalThis.__FU_HARNESS_HEADLESS__ = true;
    try {
      const r = await SE.previewReactionMenu({ casterActor: a, candidate: { ref, carrierUuid: item.uuid, carrierKind: "item" }, payload, picks: [label] });
      return { label, cancelled: !!r.cancelled, hasMenu: !!r.hasMenu, picks: r.picks ?? [], offered: !r.cancelled && String(r.picks?.[0] ?? "").toLowerCase() === label.toLowerCase() };
    } finally { if (had === undefined) delete globalThis.__FU_HARNESS_HEADLESS__; else globalThis.__FU_HARNESS_HEADLESS__ = had; }
  }
  // { authored: labels on the row, offered: labels this actor really gets }
  async function menu(a, item, ref) {
    const row = rowOf(item, ref); if (!row) throw new Error(`${item.name}: no row ${ref}`);
    const refs = String(row.menu_option_refs ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const labels = String(row.menu_option_labels ?? "").split("|").map((s) => s.trim());
    const authored = refs.map((r, i) => labels[i] || rowOf(item, r)?.menu_label || r);
    const offered = []; for (const l of authored) if ((await pick(a, item, ref, l)).offered) offered.push(l);
    return { authored, offered };
  }
  // One chain of an item run for real with NO battle and NO harness combat: what a cast outside battle does. Writes land.
  const chainNoBattle = (a, it, ref, targets) => SE.firePreAcceptedCandidate({ director: null, casterActor: a, candidate: { ref, carrierUuid: it.uuid, carrierKind: "item", carrierName: it.name }, payload: { targetTokenUuids: targets.map(uuid), hitTargetTokenUuids: targets.map(uuid), actionName: it.name } });
  const item = (n, id) => { const it = game.actors.get(n)?.items.get(id); if (!it) throw new Error(`missing item ${id}`); return it; };

  // A weapon attack through the harness (SC.simulate only does monster attacks). Nothing is committed.
  async function attack(who, targets, opts = {}) {
    const r = await T.runDirectorAttackSimulate({ attackerTokenUuid: uuid(who), targetTokenUuids: targets.map(uuid), mode: "main", force: { rA: 5, rB: 4 }, ...opts });
    const nameOf = (u) => canvas.scene.tokens.find((t) => t.uuid === u || t.actor?.uuid === u)?.actor?.name ?? u;
    const passes = (r.passes ?? []).map((p) => ({ element: p.actionResult?.damage?.element ?? p.actionResult?.damageType ?? null, scan: p.actionResult?.reactionScanLog ?? null, refused: p.actionResult?.refusedPicks ?? [],
      rows: (p.actionResult?.perTargetResults ?? []).map((x) => ({ target: nameOf(x.tokenUuid), hit: x.hit, damage: x.damage, raw: x.rawDamage, affinity: grade(x.affinity), element: x.element ?? x.damageType ?? null, mods: x.damageModParts })) }));
    const c = r.captures ?? {};
    const { ok: _o, passes: _p, captures: _c, perActorWrites: _w, ...rest } = r;   // rest: whatever else the harness reports (a refused pick shows here)
    return { ok: r.ok, rest: SC.J(Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "function"))), reason: r.reason ?? r.resolveError ?? null, passes, aes: (c.aeCreates ?? []).map((x) => ({ on: nameOf(x.parentUuid), name: x.name, changes: x.changes, charges: x.flags?.[NS]?.charges })),
      aeUpdates: (c.aeUpdates ?? []).map((x) => ({ name: x.aeName, patch: x.patch })), writes: (c.actorUpdates ?? []).map((x) => ({ on: nameOf(x.actorUuid), patch: x.patch })) };
  }
  // every value written to one resource prop of one actor in a captured run
  const wrote = (writes, who, key) => writes.filter((w) => w.on === who).map((w) => num(w.patch?.[`system.props.${key}`] ?? w.patch?.system?.props?.[key])).filter((v) => v !== null);
  // A test-only copy of a real spell in another element, on the world actor (the sim clones it).
  async function fixture(owner, from, name, element) {
    const a = game.actors.getName(owner); const src = a.items.find((i) => i.name === from).toObject(); delete src._id; src.name = name;
    Object.assign(src.system.props, { type_damage: element, name }); if (src.system.uniqueId) src.system.uniqueId = foundry.utils.randomID();
    const [it] = await a.createEmbeddedDocuments("Item", [src]); return it;
  }

  // ── battle ──────────────────────────────────────────────────────────────────
  const steps = [], attacks = [], windows = {}, hintLog = [], ars = [], rawText = [];
  let open = null, hints = [], started = null, prepped = null; const brain = [];
  const who = () => (SC.dc({ required: false })?.combatants ?? []).map((c) => base(c.actorDoc?.name));
  const board = () => Object.fromEntries(who().map((n) => { try { const a = actor(n), p = a.system.props;
    return [n, { hp: num(p.current_hp), max: num(p.max_hp), mp: num(p.current_mp), ip: num(p.current_ip), zp: num(p.zero_power_value), a9: p.affinity_9, aes: a.effects.filter((e) => !e.disabled).map((e) => e.name) }]; } catch (e) { return [n, { error: e.message }]; } })
    .concat([["Field", { aes: field()?.effects.map((e) => e.name) ?? [] }]]));
  const all = [];
  const seen = new Map();
  const push = (e) => { const x = { i: all.length, round: SC.dc({ required: false })?.round ?? null, turn: SC.turn(), ...e }; all.push(x); };
  function openWindow(label, spec) {
    hints = [...(spec.hints ?? [])]; if (SimMode.config) SimMode.config.forceReactions = [...(spec.react ?? [])];
    globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ = spec.accept ?? false;
    open = { label, spec, from: all.length, arFrom: ars.length, round: SC.dc().round, before: board(), dice: spec.dice ? SC.forceDice(spec.dice, {}) : null };
  }
  function closeWindow() {
    if (!open) return; const w = open; open = null; w.dice?.release?.(); hints = []; if (SimMode.config) SimMode.config.forceReactions = []; globalThis.__FU_HARNESS_ACCEPT_PASSIVES__ = false;
    windows[w.label] = { label: w.label, round: w.round, before: w.before, after: board(), from: w.from, arriveAt: w.arriveAt ?? w.from, to: all.length, ev: all.slice(w.from), ars: ars.slice(w.arFrom), left: w.spec.hints?.length ?? 0 };
    if (w.spec.after) Promise.resolve(w.spec.after()).catch((e) => SC.note(`after ${w.label}`, String(e)));
  }
  const step = (s) => steps.push(s);                    // { label, caster, item, targets, hints, react, accept, dice, force, setup, when, after }; accept: { Ripples: true, "": false } (the "" entry declines the rest; without it an unmatched ask opens a prompt nobody answers)
  const attackStep = (s) => attacks.push(s);             // { label, caster, targets, mode, hints, react, dice, prep, after }; prep runs before that caster's turn
  // idle PCs Guard every turn. Never list a step's own caster there: its Guard directive would win.
  async function battle({ enemies = MOBS, idle = [], party = PCS, maxRounds = 8, startingZp = 6, timeout = 480000, onStart = null, engagement = "normal" } = {}) {
    const ids = (n) => game.actors.getName(n).uuid;
    for (const s of steps) SC.atBarrier(s.label, async (ctx) => {
      const arrive = board(), arriveAt = all.length; if (s.setup) await s.setup(ctx);
      const d = SimMode.scriptFor({ name: s.caster }); if (d) { d.targets = s.targets ?? "enemy"; d.force = s.force ?? null; }
      openWindow(s.label, s); open.arrive = arrive; open.arriveAt = arriveAt;   // arriveAt = log index BEFORE this step's own setup writes
      windows[`${s.label}:arrive`] = arrive; return s.item;
    }, { caster: s.caster, once: false, when: (ctx) => (s.companion || !freeActions.get?.(SC.actor(s.caster).id)) && (!s.when || s.when(ctx)) });   // companion: true = this caster ONLY ever acts through a granted action (King Gorger, inside Blanche's turn)
    // An attack directive belongs to ITS window only: never to a Free Round attack or another free action (the brain plays those).
    SC.stub(SimMode, "scriptFor", function (orig, q) {
      let d = orig.call(this, q);
      if (!d?.attack) return d;
      if (!open?.attack || freeActions.get?.(SC.actor(open.spec.caster).id)) return null;
      while (d?.attack && d.skill !== `attack:${open.label}`) { if (open.used) return null; this.exhaustScript(d); d = orig.call(this, q); }
      if (d?.attack) open.used = true;
      return d;
    });
    SC.stub(SimMode, "note", function (orig, kind, text, data) { if (brain.length < 600) brain.push([SC.dc({ required: false })?.round ?? null, SC.turn(), open?.label ?? null, kind, String(text).slice(0, 160)]); return orig.call(this, kind, text, data); });
    SC.stub(SimMode, "takePickHint", function (orig) {
      // A TARGET picker also takes hints (Double Arrow's second arrow asks for its target): answer it with the step's own target, never with a menu label.
      if (/target-picker\.js/.test(new Error().stack ?? "")) { const h = orig.call(this); if (h?.tokenUuid || !open?.attack || !Array.isArray(open.spec.targets)) return h; try { return { tokenUuid: uuid(open.spec.targets[0]) }; } catch { return h; } }
      if (hints.length) { const l = hints.shift(); hintLog.push({ label: open?.label, hint: l }); return { label: l }; } return orig.call(this); });
    SC.on("preUpdateActor", (a, ch) => { for (const k of Object.keys(RES)) if (foundry.utils.hasProperty(ch, `system.props.${k}`)) seen.set(`${a.uuid}.${k}`, num(a.system?.props?.[k])); });
    SC.on("updateActor", (a, ch) => { for (const [k, r] of Object.entries(RES)) { const v = num(foundry.utils.getProperty(ch, `system.props.${k}`)); if (v !== null) { const from = seen.get(`${a.uuid}.${k}`) ?? null; push({ k: r, who: base(a.name), from, to: v, d: from === null ? null : v - from }); } } });
    SC.on("createActiveEffect", (e) => push({ k: "ae+", who: base(e.parent?.name), name: e.name, changes: SC.J(e.changes) }));
    SC.on("deleteActiveEffect", (e) => push({ k: "ae-", who: base(e.parent?.name), name: e.name }));
    SC.on("fu-director-action", (p) => push({ k: "act", who: base(p.actorName), name: p.actionName, el: p.element, to: (p.targetNames ?? []).map(base) }));
    SC.on("fu-director-state", ({ state }) => {
      if (state === "TURN_END" || state === "ROUND_START") closeWindow();
      const next = attacks[0], rd = SC.dc({ required: false })?.round ?? 0, pk = next && `${next.label}:${SC.turn() === next.caster ? "turn" : "round"}`;   // prep twice: at round start and again when the turn opens (enemies act in between)
      if (next && rd > 0 && !open && prepped !== pk && next.prep && (state === "ROUND_START" || SC.turn() === next.caster)) { prepped = pk; Promise.resolve(next.prep()).catch((e) => SC.note(`prep ${next.label}`, String(e))); }
      if (state === "DECLARE" && rd > 0 && !open && attacks.length && SC.turn() === attacks[0].caster && !freeActions.get?.(SC.actor(attacks[0].caster).id)) { const s = attacks.shift(); openWindow(s.label, s); open.attack = true; }
      if (state === "RESOLVE") { const ar = SC.director()?.ctx?.actionResult; if (ar) ars.push(SC.J({ attacker: base(ar.attacker?.name ?? ""), skill: ar.skillName ?? ar.weapon?.name ?? ar.kind, element: ar.damage?.element ?? ar.damageType ?? null, pass: ar.passIndex ?? 1, of: ar.totalPasses ?? 1,
        rows: (ar.perTargetResults ?? []).map((x) => ({ target: base(x.name), hit: x.hit, damage: x.damage, raw: x.rawDamage, affinity: grade(x.affinity), element: x.element ?? null, mods: x.damageModParts })), reactions: (ar.acceptedCardReactions ?? []).map((c) => c.carrierName), picks: (ar.acceptedCardReactions ?? []).map((c) => c.chosenMenuPicks ?? null) })); }
    });
    // gate 1a (a): does a player ever see the raw formula text?
    const mo = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (/TARGET_MAX_HP|TRIGGER_AMOUNT/.test(n.textContent ?? "") && rawText.length < 20) rawText.push(String(n.textContent).slice(0, 200)); });
    mo.observe(document.body, { childList: true, subtree: true });
    const scripts = [...attacks.map((s) => ({ caster: ids(s.caster), skill: `attack:${s.label}`, attack: true, attackMode: s.mode ?? "main", targets: s.targets, once: true })), ...idle.map((n) => ({ caster: ids(n), skill: "guard", guard: true }))];
    if (onStart) SC.on("fu-director-started", () => { started = Promise.resolve(onStart()); });
    const want = steps.length + attacks.length; const b = await SC.startBattle({ enemies, maxRounds, startingZp, engagement, guests: false, seed: 11, sim: { party: party.map(ids), expectedRounds: maxRounds, reactions: "skip", scripts } });
    await SC.until(() => b.finished || Object.keys(windows).filter((k) => !k.endsWith(":arrive")).length >= want, timeout, { label: "all steps played", quiet: true });
    if (started) await started; const end = await SC.endBattle(); mo.disconnect();
    SC.note("battle", end); SC.note("windows", windows); SC.note("hints", hintLog); for (let i = 0; i < brain.length; i += 100) SC.note(`brain ${i}`, brain.slice(i, i + 100)); SC.note("journal", SC.J((FUCompanion.api.experimental.sim.journal?.() ?? []).filter((e) => /candidate|reaction|scripted/.test(JSON.stringify(e).slice(0, 80))).slice(-400)));
    if (b.error) SC.fail("the battle threw", b.error);
    return end;
  }
  // The window of a step, with its precondition row. Never played = VOID = NOT PROVEN.
  function win(label, needAct, { freeRound = false } = {}) {
    const w = windows[label] ?? null; SC.pre(`${label}: the step was played in ${freeRound ? "the Free Round (round 0)" : "a real round"}`, !!w && (freeRound ? w.round === 0 : w.round > 0), w ? { round: w.round } : "no window");
    if (w && needAct) SC.pre(`${label}: "${needAct}" really ran`, w.ars.some((a) => a.skill === needAct) || w.ev.some((e) => e.k === "act" && e.name === needAct), w.ars.map((a) => [a.attacker, a.skill]));
    if (!w) throw Object.assign(new Error(`${label} was never played`), { notPlayed: true }); return w;
  }
  // A section whose step was never played stays VOID (its false pre); any other throw is a FAIL row.
  const sec = (name, fn) => SC.section(name, async () => { try { await fn(); } catch (e) { if (!e?.notPlayed) throw e; } });
  const evs = (w, k, n, f = () => true) => w.ev.filter((e) => e.k === k && (!n || e.who === n) && f(e));
  const after = (label) => all.slice(windows[label]?.from ?? all.length);
  const finish = async () => {
    SC.note("engineErrors", SC.log.lines("engineErrors"));
    SC.expect("T14: no engine error in the log during the whole check", SC.log.lines("engineErrors").length, "eq", 0, { evidence: SC.log.lines("engineErrors").slice(0, 5) });
    if (Object.keys(windows).length) SC.expect("gate 1a(a): no raw formula text reached the page", rawText, "eq", []);
    return SC.end();
  };
  return { NS, ID, grade, SE, SF, SimMode, T, num, actor, prop, aff, uuid, ability, rowOf, field, tpl, set, setAff, dropAes, deepPockets, pick, menu, item, chainNoBattle, attack, wrote, fixture, step, attackStep, battle, sec, win, evs, after, all, windows, board, finish };
}
