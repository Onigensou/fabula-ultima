// ============================================================================
// Title Screen — Stage (per-game animated title layer)
//
// A game profile can give the title screen its own animated "stage": painted
// art, weather, logo and music, drawn as a full-window DOM layer over the
// title scene. The existing title menu (title-ui.js), load vote
// (title-load-ui.js), quit dialog and boot logos keep working unchanged on top.
//
// Only Mystery of Mistilteinn has a stage. In any other world (The Legend of
// Dragonslayer) every entry point below returns immediately, so its title is
// exactly as before: no DOM, no CSS, no settings, no audio.
//
// SPEC = the approved mockup, title round 8 (binder qa/mockups/title-r8,
// https://claude.ai/artifact/DmBh17Gq539UPjWBd94auU; locked in
// design/TITLE_SCREEN.md). Every number in the SPEC block is copied from it.
// Change the look there first, then port here.
//
// Game differences from the mockup (unavoidable, listed for review):
//   - Window size: the art fills any window (cover, edges trimmed); the logo,
//     "Press Any Key" and menu sit in a 16:9 safe area (contain) so they never
//     leave the screen. At 16:9 both are identical to the mockup.
//   - Music starts when the title opens (after the boot logos unlock audio),
//     not on the first key: the browser rule the mockup worked around is
//     already satisfied in Foundry. It plays on Foundry's music channel, so the
//     player's own music volume and the boot-logo fade apply. Level matched to
//     Dragonslayer's title song (mockup page slider was 50%).
//   - Menu entries are the engine's real buttons (title-ui.js) restyled; on
//     Esc the menu disappears at once while "Press Any Key" fades back (the
//     menu is re-rendered, so it cannot fade out).
//   - Chapter comes from the GM setting "Title screen chapter" (the mockup had
//     buttons). The review panel, tuning sliders, layer toggles, pause and
//     speed controls are mockup-only.
//   - The zoom into town plays when the table's load vote succeeds (every
//     client), then the engine's scene-change cover takes over in the same
//     white and reveals the loaded scene. New Game stays greyed out.
//
// API (globalThis.TitleScreen.Stage):
//   active()      -> true when this world's profile has a stage
//   open()        -> mount (idempotent); returns true if a stage is shown
//   uiHost()      -> element the title menu mounts into, or null
//   onScreen(s)   -> title-ui reports "pressany" | "menu"
//   enter()       -> load vote succeeded: zoom into town, fade to white
//   cancelEnter() -> load failed: back to the menu
//   leave()       -> the title scene is going away: unmount
// ============================================================================
(() => {
  const TS  = globalThis.TitleScreen ??= {};
  const TAG = "[TitleScreen][Stage]";
  const MODULE_ID = "fabula-ultima-companion";
  const CHAPTER_SETTING = "titleChapter";

  // ══════════ SPEC (mockup r8). Coordinates are 1920x1080 stage pixels. ══════════
  const CDN = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Campaign/Mystery%20of%20Mistilteinn";
  const MISTILTEINN = {
    art: {
      day:     `${CDN}/ui/title/ui_title_day.webp`,
      night:   `${CDN}/ui/title/ui_title_night.webp`,
      foliage: `${CDN}/ui/title/ui_title_foliage.webp`,
    },
    // Both files are level-matched at -17.4 LUFS (binder assets/ASSET_REGISTRY.csv), so one gain.
    themes: {
      day:   { src: `${CDN}/bgm/bgm_title-day.ogg`,   name: "The Forgotten Village" },
      night: { src: `${CDN}/bgm/bgm_title-night.ogg`, name: "A Mysterious Door" },
    },
    fonts: "https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@700;900&family=Cinzel:wght@500;700&family=Cormorant+Garamond:ital,wght@1,500;1,600&display=swap",
    P: {
      fog:    { cycle: 120, clear: 0.22, roll: 0.26, hold: 0.24, speeds: [9, 15, 24], weights: [0.9, 1, 0.8], tint: [221, 231, 234] },
      scrim:  { max: 0.5 },
      smoke:  { rate: 1.4, rise: 34, drift: 10, life: 8, size: 12, grow: 4.2, alpha: 0.42 },
      leaves: { count: 22, wind: 26, gustEvery: 17, gustLen: 4, gustBoost: 3, fall: [34, 66], size: [9, 15],
                colors: ["#f2b632", "#e07b28", "#c4482a", "#f5cf4a", "#b8862f", "#d9632b"] },
      motes:  { count: 30 },
      glints: { every: 0.9 },
      birds:  { every: 40, y: 430, count: 6, speed: 70 },
      logo:   { y: 34, shimmerEvery: 8, shimmerLen: 2.2, sailSpeed: 14 },
      ui:     { anyY: 900, menuX: 960, menuY: 806 },
      foliage: { sway: 0.010, period: 7.5, gust: 0.012, night: 0.6, blur: 0, push: 1.7 },
      enter:  { zoom: 2.6, ox: 0.54, oy: 0.6, dive: 2.6, whiteAt: 1.7, whiteLen: 1.1 },
      bgmSwitchAt: 0.5,   // night amount at which the theme changes (middle of dusk / dawn)
      bgmFade: 3,         // crossfade seconds
      bgmVolume: 0.12,    // game: matched to Dragonslayer's title song as it plays in Foundry
      white: "#fffaf0",
    },
    hub: {
      smoke: [[700, 620], [1322, 588]],
      windows: [[625,683], [683,683], [728,683], [842,683], [600,633], [1250,658], [1317,658], [1267,683], [1450,692]],
      red: [[992, 653]],
      glints: [[67,75], [142,225], [217,308], [342,92], [358,275], [533,150], [442,400], [375,567], [250,550], [133,450], [42,342], [300,417], [1808,100], [1733,208], [1583,267], [1392,342], [1700,450], [1833,333], [1875,533]],
      spawn: [{ x0: 0, x1: 560, y0: 0, y1: 600, w: 0.65 }, { x0: 1300, x1: 1920, y0: 0, y1: 520, w: 0.35 }],
      motes: { x0: 0, x1: 1100, y0: 120, y1: 900 },
      fog: { top: 600, rise: 60, height: 260, x0: 240, x1: 1720 },
    },
    // Approved r8 layer state: every layer on except "Window lights" (they still glow at night).
    on: { fog: true, windows: false, smoke: true, leaves: true, motes: true, glints: true, birds: true, logo: true, foliage: true },
    clock: { duskStart: 17.5, nightFrom: 19, dawnStart: 5, dayFrom: 6.5 },
    chapters: [
      { name: "Chapter 1 · A quiet autumn", fogBase: 0.06, fogMax: 0.4, tint: null, tintA: 0, windowsAlways: false, birds: true, leaves: 1, red: false },
      { name: "Chapter 2 · Rumours", fogBase: 0.15, fogMax: 0.75, tint: "linear-gradient(rgba(120,140,190,.55),rgba(80,100,140,.5))", tintA: 0.35, tintBlend: "soft-light", windowsAlways: false, birds: true, leaves: 0.8, red: false },
      { name: "Chapter 3 · The fog thickens", fogBase: 0.45, fogMax: 0.95, tint: "linear-gradient(rgba(104,87,116,.9),rgba(32,41,61,.9))", tintA: 0.5, tintBlend: "multiply", windowsAlways: true, birds: false, leaves: 0.6, red: false },
      { name: "Chapter 4 · The last night", fogBase: 0.6, fogMax: 0.95, tint: "linear-gradient(rgba(163,38,64,.9),rgba(32,20,40,.9))", tintA: 0.55, tintBlend: "multiply", windowsAlways: true, birds: false, leaves: 0.35, red: true },
    ],
    logo: {
      rim: "#e3bd68", rimW: 7, body: "url(#tsx-dusk)",
      // skyline, left to right: trees A + B', windmill, inn, town hall, parish church, guild, warehouse, tree C
      shapes: [
        "M40 345 Q70 314 150 308 L950 308 Q1035 312 1060 345 Z",
        "M100 300 L104 232 Q92 218 80 224 Q96 206 108 216 L112 192 L120 216 Q134 206 146 222 Q130 216 120 234 L124 300 Z",
        "C110 168 62", "C72 198 38", "C150 194 40", "C112 122 34",
        "M208 300 L211 250 L221 250 L225 300 Z", "C215 214 44", "C185 232 28", "C246 230 30",
        "M296 300 L304 192 L336 192 L344 300 Z", "M296 194 L320 160 L344 194 Z",
        "M380 300 L380 240 L415 200 L450 240 L450 232 L478 206 L506 234 L506 300 Z", "M392 222 L392 196 L404 196 L404 210 Z",
        "M520 300 L520 232 L548 232 L548 210 L566 184 L584 210 L584 232 L620 232 L620 300 Z",
        "M640 300 L640 252 L690 236 L690 300 Z", "M690 300 L690 152 L730 152 L730 300 Z", "M686 154 L710 42 L734 154 Z",
        "M730 300 L730 240 L760 214 L790 240 L790 300 Z", "M707 44 L707 22 L713 22 L713 44 Z M702 30 L718 30 L718 35 L702 35 Z",
        "M810 300 L810 228 L850 198 L890 228 L890 300 Z", "M866 212 L866 192 L878 192 L878 220 Z",
        "M900 300 L900 250 L940 232 L980 250 L980 300 Z",
        "M1012 300 L1015 250 L1025 250 L1030 300 Z", "C1020 204 50", "C990 226 30", "C1052 222 32",
      ],
      windows: [[316, 236], [396, 256], [424, 264], [466, 252], [488, 264], [534, 250], [558, 250], [600, 250], [562, 210], [704, 190], [704, 226], [746, 256], [770, 256],
        [824, 244], [846, 244], [868, 244], [934, 264], [656, 268]],
      mill: { x: 320, y: 176, len: 96 },
      letters: "MISTILTEINN", size: 132, big: 168, baseY: 402, fitW: 1030, gap: -2,
      jitter: [[-4, 6], [5, -6], [-4, 4], [3, -8], [-6, 2], [4, -4], [-3, 6], [5, -6], [-5, 2], [4, -4], [5, 6]],
      plate: { x: 160, y: 222, w: 250, h: 56, text: "Mystery of" },
    },
    // New Game plays this opening (title-newgame.js): the CS001 event tile the cutscene port wrote on R00
    newGame: { scene: "R00 Ravenfall Bridge", event: "cs001-opening" },
    copy: "© 2026 ONIGASHIMA",
    pressAny: "Press Any Key",
  };
  const STAGES = { mistilteinn: MISTILTEINN };

  const profileId = () => globalThis.FU?.GameProfile?.id?.() ?? "dragonslayer";
  const spec = () => STAGES[profileId()] ?? null;

  // ── Chapter setting (registered only in a world that has a stage) ─────────────
  Hooks.once("init", () => {
    const S = spec(); if (!S) return;
    game.settings.register(MODULE_ID, CHAPTER_SETTING, {
      name: "Title screen chapter",
      hint: "How the title screen looks: fog, colour and the finale. Follows the campaign's progress; the GM sets it.",
      scope: "world", config: true, type: Number, default: 1,
      choices: Object.fromEntries(S.chapters.map((c, i) => [i + 1, c.name])),
      onChange: (v) => { if (stage) stage.setChapter(v); },
    });
  });
  function chapterNow() {
    try { const v = Number(game.settings.get(MODULE_ID, CHAPTER_SETTING)); return Number.isFinite(v) ? v : 1; } catch { return 1; }
  }

  // ── helpers (same as the mockup) ─────────────────────────────────────────────
  const W = 1920, H = 1080;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeOut = (k) => 1 - (1 - k) ** 3, easeInQ = (k) => k * k;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ── stylesheet (only injected in a world with a stage) ──────────────────────
  const CSS = `
    /* Two layers: the art below Foundry's panels (z 50); logo, menu and white fade above
       them (z 60, like the engine's own #ts-overlay) so the GM can still click both. */
    #tsx-root{position:fixed;inset:0;z-index:50;overflow:hidden;background:#1a1512;pointer-events:none;user-select:none}
    #tsx-top{position:fixed;inset:0;z-index:60;overflow:hidden;pointer-events:none;user-select:none}
    #tsx-art,#tsx-ui{position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
    #tsx-art{overflow:hidden}
    #tsx-cam{position:absolute;inset:0}
    .tsx-shot{position:absolute;inset:0}
    .tsx-shot>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
    .tsx-shot>img.tsx-night{opacity:0}
    #tsx-tint{position:absolute;inset:0;pointer-events:none;opacity:0}
    #tsx-scrim{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to bottom,rgba(32,41,61,0) 30%,rgba(60,78,96,.55) 100%);mix-blend-mode:multiply;opacity:0}
    .tsx-win{position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:radial-gradient(circle,#fff4cf 0,#ffc56b 22%,rgba(255,170,70,.35) 45%,rgba(255,150,60,0) 70%);mix-blend-mode:screen;opacity:0;pointer-events:none}
    .tsx-win.red{background:radial-gradient(circle,#ffd0d0 0,#ff3b4f 25%,rgba(163,38,64,.45) 50%,rgba(163,38,64,0) 72%)}
    #tsx-root canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
    #tsx-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 75% 70% at 50% 48%,rgba(0,0,0,0) 55%,rgba(20,10,6,.45) 100%)}
    #tsx-foliage{position:absolute;inset:0;pointer-events:none;background:center/100% 100% no-repeat;transform-origin:50% 52%;will-change:transform,filter}
    #tsx-logo{position:absolute;left:0;top:0;display:grid;justify-items:center;pointer-events:none;transform-origin:50% 0;filter:drop-shadow(0 3px 2px rgba(40,22,10,.85)) drop-shadow(0 0 22px rgba(255,214,140,.35));opacity:0}
    #tsx-logo svg{width:900px;height:360px;overflow:visible}
    #tsx-logo .tsx-ltr{font-family:"Cinzel Decorative",serif;font-weight:900}
    #tsx-logo .tsx-lw{fill:#ffd27a}
    #tsx-any{position:absolute;left:0;right:0;text-align:center;font:500 26px Cinzel,serif;letter-spacing:9px;color:#f6ead0;text-shadow:0 0 26px rgba(214,166,80,.9),0 2px 6px rgba(0,0,0,.95);pointer-events:none;opacity:0}
    #tsx-copy{position:absolute;left:0;right:0;bottom:12px;text-align:center;font:500 17px "Alegreya Sans","Signika",sans-serif;letter-spacing:2px;color:rgba(246,234,208,.75);text-shadow:0 1px 3px #000;pointer-events:none}
    #tsx-host{position:absolute;inset:0}
    #tsx-white{position:absolute;inset:0;pointer-events:none;opacity:0}

    /* The engine's title menu (title-ui.js), restyled to the mockup's menu. */
    #tsx-host #ts-overlay{display:block;font-family:Cinzel,serif}
    #tsx-host .ts-pressany{position:absolute;inset:0;margin:0;opacity:0;animation:none;cursor:pointer}
    /* the GM's panels stay usable: the GM's click target is only the "Press Any Key" band */
    body.tsx-gm #tsx-host .ts-pressany{inset:auto;left:560px;width:800px;top:${MISTILTEINN.P.ui.anyY - 50}px;height:100px}
    #tsx-host .ts-menu{position:absolute;left:${MISTILTEINN.P.ui.menuX}px;top:${MISTILTEINN.P.ui.menuY}px;transform:translateX(-50%);display:grid;gap:0;justify-items:center;animation:none;opacity:0}
    #tsx-host .ts-menu::before{content:"";position:absolute;inset:-26px -150px;z-index:-1;background:radial-gradient(ellipse at center,rgba(40,26,16,.5) 0,rgba(40,26,16,.28) 45%,rgba(40,26,16,0) 72%)}
    #tsx-host .ts-menu-btn{all:unset;box-sizing:border-box;display:block;position:relative;font:500 27px/1.2 Cinzel,serif;letter-spacing:4px;color:#e8d6ae;padding:5px 46px;text-shadow:0 2px 4px rgba(0,0,0,.9);pointer-events:auto;cursor:pointer;transition:color .12s,transform .15s;text-transform:none;white-space:nowrap}
    #tsx-host .ts-menu-btn.is-focus,#tsx-host .ts-menu-btn:hover:not(.is-stub){color:#fff3cc;text-shadow:0 0 16px rgba(214,166,80,.85),0 2px 4px rgba(0,0,0,.9)}
    #tsx-host .ts-menu-btn.is-focus::before{content:"";position:absolute;left:4px;top:50%;width:34px;height:22px;margin-top:-11px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 30 20'%3E%3Cpath d='M2 10 C9 9 14 10 18 10' stroke='%236f7f3a' stroke-width='1.8' fill='none'/%3E%3Cellipse cx='10' cy='5' rx='7' ry='2.6' transform='rotate(-20 10 5)' fill='%238aa04a'/%3E%3Cellipse cx='10' cy='15' rx='7' ry='2.6' transform='rotate(20 10 15)' fill='%23768d3c'/%3E%3Ccircle cx='22' cy='10' r='4' fill='%23f6f1e2'/%3E%3Ccircle cx='21' cy='9' r='1.2' fill='%23fff'/%3E%3C/svg%3E") no-repeat center/contain}
    #tsx-host .ts-menu-btn.is-stub{opacity:.38;cursor:default;pointer-events:none}
    @media(prefers-reduced-motion:reduce){#tsx-host .ts-menu-btn{transition:none}}

    /* Foundry's own panels: hidden for players on this title; the GM keeps them between the art and the menu. */
    body.tsx-on:not(.tsx-gm) #interface,
    body.tsx-on:not(.tsx-gm) #oni-cr-button-root,
    body.tsx-on:not(.tsx-gm) #oni-movement-control-badge-root{visibility:hidden}
    body.tsx-on.tsx-gm #interface{position:relative;z-index:51}
  `;

  // ── fog texture: soft tileable noise drawn once (mockup fogTex) ─────────────
  function fogTex(P, seed, w, h, blobs, alpha) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const [R, G, B] = P.fog.tint;
    for (let i = 0; i < blobs; i++) {
      const x = r() * w, y = h * (0.25 + r() * 0.75), rad = h * (0.18 + r() * 0.45), a = alpha[0] + r() * alpha[1];
      for (const dx of [-w, 0, w]) { const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, rad);
        gr.addColorStop(0, `rgba(${R},${G},${B},${a})`); gr.addColorStop(1, `rgba(${R},${G},${B},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    }
    return c;
  }

  // ── logo SVG (mockup buildLogo / fitWord, ids prefixed tsx-) ────────────────
  function logoSvg(L) {
    const sh = (s, extra) => s[0] === "C" ? (([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" ${extra}/>`)(s.slice(1).trim().split(/\s+/)) : `<path d="${s}" ${extra}/>`;
    const rimAttr = `fill="${L.rim}" stroke="${L.rim}" stroke-width="${L.rimW * 2}" stroke-linejoin="round"`;
    const bodyAttr = `fill="${L.body}"`;
    const M = L.mill;
    const blades = (attr) => [0, 90, 180, 270].map((a) => `<g transform="rotate(${a})"><path d="M-5 0 L-9 -${M.len} L9 -${M.len} L5 0 Z" ${attr}/><path d="M-9 -${M.len * 0.35} L9 -${M.len * 0.35} M-9 -${M.len * 0.65} L9 -${M.len * 0.65}" stroke="${L.rim}" stroke-width="2" fill="none" opacity=".7"/></g>`).join("");
    let sky = `<g>${L.shapes.map((x) => sh(x, rimAttr)).join("")}</g><g>${L.shapes.map((x) => sh(x, bodyAttr)).join("")}</g>`;
    sky += L.windows.map(([x, y], i) => `<rect class="tsx-lw" x="${x - 2}" y="${y - 2}" width="13" height="16" rx="2" data-w="${i}"/>`).join("");
    sky += `<g transform="translate(${M.x} ${M.y})"><g class="tsx-sails">${blades(rimAttr.replace(`stroke-width="${L.rimW * 2}"`, `stroke-width="${L.rimW}"`))}${blades(bodyAttr)}</g><circle r="7" fill="${L.rim}"/></g>`;
    const word = `<g class="tsx-wordfit">${[...L.letters].map((c, i) => { const big = i === 0 || i === L.letters.length - 1, fs = big ? L.big : L.size;
      return `<g data-l="${i}"><text class="tsx-ltr" text-anchor="middle" font-size="${fs}" fill="url(#tsx-gold)" stroke="#3b2a24" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${c}</text>`
        + `<text class="tsx-ltr tsx-shn" text-anchor="middle" font-size="${fs}" fill="#fffbe8" opacity="0">${c}</text></g>`; }).join("")}</g>`;
    const P2 = L.plate;
    const plate = `<rect x="${P2.x}" y="${P2.y}" width="${P2.w}" height="${P2.h}" rx="${P2.h / 2}" fill="#f1e4c8" stroke="#3b2a24" stroke-width="5"/>`
      + `<rect x="${P2.x + 7}" y="${P2.y + 7}" width="${P2.w - 14}" height="${P2.h - 14}" rx="${P2.h / 2 - 7}" fill="none" stroke="#c8913a" stroke-width="2"/>`
      + `<text x="${P2.x + P2.w / 2}" y="${P2.y + P2.h / 2 + 13}" text-anchor="middle" font-family="Cormorant Garamond,serif" font-style="italic" font-weight="600" font-size="40" fill="#5a2e2a" letter-spacing="2">${P2.text}</text>`;
    return `<svg viewBox="0 0 1100 440" aria-label="Mystery of Mistilteinn">
      <defs>
        <linearGradient id="tsx-gold" x1="0" y1="-125" x2="0" y2="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff3c4"/><stop offset=".35" stop-color="#f0cd74"/><stop offset=".7" stop-color="#c8913a"/><stop offset="1" stop-color="#8a5a1c"/></linearGradient>
        <linearGradient id="tsx-dusk" x1="0" y1="40" x2="0" y2="345" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5a3c36"/><stop offset="1" stop-color="#2e1f1b"/></linearGradient>
      </defs>
      <g>${sky}</g><g>${word}</g><g>${plate}</g></svg>`;
  }
  function fitWord(root, L) {
    const g = root.querySelector(".tsx-wordfit"); if (!g) return;
    g.removeAttribute("transform");
    let x = 0; const gap = L.gap;
    g.querySelectorAll("g[data-l]").forEach((el) => { const t = el.querySelector("text"), w = t.getComputedTextLength(), [r, dy] = L.jitter[+el.dataset.l] || [0, 0];
      el.setAttribute("transform", `translate(${(x + w / 2).toFixed(1)} ${L.baseY + dy}) rotate(${r})`); x += w + gap; });
    const tw = x - gap; if (!(tw > 0)) return;
    const k = Math.min(1.2, L.fitW / tw);
    g.setAttribute("transform", `translate(${(550 - tw * k / 2).toFixed(1)} ${(L.baseY * (1 - k)).toFixed(1)}) scale(${k.toFixed(4)})`);
  }

  // ── the stage ────────────────────────────────────────────────────────────────
  class Stage {
    constructor(S) {
      this.S = S; this.P = S.P; this.on = S.on; this.hub = S.hub;
      this.T = 0; this.introT = 0; this.last = 0; this.raf = 0; this.tweens = [];
      this.chap = clamp(chapterNow() - 1, 0, S.chapters.length - 1);
      this.mode = "any";     // any | menu | enter
      this.anyA = 1; this.menuA = 0; this.whiteA = 0; this.logoOut = 0; this.folOut = 0; this.bgmMaster = 1;
      this.cam = { s: 1, ox: 0.5, oy: 0.55 };
      this.nightA = 0;
      this.smoke = []; this.leaves = []; this.motes = []; this.glints = []; this.flock = null;
      this.nextBird = 6; this.smokeAcc = 0; this.glintAcc = 0;
      this.bgm = { ready: false, want: "day", day: null, night: null, v: { day: 0, night: 0 } };
      this.build();
      this.layout = this.layout.bind(this);
      window.addEventListener("resize", this.layout);
      this.layout();
      this.frame = this.frame.bind(this);
      this.raf = requestAnimationFrame((n) => { this.last = n; this.frame(n); });
      this.startMusic();
    }

    // DOM
    build() {
      const S = this.S, P = this.P, hub = this.hub;
      if (!document.getElementById("tsx-css")) { const st = document.createElement("style"); st.id = "tsx-css"; st.textContent = CSS; document.head.appendChild(st); }
      if (S.fonts && !document.getElementById("tsx-fonts")) { const l = document.createElement("link"); l.id = "tsx-fonts"; l.rel = "stylesheet"; l.href = S.fonts; document.head.appendChild(l); }
      const root = this.root = document.createElement("div");
      root.id = "tsx-root";
      root.innerHTML = `
        <div id="tsx-art">
          <div id="tsx-cam">
            <div class="tsx-shot"><img class="tsx-day" alt=""><img class="tsx-night" alt=""><div class="tsx-wins"></div></div>
            <canvas id="tsx-smoke" width="${W}" height="${H}"></canvas>
            <canvas id="tsx-fogc" width="${W}" height="${H}"></canvas>
            <div id="tsx-tint"></div>
            <div id="tsx-scrim"></div>
          </div>
          <canvas id="tsx-fx" width="${W}" height="${H}"></canvas>
          <div id="tsx-vig"></div>
          <div id="tsx-foliage"></div>
        </div>`;
      const top = this.top = document.createElement("div");
      top.id = "tsx-top";
      top.innerHTML = `
        <div id="tsx-ui">
          <div id="tsx-logo">${logoSvg(S.logo)}</div>
          <div id="tsx-any">${S.pressAny}</div>
          <div id="tsx-copy">${S.copy}</div>
          <div id="tsx-host"></div>
        </div>
        <div id="tsx-white"></div>`;
      const q = (s) => root.querySelector(s) ?? top.querySelector(s);
      this.el = {
        art: q("#tsx-art"), ui: q("#tsx-ui"), cam: q("#tsx-cam"), day: q("img.tsx-day"), night: q("img.tsx-night"), wins: q(".tsx-wins"),
        fogc: q("#tsx-fogc"), tint: q("#tsx-tint"), scrim: q("#tsx-scrim"),
        smoke: q("#tsx-smoke"), fx: q("#tsx-fx"), foliage: q("#tsx-foliage"),
        logo: q("#tsx-logo"), any: q("#tsx-any"), host: q("#tsx-host"), white: q("#tsx-white"),
      };
      const e = this.el;
      e.day.src = S.art.day; e.night.src = S.art.night;
      e.foliage.style.backgroundImage = `url("${S.art.foliage}")`;
      e.white.style.background = P.white;
      e.wins.innerHTML = hub.windows.map(([x, y]) => `<div class="tsx-win" style="left:${x}px;top:${y}px"></div>`).join("")
        + hub.red.map(([x, y]) => `<div class="tsx-win red" style="left:${x}px;top:${y}px"></div>`).join("");
      this.winEls = [...e.wins.querySelectorAll(".tsx-win")];
      this.fogSizes = [[1400, 420], [2000, 520], [1100, 360]];
      // perf: fog is drawn on a canvas (like smoke/leaves). Sliding the fog as page elements
      // (background-position or transform) repainted the whole stage every frame: 20 fps.
      { const F = hub.fog, bw = F.x1 - F.x0, bh = F.height;
        this.fogTiles = this.fogSizes.map(([w, h], i) => fogTex(P, 7 + i * 131, w, h, 90, [0.09, 0.14]));
        const band = this.fogBand = document.createElement("canvas"); band.width = bw; band.height = bh; this.fogBandG = band.getContext("2d");
        // the old CSS mask: vertical fade (0, 42%-68%, 100%) intersected with horizontal fade (0, 16%-84%, 100%)
        const m = this.fogMask = document.createElement("canvas"); m.width = bw; m.height = bh; const mg = m.getContext("2d");
        const lin = (x0, y0, x1, y1, a, b) => { const gr = mg.createLinearGradient(x0, y0, x1, y1);
          gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(a, "#000"); gr.addColorStop(b, "#000"); gr.addColorStop(1, "rgba(0,0,0,0)"); return gr; };
        mg.fillStyle = lin(0, 0, 0, bh, 0.42, 0.68); mg.fillRect(0, 0, bw, bh);
        mg.globalCompositeOperation = "destination-in"; mg.fillStyle = lin(0, 0, bw, 0, 0.16, 0.84); mg.fillRect(0, 0, bw, bh);
        this.gx = e.fogc.getContext("2d"); }
      this.sx = e.smoke.getContext("2d"); this.fx = e.fx.getContext("2d");
      this.puff = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(236,230,220,.9)"); gr.addColorStop(1, "rgba(236,230,220,0)");
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; })();
      this.logoWins = [...e.logo.querySelectorAll(".tsx-lw")]; this.shines = [...e.logo.querySelectorAll(".tsx-shn")]; this.sails = e.logo.querySelector(".tsx-sails");
      e.logo.style.left = W / 2 + "px"; e.logo.style.top = P.logo.y + "px";
      e.any.style.top = P.ui.anyY + "px";
      document.body.appendChild(root);
      document.body.appendChild(top);
      document.body.classList.add("tsx-on");
      document.body.classList.toggle("tsx-gm", !!game.user?.isGM);
      this.setChapter(this.chap + 1);
      const refit = () => fitWord(e.logo, S.logo);
      refit(); document.fonts?.ready.then(refit); document.fonts?.addEventListener?.("loadingdone", refit);
      this.refit = refit;
    }

    // art fills the window (cover); logo + menu stay inside a 16:9 safe area (contain)
    layout() {
      const w = window.innerWidth, h = window.innerHeight;
      const c = Math.max(w / W, h / H), k = Math.min(w / W, h / H);
      this.el.art.style.transform = `translate(${((w - W * c) / 2).toFixed(1)}px,${((h - H * c) / 2).toFixed(1)}px) scale(${c.toFixed(5)})`;
      this.el.ui.style.transform = `translate(${((w - W * k) / 2).toFixed(1)}px,${((h - H * k) / 2).toFixed(1)}px) scale(${k.toFixed(5)})`;
    }

    setChapter(n) {
      this.chap = clamp((Number(n) || 1) - 1, 0, this.S.chapters.length - 1);
      const C = this.S.chapters[this.chap];
      this.el.tint.style.background = C.tint || "none"; this.el.tint.style.mixBlendMode = C.tintBlend || "normal";
    }

    tween(delay, dur, fn, done) { this.tweens.push({ t0: this.T + delay, dur, fn, done }); }
    runTweens() {
      const keep = [];
      for (const w of this.tweens) { if (this.T < w.t0) { keep.push(w); continue; } const k = w.dur > 0 ? clamp((this.T - w.t0) / w.dur, 0, 1) : 1; w.fn?.(k); if (k < 1) keep.push(w); else w.done?.(); }
      this.tweens = keep;
    }

    // title-ui reports its screen: "Press Any Key" and the menu crossfade like the mockup
    onScreen(screen) {
      if (this.mode === "enter") return;
      if (screen === "menu" && this.mode !== "menu") {
        this.mode = "menu"; const a0 = this.anyA, m0 = this.menuA;
        this.tween(0, 0.5, (k) => { this.anyA = a0 * (1 - k); this.menuA = lerp(m0, 1, k); });
      } else if (screen === "pressany" && this.mode !== "any") {
        this.mode = "any"; const a0 = this.anyA;
        this.menuA = 0;
        this.tween(0, 0.4, (k) => { this.anyA = lerp(a0, 1, k); });
      }
    }

    enter() {
      if (this.mode === "enter") return;
      this.mode = "enter"; const E = this.P.enter;
      // the engine's scene-change cover takes over in the same white (screen-transition.js)
      try { window.oni?.ScreenTransition?.nextCover?.(this.P.white); } catch { /* optional */ }
      this.cam.ox = E.ox; this.cam.oy = E.oy;
      const m0 = this.menuA, a0 = this.anyA;
      this.tween(0, 0.35, (k) => { this.menuA = m0 * (1 - k); this.anyA = a0 * (1 - k); });
      this.tween(0, E.dive, (k) => { this.cam.s = lerp(1, E.zoom, easeInQ(k)); this.logoOut = easeOut(Math.min(1, k * 1.6)); this.folOut = easeInQ(Math.min(1, k * 1.25)); });
      this.tween(E.whiteAt, E.whiteLen, (k) => { this.whiteA = k; });
      this.tween(0, E.whiteAt + E.whiteLen, (k) => { this.bgmMaster = 1 - k; });
    }

    cancelEnter() {
      if (this.mode !== "enter") return;
      try { window.oni?.ScreenTransition?.nextCover?.(""); } catch { /* optional */ }
      this.tweens = [];
      const w0 = this.whiteA, s0 = this.cam.s, l0 = this.logoOut, f0 = this.folOut, b0 = this.bgmMaster;
      this.mode = "menu";
      this.tween(0, 1.0, (k) => { this.whiteA = w0 * (1 - k); this.cam.s = lerp(s0, 1, k); this.logoOut = l0 * (1 - k); this.folOut = f0 * (1 - k); this.bgmMaster = lerp(b0, 1, k); this.menuA = k; },
        () => { this.cam.ox = 0.5; this.cam.oy = 0.55; });
    }

    // ── music: day / night theme on Foundry's music channel ──
    async startMusic() {
      try {
        await (game.audio?.unlock ?? game.audio?.awaitFirstGesture?.());
        if (this.dead) return;
        const Sound = foundry.audio.Sound;
        // The theme for the player's current time first, so it can start playing
        // while the other one is still loading.
        const order = this.nightAmt() >= this.P.bgmSwitchAt ? ["night", "day"] : ["day", "night"];
        for (const k of order) {
          const s = new Sound(this.S.themes[k].src, { context: game.audio.music });
          await s.load();
          if (this.dead) { try { s.stop(); } catch {} return; }
          this.bgm[k] = s;
          this.bgm.ready = true;
        }
      } catch (err) { console.warn(TAG, "Title music unavailable:", err); }
    }
    bgmTick(dt) {
      const B = this.bgm; if (!B.ready) return;
      const want = this.nightA >= this.P.bgmSwitchAt ? "night" : "day";
      B.want = want;
      for (const k of ["day", "night"]) {
        const s = B[k]; if (!s) continue;
        const target = k === want ? 1 : 0, stepV = dt / Math.max(0.05, this.P.bgmFade);
        B.v[k] = target > B.v[k] ? Math.min(target, B.v[k] + stepV) : Math.max(target, B.v[k] - stepV);
        const vol = Math.min(1, B.v[k] * this.P.bgmVolume * this.bgmMaster);
        if (B.v[k] > 0 && !s.playing && !s._tsxStarting) { s._tsxStarting = true; s.play({ loop: true, volume: vol }).finally(() => { s._tsxStarting = false; }); }
        else if (s.playing) { s.volume = vol; if (B.v[k] <= 0) s.stop(); }
      }
    }

    // ── simulation (mockup step) ──
    gust(t) { const L = this.P.leaves, p = t % L.gustEvery; return p < L.gustLen ? Math.sin((p / L.gustLen) * Math.PI) : 0; }
    newLeaf(initial) {
      const L = this.P.leaves, sp = this.hub.spawn, s = Math.random() < sp[0].w ? sp[0] : sp[1];
      return { x: initial ? rnd(0, W) : rnd(s.x0, s.x1), y: initial ? rnd(-40, H) : rnd(s.y0, s.y1) - (Math.random() < 0.4 ? 0 : rnd(0, 200)) - 20,
        vy: rnd(L.fall[0], L.fall[1]), sz: rnd(L.size[0], L.size[1]), rot: rnd(0, 6.28), vr: rnd(-2, 2), ph: rnd(0, 6.28), fq: rnd(0.8, 1.8), amp: rnd(14, 34),
        flip: rnd(0, 6.28), vf: rnd(2, 5), col: L.colors[(Math.random() * L.colors.length) | 0], a: 0 };
    }
    newMote(initial) { const A = this.hub.motes; return { x: rnd(A.x0, A.x1), y: initial ? rnd(A.y0, A.y1) : A.y1, r: rnd(0.8, 2.4), vy: -rnd(4, 12), vx: rnd(2, 9), ph: rnd(0, 6.28), age: initial ? rnd(0, 10) : 0, life: rnd(8, 16) }; }
    step(dt, t) {
      const P = this.P, on = this.on, C = this.S.chapters[this.chap], sh = this.hub, g = this.gust(t);
      if (on.smoke && sh.smoke.length) { this.smokeAcc += dt * P.smoke.rate * sh.smoke.length;
        while (this.smokeAcc >= 1) { this.smokeAcc -= 1; const [x, y] = sh.smoke[(Math.random() * sh.smoke.length) | 0];
          this.smoke.push({ x: x + rnd(-2, 2), y, age: 0, life: P.smoke.life * rnd(0.8, 1.2), s: P.smoke.size * rnd(0.8, 1.2), wob: rnd(0, 6.28) }); } }
      for (const p of this.smoke) { p.age += dt; p.y -= P.smoke.rise * dt * (1 - p.age / p.life * 0.5); p.x += (P.smoke.drift + P.leaves.wind * 0.25 * (1 + g * 2)) * dt * (p.age / p.life + 0.2) + Math.sin(t * 0.8 + p.wob) * 4 * dt; }
      this.smoke = this.smoke.filter((p) => p.age < p.life);
      const want = on.leaves ? Math.round(P.leaves.count * C.leaves * (1 + g * (P.leaves.gustBoost - 1) * 0.5)) : 0;
      while (this.leaves.length < want) this.leaves.push(this.newLeaf(false));
      for (const l of this.leaves) { l.y += l.vy * dt * (1 + g * 0.4); l.x += (P.leaves.wind * (1 + g * P.leaves.gustBoost)) * dt + Math.cos(t * l.fq + l.ph) * l.amp * dt;
        l.rot += l.vr * dt * (1 + g); l.flip += l.vf * dt; l.a = Math.min(1, l.a + dt * 1.5); }
      this.leaves = this.leaves.filter((l) => l.y < H + 30 && l.x > -60 && l.x < W + 60);
      if (this.leaves.length > want) this.leaves.length = want;
      const wm = on.motes ? P.motes.count : 0;
      while (this.motes.length < wm) this.motes.push(this.newMote(true));
      if (this.motes.length > wm) this.motes.length = wm;
      for (const m of this.motes) { m.age += dt; m.y += m.vy * dt; m.x += m.vx * dt; if (m.age > m.life) Object.assign(m, this.newMote(false)); }
      if (on.glints && sh.glints.length) { this.glintAcc += dt; while (this.glintAcc > P.glints.every) { this.glintAcc -= P.glints.every * rnd(0.5, 1.5);
        const [x, y] = sh.glints[(Math.random() * sh.glints.length) | 0]; this.glints.push({ x, y, age: 0, life: rnd(0.5, 0.9), s: rnd(8, 15) }); } }
      for (const q of this.glints) q.age += dt; this.glints = this.glints.filter((q) => q.age < q.life);
      if (on.birds && C.birds && this.nightA < 0.5 && !this.flock && t > this.nextBird) { const B = P.birds; this.flock = { x: -120, y: B.y + rnd(-50, 40),
        b: Array.from({ length: B.count }, (_, i) => ({ dx: -i * rnd(22, 34), dy: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * rnd(10, 16), ph: rnd(0, 6.28), s: rnd(0.8, 1.2) })) }; }
      if (this.flock) { this.flock.x += P.birds.speed * dt; this.flock.y += Math.sin(t * 0.5) * 4 * dt; if (this.flock.x > W + 400) { this.flock = null; this.nextBird = t + P.birds.every * rnd(0.8, 1.2); } }
    }
    drawFog(d, t) {
      const gx = this.gx, P = this.P, F = this.hub.fog; gx.clearRect(0, 0, W, H); if (!this.on.fog || d <= 0.001) return;
      const bw = this.fogBand.width, bh = this.fogBand.height, bg = this.fogBandG;
      this.fogTiles.forEach((tile, i) => {
        const a = d * P.fog.weights[i]; if (a <= 0.002) return;
        bg.globalCompositeOperation = "source-over"; bg.clearRect(0, 0, bw, bh);
        for (let x = -((t * P.fog.speeds[i]) % tile.width); x < bw; x += tile.width) bg.drawImage(tile, x, 0);
        bg.globalCompositeOperation = "destination-in"; bg.drawImage(this.fogMask, 0, 0);
        gx.globalAlpha = Math.min(1, a); gx.drawImage(this.fogBand, F.x0, F.top - d * F.rise - i * 30);
      });
      gx.globalAlpha = 1;
    }
    drawSmoke() {
      const sx = this.sx, P = this.P; sx.clearRect(0, 0, W, H); if (!this.on.smoke) return;
      for (const p of this.smoke) { const k = p.age / p.life, a = P.smoke.alpha * Math.min(1, k * 5) * (1 - k), r = p.s * (1 + k * P.smoke.grow);
        sx.globalAlpha = a; sx.drawImage(this.puff, p.x - r, p.y - r, r * 2, r * 2); }
      sx.globalAlpha = 1;
    }
    drawFx(t) {
      const fx = this.fx; fx.clearRect(0, 0, W, H);
      fx.globalCompositeOperation = "lighter";
      for (const m of this.motes) { const a = Math.sin(Math.PI * clamp(m.age / m.life, 0, 1)) * (0.45 + 0.35 * Math.sin(t * 2 + m.ph));
        fx.fillStyle = `rgba(255,226,160,${a.toFixed(3)})`; fx.beginPath(); fx.arc(m.x, m.y, m.r, 0, 6.283); fx.fill(); }
      for (const q of this.glints) { const k = q.age / q.life, a = Math.sin(Math.PI * k), s = q.s * (0.5 + 0.5 * a);
        fx.strokeStyle = `rgba(255,255,240,${a})`; fx.lineWidth = 1.6; fx.beginPath(); fx.moveTo(q.x - s, q.y); fx.lineTo(q.x + s, q.y); fx.moveTo(q.x, q.y - s); fx.lineTo(q.x, q.y + s); fx.stroke();
        fx.fillStyle = `rgba(255,255,245,${a})`; fx.beginPath(); fx.arc(q.x, q.y, 2.2 * a + 0.5, 0, 6.283); fx.fill(); }
      fx.globalCompositeOperation = "source-over";
      const fl = this.flock;
      if (fl) { fx.strokeStyle = "rgba(42,29,24,.8)"; fx.lineWidth = 2.4; fx.lineCap = "round";
        for (const b of fl.b) { const x = fl.x + b.dx, y = fl.y + b.dy, f = Math.sin(t * 9 + b.ph), w = 9 * b.s, h = 5 * b.s * f;
          fx.beginPath(); fx.moveTo(x - w, y - h); fx.quadraticCurveTo(x - w / 2, y - 1, x, y); fx.quadraticCurveTo(x + w / 2, y - 1, x + w, y - h); fx.stroke(); } }
      for (const l of this.leaves) { fx.save(); fx.translate(l.x, l.y); fx.rotate(l.rot); fx.scale(1, Math.max(0.15, Math.abs(Math.cos(l.flip))));
        fx.globalAlpha = l.a; fx.fillStyle = l.col; fx.strokeStyle = "#3a2418"; fx.lineWidth = 1.4; fx.beginPath(); const s = l.sz;
        fx.moveTo(-s, 0); fx.quadraticCurveTo(-s * 0.2, -s * 0.6, s, 0); fx.quadraticCurveTo(-s * 0.2, s * 0.6, -s, 0); fx.fill(); fx.stroke();
        fx.beginPath(); fx.moveTo(-s, 0); fx.lineTo(s * 0.7, 0); fx.stroke(); fx.restore(); }
      fx.globalAlpha = 1;
    }

    // ── clock: the player's own time of day ──
    nightAmt() {
      const c = this.S.clock, d = new Date(), h = d.getHours() + d.getMinutes() / 60;
      if (h >= c.nightFrom || h < c.dawnStart) return 1; if (h >= c.duskStart) return ss(c.duskStart, c.nightFrom, h); if (h < c.dayFrom) return 1 - ss(c.dawnStart, c.dayFrom, h); return 0;
    }
    fogD(t) {
      const F = this.P.fog, C = this.S.chapters[this.chap], p = (t % F.cycle) / F.cycle, a = F.clear, b = a + F.roll, c = b + F.hold;
      if (p < a) return C.fogBase;
      if (p < b) return C.fogBase + (C.fogMax - C.fogBase) * ss(0, 1, (p - a) / F.roll);
      if (p < c) return C.fogMax;
      return C.fogMax - (C.fogMax - C.fogBase) * ss(0, 1, (p - c) / (1 - c));
    }

    // ── render (mockup render, title view only) ──
    render(t) {
      const P = this.P, on = this.on, e = this.el, C = this.S.chapters[this.chap], sh = this.hub;
      const d = on.fog ? this.fogD(t) : 0;
      e.cam.style.transformOrigin = `${this.cam.ox * 100}% ${this.cam.oy * 100}%`;
      e.cam.style.transform = `scale(${this.cam.s})`;
      const F = sh.fog;
      this.drawFog(d, t);
      e.scrim.style.opacity = (on.fog ? ss(0.2, 0.95, d) * P.scrim.max : 0).toFixed(3);
      e.tint.style.opacity = C.tintA;
      const nightA = this.nightA = this.nightAmt();
      e.night.style.opacity = nightA.toFixed(3);
      const nf = nightA > 0 ? `brightness(${(1 - 0.5 * nightA).toFixed(3)}) saturate(${(1 - 0.4 * nightA).toFixed(3)})` : "";
      e.smoke.style.filter = nf; e.fx.style.filter = nf;
      const wa = Math.max(on.windows ? (C.windowsAlways ? 1 : on.fog ? ss(0.35, 0.65, d) : 0) : 0, nightA * 0.85);
      this.winEls.forEach((el, i) => { const red = el.classList.contains("red");
        el.style.opacity = red ? (C.red ? (0.7 + 0.3 * Math.sin(t * 1.7)).toFixed(3) : 0) : (wa * (0.75 + 0.25 * Math.sin(t * (2.3 + i * 0.37) + i * 1.9))).toFixed(3); });
      const g = this.gust(t);
      // logo
      const L = P.logo, li = ss(0.6, 2.2, this.introT);
      e.logo.style.opacity = (li * (1 - this.logoOut)).toFixed(3);
      e.logo.style.transform = `translateX(-50%) translateY(${((1 - li) * 18).toFixed(1)}px) scale(${(1 + this.logoOut * 0.08).toFixed(3)})`;
      const sp = (t % L.shimmerEvery) / L.shimmerLen;
      this.shines.forEach((el, i) => { const dd = on.logo && sp < 1 ? Math.max(0, 1 - Math.abs(sp * (this.shines.length + 3) - 1.5 - i) / 1.5) : 0; el.setAttribute("opacity", (dd * 0.6).toFixed(3)); });
      this.sails?.setAttribute("transform", `rotate(${on.logo ? ((t * L.sailSpeed + g * 12) % 360).toFixed(2) : 18})`);
      this.logoWins.forEach((w, i) => { w.style.opacity = on.logo ? (0.7 + 0.3 * Math.sin(t * (1.1 + (i % 5) * 0.23) + i * 2.1)).toFixed(3) : 1; });
      // "Press Any Key" + the engine's menu
      e.any.style.opacity = (this.anyA * ss(2.0, 2.6, this.introT) * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 3.49)))).toFixed(3);
      const menu = e.host.querySelector(".ts-menu");
      if (menu) { menu.style.opacity = this.menuA.toFixed(3); menu.style.pointerEvents = this.mode === "menu" ? "auto" : "none"; }
      e.white.style.opacity = this.whiteA.toFixed(3);
      // foliage frame
      { const Fo = P.foliage, el = e.foliage; el.style.display = on.foliage ? "" : "none";
        const sw = 1 + Fo.sway * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI / Fo.period)) + Fo.gust * g;
        const sc = 1.02 * sw * lerp(1, Fo.push, this.folOut), dx = 6 * Math.sin(t * 2 * Math.PI / (Fo.period * 1.7)) + 10 * g;
        el.style.transform = `translateX(${dx.toFixed(1)}px) scale(${sc.toFixed(4)})`;
        el.style.opacity = (1 - this.folOut).toFixed(3);
        const b = 1 - Fo.night * nightA; el.style.filter = (b < 0.999 ? `brightness(${b.toFixed(3)}) saturate(${(1 - 0.35 * nightA).toFixed(3)})` : "") + (Fo.blur > 0 ? ` blur(${Fo.blur}px)` : ""); }
      this.drawSmoke(); this.drawFx(t);
    }

    frame(now) {
      if (this.dead) return;
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      this.T += dt;
      // the intro (logo, then "Press Any Key") waits for the boot logos to finish
      if (!TS.Splash?.active) this.introT += dt;
      this.runTweens(); this.step(dt, this.T);
      this.render(this.T); this.bgmTick(dt);
      this.raf = requestAnimationFrame(this.frame);
    }

    destroy() {
      this.dead = true;
      cancelAnimationFrame(this.raf);
      window.removeEventListener("resize", this.layout);
      document.fonts?.removeEventListener?.("loadingdone", this.refit);
      for (const k of ["day", "night"]) { try { this.bgm[k]?.stop(); } catch {} }
      this.root?.remove();
      this.top?.remove();
      document.body.classList.remove("tsx-on", "tsx-gm");
    }
  }

  let stage = null;

  TS.Stage = {
    active: () => !!spec(),
    spec: () => spec(),
    open() {
      const S = spec(); if (!S) return false;
      if (stage && !stage.dead) return true;
      try { stage = new Stage(S); } catch (err) { console.error(TAG, "Stage failed to open:", err); stage?.destroy?.(); stage = null; return false; }
      return true;
    },
    uiHost: () => (stage && !stage.dead ? stage.el.host : null),
    onScreen: (s) => stage?.onScreen(s),
    // true when a stage took the load over (the caller then skips its loading bar)
    enter: () => { if (!stage || stage.dead) return false; stage.enter(); return true; },
    // How long the GM holds the actual load so every client's zoom reaches full
    // white first. From the profile's spec, so it holds even if the GM's own
    // client is not showing the stage. 0 without a stage (Dragonslayer).
    holdMs: () => { const S = spec(); if (!S) return 0; const E = S.P.enter; return Math.round((E.whiteAt + E.whiteLen) * 1000) + 200; },
    cancelEnter: () => stage?.cancelEnter(),
    leave() { if (!stage) return; stage.destroy(); stage = null; },
    get current() { return stage; },
  };

  console.debug(TAG, "Stage loaded.");
})();
