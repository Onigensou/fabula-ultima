// ═════════ game/cinema.js · an OPT-IN game-runtime part (move-engine 1.4.x) for a camera move (cfg.camera) that stages the
// whole board, like the mockup's finisher pages. A build adds it to one script's `files` ahead of the family parts, so the
// scripts that do not use it stay byte-identical. First user: Deva's Fists of Fury Overdrive finisher (mockup r7).
//
// Recorded the engine's way: the dry run writes KEYS (time, target, length), one track replays them every frame.
//   meBystanders(to, ms)        every token the move does not own (party, guests, summons, field objects) fades to `to`
//                               (the mockup's fadeActor on everyone but the caster and its target)
//   meFieldBlur(px, ms)         the board under the overlay blurs to px mockup px (the mockup's #fieldgl CSS blur);
//                               the timeline draws it as S.boardBlur (a BlurFilter on canvas.primary)
//   meParallaxOn(o)             the mockup's fake parallax strip (far = the arena floor band, blurred + mirrored so it
//                               tiles; mid = dust smears; near = bright streaks), riding with the camera, scrolling
//                               o.dir * o.speed for o.dur ms; needs cfg.parallax (the strips are built before the dry run)
//   mePoseOnce(a, pose)         a pose that plays ONE time (a KO fall) from now, then holds its last frame; the pose comes
//                               from cfg.posesOnce { pose: sheetProp } (each target's own sheet art, e.g. sprite_ko)
//   mePoseHas(a, pose)          that actor has the pose (its sheet field was set)
//   meInCrisis(a) / meWillKO(a) the target's Crisis now / its planned strikes reach its current HP
//   meDefeatDraw()              defeat-fx.js's "launched" config + painters (globalThis.__ONI_DEFEAT_DRAW__)
//   meWorldLayer(t0, ms, z, fn) a world-layer draw (z as the timeline's S.world) whose fn paints in SCREEN px:
//                               fn(g, tl, box, S) with box = { width, height } of the view; meToScreen(p) projects a
//                               mockup point, meScreenK() = screen px per mockup px this frame

// ── pure (tested: tools/move-engine/game/cinema.test.mjs) ──
// a value driven by keys { at, ms, from, to } (sine ease), `base` before the first
const meCurveAt = (keys, t, base) => { let v = base; for (const k of keys) { if (t < k.at) break; const u = k.ms > 0 ? Math.min(1, (t - k.at) / k.ms) : 1; v = k.from + (k.to - k.from) * (.5 - .5 * Math.cos(Math.PI * u)); } return v; };
// the mockup strip's scroll: its per-frame step (.4 + .6 * min(1, t / 600)) integrated, so the offset is a pure function of time
const meParI = (T) => .4 * T + .6 * (T < 600 ? T * T / 1200 : 300 + (T - 600));
// a sprite drawn from its feet that must turn about its CENTRE (the mockup's DOM copies): the feet for centre (cx, cy)
const mePivotFeet = (cx, cy, h, deg) => { const a = deg * Math.PI / 180; return { x: cx - h / 2 * Math.sin(a), y: cy + h / 2 * Math.cos(a) }; };
// ── end pure

const CIN = { by: [], blur: [], par: [], tex: null, on: false };
const meCinKey = (list, base, to, ms) => { if (PHASE !== "dry") return; list.push({ at: VT, ms: Math.max(0, ms || 0), from: meCurveAt(list, VT, base), to }); meCinTrack(); };
function meScreenK() { const a = meToScreen({ x: 0, y: 0 }), b = meToScreen({ x: 100, y: 0 }); return Math.hypot(b.x - a.x, b.y - a.y) / 100; }
const meToScreen = (p) => { const w = toW(p); return TL.toScreen(w.x, w.y); };
function meCinTrack() {
  if (CIN.on || PHASE !== "dry") return; CIN.on = true;
  TRK.push({ t0: 0, t1: 1e9, fn: (t, S) => {
    const by = meCurveAt(CIN.by, t, 1);
    if (by < .999) for (const k in S.tok) if (k[0] === "x") S.tok[k].alpha *= Math.max(0, by);
    const bl = meCurveAt(CIN.blur, t, 0);
    if (bl > .01) { const v = TL.view(); S.boardBlur = Math.max(S.boardBlur || 0, bl * v.W / W); }
    for (const p of CIN.par) if (t >= p.at && t < p.at + p.dur) S.world.push({ z: 1, draw: (g) => meParDraw(g, p, t - p.at, S) });
  } });
}
function meBystanders(to, ms = 450) { meCinKey(CIN.by, 1, to, ms); return wait(ms); }
function meFieldBlur(px, ms = 300) { meCinKey(CIN.blur, 0, px, ms); return wait(ms); }

