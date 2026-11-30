// ============================================================================
// Gacha System — Reveal sequence
// ----------------------------------------------------------------------------
// A treasure chest that wiggles, bursts, hands over each prize in turn, and
// then totals up. Three phases:
//
//   INTRO    chest drops in → wiggles N times → bursts → screen whites out
//   REVEAL   per prize: silhouette slides in → flashes → is revealed
//   SUMMARY  every prize as a card, held until dismissed
//
// THE WIGGLE COUNT IS THE TELL. One shake means nothing better than a 3-star is
// coming; two means a 4-star; three means a 5-star. The tension is not in the
// shake but in the PAUSE after it — each hold is longer than the last, and each
// has to feel like it might be the final one. That is lifted wholesale from the
// check-requester's die decel, whose equivalent pause is commented
// `hold: "is this it?"`.
//
// A purely honest tell would be read within a session, so FAKEOUT_CHANCE of
// rolls shake once more than they earned. It never under-promises: a 5-star
// that shook once would land as a shrug.
//
// SPLIT ENTRY. beginReveal() runs on the CLICK and playReveal() feeds in the
// outcome when the engine answers ~1-2s later. The chest's entrance covers
// exactly that gap; if the answer is slow the chest simply breathes a moment
// longer, and the player never sees a wait.
// ============================================================================

import { FX, FX_TIER, FAKEOUT_CHANCE, RARITY, bestRarity } from "./gacha-const.js";
import {
  FX_ROOT_ID, CHEST_SRC, BACKDROP_SRC, TIER_TINT, TIER_PALE, TIER_KEY,
  ensureFxStyle, phase, flush, hold, once, dispose, clip, ClipLayer, Sparks, fitPrize,
  preloadClips, mixHex, markPixel, reducedMotion,
} from "./gacha-fx-kit.js";

const SND = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const SFX = {
  start:   SND + "SE_SYS_Gacha_Start.ogg",       // the chest arrives
  land:    SND + "Soundboard/Door1.ogg",         // ...and hits the floor
  // One per shake, escalating — the audio carries the same rising strain the
  // glow does, so a third wiggle is heard as bigger before it is seen.
  wiggle1: SND + "gacha_wiggle1.wav",
  wiggle2: SND + "gacha_wiggle2.wav",
  wiggle3: SND + "gacha_wiggle3.wav",
  whoosh:  SND + "SE_SYS_Gacha_goods_4.ogg",     // a prize slides in
  summary: SND + "SE_SYS_Gacha_ResultDef.ogg",   // the tally lands
  // Cues by rarity (FX_TIER in gacha-const.js): the burst and the reveal each
  // say what they are, so a 4-star never sounds like a 3-star and a 5-star
  // never plays the same cue twice.
  rare:    SND + "success2.ogg",                 // 5-star burst
  ssr:     SND + "SE_SYS_Gacha_itemget_SSR.ogg", // 5-star reveal
  crystal: SND + "SE_SYS_Gacha_Crystal.ogg",     // 4-star
  normal:  SND + "ItemGet.ogg",                  // 3-star
};
const VOL = { start: 0.75, land: 0.7, wiggle1: 0.6, wiggle2: 0.7, wiggle3: 0.85,
              whoosh: 0.6, summary: 0.75, rare: 0.8, ssr: 1, crystal: 0.75, normal: 0.65 };

// Local only: every client runs this animation, so broadcasting would stack one
// copy of every cue per connected player.
const sfx = (k) => sfxAt(k, VOL[k] ?? 0.7);
const sfxAt = (k, volume) => {
  try { AudioHelper?.play({ src: SFX[k], volume, loop: false }, false); } catch {}
};

/** Warm the cues so the first pull of a session is not the stuttering one. */
function preloadSfx() {
  for (const src of Object.values(SFX)) {
    try { foundry.audio?.AudioHelper?.preloadSound?.(src); }
    catch { try { fetch(src, { cache: "force-cache" }).catch(() => {}); } catch {} }
  }
}
Hooks?.once?.("ready", preloadSfx);

let _active = null;

const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");

/**
 * How the chest shakes for a given best-rarity.
 *
 * `real` is the honest tell — full shakes, escalating cue, one per tier earned.
 * `fake` adds a NUDGE on the end: a stalled twitch with no escalated sound.
 *
 * The two are deliberately different in kind, not just in count. An earlier
 * build spent the fake-out on another full, fully-sounded shake, which is
 * indistinguishable from the real thing right up until the burst — that reads
 * as a lie rather than a tease, and players called it unfair. A fake-out has to
 * be legible AS a fake-out in the moment: "huh, I thought that was going to go".
 */
