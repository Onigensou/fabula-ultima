// Draconic Presence benediction cards + the shared "Waiting for…" plate tab
// (approved mockup ux-batch-1213 r2, tabs 3 and 4). The runner has one client (the GM), so:
//  - player owners are stubbed (Spectator.deciderUserIdForActor) and the director's intent
//    channel is a stub: each remote pick is recorded and answered by the check;
//  - the player's own view is drawn on this client with the view's test hook viewAs(userId);
//  - the plate tab of another client is simulated by routing the GM's socket sends locally.
// Build: node bin/build-snapshot.mjs --profile b1213 --snapshot snap-dpw
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], timeline: [], shots: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const ow = console.warn, oe = console.error;
const grab = (a) => { const t = a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" "); if (/DraconicPresence|draconic|DirectorHud|remote-pick|remotePick|reaction-menu/i.test(t)) out.errors.push(t.slice(0, 300)); };
console.warn = (...a) => { grab(a); ow.apply(console, a); };
console.error = (...a) => { grab(a); oe.apply(console, a); };
window.addEventListener("error", (e) => out.errors.push(String(e?.message ?? e)));
for (let i = 0; i < 240 && !FUCompanion?.api?.conflictEvents; i++) await wait(250);
if (game.paused) await game.togglePause(false, true);
const shot = async (n) => { out.shots.push(await __runnerShot(n)); };

// ── sounds: learn each cue's duration, then count source starts by duration ──
const SND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const durs = {};
try {
  const ac = new AudioContext();
  for (const [k, u] of [["check_ready", SND + "check_ready.wav"], ["Darkness1", SND + "Soundboard/Darkness1.ogg"]]) {
    const buf = await ac.decodeAudioData(await (await fetch(u)).arrayBuffer());
    durs[k] = Math.round(buf.duration * 1000);
  }
} catch (e) { out.errors.push("sound probe " + e.message); }
out.durs = durs;
const t0 = performance.now();
const starts = [];
const gains = [];
const st0 = AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start = function (...a) { starts.push([Math.round(performance.now() - t0), Math.round((this.buffer?.duration ?? 0) * 1000)]); return st0.apply(this, a); };
const soundName = (d) => Object.entries(durs).find(([, v]) => Math.abs(v - d) <= 2)?.[0] ?? `?${d}`;
const soundsSince = (i) => starts.slice(i).map(([t, d]) => soundName(d));

// ── board: the four heroes + Dragon Guard where the mockup's capture has them ──
const sc = game.scenes.getName("FafnirCastle_Battlemap001");
await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
const sr = canvas.dimensions.sceneRect;
const POS = { Hina: [1371, 290, 1], Blanche: [1434, 400, 1], Keren: [1497, 525, 1], Zarg: [1560, 651, 1], "Dragon Guard": [411, 350, -1] };
const toks = {};
for (const [n, [sx, sy, d]] of Object.entries(POS)) {
  const a = game.actors.getName(n); if (!a) { out.errors.push("missing " + n); continue; }
  const td = (await a.getTokenDocument({ x: Math.round(sr.x + sr.width * sx / 1920 - 55), y: Math.round(sr.y + sr.height * sy / 1080 - 55), disposition: d, hidden: false, actorLink: d === 1, flags: { [NS]: { directorSpawned: true } } })).toObject();
  if (a.system.props.sprite_battle) td.texture.src = a.system.props.sprite_battle;
  const [doc] = await sc.createEmbeddedDocuments("Token", [td]);
  toks[n] = doc;
}
await wait(2000);
{ const c = document.createElement("style"); c.textContent = "#notifications,#sidebar,#ui-left,#ui-top,#players,#hotbar,#navigation,#controls,#logo{display:none!important}"; document.head.append(c); }
canvas.animatePan({ x: sr.x + sr.width / 2, y: sr.y + sr.height / 2, scale: Math.min(innerWidth / sr.width, innerHeight / sr.height), duration: 0 }); await wait(800);

