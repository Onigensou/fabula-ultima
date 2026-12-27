// Reaction hand — the "Card" Reaction UI (Party Menu › Config › Graphic).
//
// With Card chosen, a player's reactions on an action card stop being rows of
// Apply/Skip pills on the card and become a hand of cards standing on top of
// their plate. A card's face is the reaction at a glance — when it applies,
// whom it touches, what it costs, and why it can't be used if it can't; the
// rules text is NOT on the card. Hover singles a card out and flips the plate's
// portrait to that reaction's description (the skill picker's card). Clicking
// a card uses it (it shrinks into its skill icon, which lands in the action card's
// Reactions box: reaction-landing.js) — there is no Use button, the
// whole card is the control — and one Pass — the last card of the hand —
// answers every card left. Pass is a toggle:
// pressing it again takes the Skips back while the card is still open.
// Allies' reactions show on THEIR compact cards: the card glows and a straight
// row of small cards stands behind it, one per reaction, with the skill icon as
// the card's face. Hover shows the rules on your portrait card. A card lifts while
// the ally decides, flies into the action card as an icon when it applies, and a
// PASSED / DONE tag follows. Their own pickers stay on their screen: Ally Watch
// (ally-watch.js) stands down while an action card is up.
//
// This is a VIEW over the action card's own reaction pills, not a second
// decision path. The pills stay in the card's DOM (hidden by CSS), they remain
// the single source of truth, and every action here is a click on a pill's own
// control — so targeting, follow-up menus, the GM's ack/revert, the Confirm
// lock and the no-response nets all run exactly as they do for Button mode.
// The one addition the engine needed is "reopen" (taking a Skip back), handled
// in action-card.js next to the existing Apply/Skip intent.
//
// Reactions OUTSIDE an action card (start of conflict / round / turn — the
// standalone windows reaction-menu.js opens for your own character) are dealt
// the same way: reaction-menu.js hands them to mountHandReaction() instead of
// the plate drawer, Use calls the window's onPick and Pass its onPass. There is
// no take-back there — the window closes on the answer.
//
// Use HOLDS the card at once (it lifts, in its place) and the reaction's own
// decision — a target pick, an option menu — opens if it has one. The card
// plays (flies onto the action card) only when the host finalises it; a cancel
// drops it back into the same slot. Other cards stay usable meanwhile.
//
// Cards on an action card can also be DRAGGED onto it (reaction-drag.js, a port
// of Fabula Arcana's drag). A drop is the same Use; the dragged copy parks where
// it was let go and the flight starts from there. While you hold a card, the
// other players see your small card glow in your user colour (REACTION_HOLD,
// display only), and when the host confirms an ally's reaction a particle comet
// carries it from their panel into the Reactions box (reaction-landing.js
// flyComet). Standalone windows (start of conflict / round / turn) stay
// click-only: they have no action card to drop on.
//
// Pass is for reactions that hold the action up: your own reactions on your own
// action card never gate its Confirm, so its owner gets no Pass. Once nothing
// of yours is left undecided (all used, or the rest can't be used) you count as
// passed and the tag says so.
//
// The cards come OUT OF YOUR REACTION DECK (reaction-deck.js, the piles left of
// the portrait): dealt with a back-to-face flip behind the plate, back into the
// deck when passed or no longer applicable (a Skip taken back deals them again),
// onto SPENT when a limited one is played. The Pass card is dealt the same way.
//
// Player clients only: the GM answers from the Battle Desk and keeps the pills.
// Approved mockups: claude.ai/artifact/UJ2LxcUjvGbayKkZ6cbdrx (page "Card game"),
// deck v2 claude.ai/artifact/A6cWr7EbVekVLrB18X4BiV.

import { getClientOption } from "../shared/client-options.js";
import { plateReactionHost, holdPlateHover } from "./director-player-hud.js";
import { htmlToCardText } from "./drawer-views.js";
import { shortSkillName } from "./skill-formulas.js";
import { deckDeal, deckReturn, deckPlay, deckSetHand, deckSetAllyHand } from "./reaction-deck.js";
import { flyComet, preloadLandingCue } from "./reaction-landing.js";
import { makeDraggable, sendHome, discardGhost, abortDrag, isDragging, isTucked, preloadDragCues, handCardHome, handCardScale } from "./reaction-drag.js";
import { massiveJoinTables } from "./massive-keyword.js";
import { sourceSkillNames } from "./source-skill-filter.js";

const MIRROR_ROOT_ID = "fud-bf-mirror-root";
const STYLE_ID = "fud-rxh-style";
const BODY_CLASS = "fud-rx-hand";
const TAG = "[ReactionHand]";

// Hand geometry, in plate (unscaled) px. The clip box runs from CLIP_TOP above
// the plate to its bottom edge; cards stand on the plate's top edge (tucked
// CARD_TUCK px behind it) so the whole face shows.
const CARD_W = 164;
const CARD_H = 236;
const CARD_TUCK = 10;
const CLIP_TOP = 776;          // clip box top = this many px above the plate's top-left
const CARD_TOP = CLIP_TOP - CARD_H + CARD_TUCK;
const PASS_W = CARD_W;
const HAND_LEFT = 64;          // first card's left edge, clear of the portrait that stands over 0–56
const HAND_RIGHT = 664;        // the Pass slot's right edge may not pass this
const MAX_STEP = CARD_W + 8;
const PASS_GAP = 6;
const ACTION_CARD_GAP = 12;    // screen px kept between the action card and the hand
const ACTION_CARD_MARGIN = 8;  // the action card never steps closer than this to the screen's left edge
const PASS_STAGGER_MS = 120;   // Pass sends one Skip per card, spaced so the host takes them in turn
const PLATE_WAIT_MS = 4000;
// Motion. Dealt cards come in from the right with a little overshoot; leaving
// ones fade off to the left quickly, so nothing lingers.
const DEAL_MS = 360, DEAL_STAGGER_MS = 70, LEAVE_MS = 240, GLOW_MS = 520;
// An ally's small cards, in HUD px: a straight row from their tab's left edge,
// standing behind the panel. Only with too many for the room do they overlap.
const MINI_W = 46, MINI_H = 70, MINI_GAP = 4, MINI_ROOM = 155, MINI_LEFT = 74, MINI_TOP = -70;
const MINI_HIDDEN = 26;        // px of a small card behind the panel at rest
// Cards are dealt OUT OF THE DECK (reaction-deck.js) one after another.
const DECK_STAGGER_MS = 80;
// The deck flies cards into these slots (plate px, the unit's padding box).
export const HAND_GEOM = Object.freeze({ CLIP_TOP, CARD_TOP, HAND_LEFT, CARD_W, CARD_H });

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));

// Skill descriptions are trusted actor data, but they arrive through an HTML
// attribute; parse them inert and keep only text-level markup.
function cleanDesc(html) {
  const body = new DOMParser().parseFromString(String(html ?? ""), "text/html").body;
  body.querySelectorAll("script,style,iframe,object,embed,link,meta,form,input,button,textarea,select,img,svg,.fud-bf-reaction-tip-foot")
    .forEach((el) => el.remove());
  for (const el of body.querySelectorAll("*")) {
    for (const a of [...el.attributes]) if (a.name.startsWith("on") || a.name === "style" || a.name === "href" || a.name === "src") el.removeAttribute(a.name);
  }
  return body.innerHTML;
}

