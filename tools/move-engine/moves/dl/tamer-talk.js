// ═════════ Tamer · Negotiation r3 (Layer 1 + Layer 2, approved 2026-12-18) — loads after tamer.js. Page review of the new talk flow:
//   1. It asks  — before the card, the creature asks one question in the battle's message window: 2 answers + "Do Something Else...".
//                 In tune with its attitude = +2 to the check, a clash = −2, the roleplay answer = no change (GM free narration).
//   2. The card — the BD action card, relabelled for an Objective check: "Negotiation Check · <attitude>" pair vs DL, the answer as a
//                 bonus row, accuracy bonuses dropped, the sections it would fill, the price if it joins; Invoke Trait / Bond stay.
//   3. The talk — the approved walk-up (tm_negotiate r2), then: it answers your answer, the SAME roll shows in the window (dice + total vs DL),
//                 the clock fills one pip per section, and it reacts by tier (miss / pass / strong / critical / fumble).
//                 Critical: pick +2 sections or Haggle. Fumble: it takes offence (−1 section, lunges, targets the Tamer next turn).
// Page-only parts (the card replica, clickable answers, the lines editor) sit behind TF_PAGE; the game build never sees them.
// New window ops for the game (tamer-msg.js): "ask" {q, opts} (live rows), "check" {a, b, bonus, total, dl, tier, sections}, "drain" {filled}.

// ── the lines (EDIT on the page: the "Lines" card; ids stay put so edits map back) ──────────────────────────────────────────────────
// q = 2 questions per attitude; each answer is [label, its reply]; fit = which answer is in tune (0 / 1).
// rp = its reply to "Do Something Else..." (fits whatever the table did; the GM narrates first).
// tier lines: miss / pass / strong (pass by 3+) / crit / fumble. price / recruit / refuse = the approved r2 lines (kept).
const TN_LINES = {
  eager: {
    q: [{ id: "E-Q1", text: "Ooh, a talker! Quick, what's the most fun thing you've ever done?", a: [["Brag", "Hah! Okay, okay. I want to see that."], ["Shrug", "...That's it? You're boring me already."]], fit: 0 },
        { id: "E-Q2", text: "Are we going somewhere? Somewhere new?", a: [["Everywhere", "Everywhere? Ooh. Keep talking."], ["Not yet", "Then why'd you wake me up?"]], fit: 0 }],
    rp: "Huh. You're a weird one. I like weird.",
    miss: "Hmm? Say that again, but more fun.", pass: "Okay! Okay. Keep going.", strong: "Ooh, now THAT's a plan!",
    crit: "Yes yes yes! Where do I sign?!", fumble: "Did you just— no. No! That was mean!",
  },
  angry: {
    q: [{ id: "A-Q1", text: "Give me one reason I shouldn't bite your head off.", a: [["Try it", "...Heh. You've got teeth too."], ["Please", "Begging. Ugh. I hate begging."]], fit: 0 },
        { id: "A-Q2", text: "You look soft. Why should I listen to soft?", a: [["Apologise", "Sorry? SORRY? Tch."], ["Stand tall", "Hm. You didn't flinch."]], fit: 1 }],
    rp: "...Whatever that was. Go on.",
    miss: "Hah. Words. Just words.", pass: "...Fine. I'm still listening.", strong: "Heh. Now you sound like a fighter.",
    crit: "...You. I like you. Don't tell anyone.", fumble: "That's IT. You're first!",
  },
  sneaky: {
    q: [{ id: "S-Q1", text: "Ehehe... and what do I get out of this?", a: [["Friendship", "Friends don't pay the rent, human."], ["A cut", "A cut. Now you're speaking my language."]], fit: 1 },
        { id: "S-Q2", text: "Psst. What's in the bag?", a: [["Show it", "Ooh, shiny. ...I didn't touch anything."], ["Hide it", "Secrets? From me? Rude."]], fit: 0 }],
    rp: "Ehehe. Cute trick.",
    miss: "Nope. Try shinier.", pass: "Mm. Go on, go on...", strong: "Ehehe, now we're dealing!",
    crit: "Oh, you're GOOD. Almost as good as me.", fumble: "You tried to trick ME? Bad move.",
  },
  scared: {
    q: [{ id: "C-Q1", text: "W-why are you so close? Are you going to hurt me?", a: [["Stand firm", "Y-you're looming. Stop looming!"], ["Kneel down", "...Okay. You're small now. That's better."]], fit: 1 },
        { id: "C-Q2", text: "It's dangerous out here... is it safe with you?", a: [["Promise", "A promise? ...You'll keep it, right?"], ["Be honest", "That's... not what I wanted to hear."]], fit: 0 }],
    rp: "...O-okay? I guess?",
    miss: "I-I don't know... no.", pass: "...Maybe. Maybe a little.", strong: "You... really mean it?",
    crit: "...Okay. I trust you. Don't make me regret it.", fumble: "Liar! You're all the same!",
  },
};
const TN_RP_LABEL = "Do Something Else...";
const TN_CRIT_OPTS = ["+2 sections", "Haggle"];
// the book's check per attitude + the price (Dark Fantasy Atlas p.66-67)
const TN_PAIR = { eager: ["DEX", "INS"], angry: ["MIG", "WLP"], sneaky: ["INS", "WLP"], scared: ["DEX", "WLP"] };
const TN_PRICE = { eager: ["MP", "× 5", "#6fb8ff"], angry: ["HP", "× 5", "#ff6a6a"], sneaky: ["zenit", "× 50", "#f2cf5b"], scared: ["IP", "", "#7fdc9a"] };
const TN_ICON = { MIG: "fa-dumbbell", DEX: "fa-feather", INS: "fa-eye", WLP: "fa-comment-dots" };
// page stand-in: the Tamer's dice (Keren) — the game reads the actor
const TN_DIE = { MIG: 8, DEX: 8, INS: 10, WLP: 8 };
const TN_TIERS = ["Fumble", "Miss", "Pass", "Pass by 3+", "Pass by 6+", "Critical"];
const TN_ANS = ["In tune (+2)", "Clash (−2)", "Do Something Else... (±0)"];

