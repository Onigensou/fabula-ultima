/**
 * Gourmet — ingredient drag sounds (user 12-17 playtest): pick up = bond_create, drop = BattleCursor_2 (jelly).
 * Local only, like every UI sound: the player who drags hears it, watchers don't.
 */
import { playSfx, preloadSfx } from "../battle-director/director-sfx.js";

const BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
const PICKUP = BASE + "bond_create.wav";
const DROP = BASE + "BattleCursor_2.wav";

let _warm = false;
function warm() {
  if (_warm) return;
  _warm = true;
  try { preloadSfx([PICKUP, DROP])?.catch?.(() => {}); } catch { /* first play loads it */ }
}
export function playPickupSfx() { try { warm(); playSfx(PICKUP, 0.6); } catch { /* sound is optional */ } }
export function playDropSfx() { try { warm(); playSfx(DROP, 0.6); } catch { /* sound is optional */ } }
export { warm as warmIngredientSfx };
