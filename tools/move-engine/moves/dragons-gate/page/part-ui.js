// ───────── Dragon's Gate page · stage set-up, reset + run + move list (from the Deva page's part-ui)
const CTXS = {};
const DIM2 = document.getElementById("dim2");
// the field's particle canvases reach the Front side (negative stage x) and the top of the wall: 1000 px either side, 300 above
for (const id of ["fparts", "hparts", "gparts"]) { const c = $(id); c.width = W + 2000; c.height = H + 500; c._ox = 1000; c._oy = 300;
  Object.assign(c.style, { left: "-1000px", top: "-300px", width: (W + 2000) + "px", height: (H + 500) + "px" }); }
// the party: where each hero stands for the chosen split (feet on the stage), Front heroes turned to face the wall
let SPLIT = "3-1";
function placeParty() { const S = window.DG_SPOTS[SPLIT];
  for (const p of PARTY) { const [side, x, y] = S[p.id]; p.side = side; p.foot = { x, y }; p.flip = p.baseFlip = side === "front" ? -1 : 1; footPlace(p); } }
function footPlace(a) { if (!a.foot) return; a.cx = a.x = a.foot.x; a.y = a.foot.y; a.cy = a.y - a.hb / 2; a.s = tokenScaleAt(a.y);
  a.el.style.left = a.x + "px"; a.el.style.top = a.y + "px"; a.el.style.zIndex = Math.round(a.y); setPos(a, a.dx, a.dy); }
for (const p of PARTY) { const m = p.media; m.addEventListener("loadedmetadata", () => footPlace(p)); m.addEventListener("load", () => footPlace(p)); }
placeParty();
// the view: which side the camera shows, and which look of the Gate stands there
function sideFor(k) { const s = SK[k]; if (!s) return "front"; if (s.view) return s.view({ cfg: Object.fromEntries(s.tune.map((t) => [t.k, t.v])) }); return s.side === "behind" ? "behind" : "front"; }
for (const k of ["gateBT", "gateFT"]) { ACT[k].flip = ACT[k].baseFlip = 1; setPos(ACT[k], 0, 0); }
function showView(v) { DG.view = v; const T = !!DG.turned; ACT.gateF.el.style.display = v === "front" && !T ? "" : "none"; ACT.gateB.el.style.display = v === "behind" && !T ? "" : "none";
  ACT.gateBT.el.style.display = v === "front" && T ? "" : "none"; ACT.gateFT.el.style.display = v === "behind" && T ? "" : "none";
  const c = DG_VIEW[v]; FCAM.set({ x: c.x, y: c.y, z: 1, r: 0 }); $("sidetag").textContent = v === "front" ? "Front · the Gate's face" : "Behind · the Gate's back"; $("sidetag").dataset.side = v; }
