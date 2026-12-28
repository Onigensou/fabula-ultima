/**
 * [CheckRoller] Screen — what every client shows of a roll
 * -----------------------------------------------------------------------------
 * Port of the approved mockup (check-roller r13):
 *   the roller      result card at the top centre                 #oni-crs-big
 *   everyone else   speech balloon in the Party Talk column       window.oni.PartyTalk.rolls
 *   chat is open    the chat card only, nothing on the map        .oni-cr-card
 *   Trait / Bond    side panel beside the card                    #oni-crs-iv
 *
 * The chat message is the source: this file only draws it. Changes go through
 * checkRoller-host.js (claim, choose, pay, apply), and come back as a message
 * update whose state.seq is one higher. Each update is played once, in order.
 *
 * Looks: styles/check-roller.css. Durations: checkRoller-timing.js.
 */
(() => {
  const TAG = "[ONI][CheckRoller:Screen]";
  const MANAGER = globalThis.ONI?.CheckRoller, HOST = MANAGER?.host;
  if (!HOST) { console.error(`${TAG} checkRoller-host.js must load first`); return; }
  const Rules = globalThis.ONI.CheckRules, T = globalThis.ONI.CheckRollerTiming;

  // ── constants ────────────────────────────────────────────────────────────
  const SOUND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
  const SFX = {
    dice: ["Dice.wav", 0.55], open: ["BattleCursor_4.wav", 0.5], scroll: ["BattleCursor_1.wav", 0.5],
    stamp: ["BattleCursor_2.wav", 0.65], crit: ["Critical_1.wav", 0.65], fumble: ["fumble_1.WAV", 0.65],
  };
  const EASE_CARDS = { duration: 340, easing: "cubic-bezier(.3,1.4,.5,1)" };
  const IV_GAP = 18, IV_RIGHT_ROOM = 344, IV_SIDEBAR_ROOM = 44;
  const RESUME_MS = 17000;          // a reload this soon after a roll shows it again
  const ANSWER_MS = 8000;           // the GM's client never applied a paid change
  const DOING = { trait: "a die to reroll", bond: "a Bond", lucky: "a die to replace" };
  const WIDE_BONDS = 3;
  const FADED_MS = T.FUMBLE.wait + T.FUMBLE.fade;

  // ── small helpers ────────────────────────────────────────────────────────
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const int = (v) => Math.trunc(Number(v) || 0);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sgn = (n) => (n < 0 ? "−" : "+") + Math.abs(n);
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const warn = (t) => ui.notifications?.warn(t);
  const ic = (attr) => `<img src="${MANAGER.CONST.ICONS[attr] ?? MANAGER.CONST.ICONS.DEX}" alt="${esc(attr)}">`;
  const STAR = `<svg width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-.12em"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.2 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>`;
  const TAIL = `<svg class="tail" viewBox="0 0 24 34" aria-hidden="true"><path d="M0 3C8 6 15 11 22 18C14 18 7 22 0 31"/></svg>`;
  const HEART = (warm) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 13.8s-4.8-3.3-6-5.3C1 5.7 2.1 3.4 4.1 3.2c1.2-.1 2.2.4 2.9 1.2.6-.8 1.6-1.3 2.9-1.2 2 .2 3 2.3 2.1 4.2-1.1 2-6 6.4-6 6.4z" fill="${warm ? "#E85A70" : "#7B62C0"}" stroke="#5A4637" stroke-width="1.1"/></svg>`;
  function sfx(k) {
    const [file, volume] = SFX[k];
    try { (foundry.audio?.AudioHelper ?? AudioHelper).play({ src: SOUND + file, volume, autoplay: true, loop: false, channel: "interface" }, false); }
    catch (e) { console.debug(TAG, "sound", e); }
  }

  // ── state ────────────────────────────────────────────────────────────────
  const R = new Map();              // message id -> roll
  const more = new Set();           // rolls whose details are folded out on the card
  const chatOpen = new Set();       // the same, on the chat card
  const nodes = new Map();          // "big|corner" + id -> element
  const iv = { kind: null, id: null, sel: new Set(), busy: false, luck: null, bonds: [], key: "", dir: 1, timer: 0 };
  let last = null, big = null, ivEl = null, wasChat = false;

  const isMine = (r) => r.author === game.user.id;
  const mayAct = (r) => (game.user.isGM || isMine(r)) && !spectating();
  const spectating = () => !!globalThis.FUCompanion?.api?.Spectator?.isSpectator?.();
  const live = () => [...R.values()].filter((r) => r.live);
  const talk = () => window.oni?.PartyTalk?.rolls ?? null;

  /** Can this client read chat right now? Then the chat card is all it gets. */
  function chatOn() {
    const visible = (el) => !!el?.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && Number(getComputedStyle(el).opacity) > 0.05;
    const pop = ui.chat?._popout;
    if (pop?.rendered && !pop._minimized && visible(pop.element?.[0])) return true;
    return !!ui.sidebar && !ui.sidebar._collapsed && ui.sidebar.activeTab === "chat" && visible(document.getElementById("sidebar"));
  }
  const sideWidth = () => (ui.sidebar && !ui.sidebar._collapsed ? document.getElementById("sidebar")?.offsetWidth ?? 0 : 0);

  function take(r, p) {
    const c = p.check ?? {}, q = p.result ?? {}, s = HOST.stateOf(p);
    const faces = (n) => int(c.dice?.[n]);
    Object.assign(r, {
      who: p.meta?.actorName || "Unknown", pic: p.meta?.ui?.tuning?.portraitUrl ?? "", actorUuid: p.meta?.actorUuid ?? "",
      type: c.type ?? "Attribute", a: c.attrs?.[0] ?? "DEX", b: c.attrs?.[1] ?? "MIG", da: faces("A"), db: faces("B"),
      va: int(q.rollA), vb: int(q.rollB), total: int(q.total), crit: !!q.isCrit && !q.isFumble, fumble: !!q.isFumble,
      mods: (c.modifier?.parts ?? []).map((m) => [m.label || "Modifier", int(m.value)]).filter((m) => m[1]),
      dl: Number.isFinite(Number(c.dl ?? NaN)) ? int(c.dl) : null, dlShown: p.meta?.dlVisibility === "shown", pass: q.pass ?? null,
      hist: s.hist ?? [], used: s.used ?? {}, fpDue: !!s.fp,
    });
    r.actor = Rules.actorFromSync(r.actorUuid);
    return r;
  }

  // ── the card ─────────────────────────────────────────────────────────────
  const bonus = (list) => (list.length ? sgn(list.reduce((n, m) => n + m[1], 0)) : "");
  const B = (act, id, html, { off = false, cls = "", v = null, title = "" } = {}) =>
    `<button type="button" data-ocr="${act}" data-ocr-id="${id}"${v != null ? ` data-ocr-v="${esc(v)}"` : ""}${off ? " disabled" : ""}${cls ? ` class="${cls}"` : ""}${title ? ` title="${esc(title)}"` : ""}>${html}</button>`;

  // While the dice move the numbers are left empty here: fill() writes them, so a
  // redraw in the middle of a roll never restarts anything.
  function body(r, label, chat) {
    const n = (k) => `${ic(r[k])}<span data-n="${k}">${r.rolling ? "" : r[`v${k}`]}</span>`;
    const opens = chat || r.rolling || r.wait ? "" : ` data-ocr="more" data-ocr-id="${r.id}" role="button" tabindex="0" aria-expanded="${more.has(r.id)}" aria-label="${esc(r.who)} rolled ${r.total}. Roll details"`;
    const dl = r.dl == null ? "" : `<span class="dl">vs ${r.dlShown ? r.dl : "?"} DL${r.dlShown ? "" : " (hidden)"}</span>`;
    return `<img class="pt" src="${esc(r.pic)}" alt=""><div class="pn"${opens}><div class="lb"><span class="nm">${esc(label)}</span>${gain(r)}</div><div class="rw"><div class="dc">${n("a")}<i>+</i>${n("b")}<em class="bn" data-n="m">${r.rolling ? "" : bonus(r.mods)}</em></div><div class="tw"><div class="tt" data-n="t">${r.rolling ? "" : r.total}</div></div></div>${r.rolling ? "" : r.fumble ? `<span class="pill fum">FUMBLE</span>` : r.crit ? `<span class="pill">CRITICAL</span>` : ""}${dl}</div>`;
  }
  const gain = (r) => (r.fumble && r.paid && !r.gaining && !r.rolling ? `<span class="fp" role="img" aria-label="${esc(r.who)} gains 1 Fabula Point">${STAR}<b>+1</b></span>` : "");
  const closeBtn = (r) => `<button type="button" class="xb" data-ocr="x" data-ocr-id="${r.id}" aria-label="Close ${esc(r.who)}’s roll" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;

  function rows(r) {
    const line = (l, v, c = "") => `<span${c ? ` class="${c}"` : ""}>${l}</span><b${c ? ` class="${c}"` : ""}>${v}</b>`;
    return ["a", "b"].map((k) => line(`${esc(r[k])} <small>d${r[`d${k}`]}</small>`, r[`v${k}`])).join("")
      + r.mods.map((m) => line(esc(m[0]), sgn(m[1]))).join("")
      + line("Total", r.total, "sum")
      + r.hist.map((h) => line(esc(h.n), `${h.f} → ${h.t}`, "hi")).join("");
  }
  const detail = (r) => (!r.rolling && !r.wait && more.has(r.id) ? `<div class="dp" data-ocr="more" data-ocr-id="${r.id}"><div class="dg">${rows(r)}</div></div>` : "");

  // ── buttons ──────────────────────────────────────────────────────────────
  // A Trait costs a Fabula Point, or an Ultima Point for an enemy, which has no Bonds.
  function invokes(r, off) {
    const actor = r.actor, npc = Rules.isNpc(actor), res = Rules.traitResource(actor);
    const have = Rules.points(actor), can = Rules.canPay(actor), trade = !have && can;
    const tip = `<span class="ftip" role="tooltip">${have ? `${STAR} ${have} ${res.label}${have > 1 ? "s" : ""}` : trade ? "Trade Points pay this" : `No ${res.label}s left`}</span>`;
    const cost = `<small>${STAR} 1</small>`, no = off || r.rolling || !can;
    const wrap = (html) => `<span class="fw">${html}${tip}</span>`;
    const trait = wrap(B("trait", r.id, r.used.trait ? "Trait used" : `🎭 Invoke Trait ${cost}`, { off: no || !!r.used.trait }));
    if (npc) return `<div class="bt one">${trait}</div>`;
    const none = !bondsOf(r).length;
    const bond = wrap(B("bond", r.id, r.used.bond ? "Bond used" : none ? "🤝 No Bonds yet" : `🤝 Invoke Bond ${cost}`, { off: no || none || !!r.used.bond }));
    return `<div class="bt">${trait}${bond}</div>`;
  }
  const bondsOf = (r) => Rules.bonds(r.actor).filter((b) => b.bonus > 0);

  /** Whose Divination this client may spend on this roll. A GM only answers for their own roll. */
  function diviner(r) {
    if (spectating()) return null;
    if (isMine(r) && Rules.divination(r.actor)) return r.actor;
    if (game.user.isGM) return null;
    return Rules.observerDivination(r.actor?.uuid ?? r.actorUuid);
  }
  function skills(r, off) {
    const out = [], fixed = r.crit || r.fumble, own = isMine(r) && !spectating();
    if (own && !r.fumble) {
      for (const g of r.gear ?? []) {
        if ((r.used.gear ?? []).includes(g.key)) continue;
        out.push(B("gear", r.id, `${esc(g.label)}: ${sgn(g.value)} if ${esc(g.tags.join(" or "))}`, { off: off || r.rolling, v: g.key }));
      }
      const plan = r.used.planning ? null : Rules.planning(r.actor, { attrA: r.a, attrB: r.b });
      if (plan) out.push(B("planning", r.id, `🗺️ Planning <small>${sgn(int(plan.bonus))}</small>`, { off: off || r.rolling }));
      const luck = r.used.lucky ? null : Rules.lucky(r.actor);
      if (r.used.lucky) out.push(B("lucky", r.id, "Lucky Seven used", { off: true }));
      else if (luck) out.push(B("lucky", r.id, `🍀 Lucky Seven <small>${luck.luckyNumber}</small>`, { off: off || r.rolling || fixed }));
    }
    const seer = r.used.divi ? null : diviner(r);
    if (seer) out.push(B("divi", r.id, `🔮 Divination <small>${Rules.chargesOf(Rules.divination(seer))} left</small>`, { off: off || r.rolling || fixed }));
    else if (r.used.divi && (own || r.canSee)) out.push(B("divi", r.id, "Divination used", { off: true }));
    if (seer) r.canSee = true;
    if (!out.length) return "";
    return `<div class="bt${out.length === 1 ? " one" : out.length === 3 ? " x3" : ""}">${out.join("")}</div>`;
  }

  const TIMER = `<div class="tm"><i></i></div>`;
  function status(r) {
    if (!r.wait || (r.wait.by === game.user.id)) return "";
    const by = game.users.get(r.wait.by), name = by && by.isGM && !isGMRoll(r) ? "The GM" : r.who;
    return `<div class="md st"><span class="dot"></span>${esc(name)} is choosing ${DOING[r.wait.kind] ?? "…"}…</div>`;
  }
  const isGMRoll = (r) => !!game.users.get(r.author)?.isGM;
  function bigHtml(r) {
    const busy = r.rolling || !!r.wait;
    return body(r, r.who) + detail(r) + status(r) + (r.fumble && !r.rolling ? "" : invokes(r, busy) + skills(r, busy)) + TIMER + (r.rolling ? "" : closeBtn(r));
  }
  const miniHtml = (r) => body(r, r.who) + detail(r) + status(r) + (r.fumble && !r.rolling ? "" : skills(r, !!r.wait)) + TIMER + closeBtn(r) + TAIL;

  // ── the chat card ────────────────────────────────────────────────────────
  function chatHtml(r) {
    const open = chatOpen.has(r.id), info = (l, v) => `<span>${l}</span><b>${v}</b>`;
    const dl = r.dl == null ? "" : info("DL", r.dlShown ? `${r.dl}${r.pass == null ? "" : r.pass ? ", passed" : ", failed"}` : "hidden");
    const done = r.fumble && !r.rolling;
    return `<button type="button" class="plain" data-ocr="det" data-ocr-id="${r.id}" aria-expanded="${open}" aria-label="${esc(r.who)}, ${r.rolling ? "rolling" : r.total}. Details">${body(r, "Check", true)}</button>`
      + (open && !r.rolling ? `<div class="dt">${info("Character", esc(r.who))}${info("Check", esc(r.type))}${dl}${rows(r)}</div>` : "")
      + (done ? "" : (mayAct(r) ? invokes(r, !!r.wait) : "") + skills(r, !!r.wait));
  }
  function fillChat(el, r) {
    // "set": already grey. Opening the sidebar would otherwise play the fade again.
    const gone = r.fumble && !r.rolling, set = gone && performance.now() - r.fumAt >= FADED_MS;
    el.className = `ocrs cc${gone ? " gone" : ""}${set ? " set" : ""}`;
    if (gone && el._fum !== r.seq) {
      el._fum = r.seq;
      el.style.setProperty("--ocr-fd", `${Math.round(T.FUMBLE.wait - (performance.now() - r.fumAt))}ms`);
      el.style.setProperty("--ocr-ft", `${T.FUMBLE.fade}ms`);
    }
    const h = chatHtml(r);
    if (el._h !== h) { el.innerHTML = h; el._h = h; fill(r, el); }
  }
  const chatEls = (id) => document.querySelectorAll(`.ocrs.cc[data-ocr-id="${id}"]`);

  // ── drawing: one element per roll, so nothing restarts ───────────────────
  const shown = (r) => !wasChat && r.live && !r.hide;
  const spot = (r) => (isMine(r) ? "big" : "corner");
  const anim = (el, k, o) => el.animate(k, o);

  /** Fold the details open or closed. Closing keeps the old list as a ghost until it is gone. */
  function fold(el, was) {
    const now = el.querySelector(".dp");
    if (calm() || !!now === !!was) return;
    const x = now ?? was;
    if (!now) { x.classList.add("gho"); x.inert = true; el.querySelector(".pn").after(x); }
    const f = [{ height: "0px", opacity: 0 }, { height: `${x.scrollHeight}px`, opacity: 1 }];
    const a = anim(x, now ? f : f.reverse(), { duration: T.FOLD[now ? 0 : 1], easing: now ? "cubic-bezier(.2,.8,.3,1)" : "cubic-bezier(.4,0,.6,1)", fill: now ? "none" : "forwards" });
    if (!now) a.onfinish = () => x.remove();
  }
  function leave(key, el) {
    nodes.delete(key);
    el.style.top = `${el.offsetTop}px`; el.style.left = `${el.offsetLeft}px`;
    el.classList.remove("burst", "shake", "new");
    el.classList.add("bye"); el.inert = true;
    setTimeout(() => { el.remove(); talk()?.changed(); }, calm() ? 0 : T.CLOSE + 10);
  }
  function drawNode(r) {
    const s = spot(r), key = s + r.id;
    let el = nodes.get(key);
    if (!el) {
      if (s === "corner" && !talk()) return;
      el = document.createElement("div");
      el.dataset.ocrId = r.id; el.className = "new";
      el.style.setProperty("--ocr-fd", `${T.FUMBLE.wait}ms`); el.style.setProperty("--ocr-ft", `${T.FUMBLE.fade}ms`);
      nodes.set(key, el);
      if (s === "big") big.append(el); else talk().add(el);
      setTimeout(() => el.classList.remove("new"), 600);
    }
    el.className = `ocrs shadow${!r.rolling && r.crit ? " crit" : !r.rolling && r.fumble ? " fumb" : ""}${["new", "shake", "burst"].filter((c) => el.classList.contains(c)).map((c) => ` ${c}`).join("")}`;
    const h = s === "big" ? bigHtml(r) : miniHtml(r);
    if (el._h !== h) {
      const was = el.querySelector(".dp:not(.gho)"), first = !el._h;
      el.innerHTML = h; el._h = h; fill(r, el);
      if (!first) fold(el, was);
    }
  }
  function draw() {
    if (!big) return;
    wasChat = chatOn();
    const side = sideWidth();
    big.style.setProperty("--ocr-side", `${side}px`);
    // Remember which button had the keyboard: a redraw replaces it.
    const act = document.activeElement?.closest?.("[data-ocr]"), home = act?.closest("#oni-crs-big, #oni-crs-iv, .pt-col, .ocrs.cc");
    const sign = (x) => [x.dataset.ocr, x.dataset.ocrId ?? "", x.dataset.ocrV ?? ""].join("|"), keep = act && home ? sign(act) : null;

    const list = [...R.values()].filter(shown);
    const paint = () => {
      for (const [key, el] of [...nodes]) if (!list.some((r) => key === spot(r) + r.id)) leave(key, el);
      for (const r of list) drawNode(r);
    };
    if (talk()) talk().glide(paint, EASE_CARDS); else paint();
    for (const r of R.values()) for (const el of chatEls(r.id)) fillChat(el, r);
    const tip = document.querySelector("#oni-cr-button .oni-cr-tip");
    if (tip) { const t = last ? `Check · Last roll: ${last.who} ${last.total}` : "Check"; if (tip.textContent !== t) tip.textContent = t; }
    drawIv();
    if (keep && !document.activeElement?.closest?.("[data-ocr]") && home.isConnected) [...home.querySelectorAll("[data-ocr]")].find((x) => sign(x) === keep)?.focus({ preventScroll: true });
  }
  let queued = false;
  const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };

  // ── numbers ──────────────────────────────────────────────────────────────
  const ivOn = (r) => iv.busy && iv.id === r.id;
  /** Every place that shows this number. During a reroll in the side panel, the card itself waits for it. */
  const els = (r, k) => [...document.querySelectorAll(`[data-ocr-id="${r.id}"] [data-n="${k}"]`)]
    .filter((x) => !x.closest(".bye") && !(ivOn(r) && !x.closest("#oni-crs-iv") && !x.closest(".pt-col")));
  const pop = (el, c = "land") => { if (calm()) return; el.classList.remove("land", "bounce", "rise"); void el.offsetWidth; el.classList.add(c); };
  const put = (r, k, v) => { r.show[k] = v; for (const el of els(r, k)) el.textContent = v; };
  function fill(r, root) { if (r.rolling && r.show) for (const x of root.querySelectorAll("[data-n]")) x.textContent = r.show[x.dataset.n] ?? ""; }

  const clock = () => { const t0 = performance.now(); return (t) => { const d = t0 + t - performance.now(); return d > 1 ? wait(d) : Promise.resolve(); }; };
  async function die(r, d, at, t) {
    if (!calm()) for (const [ms, v] of d.frames) { await at(t + ms); put(r, d.k, v); }
    await at(t + d.stop); put(r, d.k, d.value); els(r, d.k).forEach((x) => pop(x)); sfx("stamp");
  }
  async function total(r, d, at, t) {
    let first = true;
    if (!calm()) for (const [ms, v] of d.frames) {
      await at(t + ms); put(r, "t", v);
      if (first) { first = false; els(r, "t").forEach((x) => { x.style.setProperty("--ocr-rise", `${T.TOTAL.rise}ms`); pop(x, "rise"); }); }
    }
    await at(t + d.stop); put(r, "t", d.value); els(r, "t").forEach((x) => pop(x, "bounce")); sfx("stamp");
  }
  /** Roll the total through the numbers in between. Returns when it ends. */
  async function count(r, from, to, hold, at, t) {
    const f = T.count(from, to, hold);
    for (const [ms, n] of calm() ? f.slice(-1) : f) { await at(t + ms); put(r, "t", n); }
    els(r, "t").forEach((x) => pop(x, "bounce"));
    return t + f[f.length - 1][0];
  }

  // ── playing one change ───────────────────────────────────────────────────
  // Keep every pause in step with T.lengthOf: the host uses it to know when a roll has landed.
  async function play(r, p) {
    const s = HOST.stateOf(p), L = s.last ?? {}, kind = L.kind ?? "roll", was = L.from ?? {}, oldCrit = r.crit;
    take(r, p);
    Object.assign(r, { rolling: true, wait: null, hide: false, live: true, left: T.SECS * 1000, reported: false });
    const at = clock(), val = { a: r.va, b: r.vb }, faces = { a: r.da, b: r.db }, seed = T.seedOf(r.id, s.seq);
    let t = 0;
    if (kind === "roll") {
      for (const o of live()) if (o !== r && o.actorUuid === r.actorUuid && !o.rolling && !o.wait) end(o);
      r.show = { a: "–", b: "–", t: "", m: "" };
      draw();
      t = T.BEFORE; await at(t);
      sfx("dice");
      const plan = T.plan({ seed, keys: ["a", "b"], val, faces, sum: r.va + r.vb });
      await Promise.all([...plan.dice.map((d) => die(r, d, at, t)), total(r, plan.total, at, t)]);
      t += plan.end;
      if (!r.mods.length) { t += T.AFTER; await at(t); }
      else {
        let sum = r.va + r.vb;
        t += T.STEP; await at(t);
        for (const [i, m] of r.mods.entries()) {
          put(r, "m", bonus(r.mods.slice(0, i + 1))); els(r, "m").forEach((x) => pop(x)); sfx("scroll");
          t = await count(r, sum, sum += m[1], 0, at, t) + T.STEP;
          await at(t);
        }
      }
      land(r, false);
    } else if (T.DICE_KINDS.has(kind)) {
      const keys = L.keys ?? ["a", "b"];
      r.show = { a: was.a, b: was.b, t: was.t, m: bonus(r.mods) };
      if (iv.id === r.id && !iv.busy) closeIv();
      draw();
      sfx("dice");
      const plan = T.plan({ seed, keys, val, faces, reroll: true });
      await Promise.all(plan.dice.map((d) => die(r, d, at, 0)));
      t = plan.end + (kind === "divi" ? T.DIVI_PAUSE : T.INVOKE_PAUSE); await at(t);
      if (iv.id === r.id) { closeIv(); for (const k of keys) { put(r, k, val[k]); els(r, k).forEach((x) => pop(x)); } }
      t = await count(r, int(was.t), r.total, T.TOTAL.hold, at, t);
      sfx("stamp"); await at(t + T.SETTLE);
      land(r, false);
    } else {
      if (iv.id === r.id) closeIv();
      r.show = { a: r.va, b: r.vb, t: was.t, m: bonus(r.mods) };
      sfx("scroll"); draw();
      t = await count(r, int(was.t), r.total, 0, at, 0);
      sfx("stamp"); await at(t + T.SETTLE);
      land(r, oldCrit);
    }
  }
  function land(r, oldCrit) {
    r.rolling = false; r.left = T.SECS * 1000; last = r;
    if (r.fumble && r.fumAt == null) r.fumAt = performance.now();
    const hit = (r.crit || r.fumble) && !oldCrit;
    if (hit) sfx(r.crit ? "crit" : "fumble");
    payday(r); logRoll(r); draw();
    if (r.fumble) setTimeout(draw, FADED_MS + 50);
    if (hit && !calm()) for (const [key, el] of nodes) if (key.endsWith(r.id)) {
      const c = r.fumble ? "shake" : "burst";
      el.classList.add(c); setTimeout(() => el.classList.remove(c), 700);
    }
  }
  /** A fumble's Fabula Point: a small star and +1, a moment after the shake. */
  function payday(r) {
    if (!r.fpDue || !r.fumble || r.rolling || r.paid) return;
    r.paid = true; r.gaining = true;
    setTimeout(() => {
      r.gaining = false; draw();
      document.querySelectorAll(`[data-ocr-id="${r.id}"] .fp`).forEach((x) => pop(x, "bounce"));
    }, Math.max(0, T.FUMBLE.fp - (performance.now() - r.fumAt)));
  }
  const logRoll = (r) => talk()?.log({
    id: r.id, actorUuid: r.actorUuid, name: r.who, img: r.pic, rolling: r.rolling, total: r.total, bonus: bonus(r.mods),
    dice: [[ic(r.a), r.va], [ic(r.b), r.vb]], crit: r.crit, fumble: r.fumble,
  });

  // ── following the messages ───────────────────────────────────────────────
  const old = new Set();            // here before this client was ready: never animated
  let ready = false;
  const canSee = (m) => m.visible !== false && (!m.whisper?.length || m.whisper.includes(game.user.id) || HOST.authorId(m) === game.user.id);
  function sync(m) {
    const p = HOST.payloadOf(m);
    if (p?.kind !== "fu_check" || !p.result || !canSee(m)) return null;
    const s = HOST.stateOf(p);
    let r = R.get(m.id);
    if (!r) {
      r = { id: m.id, author: HOST.authorId(m), seq: s.seq, live: false, hide: false, rolling: false, wait: null, left: 0, show: null, job: Promise.resolve() };
      R.set(m.id, r); take(r, p);
      if (!ready || old.has(m.id)) { r.fumAt = -1e7; r.paid = r.fpDue; }
      else { r.rolling = true; r.show = { a: "–", b: "–", t: "", m: "" }; queue(r, p); }
      if (isMine(r) && r.actor) Rules.gearOffers(r.actor).then((g) => { r.gear = g; if (g.length) redraw(); });
    } else if (s.seq > r.seq) { r.seq = s.seq; queue(r, foundry.utils.deepClone(p)); }
    else if (s.fp && !r.fpDue) { r.fpDue = true; payday(r); redraw(); }
    return r;
  }
  const queue = (r, p) => {
    r.job = r.job.then(() => (R.get(r.id) === r ? play(r, p) : null))
      .catch((e) => { console.error(TAG, "play", e); take(r, p); r.rolling = false; if (iv.id === r.id) closeIv(); draw(); });
  };

  /** Off this screen. The roller's client also tells the host that the time is up. */
  function end(r) {
    r.live = false; r.hide = false; more.delete(r.id);
    if (iv.id === r.id && !iv.busy) cancel();
    if (isMine(r) && !r.reported) { r.reported = true; HOST.done(r.id, "time"); }
  }
  function shut(r) {
    if (r.rolling && spot(r) === "big") return;
    if (iv.id === r.id && !iv.busy) cancel();
    r.hide = true; more.delete(r.id); sfx("open"); draw();
    if (isMine(r)) HOST.done(r.id, "closed");
  }

  // 12 seconds, waiting while someone chooses or points at the card.
  let tick = performance.now();
  setInterval(() => {
    const now = performance.now(), d = now - tick; tick = now;
    const on = live();
    if (!on.length) return;
    if (chatOn() !== wasChat) draw();
    let ended = false;
    for (const r of on) {
      if (r.rolling || r.wait) continue;
      const el = nodes.get(spot(r) + r.id), held = !!el?.matches(":hover");
      if (!held) r.left -= d;
      const tm = el?.querySelector(".tm");
      if (tm) { tm.classList.toggle("held", held); tm.firstElementChild.style.transform = `scaleX(${Math.max(0, r.left / (T.SECS * 1000))})`; }
      if (r.left <= 0) { end(r); ended = true; }
    }
    if (ended) draw();
  }, 100);

  // ── the side panel: which die, which Bond ────────────────────────────────
  function ivHtml(r) {
    const head = (a, b) => `<div class="ih">${a}</div><div class="it">${b}</div>`;
    const foot = (act, label) => `<div class="ib"><button type="button" class="go" data-ocr="${act}"${iv.sel.size ? "" : " disabled"}>${label}</button><button type="button" data-ocr="cancel">Cancel</button></div>`;
    const dice = (act, line) => `<div class="dg">${["a", "b"].map((k) => `<button type="button" class="dd${iv.sel.has(k) ? " on" : ""}" data-ocr="${act}" data-ocr-v="${k}" aria-pressed="${iv.sel.has(k)}">${ic(r[k])}<span>${line(k)}</span><b data-n="${k}">${r[`v${k}`]}</b></button>`).join("")}</div>`;
    if (iv.kind === "trait") return head("Invoke Trait", "Choose which die to reroll") + dice("sel", (k) => `d${r[`d${k}`]}`) + `<div class="hn">Click one or both to select.</div>` + foot("reroll", "Reroll");
    if (iv.kind === "lucky") {
      const n = iv.luck.luckyNumber;
      return head("Lucky Seven", `Replace a die with ${n}`) + dice("sel1k", (k) => `${r[`v${k}`]} → ${n}, total ${r.total - r[`v${k}`] + n}`) + `<div class="hn">The number you replace becomes your new lucky number.</div>` + foot("swap", "Replace");
    }
    const hearts = (b) => HEART(true).repeat(b.filledPos) + HEART(false).repeat(b.filledNeg);
    return head("Invoke Bond", "Choose a Bond") + `<div class="bl${iv.bonds.length > WIDE_BONDS ? " two" : ""}">${iv.bonds.map((b) => `<button type="button" class="br${iv.sel.has(b.idx) ? " on" : ""}" data-ocr="sel1" data-ocr-v="${b.idx}" aria-pressed="${iv.sel.has(b.idx)}"><span>${esc(b.name)}</span><em>${hearts(b)}</em><i>+${b.bonus}</i></button>`).join("")}</div>` + foot("tie", "Invoke");
  }
  function drawIv() {
    const p = ivEl, r = iv.kind ? R.get(iv.id) : null;
    if (!r) {
      if (!iv.key) return;
      iv.key = ""; p.inert = true; big.style.translate = "";
      if (calm()) { p.hidden = true; return; }
      const a = anim(p, [{ opacity: 1, transform: "translateX(0)" }, { opacity: 0, transform: `translateX(${-16 * iv.dir}px)` }], { duration: T.IV, easing: "cubic-bezier(.8,0,.8,.3)", fill: "forwards" });
      a.finished.then(() => { p.hidden = true; }, () => {});
      return;
    }
    const key = `${r.id}|${iv.kind}|${wasChat}`, fresh = key !== iv.key;
    iv.key = key; p.dataset.ocrId = r.id;
    p.className = `${iv.kind}${iv.kind === "bond" && iv.bonds.length > WIDE_BONDS ? " wide" : ""}${iv.busy ? " busy" : ""}`;
    if (!iv.busy) { const h = ivHtml(r); if (p._h !== h || fresh) { p.innerHTML = h; p._h = h; } }
    if (fresh) { p.getAnimations().forEach((a) => a.cancel()); p.hidden = false; p.inert = false; }
    const card = wasChat ? null : nodes.get(`big${r.id}`);
    if (card) {
      const x = card.offsetLeft + card.offsetWidth + IV_GAP, side = sideWidth();
      const limit = innerWidth - (side ? side + IV_SIDEBAR_ROOM : Math.round(IV_RIGHT_ROOM * Math.min(1, innerWidth / 1920)));
      const over = Math.max(0, x + p.offsetWidth - limit);
      iv.dir = 1; big.style.translate = over ? `${-over}px 0` : "";
      p.style.left = `${x - over}px`; p.style.top = `${big.offsetTop + card.offsetTop}px`;
    } else {
      const c = [...chatEls(r.id)].find((x) => x.getClientRects().length), box = c?.getBoundingClientRect();
      const edge = c?.closest("#sidebar")?.getBoundingClientRect().left ?? box?.left ?? innerWidth - 300;
      iv.dir = -1; big.style.translate = "";
      p.style.left = `${Math.max(12, edge - 12 - p.offsetWidth)}px`;
      p.style.top = `${Math.min(innerHeight - p.offsetHeight - 20, Math.max(20, box?.top ?? 200))}px`;
    }
    if (fresh && !calm()) anim(p, [{ opacity: 0, transform: `translateX(${-16 * iv.dir}px)` }, { opacity: 1, transform: "translateX(0)" }], { duration: T.IV, easing: "cubic-bezier(.2,.7,.2,1)" });
  }
  function closeIv() {
    clearTimeout(iv.timer);
    Object.assign(iv, { kind: null, id: null, sel: new Set(), busy: false, luck: null, bonds: [] });
    drawIv();
  }
  /** Leave the side panel without spending anything. */
  function cancel() {
    if (!iv.kind || iv.busy) return;
    const id = iv.id, r = R.get(id);
    closeIv(); HOST.release(id);
    if (r) { r.wait = null; r.left = T.SECS * 1000; }
    sfx("open"); draw();
  }

  // ── acting ───────────────────────────────────────────────────────────────
  let asking = false;
  /** Ask the host for this roll, then run fn. fn returns false to let go of it again. */
  async function withRoll(r, kind, key, fn) {
    if (asking || iv.busy || r.rolling || r.wait) return;
    if (iv.kind) cancel();
    asking = true;
    try {
      const g = await HOST.claim(r.id, kind, key);
      if (!g.ok) { warn(g.why); return; }
      if (await fn() === false) HOST.release(r.id);
    } catch (e) { console.error(TAG, kind, e); HOST.release(r.id); warn("That did not work. Nothing more was changed on this roll."); }
    finally { asking = false; }
  }
  const choose = (r, kind, data) => withRoll(r, kind, null, () => {
    Object.assign(iv, { kind, id: r.id, sel: new Set(), busy: false, luck: null, bonds: [], ...data });
    r.live = true; r.hide = false; r.left = T.SECS * 1000; r.wait = { kind, by: game.user.id };
    sfx("open"); draw();
  });
  /** Confirm in the side panel: pay first, then hand the change to the host. */
  async function confirm(kind, pay, data) {
    const r = R.get(iv.id);
    if (!r || iv.busy || !iv.sel.size) return;
    iv.busy = true; ivEl.classList.add("busy");
    let ok = false;
    try { ok = await pay(r); } catch (e) { console.error(TAG, "pay", e); }
    if (!ok) { iv.busy = false; cancel(); return; }
    HOST.apply(r.id, kind, data);
    iv.timer = setTimeout(() => { if (iv.busy && !r.rolling) { warn("The GM’s screen did not answer. Ask the GM to check this roll."); r.wait = null; closeIv(); draw(); } }, ANSWER_MS);
  }
  const payPoint = (what) => async (r) => {
    if (await Rules.pay(r.actor, what)) return true;
    warn(`Not enough ${Rules.traitResource(r.actor).label}s (need 1).`); return false;
  };
  const pick = (v) => { if (iv.busy) return; iv.sel = new Set([v]); sfx("scroll"); draw(); };

  const ACT = {
    cancel,
    x: (r) => r && shut(r),
    more(r) { if (!r) return; if (!more.delete(r.id)) more.add(r.id); sfx("open"); draw(); },
    det(r) { if (!r) return; if (!chatOpen.delete(r.id)) chatOpen.add(r.id); draw(); },
    trait: (r) => r && choose(r, "trait"),
    bond(r) { const bonds = bondsOf(r); if (bonds.length) choose(r, "bond", { bonds, sel: new Set([bonds[0].idx]) }); },
    lucky(r) { const luck = Rules.lucky(r.actor); if (luck) choose(r, "lucky", { luck }); },
    sel(_, v) { if (iv.busy) return; if (!iv.sel.delete(v)) iv.sel.add(v); sfx("scroll"); draw(); },
    sel1: (_, v) => pick(Number(v)),
    sel1k: (_, v) => pick(v),
    reroll: () => confirm("trait", payPoint("a reroll"), { keys: ["a", "b"].filter((k) => iv.sel.has(k)) }),
    tie() { const b = iv.bonds.find((x) => iv.sel.has(x.idx)); if (b) confirm("bond", payPoint("a Bond"), { name: b.name, value: b.bonus }); },
    swap() {
      const k = [...iv.sel][0], luck = iv.luck, r = R.get(iv.id);
      if (!k || !luck || !r) return;
      const face = r[`v${k}`];
      confirm("lucky", async () => {
        if (!(await Rules.spendLucky(luck))) { warn("Lucky Seven is no longer available."); return false; }
        await Rules.setLuckyNumber(luck, face);
        return true;
      }, { die: k, value: luck.luckyNumber });
    },
    divi(r) {
      const seer = r && diviner(r);
      if (seer) withRoll(r, "divi", null, async () => {
        if (!(await Rules.spendDivination(seer)).ok) { warn("Divination has no charge left."); return false; }
        HOST.apply(r.id, "divi", {});
      });
    },
    gear(r, v) {
      const g = r?.gear?.find((x) => x.key === v);
      if (g) withRoll(r, "gear", g.key, () => { HOST.apply(r.id, "gear", { label: g.label, value: g.value }); });
    },
    planning(r) {
      const buff = r && Rules.planning(r.actor, { attrA: r.a, attrB: r.b });
      if (buff) withRoll(r, "planning", null, async () => {
        const value = int(buff.bonus);
        if (!(await globalThis.FUCompanion.api.campBuffs.spend(buff))) { warn("Planning is no longer available."); return false; }
        HOST.apply(r.id, "planning", { label: "Planning", value });
      });
    },
  };

  HOST.onStatus((id, w) => {
    const r = R.get(id);
    if (!r || r.rolling) return;
    if (w) { r.wait = w; r.live = true; }
    else if (r.wait) { r.wait = null; r.left = T.SECS * 1000; r.reported = false; }
    draw();
  });

  // ── input ────────────────────────────────────────────────────────────────
  function onClick(e) {
    const b = e.target.closest?.("[data-ocr]");
    if (!b || b.disabled) return;
    e.preventDefault(); e.stopPropagation();
    ACT[b.dataset.ocr]?.(R.get(b.dataset.ocrId), b.dataset.ocrV);
  }
  const typing = (t) => !!t?.closest?.("input, textarea, select, [contenteditable='true']");
  function onKey(e) {
    const pn = e.target.closest?.(".pn[data-ocr]");
    if (pn && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopImmediatePropagation(); pn.click(); return; }
    if (e.key !== "Escape" || typing(e.target)) return;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (iv.kind) { eat(); cancel(); return; }
    // A full-screen menu or the talk log has its own Escape.
    if (document.body.classList.contains("fud-pm-open") || window.oni?.PartyTalk?._state?.logOpen) return;
    if (nodes.size && more.size) { eat(); more.clear(); sfx("open"); draw(); return; }
    // Another player's balloon never takes Escape from what you are doing: only while you point at it.
    const r = [...R.values()].find((x) => shown(x) && !(x.rolling && isMine(x)) && (isMine(x) || nodes.get(spot(x) + x.id)?.matches(":hover")));
    if (r) { eat(); shut(r); }
  }
  /** Pointing at a Bond shows the new total on the card, as in battle. */
  function preview(e) {
    const r = R.get(iv.id);
    if (!r || iv.kind !== "bond" || iv.busy) return;
    const b = e.type === "mouseleave" ? null : iv.bonds.find((x) => x.idx === Number(e.target.closest(".br")?.dataset.ocrV));
    for (const x of document.querySelectorAll(`.ocrs[data-ocr-id="${r.id}"] .tt`)) {
      if (x.closest(".pt-col")) continue;
      x.textContent = r.total + (b?.bonus ?? 0); x.classList.toggle("pv", !!b);
    }
  }

  function scale() { document.documentElement.style.setProperty("--crs", String(Math.max(0.6, Math.min(1, innerWidth / 1920, innerHeight / 1080)))); }

  // ── boot ─────────────────────────────────────────────────────────────────
  Hooks.on("renderChatMessage", (m, html) => {
    try {
      const p = HOST.payloadOf(m);
      if (p?.kind !== "fu_check") return;
      const root = html?.[0] ?? html, card = root?.querySelector?.(".oni-cr-card");
      const r = card && sync(m);
      if (!r) return;
      root.querySelector(".message-header")?.remove();
      root.style.overflow = "visible";
      const mc = root.querySelector(".message-content");
      if (mc) Object.assign(mc.style, { overflow: "visible", position: "relative", paddingTop: "0", marginTop: "0" });
      const el = document.createElement("div");
      el.dataset.ocrId = r.id;
      card.replaceWith(el);
      fillChat(el, r);
    } catch (e) { console.error(TAG, "chat card", e); }
  });
  Hooks.on("createChatMessage", (m) => { if (ready) sync(m); });
  Hooks.on("updateChatMessage", (m) => { if (ready) sync(m); });
  Hooks.on("deleteChatMessage", (m) => {
    const r = R.get(m.id);
    if (!r) return;
    R.delete(m.id); more.delete(m.id); chatOpen.delete(m.id);
    if (iv.id === m.id) closeIv();
    if (last === r) last = null;
    draw();
  });
  // Points, charges and Bonds are read live: redraw when they change.
  const mine = (a) => a && [...R.values()].some((r) => (r.live || chatEls(r.id).length) && (r.actor === a || r.actor?.uuid === a.uuid || a.isOwner));
  Hooks.on("updateActor", (a) => { if (mine(a)) redraw(); });
  for (const h of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(h, (ae) => { if (mine(ae.parent?.documentName === "Actor" ? ae.parent : ae.parent?.parent)) redraw(); });
  for (const h of ["collapseSidebar", "changeSidebarTab"]) Hooks.on(h, () => { redraw(); setTimeout(draw, 450); });

  Hooks.once("ready", () => {
    big = document.createElement("div"); big.id = "oni-crs-big";
    ivEl = document.createElement("div"); ivEl.id = "oni-crs-iv"; ivEl.hidden = true;
    document.body.append(big, ivEl);
    scale(); addEventListener("resize", () => { scale(); redraw(); });
    document.addEventListener("click", onClick);
    addEventListener("keydown", onKey, true);
    ivEl.addEventListener("mouseover", preview); ivEl.addEventListener("mouseleave", preview);

    const all = game.messages?.contents ?? [];
    for (const m of all) old.add(m.id);
    for (const m of all.slice(-20)) {
      const r = sync(m);
      if (!r) continue;
      last = r;
      const age = Date.now() - m.timestamp;
      if (age >= 0 && age < RESUME_MS) { r.live = true; r.left = Math.max(2000, RESUME_MS - age); }
    }
    ready = true;
    // Party Talk (an ES module) builds its column in its own ready hook.
    setTimeout(draw, 0);
  });

  MANAGER.screen = {
    sfx, calm, chatOn,
    /** This user's own roll is still tumbling: the dice button waits. */
    rolling: () => [...R.values()].some((r) => r.rolling && isMine(r)),
    choosing: () => !!iv.kind, cancel, draw, _rolls: R, _iv: iv, _nodes: nodes,
  };
  console.debug(`${TAG} Installed`);
})();