// A reason short enough for the ribbon across a disabled card.
function ribbonText(reason) {
  const t = String(reason ?? "").trim();
  if (!t) return "Can't use";
  const rules = [
    [/no other target/i, "No target"],
    [/no longer deals damage|no damage/i, "No damage"],
    [/no longer targeted/i, "Not targeted"],
    [/target removed/i, "Target gone"],
    [/(?:not enough|low)\s+([a-z]+)/i, (m) => `Low ${m[1].toUpperCase()}`],
    [/conditions not met|no longer applies|can't use this now/i, "Not now"],
    [/already used|per round|per battle|once/i, "Used up"],
  ];
  for (const [re, out] of rules) {
    const m = t.match(re);
    if (m) return typeof out === "function" ? out(m) : out;
  }
  return t.length <= 14 ? t : "Can't use";
}

function actorFromUuid(uuid) {
  if (!uuid) return null;
  try { const d = fromUuidSync(uuid); return d?.actor ?? d ?? null; } catch { return null; }
}

// ── who is active ────────────────────────────────────────────────────────────
function myUnit() {
  const u = document.querySelector(".dhud-plate-root .dhud-unit");
  return u?.isConnected ? u : null;
}
function isActive() {
  if (game.user?.isGM) return false;
  if (getClientOption("reactionUi") !== "card") return false;
  return !!myUnit();
}

// ── reading the card's pills ─────────────────────────────────────────────────
function pillState(p) {
  if (p.classList.contains("is-auto")) return "auto";
  if (p.classList.contains("is-gm-set")) return "gm";
  if (p.classList.contains("is-applied")) return "applied";
  if (p.classList.contains("is-skipped")) return "skipped";
  if (p.classList.contains("is-unavailable") || p.dataset.fudReactionMoot === "1") return "off";
  if (p.classList.contains("is-submitting") || p.dataset.fudReactionSubmitting === "1") return "busy";
  if (p.dataset.fudReactionPending === "1") return "live";
  return "off";
}
function readPills(wrapper) {
  const me = game.user?.id ?? "";
  // The action-taker's own pills carry no reactor: the card says who is acting.
  const acting = wrapper?.querySelector(".fud-bf-card")?.dataset.fudActorUuid ?? "";
  return [...(wrapper?.querySelectorAll(".fud-bf-reaction-pill") ?? [])].map((p) => ({
    el: p,
    key: `${p.dataset.fudReactionKey ?? ""}:${p.dataset.fudReactionCarrier ?? ""}`,
    rowKey: p.dataset.fudReactionKey ?? "",
    carrierUuid: p.dataset.fudReactionCarrier ?? "",
    owner: p.dataset.fudReactionOwner ?? "",
    mine: (p.dataset.fudReactionOwner ?? "") === me,
    // Third-party reactions hold the action's Confirm; the action-taker's own do not.
    gating: p.dataset.fudReactionGating === "1",
    reactorUuid: p.dataset.fudReactorUuid || acting,
    name: p.querySelector(".fud-bf-reaction-name")?.textContent?.trim() || "Reaction",
    icon: p.querySelector("img.fud-bf-reaction-icon")?.getAttribute("src") ?? "",
    desc: p.dataset.fudEquipDesc ?? "",
    // A pill the host marked moot (GM removed its target, or the re-gate found it
    // no longer applies after another reaction) carries its reason in the chip.
    // Another player is holding this card in a drag (display only).
    holding: p.dataset.fudReactionHolding === "1",
    reason: p.querySelector(".fud-bf-reaction-reason")?.textContent?.trim()
      || (p.dataset.fudReactionMoot === "1"
        ? (p.querySelector('[data-fud-reaction-moot-chip="1"]')?.textContent?.trim() || "No longer applies")
        : ""),
    state: pillState(p),
  })).filter((r) => r.state !== "auto");
}

// ── the hand on your plate ───────────────────────────────────────────────────
const hand = {
  clip: null,         // .rxh-clip inside the plate unit
  pass: null,         // the Pass slot
  tag: null,          // your own PASSED tag
  cards: new Map(),   // key → { el, state, order, gating, held, away, carrierUuid, parked }
  passShown: false,   // the Pass card is out of the deck
  described: null,    // the card whose description the plate's card is showing
  lastPill: new Map(),// key → last pill record seen (to act on it after it left the DOM)
};

function ensureHand(unit) {
  if (hand.clip?.isConnected && hand.clip.parentElement === unit) return;
  hand.clip?.remove();
  dropAllGhosts();
  hand.cards.clear();
  hand.passShown = false;
  hand.clip = document.createElement("div");
  hand.clip.className = "rxh-clip";
  // Pass is the last card of the hand, dressed like the others: name band, art
  // (a skip mark), a line saying what it does, and its button.
  hand.pass = document.createElement("div");
  hand.pass.className = "rxh-pass is-hidden";
  hand.pass.setAttribute("role", "button");
  hand.pass.tabIndex = 0;
  hand.pass.innerHTML = `<div class="rxh-face">
      <div class="rxh-name"><span class="nm">Pass</span><span class="hk">P</span></div>
      <div class="rxh-art rxh-part">${PASS_ICON}</div>
      <div class="rxh-type">Answer the rest</div>
      <div class="rxh-info"><div class="rxh-row"><span class="v ps"></span></div></div>
    </div>`;
  hand.pass.addEventListener("click", (ev) => { ev.stopPropagation(); togglePass(); });
  hand.clip.appendChild(hand.pass);
  unit.prepend(hand.clip);
  hand.tag = document.createElement("span");
  hand.tag.className = "rxh-mytag";
  hand.tag.innerHTML = `${CHECK}Passed`;
  unit.appendChild(hand.tag);
}

const PASS_ICON = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 5 7 7-7 7"></path><path d="m12 5 7 7-7 7"></path></svg>';
const CHECK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"></path></svg>';

// "From <the skill it rides>" on the panel, and that skill on the card's type line.
function fromText(r) {
  if (r.from) return r.from;
  const { item, row } = rowOf(r);
  // A comma list names several skills (source-skill-filter.js): no "From" when the
  // carrier itself is one of them, else the names joined.
  const names = sourceSkillNames(row?.reaction_source_skill);
  const own = String(item?.name ?? "").trim().toLowerCase();
  return names.length && !names.some((n) => n.toLowerCase() === own) ? names.join(" / ") : null;
}
function typeText(r) {
  if (r.type) return r.type;
  const { item, row } = rowOf(r);
  const source = fromText(r) && sourceSkillOf(row, item?.parent ?? actorFromUuid(r.reactorUuid));
  return source ? `Reaction · ${source.short}` : "Reaction";
}

function cardHtml(r, portrait) {
  return `<div class="rxh-face">
      <div class="rxh-name"><span class="nm">${esc(r.name)}</span></div>
      <div class="rxh-art">${portrait ? `<img class="bg" src="${esc(portrait)}" alt="">` : ""}${r.icon ? `<span class="emb"><img src="${esc(r.icon)}" alt=""></span>` : ""}</div>
      <div class="rxh-type">${esc(typeText(r))}</div>
      <div class="rxh-info">
        <div class="rxh-row is-when"><span class="k">When</span><span class="v">…</span></div>
        <div class="rxh-row is-target"><span class="k">Target</span><span class="v"></span></div>
        <div class="rxh-row is-cost"><span class="k">Cost</span><span class="v"></span></div>
        <div class="rxh-why"></div>
      </div>
      <div class="rxh-ribbon"></div>
    </div>`;
}

/**
 * A card face for a reaction record (the hand's shape: key, rowKey,
 * carrierUuid, reactorUuid, name, icon, desc, type) — no controls. The deck,
 * its inspect panel and the flights draw the same card the hand does.
 */
export function faceEl(r, cls = "") {
  const el = document.createElement("div");
  el.className = `rxh-card${cls ? ` ${cls}` : ""}`;
  el.dataset.key = r.key;
  const reactor = actorFromUuid(r.reactorUuid);
  const portrait = reactor?.img || myUnit()?.querySelector(".dhud-pcard img")?.getAttribute("src") || "";
  el.innerHTML = cardHtml(r, portrait);
  fillInfo(el, r).catch((e) => console.warn(TAG, "card face info failed", e));
  return el;
}

function makeCard(r) {
  const el = document.createElement("div");
  el.className = "rxh-card";
  el.dataset.key = r.key;
  const reactor = actorFromUuid(r.reactorUuid);
  const portrait = reactor?.img || myUnit()?.querySelector(".dhud-pcard img")?.getAttribute("src") || "";
  el.innerHTML = cardHtml(r, portrait);
  el.setAttribute("role", "button");
  el.addEventListener("click", (ev) => { ev.stopPropagation(); useCard(r.key); });
  el.addEventListener("pointerenter", () => showDescription(r, el));
  makeDraggable(el, dragHooks(r.key, el));
  el.addEventListener("pointerleave", () => hideDescription(el));
  fillInfo(el, r).catch((e) => console.warn(TAG, "card face info failed", e));
  return el;
}

// ── the card face: when / target / cost, read off the reaction row ─────────
// Display only, and FAILS QUIET: a row the reader can't phrase loses that line,
// it never blocks the card. Everything comes from the carrier on this client
// (your own character's items), so no host round-trip is needed.
const TRIGGER_TEXT = {
  creature_will_deal_damage: { self: "Before you deal damage", other: "Before a creature deals damage" },
  creature_performs_action: { self: "When you act", other: "When a creature acts" },
  creature_targeted_by_action: { self: "When you are targeted", other: "When a creature is targeted" },
  creature_hit_by_action: { self: "When you are hit", other: "When a creature is hit" },
  creature_will_take_damage: { self: "Before you take damage", other: "Before a creature takes damage" },
  creature_took_damage: { self: "After you take damage", other: "After a creature takes damage" },
  creature_deals_damage: { self: "When you deal damage", other: "When a creature deals damage" },
  creature_takes_damage: { self: "When you take damage", other: "When a creature takes damage" },
  // {RES} = the row's reaction_resource_filter (Absorb MP: "After you lose HP").
  creature_lose_resource: { self: "When you lose {RES}", other: "When a creature loses {RES}" },
  creature_gain_resource: { self: "When you recover {RES}", other: "When a creature recovers {RES}" },
  caster_short_on_mp: "When you are short on MP",
  creature_defeated: { self: "When you fall to 0 HP", other: "When a creature is defeated" },
  creature_stays_down: { self: "When you stay down", other: "When a creature stays down" },
  creature_enter_crisis: { self: "When you enter Crisis", other: "When a creature enters Crisis" },
  creature_miss_action: { self: "When your action misses", other: "When an action misses" },
  creature_completes_attack: { self: "After you attack", other: "After a creature attacks" },
  creature_completes_action: { self: "After you act", other: "After a creature acts" },
  creature_finishes_action: { self: "After you act", other: "After a creature acts" },
  creature_completes_spell: { self: "After you cast a spell", other: "After a creature casts a spell" },
  creature_completes_skill: { self: "After you use a skill", other: "After a creature uses a skill" },
  creature_uses_item: { self: "When you use an item", other: "When a creature uses an item" },
  creature_starts_casting: { self: "When you start casting", other: "When a creature starts casting" },
  creature_guards: { self: "When you Guard", other: "When a creature Guards" },
  creature_covers: { self: "When you cover an ally", other: "When a creature covers an ally" },
  creature_performs_check: { self: "When you make a Check", other: "When a creature makes a Check" },
  creature_check_adjusted: { self: "When your Check is adjusted", other: "When a Check is adjusted" },
  creature_status_applied: { self: "When you gain a status effect", other: "When a creature gains a status effect" },
  creature_loses_status: { self: "When you lose a status effect", other: "When a creature loses a status effect" },
  creature_status_triggered: { self: "When one of your statuses triggers", other: "When a creature's status triggers" },
  creature_unleashes_zero_power: { self: "When you unleash Zero Power", other: "When a creature unleashes Zero Power" },
  creature_equips_item: { self: "When you equip an item", other: "When a creature equips an item" },
  creature_transforms_weapon: { self: "When you transform your weapon", other: "When a creature transforms its weapon" },
  magiseed_leaves_garden: { self: "When a magiseed leaves your garden", other: "When a magiseed leaves a garden" },
  creature_unequips_item: { self: "When you unequip an item", other: "When a creature unequips an item" },
  soul_fragment_destroyed: "When a Soul Fragment is destroyed",
  conflict_start: "At the start of the conflict",
  conflict_end: "At the end of the conflict",
  round_start: "At the start of each round",
  round_end: "At the end of each round",
  turn_start: { self: "At the start of your turn", other: "At the start of a turn" },
  turn_end: { self: "At the end of your turn", other: "At the end of a turn" },
};
// A row of your own scoped to one named skill says that skill, not the general
// trigger: "As you Dismiss", "After you use Crossfire".
const SOURCE_SKILL_TEXT = {
  creature_will_deal_damage: "As you {S}",
  creature_deals_damage: "When you {S}",
  creature_performs_action: "When you {S}",
  creature_completes_skill: "After you {S}",
  creature_completes_spell: "After you {S}",
  creature_completes_attack: "After you {S}",
};
const TARGET_TEXT = {
  self: "You",
  action_targets: "The action's target",
  hit_action_targets: "The target it hits",
  trigger_subject: "The creature that set it off",
  action_source: "The acting creature",
  field: "The battlefield",
};
const RES_LABEL = { mp: "MP", hp: "HP", ip: "IP", zp: "ZP", zero_power: "ZP", fp: "FP" };

let _condMod = null, _fxMod = null;
const condMod = () => (_condMod ??= import("../skill-forge/condition-builder.js").catch(() => null));
const fxMod = () => (_fxMod ??= import("./skill-effects.js").catch(() => null));

// An item carrier keeps its tables on system.props; an AE carrier on its
// reactionConfig flag.
function tablesOf(doc) {
  if (!doc) return null;
  if (doc.documentName === "ActiveEffect") return doc.flags?.["fabula-ultima-companion"]?.reactionConfig ?? null;
  return doc.system?.props ?? null;
}
function rowOf(r) {
  if (!r.carrierUuid) return { item: null, row: null };
  let item = null;
  try { item = fromUuidSync(r.carrierUuid); } catch {}
  // A built-in reaction (the Massive join card) has its rows in code: a stand-in
  // carrier holds them, so When / Target / Cost read them like any authored row.
  const builtin = massiveJoinTables(r.rowKey);
  if (builtin) {
    const stand = { name: item?.name ?? "", parent: item?.parent ?? null, system: { props: { ...builtin, skill_target: "" } } };
    return { item: stand, row: builtin.reaction_config_table[r.rowKey] ?? null };
  }
  const row = tablesOf(item)?.reaction_config_table?.[r.rowKey] ?? null;
  return { item, row };
}

// The skill a row is scoped to (reaction_source_skill), as its owner knows it.
function sourceSkillOf(row, actor) {
  // A comma list (source-skill-filter.js): the first listed skill the owner knows.
  const names = sourceSkillNames(row?.reaction_source_skill);
  if (!names.length) return null;
  let name = names[0], item = null;
  for (const n of names) {
    const want = n.toLowerCase();
    item = actor?.items?.find?.((i) => String(i.name ?? "").trim().toLowerCase() === want) ?? null;
    if (item) { name = n; break; }
  }
  return { name, item, short: item ? shortSkillName(item, actor) : name };
}
const isOwnRow = (row) => { const s = String(row?.reaction_source ?? "").trim().toLowerCase(); return s === "self" || !s; };

// A row may word its own face (reaction_when_text / reaction_cost_text): Symbol of Elements is offered to the Symbolist about someone
// else's damage, at a price only the card knows.
async function whenText(row, actor = null) {
  const said0 = String(row?.reaction_when_text ?? "").trim();
  if (said0) return said0;
  const trig = String(row?.reaction_trigger ?? "").trim();
  const t = TRIGGER_TEXT[trig];
  const src = String(row?.reaction_source ?? "").trim().toLowerCase();
  let when = typeof t === "string" ? t : t ? (src === "self" || !src ? t.self : t.other) : "";
  const source = isOwnRow(row) ? sourceSkillOf(row, actor) : null;
  if (source && SOURCE_SKILL_TEXT[trig]) {
    // An Arcanum's Dismiss and Pulse are verbs; any other skill is used.
    const verb = source.item?.system?.props?.arcanum_role ? source.short : `use ${source.short}`;
    when = SOURCE_SKILL_TEXT[trig].replace("{S}", verb);
  }
  if (when.includes("{RES}")) {
    const res = String(row?.reaction_resource_filter ?? "").toLowerCase().split(/[^a-z]+/)
      .map((k) => RES_LABEL[k]).filter(Boolean);
    when = when.replace("{RES}", res.length ? res.join(" or ") : "a resource");
  }
  const kind = String(row?.reaction_action_kind ?? "").trim();
  if (kind && /act$/.test(when)) when = `${when} (${kind})`;
  const formula = String(row?.condition_formula ?? "").trim();
  if (formula) {
    const m = await condMod();
    const model = m?.parse?.(formula);
    const aimedAt = String(source?.item?.system?.props?.skill_target ?? "");
    const targetWord = /enem|foe/i.test(aimedAt) ? "enemy" : /all(y|ies)\b/i.test(aimedAt) ? "ally" : "target";
    // What a player reads: engine plumbing stays unsaid (explainForPlayer).
    const said = model ? m.explainForPlayer(model, { targetWord }) : "";
    if (said) when = when ? `${when}, if ${said}` : `If ${said}`;
  }
  return when;
}

function targetText(item, row) {
  // A rider on your own action changes that action; it picks nobody.
  if (String(row?.reaction_trigger ?? "").trim() === "creature_will_deal_damage" && isOwnRow(row)) return "";
  const table = tablesOf(item)?.effect_table ?? {};
  const byLabel = new Map(Object.values(table).filter((x) => x && !x.$deleted).map((x) => [String(x.effect_label ?? "").trim(), x]));
  const seen = new Set();
  const walk = (label) => {
    const x = byLabel.get(label);
    if (!x || seen.has(label)) return null;
    seen.add(label);
    const ref = String(x.target_ref ?? "").trim();
    if (ref && String(x.effect_kind ?? "") !== "chain") return ref;
    const steps = String(x.chain_steps ?? x.menu_option_refs ?? "").split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
    for (const st of steps) { const got = walk(st); if (got) return got; }
    return null;
  };
  const ref = walk(String(row?.reaction_effect_ref ?? "").trim());
  if (ref) return TARGET_TEXT[ref] ?? "";
  const st = String(item?.system?.props?.skill_target ?? "").trim();
  return st && st !== "-" ? st : "";
}

// The AE that holds a charge key: on the reactor, or, before it has been seeded
// (a deck face is built at battle start), the template it will be seeded from.
function chargePoolAe(actor, key) {
  const holds = (e) => e.flags?.["fabula-ultima-companion"]?.chargeKey === key;
  const owned = actor.effects?.find?.(holds);
  if (owned) return owned;
  for (const it of actor.items ?? []) { const e = it.effects?.find?.(holds); if (e) return e; }
  for (const it of game.items ?? []) {
    if (it.type !== "activeEffectContainer") continue;
    const e = it.effects?.find?.(holds);
    if (e) return e;
  }
  return null;
}

async function costText(item, row, actor) {
  const said0 = String(row?.reaction_cost_text ?? "").trim();
  if (said0) return said0;
  const m = await fxMod();
  if (!m?.analyzeChainCost || !item || !actor) return "";
  const ref = String(row?.reaction_effect_ref ?? "").trim();
  const et = tablesOf(item)?.effect_table ?? {};
  // The engine scores an AE carrier's formulas against a stand-in item.
  const carrier = item.documentName === "ActiveEffect" ? { name: item.name, system: { props: { effect_table: et } } } : item;
  const c = m.analyzeChainCost(et, ref, actor, carrier);
  if (!c?.ok) return "";
  const parts = Object.entries(c.debit ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${RES_LABEL[k] ?? k.toUpperCase()}`);
  // A pool the reactor spends from (Grave Points) is a real price. A once-per
  // "Ready" marker, or the reaction's own charges, is a use limit: the deck shows
  // those as ×N, and the card stays "Free".
  // A charge nothing can name is not free either: say nothing rather than "Free".
  let unnamed = false;
  for (const [key, n] of Object.entries(c.chargeDebit ?? {})) {
    if (!(n > 0)) continue;
    const pool = chargePoolAe(actor, key);
    if (!pool) { unnamed = true; continue; }
    const f = pool.flags?.["fabula-ultima-companion"];
    if (f?.lifetimeMode !== "persistent_counter" || /\sReady$/i.test(pool.name) || pool.name === item.name) continue;
    parts.push(`${n} ${pool.name}`);
  }
  if (c.variable) return parts.length ? `${parts.join(" + ")} + varies` : "Varies";
  return parts.length ? parts.join(" + ") : (unnamed ? "" : "Free");
}

async function fillInfo(el, r) {
  const { item, row } = rowOf(r);
  const actor = actorFromUuid(r.reactorUuid) ?? item?.parent ?? null;
  const set = (cls, text) => {
    const line = el.querySelector(`.rxh-row.${cls}`);
    if (!line) return;
    line.querySelector(".v").textContent = text;
    line.hidden = !text;
  };
  set("is-target", r.target ?? targetText(item, row));
  set("is-when", await whenText(row, actor));
  set("is-cost", await costText(item, row, actor));
}

// ── hover: the description on the plate's card, as the skill picker does ───
// Leaving a card does not flip the plate back at once: the pointer crossing a
// gap, a neighbour stepping aside, or the lift itself fires leave/enter in quick
// pairs, and each pair used to run a full flip out and back — sometimes landing
// on the wrong face. A short grace absorbs those; moving straight to another
// card swaps the description with no portrait in between.
const DESC_GRACE_MS = 70;      // just long enough to bridge card -> neighbour; longer reads as lag
let _descT = null;
function showDescription(r, el) {
  clearTimeout(_descT); _descT = null;
  if (hand.described === el) return;
  if (isDragging()) return;                                  // passing over cards while carrying one
  const unit = myUnit();
  if (!unit || unit.classList.contains("is-open")) return;   // a picker owns the plate's card
  const host = plateReactionHost(unit.dataset.actorId ?? null);
  if (!host?.setCard) return;
  const cost = el.querySelector(".rxh-row.is-cost .v")?.textContent || "";
  host.setCard({
    key: `rxh|${r.key}`, name: r.name, kind: r.kind ?? "Reaction", img: r.icon || null, from: fromText(r),
    chips: cost ? [{ text: cost, tone: "tag" }] : [],
    body: htmlToCardText(cleanDesc(r.desc)),
    // The pill as it is NOW (the card was dealt live and may have gone stale since).
    reason: (() => { const cur = hand.lastPill.get(r.key) ?? r; return cur.state === "off" ? (cur.reason || "Can't use this now") : null; })(),
  }, { quiet: true });
  hand.described = el;
}
function hideDescription(el, { now = false } = {}) {
  if (hand.described !== el) return;
  const go = () => {
    _descT = null;
    if (hand.described !== el) return;
    hand.described = null;
    const unit = myUnit();
    if (!unit || unit.classList.contains("is-open")) return;
    plateReactionHost(unit.dataset.actorId ?? null)?.setCard?.(null, { quiet: true });
  };
  clearTimeout(_descT);
  if (now) go(); else _descT = setTimeout(go, DESC_GRACE_MS);
}

// Cards in the hand now: not on their way out, not back in the deck.
const inHandCards = () => [...hand.cards.values()].filter((c) => !c.leaving && !c.away);

// The action card stands in the middle of the screen, in front of the hand, and
// a tall one covered the first cards completely. While it is up the hand starts
// clear of it, as far right on the plate as the hand's width allows; if the
// plate has no room for that (a narrow window, a big hand), the action card steps
// left by what is still missing. Returns the first card's left, in plate px.
//
// Measured from the card's layout box and the screen centre, not its rect: the
// entrance scale and this very shift move the rect, and the answer must not
// depend on the moment it was read.
function placeClearOfActionCard(need) {
  const root = document.querySelector(`#${MIRROR_ROOT_ID} #fud-battlefield-card-root`);
  const card = root?.querySelector(".fud-bf-card");
  let first = HAND_LEFT, shift = 0;
  if (card && need > 0) {
    const box = hand.clip.getBoundingClientRect();
    const scale = box.width / hand.clip.offsetWidth || 1;
    const cardBottom = (window.innerHeight + card.offsetHeight) / 2;
    if (cardBottom + ACTION_CARD_GAP > box.top + CARD_TOP * scale) {
      const cardRight = (window.innerWidth + card.offsetWidth) / 2;
      const clearOf = (cardRight + ACTION_CARD_GAP - box.left) / scale;
      first = Math.max(HAND_LEFT, Math.min(clearOf, HAND_RIGHT - need));
      const room = (window.innerWidth - card.offsetWidth) / 2 - ACTION_CARD_MARGIN;
      shift = Math.max(0, Math.min((clearOf - first) * scale, room));
    }
  }
  if (root) root.style.left = shift ? `calc(50% - ${Math.round(shift)}px)` : "";
  return first;
}

function layoutHand() {
  // Pill order, not the order cards were (re)dealt: a cancelled card keeps its slot.
  const inHand = inHandCards().sort((a, b) => a.order - b.order);
  const n = inHand.length;
  const passPart = hand.passShown ? PASS_GAP + PASS_W : 0;
  const widest = n ? CARD_W + (n - 1) * MAX_STEP + passPart : 0;
  const first = placeClearOfActionCard(Math.min(widest, HAND_RIGHT - HAND_LEFT));
  const step = n > 1 ? Math.min(MAX_STEP, (HAND_RIGHT - first - CARD_W - passPart) / (n - 1)) : 0;
  inHand.forEach((c, i) => { c.el.style.left = `${first + i * step}px`; });
  const last = n ? first + (n - 1) * step : first - CARD_W - PASS_GAP;
  hand.pass.style.left = `${last + CARD_W + PASS_GAP}px`;
}

function syncHand(pills, wrapper) {
  const unit = myUnit();
  if (!unit) return;
  ensureHand(unit);
  const mine = pills.filter((r) => r.mine);
  const seen = new Set();
  const toDeal = [];   // cards to draw out of the deck once the hand is laid out
  // Gating cards (the ones Pass answers) this window has shown, used or not —
  // so "all of them used" can read as passed after the used ones flew away.
  const gatingSeen = mine.some((r) => r.gating || isStandaloneKey(r.key));
  mine.forEach((r, order) => {
    seen.add(r.key);
    hand.lastPill.set(r.key, r);
    let c = hand.cards.get(r.key);
    if (r.state === "gm") { if (c) leave(c); return; }
    if (r.state === "applied") { if (c) leave(c, "play"); return; }
    if (!c) {
      const el = makeCard(r);
      el.classList.add("is-incoming");
      // In pill order, so the later card overlaps the earlier one as before.
      const next = [...hand.cards.values()].filter((x) => !x.leaving && x.order > order).sort((a, b) => a.order - b.order)[0];
      hand.clip.insertBefore(el, next?.el ?? hand.pass);
      c = { el, state: null, leaving: false, held: false, away: false, wasLive: false, carrierUuid: r.carrierUuid };
      hand.cards.set(r.key, c);
      toDeal.push(c);
    }
    c.order = order;
    c.gating = !!r.gating || isStandaloneKey(r.key);
    // Undecided again while held = the decision was cancelled or the host
    // turned it down: back into its slot, still live.
    // A dropped card parked over the action card slides home the same way.
    if (c.held && r.state === "live" && !isStandaloneKey(r.key)) { c.held = false; c.el.classList.remove("is-held"); unpark(c); }
    if (c.state !== r.state) {
      c.el.classList.remove("is-live", "is-busy", "is-off", "is-skipped");
      c.el.classList.add(`is-${r.state}`);
      // The reason IS the ribbon, in a word or two; the full sentence is on the
      // plate's description when the card is hovered.
      c.el.querySelector(".rxh-why").textContent = "";
      c.state = r.state;
    }
    // Kept current even when the state stays "off": the reason can change (a
    // re-gate after the next decision).
    const rib = c.el.querySelector(".rxh-ribbon");
    const ribText = r.state === "off" ? ribbonText(r.reason) : "";
    if (rib.textContent !== ribText) rib.textContent = ribText;
    c.reason = r.reason;
    // Passed over, or no longer applies after it was usable: back into the
    // deck. Taken back / applies again: drawn out of the deck again.
    if (r.state === "live") c.wasLive = true;
    const inDeck = r.state === "skipped" || (r.state === "off" && c.wasLive);
    if (inDeck && !c.away) goAway(c);
    else if (!inDeck && c.away) {
      c.away = false;
      c.el.classList.remove("is-away");
      c.el.classList.add("is-incoming");
      toDeal.push(c);
    }
  });
  // A pill that left the card (card closed / re-posted without it): back into
  // the deck — or, the one card just played from a standalone window, play it.
  for (const [key, c] of hand.cards) {
    if (seen.has(key)) continue;
    leave(c, c.held && isStandaloneKey(key) ? "play" : "back");
  }

  const cards = [...hand.cards.values()].filter((c) => !c.leaving);
  const gating = cards.filter((c) => c.gating);
  const live = gating.filter((c) => c.state === "live" && !c.held).length;
  const busy = gating.filter((c) => c.state === "busy" || c.held).length;
  const skipped = gating.filter((c) => c.state === "skipped").length;
  // Nothing of yours left to answer on this card. Skips you made can be taken
  // back; cards you used (or that can't be used) leave you passed for good.
  const settled = gatingSeen && live === 0 && busy === 0;
  if (settled) for (const c of cards) if (c.state === "off") leave(c);
  const dealPass = setPassShown(live + skipped > 0);
  hand.pass.classList.toggle("is-on", settled && skipped > 0);
  hand.pass.disabled = false;
  const passedNow = settled && skipped > 0;
  hand.pass.querySelector(".rxh-name .nm").textContent = passedNow ? "Passed" : "Pass";
  hand.pass.querySelector(".ps").textContent = passedNow
    ? "You passed on the rest. Click to take it back while the card is open."
    : `Skip ${live === 1 ? "the reaction" : `all ${live} reactions`} still open here.`;
  hand.pass.setAttribute("aria-label", settled && skipped > 0 ? "Passed. Click to take it back" : "Pass on every reaction left");
  hand.tag.classList.toggle("is-on", settled);
  unit.classList.toggle("rxh-has-hand", cards.length > 0);
  layoutHand();
  // Drawn out of the deck one after another, the Pass card last (it is dealt
  // the same way but is not one of the deck's cards).
  toDeal.forEach((c, i) => dealIn(c, i * DECK_STAGGER_MS));
  if (dealPass) {
    const p = hand.pass;
    deckDeal(p, toDeal.length * DECK_STAGGER_MS).catch(() => {})
      .finally(() => { if (hand.pass === p && hand.passShown) p.classList.remove("is-incoming"); });
  }
  // Cards dealt this pass slide in under a pointer that may be resting there.
  if (toDeal.length) holdPlateHover();
  deckSetHand(inHandCards().map((c) => c.carrierUuid).filter(Boolean));
}

function dealIn(c, delay) {
  const el = c.el;
  deckDeal(el, delay).catch(() => {})
    .finally(() => { if (c.el === el && !c.away && !c.leaving) el.classList.remove("is-incoming"); });
}

// The Pass card is dealt from the deck when there is something to answer and
// goes back into it when nothing is left. Returns true when it must be dealt.
function setPassShown(show) {
  const p = hand.pass;
  if (show === hand.passShown) return false;
  hand.passShown = show;
  if (show) {
    p.classList.remove("is-hidden");
    if (deckReady()) { p.classList.add("is-incoming"); return true; }
    p.classList.remove("is-incoming");
    return false;
  }
  if (deckReady() && !p.classList.contains("is-incoming")) deckReturn(p).catch(() => {});
  p.classList.add("is-hidden");
  if (deckReady()) p.classList.add("is-incoming");
  return false;
}

// Back into the deck, still part of this window (a Skip can be taken back).
function goAway(c) {
  c.away = true;
  hideDescription(c.el, { now: true });
  // A dropped card still parked over the action card goes into the deck from there
  // (one waiting in its slot as a badge: the badge goes, the hand card goes to the deck).
  if (c.parked && returnParkedToDeck(c)) { /* flying from where it was parked */ }
  else if (!c.el.classList.contains("is-incoming") && deckReady()) deckReturn(c.el).catch(() => {});
  c.el.classList.add("is-away");
  layoutHand();
}

// A card leaving the hand for good. "play": it turns into its icon and lands in
// the action card's Reactions box, or on your portrait from a standalone window.
// "back": into the deck, behind the plate.
function leave(c, how = "back") {
  if (c.leaving) return;
  c.leaving = true;
  hideDescription(c.el, { now: true });
  const key = c.el.dataset.key;
  const el = c.el;
  // A dropped card's copy is parked over the action card: it plays from there. One
  // tucked into its slot (the see-through badge) lands right there, no flight.
  const parked = how === "play" && c.parked?.isConnected ? c.parked : null;
  const inPlace = !!parked && isTucked(parked);
  // Not played (the card closed, a GM verdict): a parked copy goes into the deck from where it is.
  const sentParked = !parked && !!c.parked && returnParkedToDeck(c);
  const drop = () => { el.remove(); parked?.remove(); c.parked = null; if (hand.cards.get(key) === c) hand.cards.delete(key); };
  if (c.away || el.classList.contains("is-incoming") || !el.isConnected) drop();
  else if (deckReady()) {
    if (how === "play") {
      // In place, the landing takes the slot and the box over itself (takeOverPreview).
      if (inPlace) releasePreview(); else hidePreview({ now: true, keepRow: true });
      deckPlay(inPlace ? el : (parked ?? el), { carrierUuid: c.carrierUuid, pill: pillFor(key), inPlace }).catch(() => {}).finally(drop);
    }
    else { if (!sentParked) deckReturn(el).catch(() => {}); drop(); }
  } else {
    if (how === "play") glowActionCard(null);
    el.classList.add("is-leaving");
    setTimeout(drop, LEAVE_MS);
  }
  layoutHand();
  holdPlateHover();   // the rest of the hand closes up under a resting pointer
}

const deckReady = () => !!myUnit()?.querySelector(":scope > .rxd-fly");

export function glowActionCard(wrapper) {
  const card = (wrapper ?? document.getElementById(MIRROR_ROOT_ID))?.querySelector(".fud-bf-card");
  if (!card) return;
  const base = getComputedStyle(card).boxShadow;
  const keep = base && base !== "none" ? `${base}, ` : "";
  const lit = `${keep}0 0 0 3px rgba(226,194,126,.95), 0 0 30px 8px rgba(226,194,126,.75)`;
  const rest = `${keep}0 0 0 3px rgba(226,194,126,0), 0 0 30px 8px rgba(226,194,126,0)`;
  try { card._rxhGlow?.cancel(); } catch {}
  card._rxhGlow = card.animate([{ boxShadow: rest }, { boxShadow: lit, offset: 0.2 }, { boxShadow: rest }],
    { duration: GLOW_MS, easing: "ease-out" });
}

// ── acting through the pills ─────────────────────────────────────────────────
function pillFor(key) {
  const w = document.getElementById(MIRROR_ROOT_ID);
  if (!w) return null;
  return [...w.querySelectorAll(".fud-bf-reaction-pill")]
    .find((p) => `${p.dataset.fudReactionKey ?? ""}:${p.dataset.fudReactionCarrier ?? ""}` === key) ?? null;
}
function clickPill(pill, action) {
  const btn = pill?.querySelector(`[data-fud-reaction-action="${action}"]`);
  if (btn) { btn.click(); return true; }
  return false;
}

function useCard(key) {
  const c = hand.cards.get(key);
  if (!c || c.leaving || c.held || c.state !== "live") return;
  if (isStandaloneKey(key)) {
    const sa = windowFor(key);
    const cand = sa?.byKey.get(key);
    if (!sa || sa.done || !cand) return;
    sa.done = true;   // one answer per window; the rest of the hand folds away
    hold(c);
    try { sa.onPick?.(cand); } catch (e) { console.warn(TAG, "standalone onPick threw", e); }
    schedule();
    return;
  }
  if (!clickPill(pillFor(key), "apply")) return;
  // Held, not played: its decision (if any) opens now, and the card leaves
  // (and the action card glows) only when the host finalises it.
  hold(c);
  schedule();
}

function hold(c) {
  c.held = true;
  c.el.classList.add("is-held");
}

// ── drag and drop (reaction-drag.js) ─────────────────────────────────────────
const actionCardEl = () => document.getElementById(MIRROR_ROOT_ID)?.querySelector("#fud-battlefield-card-root.is-visible .fud-bf-card") ?? null;

// Tell the other players we picked a card up / let it go (display only). Through
// the pill, like Pass's "reopen": the action-card handler emits REACTION_HOLD.
function sendHold(key, on) {
  const pill = pillFor(key);
  if (!pill) return;
  const b = document.createElement("span");
  b.dataset.fudReactionAction = on ? "hold" : "unhold";
  b.hidden = true;
  pill.appendChild(b);
  try { b.click(); } finally { b.remove(); }
}

function dragHooks(key, el) {
  return {
    canStart: () => {
      const c = hand.cards.get(key);
      return !!c && c.el === el && !c.leaving && !c.held && !c.away && c.state === "live" && !isStandaloneKey(key) && !!actionCardEl() && !myUnit()?.classList.contains("is-open");
    },
    scale: () => handCardScale(el),
    home: () => handCardHome(el),
    zone: () => actionCardEl()?.getBoundingClientRect() ?? null,
    onPickUp: () => { hideDescription(el, { now: true }); sendHold(key, true); },
    onOver: (over) => { if (over) showPreview(key); else hidePreview(); },
    slotCentre: () => {
      const r = preview.slot?.isConnected ? preview.slot.getBoundingClientRect() : null;
      return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    },
    onDrop: (ghost) => {
      sendHold(key, false);
      const c = hand.cards.get(key);
      if (!c || c.el !== el || c.leaving || c.held || c.state !== "live") { hidePreview(); return false; }
      if (!clickPill(pillFor(key), "apply")) { hidePreview(); return false; }
      // The same Use as a click: held while its decision runs, it plays when the
      // host finalises it — from where it was dropped.
      c.parked = ghost;
      hold(c);
      schedule();
      return true;
    },
    // Accepted: the card tucks into the slot, which shows it as a see-through blinking badge.
    parkAt: () => {
      const slot = preview.slot?.isConnected ? preview.slot : null;
      const r = slot?.getBoundingClientRect();
      if (!r?.width) return null;
      const icon = el.querySelector(".emb img");
      slot.classList.add("is-pending");
      if (icon?.src) { const img = document.createElement("img"); img.src = icon.src; img.alt = ""; slot.replaceChildren(img); }
      return { rect: r, iconEl: icon };
    },
    onMiss: () => { sendHold(key, false); hidePreview(); },
  };
}

// Back from the action card into its slot (a cancelled decision, the host said
// no, or the card closed). `now`: no slide, it just goes.
function unpark(c, { now = false } = {}) {
  const g = c.parked;
  c.parked = null;
  if (!g) return;
  hidePreview();
  if (now) discardGhost(g, c.el);
  else sendHome(g, c.el).catch(() => {});
}

// The reaction no longer applies (moot, skipped, the card closed) while its copy is
// parked over the action card: that copy flies into the deck from where it is.
// Tucked into its slot instead: the badge goes and the copy with it; returns false
// so the caller sends the hand card into the deck the usual way. True = handled.
function returnParkedToDeck(c) {
  const g = c.parked;
  c.parked = null;
  hidePreview();
  c.el.classList.remove("rxdg-source");
  if (isTucked(g)) { discardGhost(g, c.el); return false; }
  const face = g?.isConnected ? g.querySelector(".rxh-card") : null;
  if (!face || !deckReady()) { discardGhost(g, c.el); return true; }
  // deckReturn measures the face before its first await, so hiding the copy now is safe.
  deckReturn(face).catch(() => {}).finally(() => g.remove());
  g.style.visibility = "hidden";
  return true;
}

function dropAllGhosts() {
  abortDrag();
  for (const c of hand.cards.values()) if (c.parked) { discardGhost(c.parked, c.el); c.parked = null; }
  hidePreview({ now: true });
}

// ── the empty slot shown while a card is over the action card ────────────────
// The Reactions box is not on the card until a reaction is in effect; while you
// hold a card over the card it opens with a dashed slot where your icon will go
// (next to the card's own hidden pill). `.rxh-preview` keeps the row showing
// (action-card.js CSS); the landing takes the box over (reaction-landing.js).
const preview = { row: null, slot: null, opened: false };
const BOX_PROPS = ["height", "marginTop", "marginBottom", "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"];
function showPreview(key) {
  const card = actionCardEl();
  const row = card?.querySelector(".fud-bf-reactions-row");
  const list = row?.querySelector(".fud-bf-reactions-list");
  if (!row || !list) return;
  if (preview.row !== row) hidePreview({ now: true });
  if (!preview.slot?.isConnected) {
    const slot = document.createElement("span");
    slot.className = "rxh-slot-preview";
    const pill = pillFor(key);
    if (pill?.parentElement === list) pill.after(slot); else list.appendChild(slot);
    preview.slot = slot;
  }
  if (preview.row === row) return;
  const wasShown = getComputedStyle(row).display !== "none";
  preview.row = row;
  preview.opened = !wasShown;
  row.getAnimations().filter((a) => a.id === "rxh-preview-box").forEach((a) => a.cancel());
  row.classList.add("rxh-preview");
  if (!wasShown && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const cs = getComputedStyle(row), open = {}, shut = {};
    for (const p of BOX_PROPS) { open[p] = cs[p]; shut[p] = "0px"; }
    row.style.overflow = "hidden";
    const a = row.animate([{ ...shut, opacity: 0 }, { ...open, opacity: 1 }], { id: "rxh-preview-box", duration: 200, easing: "cubic-bezier(.3,.7,.3,1)" });
    a.finished.then(() => { row.style.overflow = ""; }, () => { row.style.overflow = ""; });
  }
}
// Forget the preview without touching it: a landing in place is taking it over.
function releasePreview() { preview.slot = null; preview.row = null; preview.opened = false; }
function hidePreview({ now = false, keepRow = false } = {}) {
  preview.slot?.remove();
  preview.slot = null;
  const row = preview.row;
  if (!row) return;
  const opened = preview.opened;
  preview.row = null; preview.opened = false;
  row.getAnimations().filter((a) => a.id === "rxh-preview-box").forEach((a) => a.cancel());
  row.style.overflow = "";
  // keepRow: a landing is about to take the box over; it decides from the class.
  if (keepRow) return;
  if (!opened || now || matchMedia("(prefers-reduced-motion: reduce)").matches || !row.isConnected) { row.classList.remove("rxh-preview"); return; }
  const cs = getComputedStyle(row), open = {}, shut = {};
  for (const p of BOX_PROPS) { open[p] = cs[p]; shut[p] = "0px"; }
  row.style.overflow = "hidden";
  const a = row.animate([{ ...open, opacity: 1 }, { ...shut, opacity: 0 }], { id: "rxh-preview-box", duration: 180, easing: "ease-in", fill: "forwards" });
  const done = () => { row.style.overflow = ""; if (preview.row !== row) row.classList.remove("rxh-preview"); try { a.cancel(); } catch {} };
  a.finished.then(done, done);
}

function togglePass() {
  if (hand.pass?.disabled) return;
  const cards = [...hand.cards.entries()].filter(([, c]) => !c.leaving);
  const live = cards.filter(([, c]) => c.state === "live");
  const answerable = live.filter(([, c]) => c.gating && !c.held);
  if (answerable.length) {
    // Every open window with a card still to answer is passed (one Pass answers
    // the whole hand, whichever of your heroes the cards belong to).
    const passed = new Set();
    for (const [key] of answerable) {
      if (!isStandaloneKey(key)) continue;
      const sa = windowFor(key);
      if (!sa || sa.done || passed.has(sa) || typeof sa.onPass !== "function") continue;
      passed.add(sa);
      sa.done = true;
      try { sa.onPass(); } catch (e) { console.warn(TAG, "standalone onPass threw", e); }
    }
    answerable.filter(([key]) => !isStandaloneKey(key))
      .forEach(([key], i) => setTimeout(() => { clickPill(pillFor(key), "skip"); schedule(); }, i * PASS_STAGGER_MS));
    schedule();
    return;
  }
  // Take it back: one "reopen" per skipped card. The card has no visible
  // control for it; the mirror's delegated handler reads the action off a
  // momentary element inside the pill.
  for (const [key, c] of cards) {
    if (c.state !== "skipped") continue;
    const pill = pillFor(key);
    if (!pill) continue;
    const b = document.createElement("span");
    b.dataset.fudReactionAction = "reopen";
    b.hidden = true;
    pill.appendChild(b);
    b.click();
    b.remove();
  }
}

function onKey(ev) {
  if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.key !== "p" && ev.key !== "P") return;
  const t = ev.target;
  if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
  if (!hand.pass || hand.pass.classList.contains("is-hidden") || !isActive()) return;
  if (myUnit()?.classList.contains("is-open")) return;   // a picker has the drawer
  ev.preventDefault();
  togglePass();
}

// ── standalone windows (outside an action card) ─────────────────────────────
// One window per reaction-menu instance (one per reactor). A player who runs
// several heroes can have several open at once (Start of Conflict / Round ask
// every hero in parallel): they share the hand, and each answers its own window.
// A single slot here made a second window wipe the first one's cards while the
// host still waited on it. Records use the pill-record shape so syncHand deals
// them the same.
const _windows = new Set();   // { records, byKey, onPick, onPass, done }
const SA_PREFIX = "sa:";
const isStandaloneKey = (key) => String(key).startsWith(SA_PREFIX);
function windowFor(key) {
  for (const sa of _windows) if (!sa.done && sa.byKey.has(key)) return sa;
  return null;
}

/**
 * Deal a standalone reaction window into the hand. Returns a ReactionMenu
 * record ({ root, cleanup, updateDisabledLabels }), or null when Card mode is
 * not on for this client — the caller then opens the plate drawer as before.
 * Auto ("on") candidates are not dealt: they happen without a choice.
 *
 * The Start of Conflict window opens before the battle HUD has built your
 * plate. The window is held for the plate (PLATE_WAIT_MS); if no plate turns
 * up, `fallback()` opens the old UI and the record forwards to it.
 */
export function mountHandReaction({ candidates, onPick, onPass, label = "Reaction", disabledLabels = null, token = null, fallback = null } = {}) {
  if (game.user?.isGM || getClientOption("reactionUi") !== "card") return null;
  if (!myUnit() && typeof fallback !== "function") return null;
  const reactorUuid = token?.actor?.uuid ?? "";
  // Another of your heroes (not the plate's): the card says whose it is.
  const reactorId = token?.actor?.id ?? token?.document?.actorId ?? null;
  const plateId = myUnit()?.dataset.actorId ?? game.user?.character?.id ?? null;
  const whose = reactorId && plateId && reactorId !== plateId ? (token?.name || token?.actor?.name || "") : "";
  const live = (candidates ?? []).filter((c) => c && c.mode !== "on");
  if (!live.length) return null;
  const sa = { records: [], byKey: new Map(), onPick, onPass, done: false };
  const build = (disabled) => {
    const reasons = new Map(Object.entries(disabled ?? {}));
    sa.byKey.clear();
    sa.records = live.map((c) => {
      const key = `${SA_PREFIX}${c.carrierUuid ?? ""}::${c.rowKey ?? ""}`;
      sa.byKey.set(key, c);
      const why = reasons.get(`${c.carrierUuid}::${c.rowKey}`) ?? null;
      return {
        key, rowKey: c.rowKey ?? "", carrierUuid: c.carrierUuid ?? "",
        owner: game.user?.id ?? "", mine: true, reactorUuid,
        name: c.carrierName ?? "Reaction", icon: c.carrierImg ?? "", desc: c.carrierDescription ?? "",
        from: c.carrierFrom ?? null, target: c.carrierTarget,
        type: `${whose || "Reaction"} · ${label}`, reason: why ? String(why) : "", state: why ? "off" : "live",
      };
    });
  };
  build(disabledLabels);
  _windows.add(sa);
  let fb = null;   // the old UI, when the plate never came
  if (!myUnit()) {
    const t0 = Date.now();
    const wait = setInterval(() => {
      if (!_windows.has(sa)) { clearInterval(wait); return; }
      if (myUnit()) { clearInterval(wait); schedule(); return; }
      if (Date.now() - t0 < PLATE_WAIT_MS) return;
      clearInterval(wait);
      _windows.delete(sa);
      console.warn(TAG, `no plate after ${PLATE_WAIT_MS} ms — "${label}" opens in the old UI`);
      try { fb = fallback() ?? null; } catch (e) { console.warn(TAG, "fallback threw", e); }
    }, 150);
  }
  schedule();
  return {
    root: null,
    cleanup() {
      if (fb) { try { fb.cleanup?.(); } catch {} return; }
      _windows.delete(sa);
      schedule();
    },
    updateDisabledLabels(next) {
      if (fb) { fb.updateDisabledLabels?.(next); return; }
      build(next);
      schedule();
    },
  };
}

function standaloneRecords() {
  const out = [], seen = new Set();
  for (const sa of _windows) {
    if (sa.done) continue;
    for (const r of sa.records) if (!seen.has(r.key)) { seen.add(r.key); out.push(r); }
  }
  return out;
}

// ── allies: glow, small cards, Passed / Done ─────────────────────────────────
const allies = new Map();   // actorId → { minis: Map(key → el), had: bool, applied: bool }

// A player's Foundry user colour, for their holding glow and their comet.
function userTint(userId) {
  const c = userId ? game.users?.get(userId)?.color : null;
  const css = c?.css ?? (typeof c === "string" ? c : null);
  return /^#[0-9a-f]{6}$/i.test(String(css ?? "")) ? css : "#e2c27e";
}

function allyCardFor(actorId) {
  return actorId ? document.querySelector(`.dhud-root .dhud-card[data-actor-id="${CSS.escape(actorId)}"]`) : null;
}

function syncAllies(pills, wrapper) {
  const byActor = new Map();
  for (const r of pills) {
    if (r.mine || !r.reactorUuid || r.state === "off") continue;
    const id = actorFromUuid(r.reactorUuid)?.id;
    if (!id) continue;
    if (!byActor.has(id)) byActor.set(id, []);
    byActor.get(id).push(r);
  }
  for (const id of new Set([...allies.keys(), ...byActor.keys()])) {
    const card = allyCardFor(id);
    const rs = byActor.get(id) ?? [];
    let a = allies.get(id);
    if (!a) { a = { minis: new Map() }; allies.set(id, a); }
    if (!card) continue;
    // Their small cards stand behind the panel and rise out from behind it.
    let box = card.querySelector(":scope > .rxh-minis");
    if (!box) {
      box = document.createElement("div");
      box.className = "rxh-minis";
      card.appendChild(box);
      a.minis.clear();
    }
    let tag = card.querySelector(":scope > .rxh-tag");
    if (!tag) {
      tag = document.createElement("span");
      tag.className = "rxh-tag";
      card.appendChild(tag);
    }
    const pending = rs.filter((r) => r.state === "live" || r.state === "busy");
    const applied = rs.some((r) => r.state === "applied");
    const seen = new Set();
    let dealt = 0;
    for (const r of pending) {
      seen.add(r.key);
      let m = a.minis.get(r.key);
      if (!m) {
        m = document.createElement("span");
        m.className = "rxh-mini is-dealt";
        m.style.setProperty("--d", `${120 + dealt++ * DEAL_STAGGER_MS}ms`);
        if (r.icon) m.innerHTML = `<img src="${esc(r.icon)}" alt="">`;
        const who = actorFromUuid(r.reactorUuid)?.name;
        const hoverRec = { ...r, kind: who ? `${who}'s reaction` : "Reaction" };
        m.addEventListener("pointerenter", () => showDescription(hoverRec, m));
        m.addEventListener("pointerleave", () => hideDescription(m));
        box.appendChild(m);
        a.minis.set(r.key, m);
      }
      // The ally's own decision (a target, an option) is open on their screen.
      m.classList.toggle("is-busy", r.state === "busy");
      // They are holding this card in a drag: it lifts and breathes in their colour.
      m.style.setProperty("--rxh-tint", userTint(r.owner));
      m.classList.toggle("is-holding", r.holding && r.state === "live");
    }
    for (const [key, m] of a.minis) {
      if (seen.has(key)) continue;
      a.minis.delete(key);
      hideDescription(m, { now: true });
      const r = rs.find((x) => x.key === key);
      if (r?.state === "applied") {
        // A particle comet in the ally's colour, from their panel into the slot.
        m.classList.remove("is-holding");
        flyComet({ from: m, iconEl: m.querySelector("img"), pill: r.el, tint: userTint(r.owner), power: 0.6 })
          .then((flew) => { if (!flew) glowActionCard(wrapper); })
          .catch(() => {})
          .finally(() => m.remove());
        continue;
      }
      m.classList.add("is-leaving");
      setTimeout(() => m.remove(), LEAVE_MS + 40);
    }
    deckSetAllyHand(id, pending.map((r) => r.carrierUuid).filter(Boolean));
    const row = [...a.minis.values()];
    const step = row.length > 1 ? Math.min(MINI_W + MINI_GAP, (MINI_ROOM - MINI_W) / (row.length - 1)) : 0;
    row.forEach((m, i) => { m.style.left = `${Math.round(i * step)}px`; });
    const deciding = pending.length > 0;
    const answered = rs.length > 0 && !deciding;
    card.classList.toggle("rxh-deciding", deciding);
    tag.innerHTML = `${CHECK}${applied ? "Done" : "Passed"}`;
    tag.classList.toggle("is-on", answered);
  }
}

function clearAllies() {
  for (const [id, a] of allies) {
    const card = allyCardFor(id);
    card?.classList.remove("rxh-deciding");
    card?.querySelector(":scope > .rxh-tag")?.classList.remove("is-on");
    for (const m of a.minis.values()) { m.classList.add("is-leaving"); setTimeout(() => m.remove(), LEAVE_MS + 40); }
    deckSetAllyHand(id, []);
  }
  allies.clear();
}

// ── the loop ─────────────────────────────────────────────────────────────────
let _queued = false;
let _wrapperObs = null;
let _observed = null;
let _closeT = null;

function schedule() {
  if (_queued) return;
  _queued = true;
  requestAnimationFrame(() => { _queued = false; sync(); });
}

function observeWrapper(w) {
  if (_observed === w) return;
  _wrapperObs?.disconnect();
  _observed = w;
  if (!w) return;
  _wrapperObs = new MutationObserver(schedule);
  _wrapperObs.observe(w, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["class", "data-fud-reaction-pending", "data-fud-reaction-submitting", "data-fud-reaction-moot", "data-fud-reaction-holding"],
  });
}

