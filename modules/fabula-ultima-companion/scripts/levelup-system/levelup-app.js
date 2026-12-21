// ============================================================================
// Character Level-Up System — the window.
//
//     FUCompanion.api.levelUp.open(actorUuid)
//
// A pure consumer of FUCompanion.api.levelUp: every control here calls the same
// spend/refund/pickHeroic a macro would, so nothing this window can do is
// something a script cannot. All authority lives GM-side; this only renders
// what getState() reports and relays clicks.
//
// It opens ANYWHERE so a player can plan a build mid-session, but it is
// read-only unless the gate is open (camp lobbies, or the title screen). The
// gate is re-checked GM-side on arrival, so a window left open when the party
// sets out cannot slip a write through — the read-only styling here is a
// courtesy, not the enforcement.
// ============================================================================

import {
  LEVELUP, LEVELUP_KEYS as KEYS, LEVELUP_CURSOR_SRC, keyMatch,
  classIcon, CLASS_META_DEFAULT,
} from "./levelup-const.js";
import { renderDescription, keywordRowHTML, RICHTEXT_CSS } from "./levelup-richtext.js";
import { choiceTarget, groupTarget } from "./levelup-choices.js";
import { asideNeeded } from "../chimerist/mimic-grimoire.js";
import { isAdvancementSubject } from "../advancement/advancement-subject.js";
import {
  sfx, hoverSfx, resetHover, preloadLevelUpSfx,
  staggerRows, windowAnim, previewIntro, burst, FX_CSS,
} from "./levelup-fx.js";

const STYLE_ID = "oni-levelup-styles";
const ROOT_ID = "oni-levelup";

const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// Strip authored HTML down to readable text, for titles and tooltips where
// markup would be noise.
const plain = (html) => {
  const d = document.createElement("div");
  d.innerHTML = String(html ?? "");
  return (d.textContent ?? "").replace(/\s+/g, " ").trim();
};

// Authored description → keyword row + formatted prose. Clamping is left to
// CSS so the markup survives; slicing an HTML string would cut mid-tag.
function describe(html, { clamp = true } = {}) {
  const { keywords, bodyHtml } = renderDescription(html);
  if (!keywords.length && !bodyHtml) return "";
  return keywordRowHTML(keywords) +
    (bodyHtml ? `<div class="lu-rt${clamp ? " is-clamped" : ""}">${bodyHtml}</div>` : "");
}

const api = () => globalThis.FUCompanion?.api?.levelUp ?? null;

// Shared by the Confirm refusal and the − button's tooltip, so both say the same.
const SLOTS_OVER_TEXT = "Unlearn a Heroic Skill first — this would leave you more of them than mastered classes.";
const dependsText = (broken) =>
  `Unlearn ${(broken ?? []).map((b) => b.name).join(", ")} first — it depends on this.`;

// Failure codes → something a player can act on.
const REASON = {
  no_points: "No Skill Points to spend.",
  class_maxed: "That class is already at level 10.",
  skill_maxed: "That skill is already at its maximum level.",
  skill_not_in_class: "That skill doesn't belong to this class.",
  too_many_unmastered: "You already have three unmastered classes — master one before starting another.",
  char_level_cap: "Character level cap reached.",
  benefit_required: "Choose a bonus for this class first.",
  gate_closed: "Skill Points can only be spent while resting at camp, or from the title screen.",
  class_not_held: "You don't have any levels in that class.",
  skill_not_held: "You don't have that skill.",
  no_heroic_slot: "No Heroic Skill slots — master another class first.",
  requirement_not_met: "You don't meet that Heroic Skill's requirements yet.",
  requirement_unevaluable: "That requirement needs a GM to adjudicate.",
  heroic_not_available: "That Heroic Skill isn't available to you.",
  actor_not_found: "Character not found.",
  timeout: "The GM didn't respond — are they connected?",
  gm_only: "Only the GM can do that.",
  not_owner: "That isn't your character.",
  no_nuts: "You need a Forget me Nut for that.",
  facet_count: "Choose the right number of Facets for that level.",
  choice_count: "Choose the right number for that level.",
  choice_no_swap: "That choice can't be swapped (a Pilot's frame stays until Personal Vehicle is refunded to 0).",
  heroic_not_held: "You don't have that Heroic Skill.",
  heroic_from_gear: "That Heroic Skill comes from your equipment, so it can't be unlearned.",
  would_exceed_heroic_slots: SLOTS_OVER_TEXT,
};

function explain(res) {
  if (res?.reason === "would_orphan_heroic") return dependsText(res.broken);
  return REASON[res?.reason] ?? res?.message ?? "That didn't work.";
}

// ── styles ────────────────────────────────────────────────────────────────

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
#${ROOT_ID} { position: fixed; inset: 0; z-index: 70; display: flex;
  align-items: center; justify-content: center; background: rgba(0,0,0,.62); }
#${ROOT_ID} * { box-sizing: border-box; }
#${ROOT_ID} .lu-panel { width: min(1120px, 94vw); height: min(760px, 92vh);
  display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: #efe4cd; border: 2px solid #6b543a;
  box-shadow: 0 18px 60px rgba(0,0,0,.55); font-family: Signika, sans-serif; color: #2f2618; }

#${ROOT_ID} .lu-head { display: flex; align-items: center; gap: 14px; padding: 10px 14px;
  background: linear-gradient(180deg,#5d4630,#4a371f); color: #f6ecd8; flex: 0 0 auto; }
#${ROOT_ID} .lu-head > img { width: 46px; height: 46px; border-radius: 6px; object-fit: cover;
  border: 1px solid #29200f; background: #1c1509; }
#${ROOT_ID} .lu-name { font-size: 19px; font-weight: 700; line-height: 1.1; }
#${ROOT_ID} .lu-sub { font-size: 12px; opacity: .8; }
#${ROOT_ID} .lu-sp { margin-left: auto; text-align: center; padding: 4px 14px; border-radius: 8px;
  background: #2b2110; border: 1px solid #8a6c45; min-width: 96px; }
#${ROOT_ID} .lu-sp b { display: block; font-size: 26px; line-height: 1; color: #ffd479; }
#${ROOT_ID} .lu-sp span { font-size: 10px; letter-spacing: .09em; text-transform: uppercase; opacity: .85; }
/* Square, top-right, the way a close button is expected to look. */
#${ROOT_ID} .lu-x { flex: 0 0 auto; width: 28px; height: 28px; padding: 0; align-self: flex-start;
  display: flex; align-items: center; justify-content: center; cursor: pointer;
  font-size: 16px; line-height: 1; border-radius: 5px;
  border: 1px solid #8a6c45; background: #3a2b18; color: #e8dcc4; }
#${ROOT_ID} .lu-x:hover { background: #7a3226; border-color: #b0553f; color: #fff; }

/* Skill / Facet tabs — file-tab shapes rising out of the header */
#${ROOT_ID} .lu-tabs { display: flex; align-items: flex-end; gap: 3px; align-self: stretch;
  margin: 0 2px -10px; }
#${ROOT_ID} .lu-tab { font: inherit; font-size: 13px; font-weight: 700; cursor: pointer;
  padding: 7px 18px 9px; border: 1px solid #2f2313; border-bottom: 0;
  border-radius: 9px 9px 0 0; background: #4a3722; color: #cbb894; }
#${ROOT_ID} .lu-tab:hover { background: #57422a; color: #f2e6cf; }
#${ROOT_ID} .lu-tab.on { background: #efe4cd; color: #2f2618; border-color: #6b543a; }

#${ROOT_ID} .lu-tabdot { display: inline-block; min-width: 16px; padding: 0 4px; margin-left: 4px;
  border-radius: 8px; background: #d9a326; color: #2b2110; font-size: 11px; font-weight: 800; }

#${ROOT_ID} .lu-note { padding: 7px 14px; font-size: 12.5px; flex: 0 0 auto; }
#${ROOT_ID} .lu-note.warn { background: #f6e2b8; border-bottom: 1px solid #c9a768; color: #4a3306; }
#${ROOT_ID} .lu-note.drift { background: #f3d3d3; border-bottom: 1px solid #c08585; color: #5c1f1f;
  display: flex; align-items: center; gap: 10px; }
#${ROOT_ID} .lu-note button { margin-left: auto; }

#${ROOT_ID} .lu-body { flex: 1 1 auto; display: flex; min-height: 0; }
#${ROOT_ID} .lu-rail { width: 232px; flex: 0 0 auto; overflow-y: auto; padding: 8px;
  background: #e2d3b6; border-right: 1px solid #b79c72; }
#${ROOT_ID} .lu-cls { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  padding: 7px 9px; margin-bottom: 4px; border-radius: 7px; cursor: pointer;
  background: #f2e8d3; border: 1px solid #bda57e; font: inherit; color: inherit; }
#${ROOT_ID} .lu-cls:hover { background: #fbf4e4; }
#${ROOT_ID} .lu-cls.on { background: #5d4630; color: #f6ecd8; border-color: #3a2b17; }
#${ROOT_ID} .lu-cls > img { width: 26px; height: 26px; border-radius: 4px; object-fit: cover; flex: 0 0 auto; }
#${ROOT_ID} .lu-cls .n { flex: 1 1 auto; font-size: 13px; font-weight: 600; }
#${ROOT_ID} .lu-cls .l { font-size: 12px; font-variant-numeric: tabular-nums; opacity: .85; }
#${ROOT_ID} .lu-cls .star { color: #d9a326; }
#${ROOT_ID} .lu-cls.new { justify-content: center; background: #d9c9a6; border-style: dashed; font-weight: 600; }
#${ROOT_ID} .lu-railhead { font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase;
  opacity: .65; margin: 8px 4px 4px; }

/* Mode switches — inline in the header, sized to their labels */
#${ROOT_ID} .lu-idblock { min-width: 0; }
#${ROOT_ID} .lu-switches { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; margin-left: 6px; }
#${ROOT_ID} .lu-sw { display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  font: inherit; font-size: 11.5px; font-weight: 600; color: #4a3a22; white-space: nowrap;
  padding: 3px 10px 3px 4px; border-radius: 12px; border: 1px solid #b79c72; background: #f2e8d3; }
#${ROOT_ID} .lu-sw:hover { background: #fbf4e4; }

/* Forget me Nut purse — icon then count, on one line */
#${ROOT_ID} .lu-purse { display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto;
  padding: 3px 13px 3px 7px; border-radius: 7px;
  background: #2b2110; border: 1px solid #8a6c45; }
#${ROOT_ID} .lu-purse > img { width: 26px; height: 26px; object-fit: contain; flex: 0 0 auto;
  border: 0 !important; outline: 0 !important; background: none; }
#${ROOT_ID} .lu-purse b { font-size: 19px; line-height: 1; color: #f6ecd8; }
#${ROOT_ID} .lu-purse em { font-size: 10px; font-style: normal; opacity: .65; color: #e8dcc4; }
#${ROOT_ID} .lu-purse.empty { border-color: #b0553f; }
#${ROOT_ID} .lu-purse.empty b { color: #ff9c85; }
#${ROOT_ID} .lu-swtrack { width: 26px; height: 14px; border-radius: 8px; background: #c3ae8b;
  border: 1px solid #9c845f; position: relative; transition: background 120ms; }
#${ROOT_ID} .lu-swknob { position: absolute; top: 1px; left: 1px; width: 10px; height: 10px;
  border-radius: 50%; background: #f7f0df; transition: left 120ms; }
#${ROOT_ID} .lu-sw.on { background: #dceccb; border-color: #5f8b3c; color: #2c5216; }
#${ROOT_ID} .lu-sw.on .lu-swtrack { background: #5f8b3c; border-color: #47692c; }
#${ROOT_ID} .lu-sw.on .lu-swknob { left: 13px; }
/* Reset mode tints the working area, so it is never ambiguous which mode is on. */
#${ROOT_ID} .lu-body.is-reset .lu-main { background: #f7ece9; }

#${ROOT_ID} .lu-mainwrap { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
#${ROOT_ID} .lu-main { flex: 1 1 auto; overflow-y: auto; padding: 12px 14px; }

/* Detail panel — one description for the whole list, under it. */
#${ROOT_ID} .lu-detail { flex: 0 0 auto; height: 150px; overflow-y: auto; padding: 9px 14px;
  background: #e6dabd; border-top: 2px solid #b79c72; }
#${ROOT_ID} .lu-dempty { font-size: 12px; opacity: .55; font-style: italic; padding: 6px 2px; }
#${ROOT_ID} .lu-dhead { display: flex; align-items: center; gap: 8px; margin-bottom: 5px; }
#${ROOT_ID} .lu-dhead > img { width: 30px; height: 30px; border-radius: 5px; object-fit: cover;
  flex: 0 0 auto; border: 0 !important; outline: 0 !important; }
#${ROOT_ID} .lu-dhead b { font-size: 14px; }
#${ROOT_ID} .lu-dbody { font-size: 12px; }
#${ROOT_ID} .lu-gap { flex: 1 1 auto; }

/* Compact list row: icon, name, control. Description lives in the panel. */
#${ROOT_ID} .lu-row { display: flex; align-items: center; gap: 9px; padding: 6px 10px;
  border-radius: 8px; margin-bottom: 4px; cursor: pointer;
  background: #f7f0df; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-row:hover { background: #fffaec; border-color: #a98a4e; }
#${ROOT_ID} .lu-row > img { width: 30px; height: 30px; border-radius: 5px; object-fit: cover;
  flex: 0 0 auto; border: 0 !important; outline: 0 !important; }
#${ROOT_ID} .lu-row > b { font-size: 13.5px; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; max-width: 46%; }
#${ROOT_ID} .lu-row.pinned { border-color: #6b543a; box-shadow: 0 0 0 2px rgba(107,84,58,.4) inset; }
#${ROOT_ID} .lu-row.max { background: #f1e6c6; border-color: #a98a4e; }
#${ROOT_ID} .lu-row.have { border-color: #5f8b3c; background: #eef6e5; }
#${ROOT_ID} .lu-row.away { border-color: #a3706f; background: #f6e9e9; }
/* Only the identity dims — a live + or − must stay legible. */
#${ROOT_ID} .lu-row.miss > img, #${ROOT_ID} .lu-row.miss > b,
#${ROOT_ID} .lu-row.miss > .lu-tag { opacity: .45; filter: saturate(.3); }
#${ROOT_ID} .lu-row.miss:hover > img, #${ROOT_ID} .lu-row.miss:hover > b,
#${ROOT_ID} .lu-row.miss:hover > .lu-tag { opacity: .85; filter: saturate(.8); }

/* Detail mode: the same row, grown to carry its description. */
#${ROOT_ID} .lu-row.wide { align-items: flex-start; padding: 8px 10px; }
#${ROOT_ID} .lu-row.wide > img { width: 34px; height: 34px; }
#${ROOT_ID} .lu-rtext { flex: 1 1 auto; min-width: 0; }
#${ROOT_ID} .lu-rtitle { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
#${ROOT_ID} .lu-rtitle b { font-size: 13.5px; }
#${ROOT_ID} .lu-row.wide .lu-rt { margin-top: 3px; font-size: 11.5px; opacity: .78; }
#${ROOT_ID} .lu-row.wide.miss > img, #${ROOT_ID} .lu-row.wide.miss > .lu-rtext { opacity: .45; filter: saturate(.3); }
#${ROOT_ID} .lu-row.wide.miss:hover > img, #${ROOT_ID} .lu-row.wide.miss:hover > .lu-rtext { opacity: .85; filter: saturate(.8); }
/* With text on every row the panel is redundant, so it collapses away. */
#${ROOT_ID} .lu-body.is-detail .lu-detail { display: none; }
#${ROOT_ID} .lu-h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 4px; }
#${ROOT_ID} .lu-h2 b { font-size: 18px; }
#${ROOT_ID} .lu-h2 span { font-size: 12px; opacity: .7; }
#${ROOT_ID} .lu-lore { font-size: 12px; opacity: .75; margin-bottom: 10px; }

#${ROOT_ID} .lu-skill { display: flex; align-items: center; gap: 10px; padding: 8px 10px;
  border-radius: 8px; margin-bottom: 6px; background: #f7f0df; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-learned { font-size: 11.5px; font-weight: 700; font-style: italic;
  opacity: .5; white-space: nowrap; letter-spacing: .02em; }
/* Direct child ONLY. As a descendant selector this also matched the inline
   keyword glyphs inside the description and blew them up to 34px — and at
   (1,1,1) it outranked the (1,1,0) rule meant to size them. */
#${ROOT_ID} .lu-skill > img { width: 34px; height: 34px; border-radius: 5px; object-fit: cover; flex: 0 0 auto; }
#${ROOT_ID} .lu-skill .t { flex: 1 1 auto; min-width: 0; }
#${ROOT_ID} .lu-skill .t b { font-size: 13.5px; }
#${ROOT_ID} .lu-skill .t .lu-rt { margin-top: 2px; font-size: 11.5px; opacity: .78; }
/* Clamp by line box rather than by slicing the HTML — cutting a markup string
   at N characters lands mid-tag and mangles the formatting. */
#${ROOT_ID} .lu-rt.is-clamped { display: -webkit-box; -webkit-line-clamp: 3;
  -webkit-box-orient: vertical; overflow: hidden; }
#${ROOT_ID} .lu-pips { font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: .8; }
#${ROOT_ID} .lu-btn { width: 28px; height: 28px; border-radius: 6px; cursor: pointer; font-size: 16px;
  line-height: 1; border: 1px solid #8a6c45; background: #e8d9b8; color: #2f2618; flex: 0 0 auto; }
#${ROOT_ID} .lu-btn:hover:not(:disabled) { background: #fff6e2; }
#${ROOT_ID} .lu-btn:disabled { opacity: .3; cursor: not-allowed; }
#${ROOT_ID} .lu-btn.buy { background: #d8e8c8; border-color: #6f8a52; }
#${ROOT_ID} .lu-btn.sell { background: #eedada; border-color: #a3706f; }

#${ROOT_ID} .lu-heroic { margin-top: 16px; padding-top: 10px; border-top: 2px solid #c0a67c; }
#${ROOT_ID} .lu-heroic h3 { margin: 0 0 6px; font-size: 14px; }
#${ROOT_ID} .lu-req { margin: 3px 0 0; font-size: 11px; color: #7a3d10; }
#${ROOT_ID} .lu-req.ok { color: #3f6b23; }
#${ROOT_ID} .lu-empty { font-size: 12.5px; opacity: .7; padding: 10px 2px; }
#${ROOT_ID} .lu-tag { font-size: 10px; padding: 1px 6px; border-radius: 9px; background: #d9c9a6;
  border: 1px solid #b79c72; }

/* staged, unwritten values */
#${ROOT_ID} .moved { color: #1f6f3f; font-weight: 700; }
#${ROOT_ID} .lu-sp.staged { border-color: #6f9c55; box-shadow: 0 0 0 1px #6f9c55 inset; }
#${ROOT_ID} .lu-sp.staged b { color: #b6f08a; }
#${ROOT_ID} .lu-tag.moved { background: #cfe6bd; border-color: #6f9c55; color: #234f14; }

#${ROOT_ID} .lu-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 10px;
  padding: 9px 14px; background: #ded0b1; border-top: 2px solid #b79c72; }
#${ROOT_ID} .lu-foottext { flex: 1 1 auto; font-size: 12px; min-width: 0; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
#${ROOT_ID} .lu-cta { padding: 6px 16px; border-radius: 7px; cursor: pointer; font: inherit;
  font-size: 13px; font-weight: 600; border: 1px solid #8a6c45; }
#${ROOT_ID} .lu-cta.go { background: #3f6b23; border-color: #2b4a15; color: #f2ffe6; }
#${ROOT_ID} .lu-cta.go:hover { background: #4d8029; }
#${ROOT_ID} .lu-cta.ghost { background: #efe4cd; color: #4a3a22; }
#${ROOT_ID} .lu-cta.ghost:hover { background: #fbf4e4; }

#${ROOT_ID} .lu-picker { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,.45); }
#${ROOT_ID} .lu-pickpanel { width: min(1000px, 94vw); height: min(700px, 90vh); }
#${ROOT_ID} .lu-pickpanel .lu-head { gap: 10px; align-items: flex-start; }
#${ROOT_ID} .lu-picktabs { margin-left: auto; }

/* Two panes: preview left, class list right. */
#${ROOT_ID} .lu-pickbody { flex: 1 1 auto; display: flex; min-height: 0; }
/* min-height:0 is load-bearing: without it this flex column refuses to shrink
   below its content, so .lu-pvscroll never gets a bounded height and a long
   Unique Mechanic overflows instead of scrolling. */
#${ROOT_ID} .lu-preview { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden;
  display: flex; flex-direction: column; padding: 12px 14px; gap: 8px; }