export function wigglePlan(best) {
  const real = best === "five" ? 3 : best === "four" ? 2 : 1;
  const fake = real < 3 && Math.random() < FAKEOUT_CHANCE;
  return { real, fake };
}

// ── Public ──────────────────────────────────────────────────────────────────

/**
 * Start the sequence before the outcome exists.
 * @param {number} count how many prizes are coming (unused visually — the chest
 *   is the same either way — but kept so the caller's intent is explicit)
 */
export function beginReveal(count = 1) {
  if (globalThis.FUCompanion?.api?.vfxSuppressed?.()) return null;

  stop();
  ensureFxStyle();
  preloadClips();

  const state = { skip: false, done: false, timers: [], pending: [], results: null };
  let resolveResult;
  const resultPromise = new Promise((r) => { resolveResult = r; });

  const el = document.createElement("div");
  el.id = FX_ROOT_ID;
  el.innerHTML = `
    <img class="gfx-bg" src="${BACKDROP_SRC}" alt="">
    <div class="gfx-tint" data-tint></div>
    <div class="gfx-vig" data-vig></div>
    <button class="gfx-skip" data-skip>Skip</button>
    <div class="gfx-view" data-view>
      <div class="gfx-cam" data-cam>
        <div class="gfx-shadow"></div>
        <div class="gfx-chbox" data-box><div class="gfx-ch" data-chest>
          <img class="gfx-base" src="${CHEST_SRC}" alt="">
          <svg>
            <polygon data-hole points="13,51 60,71 93,53 47,35" fill="#120d16" opacity="0"/>
            <polygon data-hole-light points="17,51 60,69 89,53 47,38" style="fill:var(--t)" opacity="0"/>
          </svg>
          <img class="gfx-lid" src="${CHEST_SRC}" alt="" data-lid>
          <svg>
            <defs><filter id="gfx-seam-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
            <g data-seam opacity="0">
              <polyline points="13,51.5 60,71.5 93,53" fill="none" style="stroke:var(--t)" stroke-width="9" filter="url(#gfx-seam-blur)"/>
              <polyline points="13,51.5 60,71.5 93,53" fill="none" stroke="#fff" stroke-width="1.6"/>
            </g>
          </svg>
        </div></div>
      </div>
      <canvas class="gfx-sparks" width="960" height="540" data-sparks></canvas>
    </div>
    <div class="gfx-white" data-white></div>
    <div class="gfx-counter" data-counter></div>`;

  // Fit the 1920 x 1080 stage to this window; the backdrop fills the rest.
  const refit = () => el.style.setProperty("--fit", Math.min(innerWidth / 1920, innerHeight / 1080));
  refit();
  window.addEventListener("resize", refit);

  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-on"));

  const onKey = (ev) => { if (ev.key === "Escape") state.onSkip?.(); };
  window.addEventListener("keydown", onKey);

  _active = {
    state, el, resolveResult,
    cleanup: () => { window.removeEventListener("keydown", onKey); window.removeEventListener("resize", refit); },
  };

  run(el, state, resultPromise);
  return _active;
}

/** Feed the outcome in, or run the whole thing standalone (spectators). */
export function playReveal(payload = {}) {
  const { results } = payload;
  if (!Array.isArray(results) || !results.length) return;
  if (globalThis.FUCompanion?.api?.vfxSuppressed?.()) return;

  if (_active && !_active.state.done && _active.resolveResult) {
    const resolve = _active.resolveResult;
    _active.resolveResult = null;
    resolve(payload);
    return;
  }

  const handle = beginReveal(results.length);
  if (!handle) return;
  const resolve = handle.resolveResult;
  handle.resolveResult = null;
  resolve?.(payload);
}

/** Tear down immediately. Safe when nothing is playing. */
export function stop() {
  if (!_active) return;
  const { state, el, cleanup } = _active;
  state.skip = true;
  state.done = true;
  flush(state);
  cleanup?.();
  state.u?.sparks?.clear();
  dispose(el);
  _active = null;
  // Watchers return to the map on this, and the roller frees the machine.
  try { Hooks.callAll("fuGachaRevealEnd", { byUserId: state.byUserId ?? null }); } catch {}
}