// ── page: line overrides from the Lines card (localStorage), read live ─────────────────────────────────────────────────────────────
const TN_EDIT_KEY = "tn-lines-r1";
let TN_EDITS = {};
try { if (TF_PAGE) TN_EDITS = JSON.parse(localStorage.getItem(TN_EDIT_KEY) || "{}") || {}; } catch (e) { TN_EDITS = {}; }
const tnL = (id, dflt) => (TF_PAGE && TN_EDITS[id] != null ? TN_EDITS[id] : dflt);
// every editable line as [id, speaker/where, default]
function tnLineList() { const out = [];
  for (const [k, L] of Object.entries(TN_LINES)) { const P = tnPre(k), who = k[0].toUpperCase() + k.slice(1);
    L.q.forEach((q, qi) => { out.push([q.id, who + " · question", q.text]); q.a.forEach((a, ai) => { out.push([q.id + "-L" + (ai + 1), who + " · answer label" + (q.fit === ai ? " (in tune)" : " (clash)"), a[0]]); out.push([q.id + "-R" + (ai + 1), who + " · reply to \"" + a[0] + "\"", a[1]]); }); });
    out.push([P + "-RP", who + " · reply to \"" + TN_RP_LABEL + "\"", L.rp]);
    for (const t of ["miss", "pass", "strong", "crit", "fumble"]) out.push([P + "-" + t.toUpperCase(), who + " · " + t, L[t]]);
    out.push([P + "-PRICE", who + " · price (approved r2)", TM_LINES[k].price]); }
  out.push(["RP-LABEL", "Answer row · the roleplay answer", TN_RP_LABEL]);
  return out; }
const tnPre = (k) => (k === "scared" ? "C" : k[0].toUpperCase());
const tnQ = (k, qi) => { const q = TN_LINES[k].q[qi]; return { id: q.id, text: tnL(q.id, q.text), fit: q.fit, a: q.a.map((a, ai) => [tnL(q.id + "-L" + (ai + 1), a[0]), tnL(q.id + "-R" + (ai + 1), a[1])]) }; };
const tnLine = (k, t) => (t === "price" ? tnL(tnPre(k) + "-PRICE", TM_LINES[k].price) : t === "rp" ? tnL(tnPre(k) + "-RP", TN_LINES[k].rp) : tnL(tnPre(k) + "-" + t.toUpperCase(), TN_LINES[k][t]));

// ── the roll (page model of the card's check) ──────────────────────────────────────────────────────────────────────────────────────
function tnDL(C) { return Math.max(7, 10 + tv(C, "lvdiff")); }
function tnAnsBonus(ans) { return ans === 0 ? 2 : ans === 1 ? -2 : 0; }
function tnEval(r) { const t = r.a.v + r.b.v + r.bonus.reduce((s, x) => s + x.value, 0); r.total = t; r.margin = t - r.dl;
  r.fumble = r.a.v === 1 && r.b.v === 1; r.crit = !r.fumble && r.a.v === r.b.v && r.a.v >= 6;
  r.pass = !r.fumble && (r.crit || t >= r.dl);
  r.sections = r.fumble ? -1 : !r.pass ? 0 : 1 + (r.margin >= 3 ? 1 : 0) + (r.margin >= 6 ? 1 : 0);
  r.tier = r.fumble ? "fumble" : !r.pass ? "miss" : r.crit ? "crit" : r.margin >= 3 ? "strong" : "pass"; return r; }
function tnRoll(C, att, ans, forced) { const [A, B] = TN_PAIR[att.k], r = { a: { attr: A, size: TN_DIE[A], v: 1 }, b: { attr: B, size: TN_DIE[B], v: 1 }, dl: tnDL(C), bonus: [] };
  if (tnAnsBonus(ans)) r.bonus.push({ label: ans === 0 ? "In tune" : "Clash", value: tnAnsBonus(ans) });
  if (forced == null) { r.a.v = 1 + Math.floor(Math.random() * r.a.size); r.b.v = 1 + Math.floor(Math.random() * r.b.size); return tnEval(r); }
  // forced tier: the first dice pair (from a seeded walk) that lands in it
  const want = ["fumble", "miss", "pass", "strong", "strong6", "crit"][forced], combos = [];
  for (let x = 1; x <= r.a.size; x++) for (let y = 1; y <= r.b.size; y++) { const q = tnEval({ ...r, a: { ...r.a, v: x }, b: { ...r.b, v: y } });
    const ok = want === "strong6" ? q.tier === "strong" && q.margin >= 6 : want === "strong" ? q.tier === "strong" && q.margin < 6 : q.tier === want; if (ok) combos.push([x, y]); }
  const pick = combos.length ? combos[(tv(C, "seed") * 7) % combos.length] : null;
  if (pick) { r.a.v = pick[0]; r.b.v = pick[1]; } else { r.a.v = r.a.size; r.b.v = r.b.size - 1; r.note = "no dice pair reaches that result at this DL"; }
  return tnEval(r); }

// ── the message window additions: the question rows, the check plate, a pip draining ───────────────────────────────────────────────
const tnHook = (op, d) => { traceEv("msg", { op, ...d }); if (!TF_PAGE && TF_GAME && typeof TF_GAME.msg === "function") TF_GAME.msg(op, d); };
const tnEl = (p, css, txt) => { const d = document.createElement("div"); Object.assign(d.style, { position: "absolute", pointerEvents: "none" }, css); if (txt != null) d.textContent = txt; p.appendChild(d); return d; };
const tnLive = (C) => TF_PAGE && !FAST && tv(C, "mode") === 0;
// after a wait for the viewer (a click), the beat clock re-anchors to now: the engine schedules beats on the move's own ms from its
// real start, so the time spent reading would otherwise make every later tween "late" and jump to its end (r1 note: the warp).
// The game has no such catch-up: its holds (moveHold) pause the move's clock.
const tnResync = () => { if (typeof CLK !== "undefined") CLK.t0 = performance.now() - CLK.vt / SPEED; };
// a click on the page (interactive mode); resolves the picked index
const tnWaitClick = (els) => new Promise((res) => els.forEach((e, i) => { e.style.pointerEvents = "auto"; e.style.cursor = "pointer"; e.addEventListener("click", () => { tnResync(); res(i); }, { once: true }); }));
// the answer rows: the same brass plate as Pay / Refuse, wider (3 rows); the cursor sits on the first; live = you click
async function tnRows(C, S, att, opts, pick, dwell, { sub = null } = {}) {
  tnHook("ask", { opts }); let box = null, cur = null; const rows = [];
  if (S.el) { box = tnEl(S.el, { right: "18px", bottom: "calc(100% + 10px)", minWidth: "210px", padding: "8px 0", background: "rgba(14,10,20,.96)", border: `2px solid rgba(${TM_BRASS},.95)`, opacity: 0 });
    opts.forEach((o, i) => { const r = tnEl(box, { position: "relative", height: "32px", lineHeight: "32px", padding: "0 18px 0 34px", font: "600 19px 'Trebuchet MS', 'Segoe UI', sans-serif", color: `rgb(${TM_BONE})`, whiteSpace: "nowrap" }, o);
      if (sub && sub[i]) tnEl(r, { position: "static", display: "inline", marginLeft: "10px", font: "500 15px 'Trebuchet MS', 'Segoe UI', sans-serif", opacity: .85, color: sub[i][1] }, sub[i][0]);
      rows.push(r); });
    cur = tnEl(box, { left: "12px", top: "17px", width: "0", height: "0", borderTop: "7px solid transparent", borderBottom: "7px solid transparent", borderLeft: `11px solid rgb(${att.rgb})` }); }
  sfx("BattleCursor_2", .22); await tween(160, EASE.outCubic, (u) => { if (box) { box.style.opacity = u; box.style.transform = `translateY(${(1 - u) * 8}px)`; } });
  const moveCur = (i) => { if (cur) cur.style.top = (17 + 32 * i) + "px"; };
  if (tnLive(C) && rows.length) { rows.forEach((r, i) => { r.style.pointerEvents = "auto"; r.addEventListener("mouseenter", () => { if (cur && cur.style.top !== (17 + 32 * i) + "px") sfx("BattleCursor_2", .12, 1.15); moveCur(i); r.style.background = `rgba(${att.rgb},.18)`; }); r.addEventListener("mouseleave", () => { r.style.background = ""; }); });
    pick = await tnWaitClick(rows); moveCur(pick); }
  else { await wait(dwell); if (pick > 0) { for (let i = 1; i <= pick; i++) { sfx("BattleCursor_2", .2, 1.15); await tween(110, EASE.out, (u) => { if (cur) cur.style.top = (17 + 32 * (i - 1 + u)) + "px"; }); await wait(dwell * .35); } } }
  tnHook("picked", { pick }); sfx("BattleCursor_4", .3); const r = rows[pick];
  await tween(260, EASE.out, (u) => { if (r) { r.style.background = `rgba(${att.rgb},${.85 * (1 - u)})`; r.style.color = u < .5 ? "#fff" : `rgb(${TM_BONE})`; } });
  if (r) r.style.background = `rgba(${att.rgb},.25)`; await wait(220);
  if (box) tween(140, EASE.in, (u) => { box.style.opacity = 1 - u; }).then(() => box.remove()).catch(() => {});
  return pick; }