/* Give the long-form tabs a visible, in-theme scrollbar. */
#${ROOT_ID} .lu-pvscroll { scrollbar-width: thin; scrollbar-color: #a9855a #e6dabd; }
#${ROOT_ID} .lu-pvscroll::-webkit-scrollbar { width: 10px; }
#${ROOT_ID} .lu-pvscroll::-webkit-scrollbar-track { background: #e6dabd; border-radius: 6px; }
#${ROOT_ID} .lu-pvscroll::-webkit-scrollbar-thumb { background: #a9855a; border-radius: 6px;
  border: 2px solid #e6dabd; }
#${ROOT_ID} .lu-pvscroll::-webkit-scrollbar-thumb:hover { background: #8a6c45; }
#${ROOT_ID} .lu-picklist { width: 288px; flex: 0 0 auto; overflow-y: auto; padding: 8px;
  background: #e2d3b6; border-left: 1px solid #b79c72; }

#${ROOT_ID} .lu-pickrow { display: flex; align-items: center; gap: 10px; width: 100%;
  text-align: left; font: inherit; font-size: 14px; font-weight: 600; color: #2f2618;
  padding: 9px 12px; margin-bottom: 5px; border-radius: 8px; cursor: pointer;
  background: #f7f0df; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-pickrow:hover { background: #fffaec; border-color: #a98a4e; }
#${ROOT_ID} .lu-pickrow.on { background: #5d4630; color: #f6ecd8; border-color: #3a2b17; }
#${ROOT_ID} .lu-pickrow i { width: 22px; text-align: center; font-size: 16px; opacity: .85; flex: 0 0 auto; }

/* Overview — the art fills the pane; text floats over it.
   Every overlay carries a glow + stroke so it survives whatever is behind it:
   the art is different per class and cannot be designed around. */
#${ROOT_ID} .lu-previewwrap { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
#${ROOT_ID} .lu-pvart { position: relative; flex: 1 1 auto; min-height: 0; }
#${ROOT_ID} .lu-pvartimg { position: absolute; inset: 0; z-index: 0;
  background-size: contain; background-position: center top; background-repeat: no-repeat; }
/* Scrim between art and text, so the overlays read over busy artwork. */
#${ROOT_ID} .lu-pvart::after { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none;
  background: radial-gradient(ellipse at 30% 40%, rgba(247,240,223,0) 40%, rgba(247,240,223,.55) 100%); }
#${ROOT_ID} .lu-pvtext { position: absolute; inset: 0; z-index: 2; }

#${ROOT_ID} .lu-glow, #${ROOT_ID} .lu-pvname, #${ROOT_ID} .lu-pvflavor,
#${ROOT_ID} .lu-pvalso, #${ROOT_ID} .lu-pvlore, #${ROOT_ID} .lu-pvmeta {
  paint-order: stroke fill;
  -webkit-text-stroke: 3px rgba(247,240,223,.92);
  text-shadow: 0 0 8px #f7f0df, 0 0 16px #f7f0df, 0 1px 0 rgba(247,240,223,.9); }

#${ROOT_ID} .lu-pvname { position: absolute; top: 2px; left: 2px; right: 2px;
  font-size: 30px; font-weight: 800; font-style: italic; color: #5c1f2e; }
/* Sits just under the class name, nudged in from the left edge. */
#${ROOT_ID} .lu-pvalso { position: absolute; top: 42px; left: 22px; width: 60%;
  font-size: 11.5px; color: #5a4a30; }
#${ROOT_ID} .lu-pvalso i { opacity: .7; }
#${ROOT_ID} .lu-pvflavor { position: absolute; top: 74px; right: 6px; width: 44%;
  font-size: 13px; font-style: italic; color: #4a3a22; text-align: center; }
#${ROOT_ID} .lu-pvflavor.lu-rt p { margin: 0; }
#${ROOT_ID} .lu-pvlore { position: absolute; right: 6px; bottom: 6px; width: 46%;
  max-height: 52%; overflow-y: auto; font-size: 11.5px; color: #3a2f1e; }
#${ROOT_ID} .lu-pvmeta { position: absolute; left: 4px; bottom: 6px; display: flex;
  flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 800; color: #3b2a17; }
#${ROOT_ID} .lu-pvmeta > div { display: flex; align-items: center; gap: 7px; }
#${ROOT_ID} .lu-stars i { color: #a99a7c; font-size: 14px; -webkit-text-stroke: 0; }
#${ROOT_ID} .lu-stars i.on { color: #3b2a17; }
#${ROOT_ID} .lu-role { padding: 1px 10px; border-radius: 10px; font-size: 11px;
  background: #f2e8d3; border: 1px solid #8a6c45; -webkit-text-stroke: 0; text-shadow: none; }

/* The commit button is docked, not flowed — it must not wander with the text. */
#${ROOT_ID} .lu-pickfoot { flex: 0 0 auto; padding: 9px 14px;
  background: #e6dabd; border-top: 2px solid #b79c72; }
#${ROOT_ID} .lu-pvgo { width: 100%; }

#${ROOT_ID} .lu-pvhead { display: flex; align-items: baseline; gap: 10px; }
#${ROOT_ID} .lu-pvhead b { font-size: 18px; }
#${ROOT_ID} .lu-pvhead span { font-size: 12px; opacity: .7; }
#${ROOT_ID} .lu-pvfree { font-size: 12px; padding: 6px 9px; border-radius: 7px;
  background: #f1e6c6; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-pvscroll { flex: 1 1 auto; overflow-y: auto; min-height: 0; font-size: 12px; }
#${ROOT_ID} .lu-pvscroll.lore { opacity: .8; }
#${ROOT_ID} .lu-pvrow { display: flex; gap: 9px; padding: 7px 8px; margin-bottom: 5px;
  border-radius: 7px; background: #f7f0df; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-pvrow > img { width: 28px; height: 28px; border-radius: 5px; object-fit: cover;
  flex: 0 0 auto; border: 0 !important; outline: 0 !important; }
#${ROOT_ID} .lu-pvrow .t { min-width: 0; flex: 1 1 auto; }
/* Name outranks its description — same-size text gives the eye nowhere to land. */
#${ROOT_ID} .lu-pvtitle { display: flex; align-items: center; gap: 7px; }
#${ROOT_ID} .lu-pvtitle b { font-size: 14px; }
#${ROOT_ID} .lu-pvrow .lu-rt { font-size: 11px; opacity: .8; margin-top: 2px; }
/* Max Skill Level, in the rulebook's own shorthand. */
#${ROOT_ID} .lu-maxlv { flex: 0 0 auto; font-size: 11.5px; font-weight: 800; color: #4b3517;
  padding: 1px 8px; border-radius: 10px;
  background: linear-gradient(180deg,#f0d99a,#e0c179); border: 1px solid #8a6c45; }
#${ROOT_ID} .lu-pvgo { flex: 0 0 auto; align-self: flex-start; }

#${ROOT_ID} .lu-subtabs { display: flex; gap: 5px; }
#${ROOT_ID} .lu-subtab { font: inherit; font-size: 11.5px; font-weight: 700; cursor: pointer;
  padding: 3px 12px; border-radius: 11px; border: 1px solid #b79c72;
  background: #f2e8d3; color: #4a3a22; }
#${ROOT_ID} .lu-subtab.on { background: #5d4630; color: #f6ecd8; border-color: #3a2b17; }
#${ROOT_ID} .lu-tab:disabled { opacity: .35; cursor: not-allowed; }

/* Benefit window — above even the facet picker, because it gates starting a
   class and the browser behind it must not be reachable while it is open. */
#${ROOT_ID} .lu-benefit { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,.62); z-index: 3; }
#${ROOT_ID} .lu-benefitpanel { width: min(520px, 92vw); height: auto; max-height: min(560px, 84vh); }
#${ROOT_ID} .lu-benfits { display: flex; flex-direction: column; gap: 9px; }
#${ROOT_ID} .lu-benfit { display: flex; flex-direction: column; gap: 3px; width: 100%;
  text-align: left; font: inherit; color: inherit; cursor: pointer;
  padding: 12px 15px; border-radius: 9px;
  background: #f7f0df; border: 1px solid #c6ae87;
  transition: background .12s, border-color .12s, transform .08s; }
#${ROOT_ID} .lu-benfit:hover { background: #fdf6e4; border-color: #8a6c45; transform: translateY(-1px); }
#${ROOT_ID} .lu-benfit.is-on { background: linear-gradient(180deg,#f0d99a,#e0c179);
  border-color: #8a6c45; box-shadow: inset 0 0 0 1px rgba(255,248,214,.8); }
#${ROOT_ID} .lu-benfit-v { font-size: 16px; font-weight: 800; }
#${ROOT_ID} .lu-benfit-b { font-size: 12px; opacity: .65; }
/* The pencil beside a chosen benefit, while it is still only a decision. */
#${ROOT_ID} .lu-benedit { font: inherit; font-size: 11px; line-height: 1; cursor: pointer;
  padding: 1px 6px; margin-left: 2px; border-radius: 6px; vertical-align: baseline;
  color: #4b3517; border: 1px solid #8a6c45;
  background: linear-gradient(180deg,#f7edd5,#e6d6b0); width: auto; }
#${ROOT_ID} .lu-benedit:hover { background: linear-gradient(180deg,#f0d99a,#e0c179); }

/* Facet picker — layered above the class browser */
#${ROOT_ID} .lu-facet { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; background: rgba(0,0,0,.55); }
#${ROOT_ID} .lu-facetpanel { width: min(660px, 90vw); height: min(680px, 86vh); }
#${ROOT_ID} .lu-confirmpanel { height: auto; max-height: min(560px, 82vh); }
#${ROOT_ID} .lu-facetpanel .lu-main { flex: 1 1 auto; min-height: 0; }
#${ROOT_ID} .lu-fbtn { display: block; width: 100%; text-align: left; font: inherit; color: inherit;
  padding: 9px 12px; margin-bottom: 7px; border-radius: 8px; cursor: pointer;
  background: #f7f0df; border: 1px solid #c6ae87; }
#${ROOT_ID} .lu-fbtn:hover { background: #fffaec; border-color: #a98a4e; }
#${ROOT_ID} .lu-fbtn b { font-size: 13.5px; }
#${ROOT_ID} .lu-fbtn .lu-rt { margin-top: 3px; font-size: 11.5px; opacity: .78; }
#${ROOT_ID} .lu-fhead { display: flex; align-items: center; gap: 8px; }
#${ROOT_ID} .lu-fgroup { margin: 4px 2px 7px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6b4f24; }
/* The global sheet stylesheet puts a border on every img; these are inline
   glyphs and must not inherit it. */
#${ROOT_ID} .lu-fhead > img { width: 26px; height: 26px; object-fit: contain; flex: 0 0 auto;
  border: 0 !important; outline: 0 !important; background: none; border-radius: 4px; }
#${ROOT_ID} .lu-fbtn.is-on { background: #dceccb; border-color: #5f8b3c; box-shadow: 0 0 0 1px #5f8b3c inset; }
#${ROOT_ID} .lu-fbtn.is-on b { color: #2c5216; }
#${ROOT_ID} .lu-btn.edit { background: #e3dcf1; border-color: #7a6aa3; }
/* Facet swap (Forget me Nut, 12-07): the ⇄ is the size of − / +, violet like ✎; ✓ undoes a staged swap */
#${ROOT_ID} .lu-btn.swap { background: #e3dcf1; border-color: #7a6aa3; font-size: 15px; }
#${ROOT_ID} .lu-btn.swap.on { background: #d8e8c8; border-color: #6f8a52; }
#${ROOT_ID} .lu-row .lu-learned + .lu-btn { margin-left: 6px; }
#${ROOT_ID} .lu-tag.swapin { background: #cfe6bd; border-color: #6f9c55; color: #234f14; }
#${ROOT_ID} .lu-tag.swapout { background: #efd6d6; border-color: #a3706f; color: #5e2a29; }
#${ROOT_ID} .lu-lore.swaphint { margin-top: -2px; }
#${ROOT_ID} .lu-fbtn.is-out { background: #f6e9e9; border-color: #a3706f; }
#${ROOT_ID} .lu-fbtn.is-out b { color: #6b2f2e; text-decoration: line-through; text-decoration-color: rgba(107,47,46,.45); }
#${ROOT_ID} .lu-swaparrow { font-size: 20px; color: #6b543a; text-align: center; margin: 2px 0 6px; }
#${ROOT_ID} .lu-cost { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 12.5px; }
#${ROOT_ID} .lu-cost img { width: 22px; height: 22px; object-fit: contain; border: 0 !important; }
/* The unsaved-changes warning: the window's own confirm panel, above every other layer */
#${ROOT_ID} .lu-leave { z-index: 30; }
#${ROOT_ID} .lu-leavepanel { width: 560px; }
#${ROOT_ID} .lu-cta.warn { background: #8b3b2d; border-color: #5e2419; color: #fff0ea; }
#${ROOT_ID} .lu-cta.warn:hover { background: #a14634; }
#${ROOT_ID} .lu-pend { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
#${ROOT_ID} .lu-pend img { width: 26px; height: 26px; border-radius: 5px; object-fit: cover; border: 0 !important; }
#${ROOT_ID} .lu-pend .out { text-decoration: line-through; text-decoration-color: rgba(107,47,46,.5); color: #6b2f2e; }
#${ROOT_ID} .lu-pend .arr { opacity: .6; }
${RICHTEXT_CSS(`#${ROOT_ID}`)}
${FX_CSS}

/* Feather cursor — same asset, placement and float as the Healing / Ritual
   HUDs, so the three read as one interface. Lives on <body> because the window
   clips its own overflow. */
