// Battler pose rules — the pure half of battler-pose.js (no Foundry, no PIXI),
// so the fallback and priority rules can be tested with plain node.
//
// A battle token shows one pose at a time:
//   ko      once, then holds its last frame   (KO marker on the actor)
//   hurt    once                              (a hit — the hurt reaction)
//   attack  once                              (an action's animation starts)
//   cast    once                              (a spell's animation starts)
//   stunned held                              (Stunned: the hurt art, played once and
//                                              frozen on its last frame while it lasts)
//   casting loop                              (a Cast in progress, cast-x.js; only with its own art)
//   guard   loop                              (Guard effect)
//   state   loop                              (an effect that carries its own art)
//   crisis  loop                              (Crisis marker)
//   idle    the token's own image (sprite_battle) — never swapped
//
// Each pose reads its art from the actor sheet (`sprite_<pose>`). A pose with
// no art falls back as listed in FALLBACK; reaching idle means "do what the
// game did before this system existed".

//   leap    held                              (crouched to spring — a cinematic's take-off)
//   fly     held                              (airborne — a cinematic's hover / climb / descent)
export const POSES = ["idle", "hurt", "ko", "stunned", "crisis", "guard", "attack", "cast", "casting", "leap", "fly"];

// Poses that play once and then hand back to the lasting pose.
export const ONE_SHOT = new Set(["hurt", "attack", "cast"]);
// Poses that play once and then stay on their last frame (or are stills held
// until released). leap / fly are read off the sheet by cinematics
// (oni.timeline) and are also valid held poses for the pose system.
export const HOLD = new Set(["ko", "stunned", "leap", "fly"]);
// Poses that loop for as long as they are shown.
export const LOOPING = new Set(["crisis", "guard", "state", "casting"]);

// Art fallback chain, tried left to right; "idle" = the token's own image.
export const FALLBACK = {
  hurt: ["hurt", "idle"],
  ko: ["ko", "idle"],
  stunned: ["hurt", "idle"],                 // no art of its own: the hurt clip, held
  crisis: ["crisis", "idle"],
  guard: ["guard", "idle"],
  attack: ["attack", "idle"],
  cast: ["cast", "attack", "idle"],
  casting: ["casting", "idle"],
  leap: ["leap", "idle"],
  fly: ["fly", "idle"],
  idle: ["idle"],
};

export function propKey(pose) { return `sprite_${pose}`; }

// The art URL a pose should show for these actor props, or null for the
// token's own image. `failed` is a Set of URLs that could not be loaded; a
// failed URL counts as missing so the chain moves on.
export function poseSrc(props, pose, failed = null) {
  for (const p of FALLBACK[pose] ?? ["idle"]) {
    if (p === "idle") return null;
    const src = String(props?.[propKey(p)] ?? "").trim();
    if (src && !(failed && failed.has(src))) return src;
  }
  return null;
}

// Every distinct pose URL an actor declares, for preloading.
export function declaredPoseSrcs(props) {
  const out = new Set();
  for (const p of POSES) {
    if (p === "idle") continue;
    const src = String(props?.[propKey(p)] ?? "").trim();
    if (src) out.add(src);
  }
  return [...out];
}

// ── markers on the actor ────────────────────────────────────────────────
// Effects are plain objects here: { name, disabled, statuses, flags }.
// `statuses` may be a Set or an array.
const NS = "fabula-ultima-companion";

function hasStatus(e, id) {
  const s = e?.statuses;
  if (s instanceof Set) return s.has(id);
  if (Array.isArray(s)) return s.includes(id);
  return false;
}

export function isKoEffect(e) {
  return !!e && e.disabled !== true && e.flags?.[NS]?.bdDefeated === true;
}

// Same recognition as crisis-reactor.js's isCrisisAE.
export function isCrisisEffect(e) {
  if (!e || e.disabled === true) return false;
  if (e.flags?.[NS]?.bdCrisis === true) return true;
  if (e.flags?.[NS]?.autoCrisis === true) return true;
  return String(e.name ?? "").trim().toLowerCase() === "crisis";
}