function resetStage() {
  if (DIM2.parentElement !== $("shake")) $("shake").insertBefore(DIM2, $("screen"));
  RUN++; FAST = false; rumble(false); speedLines(false);
  LOOPS.forEach((a) => { try { a.pause(); } catch (e) {} }); LOOPS.length = 0;
  CLIPS.forEach((v) => { releaseVideos(v); v.remove(); }); CLIPS.length = 0;
  for (const id of ["ffx", "fground", "dactors", "dfx", "dground", "dtint"]) { releaseVideos($(id)); [...$(id).children].forEach((c) => { if (c.id !== "gparts") c.remove(); }); }
  [...$("factors").children].forEach((c) => { if (!c.classList.contains("actor")) { releaseVideos(c); c.remove(); } });
  [...$("screen").children].forEach((c) => { if (!["vig", "iris", "black", "flash", "sparts", "sidetag"].includes(c.id)) c.remove(); });
  DIM2.hidden = true;
  for (const k of Object.keys(PARTS)) PARTS[k].length = 0;
  TIMERS.forEach(clearInterval); TIMERS.length = 0; hcReset(); [...DNL.children].forEach((c) => { if (c.id !== "hc") c.remove(); }); DN_SLOT.clear();
  crashPose(false); turnFrame(null); DG.glow = 0; DG.turned = false; document.querySelectorAll(".dgpar").forEach((b) => b.remove()); if ($("fieldgl")) $("fieldgl").style.filter = "";
  for (const a of Object.values(ACT)) { if (a.media._fl) a.media._fl.stop(); clearTimeout(a.hurtT); a.hurtHold = false;
    if (a.media.getAttribute("src") !== a.src) { a.media.src = a.src; a.media.loop = true; if (a.media.play) a.media.play().catch(() => {}); }
    a.el.style.clipPath = ""; a.media.style.transform = ""; a.faded = false; a.rot = 0; a.flip = a.baseFlip; a.lift = 0; a.kx = 1; a.ky = 1; a.stone = false; a.flat = false;
    a.el.style.opacity = 1; a.media.style.filter = ""; a.s = tokenScaleAt(a.y); a.el.style.zIndex = Math.round(a.y); setPos(a, 0, 0); }
  $("flash").style.opacity = 0; $("black").style.opacity = 0; $("vig").style.opacity = 0; $("fdim").style.opacity = 0; $("fdim").style.background = "#000";
  $("shake").style.transform = "";
  if (typeof resetExtra === "function") resetExtra();
  showView(sideFor(CUR));
  BEAT = -1; renderBeats();
}
let TOTAL = null;
async function play(from = 0) {
  resetStage(); const key = CUR, sk = SK[key]; const C = { cfg: Object.fromEntries(sk.tune.map((t) => [t.k, t.v])) }; CTXS[key] = C;
  const rid = RUN; GATE_AT = null; T0 = performance.now(); renderMeta();
  try {
    for (let i = 0; i < sk.beats.length; i++) {
      FAST = i < from; if (i === from) T0 = performance.now();
      BEAT = i; renderBeats(); await sk.beats[i].run(C); live(rid);
    }
    FAST = false; BEAT = -1; renderBeats(); TOTAL = performance.now() - T0; renderMeta();
    await wait(700); if (rid === RUN) { const g = GATE_AT, t = TOTAL; resetStage(); GATE_AT = g; TOTAL = t; renderMeta(); }
  } catch (e) { FAST = false; if (e !== ABORT) console.error(e); }
}

// ───────── UI: groups → moves
CUR = "crash";
const BUDGET = { crash: "High budget · new charge pose", breath: "Medium budget", fang: "Low budget", grasp: "Low budget", lash: "Low budget", spit: "Low budget", settle: "Low budget" };
function pickSkill(k) { CUR = k; resetStage(); GATE_AT = null; TOTAL = null; renderAll(); }
function renderSkills() { const box = $("skills"); box.innerHTML = "";
  const split = document.createElement("div"); split.className = "splitrow";
  split.innerHTML = `<span class="lbl">Party</span>` + [["3-1", "3 Front · 1 Behind"], ["2-2", "2 Front · 2 Behind"]].map(([k, n]) => `<button class="chip" data-split="${k}" aria-pressed="${k === SPLIT}">${n}</button>`).join("");
  split.querySelectorAll("button").forEach((b) => b.onclick = () => { SPLIT = b.dataset.split; placeParty(); resetStage(); renderSkills(); });
  box.appendChild(split);
  for (const [g, gname] of Object.entries(GROUPS)) { const keys = SKL.filter((k) => SK[k].boss === g); if (!keys.length) continue;
    const h = document.createElement("div"); h.className = "grp"; h.textContent = gname; box.appendChild(h);
    for (const k of keys) { const s = SK[k]; const btn = document.createElement("button"); btn.className = "skill"; btn.setAttribute("aria-current", k === CUR);
      btn.innerHTML = `<img src="${M.sprites[s.icon]}" alt=""><span><b>${s.name}</b><small>${s.tag}</small></span>`;
      btn.onclick = () => { const top = box.scrollTop; pickSkill(k); $("skills").scrollTop = top; play(0); }; box.appendChild(btn); } } }