// ── the parallax strip
function meParallaxOn({ op = .85, speed = .9, dir = 1, dur = 4000 } = {}) { if (PHASE !== "dry") return; CIN.par.push({ at: VT, op, speed, dir, dur }); meCinTrack(); }
async function meParTex() {
  let img = null;
  try { const src = canvas.scene && canvas.scene.background && canvas.scene.background.src; const tex = src ? await loadTexture(src) : null; img = tex && tex.baseTexture && tex.baseTexture.resource && tex.baseTexture.resource.source || null; } catch (e) { img = null; }
  const TW = 1024, TH = 512, mk = () => { const c = document.createElement("canvas"); c.width = TW * 2; c.height = TH; return c; };
  const far = mk(), fx = far.getContext("2d"), iw = img && (img.naturalWidth || img.videoWidth || img.width), ih = img && (img.naturalHeight || img.videoHeight || img.height);
  if (iw && ih) { const sy = ih * .42, sh = ih * .38; fx.filter = "blur(5px) brightness(.62) saturate(.9)";
    fx.drawImage(img, 0, sy, iw, sh, 0, 0, TW, TH); fx.save(); fx.translate(TW * 2, 0); fx.scale(-1, 1); fx.drawImage(img, 0, sy, iw, sh, 0, 0, TW, TH); fx.restore(); fx.filter = "none"; }
  else { fx.fillStyle = "#2a2238"; fx.fillRect(0, 0, TW * 2, TH); }
  let s = 77; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };   // its own seed: the move's rnd() stream stays the mockup's
  const streaks = (c, n, rgb, a0, a1, w0, w1, l0, l1) => { const x = c.getContext("2d");
    for (let i = 0; i < n; i++) { const y = R() * TH, len = l0 + R() * (l1 - l0), w = w0 + R() * (w1 - w0), x0 = R() * TW * 2, a = a0 + R() * (a1 - a0);
      for (const ox of [0, -TW * 2, TW * 2]) { const gr = x.createLinearGradient(x0 + ox, 0, x0 + ox + len, 0); gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(.5, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = gr; x.fillRect(x0 + ox, y - w / 2, len, w); } } return c; };
  CIN.tex = { far, mid: streaks(mk(), 70, "205,180,165", .12, .32, 6, 26, 220, 700), near: streaks(mk(), 46, "255,235,220", .25, .6, 1.5, 4, 260, 900) };
}
// the mockup's box: W x H x 1.6 / zoom round the camera focus, three layers (far .55 normal, mid 1.25 screen, near 2.6
// screen; opacity 1 / .9 / .8), each tiled at the box's height, offset by off * speed; under the dim like the page's #field
function meParDraw(g, p, tms, S) {
  const T = CIN.tex; if (!T) return;
  const ramp = Math.min(1, tms / 300, (p.dur - tms) / 350), op = p.op * Math.max(0, ramp); if (!(op > 0)) return;
  const off = p.dir * p.speed * meParI(tms), w = W * 1.6 / FCAM.z, h = H * 1.6 / FCAM.z, x0 = FCAM.x - w / 2, y0 = FCAM.y - h / 2;
  g.save(); g.translate(ORG.x, ORG.y); g.scale(KP, KP); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  for (const [k, sp, o] of [["far", .55, 1], ["mid", 1.25, .9], ["near", 2.6, .8]]) {
    const c = T[k], tw = c.width * h / c.height, sx = (((off * sp) % tw) + tw) % tw;
    g.globalAlpha = op * o; g.globalCompositeOperation = k === "far" ? "source-over" : "screen";
    for (let x = x0 + sx - tw; x < x0 + w; x += tw) g.drawImage(c, x, y0, tw, h);
  }
  if (S.dim > 0) { g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.fillStyle = `rgba(${S.dimRGB || "0,0,0"},${S.dim * op})`; g.fillRect(x0, y0, w, h); }
  g.restore();
}

// ── poses that play once (a KO fall), from the targets' own sheets
function mePoseHas(a, pose) { const k = meRaw(a).key; return !!(TL.POSE && TL.POSE[k] && TL.POSE[k][pose]); }
function mePoseOnce(a, pose) { if (!mePoseHas(a, pose)) return false; a.pose = pose; const k = meRaw(a).key; meOnce(() => { try { TL.posePlay(k, pose); } catch (e) {} }); return true; }

// ── the target's state, from the game
const meTokOf = (a) => { const i = TARGETS.indexOf(a); return i >= 0 ? ME_TARGET_TOKS[i] : meRaw(a).key === "k" ? ME_CASTER_TOK : null; };
function meInCrisis(a) { try { const act = meTokOf(a) && meTokOf(a).actor; if (!act) return false;
  return [...act.effects].some((e) => !e.disabled && ((e.flags && e.flags["fabula-ultima-companion"] && (e.flags["fabula-ultima-companion"].bdCrisis || e.flags["fabula-ultima-companion"].autoCrisis)) || String(e.name || "").trim().toLowerCase() === "crisis")); } catch (e) { return false; } }
function meWillKO(a) { try { const act = meTokOf(a) && meTokOf(a).actor, hp = Number(act && act.system && act.system.props && act.system.props.current_hp);
  const dmg = moveStrikes(a).filter((s) => s.kind === "hit").reduce((n, s) => n + (Number(s.amount) || 0), 0); return Number.isFinite(hp) && hp > 0 && dmg >= hp; } catch (e) { return false; } }

// ── defeat-fx painters + a world layer painted in screen px
const meDefeatDraw = () => globalThis.__ONI_DEFEAT_DRAW__ || null;
function meWorldLayer(t0, ms, z, fn) {
  if (PHASE !== "dry") return;
  TRK.push({ t0, t1: t0 + ms, fn: (tl, S) => S.world.push({ z, draw: (g) => { const v = TL.view(), d = Math.min(2, window.devicePixelRatio || 1);
    g.save(); g.setTransform(d, 0, 0, d, 0, 0); try { fn(g, tl, { width: v.W, height: v.H }, S); } catch (e) { console.warn("[move-engine] cinema layer threw", e); } g.restore(); } }) });
}

// ── before the dry run: the strips and the once-poses (MOVE_PLAY awaits ME_PRELOAD)
if (ME_CFG.parallax) ME_PRELOAD.push(meParTex().catch(() => {}));
if (ME_CFG.posesOnce && typeof TL.addPose === "function")
  TARGETS.forEach((a, i) => { for (const [p, prop] of Object.entries(ME_CFG.posesOnce)) ME_PRELOAD.push(TL.addPose("t" + i, p, { prop, once: true }).catch(() => null)); });