// the check plate: inside the window, right of the text. Tumble = the two dice spin and land (Dice), then the total vs DL and the stamp.
const TN_STAMP = { fumble: ["FUMBLE", "232,56,72"], miss: ["MISS", "150,150,160"], pass: ["PASS", "214,170,90"], strong: ["PASS", "255,222,150"], crit: ["CRITICAL", "255,222,150"] };
async function tnPlate(C, S, att, r) {
  const how = tv(C, "dice"); tnHook("check", { a: r.a, b: r.b, bonus: r.bonus, total: r.total, dl: r.dl, tier: r.tier, sections: r.sections, ms: { tumble: how === 0 ? tv(C, "tumble") : 0, hold: tv(C, "platehold") } }); if (how === 2) return;
  let P = null, dA = null, dB = null, tot = null, stamp = null;
  if (S.el) { P = tnEl(S.el, { right: "22px", top: "30px", height: "60px", display: "flex", alignItems: "center", gap: "8px", font: "600 15px 'Trebuchet MS', 'Segoe UI', sans-serif", color: `rgb(${TM_BONE})`, opacity: 0 });
    const die = (d) => { const w = tnEl(P, { position: "relative", display: "flex", flexDirection: "column", alignItems: "center", width: "46px" });
      const f = tnEl(w, { position: "relative", width: "38px", height: "38px", border: `2px solid rgba(${TM_BRASS},.95)`, borderRadius: "7px", background: "rgba(255,250,236,.08)", display: "flex", alignItems: "center", justifyContent: "center", font: "700 21px 'Trebuchet MS', sans-serif", color: "#fff" }, "?");
      tnEl(w, { position: "relative", marginTop: "3px", font: "600 11px 'Trebuchet MS', sans-serif", letterSpacing: ".06em", opacity: .8 }, d.attr + " d" + d.size); return f; };
    dA = die(r.a); tnEl(P, { position: "relative", opacity: .7 }, "+"); dB = die(r.b);
    for (const b of r.bonus) tnEl(P, { position: "relative", padding: "1px 7px", borderRadius: "9px", border: `1.5px solid ${b.value > 0 ? "#7fdc9a" : "#ff8a8a"}`, color: b.value > 0 ? "#7fdc9a" : "#ff8a8a", font: "700 14px 'Trebuchet MS', sans-serif" }, (b.value > 0 ? "+" : "−") + Math.abs(b.value));
    tnEl(P, { position: "relative", opacity: .7 }, "=");
    tot = tnEl(P, { position: "relative", minWidth: "34px", textAlign: "center", font: "700 30px 'Trebuchet MS', sans-serif", color: "#fff", opacity: 0 }, String(r.total));
    tnEl(P, { position: "relative", font: "600 14px 'Trebuchet MS', sans-serif", opacity: .8 }, "vs DL " + r.dl);
    const [sw, rgb] = TN_STAMP[r.tier];
    const sec = r.sections > 0 ? "+" + r.sections + (r.sections === 1 ? " section" : " sections") : r.sections < 0 ? "−1 section" : "no progress";
    stamp = tnEl(P, { position: "relative", marginLeft: "6px", padding: "3px 10px", border: `2px solid rgb(${rgb})`, color: `rgb(${rgb})`, font: "800 15px 'Trebuchet MS', sans-serif", letterSpacing: ".08em", transform: "rotate(-6deg) scale(1.6)", opacity: 0, textAlign: "center", lineHeight: "1.15" });
    stamp.innerHTML = `${sw}<div style="font:600 11px 'Trebuchet MS',sans-serif;letter-spacing:.04em">${sec}</div>`; }
  // the text box narrows so the plate fits beside it
  if (S.txt) S.txt.style.right = "430px";
  await tween(160, EASE.outCubic, (u) => { if (P) P.style.opacity = u; });
  if (how === 0) { sfx("Dice", .5); const t0 = 0; await tween(tv(C, "tumble"), EASE.lin, (u) => { if (dA && u < .85) { dA.textContent = 1 + Math.floor(Math.random() * r.a.size); dB.textContent = 1 + Math.floor(Math.random() * r.b.size); dA.style.transform = dB.style.transform = `rotate(${Math.sin(u * 40) * 14}deg)`; } }); }
  if (dA) { dA.textContent = r.a.v; dB.textContent = r.b.v; dA.style.transform = dB.style.transform = ""; }
  sfx("BattleCursor_4", .3); await tween(200, EASE.outBack, (u) => { if (tot) { tot.style.opacity = u; tot.style.transform = `scale(${1.5 - .5 * u})`; } });
  await wait(tv(C, "platehold") * .4);
  sfx(r.tier === "crit" ? "Critical_1" : r.tier === "fumble" ? "fumble_1" : r.tier === "miss" ? "Buzzer1" : "check_ready", r.tier === "miss" ? .25 : .5);
  await tween(220, EASE.outBack, (u) => { if (stamp) { stamp.style.opacity = u; stamp.style.transform = `rotate(-6deg) scale(${1.6 - .6 * u})`; } });
  await wait(tv(C, "platehold") * .6); C.plate = P; }