/**
 * The roller is finished with this reveal, but this screen (the stream
 * Spectator) has nobody to press the button. Close the summary, or let the
 * reveal reach it and hold it long enough to be read.
 * @param {{wait?: number, rush?: boolean}} [opts] rush: skip what is left of the
 *   animation. Off when the roller never played it (VFX suppressed there).
 */
export function closeSoon({ wait = 4000, rush = true } = {}) {
  const active = _active;
  if (!active) return;
  if (active.state.done) { stop(); return; }
  active.state.autoClose = wait;
  if (rush) active.state.onSkip?.();
}

/** The live reveal root, for the watch layer's badges. Null when nothing plays. */
export const activeRoot = () => _active?.el ?? null;
export const isPlaying = () => !!_active;

// ── Sequence ────────────────────────────────────────────────────────────────
// Stage pixels: the chest's foot stands at (960, 740), its mouth is at about
// (958, 625), the prize is centred on (960, 430).
const MOUTH = { x: 958, y: 625 };
const CORE  = { x: 958, y: 612 };
const PRIZE = { x: 960, y: 430 };

/** The chest's own transform: 3x, foot on its box, anything extra about the foot. */
const chestT = (extra = "") => `${extra} scale(${FX.CHEST_SCALE}) translate(-52px,-91px)`;

const tierOf = (rarity) => Math.max(0, TIER_KEY.indexOf(rarity));
const tint = (u, colour, amount) => { u.root.style.setProperty("--t", colour); u.tint.style.opacity = amount; };

function camTo(u, zoom, ms) {
  hold(u.cam, [{ transform: `scale(${u.zoom})` }, { transform: `scale(${zoom})` }], ms, { easing: "cubic-bezier(.2,.8,.3,1)" });
  u.zoom = zoom;
}

function shakeScreen(u, px, ms) {
  if (reducedMotion()) return;
  once(u.root, [0, 1, 2, 3, 4, 5].map((i) => ({
    translate: i === 5 ? "0 0" : `${(i % 2 ? 1 : -1) * px * (1 - i / 6)}px ${(i % 3 - 1) * px * .7 * (1 - i / 6)}px`,
  })), ms);
}

/** The floor circle in this shake's colour, replacing the last one. */
function setRune(u, i) {
  const old = u.rune;
  u.rune = clip(u.clips, `rune_${TIER_KEY[i]}`, { x: 960, y: 726, loop: true, scale: 1.8, zb: 0, zf: 0, opacity: .9 });
  old?.stop();
}

