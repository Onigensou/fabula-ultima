// ============================================================================
// Title Screen — Boot Logos (splash)
//
// PS1/PS2-style logo run shown when a page load lands on the Title scene:
//   Onigashima (Hako hops in) → Onibi 3D Sound → Powered by Battle Director
//   → "ONIGASHIMA presents" → fade into the Title.
// Pure visual. Spec = the approved mockup r4
// (https://claude.ai/artifact/RPjz6fgmw6pYA9tSPg1nbs); every number below is
// copied from it. Change the look there first, then port here.
//
// When it plays:
//   - Only on a page load whose active scene is in Title mode (checked from
//     game.data at `init`, so the black cover goes up before Foundry draws
//     and hides the load). The cards themselves start at `ready`: during the
//     load Foundry freezes the page for seconds at a time (measured in the
//     lab: ~9 s), which skipped a whole card when they ran there.
//     A reconnect into a live scene or a rest-save return to title never
//     shows it (the second is not a page load).
//   - Once per tab: after it has run, an F5 at the Title goes straight to the
//     title fade (sessionStorage).
//   - Client setting "Play boot logos" (default on).
//   - Automated test browsers (navigator.webdriver) skip it.
//   - URL flag ?bootlogos=force plays it anyway; ?bootlogos=egg forces the
//     tied-up Hako easter egg too.
//
// Keys: each key / click fades the current card out and jumps to the next one
// (mash to get through). Keys are read in the document CAPTURE phase and only
// stopped in the document BUBBLE phase, after Foundry's own first-gesture
// audio unlock listener (registered before init) has seen them, so they never
// reach Foundry's keybindings (window) but still unlock audio.
//
// Music: the music channel is held at 0 while the logos run, then ramped to
// the player's own playlist volume over the title fade. The setting itself is
// never written.
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][Splash]";
  const MODULE_ID = "fabula-ultima-companion";
  const SETTING   = "playBootLogos";
  const SEEN_KEY  = "fu-boot-logos-seen";

  // ── Spec (mockup r4) ─────────────────────────────────────────────────────────
  const SPEC = Object.freeze({
    lead: 500,            // black before the first card
    fi: 600,              // card fade-in
    fo: 600,              // card fade-out
    gap: 700,             // black gap between cards (and before the title)
    tfade: 1200,          // title fade-in (cover fades out)
    skip: 250,            // fade-out of a skipped card
    hako: { start: 150, hop: 300, hops: 3, x0: 40, landSquash: 140 },
    egg:  { start: 250, drop: 520, chance: 1 / 20 },
    canvasWaitMax: 30000, // after the logos, longest wait for the Title scene to draw
    maxStep: 250,         // a frame advances the timeline by at most this (ms): a freeze pauses, never skips
  });
  // Order and holds. [id, hold ms, timeline label]
  const CARDS = [
    ["A", 2200, "Onigashima"],
    ["C", 1400, "Onibi sound"],
    ["E", 1400, "Battle Director"],
    ["B", 1600, "presents"],
  ];

  const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Character/Hako/";
  const HAKO     = FORGE + "Hako%20Standard.png";
  const HAKO_CAP = FORGE + "Hako%20Capture.png";
  const FONT_DIR = `modules/${MODULE_ID}/assets/fonts/`;

  // ── Stylesheet (values = mockup; cq units are relative to the window) ────────
  const CSS = `
    @font-face{font-family:"FU Boot Mincho";font-weight:800;src:url("${FONT_DIR}boot-mincho-800.woff2") format("woff2")}
    @font-face{font-family:"FU Boot Mincho";font-weight:700;src:url("${FONT_DIR}boot-mincho-700.woff2") format("woff2")}
    @font-face{font-family:"FU Boot Gothic";font-weight:400;src:url("${FONT_DIR}boot-gothic-400.woff2") format("woff2")}
    @font-face{font-family:"FU Boot Gothic";font-weight:700;src:url("${FONT_DIR}boot-gothic-700.woff2") format("woff2")}
    #fu-boot{position:fixed;inset:0;z-index:100000;background:#000;overflow:hidden;container-type:size;cursor:pointer;user-select:none}
    #fu-boot .L{position:absolute;inset:0;opacity:0;display:grid;place-items:center;background:#000}
    #fu-boot .logo{display:grid;justify-items:center;gap:2.2cqh}
    #fu-boot .logo svg{width:15cqh;height:15cqh;overflow:visible}
    #fu-boot .wm{font:800 6.2cqh/1 "FU Boot Mincho",serif;letter-spacing:.9cqh;color:#f2f2f2;padding-left:.9cqh}
    #fu-boot .jp{font:700 2.4cqh/1 "FU Boot Mincho",serif;letter-spacing:1.6cqh;color:#9a9a9a;padding-left:1.6cqh}
    /* Hako sits relative to the logo: at 16:9 these equal the mockup's 66cqw / 67cqw */
    #fu-boot .hako{position:absolute;left:calc(50cqw + 28.44cqh);top:47cqh;height:17cqh;transform-origin:50% 100%;opacity:0;pointer-events:none}
    #fu-boot .dangle{position:absolute;left:calc(50cqw + 30.22cqh);top:0;display:flex;flex-direction:column;align-items:center;transform-origin:50% 0;opacity:0;pointer-events:none}
    #fu-boot .dangle i{display:block;width:.35cqh;height:44cqh;background:linear-gradient(#6b5434,#a3804d)}
    #fu-boot .dangle img{height:21cqh;margin-top:-1cqh}
    #fu-boot .cB{color:#cfcfcf;text-align:center;font:400 2.3cqh/1.7 "FU Boot Gothic",sans-serif}
    #fu-boot .cB b{display:block;color:#f2f2f2;font:800 3.6cqh/1.3 "FU Boot Mincho",serif;letter-spacing:.5cqh;margin-bottom:1.4cqh}
    #fu-boot .cB small{display:block;color:#777;font-size:1.7cqh;margin-top:2cqh}
    #fu-boot .mw{display:grid;justify-items:center;gap:2cqh;color:#eee}
    #fu-boot .mw svg{width:13cqh;height:13cqh;overflow:visible}
    #fu-boot .mw svg path{fill:none;stroke:#e86a1c;stroke-width:5;stroke-linecap:round;opacity:0}
    #fu-boot .mw svg circle{fill:#e86a1c}
    #fu-boot .go .mw svg path{animation:fu-boot-arc .5s ease-out both}
    #fu-boot .go .mw svg path:nth-of-type(2){animation-delay:.15s}
    #fu-boot .go .mw svg path:nth-of-type(3){animation-delay:.3s}
    @keyframes fu-boot-arc{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}
    #fu-boot .mw .n{font:800 4.4cqh/1 "FU Boot Gothic",sans-serif;letter-spacing:.8cqh;padding-left:.8cqh}
    #fu-boot .mw .s{font:400 2cqh/1 "FU Boot Gothic",sans-serif;letter-spacing:.6cqh;color:#999;padding-left:.6cqh}
    #fu-boot .eng{display:grid;justify-items:center;gap:1.6cqh}
    #fu-boot .gyro{width:14cqh;height:14cqh;perspective:60cqh;margin-bottom:1cqh}
    #fu-boot .gyro>div{position:relative;width:100%;height:100%;transform-style:preserve-3d;animation:fu-boot-spin 3.2s linear infinite}
    #fu-boot .gyro span{position:absolute;inset:0;border:.6cqh solid #d4c080;border-radius:50%;box-shadow:0 0 1.2cqh #d4c08088}
    #fu-boot .gyro span:nth-child(2){transform:rotateX(70deg)}
    #fu-boot .gyro span:nth-child(3){transform:rotateY(70deg)}
    #fu-boot .gyro b{position:absolute;left:50%;top:50%;width:3cqh;height:3cqh;margin:-1.5cqh;background:linear-gradient(135deg,#fff,#d4c080 60%,#7a6420);transform:rotate(45deg)}
    @keyframes fu-boot-spin{from{transform:rotateY(0) rotateX(15deg)}to{transform:rotateY(360deg) rotateX(15deg)}}
    #fu-boot .eng .pb{font:400 1.9cqh/1 "FU Boot Gothic",sans-serif;letter-spacing:.8cqh;color:#888;padding-left:.8cqh}
    #fu-boot .eng .bd{font:700 5cqh/1 "FU Boot Gothic",sans-serif;font-style:italic;letter-spacing:.5cqh;background:linear-gradient(180deg,#fff 0%,#e9dcae 45%,#8d7430 52%,#f0e2b0 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
    @media(prefers-reduced-motion:reduce){#fu-boot .gyro>div{animation:none}}
    /* the Title overlay waits under the cover; it renders fresh when the cover is gone */
    body.fu-boot-on #ts-overlay{visibility:hidden}
  `;

  const HTML = `
    <div class="L" data-card="A"><div class="logo">
      <svg viewBox="-60 -70 120 130" aria-hidden="true">
        <path d="M-30-34 C-40-52-36-64-26-70 C-26-58-20-46-12-40Z M30-34 C40-52 36-64 26-70 C26-58 20-46 12-40Z" fill="#c8102e"/>
        <circle r="46" fill="#c8102e"/><circle r="40" fill="none" stroke="#fff" stroke-width="2.5"/>
        <text y="17" text-anchor="middle" font-family="FU Boot Mincho,serif" font-weight="800" font-size="50" fill="#fff">鬼</text>
      </svg>
      <div class="wm">ONIGASHIMA</div><div class="jp">鬼ヶ島</div>
    </div>
    <img class="hako" src="${HAKO}" alt="">
    <div class="dangle"><i></i><img src="${HAKO_CAP}" alt=""></div></div>
    <div class="L" data-card="C"><div class="mw">
      <svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="9"/><path d="M18-18a26 26 0 0 1 0 36M-18 18a26 26 0 0 1 0-36"/><path d="M29-29a41 41 0 0 1 0 58M-29 29a41 41 0 0 1 0-58"/><path d="M40-40a57 57 0 0 1 0 80M-40 40a57 57 0 0 1 0-80"/></svg>
      <div class="n">ONIBI 3D SOUND</div><div class="s">SURROUND AUDIO</div>
    </div></div>
    <div class="L" data-card="E"><div class="eng"><div class="gyro"><div><span></span><span></span><span></span><b></b></div></div><div class="pb">POWERED BY</div><div class="bd">BATTLE DIRECTOR</div></div></div>
    <div class="L" data-card="B"><div class="cB"><b>ONIGASHIMA presents</b>A doujin game built for Foundry VTT<small>Onigensou™ © 2025 ONIGASHIMA</small></div></div>
  `;

  // ── Pure timeline (exported for tests) ──────────────────────────────────────
  function buildTimeline(withCards) {
    let t = 0;
    const seg = [];
    const add = (id, d, hold) => { seg.push({ id, t0: t, t1: t + d, hold }); t += d; };
    add("lead", withCards ? SPEC.lead : 0);
    if (withCards) {
      CARDS.forEach(([id, hold], i) => {
        if (i > 0) add("g" + id, SPEC.gap);
        add(id, SPEC.fi + hold + SPEC.fo, hold);
      });
      add("gapT", SPEC.gap);
    }
    add("T", SPEC.tfade);
    return seg;
  }
  const ease = x => x < 0 ? 0 : x > 1 ? 1 : x;
  function cardOpacity(seg, t) {
    if (!seg || t < seg.t0 || t > seg.t1) return 0;
    const u = t - seg.t0;
    if (u < SPEC.fi) return ease(u / SPEC.fi);
    if (u < SPEC.fi + seg.hold) return 1;
    return 1 - ease((u - SPEC.fi - seg.hold) / SPEC.fo);
  }
  // Where a press at time t jumps to: the next card's start, or the title.
  function skipTarget(seg, base) {
    const T = seg.find(s => s.id === "T");
    const nx = seg.find(s => (CARDS.some(c => c[0] === s.id) || s.id === "T") && s.t0 > base);
    return nx ? nx.t0 : T.t0;
  }

  // ── Runtime ─────────────────────────────────────────────────────────────────
  const IDS = CARDS.map(c => c[0]);
  const st = {
    active: false, running: false, el: null, seg: [], vt: 0, last: 0, raf: 0, gaps: [],
    skipAt: -1, skipTo: 0, skipFrom: null,
    egg: false, canvasOk: false, titleStarted: false, waitFrom: 0,
    log: [], lastCard: null,
  };

  function urlFlag() {
    try { return new URLSearchParams(location.search).get("bootlogos"); } catch { return null; }
  }
  function seen() { try { return sessionStorage.getItem(SEEN_KEY + ":" + game.data?.world?.id) === "1"; } catch { return false; } }
  function markSeen() { try { sessionStorage.setItem(SEEN_KEY + ":" + game.data?.world?.id, "1"); } catch {} }

  function isTitleData(sceneData) {
    return sceneData?.flags?.[MODULE_ID]?.oniFabula?.general?.sceneMode === (TS.SCENE_MODE ?? "title");
  }

  function music(fn) {
    try { const ctx = game.audio?.music; if (ctx?.gainNode) fn(ctx, ctx.gainNode.gain); } catch {}
  }
  function holdMusic() { music((ctx, g) => { g.cancelScheduledValues(ctx.currentTime); g.setValueAtTime(0, ctx.currentTime); }); }
  function rampMusic(ms) {
    music((ctx, g) => {
      let vol = 1;
      try { vol = Math.clamp(Number(game.settings.get("core", "globalPlaylistVolume")) || 0, 0, 1); } catch {}
      const now = ctx.currentTime;
      g.cancelScheduledValues(now); g.setValueAtTime(0, now); g.linearRampToValueAtTime(vol, now + ms / 1000);
    });
  }

  function hakoAt(u) {
    const hk = st.el.querySelector(".hako"), dg = st.el.querySelector(".dangle");
    if (st.egg) {
      hk.style.opacity = 0;
      const s0 = SPEC.fi + SPEC.egg.start;
      if (u < s0) { dg.style.opacity = 0; return; }
      const v = u - s0, drop = SPEC.egg.drop, k = Math.min(1, v / drop);
      const y = -70 * (1 - (1 - (k - 1) * (k - 1) * (1 - 2.4 * (k - 1)))); // drop with a little overshoot
      const w = v > drop ? v - drop : 0, ang = v > drop ? 7 * Math.exp(-w / 700) * Math.sin(w / 170) : 0;
      dg.style.opacity = 1;
      dg.style.transform = `translateY(${k < 1 ? y : 0}cqh) rotate(${ang}deg)`;
      return;
    }
    dg.style.opacity = 0;
    const H = SPEC.hako, s0 = SPEC.fi + H.start, land = u - s0 - H.hops * H.hop;
    if (u < s0) { hk.style.opacity = 0; return; }
    hk.style.opacity = 1;
    let x = 0, y = 0, sx = 1, sy = 1;
    if (land < 0) {
      const k = (u - s0) / H.hop, i = Math.floor(k), f = k - i;
      x = H.x0 * (1 - (i + f) / H.hops); y = -Math.sin(f * Math.PI) * (7 - i * 1.5);
      if (f < .18) { sy = .86; sx = 1.1; } else { sy = 1.06; sx = .96; }
    } else if (land < H.landSquash) { sy = .84; sx = 1.12; }
    hk.style.transform = `translate(${x}cqw,${y}cqh) scale(${sx},${sy})`;
  }

  function frame() {
    if (!st.active) return;
    const now = performance.now();
    const dt = now - st.last;
    if (dt > SPEC.maxStep) st.gaps.push(Math.round(dt));
    st.last = now;
    // In the black lead-in a hitch just stretches the black (ready-hook work lands here).
    st.vt += Math.min(st.vt < SPEC.lead ? 50 : SPEC.maxStep, dt);
    let t = st.vt;
    const g = id => st.seg.find(s => s.id === id);
    const T = g("T");

    // Hold on black at the title fade until the Title scene has drawn.
    if (t >= T.t0 && !st.titleStarted) {
      if (!st.waitFrom) st.waitFrom = now;
      if (!st.canvasOk && now - st.waitFrom < SPEC.canvasWaitMax) {
        st.vt = T.t0; t = T.t0;
        IDS.forEach(id => st.el.querySelector(`[data-card="${id}"]`).style.opacity = 0);
        holdMusic();
        st.raf = requestAnimationFrame(frame);
        return;
      }
      st.titleStarted = true;
      st.log.push({ id: "T", at: Math.round(t), wall: Math.round(now) });
      rampMusic(SPEC.tfade);
    }
    if (!st.titleStarted) holdMusic();

    const op = {};
    IDS.forEach(id => op[id] = cardOpacity(g(id), t));
    const A = g("A");
    if (A) hakoAt(t - A.t0);
    const C = g("C");
    st.el.querySelector('[data-card="C"]').classList.toggle("go", !!C && t >= C.t0);

    if (st.skipAt >= 0) {
      const k = 1 - ease((t - st.skipAt) / SPEC.skip);
      IDS.forEach(id => op[id] = Math.min(op[id], st.skipFrom[id] * k));
      if (t - st.skipAt >= SPEC.skip) { jumpTo(st.skipTo); return; }
    }
    IDS.forEach(id => st.el.querySelector(`[data-card="${id}"]`).style.opacity = op[id]);

    // timing log: first frame each card is visible
    const vis = IDS.find(id => op[id] > 0) ?? null;
    if (vis && vis !== st.lastCard) st.log.push({ id: vis, at: Math.round(t), wall: Math.round(now) });
    if (vis) st.lastCard = vis;

    if (st.titleStarted) {
      const k = ease((t - T.t0) / SPEC.tfade);
      st.el.style.opacity = String(1 - k);
      if (k >= 1) { finish(); return; }
    }
    st.raf = requestAnimationFrame(frame);
  }

  function jumpTo(target) {
    st.skipAt = -1;
    cancelAnimationFrame(st.raf);
    st.vt = target; st.last = performance.now();
    IDS.forEach(id => st.el.querySelector(`[data-card="${id}"]`).style.opacity = 0);
    st.raf = requestAnimationFrame(frame);
  }

  function press() {
    if (!st.active || !st.running) return;
    const t = st.vt;
    const T = st.seg.find(s => s.id === "T");
    if (t >= T.t0 || st.titleStarted) return;              // title fade: presses ignored
    const target = skipTarget(st.seg, st.skipAt >= 0 ? st.skipTo : t);
    if (st.skipAt >= 0) { st.skipTo = target; return; }   // mashing during a fade-out: aim further ahead
    const cur = st.seg.find(s => t >= s.t0 && t < s.t1);
    if (!cur || !IDS.includes(cur.id)) { jumpTo(target); return; } // black lead-in or gap: go straight on
    st.skipFrom = {};
    IDS.forEach(id => st.skipFrom[id] = +st.el.querySelector(`[data-card="${id}"]`).style.opacity || 0);
    st.skipAt = t; st.skipTo = target;
  }

  const MODS = ["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"];
  function onKeyCapture(e) { if (st.active && !MODS.includes(e.key)) press(); }
  function onKeyBubble(e) { if (st.active) e.stopPropagation(); } // after Foundry's audio unlock; keeps keys from keybindings

  function finish() {
    cancelAnimationFrame(st.raf);
    st.active = false;
    st.el?.remove(); st.el = null;
    document.body.classList.remove("fu-boot-on");
    document.removeEventListener("keydown", onKeyCapture, { capture: true });
    document.removeEventListener("keydown", onKeyBubble);
    document.removeEventListener("keyup", onKeyBubble);
    st.running = false;
    globalThis.__bootLogoLog = st.log.slice();
    // The Title overlay renders now, so "Press Any Key" fades in on the art (as in the mockup).
    try { if (TS.UI?._el) { TS.UI._screen = "pressany"; TS.UI._render(); } } catch (err) { console.warn(TAG, err); }
    console.log(TAG, "Done.", st.log);
  }

  function start({ cards, egg }) {
    if (!document.body) return;
    const style = document.createElement("style");
    style.id = "fu-boot-css"; style.textContent = CSS;
    document.head.appendChild(style);
    for (const src of [HAKO, HAKO_CAP]) { const i = new Image(); i.src = src; }

    const el = document.createElement("div");
    el.id = "fu-boot";
    el.innerHTML = cards ? HTML : "";
    if (!cards) IDS.forEach(id => { const d = document.createElement("div"); d.className = "L"; d.dataset.card = id; el.appendChild(d); });
    document.body.appendChild(el);
    document.body.classList.add("fu-boot-on");
    el.addEventListener("click", press);
    document.addEventListener("keydown", onKeyCapture, { capture: true });
    document.addEventListener("keydown", onKeyBubble);
    document.addEventListener("keyup", onKeyBubble);

    Object.assign(st, {
      active: true, el, seg: buildTimeline(cards), egg: !!egg,
      skipAt: -1, canvasOk: false, titleStarted: false, waitFrom: 0, log: [], lastCard: null, gaps: [],
      running: false, vt: 0,
    });
    try { if (game.settings.get("core", "noCanvas")) st.canvasOk = true; } catch {} // no canvasReady will come
    // The cards start at `ready`: before that Foundry freezes the page for seconds at a
    // time (actor prep, canvas draw), which would stall or skip cards. Black until then.
    console.log(TAG, cards ? `Playing${egg ? " (easter egg)" : ""}.` : "Seen this tab: title fade only.");
  }

  // ── Hooks ───────────────────────────────────────────────────────────────────
  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING, {
      name: "Play boot logos",
      hint: "Show the console-style logo run before the Title screen when the game loads.",
      scope: "client", config: true, type: Boolean, default: true,
    });

    const flag = urlFlag();
    const force = flag === "force" || flag === "egg";
    const scenes = game.data?.scenes ?? [];
    const active = scenes.find(s => s.active);
    if (!isTitleData(active)) return;                       // reconnect into a live scene: nothing
    if (!force) {
      if (navigator.webdriver) return;                      // automated tests
      let on = true; try { on = game.settings.get(MODULE_ID, SETTING) !== false; } catch {}
      if (!on) return;
    }
    const cards = force || !seen();
    if (cards) markSeen();
    start({ cards, egg: flag === "egg" || (cards && Math.random() < SPEC.egg.chance) });
  });

  Hooks.once("ready", () => {
    if (!st.active || st.running) return;
    st.running = true; st.vt = 0; st.last = performance.now();
    st.raf = requestAnimationFrame(frame);
  });

  Hooks.on("canvasReady", (cvs) => {
    if (!st.active) return;
    st.canvasOk = true;
    // A non-title scene drew (GM viewing elsewhere, scene changed mid-run): get out of the way.
    if (!isTitleData(cvs?.scene)) { st.titleStarted = true; st.vt = st.seg.find(s => s.id === "T").t0; }
  });

  TS.Splash = {
    get active() { return st.active; },
    get log() { return st.log.slice(); },
    get gaps() { return st.gaps.slice(); },
    SPEC, CARDS,
    _test: { buildTimeline, cardOpacity, skipTarget },
  };

  console.debug(TAG, "Loaded.");
})();
