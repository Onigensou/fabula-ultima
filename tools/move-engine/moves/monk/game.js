// ═════════ Monk (Low Fantasy Atlas) · GAME ONLY: the approved moves (head.js + monk.js = the mockup's anim files byte for
// byte, class-design/dark-low-classes/anim, the 4 Soul Bead takes approved) as the game plays them. One module-borne script
// (scripts/monk/monk-anims.js, built by build/monk-anims.js); scripts/monk/monk-anim.js turns a plan into the variant (JSON),
// which monk.js reads itself (MK_GV) — the fields (monk.js header):
//   m       the take: mk_renewal | mk_shot | mk_fortress | mk_beaded
//   n       beads released (default: the sum of split);  lim: Soul Bead limit (beads on the ring);  kinds: "ccr…" per released bead
//   split   per target, in the targets' order: { hp, mp } (renewal: beads that restore HP / MP; shot: beads vs Defense / vs Magic
//           Defense, + hpHit / mpHit false = that part missed) | { n } (fortress: beads on that creature) | a bare count
//   take    mk_fortress: "absorb" = the second take (the shielded creatures are struck), else the raise (the reaction)
//   sl      Skill Level (fortress absorb);  wpn: "Sword" | "Heavy" | "Spear" | "Bow" (beaded);  atk: beaded's free attack (false = none)
//   me      (set by monk-anim.js) the caster's index in split when the Monk is among her own targets (renewal / fortress):
//           the runtime drops the caster's token from the targets, so the take puts her back at that index here
//   hit / crit  mk_beaded's free attack result (the play has no roll outcomes of its own): hit false = a miss, crit true = critical
//   any page tune by its key, a number (open, rise, drift, gap, hold, …)
// Targets: TARGETS in split order (monk.js reads TARGETS itself in the game). TF_GAME's allies / foes are set to the same list.
// Game-only changes (all listed in the port report):
//   - the caster among her own targets: put back into TARGETS at plan.me (the runtime filters her token out)
//   - a take that needs a creature and has none plays nothing (renewal / shot / fortress); beaded's free attack with no
//     target plays without it (the Lock still plays)
//   - mk_beaded's free attack replays the page's beat clock after its awaited fly() (see below), so its tail matches the page
//   - fortress "absorb" is the game's second take (the page only previews it after an orc's stand-in swing)
// The page's stand-in beats ("Stand-in · …") never play here (ccSI already drops them; mkStrip is the belt and braces).
const MK_PLAN = MK_GV || {};
const MK_TAKE = String(MK_PLAN.m || "");
{ const me = Number(MK_PLAN.me);
  if (["mk_renewal", "mk_fortress"].includes(MK_TAKE) && Number.isInteger(me) && me >= 0 && !TARGETS.includes(CASTER)) TARGETS.splice(Math.min(me, TARGETS.length), 0, CASTER); }
TF_GAME = { allies: TARGETS, foes: TARGETS };
if (MK_TAKE === "mk_beaded" && MK_GV && !TARGETS.length) MK_GV.atk = false;
// Beaded Weapon's free attack, as the approved page played it: the page's beat clock does not count an awaited fly() (the
// particle resolves in a frame callback; the clock stays where the flight began), so on the page the waits after the crescent /
// arrow lands end early (the 50 ms hitstop and the 260 ms pause pass at once, the hold ends at its planned ms). The game's
// clock counts the flight; this replays the page's clock from that flight on (the take ends ~370 ms / ~300 ms (bow) sooner
// than the raw code would play here, like the page). Only this take, only after its fly().
if (MK_TAKE === "mk_beaded") { const MK_FLY0 = fly, MK_WAIT0 = wait; let mkBase = null;
  fly = (from, to, o) => { const v0 = VT; return MK_FLY0(from, to, o).then((r) => { mkBase = v0; return r; }); };
  wait = (ms) => { if (mkBase == null) return MK_WAIT0(ms); const tm = mkBase + Math.max(0, ms || 0);
    return MK_WAIT0(Math.max(0, tm - VT)).then((r) => { if (mkBase != null) { mkBase = tm; if (mkBase >= VT) mkBase = null; } return r; }); }; }
const mkBoardCfg = () => ({ name: "the board", run: async (C) => {
  for (const [k, v] of Object.entries(MK_PLAN)) if (typeof v === "number" && Number.isFinite(v) && k !== "me") C.cfg[k] = v;
  if (MK_TAKE === "mk_beaded") { if (MK_PLAN.hit === false) C.cfg.res = 2; else if (MK_PLAN.crit) C.cfg.res = 1; } } });
const mkStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const mkT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [mkBoardCfg(), ...mkStrip(S.beats)] }; };
const MK_KEYS = ["mk_renewal", "mk_shot", "mk_fortress", "mk_beaded"];
const MK_NEEDS = new Set(["mk_renewal", "mk_shot", "mk_fortress"]);
def("mk_play", (() => {
  const k = MK_TAKE;
  if (!MK_KEYS.includes(k) || (MK_NEEDS.has(k) && !TARGETS.length)) return { name: "nothing (game)", beats: [] };
  return mkT(k) || { name: "nothing (game)", beats: [] };
})());
