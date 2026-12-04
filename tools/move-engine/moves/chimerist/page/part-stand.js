// ═════════ PAGE ONLY: what the game itself plays around these animations (the monster's spell, the Spell Mimic prompt in Keren's drawer)
PCS.keren.fp = 3; PCS.keren.lv = 48;   // her sheet's level (the DL table reads it)
const mmFP = (n) => { const e = HUD.keren && HUD.keren.q(".dhud-fpnum"); if (e) e.textContent = n; };   // a few Fabula Points, so the Invoke step can show
function hudForm() { if (HUD[WIELD]) hudNoForm(); }
const SI = (name, run) => ({ name: "Stand-in · " + name, note: "not part of the animation", run });
// the Hellhound breathes on the party: its real JB2A cone (the monster's own animation)
SK.learn.beats.unshift(SI("the Hellhound casts Flame Breath", async (C) => { C.fail = null; mmFP(3); const t = ACT.hound, L = [ACT.zarg, ACT.keren, ACT.blanche];
  const o = { x: OX(t) + face(t) * wid(t) * .3, y: OY(t) - hgt(t) * .45 }, cx = L.reduce((s, a) => s + center(a).x, 0) / 3, cy = L.reduce((s, a) => s + center(a).y, 0) / 3;
  lean(t, -6 * t.baseFlip, 200).catch(() => {}); await wait(220);
  const k = clip("jb_cone_fire", o, { scale: Math.hypot(cx - o.x, cy - o.y) * 1.2 / (600 * .55), rot: angDeg(o, { x: cx, y: cy }) });
  await wait(2900); sfx("fire1", .55); await wait(600); for (const a of L) { gameNum(a, 31, { element: "fire" }); hurt(a, "#ff8a4a").catch(() => {}); } lean(t, 0, 300).catch(() => {}); await wait(1300); }));

// ── Keren's plate as drawer-views' host (the game's plateHostFor), as on the Symbolist page
const DOCK = {
  get unit() { return HUD.keren.el; }, get pcard() { return HUD.keren.q(".dhud-pcard"); },
  mount(v) { HUD.keren.q(".dhud-dbody").replaceChildren(v); this.unit.classList.add("is-open"); },
  setCrumb(t) { HUD.keren.q(".face-tab").textContent = t || "Turn Action"; }, pushCrumb(t) { this.setCrumb(t); },
  setCard(e) { setPlateCard(DOCK, e); },
  close() { if (!HUD.keren) return; this.unit.classList.remove("is-open"); setPlateCard(DOCK, null); this.setCrumb(null); setTimeout(() => { if (HUD.keren && !this.unit.classList.contains("is-open")) HUD.keren.q(".dhud-dbody").replaceChildren(); }, 320); },
};
// the learning check: Keren INS d12 + WLP d10 (her sheet). DL by how far the creature's level is above hers.
const MM_DL = [10, 13, 16, 19], MM_LV = [35, 52, 62, 70];
const mmOdds = (dl) => { let n = 0; for (let a = 1; a <= 12; a++) for (let b = 1; b <= 10; b++) if (a + b >= dl || (a === b && a >= 6)) n++; return Math.round(n / 120 * 100); };
const MM_ROLL = { pass: { 10: [7, 5], 13: [8, 6], 16: [9, 8], 19: [12, 8] }, fail: { 10: [5, 3], 13: [7, 4], 16: [9, 5], 19: [10, 7] }, crit: [7, 7] };
// a pointer moves to a row, then clicks it (the mockup plays the player's hand)
async function mmClick(sel, hoverMs = 700) { const el = HUD.keren && HUD.keren.q(".dhud-dbody " + sel); if (!el) return; el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); await wait(hoverMs); el.click(); }
function mmCaption(t) { let e = document.getElementById("mm-cap"); if (!e) { e = document.createElement("div"); e.id = "mm-cap"; e.className = "ch-cap"; OVL.appendChild(e); } e.textContent = t; e.classList.remove("in"); void e.offsetWidth; e.classList.add("in"); setTimeout(() => e.remove(), 2600); }