// owners (the real world's: Rinri → Hina, Blumairwen → Keren, Silryantish → Blanche, Trinio → Zarg)
const OWN = { Hina: "yL2PQxh3R9ddt0te", Keren: "2vy7wrEUqBy0kzsU", Blanche: "nSGZ1sz1rdKao0kz", Zarg: "iLeUVmwqnze8ulOI" };
const actorOf = (n) => toks[n].actor;
const S = FUCompanion.api.Spectator;
const origDecider = S.deciderUserIdForActor;
S.deciderUserIdForActor = (actor) => Object.entries(OWN).find(([n]) => actorOf(n)?.id === actor?.id)?.[1] ?? null;

// HUD with Hina's plate (the tab lives on it)
const HUD = await import(`/modules/${NS}/scripts/battle-director/director-player-hud.js`);
try { await HUD.buildDirectorHud(["Hina", "Keren", "Blanche", "Zarg"].map((n) => ({ actor: actorOf(n), token: canvas.tokens.get(toks[n].id) })), sc); } catch (e) { out.errors.push("hud " + e.message); }
FUCompanion.api.directorHud.previewPlate(actorOf("Hina").id);
await wait(1500);
const tab = () => document.querySelector(".dhud-plate-root .dhud-wait");
const tabState = () => { const t = tab(); return t ? { on: t.classList.contains("is-on"), html: t.querySelector(".t").innerHTML, tip: t.classList.contains("has-tip") ? t.querySelector(".tip").textContent : null } : null; };
ok("plate tab exists", !!tab(), document.querySelector(".dhud-plate-root")?.className);

// socket: the GM's sends to a player land on "that client" = this page when it is Hina's owner (viewAs)
const sock = socketlib.registerModule(NS);
const sent = [];
let simUser = null;
const origEFU = sock.executeForUsers.bind(sock), origEFO = sock.executeForOthers.bind(sock);
const deliver = (ids, msg) => {
  if (!simUser || !ids.includes(simUser) || msg?.key == null) return;
  const info = msg.info, idsIn = info?.userIds ?? (info?.userId ? [info.userId] : []);
  HUD.setPlateWaiting(msg.key, info && idsIn.includes(simUser) ? null : info ?? null);
};
sock.executeForUsers = (name, ids, msg) => { sent.push({ name, ids: [...ids], msg: JSON.parse(JSON.stringify(msg ?? null)) }); if (name === "FU_DIRECTOR_HUD_WAIT") deliver(ids, msg); return Promise.resolve(); };
sock.executeForOthers = (name, msg) => { sent.push({ name, ids: "*", msg: JSON.parse(JSON.stringify(msg ?? null)) }); if (name === "FU_DIRECTOR_HUD_WAIT") deliver(Object.values(OWN), msg); return Promise.resolve(); };
// the layer's own broadcasts (module socket)
const layerMsgs = [];
const origEmit = game.socket.emit.bind(game.socket);
game.socket.emit = (ch, m, ...r) => { if (m?.type === "fu-dp-benediction") layerMsgs.push({ t: Math.round(performance.now() - t0), op: m.op }); return origEmit(ch, m, ...r); };

// ════════ A. the waiting tab ════════
const L1 = HUD.waitText([{ names: ["Keren"], userIds: [OWN.Keren], label: "High Speed" }]);
const L2 = HUD.waitText([{ names: ["Zarg", "Blanche"], label: "Draconic Presence" }]);
const L3 = HUD.waitText([{ names: ["Keren", "Zarg", "Blanche"], label: "Reaction window" }]);
const LG = HUD.waitText([{ label: "Hinder: Dragon Guard" }]);
ok("text 1 name", L1.html === 'Waiting for <span class="pl">Keren</span> · High Speed', L1);
ok("text 2 names", L2.html === 'Waiting for <span class="pl">Zarg</span>, <span class="pl">Blanche</span> · Draconic Presence', L2);
ok("text 3+ names", L3.html === 'Waiting for <span class="pl">3 players</span> · Reaction window' && L3.tip === "Keren, Zarg, Blanche", L3);
ok("text GM unchanged", LG.html === "Waiting on the GM · Hinder: Dragon Guard", LG);