async function run(el, state, resultPromise) {
  const q = (s) => el.querySelector(s);
  const u = {
    root: el, view: q("[data-view]"), cam: q("[data-cam]"), box: q("[data-box]"), ch: q("[data-chest]"),
    lid: q("[data-lid]"), seam: q("[data-seam]"), hole: q("[data-hole]"), holeLight: q("[data-hole-light]"),
    tint: q("[data-tint]"), vig: q("[data-vig]"), white: q("[data-white]"), counter: q("[data-counter]"),
    sparks: new Sparks(q("[data-sparks]")), clips: null, rune: null, zoom: 1, seamOn: 0,
  };
  u.clips = { under: new ClipLayer(u.cam, 1), over: new ClipLayer(u.cam, 7) };   // either side of the chest (2)
  state.u = u;

  // Skip lands wherever it is pressed and jumps to the summary, so you still
  // see what you got. It never aborts the whole thing.
  const onSkip = () => {
    if (state.done || state.skipping) return;
    state.skipping = true;
    state.skip = true;
    flush(state);
    if (state.results) showSummary(el, state, state.results);
    else state.jumpToSummary = true;   // outcome not in yet; summary runs on arrival
  };
  state.onSkip = onSkip;
  q("[data-skip]").addEventListener("click", onSkip);

  // ── INTRO ───────────────────────────────────────────────────────────────
  sfx("start");
  u.ch.style.opacity = 0;
  u.ch.style.transform = chestT();
  await phase(FX.DARKEN, state);
  u.ch.style.opacity = 1;
  once(u.box, [
    { transform: "translateY(-420px) scale(.9,1.1)", offset: 0, easing: "cubic-bezier(.5,0,1,.6)" },
    { transform: "translateY(0) scale(1.1,.86)", offset: FX.LAND_AT, easing: "ease-out" },
    { transform: "translateY(-26px) scale(.97,1.03)", offset: .8, easing: "ease-in" },
    { transform: "none", offset: 1 },
  ], FX.CHEST_IN);
  await phase(FX.CHEST_IN * FX.LAND_AT, state);
  if (!state.skip) { sfx("land"); u.sparks.dust(22); shakeScreen(u, 6, 200); }
  await phase(FX.CHEST_IN * (1 - FX.LAND_AT) + FX.CHEST_SETTLE, state);
  if (state.done) return;

  // Wait for the engine. Bounded, so a lost reply cannot strand the screen.
  u.box.classList.add("is-idle");
  const payload = await Promise.race([
    resultPromise,
    new Promise((r) => { state.timers.push(setTimeout(() => r(null), FX.RESULT_TIMEOUT)); }),
  ]);
  if (state.done) return;
  u.box.classList.remove("is-idle");
  if (!payload) { stop(); return; }

  const results = payload.results;
  state.results = results;
  state.bannerName = payload.bannerName;   // titles the summary
  state.byUserId = payload.byUserId ?? null;
  addByline(el, payload, results.length);
  for (const r of results) { const i = new Image(); i.src = r.img; }   // warm the icons during the shakes

  const skipped = () => {
    if (state.done) return true;
    if (state.jumpToSummary || state.skip) { showSummary(el, state, results); return true; }
    return false;
  };
  if (skipped()) return;

  const best = tierOf(bestRarity(results.map((r) => r.rarity)));
  const plan = wigglePlan(TIER_KEY[best]);

  // ── the honest shakes ──
  for (let i = 0; i < plan.real; i++) {
    await shakeOnce(u, state, i);
    if (skipped()) return;
  }
  if (plan.fake) {
    await fakeOut(u, state, plan.real);
    if (skipped()) return;
  }
  await openChest(u, state, best);
  if (skipped()) return;
  await whiteOut(u, state, best);
  if (skipped()) return;

  // ── REVEAL ──────────────────────────────────────────────────────────────
  for (let i = 0; i < results.length; i++) {
    u.counter.textContent = results.length > 1 ? `${i + 1} / ${results.length}` : "";
    await revealOne(u, state, results[i], i === 0, results.length > 1);
    if (skipped()) return;
  }

  showSummary(el, state, results);
}

/**
 * One honest shake. Colour, light and sound all climb by SHAKE NUMBER, never by
 * the outcome: tinting from the final rarity spoiled the result on shake one.
 */
async function shakeOnce(u, state, i) {
  const c = TIER_TINT[i];
  once(u.ch, [0, -11, 9, -6, 3, 0].map((d, k) => ({
    offset: [0, .18, .42, .66, .85, 1][k], transform: chestT(`rotate(${d}deg)`),
  })), FX.WIGGLE, { easing: "cubic-bezier(.3,.1,.3,1)" });
  sfx(`wiggle${i + 1}`);

  // Strain: the glow, the light leaking from the lid, the dark around it and
  // the camera all press in a little more each time. "Surely it goes now."
  tint(u, c, FX.SHAKE_TINT[i]);
  setRune(u, i);
  hold(u.seam, [{ opacity: u.seamOn }, { opacity: FX.SEAM[i] }], 220);
  u.seamOn = FX.SEAM[i];
  camTo(u, 1 + FX.CAM_PUSH * (i + 1), FX.WIGGLE + 120);
  u.vig.style.opacity = .45 + .15 * (i + 1);
  once(u.lid, [{ transform: "none" }, { transform: `translateY(${-1 - i}px) rotate(${1 + i}deg)`, offset: .4 }, { transform: "none" }], FX.WIGGLE);
  u.sparks.dust(8 + i * 5);

  // The rank climb. Blue is the floor every roll starts from, so it stays quiet
  // and the two climbs above it read as climbs.
  if (i) {
    clip(u.clips, `pop_${TIER_KEY[i]}`, { ...CORE, scale: i === 2 ? 2.4 : 1.6 });
    if (i === 2) shakeScreen(u, 7, 260);
    u.sparks.ring(i === 2 ? 42 : 18, CORE.x, CORE.y, c, i === 2 ? 620 : 380);
  }
  await phase(FX.WIGGLE, state);
  if (state.skip) return;

  // THE hold. Longer each time — every one has to read as possibly the last.
  const ms = FX.HOLDS[i];
  u.sparks.gather(FX.MOTES[i], ms, c, 952, 625);
  once(u.seam, [{ opacity: u.seamOn }, { opacity: u.seamOn * .45 }, { opacity: u.seamOn }], ms);
  await phase(ms, state);
}

