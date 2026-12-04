// ═════════ Symbolist page: the held marks (port source for brand-mark.js), the glyph wall, Zarg's plate + the picker flow
const ORCB = ACT.orcB;
const CHOICE = { forbiddance: { title: "Choose the forbidden action", opts: [["Attack", "⚔️"], ["Guard", "🛡️"], ["Objective", "❗"], ["Spell", "📕"], ["Skill", "💥"]] },
  metamorphosis: { title: "Choose a Species", opts: [["Beast", "🐾"], ["Construct", "⚙️"], ["Demon", "😈"], ["Elemental", "🌀"], ["Monster", "🦴"], ["Plant", "🌿"], ["Undead", "💀"]] },
  flux: { title: "Choose a status", opts: [["Dazed", "💫"], ["Shaken", "😨"], ["Slow", "🐌"], ["Weak", "🥀"]] } };
for (const k of ["elements", "protection", "weakness"]) CHOICE[k] = { title: "Choose a damage type", opts: [["Air", "🍃"], ["Bolt", "⚡"], ["Dark", "🌑"], ["Earth", "🪨"], ["Fire", "🔥"], ["Ice", "❄️"], ["Light", "✨"], ["Poison", "☠️"]] };
const chipOf = (k, v) => (CHOICE[k] ? (CHOICE[k].opts.find((o) => o[0] === v) || CHOICE[k].opts[0])[1] : null);
// what each symbol does, short (the game shows the item's own text on this card)
const SYM_NOTE = { truth: "Attacks and offensive spells that target the bearer gain +2 to their Check. Studying or finding them gains +2 too.", forbiddance: "Choose an action. Whenever the bearer takes it, they first lose 20 HP and 20 MP (your level: 48).",
  metamorphosis: "Choose a Species. Skills and effects treat the bearer as that Species. Not for player characters.", rebirth: "About to drop to 0 HP, the bearer may destroy this symbol to stay at 1 HP.",
  binding: "The bearer's dice can't rise above their base size.", creation: "In a conflict, the bearer may destroy this symbol to pay no IP.", despair: "In a conflict, the bearer recovers half the HP and MP.", destiny: "After the bearer's Check, spend 1 FP to make them reroll both dice.",
  elements: "Choose a type. Pay MP equal to a third of the bearer's damage to change it to that type.", enmity: "While the bearer is in Crisis, their enemies must target them.", flux: "Choose a status: the bearer gains immunity to it, or loses it.", growth: "The bearer's \"up to three\" spells reach a fourth creature.",
  prosperity: "+100 zenit when the bearer invokes a Trait or Bond.", protection: "Choose a type: the bearer Resists it.", rebellion: "With a Villain present, the bearer's doubles on Opposed Checks are critical.", revenge: "A creature in Crisis that hits the bearer recovers 5 HP and 5 MP.",
  sacrifice: "When the bearer is hurt, you may destroy this symbol and take the damage instead.", sorcery: "Spells that target the bearer cost 5 less MP (at least 5).", weakness: "Choose a type: the bearer takes 5 extra damage from it." };

