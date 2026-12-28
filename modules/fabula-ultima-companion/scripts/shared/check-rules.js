/**
 * ONI — Check rules: what every Check outside the Battle Director agrees on.
 * -----------------------------------------------------------------------------
 * Read by the Check Roller (check-roller/) and Request Check
 * (check-requester/cr-api.js), so the two cannot drift apart again:
 *   - the die cap (d12 is the top of the attribute ladder)
 *   - critical / fumble, from the character's own props
 *   - what Invoke Trait / Invoke Bond cost, and who may use them
 *   - Divination charges and Lucky Seven's once-per-scene budget
 *
 * The critical rule is the twin of battle-director/skill-formulas.js
 * resolveCritParams + isCriticalHit (an ES module, so a classic script cannot
 * import it at load). Keep the two in step.
 *
 * Classic script: globalThis.ONI.CheckRules. Ahead of its readers in module.json.
 * Harness: node scripts/check-roller/check-roller.test.mjs
 */
(() => {
  const ONI = (globalThis.ONI = globalThis.ONI || {});
  if (ONI.CheckRules) return;

  const NS = "fabula-ultima-companion";
  const TAG = "[ONI][CheckRules]";
  const MIN_DIE = 4, MAX_DIE = 12;

  const int = (v, fb = 0) => {
    const n = typeof v === "number" ? Math.trunc(v) : parseInt(String(v ?? "").replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(n) ? n : fb;
  };
  const propsOf = (actor) => actor?.system?.props ?? {};

  // ── dice ─────────────────────────────────────────────────────────────────
  const capDie = (faces, fb = 8) => Math.max(MIN_DIE, Math.min(MAX_DIE, int(faces, fb) || fb));
  const dieOf = (actor, attr) => capDie(propsOf(actor)[`${String(attr ?? "").toLowerCase()}_current`], 8);

  // ── critical / fumble ────────────────────────────────────────────────────
  /** { critMin, critRange, fumbleMax } for this character (6 / 0 / 1 when nothing changes them). */
  function critOf(actor) {
    const P = propsOf(actor);
    const range = Number(P.critical_dice_range), min = Number(P.minimum_critical_dice), fum = Number(P.fumble_threshold);
    return {
      critMin: Number.isFinite(min) && min > 0 ? min : 6,
      critRange: Number.isFinite(range) && range > 0 ? range : 0,
      fumbleMax: Number.isFinite(fum) && fum > 1 ? fum : 1,
    };
  }
  /** Score two dice. parts = [{ label, value }]. crit = critOf(actor). */
  function score(rA, rB, parts = [], crit = null) {
    const { critMin = 6, critRange = 0, fumbleMax = 1 } = crit ?? {};
    const a = int(rA), b = int(rB);
    const modifierTotal = (parts ?? []).reduce((n, p) => n + int(p?.value), 0);
    const hr = Math.max(a, b), base = a + b;
    const isFumble = a <= fumbleMax && b <= fumbleMax;
    const isCrit = !isFumble && Math.abs(a - b) <= critRange && hr >= critMin;
    return { hr, base, modifierTotal, total: base + modifierTotal, isFumble, isCrit };
  }

  // ── who ──────────────────────────────────────────────────────────────────
  /** The Actor behind an Actor or Token uuid (a GM rolls from a token). */
  const toActor = (doc) => doc?.documentName === "Actor" ? doc : doc?.actor ?? null;
  async function actorFrom(uuid) {
    if (!uuid) return null;
    try { return toActor(await fromUuid(uuid)); } catch { return null; }
  }
  function actorFromSync(uuid) {
    if (!uuid) return null;
    try { return toActor(fromUuidSync(uuid)); } catch { return null; }
  }
  /** A creature with an npc_rank is an NPC: Ultima Points, and no Bonds (core p.101). */
  const isNpc = (actor) => String(propsOf(actor).npc_rank ?? "").trim() !== "";

  // ── invoke costs ─────────────────────────────────────────────────────────
  const traitResource = (actor) => isNpc(actor)
    ? { key: "ultima_point", label: "Ultima Point", short: "UP" }
    : { key: "fabula_point", label: "Fabula Point", short: "FP" };
  const points = (actor) => int(propsOf(actor)[traitResource(actor).key]);
  const merchant = () => globalThis.FUCompanion?.api?.merchant ?? null;
  /** For a Better Future (Merchant): Trade Points may pay a Fabula Point. */
  const tradeCanPay = (actor) => traitResource(actor).key === "fabula_point" && !!merchant()?.canPayFabula?.(actor, 1);
  const canPay = (actor) => !!actor && (points(actor) >= 1 || tradeCanPay(actor));
  /** Spend one point. Returns true when it was paid. Run it on the client that chose. */
  async function pay(actor, what = "an invoke") {
    if (!canPay(actor)) return false;
    const res = traitResource(actor);
    if (res.key === "fabula_point" && await merchant()?.fabulaPay?.(actor, 1, { what })) return true;
    const cur = points(actor);
    if (cur < 1) return false;
    await actor.update({ [`system.props.${res.key}`]: cur - 1 });
    if (res.key === "fabula_point") await globalThis.FUCompanion?.api?.symbols?.onInvokePaid?.(actor);
    return true;
  }

  const POS = new Set(["admiration", "loyalty", "affection"]);
  const NEG = new Set(["inferiority", "mistrust", "hatred"]);
  function bonds(actor) {
    const P = propsOf(actor), out = [];
    for (let i = 1; i <= 6; i++) {
      const name = String(P[`bond_${i}`] ?? "").trim();
      if (!name) continue;
      const emotions = [1, 2, 3].map((j) => String(P[`emotion_${i}_${j}`] ?? "").trim().toLowerCase()).filter(Boolean);
      out.push({
        idx: i, name, bonus: Math.min(3, emotions.length),
        filledPos: emotions.filter((e) => POS.has(e)).length,
        filledNeg: emotions.filter((e) => NEG.has(e)).length,
      });
    }
    return out;
  }

  // ── Divination ───────────────────────────────────────────────────────────
  const chargesOf = (ae) => int(ae?.flags?.[NS]?.charges);
  function divination(actor) {
    for (const ae of actor?.effects ?? []) if (ae.flags?.[NS]?.chargeKey === "divination" && chargesOf(ae) > 0) return ae;
    return null;
  }
  /** A character this user controls, other than the one checking, that holds a charge. */
  function observerDivination(checkingUuid) {
    for (const actor of game.actors ?? []) {
      if (!actor?.isOwner || actor.uuid === checkingUuid) continue;
      if (divination(actor)) return actor;
    }
    return null;
  }
  async function spendDivination(actor) {
    const ae = divination(actor);
    if (!ae) return { ok: false };
    const left = chargesOf(ae) - 1;
    try {
      if (left <= 0) await ae.delete();
      else await ae.update({ [`flags.${NS}.charges`]: left });
      return { ok: true, remaining: left };
    } catch (e) { console.error(TAG, "Divination charge:", e); return { ok: false }; }
  }

  // ── Lucky Seven ──────────────────────────────────────────────────────────
  // Your own roll only, once per scene. In a conflict the "Lucky Seven Ready"
  // charge is the budget; outside one there is no such charge, so the scene id is
  // stamped on the Lucky Number effect (a new scene, or a new conflict's Ready
  // charge, opens it again).
  const chargesApi = () => globalThis.FUCompanion?.api?.charges ?? null;
  const LUCKY_USED = "luckySevenUsedScene";
  const sceneId = () => globalThis.canvas?.scene?.id ?? game.scenes?.current?.id ?? game.scenes?.active?.id ?? null;
  function lucky(actor) {
    const api = chargesApi();
    if (!api || !actor) return null;
    const store = api.findOnActor(actor, { key: "lucky_number" })?.[0];
    if (!store) return null;
    const ready = api.findOnActor(actor, { key: "lucky_seven" })?.[0] ?? null;
    const here = sceneId();
    const used = store.effect.flags?.[NS]?.[LUCKY_USED] ?? null;
    if (!ready && !(here && used !== here)) return null;
    return {
      readyEffect: ready?.effect ?? null, readyCharges: ready?.charges ?? 0,
      storeEffect: store.effect, luckyNumber: store.charges, sceneId: here, viaReady: !!ready,
    };
  }
  /** Spend this scene's use (charge and scene mark). Returns true when it was spent. */
  async function spendLucky(luck) {
    if (luck.viaReady) {
      const spent = await chargesApi().consume(luck.readyEffect, { count: 1, deleteWhenEmpty: true });
      if (!spent?.ok) return false;
    }
    if (luck.sceneId) {
      try { await luck.storeEffect.update({ [`flags.${NS}.${LUCKY_USED}`]: luck.sceneId }); }
      catch (e) { console.error(TAG, "Lucky Seven scene mark:", e); if (!luck.viaReady) return false; }
    }
    return true;
  }
  /** The replaced face becomes the new lucky number (the store is never deleted). */
  async function setLuckyNumber(luck, face) {
    try { await chargesApi().set(luck.storeEffect, face, { deleteWhenEmpty: false }); return true; }
    catch (e) { console.warn(TAG, "Lucky Number writeback:", e); return false; }
  }

  // ── gear and camp bonuses ────────────────────────────────────────────────
  // sumEquippedCheckBuffs (battle-director/skill-effects.js) is what the Study
  // action runs. Reached by absolute URL, without a cache-bust, so this is the same
  // module the game already loaded.
  let buffFn = null;
  const getBuffFn = () => (buffFn ??= import(`${globalThis.location.origin}/modules/${NS}/scripts/battle-director/skill-effects.js`)
    .then((m) => m?.sumEquippedCheckBuffs ?? null)
    .catch((e) => { console.warn(TAG, "check bonuses:", e); return null; }));
  /** Bonuses for the given kinds of check: [{ label, value }], once per source. */
  async function equippedBuffs(actor, actions) {
    const list = (Array.isArray(actions) ? actions : []).map((a) => String(a ?? "").trim().toLowerCase()).filter(Boolean);
    const fn = actor && list.length ? await getBuffFn() : null;
    if (typeof fn !== "function") return [];
    const bySource = new Map();
    for (const cmd of list) {
      let res = null;
      try { res = fn(actor, cmd); } catch (e) { console.warn(TAG, "check bonuses:", e); }
      for (const p of res?.parts ?? []) {
        const src = p?.source ?? "Equipment";
        if (!bySource.has(src)) bySource.set(src, int(p?.amount));
      }
    }
    return [...bySource].filter(([, v]) => v).map(([label, value]) => ({ label, value }));
  }
  /**
   * What a roll with no named kind may still use: [{ key, label, value, tags: ["Study"] }].
   * Bonuses to every check are left out: they are already in the roll.
   */
  async function gearOffers(actor) {
    const out = new Map(), every = new Set((await equippedBuffs(actor, ["any"])).map((b) => b.label));
    for (const t of ONI.CheckTags?.LIST ?? []) {
      if (t.key === "any") continue;
      for (const b of await equippedBuffs(actor, [t.key])) {
        if (every.has(b.label)) continue;
        const key = `${b.label}|${b.value}`;
        if (!out.has(key)) out.set(key, { key, label: b.label, value: b.value, tags: [] });
        out.get(key).tags.push(t.label);
      }
    }
    return [...out.values()];
  }
  /** Planning (camp): the bonus it may still add to this Check, or null. */
  function planning(actor, { attrA, attrB, label = "", context = null } = {}) {
    const CB = globalThis.FUCompanion?.api?.campBuffs, buff = CB?.findCampBuff?.(actor, "planning");
    return buff && CB.rules.planningApplies({ context, label, attrA, attrB }) ? buff : null;
  }

  ONI.CheckRules = Object.freeze({
    MIN_DIE, MAX_DIE, capDie, dieOf, critOf, score,
    actorFrom, actorFromSync, isNpc,
    traitResource, points, tradeCanPay, canPay, pay, bonds,
    divination, observerDivination, spendDivination, chargesOf,
    lucky, spendLucky, setLuckyNumber, LUCKY_USED,
    equippedBuffs, gearOffers, planning,
  });
})();
