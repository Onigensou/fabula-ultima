// ============================================================================
// Time System — HUD (Mystery of Mistilteinn, M2; placeholder look, final in M3).
//
//  • Chip, top right (Persona-style date panel): date · weekday, period, weather.
//  • Pocket Watch button on the chip: Main Controller + GM only → picker of the
//    next four periods (spec M2_SYSTEMS §1.2) → FU.Time.request("watch").
//  • Calendar page (click the date): month grid, past weather, 3-day forecast
//    (natural weather only, never the fog), weekly markers.
//  • Time-skip transition on every client: watch hands spin; when the day
//    changes, calendar pages flip to the new date (Persona day change).
//  • GM: right-click the chip for controls (advance, sleep, weather, pause).
// Shown only on exploration / dungeon / camp scenes while the feature is on.
// ============================================================================

const ID = "fu-time-hud";
const MOD = "fabula-ultima-companion";
const SHOW_MODES = new Set(["exploration", "dungeon", "camp", "stealth"]);
const T = () => globalThis.FU?.Time;

// ── icons (inline SVG, currentColor) ────────────────────────────────────────
const svg = (body, vb = "0 0 24 24") => `<svg viewBox="${vb}" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON = {
  clear: svg(`<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>`),
  cloudy: svg(`<path d="M7 18h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 18z"/>`),
  rain: svg(`<path d="M7 14h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>`),
  storm: svg(`<path d="M7 13h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.3A3.4 3.4 0 0 0 7 13z"/><path d="M12.5 14l-2.5 4h3l-2 4"/>`),
  fog: svg(`<path d="M4 8h13M6 12h14M3 16h12M7 20h10"/>`),
  snow: svg(`<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>`),
  morning: svg(`<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 6v3M5.2 10.2l1.6 1.6M18.8 10.2l-1.6 1.6"/>`),
  afternoon: svg(`<circle cx="12" cy="12" r="4.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>`),
  evening: svg(`<path d="M3 17h18M6.5 17a5.5 5.5 0 0 1 11 0M8 21h8"/><path d="M12 7v3"/>`),
  night: svg(`<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>`),
  watch: svg(`<circle cx="12" cy="13" r="7.5"/><path d="M12 13V9.2M12 13l2.6 1.6M10 3.5h4M12 3.5v2"/>`),
};
const P_LABEL = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" };
const W_LABEL = { clear: "Clear", cloudy: "Cloudy", rain: "Rain", storm: "Storm", fog: "Fog", snow: "Snow" };

