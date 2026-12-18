// ═════════ Tailor (custom class) · GAME ONLY: the approved moves (head.js + tailor.js = the mockup's anim files byte for byte,
// class-design/tailor/anim, all 8 approved r1, kept in r2, 2026-12-18) as the game plays them. tailor.js reaches the game through
// build/tailor-xform.js (its tlg* hooks are here). One module-borne script (scripts/tailor/tailor-anims.js, built by
// build/tailor-anims.js); scripts/tailor/tailor-anim.js hands the plan over as the variant (JSON):
//   m      the take: tl_measure | tl_mark | tl_rider | tl_thread | tl_marionette | tl_downsize | tl_spindle | tl_bondpay
//   L      the target lists, as [from, to) ranges into the game's targets (foes first, so the Tailor faces them):
//          foes   tl_mark: [the attacker]; tl_rider / tl_downsize: [the foe]; tl_thread: [the attacker] (may be empty)
//          model  tl_measure / tl_thread / tl_spindle / tl_bondpay: [the Model]; tl_mark: [the damaged one] (empty = the caster)
//          pup    tl_marionette: [the Marionette's token] (optional: hidden for the take, shown where the drawn puppet ends)
//   cfg    any page tune by its key, clamped to the slider's range: ip (tl_marionette 2-6), steps (tl_downsize 1-2),
//          copies (tl_spindle 1-4), and the timing sliders
//   cols   tl_spindle: the copied effects' colours, "r,g,b" each (replaces the page's stand-in cyan / amber / green / violet)
//   img    tl_marionette: the puppet still's URL (the Marionette's art); absent = the RO still on Forge
//   spot   tl_marionette without a token: the feet of the puppet, board px { x, y }
//   dir    1 / -1: the side the foes are on, for takes with no foe (else the Tailor faces her Model)
// The page's stand-in beats ("Stand-in · …") never play here.
const TL_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
// No L (a play_animation row, an action's own turn): the play's targets by position: tl_mark / tl_rider / tl_downsize = the foes;
// tl_measure / tl_spindle / tl_bondpay = [the Model]; tl_thread = [the Model, then the attacker]; tl_marionette = [the puppet token]
const TLG = (() => { const m = String(TL_GV.m || "");
  if (!TL_GV.L || typeof TL_GV.L !== "object") { const T = TARGETS.slice();
    if (["tl_mark", "tl_rider", "tl_downsize"].includes(m)) return { foes: T, model: [], pup: null };
    if (m === "tl_thread") return { foes: T.slice(1), model: T.slice(0, 1), pup: null };
    if (m === "tl_marionette") return { foes: [], model: [], pup: T[0] || null };
    return { foes: [], model: T.slice(0, 1), pup: null }; }
  const L = TL_GV.L, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : []);
  return { foes: cut(L.foes), model: cut(L.model), pup: cut(L.pup)[0] || null }; })();
function tlgModel() { return TLG.model[0] || CASTER; }
function tlgFoe(i = 0) { return TLG.foes[i] || TLG.foes[0] || TARGETS[0] || CASTER; }
// no foe on the board: face the side the plan says the foes are on (the Model and the puppet stand the same way)
{ const d = Number(TL_GV.dir); if (!TLG.foes.length && (d === 1 || d === -1)) { const kind = d < 0 ? "party" : "enemy", fl = kind === "party" ? 1 : -1;
  for (const a of [CASTER, ...TLG.model, ...(TLG.pup ? [TLG.pup] : [])]) { const r = meRaw(a); r.kind = kind; r.flip = fl; r.baseFlip = fl; } } }
// Dance of the Marionette: where the puppet stands and how tall it is
function tlgSpot() { const p = TLG.pup; if (p) return { x: OX(p), y: OY(p), s: p.s };
  const sp = TL_GV.spot; if (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) { const q = toM(sp); return { x: q.x, y: q.y, s: tokenScaleAt(q.y) }; }
  const a = CASTER; return { x: OX(a) + face(a) * 170, y: OY(a) + 10, s: a.s }; }