function sync() {
  const active = isActive();
  document.body.classList.toggle(BODY_CLASS, active);
  const w = document.getElementById(MIRROR_ROOT_ID);
  observeWrapper(w);
  if (!active) { teardown(); return; }
  const sa = standaloneRecords();
  if (!w) {
    if (_windows.size) {
      clearTimeout(_closeT); _closeT = null;
      try { syncHand(sa, null); } catch (e) { console.warn(TAG, "hand sync failed", e); }
      return;
    }
    // The card closed (or is being re-posted): give a re-post a moment to land
    // so the same reactions are not dealt twice, then fold the hand away.
    if (!_closeT) _closeT = setTimeout(() => { _closeT = null; if (!document.getElementById(MIRROR_ROOT_ID)) { syncHand(standaloneRecords(), null); clearAllies(); } }, 400);
    return;
  }
  clearTimeout(_closeT); _closeT = null;
  // The card holds itself back until the plate has settled (plateSettled); the
  // hand waits with it, so both arrive together after the drawer has folded.
  // The wrapper observer re-runs this when the card's root gains is-visible.
  const cardRoot = w.querySelector("#fud-battlefield-card-root");
  if (cardRoot && !cardRoot.classList.contains("is-visible")) return;
  const pills = readPills(w);
  try { syncHand([...pills, ...sa], w); } catch (e) { console.warn(TAG, "hand sync failed", e); }
  try { syncAllies(pills, w); } catch (e) { console.warn(TAG, "ally sync failed", e); }
}