function tnDrain(S, att, i) { tnHook("drain", { filled: i }); const p = S.pips && S.pips[i]; if (!p) return;
  tween(420, EASE.out, (u) => { p.style.background = u < .5 ? "rgba(232,56,72,1)" : "rgba(0,0,0,.4)"; p.style.boxShadow = `0 0 ${12 * (1 - u)}px rgba(232,56,72,1)`; p.style.transform = `rotate(45deg) scale(${1 + .5 * Math.sin(u * Math.PI)})`; }).catch(() => {}); }
// the Tamer is marked as its next target (fumble): a one-shot crimson reticle at her feet (game: the AI's forced target, code to add)
function tnMark(a) { const s = a.s, pt = { x: OX(a), y: OY(a) };
  addP("ground", { x: pt.x, y: pt.y, life: 1100, draw: (c, p, u) => { const k = Math.min(1, u * 4), al = Math.min(1, (1 - u) * 3), r = 70 * s * (1.4 - .4 * k);
    c.save(); c.translate(p.x, p.y); c.scale(1, .32); c.globalAlpha = al; c.strokeStyle = "rgba(232,56,72,1)"; c.lineWidth = 4 * s; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + u * .8; c.beginPath(); c.moveTo(Math.cos(an) * r * .7, Math.sin(an) * r * .7); c.lineTo(Math.cos(an) * r * 1.25, Math.sin(an) * r * 1.25); c.stroke(); }
    c.restore(); c.globalAlpha = 1; } }); }

// ── page: the Negotiation card (the game's BD action card, its own CSS lifted from the live client) ─────────────────────────────────
const TN_CARD_CSS = typeof TN_CARD_CSS_TEXT !== "undefined" ? TN_CARD_CSS_TEXT : "";
function tnCardCss() { if (!TF_PAGE || document.getElementById("tn-card-css")) return; const st = document.createElement("style"); st.id = "tn-card-css";
  st.textContent = TN_CARD_CSS + `
#tn-card-root{position:absolute;left:50%;top:50%;transform-origin:50% 50%;z-index:40;pointer-events:auto}
#tn-card-root .fud-bf-card{position:relative;inset:auto;transform:none;opacity:1}
.tn-att{display:inline-block;margin-left:6px;padding:0 6px;border-radius:7px;font:700 10px Inter,Signika,'Segoe UI',sans-serif;letter-spacing:.06em;color:#fff;vertical-align:1px}
.tn-dl{margin-left:6px;font:600 11px Inter,Signika,'Segoe UI',sans-serif;opacity:.75;white-space:nowrap}
.tn-res{display:flex;align-items:center;gap:8px;font:600 12.5px Inter,Signika,'Segoe UI',sans-serif}
.tn-res .tn-v{font-weight:800}
.tn-pips{display:flex;gap:5px;margin-left:auto}
.tn-pips i{display:block;width:10px;height:10px;transform:rotate(45deg);border:1.5px solid rgba(150,110,50,.9);background:rgba(0,0,0,.06)}
.tn-pips i.on{background:var(--tn-rgb)} .tn-pips i.new{background:var(--tn-rgb);opacity:.45;box-shadow:0 0 0 1.5px var(--tn-rgb)} .tn-pips i.lose{background:#e83848;opacity:.55}
.tn-price{margin-top:5px;font:500 11.5px Inter,Signika,'Segoe UI',sans-serif;opacity:.8}
.tn-tip{position:absolute;z-index:60;width:230px;padding:9px 12px;background:rgba(250,240,214,.98);border:1.5px solid rgba(180,140,70,.9);border-radius:6px;box-shadow:0 6px 20px rgba(0,0,0,.35);font:500 11.5px/1.55 Inter,Signika,'Segoe UI',sans-serif;color:#3a2c1c;pointer-events:none}
.tn-tip b{font-weight:700} .tn-tip h4{margin:0 0 5px;padding-bottom:4px;border-bottom:1px dashed rgba(150,110,50,.6);font:700 12.5px Inter,Signika,sans-serif}
.tn-inv{position:absolute;left:0;right:0;bottom:calc(100% + 8px);padding:9px 12px;background:rgba(250,240,214,.98);border:1.5px solid rgba(180,140,70,.9);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.35);font:600 12px Inter,Signika,sans-serif;color:#3a2c1c}
.tn-inv button{margin:6px 6px 0 0;padding:4px 10px;border:1.5px solid rgba(150,110,50,.9);border-radius:6px;background:#fff8e6;font:700 11.5px Inter,Signika,sans-serif;color:#3a2c1c;cursor:pointer}
.tn-inv button:hover{background:#f3dfae}
.fud-btn.tn-used{opacity:.45;pointer-events:none}
.tn-gm{position:absolute;right:16px;top:16px;z-index:45;padding:10px 14px;background:rgba(14,10,20,.96);border:2px solid rgba(214,170,90,.95);color:rgb(240,230,205);font:600 15px 'Trebuchet MS',sans-serif;pointer-events:auto}
.tn-gm small{display:block;font-weight:500;font-size:12.5px;opacity:.8;margin:3px 0 8px}
.tn-gm button{padding:4px 14px;border:1.5px solid rgba(214,170,90,.95);background:rgba(214,170,90,.18);color:rgb(240,230,205);font:700 13px 'Trebuchet MS',sans-serif;cursor:pointer}`;
  document.head.appendChild(st); }
const tnEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function tnResultHtml(r, before, att) {
  const after = Math.max(0, Math.min(4, before + r.sections)), pips = [0, 1, 2, 3].map((i) => `<i class="${i < Math.min(before, after) ? "on" : i < after ? "new" : i < before ? "lose" : ""}"></i>`).join("");
  const head = r.tier === "fumble" ? `<span class="tn-v" style="color:#c8202f">Fumble</span> → it takes offence: −1 section`
    : r.tier === "miss" ? `<span class="tn-v" style="color:#7a6a58">Short by ${-r.margin}</span> → no progress`
    : r.tier === "crit" ? `<span class="tn-v" style="color:#b07a10">Critical!</span> → +${r.sections}, then +2 or Haggle`
    : `<span class="tn-v" style="color:#2f7a3c">Pass by ${r.margin}</span> → +${r.sections} section${r.sections > 1 ? "s" : ""}`;
  const pr = TN_PRICE[att.k];
  return `<div class="tn-res" style="--tn-rgb:rgb(${att.rgb})"><span>${head}</span><span class="tn-pips">${pips}</span></div>
    <div class="tn-price">If it joins: 1d6 ${pr[1]} <b style="color:${pr[2]};filter:brightness(.75)">${pr[0]}</b> · clock ${before}/4 → ${after}/4</div>`; }
