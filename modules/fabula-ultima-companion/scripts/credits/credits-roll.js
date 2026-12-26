// ============================================================================
// Ending Credits — The Legend of Dragonslayer (v1)
//
// A console-style staff roll drawn over the whole window on every client:
//   black → logo over the Title art → cast cards (portrait, name, "played by",
//   walk sprite) → staff roll beside journey stills → ONIGASHIMA card while
//   the music fades → THE END in silence → Hako post-credits gag → fade back.
//
// Spec = the approved mockup r5 (https://claude.ai/artifact/8mxT2HVq6LTfvTyiiCJ2tg,
// source E:\Art(New Com)\DND\Fabula Ultima\Resource\Animation\ending-credits-mockup).
// Every number in SPEC and the render code is copied from it. Change the look
// there first, then port here. Content (roles, names, cast, stills, asset
// paths) lives in data/credits/dragonslayer-credits.json.
//
// Starting it (no story entry point yet):
//   - GM console / macro: oni.Credits.play()            (everyone sees it)
//   - Event row "Play Credits" (event-rows-credits.js)
//   - Preview on your own screen only: oni.Credits.play({ local: true })
//   - Start part-way (testing): oni.Credits.play({ from: 200 })
//   - Stop for everyone: oni.Credits.stop(), or the GM holds Esc for 1.2 s.
//
// Sync: the GM's start message carries no clock; each client starts at its own
// receipt (the run is ~5 min, a few hundred ms of drift does not matter). A
// client that reloads mid-roll asks the GM and rejoins at the right second.
//
// Music: the playlist channel is held at 0 while the credits run (same method
// as the boot logos) and ramped back to the player's own volume afterwards.
// The ending song plays through its own Web Audio graph (fade, low-pass sweep,
// reverb tail = the mockup's "natural" ending), scaled by the player's music
// volume setting. The Forge CDN sends CORS headers, so the graph hears it.
//
// Not in v1: the "save your cleared data?" prompt (needs a cleared flag in
// the save system).
// ============================================================================
(() => {
  const TAG = "[ONI][Credits]";
  const MODULE_ID = "fabula-ultima-companion";
  const CHANNEL = `module.${MODULE_ID}`;
  const MSG = "ONI_CREDITS";
  const DATA_URL = `modules/${MODULE_ID}/data/credits/dragonslayer-credits.json`;
  const FONT_DIR = `modules/${MODULE_ID}/assets/fonts/`;
  const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
  const ROOT_ID = "oni-credits";
  const STYLE_ID = "oni-credits-style";

  window.oni = window.oni || {};
  if (window.oni.Credits?.installed) return;

  // ── Spec (mockup r5 defaults) ─────────────────────────────────────────────
  const T = Object.freeze({
    logoAt: 2, logoHold: 6, castCard: 6, enterLen: 0.8,
    fadeSec: 18, cardLen: 9, tail: 3, endGap: 1.5, endHold: 7,
    stillFade: 1.6, stingerLen: 9
  });
  const LOOP2 = 247.27;       // end of the song's second pass (measured loop 123.64 s)
  const MEND = LOOP2;         // the music stops here
  const SFX_VOL = 0.56;       // mockup: Sound slider 0.7 × 0.8
  // Track volume, as a playlist sound would have it: matched by loudness to the
  // game's BGM (this file averages -13.1 dB; Love_Serenade -11.4 dB plays at 0.13).
  const TRACK_VOL = 0.13;
  const SONG_WAIT_MS = 6000;  // in-game only: wait this long at most for the song to buffer before the clock starts
  const BEAT_MS = 5000;       // in-game only: the lead GM tells everyone where the credits are this often
  const RESYNC_S = 0.4;       // a client further off than this snaps to the GM
  const SKIP_HOLD_MS = 1200;  // GM holds Esc this long to stop the credits for everyone
  const OUT_FADE_MS = 1000;   // in-game only: the black lifts off the scene at the very end

  const forge = (p) => FORGE + encodeURI(String(p ?? ""));
  const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const fade = (t, a, b, f = 1) => cl(Math.min((t - a) / f, (b - t) / f));
  const outE = (x) => 1 - (1 - x) ** 3;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ── Schedule (mockup sched(), savePrompt off) ─────────────────────────────
  function schedule(castCount) {
    const logoOut = T.logoAt + T.logoHold;
    const castAt = logoOut + 1.2;
    const castEnd = castAt + castCount * T.castCard;
    const staffAt = castEnd + 0.8;
    const rollEnd = MEND - T.cardLen;
    const endAt = MEND + T.tail + T.endGap;
    const stingAt = endAt + T.endHold;
    const saveAt = stingAt + T.stingerLen;
    return { logoOut, castAt, castEnd, staffAt, rollEnd, endAt, stingAt, saveAt, total: saveAt + 2 };
  }

  // Music gain at second t ("natural" ending): dB-linear to -48 dB, last 3 % to 0.
  function mgain(t) {
    const x = cl((t - (MEND - T.fadeSec)) / T.fadeSec);
    if (x >= 1) return 0;
    return Math.pow(10, -48 * x / 20) * (x > 0.97 ? (1 - x) / 0.03 : 1);
  }

  // ── Data ──────────────────────────────────────────────────────────────────
  let dataPromise = null;
  function loadData() {
    dataPromise ??= fetch(globalThis.FU?.GameProfile?.asset?.("creditsData", DATA_URL) ?? DATA_URL, { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`credits data ${r.status}`);
      return r.json();
    }).catch((e) => { dataPromise = null; throw e; });
    return dataPromise;
  }

  // ── Style (mockup CSS, scoped) ────────────────────────────────────────────
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    const R = `#${ROOT_ID}`;
    s.textContent = `
@font-face{font-family:"FU Boot Mincho";font-weight:800;src:url("${FONT_DIR}boot-mincho-800.woff2") format("woff2")}
@font-face{font-family:"FU Boot Mincho";font-weight:700;src:url("${FONT_DIR}boot-mincho-700.woff2") format("woff2")}
${R}{position:fixed;inset:0;z-index:100000;background:#000;overflow:hidden;cursor:none;user-select:none;opacity:1}
${R} .stage{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;background:#000;overflow:hidden;font-family:Signika,"Noto Sans JP","Yu Gothic","Meiryo",sans-serif;color:#fff;line-height:normal;text-align:left}
${R} .stage > *{position:absolute}
${R} img,${R} video{border:0;border-radius:0;max-width:none;max-height:none;box-shadow:none}
${R} .full{inset:0}
${R} .title{background:center/cover;opacity:0}
${R} .logo{left:50%;top:50%;width:900px;transform:translate(-50%,-55%);opacity:0}
${R} .cast{inset:0}
${R} .cc{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:90px;visibility:hidden}
${R} .pf{width:440px;height:440px;border-radius:12px;background-color:#efe2bd;background-image:var(--img),radial-gradient(circle at 50% 40%,#fff8e4,#d9c08a);background-repeat:no-repeat;box-shadow:0 0 0 3px #c9a44a,0 0 0 7px #7a4e20,0 0 0 10px #b8865a}
${R} .nm{font-size:96px;line-height:1;font-weight:600;text-shadow:0 0 18px rgba(0,0,0,.8)}
${R} .cc .rl{font-size:30px;color:#d9b45a;margin:10px 0 4px}
${R} .pl{font-size:40px;color:#f4ecd8}
${R} .sp{display:block;height:252px;image-rendering:pixelated;margin-top:24px}
${R} .stills{left:880px;top:290px;width:960px;height:450px;overflow:hidden;border-radius:4px;box-shadow:0 0 0 2px #c9a44a;opacity:0}
${R} .stills img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0}
${R} .rollbox{left:80px;top:0;width:720px;height:1080px;overflow:hidden;opacity:0;-webkit-mask:linear-gradient(transparent,#000 12%,#000 88%,transparent);mask:linear-gradient(transparent,#000 12%,#000 88%,transparent)}
${R} .roll{position:absolute;left:0;right:0;top:0;text-align:center}
${R} .roll .r{margin:0 0 54px}
${R} .roll .h{font-size:44px;color:#f4ecd8;margin:40px 0 70px;font-weight:600}
${R} .roll .rl{font-size:26px;color:#d9b45a;margin-bottom:8px}
${R} .roll .n{font-size:40px;line-height:1.3}
${R} .roll .note{font-size:24px;color:#a99a80;font-style:italic}
${R} .co{inset:0;display:grid;place-items:center;opacity:0}
${R} .co .lg{display:grid;justify-items:center;gap:24px}
${R} .co svg{width:162px;height:162px;overflow:visible}
${R} .co .wm{font:800 67px/1 "FU Boot Mincho",serif;letter-spacing:10px;padding-left:10px;color:#f2f2f2}
${R} .co .jp{font:700 26px/1 "FU Boot Mincho",serif;letter-spacing:17px;padding-left:17px;color:#9a9a9a}
${R} .co .cp{font:400 24px/1 Signika,sans-serif;color:#8a8a8a;margin-top:30px}
${R} .end{inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:30px;opacity:0}
${R} .end .t{font-size:120px;letter-spacing:.02em;font-weight:600;display:flex}
${R} .end .t span{display:inline-block}
${R} .end img{width:620px}
${R} .hako{width:150px;left:0;top:0;opacity:0}
${R} .crt{inset:0;pointer-events:none;background:repeating-linear-gradient(rgba(0,0,0,.18) 0 2px,transparent 2px 4px);box-shadow:inset 0 0 220px rgba(0,0,0,.7)}
${R} .skip{position:fixed;right:24px;bottom:20px;font:400 15px Signika,sans-serif;color:#bbb;opacity:0;transition:opacity .3s}
${R} .skip i{display:block;height:3px;margin-top:6px;background:#c9a44a;width:0}
`;
    document.head.appendChild(s);
  }

  // ── Build the stage (mockup markup) ───────────────────────────────────────
  function frameStyle(c, nat) {
    const C = 440, [w, h] = nat || [C, C];
    const W = C * c.zoom, H = W * h / w;
    const x = Math.min(0, Math.max(C - W, C / 2 - c.fx / 100 * W));
    const y = Math.min(0, Math.max(C - H, C / 2 - c.fy / 100 * H));
    return `--img:url("${forge(c.portrait)}");background-size:${W}px ${H}px,cover;background-position:${x}px ${y}px,center`;
  }

  function rollHtml(rows) {
    return rows.map((r) => {
      const role = String(r.role ?? "");
      if (role.startsWith("#")) return `<div class="h">${esc(role.slice(1).trim())}</div>`;
      const ls = String(r.names ?? "").split("\n").filter((x) => x.trim());
      const nm = ls.length
        ? ls.map((l) => /^\(.*\)$/.test(l.trim()) ? `<div class="note">${esc(l.trim())}</div>` : `<div class="n">${esc(l)}</div>`).join("")
        : "";
      return `<div class="r">${role ? `<div class="rl">${esc(role)}</div>` : ""}${nm}</div>`;
    }).join("");
  }

  function loadImg(src) {
    return new Promise((res) => {
      const i = new Image();
      i.crossOrigin = "anonymous";
      i.onload = () => res(i);
      i.onerror = () => res(null);
      i.src = src;
    });
  }

  async function build(data) {
    ensureStyle();
    document.getElementById(ROOT_ID)?.remove();
    const root = document.createElement("div");
    root.id = ROOT_ID;
    const A = data.assets;
    const co = data.company ?? {};
    root.innerHTML = `<div class="stage">
  <div class="title full" style="background-image:url('${forge(A.title)}')"></div>
  <img class="logo" src="${forge(A.logo)}" alt="">
  <div class="stills">${data.stills.map((s) => `<img src="${forge(s)}" alt="">`).join("")}</div>
  <div class="rollbox"><div class="roll">${rollHtml(data.rows)}</div></div>
  <div class="cast">${data.cast.map((c, i) => `<div class="cc" data-i="${i}">
    <div class="pf"></div>
    <div><div class="nm a1">${esc(c.name)}</div><div class="rl a2">${c.sub ? esc(c.sub) : "&nbsp;"}</div><div class="pl a3">played by ${esc(c.by)}</div><video class="sp a4" src="${forge(c.walk)}" autoplay loop muted playsinline></video></div></div>`).join("")}</div>
  <div class="co"><div class="lg">
    <svg viewBox="-60 -70 120 130" aria-hidden="true"><path d="M-30-34 C-40-52-36-64-26-70 C-26-58-20-46-12-40Z M30-34 C40-52 36-64 26-70 C26-58 20-46 12-40Z" fill="#c8102e"/><circle r="46" fill="#c8102e"/><circle r="40" fill="none" stroke="#fff" stroke-width="2.5"/><text y="17" text-anchor="middle" font-family="FU Boot Mincho,serif" font-weight="800" font-size="50" fill="#fff">鬼</text></svg>
    <div class="wm">${esc(co.name ?? "ONIGASHIMA")}</div><div class="jp">${esc(co.jp ?? "")}</div><div class="cp">${esc(co.copyright ?? "")}</div></div></div>
  <div class="end"><div class="t">${[..."THE END"].map((c) => `<span>${c === " " ? "&nbsp;" : esc(c)}</span>`).join("")}</div><img src="${forge(A.logo)}" alt=""></div>
  <img class="hako" src="${forge(A.hako)}" alt="">
  <div class="crt"></div>
</div><div class="skip">Hold Esc to skip the credits<i></i></div>`;
    document.body.appendChild(root);

    // Portrait framing needs each portrait's natural size.
    const nats = await Promise.all(data.cast.map((c) => loadImg(forge(c.portrait))));
    root.querySelectorAll(".cc").forEach((el, i) => {
      const n = nats[i];
      el.querySelector(".pf").setAttribute("style", frameStyle(data.cast[i], n ? [n.naturalWidth, n.naturalHeight] : null));
    });
    return root;
  }

  // ── Audio ─────────────────────────────────────────────────────────────────
  function playlistVolume() {
    try { return cl(Number(game.settings.get("core", "globalPlaylistVolume")) || 0); } catch { return 0.5; }
  }
  function foundryMusic(fn) {
    try { const ctx = game.audio?.music; if (ctx?.gainNode) fn(ctx, ctx.gainNode.gain); } catch {}
  }
  function holdFoundryMusic() {
    foundryMusic((ctx, g) => { g.cancelScheduledValues(ctx.currentTime); g.setTargetAtTime(0, ctx.currentTime, 0.4); });
  }
  function releaseFoundryMusic() {
    foundryMusic((ctx, g) => { g.cancelScheduledValues(ctx.currentTime); g.setTargetAtTime(playlistVolume(), ctx.currentTime, 0.7); });
  }

  // The song is decoded whole into memory (as Foundry's own playlist does):
  // the Forge CDN ignores Range requests, so a media element can't seek past
  // what it has downloaded, and a late joiner would be stuck at 0:00.
  function makeSong(src) {
    const N = { ctx: null, buffer: null, source: null, startCtx: 0, offset: 0, ready: Promise.resolve() };
    try {
      const ctx = new AudioContext();
      N.lp = ctx.createBiquadFilter(); N.lp.type = "lowpass"; N.lp.frequency.value = 18000;
      N.dry = ctx.createGain(); N.wet = ctx.createGain(); N.wet.gain.value = 0; N.master = ctx.createGain();
      N.conv = ctx.createConvolver();
      const len = ctx.sampleRate * 3.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      N.conv.buffer = ir;
      N.lp.connect(N.dry); N.dry.connect(N.master);
      N.lp.connect(N.wet); N.wet.connect(N.conv); N.conv.connect(N.master); N.master.connect(ctx.destination);
      N.ctx = ctx;
      N.ready = fetch(src)
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((ab) => ctx.decodeAudioData(ab))
        .then((b) => { N.buffer = b; })
        .catch((e) => { N.err = String(e?.message ?? e); console.error(TAG, "The ending song failed to load; the credits run silent.", e); });
    } catch (e) { console.error(TAG, "Web Audio unavailable; the credits run silent.", e); }
    return N;
  }
  function songReady(N) {
    return Promise.race([N.ready, new Promise((r) => setTimeout(r, SONG_WAIT_MS))]);
  }
  function songPos(N) {
    return N.source ? N.offset + (N.ctx.currentTime - N.startCtx) : null;
  }
  function stopSource(N) {
    if (!N.source) return;
    try { N.source.stop(); N.source.disconnect(); } catch {}
    N.source = null;
  }
  function playAt(N, t) {
    stopSource(N);
    const s = N.ctx.createBufferSource();
    s.buffer = N.buffer; s.loop = true;   // a song shorter than the music clock (MEND) loops instead of going silent (Mistilteinn: 210 s song)
    s.connect(N.lp);
    s.start(0, Math.max(0, t));
    N.source = s; N.startCtx = N.ctx.currentTime; N.offset = Math.max(0, t);
  }
  function closeSong(N) { stopSource(N); try { N.ctx?.close(); } catch {} }
  function setP(N, param, v) { try { param.setTargetAtTime(v, N.ctx.currentTime, 0.03); } catch { param.value = v; } }

  function sfx(src) {
    try {
      const AH = foundry?.audio?.AudioHelper ?? globalThis.AudioHelper;
      AH?.play({ src: forge(src), volume: SFX_VOL, autoplay: true, loop: false }, false);
    } catch (e) { console.debug(TAG, "sfx failed", e); }
  }

  // ── Run ───────────────────────────────────────────────────────────────────
  let run = null;
  let pending = null; // id of a start still loading (data, art, song buffer)

  async function start({ from = 0, id = foundry.utils.randomID(), catchUp = false, local = false } = {}) {
    if (run) stopLocal("restart");
    pending = id;
    let data;
    try { data = await loadData(); } catch (e) { console.error(TAG, "Could not load the credits data.", e); ui.notifications?.error("Ending credits: data file failed to load."); if (pending === id) pending = null; Hooks.callAll("oniCreditsEnded", { id, skipped: true, reason: "data" }); return; }
    const S = schedule(data.cast.length);
    const root = await build(data);
    const song = makeSong(forge(data.assets.song));
    try { await song.ctx?.resume(); } catch {}
    holdFoundryMusic();
    // Black until the song can play, so its opening is never skipped.
    const w0 = performance.now();
    if (from < MEND) await songReady(song);
    if (pending !== id) { // stopped (or restarted) while loading
      closeSong(song);
      root.remove(); releaseFoundryMusic();
      return;
    }
    pending = null;
    // A late joiner rejoins where everyone else is now, not where it was told.
    if (catchUp) from += (performance.now() - w0) / 1000;

    const q = (s) => root.querySelector(s);
    const els = {
      stage: q(".stage"), title: q(".title"), logo: q(".logo"), cc: [...root.querySelectorAll(".cc")],
      rollbox: q(".rollbox"), roll: q(".roll"), stills: q(".stills"), co: q(".co"), end: q(".end"),
      spans: [...root.querySelectorAll(".end .t span")], hako: q(".hako"), skip: q(".skip"), skipBar: q(".skip i")
    };
    const cues = [
      ["bump", S.stingAt + T.stingerLen * 0.42, () => sfx(data.assets.sfx.bump)],
      ["hop", S.stingAt + 0.3, () => sfx(data.assets.sfx.hop)],
      ["ding", S.stingAt + T.stingerLen * 0.75, () => sfx(data.assets.sfx.ding)]
    ];
    const fired = new Set(cues.filter(([, at]) => at < from - 0.05).map(([k]) => k));

    const me = { id, local, root, els, S, song, cues, fired, t: from, last: performance.now(), frame: 0, ending: false, holdStart: 0 };
    run = me;

    const fit = () => {
      const k = Math.min(innerWidth / 1920, innerHeight / 1080);
      els.stage.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px,${(innerHeight - 1080 * k) / 2}px) scale(${k})`;
      me.k = k;
    };
    fit();
    me.onResize = fit;
    addEventListener("resize", fit);
    me.onKey = (ev) => onKey(ev, me);
    me.onKeyUp = (ev) => onKeyUp(ev, me);
    document.addEventListener("keydown", me.onKey, true);
    document.addEventListener("keyup", me.onKeyUp, true);

    me.frame = requestAnimationFrame((now) => tick(now, me));
    Hooks.callAll("oniCreditsStarted", { id, from, total: S.total });
    console.log(TAG, `Started at ${from.toFixed(1)} s of ${S.total.toFixed(1)} s.`);
  }

  function tick(now, me) {
    if (run !== me) return;
    // Follow the song while it plays (mockup clock); otherwise wall time.
    const pos = me.song.ctx?.state === "running" ? songPos(me.song) : null;
    if (me.t < MEND && pos !== null && Math.abs(pos - me.t) < 0.3) me.t = pos;
    else me.t += (now - me.last) / 1000;
    me.last = now;
    const t = me.t;
    syncSong(me);
    for (const [k, at, fn] of me.cues) if (!me.fired.has(k) && t >= at) { me.fired.add(k); fn(); }
    render(me);
    if (me.holdStart) {
      const p = cl((now - me.holdStart) / SKIP_HOLD_MS);
      me.els.skipBar.style.width = `${p * 100}%`;
      if (p >= 1) { me.holdStart = 0; requestStop(); return; }
    }
    if (t >= me.S.total) { finish(me); return; }
    if (!me.local && isLeadGM() && now - (me.beat || 0) > BEAT_MS) { me.beat = now; emit({ op: "beat", id: me.id, at: t }); }
    me.frame = requestAnimationFrame((n) => tick(n, me));
  }

  function syncSong(me) {
    const t = me.t, N = me.song;
    if (!N.ctx) return;
    // Audio may still be locked (a reload before any click): keep asking.
    if (N.ctx.state === "suspended" && !me.resuming) { me.resuming = true; N.ctx.resume().catch(() => {}).finally(() => { me.resuming = false; }); }
    const g = mgain(t), x = cl((t - (MEND - T.fadeSec)) / T.fadeSec);
    setP(N, N.master.gain, TRACK_VOL * playlistVolume()); setP(N, N.dry.gain, g);
    setP(N, N.lp.frequency, 18000 * Math.pow(900 / 18000, Math.pow(x, 1.5)));
    setP(N, N.wet.gain, x > 0 ? 0.6 * Math.sqrt(g) : 0);
    if (N.ctx.state !== "running" || !N.buffer) return;
    if (t < MEND) {
      const pos = songPos(N);
      if (pos === null || Math.abs(pos - t) > 0.3) playAt(N, t);
    } else stopSource(N); // the reverb tail keeps ringing on its own
  }

  // ── Render: the mockup's render(), stateless from t ───────────────────────
  function render(me) {
    const t = me.t, S = me.S, E = me.els;
    E.title.style.opacity = 0.35 * fade(t, T.logoAt - 1, S.logoOut + 0.5, 1.5);
    E.logo.style.opacity = fade(t, T.logoAt, S.logoOut, 1.2);
    E.logo.style.transform = `translate(-50%,-55%) scale(${1 + 0.03 * cl((t - T.logoAt) / T.logoHold)})`;
    // cast cards: portrait first, then name, subtitle, "played by"; the walk sprite walks in from the right
    E.cc.forEach((el, i) => {
      const a = S.castAt + i * T.castCard, b = a + T.castCard;
      const gone = cl((b - t) / 0.6), on = t >= a && t < b;
      el.style.visibility = on ? "visible" : "hidden";
      if (!on) return;
      const part = (sel, delay, dx, dy, mul = 1) => {
        const q = outE(cl((t - a - delay) / (T.enterLen * mul)));
        const e = el.querySelector(sel);
        e.style.opacity = q * gone;
        e.style.transform = `translate(${(1 - q) * dx}px,${(1 - q) * dy}px)`;
      };
      part(".pf", 0, -160, 0); part(".a1", 0.18, 90, 0); part(".a2", 0.3, 90, 0); part(".a3", 0.42, 90, 0); part(".a4", 0.0, 320, 0, 2.2);
    });
    // staff roll
    const H = E.roll.offsetHeight, dur = S.rollEnd - 1 - S.staffAt;
    const p = cl((t - S.staffAt) / dur);
    E.roll.style.transform = `translateY(${1080 - (H + 1080) * p}px)`;
    E.rollbox.style.opacity = t >= S.staffAt - 0.5 && t < S.rollEnd + 0.5 ? 1 : 0;
    // stills
    const imgs = E.stills.children, n = imgs.length, seg = dur / n, f = T.stillFade;
    E.stills.style.opacity = fade(t, S.staffAt, S.rollEnd + 0.5, 1.5);
    for (let i = 0; i < n; i++) {
      const a = S.staffAt + i * seg;
      imgs[i].style.opacity = fade(t, a - (i ? f / 2 : 0), a + seg + (i < n - 1 ? f / 2 : 0), f);
      imgs[i].style.transform = `scale(${1.02 + 0.06 * cl((t - a) / seg)})`;
    }
    // company card
    E.co.style.opacity = Math.min(cl((t - S.rollEnd + 0.6) / 1.2), cl((MEND + T.tail - t) / 5));
    E.co.style.transform = `scale(${1 + 0.015 * cl((t - S.rollEnd) / T.fadeSec)})`;
    // THE END
    E.end.style.opacity = fade(t, S.endAt, S.saveAt + 2, 1.5);
    // post-credits: Hako hops in from the left, knocks the letters, hops off right
    const sp = (t - S.stingAt) / T.stingerLen;
    if (sp >= 0 && sp <= 1) {
      E.hako.style.opacity = 1;
      const x = -200 + 2300 * sp, hop = Math.abs(Math.sin(sp * Math.PI * 9));
      E.hako.style.transform = `translate(${x}px,${640 - 160 * hop}px) scaleX(-1)`;
      const sr = E.stage.getBoundingClientRect(), k = sr.width / 1920 || 1;
      E.spans.forEach((s) => {
        const r = s.getBoundingClientRect();
        const cx = (r.left + r.width / 2 - sr.left) / k;
        const d = x + 75 - cx, hit = cl(1 - Math.abs(d) / 120);
        s.style.transform = `translateY(${-60 * hit}px) rotate(${(d > 0 ? -1 : 1) * 14 * hit}deg)`;
      });
    } else {
      E.hako.style.opacity = 0;
      E.spans.forEach((s) => { s.style.transform = ""; });
    }
  }

  // ── Skip (GM holds Esc) and key blocking ──────────────────────────────────
  function onKey(ev, me) {
    // While the credits are up nothing reaches the game's key bindings
    // (token movement, menus). Browser keys (F5, F11) still work.
    ev.stopPropagation();
    if (ev.key === "Escape") {
      ev.preventDefault();
      if (!game.user?.isGM || ev.repeat) return;
      if (!me.holdStart) me.holdStart = performance.now();
      me.els.skip.style.opacity = 1;
    }
  }
  function onKeyUp(ev, me) {
    ev.stopPropagation();
    if (ev.key === "Escape") { me.holdStart = 0; me.els.skipBar.style.width = "0"; me.els.skip.style.opacity = 0; }
  }

  // ── Teardown ──────────────────────────────────────────────────────────────
  function teardown(me, fadeMs) {
    cancelAnimationFrame(me.frame);
    removeEventListener("resize", me.onResize);
    document.removeEventListener("keydown", me.onKey, true);
    document.removeEventListener("keyup", me.onKeyUp, true);
    stopSource(me.song);
    const closeCtx = () => closeSong(me.song);
    releaseFoundryMusic();
    if (fadeMs > 0) {
      me.root.style.transition = `opacity ${fadeMs}ms linear`;
      me.root.style.opacity = "0";
      setTimeout(() => { me.root.remove(); closeCtx(); }, fadeMs + 50);
    } else { me.root.remove(); closeCtx(); }
  }
  function finish(me) {
    if (run !== me) return;
    run = null;
    teardown(me, OUT_FADE_MS);
    Hooks.callAll("oniCreditsEnded", { id: me.id, skipped: false });
    console.log(TAG, "Finished.");
  }
  function stopLocal(reason = "stop") {
    pending = null;
    const me = run;
    if (!me) return false;
    run = null;
    teardown(me, 600);
    Hooks.callAll("oniCreditsEnded", { id: me.id, skipped: true, reason });
    console.log(TAG, `Stopped (${reason}).`);
    return true;
  }

  // ── Network ───────────────────────────────────────────────────────────────
  const isLeadGM = () => !!game.user?.isGM && (game.users?.activeGM ? game.users.activeGM.isSelf : true);
  const emit = (msg) => { try { game.socket.emit(CHANNEL, { type: MSG, ...msg }); } catch (e) { console.warn(TAG, "emit failed", e); } };

  function requestStop() {
    if (game.user?.isGM && run && !run.local) emit({ op: "stop", id: run.id });
    stopLocal("skip");
  }

  function onSocket(msg) {
    if (msg?.type !== MSG) return;
    switch (msg.op) {
      case "start": start({ from: Number(msg.from) || 0, id: msg.id }); break;
      case "stop":
        if (pending && (!msg.id || pending === msg.id)) pending = null;
        if (run && (!msg.id || run.id === msg.id)) stopLocal("gm");
        break;
      case "beat":
        if (run && run.id === msg.id && !isLeadGM() && Math.abs(run.t - Number(msg.at)) > RESYNC_S) {
          console.debug(TAG, `resync ${run.t.toFixed(2)} -> ${Number(msg.at).toFixed(2)}`);
          run.t = Number(msg.at);
        }
        break;
      case "query":
        if (isLeadGM() && run && !run.local) emit({ op: "state", to: msg.from, id: run.id, at: run.t });
        break;
      case "state":
        if (msg.to === game.user?.id && !run && !pending) start({ from: Number(msg.at) || 0, id: msg.id, catchUp: true });
        break;
    }
  }

  // ── API ───────────────────────────────────────────────────────────────────
  async function play({ from = 0, local = false } = {}) {
    if (!local && !game.user?.isGM) { ui.notifications?.warn("Only the GM can start the ending credits for everyone."); return false; }
    const id = foundry.utils.randomID();
    if (!local) emit({ op: "start", id, from });
    await start({ from, id, local });
    return true;
  }
  function stop() {
    if (!run && !pending) return false;
    if (game.user?.isGM && (run ? !run.local : true)) emit({ op: "stop", id: run?.id ?? pending });
    stopLocal("api");
    return true;
  }
  async function totalSeconds() {
    const data = await loadData();
    return schedule(data.cast.length).total;
  }

  Hooks.once("ready", () => {
    game.socket.on(CHANNEL, onSocket);
    // A reload mid-roll: ask the GM where the credits are.
    if (!game.user?.isGM) emit({ op: "query", from: game.user.id });
  });

  window.oni.Credits = {
    installed: true,
    play, stop, totalSeconds,
    isPlaying: () => !!run,
    elapsed: () => run?.t ?? null,
    // for tests
    _spec: { T, MEND, schedule, mgain },
    _debug: () => run && { t: run.t, local: !!run.local, ctx: run.song.ctx?.state ?? null, decoded: !!run.song.buffer, err: run.song.err ?? null, songTime: songPos(run.song), locked: game.audio?.locked, master: run.song.master?.gain.value ?? null, dry: run.song.dry?.gain.value ?? null, lp: run.song.lp?.frequency.value ?? null, wet: run.song.wet?.gain.value ?? null, foundryMusic: game.audio?.music?.gainNode?.gain.value ?? null }
  };
  console.debug(TAG, "Installed.");
})();