// The Guard action applies its Common item's "Guard" effect (core status id
// "guard"); the director releases it at the start of the guarder's turn.
export function isGuardEffect(e) {
  if (!e || e.disabled === true) return false;
  if (hasStatus(e, "guard")) return true;
  if (e.flags?.core?.statusId === "guard") return true;
  return String(e.name ?? "").trim().toLowerCase() === "guard";
}

// An effect can carry the art its bearer shows while it lasts, in
// `flags.<ns>.poseArt` (Supercharge). The art lives on the effect, so it comes
// and goes with it and needs no sheet column.
export function effectPoseArt(e) {
  if (!e || e.disabled === true) return null;
  const src = String(e.flags?.[NS]?.poseArt ?? "").trim();
  return src || null;
}

// The art of the "state" pose. `failed` works as in poseSrc.
export function statePoseSrc(effects, failed = null) {
  const list = Array.isArray(effects) ? effects : [...(effects ?? [])];
  for (const e of list) {
    const src = effectPoseArt(e);
    if (src && !(failed && failed.has(src))) return src;
  }
  return comboPoseArt(list, failed);
}

// Effects that only make sense TOGETHER (Asura's four element Marks: each lights
// one blade, and the token shows the one sprite for the exact set held) carry
// `flags.<ns>.poseCombo = { key, order: [...keys], art: { "<bits>": url } }`.
// The bits follow `order`: "1010" = the 1st and 3rd keys are held. Every effect
// of the set carries the same order/art table, so whichever is read first works.
export function poseComboOf(e) {
  if (!e || e.disabled === true) return null;
  const c = e.flags?.[NS]?.poseCombo;
  return c && String(c.key ?? "").trim() && Array.isArray(c.order) ? c : null;
}

export function comboPoseArt(effects, failed = null) {
  const list = Array.isArray(effects) ? effects : [...(effects ?? [])];
  const live = list.map(poseComboOf).filter(Boolean);
  if (!live.length) return null;
  const have = new Set(live.map((c) => String(c.key).trim()));
  const spec = live[0];
  const bits = spec.order.map((k) => (have.has(String(k).trim()) ? "1" : "0")).join("");
  const src = String(spec.art?.[bits] ?? "").trim();
  return src && !(failed && failed.has(src)) ? src : null;
}

// An effect that holds its bearer in the hurt pose while it lasts carries
// `flags.<ns>.holdPose = "hurt"` (Stunned, 2026-11-27). Data, not a name match.
export function isHeldHurtEffect(e) {
  if (!e || e.disabled === true) return false;
  return String(e.flags?.[NS]?.holdPose ?? "").trim().toLowerCase() === "hurt";
}

// A Cast in progress (cast-x.js keeps it on one effect).
export function isCastingEffect(e) {
  return !!e && e.disabled !== true && !!e.flags?.[NS]?.cast;
}

// The lasting pose for an actor's effects: KO beats Stunned beats Casting beats Guard beats an effect's own
// art beats Crisis. The state beats Crisis because it is the bigger change: a
// Supercharged creature that drops below half is still Supercharged.
// Casting counts only when the creature has art for it (`castingArt`): without it, whatever it
// would show otherwise stays, and the magic circle says it is casting (cast-bar.js).
export function lastingPose(effects, { castingArt = false } = {}) {
  const list = Array.isArray(effects) ? effects : [...(effects ?? [])];
  if (list.some(isKoEffect)) return "ko";
  if (list.some(isHeldHurtEffect)) return "stunned";
  if (castingArt && list.some(isCastingEffect)) return "casting";
  if (list.some(isGuardEffect)) return "guard";
  if (list.some(effectPoseArt) || comboPoseArt(list)) return "state";
  if (list.some(isCrisisEffect)) return "crisis";
  return "idle";
}

// What the token shows: KO always wins; otherwise a running one-shot plays
// over the lasting pose and hands back to it when done.
export function shownPose(lasting, oneShot) {
  if (lasting === "ko") return "ko";
  if (oneShot) return oneShot;
  return lasting ?? "idle";
}

