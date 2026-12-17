// scripts/gourmet/gourmet-fxtext.js
// Eye-catch formatting for Gourmet effect text (user 12-17), in the game's own styles:
//   - element words  -> the linked-text @Dmg[...] chip (same icon + colour as item cards)
//   - attribute dice -> the actor sheet's attribute icon + DEX/INS/MIG/WLP + an up/down arrow
// tagEffect() works on ALREADY-ESCAPED text and returns HTML for renderLinkedText.

import { DAMAGE } from "../linked-text/lt-terms.js";

const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Item%20Icon/";
/** The actor sheet's attribute icons (Attributes panel). */
export const ATTR = Object.freeze({
  Dexterity: { abbr: "DEX", img: FORGE + "boot.png" },
  Insight:   { abbr: "INS", img: FORGE + "book.png" },
  Might:     { abbr: "MIG", img: FORGE + "asan.png" },
  Willpower: { abbr: "WLP", img: FORGE + "stat.png" },
});
const ELEM_RE = /\b(physical|air|bolt|dark|earth|fire|ice|light|poison)\b/gi;
const ATTR_RE = /\b(Dexterity|Insight|Might|Willpower) \+1 die size/g;
const cap1 = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1).toLowerCase();

/** Attribute die chip: sheet icon + abbreviation + arrow (dir > 0 up, < 0 down). */
export function attrChip(name, dir = 1) {
  const a = ATTR[name] ?? ATTR[cap1(name)];
  if (!a) return String(name ?? "");
  const up = dir >= 0;
  return `<span class="gx-attr ${up ? "is-up" : "is-down"}"><img src="${a.img}" alt="">${a.abbr}<i class="fa-solid ${up ? "fa-arrow-up" : "fa-arrow-down"}" aria-hidden="true"></i></span>`;
}
/** Element chip for tight spots (grid cells): the @Dmg icon + colour, no link. */
export function elemChip(el) {
  const d = DAMAGE[String(el ?? "").toLowerCase()];
  if (!d) return String(el ?? "");
  return `<span class="gx-el" style="--gx-c:${d.color}"><i class="fa-solid ${d.fa}" aria-hidden="true"></i>${cap1(el)}</span>`;
}
/** Escaped effect text -> text with @Dmg tags and attribute chips. */
export function tagEffect(escaped) {
  return String(escaped ?? "")
    .replace(ATTR_RE, (m, a) => `${attrChip(a, 1)} die size +1`)
    .replace(ELEM_RE, (m) => `@Dmg[${cap1(m)}]`);
}

export const GX_CSS = `
.gx-attr { display: inline-flex; align-items: center; gap: 3px; font-weight: 700; color: #3a3228; white-space: nowrap; vertical-align: middle; }
.gx-attr img { width: 1.25em; height: 1.25em; border: 0; object-fit: contain; }
.gx-attr i { font-size: .8em; }
.gx-attr.is-up i { color: #1f9d55; }
.gx-attr.is-down i { color: #c0392b; }
.gx-el { display: inline-flex; align-items: center; gap: 3px; font-weight: 700; color: var(--gx-c); white-space: nowrap; }
.gx-el i { font-size: .9em; }
`;