function tlgPupH() { return TLG.pup ? hgt(TLG.pup) : hgt(CASTER) * .95; }
// a state object a particle reads: its creation values are recorded at their virtual ms (the dry run leaves the END state)
function tlgObj(o) { for (const [k, v] of Object.entries(o)) if (PHASE === "dry" && REC_ON && !IN_TW) STEPS.push({ at: VT, o, k, v }); return o; }
function tlgPup(C, layer, p) { addP(layer, p); if (PHASE === "dry") C.tlgPup = ME_PARTS[ME_PARTS.length - 1]; }
function tlgDone(C) { if (PHASE !== "dry") return; const e = C.tlgPup; if (e) e.p.life = Math.max(1, VT - e.t0); if (TLG.pup) TLG.pup.el.style.opacity = 1; }
// the puppet still from the puppet token's own board art (no plan img): its current frame (an image or a video), copied once
// onto a canvas that answers like a loaded image (complete, naturalWidth / Height), mirrored when the token is
function tlgPuppetArt() {
  if (!TLG.pup || (typeof TL_GV.img === "string" && TL_GV.img) || typeof document === "undefined") return null;
  try { const k = meRaw(TLG.pup).key, art = TL.art(k), T = TL.TOK[k]; if (!art) return null;
    const w = art.videoWidth || art.naturalWidth || art.width, h = art.videoHeight || art.naturalHeight || art.height; if (!w || !h) return null;
    const cv = document.createElement("canvas"), g = cv.getContext && cv.getContext("2d"); if (!g) return null; cv.width = w; cv.height = h;
    if (T && T.flip < 0) { g.translate(w, 0); g.scale(-1, 1); } g.drawImage(art, 0, 0, w, h);
    cv.complete = true; cv.naturalWidth = w; cv.naturalHeight = h; return cv; } catch (e) { return null; } }
// the puppet still from a URL (the plan's img, else the RO still on Forge): decoded before the clock starts (4 s cap, never hangs)
if (String(TL_GV.m || "") === "tl_marionette" && typeof Image !== "undefined") {
  const fall = M.sprites.tailor_puppet;
  if (typeof TL_GV.img === "string" && TL_GV.img) M.sprites.tailor_puppet = TL_GV.img;
  const im = tlPuppetImg(), cap = (p) => Promise.race([p.then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 4000))]);
  if (im && typeof im.decode === "function") ME_PRELOAD.push((async () => { if (!(await cap(im.decode())) && fall && im.src !== fall) { im.src = fall; await cap(im.decode()); } })()); }
// Extra Spindle: the copied effects' own colours
if (Array.isArray(TL_GV.cols)) TL_GV.cols.slice(0, TL_AURAS.length).forEach((c, i) => { if (/^\d{1,3},\d{1,3},\d{1,3}$/.test(String(c))) TL_AURAS[i] = String(c); });
const tlBoard = (S) => ({ name: "the board", run: async (C) => { const cfg = TL_GV.cfg && typeof TL_GV.cfg === "object" ? TL_GV.cfg : {};
  for (const t of S.tune || []) { const v = Number(cfg[t.k]); if (cfg[t.k] != null && Number.isFinite(v)) C.cfg[t.k] = Math.max(t.min, Math.min(t.max, Math.round(v / (t.step || 1)) * (t.step || 1))); }
  if (TLG.pup) TLG.pup.el.style.opacity = 0; } });
const tlStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const tlT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [tlBoard(S), ...tlStrip(S.beats)] }; };
const TL_KEYS = ["tl_measure", "tl_mark", "tl_rider", "tl_thread", "tl_marionette", "tl_downsize", "tl_spindle", "tl_bondpay"];
// a take that draws on a creature it has not got plays nothing (a mark / rider / snip with no foe, a Model take with no Model)
const TL_NEEDS = { tl_mark: () => TLG.foes.length > 0, tl_rider: () => TLG.foes.length > 0, tl_downsize: () => TLG.foes.length > 0,
  tl_measure: () => TLG.model.length > 0, tl_thread: () => TLG.model.length > 0, tl_spindle: () => TLG.model.length > 0, tl_bondpay: () => TLG.model.length > 0, tl_marionette: () => true };
def("tl_play", (() => { const m = String(TL_GV.m || ""); return (TL_KEYS.includes(m) && TL_NEEDS[m]() && tlT(m)) || { name: "nothing (game)", beats: [] }; })());