function tnCheckTip(r) { const b = r.bonus.map((x) => `<li><b>${x.label}:</b> ${x.value > 0 ? "+" : ""}${x.value}</li>`).join("");
  return `<h4>Negotiation Check</h4><b>${r.a.attr}:</b> 1d${r.a.size} → <b>${r.a.v}</b><br><b>${r.b.attr}:</b> 1d${r.b.size} → <b>${r.b.v}</b>${b ? `<br><b>Your answer:</b><ul style="margin:2px 0 0 14px;padding:0">${b}</ul>` : ""}
    <div style="margin-top:5px"><b>Total:</b> ${r.total} vs <b>DL ${r.dl}</b> (10 + its level − yours, at least 7)</div>
    <div style="margin-top:5px;opacity:.75">Accuracy bonuses don't count here (Apple o' Archer, etc.). Traits, Bonds and Silver Tongue do.</div>`; }
// the card: resolves when Confirm is clicked (auto mode: after a short look); invokes change r in place
async function tnCard(C, att, r, before) {
  if (!TF_PAGE || FAST) return r;
  tnCardCss(); const a = TM(), t = tmFoe(), live = tnLive(C);
  const root = document.createElement("div"); root.id = "tn-card-root"; $("screen").appendChild(root);
  const sc = W / 1920; root.style.transform = `translate(-50%, -50%) scale(${sc * 1.0})`;
  const pr = (x) => (x.media && x.media.getAttribute && x.media.getAttribute("src")) || "";
  const vid = (src, left) => `<div class="fud-bf-portrait-slot ${left ? "left" : "right"}"><video class="fud-bf-portrait-sprite" src="${src}" muted autoplay loop playsinline style="${left ? "" : "transform:scaleX(-1)"}"></video></div>`;
  let fp = 4, usedT = false, usedB = false;
  const draw = () => { root.innerHTML = `<div class="fud-bf-card" role="dialog" style="--tn-rgb:rgb(${att.rgb})">
    <div class="fud-bf-header">${vid(pr(t), true)}<div class="fud-bf-title-row"><img class="fud-bf-title-icon" src="${(META.sprites && META.sprites.ic_negotiate) || ""}" alt=""><span class="fud-bf-title">Negotiate</span></div>${vid(pr(a), false)}</div>
    <div class="fud-bf-subtitle"><span class="bullet">Objective</span></div>
    <div class="fud-bf-body">
      <fieldset class="fud-bf-section"><legend>Talk</legend><div class="fud-bf-attacker-row">
        <div class="left is-targets"><span class="fud-bf-role-tag">Creature</span><span class="t-name" style="color:#e36a6a">${tnEsc(tmName(t))}</span><span class="tn-att" style="background:rgb(${att.rgb})">${att.k.toUpperCase()}</span></div>
        <div class="mid"><i class="fa-solid fa-comments"></i></div>
        <div class="right is-attacker"><span class="fud-bf-role-tag">Tamer</span><span class="t-name">Keren</span></div></div></fieldset>
      <fieldset class="fud-bf-section tn-check"><legend>Negotiation Check · ${att.k[0].toUpperCase() + att.k.slice(1)}</legend><div class="fud-bf-acc"><div class="fud-bf-acc-row" data-fit="1">
        <span class="die-block"><i class="fa-solid ${TN_ICON[r.a.attr]}"></i> <span class="attr">${r.a.attr}</span> <span class="die-size">d${r.a.size}</span> <span class="die-result">${r.a.v}</span></span>
        <span class="plus">+</span>
        <span class="die-block"><i class="fa-solid ${TN_ICON[r.b.attr]}"></i> <span class="attr">${r.b.attr}</span> <span class="die-size">d${r.b.size}</span> <span class="die-result">${r.b.v}</span></span>
        ${r.bonus.map((b) => `<span class="bonus" style="${b.value < 0 ? "color:#b3261e;border-color:#d99" : ""}">${b.value > 0 ? "+" : "−"}${Math.abs(b.value)}</span>`).join("")}
        <span class="spacer"></span><span class="total-wrap"><span class="total">${r.total}</span></span><span class="tn-dl">vs DL ${r.dl}</span></div></div></fieldset>
      <fieldset class="fud-bf-section"><legend>Result</legend>${tnResultHtml(r, before, att)}</fieldset>
    </div>
    <div class="fud-bf-btn-row" style="position:relative">
      <div class="fud-btn fud-btn-invoke ${usedT || fp < 1 ? "tn-used" : ""}" data-inv="trait" role="button"><span class="btn-label"><span class="icon">🎭</span>Invoke Trait</span></div>
      <div class="fud-btn fud-btn-invoke ${usedB || fp < 1 ? "tn-used" : ""}" data-inv="bond" role="button"><span class="btn-label"><span class="icon">🤝</span>Invoke Bond</span></div>
      <span style="margin-left:auto;font-size:11px;opacity:.6;letter-spacing:.04em;white-space:nowrap;align-self:center"><i class="fa-solid fa-star" style="color:#14b8a6;margin-right:3px"></i>${fp}</span>
    </div>
    <div class="fud-bf-btn-row"><div class="fud-btn fud-btn-confirm" data-act="confirm" role="button">Confirm</div></div></div>`;
    const chk = root.querySelector(".tn-check"); let tip = null;
    chk.addEventListener("mouseenter", () => { tip = document.createElement("div"); tip.className = "tn-tip"; tip.innerHTML = tnCheckTip(r); root.appendChild(tip); tip.style.left = (root.querySelector(".fud-bf-card").offsetWidth + 8) + "px"; tip.style.top = chk.offsetTop + "px"; });
    chk.addEventListener("mouseleave", () => { if (tip) tip.remove(); tip = null; }); };
  draw();
  sfx("participant_enter", .35);
  await tween(200, EASE.outCubic, (u) => { root.style.opacity = u; root.style.transform = `translate(-50%, calc(-50% + ${(1 - u) * 14}px)) scale(${sc})`; });
  if (!live) { await wait(tv(C, "cardlook")); sfx("BattleCursor_4", .4); root.remove(); return r; }
  // interactive: invokes (a simplified stand-in for the game's own invoke panel, which stays as it is) and Confirm
  return await new Promise((done) => {
    root.addEventListener("click", async (ev) => {
      const inv = ev.target.closest("[data-inv]"), conf = ev.target.closest("[data-act=confirm]"), pick = ev.target.closest("[data-pick]");
      if (conf) { tnResync(); sfx("BattleCursor_4", .45); await tween(160, EASE.in, (u) => { root.style.opacity = 1 - u; }); root.remove(); done(r); return; }
      if (pick) { const p = pick.dataset.pick; root.querySelector(".tn-inv")?.remove();
        if (p === "cancel") return;
        sfx("Fabula_Point", .45); fp -= 1;
        if (p.startsWith("bond")) { usedB = true; r.bonus.push({ label: "Bond (" + p.split(":")[1] + ")", value: +p.split(":")[2] }); tnEval(r); sfx("Success_1", .3); draw(); return; }
        usedT = true; sfx("Dice", .5); const which = p.split(":")[1];
        for (let i = 0; i < 8; i++) { if (which !== "b") r.a.v = 1 + Math.floor(Math.random() * r.a.size); if (which !== "a") r.b.v = 1 + Math.floor(Math.random() * r.b.size); tnEval(r); draw(); await wait(55); }
        sfx("BattleCursor_4", .35); return; }
      if (inv && !inv.classList.contains("tn-used")) { sfx("BattleCursor_1", .35); root.querySelector(".tn-inv")?.remove();
        const box = document.createElement("div"); box.className = "tn-inv";
        box.innerHTML = inv.dataset.inv === "trait"
          ? `Invoke a Trait (1 FP): reroll which die?<br><button data-pick="t:a">${r.a.attr} (${r.a.v})</button><button data-pick="t:b">${r.b.attr} (${r.b.v})</button><button data-pick="t:ab">Both</button><button data-pick="cancel">Cancel</button>`
          : `Invoke a Bond (1 FP): + its strength<br><button data-pick="bond:Fjord:2">Fjord · +2</button><button data-pick="bond:Hina:1">Hina · +1</button><button data-pick="cancel">Cancel</button>`;
        root.querySelector(".fud-bf-btn-row").appendChild(box); }
    }); }); }
// the GM's free-narration prompt (roleplay answer): GM side only in the game; the page shows it so the pause can be felt
async function tnGmPause(C) { if (!TF_PAGE || FAST) return; const box = tnEl($("screen"), { right: "16px", top: "16px" }); box.className = "tn-gm"; box.style.position = "absolute"; box.style.pointerEvents = "auto";
  box.innerHTML = `GM · Free narration<small>The table plays out what the Tamer did. No bonus either way.</small><button>Continue</button>`;
  sfx("Bell3", .3);
  if (tnLive(C)) { await new Promise((res) => box.querySelector("button").addEventListener("click", res, { once: true })); tnResync(); } else await wait(tv(C, "gmwait"));
  box.remove(); }

// ── the move ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def("tn_flow", { who: "keren", boss: "tam", foes: 1, changes: [{ id: "r2-order", re: "the caster should move closer from the first text already", text: "New order: Negotiate → she walks up and the camera closes in → it asks → you answer → it replies → the card over the close-up → Confirm → the roll in the window → the clock and its reaction → back to the battle." }, { id: "r1-warp", re: "the caster warps in front of the target after the first choice", text: "Page bug: the beat clock counted the time you spent reading the question and the card, then jumped to catch up. It now re-anchors after every click, so the walk-up plays its full 0.9 s. The game has no such catch-up." }], name: "Negotiate · the whole flow (r3)", icon: "ic_negotiate",
  tag: "Objective → Negotiate · she walks up · it asks, you answer (±2), it replies · the Negotiation card (Trait / Bond) · the roll in the window · the clock and its reaction",
  intro: "Play: with \"You click\" the question, the card's Invoke Trait / Invoke Bond / Confirm and the critical and Pay / Refuse rows wait for your click, and the roll is random. With \"Auto\" every pick comes from the selects below (use it to compare outcomes). The walk-up, camera, window and verdict are the approved r2 Negotiate; new are the question, the Negotiation card, the roll in the window, the tier lines, the critical choice and the fumble.",
  rules: "◆ = the clock reacting to the roll (pips fill one per section, stay put on a miss, one drains on a fumble). The roll on the card IS the roll: the window replays it, nothing is rolled twice. Sections: pass = 1, pass by 3+ = 2, pass by 6+ = 3; a critical adds a choice (+2 sections or Haggle: roll the price die twice, keep the lower). House rule: the answer gives +2 in tune / −2 clash; a fumble costs 1 section and the creature targets the Tamer on its next turn.",
  tune: [TO("mode", "Play", ["You click (random roll)", "Auto (the picks below)"], 0), TO("att", "Attitude", TM_ATT_OPTS, 1), T("q", "Question (1 or 2)", 1, 1, 2, 1),
    TO("ans", "Auto: your answer", TN_ANS, 0), TO("tier", "Auto: the roll", TN_TIERS, 3), T("seed", "Auto: dice variant", 1, 1, 9, 1), T("lvdiff", "Its level − yours (DL = 10 + this, min 7)", 0, -10, 8, 1),
    T("before", "Clock pips already lit", 1, 0, 3, 1), TO("critpick", "Auto: critical choice", TN_CRIT_OPTS, 0), TO("payans", "Auto: clock full answer", ["Pay", "Refuse"], 0),
    TO("dice", "The roll in the window", ["Dice tumble, then land", "Result only", "Off (card only)"], 0), T("tumble", "Dice tumble (ms)", 520, 200, 1200, 20), T("platehold", "Result hold (ms)", 900, 300, 2000, 20),
    T("tick", "Gap between pips (ms)", 260, 100, 600, 10), T("cardlook", "Auto: card on screen (ms)", 1600, 600, 4000, 50), T("gmwait", "Auto: GM narration pause (ms)", 1200, 400, 4000, 50),
    tmOpenT(), T("walk", "Walk up (ms)", 900, 400, 1600, 20), T("steps", "Footsteps", 5, 2, 9, 1), T("gap", "Stops this far from it (px)", 230, 140, 400, 5),
    T("zoom", "Camera push (x)", 1.75, 1.2, 3, .05), T("camoff", "Camera aim: toward Keren (px)", 55, -40, 160, 5), T("camy", "Camera aim: height on its body (0 feet, 1 head)", .04, 0, .8, .02), T("dim", "Field dim (0-1)", .55, 0, .9, .05), T("fade", "Others fade to (0-1)", .12, 0, .6, .02),
    T("up", "It steps up (px)", 45, 0, 120, 5), T("upms", "Step up (ms)", 380, 150, 800, 10),
    T("win", "Window slides in (ms)", 220, 100, 500, 10), T("char", "Letter speed (ms)", 26, 12, 70, 2), T("box", "Box hold (ms)", 700, 300, 1800, 20),
    T("dwell", "Auto: answer cursor dwell (ms)", 520, 200, 1200, 20), T("lunge", "Fumble lunge (px)", 90, 30, 200, 5), T("back", "Pull back to the battle (ms)", 700, 300, 1400, 20), T("hold", "Hold after (ms)", 250, 0, 1000, 20)],
  beats: [
    { name: "Seal opens · walks up", note: "right after Objective → Negotiate and the target: the approved r2 opening (the seal clicks open, she walks up, the camera isolates the talk, it steps up), now BEFORE the question", run: async (C) => {
      const a = TM(), t = tmFoe(); tmReset(a, t); C.before = tv(C, "before"); await tmOpen(C);
      const dir = tmDir(OX(t), OX(a), -face(t)), ms = tv(C, "walk"); C.dir = dir; sfx("DashA", .28); dustBurst(feet(a), { n: 5, s: a.s * .6 });
      const gx = OX(t) + dir * tv(C, "gap") * t.s, gy = OY(t) + 6 * t.s, up = tv(C, "up") * t.s;
      const cam = { x: OX(t) + dir * (up * .5 + tv(C, "camoff") * t.s), y: OY(t) - hgt(t) * tv(C, "camy"), z: tv(C, "zoom") };
      lean(a, 3 * dir, 200).catch(() => {});
      await Promise.all([tmWalk(a, gx, gy, ms, tv(C, "steps")), FCAM.to(cam, ms + tv(C, "upms"), EASE.sine), fdim(tv(C, "dim"), ms), tmDimOthers(C, [a, t], tv(C, "fade"), ms * .8)]);
      lean(a, 0, 160).catch(() => {});
      sfx("DashA", .18, .9); squash(t, 1.06, .94, 90).then(() => squash(t, 1, 1, 200)).catch(() => {});
      await moveActor(t, OX(t) + C.dir * up, OY(t), tv(C, "upms"), EASE.out, { hop: 6 * t.s }); sfx("SE_footstamp2", .2); await wait(120); } },
    { name: "It asks · you answer", note: "in the close-up: the window slides in with its question; 2 answers + Do Something Else...; it replies to your pick (the roleplay answer first pauses for the GM's free narration); the window slides out for the card", run: async (C) => {
      const a = TM(), t = tmFoe(), att = tmAtt(C); C.q = tnQ(att.k, tv(C, "q") - 1);
      C.msg = tmMsg(tmName(t), att, C.before); await C.msg.open(tv(C, "win"));
      tmGesture(t, att, a).catch(() => {}); await C.msg.say(C.q.text, tv(C, "char"), 200);
      const opts = [C.q.a[0][0], C.q.a[1][0], tnL("RP-LABEL", TN_RP_LABEL)], autoAns = tv(C, "ans"), autoSlot = autoAns === 2 ? 2 : autoAns === 0 ? C.q.fit : 1 - C.q.fit;
      const slot = await tnRows(C, C.msg, att, opts, autoSlot, tv(C, "dwell"));
      C.slot = slot; C.ans = slot === 2 ? 2 : slot === C.q.fit ? 0 : 1;
      if (C.ans === 2) await tnGmPause(C);
      const line = C.slot === 2 ? tnLine(att.k, "rp") : C.q.a[C.slot][1];
      tmGesture(t, att, a).catch(() => {}); if (C.ans === 1) { flashActor(t, "#999", 260).catch(() => {}); }
      await C.msg.say(line, tv(C, "char"), tv(C, "box") * .8);
      await C.msg.close(160); } },
    { name: "The Negotiation card", note: "the BD action card over the close-up: the attitude's pair vs DL, your answer as a bonus row, the sections it would fill, the price; Invoke Trait / Bond (FP) can still change the roll; Confirm goes on", run: async (C) => {
      const att = tmAtt(C); if (C.ans == null) C.ans = tv(C, "ans"); if (C.before == null) C.before = tv(C, "before");
      C.roll = tnRoll(C, att, C.ans, tnLive(C) ? null : tv(C, "tier"));
      C.roll = await tnCard(C, att, C.roll, C.before); } },
    { name: "The roll", note: "the window slides back in: the card's own roll, the two dice tumble and land, the total, vs DL, the stamp (PASS / MISS / CRITICAL / FUMBLE) with the sections", run: async (C) => {
      const t = tmFoe(), att = tmAtt(C); if (!C.roll) C.roll = tnRoll(C, att, C.ans == null ? tv(C, "ans") : C.ans, tv(C, "tier"));
      C.msg = tmMsg(tmName(t), att, C.before == null ? tv(C, "before") : C.before); await C.msg.open(tv(C, "win"));
      const S = C.msg; if (S && S.txt) { S.txt.textContent = "Negotiation Check"; S.txt.style.opacity = .75; } await tnPlate(C, S, att, C.roll); if (S && S.txt) S.txt.style.opacity = 1; } },
    { name: "The verdict", gate: true, note: "pips fill one per section (pass), stay (miss) or one drains (fumble: it lunges, the Tamer is marked as its next target); its tier line; a critical asks +2 or Haggle; a full clock asks its price, Pay / Refuse", run: async (C) => {
      const a = TM(), t = tmFoe(), att = tmAtt(C), r = C.roll, S = C.msg; if (C.plate) { const P = C.plate; tween(160, EASE.in, (u) => { P.style.opacity = 1 - u; }).then(() => P.remove()).catch(() => {}); } if (S.txt) S.txt.style.right = "130px";
      let filled = C.before;
      if (r.tier === "fumble") { const line = tnLine(att.k, "fumble"); sfx("Monster2", .3); flashActor(t, "#e83848", 300).catch(() => {}); S.say(line, tv(C, "char") * .8, 0).catch(() => {}); await wait(Math.min(420, line.length * tv(C, "char") * .5));
        markGate(); sfx("DashA", .4); const x0 = OX(t), z0 = FCAM.z; lean(t, 10 * C.dir, 90).catch(() => {});
        await moveActor(t, x0 + C.dir * tv(C, "lunge") * t.s, OY(t), 150, EASE.in); shake(6, 220).catch(() => {}); S.jolt(); sfx("SE_BTL_HitBlowM", .35);
        FCAM.to({ z: z0 * 1.08 }, 80, EASE.out).then(() => FCAM.to({ z: z0 }, 300, EASE.sine)).catch(() => {});
        hitReact(a, "light"); slide(a, a.dx + C.dir * 30 * a.s, 200, a.dy, EASE.out).catch(() => {}); dustBurst(feet(a), { n: 6, s: a.s * .7 });
        if (filled > 0) { await wait(120); sfx("Cancel1", .3); tnDrain(S, att, filled - 1); filled -= 1; }
        tnMark(a); sfx("Stare", .25);
        await moveActor(t, x0, OY(t), 320, EASE.sine); lean(t, 0, 200).catch(() => {}); await wait(Math.max(0, line.length * tv(C, "char") * .8 - 400) + tv(C, "box")); C.filled = filled; return; }
      if (r.tier === "miss") { markGate(); sfx("Cancel1", .22); lean(t, -6 * C.dir, 160).then(() => lean(t, 0, 220)).catch(() => {}); await S.say(tnLine(att.k, "miss"), tv(C, "char"), tv(C, "box")); C.filled = filled; return; }
      // pass / strong / crit: the pips, one per section
      markGate(); let n = r.sections;
      for (let i = 0; i < n && filled < 4; i++) { S.fill(filled, filled + 1 >= 4); filled += 1; sfx(i === 0 ? "Success_1" : "clock_advance", .3); if (i === 0) sfx("clock_advance", .25); await wait(tv(C, "tick")); }
      twinkles(tmHead(t), { n: 5, r: 26 * t.s, rgb: att.rgb }); lean(t, 12 * C.dir, 220).then(() => lean(t, 0, 260)).catch(() => {});
      await S.say(tnLine(att.k, r.tier === "crit" ? "crit" : r.tier), tv(C, "char"), 160);
      if (r.tier === "crit" && filled < 4) { const pick = await tnRows(C, S, att, TN_CRIT_OPTS, tv(C, "critpick"), tv(C, "dwell"));
        if (pick === 0) { for (let i = 0; i < 2 && filled < 4; i++) { S.fill(filled, filled + 1 >= 4); filled += 1; sfx("clock_advance", .3); await wait(tv(C, "tick")); } }
        else { C.haggle = true; sfx("Coin", .3); } }
      else if (r.tier === "crit") { C.haggle = true; }
      C.filled = filled;
      if (filled >= 4) { await wait(220); sfx("clock_success", .3); flashActor(t, att.hex, 420).catch(() => {}); await wait(tv(C, "box") * .5);
        await S.say(tnLine(att.k, "price"), tv(C, "char"), 80);
        // the price die: the game hands over its own roll (C.pd) and multiplier (C.pmul, elite × 2); the page rolls a seeded pair
        const pr = TN_PRICE[att.k], d1 = C.pd ? C.pd[0] : 1 + ((tv(C, "seed") * 5) % 6), d2 = C.pd ? C.pd[1] : 1 + ((tv(C, "seed") * 3 + 2) % 6), die = C.haggle ? Math.min(d1, d2) : d1, mul = C.pmul || { MP: 5, HP: 5, zenit: 50, IP: 1 }[pr[0]];
        const cost = `${die * mul} ${pr[0]}` + (C.haggle ? ` (haggled: ${d1}, ${d2} → ${die})` : "");
        const pick = await tnRows(C, S, att, ["Pay", "Refuse"], tv(C, "payans"), tv(C, "dwell"), { sub: [[cost, pr[2]], null] });
        sfx(pick ? "Cancel1" : "Coin", .3); C.paid = pick === 0; await wait(200); return; }
      await wait(tv(C, "box")); } },
    { name: "Back to the battle", note: "the window closes; the camera pulls back; on a full clock the approved 'recruited or refused' move chains on", run: async (C) => { const a = TM(), t = tmFoe(), ms = tv(C, "back");
      if (C.msg) await C.msg.close(180);
      sfx("DashA", .18, .9);
      await Promise.all([FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, ms, EASE.sine), fdim(0, ms), tmDimOthers(C, [a, t], 1, ms), goHome(a, ms, { hop: 6 }), goHome(t, ms * .85, { hop: 4 })]);
      lean(a, 0, 120).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ── page: only this move on the page; the Lines card ───────────────────────────────────────────────────────────────────────────────
if (TF_PAGE) {
  for (const k of [...SKL]) if (k !== "tn_flow") { SKL.splice(SKL.indexOf(k), 1); }
  const mount = () => { const low = document.querySelector(".lower"); if (!low) return setTimeout(mount, 200);
    const card = document.createElement("section"); card.className = "card"; card.id = "tn-lines";
    card.innerHTML = `<h2>Lines (edit here, they play live)</h2>
      <p class="muted" style="margin:0 0 8px">Every line in this flow, with an id. Type over any box; the next play uses it. Your edits stay in this browser. Press Send and your changed lines go with the review; "Copy my edits" copies just the changed lines (id / was / now) if you'd rather paste them.</p>
      <div style="display:flex;gap:8px;margin-bottom:8px"><button id="tn-copy">Copy my edits</button><button id="tn-reset">Reset all lines</button><span id="tn-copied" class="muted"></span></div>
      <table style="width:100%;border-collapse:collapse;font-size:13px"><tbody>${tnLineList().map(([id, who, d]) => `<tr><td style="padding:3px 8px 3px 0;white-space:nowrap;vertical-align:top;opacity:.8"><b>${id}</b><br><span style="font-size:11.5px">${tnEsc(who)}</span></td><td style="width:100%;padding:3px 0"><textarea data-id="${id}" rows="1" style="width:100%;box-sizing:border-box;font:inherit;padding:4px 6px;resize:vertical">${tnEsc(TN_EDITS[id] != null ? TN_EDITS[id] : d)}</textarea></td></tr>`).join("")}</tbody></table>`;
    low.insertBefore(card, low.firstChild);
    const dflt = Object.fromEntries(tnLineList().map(([id, , d]) => [id, d]));
    card.addEventListener("input", (e) => { const ta = e.target.closest("textarea"); if (!ta) return; const id = ta.dataset.id;
      if (ta.value === dflt[id]) delete TN_EDITS[id]; else TN_EDITS[id] = ta.value; try { localStorage.setItem(TN_EDIT_KEY, JSON.stringify(TN_EDITS)); } catch (er) { /* */ } });
    const editsText = () => Object.entries(TN_EDITS).map(([id, v]) => `${id}\n  was: ${dflt[id]}\n  now: ${v}`).join("\n");
    window.__TN_EDITS = () => ({ ...TN_EDITS });
    window.__REVIEW_EXTRA = () => (Object.keys(TN_EDITS).length ? { editedLines: Object.fromEntries(Object.entries(TN_EDITS).map(([id, v]) => [id, { was: dflt[id], now: v }])) } : null);
    card.querySelector("#tn-copy").addEventListener("click", async () => { const t = editsText() || "(no edits)"; try { await navigator.clipboard.writeText(t); card.querySelector("#tn-copied").textContent = "Copied."; } catch (er) { const ta = document.createElement("textarea"); ta.value = t; ta.rows = 6; ta.style.width = "100%"; card.querySelector("#tn-copied").replaceWith(ta); ta.select(); } });
    card.querySelector("#tn-reset").addEventListener("click", () => { TN_EDITS = {}; try { localStorage.removeItem(TN_EDIT_KEY); } catch (er) { /* */ } card.querySelectorAll("textarea").forEach((ta) => { ta.value = dflt[ta.dataset.id]; }); });
  };
  mount();
}