// The pose a battler shows and the art URL the fallback chain gives it (null =
// the token's own image). render() lays exactly this. `effects` (an array or a
// function returning one) is read only for the "state" pose.
export function poseArtOf({ props, lasting = "idle", oneShot = null, effects = null, failed = null } = {}) {
  const pose = shownPose(lasting, oneShot);
  if (pose === "idle") return { pose, src: null };
  if (pose === "state") return { pose, src: statePoseSrc(typeof effects === "function" ? effects() : effects, failed) };
  return { pose, src: poseSrc(props, pose, failed) };
}

// (ascension-flame-pose, 2026-12-13) The art an effect SHAPED FROM the battler
// (a soul fire baked off its silhouette) must be shaped from: the art the pose
// system shows, through the same chain as render(). src: that URL, or ownSrc
// (the token's own image) when the pose has no art. settled: the battler rests
// in its lasting pose AND that art is the one on the mesh (not still loading).
// A one-shot (hurt / attack / cast, <= 4 s) is not settled: a bake outlasts it,
// so a shape follows the lasting pose and never a passing flinch.
export function flameArtOf({ props, lasting = "idle", oneShot = null, effects = null, failed = null, ownSrc = null, shownSrc = null } = {}) {
  const { pose, src } = poseArtOf({ props, lasting, oneShot, effects, failed });
  const resting = pose === shownPose(lasting, null);
  return { pose, src: src ?? ownSrc ?? null, settled: resting && (shownSrc ?? null) === (src ?? null) };
}

// Which pose an action plays when its animation starts. Spells cast;
// attacks and every other skill attack; anything else (Guard, Study,
// Objective, Item, Equipment, Hinder) has no pose of its own.
export function actionPose(ar) {
  if (!ar) return null;
  const kind = String(ar.kind ?? "");
  if (String(ar.skillType ?? "").toLowerCase() === "spell" || kind === "Spell") return "cast";
  if (kind === "Attack" || kind === "Skill") return "attack";
  return null;
}

// Same as actionPose, from a skill item's `skill_type` (reaction-path plays,
// which have no action result).
export function skillPose(skillType) {
  return String(skillType ?? "").toLowerCase() === "spell" ? "cast" : "attack";
}

// ── sizing ──────────────────────────────────────────────────────────────
// Foundry fits a token image into the token box by `fit`. Pose art drawn on a
// different canvas from the idle art (an RO death that needs more room) must
// keep the idle art's PIXEL size, not be squeezed into the box, and stand on
// the same spot: bottom-centre to bottom-centre.

export function fitScale(fit, boxW, boxH, w, h) {
  const sx = boxW / w, sy = boxH / h;
  switch (fit) {
    case "fill": return [sx, sy];
    case "cover": { const s = Math.max(sx, sy); return [s, s]; }
    case "width": return [sx, sx];
    case "height": return [sy, sy];
    default: { const s = Math.min(sx, sy); return [s, s]; }   // "contain"
  }
}

// Scale multipliers to apply on top of Foundry's fit of the POSE texture so
// it renders at the IDLE texture's pixel size. [1, 1] when the sizes match.
export function poseScaleFix(fit, boxW, boxH, idle, pose) {
  if (!idle?.w || !idle?.h || !pose?.w || !pose?.h) return [1, 1];
  if (idle.w === pose.w && idle.h === pose.h) return [1, 1];
  const [ix, iy] = fitScale(fit, boxW, boxH, idle.w, idle.h);
  const [px, py] = fitScale(fit, boxW, boxH, pose.w, pose.h);
  return [ix / px, iy / py];
}

// Anchor for the pose texture so its bottom-centre lands where the idle
// texture's bottom-centre is, given the anchor the idle texture uses.
export function poseAnchor(idleAnchor, idle, pose) {
  if (!idle?.w || !idle?.h || !pose?.w || !pose?.h) return { x: idleAnchor.x, y: idleAnchor.y };
  return {
    x: 0.5 - (0.5 - idleAnchor.x) * idle.w / pose.w,
    y: 1 - (1 - idleAnchor.y) * idle.h / pose.h,
  };
}

