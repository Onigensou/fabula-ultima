// Hinder UX (approved mockup ux-batch-1213, tab "1. HINDER"): players' read-only copy of the GM's
// attribute picker + the Hinder hit visuals. Runner has one client (the GM), so:
//  (a) GM side: the real pickAttributePair({ spectate }) — capture what it broadcasts;
//  (b) player side: feed those exact messages to applyMirrorMessage(..., { force: true });
//  (c) visuals: hold the target's pops, apply Slow, play the land; check the beat + screenshots.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [], sent: [], sounds: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
const ow = console.warn, oe = console.error;
const grab = (a) => { const t = a.map((x) => String(x?.stack ?? x?.message ?? x)).join(" "); if (/HinderFx|AttributePairPicker|StatusPop|hinder-fx|attribute-pair/i.test(t)) out.errors.push(t.slice(0, 300)); };
console.warn = (...a) => { grab(a); ow.apply(console, a); };
console.error = (...a) => { grab(a); oe.apply(console, a); };
window.addEventListener("error", (e) => out.errors.push(String(e?.message ?? e)));
for (let i = 0; i < 240 && !FUCompanion?.api?.hinderFx; i++) await wait(250);
ok("hinderFx installed", !!FUCompanion?.api?.hinderFx);
if (game.paused) await game.togglePause(false, true);

