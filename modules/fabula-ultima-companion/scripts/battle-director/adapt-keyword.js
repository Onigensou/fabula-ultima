// scripts/battle-director/adapt-keyword.js
// Aenigma of Adaptation (2026-12-20): "When you get hit by an attack, skill or spell,
// if the triggering action has keywords, choose one of that keyword. This weapon gain
// the chosen keyword until its next attack or until you've chosen a new keyword."
//
// The pieces, all keyed off ONE flag on the weapon Item:
//   flags.fabula-ultima-companion.adaptedKeyword = { keyword, label, key }
//     keyword — the token as the engine reads it in action_keywords ("pierce", "chain 2")
//     label   — what the player sees ("Pierce", "Chain 2")
//     key     — the keyword's registry uuid (the card chip / tooltip)
//   - state-handlers (creature_hit_by_action) stamps the action's adaptable keywords on
//     the trigger payload: `actionKeywordList` (ACTION_KEYWORD_COUNT reads its length).
//   - skill-effects `adapt_weapon_keyword` asks the bearer to pick one, writes the flag on
//     the weapon that holds the passive (its `system.container`).
//   - snapshot folds the flag into the weapon's actionKeywords + shows it as a card chip.
//   - state-handlers clears it once an Attack with that weapon resolves.
//
// Pure apart from reading the registry + an Item's flags: unit-testable offline.

import { lookupTerm, lookupLinkTerm } from "./keyword-registry.js";

export const NS = "fabula-ultima-companion";
export const ADAPT_FLAG = "adaptedKeyword";

// Keywords a weapon can meaningfully carry on an action. Registry labels, lower-cased.
// Left out on purpose: class resources and gauges (Heat, Model, Bravery Point…), targeting
// / range words (Melee, Range, Magic Damage), the Shield buffs, Flying (a creature trait),
// Cast (a spell's own casting), Silent (presentation only), and weapon-structure keywords
// (Double Strike, Transform, Versatile, Quickchange) that need the weapon built for them.
const ADAPTABLE = new Set([
  "multi", "combo", "chain", "overflow", "pierce", "drain", "trigger", "mana burn", "crush",
  "expose", "backstab", "blitz", "benign", "massive", "roulette", "unleash", "desperation",
  "innate", "cripple", "execute", "exploit", "feint", "homing", "thievery", "snipe", "trick",
  "fickle", "conquer", "weighted",
]);

const clean = (s) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/**
 * One raw keyword token (as in action_keywords: "pierce", "chain 8 volley",
 * "mana burn") → { keyword, label, key, icon } or null when it is not an
 * adaptable keyword. The longest leading run of words that names a registry
 * keyword wins; a plain number right after it is kept in the label ("Chain 8").
 */
export function adaptableTerm(token) {
  const raw = clean(token).toLowerCase();
  if (!raw) return null;
  const words = raw.split(" ");
  for (let n = words.length; n >= 1; n--) {
    const head = words.slice(0, n).join(" ");
    if (!ADAPTABLE.has(head)) continue;
    const entry = lookupTerm(head);
    const base = entry?.label ?? head.replace(/\b\w/g, (c) => c.toUpperCase());
    const num = /^\d+$/.test(words[n] ?? "") ? ` ${words[n]}` : "";
    return { keyword: raw, label: base + num, key: entry?.key ?? null, icon: entry?.icon ?? null };
  }
  return null;
}

/** Keyword links in a description (the chips the action card shows), as adaptable terms. */
export function descriptionKeywordTokens(html) {
  const out = [];
  const s = String(html ?? "");
  const re = /<a\b[^>]*data-uuid="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(s))) {
    const entry = lookupLinkTerm(m[1], clean(m[2]));
    if (!entry || (entry.category !== "keyword" && entry.category !== "equipment") || entry.resource) continue;
    const label = String(entry.label ?? "").toLowerCase();
    if (ADAPTABLE.has(label)) out.push(label);
  }
  return out;
}

/**
 * The triggering action's adaptable keywords: engine tokens first (they carry the
 * numbers, "chain 2"), then keywords only named in its description. One per label.
 */
export function adaptableKeywords(tokens = [], descriptionHtml = "") {
  const seen = new Set();
  const out = [];
  const add = (t) => {
    const term = adaptableTerm(t);
    if (!term) return;
    const id = term.label.replace(/\s+\d+$/, "").toLowerCase();
    if (seen.has(id)) return;
    seen.add(id);
    out.push(term);
  };
  for (const t of tokens ?? []) for (const part of String(t ?? "").split(/[,\n]+/)) add(part);
  for (const t of descriptionKeywordTokens(descriptionHtml)) add(t);
  return out;
}

/** The keyword a weapon Item currently holds from Aenigma, or null. */
export function adaptedKeywordOf(item) {
  const v = item?.flags?.[NS]?.[ADAPT_FLAG] ?? null;
  return v && typeof v === "object" && String(v.keyword ?? "").trim() ? v : null;
}

/** action_keywords text with the adapted keyword folded in ("" stays "" when none). */
export function withAdaptedKeyword(actionKeywords, item) {
  const a = adaptedKeywordOf(item);
  const base = String(actionKeywords ?? "");
  if (!a) return base;
  return [base, a.keyword].map((x) => x.trim()).filter(Boolean).join(", ");
}

/** The adapted keyword as a content link appended to the weapon's effect text (a card chip). */
export function withAdaptedKeywordHtml(descriptionHtml, item) {
  const a = adaptedKeywordOf(item);
  const base = String(descriptionHtml ?? "");
  if (!a) return base;
  const label = String(a.label ?? a.keyword).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const key = String(a.key ?? "");
  const m = /^JournalEntry\.([A-Za-z0-9]+)$/.exec(key);
  const link = m
    ? `<a class="content-link" data-uuid="${key}" data-id="${m[1]}" data-type="JournalEntry">${label}</a>`
    : `<strong>${label}</strong>`;
  return `${base}<p>${link}</p>`;
}
