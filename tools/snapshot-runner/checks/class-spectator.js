// Battle spectator gaps (feat/class-spectator). Runner has ONE client (the GM), so each part
// captures what the GM side sends and, where there is a watcher side, feeds it back as a player would get it.
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-gourmet --port 30341 --code feat/class-spectator --eval <this> --dump <out>
//  (1) Tempered Soul (forced conflict_start passive): its menu goes to the Reaper's PLAYER (remotePick), not GM-local.
//  (2) a `confirm` row (Rogue's See you later) with a remotePrompt goes to the player as a list; the answer applies.
//  (3) the Gourmet Kitchen: the cook's copy sends open/state/close; a watcher copy renders read-only and follows,
//      including a new pair's d12; Cook -> "Cooking X!" -> gone.
//  (4) the die-swap route publishes a plate waiting tab (open + clear).
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], notes: {} };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const oE = console.error;
console.error = (...a) => { try { out.errors.push(a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" ").slice(0, 300)); } catch {} return oE(...a); };
window.addEventListener("error", (e) => out.errors.push(String(e?.message ?? e)));

// A spy IntentChannel: records MENU_OPEN/CLOSE and answers each pick with answer(menuSpec).
const spyChannel = (answer) => {
  const ch = { opens: [], closes: [], pending: [] };
  ch.awaitIntent = () => {
    let res, rej; const p = new Promise((a, b) => { res = a; rej = b; });
    p.abort = (why) => rej(new Error(String(why)));
    ch.pending.push(res);
    return p;
  };
  ch.broadcastMenuOpen = ({ targetUserId, menuSpec }) => {
    ch.opens.push({ targetUserId, menuSpec: JSON.parse(JSON.stringify(menuSpec)) });
    const res = ch.pending.shift();
    setTimeout(() => res?.({ body: { requestId: menuSpec.requestId, value: answer(menuSpec) } }), 150);
  };
  ch.broadcastMenuClose = (p) => { ch.closes.push(p); };
  ch.broadcastMenuPatch = () => {};
  ch.emit = () => {};
  return ch;
};