// ── held marks: a DOM badge over the drawn head, following the body every frame, breathing; hidden while an action animation
// plays (the game's brand-mark etiquette). HELD = every number (the review entry's sliders write it).
const HELD = { orbit: 1, size: 17, chipSize: 38, rx: 42, pad: 60, cy: 50, tilt: 22, slant: -8, period: 6000, depth: 14, dim: 22, second: 0, gap: 6, bob: 4, glow: .7, breathe: 2600, plate: 1, chip: 1 };
const BASE = {}, LIVE = {};              // actor id → { k, v }: the table's state, and the one shown during a play
const MARK_EL = {}; let MARKS_HID = false;
function symMark(t, k, v) { LIVE[t.id] = { k, v: v || (CHOICE[k] && CHOICE[k].opts[0][0]) }; }
function symUnmark(t) { delete LIVE[t.id]; }
function symMarkPulse() {}
function marksReset() { for (const k of Object.keys(LIVE)) delete LIVE[k]; Object.assign(LIVE, JSON.parse(JSON.stringify(BASE))); }
function marksHide(h) { MARKS_HID = h; for (const e of Object.values(MARK_EL)) e.classList.toggle("is-hid", h); }
// One orb on a tilted ring round the body. The ring is measured on the drawn body (h, w), so it follows depth scale,
// slides and poses. Near half = just in front of the bearer's own sprite in the depth sort, far half = just behind it:
// the silhouette covers it, and a battler standing nearer covers both. (Game: canvas layers a hair before / after the mesh.)
const MARK_W = {};
function orbitAt(a, s, n) {
  const h = hgt(a), rw = wid(a), w = MARK_W[a.id] = MARK_W[a.id] == null ? rw : MARK_W[a.id] + (rw - MARK_W[a.id]) * .06;   // a pose change eases the ring
  let ph0 = 0; for (const ch of a.id) ph0 = (ph0 * 31 + ch.charCodeAt(0)) % 997;
  const th = performance.now() / HELD.period * Math.PI * 2 + ph0 / 997 * Math.PI * 2 + n * Math.PI;
  const rx = w * HELD.rx / 100 + s * HELD.pad / 100, ry = rx * HELD.tilt / 100, ux = Math.cos(th) * rx, uy = Math.sin(th) * ry, sl = HELD.slant * Math.PI / 180;
  const z = Math.sin(th);   // 1 = nearest the camera, -1 = farthest
  return { x: OX(a) + ux * Math.cos(sl) - uy * Math.sin(sl), y: OY(a) - (a.lift || 0) - h * HELD.cy / 100 + ux * Math.sin(sl) + uy * Math.cos(sl), z };
}
function markOne(key, a, m, n) {
  let e = MARK_EL[key];
  if (!m || a.on === false) { if (e) { e.remove(); delete MARK_EL[key]; } return; }
  if (!e) { e = document.createElement("div"); e.className = "symmark" + (MARKS_HID ? " is-hid" : ""); e.innerHTML = `<span class="pl"></span><img alt=""><span class="ch"></span>`; $("factors").appendChild(e); MARK_EL[key] = e; }
  if (!e.isConnected) $("factors").appendChild(e);   // a play start clears the layer
  const sig = m.k + "|" + (m.v || ""); if (e.dataset.sig !== sig) { e.dataset.sig = sig; e.querySelector("img").src = M.sprites["sym_" + m.k]; e.style.setProperty("--rgb", symRgb(m.k)); e.querySelector(".ch").textContent = chipOf(m.k, m.v) || ""; e.classList.remove("in"); void e.offsetWidth; e.classList.add("in"); }
  const h = hgt(a); let s = h * HELD.size / 100, p, zi = 4400, br = 1;
  if (HELD.orbit) { p = orbitAt(a, s, n); s *= 1 + p.z * HELD.depth / 100; br = 1 - Math.max(0, -p.z) * HELD.dim / 100; zi = (parseInt(a.el.style.zIndex) || 0) + (p.z >= 0 ? 1 : -1); e.dataset.side = p.z >= 0 ? "front" : "back"; }
  else p = { x: OX(a), y: OY(a) - (a.lift || 0) - h - s / 2 - HELD.gap * a.s - Math.sin(performance.now() / HELD.breathe * Math.PI * 2 + a.x) * HELD.bob * a.s };
  Object.assign(e.style, { left: p.x + "px", top: p.y + "px", width: s + "px", height: s + "px", zIndex: zi, filter: br < 1 ? `brightness(${br.toFixed(3)})` : "" });
  e.style.setProperty("--gl", HELD.glow); e.style.setProperty("--fs", (s * HELD.chipSize / 100) + "px"); e.classList.toggle("noplate", !HELD.plate); e.querySelector(".ch").style.display = HELD.chip && chipOf(m.k, m.v) ? "" : "none";
}
function markTick() {
  for (const a of Object.values(ACT)) { const m = LIVE[a.id]; markOne(a.id, a, m, 0); markOne(a.id + "+2", a, m && HELD.orbit && HELD.second && a.id === "zarg" ? { k: "protection", v: "Fire" } : null, 1); }
  requestAnimationFrame(markTick);
}
if (PAGE_ROUND === 1) def("held_marks", { boss: "held", page: true, changes: [{ id: "orbit", re: "Make it smaller, and instead of overhead have the orb orbit around the actor sprite, aware of front and back, hidden when it passes behind", text: "Orb size 26% → 17% of the body's height (the game now: 36%). It circles the bearer once every 6 s: in front of the sprite on the near half, covered by the sprite on the far half, a little larger near and a little smaller and darker far. Glyph always faces you. \"Where\" switches to what the game shows now. New: \"Second symbol on Zarg\" previews two symbols on one bearer, opposite each other (the game now shows only one)." }], name: "Held marks", icon: "truth", tag: "Loop · as long as the symbol lasts",
  intro: "The painted glyph circles its bearer as a small orb and passes behind the sprite. If the symbol had a choice, a chip shows it (here Forbiddance: Attack; Metamorphosis: Undead; Protection: Fire). Shown on two enemies and three allies at once, so you can judge clutter and overlaps.",
  rules: "It follows the effect by itself, survives F5, and hides while an action animation plays.",
  tune: [TO("where", "Where", ["Orbiting (new)", "Overhead, as in the game now (36%)"], 0), T("size", "Orb size (% of body height)", 17, 8, 40, 1), T("period", "Time per lap (ms)", 6000, 2000, 14000, 250), T("rx", "Ring reach (% of sprite width, from the centre)", 42, 15, 90, 1), T("pad", "Extra reach (% of the orb)", 60, 0, 150, 5), T("cy", "Ring height on the body (%)", 50, 5, 100, 1), T("tilt", "Ring tilt (0 = edge-on line)", 22, 0, 60, 1), T("slant", "Ring slant (degrees)", -8, -35, 35, 1), T("depth", "Near / far size change (%)", 14, 0, 40, 1), T("dim", "Darker when behind (%)", 22, 0, 60, 1), T("chipSize", "Chip size (% of the orb)", 38, 20, 70, 1), T("glow", "Glow strength", .7, 0, 1, .05), TO("plate", "Ink disc behind it", ["Off", "On"], 1), TO("chip", "Choice chip", ["Off", "On"], 1), TO("second", "Second symbol on Zarg (Rune Bearer)", ["Off", "On"], 0), T("look", "Look time per play (ms)", 14000, 3000, 30000, 500)],
  beats: [{ name: "Hold", note: "no animation plays", run: async (C) => { symMark(ACT.orc, "forbiddance", "Attack"); symMark(ORCB, "metamorphosis", "Undead"); symMark(ACT.blanche, "rebirth"); symMark(ACT.hina, "protection", "Fire"); symMark(ACT.zarg, "truth");
    const old = tv(C, "where"); Object.assign(HELD, { orbit: old ? 0 : 1, size: old ? 36 : tv(C, "size"), chipSize: old ? 34 : tv(C, "chipSize"), rx: tv(C, "rx"), pad: tv(C, "pad"), cy: tv(C, "cy"), tilt: tv(C, "tilt"), slant: tv(C, "slant"), period: tv(C, "period"), depth: tv(C, "depth"), dim: tv(C, "dim"), second: tv(C, "second"), glow: tv(C, "glow"), plate: tv(C, "plate"), chip: tv(C, "chip") }); await wait(tv(C, "look")); } }] });