function mmPrompt(C) { const lv = MM_LV[tv(C, "lvl")], dl = MM_DL[tv(C, "lvl")], full = tv(C, "cap") === 1;
  const cmp = `<p>Keren saw a Hellhound (Beast, Lv ${lv}) cast Flame Breath.</p><p>The Hellhound's: 30 MP · HR + 45 · check + 5.</p><p><b>Yours (Greater):</b> 30 × T MP · up to three · HR + 35 Fire · Burn.</p><p>Learn: INS d12 + WLP d10 against DL ${dl} (${mmOdds(dl)}%). Memory ${full ? "7 / 7, full: a pass asks what to forget" : "5 / 7"}.</p>`;
  return pickDocked(DOCK, { title: "Spell Mimic", crumb: "Spell Mimic",
    contextCard: { name: "Flame Breath", img: M.sprites.i_breath, body: `<p>Keren saw a Hellhound (Beast, Lv ${lv}) cast it.</p><p>The Hellhound's: 30 MP · HR + 45 · check + 5.</p><p><b>Yours (Greater):</b> 30 × T MP · up to three · HR + 35 Fire · Burn.</p><p>Memory ${full ? "7 / 7, full: a pass asks what to forget" : "5 / 7"}.</p>` },
    groups: [{ items: [
      { primary: `Learn · DL ${dl}`, secondary: `INS d12 + WLP d10 · ${mmOdds(dl)}%`, imageUrl: M.sprites.i_mimic, value: "learn", cardHtml: cmp },
      { primary: "Not now", secondary: "Kept in Seen: retry at a rest", fallbackIcon: "💤", value: "no", cardHtml: `<p>Flame Breath goes to Keren's Seen list. No more prompts for it this battle; she can roll for it at her next camp or inn rest.</p>` }] }] }); }

// the roll, inside the drawer (a NEW view: two dice, the total against the DL)
// the roll, inside the drawer: ONE view, laid out like the Check Requester's panel (cr-api.js): the dice, the total against the DL,
// the Invoke row under them (Trait, Bond; Divination and Lucky Seven when the character has them; each once, gone on a critical),
// Trait asks which die (A, B or both), then Confirm. The player sees each die while deciding to invoke.
const mmOn = (el) => new Promise((r) => el.addEventListener("click", () => r(el), { once: true }));
async function mmTick(B, which, n = 8) { for (let i = 0; i < n; i++) { if (which.includes("A")) B[0].textContent = 1 + Math.floor(Math.random() * 12); if (which.includes("B")) B[1].textContent = 1 + Math.floor(Math.random() * 10); sfx("cursor", .18); await wait(70); } }
async function mmRoll(C) { const dl = MM_DL[tv(C, "lvl")], r = tv(C, "roll"), d = (r === 2 ? MM_ROLL.crit : (r === 0 ? MM_ROLL.pass : MM_ROLL.fail)[dl]).slice();
  const v = document.createElement("div"); v.className = "dhv-view is-in";
  v.innerHTML = `<div class="dhv-main"><div class="ch-rollbox"><div class="ch-roll"><div class="ch-die" data-d="A"><small>INS d12</small><b>?</b></div><i>+</i><div class="ch-die" data-d="B"><small>WLP d10</small><b>?</b></div><i>=</i><div class="ch-die sum"><small>vs DL ${dl}</small><b>?</b></div></div>
    <div class="ch-res"></div>
    <div class="ch-inv" hidden><span class="ch-ib" data-inv="trait">🎭 Invoke Trait<small>1 FP · reroll a die</small></span><span class="ch-ib" data-inv="bond">🤝 Invoke Bond<small>1 FP · + your Bond</small></span></div>
    <div class="ch-pick" hidden><em>Reroll which?</em><span data-p="A">INS</span><span data-p="B">WLP</span><span data-p="AB">Both</span></div></div></div>`
    + footerHTML({ text: `<span class="cnt">Spell Mimic</span> · Flame Breath`, back: "", go: "Confirm", goOk: false });
  DOCK.mount(v); DOCK.setCrumb("Spell Mimic · Check");
  const B = v.querySelectorAll(".ch-die b"), res = v.querySelector(".ch-res"), box = v.querySelector(".ch-roll"), inv = v.querySelector(".ch-inv"), pk = v.querySelector(".ch-pick"), go = v.querySelector('[data-dhv="go"]');
  const crit = () => d[0] === d[1] && d[0] >= 6, pass = () => crit() || d[0] + d[1] >= dl;
  const show = () => { B[0].textContent = d[0]; B[1].textContent = d[1]; B[2].textContent = d[0] + d[1]; box.classList.toggle("is-pass", pass()); box.classList.toggle("is-fail", !pass());
    res.innerHTML = crit() ? "<b>Critical!</b> Doubles: always a pass." : pass() ? `<b>Pass.</b> ${d[0] + d[1]} against DL ${dl}.` : `<b>Fail.</b> ${d[0] + d[1]} against DL ${dl}. Invoke, or Confirm to keep it.`; };
  await mmTick(B, "AB", 9); show(); sfx(pass() ? "decide" : "buzzer", .4); await wait(250);
  if (!crit()) inv.hidden = false; go.classList.remove("is-off");
  if (!pass() && tv(C, "inv") === 1) {   // the player reads the dice (INS 7, WLP 4), invokes a Trait, rerolls the low die
    const t = inv.querySelector('[data-inv="trait"]'); const c1 = mmOn(t); await wait(1200); await mmClick('[data-inv="trait"]', 700); await c1;
    sfx("decide", .3); pk.hidden = false; v.querySelector('.ch-die[data-d="B"]').classList.add("is-aim"); const c2 = mmOn(pk.querySelector('[data-p="B"]')); await wait(900); await mmClick('[data-p="B"]', 600); await c2;
    pk.hidden = true; t.classList.add("used"); mmFP(2); sfx("magic1", .3);
    await mmTick(B, "B", 8); d[1] = Math.min(10, dl - d[0] + 2); v.querySelector('.ch-die[data-d="B"]').classList.remove("is-aim"); show(); sfx("decide", .45); await wait(300); }
  const c3 = mmOn(go); await wait(1300); await mmClick('[data-dhv="go"]', 600); await c3;
  const ok = pass(); inv.hidden = true; res.innerHTML = ok ? "<b>Learned.</b> Flame Breath joins Keren's spells." : "<b>Not learned.</b> Kept in Seen: retry at the next rest, or the next time it's cast.";
  go.classList.add("is-off"); await wait(1100); return ok; }

