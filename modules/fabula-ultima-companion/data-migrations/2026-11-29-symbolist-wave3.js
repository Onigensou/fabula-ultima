/**
 * Migration: 2026-11-29-symbolist-wave3  (Arcane Mark, Clean Slate)
 * ---------------------------------------------------------------------------
 * High Fantasy Atlas p.147, p.154-159. Plan + mockup round 2 approved by the user 2026-11-29. Personal Touch, Magic Symbols, Mirage and
 * Rune Bearer are engine rules found by name (symbols.js, ritual-const.js): no data. Ritual Seal and Symbolic Connection stay narrative.
 * Rules text is the book's and is not touched. Idempotent.
 */
import { SYMBOLS, SKILLS3 } from "./_symbolist-data.js";
import { install } from "./2026-11-29-symbolist-wave1.js";

export const key = "2026-11-29-symbolist-wave3";
export const description = "Symbolist wave 3: Arcane Mark and Clean Slate automated, with the approved animations.";
export const migrate = (game, log = () => {}) => install(game, log, SYMBOLS, "Symbolist wave 3", SKILLS3);