if (PAGE_ROUND === 1) def("glyph_wall", { status: "approved", boss: "held", page: true, name: "The 19 glyphs", icon: "sorcery", tag: "Every symbol, painted on",
  intro: "All 19 glyphs painted at once, then held. Pause and pin a comment on any glyph you want redrawn or recoloured.",
  rules: "Elements, Protection and Weakness will take the chosen damage type's colour in round 2. The names are this page's labels; the game shows none.",
  tune: [T("size", "Glyph size (px)", 250, 140, 340, 2), T("stag", "Stagger (ms)", 70, 0, 250, 5), T("hold", "Hold (ms)", 9000, 2000, 20000, 500)],
  beats: [{ name: "Paint them all", run: async (C) => { const cols = 7, s = tv(C, "size"); const box = document.createElement("div"); box.className = "glyphwall"; OVL.appendChild(box);
    SYM_KEYS.forEach((k, i) => { const x = W / 2 + ((i % 7) - 3) * 226 - 0, y = 128 + Math.floor(i / cols) * 244; setTimeout(() => { if (FAST || !box.isConnected) return; const c = M.clips["px_sym_draw_" + k + "_front"]; if (c) pxfxScreen("sym_draw_" + k, { x, y }, s * 1.02, box);
        setTimeout(() => { if (!box.isConnected) return; const im = document.createElement("div"); im.className = "gw"; im.style.left = x + "px"; im.style.top = y + "px"; im.style.setProperty("--rgb", symRgb(k)); im.innerHTML = `<img src="${M.sprites["sym_" + k]}" style="width:${s * .98 * 62 / 120}px" alt=""><b>${k[0].toUpperCase() + k.slice(1)}</b>`; box.appendChild(im); }, 1180 / SPEED); }, i * tv(C, "stag") / SPEED); });
    await wait(tv(C, "stag") * 19 + 1600 + tv(C, "hold")); box.remove(); } }] });