function teardown() {
  dropAllGhosts();
  if (hand.clip) {
    const cardRoot = document.querySelector(`#${MIRROR_ROOT_ID} #fud-battlefield-card-root`);
    if (cardRoot) cardRoot.style.left = "";
    hand.clip.remove();
    hand.tag?.remove();
    hand.clip = hand.pass = hand.tag = null;
    hand.cards.clear();
    hand.passShown = false;
    deckSetHand([]);
    document.querySelector(".dhud-plate-root .dhud-unit")?.classList.remove("rxh-has-hand");
  }
  clearAllies();
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = CSS_TEXT;
  document.head.appendChild(st);
}

Hooks.once("ready", () => {
  injectStyles();
  // So the first landing of a session makes its sound on time.
  if (!game.user?.isGM) { preloadLandingCue(); preloadDragCues(); }
  // The mirror card is a direct child of <body>; watch only that level.
  new MutationObserver(schedule).observe(document.body, { childList: true });
  Hooks.on("fuClientOptionChanged", ({ key }) => { if (key === "reactionUi") schedule(); });
  window.addEventListener("keydown", onKey);
  // The HUD rebuilds on its own schedule (resize, roster changes); a slow
  // heartbeat re-attaches the hand and ally marks to whatever is current.
  setInterval(() => { if (document.getElementById(MIRROR_ROOT_ID) || hand.clip || _windows.size) schedule(); }, 1000);
  schedule();
});

