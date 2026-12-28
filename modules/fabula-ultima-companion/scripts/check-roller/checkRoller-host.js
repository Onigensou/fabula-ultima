/**
 * [CheckRoller] Host — one client changes a roll, and reports it once
 * -----------------------------------------------------------------------------
 * The chat message is the source of truth. Every screen draws its own card from
 * it (checkRoller-screen.js). Only the HOST writes to it after the first roll:
 * the main GM, or the roller's own client while no GM is connected.
 *
 *   a client                         the host
 *   claim  { id, kind, nonce }   →   free? hold the roll for this user
 *                                ←   grant { ok, why }
 *   (choose, then pay: on the chooser's client, which owns the points)
 *   apply  { id, kind, data }    →   roll, score, write the message
 *   release { id }               →   let go, nothing spent
 *   done   { id, why }           →   the roller's card closed or ran out
 *
 * So two players acting at once cannot both change a roll, and the second is
 * refused BEFORE a point or a charge is spent.
 *
 * A roll is FINAL when the roller closes the card or its 12 seconds end (a
 * fumble at once: nothing can change it). Closing early does not block another
 * character's Divination: the roll then stays open until the 12 seconds end.
 * On final, once per roll: "made a Check" (creature_performs_check), the fumble,
 * and the Opportunity for a critical, whichever roll made it. Accuracy and Magic
 * rolls send no signal, because battle sends its own; their fumble still pays.
 * A later Trait or Bond from chat opens the roll again; nothing is sent twice.
 *
 * payload.state (message flag checkRollerCard):
 *   seq   change counter      last  { kind, keys, name, from }   hist  [{ n, f, t }]
 *   used  { trait, bond, divi, lucky, planning, gear: [] }
 *   sent  { check, fumble, opp }      fp  a fumble that pays a Fabula Point
 */