// a clip on the screen layer (page only)
function pxfxScreen(key, pt, h, parent) { for (const L of ["front"]) { const c = M.clips["px_" + key + "_" + L]; if (!c) continue; const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = c.src; Object.assign(v.style, { position: "absolute", left: (pt.x - h / 2) + "px", top: (pt.y - h / 2) + "px", width: h + "px", height: h + "px", mixBlendMode: L === "light" ? "plus-lighter" : "" }); parent.appendChild(v); v.playbackRate = SPEED; v.play().catch(() => {});
  if (L === "front") setTimeout(() => v.remove(), 1250 / SPEED); else v.onended = () => v.remove(); } }

// ── Zarg's plate: refresh the replica's numbers, swap its weapon badge for the symbols' shelf item
Object.assign(PCS.zarg, { hp: 123, hpm: 123, mp: 128, mpm: 128, ip: 7, ipm: 14, lv: 48 }); WIELD = "zarg";
const CAP = 3, LEARNED = ["truth", "metamorphosis", "forbiddance", "rebirth"];
function hudForm() { const h = HUD[WIELD]; if (!h) return; const shelf = h.q(".dhud-shelf"), mine = Object.entries(BASE); shelf.classList.remove("is-empty");
  shelf.innerHTML = `<div class="dhud-ritem symshelf" role="button" title="My symbols"><span class="symstack">${[0, 1, 2].map((i) => mine[i] ? `<img src="${M.sprites["sym_" + mine[i][1].k]}" alt="">` : `<i></i>`).join("")}</span><div><div class="dhud-rn">Symbols</div><div class="dhud-rv">${mine.length} / ${CAP}</div></div></div>`;
  shelf.querySelector(".symshelf").onclick = () => flowMine(); }