// ── lethal hurt hold ────────────────────────────────────────────────────
// A hurt clip that ends on a creature at 0 HP holds its last frame until the
// KO takes over (whatever renders next replaces it), instead of standing back
// up for the moment before the fall. If no KO comes, the creature stands up
// after a cap:
//   LETHAL_HURT_HOLD_MS       an ordinary hurt clip
//   SHOW_LETHAL_HURT_HOLD_MS  a show's hurt hold (the KO can land seconds later)
// While an action's damage-reaction follow-ups are PENDING (deferred-
// followups.js: another target's Life Charm fall-and-revive still playing), the
// victim's KO waits for them (it comes from the post-resolve queue), however
// long they take, so no fixed cap applies: the hold lasts until the KO, or
// until the follow-ups settle plus PENDING_FOLLOWUPS_GRACE_MS. A lost "settled"
// signal can never freeze a token: PENDING_FOLLOWUPS_CEILING_MS after it began,
// pending ends by itself. The settle never stands a creature up EARLIER than
// its own cap would have: a hold released by the settle waits for the later of
// (settle + grace) and (hold start + its cap), so a show hold that began while
// follow-ups were pending still gets its full 6000 ms.
export const LETHAL_HURT_HOLD_MS = 1500;
export const SHOW_LETHAL_HURT_HOLD_MS = 6000;
export const PENDING_FOLLOWUPS_GRACE_MS = 3000;
export const PENDING_FOLLOWUPS_CEILING_MS = 30000;

// Timers are injected (node tests drive them). One hold per id (a token id):
//   hold(id, { show, onExpire })  start (or restart) a hold; onExpire() runs
//                                 when its cap passes with no cancel(id)
//   cancel(id)                    the KO (or another pose) took over
//   setPending(on)                the GM's follow-ups-pending signal
// `now()` is the clock a hold's start is read from (ms; injected for tests).
export function createLethalHoldGate({ setTimer, clearTimer, now = () => Date.now() } = {}) {
  const holds = new Map();      // id -> { show, onExpire, timer, startedAt }
  let pending = false;
  let ceiling = null;
  const disarm = (h) => { if (h.timer != null) { clearTimer(h.timer); h.timer = null; } };
  const arm = (id, h, ms) => {
    disarm(h);
    h.timer = setTimer(() => {
      if (holds.get(id) !== h) return;
      holds.delete(id);
      h.timer = null;
      h.onExpire?.();
    }, ms);
  };
  const capOf = (h) => (h.show ? SHOW_LETHAL_HURT_HOLD_MS : LETHAL_HURT_HOLD_MS);
  const gate = {
    hold(id, { show = false, onExpire = null } = {}) {
      gate.cancel(id);
      const h = { show: !!show, onExpire, timer: null, startedAt: now() };
      holds.set(id, h);
      if (!pending) arm(id, h, capOf(h));
      return pending ? null : capOf(h);
    },
    cancel(id) {
      const h = holds.get(id);
      if (!h) return false;
      disarm(h);
      holds.delete(id);
      return true;
    },
    setPending(on) {
      if (on) {
        pending = true;
        if (ceiling != null) clearTimer(ceiling);
        ceiling = setTimer(() => { ceiling = null; gate.setPending(false); }, PENDING_FOLLOWUPS_CEILING_MS);
        for (const h of holds.values()) disarm(h);
        return;
      }
      if (ceiling != null) { clearTimer(ceiling); ceiling = null; }
      if (!pending) return;
      pending = false;
      // The later of (settle + grace) and (hold start + cap): never earlier
      // than the hold would have ended with nothing pending.
      const t = now();
      for (const [id, h] of holds) arm(id, h, Math.max(PENDING_FOLLOWUPS_GRACE_MS, capOf(h) - (t - h.startedAt)));
    },
    isPending: () => pending,
    has: (id) => holds.has(id),
    reset() {
      for (const h of holds.values()) disarm(h);
      holds.clear();
      if (ceiling != null) { clearTimer(ceiling); ceiling = null; }
      pending = false;
    },
  };
  return gate;
}
