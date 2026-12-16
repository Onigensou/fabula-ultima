/**
 * Hexer (Dark Fantasy Atlas) boot: the Deteriorate keep-one hold (hexer-play.js). Everything else the class does runs
 * from its skills' rows (Battle Director) and the travel roll (Where Evil Treads, travel-roll-api.js).
 */
import { installDeteriorateHold } from "./hexer-play.js";

Hooks.once("init", () => { installDeteriorateHold(); });