// on the plate, via waitingFor (local: no forUserIds on this client = local + broadcast; we read the local one)
const w1 = HUD.waitingFor({ key: "t-ux", who: [{ name: "Keren", userId: OWN.Keren }], reason: "High Speed", forUserIds: [game.user.id] });
await wait(30);
const pulse = tab()?.getAnimations?.().map((a) => ({ d: a.effect?.getTiming?.().duration, e: a.effect?.getTiming?.().easing })) ?? [];
ok("tab 1 name on plate", tabState()?.on && tabState().html === 'Waiting for <span class="pl">Keren</span> · High Speed', tabState());
ok("enter pulse 260 ms cubic-bezier(.2,.8,.2,1)", pulse.some((p) => p.d === 260 && /cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/.test(p.e)), pulse);
const hg = tab().querySelector(".hg"), cs = getComputedStyle(hg);
ok("blink: 1.2 s ease-in-out alternate infinite", cs.animationName === "dhud-wait-blink" && cs.animationDuration === "1.2s" && cs.animationTimingFunction === "ease-in-out" && cs.animationDirection === "alternate" && cs.animationIterationCount === "infinite", { n: cs.animationName, d: cs.animationDuration, f: cs.animationTimingFunction, dir: cs.animationDirection, it: cs.animationIterationCount });
const ops = []; for (let i = 0; i < 26; i++) { ops.push(+getComputedStyle(hg).opacity); await wait(100); }
ok("blink: opacity 1 ↔ .35", Math.min(...ops) < 0.4 && Math.max(...ops) > 0.95, { min: Math.min(...ops), max: Math.max(...ops) });
ok("glow kept", /rgba\(224, 165, 38, 0\.55\)/.test(cs.boxShadow), cs.boxShadow);
const mediaRule = [...document.querySelectorAll("style")].some((s) => /prefers-reduced-motion: reduce\)\s*\{\s*\.dhud-wait \.hg\s*\{\s*animation: none/.test(s.textContent));
ok("reduced motion rule present (blink off; pulse skipped in code)", mediaRule);
await shot("wait-1-keren");
w1.update({ who: [{ name: "Zarg", userId: OWN.Zarg }, { name: "Blanche", userId: OWN.Blanche }], reason: "Draconic Presence" });
await wait(60);
ok("tab 2 names on plate", tabState()?.html === 'Waiting for <span class="pl">Zarg</span>, <span class="pl">Blanche</span> · Draconic Presence', tabState());
await shot("wait-2-zarg-blanche");
w1.update({ who: ["Keren", "Zarg", "Blanche"], reason: "Reaction window" });
await wait(60);
ok("tab 3+ on plate with hover tip", tabState()?.html === 'Waiting for <span class="pl">3 players</span> · Reaction window' && tabState().tip === "Keren, Zarg, Blanche" && getComputedStyle(tab()).pointerEvents === "auto", tabState());
{ const t = tab(); t.querySelector(".tip").style.display = "block"; await shot("wait-3-players-hover"); t.querySelector(".tip").style.display = ""; }
w1.clear(); await wait(60);
ok("clear removes the tab", !tabState()?.on, tabState());
const w2 = HUD.waitingFor({ key: "t-gm", who: "gm", reason: "Hinder: Dragon Guard", forUserIds: [game.user.id] });
await wait(60);
ok("GM tab unchanged", tabState()?.html === "Waiting on the GM · Hinder: Dragon Guard", tabState());
await shot("wait-4-gm");
w2.clear(); await wait(60);
// routing: forUserIds send / un-send
sent.length = 0;
const w3 = HUD.waitingFor({ key: "t-route", who: [{ name: "Keren", userId: OWN.Keren }], reason: "x", forUserIds: [OWN.Hina, OWN.Zarg] });
w3.update({ forUserIds: [OWN.Hina] });
w3.clear();
ok("routing: sent to the two, then un-sent Zarg, then cleared Hina", JSON.stringify(sent.map((s) => [s.ids, !!s.msg.info])) === JSON.stringify([[[OWN.Hina, OWN.Zarg], true], [[OWN.Zarg], false], [[OWN.Hina], true], [[OWN.Hina], false]]), sent.map((s) => [s.ids, !!s.msg.info]));

// ════════ B. High Speed: the player answered, Keren's menu still open ════════
{
  const RMP = await import(`/modules/${NS}/scripts/battle-director/reaction-menu-player.js`);
  const RM = (await import(`/modules/${NS}/scripts/battle-director/reaction-menu.js`)).ReactionMenu;
  const h = { open: [], close: [], patch: [] };
  const ch = { onMenuOpen: (f) => (h.open.push(f), () => {}), onMenuClose: (f) => (h.close.push(f), () => {}), onMenuPatch: (f) => (h.patch.push(f), () => {}), emit: (m) => { h.emitted = m; } };
  const off = RMP.registerPlayerReactionMenuHandler(ch, () => false);
  const fire = async (arr, x) => { for (const f of arr) await f(x); };
  const hina = canvas.tokens.get(toks.Hina.id), keren = canvas.tokens.get(toks.Keren.id);
  // the GM's two broadcasts for the parallel conflict_start ask window: Hina's own menu, Keren's indicator
  // (the indicator spec as standalone-reactions buildIndicatorSpec writes it, reasonLabel = the one reaction offered)
  await fire(h.open, { kind: "reaction-menu", combatId: "t-hs", tokenUuid: toks.Hina.uuid, reactorActorUuid: actorOf("Hina").uuid, trigger: "conflict_start", label: "Start of Conflict", passLabel: "Pass",
    candidates: [{ rowKey: "r0", carrierUuid: "x.High", carrierName: "High Speed", carrierImg: "icons/svg/lightning.svg" }] });
  await fire(h.open, { kind: "reaction-indicator", combatId: "t-hs", tokenUuid: toks.Keren.uuid, reactorActorUuid: actorOf("Keren").uuid, label: "Blumairwen reacting…", trigger: "conflict_start", ownerUserId: OWN.Keren, triggerLabel: "Start of Conflict", reasonLabel: "High Speed" });
  await wait(400);
  ok("HS: own menu open → no tab yet", RM.hasAny() && !tabState()?.on, tabState());
  await shot("hs-1-own-menu-open");
  // the player passes (or uses High Speed): the menu despawns locally
  const pass = document.querySelector('[data-dhv="back"], .is-pass');
  if (pass) pass.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await wait(100);
  if (!pass) { RM.despawnAll(); await fire(h.close, { kind: "reaction-menu" }); }
  await wait(400);
  ok("HS: answered, Keren still open → 'Waiting for Keren · High Speed'", tabState()?.on && tabState().html === 'Waiting for <span class="pl">Keren</span> · High Speed', { tab: tabState(), clicked: !!pass, emitted: h.emitted?.body?.decision });
  await shot("hs-2-waiting-for-keren");
  await fire(h.close, { kind: "reaction-indicator", data: { tokenUuid: toks.Keren.uuid, combatId: "t-hs" } });
  await wait(100);
  ok("HS: Keren answered → tab clears", !tabState()?.on, tabState());
  try { off?.(); } catch { /* */ }
}

// ════════ C. Draconic Presence ════════
const View = await import(`/modules/${NS}/scripts/conflict-event/events/draconic-presence-view.js`);
const ev = FUCompanion.api.conflictEvents.get("draconic-presence");
const bd = FUCompanion.api.experimental.battleDirector;
const origRun = bd.isRunning, origActive = bd.getActiveDirector;
const RP = await import(`/modules/${NS}/scripts/battle-director/remote-pick.js`);
function makeRun(combatId) {
  const opens = [], closes = [], waiters = new Map();
  const channel = {
    awaitIntent(type, { fromUserId }) {
      let res, rej; const p = new Promise((a, b) => { res = a; rej = b; });
      p.abort = (r) => rej(new Error(String(r))); p.catch(() => {});
      waiters.set(fromUserId, { res, p });
      return p;
    },
    broadcastMenuOpen({ targetUserId, menuSpec }) { opens.push({ t: Math.round(performance.now() - t0), uid: targetUserId, spec: menuSpec }); },
    broadcastMenuClose(x) { closes.push(JSON.parse(JSON.stringify(x))); },
  };
  const director = { combatId, intentChannel: channel };
  bd.isRunning = () => true; bd.getActiveDirector = () => director;
  const answer = (uid, value) => { const w = waiters.get(uid); const spec = [...opens].reverse().find((o) => o.uid === uid)?.spec; w?.res({ body: { requestId: spec?.requestId, value } }); };
  return { opens, closes, waiters, director, answer };
}
const entries = () => ["Hina", "Keren", "Blanche", "Zarg"].map((n) => ({ actor: actorOf(n), token: canvas.tokens.get(toks[n].id) }));
const dpNames = (n) => actorOf(n).effects.filter((e) => e.flags?.[NS]?.draconicPresence).map((e) => e.name);
const ctxFor = (r) => ({ director: r.director, scene: sc, allCombatants: async () => entries(), combatants: async () => entries(), log: (m) => out.timeline.push(["log", m]) });
const layer = () => document.getElementById("fud-dp-bn");
const pipCls = () => Object.fromEntries([...document.querySelectorAll("#fud-dp-bn .bn-pip")].map((p) => [p.title, p.className.replace("bn-pip", "").trim() + (p.querySelector(".ans") ? ` [${p.querySelector(".ans").textContent}]` : "") + (p.querySelector(".st").textContent ? ` "${p.querySelector(".st").textContent}"` : "")]));
const cardCls = () => [...document.querySelectorAll("#fud-dp-bn .bn-card")].map((c) => c.className.replace("bn-card", "").trim());
const mp0 = { hp: actorOf("Zarg").system.props.max_hp };

// ── C1. player view (Hina's player), everyone at once ──
await sc.setFlag(NS, "draconicPresencePair", { combatId: "t-dp1", pair: ["taken", "accuracy"] });
{
  const r = makeRun("t-dp1");
  View._test.viewAs(OWN.Hina);
  simUser = OWN.Hina;
  const s0 = starts.length;
  const tStart = performance.now();
  const done = ev.onConflictStart(ctxFor(r));
  let tDone = 0; done.then(() => { tDone = performance.now() - t0; });
  await wait(60);
  ok("C1 all four asked at once (one remote pick per user)", r.opens.length === 4 && new Set(r.opens.map((o) => o.uid)).size === 4 && Math.max(...r.opens.map((o) => o.t)) - Math.min(...r.opens.map((o) => o.t)) < 150, r.opens.map((o) => [o.uid, o.t, o.spec.kind]));
  ok("C1 kind + spec", r.opens.every((o) => o.spec.kind === RP.REMOTE_PICK_KINDS.DRACONIC_PRESENCE && o.spec.plateWait === false && o.spec.dp?.st?.pair?.length === 2 && o.spec.dp.actorId), r.opens[0]?.spec);
  ok("C1 no growl at the start", soundsSince(s0).length === 0, soundsSince(s0));
  ok("C1 layer open", !!layer());
  // intro: mid-deal and settled
  await wait(840 - 60);
  { const st = document.createElement("style"); st.id = "freeze"; st.textContent = "#fud-dp-bn * { animation-play-state: paused !important; }"; document.head.append(st); await shot("dp-1a-intro-dealing"); st.remove(); }
  out.dealTiming = [...document.querySelectorAll("#fud-dp-bn .bn-card")].map((c) => { const a = c.getAnimations()[0]; const t = a?.effect?.getComputedTiming?.(); return t ? { delay: t.delay, dur: t.duration, ease: getComputedStyle(c).animationTimingFunction, name: a.animationName } : "done"; });
  ok("C1 cards dealt 420 ms, +120 ms stagger, cubic-bezier", JSON.stringify(out.dealTiming.map((x) => x.delay)) === "[700,820]" && out.dealTiming.every((x) => x.dur === 420 && /0\.2, 0\.8, 0\.2, 1/.test(x.ease)), out.dealTiming);
  // the player's own pick on this client (Rinri's responder): arm Hina's cards
  const mine = View.awaitBenedictionPick({ st: r.opens.find((o) => o.uid === OWN.Hina).spec.dp.st, actorId: actorOf("Hina").id, gm: false });
  mine.then((v) => r.answer(OWN.Hina, v));
  await wait(2600 - 840);
  await shot("dp-1b-intro-settled");
  const vig = getComputedStyle(document.querySelector("#fud-dp-bn .dp-vig"));
  ok("C1 vignette breathes 3.6 s after 1.2 s", vig.animationName === "fud-dpbn-breathe" && vig.animationDuration === "3.6s" && vig.animationDelay === "1.2s" && vig.animationDirection === "alternate", { n: vig.animationName, d: vig.animationDuration, dl: vig.animationDelay });
  const cr = document.querySelector("#fud-dp-bn .bn-card").getBoundingClientRect();
  ok("C1 card 184×270", Math.round(cr.width) === 184 && Math.round(cr.height) === 270, [cr.width, cr.height]);
  ok("C1 texts", document.querySelector("#fud-dp-bn .bn-title span").textContent === "Draconic Presence" && document.querySelector("#fud-dp-bn .bn-sub").textContent === "The dragon's presence weighs on you. Choose your burden…"
    && [...document.querySelectorAll("#fud-dp-bn .bn-card .nm")].map((e) => e.textContent).join("|") === "Laid Bare|Shaking Hands"
    && [...document.querySelectorAll("#fud-dp-bn .bn-card .tag")].every((e) => e.textContent === "Lasts this battle"), [...document.querySelectorAll("#fud-dp-bn .bn-card")].map((c) => c.textContent));
  ok("C1 Hina's cards clickable", cardCls().every((c) => /can/.test(c)), cardCls());
  // the others answer like the mockup: Blanche (Shaking Hands), Keren (Laid Bare), Zarg (Shaking Hands)
  const s1 = starts.length;
  r.answer(OWN.Blanche, "accuracy"); await wait(300);
  ok("C1 Blanche chosen: gold tick, choice hidden, check_ready", /ok/.test(pipCls().Blanche) && !/"/.test(pipCls().Blanche) && soundsSince(s1).join() === "check_ready", { pips: pipCls(), s: soundsSince(s1) });
  r.answer(OWN.Keren, "taken"); await wait(300);
  await shot("dp-2a-picking-two-chosen");
  r.answer(OWN.Zarg, "accuracy"); await wait(300);
  // Zarg's plate (simulated as this client for a moment): waits for Hina
  out.waitSends = sent.filter((s) => s.name === "FU_DIRECTOR_HUD_WAIT").map((s) => [s.ids, s.msg?.info ? HUD.waitText([s.msg.info]).html : null]);
  ok("C1 heroes who chose get 'Waiting for <still choosing> · Draconic Presence'", out.waitSends.some(([ids, h]) => ids.includes(OWN.Zarg) && h === 'Waiting for <span class="pl">Hina</span> · Draconic Presence')
    && out.waitSends.some(([ids, h]) => ids.includes(OWN.Blanche) && /Waiting for <span class="pl">3 players<\/span> · Draconic Presence/.test(h ?? "")), out.waitSends);
  ok("C1 Hina (still choosing) has no tab", !tabState()?.on, tabState());
  // Hina picks Laid Bare
  const card0 = document.querySelectorAll("#fud-dp-bn .bn-card")[0];
  card0.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await wait(110);
  ok("C1 pick: chosen pops (200 ms), other sinks .45 / 8 px (250 ms ease-in)", /sel/.test(cardCls()[0]) && /sunk/.test(cardCls()[1]) && card0.getAnimations().some((a) => a.effect.getTiming().duration === 200), { cards: cardCls(), anims: card0.getAnimations().map((a) => a.animationName) });
  await shot("dp-2b-picked");
  // reveal (applies first, then reveal)
  const tRevealWait = performance.now();
  for (let i = 0; i < 40 && !document.querySelector("#fud-dp-bn .bn-pip.rev"); i++) await wait(50);
  const tRev = performance.now();
  await wait(4 * 240 + 120);
  await shot("dp-3-reveal");
  ok("C1 reveal: every pip shows its burden", JSON.stringify(Object.values(pipCls()).map((c) => c.match(/"(.*)"/)?.[1])) === JSON.stringify(["Laid Bare", "Laid Bare", "Shaking Hands", "Shaking Hands"]), pipCls());
  const revealSounds = soundsSince(s1).filter((s) => s === "Darkness1").length;
  ok("C1 reveal: one Darkness1 per hero", revealSounds === 4, soundsSince(s1));
  const res = await done; await wait(0);
  out.revealHoldMs = Math.round(tDone - (layerMsgs.find((m) => m.op === "reveal")?.t ?? 0));
  ok("C1 event returns ~4×240 + 2800 + 400 ms after the reveal starts", Math.abs(out.revealHoldMs - (4 * 240 + 2800 + 400)) < 250, out.revealHoldMs);
  ok("C1 burdens applied (logic unchanged)", dpNames("Hina").join() === "Draconic Presence: Laid Bare" && dpNames("Keren").join() === "Draconic Presence: Laid Bare" && dpNames("Blanche").join() === "Draconic Presence: Shaking Hands" && dpNames("Zarg").join() === "Draconic Presence: Shaking Hands", ["Hina", "Keren", "Blanche", "Zarg"].map((n) => [n, dpNames(n)]));
  await wait(150);
  ok("C1 exit: cards flip away, layer fading", layer()?.classList.contains("is-out"), layer()?.className);
  await shot("dp-4-exit");
  await wait(1400);
  ok("C1 layer gone", !layer());
  ok("C1 layer messages", layerMsgs.map((m) => m.op).join() === "open,chosen,chosen,chosen,chosen,reveal,close", layerMsgs.map((m) => m.op));
  ok("C1 waiting tab cleared at the end", sent.filter((s) => s.name === "FU_DIRECTOR_HUD_WAIT").slice(-1)[0]?.msg?.info === null, sent.slice(-2));
  await ev.onConflictEnd(ctxFor(r));
  ok("C1 end: burdens stripped", ["Hina", "Keren", "Blanche", "Zarg"].every((n) => !dpNames(n).length));
}

// ── C2. GM view: Answer for an away player ──
await sc.setFlag(NS, "draconicPresencePair", { combatId: "t-dp2", pair: ["taken", "accuracy"] });
{
  layerMsgs.length = 0; sent.length = 0;
  const r = makeRun("t-dp2");
  View._test.viewAs(null);
  simUser = null;
  const done = ev.onConflictStart(ctxFor(r));
  await wait(2600);
  ok("C2 GM: cards disabled, Answer under every pip", cardCls().every((c) => /dis/.test(c)) && Object.values(pipCls()).every((c) => /\[Answer\]/.test(c)), { cards: cardCls(), pips: pipCls() });
  r.answer(OWN.Keren, "taken"); r.answer(OWN.Blanche, "accuracy"); r.answer(OWN.Zarg, "taken");
  await wait(400);
  await shot("dp-5-gm-answer-link");
  ok("C2 Answer only under Hina now", /\[Answer\]/.test(pipCls().Hina) && !/\[Answer\]/.test(pipCls().Keren), pipCls());
  document.querySelector('#fud-dp-bn .bn-pip[title="Hina"] .ans').dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await wait(100);
  ok("C2 Answer arms the cards for Hina", cardCls().every((c) => /can/.test(c)) && /\[Answering…\]/.test(pipCls().Hina) && /cur/.test(pipCls().Hina), { cards: cardCls(), pips: pipCls() });
  await shot("dp-6-gm-answering");
  document.querySelectorAll("#fud-dp-bn .bn-card")[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await wait(150);
  const closeHina = r.closes.find((c) => c.targetUserId === OWN.Hina);
  ok("C2 GM answer goes through the remote-pick race (player's menu closed, answeredBy GM)", closeHina?.data?.answeredBy === game.user.id && closeHina.kind === RP.REMOTE_PICK_KINDS.DRACONIC_PRESENCE, r.closes);
  await done;
  ok("C2 Hina got the GM's pick", dpNames("Hina").join() === "Draconic Presence: Shaking Hands", dpNames("Hina"));
  await wait(1500);
  await ev.onConflictEnd(ctxFor(r));
}

// ── C3. a user with two heroes: one, then the next; battle stop closes the layer ──
await sc.setFlag(NS, "draconicPresencePair", { combatId: "t-dp3", pair: ["hp", "dice"] });
{
  const r = makeRun("t-dp3");
  const saved = { ...OWN };
  OWN.Blanche = OWN.Hina;   // Rinri owns Hina and Blanche
  const done = ev.onConflictStart(ctxFor(r));
  await wait(100);
  ok("C3 three users asked at once, Rinri once", r.opens.length === 3 && r.opens.filter((o) => o.uid === OWN.Hina).length === 1, r.opens.map((o) => [o.uid, o.spec.dp.actorId]));
  const first = r.opens.find((o) => o.uid === OWN.Hina).spec.dp.actorId;
  r.answer(OWN.Hina, "hp");
  await wait(200);
  const again = r.opens.filter((o) => o.uid === OWN.Hina);
  ok("C3 then Rinri's second hero", again.length === 2 && again[1].spec.dp.actorId !== first, again.map((o) => o.spec.dp.actorId));
  ok("C3 card texts for hp/dice", [...document.querySelectorAll("#fud-dp-bn .bn-card .nm")].map((e) => e.textContent).join("|") === "Fading Heart|Dragon's Dread");
  // the battle stops mid-pick: the pickers end, nobody else is asked, the layer goes
  bd.isRunning = () => false;
  await Promise.race([done, wait(3000)]);
  await wait(1500);
  ok("C3 stop: event returns, no burdens, layer gone", ["Hina", "Keren", "Blanche", "Zarg"].every((n) => !dpNames(n).length) && !layer(), { layer: !!layer(), names: ["Hina", "Keren", "Blanche", "Zarg"].map((n) => dpNames(n)) });
  Object.assign(OWN, saved);
}

// ── C4. late join: a client that reloads mid-pick gets the layer back from the host ──
await sc.setFlag(NS, "draconicPresencePair", { combatId: "t-dp4", pair: ["guard", "mp"] });
{
  const r = makeRun("t-dp4");
  const done = ev.onConflictStart(ctxFor(r));
  await wait(400);
  const snap = View.host.snapshot();
  ok("C4 host snapshot for F5 re-offer", snap?.heroes?.length === 4 && snap.pair.map((b) => b.name).join("|") === "Cracked Guard|Drained Spirit", snap);
  // reduced motion fallbacks exist
  const css = document.getElementById("fud-dp-bn-style")?.textContent ?? "";
  ok("C4 reduced-motion block (fades only)", /prefers-reduced-motion: reduce/.test(css) && /\.bn-card\.is-deal \{ animation-name: fud-dpbn-fade; \}/.test(css) && /\.dp-vig\.on \{ animation: none; \}/.test(css));
  bd.isRunning = () => false;
  await Promise.race([done, wait(3000)]);
  await wait(1500);
}

// ── C5. the reveal's dark bursts on the hero tokens (visual pass, frozen mid-burst) ──
{
  View._test.viewAs(OWN.Hina);
  const st = { id: 't-dp5', pair: [{ id: 'taken', name: 'Laid Bare', text: 'You take 15% more damage.', ic: '⛨' }, { id: 'accuracy', name: 'Shaking Hands', text: 'Your Accuracy is reduced by 2.', ic: '✣' }],
    heroes: ['Hina', 'Keren', 'Blanche', 'Zarg'].map((n) => ({ actorId: actorOf(n).id, name: n, img: actorOf(n).img, tokenUuid: toks[n].uuid, ownerId: OWN[n] })), chosen: [] };
  View.openLayer(st, { now: true });
  await wait(300);
  const s5 = starts.length;
  const p5 = View.revealLayer('t-dp5', { [actorOf('Hina').id]: 'taken', [actorOf('Keren').id]: 'taken', [actorOf('Blanche').id]: 'accuracy', [actorOf('Zarg').id]: 'accuracy' });
  await wait(600);
  const bursts = [...document.querySelectorAll('#fud-dp-bn .g-burst')].map((b) => [parseInt(b.style.left), parseInt(b.style.top), getComputedStyle(b).borderTopColor]);
  const fz = document.createElement('style'); fz.textContent = '#fud-dp-bn * { animation-play-state: paused !important; }'; document.head.append(fz);
  await shot('dp-3b-reveal-bursts');
  fz.remove();
  out.bursts = bursts;
  const want = ['Hina', 'Keren', 'Blanche'].map((n) => { const m = canvas.tokens.get(toks[n].id).mesh.getBounds(); return [m.x + m.width / 2, m.y + m.height / 2]; });
  ok('C5 bursts on the hero tokens, #8e1c1c', bursts.length >= 2 && bursts.every(([x, y, c]) => c === 'rgb(142, 28, 28)' && want.some(([wx, wy]) => Math.hypot(wx - x, wy - y) < 20)), { bursts, want });
  await p5; await wait(1400);
  ok('C5 Darkness1 x4 at vol .2 (count)', soundsSince(s5).filter((x) => x === 'Darkness1').length === 4, soundsSince(s5));
  View._test.viewAs(null);
}

bd.isRunning = origRun; bd.getActiveDirector = origActive;
S.deciderUserIdForActor = origDecider;
sock.executeForUsers = origEFU; sock.executeForOthers = origEFO;
game.socket.emit = origEmit;
await sc.unsetFlag(NS, "draconicPresencePair");
out.passed = out.fails.length === 0;
return out;
