// ═════════ Esper · Mutant · Pilot (Techno Fantasy Atlas) · GAME ONLY: the approved moves (head.js + esper.js + mutant.js +
// pilot.js = the mockup's anim files byte for byte, TFA plan page 7fc82b03 anims-*.html r1-r6, all 24 approved 2026-12-15)
// as the game plays them. One module-borne script (scripts/tfa/tfa-anims.js, built by build/tfa-anims.js) for every take;
// scripts/tfa/tfa-anim.js reads the action and hands the plan over as the variant (JSON):
//   m      the take: a move key of the page (es_atmo, es_gravito, es_photo, es_thermo, es_clair, es_backlash, es_shield,
//          es_reassure, mu_therio, mu_geno, mu_ecdysis, mu_biophagy, mu_strike, pi_summon, pi_board, pi_heart, pi_config,
//          pi_overload, pi_witch, pi_sync, pi_counter, pi_atk_mg, pi_atk_cannon, pi_atk_blade)
//   L      the target lists, as [from, to) ranges into the game's targets: { allies, foes, dealer } → TF_GAME
//   the class files' own fields, read straight from the same JSON (ES_GV / MU_GV / PI_GV):
//     Esper   el, sec (Brainwave sections 0-4), ally, land, st, lvl, field, focus
//     Mutant  forms [form keys], greater; the strike: form (a form key) or el, dmg; Ecdysis: el, greater;
//             Akromorphosis (mu_akro, r7 12-21): cat (a weapon Category word: sword, bow, ...)
//     any other page tune by name: cfg { key: number }
//     Pilot   frame ("steed" | "exo" | "mecha"), opt, el, partner, swaps, dmg
//   Pilot custom look (this file): look (image URL of the character's own art for that frame, blank = the class art),
//     lk (its size %, = the page's "Vehicle size" slider)
// The page's stand-in beats ("Stand-in · …": what the game plays itself, the attack, the enemy's hit) never play here.
const TF_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = TF_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  TF_GAME = { allies: cut(L.allies), foes: cut(L.foes), dealer: (cut(L.dealer) || [])[0] || null }; }
// a Pilot's own vehicle art (Garage → Vehicle look): the frame's main sprite becomes that image; the rig's back plate goes
const TF_BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
if (TF_GV.look && /^(steed|exo|mecha)$/.test(String(TF_GV.frame || ""))) {
  const f = String(TF_GV.frame), url = String(TF_GV.look);
  if (f === "exo") { M.sprites.pilot_exo_front = url; M.sprites.pilot_exo_back = TF_BLANK; } else M.sprites["pilot_" + f] = url; }
// the page pickers the class files read straight from the tunes (tv), set from the variant: Mutant strike's form / damage,
// Ecdysis' damage type / Greater; any other tune by name through cfg {}
const tfPick = (C) => {
  const m = String(TF_GV.m || ""), ix = (list, v) => list.indexOf(v);
  if (m === "mu_strike") { const f = String(TF_GV.form || "").toLowerCase(), el = String(TF_GV.el || "").toLowerCase();
    const i = MU_STRIKE.findIndex((s) => (f && s[0].toLowerCase().startsWith(f)) || (!f && el && s[1] === el)); if (i >= 0) C.cfg.form = i; }
  if (m === "mu_ecdysis") { const i = ix(MU_ECD_EL, String(TF_GV.el || "").toLowerCase()); if (i >= 0) C.cfg.el = i; if (TF_GV.greater != null) C.cfg.gr = TF_GV.greater ? 1 : 0; }
  if (m === "mu_akro") { const i = MU_AKRO.findIndex((c) => c[1] === String(TF_GV.cat || "").toLowerCase()); if (i >= 0) C.cfg.cat = i; }
  if (Number(TF_GV.dmg) > 0) C.cfg.dmg = Number(TF_GV.dmg);
  if (TF_GV.cfg && typeof TF_GV.cfg === "object") for (const [k, v] of Object.entries(TF_GV.cfg)) if (typeof v === "number") C.cfg[k] = v; };
const tfBoard = () => ({ name: "the board", run: async (C) => { if (Number(TF_GV.lk) > 0) C.cfg.vsize = Math.max(40, Math.min(250, Number(TF_GV.lk))); tfPick(C); } });
const tfStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const tfT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [tfBoard(), ...tfStrip(S.beats)] }; };
const TF_KEYS = ["es_atmo", "es_gravito", "es_photo", "es_thermo", "es_clair", "es_backlash", "es_shield", "es_reassure",
  "mu_therio", "mu_geno", "mu_ecdysis", "mu_biophagy", "mu_strike", "mu_akro",
  "pi_summon", "pi_board", "pi_heart", "pi_config", "pi_overload", "pi_witch", "pi_sync", "pi_counter", "pi_atk_mg", "pi_atk_cannon", "pi_atk_blade"];
def("tf_play", (() => { const m = String(TF_GV.m || ""); return (TF_KEYS.includes(m) && tfT(m)) || { name: "nothing (game)", beats: [] }; })());