/**
 * The fake-out: a stall, not a shake. No escalated cue — the climactic wiggle
 * sound is reserved for a roll that earned it. The light half-shifts toward the
 * next tier and falls back: it reaches for the promotion and does not get there.
 */
async function fakeOut(u, state, n) {
  const from = TIER_TINT[n - 1], to = TIER_TINT[n];
  once(u.ch, [[0, 0], [.28, -7], [.44, -6.2], [1, 0]].map(([offset, d]) => ({ offset, transform: chestT(`rotate(${d}deg)`) })),
    FX.NUDGE, { easing: "cubic-bezier(.25,.75,.4,1)" });
  sfxAt("wiggle1", 0.15);
  u.root.style.setProperty("--t", mixHex(from, to, .5));
  u.sparks.dust(4);
  await phase(FX.NUDGE, state);
  u.root.style.setProperty("--t", from);
  await phase(FX.HOLDS[n], state);
}

/** Inhale, (5-star: freeze), and the lid kicks open in the prize's own colour. */
async function openChest(u, state, b) {
  const c = TIER_TINT[b], T = FX_TIER[b];
  tint(u, c, T.burstTint);
  hold(u.ch, [{ transform: chestT() }, { transform: chestT("scale(1.07,.88)") }], T.inhale, { easing: "ease-in" });
  if (b) u.sparks.gather(b * 14, T.inhale, c, 952, 625);
  await phase(T.inhale, state);
  if (state.skip) return;

  if (b === 2) {
    u.ch.style.filter = "brightness(0) invert(1)";
    u.vig.style.opacity = 1;
    await phase(FX.FREEZE, state);
    if (state.skip) return;
    u.ch.style.filter = "";
    u.vig.style.opacity = .5;
  }

  sfx(T.burstCue);
  u.hole.setAttribute("opacity", 1);
  u.holeLight.setAttribute("opacity", 1);
  u.seam.style.display = "none";
  hold(u.lid, [{ transform: "none" }, { transform: "translate(5px,-6px) rotate(31deg)", offset: .5 }, { transform: "translate(4px,-4px) rotate(26deg)" }],
    260, { easing: "cubic-bezier(.2,.9,.3,1)" });
  hold(u.ch, [{ transform: chestT("scale(1.07,.88)") }, { transform: chestT("scale(.95,1.08)"), offset: .35 }, { transform: chestT() }], 320);
  clip(u.clips, `pillar_${TIER_KEY[b]}`, { x: 958, y: 630, scale: FX.BEAM_SCALE });
  u.sparks.spray(T.burstSparks, MOUTH.x, MOUTH.y, c, TIER_PALE[b], T.burstPower);
  camTo(u, u.zoom + .05 + b * .03, 420);
  shakeScreen(u, T.burstShake[0], T.burstShake[1]);
  if (b === 2) clip(u.clips, "pop_five", { ...CORE, scale: 3 });
  await phase(T.burst, state);
}

async function whiteOut(u, state, b) {
  u.white.style.background = `radial-gradient(circle at 50% 56%, #fff 0%, ${TIER_PALE[b]} 40%, ${TIER_TINT[b]} 125%)`;
  hold(u.white, [{ opacity: 0 }, { opacity: 1, offset: .55 }, { opacity: 1 }], FX.WHITEOUT);
  await phase(FX.WHITEOUT, state);
  dispose(u.cam);
  if (state.skip) return;   // the summary is already up and owns the lights
  u.sparks.clear();   // the burst spray outlives the whiteout otherwise
  u.tint.style.opacity = 0;
  u.vig.style.opacity = .6;
}

