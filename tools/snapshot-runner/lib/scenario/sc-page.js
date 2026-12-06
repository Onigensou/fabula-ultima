// sc-page: the IN-PAGE half of the scenario library. Prepended (after sc-core.cjs) to a check that
// run.mjs / warm.mjs evaluate as `(async () => { <body> })()`. Publishes globalThis.SC.
// Every helper either returns real data or THROWS (SCError). Wrap risky work in SC.step() so a
// throw becomes a FAIL row instead of killing the check. Real-vs-direct per helper: README.md.
(function () {
  "use strict";
  const C = globalThis.__SC_CORE;
  if (!C) throw new Error("SC: __SC_CORE missing: prepend sc-core.cjs before sc-page.js");
  // A warm page keeps globals between requests: undo whatever a previous eval left patched.
  if (globalThis.SC && typeof globalThis.SC._restoreAll === "function") { try { globalThis.SC._restoreAll("stale SC from a previous eval"); } catch {} }

  const NS = "fabula-ultima-companion";
  const M = "/modules/fabula-ultima-companion/scripts/";
  const W = globalThis.__timeWarp?.real ?? null;            // run.mjs --time-warp keeps the real timers here
  const realNow = () => (W?.pn ? W.pn() : performance.now());
  const realTimeout = (fn, ms) => (W?.st ? W.st.call(globalThis, fn, ms) : setTimeout(fn, ms));
  const realInterval = (fn, ms) => (W?.si ? W.si.call(globalThis, fn, ms) : setInterval(fn, ms));
  const T0 = realNow();
  const ts = () => +((realNow() - T0) / 1000).toFixed(2);
  const J = (v) => C.safeClone(v);
  const base = C.baseName;
  class SCError extends Error { constructor(m) { super(m); this.name = "SCError"; } }
  const die = (m) => { throw new SCError(m); };

  const L = new C.Ledger({ clock: ts });
  const logs = C.createLogStore({ ringSize: 60, clock: ts });
  const restorers = [];                 // LIFO { label, fn }
  const notes = {};
  const timeline = [];
  const fsmTrace = [];
  const endCalls = [];
  const barriers = [];                  // { label, casterName, key, fn, opts, done, runs: [] }
  const pins = [];
  const authored = {};
  const hookIds = [];
  const leaks = [];
  let battle = null, poll = null, lastState = null, ended = false;
  const onRestore = (label, fn) => { restorers.push({ label, fn }); return fn; };

  // ── pristine seams: asserted (and forced back) at SC.end ───────────────────────
  const DT = () => globalThis.foundry?.dice?.terms?.DiceTerm?.prototype ?? globalThis.DiceTerm?.prototype ?? null;
  const pristine = {
    fromUuid: globalThis.fromUuid,
    random: Math.random,
    uniform: globalThis.CONFIG?.Dice?.randomUniform,
    randomFace: DT()?.randomFace,
    crObj: globalThis.ONI?.CheckRequester,
    crRequest: globalThis.ONI?.CheckRequester?.request,
  };

  // ── console capture (every channel sees every line; the ring is only context) ────
  const origConsole = {};
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    const o = console[k]; origConsole[k] = o;
    console[k] = function (...a) { try { logs.push(k, C.fmtArgs(a)); } catch {} return o.apply(console, a); };
  }

  // Default channel in EVERY result: the engine's swallowed errors (a stub that threw inside weightedPick showed up
  // only as "Unexpected error while building and picking targets"; hunt-fragment-targets 11-22).
  const DEFAULT_LOG_CHANNELS = {
    errors: /Unexpected error|Target selection failed|\bthrew\b|TypeError|ReferenceError/i,
    ai: /autopilot|reached nobody|resolved no targets|survey narrowed|No legal target|re-picking|Do Nothing/i,
  };
  logs.addChannel("_errors", DEFAULT_LOG_CHANNELS.errors, { limit: 200 });

  // ── time ────────────────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));            // GAME time (warped like the engine)
  const realSleep = (ms) => new Promise((r) => realTimeout(r, ms));       // wall time
  async function until(cond, timeoutMs = 60000, { label = "condition", every = 50, quiet = false } = {}) {
    const t0 = realNow(); let lastErr = null;
    while (realNow() - t0 < timeoutMs) {
      try { const v = await cond(); if (v) return v; } catch (e) { lastErr = e; }
      await realSleep(every);
    }
    if (quiet) return false;
    die(`timed out after ${timeoutMs} ms waiting for ${label}${lastErr ? ` (last error: ${lastErr.message})` : ""}`);
  }

  // ── modules (canonical URL, no cache-bust query: the SAME singletons the engine uses) ─
  const modCache = new Map();
  async function mod(rel) {
    const inj = globalThis.__SC_MODS?.[rel];   // page tests inject fakes; never set in a real page
    if (inj) return inj;
    if (!modCache.has(rel)) modCache.set(rel, import(M + rel));
    try { return await modCache.get(rel); } catch (e) { modCache.delete(rel); die(`import ${rel} failed: ${e.message}`); }
  }

  // ── accessors ─────────────────────────────────────────────────────────────────
  const X = () => globalThis.FUCompanion?.api?.experimental ?? die("FUCompanion.api.experimental missing (module not booted?)");
  const T = () => globalThis.FUCompanion?.api?.test ?? die("FUCompanion.api.test missing (test harness not registered)");
  function director({ required = true, allowLast = false } = {}) {
    const d = X().battleDirector?.getActiveDirector?.() ?? (allowLast ? globalThis.__fuDirector_lastInstance ?? null : null);
    if (!d && required) die("no active Battle Director (start one with SC.startBattle, or pass allowLast:true for a read after the end)");
    return d ?? null;
  }
  function dc(opts) { const d = director(opts); const c = d?.dCombat ?? null; if (!c && (opts?.required ?? true)) die("the director has no dCombat"); return c; }
  const state = () => { try { return X().battleDirector?.status?.()?.state ?? null; } catch { return null; } };
  function turn() {
    const d = director({ required: false }); const c = d?.dCombat;
    return base(c?.current?.actorDoc?.name ?? c?.activeCombatant?.actorDoc?.name ?? d?.ctx?.turnSnapshot?.name ?? d?.ctx?.["turnSnapshot.name"] ?? "") || null;
  }
  const actorOfC = (c) => c?.tokenDoc?.actor ?? c?.actorDoc ?? null;   // unlinked (Nidhogg): the TOKEN actor
  function kindOf(c) {
    const a = c?.actorDoc, f = a?.flags?.[NS] ?? {}, tf = c?.tokenDoc?.flags?.[NS] ?? {};
    if (f.bdGuest) return "guest";
    if (f.conflictObject != null || c?.tokenDoc?.actor?.flags?.[NS]?.conflictObject != null) return "object";
    if (f.isPersistentSummon || tf.isSummon || tf.isPhantasm) return "summon";
    return c?.side === "party" ? "pc" : "enemy";
  }
  function combatant(name, { side = null, required = true } = {}) {
    const all = (dc()?.combatants ?? []).filter((c) => !side || c.side === side);
    const want = String(name);
    // a token id / token uuid picks ONE of several same-named combatants (Soul Fragments: every one is "Soul Fragment")
    let hits = all.filter((c) => c.tokenDoc?.id === want || c.tokenDoc?.uuid === want);
    if (!hits.length) hits = all.filter((c) => base(c.actorDoc?.name) === want || base(c.tokenDoc?.name) === want);
    if (!hits.length) hits = all.filter((c) => base(c.actorDoc?.name).toLowerCase() === want.toLowerCase());
    if (hits.length > 1) die(`"${name}" matches ${hits.length} combatants (${hits.map((c) => c.tokenDoc?.id).join(", ")}); pick by token id`);
    if (!hits.length) { if (!required) return null; die(`no combatant "${name}" in dCombat (have: ${all.map((c) => base(c.actorDoc?.name)).join(", ")})`); }
    return hits[0];
  }
  function sceneToken(name, scene = globalThis.canvas?.scene) {
    const toks = scene?.tokens?.contents ?? [];
    const hits = toks.filter((t) => base(t.name) === name || base(t.actor?.name) === name);
    if (hits.length > 1) die(`"${name}" matches ${hits.length} tokens on ${scene?.name}`);
    return hits[0] ?? null;
  }
  function actor(name, { base: wantBase = false } = {}) {
    if (name && typeof name === "object" && name.documentName === "Actor") return name;
    if (!wantBase && director({ required: false })?.dCombat) { const c = combatant(name, { required: false }); if (c) return actorOfC(c); }
    if (!wantBase) { const t = sceneToken(name); if (t?.actor) return t.actor; }
    const hits = (globalThis.game?.actors?.contents ?? []).filter((a) => a.name === name);
    if (hits.length > 1) die(`${hits.length} world actors named "${name}"`);
    return hits[0] ?? die(`no actor "${name}" (battle, scene or world)`);
  }
  function token(name) {
    if (director({ required: false })?.dCombat) { const c = combatant(name, { required: false }); if (c?.tokenDoc) return c.tokenDoc; }
    return sceneToken(name) ?? die(`no token for "${name}" in the battle or on ${globalThis.canvas?.scene?.name ?? "(no scene)"}`);
  }
  function item(actorName, itemName, opts = {}) {
    const a = actor(actorName, opts);
    const hits = (a.items?.contents ?? []).filter((i) => i.name === itemName);
    if (hits.length > 1) die(`${hits.length} items named "${itemName}" on ${a.name}`);
    return hits[0] ?? die(`${a.name} has no item "${itemName}"`);
  }
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  function party({ guests = false, summons = false, objects = false } = {}) {
    return (dc()?.combatants ?? []).filter((c) => c.side === "party").map((c) => ({ name: base(c.actorDoc?.name), kind: kindOf(c), c }))
      .filter((p) => p.kind === "pc" || (guests && p.kind === "guest") || (summons && p.kind === "summon") || (objects && p.kind === "object"));
  }
  const pcs = () => party().map((p) => p.name);
  function snap(name) {
    const c = director({ required: false })?.dCombat ? combatant(name, { required: false }) : null;
    const a = c ? actorOfC(c) : actor(name);
    const p = a.system?.props ?? {};
    return { name: base(a.name), hp: num(p.current_hp), max: num(p.max_hp), mp: num(p.current_mp), maxMp: num(p.max_mp), zp: num(p.zero_power_value),
      defeated: c ? !!c.isDefeatedLive?.() : null, kind: c ? kindOf(c) : null,
      effects: (a.effects?.contents ?? []).filter((e) => !e.disabled).map((e) => e.name) };
  }

  // ── board writes ──────────────────────────────────────────────────────────────
  async function setProp(name, prop, v, { bypass = true } = {}) {
    const a = actor(name);
    await a.update({ [`system.props.${prop}`]: v }, bypass ? { fuHpFloorBypass: true } : {});
    const got = num(a.system?.props?.[prop]);
    if (bypass && got !== Number(v)) die(`${a.name} ${prop}: wrote ${v}, reads ${got}`);
    return got;
  }
  const setHp = (name, v, o) => setProp(name, "current_hp", v, o);
  const setMp = (name, v, o) => setProp(name, "current_mp", v, o);
  async function lossEvent(name, { amount = 10, source = null } = {}) {
    const SE = await mod("battle-director/skill-effects.js");
    const c = combatant(name);
    const src = source ? combatant(source) : (dc().combatants ?? []).find((x) => x.side !== c.side && !x.isDefeatedLive?.());
    SE.fireResourceChangeTrigger({ director: director(), actor: c.actorDoc, tokenUuid: c.tokenDoc?.uuid ?? null, resource: "hp", direction: "loss",
      amount, cause: "damage", isDamage: true, source: { actorUuid: actorOfC(src)?.uuid ?? null, tokenUuid: src?.tokenDoc?.uuid ?? null } });
    return (director().ctx?._postResolveTriggers ?? []).map((t) => t.trigger);
  }
  async function settle(reason = "SC.settle") {
    const IS = await mod("battle-director/instance-settle.js");
    const r = J(await IS.settleInstance(director(), { reason }));
    await sleep(1500);
    return r;
  }
  async function sweep() { const DR = await mod("battle-director/defeat-reactor.js"); await DR.sweepDefeat(director()); await sleep(800); }
  /** A real-path fall: HP 0 (no floor bypass), N loss events, one real settleInstance. */
  async function fall(names, { events = 1, amount = 50, source = null, settle: doSettle = true, bypass = false } = {}) {
    const list = Array.isArray(names) ? names : [names];
    for (const n of list) { const a = actor(n); await a.update({ "system.props.current_hp": 0 }, bypass ? { fuHpFloorBypass: true } : {}); }
    await sleep(300);
    const queued = [];
    for (const n of list) for (let i = 0; i < events; i++) queued.push(...(await lossEvent(n, { amount, source })));
    const settled = doSettle ? await settle(`SC.fall ${list.join("+")}`) : null;
    return { queued, settled, after: Object.fromEntries(list.map((n) => [n, snap(n)])) };
  }
  async function downSummons({ guests = false } = {}) {
    const hs = party({ guests, summons: true }).filter((p) => p.kind !== "pc");
    for (const p of hs) await setHp(p.name, 0);
    await sweep();
    const up = hs.filter((p) => !p.c.isDefeatedLive?.() && Number(actorOfC(p.c)?.system?.props?.current_hp) > 0);
    if (up.length) die(`downSummons: still standing after the sweep: ${up.map((p) => p.name).join(", ")}`);
    return hs.map((p) => p.name);
  }
  async function servants(names, opts = {}) {
    const CER = await mod("conflict-event/conflict-event-runtime.js");
    const SD = await mod("battle-director/stays-down.js");
    const ND = await mod("battle-director/nox-servant.js");
    const d = director();
    const ev = CER.activeConflictEvent(d)?.id ?? null;
    if (!CER.conflictEventOffersAction(d, "noxServant")) die(`servants: the conflict event (${ev ?? "none"}) does not offer noxServant (start with conflictEvent:"soul-tithe")`);
    const list = Array.isArray(names) ? names : [names];
    for (const n of list) if (!SD.hasStaysDownReactor(dc(), combatant(n))) die(`servants: no stays-down reactor stands for ${n} (Nox Servant row authored? Nidhogg standing?)`);
    const r = await fall(list, opts);
    const bad = list.filter((n) => !ND.isNoxServant(actor(n)));
    if (bad.length) die(`servants: not converted after the real settle: ${bad.join(", ")} (${JSON.stringify(r.after)})`);
    return r.after;
  }
  function libraryEffect(name) {
    const want = String(name).toLowerCase();
    for (const it of globalThis.game?.items ?? []) if (it.type === "activeEffectContainer") for (const e of it.effects)
      if (String(e.name).toLowerCase() === want || [...(e.statuses ?? [])].some((s) => String(s).toLowerCase() === want))
        return { container: it.name, data: e.toObject() };
    die(`no library Active Effect "${name}" in any activeEffectContainer item`);
  }
  async function addEffect(name, data, tag) {
    const a = actor(name);
    const d = foundry.utils.deepClone(data); delete d._id;
    foundry.utils.setProperty(d, `flags.${NS}.scCreated`, tag);
    const [e] = await a.createEmbeddedDocuments("ActiveEffect", [d]);
    if (!e?.id || !a.effects.get(e.id)) die(`${a.name}: the ${tag} effect did not land`);
    onRestore(`remove ${tag} on ${a.name}`, async () => { try { if (a.effects?.get(e.id)) await a.deleteEmbeddedDocuments("ActiveEffect", [e.id]); } catch {} });
    return e;
  }
  async function flying(name) {
    const SNAP = await mod("battle-director/snapshot.js");
    const a = actor(name);
    if (SNAP.targetIsFlying(a)) return { kept: true };
    const lib = libraryEffect("Flying");
    const e = await addEffect(name, lib.data, "flying");
    await sleep(200);
    if (!SNAP.targetIsFlying(a)) die(`${a.name}: library Flying AE created but targetIsFlying is false`);
    return { kept: false, id: e.id, container: lib.container };
  }
  async function applyStatus(name, status) {
    const lib = libraryEffect(status);
    const e = await addEffect(name, lib.data, `status:${status}`);
    return { id: e.id, container: lib.container, statuses: [...(e.statuses ?? [])] };
  }
  function fragmentsOf(name) {
    const owner = actor(name).uuid;
    const scene = dc().scene ?? globalThis.canvas?.scene;
    return (scene?.tokens?.contents ?? []).filter((t) => t.actor?.flags?.[NS]?.conflictObject === "soul-fragment" && t.flags?.[NS]?.soulFragmentOwner === owner).map((t) => {
      const mark = t.actor.effects.find((e) => e.flags?.[NS]?.soulFragmentMark === true);
      const f = mark?.flags?.[NS] ?? {};
      return { id: t.id, hp: num(t.actor.system.props.current_hp), max: num(t.actor.system.props.max_hp), permanent: f.soulPermanent === true,
        spawnRound: f.soulSpawnRound ?? null, calledRound: f.soulCalledRound ?? null, eatenAt: f.soulEatenAt ?? null, markId: mark?.id ?? null, _tok: t };
    });
  }
  /** n = a count (the first n standing PCs) or names. Tear = the REAL titheWound handler. permanent = DIRECT flag. */
  async function fragments(n, { amount = 20, permanent = false } = {}) {
    const CER = await mod("conflict-event/conflict-event-runtime.js");
    const d = director();
    if (CER.activeConflictEvent(d)?.id !== "soul-tithe") die(`fragments: Soul Tithe is not the active conflict event (${CER.activeConflictEvent(d)?.id ?? "none"})`);
    const names = Array.isArray(n) ? n : party().filter((p) => !p.c.isDefeatedLive?.()).slice(0, Number(n)).map((p) => p.name);
    if (!Array.isArray(n) && names.length < Number(n)) die(`fragments: only ${names.length} standing PCs, asked for ${n}`);
    const out = {};
    for (const name of names) {
      await CER.runConflictEventAction(d, "titheWound", { tokens: [combatant(name).tokenDoc], amount });
      await sleep(300);
      const fr = fragmentsOf(name);
      if (!fr.length) die(`fragments: titheWound left no fragment for ${name}`);
      if (permanent) for (const f of fr) if (!f.permanent) {
        const mark = f._tok.actor.effects.get(f.markId) ?? die(`fragments: ${name}'s fragment has no mark AE`);
        await mark.update({ [`flags.${NS}.soulPermanent`]: true });
      }
      out[name] = fragmentsOf(name).map(({ _tok, ...r }) => r);
      if (permanent && !out[name].every((f) => f.permanent)) die(`fragments: permanent flag did not read back for ${name}`);
    }
    return out;
  }
  async function core(pct) {
    const BC = await mod("battle-director/boss-rules/boss-cycle.js");
    const a = BC.bossCycleDebug?.coreOf?.(director())?.actorDoc ?? die("core: no crystal core on this battle (boss-cycle coreOf is empty)");
    const max = num(a.system.props.max_hp) ?? die("core: no max_hp");
    if (pct !== undefined) {
      const hp = typeof pct === "object" ? Number(pct.hp) : Math.round((max * Number(pct)) / 100);
      await a.update({ "system.props.current_hp": hp });
      if (num(a.system.props.current_hp) !== hp) die(`core: wrote ${hp}, reads ${a.system.props.current_hp}`);
      await sleep(300);
    }
    return { hp: num(a.system.props.current_hp), max, state: J(BC.readState?.(a) ?? null) };
  }

  // ── timeline + hooks ─────────────────────────────────────────────────────────────
  function tl(k, info = {}) { if (timeline.length < 5000) timeline.push({ t: ts(), k, st: state(), round: director({ required: false })?.dCombat?.round ?? null, turn: turn(), ...J(info) }); }
  function on(hook, fn) { const id = Hooks.on(hook, (...a) => { try { fn(...a); } catch (e) { tl("hookError", { hook, err: e.message }); } }); hookIds.push([hook, id]); return id; }

  // ── assertions (bound to the ledger) ─────────────────────────────────────────────
  const pre = (name, cond, evidence, opts) => L.pre(name, cond, evidence, opts);
  const expect = (name, actual, op, expected, opts) => L.expect(name, actual, op, expected, opts);
  async function control(name, armed, ctl, opts = {}) {
    let a = armed, c;
    try { if (typeof a === "function") a = await a(); c = typeof ctl === "function" ? await ctl() : ctl; }
    catch (e) { return L.fail(name, e, { kind: "control", path: opts.path }); }
    return L.control(name, a, c, opts);
  }
  async function step(name, fn, { path } = {}) {
    try { return await fn(); } catch (e) { L.fail(name, e, { path }); return undefined; }
  }
  async function section(name, fn) {
    const s = L.enter(name);
    try { return await fn(); } catch (e) { L.fail(`${name}: threw`, e); return undefined; } finally { L.exit(s); }
  }

  // ── control swaps + stubs (restore in finally, restore ASSERTED) ─────────────────
  const getP = (o, p) => foundry.utils.getProperty(o, p);
  const unsetPath = (p) => { const i = p.lastIndexOf("."); return i < 0 ? `-=${p}` : `${p.slice(0, i)}.-=${p.slice(i + 1)}`; };
  async function withSwap(doc, path, value, fn) {
    if (!doc?.update || !doc?._source) die(`withSwap: not a document (${doc?.name ?? doc})`);
    const label = `${doc.name ?? doc.id}.${path}`;
    const orig = foundry.utils.deepClone(getP(doc._source, path));
    await doc.update({ [path]: value });
    if (!C.deepEqual(getP(doc._source, path), value)) die(`withSwap ${label}: wrote ${JSON.stringify(value)}, reads ${JSON.stringify(J(getP(doc._source, path)))}`);
    const restore = async () => {
      await doc.update(orig === undefined ? { [unsetPath(path)]: null } : { [path]: orig });
      const back = getP(doc._source, path);
      const ok = orig === undefined ? back === undefined : C.deepEqual(back, orig);
      L.add({ name: `restore ${label}`, kind: "restore", status: ok ? "pass" : "fail", path: "direct", evidence: { orig, now: J(back) }, message: ok ? null : "swap NOT restored", section: null });
      return ok;
    };
    if (typeof fn !== "function") { let done = false; onRestore(`swap ${label}`, async () => { if (!done) { done = true; await restore(); } }); return { restore: async () => { if (!done) { done = true; return restore(); } } }; }
    try { return await fn(); } finally { await restore(); }
  }
  function stub(obj, key, impl, body) {
    if (!obj || !(key in obj)) die(`stub: ${String(key)} is not on the object`);
    const orig = obj[key]; const calls = [];
    const repl = typeof impl === "function" && typeof orig === "function"
      ? function (...a) { if (calls.length < 500) { let args; try { args = J(a); } catch (e) { args = `[unrecordable: ${e?.message ?? e}]`; } calls.push({ t: ts(), args }); } return impl.call(this, orig.bind(this), ...a); }   // recording must never break the call (hunt-fragment-targets 11-22)
      : impl;
    obj[key] = repl;
    const label = `stub ${String(key)}`;
    let done = false;
    const restore = () => { if (done) return true; done = true; obj[key] = orig; const ok = obj[key] === orig;
      L.add({ name: `restore ${label}`, kind: "restore", status: ok ? "pass" : "fail", path: "direct", evidence: { calls: calls.length }, message: ok ? null : "stub NOT restored", section: null }); return ok; };
    const h = { calls, restore, orig };
    if (typeof body !== "function") { onRestore(label, restore); return h; }
    return (async () => { try { await body(h); return h; } finally { restore(); } })();
  }

  // ── dice + RNG ─────────────────────────────────────────────────────────────────
  function seed(n) {
    const r = Math.random, u = CONFIG.Dice.randomUniform;
    Math.random = C.mulberry32(n); CONFIG.Dice.randomUniform = C.mulberry32(n + 7919);
    onRestore(`seed ${n}`, () => { Math.random = r; CONFIG.Dice.randomUniform = u; });
  }
  /** Battle path: patch DiceTerm#randomFace to the plan (exact faces, no orientation math). */
  function forceDice(spec, { performer = null } = {}) {
    const plan = C.facePlan(spec);
    const P = DT() ?? die("forceDice: foundry.dice.terms.DiceTerm not found");
    const prev = P.randomFace; const rolls = [];
    let released = false, seenPerformer = false;
    P.randomFace = function () {
      if (released || (performer && turn() !== performer)) return prev.call(this);
      const f = plan.next(this.faces); if (rolls.length < 500) rolls.push({ t: ts(), faces: this.faces, face: f, st: state(), turn: turn() }); return f;
    };
    const release = () => { if (released) return; released = true; if (P.randomFace !== prev) P.randomFace = prev; };
    const h = { spec, rolls, clamps: plan.clamps, release, harness: C.harnessForce(spec), _tick() { if (performer && !released) { const t = turn(); if (t === performer) seenPerformer = true; else if (seenPerformer && t) release(); } } };
    pins.push(h); onRestore("forceDice", release);
    return h;
  }
  async function pinFirstPick(actorName, actionName, { times = Infinity, optional = false } = {}) {
    const { ActionReaderCore: AR } = await mod("action-reader/actionReader-core.js");
    const orig = AR.weightedPick;
    const h = { actor: actorName, action: actionName, hits: [], misses: [], released: false, optional };
    AR.weightedPick = function (entries, getter) {
      const list = Array.isArray(entries) ? entries : [];
      const isAction = list.length && list.every((e) => e && typeof e === "object" && "itemName" in e);
      if (!h.released && isAction && turn() === actorName && h.hits.length < times) {
        const want = list.find((e) => e.itemName === actionName && Number(getter(e)) > 0);
        const pool = list.map((e) => `${e.itemName}:${Number(getter(e)) || 0}`);
        if (want) { h.hits.push({ t: ts(), round: director({ required: false })?.dCombat?.round ?? null, pool }); return want; }
        h.misses.push({ t: ts(), pool });
      }
      return orig.call(this, entries, getter);
    };
    h.release = () => { h.released = true; if (AR.weightedPick !== orig) AR.weightedPick = orig; };
    pins.push(h); onRestore(`pinFirstPick ${actorName}/${actionName}`, h.release);
    return h;
  }
  /** The REAL ActionReader stages against the REAL director combatant. Refuses without a live director. */
  async function aiPool(actorName, { activationIndex = null } = {}) {
    const d = X().battleDirector?.getActiveDirector?.() ?? die("aiPool: no LIVE Battle Director. A synthetic one leaves the survey unanswered and buildAndPickTargets fails OPEN; refusing.");
    if (!d.dCombat || d.dCombat.ended) die("aiPool: the director has no running dCombat");
    const c = combatant(actorName);
    const ARP = "action-reader/";
    const MP = await mod(ARP + "actionReader-matchAndPickAction.js");
    const { ActionReaderCore } = await mod(ARP + "actionReader-core.js");
    const { resolveActionReaderPerformer } = await mod(ARP + "actionReader-resolvePerformer.js");
    const { buildActionReaderContext } = await mod(ARP + "actionReader-buildContext.js");
    const { readActionReaderPatternTable } = await mod(ARP + "actionReader-readPatternTable.js");
    const { evaluateActionReaderConditions } = await mod(ARP + "actionReader-evaluateConditions.js");
    const idx = activationIndex ?? (Number.isFinite(c.turnsPerRound) ? Math.max(1, c.turnsPerRound - c.turnsRemaining + 1) : 1);
    const ctx = ActionReaderCore.createBaseContext();
    const attached = typeof MP.attachDirectorActionMemory === "function";
    if (attached) MP.attachDirectorActionMemory(ctx, { combatant: c, round: d.dCombat.round });
    const r = Math.random; Math.random = () => 0.5;   // do not consume the seeded stream
    try {
      await resolveActionReaderPerformer(ctx, { token: globalThis.canvas?.tokens?.get?.(c.tokenDoc.id) ?? c.tokenDoc?.object ?? null, combat: null, combatant: null });
      await buildActionReaderContext(ctx, { overrides: { activationIndex: idx } });
      await readActionReaderPatternTable(ctx); await evaluateActionReaderConditions(ctx);
      await MP.matchAndPickActionReaderAction(ctx, { recordMemory: false });
    } finally { Math.random = r; }
    const m = ctx.actionMatchMeta ?? {};
    return { activationIndex: idx, pool: (ctx.actionPickPool ?? []).map((p) => ({ name: p.name, weight: p.weight })), chosen: ctx.chosenAction?.name ?? null,
      memoryAttached: attached, memoryHost: m.memoryHost ?? null, fallback: m.feasibilityFallbackUsed ?? null,
      candidates: (ctx.actionCandidatesAll ?? []).map((x) => ({ name: x.itemName, feasible: x.feasible ?? null, reasons: J(x.feasibilityReasons ?? null), unavailable: x.unavailable ?? null, costShort: x.costShort ?? null, cooldownBlocked: x.cooldownBlocked ?? null })) };
  }
  function memory(actorName) { const c = combatant(actorName); return "actionMemory" in c ? J(c.actionMemory) : null; }

  // ── harness wrapper ──────────────────────────────────────────────────────────────
  async function place(names, { scene = globalThis.canvas?.scene } = {}) {
    if (!scene) die("place: no canvas scene");
    const gs = scene.grid?.size ?? 100; let e = 0, p = 0; const made = [];
    for (const n of names) {
      if (sceneToken(n, scene)) continue;
      const a = actor(n, { base: true }); const pc = a.type === "character" || a.hasPlayerOwner;
      const [t] = await scene.createEmbeddedDocuments("Token", [{ ...a.prototypeToken.toObject(), actorId: a.id, x: (pc ? 10 : 3) * gs, y: (3 + 2 * (pc ? p++ : e++)) * gs, disposition: pc ? 1 : -1, hidden: false }]);
      made.push(t);
    }
    if (made.length) { onRestore("remove placed tokens", async () => { try { await scene.deleteEmbeddedDocuments("Token", made.map((t) => t.id).filter((id) => scene.tokens.get(id))); } catch {} }); await sleep(500); }
    return made.map((t) => t.name);
  }
  // actor name (not token name: a token "Gigas" can carry the actor "Gigas (Reanimated)")
  const nameOfUuid = (u) => { for (const t of globalThis.canvas?.scene?.tokens?.contents ?? []) if (t.uuid === u || t.actor?.uuid === u) return base(t.actor?.name ?? t.name); return u; };
  async function simulate(skillName, caster, targets, opts = {}) {
    if (director({ required: false }) && !opts.allowDuringBattle) die("simulate: a battle is running; the harness builds its OWN synthetic director (pass allowDuringBattle:true if intended)");
    const tlist = Array.isArray(targets) ? targets : [targets];
    if (opts.autoPlace !== false) await place([caster, ...tlist]);
    const ct = sceneToken(caster) ?? die(`simulate: no token for ${caster}`);
    const tts = tlist.map((n) => sceneToken(n) ?? die(`simulate: no token for ${n}`));
    const it = (ct.actor.items.contents.filter((i) => i.name === skillName));
    if (it.length !== 1) die(`simulate: ${ct.actor.name} has ${it.length} items named "${skillName}"`);
    const sk = it[0];
    const kind = opts.kind ?? (String(sk.system?.props?.skill_type ?? "").toLowerCase() === "attack" ? "attack" : "skill");
    const force = opts.force ? C.harnessForce(opts.force) : null;
    const preApply = (opts.preApply ?? []).map((p) => (p.targetActorUuid ? p : { targetActorUuid: sceneToken(p.on)?.actor?.uuid ?? die(`preApply: no token ${p.on}`), data: p.data }));
    const extra = { ...(opts.harness ?? {}), ...(force ? { force } : {}), ...(preApply.length ? { preApply } : {}) };
    const runOnce = (ex) => (kind === "attack"
      ? T().runDirectorAttackSimulate({ attackerTokenUuid: ct.uuid, targetTokenUuids: tts.map((t) => t.uuid), mode: "npc", npcAttackItemUuid: sk.uuid, ...ex })
      : T().runDirectorSkillSimulate({ skillUuid: sk.uuid, casterTokenUuid: ct.uuid, targetTokenUuids: tts.map((t) => t.uuid), liveCost: opts.liveCost ?? true, ...ex }));
    // the Attack harness returns { passes: [{ actionResult }] } (one per weapon pass), the Skill harness { actionResult }
    const arOf = (r) => r?.actionResult ?? r?.passes?.[0]?.actionResult ?? null;
    let res = await runOnce(extra);
    // Harness `force.hit` is the cheapest pair vs the LOWEST target DEF/MDEF
    // (_test-harness-director.js expandForceSemantics, minDef), so on several targets it hits
    // only the weakest one (T2 smoke: MDEF 14/13/15 -> [miss, hit, miss]). A "hit" in a spec
    // means EVERY target is hit: re-run once with explicit faces sized to the HIGHEST defense,
    // using the first pass's own roll (dice sizes + bonus). Captures commit nothing, so the
    // first pass is free. `forceHitAll:false` keeps the harness semantic.
    let forceResolved = null;
    const perT = (r) => arOf(r)?.perTargetResults ?? [];
    if (force?.hit && tts.length > 1 && opts.forceHitAll !== false && res?.ok && perT(res).some((p) => !p.hit)) {
      const roll = arOf(res)?.roll ?? {};
      const dA = Number(roll.dA), dB = Number(roll.dB), bonus = Number(roll.total) - Number(roll.rA) - Number(roll.rB);
      const maxDef = Math.max(...perT(res).map((p) => Number(p.defense) || 0));
      forceResolved = { pass1: { rA: roll.rA ?? null, rB: roll.rB ?? null, total: roll.total ?? null, hits: perT(res).map((p) => !!p.hit) }, dA, dB, bonus, maxDef, rA: null, rB: null };
      if ([dA, dB, bonus].every(Number.isFinite)) {
        let pick = null;
        for (let a = 1; a <= dA && !pick; a++) for (let b = 1; b <= dB; b++) {
          if (a === b && a >= 6) continue; if (a <= 1 && b <= 1) continue;
          if (a + b + bonus >= maxDef) { pick = [a, b]; break; }
        }
        if (!pick) pick = dA === dB ? [dA, dB - 1] : [dA, dB];
        forceResolved.rA = pick[0]; forceResolved.rB = pick[1];
        res = await runOnce({ ...extra, force: { rA: pick[0], rB: pick[1] } });
      } else forceResolved.error = "first pass has no ar.roll {dA, dB, rA, rB, total}";
    }
    if (!res?.ok && !opts.expectRefusal) die(`simulate ${skillName}: ok=false reason=${res?.reason ?? null} resolveError=${res?.resolveError?.message ?? JSON.stringify(J(res?.resolveError ?? null))}`);
    const ar = arOf(res) ?? {}; const cap = res?.captures ?? {};
    const aeCreatedOn = {};
    for (const c of cap.aeCreates ?? []) (aeCreatedOn[nameOfUuid(c.parentUuid)] ??= []).push(c.name);
    return { ok: !!res?.ok, reason: res?.reason ?? null, resolveError: J(res?.resolveError ?? null), kind, harness: kind === "attack" ? "runDirectorAttackSimulate" : "runDirectorSkillSimulate", force, forceResolved, roll: J(arOf(res)?.roll ? { rA: arOf(res).roll.rA, rB: arOf(res).roll.rB, dA: arOf(res).roll.dA, dB: arOf(res).roll.dB, total: arOf(res).roll.total, isCrit: arOf(res).roll.isCrit, isFumble: arOf(res).roll.isFumble } : null),
      ar: { kind: ar.kind ?? null, skillType: ar.skillType ?? null, skillName: ar.skillName ?? null, damageType: ar.damageType ?? null, isCheck: ar.isCheck ?? null, hitTokens: (ar.hitTokenUuids ?? []).map(nameOfUuid) },
      rows: (ar.perTargetResults ?? []).map((p) => ({ target: nameOfUuid(p.tokenUuid), hit: p.hit ?? null, damage: p.damage ?? null, rawDamage: p.rawDamage ?? null, affinity: p.affinity ?? null, defense: p.defense ?? null, crit: p.crit ?? null, mods: J(p.damageModParts ?? []) })),
      aeCreatedOn,
      aeCreates: (cap.aeCreates ?? []).map((c) => ({ on: nameOfUuid(c.parentUuid), name: c.name, statusIds: J(c.statusIds ?? null), charges: c.flags?.[NS]?.charges ?? null })),
      aeUpdates: (cap.aeUpdates ?? []).map((u) => ({ on: nameOfUuid(u.parentUuid), name: u.aeName, patch: J(u.patch) })),
      aeDeletes: (cap.aeDeletes ?? []).map((u) => ({ on: nameOfUuid(u.parentUuid), name: u.aeName })),
      actorWrites: (cap.actorUpdates ?? []).map((w) => ({ on: nameOfUuid(w.actorUuid), patch: J(w.patch) })),
      perActorWrites: J(res?.perActorWrites ?? []), preApplied: J(res?.preApplied ?? []), ...(opts.raw ? { raw: J(res) } : {}) };
  }

  // ── battle flow ──────────────────────────────────────────────────────────────────
  function atBarrier(label, fn, opts = {}) {
    if (battle) die(`atBarrier "${label}": register barriers BEFORE SC.startBattle (the directive list is fixed at start)`);
    if (!opts.caster) die(`atBarrier "${label}": opts.caster (the actor whose DECLARE parks) is required`);
    if (barriers.some((b) => b.label === label)) die(`atBarrier: duplicate label "${label}"`);
    barriers.push({ label, casterName: opts.caster, fn, opts, done: false, runs: [] });
  }
  async function runBarrier(key) {
    const mine = barriers.filter((b) => b.key === key);
    const count = (mine[0]._hits = (mine[0]._hits ?? 0) + 1);
    const ctx = { count, round: dc().round, state: state(), turn: turn() };
    const due = mine.find((b, i) => (!b.done || b.opts.repeat) && (b.opts.when ? !!b.opts.when(ctx) : mine.slice(0, i).every((p) => p.done || p.opts.optional)));
    tl("park", { key, label: due?.label ?? null, count });
    if (!due) return null;
    due.runs.push({ t: ts(), ...ctx });
    let ret = null;
    const s = L.enter(`barrier ${due.label}`);
    try { ret = await due.fn({ ...ctx, label: due.label }); }
    catch (e) { L.fail(`barrier ${due.label}: threw`, e); ret = null; }
    finally { L.exit(s); due.done = true; }
    if (ret == null) return null;
    if (typeof ret === "string") return item(due.casterName, ret);
    if (ret?.documentName === "Item") return ret;
    L.fail(`barrier ${due.label}: bad return`, new SCError("a barrier returns null (the brain plays), an Item, or an item name"));
    return null;
  }
  function tick() {
    try {
      const st = state();
      if (st !== lastState) { lastState = st; if (fsmTrace.length < 5000) fsmTrace.push({ t: ts(), state: st, round: director({ required: false })?.dCombat?.round ?? null, turn: turn() }); }
      const d = director({ required: false }); const c = d?.dCombat;
      if (c && !Object.prototype.hasOwnProperty.call(c, "end") && typeof c.end === "function") {
        const protoEnd = c.end;
        c.end = function (...a) { endCalls.push({ t: ts(), state: state(), round: this.round, stack: String(new Error().stack).split("\n").slice(2, 6).join(" | ").slice(0, 400) }); return protoEnd.apply(this, a); };
        onRestore("dCombat.end capture", () => { try { delete c.end; } catch {} });
      }
      if (c?.ended && !ended) { ended = true; tl("ended"); }
      if (battle?.skipAnimations && X().battleDirector?.status?.()?.running) X().battleDirector.skipAnimation?.();
      for (const p of pins) p._tick?.();
    } catch {}
  }
  async function startBattle(opts = {}) {
    if (battle) die("startBattle: a battle was already started in this eval");
    if (globalThis.game?.paused) await game.togglePause(false, true);
    const enemies = (opts.enemies ?? []).map((e) => { const n = typeof e === "string" ? e : e.name; const a = actor(n, { base: true }); return { uuid: a.uuid, quantity: e.quantity ?? 1 }; });
    if (!enemies.length) die("startBattle: enemies:[names] required");
    const keys = new Map();
    for (const b of barriers) { const a = actor(b.casterName, { base: true }); if (!keys.has(a.uuid)) keys.set(a.uuid, { key: `Park.SC${keys.size}`, b }); b.key = keys.get(a.uuid).key; b.casterUuid = a.uuid; }
    const scripts = [...keys.entries()].map(([uuid, { key, b }]) => ({ caster: uuid, skill: key, targets: b.opts.targets ?? "enemy", ...(b.opts.force ? { force: b.opts.force } : {}), once: b.opts.once ?? true }));
    if (scripts.length) {
      const real = globalThis.fromUuid;
      const parkKeys = new Set([...keys.values()].map((v) => v.key));
      globalThis.fromUuid = async function (uuid, ...rest) { if (typeof uuid === "string" && parkKeys.has(uuid)) return runBarrier(uuid); return real.call(this, uuid, ...rest); };
      onRestore("fromUuid barrier", () => { globalThis.fromUuid = real; });
    }
    if (opts.seed !== null) seed(opts.seed ?? 11);
    if (carried.__simBefore === undefined) carried.__simBefore = simIds();   // cleanupSim scope (handed across reloads)
    poll = realInterval(tick, 30);
    onRestore("poll", () => clearInterval(poll));
    const simOpts = { pace: "fast", maxRounds: 6, expectedRounds: 6, guests: true, ...(opts.sim ?? {}), enemies, scripts: [...(opts.sim?.scripts ?? []), ...scripts] };
    for (const k of ["conflictEvent", "conflictEventOptions", "maxRounds", "expectedRounds", "guests", "scene", "engagement", "startingZp", "enemyZp", "reactions", "forceReactions"]) if (opts[k] !== undefined) simOpts[k] = opts[k];
    battle = { skipAnimations: opts.skipAnimations !== false, finished: false, result: null, error: null, simOpts: J(simOpts), t0: ts() };
    battle.promise = X().sim.run(simOpts).then((r) => { battle.result = r; }, (e) => { battle.error = String(e?.stack ?? e).slice(0, 800); }).finally(() => { battle.finished = true; });
    // hand the LIVE sim config across an F5 (SC.resumeSim re-arms the brain with it); SimMode.begin runs a moment after sim.run starts
    (async () => { try { const SM = (await mod("battle-director/sim/sim-mode.js")).SimMode; await until(() => SM.active, 60000, { label: "SimMode.active", quiet: true }); if (SM.active) carry("__simConfig", SM.config); } catch { /* resumeSim falls back to simOpts */ } })();
    return battle;
  }
  async function endBattle({ timeout = 60000 } = {}) {
    if (!battle) return null;
    if (!battle.finished) { try { await X().sim.abort?.(); } catch (e) { notes.abortErr = String(e); } }
    await until(() => battle.finished, timeout, { label: "the sim to finish after abort", quiet: true });
    await sleep(2000);
    const r = battle.result;
    return { finished: battle.finished, err: battle.error, outcome: r?.outcome ?? null, rounds: r?.rounds ?? null, stalled: r?.stalled ?? null,
      caveat: "sim outcome classify ignores the real end for held/boss endings (area C2): assert on SC.endCalls() + side-wipe logs" };
  }
  const seenSince = (t0, pred) => fsmTrace.find((f) => f.t >= t0 && pred(f));
  async function untilState(name, timeout = 60000) {
    const t0 = ts(); const m = (s) => (name instanceof RegExp ? name.test(String(s)) : Array.isArray(name) ? name.includes(s) : s === name);
    if (m(state())) return { state: state(), t: ts(), round: dc({ required: false })?.round ?? null, turn: turn() };
    return until(() => seenSince(t0, (f) => m(f.state)), timeout, { label: `FSM state ${name}` });
  }
  async function nextActivation(performer, timeout = 120000) {
    const t0 = ts();
    return until(() => seenSince(t0, (f) => f.state === "DECLARE" && f.turn === performer), timeout, { label: `${performer}'s next DECLARE` });
  }

  // ── authoring emits (T2 wraps each emit and hands its value here) ─────────────────
  async function author(label, value, { retry = null, waitFor = null, timeout = 30000 } = {}) {
    let v = value !== undefined ? value : authored[label];
    const okOf = (x) => !!x && !x.error && x.ok !== false && !(x.preflight?.fails?.length);
    if (!okOf(v) && waitFor) { await until(waitFor, timeout, { label: `${label} author precondition`, quiet: true }); }
    if (!okOf(v) && typeof retry === "function") { notes[`author.${label}.first`] = J(v); v = await retry(); }
    authored[label] = v;
    return L.pre(`author ${label}: emit ran ok, preflight clean`, okOf(v), { error: v?.error ?? null, fails: v?.preflight?.fails ?? null, ok: v?.ok ?? null });
  }

  // ── teardown + result ───────────────────────────────────────────────────────────
  async function restoreAll(why) {
    while (restorers.length) { const r = restorers.pop(); try { await r.fn(); } catch (e) { leaks.push({ restorer: r.label, err: e.message }); } }
    for (const [h, id] of hookIds.splice(0)) { try { Hooks.off(h, id); } catch {} }
    Object.assign(console, origConsole);
    const P = DT();
    const seams = [["fromUuid", () => globalThis.fromUuid, (v) => { globalThis.fromUuid = v; }],
      ["Math.random", () => Math.random, (v) => { Math.random = v; }],
      ["CONFIG.Dice.randomUniform", () => CONFIG?.Dice?.randomUniform, (v) => { CONFIG.Dice.randomUniform = v; }],
      ["DiceTerm#randomFace", () => P?.randomFace, (v) => { if (P) P.randomFace = v; }],
      ["ONI.CheckRequester", () => globalThis.ONI?.CheckRequester, (v) => { if (globalThis.ONI) globalThis.ONI.CheckRequester = v; }],
      ["ONI.CheckRequester.request", () => globalThis.ONI?.CheckRequester?.request, (v) => { if (globalThis.ONI?.CheckRequester) globalThis.ONI.CheckRequester.request = v; }]];
    const key = { "fromUuid": "fromUuid", "Math.random": "random", "CONFIG.Dice.randomUniform": "uniform", "DiceTerm#randomFace": "randomFace", "ONI.CheckRequester": "crObj", "ONI.CheckRequester.request": "crRequest" };
    for (const [n, get, set] of seams) { const want = pristine[key[n]]; if (want !== undefined && get() !== want) { leaks.push({ seam: n, why, src: String(get()).slice(0, 160) }); try { set(want); } catch {} } }
  }
  // keepBattle (a Staging PHASE that ends before a real F5): leave the sim running (the world is paused at a
  // pauseAt gate), only tear down the seams. The reload kills the sim brain; the next phase resumes the director.
  async function end({ timeout = 60000, keepBattle = false } = {}) {
    let b = null;
    if (keepBattle) b = battle ? { finished: battle.finished, err: battle.error, kept: true } : null;
    else { try { b = await endBattle({ timeout }); } catch (e) { L.fail("endBattle", e); } }
    const fpsOut = fpsState ? fpsRead({ raw: true }) : null;
    for (const x of barriers) if (!x.runs.length && !x.opts.optional) L.add({ name: `barrier ${x.label} was reached`, kind: "pre", status: "void", message: "the barrier never ran: its setup and asserts did not happen", section: null });
    for (const p of pins) if (p.action && !p.optional && !p.hits.length) L.add({ name: `pinFirstPick ${p.actor}/${p.action} applied`, kind: "pre", status: "void", message: `never applied; pools seen: ${JSON.stringify(p.misses.slice(0, 3).map((m) => m.pool))}`, section: null });
    await restoreAll("SC.end");
    if (leaks.length) notes.leaks = leaks;   // engine or check left a seam patched; forced back. Evidence, not a FAIL.
    const r = result({ battle: b });
    if (fpsOut) r.fps = fpsOut;   // NOT through safeClone: it caps arrays at 200 and the raw frame list is longer
    return r;
  }
  // ── recorders (observers; they never clone engine arguments, never break the call) ──
  const entryName = (e) => e?.itemName ?? e?.name ?? e?.tokenName ?? e?.tokenDoc?.name ?? e?.token?.name ?? e?.actor?.name ?? e?.tokenId ?? null;
  /** Every ActionReaderCore.weightedPick: {t, round, kind: action|target, cur, curTok, pool["name:weight"], chosen, ...attribute(cur, d)}.
   *  pin(rec, list, getter) may return one of the list's entries to force it (rec.pinned). Restored at SC.end. */
  async function recordPicks({ attribute = null, pin = null, limit = 2000, includePreviews = false } = {}) {
    const { ActionReaderCore: AR } = await mod("action-reader/actionReader-core.js");
    const orig = AR.weightedPick;
    if (typeof orig !== "function") die("recordPicks: ActionReaderCore.weightedPick is not a function");
    const h = { picks: [], previews: [], released: false, errors: [] };
    const wrap = function (entries, getter) {
      // GM-desk previews (previewEnemyActionOdds, recordMemory:false) call the same weightedPick synchronously inside an
      // awaited chain; V8's async stack names it. Gate-2: they must not be attributed to the current combatant as picks.
      let preview = false; try { preview = /previewEnemyActionOdds/.test(new Error().stack ?? ""); } catch { /* */ }
      let out = orig.call(this, entries, getter);
      if (h.released) return out;
      if (preview && !includePreviews) {
        try { if (h.previews.length < limit) h.previews.push({ t: ts(), pool: (Array.isArray(entries) ? entries : []).map((e) => entryName(e)), preview: true }); } catch { /* */ }
        return out;
      }
      try {
        const list = Array.isArray(entries) ? entries : [];
        const kind = list.length && list.every((e) => e && typeof e === "object" && "itemName" in e) ? "action" : "target";
        const d = director({ required: false }); const cur = d?.dCombat?.current ?? null;
        const w = (e) => { try { return Number(getter ? getter(e) : e?.weight) || 0; } catch { return 0; } };
        const rec = { t: ts(), round: d?.dCombat?.round ?? null, kind, cur: base(cur?.actorDoc?.name ?? "") || turn(), curTok: cur?.tokenDoc?.id ?? null,
          pool: list.map((e) => `${entryName(e)}:${w(e)}`), chosen: entryName(out) };
        if (preview) rec.preview = true;
        if (kind === "action") {   // the PERFORMER is the actor that owns the candidate items, which can differ from dCombat.current
          try { const a = list[0]?.item?.parent ?? null; if (a) { rec.performer = base(a.name ?? ""); rec.performerActorId = a.id ?? null; const pc = d?.dCombat?.combatants?.find?.((c) => (c.actorDoc?.id ?? c.tokenDoc?.actor?.id) === a.id); rec.performerTok = pc?.tokenDoc?.id ?? null; } } catch { /* */ }
        }
        if (attribute) { try { Object.assign(rec, J(attribute(cur, d))); } catch (e) { rec.attributeError = String(e?.message ?? e); } }
        if (pin) {
          let p = null; try { p = pin(rec, list, getter); } catch (e) { rec.pinError = String(e?.message ?? e); }
          if (p && list.includes(p)) { out = p; rec.chosen = entryName(p); rec.pinned = true; }
        }
        if (h.picks.length < limit) h.picks.push(rec);
      } catch (e) { if (h.errors.length < 20) h.errors.push(String(e?.message ?? e)); }
      return out;
    };
    AR.weightedPick = wrap;
    h.release = () => { h.released = true; if (AR.weightedPick === wrap) AR.weightedPick = orig; };
    h.actions = () => h.picks.filter((p) => p.kind === "action");
    onRestore("recordPicks", h.release);
    return h;
  }
  /** Polls director.ctx.actionResult (wall clock); one row per new action result:
   *  {t, round, cur, curTok, performer, skill, targets[], hits[], ...attribute(cur, d, ar)}. Stopped at SC.end. */
  function recordActs({ every = 30, attribute = null, limit = 2000, dedupe = false } = {}) {
    const h = { acts: [], stopped: false, errors: [] }; let last = null;
    const nm = (u) => { try { const x = globalThis.fromUuidSync?.(u); return base(x?.actor?.name ?? x?.name ?? u); } catch { return u; } };
    const tick = () => {
      if (h.stopped) return;
      try {
        const d = director({ required: false }); const ar = d?.ctx?.actionResult;
        if (!ar || ar === last) return;
        last = ar; const cur = d.dCombat?.current ?? null; const ptr = ar.perTargetResults ?? [];
        const tu = [...new Set([...ptr.map((p) => p.tokenUuid), ...(ar.hitTokenUuids ?? []), ...(ar.targetTokenUuids ?? [])])].filter(Boolean);
        const rec = { t: ts(), round: d.dCombat?.round ?? null, cur: base(cur?.actorDoc?.name ?? "") || null, curTok: cur?.tokenDoc?.id ?? null,
          performer: base(ar.attacker?.name ?? ar.caster?.name ?? ar.performerName ?? "") || null, performerTok: ar.attacker?.tokenUuid ?? ar.casterTokenUuid ?? null,
          state: state(), skill: ar.skillName ?? ar.weapon?.name ?? null, targets: tu.map(nm), hits: ptr.filter((p) => p.hit).map((p) => nm(p.tokenUuid)) };
        if (attribute) { try { Object.assign(rec, J(attribute(cur, d, ar))); } catch (e) { rec.attributeError = String(e?.message ?? e); } }
        // dedupe:true -> one row per action: a row with the same round/curTok/performer/skill as the previous one is merged into it (the later row wins, `rows` counts them)
        const prev = h.acts[h.acts.length - 1];
        if (dedupe && prev && prev.round === rec.round && prev.curTok === rec.curTok && prev.performer === rec.performer && prev.skill === rec.skill) h.acts[h.acts.length - 1] = { ...rec, rows: (prev.rows ?? 1) + 1 };
        else if (h.acts.length < limit) h.acts.push(rec);
      } catch (e) { if (h.errors.length < 20) h.errors.push(String(e?.message ?? e)); }
    };
    const id = realInterval(tick, every);
    h.stop = () => { if (!h.stopped) { h.stopped = true; clearInterval(id); } return true; };
    h.tick = tick;
    onRestore("recordActs", h.stop);
    return h;
  }
  /** captureLogs() = the default channels (errors, ai); captureLogs({name: /rx/}) or (["errors", {mine: /x/}]). Register BEFORE the battle. */
  function captureLogs(channels = null, { limit = 400 } = {}) {
    const list = channels == null ? [DEFAULT_LOG_CHANNELS] : Array.isArray(channels) ? channels : [channels];
    const names = [];
    for (const c of list) {
      if (typeof c === "string") { const rx = DEFAULT_LOG_CHANNELS[c] ?? die(`captureLogs: no default channel "${c}" (have ${Object.keys(DEFAULT_LOG_CHANNELS).join(", ")})`); logs.addChannel(c, rx, { limit }); names.push(c); continue; }
      for (const [n, rx] of Object.entries(c ?? {})) { logs.addChannel(n, rx, { limit }); names.push(n); }
    }
    return { names, lines: (n) => logs.lines(n), all: () => Object.fromEntries(names.map((n) => [n, logs.lines(n)])) };
  }
  function result(extra = {}) {
    return L.result({ notes: J(notes), timeline: timeline.slice(0, 2000), fsm: fsmTrace.slice(0, 2000), endCalls: J(endCalls),
      barriers: barriers.map((b) => ({ label: b.label, caster: b.casterName, runs: b.runs })),
      pins: pins.map((p) => ({ actor: p.actor ?? null, action: p.action ?? null, spec: p.spec ?? null, hits: p.hits?.length ?? p.rolls?.length ?? 0 })),
      logs: logs.dump(), wallS: ts(), runnerErrors: J(globalThis.__runner?.errors ?? null), carry: J(carried), ...J(extra) });
  }

  // ── Staging helpers (T4): pause-gate, state dump, fps sampler, PC driver, sim clean-up, phase carry ───────────
  // A real F5 cannot span one eval, so a Staging spec runs in PHASES (stage-spec.mjs): each check phase is its own
  // eval with a fresh SC; `SC.carry(k, v)` hands JSON to the next phase as `carry` (params.carry).
  const carried = {};
  function carry(k, v) {
    if (k && typeof k === "object") { for (const [a, b] of Object.entries(k)) carried[a] = J(b); return J(carried); }
    if (v === undefined) return J(carried[k] ?? globalThis.__SC_PARAMS?.carry?.[k] ?? null);
    carried[k] = J(v); return carried[k];
  }
  const simIds = () => (globalThis.game?.actors?.contents ?? []).filter((a) => /\[SIM\]/.test(a.name ?? "")).map((a) => a.id);
  const ownerOfTokDoc = (td) => { const u = td?.flags?.[NS]?.soulFragmentOwner; if (!u) return null; try { return base(globalThis.fromUuidSync?.(u)?.name ?? u); } catch { return u; } };
  /** live director (FSM state, round, current, every combatant's turn fields) + the scene's SAVED directorState + canvas tokens. */
  function stateDump() {
    const d = director({ required: false });
    const live = d?.dCombat ? { state: state(), round: d.dCombat.round, current: base(d.dCombat.current?.actorDoc?.name ?? d.dCombat.current?.name ?? ""), currentId: d.dCombat.current?.id ?? null,
      currentTok: d.dCombat.current?.tokenDoc?.id ?? null, currentSide: d.dCombat.current?.side ?? null, paused: !!globalThis.game?.paused,
      cs: d.dCombat.combatants.map((c) => ({ id: c.id, name: base(c.name), tok: c.tokenDoc?.id ?? null, owner: ownerOfTokDoc(c.tokenDoc), side: c.side, turnsRemaining: c.turnsRemaining, turnsPerRound: c.turnsPerRound,
        defeated: !!c.defeated, phaseLock: J(c.phaseLock ?? null), turnPriority: J(c.turnPriority ?? null), actionMemory: J(c.actionMemory ?? null), hp: c.tokenDoc?.actor?.system?.props?.current_hp ?? null })) } : null;
    const sc = (globalThis.game?.scenes?.contents ?? []).find((s) => s.getFlag?.(NS, "directorState")); const st = sc?.getFlag?.(NS, "directorState");
    const saved = st ? { scene: sc.name, round: st.dCombat?.round ?? null, currentCombatantId: st.dCombat?.currentCombatantId ?? st.currentCombatantId ?? null, phase: st.phase ?? st.fsmState ?? null,
      cs: (st.dCombat?.combatants ?? []).map((c) => ({ id: c.id, name: base(c.name), turnsRemaining: c.turnsRemaining, defeated: c.defeated, phaseLock: J(c.phaseLock ?? null), turnPriority: J(c.turnPriority ?? null), actionMemory: J(c.actionMemory ?? null) })) } : null;
    return J({ t: ts(), live, saved, scene: globalThis.canvas?.scene?.name ?? null,
      canvasTokens: globalThis.canvas?.tokens?.placeables?.map((t) => ({ name: t.document.name, id: t.document.id, actorLink: t.document.actorLink, owner: ownerOfTokDoc(t.document), visible: t.visible, rendered: !!t.mesh })) ?? null });
  }
  /** The pause-gate: a 5 ms wall-clock interval runs pred(); the first time it is truthy the world is paused
   *  (game.togglePause(true, true)) and the promise resolves with {hit: pred's value, paused, dump: stateDump()}.
   *  pred may be async (it is never re-entered). Timeout: throws (quiet:true resolves null). */
  function pauseAt(pred, { timeout = 300000, every = 5, quiet = false, label = "pauseAt predicate" } = {}) {
    return new Promise((resolve, reject) => {
      const t0 = realNow(); let busy = false, done = false, lastErr = null;
      const id = realInterval(async () => {
        if (busy || done) return; busy = true;
        try {
          let v = null; try { v = await pred(); } catch (e) { lastErr = e; }
          if (done) return;
          if (v) {
            done = true; clearInterval(id);
            try { await globalThis.game.togglePause(true, true); } catch (e) { notes.pauseErr = String(e?.message ?? e); }
            const dump = stateDump(); tl("pauseAt", { state: dump.live?.state ?? null, round: dump.live?.round ?? null, current: dump.live?.current ?? null });
            return resolve({ hit: J(v), paused: !!globalThis.game?.paused, dump });
          }
          if (realNow() - t0 > timeout) {
            done = true; clearInterval(id);
            if (quiet) return resolve(null);
            reject(new SCError(`pauseAt: timed out after ${timeout} ms waiting for ${label}${lastErr ? ` (last error: ${lastErr.message})` : ""}`));
          }
        } finally { busy = false; }
      }, every);
      onRestore("pauseAt interval", () => { done = true; clearInterval(id); });
    });
  }
  async function unpause() { if (globalThis.game?.paused) { await game.togglePause(false, true); tl("unpause"); return true; } return false; }
  // rAF frame sampler. Frames over spikeMs (100) are kept with the FSM state / round / turn and the last console line
  // at that moment, so a perf hunt can attribute them. A reload ends it (each phase samples its own).
  let fpsState = null;
  function fpsStart({ spikeMs = 100, maxSpikes = 200 } = {}) {
    if (fpsState?.on) return false;
    const F = fpsState = { d: [], last: 0, on: true, t0: realNow(), spikeMs, maxSpikes, spikes: [], readOut: null };
    const loop = (t) => {
      if (!F.on) return;
      if (F.last) {
        const dt = t - F.last; F.d.push(dt);
        if (dt > F.spikeMs && F.spikes.length < F.maxSpikes) {
          let st = null, rd = null, tu = null, line = null;
          try { st = state(); rd = director({ required: false })?.dCombat?.round ?? null; tu = turn(); const r = logs.ring(); line = r.length ? String(r[r.length - 1].s).slice(0, 140) : null; } catch { /* */ }
          F.spikes.push({ t: ts(), ms: +dt.toFixed(1), state: st, round: rd, turn: tu, lastLog: line });
        }
      }
      F.last = t; requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    onRestore("fps sampler", () => { F.on = false; });
    return true;
  }
  function fpsRead({ raw = false, stop = true } = {}) {
    const F = fpsState; if (!F) return null;
    if (stop) F.on = false;
    const a = F.d.slice().sort((x, y) => x - y); const n = a.length;
    let out = { n: 0 };
    if (n) {
      const avg = a.reduce((s, x) => s + x, 0) / n;
      out = { n, avgMs: +avg.toFixed(2), avgFps: +(1000 / avg).toFixed(1), p95Ms: +a[Math.floor(n * 0.95)].toFixed(2), worstMs: +a[n - 1].toFixed(2),
        over33: a.filter((x) => x > 33).length, over100: a.filter((x) => x > 100).length };
    }
    Object.assign(out, { wallS: +((realNow() - F.t0) / 1000).toFixed(1), spikeMs: F.spikeMs, spikes: F.spikes.slice() });
    if (raw) out._d = F.d.map((x) => Math.round(x * 10) / 10);
    F.readOut = out;
    return out;
  }
  // After a real F5 the sim brain is gone and the resumed director waits for PC input at three places (T4 probe,
  // specs/staging/probe-force-after-f5):
  //   TURN_START  the party-side "who acts" picker (GM-local pills by the tokens, or the GM desk's Take Turn tiles)
  //               -> click the first one (the GM's own UI; forceNextTurn refuses in TURN_START)
  //   DECLARE     a PC's turn (compose menu) -> GM battleDirector.forceNextTurn() (TURN_END, the desk "Next Turn")
  //   STANDALONE_REACTION_WINDOW / FREE_ACTION_WINDOW  a PC reaction menu (ask pass) holds the dispatch lock
  //               -> click its Pass blade (expanding the indicator first). forceNextTurn here wedged the FSM
  //               (T4 run 1), so windows are only forced when windowForceMs is given.
  //   CONFIRM     a PC's action card left open by the reload -> click its Cancel (cardMode "cancel", default; back to
  //               DECLARE, which is then forced) or Confirm (cardMode "confirm", the desk's "Confirm the card").
  //               An ENEMY card waits for the GM's Confirm too once the sim brain is gone -> click Confirm.
  //   any state   a card's reaction prompt (".fud-btn-reaction-skip") stuck for 2 x stuckMs -> click Skip
  const FORCE_STATES = ["DECLARE"];
  /** What is open right now: Foundry apps/dialogs, visible DOM windows + buttons, CheckRequester surface, the last BD lines.
   *  Recorded as an INFO row by driveThroughPCs when the FSM sits in one state for stallMs, so a stall explains itself. */
  function openUiDump({ bdLines = 30 } = {}) {
    const vis = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
    const out = {};
    try { out.state = stateDump(); } catch (e) { out.stateErr = String(e?.message ?? e); }
    try { out.v2 = [...(foundry.applications?.instances?.values?.() ?? [])].map((a) => `${a.constructor?.name}#${a.id}:${(a.title ?? a.options?.window?.title ?? "").toString().slice(0, 60)}`); } catch { /* */ }
    try { out.v1 = Object.values(globalThis.ui?.windows ?? {}).map((a) => `${a.constructor?.name}#${a.id}:${String(a.title ?? "").slice(0, 60)}`); } catch { /* */ }
    try {
      out.dom = [...document.querySelectorAll(".app.window-app, dialog, .application, .fud-card, .fud-react-menu, .fud-pickturn, [class*='check-req'], [class*='cr-'], [class*='roll-prompt']")].filter(vis)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 70)}#${el.id}: ${(el.innerText ?? "").replace(/\s+/g, " ").slice(0, 120)}`).slice(0, 25);
      out.buttons = [...document.querySelectorAll("button, [data-action], .blade, .pill, [data-a]")].filter(vis)
        .filter((el) => !el.closest("#sidebar, #ui-left, #ui-bottom, #players, #controls, #navigation"))
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} [${el.dataset?.action ?? el.dataset?.a ?? ""}] ${(el.innerText ?? "").replace(/\s+/g, " ").slice(0, 40)}`).slice(0, 40);
    } catch { /* */ }
    try {
      const CR = globalThis.ONI?.CheckRequester ?? globalThis.oni?.CheckRequester ?? globalThis.game?.modules?.get?.(NS)?.api?.checkRequester;
      if (CR) out.checkRequester = { keys: Object.keys(CR).slice(0, 30), pending: J(CR.pending ?? CR._pending ?? CR.requests ?? CR.active ?? null) };
    } catch { /* */ }
    try { out.bd = (globalThis.__bdLog ?? []).slice(-bdLines).map((x) => String(typeof x === "string" ? x : x?.s ?? JSON.stringify(x)).slice(0, 200)); } catch { /* */ }
    return J(out);
  }
  function clickCard(mode) {
    // a card with PC reaction pills still pending is LOCKED: Confirm does nothing until they are skipped
    // (the desk's "Skip open reactions", gm-desk.js cmd skipReactions)
    const pend = [...document.querySelectorAll('.fud-bf-reaction-pill.is-ask[data-fud-reaction-pending="1"] [data-fud-reaction-action="skip"]')].filter((el) => el.isConnected);
    if (pend.length) { for (const b of pend) b.click(); return { via: "card pending reactions skipped", n: pend.length }; }
    const btn = (sel) => [...document.querySelectorAll(sel)].find((el) => el.isConnected && !el.disabled);
    const el = mode === "confirm" ? btn(".fud-btn-confirm") : (btn(".fud-btn-cancel") ?? btn(".fud-btn-confirm"));
    if (!el) return null;
    el.click(); return { via: `card ${el.classList.contains("fud-btn-cancel") ? "cancel" : "confirm"}` };
  }
  function clickReactionSkip() {
    const el = [...document.querySelectorAll(".fud-btn-reaction-skip")].find((x) => x.isConnected && !x.disabled);
    if (!el) return null; el.click(); return { via: "card reaction skip" };
  }
  const ASK_STATES = ["RESOLVE", "REACTION_WINDOW"];
  const WINDOW_STATES = ["STANDALONE_REACTION_WINDOW", "FREE_ACTION_WINDOW"];
  function clickReactionPass() {
    const pass = [...document.querySelectorAll(".fud-react-menu .blade.is-pass")].find((el) => el.isConnected);
    if (pass) { pass.click(); return { via: "pass blade", menus: document.querySelectorAll(".fud-react-menu").length }; }
    // with the GM Battle Desk on, a standalone reaction window is answered in the desk console (gm-desk.js
    // deskSpawnReaction / onSrxClick): "Skip all", else each row's Skip
    const all = [...document.querySelectorAll('[data-a="skipall"]')].find((el) => el.isConnected);
    if (all) { all.click(); return { via: "desk skip all" }; }
    const sk = [...document.querySelectorAll('.gmd-crx-b.skip[data-a="skip"]')].filter((el) => el.isConnected);
    if (sk.length) { sk[0].click(); return { via: "desk row skip", rows: sk.length }; }
    const ind = [...document.querySelectorAll(".fud-react-indicator .pill")].find((el) => el.isConnected);
    if (ind) { ind.click(); return { via: "indicator (expand)" }; }
    return null;
  }
  // OPPORTUNITY_WINDOW (state-handlers.js:8490 oppSys.offer; opportunity-dialog.js:485): a crit/opportunity picker the
  // actor's player answers with Spend or Decline. After an F5 the sim brain is gone, so it waits forever (T4b run 1:
  // Keren's fragment, 600 s). The GM/player answer: Decline (a chip click, not a pick that changes the battle).
  function clickOpportunityDecline() {
    const el = [...document.querySelectorAll(".oni-opp-btn-decline")].find((x) => x.isConnected && !x.disabled);
    if (!el) return null; el.click(); return { via: "opportunity decline" };
  }
  // A group Skill Check (check-requester/cr-api.js: backdrop #oni-cr-backdrop, per PC panel `.oni-cr-roll-btn` die buttons,
  // then `.oni-cr-confirm-btn`; click delegation at cr-api.js:1229). Nidhogg's Requiem of Soul RESOLVE waits on it for
  // the PCs (T4b run 3, 600 s). Answer as the players would: roll every die, then confirm.
  function clickCheckRequester() {
    const ok = (el) => el.isConnected && !el.disabled && !el.classList.contains("is-done");
    const roll = [...document.querySelectorAll("#oni-cr-backdrop .oni-cr-roll-btn")].find(ok);
    if (roll) { roll.click(); return { via: "check roll", die: roll.dataset?.die ?? null, slot: roll.dataset?.slot ?? null }; }
    const conf = [...document.querySelectorAll("#oni-cr-backdrop .oni-cr-confirm-btn")].find(ok);
    if (conf) { conf.click(); return { via: "check confirm", slot: conf.dataset?.slot ?? null }; }
    return null;
  }
  function clickTurnPicker() {
    const vis = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
    const pill = [...document.querySelectorAll(".fud-pickturn .pill[data-combatant-id]")].find(vis);
    if (pill) { pill.click(); return { via: "pill", combatantId: pill.dataset.combatantId, name: pill.textContent?.trim() ?? null }; }
    const tile = [...document.querySelectorAll("[data-ti]")].find(vis) ?? [...document.querySelectorAll("[data-take]")].find(vis);
    if (tile) { tile.click(); return { via: tile.dataset.ti != null ? "desk tile" : "desk roster", index: tile.dataset.ti ?? tile.dataset.take, name: tile.textContent?.trim()?.slice(0, 40) ?? null }; }
    return null;
  }
  /** Advance a resumed (brain-less) battle through PC input points until until() is truthy. Enemy turns stay with the
   *  autopilot (forceEnemy:true also skips a stuck enemy DECLARE). A paused world is unpaused (counted).
   *  Resolves {reason: "until"|"maxTurns"|"ended"|"timeout"(quiet), forces[], picks[], passes[], unpaused, trace[]}. */
  async function driveThroughPCs({ until: stopWhen = null, maxTurns = 12, stuckMs = 1500, windowForceMs = null, cardMode = "cancel", timeout = 300000, every = 100, forceEnemy = false, quiet = false, stallMs = 20000, maxDumps = 6, stallAbortMs = 90000 } = {}) {
    let dumps = 0, dumpedSig = null, fsmKey = null, fsmSince = realNow();
    const t0 = realNow(); const forces = [], picks = [], passes = [], trace = []; let unpaused = 0; let since = realNow(), sig = null;
    const out = (reason) => ({ reason, forces, picks, passes, unpaused, trace });
    while (realNow() - t0 < timeout) {
      const d = director({ required: false }); const c = d?.dCombat;
      if (!c || c.ended) return out("ended");
      try { if (stopWhen && await stopWhen()) return out("until"); } catch { /* keep driving */ }
      if (globalThis.game?.paused) { await game.togglePause(false, true); unpaused++; tl("driveThroughPCs: unpaused"); }
      const st = state(); const cur = c.current ?? null; const s = `${st}|${c.round}|${c.currentSide}|${cur?.id ?? ""}|${cur?.turnsRemaining ?? ""}`;
      if (s !== sig) { sig = s; since = realNow(); if (trace.length < 300) trace.push({ t: ts(), state: st, round: c.round, side: c.currentSide ?? null, turn: base(cur?.actorDoc?.name ?? cur?.name ?? ""), curSide: cur?.side ?? null, turnsRemaining: cur?.turnsRemaining ?? null }); }
      const stuck = realNow() - since;
      const fk = `${st}|${c.round}|${cur?.id ?? ""}`; if (fk !== fsmKey) { fsmKey = fk; fsmSince = realNow(); }
      if (stallAbortMs && realNow() - fsmSince >= stallAbortMs) {
        try { L.info(`driveThroughPCs stall dump #final: ${st} ${Math.round((realNow() - fsmSince) / 1000)} s`, openUiDump()); } catch { /* ignore */ }
        const o = out(`stall:${st}`); o.stalled = true; return o;
      }
      if (stuck >= stallMs && dumps < maxDumps && dumpedSig !== `${sig}|${Math.floor(stuck / stallMs)}`) {
        dumpedSig = `${sig}|${Math.floor(stuck / stallMs)}`; dumps++;
        try { L.info(`driveThroughPCs stall dump #${dumps}: ${st} ${Math.round(stuck / 1000)} s`, openUiDump()); } catch (e) { tl("stall dump failed", { err: String(e?.message ?? e) }); }
      }
      const enemy = st === "TURN_START" ? c.currentSide === "enemy" : cur?.side === "enemy";
      const acted = (r, list, label) => { const x = { t: ts(), state: st, round: c.round, turn: base(cur?.actorDoc?.name ?? cur?.name ?? ""), stuckMs: Math.round(stuck), ...r }; list.push(x); tl(label, x); since = realNow(); };
      if (stuck >= stuckMs && forces.length + picks.length >= maxTurns) return out("maxTurns");
      if (stuck >= 2 * stuckMs && passes.length < 200) { const p = clickReactionSkip(); if (p) { acted(p, passes, "reaction skip click"); await realSleep(every); continue; } }
      if (document.getElementById("oni-cr-backdrop") && stuck >= Math.min(stuckMs, 1000)) {
        const p = clickCheckRequester(); if (p) { acted(p, picks, "check requester click"); await realSleep(every); continue; }
      }
      if (st === "CONFIRM" && stuck >= stuckMs) {
        // an ENEMY card also waits for the GM's Confirm after an F5 (the sim brain confirmed it before; T4 cooldown run 1
        // sat 590 s in a fragment's CONFIRM); a PC card follows cardMode
        const p = clickCard(enemy ? "confirm" : cardMode); if (p) acted({ ...p, enemy }, picks, "card click");
      } else if (ASK_STATES.includes(st) && stuck >= stuckMs && clickReactionPass) {
        // RESOLVE / REACTION_WINDOW hold an ASK pass too ("ReactionMenu: spawned 1 candidate(s) on Hina for
        // creature_lose_resource", T4b run 2: Keren's fragment RESOLVE 600 s): same Pass blade / desk Skip all
        const p = clickReactionPass(); if (p && passes.length < 200) acted({ ...p, ask: true }, passes, "reaction pass click (ask)");
      } else if (st === "OPPORTUNITY_WINDOW" && stuck >= stuckMs) {
        const p = clickOpportunityDecline(); if (p) acted(p, picks, "opportunity decline click");
      } else if (st === "TURN_START" && !enemy && stuck >= stuckMs) {
        const p = clickTurnPicker(); if (p) acted(p, picks, "turn picker click");
      } else if (WINDOW_STATES.includes(st) && stuck >= stuckMs) {
        const p = clickReactionPass(); if (p && passes.length < 200) acted(p, passes, "reaction pass click");
        else if (!p && windowForceMs != null && stuck >= windowForceMs) { let res = null; try { res = await X().battleDirector.forceNextTurn(); } catch (e) { res = { ok: false, error: String(e?.message ?? e) }; } acted({ res: J(res) }, forces, "forceNextTurn (window)"); }
      } else if (FORCE_STATES.includes(st) && stuck >= stuckMs && (!enemy || forceEnemy) && d.ctx?._composeCancelToken) {
        // only once the compose race is ARMED (state-handlers.js DECLARE sets ctx._composeCancelToken): a force while
        // DECLARE is still in its autopilot decide lets it open the compose AFTER the state left, holding the dispatch
        // lock forever (T4 cooldown run 2: TURN_END wedged 596 s; the force at 3.90 s preceded "manual compose fallback" at 3.96 s)
        let res = null; try { res = await X().battleDirector.forceNextTurn(); } catch (e) { res = { ok: false, error: String(e?.message ?? e) }; }
        acted({ side: cur?.side ?? null, res: J(res) }, forces, "forceNextTurn");
      }
      await realSleep(every);
    }
    if (quiet) return out("timeout");
    die(`driveThroughPCs: timed out after ${timeout} ms (state ${state()}, forces ${forces.length}, picks ${picks.length}, passes ${passes.length}, last states ${JSON.stringify(trace.slice(-6))})`);
  }
  /** After an F5 the in-page sim brain is gone (dice override, ACCEPT_PASSIVES, CheckRequester/OpportunitySystem shims).
   *  Re-arm it through the CANONICAL sim-mode.js instance (the one the director reads) with the pre-F5 config (carry.__simConfig,
   *  from SimMode.config in phase 0). Call BEFORE unpausing. Scripts are NOT re-applied (barrier scripts died with the page's
   *  fromUuid hook; they are `once`). A prompt the director already opened before this call still needs driveThroughPCs.
   *  Teardown (cleanupSim) always calls SimMode.end(). Returns {active, sameInstance, config}. */
  async function resumeSim(config = null) {
    const SM = (await mod("battle-director/sim/sim-mode.js")).SimMode;
    const cfg = config ?? carry("__simConfig") ?? null;
    if (!cfg) die("resumeSim: no config (carry.__simConfig missing; pass resumeSim({pace,reactions,...}))");
    const { enemies, scripts, ...rest } = cfg;
    SM.begin(rest);
    // same-instance proof: a second, independent import of the canonical URL must read active === true
    const again = (await import(M + "battle-director/sim/sim-mode.js")).SimMode;
    const out = { active: SM.active, sameInstance: again === SM && again.active === true, config: J(SM.config) };
    tl("resumeSim", out);
    return out;
  }
  /** Stop the director (if running), wait for the scenes' saved directorState to clear, then delete the [SIM] actors
   *  this run created: every [SIM] actor not in `before` (default: carry.__simBefore, set by startBattle and handed
   *  across reloads by the stage driver). Pre-existing [SIM] actors are reported, not touched (all:true deletes them). */
  async function cleanupSim({ before = undefined, all = false, stop = true, wait = 8000 } = {}) {
    const bd = X().battleDirector; const out = { stopped: false, stateCleared: null, deleted: [], kept: [], tokensLeft: [] };
    if (stop && (bd?.isRunning?.() || director({ required: false }))) { try { await bd.stop?.(); out.stopped = true; } catch (e) { out.stopErr = String(e?.message ?? e); } }
    try { (await mod("battle-director/sim/sim-mode.js")).SimMode.end(); out.simEnded = true; } catch { /* module not loaded */ }
    const t0 = realNow();
    while (realNow() - t0 < wait && (game.scenes?.contents ?? []).some((s) => s.getFlag?.(NS, "directorState"))) await realSleep(250);
    out.stateCleared = !(game.scenes?.contents ?? []).some((s) => s.getFlag?.(NS, "directorState"));
    const known = before !== undefined ? before : (carried.__simBefore ?? globalThis.__SC_PARAMS?.carry?.__simBefore ?? null);
    const pre = new Set(known ?? []);
    const now = simIds();
    const del = all ? now : known ? now.filter((id) => !pre.has(id)) : [];
    out.kept = now.filter((id) => !del.includes(id)).map((id) => game.actors.get(id)?.name ?? id);
    if (!known && !all) out.note = "no __simBefore known: nothing deleted (pass before:[ids] or all:true)";
    if (del.length) { out.deleted = del.map((id) => game.actors.get(id)?.name ?? id); await Actor.deleteDocuments(del); }
    for (const s of game.scenes?.contents ?? []) for (const t of s.tokens?.contents ?? []) if (/\[SIM\]/.test(t.name ?? "")) out.tokensLeft.push(`${s.name}/${t.name}`);
    return out;
  }

  const SC = {
    VERSION: C.VERSION, lib: C, NS, M, SCError, ts, J, base, mod, sleep, realSleep, until,
    X, T, director, dc, state, turn, combatant, actor, token, item, party, pcs, kindOf, snap,
    setHp, setMp, setProp, lossEvent, settle, sweep, fall, downSummons, servants, flying, applyStatus, libraryEffect, fragments, fragmentsOf, core,
    tl, on, timeline: () => timeline,
    pre, expect, control, step, section, skip: (n, r) => L.skip(n, r), info: (n, e) => L.info(n, e), pass: (n, e, o) => L.pass(n, e, o), fail: (n, e, o) => L.fail(n, e, o), note: (k, v) => { notes[k] = J(v); },
    withSwap, stub, seed, forceDice, pinFirstPick, aiPool, memory, recordPicks, recordActs, captureLogs, DEFAULT_LOG_CHANNELS,
    place, simulate,
    atBarrier, startBattle, endBattle, untilState, nextActivation, endCalls: () => endCalls.slice(), fsm: () => fsmTrace.slice(),
    author, _authored: authored,
    log: { capture: (name, rx, o) => logs.addChannel(name, rx, o), lines: (n) => logs.lines(n), ring: () => logs.ring(), snapshot: (l) => logs.snapshot(l), mark: () => logs.mark(), since: (m, rx) => logs.since(m, rx),
      bd: (from = 0) => (globalThis.__bdLog ?? []).slice(from) },
    end, result, _restoreAll: restoreAll, _ledger: L,
    pauseAt, unpause, stateDump, driveThroughPCs, resumeSim, cleanupSim, carry, simIds,
    fps: { start: fpsStart, read: fpsRead, running: () => !!fpsState?.on },
  };
  globalThis.SC = SC;
})();