// the plate as drawer-views' host (the game's plateHostFor)
const DOCK = {
  get unit() { return HUD.zarg.el; }, get pcard() { return HUD.zarg.q(".dhud-pcard"); },
  mount(v) { HUD.zarg.q(".dhud-dbody").replaceChildren(v); this.unit.classList.add("is-open"); },
  setCrumb(t) { HUD.zarg.q(".face-tab").textContent = t || "Turn Action"; }, pushCrumb(t) { this.setCrumb(t); },
  setCard(e) { setPlateCard(DOCK, e); },
  close() { this.unit.classList.remove("is-open"); setPlateCard(DOCK, null); this.setCrumb(null); setTimeout(() => { if (!this.unit.classList.contains("is-open")) HUD.zarg.q(".dhud-dbody").replaceChildren(); }, 320); },
};
let FLOW = 0, PICK = null;
const who = (id) => (ACT[id].kind === "party" ? PCS[id].name : id === "orc" ? "Dire Orc A" : "Dire Orc B");
const markLabel = (id, m) => `${symName(m.k)}${m.v ? ` (${m.v})` : ""} · ${who(id)}`;
async function ask(o) { const my = ++FLOW; if (PICK) PICK.cleanup(); PICK = pickDocked(DOCK, o); const v = await PICK.promise; return my === FLOW ? v : undefined; }
const glyphRow = (k, ex = {}) => ({ primary: symName(k), imageUrl: M.sprites["sym_" + k], badges: [{ text: "1 IP" }], secondary: "2 IP, Deep Pockets −1 • One creature", cardHtml: `<p>${SYM_NOTE[k]}</p>`, value: k, ...ex });
const trace = (t) => { const l = $("flowlog"); if (!l) return; const d = document.createElement("div"); d.textContent = t; l.prepend(d); while (l.children.length > 5) l.lastChild.remove(); };
async function destroyStep(n, why) {
  const ids = Object.keys(BASE); const r = await ask({ title: why ? "Symbol limit" : "My symbols", subtitle: why || "Destroy any of your symbols. No action needed.", multiSelect: true, maxSelect: why ? n : 0, confirmLabel: "Destroy",
    groups: [{ items: ids.map((id) => ({ primary: markLabel(id, BASE[id]), imageUrl: M.sprites["sym_" + BASE[id].k], cardHtml: `<p>${SYM_NOTE[BASE[id].k]}</p>`, secondary: who(id), value: id })) }] });
  return r; }