async function mmForget() { const p = pickDocked(DOCK, { title: "Forget one", crumb: "Spell Mimic · Forget", subtitle: "Memory full: pick one spell to forget. It goes back to Seen.", multiSelect: true, maxSelect: 1, confirmLabel: "Forget",
    groups: [{ items: [
      { primary: "Spore Belch", secondary: "Plant · Standard", fallbackIcon: "🌿", value: "spore" }, { primary: "Arc Volt", secondary: "Beast · Standard", fallbackIcon: "⚡", value: "arc" }, { primary: "Volt Stinger", secondary: "Beast · Standard", imageUrl: M.sprites.i_stinger, value: "sting" }] }] });
  await wait(900); await mmClick('[data-i="0"]', 600); await wait(500); await mmClick('[data-dhv="go"]', 400); return p.promise; }

SK.learn.beats.splice(2, 0, SI("the Spell Mimic prompt in Keren's drawer", async (C) => {
  if (tv(C, "guard") === 1) { mmCaption("Guard: Keren knows Flame Breath already. No prompt."); await wait(1800); return; }
  const p = mmPrompt(C); sfx("cursor", .3); await wait(1700); await mmClick(`[data-i="${tv(C, "pick")}"]`, 800); const pick = await p.promise;
  if (pick !== "learn") { C.fail = "skip"; DOCK.close(); fdim(0, 500).catch(() => {}); lean(WA(), 0, 260).catch(() => {}); mmCaption("Not now: Flame Breath goes to Seen. No more prompts for it this battle."); await wait(1500); return; }
  const ok = await mmRoll(C);
  if (!ok) { C.fail = "fail"; DOCK.close(); await wait(250); return; }
  if (tv(C, "cap") === 1) await mmForget();
  DOCK.close(); await wait(250); }));

// ── the game's System Message panel at the end, on a pass (FU.SystemMessage, bundled as is). Its host is fixed to the
// window in the game; on this page it sits in the stage, sized to the stage (the game: vw / vh of the Foundry window).
function mmSysHost() { const h = document.getElementById("fu-sysmsg-host"); if (!h) return; if (h.parentElement !== OVL) OVL.appendChild(h);
  const w = OVL.clientWidth, ht = OVL.clientHeight;
  h.style.setProperty("position", "absolute", "important"); h.style.setProperty("top", `calc(var(--sm-top) * ${ht / 100}px)`, "important");
  h.style.setProperty("width", `calc(var(--sm-w) * ${w / 100}px)`, "important"); h.style.setProperty("font-size", `calc(var(--sm-fs) * ${w / 1920}px)`, "important"); }
SK.learn.beats.push(SI("the game's System Message (on a pass)", async (C) => { if (C.fail) return;
  const p = FU.SystemMessage.queue(["Keren learns the {w:Flame Breath} Spell!"]); for (let i = 0; i < 4; i++) { mmSysHost(); await wait(16); }
  await p; await wait(200); }));