.lu-cursor {
  position: fixed; z-index: 2147483647; width: 46px; height: 46px; pointer-events: none;
  transform: translate(-38%, -92%) rotate(20deg) translateY(0px);
  transition: left .18s cubic-bezier(0.22,1,0.36,1), top .18s cubic-bezier(0.22,1,0.36,1), opacity .12s ease;
  opacity: 0;
  border: none !important; outline: none !important; box-shadow: none !important;
  background: transparent !important;
  filter: drop-shadow(0 2px 3px rgba(0,0,0,.5));
}
.lu-cursor.is-visible { opacity: 1; animation: oniLevelUpCursorFloat 2.2s ease-in-out infinite; }
.lu-cursor.no-anim { transition: none !important; }
@keyframes oniLevelUpCursorFloat {
  0%, 100% { transform: translate(-38%, -92%) rotate(20deg) translateY(0px); }
  50%      { transform: translate(-38%, -92%) rotate(20deg) translateY(-7px); }
}
@media (prefers-reduced-motion: reduce) {
  .lu-cursor { transition: none; }
  .lu-cursor.is-visible { animation: none; }
}
`;
  document.head.appendChild(s);
}

// ── window ────────────────────────────────────────────────────────────────

const LevelUpApp = {
  _root: null,
  _actorUuid: null,
  _selected: null,      // class key — may be a class not yet taken
  _pickerOpen: false,   // the new-class browser, layered over the main window
  _pickSel: null,       // class being previewed in the browser (not yet chosen)
  _pickTab: "overview", // "overview" | "skill" | "unique"
  _pickSub: "skill",    // Facets are a sub-tab of Skill, not a peer
  _pickFocusEl: null,   // last browser control the pointer touched, for the feather
  _facet: null,         // the Facet picker, layered above everything
  _tab: "skill",        // "skill" | "facet" | "heroic" — what the main pane shows
  _busy: false,

  /**
   * The free-benefit choice, asked when a class is STARTED.
   *
   * A class grants its bonus once, the first time it is entered — so the
   * question belongs to the moment of entering it, not to the first skill
   * bought afterwards and certainly not to Confirm, where it used to surface as
   * a dialog in the middle of writing.
   *
   * `_benefit` is the open window; `_benefitChoice` remembers what was decided,
   * keyed by class. That map is the ONLY record until the batch is written,
   * which is what makes the answer editable: it belongs to this session, and it
   * is cleared when the window closes or the batch is confirmed. After that the
   * benefit lives on the actor's class row and is fixed, as the rules intend.
   */
  _benefit: null,               // { classKey, className, current, then } while open
  _benefitChoice: new Map(),    // classKey → "hp" | "mp" | "ip", this session only

  // Detail panel. Rows carry only icon, name and their control; the effect text
  // lives in one panel below the list and follows the cursor. Clicking a row
  // pins it, so the text stays put while the mouse travels to a button or off
  // the list entirely.
  _pinned: null,        // uuid of the pinned row, or null
  _hover: null,         // uuid under the cursor
  _details: new Map(),  // uuid → { name, img, cost, meta, description, note }

  // Keyboard focus. Zones mirror the layout: the class rail, the list, and the
  // footer's Discard/Confirm pair when a batch is staged.
  _zone: "list",        // "head" | "rail" | "list" | "foot"
  _headIdx: 2,          // lands on the first tab, past the two mode switches
  _railIdx: 0,
  _rowIdx: 0,
  _footIdx: 1,          // default to Confirm, the likely intent
  _cursorEl: null,
  _cursorReady: false,

  _detailMode: false,   // false = compact rows + panel; true = descriptions inline
  // Spending and refunding are separate modes rather than adjacent buttons.
  // A misclick on − beside + costs a skill AND a point, and in a batch that
  // reads as the window doing something the player never asked for.
  _resetMode: false,

  // Staged, unwritten changes. Nothing touches the actor until Confirm.
  //
  // Besides being what a player wants (try a build, back out of it), this is
  // what keeps the sheet consistent: a spend writes the class row, the skill
  // and the point counter as three updates, and re-rendering between them
  // showed a drift warning for the instant the books didn't balance. Batching
  // means the window never observes a half-applied spend.
  _pending: [],         // [{ op:"spend"|"refund"|"heroic"|"unlearn"|"choose"|"swap", classKey, skillUuid, skillKey, benefit, facetUuids, choiceKeys }]
  _applying: false,
  _leave: null,         // the unsaved-changes warning while open: { from: "x" | "esc" | "outside" | "toggle" }
  _onClose: null,       // one-shot, set by open(); see open()

  get isOpen() { return Boolean(this._root?.isConnected); },

  /**
   * @param {string} [actorUuid]
   * @param {{ onClose?: Function }} [opts] onClose runs once after the window
   *   closes — the Party Menu uses it to step back to the page that opened it.
   */
  open(actorUuid, { onClose = null } = {}) {
    const uuid = actorUuid ?? this._guessActor();
    if (!uuid) return ui.notifications?.warn?.("No character selected.");
    // A uuid passed straight in skips _guessActor, so re-check the subject.
    const st = api()?.getState?.(uuid);
    if (st?.ok && !st.eligible) {
      return ui.notifications?.warn?.("The level-up window is for player characters.");
    }
    injectStyles();

    this._onClose = onClose;
    this._actorUuid = uuid;
    if (this.isOpen) return this.render();

    const root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML = `<div class="lu-panel"></div>`;
    document.body.appendChild(root);
    this._root = root;

    root.addEventListener("mousedown", (ev) => { if (ev.target === root) this.requestClose("outside"); });
    root.addEventListener("click", (ev) => this._onClick(ev));

    // The cursor is placed from the focused element's screen rect, so a wheel
    // scroll slides that element out from under it and strands the feather.
    // Capture phase, because scroll does not bubble. rAF-coalesced: a wheel
    // gesture fires far more scroll events than there are frames to draw.
    root.addEventListener("scroll", () => {
      // Glued to the row while the gesture runs — the glide that looks right
      // when focus jumps between rows reads as lag when the row itself is
      // moving. Restored shortly after scrolling stops.
      this._scrolling = true;
      this._cursorEl?.classList.add("no-anim");
      clearTimeout(this._scrollIdle);
      this._scrollIdle = setTimeout(() => {
        this._scrolling = false;
        this._cursorEl?.classList.remove("no-anim");
        // The rows that slid past were never really hovered, so clear the
        // one-blip-per-element memory: the next genuine hover should sound,
        // even if it lands on a row that happened to drift under the pointer.
        resetHover();
      }, 140);

      if (this._scrollRaf) return;
      this._scrollRaf = requestAnimationFrame(() => {
        this._scrollRaf = 0;
        this._updateCursor();
      });
    }, { capture: true, passive: true });

    // One cursor blip per interactive element entered, not per mousemove.
    root.addEventListener("pointerover", (ev) => {
      // A scrolling list drags rows underneath a stationary pointer, and each
      // arrival is a new element, so the per-element blip fires dozens of times
      // in a second — measured at one cue per row. That is the list moving, not
      // the player pointing at anything, so the gesture owns the cursor and the
      // pointer stays quiet until it settles.
      if (this._scrolling) return;
      const el = ev.target?.closest?.("[data-act]");
      if (el && !el.disabled) hoverSfx(el);
      // The feather is one cursor shared by both input methods: the mouse
      // moves it, and the keyboard picks up from wherever the mouse left it.
      // Without this they drift apart and arrowing after a click teleports the
      // selection back to some stale index.
      this._syncFocusToPointer(ev.target);
    });
    this._installKeyboard();

    this._cursorEl = document.createElement("img");
    this._cursorEl.className = "lu-cursor";
    this._cursorEl.src = LEVELUP_CURSOR_SRC;
    this._cursorEl.alt = "";
    document.body.appendChild(this._cursorEl);
    this._cursorReady = false;

    // Any change to the actor (a GM edit, another client's spend) re-renders.
    this._hook = Hooks.on("updateActor", (doc) => {
      if (doc?.uuid === this._actorUuid) this.render();
    });
    this._itemHook = Hooks.on("createItem", (i) => { if (i?.parent?.uuid === this._actorUuid) this.render(); });
    this._itemHook2 = Hooks.on("deleteItem", (i) => { if (i?.parent?.uuid === this._actorUuid) this.render(); });

    this.render();
    preloadLevelUpSfx();
    sfx("open");
    windowAnim(this._root.querySelector(".lu-panel"), "in");
  },

  async close() {
    if (this._closing) return;
    this._closing = true;
    sfx("close");
    await windowAnim(this._root?.querySelector(".lu-panel"), "out");
    this._closing = false;

    // Staged changes were never written; dropping them is the same as Discard.
    // The benefit choices go with them: they were only ever decisions made in
    // this session, and reopening the window starts a fresh one.
    this._pending = [];
    this._facet = null;
    this._leave = null;
    this._benefit = null;
    this._benefitChoice.clear();
    resetHover();
    if (this._scrollRaf) { cancelAnimationFrame(this._scrollRaf); this._scrollRaf = 0; }
    clearTimeout(this._scrollIdle);
    this._cursorEl?.remove();
    this._cursorEl = null;
    this._cursorReady = false;
    if (this._onKey) { window.removeEventListener("keydown", this._onKey, true); this._onKey = null; }
    if (this._hook) Hooks.off("updateActor", this._hook);
    if (this._itemHook) Hooks.off("createItem", this._itemHook);
    if (this._itemHook2) Hooks.off("deleteItem", this._itemHook2);
    this._root?.remove();
    this._root = null;

    const after = this._onClose;
    this._onClose = null;
    try { after?.(); } catch (e) { console.warn("[LevelUp] onClose failed", e); }
  },

  toggle(uuid) { this.isOpen ? this.requestClose("toggle") : this.open(uuid); },

  // The character this user is here to level: their assigned actor, else a
  // selected token, else nothing. Both are filtered to player characters —
  // NPCs carry levels and class rows too, and the window would happily offer to
  // spend on one. See advancement-subject.js.
  _guessActor() {
    const owned = game.user?.character ?? null;
    if (owned) return isAdvancementSubject(owned) ? owned.uuid : null;
    const tok = canvas?.tokens?.controlled?.[0]?.actor ?? null;
    return tok && isAdvancementSubject(tok) ? tok.uuid : null;
  },

  // ── projection ──────────────────────────────────────────────────────────

  /**
   * Fold the staged operations over the real state so the window can show what
   * the character WOULD look like. Returns deltas keyed by class and skill,
   * plus the resulting Skill Point balance.
   */
  /**
   * Where state comes from.
   *
   * Normally the live actor. Character Creation renders these same views for a
   * character that does not exist yet, and supplies a getState-shaped object
   * built from its draft instead -- see cc-class-state.js. Routing every read
   * through here is the whole of that seam: no renderer below knows or cares
   * which it got.
   */
  _readState() {
    if (typeof this._stateSource === "function") return this._stateSource();
    return api()?.getState(this._actorUuid);
  },

  _project(s) {
    const classDelta = new Map();
    const skillDelta = new Map();
    let points = s.points.stored;
    const bump = (m, k, d) => m.set(k, (m.get(k) ?? 0) + d);

    for (const p of this._pending) {
      if (p.op === "heroic" || p.op === "unlearn" || p.op === "choose" || p.op === "swap") continue;   // no points move
      const d = p.op === "spend" ? 1 : -1;
      bump(classDelta, p.classKey, d);
      bump(skillDelta, p.skillUuid, d);
      points -= d;
    }
    const unlearns = this._pending.filter((p) => p.op === "unlearn");
    const swaps = this._pending.filter((p) => p.op === "swap");
    return {
      classDelta, skillDelta, points,
      heroics: this._pending.filter((p) => p.op === "heroic"),
      unlearns,
      swaps,
      // Nuts owed by the staged batch — one per level or Heroic given back, and one per swap.
      refundCount: this._pending.filter((p) => p.op === "refund").length + unlearns.length + swaps.length,
    };
  },

  /**
   * What the staged give-backs would do to the sheet, in `changeBlockers` terms.
   * Spends are left out: they apply after refunds, so they cannot rescue one.
   */
  _stagedChange(s) {
    const classLevels = {}, skillLevels = {}, removed = [];
    for (const p of this._pending) {
      if (p.op === "unlearn") { removed.push(p.skillKey); continue; }
      if (p.op === "swap" && p.kind === "facet") { removed.push(p.outKey); continue; }
      if (p.op !== "refund") continue;
      const cls = s.classes.find((c) => c.key === p.classKey);
      const sk = cls?.skills.find((k) => k.uuid === p.skillUuid);
      if (!sk) continue;
      classLevels[cls.key] = (classLevels[cls.key] ?? cls.level) - 1;
      skillLevels[sk.key] = (skillLevels[sk.key] ?? sk.level) - 1;
      for (const uuid of p.facetUuids ?? []) {
        const f = cls.facets.find((x) => x.uuid === uuid);
        if (f) removed.push(f.key);
      }
    }
    return { classLevels, skillLevels, removed };
  },

  /**
   * Why this − cannot be pressed, or null if it can. A refused level is the same
   * rule the GM applies at Confirm, surfaced before the player builds a batch on
   * top of it.
   */
  _refundBlock(s, cls, sk) {
    const preview = api()?.previewChange;
    if (!preview) return null;
    const change = this._stagedChange(s);
    change.classLevels[cls.key] = (change.classLevels[cls.key] ?? cls.level) - 1;
    change.skillLevels[sk.key] = (change.skillLevels[sk.key] ?? sk.level) - 1;
    const { broken, slotsOver } = preview(this._actorUuid, change);
    if (broken.length) return dependsText(broken);
    return slotsOver ? SLOTS_OVER_TEXT : null;
  },

  _classLevel(s, cls, proj) { return cls.level + (proj.classDelta.get(cls.key) ?? 0); },
  _skillLevel(sk, proj) { return sk.level + (proj.skillDelta.get(sk.uuid) ?? 0); },

  /** Non-mastered classes after staging — for the p.227 three-class limit. */
  _projectedUnmastered(s, proj) {
    let n = 0;
    for (const c of s.classes) {
      const lvl = this._classLevel(s, c, proj);
      if (lvl > 0 && lvl < s.rules.maxClassLevel) n += 1;
    }
    return n;
  },

  // ── render ──────────────────────────────────────────────────────────────

  render() {
    if (!this.isOpen || this._applying) return;
    const s = this._readState();
    const panel = this._root.querySelector(".lu-panel");
    if (!s?.ok) {
      panel.innerHTML = `<div class="lu-empty" style="padding:24px">Could not read that character.</div>`;
      return;
    }

    const proj = this._project(s);
    // A class with staged levels counts as "taken" for the rail, so a class
    // opened this session appears immediately rather than after Confirm.
    const taken = s.classes
      .filter((c) => c.taken || this._classLevel(s, c, proj) > 0)
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
    if (!this._selected || !s.classes.some((c) => c.key === this._selected)) {
      this._selected = taken[0]?.key ?? null;
    }

    // Rebuilding innerHTML throws the list back to the top. Anything that
    // re-renders — pinning a row, spending a point — would otherwise yank a
    // player who was reading halfway down a 17-entry list.
    const keepScroll = this._root.querySelector(".lu-main")?.scrollTop ?? 0;

    this._details = new Map();   // rebuilt by whichever tab renders below
    const main = this._main(s, proj);
    if (this._pinned && !this._details.has(this._pinned)) this._pinned = null;

    panel.innerHTML =
      this._head(s, proj) + this._notes(s) +
      `<div class="lu-body ${this._resetMode ? "is-reset" : ""} ${this._detailMode ? "is-detail" : ""}">
         <div class="lu-rail">${this._rail(s, taken, proj)}</div>
         <div class="lu-mainwrap">
           <div class="lu-main">${main}</div>
           <div class="lu-detail">${this._detailHTML()}</div>
         </div>
       </div>` +
      this._footer(s, proj);

    const list = panel.querySelector(".lu-main");
    if (list) list.scrollTop = keepScroll;

    // Stagger only when the LIST ITSELF changed — a different tab or class.
    // Re-animating on every render would make each + click flutter the whole
    // list, which is noise rather than feedback.
    const listKey = `${this._tab}:${this._selected}:${this._detailMode}`;
    if (list && listKey !== this._listKey) {
      this._listKey = listKey;
      staggerRows(list.querySelectorAll(".lu-row"), "in");
    }

    // Keep keyboard focus inside the list that now exists — a Confirm can
    // shorten it, and the footer disappears entirely once the batch is written.
    const rowCount = this._rows().length;
    if (this._rowIdx >= rowCount) this._rowIdx = Math.max(0, rowCount - 1);
    if (this._zone === "foot" && !this._footBtns().length) this._zone = "list";
    if (this._zone === "rail" && this._railIdx >= this._railBtns().length) this._railIdx = 0;
    if (this._zone === "head") this._headIdx = Math.min(this._headIdx, Math.max(0, this._headBtns().length - 1));
    this._updateCursor();

    // Hover updates only the detail panel — re-rendering the whole window on
    // every mouseover would fight the scroll position and feel awful.
    list?.addEventListener("mouseover", (ev) => {
      const row = ev.target.closest?.("[data-detail]");
      const uuid = row?.dataset.detail ?? null;
      if (uuid === this._hover) return;
      this._hover = uuid;
      this._paintDetail();
    });
    list?.addEventListener("mouseleave", () => { this._hover = null; this._paintDetail(); });

    // The new-class browser is its own window layered over this one, so the
    // rail stays a short list of what you actually play.
    this._paintPicker(s);

    // Facet picker sits above everything, including the class browser — it is
    // a decision the player is mid-way through and must resolve or dismiss.
    this._root.querySelector(`#${ROOT_ID}-facet`)?.remove();
    if (this._facet) {
      const wrap = document.createElement("div");
      wrap.innerHTML = this._facetOverlay();
      const el = wrap.firstElementChild;
      if (el) {
        // The id must land on the element actually appended, or the next
        // render cannot find it to remove and overlays stack up.
        el.id = `${ROOT_ID}-facet`;
        this._root.appendChild(el);
      }
    }

    // Benefit window, above even that: it is the gate on starting a class, and
    // the browser behind it must not be reachable while it is open.
    this._root.querySelector(`#${ROOT_ID}-benefit`)?.remove();
    if (this._benefit) {
      const wrap = document.createElement("div");
      wrap.innerHTML = this._benefitOverlay();
      const el = wrap.firstElementChild;
      if (el) {
        el.id = `${ROOT_ID}-benefit`;
        this._root.appendChild(el);
        windowAnim(el.querySelector(".lu-benefitpanel"), "in");
      }
    }

    // The unsaved-changes warning, above everything: Keep editing has the focus, so Enter / Esc go back.
    this._root.querySelector(`#${ROOT_ID}-leave`)?.remove();
    if (this._leave) {
      const wrap = document.createElement("div");
      wrap.innerHTML = this._leaveOverlay();
      const el = wrap.firstElementChild;
      if (el) {
        el.id = `${ROOT_ID}-leave`;
        this._root.appendChild(el);
        el.querySelector('[data-act="leavestay"]')?.focus({ preventScroll: true });
      }
    }
  },

  /**
   * Rebuild ONLY the class-browser overlay.
   *
   * Picking a class or switching a preview tab changes nothing in the main
   * window behind it, and rebuilding that whole window per click cost ~15ms —
   * enough to blow the frame budget once real events (sound, transitions) piled
   * on, which is the lag and the cursor desync. This touches just the overlay,
   * so the browser stays responsive no matter how fast you scroll it.
   */
  _paintPicker(s = null, { chase = false } = {}) {
    if (!this.isOpen) return;

    // Rebuilding the overlay resets the list's scroll to the top, which threw
    // you back to the top of the alphabet every time you picked a class further
    // down. Carry the position across the repaint.
    const keepScroll = this._root.querySelector(".lu-picklist")?.scrollTop ?? 0;

    // Animate only when the browser is genuinely arriving, not when an
    // unrelated full render happens to repaint it while it is already up.
    const wasUp = !!this._root.querySelector(`#${ROOT_ID}-picker`);
    this._root.querySelector(`#${ROOT_ID}-picker`)?.remove();
    if (!this._pickerOpen) { this._updateCursor(); return; }

    s = s ?? this._readState();
    if (!s?.ok) return;

    const p = document.createElement("div");
    p.id = `${ROOT_ID}-picker`;
    p.className = "lu-picker";
    p.innerHTML = `<div class="lu-panel lu-pickpanel">${this._picker(s)}</div>`;
    p.addEventListener("mousedown", (ev) => {
      if (ev.target === p) { sfx("deselect"); this._pickerOpen = false; this._paintPicker(); }
    });
    this._root.appendChild(p);

    const list = p.querySelector(".lu-picklist");
    if (list) list.scrollTop = keepScroll;
    if (!wasUp) {
      windowAnim(p.querySelector(".lu-pickpanel"), "in");
      // Opening the browser is itself a class page arriving.
      if (this._pickTab === "overview") {
        previewIntro(p.querySelector(".lu-pvartimg"), p.querySelector(".lu-pvtext"));
      }
    }
    // Only chase the selection when the KEYBOARD moved it. On a click the row
    // is already under the pointer, and scrolling it would slide the list out
    // from under you.
    if (chase) p.querySelector(".lu-pickrow.on")?.scrollIntoView({ block: "nearest" });
    this._updateCursor();
  },

  _head(s, proj) {
    const gate = s.gate.open
      ? `<span class="lu-tag">Spending open — ${esc(s.gate.where)}</span>`
      : `<span class="lu-tag">Viewing only</span>`;
    const staged = proj.points !== s.points.stored;
    return `<div class="lu-head">
      <img src="${esc(s.actor.img)}" alt="">
      <div class="lu-idblock">
        <div class="lu-name">${esc(s.actor.name)}</div>
        <div class="lu-sub">Level ${esc(s.level)} · ${s.classLevelTotal} class levels · ${gate}</div>
      </div>
      ${this._switches(s, proj)}
      <span class="lu-gap"></span>
      <div class="lu-sp ${staged ? "staged" : ""}"><b>${proj.points}</b>
        <span>${staged ? `Skill Points (was ${s.points.stored})` : "Skill Points"}</span></div>
      <div class="lu-tabs">
        <button class="lu-tab ${this._tab === "skill" ? "on" : ""}" data-act="tab" data-tab="skill">Skill</button>
        <button class="lu-tab ${this._tab === "facet" ? "on" : ""}" data-act="tab" data-tab="facet">Facet</button>
        ${this._creation ? "" : `
        <button class="lu-tab ${this._tab === "heroic" ? "on" : ""}" data-act="tab" data-tab="heroic">Heroic${
          s.heroic.open ? ` <span class="lu-tabdot">${s.heroic.open}</span>` : ""}</button>`}
      </div>
      <button class="lu-x" data-act="close" title="Close">×</button>
    </div>`;
  },

  _switches(s, proj) {
    const sw = (act, on, label, title) =>
      `<button class="lu-sw ${on ? "on" : ""}" data-act="${act}" title="${esc(title)}">
        <span class="lu-swtrack"><span class="lu-swknob"></span></span>${esc(label)}</button>`;

    // Nut purse, shown only in Reset mode — it is the price of that mode and
    // means nothing outside it. Counts down live as levels are staged back.
    const nuts = s.nuts ?? { count: 0 };
    const left = nuts.count - proj.refundCount;
    // Icon then count, side by side — the item is the label, so it leads.
    const purse = this._resetMode
      ? `<div class="lu-purse ${left <= 0 ? "empty" : ""}" title="${esc(nuts.name ?? "Forget me Nut")} — one per level or Heroic Skill given back, or per swap">
          <img src="${esc(nuts.img ?? "")}" alt="${esc(nuts.name ?? "")}">
          <b>${left}</b>${proj.refundCount ? `<em>of ${nuts.count}</em>` : ""}
        </div>`
      : "";

    // Reset mode is the price of giving levels back mid-campaign. Nothing has
    // been written during Character Creation, so − is always live there and a
    // mode that unlocks it would be a switch with nothing on the other side.
    return `<div class="lu-switches">
      ${sw("toggledetail", this._detailMode, "Detail", "Show effect text on every row instead of in the panel below")}
      ${this._creation ? "" : sw("togglereset", this._resetMode, "Reset", "Give skill levels or Heroic Skills back, one Forget me Nut each")}
      ${this._creation ? "" : purse}
    </div>`;
  },

  _notes(s) {
    let html = "";
    if (!s.gate.open) {
      html += `<div class="lu-note warn">${esc(s.gate.reason)} You can still browse and plan.</div>`;
    }
    /*
     * Drift is a GM concern — a player can neither cause nor fix one.
     *
     * This used to hide itself as soon as anything was staged, on the reasoning
     * that the books legitimately don't balance mid-edit. That reasoning was
     * wrong: BOTH sides of the comparison are read from the actor, and staging
     * changes neither, so the drift is exactly as real mid-batch as before it.
     *
     * Worse, hiding it chose the one moment it matters. A character whose
     * stored count is short by one can stage that one spend and then watch
     * every + go dead — with the explanation having just vanished. That reads
     * as "the window broke", and it is the exact report this came from.
     */
    if (s.points.drift && game.user?.isGM) {
      const short = s.points.stored < s.points.expected;
      html += `<div class="lu-note drift">
        <span>Skill Points read <b>${s.points.stored}</b> but level minus class levels gives <b>${s.points.expected}</b>.${
          short ? ` Only ${s.points.stored} can be spent until this is fixed.` : ""}</span>
        <button class="lu-btn" style="width:auto;padding:2px 10px" data-act="heal">Fix</button>
      </div>`;
    }
    return html;
  },

  _rail(s, taken, proj) {
    const row = (c) => {
      const lvl = this._classLevel(s, c, proj);
      const moved = lvl !== c.level;
      // Character Creation only: drop a class outright. Mid-campaign a class
      // is given back a level at a time, at a Nut each, because it has been
      // played; a class picked two minutes ago and not yet written is just a
      // decision, and changing your mind should not be a chore.
      const drop = this._creation && lvl > 0
        ? `<span class="lu-clsdrop" data-act="dropclass" data-key="${esc(c.key)}"
             title="Remove ${esc(c.name)} and give back its ${lvl} point${lvl === 1 ? "" : "s"}">×</span>`
        : "";
      return `<button class="lu-cls ${this._selected === c.key ? "on" : ""}" data-act="pick" data-key="${esc(c.key)}">
        <img src="${esc(c.img)}" alt="">
        <span class="n">${lvl >= s.rules.maxClassLevel ? "⭐ " : ""}${esc(c.name)}</span>
        <span class="l ${moved ? "moved" : ""}">${lvl}/${s.rules.maxClassLevel}</span>
        ${drop}
      </button>`;
    };

    // A class chosen from the browser but not yet paid for shows here as
    // pending, so the rail still explains where the main pane came from.
    const pending = this._selected && !taken.some((c) => c.key === this._selected)
      ? s.classes.find((c) => c.key === this._selected)
      : null;

    return `<div class="lu-railhead">Classes</div>` +
      (taken.length ? taken.map(row).join("") : `<div class="lu-empty">No classes yet.</div>`) +
      (pending ? `<div class="lu-railhead">Starting</div>${row(pending)}` : "") +
      `<button class="lu-cls new" data-act="openpicker">＋ New Class</button>`;
  },

  _main(s, proj) {
    // Heroic Skills are not a property of the selected class — the pick is
    // free across every class — so that tab renders without one.
    if (this._tab === "heroic") return this._heroicTab(s);

    const cls = s.classes.find((c) => c.key === this._selected);
    if (!cls) {
      return `<div class="lu-empty">No classes yet — use <b>＋ New Class</b> to start one.</div>`;
    }

    if (this._tab === "facet") return this._facetGrid(s, cls);

    const clsLevel = this._classLevel(s, cls, proj);
    const opening = clsLevel === 0;   // staging the first level would open it
    const wouldExceedLimit =
      opening && this._projectedUnmastered(s, proj) >= s.rules.maxUnmastered;

    const skills = cls.skills.map((sk) => {
      const lvl = this._skillLevel(sk, proj);
      const moved = lvl !== sk.level;
      const atMax = lvl >= sk.maxLevel;
      const canBuy = s.gate.open && proj.points > 0 && !atMax
        && clsLevel < s.rules.maxClassLevel && !wouldExceedLimit;

      /*
       * WHY the + is dead, when it is.
       *
       * A disabled button with a cheerful "Spend a Skill Point" tooltip is the
       * worst of both worlds: it looks like the thing you want and refuses
       * without a word. Every one of these conditions is invisible from the
       * row itself — especially the point count, which is at the top of the
       * window and can be exhausted by a batch that is still only staged.
       */
      const buyTitle =
        !s.gate.open ? s.gate.reason
        : atMax ? `${sk.name} is at its maximum (${sk.maxLevel})`
        : clsLevel >= s.rules.maxClassLevel ? `${cls.name} is already mastered`
        : wouldExceedLimit
          ? `Already ${s.rules.maxUnmastered} unmastered classes — take one to ${s.rules.maxClassLevel} first`
        : proj.points <= 0
          ? (this._pending.length
              ? "No Skill Points left — this batch has spent them all"
              : "No Skill Points left")
        : "Spend a Skill Point";

      // Each level given back costs one Forget me Nut, from this character's
      // own bag. Staged refunds already count against the purse, so the button
      // stops at the point the batch would outspend it rather than failing at
      // Confirm.
      const nutsLeft = (s.nuts?.count ?? 0) - proj.refundCount;
      const outOfNuts = nutsLeft <= 0;
      // A staged + on this skill is what − would cancel, so nothing is refused.
      const blocked = this._resetMode && !this._creation && lvl > 0 && lvl <= sk.level
        ? this._refundBlock(s, cls, sk)
        : null;
      // a swap staged on this skill's picks: + / − would change what it swaps from, so they wait for it
      const swapHeld = !this._creation && this._swapStagedOn(sk.key) >= 0;
      const swapWait = `Undo the staged swap on ${sk.name} first`;
      const canRefund = s.gate.open && lvl > 0 && !outOfNuts && !blocked && !swapHeld;
      // Character Creation is the exception to that purse: nothing has been
      // written yet, so there is nothing to buy back. Its state reports an
      // unbounded supply, which turns the arithmetic above into a no-op rather
      // than a special case, and the wording below simply drops the price.
      const refundTitle = lvl <= 0 ? "Nothing to give back"
        : this._creation ? "Give back this level"
        : blocked ? blocked
        : swapHeld ? swapWait
        : outOfNuts ? `No ${s.nuts?.name ?? "Forget me Nut"} left — one is needed per level`
        : `Give back a level — costs 1 ${s.nuts?.name ?? "Forget me Nut"}`;
      return this._row({
        uuid: sk.uuid, img: sk.img, name: sk.name,
        cls: `${atMax ? "max" : ""} ${lvl === 0 ? "miss" : ""}`,
        detail: {
          name: sk.name, img: sk.img, cost: sk.cost,
          meta: `${lvl} / ${sk.maxLevel}${sk.facetGrant ? ` · grants ${sk.facetGrant} Facet${sk.facetGrant === 1 ? "" : "s"} per level` : ""}${
            sk.choice ? ` · ${sk.choice.label}: ${sk.choice.options.filter((o) => o.held).map((o) => o.label).join(", ") || "none chosen"}` : ""}`,
          description: sk.description,
        },
        // The − only exists in Reset mode; the + stays put but goes inert, so
        // the row keeps its shape instead of reflowing when the mode flips.
        // Creation shows both at once — there, taking a level back is just
        // undoing a decision, not a transaction needing its own mode.
        right:
          (this._resetMode && !this._creation && sk.level > 0 && lvl === sk.level ? this._choiceSwapBtn(s, sk, proj) : "") +
          (this._resetMode || this._creation
            ? `<button class="lu-btn sell" data-act="refund" data-key="${esc(cls.key)}" data-uuid="${esc(sk.uuid)}"
                ${canRefund ? "" : "disabled"} title="${esc(refundTitle)}">−</button>`
            : "") +
          this._choiceOwedBtn(sk) +
          `<span class="lu-pips ${moved ? "moved" : ""}">${lvl} / ${sk.maxLevel}</span>` +
          this._facetEditBtn(sk) +
          `<button class="lu-btn buy" data-act="spend" data-key="${esc(cls.key)}" data-uuid="${esc(sk.uuid)}"
            ${canBuy && !swapHeld && (this._creation || !this._resetMode) ? "" : "disabled"}
            title="${esc(this._resetMode && !this._creation ? "Leave Reset mode to spend" : swapHeld ? swapWait : buyTitle)}">+</button>`,
      });
    }).join("");

    const mastered = clsLevel >= s.rules.maxClassLevel;
    const note = wouldExceedLimit
      ? `<div class="lu-note warn" style="border-radius:7px;margin-bottom:10px">You already have ${s.rules.maxUnmastered} unmastered classes — take one to level 10 before starting another.</div>`
      : opening
        ? `<div class="lu-lore">You don't have this class yet — buying any skill below starts it at level 1.</div>`
        : "";

    return `<div class="lu-h2"><b>${mastered ? "⭐ " : ""}${esc(cls.name)}</b>
        <span>${clsLevel}/${s.rules.maxClassLevel}${mastered ? " · mastered" : ""}${
          this._benefitTag(cls)}</span></div>
      ${note}
      ${skills || `<div class="lu-empty">This class has no skills authored.</div>`}`;
  },

  /**
   * Per-level choices a held skill still owes ("Choose Species (2)"). Shown with
   * no point to spend: the choice was owed by levels already taken — a character
   * who held the skill before the window asked, or one who skipped the ask.
   */
  _choiceOwedBtn(sk) {
    if (this._creation || !sk.choice || sk.level < 1) return "";
    if (this._swapStagedOn(sk.key) >= 0) return "";
    const staged = this._pending
      .filter((p) => p.op === "choose" && p.skillKey === sk.key)
      .reduce((n, p) => n + (p.choiceKeys?.length ?? 0), 0);
    const left = sk.choice.owed - staged;
    if (left <= 0) return "";
    return `<button class="lu-btn" style="width:auto;padding:2px 10px" data-act="choose" data-uuid="${esc(sk.uuid)}"
      data-key="${esc(sk.key)}" title="${esc(`${sk.name} still owes ${left} ${sk.choice.noun} — no point needed`)}">Choose ${esc(sk.choice.label)} (${left})</button>`;
  },

  // Revisit a Facet choice that is staged but not yet written. Only offered
  // while the batch is unconfirmed — afterwards the items exist on the sheet
  // and are the GM's to manage.
  _facetEditBtn(sk) {
    const idx = this._pending.findIndex(
      (p) => p.skillUuid === sk.uuid
        && ((Array.isArray(p.facetUuids) && p.facetUuids.length) || (Array.isArray(p.choiceKeys) && p.choiceKeys.length))
    );
    if (idx < 0) return "";
    const n = (this._pending[idx].facetUuids?.length || 0) + (this._pending[idx].choiceKeys?.length || 0);
    return `<button class="lu-btn edit" data-act="facetedit" data-idx="${idx}"
      title="Change the ${n === 1 ? "chosen one" : `${n} chosen`}">✎</button>`;
  },

  _footer(s, proj) {
    // Character Creation stages nothing — the draft IS the record — so the
    // Confirm/Discard pair below never appears there. It still needs a way OUT
    // that reads like finishing: closing on the × is the same action, but a ×
    // reads as "throw this away", which is exactly the wrong impression when
    // every choice has already been kept.
    if (this._creation) {
      const left = s.points.stored;
      return `<div class="lu-foot">
        <span class="lu-foottext">${left
          ? `${left} Skill Point${left === 1 ? "" : "s"} still to spend`
          : "Every Skill Point spent"} — nothing is written until you create the character.</span>
        <button class="lu-cta go" data-act="creationdone">Confirm</button>
      </div>`;
    }

    const n = this._pending.length;
    if (!n) return "";
    const summary = this._summarise(s, proj);
    return `<div class="lu-foot">
      <span class="lu-foottext">${esc(summary)}</span>
      <button class="lu-cta ghost" data-act="cancel" title="Throw away the staged changes and keep the window open">Discard</button>
      <button class="lu-cta go" data-act="confirm">Confirm ${n} change${n === 1 ? "" : "s"}</button>
    </div>`;
  },

  _summarise(s, proj) {
    const bits = [];
    for (const [key, d] of proj.classDelta) {
      if (!d) continue;
      const c = s.classes.find((x) => x.key === key);
      bits.push(`${c?.name ?? key} ${c ? c.level : 0} → ${this._classLevel(s, c ?? { key, level: 0 }, proj)}`);
    }
    for (const p of proj.heroics) bits.push(`Heroic: ${p.name ?? "skill"}`);
    for (const p of proj.unlearns) bits.push(`Unlearn: ${p.name ?? "skill"}`);
    for (const p of proj.swaps) bits.push(`Swap: ${p.outName} → ${p.inName}`);
    const facetsIn = this._pending.filter((p) => p.op === "spend").flatMap((p) => p.facetUuids ?? []).length;
    const facetsOut = this._pending.filter((p) => p.op === "refund").flatMap((p) => p.facetUuids ?? []).length;
    if (facetsIn) bits.push(`+${facetsIn} facet${facetsIn === 1 ? "" : "s"}`);
    if (facetsOut) bits.push(`−${facetsOut} facet${facetsOut === 1 ? "" : "s"}`);
    const choicesIn = this._pending.filter((p) => p.op === "spend" || p.op === "choose").flatMap((p) => p.choiceKeys ?? []).length;
    const choicesOut = this._pending.filter((p) => p.op === "refund").flatMap((p) => p.choiceKeys ?? []).length;
    if (choicesIn) bits.push(`+${choicesIn} chosen`);
    if (choicesOut) bits.push(`−${choicesOut} given back`);
    const spent = s.points.stored - proj.points;
    const cost = spent > 0 ? `${spent} point${spent === 1 ? "" : "s"} spent`
      : spent < 0 ? `${-spent} point${spent === -1 ? "" : "s"} returned` : "no points used";
    return `${bits.join(" · ")}  —  ${cost}`;
  },

  /**
   * Every Facet the class offers, learned ones first and at full strength,
   * the rest dimmed underneath — a collection board rather than a list, so a
   * player can see at a glance how much of a class they have collected.
   *
   * Read-only. Facets are acquired by taking a level in the skill that grants
   * them, never picked directly, so there is nothing to click here.
   */
  _facetGrid(s, cls) {
    const staged = new Set(
      this._pending.filter((p) => p.op === "spend").flatMap((p) => p.facetUuids ?? [])
    );
    const givingBack = new Set(
      this._pending.filter((p) => p.op === "refund").flatMap((p) => p.facetUuids ?? [])
    );

    if (!cls.facets.length) {
      return `<div class="lu-h2"><b>${esc(cls.name)}</b><span>Facets</span></div>
        <div class="lu-empty">This class has no Facets.</div>`;
    }

    // Facet swaps staged for this class (Forget me Nut): the one going and the one coming, by uuid → its batch index
    const swaps = this._pending.map((p, i) => ({ p, i })).filter(({ p }) => p.op === "swap" && p.kind === "facet" && p.classKey === cls.key);
    const swapIn = new Map(swaps.map(({ p, i }) => [p.inUuid, i]));
    const swapOut = new Map(swaps.map(({ p, i }) => [p.outUuid, i]));

    const rank = (f) => {
      if (staged.has(f.uuid) || swapIn.has(f.uuid)) return 0;                      // about to be learned
      if (f.held) return givingBack.has(f.uuid) || swapOut.has(f.uuid) ? 2 : 1;   // held, or handing back
      return 3;                                                                   // not learned
    };
    const sorted = [...cls.facets].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const have = cls.facets.filter((f) => rank(f) <= 1).length;
    const resetting = this._resetMode && !this._creation;
    const proj = this._project(s);

    // Same one-column row as the skill list — this is the same kind of thing
    // being read, and two layouts for one class would just look like two pages.
    const row = (f) => {
      const r = rank(f);
      const sIn = swapIn.has(f.uuid), sOut = r === 2 && swapOut.has(f.uuid);
      const tag = sIn ? "swapping in" : sOut ? "swapping out" : r === 0 ? "staged" : r === 2 ? "giving back" : "";
      const undo = (idx) => resetting ? this._unswapBtn(idx) : "";
      return this._row({
        uuid: f.uuid, img: f.img, name: f.name, tag, tagCls: sIn ? "swapin" : sOut ? "swapout" : "",
        cls: r <= 1 ? "have" : r === 2 ? "away" : "miss",
        detail: { name: f.name, img: f.img, cost: f.cost, description: f.description,
          meta: sIn ? "Swapping in" : sOut ? "Swapping out" : r <= 1 ? "Learned" : "Not learned" },
        right: sIn ? `<span class="lu-learned">Learned</span>${undo(swapIn.get(f.uuid))}`
          : r === 1 ? `<span class="lu-learned">Learned</span>${resetting ? this._facetSwapBtn(s, cls, f, proj) : ""}`
          : sOut ? undo(swapOut.get(f.uuid))
          : "",
      });
    };

    const learned = sorted.filter((f) => rank(f) <= 1);
    const rest = sorted.filter((f) => rank(f) > 1);

    // The grant is what a player needs to know to collect more of these.
    const granter = cls.skills.find((k) => k.facetGrant > 0);
    const hint = granter
      ? `<div class="lu-lore">Learned by taking levels in <b>${esc(granter.name)}</b> — ${granter.facetGrant} per level.</div>`
      : `<div class="lu-lore">This class has no skill that grants Facets; these are acquired elsewhere.</div>`;

    const swapHint = resetting && cls.facets.some((f) => f.held)
      ? `<div class="lu-lore swaphint">Reset: <b>⇄</b> swaps a learned Facet for another one from this class — 1 ${esc(s.nuts?.name ?? "Forget me Nut")}, your levels stay.</div>`
      : "";

    return `<div class="lu-h2"><b>${esc(cls.name)}</b><span>${have} of ${cls.facets.length} learned</span></div>
      ${hint}${swapHint}
      ${learned.map(row).join("")}
      ${rest.length && learned.length ? `<div class="lu-railhead" style="margin:10px 2px 5px">Not yet learned</div>` : ""}
      ${rest.map(row).join("")}`;
  },

  /**
   * The Heroic tab: what the character has, then what they could take, then
   * what is out of reach — the same unlockable shape as the Facet board.
   *
   * Not scoped to the selected class. Mastering a class earns the pick but does
   * not limit it (§4 of the design doc), so this is a character-wide view.
   */
  _heroicTab(s) {
    const { earned, used, available, owned } = s.heroic;
    // A staged unlearn frees its slot for a pick in the same batch.
    const proj = this._project(s);
    const open = s.heroic.open + proj.unlearns.length;

    const head =`<div class="lu-h2"><b>Heroic Skills</b>
      <span>${earned ? `${open} of ${earned} slot${earned === 1 ? "" : "s"} open · ${used} taken`
                     : "master a class to earn one"}</span></div>`;

    const learnedRows = (owned ?? []).map((h) => {
      const staged = proj.unlearns.some((p) => p.skillKey === h.key);
      // a repeatable Heroic (Chimeric Mastery) shows its takes; unlearning gives back the last one
      const takes = (h.takes ?? 1) > 1 ? ` ×${h.takes}` : "";
      return this._row({
        uuid: h.uuid, img: h.img, name: `${h.name}${takes}`, tag: h.from, cls: staged ? "miss" : "have",
        detail: {
          name: h.name, img: h.img, cost: h.cost,
          meta: staged ? ((h.takes ?? 1) > 1 ? "Unlearning one take" : "Unlearning") : `Learned${takes}`,
          description: h.description,
        },
        right: this._resetMode && !this._creation
          ? (staged ? "" : this._choiceSwapBtn(s, h, proj)) + this._unlearnBtn(s, h, staged, proj)
          : `${this._choiceOwedBtn(h)}<span class="lu-learned">Learned</span>`,
      });
    }).join("");

    const met = available.filter((h) => h.relevance === "met");
    const close = available.filter((h) => h.relevance === "close");
    const distant = available.filter((h) => h.relevance === "distant");

    const takeable = open
      ? this._heroicRows(s, met)
      : met.length
        ? `<div class="lu-empty">${met.length} would be available — master another class to earn a slot.</div>`
        : "";

    const noneMet = open && !met.length
      ? `<div class="lu-empty">A slot is open, but you don't yet meet the requirements for any Heroic Skill.</div>`
      : "";

    return head +
      (learnedRows || `<div class="lu-empty">No Heroic Skills yet.</div>`) +
      (met.length && open ? `<div class="lu-railhead" style="margin:12px 2px 5px">Available now</div>` : "") +
      noneMet + takeable +
      (close.length ? `<div class="lu-railhead" style="margin:12px 2px 5px">Not yet available</div>` : "") +
      this._heroicRows(s, close) +
      (distant.length ? `<div class="lu-empty">${distant.length} more need classes you haven't taken.</div>` : "");
  },

  // The − on a learned Heroic. Costs a nut, like a level, and refuses while another
  // held Heroic needs this one. A staged one stays clickable, to take it back.
  _unlearnBtn(s, h, staged, proj) {
    const change = this._stagedChange(s);
    change.removed.push(h.key);
    const broken = staged ? [] : (api()?.previewChange?.(this._actorUuid, change).broken ?? []);
    const nut = s.nuts?.name ?? "Forget me Nut";
    const outOfNuts = !staged && (s.nuts?.count ?? 0) - proj.refundCount <= 0;
    let title = staged ? "Keep this Heroic Skill"
      : broken.length ? dependsText(broken)
      : outOfNuts ? `No ${nut} left — one is needed`
      : `Unlearn and free its slot — costs 1 ${nut}`;
    const swapHeld = !staged && this._swapStagedOn(h.key) >= 0;
    const can = s.gate.open && !broken.length && !outOfNuts && !swapHeld;
    if (swapHeld) title = `Undo the staged swap on ${h.name} first`;
    return `<button class="lu-btn sell" data-act="unlearn" data-key="${esc(h.key)}" data-name="${esc(h.name)}"
      ${can ? "" : "disabled"} title="${esc(title)}">${staged ? "✓" : "−"}</button>`;
  },

  // ── Facet swap (Forget me Nut, Keren's ask 12-07) ───────────────────────
  //
  // ⇄ swaps one learned Facet (or one per-level pick) for another for 1 nut; the levels stay. Staged like everything
  // else, written by Confirm (levelup-api applySwap).

  /** Index of a staged swap that touches this skill: a choice swap on it, or a swap of a spell it granted. -1 if none. */
  _swapStagedOn(skillKey) {
    return this._pending.findIndex((p) => p.op === "swap"
      && ((p.kind === "choice" && p.skillKey === skillKey) || (p.kind === "facet" && p.heroicGrant && p.heroicGrant === skillKey)));
  },

  _unswapBtn(idx) {
    const p = this._pending[idx];
    if (!p) return "";
    return `<button class="lu-btn swap on" data-act="unswap" data-idx="${idx}" title="${esc(`Keep ${p.outName} (undo this swap)`)}">✓</button>`;
  },

  /** Facets of a class a swap could bring in: not held, not already coming in by another staged spend or swap. */
  _swapInFacets(s, classKey, editOutUuid = null) {
    const cls = s.classes.find((c) => c.key === classKey);
    if (!cls) return [];
    const coming = new Set([
      ...this._pending.filter((p) => p.op === "spend").flatMap((p) => p.facetUuids ?? []),
      ...this._pending.filter((p) => p.op === "heroic").flatMap((p) => p.facetUuids ?? []),
      ...this._pending.filter((p) => p.op === "swap" && p.kind === "facet" && p.outUuid !== editOutUuid).map((p) => p.inUuid),
    ]);
    return cls.facets.filter((f) => !f.held && !coming.has(f.uuid))
      .map((f) => ({ uuid: f.uuid, key: f.key, name: f.name, img: f.img, cost: f.cost, description: f.description, classKey: cls.key }));
  },

  /** Why a ⇄ cannot be pressed (shared checks), or null. */
  _swapRefusal(s, proj) {
    const nut = s.nuts?.name ?? "Forget me Nut";
    if (!s.gate.open) return s.gate.reason;
    if ((s.nuts?.count ?? 0) - proj.refundCount <= 0) return `No ${nut} left — one is needed per swap`;
    return null;
  },

  _facetSwapBtn(s, cls, f, proj) {
    const nut = s.nuts?.name ?? "Forget me Nut";
    let why = this._swapRefusal(s, proj);
    if (!why && f.fromGear) why = `${f.name} comes from equipment — it arrives and leaves with the item`;
    if (!why && !this._swapInFacets(s, cls.key).length) why = `Every ${cls.name} Facet is already learned or staged`;
    if (!why) {
      const change = this._stagedChange(s);
      change.removed.push(f.key);
      const broken = api()?.previewChange?.(this._actorUuid, change).broken ?? [];
      if (broken.length) why = dependsText(broken);
    }
    const title = why ?? `Swap ${f.name} for another ${cls.name} Facet — costs 1 ${nut}. Your levels stay as they are.`;
    return `<button class="lu-btn swap" data-act="swap" data-kind="facet" data-key="${esc(cls.key)}" data-uuid="${esc(f.uuid)}"
      ${why ? "disabled" : ""} title="${esc(title)}">⇄</button>`;
  },

  /**
   * ⇄ on a skill or Heroic row: swap one per-level pick (Bane Oils' species), or for a spell-granting Heroic (Extra
   * Spells) one of the spells it granted. `h` = { uuid, key, name, level, choice }. Empty when there is nothing to swap.
   */
  _choiceSwapBtn(s, h, proj) {
    if (this._creation || !h || (h.level ?? 0) < 1) return "";
    const staged = this._swapStagedOn(h.key);
    if (staged >= 0) return this._unswapBtn(staged);
    const granted = this._heroicGranted(s, h.key);
    const ch = h.choice;
    const swappable = (o) => !ch.groups || ch.groups.some((g) => g.id === o.group && g.swap !== false);
    const canChoice = ch && ch.options.some((o) => o.held && swappable(o)) && ch.options.some((o) => !o.held && swappable(o));
    const canSpell = granted.length && granted.some((g) => this._swapInFacets(s, g.classKey).length);
    if (!canChoice && !granted.length) return "";
    const nut = s.nuts?.name ?? "Forget me Nut";
    let why = this._swapRefusal(s, proj);
    const other = this._pending.some((p) => p.op !== "swap" && (p.skillKey === h.key || p.skillUuid === h.uuid));
    if (!why && other) why = `Confirm or discard the other staged change to ${h.name} first`;
    if (!why && !canChoice && !canSpell) why = `No other spell left to learn instead`;
    const what = canChoice ? `one ${ch.noun} of ${h.name}` : `a spell ${h.name} granted`;
    const title = why ?? `Swap ${what} for another — costs 1 ${nut}. The level stays.`;
    return `<button class="lu-btn swap" data-act="swap" data-kind="${canChoice ? "choice" : "heroicspell"}" data-key="${esc(h.key)}"
      data-uuid="${esc(h.uuid)}" ${why ? "disabled" : ""} title="${esc(title)}">⇄</button>`;
  },

  /** Spells a Heroic granted (Extra Spells), as swap candidates going out. */
  _heroicGranted(s, heroicKey) {
    const out = [];
    for (const c of s.classes ?? []) for (const f of c.facets) {
      if (f.held && f.heroicGrant === heroicKey && !f.fromGear) {
        out.push({ uuid: f.uuid, key: f.key, name: f.name, img: f.img, cost: f.cost, description: f.description, classKey: c.key, className: c.name });
      }
    }
    return out;
  },

  /** Open the swap overlay from a ⇄ (mode "swap" of the Facet overlay). */
  _openSwap(kind, key, uuid) {
    const s = this._readState();
    if (!s?.ok) return false;
    if (kind === "facet") {
      const cls = s.classes.find((c) => c.key === key);
      const f = cls?.facets.find((x) => x.uuid === uuid);
      if (!f) return false;
      const granter = cls.skills.find((k) => k.facetGrant > 0);
      const heroic = f.heroicGrant ? (s.heroic?.owned ?? []).find((h) => h.key === f.heroicGrant) : null;
      this._facet = {
        mode: "swap", kind: "facet", stage: "pick", fromStart: false,
        skillName: heroic?.name ?? granter?.name ?? cls.name, noun: this._facetNoun(cls.name),
        stays: heroic ? `${heroic.name} stays as it is` : granter ? `${granter.name} stays at ${granter.level}` : `${cls.name} stays at ${cls.level}`,
        heroicGrant: f.heroicGrant ?? null,
        out: { uuid: f.uuid, key: f.key, name: f.name, img: f.img, cost: f.cost, description: f.description, classKey: cls.key },
        outPool: [], sel: null,
      };
      return true;
    }
    // a skill row or a Heroic row
    let h = null;
    for (const c of s.classes) { const k = c.skills.find((x) => x.uuid === uuid); if (k) { h = { ...k }; break; } }
    if (!h) h = (s.heroic?.owned ?? []).find((x) => x.uuid === uuid) ?? null;
    if (!h) return false;
    if (kind === "heroicspell") {
      const pool = this._heroicGranted(s, h.key);
      if (!pool.length) return false;
      this._facet = {
        mode: "swap", kind: "facet", stage: "pickout", fromStart: true,
        skillName: h.name, noun: "spell", stays: `${h.name} stays as it is`, heroicGrant: h.key,
        out: null, outPool: pool.map((p) => ({ ...p, name: `${p.className} · ${p.name}` })), sel: null,
      };
      return true;
    }
    const ch = h.choice;
    if (!ch) return false;
    const opt = (o) => ({ uuid: o.key, key: o.key, name: o.label, img: o.img, cost: "", description: o.description ?? "", group: o.group ?? "" });
    // grouped (Personal Vehicle): modules swap for modules; the frame never swaps
    const swappable = (o) => !ch.groups || ch.groups.some((g) => g.id === o.group && g.swap !== false);
    this._facet = {
      mode: "swap", kind: "choice", stage: "pickout", fromStart: true,
      skillName: h.name, skillKey: h.key, skillUuid: h.uuid, noun: ch.groups ? "module" : ch.noun,
      stays: `${h.name} stays at ${h.level}`,
      out: null, outPool: ch.options.filter((o) => o.held && swappable(o)).map(opt), sel: null,
      inAll: ch.options.filter((o) => !o.held && swappable(o)).map(opt),
    };
    return true;
  },

  /** What the swap overlay offers to bring in, once the outgoing one is known. */
  _swapInPool(f) {
    if (f.kind === "choice") return (f.inAll ?? []).filter((o) => !f.out || (o.group ?? "") === (f.out.group ?? ""));
    const s = this._readState();
    return f.out ? this._swapInFacets(s, f.out.classKey) : [];
  },

  _swapOverlay(f) {
    const s = this._readState();
    const proj = this._project(s);
    const nutsLeft = (s.nuts?.count ?? 0) - proj.refundCount;
    const card = (p, cls) => `<div class="lu-fbtn ${cls}" style="cursor:default"><span class="lu-fhead">${p.img ? `<img src="${esc(p.img)}" alt="">` : ""}
        <b>${esc(p.name)}</b>${p.cost ? ` <span class="lu-tag">${esc(p.cost)}</span>` : ""}</span></div>`;
    const pickBtn = (p, on) => `<button class="lu-fbtn ${on ? "is-on" : ""}" data-act="facettoggle" data-uuid="${esc(p.uuid)}">
        <span class="lu-fhead">${p.img ? `<img src="${esc(p.img)}" alt="">` : ""}
          <b>${on ? "✓ " : ""}${esc(p.name)}</b>${p.cost ? ` <span class="lu-tag">${esc(p.cost)}</span>` : ""}</span>
        ${describe(p.description, { clamp: false })}
      </button>`;
    const verb = f.kind === "choice" ? "take" : "learn";
    if (f.stage === "confirm" && f.out && f.sel) {
      return `<div class="lu-facet"><div class="lu-panel lu-facetpanel lu-confirmpanel">
        <div class="lu-head"><div><div class="lu-name">Confirm the swap</div><div class="lu-sub">${esc(f.skillName)}</div></div></div>
        <div class="lu-main">
          <p class="lu-lore">You will ${f.kind === "choice" ? "give up" : "unlearn"}:</p>
          ${card(f.out, "is-out")}
          <div class="lu-swaparrow">↓</div>
          <p class="lu-lore">and ${verb} instead:</p>
          ${card(f.sel, "is-on")}
          <div class="lu-cost">${s.nuts?.img ? `<img src="${esc(s.nuts.img)}" alt="">` : ""}<span>Costs <b>1 ${esc(s.nuts?.name ?? "Forget me Nut")}</b> (${nutsLeft} → ${nutsLeft - 1}). ${esc(f.stays)}, no Skill Points used.</span></div>
        </div>
        <div class="lu-foot">
          <span class="lu-foottext">Nothing is written until you Confirm the whole batch.</span>
          <button class="lu-cta ghost" data-act="facetback">Back</button>
          <button class="lu-cta go" data-act="facetok">Confirm</button>
        </div>
      </div></div>`;
    }
    const pickout = f.stage === "pickout";
    const pool = pickout ? f.outPool : this._swapInPool(f);
    return `<div class="lu-facet"><div class="lu-panel lu-facetpanel">
      <div class="lu-head"><div>
        <div class="lu-name">${pickout ? esc(f.skillName) : `Swap ${esc(f.out?.name ?? "")}`}</div>
        <div class="lu-sub">${pickout ? `Choose 1 ${esc(f.noun)} to swap out` : `Choose 1 ${esc(f.noun)} to ${verb} instead`} — 1 to go</div></div>
        <button class="lu-x" data-act="facetcancel" title="Back to the skill tree">×</button>
      </div>
      <div class="lu-main">
        ${pool.length ? pool.map((p) => pickBtn(p, false)).join("") : `<div class="lu-empty">Nothing left to ${verb} instead.</div>`}
      </div>
      <div class="lu-foot">
        <span class="lu-foottext">0 of 1 chosen — nothing is swapped unless you choose</span>
        ${!pickout && f.fromStart ? `<button class="lu-cta ghost" data-act="facetback">Back</button>` : ""}
        <button class="lu-cta ghost" data-act="facetcancel">Cancel</button>
      </div>
    </div></div>`;
  },

  // ── unsaved-changes warning (12-07: players left with a batch staged and lost it) ──

  /**
   * A player's way out (×, Esc, a click outside the window, the toggle). With anything staged it asks first;
   * closes made by the game itself (the gate shutting, camp ending, api.close) stay silent and go through close().
   */
  requestClose(from = "x") {
    if (!this.isOpen || this._closing || this._leave) return;
    if (this._pending.length && !this._creation) {
      this._leave = { from };
      this._facet = null;
      sfx("cursor");
      return this.render();
    }
    return this.close();
  },

  /** A row per staged change, for the warning. */
  _pendingRows(s) {
    const findSkill = (p) => {
      for (const c of s.classes) {
        if (p.classKey && c.key !== p.classKey) continue;
        const k = c.skills.find((x) => x.uuid === p.skillUuid);
        if (k) return { sk: k, cls: c };
      }
      return null;
    };
    const line = (imgs, html, tag) => `<div class="lu-fbtn" style="cursor:default"><span class="lu-fhead lu-pend">${imgs}${html} <span class="lu-tag">${esc(tag)}</span></span></div>`;
    const img = (src) => (src ? `<img src="${esc(src)}" alt="">` : "");
    const nut = "1 nut";
    return this._pending.map((p) => {
      if (p.op === "swap") {
        return line("", `${img(p.outImg)}<b class="out">${esc(p.outName)}</b><span class="arr">→</span>${img(p.inImg)}<b>${esc(p.inName)}</b>`, `Swap · ${nut}`);
      }
      if (p.op === "spend" || p.op === "refund") {
        const hit = findSkill(p);
        const name = hit ? `${hit.sk.name} (${hit.cls.name})` : "a skill";
        return line(img(hit?.sk.img), `<b class="${p.op === "refund" ? "out" : ""}">${esc(name)}</b>`,
          p.op === "spend" ? "+1 level · 1 Skill Point" : `−1 level · ${nut}`);
      }
      if (p.op === "unlearn") {
        const h = (s.heroic?.owned ?? []).find((x) => x.key === p.skillKey);
        return line(img(h?.img), `<b class="out">${esc(p.name ?? h?.name ?? "Heroic Skill")}</b>`, `Unlearn · ${nut}`);
      }
      if (p.op === "heroic") {
        const o = (s.heroic?.available ?? []).find((x) => x.skill.uuid === p.skillUuid);
        return line(img(o?.skill.img), `<b>${esc(p.name ?? o?.skill.name ?? "Heroic Skill")}</b>`, "Heroic Skill");
      }
      const hit = findSkill(p);
      return line(img(hit?.sk.img), `<b>${esc(p.name ?? hit?.sk.name ?? "choice")}</b>`, `Choose ${p.choiceKeys?.length ?? 0}`);
    }).join("");
  },

  _leaveOverlay() {
    const s = this._readState();
    if (!s?.ok) return "";
    const proj = this._project(s);
    const n = this._pending.length;
    const nuts = proj.refundCount, have = s.nuts?.count ?? 0;
    const pts = s.points.stored - proj.points;
    const costs = [];
    if (nuts) costs.push(`<b>${nuts} ${esc(s.nuts?.name ?? "Forget me Nut")}</b> (${have} → ${have - nuts})`);
    if (pts > 0) costs.push(`<b>${pts} Skill Point${pts === 1 ? "" : "s"}</b> (${s.points.stored} → ${proj.points})`);
    const cost = costs.length
      ? `<div class="lu-cost">${nuts && s.nuts?.img ? `<img src="${esc(s.nuts.img)}" alt="">` : ""}<span>Apply and close spends ${costs.join(" and ")}.</span></div>`
      : "";
    return `<div class="lu-facet lu-leave"><div class="lu-panel lu-facetpanel lu-confirmpanel lu-leavepanel" role="alertdialog" aria-label="Unsaved changes">
      <div class="lu-head"><div><div class="lu-name">Leave without applying?</div>
        <div class="lu-sub">${n} change${n === 1 ? " is" : "s are"} staged but not applied yet</div></div></div>
      <div class="lu-main">
        <p class="lu-lore">Nothing below has happened yet. Closing now throws ${n === 1 ? "it" : "them"} away, and nothing is spent.</p>
        ${this._pendingRows(s)}
        ${cost}
      </div>
      <div class="lu-foot">
        <button class="lu-cta ghost" data-act="leavestay" title="Back to the window, changes kept (Esc)">Keep editing</button>
        <button class="lu-cta warn" data-act="leavediscard" title="Throw the staged changes away and close">Discard and close</button>
        <button class="lu-cta go" data-act="leaveapply" title="Apply the staged changes, then close">Apply and close</button>
      </div></div></div>`;
  },

  _heroicRows(s, list) {
    const proj = this._project(s);
    const slotsLeft = s.heroic.open + proj.unlearns.length - proj.heroics.length;
    return list.map((h) => {
      const from = h.from.map((f) => f.name).join(" / ");
      const req = !h.evaluable
        ? `<p class="lu-req">Requirement needs a GM: “${esc(h.prose)}”</p>`
        : h.met ? "" : `<p class="lu-req">Needs: ${h.clauses.filter((c) => !c.met).map((c) => esc(c.label)).join(" · ")}</p>`;
      const staged = this._pending.some((p) => p.op === "heroic" && p.skillUuid === h.skill.uuid);
      // Taking a Heroic is an increase, so Reset mode has nothing to offer here.
      const canTake = s.gate.open && !this._resetMode && h.met && (slotsLeft > 0 || staged);
      const again = h.retake ? ` (take ${(h.heldLevel ?? 1) + 1})` : "";
      return this._row({
        uuid: h.skill.uuid, img: h.skill.img, name: `${h.skill.name}${again}`, tag: from,
        cls: staged ? "have" : h.met ? "" : "miss",
        detail: {
          name: h.skill.name, img: h.skill.img, cost: h.skill.cost,
          meta: staged ? "staged" : h.met ? (h.retake ? "Available again" : "Available") : "Not yet available",
          description: h.skill.description,
          note: req,   // the unmet-requirement lines belong with the full text
        },
        right: `<button class="lu-btn buy" data-act="heroic" data-uuid="${esc(h.skill.uuid)}" data-name="${esc(h.skill.name)}"
          ${canTake ? "" : "disabled"} title="${staged ? "Un-stage" : "Take this Heroic Skill (free)"}">${staged ? "✓" : "★"}</button>`,
      });
    }).join("");
  },

  // Secondary window. Kept out of the rail on purpose — 42 classes would bury
  // the four or five a character actually plays.
  //
  // Browse on the right, preview on the left, commit with the button. Picking a
  // class is a real decision (it costs a point and counts against the
  // three-unmastered limit), so it gets a look before it gets a click.
  _picker(s) {
    const untaken = s.classes.filter((c) => !c.taken).sort((a, b) => a.name.localeCompare(b.name));
    const atLimit = s.unmastered >= s.rules.maxUnmastered;

    if (!this._pickSel || !untaken.some((c) => c.key === this._pickSel)) {
      this._pickSel = untaken[0]?.key ?? null;
    }
    const sel = untaken.find((c) => c.key === this._pickSel) ?? null;
    const hasUnique = !!plain(sel?.mechanic).length;
    if (this._pickTab === "unique" && !hasUnique) this._pickTab = "overview";

    const tab = (id, label, on = true) =>
      `<button class="lu-tab ${this._pickTab === id ? "on" : ""}" data-act="picktab" data-tab="${id}"
        ${on ? "" : "disabled"}>${esc(label)}</button>`;

    const list = ["Classic Classes", "Custom Classes"].map((folder) => {
      const rows = untaken.filter((c) => c.folder === folder).map((c) => `
        <button class="lu-pickrow ${this._pickSel === c.key ? "on" : ""}" data-act="pickselect" data-key="${esc(c.key)}">
          <i class="fa-solid ${esc(classIcon(c.key))}"></i><span>${esc(c.name)}</span>
        </button>`).join("");
      return rows ? `<div class="lu-railhead">${esc(folder)}</div>${rows}` : "";
    }).join("");

    return `<div class="lu-head">
        <div class="lu-idblock">
          <div class="lu-name">Start a New Class</div>
          <div class="lu-sub">${untaken.length} available · your first level in a class grants one of its skills</div>
        </div>
        <button class="lu-x" data-act="closepicker" title="Back">×</button>
        <div class="lu-tabs lu-picktabs">
          ${tab("overview", "Overview")}
          ${tab("skill", "Skill")}
          ${tab("unique", "Unique", hasUnique)}
        </div>
      </div>
      ${atLimit ? `<div class="lu-note warn">You have ${s.unmastered} unmastered classes and the limit is
         ${s.rules.maxUnmastered}. Take one of them to level 10 before starting another.</div>` : ""}
      <div class="lu-pickbody">
        <div class="lu-previewwrap">${this._previewWrap(sel, atLimit)}</div>
        <div class="lu-picklist">${list || `<div class="lu-empty">You already have every class.</div>`}</div>
      </div>`;
  },

  /** Preview pane + its docked button — the only part that changes on select. */
  _previewWrap(sel, atLimit) {
    return `<div class="lu-preview">${this._pickPreview(sel, atLimit)}</div>
      ${sel ? `<div class="lu-pickfoot">
        <button class="lu-cta go lu-pvgo" data-act="pick" data-key="${esc(sel.key)}" ${atLimit ? "disabled" : ""}>
          Start ${esc(sel.name)}</button>
      </div>` : ""}`;
  },

  /**
   * Repaint ONLY the preview pane, leaving the 42-row class list in place.
   *
   * Selecting a class changes which row is highlighted and what the preview
   * shows — the list itself is identical. Rebuilding it was both the bulk of
   * the remaining ~13ms per click AND the reason the list snapped back to the
   * top: a fresh list starts at scrollTop 0. Not touching it fixes both.
   */
  _paintPreview({ chase = false, intro = false } = {}) {
    const p = this._root?.querySelector(`#${ROOT_ID}-picker`);
    if (!p) return;
    const s = this._readState();
    if (!s?.ok) return;

    const untaken = s.classes.filter((c) => !c.taken).sort((a, b) => a.name.localeCompare(b.name));
    const sel = untaken.find((c) => c.key === this._pickSel) ?? null;
    const atLimit = s.unmastered >= s.rules.maxUnmastered;

    // A class with no Unique Mechanic must not leave that tab selected.
    if (this._pickTab === "unique" && !plain(sel?.mechanic).length) this._pickTab = "overview";

    for (const row of p.querySelectorAll(".lu-pickrow")) {
      row.classList.toggle("on", row.dataset.key === this._pickSel);
    }
    for (const t of p.querySelectorAll(".lu-picktabs [data-act='picktab']")) {
      t.classList.toggle("on", t.dataset.tab === this._pickTab);
      if (t.dataset.tab === "unique") t.disabled = !plain(sel?.mechanic).length;
    }
    const wrap = p.querySelector(".lu-previewwrap");
    if (wrap) {
      wrap.innerHTML = this._previewWrap(sel, atLimit);
      // Only the Overview is a "class page" — the Skill and Unique tabs are
      // reference material you flip to, and re-animating them would put a
      // 700ms wait in front of text you are trying to read.
      if (intro && this._pickTab === "overview") {
        previewIntro(wrap.querySelector(".lu-pvartimg"), wrap.querySelector(".lu-pvtext"));
      }
    }

    if (chase) p.querySelector(".lu-pickrow.on")?.scrollIntoView({ block: "nearest" });
    this._updateCursor();
  },

  _pickPreview(c, atLimit) {
    if (!c) return `<div class="lu-empty">No classes left to start.</div>`;

    if (this._pickTab === "unique") {
      return `<div class="lu-pvhead"><b>${esc(c.name)}</b><span>Unique Mechanic</span></div>
        <div class="lu-pvscroll">${describe(c.mechanic, { clamp: false })}</div>`;
    }

    if (this._pickTab === "skill") {
      // Facets stay a visible sub-tab even with none authored — disabled says
      // "this class has none", a missing tab says nothing at all.
      const hasFacets = c.facets.length > 0;
      const sub = (this._pickSub === "facet" && hasFacets) ? "facet" : "skill";

      const rows = (sub === "facet" ? c.facets : c.skills).map((k) => `
        <div class="lu-pvrow">
          <img src="${esc(k.img)}" alt="">
          <div class="t">
            <span class="lu-pvtitle">
              <b>${esc(k.name)}</b>
              <span class="lu-gap"></span>
              ${k.cost ? `<span class="lu-tag">${esc(k.cost)}</span>` : ""}
              ${sub === "skill" ? `<span class="lu-maxlv" title="Maximum Skill Level">◆${k.maxLevel}</span>` : ""}
            </span>
            ${describe(k.description)}
          </div>
        </div>`).join("");

      const free = [
        c.free?.martialMelee && "martial melee", c.free?.martialRanged && "martial ranged",
        c.free?.martialArmor && "martial armor", c.free?.martialShield && "martial shields",
        c.free?.ritual && "rituals", c.free?.project && "projects",
      ].filter(Boolean);

      return `<div class="lu-pvhead"><b>${esc(c.name)}</b>
          <span>${c.skills.length} skills · ${c.facets.length} facets</span></div>
        <div class="lu-pvfree">
          <b>Free benefit:</b> ${esc(c.benefit ? (LEVELUP.BENEFIT_LABEL[c.benefit] ?? c.benefit) : "you choose HP / MP / IP")}
          ${free.length ? ` · equips ${esc(free.join(", "))}` : ""}
        </div>
        <div class="lu-subtabs">
          <button class="lu-subtab ${sub === "skill" ? "on" : ""}" data-act="picksub" data-sub="skill">Skills</button>
          <button class="lu-subtab ${sub === "facet" ? "on" : ""}" data-act="picksub" data-sub="facet"
            ${hasFacets ? "" : "disabled"} title="${hasFacets ? "" : "This class has no Facets"}">Facets</button>
        </div>
        <div class="lu-pvscroll">${rows || `<div class="lu-empty">Nothing authored for this class.</div>`}</div>`;
    }

    // Overview — the art IS the page. Everything else floats over it, which is
    // why each overlay carries its own glow/stroke rather than a flat colour.
    const meta = CLASS_META_DEFAULT;
    const stars = Array.from({ length: meta.difficultyMax }, (_, i) =>
      `<i class="fa-solid fa-star ${i < meta.difficulty ? "on" : ""}"></i>`).join("");

    // Art and text are separate layers so the entrance can bring the portrait
    // in first and the prose in after it — they cannot animate apart while the
    // text sits inside the element carrying the image.
    return `<div class="lu-pvart">
        <div class="lu-pvartimg" style="background-image:url('${esc(c.img)}')"></div>
        <div class="lu-pvtext">
          <div class="lu-pvname">${esc(c.name)}</div>
          ${c.also ? `<div class="lu-pvalso"><i>Also known as</i> ${esc(c.also)}</div>` : ""}
          ${plain(c.flavor).length ? `<div class="lu-pvflavor lu-rt">${renderDescription(c.flavor).bodyHtml}</div>` : ""}
          ${plain(c.lore).length ? `<div class="lu-pvlore">${describe(c.lore, { clamp: false })}</div>` : ""}
          <div class="lu-pvmeta">
            <div><span>Difficulty:</span> <span class="lu-stars">${stars}</span></div>
            <div><span>Role:</span> ${meta.roles.map((r) => `<span class="lu-role">${esc(r)}</span>`).join("")}</div>
          </div>
        </div>
      </div>`;
  },

  // ── interaction ─────────────────────────────────────────────────────────

  async _onClick(ev) {
    const btn = ev.target.closest("[data-act]");
    if (!btn || this._busy) return;
    const act = btn.dataset.act;

    if (act === "close") return this.requestClose("x");
    // ── unsaved-changes warning ──
    if (act === "leavestay") { sfx("deselect"); this._leave = null; return this.render(); }
    if (act === "leavediscard") { this._leave = null; return this.close(); }
    if (act === "leaveapply") {
      this._leave = null;
      await this._commit();
      // only once everything went through; a refusal stays open with the batch and the reason (the warning toast)
      if (!this._pending.length && this.isOpen) setTimeout(() => this.close(), 450);
      return;
    }
    if (act === "tab") {
      if (btn.dataset.tab === this._tab) return;
      sfx("tab");
      this._tab = btn.dataset.tab;
      this._pinned = null; this._hover = null;   // details belong to the old list
      return this._swapList();
    }
    if (act === "pin" || act === "unpin") {
      const u = act === "unpin" ? null : btn.dataset.detail;
      const next = (act === "pin" && this._pinned === u) ? null : u;   // click again to release
      // Selecting and deselecting are different actions and get different
      // cues — decided from the RESULT, since clicking a pinned row unpins it.
      sfx(next ? "toggle" : "deselect");
      this._pinned = next;
      // Repaint in place rather than re-rendering: pinning changes one border
      // and one panel, and a full rebuild would drop the reader back to the
      // top of the list they were half-way down.
      for (const row of this._root.querySelectorAll(".lu-row")) {
        row.classList.toggle("pinned", row.dataset.detail === this._pinned);
      }
      this._paintDetail();
      return;
    }
    if (act === "toggledetail") {
      sfx("toggle");
      this._detailMode = !this._detailMode;
      return this._swapList();
    }
    if (act === "togglereset") {
      sfx("toggle");
      this._resetMode = !this._resetMode;
      return this.render();
    }
    // Opening/closing the browser toggles what covers the main window, so those
    // need a full render. Everything WITHIN the browser repaints only the
    // overlay — cheap, and it keeps the window behind untouched.
    if (act === "openpicker") { sfx("open"); this._pickerOpen = true; return this.render(); }
    if (act === "closepicker") { sfx("deselect"); this._pickerOpen = false; return this.render(); }
    if (act === "picktab") { sfx("tab"); this._pickTab = btn.dataset.tab; return this._paintPreview(); }
    if (act === "picksub") { sfx("toggle"); this._pickSub = btn.dataset.sub; return this._paintPreview(); }
    if (act === "pickselect") {
      if (this._pickSel === btn.dataset.key) return;
      sfx("classPage");
      this._pickSel = btn.dataset.key;
      return this._paintPreview({ intro: true });
    }
    if (act === "pick") {
      const key = btn.dataset.key;
      // Starting a class that lets you choose its bonus asks NOW, before the
      // class is anywhere near the rail. The old flow added the class first and
      // then ambushed you during the first skill purchase, which read as an
      // unrelated interruption rather than part of starting the class.
      const s0 = this._readState();
      const cls0 = s0?.classes?.find((c) => c.key === key);
      if (cls0 && !cls0.taken && !cls0.benefit && !this._benefitChoice.has(key)) {
        sfx("open");
        this._benefit = { classKey: key, className: cls0.name, current: null, then: "start" };
        return this.render();
      }

      const changed = this._selected !== key;
      // Changing class re-frames the whole window, so it gets the heavier
      // window-open cue rather than the lighter tab blip.
      if (changed) sfx("open");
      this._selected = key;
      this._pickerOpen = false;   // choosing from the browser returns to the main pane
      return changed ? this._swapList() : this.render();
    }

    // ── benefit window ────────────────────────────────────────────────────
    if (act === "benefitedit") {
      const s0 = this._readState();
      const cls0 = s0?.classes?.find((c) => c.key === btn.dataset.key);
      if (!this._benefitEditable(cls0)) return;
      sfx("open");
      this._benefit = {
        classKey: cls0.key, className: cls0.name,
        current: this._benefitChoice.get(cls0.key) ?? null,
        then: "stay",
      };
      return this.render();
    }
    if (act === "benefitpick") {
      const b = this._benefit;
      if (!b) return;
      this._benefit = null;
      this._benefitChoice.set(b.classKey, btn.dataset.benefit);
      sfx("stageUp");
      // Starting the class continues into the browser's own selection; editing
      // an existing choice simply returns to where it was opened from.
      if (b.then === "start") {
        this._selected = b.classKey;
        this._pickerOpen = false;
        return this._swapList();
      }
      return this.render();
    }
    if (act === "benefitback") {
      // No dismissal: backing out of a first choice leaves the class unstarted,
      // which is the only coherent alternative to answering.
      sfx("deselect");
      this._benefit = null;
      return this.render();
    }

    // Staging — no writes. A spend and a refund of the same skill annihilate,
    // so clicking + then − leaves nothing queued rather than two no-ops that
    // would both hit the actor on Confirm.
    if (act === "spend" || act === "refund") {
      // Cue the button that was pressed, including when it cancels an opposing
      // staged op — the sound should follow the click, not the net result.
      sfx(act === "spend" ? "stageUp" : "stageDown");
      const opposite = act === "spend" ? "refund" : "spend";
      const i = this._pending.findIndex(
        (p) => p.op === opposite && p.skillUuid === btn.dataset.uuid && p.classKey === btn.dataset.key
      );
      if (i >= 0) { this._pending.splice(i, 1); return this.render(); }

      // Skills that award Facets ask which, at stage time rather than during
      // Confirm — a batch that stops to ask questions halfway through is worse
      // than one that asked up front. The picker stages the operation itself.
      if (this._openFacetPicker(act, btn.dataset.key, btn.dataset.uuid)) return;
      // Skills that ask for a choice each level (Bane Oils' species) — same
      // overlay, same rule: asked up front, staged with the level.
      if (this._openChoicePicker(act, btn.dataset.key, btn.dataset.uuid)) return;

      this._pending.push({ op: act, classKey: btn.dataset.key, skillUuid: btn.dataset.uuid });
      // Spell Mimic down a level with a full book: the player picks the spells to put aside (user 12-03)
      if (act === "refund" && this._openAsidePicker(this._pending.length - 1, { fresh: true })) return;
      return this.render();
    }

    // ── Facet swap ────────────────────────────────────────────────────────
    if (act === "swap") {
      if (this._openSwap(btn.dataset.kind, btn.dataset.key, btn.dataset.uuid)) { sfx("stageUp"); this.render(); }
      return;
    }
    if (act === "unswap") {
      sfx("stageDown");
      const i = Number(btn.dataset.idx);
      if (this._pending[i]?.op === "swap") this._pending.splice(i, 1);
      return this.render();
    }
    if (this._facet?.mode === "swap" && ["facettoggle", "facetback", "facetcancel", "facetok"].includes(act)) {
      const f = this._facet;
      if (act === "facettoggle") {
        sfx("cursor");
        // one pick fills it, so it moves straight on
        if (f.stage === "pickout") { f.out = f.outPool.find((x) => x.uuid === btn.dataset.uuid) ?? null; if (f.out) f.stage = "pick"; }
        else { f.sel = this._swapInPool(f).find((x) => x.uuid === btn.dataset.uuid) ?? null; if (f.sel) f.stage = "confirm"; }
      } else if (act === "facetback") {
        sfx("deselect");
        if (f.stage === "confirm") { f.stage = "pick"; f.sel = null; }
        else if (f.stage === "pick" && f.fromStart) { f.stage = "pickout"; f.out = null; }
      } else if (act === "facetcancel") {
        sfx("deselect");
        this._facet = null;
      } else if (f.out && f.sel) {
        sfx("stageUp");
        this._facet = null;
        this._pending.push(f.kind === "choice"
          ? { op: "swap", kind: "choice", skillKey: f.skillKey, skillUuid: f.skillUuid, name: f.skillName,
              outKey: f.out.key, outName: f.out.name, outImg: f.out.img, inKey: f.sel.key, inName: f.sel.name, inImg: f.sel.img }
          : { op: "swap", kind: "facet", classKey: f.out.classKey, heroicGrant: f.heroicGrant ?? null,
              outKey: f.out.key, outUuid: f.out.uuid, outName: f.out.name.replace(/^.* · /, ""), outImg: f.out.img,
              inUuid: f.sel.uuid, inName: f.sel.name, inImg: f.sel.img });
      }
      return this.render();
    }

    // ── facet picker ──────────────────────────────────────────────────────
    if (act === "facettoggle") {
      const f = this._facet;
      if (!f) return;
      const u = btn.dataset.uuid;
      if (f.mode === "aside") {
        // slots, not spells: an Ultimate spell takes two. Re-click deselects; full = the oldest pick drops out.
        const at = f.selected.indexOf(u);
        if (at >= 0) f.selected.splice(at, 1);
        else {
          f.selected.push(u);
          while (f.selected.length > 1 && this._asideSlots(f, f.selected.slice(1)) >= f.need) f.selected.shift();
        }
        if (this._asideSlots(f, f.selected) >= f.need) f.stage = "confirm";
        return this.render();
      }
      if (f.groups) {
        const gOf = (k) => f.pool.find((p) => p.uuid === k)?.group ?? "";
        const g = f.groups.find((x) => x.id === gOf(u));
        const at = f.selected.indexOf(u);
        if (at >= 0) f.selected.splice(at, 1);
        else if (g) {
          const mine = f.selected.filter((k) => gOf(k) === g.id);
          if (mine.length >= g.need) f.selected.splice(f.selected.indexOf(mine[0]), 1);
          f.selected.push(u);
        }
        if (f.groups.every((x) => f.selected.filter((k) => gOf(k) === x.id).length === x.need)) f.stage = "confirm";
        return this.render();
      }
      const at = f.selected.indexOf(u);
      // one list only (Extra Spells): a spell from another list starts the choice over
      if (at < 0 && f.sameList) { const list = f.pool.find((p) => p.uuid === u)?.list; if (f.selected.some((s) => f.pool.find((p) => p.uuid === s)?.list !== list)) f.selected = []; }
      if (at >= 0) f.selected.splice(at, 1);           // re-click deselects
      else if (f.selected.length < f.need) f.selected.push(u);
      else { f.selected.shift(); f.selected.push(u); } // full: oldest drops out
      // Advance only once the player has nothing left to decide.
      if (f.selected.length === f.need) f.stage = "confirm";
      return this.render();
    }
    if (act === "facetback") {
      // Back clears the selection and starts the choice over, rather than
      // returning to a full basket the player has already second-guessed.
      this._facet.selected = [];
      this._facet.stage = "pick";
      return this.render();
    }
    if (act === "facetcancel" && this._facet?.mode === "aside") {
      // No answer, no level change: the refund or unlearn that asked is taken back off the batch.
      const f = this._facet;
      this._facet = null;
      if (f.fresh && f.editIndex >= 0) this._pending.splice(f.editIndex, 1);
      return this.render();
    }
    if (act === "facetcancel") {
      // A Facet grant cannot be left unresolved: either the player chooses, or
      // the level is not taken at all. Half-taking it — a level with the grant
      // skipped — is precisely the drift the picker exists to prevent.
      // Editing is different: a complete choice already exists, so backing out
      // simply keeps it.
      this._facet = null;
      return this.render();
    }
    if (act === "facetok") {
      const f = this._facet;
      this._facet = null;
      if (f?.mode === "aside") {
        if (this._pending[f.editIndex]) this._pending[f.editIndex].asideKeys = [...f.selected];
        return this.render();
      }
      if (f?.mode === "choice") {
        if (f.editIndex >= 0) this._pending[f.editIndex].choiceKeys = f.selected;
        else if (f.act === "heroic") this._pending.push({ op: "heroic", skillUuid: f.skillUuid, name: f.skillName, choiceKeys: f.selected });
        else if (f.act === "choose") this._pending.push({
          op: "choose", skillKey: f.skillKey, skillUuid: f.skillUuid, name: f.skillName, choiceKeys: f.selected,
        });
        else this._pending.push({
          op: f.act, classKey: f.classKey, skillUuid: f.skillUuid, choiceKeys: f.selected,
        });
      } else if (f?.act === "heroic") {
        if (f.editIndex >= 0) this._pending[f.editIndex].facetUuids = f.selected;
        else this._pending.push({ op: "heroic", skillUuid: f.skillUuid, name: f.skillName, facetUuids: f.selected });
      } else if (f) {
        if (f.editIndex >= 0) this._pending[f.editIndex].facetUuids = f.selected;
        else this._pending.push({
          op: f.act, classKey: f.classKey, skillUuid: f.skillUuid, facetUuids: f.selected,
        });
      }
      return this.render();
    }
    if (act === "facetedit") {
      const idx = Number(btn.dataset.idx);
      const p = this._pending[idx];
      if (p?.asideKeys?.length) this._openAsidePicker(idx);
      else if (p?.op === "heroic" && p.choiceKeys?.length) this._openChoicePicker("heroic", null, p.skillUuid, idx);
      else if (p?.op === "heroic") this._openHeroicSpellPicker(p.skillUuid, p.name, idx);
      else if (p?.choiceKeys?.length) this._openChoicePicker(p.op, p.classKey, p.skillUuid, idx);
      else if (p) this._openFacetPicker(p.op, p.classKey, p.skillUuid, idx);
      return;
    }

    if (act === "choose") {
      sfx("stageUp");
      this._openChoicePicker("choose", null, btn.dataset.uuid);
      return;
    }

    if (act === "heroic") {
      const i = this._pending.findIndex((p) => p.op === "heroic" && p.skillUuid === btn.dataset.uuid);
      if (i >= 0) this._pending.splice(i, 1);
      // a Heroic that teaches spells (Extra Spells) asks for them first; it is staged by the picker's Confirm
      else if (this._openHeroicSpellPicker(btn.dataset.uuid, btn.dataset.name)) return;
      // a Heroic that asks a choice with each take (Chimeric Mastery: two Species)
      else if (this._openChoicePicker("heroic", null, btn.dataset.uuid)) return;
      else this._pending.push({ op: "heroic", skillUuid: btn.dataset.uuid, name: btn.dataset.name });
      return this.render();
    }

    if (act === "unlearn") {
      sfx("stageDown");
      const i = this._pending.findIndex((p) => p.op === "unlearn" && p.skillKey === btn.dataset.key);
      if (i >= 0) this._pending.splice(i, 1);
      else {
        this._pending.push({ op: "unlearn", skillKey: btn.dataset.key, name: btn.dataset.name });
        if (this._openAsidePicker(this._pending.length - 1, { fresh: true })) return;
      }
      return this.render();
    }

    if (act === "cancel") {
      // Discard throws away the batch, and with it the benefit choices that
      // only existed to serve it.
      this._pending = [];
      this._benefit = null;
      this._benefitChoice.clear();
      return this.render();
    }
    if (act === "confirm") return this._commit();

    const A = api();
    if (!A) return;
    this._busy = true;
    btn.disabled = true;
    try {
      if (act === "heal") {
        const res = await A.healPoints(this._actorUuid);
        if (res && !res.ok) ui.notifications?.warn?.(explain(res));
      }
    } finally {
      this._busy = false;
      this.render();
    }
  },

  /**
   * Write the staged operations, in order.
   *
   * Refunds go first: they free Skill Points that later spends may rely on, and
   * they relax the three-unmastered-class limit. Staging "drop Dancer, start
   * Guardian" with only one point has to work.
   *
   * Unlearned Heroics go before even those, since a refund may be waiting on one
   * ("drop Adversity, −1 Darkblade"), and new Heroic picks go last, into the slot.
   *
   * On the first failure the rest are abandoned and left staged, so the window
   * shows exactly what did not go through. Each operation is individually
   * atomic GM-side, so a partial apply is a coherent state, not a corrupt one.
   */
  async _commit() {
    const A = api();
    if (!A || !this._pending.length) return;

    const ordered = [
      ...this._pending.filter((p) => p.op === "unlearn"),
      ...this._pending.filter((p) => p.op === "refund"),
      ...this._pending.filter((p) => p.op === "swap"),
      ...this._pending.filter((p) => p.op === "spend"),
      ...this._pending.filter((p) => p.op === "choose"),
      ...this._pending.filter((p) => p.op === "heroic"),
    ];

    this._applying = true;   // suppress re-render while the books are unbalanced
    this._busy = true;
    let mastered = false;
    const gained = [], lost = [];   // skill uuids, for the celebration afterwards

    try {
      for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        let res;
        if (p.op === "unlearn") {
          res = await A.unlearnHeroic({ actorUuid: this._actorUuid, skillKey: p.skillKey, ...(p.asideKeys?.length ? { asideKeys: p.asideKeys } : {}) });
        } else if (p.op === "refund") {
          res = await A.refundPoint({
            actorUuid: this._actorUuid, classKey: p.classKey, skillUuid: p.skillUuid,
            facetUuids: p.facetUuids, choiceKeys: p.choiceKeys, ...(p.asideKeys?.length ? { asideKeys: p.asideKeys } : {}),
          });
          if (res?.ok) lost.push(p.skillUuid);
        } else if (p.op === "spend") {
          res = await A.spendPoint({
            actorUuid: this._actorUuid, classKey: p.classKey, skillUuid: p.skillUuid,
            benefit: p.benefit ?? this._benefitFor(p.classKey),
            facetUuids: p.facetUuids, choiceKeys: p.choiceKeys,
          });
          if (res?.ok && res.mastered) mastered = true;
          if (res?.ok) gained.push(p.skillUuid);
        } else if (p.op === "swap") {
          res = await A.swapSkill(p.kind === "choice"
            ? { actorUuid: this._actorUuid, kind: "choice", skillKey: p.skillKey, outKey: p.outKey, inKey: p.inKey }
            : { actorUuid: this._actorUuid, kind: "facet", classKey: p.classKey, outKey: p.outKey, inUuid: p.inUuid });
          if (res?.ok && p.kind === "choice") gained.push(p.skillUuid);
          else if (res?.ok) { gained.push(p.inUuid); lost.push(p.outUuid); }
        } else if (p.op === "choose") {
          res = await A.chooseOptions({ actorUuid: this._actorUuid, skillKey: p.skillKey, choiceKeys: p.choiceKeys });
          if (res?.ok) gained.push(p.skillUuid);
        } else {
          res = await A.pickHeroic({ actorUuid: this._actorUuid, skillUuid: p.skillUuid,
            ...(p.facetUuids?.length ? { facetUuids: p.facetUuids } : {}),
            ...(p.choiceKeys?.length ? { choiceKeys: p.choiceKeys } : {}) });
        }

        if (!res?.ok) {
          this._pending = ordered.slice(i);   // keep what didn't apply
          ui.notifications?.warn?.(explain(res));
          return;
        }
      }
      this._pending = [];
      // Written: each benefit now lives on its class row, where it is fixed.
      this._benefitChoice.clear();
      if (mastered) ui.notifications?.info?.("Class mastered — a Heroic Skill slot is open.");
    } catch (e) {
      console.error(LEVELUP.TAG, e);
      ui.notifications?.error?.("Level-up failed — see console.");
    } finally {
      this._applying = false;
      this._busy = false;
      this.render();
      this._celebrate(gained, lost);
    }
  },

  /**
   * The payoff. Bursts on every row that moved, and one cue for the batch.
   *
   * A batch can both spend and refund — trading a level from one skill into
   * another — and playing both cues over each other sounds like a mistake. The
   * gain wins: it is the outcome the player was after.
   */
  _celebrate(gained, lost) {
    if (!this.isOpen) return;
    // Wait a frame so the re-rendered rows have their final positions; the
    // particles are placed against the viewport and would otherwise aim at
    // where a row used to be.
    requestAnimationFrame(() => {
      const find = (uuid) => this._root?.querySelector(`.lu-row[data-detail="${CSS.escape(uuid)}"]`);
      for (const u of gained) burst(find(u), { kind: "up" });
      for (const u of lost) burst(find(u), { kind: "down" });
      if (gained.length) sfx("levelUp");
      else if (lost.length) sfx("levelDown");
    });
  },

  /**
   * Open the Facet picker for a spend/refund, or to edit an already-staged
   * choice. Returns false when the skill grants no Facets, so the caller stages
   * the operation immediately as normal.
   *
   * `editIndex` points at an entry in `_pending` whose choice is being revised;
   * otherwise the picker stages a NEW operation on confirm.
   */
  /**
   * Extra Spells (LEVELUP.HEROIC_SPELL_GRANTS): pick the Heroic's spells, all from ONE list, in the Facet overlay. The pool
   * is every spell of the lists the character does not hold, named "<list> · <spell>"; picking from another list starts
   * the choice over. Returns false for a Heroic that grants no spells (the caller stages it as before).
   */
  _openHeroicSpellPicker(skillUuid, name, editIndex = -1) {
    const key = String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const g = LEVELUP.HEROIC_SPELL_GRANTS?.[key];
    if (!g) return false;
    const s = this._readState();
    const pool = [];
    for (const n of g.fromClasses) {
      const cls = s?.classes?.find((c) => c.name === n);
      const swapIns = new Set(this._pending.filter((p) => p.op === "swap" && p.kind === "facet").map((p) => p.inUuid));
      for (const f of cls?.facets ?? []) if (!f.held && !swapIns.has(f.uuid)) pool.push({ uuid: f.uuid, name: `${cls.name} · ${f.name}`, cost: f.cost, description: f.description, img: f.img, list: cls.key });
    }
    if (pool.length < g.count) return false;
    this._facet = {
      act: "heroic", classKey: null, skillUuid, editIndex,
      className: null, skillName: name, noun: "spell", sameList: !!g.sameClass,
      need: g.count, pool,
      selected: editIndex >= 0 ? [...(this._pending[editIndex].facetUuids ?? [])] : [],
      stage: "pick",
    };
    this.render();
    return true;
  },

  _openFacetPicker(act, classKey, skillUuid, editIndex = -1) {
    const s = this._readState();
    const cls = s?.classes?.find((c) => c.key === classKey);
    const skill = cls?.skills?.find((k) => k.uuid === skillUuid);
    if (!cls || !skill || !skill.facetGrant) return false;

    // Facets spoken for by OTHER staged operations are unavailable, so taking
    // Dance twice in one batch cannot offer the same dance both times. The
    // entry being edited is excluded from that set — its own picks stay
    // selectable.
    const spoken = new Set([
      ...this._pending
        .filter((p, i) => i !== editIndex && p.op === act)
        .flatMap((p) => p.facetUuids ?? []),
      // staged Facet swaps: what comes in is taken, what goes out is already leaving
      ...this._pending.filter((p) => p.op === "swap" && p.kind === "facet").map((p) => (act === "spend" ? p.inUuid : p.outUuid)),
    ]);
    let pool = cls.facets.filter((f) =>
      (act === "spend" ? !f.held : f.held) && !spoken.has(f.uuid)
    );
    // Tiered facets (Hunter traps, decision hn-facet): a new level teaches only the tier it opens (level 2 → the three
    // tier-2 traps), and a level given back returns that level's tier. Staged levels of the same skill count.
    if (pool.some((f) => Number(f.tier) > 0)) {
      const before = this._pending.filter((p, i) => (editIndex < 0 || i < editIndex) && i !== editIndex && p.op === act && p.skillUuid === skillUuid).length;
      const tier = act === "spend" ? (Number(skill.level) || 0) + 1 + before : (Number(skill.level) || 0) - before;
      const tiered = pool.filter((f) => Number(f.tier) === tier);
      if (tiered.length || act === "spend") pool = tiered;
    }
    if (!pool.length) return false;

    // Same count both ways: a level gives back everything it granted.
    const need = Math.min(skill.facetGrant, pool.length);
    this._facet = {
      act, classKey, skillUuid, editIndex,
      className: cls.name, skillName: skill.name,
      need,
      pool: pool.map((f) => ({
        uuid: f.uuid, name: f.name, cost: f.cost, description: f.description, img: f.img,
      })),
      selected: editIndex >= 0 ? [...(this._pending[editIndex].facetUuids ?? [])] : [],
      // Auto-advance to the confirmation only ever fires from a toggle, so
      // opening the editor on an already-complete choice stays on the picker.
      stage: "pick",
    };
    this.render();
    return true;
  },

  /**
   * Open the per-level choice picker (levelup-choices.js) for a spend, a refund,
   * a catch-up ("choose"), or to edit a staged choice. Reuses the Facet overlay
   * and its `_facet` state, with `mode: "choice"`; a pool entry's `uuid` is the
   * choice key. Returns false when there is nothing to ask, so a plain level is
   * staged as normal.
   */
  /** The skill key a staged refund points at (its class row's skill), or the unlearn's own key. */
  _pendingSkillKey(p) {
    if (p?.skillKey) return p.skillKey;
    const s = this._readState();
    for (const c of s?.classes ?? []) {
      if (p?.classKey && c.key !== p.classKey) continue;
      const hit = c.skills.find((k) => k.uuid === p?.skillUuid);
      if (hit) return hit.key;
    }
    return null;
  },

  _asideSlots(f, keys) { return keys.reduce((n, k) => n + (f.pool.find((p) => p.uuid === k)?.slots ?? 1), 0); },

  /**
   * Spell Mimic: a staged refund (or a Chimeric Mastery take given back) that leaves fewer slots than the learned spells
   * fill asks which spells go aside; they come back when there is room again (user 12-03: the player picks). Counts every
   * Spell Mimic / Mastery change staged up to and including this one. Spells whose Species the change locks go aside on
   * their own and are listed.
   * @returns {boolean} the picker opened
   */
  _openAsidePicker(index, { fresh = false } = {}) {
    const op = this._pending[index];
    const key = this._pendingSkillKey(op);
    if (key !== "spellmimic" && key !== "chimericmastery") return false;
    const actor = fromUuidSync?.(this._actorUuid);
    if (!actor) return false;
    const upTo = this._pending.slice(0, index + 1);
    const mimicRefunds = upTo.filter((p) => p.op === "refund" && this._pendingSkillKey(p) === "spellmimic").length;
    const masteryUnlearns = upTo.filter((p) => p.op === "unlearn" && p.skillKey === "chimericmastery").length;
    let need = null;
    try { need = asideNeeded(actor, { mimicRefunds, masteryUnlearns }); } catch (e) { console.warn(LEVELUP.TAG, "aside check threw", e); }
    if (!need) return false;
    const earlier = upTo.slice(0, -1).flatMap((p) => p.asideKeys ?? []);
    const keep = (op.asideKeys?.length ? op.asideKeys : earlier).filter((k) => need.pool.some((p) => p.key === k));
    this._facet = {
      mode: "aside", act: op.op, editIndex: index, fresh,
      skillName: key === "spellmimic" ? "Spell Mimic" : "Chimeric Mastery", noun: "spell",
      need: need.over, cap: need.cap, locked: need.locked,
      pool: need.pool.map((p) => ({ uuid: p.key, name: p.name, img: p.img, slots: p.slots,
        cost: [p.tier, p.slots > 1 ? `${p.slots} slots` : ""].filter(Boolean).join(" · "),
        description: p.creature ? `Learned from ${p.creature}.` : "" })),
      selected: keep,
      stage: "pick",
    };
    this.render();
    return true;
  },

  _openChoicePicker(act, classKey, skillUuid, editIndex = -1) {
    const s = this._readState();
    let cls = null, sk = null;
    for (const c of s?.classes ?? []) {
      if (classKey && c.key !== classKey) continue;
      const hit = c.skills.find((k) => k.uuid === skillUuid);
      if (hit) { cls = c; sk = hit; break; }
    }
    // Heroics (Chimeric Mastery's Species): a take ("heroic", from the offer) or a held one's catch-up ("choose")
    if (!sk && act === "heroic") {
      const o = (s?.heroic?.available ?? []).find((h) => h.skill.uuid === skillUuid);
      if (o) { cls = { key: null, name: "" }; sk = { key: o.skill.key, name: o.skill.name, level: o.heldLevel ?? 0, choice: o.choice }; }
    }
    if (!sk && act === "choose") {
      const h = (s?.heroic?.owned ?? []).find((x) => x.uuid === skillUuid);
      if (h) { cls = { key: null, name: h.from }; sk = { key: h.key, name: h.name, level: h.level, choice: h.choice }; }
    }
    const ch = sk?.choice;
    if (!cls || !ch) return false;

    // Where this skill stands once the OTHER staged operations land.
    const others = this._pending.filter((p, i) => i !== editIndex && p.skillUuid === skillUuid);
    const levelNow = sk.level
      + others.filter((p) => p.op === "spend").length
      - others.filter((p) => p.op === "refund").length;
    const pickedByOthers = new Set(others.filter((p) => p.op !== "refund").flatMap((p) => p.choiceKeys ?? []));
    const givenByOthers = new Set(others.filter((p) => p.op === "refund").flatMap((p) => p.choiceKeys ?? []));
    const heldNow = ch.options.filter((o) => (o.held && !givenByOthers.has(o.key)) || pickedByOthers.has(o.key));

    let pool, need;
    const reach = act === "refund" ? levelNow - 1 : act === "spend" || act === "heroic" ? levelNow + 1 : levelNow;   // "choose" settles what is owed now
    // Grouped choices (Personal Vehicle: Frame + Modules): each group counts on its own, asked in one picker.
    let groups = null;
    if (ch.groups?.length) {
      pool = []; need = 0; groups = [];
      for (const g of ch.groups) {
        const heldG = heldNow.filter((o) => o.group === g.id);
        const poolG = act === "refund" ? heldG : ch.options.filter((o) => o.group === g.id && !heldNow.includes(o));
        const needG = Math.min(poolG.length, act === "refund"
          ? Math.max(0, heldG.length - groupTarget(g, reach))
          : Math.max(0, groupTarget(g, reach) - heldG.length));
        if (!needG) continue;
        groups.push({ id: g.id, label: g.label, noun: g.noun, plural: g.plural ?? g.noun, need: needG });
        pool.push(...poolG);
        need += needG;
      }
    } else if (act === "refund") {
      pool = heldNow;
      need = Math.max(0, heldNow.length - choiceTarget(ch, reach));
    } else {
      pool = ch.options.filter((o) => !heldNow.includes(o));
      need = Math.max(0, choiceTarget(ch, reach) - heldNow.length);
    }
    need = Math.min(need, pool.length);
    if (!need) return false;

    this._facet = {
      mode: "choice", act, classKey: cls.key, skillUuid, skillKey: sk.key, editIndex,
      className: cls.name, skillName: sk.name, noun: groups ? (need === 1 ? "choice" : "choices") : ch.noun,
      need, groups,
      pool: pool.map((o) => ({ uuid: o.key, name: o.label, img: o.img, cost: groups ? (groups.find((g) => g.id === o.group)?.label ?? "") : "",
        description: o.description ?? "", group: o.group ?? "" })),
      selected: editIndex >= 0 ? [...(this._pending[editIndex].choiceKeys ?? [])] : [],
      stage: "pick",
    };
    this.render();
    return true;
  },

  /**
   * One list row: icon, name, and whatever control belongs on the right.
   *
   * Registers the row's detail so the panel below can show it, and marks the
   * row as a pin target. Nested buttons carry their own `data-act`, and
   * `closest()` finds the nearest one, so clicking + or − never pins by
   * accident.
   */
  _row({ uuid, img, name, tag, tagCls = "", right, cls = "", detail }) {
    if (detail) this._details.set(uuid, detail);
    const pinned = this._pinned === uuid;

    // Detail mode puts the effect text back on every row. Same row, same
    // controls — the description simply moves from the panel into the row, so
    // both layouts stay one code path rather than two that drift apart.
    if (this._detailMode) {
      return `<div class="lu-row wide ${cls} ${pinned ? "pinned" : ""}" data-act="pin" data-detail="${esc(uuid)}">
        <img src="${esc(img)}" alt="">
        <div class="lu-rtext">
          <span class="lu-rtitle"><b>${esc(name)}</b>
            ${tag ? `<span class="lu-tag ${tagCls}">${esc(tag)}</span>` : ""}
            ${detail?.cost ? `<span class="lu-tag">${esc(detail.cost)}</span>` : ""}</span>
          ${describe(detail?.description)}${detail?.note ?? ""}
        </div>
        ${right ?? ""}
      </div>`;
    }

    return `<div class="lu-row ${cls} ${pinned ? "pinned" : ""}" data-act="pin" data-detail="${esc(uuid)}">
      <img src="${esc(img)}" alt="">
      <b>${esc(name)}</b>
      ${tag ? `<span class="lu-tag ${tagCls}">${esc(tag)}</span>` : ""}
      <span class="lu-gap"></span>
      ${right ?? ""}
    </div>`;
  },

  _detailHTML() {
    const d = this._details.get(this._pinned ?? this._hover);
    if (!d) {
      return `<div class="lu-dempty">Hover a row for its details — click to keep it here.</div>`;
    }
    const pinned = !!this._pinned;
    return `<div class="lu-dhead">
        <img src="${esc(d.img)}" alt="">
        <b>${esc(d.name)}</b>
        ${d.cost ? `<span class="lu-tag">${esc(d.cost)}</span>` : ""}
        ${d.meta ? `<span class="lu-tag">${esc(d.meta)}</span>` : ""}
        <span class="lu-gap"></span>
        ${pinned ? `<button class="lu-btn" data-act="unpin" title="Unpin">📌</button>` : ""}
      </div>
      <div class="lu-dbody">${describe(d.description, { clamp: false })}${d.note ?? ""}</div>`;
  },

  // ── keyboard ────────────────────────────────────────────────────────────

  _installKeyboard() {
    this._onKey = (ev) => {
      if (!this.isOpen || this._busy) return;

      const all = [...KEYS.UP, ...KEYS.DOWN, ...KEYS.LEFT, ...KEYS.RIGHT,
                   ...KEYS.CONFIRM, ...KEYS.CANCEL, ...KEYS.TAB_NEXT, ...KEYS.TAB_PREV];
      if (!all.includes(ev.key)) return;
      // Swallow while the window owns the screen, so arrows don't also pan the
      // canvas and Tab doesn't walk Foundry's own focus ring.
      ev.preventDefault();
      ev.stopPropagation();

      // A layered picker gets the keys first — it is the question in front of
      // the player, and the list behind it is not what they are answering.
      // The benefit window is the outermost of those, so it is asked first.
      // The unsaved-changes warning sits above even that: Esc and Enter both mean Keep editing.
      if (this._leave) {
        if (keyMatch(ev, KEYS.CANCEL) || keyMatch(ev, KEYS.CONFIRM)) {
          sfx("deselect");
          this._leave = null;
          this.render();
        }
        return;
      }
      if (this._benefit) {
        if (keyMatch(ev, KEYS.CANCEL)) {
          sfx("deselect");
          this._benefit = null;   // same as its Back: the class stays unstarted
          this.render();
        }
        return;
      }
      if (this._facet) {
        if (keyMatch(ev, KEYS.CANCEL)) {
          sfx("deselect");
          this._facet = null;   // same as its Cancel: stage nothing
          this.render();
        }
        return;
      }
      if (this._pickerOpen) return void this._pickerKey(ev);

      if (keyMatch(ev, KEYS.CANCEL)) return void this.requestClose("esc");
      if (keyMatch(ev, KEYS.TAB_NEXT)) return void this._cycleTab(1);
      if (keyMatch(ev, KEYS.TAB_PREV)) return void this._cycleTab(-1);
      if (keyMatch(ev, KEYS.CONFIRM)) return void this._activate();

      const dy = keyMatch(ev, KEYS.DOWN) ? 1 : keyMatch(ev, KEYS.UP) ? -1 : 0;
      const dx = keyMatch(ev, KEYS.RIGHT) ? 1 : keyMatch(ev, KEYS.LEFT) ? -1 : 0;
      this._move(dx, dy);
    };
    window.addEventListener("keydown", this._onKey, true);
  },

  /**
   * Keyboard inside the class browser. Same vocabulary as the main window:
   * arrows move, Z commits, X backs out, Q/E cycle the preview tabs.
   *
   * The class list is the only navigable column, so up/down walk it and the
   * preview follows — the preview is a consequence of the selection, never a
   * separate place to be.
   */
  _pickerKey(ev) {
    if (keyMatch(ev, KEYS.CANCEL)) {
      sfx("deselect");
      this._pickerOpen = false;
      return this.render();
    }
    if (keyMatch(ev, KEYS.CONFIRM)) {
      const go = this._root?.querySelector(".lu-pvgo:not([disabled])");
      if (go) go.click();
      return;
    }

    // Q/E and left/right both cycle the preview tabs; a disabled Unique tab is
    // skipped rather than landed on.
    const tabs = ["overview", "skill", "unique"];
    const usable = tabs.filter((t) => !this._root?.querySelector(`[data-act="picktab"][data-tab="${t}"][disabled]`));
    const cycle = (dir) => {
      const i = usable.indexOf(this._pickTab);
      const next = usable[(Math.max(0, i) + dir + usable.length) % usable.length];
      if (next === this._pickTab) return;
      sfx("tab"); this._pickTab = next; this._paintPreview();
    };
    if (keyMatch(ev, KEYS.TAB_NEXT) || keyMatch(ev, KEYS.RIGHT)) return cycle(1);
    if (keyMatch(ev, KEYS.TAB_PREV) || keyMatch(ev, KEYS.LEFT)) return cycle(-1);

    const dy = keyMatch(ev, KEYS.DOWN) ? 1 : keyMatch(ev, KEYS.UP) ? -1 : 0;
    if (!dy) return;
    const rows = Array.from(this._root?.querySelectorAll(".lu-pickrow") ?? []);
    const at = rows.findIndex((r) => r.dataset.key === this._pickSel);
    const next = rows[Math.max(0, Math.min(rows.length - 1, (at < 0 ? 0 : at) + dy))];
    if (!next || next.dataset.key === this._pickSel) return;   // silent at the ends
    sfx("classPage");
    this._pickSel = next.dataset.key;
    this._paintPreview({ chase: true, intro: true });
  },

  _cycleTab(dir) {
    const tabs = ["skill", "facet", "heroic"];
    const i = (tabs.indexOf(this._tab) + dir + tabs.length) % tabs.length;
    sfx("tab");
    this._tab = tabs[i];
    this._pinned = null; this._rowIdx = 0;
    this._swapList();
  },

  _rows() { return Array.from(this._root?.querySelectorAll(".lu-main .lu-row") ?? []); },
  _railBtns() { return Array.from(this._root?.querySelectorAll(".lu-rail [data-act]") ?? []); },
  _footBtns() { return Array.from(this._root?.querySelectorAll(".lu-foot [data-act]") ?? []); },
  // Header controls, in reading order: the two mode switches then the tabs.
  // Close is deliberately excluded — X already closes, and putting it one
  // arrow-press past the Heroic tab invites losing a staged batch by accident.
  _headBtns() {
    return Array.from(this._root?.querySelectorAll(".lu-switches [data-act], .lu-tabs [data-act]") ?? []);
  },

  _move(dx, dy) {
    const clamp = (n, len) => (len ? Math.max(0, Math.min(len - 1, n)) : 0);
    const before = this._focusEl();

    if (this._zone === "head") {
      if (dx) this._headIdx = clamp(this._headIdx + dx, this._headBtns().length);
      // Down from the header goes to the list, or the rail if there is no list.
      if (dy > 0) this._zone = this._rows().length ? "list" : "rail";
    } else if (dx < 0 && this._zone === "list") {
      this._zone = "rail";
    } else if (dx > 0 && this._zone === "rail") {
      this._zone = "list";
    } else if (this._zone === "rail") {
      // Up off the top of the rail reaches the switches and tabs.
      if (dy < 0 && this._railIdx === 0) this._zone = "head";
      else this._railIdx = clamp(this._railIdx + dy, this._railBtns().length);
    } else if (this._zone === "foot") {
      if (dx) this._footIdx = clamp(this._footIdx + dx, this._footBtns().length);
      if (dy < 0) this._zone = "list";
    } else {
      const rows = this._rows();
      const next = this._rowIdx + dy;
      // Up off the top reaches the header; down off the bottom lands on
      // Confirm when a batch is waiting, which is where the player is heading.
      if (next < 0) this._zone = "head";
      else if (next >= rows.length && this._footBtns().length) this._zone = "foot";
      else this._rowIdx = clamp(next, rows.length);
    }

    // Silence at the edges. Holding an arrow against the end of a list used to
    // fire the cursor cue on every repeat while nothing moved.
    this._focusChanged(this._focusEl() !== before);
  },

  /**
   * Move keyboard focus to whatever the pointer is over, so the feather tracks
   * the mouse and the two input methods never disagree about "here".
   *
   * A row wins over the buttons inside it: hovering its + still means the row
   * is the thing selected, which is what Z would act on anyway.
   */
  _syncFocusToPointer(target) {
    if (!target?.closest || this._facet) return;

    // Inside the class browser the feather tracks its own controls, so it
    // never sits over the main window the browser is covering.
    if (this._pickerOpen) {
      const el = target.closest(".lu-pickrow, .lu-picktabs [data-act], .lu-subtab, .lu-pvgo, [data-act='closepicker']");
      if (el) { this._pickFocusEl = el; this._updateCursor(); }
      return;
    }
    this._pickFocusEl = null;

    const row = target.closest(".lu-main .lu-row");
    if (row) {
      const i = this._rows().indexOf(row);
      if (i < 0) return;
      this._zone = "list"; this._rowIdx = i;
      return this._focusChanged(false);   // hover already made its own sound
    }

    const zones = [
      ["head", ".lu-switches [data-act], .lu-tabs [data-act]", this._headBtns()],
      ["rail", ".lu-rail [data-act]", this._railBtns()],
      ["foot", ".lu-foot [data-act]", this._footBtns()],
    ];
    for (const [zone, sel, list] of zones) {
      const el = target.closest(sel);
      if (!el) continue;
      const i = list.indexOf(el);
      if (i < 0) continue;
      this._zone = zone;
      if (zone === "head") this._headIdx = i;
      else if (zone === "rail") this._railIdx = i;
      else this._footIdx = i;
      return this._focusChanged(false);
    }
  },

  /** The element the cursor points at right now. */
  _focusEl() {
    // While the browser is open it owns the cursor: the selected class row,
    // or whatever the pointer last touched inside it.
    if (this._pickerOpen) {
      return this._root?.querySelector(".lu-pickrow.on")
        ?? this._pickFocusEl
        ?? this._root?.querySelector(".lu-pvgo") ?? null;
    }
    if (this._zone === "head") return this._headBtns()[this._headIdx] ?? null;
    if (this._zone === "rail") return this._railBtns()[this._railIdx] ?? null;
    if (this._zone === "foot") return this._footBtns()[this._footIdx] ?? null;
    return this._rows()[this._rowIdx] ?? null;
  },

  _focusChanged(moved = true) {
    if (moved) sfx("cursor");
    const el = this._focusEl();
    // Keyboard focus drives the detail panel exactly as hover does, so both
    // input methods show the same thing.
    if (this._zone === "list") {
      this._hover = el?.dataset.detail ?? null;
      this._paintDetail();
      // Only chase the focused row when the KEYBOARD moved it. Scrolling on
      // hover would slide the list out from under the pointer, which then
      // hovers a different row, which scrolls again.
      if (moved) el?.scrollIntoView({ block: "nearest" });
    }
    this._updateCursor();
  },

  /** Z / Enter — press whatever the cursor is on. */
  _activate() {
    const el = this._focusEl();
    if (!el) return;

    if (this._zone === "list") {
      // The row's own action, not the row: + normally, − in Reset mode, ★ on a
      // heroic. A disabled control means the rules say no, so stay quiet.
      const btn = el.querySelector("button[data-act]:not([disabled])");
      if (btn) return void btn.click();
      return;
    }
    el.click();
  },

  /**
   * The vertical band in which `el` is actually visible, from its scrolling
   * ancestors. Only the vertical axis is considered: the feather deliberately
   * overhangs the right edge of a list, so a horizontal test would hide it
   * while its row is in plain sight.
   */
  _clipBand(el) {
    let node = el?.parentElement ?? null;
    let top = -Infinity, bottom = Infinity;
    while (node && node !== document.body) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === "auto" || oy === "scroll" || oy === "hidden") {
        const r = node.getBoundingClientRect();
        top = Math.max(top, r.top);
        bottom = Math.min(bottom, r.bottom);
      }
      node = node.parentElement;
    }
    return { top, bottom };
  },

  _updateCursor() {
    const el = this._cursorEl;
    if (!el) return;
    const target = this._focusEl();
    if (!target) { el.classList.remove("is-visible"); return; }
    const r = target.getBoundingClientRect();
    if (!r.width) { el.classList.remove("is-visible"); return; }

    // Scrolled out of its list: the feather goes with the row rather than
    // hovering over whatever now occupies that spot. It comes back on its own
    // as soon as the row scrolls into view, or when hover/keyboard move focus.
    const band = this._clipBand(target);
    if (r.bottom < band.top + 2 || r.top > band.bottom - 2) {
      el.classList.remove("is-visible");
      return;
    }

    // First placement jumps; later ones glide. Without this the feather flies
    // in from the top-left corner the first time it appears.
    if (!this._cursorReady) {
      el.classList.add("no-anim");
      el.style.left = `${r.right}px`;
      el.style.top = `${r.bottom}px`;
      el.classList.add("is-visible");
      requestAnimationFrame(() => el?.classList.remove("no-anim"));
      this._cursorReady = true;
      return;
    }
    el.style.left = `${r.right}px`;
    el.style.top = `${r.bottom}px`;
    el.classList.add("is-visible");
  },

  /** Slide the current rows out, then render the new list in. */
  async _swapList() {
    const rows = this._root?.querySelectorAll(".lu-main .lu-row");
    const wait = staggerRows(rows, "out");
    if (wait) await new Promise((r) => setTimeout(r, Math.min(wait, 260)));
    this._listKey = null;   // force the incoming list to stagger in
    this.render();
  },

  _paintDetail() {
    const el = this._root?.querySelector(".lu-detail");
    if (el) el.innerHTML = this._detailHTML();
  },

  _facetNoun(className) {
    if (className === "Dancer") return "dance";
    if (className === "Symbolist") return "symbol";
    if (className === "Mutant") return "therioform";
    if (className === "Hunter") return "trap";
    return "facet";
  },

  _asideOverlay(f) {
    const chosen = f.selected.map((u) => f.pool.find((p) => p.uuid === u)).filter(Boolean);
    const lockedNote = f.locked?.length
      ? `<p class="lu-lore">Also put aside, their Species is no longer unlocked: ${f.locked.map((l) => `<b>${esc(l.name)}</b>`).join(", ")}.</p>` : "";
    const row = (p, on, btn) => {
      const head = `<span class="lu-fhead">${p.img ? `<img src="${esc(p.img)}" alt="">` : ""}
          <b>${on && btn ? "✓ " : ""}${esc(p.name)}</b>${p.cost ? ` <span class="lu-tag">${esc(p.cost)}</span>` : ""}</span>
        ${describe(p.description, { clamp: false })}`;
      return btn
        ? `<button class="lu-fbtn ${on ? "is-on" : ""}" data-act="facettoggle" data-uuid="${esc(p.uuid)}">${head}</button>`
        : `<div class="lu-fbtn is-on" style="cursor:default">${head}</div>`;
    };
    if (f.stage === "confirm") {
      return `<div class="lu-facet"><div class="lu-panel lu-facetpanel lu-confirmpanel">
        <div class="lu-head"><div>
          <div class="lu-name">Confirm what you put aside</div>
          <div class="lu-sub">${esc(f.skillName)} · your spell book holds ${f.cap} after this</div></div></div>
        <div class="lu-main">
          <p class="lu-lore">${chosen.length === 1 ? "This spell is" : "These spells are"} put aside. ${chosen.length === 1 ? "It comes" : "They come"} back when you have room again.</p>
          ${chosen.map((c) => row(c, true, false)).join("")}
          ${lockedNote}
        </div>
        <div class="lu-foot">
          <span class="lu-foottext">Nothing is written until you Confirm the whole batch.</span>
          <button class="lu-cta ghost" data-act="facetback">Back</button>
          <button class="lu-cta go" data-act="facetok">Confirm</button>
        </div>
      </div></div>`;
    }
    const have = this._asideSlots(f, f.selected), left = Math.max(0, f.need - have);
    return `<div class="lu-facet"><div class="lu-panel lu-facetpanel">
      <div class="lu-head"><div>
        <div class="lu-name">${esc(f.skillName)}</div>
        <div class="lu-sub">Your spell book holds ${f.cap} after this. Choose ${f.need} ${f.need === 1 ? "slot" : "slots"} to put aside — ${left > 0 ? `${left} to go` : "ready"}</div></div>
        <button class="lu-x" data-act="facetcancel" title="Back to the skill tree">×</button>
      </div>
      <div class="lu-main">
        ${lockedNote}
        ${f.pool.map((p) => row(p, f.selected.includes(p.uuid), true)).join("")}
      </div>
      <div class="lu-foot">
        <span class="lu-foottext">${have} of ${f.need} chosen</span>
        <button class="lu-cta ghost" data-act="facetcancel">${f.fresh ? "Cancel" : "Keep as is"}</button>
      </div>
    </div></div>`;
  },

  _facetOverlay() {
    const f = this._facet;
    if (!f) return "";
    if (f.mode === "aside") return this._asideOverlay(f);
    if (f.mode === "swap") return this._swapOverlay(f);
    const noun = f.noun ?? this._facetNoun(f.className);
    // "species" is its own plural.
    const plural = (n) => (f.noun ? noun : `${noun}${n === 1 ? "" : "s"}`);

    if (f.stage === "confirm") {
      const chosen = f.selected
        .map((u) => f.pool.find((p) => p.uuid === u))
        .filter(Boolean);
      return `<div class="lu-facet"><div class="lu-panel lu-facetpanel lu-confirmpanel">
        <div class="lu-head"><div>
          <div class="lu-name">${f.act !== "refund" ? "Confirm your choice" : "Confirm what you give back"}</div>
          <div class="lu-sub">${esc(f.skillName)}</div></div></div>
        <div class="lu-main">
          <p class="lu-lore">${f.act !== "refund"
            ? `You will learn ${chosen.length === 1 ? "this" : "these"} ${plural(chosen.length)}:`
            : `You will unlearn ${chosen.length === 1 ? "this" : "these"} ${plural(chosen.length)}:`}</p>
          ${chosen.map((c) => `<div class="lu-fbtn is-on" style="cursor:default">
            <span class="lu-fhead">${c.img ? `<img src="${esc(c.img)}" alt="">` : ""}
              <b>${esc(c.name)}</b>${c.cost ? ` <span class="lu-tag">${esc(c.cost)}</span>` : ""}</span>
            ${describe(c.description, { clamp: false })}</div>`).join("")}
        </div>
        <div class="lu-foot">
          <span class="lu-foottext">Nothing is written until you Confirm the whole batch.</span>
          <button class="lu-cta ghost" data-act="facetback">Back</button>
          <button class="lu-cta go" data-act="facetok">Confirm</button>
        </div>
      </div></div>`;
    }

    const left = f.need - f.selected.length;
    const gWord = (g, n) => `${n} ${n === 1 ? g.noun : g.plural}`;
    const gOf = (k) => f.pool.find((p) => p.uuid === k)?.group ?? "";
    const what = f.groups ? f.groups.map((g) => gWord(g, g.need)).join(" and ") : `${f.need} ${plural(f.need)}`;
    let lastGroup = null;
    return `<div class="lu-facet"><div class="lu-panel lu-facetpanel">
      <div class="lu-head"><div>
        <div class="lu-name">${esc(f.skillName)}</div>
        <div class="lu-sub">${f.act !== "refund"
          ? `Choose ${what}`
          : `Choose ${what} to give back`} — ${left > 0 ? `${left} to go` : "ready"}</div></div>
        <button class="lu-x" data-act="facetcancel" title="Back to the skill tree">×</button>
      </div>
      <div class="lu-main">
        ${f.pool.map((p) => {
          const on = f.selected.includes(p.uuid);
          let head = "";
          if (f.groups && p.group !== lastGroup) {
            lastGroup = p.group;
            const g = f.groups.find((x) => x.id === p.group);
            const got = f.selected.filter((k) => gOf(k) === p.group).length;
            if (g) head = `<div class="lu-fgroup">${esc(g.need === 1 ? g.label : `${g.label}s`)} — ${got} of ${g.need} ${f.act === "refund" ? "given back" : "chosen"}</div>`;
          }
          return `${head}<button class="lu-fbtn ${on ? "is-on" : ""}" data-act="facettoggle" data-uuid="${esc(p.uuid)}">
            <span class="lu-fhead">${p.img ? `<img src="${esc(p.img)}" alt="">` : ""}
              <b>${on ? "✓ " : ""}${esc(p.name)}</b>${p.cost ? ` <span class="lu-tag">${esc(p.cost)}</span>` : ""}</span>
            ${describe(p.description, { clamp: false })}
          </button>`;
        }).join("")}
      </div>
      <div class="lu-foot">
        <span class="lu-foottext">${f.selected.length} of ${f.need} chosen${
          f.editIndex >= 0 || f.act === "choose" ? "" : " — the level is not taken unless you choose"}</span>
        <button class="lu-cta ghost" data-act="facetcancel">${
          f.editIndex >= 0 ? "Keep as is" : "Cancel"}</button>
      </div>
    </div></div>`;
  },

  // Only asked when a class is opened for the first time, and only when the
  // class doesn't fix its own benefit — class_list stores one benefit per
  // class row, so there is nowhere to record a per-level answer.
  /**
   * The benefit this class will be written with.
   *
   * No prompt any more — the answer was given when the class was started, and
   * this is only the lookup. A class that fixes its own benefit reports that; a
   * class already on the actor reports what it was written with.
   */
  _benefitFor(classKey) {
    const s = this._readState();
    const cls = s?.classes?.find((c) => c.key === classKey);
    if (!cls) return undefined;
    if (cls.benefit) return cls.benefit;          // fixed by the class itself
    return this._benefitChoice.get(classKey);
  },

  /**
   * May this class's benefit still be changed?
   *
   * Exactly while this session still holds the answer. `_benefitChoice` is
   * cleared when the batch is written and when the window closes, so its
   * membership IS the "same instance" rule — no separate test needed, and none
   * that could disagree with it.
   */
  _benefitEditable(cls) {
    return !!cls && !cls.benefit && this._benefitChoice.has(cls.key);
  },

  /**
   * The benefit, shown in the class header — with a way to change it while it
   * is still only a decision.
   *
   * A fixed benefit is stated plainly. A chosen one is stated with a pencil,
   * which disappears the moment the class is written and the answer becomes
   * part of the character rather than part of this session.
   */
  _benefitTag(cls) {
    const chosen = cls.benefit ?? this._benefitChoice.get(cls.key);
    if (!chosen) return "";
    const label = esc(LEVELUP.BENEFIT_LABEL[chosen] ?? chosen);
    if (!this._benefitEditable(cls)) return ` · ${label}`;
    return ` · ${label} <button class="lu-benedit" data-act="benefitedit" data-key="${esc(cls.key)}"
      title="Change the bonus — allowed until this batch is confirmed">✎</button>`;
  },

  /**
   * The benefit window.
   *
   * Its own DOM panel rather than a Foundry dialog, so it carries the same
   * parchment and the same weight as everything else here — a permanent choice
   * should not arrive looking like a system prompt.
   *
   * There is no dismiss. Backing out returns to the class browser WITHOUT
   * starting the class, because a class with no benefit chosen is not a legal
   * thing to leave lying around; the only two exits are a choice or a retreat.
   */
  _benefitOverlay() {
    const b = this._benefit;
    if (!b) return "";
    const editing = !!b.current;

    const option = (key, label, blurb) => `
      <button class="lu-benfit ${b.current === key ? "is-on" : ""}" data-act="benefitpick" data-benefit="${key}">
        <span class="lu-benfit-v">${esc(label)}</span>
        <span class="lu-benfit-b">${esc(blurb)}</span>
      </button>`;

    return `<div class="lu-benefit"><div class="lu-panel lu-benefitpanel">
      <div class="lu-head"><div class="lu-idblock">
        <div class="lu-name">${esc(b.className)}</div>
        <div class="lu-sub">${editing
          ? "Change the permanent bonus — allowed until this batch is confirmed"
          : "Choose the permanent bonus this class grants"}</div>
      </div></div>
      <div class="lu-main">
        <p class="lu-lore">Entering a class grants its bonus once, and once only.
          It is not repeated at every level.</p>
        <div class="lu-benfits">
          ${option("hp", "Max HP +5", "More to lose before Crisis.")}
          ${option("mp", "Max MP +5", "More spells before the well runs dry.")}
          ${option("ip", "Max IP +2", "More to spend on potions and projects.")}
        </div>
      </div>
      <div class="lu-foot">
        <span class="lu-foottext">${editing
          ? "Locked in once the batch is written."
          : "The class is not started until you choose."}</span>
        <button class="lu-cta ghost" data-act="benefitback">Back</button>
      </div>
    </div></div>`;
  },
};

// ── registration ──────────────────────────────────────────────────────────

Hooks.once("ready", () => {
  const a = globalThis.FUCompanion?.api?.levelUp;
  if (!a) return;
  a.open = (uuid, opts) => LevelUpApp.open(uuid, opts);
  a.close = () => LevelUpApp.close();
  a.toggle = (uuid) => LevelUpApp.toggle(uuid);
  a.app = LevelUpApp;
});

export { LevelUpApp };

/**
 * Install this window's stylesheet without opening the window.
 *
 * Every rule is scoped under `#oni-levelup`, so anything that wants the class
 * browser's exact look has to both inject this and mount inside an element
 * carrying that id. Character Creation does precisely that to host the real
 * picker rather than imitating it.
 */
export { injectStyles as injectLevelUpStyles, ROOT_ID as LEVELUP_ROOT_ID };
