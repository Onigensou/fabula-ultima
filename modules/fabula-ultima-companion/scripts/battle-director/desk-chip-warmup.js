// GM Desk status chips, off the paint path (perf A3). A cold `effectRowsOf` costs 15-33 ms per actor, so
// a row paints without it and the chips arrive one actor per idle slot. Two users of the same queue:
//  - the desk's cold rows (key = row id; a re-queue of a key supersedes its older entry), and
//  - the battle warm-up (every combatant's actor, queued while the opening plays) so the first desk paint hits the cache.

/** FIFO of keyed jobs, one job per idle slot. A key queued again replaces its older entry (generation). */
export function createIdleQueue({ run, idle, timeoutMs = 500 }) {
  const gen = new Map();
  let queue = [];
  let armed = false;
  const defer = idle ?? ((fn) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(fn);   // no timeout (lead 12-12): a forced run lands in busy show frames
    else setTimeout(fn, 16);
  });
  function tick() {
    armed = false;
    while (queue.length) {
      const { key, g, arg } = queue.shift();
      if (gen.get(key) !== g) continue;      // superseded
      gen.delete(key);
      try { run(key, arg); } catch (e) { console.warn("[GmDesk] chip job failed", e); }
      break;                                  // ONE job per slot
    }
    if (queue.length) arm();
  }
  function arm() { if (!armed) { armed = true; defer(tick); } }
  return {
    enqueue(key, arg, { front = false } = {}) {
      const g = (gen.get(key) ?? 0) + 1;
      gen.set(key, g);
      const e = { key, g, arg };
      queue = front ? [e, ...queue] : [...queue, e];
      arm();
    },
    has: (key) => gen.has(key),
    clear() { queue = []; gen.clear(); },
    get pending() { return gen.size; },
  };
}

let _warm = null, _rowsFn = null, _loading = null;
function warmQueue() {
  return (_warm ??= createIdleQueue({
    timeoutMs: 1000,
    run: (_uuid, actor) => { if (_rowsFn) _rowsFn(actor); },
  }));
}
/** Queue an actor for an idle-time `effectRowsOf` build. Safe to call often (a queued actor is not duplicated). */
export function warmActorChips(actor) {
  if (!actor?.uuid) return;
  const q = warmQueue();
  if (q.has(actor.uuid)) return;
  if (!_rowsFn) {
    _loading ??= import("../party-menu/party-menu-effects.js").then((m) => { _rowsFn = m.effectRowsOf; }).catch(() => {});
  }
  q.enqueue(actor.uuid, actor);
}
function warmCombat(combat) {
  for (const c of combat?.combatants ?? []) { try { warmActorChips(c.actor); } catch { /* */ } }
}
let _installed = false;
/** GM only. Earliest point the combatant list is known: when combatants are created (Nidhogg's opening runs ~30 s
 *  before the desk paints), plus a combat that already exists at load. */
export function installChipWarmup() {
  if (_installed || typeof Hooks === "undefined") return;
  _installed = true;
  Hooks.once("ready", () => { if (game.user?.isGM) warmCombat(game.combat); });
  Hooks.on("createCombatant", (c) => { if (game.user?.isGM) warmActorChips(c?.actor); });
  Hooks.on("createCombat", (combat) => { if (game.user?.isGM) warmCombat(combat); });
  Hooks.on("combatStart", (combat) => { if (game.user?.isGM) warmCombat(combat); });
}