const CSS = `
#${ID}{position:fixed;top:10px;z-index:70;display:none;font-family:Cinzel,"Palatino Linotype",Georgia,serif;color:#3b2a1a;user-select:none}
#${ID}.on{display:block}
#${ID} .ft-chip{display:flex;align-items:stretch;gap:0;background:linear-gradient(#f4e6c6,#e6d0a3);border:1.5px solid #7a5a32;border-radius:10px;box-shadow:0 3px 10px rgba(30,18,8,.45),inset 0 1px 0 #fff6e0;overflow:hidden}
#${ID} .ft-date{padding:6px 12px 6px 12px;cursor:pointer;line-height:1.1;min-width:150px}
#${ID} .ft-date b{display:block;font-size:17px;letter-spacing:.5px}
#${ID} .ft-date small{font-size:12px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
#${ID} .ft-now{display:flex;align-items:center;gap:8px;padding:0 12px;background:rgba(122,90,50,.12);border-left:1px solid rgba(122,90,50,.35);font-size:15px}
#${ID} .ft-now .ic{font-size:21px;display:grid}
#${ID} .ft-now .w{font-size:21px;display:grid}
#${ID} .ft-now.fog{color:#4b5560}
#${ID} .ft-watch{all:unset;display:none;place-items:center;width:42px;cursor:pointer;font-size:22px;border-left:1px solid rgba(122,90,50,.35);color:#6b4a1f}
#${ID}.can-watch .ft-watch{display:grid}
#${ID} .ft-watch:hover{background:rgba(255,240,200,.6)}
#${ID} .ft-pop{position:absolute;left:0;top:calc(100% + 8px);min-width:260px;background:#f6ead0;border:1.5px solid #7a5a32;border-radius:10px;box-shadow:0 8px 24px rgba(20,12,4,.5);padding:10px;display:none}
#${ID} .ft-pop.on{display:block}
#${ID} .ft-pop h4{margin:0 0 6px;font-size:14px;letter-spacing:2px;text-transform:uppercase;color:#6b4a1f;border:0}
#${ID} .ft-opt{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;width:100%;padding:7px 9px;border-radius:7px;cursor:pointer;font-size:15px}
#${ID} .ft-opt:hover,#${ID} .ft-opt:focus{background:rgba(122,90,50,.16)}
#${ID} .ft-opt .ic{font-size:19px;display:grid}
#${ID} .ft-opt .grow{flex:1}
#${ID} .ft-opt .w{font-size:18px;display:grid;opacity:.85}
#${ID} .ft-note{font:italic 12px Georgia,serif;opacity:.7;margin-top:6px}
#${ID} .ft-row{display:flex;gap:6px;flex-wrap:wrap}
#${ID} .ft-btn{all:unset;cursor:pointer;padding:4px 8px;border:1px solid #7a5a32;border-radius:6px;font-size:13px}
#${ID} .ft-btn:hover{background:rgba(122,90,50,.16)}
#fu-time-cal{position:fixed;inset:0;z-index:100;display:grid;place-items:center;background:rgba(15,10,5,.55)}
#fu-time-cal .cal{width:min(760px,92vw);background:#f4e6c6;border:2px solid #7a5a32;border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.6);padding:18px 20px;font-family:Cinzel,Georgia,serif;color:#3b2a1a}
#fu-time-cal header{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}
#fu-time-cal header b{font-size:24px;letter-spacing:1px}
#fu-time-cal .grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}
#fu-time-cal .wd{font-size:11px;text-align:center;letter-spacing:1px;text-transform:uppercase;opacity:.7}
#fu-time-cal .d{min-height:64px;border:1px solid rgba(122,90,50,.35);border-radius:6px;padding:4px 5px;background:rgba(255,250,235,.55);position:relative;font-size:13px}
#fu-time-cal .d.past{background:rgba(160,140,110,.18);color:#6d5c47}
#fu-time-cal .d.today{outline:2.5px solid #b0302a;background:#fff8e6}
#fu-time-cal .d.out{opacity:.25}
#fu-time-cal .d .n{font-weight:700}
#fu-time-cal .d .w{position:absolute;right:5px;top:4px;font-size:17px}
#fu-time-cal .d .w.fc{opacity:.55}
#fu-time-cal .d .m{display:block;font:11px Georgia,serif;margin-top:16px;color:#7a3b16}
#fu-time-cal footer{display:flex;justify-content:space-between;align-items:center;margin-top:12px;font:13px Georgia,serif}
#fu-time-fx{position:fixed;inset:0;z-index:99;pointer-events:none;display:grid;place-items:center;opacity:0;transition:opacity .45s;background:radial-gradient(circle,rgba(30,20,10,.55),rgba(10,6,2,.92))}
#fu-time-fx.on{opacity:1}
#fu-time-fx .face{width:180px;height:180px;border-radius:50%;border:5px solid #c9a35a;background:radial-gradient(#f6ecd4,#d9c49a);position:relative;box-shadow:0 0 40px rgba(240,200,120,.35)}
#fu-time-fx .face i{position:absolute;left:50%;bottom:50%;width:4px;margin-left:-2px;background:#3b2a1a;border-radius:2px;transform-origin:50% 100%}
#fu-time-fx .face i.h{height:48px}
#fu-time-fx .face i.m{height:70px;width:3px;margin-left:-1.5px}
#fu-time-fx .page{position:absolute;width:220px;padding:18px 0;text-align:center;background:#f6ecd4;border:2px solid #7a5a32;border-radius:8px;font-family:Cinzel,Georgia,serif;color:#3b2a1a;box-shadow:0 10px 30px rgba(0,0,0,.5);transform-origin:50% 0;opacity:0}
#fu-time-fx .page b{display:block;font-size:44px;line-height:1}
#fu-time-fx .page small{display:block;font-size:15px;letter-spacing:2px;text-transform:uppercase;margin-top:6px}
#fu-time-fx .page .w{font-size:30px;margin-top:8px;display:grid;place-items:center}
#fu-time-fx .label{position:absolute;top:calc(50% + 120px);font:20px Cinzel,Georgia,serif;color:#f6ecd4;letter-spacing:3px;text-shadow:0 2px 6px #000}
`;