function renderSheet() { const s = SK[CUR];
  $("sheet").innerHTML = `<div><div class="title"><b>${s.name}</b> <span class="muted">${GROUPS[s.boss]} · ${s.tag}</span></div>
    <p><span class="stchip new">round 1 · needs review</span> <span class="stchip bud">${BUDGET[CUR] || ""}</span></p><p>${s.intro}</p>${s.rules ? `<p class="muted">${s.rules}</p>` : ""}
    <h3 style="margin-top:12px">Beats · jump to any one</h3><ol class="beats" id="beats"></ol><div class="tlmeta" id="tlmeta"></div></div>
    <div><h3>Tuning</h3><div class="tune" id="tune">${s.tune.length ? "" : '<p class="muted" style="margin:0">No sliders on this one.</p>'}</div></div>`;
  const tb = $("tune"); s.tune.forEach((t) => { const id = "tn-" + CUR + "-" + t.k; const l = document.createElement("label"); l.setAttribute("for", id);
    if (t.opts) { l.innerHTML = `<span>${t.label}</span><output id="${id}-o"></output><select id="${id}" style="grid-column:1/-1;width:100%;padding:4px 6px;font:inherit">${t.opts.map((o, i) => `<option value="${i}"${i === t.v ? " selected" : ""}>${o}</option>`).join("")}</select>`;
      tb.appendChild(l); l.querySelector("select").onchange = (e) => { t.v = +e.target.value; resetStage(); }; return; }
    l.innerHTML = `<span>${t.label}</span><output id="${id}-o">${t.v}</output><input type="range" id="${id}" min="${t.min}" max="${t.max}" step="${t.step}" value="${t.v}">`;
    tb.appendChild(l); l.querySelector("input").oninput = (e) => { t.v = +e.target.value; $(id + "-o").textContent = t.v; }; });
  renderBeats(); renderMeta(); }
function renderBeats() { const ol = $("beats"); if (!ol) return; const s = SK[CUR]; ol.innerHTML = "";
  s.beats.forEach((b, i) => { const li = document.createElement("li"); if (i === BEAT) li.className = "now"; if (b.gate) li.classList.add("gatebeat");
    li.innerHTML = `<span><b>${b.name}</b>${b.note ? ` <em>· ${b.note}</em>` : ""}</span>`; const go = document.createElement("button"); go.className = "go"; go.textContent = "▶ from here"; go.onclick = () => play(i); li.appendChild(go); ol.appendChild(li); }); }
function renderMeta() { const m = $("tlmeta"); if (!m) return; const f = (v) => (v / 1000).toFixed(2) + " s";
  m.innerHTML = (GATE_AT != null ? `Hit lands at <b style="color:var(--bug)">${f(GATE_AT)}</b>` : "Hit lands at the ◆ beat") + (TOTAL != null ? ` · whole move ${f(TOTAL)} (at ${SPEED}× speed, from the chosen beat)` : ""); }
function renderAll() { renderSkills(); renderSheet(); $("stagetag").textContent = "Dragon's Gate hall · 3D stage · " + SK[CUR].name; }

{ const t = document.createElement("div"); t.id = "sidetag"; $("screen").appendChild(t); }
{ const sk = $("skills"), panel = sk.parentElement; for (const el of [$("play"), panel.querySelector(".row2")]) if (el) panel.insertBefore(el, sk);
  Object.assign(sk.style, { maxHeight: "min(64vh, 640px)", overflowY: "auto", paddingRight: "4px" });
  Object.assign(panel.style, { position: "sticky", top: "8px", alignSelf: "start" });
  const o = $("opts"); if (o) o.remove(); }
$("play").onclick = () => play(0);
$("speed").onchange = (e) => SPEED = +e.target.value;
$("sound").onchange = (e) => SOUND = e.target.checked;
$("sway").onchange = (e) => { SWAY = e.target.checked; };
window.__LB = { SK, SKL, pickSkill, play: (i = 0) => play(i), state: () => ({ RUN, BEAT, GATE_AT, TOTAL, CUR, view: DG.view }), ACT, DG, setSplit: (k) => { SPLIT = k; placeParty(); resetStage(); } };
setTimeout(() => { pickSkill(CUR); }, 300);