// sounds by url (playSfx decodes -> AudioBufferSourceNode; map buffer -> url through decodeAudioData is opaque,
// so wrap fetch to learn which urls were requested and count source starts)
const t0 = performance.now();
const of = window.fetch; window.fetch = function (u, ...r) { const s = String(u?.url ?? u); if (/Sound\//.test(s)) out.sounds.push([Math.round(performance.now() - t0), decodeURIComponent(s.split("/Sound/")[1])]); return of.call(this, u, ...r); };
let starts = [];
const st = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { starts.push([Math.round(performance.now() - t0), Math.round((this.buffer?.duration ?? 0) * 1000)]); return st.apply(this, a); };

const sc = game.scenes.getName("FafnirCastle_Battlemap001") ?? game.scenes.getName("Training Ground");
await sc.view(); for (let i = 0; i < 80 && !canvas.ready; i++) await wait(250); await wait(1500);
out.scene = sc.name;
const sr = canvas.dimensions.sceneRect;
const POS = { Hina: [.714, .26, 1], "Dragon Guard": [.214, .32, -1] };
const toks = {};
for (const [n, [fx, fy, d]] of Object.entries(POS)) {
  const a = game.actors.getName(n); if (!a) { out.missing = [...(out.missing ?? []), n]; continue; }
  const td = (await a.getTokenDocument({ x: Math.round(sr.x + sr.width * fx - 55), y: Math.round(sr.y + sr.height * fy - 55), disposition: d, hidden: false, actorLink: d === 1, flags: { [NS]: { directorSpawned: true } } })).toObject();
  if (a.system.props.sprite_battle) td.texture.src = a.system.props.sprite_battle;
  const [doc] = await sc.createEmbeddedDocuments("Token", [td]);
  toks[n] = doc;
}
await wait(2000);
{ const c = document.createElement("style"); c.textContent = "#notifications,#interface,#sidebar,#ui-left,#ui-right,#players,#hotbar{display:none!important}"; document.head.append(c); }
canvas.animatePan({ x: sr.x + sr.width / 2, y: sr.y + sr.height / 2, scale: Math.min(innerWidth / sr.width, innerHeight / sr.height), duration: 0 }); await wait(800);

// ── (a) GM side: what the real picker broadcasts ──
const sock = socketlib.registerModule(NS);
const oefo = sock.executeForOthers.bind(sock);
sock.executeForOthers = (name, msg) => { out.sent.push({ name, msg: JSON.parse(JSON.stringify(msg ?? null)) }); return Promise.resolve(); };
const AP = await import(`/modules/${NS}/scripts/battle-director/attribute-pair-picker.js`);
const p = AP.pickAttributePair({ titleText: "Hinder Dragon Guard: configure the Check", subtitle: "Pick the attribute pair.", defaults: { A1: "DEX", A2: "INS" }, includeDL: true, defaultDL: 10, combatId: "t-hinder", spectate: { action: "Hinder", heroName: "Hina", targetName: "Dragon Guard" } });
await wait(400);
const gmRoot = document.getElementById("fud-attribute-pair-picker-root");
const click = (sel) => gmRoot.querySelector(sel)?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
click('[data-fud-row="1"][data-fud-attr="MIG"]'); await wait(50);
click('[data-fud-row="1"][data-fud-attr="DEX"]'); await wait(50);
click('[data-fud-row="2"][data-fud-attr="WLP"]'); await wait(50);
click('[data-fud-row="2"][data-fud-attr="INS"]'); await wait(50);
click('[data-fud-action="confirm"]');
const res = await p;
await wait(300);
const mirrorMsgs = out.sent.filter((s) => s.name === "FU_DIRECTOR_ATTR_PAIR_MIRROR").map((s) => s.msg);
const waitMsgs = out.sent.filter((s) => s.name !== "FU_DIRECTOR_ATTR_PAIR_MIRROR");
ok("picker result unchanged", res.ok && res.A1 === "DEX" && res.A2 === "INS" && res.dl === 10, res);
ok("broadcast: open, 4 sels, locked", mirrorMsgs.map((m) => m.op).join(",") === "open,sel,sel,sel,sel,locked", mirrorMsgs.map((m) => m.op));
ok("open carries hero/target/defaults", mirrorMsgs[0]?.heroName === "Hina" && mirrorMsgs[0]?.targetName === "Dragon Guard" && mirrorMsgs[0]?.defaults?.A1 === "DEX" && mirrorMsgs[0]?.dl === 10, mirrorMsgs[0]);
ok("waiting tab published then cleared", waitMsgs.length === 2 && waitMsgs[0].msg?.info?.label === "Hinder: Dragon Guard" && waitMsgs[1].msg?.info === null, waitMsgs);
// cancel path
out.sent.length = 0;
const p2 = AP.pickAttributePair({ titleText: "x", defaults: { A1: "DEX", A2: "INS" }, includeDL: true, combatId: "t-hinder2", spectate: { action: "Hinder", heroName: "Hina", targetName: "Dragon Guard" } });
await wait(300);
document.getElementById("fud-attribute-pair-picker-root")?.querySelector('[data-fud-action="cancel"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
await p2; await wait(300);
ok("cancel broadcasts close", out.sent.filter((s) => s.name === "FU_DIRECTOR_ATTR_PAIR_MIRROR").map((s) => s.msg.op).join(",") === "open,close", out.sent.map((s) => s.msg?.op ?? s.msg?.info));
// a picker WITHOUT spectate sends nothing (Break Free / status checks)
out.sent.length = 0;
const p3 = AP.pickAttributePair({ titleText: "y", defaults: { A1: "MIG", A2: "WLP" }, combatId: "t-plain" });
await wait(200); document.getElementById("fud-attribute-pair-picker-root")?.querySelector('[data-fud-action="cancel"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
await p3; await wait(250);
ok("no spectate = no broadcast", out.sent.length === 0, out.sent);
sock.executeForOthers = oefo;

// ── (b) player side: replay the GM's messages into the mirror ──
const M = (m) => AP.applyMirrorMessage(m, { force: true });
const txt = (s) => document.querySelector(`#fud-attribute-pair-mirror-root ${s}`)?.textContent?.trim();
const selOf = () => [...document.querySelectorAll("#fud-attribute-pair-mirror-root .fud-app-attr-btn.is-selected")].map((b) => b.dataset.fudRow + b.dataset.fudAttr).join(",");
M(mirrorMsgs[0]); await wait(450);
const mr = document.getElementById("fud-attribute-pair-mirror-root");
ok("mirror open texts", txt(".fud-app-tag") === "GM IS CHOOSING THE CHECK" && txt(".fud-app-title") === "Hinder Dragon Guard: the GM is choosing"
  && txt(".fud-app-hint") === "The GM picks the two attributes that fit how Hina described the Hinder." && txt(".mirror-foot") === "GM choosing…"
  && !mr.querySelector(".fud-app-btn"), { tag: txt(".fud-app-tag"), title: txt(".fud-app-title"), hint: txt(".fud-app-hint"), foot: txt(".mirror-foot") });
const r = mr.querySelector(".fud-app-card").getBoundingClientRect();
ok("mirror centred", Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2 && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 2, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
ok("mirror read-only", getComputedStyle(mr.querySelector(".fud-app-attr-btn")).pointerEvents === "none" && getComputedStyle(mr.querySelector(".fud-app-dl-input")).pointerEvents === "none");
await __runnerShot("hinder-mirror-open");
const s0 = starts.length;
M(mirrorMsgs[1]); await wait(120);
ok("sel echo MIG/INS", selOf() === "1MIG,2INS", selOf());
await __runnerShot("hinder-mirror-echo");
M(mirrorMsgs[1]); await wait(60);
for (const m of mirrorMsgs.slice(2, 5)) { M(m); await wait(120); }
ok("sel echo ends DEX/INS", selOf() === "1DEX,2INS", selOf());
out.tickStarts = starts.length - s0;
ok("one tick per change (dup ignored)", starts.length - s0 === 4, starts.slice(s0));
const s1 = starts.length;
M(mirrorMsgs[5]); await wait(250);
ok("locked texts", txt(".fud-app-tag") === "THE GM CHOSE" && txt(".fud-app-title") === "Hinder Dragon Guard: DEX + INS" && txt(".fud-app-hint") === "Difficulty Level 10"
  && txt(".mirror-foot") === "Rolling the check…" && mr.classList.contains("is-locked") && mr.querySelector(".mirror-foot.ok"), { tag: txt(".fud-app-tag"), title: txt(".fud-app-title"), hint: txt(".fud-app-hint"), foot: txt(".mirror-foot"), cls: mr.className });
ok("check_ready played", starts.length - s1 === 1, starts.slice(s1));
await __runnerShot("hinder-mirror-locked");
await wait(700);
ok("resolving after 900ms", mr.classList.contains("is-resolving"), mr.className);
await wait(400);
ok("mirror gone", !document.getElementById("fud-attribute-pair-mirror-root"));
M({ ...mirrorMsgs[0], id: "c1" }); await wait(300); M({ op: "close", id: "c1" }); await wait(350);
ok("close removes", !document.getElementById("fud-attribute-pair-mirror-root"));
ok("GM ignores without force", AP.applyMirrorMessage(mirrorMsgs[0]) === null && !document.getElementById("fud-attribute-pair-mirror-root"));

// ── (c) visuals ──
await sc.setFlag(NS, "directorState", { dCombat: { started: true, ended: false, combatants: [{ id: "x" }] } }); await wait(500);
{ const BF = await import(`/modules/${NS}/scripts/battle-director/battle-focus.js`); ok("battle active (status pops in battle style)", BF.battleActive()); }
const VFX = await import(`/modules/${NS}/scripts/battle-director/director-vfx.js`); await VFX.preloadDirectorSfx();
const HF = FUCompanion.api.hinderFx;
const guard = toks["Dragon Guard"], hina = toks.Hina;
const ga = guard.actor;
const pops = () => document.querySelectorAll("#fu-status-pop-root .fu-spop").length;
const addStatus = async (name) => {
  const sid = name.toLowerCase();
  if (CONFIG.statusEffects.some((s) => s.id === sid)) return ga.toggleStatusEffect(sid, { active: true });
  return ga.createEmbeddedDocuments("ActiveEffect", [{ name, img: "icons/svg/downgrade.svg", statuses: [sid], system: {}, flags: { [NS]: { tags: ["debuff"] } } }]);
};
out.statusIds = CONFIG.statusEffects.map((s) => s.id).slice(0, 40);
// timeline: when each piece / pop / sound appears, from the land call
let tl = 0; const seen = [];
const mo = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { const c = n.className || n.id; if (/fud-hfx|fu-spop/.test(c)) seen.push([Math.round(performance.now() - tl), String(c)]); } });
mo.observe(document.body, { childList: true, subtree: true });
const shakeSeen = []; const mo2 = new MutationObserver(() => { if (canvas.app.view.classList.contains("fud-hfx-shake") && !shakeSeen.length) shakeSeen.push(Math.round(performance.now() - tl)); });
mo2.observe(canvas.app.view, { attributes: true, attributeFilter: ["class"] });
async function round(status, shots) {
  HF.holdHinderPopsLocal({ targetTokenUuid: guard.uuid });
  await addStatus(status); await wait(600);
  const heldOk = pops() === 0;
  seen.length = 0; shakeSeen.length = 0;
  const s0 = starts.length; tl = performance.now();
  const land = HF.playHinderLandLocal({ casterTokenUuid: hina.uuid, targetTokenUuid: guard.uuid });
  if (shots) {
    await wait(200); await __runnerShot("hinder-fx-1-hand");
    const pl = (s) => { const e = document.querySelector(`#fud-hinder-fx-root ${s}`); return e ? [parseInt(e.style.left), parseInt(e.style.top)] : null; };
    out.handPos = pl(".fud-hfx-hand");
  }
  const lr = await land;
  const popText = document.querySelector("#fu-status-pop-root .fu-spop")?.textContent?.trim();
  await wait(2200);
  const t = { heldOk, popped: lr.popped, popText, seen: [...seen], shake: [...shakeSeen], cues: starts.slice(s0).map(([a, d]) => [Math.round(a - (tl - t0)), d]) };
  return t;
}
const r1 = await round("Slow", false);
out.r1 = r1;
const at = (re) => r1.seen.find(([, c]) => re.test(c))?.[0];
ok("pop held while the player picks", r1.heldOk);
ok("hand at 0", at(/fud-hfx-hand/) <= 60, r1.seen);
ok("chain at 500", Math.abs(at(/fud-hfx-chain/) - 500) <= 60, r1.seen);
ok("burst at 1050", Math.abs(at(/fud-hfx-burst/) - 1050) <= 60, r1.seen);
ok("shake at 1050", Math.abs((r1.shake[0] ?? -1e9) - 1050) <= 60, r1.shake);
ok("+Slow pops at 1350", Math.abs(at(/fu-spop/) - 1350) <= 80 && /\+Slow/i.test(r1.popText ?? ""), { seen: r1.seen, popText: r1.popText });
ok("3 cues at 0 / 1050 / 1350", r1.cues.length === 3 && Math.abs(r1.cues[1][0] - 1050) <= 80 && Math.abs(r1.cues[2][0] - 1350) <= 80, r1.cues);
ok("overlay cleaned up", !document.querySelector("#fud-hinder-fx-root > div"));
// screenshot pass (screenshots are slow: timing is read from r1 above)
await ga.deleteEmbeddedDocuments("ActiveEffect", ga.effects.filter((e) => /slow/i.test(e.name)).map((e) => e.id)); await wait(800);
// freeze each beat for the shot: pause CSS animations at the moment
const freezeShot = async (name, ms) => {
  HF.holdHinderPopsLocal({ targetTokenUuid: guard.uuid });
  await addStatus("Slow"); await wait(500);
  const p = HF.playHinderLandLocal({ casterTokenUuid: hina.uuid, targetTokenUuid: guard.uuid });
  await wait(ms);
  const st = document.createElement("style"); st.textContent = "#fud-hinder-fx-root *, .fu-spop, .fud-hfx-shake { animation-play-state: paused !important; }"; document.head.append(st);
  await __runnerShot(name);
  st.remove(); await p; await wait(2200);
  await ga.deleteEmbeddedDocuments("ActiveEffect", ga.effects.filter((e) => /slow/i.test(e.name)).map((e) => e.id)); await wait(800);
};
await freezeShot("hinder-fx-1-hand", 250);
await freezeShot("hinder-fx-2-chain", 850);
await freezeShot("hinder-fx-3-burst", 1180);
await freezeShot("hinder-fx-4-pop", 1650);
out.tokenRects = Object.fromEntries(Object.entries(toks).map(([n, d]) => { const t = canvas.tokens.get(d.id); const b = t.mesh.getBounds(); return [n, [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]]; }));
// lapse: a hold with no land lets the pop out on its own
const SP = await import(`/modules/${NS}/scripts/battle-director/status-pop.js`);
SP.holdPops(guard.id, 1000);
await addStatus("Weak");
const weakPops = () => [...document.querySelectorAll("#fu-status-pop-root .fu-spop")].filter((e) => /\+Weak/.test(e.textContent)).length;
await wait(300); const held = weakPops(); await wait(1200);
ok("hold lapses and pops", held === 0 && weakPops() >= 1, { held, after: weakPops() });
ok("no shake left on the board", !canvas.app.view.classList.contains("fud-hfx-shake") && !document.getElementById("fud-hinder-fx-root")?.classList.contains("fud-hfx-shake"));
mo.disconnect(); mo2.disconnect();
await sc.unsetFlag(NS, "directorState");
out.passed = out.fails.length === 0;
return out;