let el = null;

function sceneMode() {
  try { return window.oni?.FabulaConfig?.readGeneral?.(canvas?.scene)?.sceneMode ?? "none"; } catch { return "none"; }
}

function ensure() {
  if (el) return el;
  if (!document.getElementById(`${ID}-css`)) { const s = document.createElement("style"); s.id = `${ID}-css`; s.textContent = CSS; document.head.appendChild(s); }
  el = document.createElement("div");
  el.id = ID;
  el.innerHTML = `<div class="ft-chip">
      <div class="ft-date" data-a="cal" title="Calendar"><b></b><small></small></div>
      <div class="ft-now"><span class="ic"></span><span class="p"></span><span class="w"></span></div>
      <button class="ft-watch" data-a="watch" title="Pocket Watch">${ICON.watch}</button>
    </div>
    <div class="ft-pop"></div>`;
  document.body.appendChild(el);
  el.addEventListener("click", onClick);
  el.querySelector(".ft-chip").addEventListener("contextmenu", (ev) => { if (game.user.isGM) { ev.preventDefault(); openGmPanel(); } });
  document.addEventListener("pointerdown", (ev) => { if (el && !el.contains(ev.target)) closePop(); }, true);
  return el;
}

// Top-left corner (Oni 2026-12-23). Steps right of the scene controls and below the scene
// navigation when those are showing (GM), so nothing overlaps.
function visibleRect(id) {
  const n = document.getElementById(id);
  if (!n) return null;
  const r = n.getBoundingClientRect();
  const cs = getComputedStyle(n);
  if (!r.width || !r.height || cs.visibility === "hidden" || cs.display === "none") return null;
  return r;
}
function place() {
  if (!el) return;
  const ctl = visibleRect("controls");
  const nav = visibleRect("navigation");
  const left = ctl && ctl.top < 120 ? ctl.right + 10 : 14;
  const top = nav && nav.left < left + 420 ? nav.bottom + 8 : 10;
  el.style.right = "";
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function render() {
  const Time = T();
  if (!Time?.enabled) { if (el) el.classList.remove("on"); return; }
  ensure();
  const show = SHOW_MODES.has(sceneMode());
  el.classList.toggle("on", show);
  if (!show) { closePop(); return; }
  const c = Time.context();
  el.querySelector(".ft-date b").textContent = c.date?.month ? c.date.text : `Day ${c.day}`;
  el.querySelector(".ft-date small").textContent = `${c.weekday} · Day ${c.day}`;
  const now = el.querySelector(".ft-now");
  now.classList.toggle("fog", c.weather === "fog");
  now.querySelector(".ic").innerHTML = ICON[c.period] ?? "";
  now.querySelector(".p").textContent = P_LABEL[c.period];
  now.querySelector(".w").innerHTML = ICON[c.weather] ?? "";
  now.querySelector(".w").title = W_LABEL[c.weather] ?? "";
  el.classList.toggle("can-watch", Time.canUseWatch());
  place();
}

// ── popover: Pocket Watch / GM panel ────────────────────────────────────────
function closePop() { el?.querySelector(".ft-pop")?.classList.remove("on"); }

function openWatch() {
  const Time = T(); const pop = el.querySelector(".ft-pop");
  const opts = Time.watchTargets().map((t, i) => `<button class="ft-opt" data-a="go" data-i="${i}"><span class="ic">${ICON[t.period]}</span><span class="grow">Wait until ${t.label}</span><span class="w" title="${W_LABEL[t.weather] ?? ""}">${t.weather === "fog" ? "" : ICON[t.weather] ?? ""}</span></button>`).join("");
  pop.innerHTML = `<h4>Pocket Watch</h4>${opts}<button class="ft-opt" data-a="x"><span class="grow" style="text-align:center;opacity:.7">Not now</span></button>`;
  pop.classList.add("on");
}

function openGmPanel() {
  ensure();
  const pop = el.querySelector(".ft-pop");
  const W = ["clear", "cloudy", "rain", "storm", "fog", "snow"];
  const early = globalThis.FU?.WayGate?.early?.();   // the story keeps some ways shut: the GM may open them (way-gate.js)
  pop.innerHTML = `${early ? `<h4>${early.title ?? "Closed ways"}</h4>
    <div class="ft-row" style="margin-bottom:10px"><button class="ft-btn" data-a="gm-ways">${early.button ?? "Open them now"}</button></div>` : ""}<h4>Time (GM)</h4>
    <div class="ft-row"><button class="ft-btn" data-a="gm-adv">+1 period</button><button class="ft-btn" data-a="gm-sleep">Sleep</button><button class="ft-btn" data-a="gm-pause">${T().state().paused ? "Resume" : "Pause"} clock</button><button class="ft-btn" data-a="gm-reset">Reset to Day 1</button></div>
    <h4 style="margin-top:10px">Weather now</h4>
    <div class="ft-row">${W.map((w) => `<button class="ft-btn" data-a="gm-w" data-w="${w}" title="${W_LABEL[w]}">${ICON[w]}</button>`).join("")}<button class="ft-btn" data-a="gm-w" data-w="">Auto</button></div>
    <div class="ft-note">Players see the Pocket Watch only while they are the Main Controller.</div>`;
  pop.classList.add("on");
}

async function ask(op, args) {
  const r = await T().request(op, args);
  if (r && r.ok === false) ui.notifications?.warn(String(r.reason ?? "Not now."));
  return r;
}

async function onClick(ev) {
  const b = ev.target.closest("[data-a]"); if (!b) return;
  const a = b.dataset.a;
  if (a === "cal") return openCalendar();
  if (a === "watch") return el.querySelector(".ft-pop.on") ? closePop() : openWatch();
  if (a === "x") return closePop();
  if (a === "go") { const t = T().watchTargets()[+b.dataset.i]; closePop(); return ask("watch", { target: { day: t.day, period: t.period } }); }
  if (a === "gm-adv") return ask("advanceBy", { periods: 1, reason: "gm" });
  if (a === "gm-sleep") return ask("sleep");
  if (a === "gm-pause") { closePop(); return ask("setPaused", { paused: !T().state().paused }); }
  if (a === "gm-ways") { closePop(); return globalThis.FU.WayGate.openEarly(); }
  if (a === "gm-reset") { closePop(); return ask("reset"); }
  if (a === "gm-w") return ask("setWeather", { weather: b.dataset.w || null });
}

// ── calendar page ────────────────────────────────────────────────────────────
/** The weather a past day is remembered by: the most notable of its four periods. */
const NOTABLE = ["fog", "storm", "snow", "rain", "cloudy", "clear"];
function dayHeadline(Time, d) {
  const seen = ["morning", "afternoon", "evening", "night"].map((p) => Time.weatherAt(d, p));
  return NOTABLE.find((w) => seen.includes(w)) ?? "clear";
}

function openCalendar() {
  closePop();
  const Time = T(); const c = Time.context(); const cal = Time.calendar ?? {};
  const names = cal.weekdays ?? ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7"];
  const fc = new Map(Time.forecast(3).map((f) => [f.day, f.weather]));
  const markers = cal.markers ?? [];
  // a 5-week window: the week before this one, this week, three ahead
  const first = Math.max(1, c.day - c.weekdayIndex - 7);
  const startIdx = Time.core.weekdayIndex(first, cal);
  let cells = "";
  for (let i = 0; i < startIdx; i++) cells += `<div class="d out"></div>`;
  for (let d = first; d < first + 35 - startIdx; d++) {
    const past = d < c.day, today = d === c.day;
    const wd = Time.core.weekdayName(d, cal);
    let w = "", wcls = "";
    if (today) w = ICON[c.weather] ?? "";
    else if (past) w = ICON[dayHeadline(Time, d)] ?? "";
    else if (fc.has(d)) { w = ICON[fc.get(d)] ?? ""; wcls = "fc"; }
    const mk = markers.filter((m) => (m.weekday ? m.weekday === wd : m.day === d) && (!m.fromDay || d >= m.fromDay)).map((m) => m.label);
    const date = Time.dateOf(d);
    cells += `<div class="d ${past ? "past" : ""} ${today ? "today" : ""}"><span class="n">${date.month ? date.dayOfMonth : d}</span><span class="w ${wcls}">${w}</span>${mk.length ? `<span class="m">${mk.join(" · ")}</span>` : ""}</div>`;
  }
  const wrap = document.createElement("div");
  wrap.id = "fu-time-cal";
  wrap.innerHTML = `<div class="cal"><header><b>${c.date?.month ?? "Calendar"}</b><span>Day ${c.day} · ${c.weekday} · ${P_LABEL[c.period]}</span></header>
    <div class="grid">${names.map((n) => `<div class="wd">${n}</div>`).join("")}${cells}</div>
    <footer><span>Faded icons are the almanac's forecast.</span><button class="ft-btn" data-close>Close</button></footer></div>`;
  wrap.addEventListener("click", (ev) => { if (ev.target === wrap || ev.target.closest("[data-close]")) wrap.remove(); });
  document.getElementById("fu-time-cal")?.remove();
  document.body.appendChild(wrap);
}

// ── time-skip transition (every client) ─────────────────────────────────────
async function playTransition({ from, to, context: c }) {
  if (!from || !to) return;
  const dayChanged = to.day !== from.day;
  const fx = document.createElement("div");
  fx.id = "fu-time-fx";
  const date = c?.date?.month ? c.date.dayOfMonth : to.day;
  fx.innerHTML = `<div class="face"><i class="h"></i><i class="m"></i></div>
    ${dayChanged ? `<div class="page"><b>${date}</b><small>${c?.weekday ?? ""}</small><span class="w">${ICON[c?.weather] ?? ""}</span></div>` : ""}
    <div class="label">${P_LABEL[to.period]}</div>`;
  document.getElementById("fu-time-fx")?.remove();
  document.body.appendChild(fx);
  const h = fx.querySelector(".h"), m = fx.querySelector(".m");
  const turns = Math.max(1, (to.day - from.day) * 4 + ["morning", "afternoon", "evening", "night"].indexOf(to.period) - ["morning", "afternoon", "evening", "night"].indexOf(from.period));
  requestAnimationFrame(() => fx.classList.add("on"));
  const spin = h.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${turns * 90}deg)` }], { duration: 1400, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" });
  m.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${turns * 1080}deg)` }], { duration: 1400, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" });
  await spin.finished.catch(() => {});
  const page = fx.querySelector(".page");
  if (page) {
    fx.querySelector(".face").animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
    await page.animate([{ opacity: 0, transform: "rotateX(-80deg) translateY(-30px)" }, { opacity: 1, transform: "rotateX(0) translateY(0)" }], { duration: 520, easing: "cubic-bezier(.2,.8,.3,1.2)", fill: "forwards" }).finished.catch(() => {});
    await new Promise((r) => setTimeout(r, 900));
  } else await new Promise((r) => setTimeout(r, 350));
  fx.classList.remove("on");
  await new Promise((r) => setTimeout(r, 480));
  fx.remove();
}

Hooks.on("fuTimeReady", render);
Hooks.on("fuTimeChanged", (info) => {
  render();
  if (["watch", "sleep", "event", "gm"].includes(info?.reason)) playTransition(info);
});
Hooks.on("canvasReady", () => setTimeout(render, 50));
Hooks.on("updateScene", (s) => { if (s?.id === canvas?.scene?.id) render(); });
Hooks.on("updateActor", () => { if (T()?.enabled && el) render(); });
Hooks.on("updateUser", () => { if (T()?.enabled && el) render(); });
Hooks.on("fuTimeControllerChanged", () => { if (T()?.enabled && el) render(); });
Hooks.on("collapseSidebar", () => setTimeout(place, 60));
Hooks.on("renderSceneNavigation", () => setTimeout(place, 60));
Hooks.on("renderSceneControls", () => setTimeout(place, 60));
window.addEventListener("resize", () => place());
