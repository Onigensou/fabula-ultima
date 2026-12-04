/**
 * Migration: 2026-11-29-symbolist-wave2  (the other 15 symbols)
 * ---------------------------------------------------------------------------
 * High Fantasy Atlas p.149-151. Plan + mockup round 2 approved by the user 2026-11-29.
 * The same install as wave 1, over all 19 symbols: effect templates and the "symbol" tag on every "Symbol of ..." item,
 * Symbolism's rows, the animation carriers. Rules text is the book's and is not touched. Idempotent.
 */
import { SYMBOLS } from "./_symbolist-data.js";
import { install } from "./2026-11-29-symbolist-wave1.js";

export const key = "2026-11-29-symbolist-wave2";
export const description = "Symbolist wave 2: the other 15 symbols automated, with the approved animations.";
export const migrate = (game, log = () => {}) => install(game, log, SYMBOLS, "Symbolist wave 2");