async function flowMine() { if (!Object.keys(BASE).length) { trace("No active symbols."); return; } const r = await destroyStep(0, null); DOCK.close(); if (!r || !r.length) return; await breakMarks(r); trace("Destroyed " + r.length + " symbol" + (r.length > 1 ? "s" : "") + " (no action)."); }
async function breakMarks(ids) { const rid = RUN; for (const id of ids) { const m = BASE[id]; delete BASE[id]; delete LIVE[id]; symGlyph("break", m.k, symChest(ACT[id]), ACT[id], 84); } sfx("crack", .35); hudForm(); await new Promise((r) => setTimeout(r, 900)); }
// the whole Symbolism flow, as the player will click it
async function flowSymbolism() {
  resetStage(); const all = $("allsym").checked, keys = all ? SYM_KEYS : LEARNED;
  for (;;) {
    const k = await ask({ title: "Symbolism", groups: [{ label: "", items: keys.map((x) => glyphRow(x)) }], cancelLabel: "Back" }); if (k == null) { if (k === null) DOCK.close(); return; }
    let v = null;
    if (CHOICE[k]) { v = await ask({ title: CHOICE[k].title, contextCard: { name: symName(k), img: M.sprites["sym_" + k], body: SYM_NOTE[k] }, groups: [{ items: CHOICE[k].opts.map(([n, e]) => ({ primary: n, fallbackIcon: e, value: n })) }] }); if (v === undefined) return; if (v === null) continue; }
    const npc = k === "metamorphosis";
    const how = await ask({ title: "Apply to", contextCard: { name: symName(k), img: M.sprites["sym_" + k], body: SYM_NOTE[k] }, groups: [{ items: [
      { primary: "Yourself", fallbackIcon: "🙂", secondary: "Zarg bears it.", value: "self", disabled: npc, stamp: npc ? "Not for player characters." : "" },
      { primary: "An ally", fallbackIcon: "🤝", secondary: "One ally you can see.", value: "ally", disabled: npc, stamp: npc ? "Not for player characters." : "" },
      { primary: "Free attack", fallbackIcon: "🏹", secondary: "No damage. A copy on each enemy hit.", value: "attack" }] }] });
    if (how === undefined) return; if (how === null) continue;
    let targets = ["zarg"];
    if (how === "ally") { const a = await ask({ title: "Choose an ally", groups: [{ items: ["hina", "keren", "blanche"].map((id) => ({ primary: PCS[id].name, imageUrl: M.sprites["portrait_" + id], badges: BASE[id] ? [{ text: "replaces " + symName(BASE[id].k), tone: "swap" }] : [], value: id })) }] }); if (a === undefined) return; if (a === null) continue; targets = [a]; }
    if (how === "attack") { const w = await ask({ title: "Choose a weapon", groups: [{ items: [{ primary: "Zarg's Bow +7", fallbackIcon: "🏹", secondary: "Ranged • no damage", value: "bow" }] }] }); if (w === undefined) return; if (w === null) continue; targets = ["orc", "orcB"]; trace("Barrage: the free attack has Multi 2 (both hit)."); }
    // over the limit: the new copies need room; a bearer whose symbol is replaced frees its own slot
    const free = CAP - Object.keys(BASE).filter((id) => !targets.includes(id)).length, need = Math.max(0, targets.length - free);
    if (need > 0) { const others = Object.keys(BASE).filter((id) => !targets.includes(id)); let r;
      do { r = await ask({ title: "Symbol limit", subtitle: `Limit ${CAP}: destroy ${need} to place ${targets.length > 1 ? targets.length + " copies" : "this one"}.`, multiSelect: true, maxSelect: need, confirmLabel: "Destroy", groups: [{ items: others.map((id) => ({ primary: markLabel(id, BASE[id]), imageUrl: M.sprites["sym_" + BASE[id].k], cardHtml: `<p>${SYM_NOTE[BASE[id].k]}</p>`, value: id })) }] }); if (r === undefined) return; } while (r && r.length < need);
      if (r === null) continue; DOCK.close(); await breakMarks(r); } else DOCK.close();
    await runPlace(k, v, how, targets); return;
  }
}
async function runPlace(k, v, how, targets) {
  const key = how === "attack" ? "inscribe_shot" : "inscribe", set = (n, val) => { const t = SK[key].tune.find((x) => x.k === n); if (t) t.v = val; };
  set("sym", SYM_KEYS.indexOf(k)); if (how === "attack") { set("n", 1); set("res", 0); } else set("to", ["zarg", "hina", "keren", "blanche"].indexOf(targets[0]));
  for (const id of targets) if (BASE[id]) { const m = BASE[id]; delete BASE[id]; delete LIVE[id]; symGlyph("break", m.k, symChest(ACT[id]), ACT[id], 84); sfx("crack", .3); await new Promise((r) => setTimeout(r, 420)); }
  PCS.zarg.ip = Math.max(0, PCS.zarg.ip - 1); pickSkill(key); ST.zarg.ip = PCS.zarg.ip; hudPaint("zarg");
  await play(0); for (const id of targets) BASE[id] = { k, v }; marksReset(); hudForm(); trace(`${symName(k)}${v ? ` (${v})` : ""} placed on ${targets.map(who).join(" and ")} · −1 IP · ${Object.keys(BASE).length}/${CAP} active.`);
}
function mountFlow() {
  const d = document.createElement("section"); d.className = "card"; d.id = "flowcard";
  d.innerHTML = `<h2>Try the flow</h2><p class="muted">The plate's drawer is the game's own (drawer-views.js, bundled as is). Start it here, then click in the drawer on the stage, as Zarg's player would.</p>
    <div class="flowrow"><button class="sbb rh" id="flow-go">Symbolism</button><button class="sbb" id="flow-mine">My symbols</button><button class="sbb ghost" id="flow-full">Fill to the limit</button><button class="sbb ghost" id="flow-reset">Reset table</button>
    <label class="chk"><input type="checkbox" id="allsym"> Show all 19 symbols as learned</label></div><div class="flowlog" id="flowlog"></div>`;
  $("sheet").closest("section, .card, div").after(d);
  $("flow-go").onclick = () => { $("stage").scrollIntoView({ block: "center", behavior: "smooth" }); flowSymbolism(); };
  $("flow-mine").onclick = () => flowMine();
  $("flow-full").onclick = () => { Object.assign(BASE, { blanche: { k: "rebirth" }, orc: { k: "forbiddance", v: "Attack" }, orcB: { k: "truth" } }); marksReset(); hudForm(); trace("3 / 3 active: the next symbol needs room."); };
  $("flow-reset").onclick = () => { for (const k of Object.keys(BASE)) delete BASE[k]; PCS.zarg.ip = 7; DOCK.close(); hudResetValues(true); resetStage(); trace("Table reset."); };
}