/** One prize: silhouette slides in, flashes, and is revealed. */
async function revealOne(u, state, prize, first, many) {
  const k = tierOf(prize.rarity), c = TIER_TINT[k], T = FX_TIER[k];
  const stars = (RARITY[prize.rarity] ?? RARITY.three).stars;

  // The previous prize's sparks can outlive its own slot and rain over this one.
  u.sparks.clear();
  u.sparks.cv.classList.add("is-behind");

  const wrap = document.createElement("div");
  wrap.className = "gfx-reveal";
  wrap.style.setProperty("--t", c);
  wrap.innerHTML = `<div class="gfx-rays"></div><div class="gfx-plate"><div class="gfx-tile"></div><img class="is-dark" alt=""></div>`;
  u.view.appendChild(wrap);
  const img = wrap.querySelector("img"), plate = wrap.querySelector(".gfx-plate"), rays = wrap.querySelector(".gfx-rays");
  const clips = { under: new ClipLayer(wrap, 2) };   // behind the plate (3)
  const gone = () => { if (!state.skip && !state.done) return false; dispose(wrap); return true; };

  plate.style.visibility = "hidden";   // until the icon has its size
  await fitPrize(img, prize.img, 344);
  if (gone()) return;
  plate.style.visibility = "";

  // Clearing the whiteout while the silhouette is already sliding is what makes
  // the first prize feel like it came OUT of the flash rather than after it.
  if (first) {
    for (const a of u.white.getAnimations()) a.cancel();
    once(u.white, [{ opacity: 1 }, { opacity: 0 }], 420, { easing: "ease-in" });
  }
  sfx("whoosh");   // rides the slide, not the flash
  hold(plate, [{ transform: "translateX(-1350px) scale(.9)" }, { transform: "none" }], FX.SILHOUETTE_IN, { easing: "cubic-bezier(.15,.75,.25,1)" });
  await phase(FX.SILHOUETTE_IN, state);
  if (gone()) return;

  if (k === 2) {
    u.vig.style.opacity = 1;
    once(img, [{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(.95)" }], FX.PAUSE_FIVE);
    u.sparks.gather(24, FX.PAUSE_FIVE, c, PRIZE.x, PRIZE.y, .3);
    await phase(FX.PAUSE_FIVE, state);
    if (gone()) return;
    u.vig.style.opacity = .4;
  }

  // Flash: the silhouette becomes the item.
  img.classList.remove("is-dark");
  tint(u, c, T.revealTint);
  hold(wrap.querySelector(".gfx-tile"), [{ opacity: 0 }, { opacity: 1 }], 140);
  once(plate, [{ transform: "scale(1.18)", filter: "brightness(3)" }, { transform: "none", filter: "none" }], 320, { easing: "cubic-bezier(.2,.9,.3,1.2)" });
  if (k && !reducedMotion()) {
    hold(rays, [{ opacity: 0, transform: "scale(.6)" }, { opacity: T.rays, transform: "scale(1)" }], 700);
    rays.animate([{ rotate: "0deg" }, { rotate: "360deg" }], { duration: 16000, iterations: Infinity });
  }
  clip(clips, `pop_${TIER_KEY[k]}`, { ...PRIZE, scale: T.pop, zf: 2 });
  if (k === 2) {
    clip(clips, "sun_five", { ...PRIZE, loop: true, scale: 4.2, zf: 1, opacity: .85 });
    for (const [x, y, delay] of FX.FIREWORKS) {
      state.timers.push(setTimeout(() => {
        if (!state.done && wrap.isConnected) clip(clips, "fw_five", { x, y, scale: 1.5, zb: 0, zf: 1 });
      }, delay));
    }
    shakeScreen(u, 12, 380);
  }
  u.sparks.spray(T.revealSparks, PRIZE.x, PRIZE.y, c, TIER_PALE[k], T.revealPower);
  sfx(T.revealCue);
  await phase(FX.FLASH, state);
  if (gone()) return;

  const text = document.createElement("div");
  text.innerHTML = `
    <div class="gfx-ribbon"><span>${esc(prize.name)}</span></div>
    <div class="gfx-stars">${"<i>★</i>".repeat(stars)}</div>
    ${typeof prize.featured === "boolean" ? `<div class="gfx-prize-side${prize.featured ? "" : " is-filler"}">${
      prize.featured ? "Featured set!" : "Filler set · the next 5★ is guaranteed featured"}</div>` : ""}`;
  wrap.appendChild(text);
  fitName(text.querySelector(".gfx-ribbon span"));
  hold(text.querySelector(".gfx-ribbon"), [{ transform: "scaleX(0)", opacity: 0 }, { transform: "none", opacity: 1 }], 260, { easing: "cubic-bezier(.2,.8,.3,1)" });
  [...text.querySelectorAll(".gfx-stars i")].forEach((s, i) => hold(s, [
    { opacity: 0, transform: "scale(2.6) rotate(-25deg)" },
    { opacity: 1, transform: "scale(.9)", offset: .7 },
    { opacity: 1, transform: "none" },
  ], 240, { delay: 90 + i * FX.STAR_GAP }));
  const side = text.querySelector(".gfx-prize-side");
  if (side) hold(side, [{ opacity: 0 }, { opacity: 1 }], 260, { delay: 500 });

  await phase(many ? T.holdTen : T.hold, state);
  if (gone()) return;

  hold(wrap, [{ opacity: 1 }, { opacity: 0 }], 200);
  u.tint.style.opacity = 0;
  await phase(180, state);
  dispose(wrap);
}

/** A name too long for the ribbon shrinks instead of running off it. */
function fitName(span) {
  const w = span?.offsetWidth ?? 0;
  if (w > 1500) span.style.fontSize = `${Math.max(30, Math.floor(60 * 1500 / w))}px`;
}

/**
 * Whose wish this is, top-centre, for the whole reveal. Everyone sees it: on a
 * shared machine the first question is always "who pulled that?".
 */
function addByline(el, payload, count) {
  if (!payload?.byUserId || el.querySelector(".gfx-byline")) return;
  const user = game.users?.get(payload.byUserId);
  const name = user?.character?.name ?? payload.byName ?? user?.name ?? "";
  if (!name) return;
  const img = user?.character?.img ?? user?.avatar ?? "";
  const chip = document.createElement("div");
  chip.className = "gfx-byline";
  chip.innerHTML = `${img ? `<img src="${img}" alt="">` : ""}${esc(name)} · Wish ×${count}${
    payload.bannerName ? ` · ${esc(payload.bannerName)}` : ""}`;
  el.appendChild(chip);
}

/** Every prize at once, held until dismissed. Terminal state. */
function showSummary(el, state, results) {
  if (state.done) return;
  state.done = true;
  flush(state);
  sfx("summary");

  const u = state.u;
  u.sparks.clear();
  for (const n of el.querySelectorAll(".gfx-reveal, .gfx-cam, .gfx-white, .gfx-counter")) dispose(n);
  el.querySelector("[data-skip]")?.remove();
  u.tint.style.opacity = 0;
  u.vig.style.opacity = .7;

  const dusk = document.createElement("div");
  dusk.className = "gfx-dusk";
  el.appendChild(dusk);
  u.view.classList.add("is-summary");

  const wrap = document.createElement("div");
  wrap.className = "gfx-summary";
  wrap.innerHTML = `
    ${state.bannerName ? `<div class="gfx-summary-title">${esc(state.bannerName)}</div>` : ""}
    <div class="gfx-summary-grid${results.length > 5 ? "" : " is-few"}">
      ${results.map((p, i) => {
        const c = RARITY[p.rarity] ?? RARITY.three;
        return `
          <div class="gfx-card${p.rarity === "three" ? "" : " is-hi"}${p.rarity === "five" ? " is-five" : ""}"
               style="--t:${c.color};--d:${(.9 + i * FX.SUMMARY_STAGGER / 1000).toFixed(2)}s">
            <img src="${p.img}" alt="">
            <div class="gfx-card-name">${esc(p.name)}</div>
            <div class="gfx-card-stars">${"★".repeat(c.stars)}</div>
          </div>`;
      }).join("")}
    </div>
    <div class="gfx-anykey">Press Any Button</div>`;
  u.view.appendChild(wrap);
  wrap.querySelectorAll("img").forEach(markPixel);
  [...wrap.querySelectorAll(".gfx-card")].forEach((card, i) => hold(card, [
    { opacity: 0, transform: "translateY(-46px) scale(.9)" },
    { opacity: 1, transform: "none" },
  ], FX.SUMMARY_IN, { delay: i * FX.SUMMARY_STAGGER, easing: "cubic-bezier(.2,.8,.3,1)" }));

  // Nobody here to dismiss it: the roller has already left (closeSoon).
  if (state.autoClose) setTimeout(() => { if (_active?.state === state) stop(); }, state.autoClose);

  // Dismiss on anything, but not on the click that opened this — a stray
  // mouseup from the Skip press would otherwise close it instantly.
  setTimeout(() => {
    if (_active?.state !== state) return;
    const bye = () => stop();
    el.addEventListener("click", bye, { once: true });
    window.addEventListener("keydown", bye, { once: true });
    _active.cleanup = (() => {
      const prev = _active.cleanup;
      return () => { prev?.(); window.removeEventListener("keydown", bye); };
    })();
  }, 420);
}
