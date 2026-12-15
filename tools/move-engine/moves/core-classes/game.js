// ═════════ Core rulebook classes (Elementalist · Entropist · Spiritist · Arcanist · Darkblade) · GAME ONLY: the approved
// moves (head.js + the class files = the mockup's anim files byte for byte, class-design/core-classes/anim, artifact
// a0b90cbf "Core classes · animations") as the game plays them. One module-borne script (scripts/core-classes/cc-anims.js,
// built by build/cc-anims.js) for every take; scripts/core-classes/cc-anim.js reads the action and hands the plan over as
// the variant (JSON):
//   m     the take: a move key of the page (CC_KEYS below)
//   L     the target lists, as [from, to) ranges into the game's targets: { allies, foes } → TF_GAME
//   wpn   (strike takes) the weapon look attack-takeover-rules.weaponLook gives → core-martial's BB_PLAN.wpn
//   cfg   { key: number } any page tune by name (a picker's index, an Opportunity switch)
//   the class files' own fields, read straight from the same JSON: ar_bind el (the Arcanum's element family)
// The page's stand-in beats ("Stand-in · …": what the game plays itself) never play here.
const CC_GV = (() => { try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } })();
{ const L = CC_GV.L || {}, cut = (r) => (Array.isArray(r) ? TARGETS.slice(Math.max(0, r[0] | 0), Math.max(0, r[1] | 0)) : null);
  TF_GAME = { allies: cut(L.allies), foes: cut(L.foes) }; }
const ccPick = (C) => { if (CC_GV.cfg && typeof CC_GV.cfg === "object") for (const [k, v] of Object.entries(CC_GV.cfg)) if (typeof v === "number") C.cfg[k] = v;
  if (TARGETS.length && C.cfg.n != null) C.cfg.n = Math.max(1, Math.min(TARGETS.length, C.cfg.n)); };
const ccBoard = () => ({ name: "the board", run: async (C) => { ccPick(C); } });
const ccStrip = (beats) => (beats || []).filter((b) => !/^Stand-in · /.test(String((b && b.name) || "")));
const ccT = (key) => { const S = SK[key]; if (!S) return null; return { ...S, name: S.name + " (game)", beats: [ccBoard(), ...ccStrip(S.beats)] }; };
// approved takes (r1 review rmxoe1ry6, 2026-12-15; el_soar r3 rmxoikj88 + sp_mercy r2 + en_umbra approved by the user 2026-12-15)
const CC_KEYS = ["ar_bind", "dk_shadow", "el_flare", "el_ignis", "el_rift", "el_thunder", "el_terra", "el_ventus", "el_vortex", "el_windwall", "el_soar",
  "en_drain", "en_anomaly", "en_mirror", "en_darkweapon", "en_gamble", "en_stolen", "en_umbra",
  "sp_aura", "sp_barrier", "sp_reinforce", "sp_awaken", "sp_soulweapon", "sp_lux", "sp_torpor", "sp_hallucination", "sp_enrage", "sp_mercy"];
def("cc_play", (() => { const m = String(CC_GV.m || ""); return (CC_KEYS.includes(m) && ccT(m)) || { name: "nothing (game)", beats: [] }; })());