const CSS_TEXT = `
/* Card mode: the action card shows its reactions as icons only (action-card.js,
   body.fud-rx-hand) — the hand is where they are answered. The pills stay in
   the DOM: the hand acts through them. */

/* ── the hand: cards tucked behind the plate, name bands peeking ── */
.rxh-clip {
  position: absolute; left: 0; right: -30px; top: -${CLIP_TOP}px; bottom: 0;
  overflow: hidden; z-index: -1; pointer-events: none;
  transition: opacity 220ms ease, transform 260ms ease;
}
.dhud-unit.is-open .rxh-clip { opacity: 0; transform: translateY(60px); }
/* The plate's card (portrait flipped to a description) draws OVER a centred
   action card rather than either one moving. */
.dhud-plate-root:has(.dhud-pcard.is-skill) { z-index: 96; }
.dhud-unit.is-open .rxh-clip * { pointer-events: none !important; }
.dhud-unit.rxh-has-hand .dhud-take, .dhud-unit.rxh-has-hand .dhud-wait { display: none !important; }
.rxh-card {
  position: absolute; top: ${CARD_TOP}px; width: ${CARD_W}px; height: ${CARD_H}px; box-sizing: border-box; padding: 4px;
  border-radius: 12px; background: #3a3228; border: 2px solid #b7935a; box-shadow: 0 10px 24px rgba(0,0,0,.5);
  transform-origin: bottom center; pointer-events: auto;
  transition: transform 220ms cubic-bezier(.2,.8,.2,1), translate 220ms ease, left 340ms cubic-bezier(.3,.7,.3,1), filter 300ms ease;
  font-family: "Inter", "Signika", "Segoe UI", system-ui, sans-serif; color: #3a3228;
}
/* A raised card reads in front of the action card (z 95), which it can reach
   at smaller window sizes; the plate goes back under it when the hover ends. */
.dhud-plate-root:has(.rxh-card:hover) { z-index: 96; }
.rxh-card:hover { z-index: 10; transform: translateY(-28px) scale(1.12); box-shadow: 0 0 0 2px #d5b67a, 0 18px 40px rgba(0,0,0,.6); }
/* The raised card keeps its old footprint as hover area: a strip below it
   reaches back down to the plate, so a pointer resting in the gap the lift
   opened doesn't drop the card (and raise it again, back and forth). Local px,
   scaled with the card: 32 x 1.12 > the 28 px lift. */
.rxh-card::after, .rxh-pass::after { content: ""; position: absolute; left: 0; right: 0; top: 100%; height: 0; }
.rxh-card:hover::after, .rxh-pass:hover::after { height: 32px; }
.rxh-card.is-held::after { height: 44px; }
.rxh-card:has(~ .rxh-card:hover) { translate: -22px 0; }
.rxh-card:hover ~ .rxh-card { translate: 22px 0; }
@keyframes rxhDeal {
  from { transform: translateX(64px) scale(.96); opacity: 0; }
  45%  { opacity: 1; }
  70%  { transform: translateX(-7px) scale(1.01); }
  to   { transform: none; opacity: 1; }
}
.rxh-card.is-dealt { animation: rxhDeal ${DEAL_MS}ms cubic-bezier(.2,.9,.3,1) var(--d, 0ms) backwards; }
.rxh-face {
  position: relative; height: 100%; box-sizing: border-box; border-radius: 8px; overflow: hidden;
  display: flex; flex-direction: column; background: linear-gradient(180deg, #fbf6ea, #efe5cf);
}
.rxh-face::after { content: ""; position: absolute; inset: 3px; border: 1px solid rgba(183,147,90,.55); border-radius: 6px; pointer-events: none; }
.rxh-name {
  flex: none; height: 34px; box-sizing: border-box; padding: 0 9px; display: flex; align-items: center;
  background: #3a3228; color: #f6f1e6; border-bottom: 2px solid #b7935a; font: 800 13px/1.15 "Inter", "Signika", sans-serif;
}
.rxh-name .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rxh-card.is-live .rxh-name {
  background: linear-gradient(180deg, #c4473a, #8e2219 60%, #741a14); border-bottom-color: #e2c27e;
  box-shadow: inset 0 0 0 1px rgba(255,220,180,.35), 0 0 16px 3px rgba(222,66,46,.6);
}
@keyframes rxhGlow { from { box-shadow: 0 0 10px 2px rgba(222,66,46,.5); } to { box-shadow: 0 0 22px 6px rgba(232,72,50,.78); } }
.rxh-card.is-live::before {
  content: ""; position: absolute; left: -2px; right: -2px; top: -2px; height: 40px; border-radius: 12px 12px 4px 4px;
  pointer-events: none; animation: rxhGlow 3.4s ease-in-out infinite alternate;
}
.rxh-art { position: relative; flex: none; height: 52px; background: #d9c9a8; overflow: hidden; border-bottom: 1px solid rgba(122,106,85,.5); }
.rxh-art .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 18%; border: none; }
.rxh-art .emb { position: absolute; left: 7px; bottom: 6px; width: 34px; height: 34px; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 2px #b7935a, 0 2px 6px rgba(0,0,0,.35); }
.rxh-art .emb img { width: 100%; height: 100%; object-fit: cover; display: block; border: none; }
.rxh-type { flex: none; padding: 5px 10px 3px; font: 800 9px "Inter", "Signika", sans-serif; letter-spacing: .1em; text-transform: uppercase; color: #7a6a55; }
.rxh-info { flex: 1 1 auto; min-height: 0; overflow: hidden; padding: 0 9px 8px; display: flex; flex-direction: column; gap: 6px; }
.rxh-row { display: flex; flex-direction: column; gap: 1px; }
.rxh-row[hidden] { display: none; }
.rxh-row .k { font: 800 8px "Inter", "Signika", sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #8a7d68; }
.rxh-row .v { font: 600 10.5px/13px "Inter", "Signika", sans-serif; color: #3a3228;
  display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.rxh-row.is-cost .v { font-weight: 800; }
.rxh-why:empty { display: none; }
.rxh-why { margin-top: auto; font: 700 10px/13px "Inter", "Signika", sans-serif; color: #a3241b; }
.rxh-card.is-live { cursor: pointer; }
.rxh-card:not(.is-live) { cursor: default; }
/* Can't be used (no target, can't pay, no longer applies): say so on hover. */
.rxh-card.is-off, .rxh-card.is-off * { cursor: not-allowed; }
.rxh-card.is-busy { filter: saturate(.7); }
/* Used, waiting on its decision / the host: lifted in its own slot. */
.rxh-card.is-held, .rxh-card.is-held:hover { transform: translateY(-40px); z-index: 5; box-shadow: 0 0 0 2px #e2c27e, 0 0 22px 4px rgba(226,194,126,.75), 0 12px 26px rgba(0,0,0,.5); }
.rxh-card.is-busy .rxh-name::after { content: "…"; margin-left: 4px; }
/* Dim the face, not the ribbon and the reason, which now live inside it (so
   the ribbon is clipped to the card's rounded edge instead of sticking out). */
.rxh-card.is-off .rxh-face > :not(.rxh-ribbon):not(.rxh-info), .rxh-card.is-off .rxh-row { filter: grayscale(.55); opacity: .8; }
.rxh-ribbon { display: none; }
.rxh-card.is-off .rxh-ribbon {
  display: block; position: absolute; left: -20px; top: 58px; width: 196px; transform: rotate(-14deg); text-align: center; padding: 3px 0;
  background: #b3261e; color: #fff3e6; font: 800 12px "Inter", "Signika", sans-serif; letter-spacing: .14em; text-transform: uppercase;
  box-shadow: 0 2px 6px rgba(0,0,0,.35); z-index: 2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rxh-card.is-skipped, .rxh-card.is-skipped:hover { transform: translateY(150px); filter: saturate(.35) brightness(.8); box-shadow: 0 6px 14px rgba(0,0,0,.4); pointer-events: none; }
@keyframes rxhLeave { to { transform: translateX(-40px); opacity: 0; } }
.rxh-card.is-leaving { animation: rxhLeave ${LEAVE_MS}ms cubic-bezier(.4,0,.6,1) forwards; pointer-events: none; }

/* Pass: the last card of the hand */
.rxh-pass {
  position: absolute; top: ${CARD_TOP}px; width: ${PASS_W}px; height: ${CARD_H}px; box-sizing: border-box; padding: 4px; margin: 0;
  border-radius: 12px; background: #3a3228; border: 2px solid #b7935a; box-shadow: 0 10px 24px rgba(0,0,0,.5);
  pointer-events: auto; cursor: pointer; transform-origin: bottom center;
  font-family: "Inter", "Signika", "Segoe UI", system-ui, sans-serif; color: #3a3228;
  transition: left 340ms cubic-bezier(.3,.7,.3,1), transform 220ms cubic-bezier(.2,.8,.2,1), opacity 200ms ease;
}
.rxh-pass:hover { transform: translateY(-28px) scale(1.12); box-shadow: 0 0 0 2px #d5b67a, 0 18px 40px rgba(0,0,0,.6); z-index: 10; }
.rxh-pass.is-hidden { opacity: 0; pointer-events: none; }
.rxh-pass .rxh-name { justify-content: space-between; gap: 6px; }
.rxh-pass .hk { font: 700 10px "Inter", "Signika", sans-serif; padding: 2px 5px; border-radius: 3px; color: #d5c7a8; background: rgba(255,255,255,.12); }
.rxh-pass .rxh-part { display: grid; place-items: center; color: #7a6a55; background: linear-gradient(180deg, #e6dbc2, #d9c9a8); }
.rxh-pass.is-on .rxh-name { background: linear-gradient(180deg, #c9a45e, #9c7a3c); color: #2e271f; }
.rxh-pass.is-on .rxh-part { color: #9c7a3c; }
.rxh-pass.is-on .rxh-face { filter: saturate(.8); }
.rxh-pass.is-on .hk { display: none; }

/* your own PASSED tag, and the allies' */
.rxh-mytag, .rxh-tag {
  position: absolute; z-index: 6; display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px 2px 6px; border-radius: 5px;
  background: #3a3228; border: 1.5px solid #b7935a; color: #f6f1e6; font: 800 10px "Inter", "Signika", sans-serif;
  letter-spacing: .12em; text-transform: uppercase; pointer-events: none;
  opacity: 0; transform: scale(1.7); transition: opacity 160ms ease, transform 260ms cubic-bezier(.3,1.6,.5,1);
}
.rxh-mytag { left: 96px; top: -13px; }
.rxh-tag { right: 10px; top: -12px; }
.rxh-mytag.is-on, .rxh-tag.is-on { opacity: 1; transform: none; }

/* allies: glow while deciding, a straight row of small cards behind the panel; the icon is the card */
@keyframes rxhAlly {
  from { box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 8px 22px rgba(0,0,0,.42), 0 0 10px 2px rgba(222,66,46,.5); }
  to   { box-shadow: 0 0 0 1px rgba(255,255,255,.7) inset, 0 8px 22px rgba(0,0,0,.42), 0 0 26px 8px rgba(232,72,50,.8); }
}
.dhud-card.rxh-deciding { animation: rxhAlly 3.4s ease-in-out infinite alternate; }
.rxh-minis { position: absolute; left: ${MINI_LEFT}px; top: ${MINI_TOP}px; width: ${MINI_ROOM}px; height: ${MINI_H}px; z-index: -1; pointer-events: none; }
.rxh-mini {
  position: absolute; top: 0; width: ${MINI_W}px; height: ${MINI_H}px; box-sizing: border-box; border-radius: 7px; border: 1.5px solid #e2c27e;
  background: linear-gradient(180deg, #c4473a, #8e2219 60%, #741a14); box-shadow: 0 3px 8px rgba(0,0,0,.5);
  display: flex; justify-content: center; padding-top: 2.5px; pointer-events: auto; cursor: default;
  transition: left 300ms ease, translate 160ms ease, box-shadow 160ms ease;
}
.rxh-mini img { width: 38px; height: 38px; object-fit: cover; border-radius: 5px; box-shadow: 0 0 0 1px #e2c27e; border: none; display: block; }
.rxh-mini:hover { translate: 0 -6px; }
/* The ally is making this reaction's decision on their own screen. */
.rxh-mini.is-busy, .rxh-mini.is-busy:hover { translate: 0 -8px; box-shadow: 0 0 0 2px #e2c27e, 0 0 16px 4px rgba(226,194,126,.85), 0 4px 10px rgba(0,0,0,.5); }
/* The ally is holding this card in a drag on their screen: lifted, breathing in their user colour. */
@keyframes rxhHolding {
  from { box-shadow: 0 0 0 2px var(--rxh-tint, #e2c27e), 0 0 8px 2px var(--rxh-tint, #e2c27e), 0 4px 10px rgba(0,0,0,.5); }
  to   { box-shadow: 0 0 0 2px var(--rxh-tint, #e2c27e), 0 0 20px 6px var(--rxh-tint, #e2c27e), 0 4px 10px rgba(0,0,0,.5); }
}
.rxh-mini.is-holding, .rxh-mini.is-holding:hover { translate: 0 -12px; border-color: var(--rxh-tint, #e2c27e); animation: rxhHolding 1100ms ease-in-out infinite alternate; }
/* The empty slot on the action card while your card is over it. */
@keyframes rxhSlotPulse { from { background: rgba(255,255,255,.12); } to { background: rgba(255,255,255,.45); } }
.fud-bf-card .rxh-slot-preview { flex: 0 0 auto; width: 32px; height: 32px; box-sizing: border-box; border-radius: 7px;
  outline: 2px dashed #e2c27e; outline-offset: -2px; animation: rxhSlotPulse 700ms ease-in-out infinite alternate; }
/* Dropped: your card waits in its slot as a see-through badge that blinks until the host confirms. */
@keyframes rxhSlotIn { from { opacity: 0; scale: .6; } }
@keyframes rxhSlotWait { from { opacity: .3; } to { opacity: .75; } }
.fud-bf-card .rxh-slot-preview.is-pending { animation: none; background: rgba(255,255,255,.14); overflow: hidden; }
.fud-bf-card .rxh-slot-preview.is-pending img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 6px; pointer-events: none;
  opacity: .75; animation: rxhSlotIn 150ms ease-out 110ms backwards, rxhSlotWait 650ms ease-in-out 260ms infinite alternate; }
@keyframes rxhMiniUp { from { translate: 0 72px; } 70% { translate: 0 -4px; } to { translate: 0 0; } }
@keyframes rxhMiniDown { to { translate: 0 72px; } }
.rxh-mini.is-dealt { animation: rxhMiniUp 340ms cubic-bezier(.2,.9,.3,1) var(--d, 0ms) backwards; }
.rxh-mini.is-leaving { animation: rxhMiniDown 260ms ease-in forwards; pointer-events: none; }

/* in flight, above everything */

/* Reduced motion: nothing moves — cards fade in and out, hover raises at once. */
@media (prefers-reduced-motion: reduce) {
  .rxh-card, .rxh-pass { transition: none; }
  @keyframes rxhFade { from { opacity: 0; } }
  @keyframes rxhOut { to { opacity: 0; } }
  .rxh-card.is-dealt, .rxh-mini.is-dealt { animation: rxhFade 220ms ease var(--d, 0ms) backwards; }
  .rxh-card.is-leaving, .rxh-mini.is-leaving { animation: rxhOut ${LEAVE_MS}ms ease forwards; }
  .rxh-card.is-skipped, .rxh-card.is-skipped:hover, .rxh-card.is-held { transform: none; }
  .rxh-mini { transition: box-shadow 160ms ease; }
  .rxh-mini:hover, .rxh-mini.is-busy, .rxh-mini.is-busy:hover, .rxh-mini.is-holding, .rxh-mini.is-holding:hover { translate: none; }
  .rxh-mini.is-holding { animation: none; box-shadow: 0 0 0 2px var(--rxh-tint, #e2c27e), 0 0 14px 4px var(--rxh-tint, #e2c27e); }
  .fud-bf-card .rxh-slot-preview { animation: none; background: rgba(255,255,255,.3); }
  .fud-bf-card .rxh-slot-preview.is-pending img { animation: none; opacity: .55; }
  .rxh-mytag, .rxh-tag { transform: none !important; }
  .dhud-unit.is-open .rxh-clip { transform: none; }
}
`;