(() => {
  const TAG = "[ONI][CheckRoller:Host]";
  const NS = "fabula-ultima-companion";
  const CHANNEL = `module.${NS}`;
  const MSG = "ONI_CHECK_ROLLER_V1";
  const MANAGER = globalThis.ONI?.CheckRoller;
  if (!MANAGER?.__isCheckRollerManager) { console.error(`${TAG} Manager not found at ONI.CheckRoller`); return; }
  const Rules = globalThis.ONI.CheckRules, Time = globalThis.ONI.CheckRollerTiming;
  const KEY = MANAGER.CONST.FLAG_KEY_CARD;

  const HOLD_MAX_MS = 180000;     // a choice left open this long lets go
  const LOST_ROLLER_MS = 90000;   // the roller's client never reported back
  const RESUME_WINDOW_MS = 600000;
  const SILENT = new Set(["accuracy", "magic"]);
  const int = (v) => Math.trunc(Number(v) || 0);

  // ── payload ──────────────────────────────────────────────────────────────
  const payloadOf = (m) => m?.flags?.[NS]?.[KEY] ?? m?.flags?.[MANAGER.CONST.LEGACY_FLAG_SCOPE]?.[KEY] ?? null;
  /** The state of a roll, also for cards posted before this file existed. */
  function stateOf(p) {
    const s = p?.state;
    if (s?.seq) return s;
    const inv = p?.meta?.invoked ?? {};
    // An old card reported everything it was ever going to when it was rolled.
    return { seq: 1, last: { kind: "roll", keys: ["a", "b"] }, hist: [], fp: false,
      used: { trait: !!inv.trait, bond: !!inv.bond, divi: !!inv.divination, lucky: !!inv.luckySeven },
      sent: { check: true, fumble: true, opp: !!p?.result?.isCrit } };
  }

  // ── who is the host ──────────────────────────────────────────────────────
  const authorId = (m) => m?.author?.id ?? m?.user?.id ?? null;
  const isMainGM = () => globalThis.FUCompanion?.isPrimaryGM?.() ?? (game.user?.isGM && game.users?.activeGM?.id === game.user.id);
  function amHost(m) {
    if (game.user?.isGM) return !!isMainGM();
    return !game.users?.activeGM && authorId(m) === game.user?.id;
  }

  // ── network ──────────────────────────────────────────────────────────────
  // Foundry does not echo a socket message to its sender, so send() also delivers here.
  function send(kind, data) {
    const msg = { type: MSG, kind, user: game.user.id, ...data };
    try { game.socket.emit(CHANNEL, msg); } catch (e) { console.warn(TAG, "emit", e); }
    receive(msg);
  }
  const asks = new Map();          // nonce -> resolve
  const statusListeners = new Set();
  function receive(msg) {
    if (msg.kind === "grant") {
      if (msg.to === game.user.id) { asks.get(msg.nonce)?.(msg); asks.delete(msg.nonce); }
      return;
    }
    if (msg.kind === "status") { for (const fn of statusListeners) { try { fn(msg.id, msg.wait); } catch (e) { console.warn(TAG, e); } } return; }
    const m = game.messages?.get(msg.id);
    if (!m || !amHost(m)) return;
    const h = hostOf(m), run = HANDLERS[msg.kind];
    // One change at a time, in the order they arrive.
    if (run) h.job = h.job.then(() => run(h, m, msg)).catch((e) => console.error(TAG, msg.kind, e));
  }

  // ── host state ───────────────────────────────────────────────────────────
  const H = new Map();
  function hostOf(m) {
    let h = H.get(m.id);
    if (!h) { h = { id: m.id, lock: null, landAt: 0, timer: 0, job: Promise.resolve() }; H.set(m.id, h); }
    return h;
  }
  // Screens start a roll at slightly different moments: allow for it.
  const SLACK_MS = 600;
  const landed = (h) => Date.now() >= h.landAt - SLACK_MS;
  const setStatus = (h) => send("status", { id: h.id, wait: h.lock && CHOOSES.has(h.lock.kind) ? { kind: h.lock.kind, by: h.lock.user } : null });
  const CHOOSES = new Set(["trait", "bond", "lucky"]);
  function unlock(h) { if (!h.lock) return; clearTimeout(h.lock.timer); h.lock = null; }

  /** Why this change is not possible, or "" when it is. */
  function refuse(m, kind, userId, key) {
    const p = payloadOf(m), s = stateOf(p), res = p.result ?? {}, user = game.users.get(userId);
    if (!user) return "Unknown user.";
    if (kind !== "divi" && !user.isGM && authorId(m) !== userId) return "Only the roller can do that.";
    if (res.isFumble) return "A fumble can't be changed.";
    if (kind === "gear" ? (s.used.gear ?? []).includes(key) : s.used[kind]) return "Already used on this roll.";
    if ((kind === "divi" || kind === "lucky") && res.isCrit) return "A critical can't be changed.";
    return "";
  }

  const HANDLERS = {
    claim(h, m, msg) {
      let why = refuse(m, msg.act, msg.user, msg.key);
      if (!why && !landed(h)) why = "The dice are still rolling.";
      if (!why && h.lock && h.lock.user !== msg.user) why = "Someone else is changing this roll.";
      if (!why) {
        unlock(h);
        h.lock = { user: msg.user, kind: msg.act, key: msg.key, timer: setTimeout(() => { unlock(h); setStatus(h); arm(h); }, HOLD_MAX_MS) };
        clearTimeout(h.timer);
        setStatus(h);
      }
      send("grant", { to: msg.user, nonce: msg.nonce, ok: !why, why });
    },
    release(h, m, msg) {
      if (h.lock?.user !== msg.user) return;
      unlock(h); setStatus(h); arm(h);
    },
    async apply(h, m, msg) {
      if (h.lock?.user !== msg.user || h.lock.kind !== msg.act) return;
      const why = refuse(m, msg.act, msg.user, h.lock.key);
      if (why) { unlock(h); setStatus(h); arm(h); return; }
      const key = h.lock.key;
      unlock(h);
      await change(h, m, msg.act, msg.data ?? {}, key);
    },
    /** The roller's card closed ("closed") or its time ran out ("time"). */
    done(h, m, msg) {
      if (authorId(m) !== msg.user || h.lock || !landed(h)) return;   // a changed roll reports again
      if (msg.why === "closed" && allyCanDivine(m)) return;   // the timer still ends it
      return finish(h, m);
    },
  };

  // ── changing a roll ──────────────────────────────────────────────────────
  async function change(h, m, kind, data, key) {
    const p = foundry.utils.deepClone(payloadOf(m)), s = foundry.utils.deepClone(stateOf(p));
    const actor = await Rules.actorFrom(p.meta?.actorUuid);
    const was = { a: int(p.result.rollA), b: int(p.result.rollB), t: int(p.result.total) };
    let { a, b } = was, keys = [], name = "";
    p.check.modifier ??= {}; p.check.modifier.parts ??= [];
    const add = (label, value) => { p.check.modifier.parts.push({ label, value: int(value) }); };

    if (kind === "trait" || kind === "divi") {
      keys = kind === "divi" ? ["a", "b"] : ["a", "b"].filter((k) => data.keys?.includes(k));
      if (!keys.length) keys = ["a", "b"];
      if (keys.includes("a")) a = await MANAGER.rollDie(p.check.dice.A);
      if (keys.includes("b")) b = await MANAGER.rollDie(p.check.dice.B);
      name = kind === "divi" ? "Divination" : "Trait";
    } else if (kind === "lucky") {
      keys = [data.die === "b" ? "b" : "a"];
      if (keys[0] === "a") a = int(data.value); else b = int(data.value);
      name = "Lucky Seven";
    } else {
      name = kind === "bond" ? "Bond" : String(data.label ?? "Bonus");
      add(kind === "bond" ? `Bond: ${data.name ?? ""}` : name, data.value);
    }
    p.check.modifier.total = p.check.modifier.parts.reduce((n, x) => n + int(x.value), 0);
    MANAGER.scoreCheck(p, actor, a, b);

    if (kind === "gear") s.used.gear = [...(s.used.gear ?? []), key]; else s.used[kind] = true;
    p.meta.invoked = { ...(p.meta.invoked ?? {}), trait: !!s.used.trait, bond: !!s.used.bond, divination: !!s.used.divi, luckySeven: !!s.used.lucky };
    s.seq += 1;
    s.last = { kind, keys, name, from: was };
    s.hist = [...(s.hist ?? []), { n: name, f: was.t, t: p.result.total }];
    p.state = s;
    await write(m, p, { content: true });
    landing(h, m, p);
  }
  function write(m, p, { content = false } = {}) {
    const upd = { [`flags.${NS}.${KEY}`]: p };
    if (content) upd.content = MANAGER.buildCardHtml(p);
    return m.update(upd);
  }

  // ── landing and final ────────────────────────────────────────────────────
  /** How long every screen takes to show the latest change. */
  function showMs(m, p) {
    const s = stateOf(p), r = p.result ?? {}, L = s.last ?? {};
    return Time.lengthOf({
      id: m.id, seq: s.seq, kind: L.kind ?? "roll", keys: L.keys ?? ["a", "b"],
      val: { a: int(r.rollA), b: int(r.rollB) }, faces: { a: int(p.check?.dice?.A), b: int(p.check?.dice?.B) },
      mods: (p.check?.modifier?.parts ?? []).map((x) => int(x.value)).filter(Boolean),
      from: int(L.from?.t), to: int(r.total),
    });
  }
  function landing(h, m, p, ms = showMs(m, p)) {
    h.landAt = Date.now() + ms;
    clearTimeout(h.timer);
    // A fumble can't be changed any more: it is final as it lands.
    if (p.result?.isFumble) h.timer = setTimeout(() => queue(h, () => finish(h, game.messages.get(h.id))), ms);
    else h.timer = setTimeout(() => arm(h), ms);
  }
  const queue = (h, fn) => { h.job = h.job.then(fn).catch((e) => console.error(TAG, e)); };
  /** The roller's client reports "done". This only covers a client that went away. */
  function arm(h) {
    clearTimeout(h.timer);
    const m = game.messages.get(h.id);
    if (!m) return;
    const here = !!game.users.get(authorId(m))?.active;
    h.timer = setTimeout(() => queue(h, () => finish(h, game.messages.get(h.id))), here ? LOST_ROLLER_MS : Time.SECS * 1000);
  }

  function allyCanDivine(m) {
    const p = payloadOf(m), s = stateOf(p), r = p.result ?? {};
    if (r.isCrit || r.isFumble || s.used.divi) return false;
    const checker = Rules.actorFromSync(p.meta?.actorUuid);
    for (const a of game.actors ?? []) {
      if (a === checker || a.uuid === checker?.uuid || !Rules.divination(a)) continue;
      if (game.users.some((u) => u.active && !u.isGM && a.testUserPermission(u, "OWNER"))) return true;
    }
    return false;
  }

  async function finish(h, m) {
    if (!m || h.lock || !landed(h)) return;
    clearTimeout(h.timer);
    const p = foundry.utils.deepClone(payloadOf(m)), s = stateOf(p), r = p.result ?? {};
    const need = {
      check: !s.sent?.check,
      fumble: !!r.isFumble && !s.sent?.fumble,
      opp: !!r.isCrit && !r.isFumble && !s.sent?.opp,
    };
    if (!need.check && !need.fumble && !need.opp) return;
    const actor = await Rules.actorFrom(p.meta?.actorUuid);
    const party = globalThis.FUCompanion?.api?.Spectator?.partyActorIds?.() ?? [];
    // The ledger never pays past its cap, so "+1" is only promised below it.
    const room = Rules.points(actor) < (globalThis.FabulaLedger?.Logic?.FP_CAP ?? Infinity);
    p.state = { ...s, sent: { check: true, fumble: !!(s.sent?.fumble || need.fumble), opp: !!(s.sent?.opp || need.opp) },
      fp: s.fp || (need.fumble && room && !!actor && party.includes(actor.id)) };
    // Marked first: a reload from here on can only lose a report, never send it twice.
    await write(m, p);
    report(m, p, actor, need);
  }

  function report(m, p, actor, need) {
    const r = p.result, silent = SILENT.has(String(p.check?.type ?? "").toLowerCase());
    if (actor && game.user.isGM) {
      const ref = (() => { try { return fromUuidSync(p.meta.actorUuid); } catch { return null; } })();
      const tokenUuid = ref?.documentName === "Token" ? ref.uuid : actor.token?.uuid ?? actor.getActiveTokens?.(true, true)?.[0]?.uuid ?? null;
      const s = p.state, [attrA, attrB] = p.check.attrs ?? [];
      // Same shape as Request Check (cr-api.js emitCheckReactions). `kind` says "a
      // finished open Check", which is what the Fabula Ledger and the battle bridge read.
      const base = {
        kind: "check_requester", timestamp: Date.now(),
        actorUuid: actor.uuid, checkActorUuid: actor.uuid, sourceActorUuid: actor.uuid,
        tokenUuid, checkTokenUuid: tokenUuid, sourceUuid: tokenUuid,
        attrA, attrB, dl: p.check.dl ?? null, rollA: r.rollA, rollB: r.rollB, total: r.total,
        pass: r.pass ?? null, isCrit: !!r.isCrit, isFumble: !!r.isFumble, singleDie: false,
        usedTrait: !!s.used.trait, usedBond: !!s.used.bond, usedDivination: !!s.used.divi, usedLuckySeven: !!s.used.lucky,
        // No DL, so no pass or fail to flip: this roller never reports a changed result.
        flippedOutcome: false, source: "ONI.CheckRoller",
      };
      const emit = globalThis.ONI?.emit, opts = { local: true, world: false };
      if (!silent && typeof emit === "function") {
        if (need.check) emit("oni:reactionPhase", { ...base, trigger: "creature_performs_check" }, opts);
        if (need.fumble) emit("oni:reactionPhase", { ...base, trigger: "creature_fumbles_check" }, opts);
      } else if (silent && need.fumble) {
        globalThis.FUCompanion?.api?.fabula?.fumble?.(actor, { via: "check" });
      }
    }
    if (need.opp) {
      globalThis.ONI?.OpportunitySystem?.offer?.({
        actorUuid: actor?.uuid ?? p.meta.actorUuid, actorName: p.meta.actorName ?? "Unknown",
        source: "check_roller", context: { checkRollerMessageId: m.id },
      })?.catch?.((e) => console.error(TAG, "Opportunity:", e));
    }
  }

  // ── boot ─────────────────────────────────────────────────────────────────
  Hooks.once("ready", () => {
    game.socket.on(CHANNEL, (msg) => { if (msg?.type === MSG) receive(msg); });
    // The host reloaded while a roll was open: finish it.
    for (const m of (game.messages?.contents ?? []).slice(-15)) {
      const p = payloadOf(m);
      if (!p?.state?.seq || p.state.sent?.check || !amHost(m) || Date.now() - m.timestamp > RESUME_WINDOW_MS) continue;
      landing(hostOf(m), m, p, 0);
      const h = hostOf(m);
      if (!p.result?.isFumble) { clearTimeout(h.timer); h.timer = setTimeout(() => queue(h, () => finish(h, game.messages.get(h.id))), Time.SECS * 1000); }
    }
  });
  Hooks.on("createChatMessage", (m) => {
    const p = payloadOf(m);
    if (!p?.state?.seq || !amHost(m)) return;
    // A new roll by the same character ends the one before it.
    for (const h of H.values()) {
      if (h.id === m.id || h.lock) continue;
      const old = game.messages.get(h.id);
      if (old && payloadOf(old)?.meta?.actorUuid === p.meta?.actorUuid && landed(h)) queue(h, () => finish(h, old));
    }
    landing(hostOf(m), m, p);
  });
  Hooks.on("deleteChatMessage", (m) => { const h = H.get(m.id); if (h) { clearTimeout(h.timer); unlock(h); H.delete(m.id); } });
  Hooks.on("userConnected", (user, on) => {
    if (on) return;
    for (const h of H.values()) if (h.lock?.user === user.id) { unlock(h); setStatus(h); arm(h); }
  });

  let nonce = 0;
  MANAGER.host = {
    payloadOf, stateOf, authorId, amHost,
    /** Ask to change a roll. → { ok, why } */
    claim(id, act, key = null) {
      const n = `${game.user.id}:${++nonce}`;
      return new Promise((resolve) => {
        const t = setTimeout(() => { asks.delete(n); resolve({ ok: false, why: "No answer from the GM's screen. Try again." }); }, 6000);
        asks.set(n, (r) => { clearTimeout(t); resolve(r); });
        send("claim", { id, act, key, nonce: n });
      });
    },
    apply: (id, act, data) => send("apply", { id, act, data }),
    release: (id) => send("release", { id }),
    done: (id, why) => send("done", { id, why }),
    onStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); },
    _hosts: H,
  };
  console.debug(`${TAG} Installed`);
})();