// every clip is fetched up front and played from memory: a first play must not wait for the network
async function preloadClips() { if (Object.values(M.clips)[0].src.startsWith("data:")) { window.__LB.ready = true; return; } const list = Object.values(M.clips); let n = 0;
  // memory videos must be allowed here; if not, the clips stay on their files (the fetch still warms the cache)
  const okBlob = await (async () => { try { const u = URL.createObjectURL(new Blob([await (await fetch(list[0].src)).blob()], { type: "video/webm" })), v = document.createElement("video"); v.muted = true; return await new Promise((res) => { v.onloadeddata = () => res(true); v.onerror = () => res(false); v.src = u; v.load(); setTimeout(() => res(false), 4000); }); } catch (e) { return false; } })(); const note = $("stagetag"); const work = async () => { while (list.length) { const c = list.shift(); try { const b = await (await fetch(c.src)).blob(); if (okBlob) c.src = URL.createObjectURL(new Blob([b], { type: "video/webm" })); } catch (e) {} n++; } };
  const total = list.length, base = note.textContent; const iv = setInterval(() => { note.textContent = n < total ? base + " · loading " + n + " / " + total : base; if (n >= total) clearInterval(iv); }, 200);
  await Promise.all([1, 2, 3, 4, 5, 6].map(work)); window.__LB.ready = true; }

// a battler's pose on the page: the new art is loaded first, then swapped in at the idle art's pixel size (no blank frame)
function symPagePose(a, pose, ask) { const src = pose ? M.sprites["pose_" + a.id + "_" + pose] : a.src; if (ask) return !!src; if (!src) return; const want = (a.poseWant = (a.poseWant || 0) + 1), rid = RUN; clearTimeout(a.hurtT);
  const n = document.createElement("video"); n.muted = true; n.loop = true; n.playsInline = true; n.src = src;
  n.addEventListener("loadeddata", () => { if (a.poseWant !== want || rid !== RUN) return; const old = a.media; if (old._fl) old._fl.stop(); if (pose) a.pxK = a.pxK || boxSize(old.videoWidth, old.videoHeight, a.sc).w / old.videoWidth; else a.pxK = null;
    n.className = "media"; old.replaceWith(n); releaseVideos(old); a.media = n; n.addEventListener("loadedmetadata", a.resize); a.resize(); n.play().catch(() => {}); }, { once: true }); n.load(); }
function symPoseReset() { for (const a of Object.values(ACT)) { a.poseWant = (a.poseWant || 0) + 1; if (a.pxK) { a.pxK = null; swapArt(a, a.src); a.pxK = null; } } }