try {
  for (let i = 0; i < 240 && !FUCompanion?.api?.gourmet; i++) await wait(250);
  await wait(1500);
  if (game.paused) await game.togglePause(false, true);
  const player = game.users.find((u) => !u.isGM);
  out.notes.player = player?.name;

  // ── (1) Tempered Soul ────────────────────────────────────────────────
  {
    const mig = await import(`/modules/${NS}/data-migrations/2026-12-14-reaper.js`);
    await mig.migrate(game, () => {});
    const master = game.items.get("ueXM3rkOpzD5hBKq");
    const reaper = game.actors.getName("Test Caster") ?? game.actors.getName("Zarg");
    // The reactor needs a player owner for the route.
    await reaper.update({ [`ownership.${player.id}`]: 3 });
    for (const e of reaper.effects.filter((e) => /^Tempered /.test(e.name))) await e.delete();
    let ts = reaper.items.find((i) => i.name === master.name);
    if (!ts) { const d = master.toObject(); delete d._id; d.system.uniqueId = master.id; [ts] = await reaper.createEmbeddedDocuments("Item", [d]); }
    await ts.update({ "system.props.level": 1 });
    // apply_ae "self" needs the reactor on the scene.
    if (!reaper.getActiveTokens().length) { const td = (await reaper.getTokenDocument({ x: 500, y: 500, disposition: 1 })).toObject(); await canvas.scene.createEmbeddedDocuments("Token", [td]); await wait(800); }
    const SRx = await import(`/modules/${NS}/scripts/battle-director/standalone-reactions.js`);
    void SRx;
    const ownerOk = (uid) => { const u = game.users.get(uid); return !!u && !u.isGM && reaper.testUserPermission(u, "OWNER"); };
    const ch = spyChannel((spec) => (spec.options ?? spec.sections?.[0]?.items ?? [])[0]?.value ?? null);
    const SR = await import(`/modules/${NS}/scripts/battle-director/standalone-reactions.js`);
    const director = { intentChannel: ch, combatId: "t-spectator", ctx: {} };
    const r = await Promise.race([
      SR.dispatchReactionMenu({ director, reactor: reaper, token: null, trigger: "conflict_start", payload: SR.buildStandalonePayload(null, "conflict_start", {}), phase: "forced" }),
      wait(20000).then(() => "TIMEOUT"),
    ]);
    await wait(500);
    const open = ch.opens[0];
    out.notes.ts = { result: r === "TIMEOUT" ? r : { fired: r?.fired?.map((f) => f.carrierName) }, opens: ch.opens.map((o) => ({ to: o.targetUserId, kind: o.menuSpec.kind, title: o.menuSpec.title })), effects: reaper.effects.map((e) => e.name) };
    ok("TS: menu routed to the Reaper's player", open && ownerOk(open.targetUserId) && /Tempered Soul/.test(open.menuSpec.title ?? ""), out.notes.ts.opens);
    ok("TS: the player's pick applied", reaper.effects.some((e) => e.name === "Tempered Weapons"), out.notes.ts.effects);
    ok("TS: GM racing copy closed", !document.querySelector(".fud-lp-root.is-visible"));
    ok("TS: other players' plate tab cleared", ch.closes.length >= 1);
  }

  // ── (2) confirm row → player ─────────────────────────────────────────
  {
    const SE = await import(`/modules/${NS}/scripts/battle-director/skill-effects.js`);
    const row = { effect_label: "syl_confirm", effect_kind: "confirm", confirm_title: "See you later?", confirm_message: "Leave the battle for 1 Fabula Point?",
      confirm_ok_label: "See you later!", confirm_ok_style: "danger", confirm_cancel_label: "Stay" };
    const ask = async (value) => {
      const ch = spyChannel(() => value);
      const ctx = { remotePrompt: { channel: ch, targetUserId: player.id, combatId: "t-spectator" }, vars: {}, skill: { name: "See you later" } };
      const res = await Promise.race([SE.applyEffectRow(row, ctx), wait(15000).then(() => "TIMEOUT")]);
      return { res, ch };
    };
    const yes = await ask("__ok__");
    const spec = yes.ch.opens[0]?.menuSpec;
    out.notes.confirm = { spec: spec && { title: spec.title, subtitle: spec.subtitle, options: spec.options, cancel: spec.cancelLabel }, yes: yes.res };
    ok("confirm: asked on the player's client", yes.ch.opens[0]?.targetUserId === player.id && spec?.kind === "reaction-pick-list");
    ok("confirm: the question reads as authored", spec?.title === "See you later?" && /Fabula Point/.test(spec?.subtitle ?? "") && spec?.options?.[0]?.primary === "See you later!" && spec?.cancelLabel === "Stay", out.notes.confirm.spec);
    ok("confirm: yes goes on", yes.res?.confirmed === true && !yes.res?.abort, yes.res);
    const no = await ask(null);
    ok("confirm: Stay stops the chain", no.res?.confirmed === false && no.res?.abort === true, no.res);
    await wait(300);
    ok("confirm: GM racing copy closed", !document.querySelector(".fud-lp-root.is-visible"));
  }

  // ── (3) Kitchen watch ────────────────────────────────────────────────
  {
    const G = FUCompanion.api.gourmet;
    const cook = game.actors.getName("Blanche");
    const gmig = await import(`/modules/${NS}/data-migrations/2026-12-13-gourmet-wave1.js`);
    await gmig.migrate(game, () => {});
    const cookMaster = game.items.get("0Vih9E0FXoykGEf7");
    if (!cook.items.getName("Cooking")) { const d = cookMaster.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); await wait(800); }
    const st = { ...G.rules.emptyState(), started: true, pantry: { bitter: 3, salty: 3, sour: 3, sweet: 6, umami: 3, pick: 0 },
      book: { "bitter+sweet": { roll: 3, pick: "" } } };
    await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize(st) });
    const { kitchenSpec } = await import(`/modules/${NS}/scripts/gourmet/gourmet-cook.js`);
    const K = await import(`/modules/${NS}/scripts/gourmet/gourmet-kitchen.js`);
    const W = FUCompanion.api.gourmetKitchenWatch;
    ok("kitchen watch api", !!W);
    // Make the player look online so the cook's copy has someone to send to; capture the socket.
    Object.defineProperty(player, "active", { get: () => true, configurable: true });
    const sock = socketlib.registerModule(NS);
    const sent = [];
    const oefu = sock.executeForUsers.bind(sock);
    sock.executeForUsers = (name, to, msg) => { if (name === "FU_GOURMET_KITCHEN_WATCH") { sent.push({ to, msg: JSON.parse(JSON.stringify(msg)) }); return Promise.resolve(); } return oefu(name, to, msg); };

    const spec = kitchenSpec(cook, { conflict: true, sceneKey: "t" });
    const cooking = K.openKitchen({ spec, mirror: true });
    await wait(400);
    const cookRoot = () => document.querySelector("#fu-gk-root:not(.is-watch)");
    const click = (sel) => cookRoot()?.querySelector(sel)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    click('[data-jar="salty"]'); await wait(60);
    click('[data-jar="sour"]'); await wait(60);
    click('[data-mode="strike"]'); await wait(60);
    click('[data-mode="serve"]'); await wait(60);
    click("[data-cook]"); await wait(150);   // salty+sour is a NEW pair -> the d12 discovery panel
    const rolled = !!cookRoot()?.querySelector(".disc .die");
    const opt = cookRoot()?.querySelector("[data-dpick]:not([disabled])");
    opt?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const plan = await Promise.race([cooking, wait(5000).then(() => "TIMEOUT")]);
    out.notes.kitchen = { plan, sent: sent.map((s) => ({ to: s.to, op: s.msg.op, counter: s.msg.state?.counter, pending: s.msg.state?.pending?.roll ?? null })) };
    const ops = sent.map((s) => s.msg.op);
    ok("kitchen: cook's copy sends open, states, close", ops[0] === "open" && ops.includes("state") && ops.at(-1) === "close", ops);
    ok("kitchen: sent only to the other players", sent.every((s) => s.to.length === 1 && s.to[0] === player.id));
    ok("kitchen: the d12 of a new pair is sent", rolled && sent.some((s) => s.msg.state?.pending?.roll), rolled);
    ok("kitchen: close says it was cooked", sent.at(-1)?.msg.cooked === true && !!sent.at(-1)?.msg.name, sent.at(-1)?.msg);
    ok("kitchen: the plan is unchanged", plan && plan !== "TIMEOUT" && plan.counter?.join("+") === "salty+sour" && plan.learned?.length === 1, plan);

    // The watcher's side: replay up to the discovery, check, then the close.
    const iPend = sent.findIndex((s) => s.msg.state?.pending);
    for (const s of sent.slice(0, iPend + 1)) { await W.receive(s.msg); await wait(40); }
    await wait(300);
    const wr = document.querySelector("#fu-gk-root.is-watch");
    const slots = wr?.querySelectorAll(".slot.full").length ?? 0;
    out.notes.watch = { open: !!wr, slots, die: wr?.querySelector(".disc .die")?.textContent ?? null, bar: wr?.querySelector(".watching")?.textContent ?? null,
      buttons: wr?.querySelectorAll("[data-cook],[data-cancel]").length ?? -1, pe: wr ? getComputedStyle(wr).pointerEvents : null };
    ok("watch: read-only copy opened", !!wr && out.notes.watch.pe === "none" && out.notes.watch.buttons === 0, out.notes.watch);
    ok("watch: follows the counter", slots === 2, slots);
    ok("watch: shows the d12", out.notes.watch.die === String(sent[iPend].msg.state.pending.roll) && /Rolling/.test(out.notes.watch.bar ?? ""), out.notes.watch);
    // clicks on the watcher copy do nothing
    wr?.querySelector('[data-jar="umami"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await wait(60);
    ok("watch: clicks ignored", (document.querySelector("#fu-gk-root.is-watch")?.querySelectorAll(".slot.full").length ?? 0) === 2);
    for (const s of sent.slice(iPend + 1)) { await W.receive(s.msg); await wait(40); }
    await wait(200);
    const bar2 = document.querySelector("#fu-gk-root.is-watch .watching")?.textContent ?? null;
    ok("watch: 'Cooking X!' on close", /^Cooking .+!$/.test(bar2 ?? ""), bar2);
    await wait(1400);
    ok("watch: gone after the hold", !document.querySelector("#fu-gk-root") && W.views() === 0);

    // Cancel path + the GM's racing copy (mirror off) sends nothing.
    sent.length = 0;
    const c2 = K.openKitchen({ spec, mirror: true }); await wait(200);
    cookRoot()?.querySelector("[data-cancel]")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await c2;
    ok("kitchen: cancel sends close cooked:false", sent.at(-1)?.msg.op === "close" && sent.at(-1)?.msg.cooked === false, sent.map((s) => s.msg.op));
    sent.length = 0;
    const c3 = K.openKitchen({ spec }); await wait(200);
    cookRoot()?.querySelector("[data-cancel]")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await c3;
    ok("kitchen: a copy without mirror sends nothing", sent.length === 0, sent.length);
    sock.executeForUsers = oefu;
    delete player.active;
  }

  // ── (4) die-swap waiting tab ─────────────────────────────────────────
  {
    const hud = await import(`/modules/${NS}/scripts/battle-director/director-player-hud.js`);
    const sock = socketlib.registerModule(NS);
    const waits = [];
    const oefo = sock.executeForOthers.bind(sock);
    sock.executeForOthers = (name, msg) => { if (/WAIT/i.test(name)) waits.push(JSON.parse(JSON.stringify(msg))); return oefo(name, msg); };
    const hina = game.actors.getName("Hina") ?? game.actors.getName("Blanche");
    await hina.update({ [`ownership.${player.id}`]: 3 });
    Object.defineProperty(player, "active", { get: () => true, configurable: true });
    // The owner election goes through the Spectator api (live presence); point it at the test player.
    const apiS = FUCompanion.api.Spectator;
    FUCompanion.api.Spectator = { ...apiS, deciderUserIdForActor: () => player.id };
    const IC = await import(`/modules/${NS}/scripts/battle-director/intent-channel.js`);
    const ch = IC.getIntentChannel();
    if (ch) {
      const oOpen = ch.broadcastMenuOpen.bind(ch), oAwait = ch.awaitIntent.bind(ch), oClose = ch.broadcastMenuClose.bind(ch);
      ch.broadcastMenuOpen = () => {};
      ch.broadcastMenuClose = () => {};
      ch.awaitIntent = () => { const p = new Promise((res) => setTimeout(() => res({ body: { swaps: [] } }), 300)); p.abort = () => {}; return p; };
      const DS = await import(`/modules/${NS}/scripts/battle-director/check-die-swap-picker.js`);
      const r = await Promise.race([DS.resolveDieSwapInteractive({ director: { combatId: "t-ds" }, actor: hina, label: "Psychokinesis", A1: "DEX", A2: "INS", dA: 3, dB: 5, slots: ["A1", "A2"], budget: {} }), wait(8000).then(() => "TIMEOUT")]);
      ch.broadcastMenuOpen = oOpen; ch.awaitIntent = oAwait; ch.broadcastMenuClose = oClose;
      out.notes.dieSwap = { r, waits };
      ok("die swap: plate tab published then cleared", waits.some((w) => w.info?.label === "Psychokinesis: die swap") && waits.at(-1)?.info === null, waits);
    } else {
      out.notes.dieSwap = "no intent channel in this runner (no combat) — skipped";
    }
    sock.executeForOthers = oefo;
    FUCompanion.api.Spectator = apiS;
    delete player.active;
  }
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 1200)); out.fails.push("threw"); }
out.pass = out.fails.length === 0;
return out;
