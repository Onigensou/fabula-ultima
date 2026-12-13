/**
 * [ONI] Animation leak guard — fabula-ultima-companion
 * ---------------------------------------------------------------------------
 * The slowdown that builds up over a session (to-do 13, found 2026-11-30).
 *
 * `el.animate(keyframes, { fill: "both" | "forwards" })` leaves the animation
 * "in effect" after it finishes, and an endless one (`iterations: Infinity`)
 * never finishes at all. Effects here make one per particle and then remove
 * the element, without calling `.cancel()`. The browser keeps every such
 * animation on the document timeline and services it on EVERY frame until a
 * full garbage collection happens to free it, which can take hours.
 *
 * Measured in a sandbox (main-thread frame work per 4 s): six gacha reveals
 * took the GM from 52 ms to 506 ms and the Spectator from 41 ms to 579 ms
 * with the reveal already closed; a forced garbage collection put both back.
 * On 2026-11-28 the GM reached 2.3-3.0 s per 4 s.
 *
 * The fix: every animation started through Element#animate that would stay
 * alive (a holding fill, or endless) is remembered. Once its element has been
 * OFF the page for two sweeps in a row (2-4 s), it is cancelled. An element
 * that is still on the page is never touched, so a fill that holds a finished
 * look keeps holding it. Cancelling an animation on a removed element changes
 * nothing anyone can see.
 *
 * Covers every caller on the page (this module, core, other modules). CSS
 * animations and transitions are not involved: the browser ends those itself
 * when their element is removed.
 *
 * Stats: globalThis.__fuAnimGuard ({ on, tracked, cancelled, watching() }).
 *
 * Classic script: everything stays inside the IIFE (module.json scripts share
 * one global lexical scope).
 */

(() => {
    const TAG = '[FU-AnimGuard]';
    const SWEEP_MS = 2000;
    const watched = new Map();   // Animation -> sweeps seen with its element off the page
    const stats = (globalThis.__fuAnimGuard = { on: false, tracked: 0, cancelled: 0, watching: () => watched.size });

    const native = globalThis.Element?.prototype?.animate;
    if (typeof native !== 'function') {
        console.warn(`${TAG} Element#animate not found; left as is.`);
        return;
    }

    /** Would this animation stay on the timeline by itself? */
    const staysAlive = (anim) => {
        try {
            const t = anim.effect?.getComputedTiming?.();
            if (!t) return false;
            return t.fill === 'forwards' || t.fill === 'both' || t.iterations === Infinity;
        } catch { return false; }
    };

    /**
     * The same question answered from the options the caller passed: no timing object is built per
     * call (a burst of a few thousand animations, like the battle shatter, paid for it each time).
     * Returns null when the options are not a plain number/object, so the exact check decides.
     */
    const staysAliveFromOptions = (opts) => {
        if (opts === undefined || opts === null || typeof opts === 'number') return false;
        if (typeof opts !== 'object') return null;
        const fill = opts.fill, it = opts.iterations;
        if (fill === 'forwards' || fill === 'both') return true;
        if (it === Infinity) return true;
        if ((fill === undefined || fill === 'none' || fill === 'backwards' || fill === 'auto') && (it === undefined || typeof it === 'number')) return false;
        return null;
    };

    Element.prototype.animate = function (keyframes, options) {
        const anim = arguments.length > 2 ? native.apply(this, arguments) : native.call(this, keyframes, options);
        try {
            let alive = null;
            try { alive = staysAliveFromOptions(options); } catch { alive = null; }
            if (alive === null) alive = anim && staysAlive(anim);
            if (anim && alive) { watched.set(anim, 0); stats.tracked++; }
        } catch { /* never let the guard break an effect */ }
        return anim;
    };

    const sweep = () => {
        if (!watched.size) return;
        for (const [anim, misses] of watched) {
            let target = null; let state = 'idle';
            try { target = anim.effect?.target ?? null; state = anim.playState; } catch { /* treat as gone */ }
            // Cancelled by its owner, or its effect was taken away: nothing left to hold.
            if (state === 'idle' || !target) { watched.delete(anim); continue; }
            if (target.isConnected) { if (misses) watched.set(anim, 0); continue; }
            if (misses < 1) { watched.set(anim, misses + 1); continue; }
            // Off the page for two sweeps: end it. A still-running one rejects its
            // `finished` promise on cancel; mark that handled so nothing logs it.
            try { anim.finished?.catch?.(() => {}); } catch { /* no promise */ }
            try { anim.cancel(); stats.cancelled++; } catch { /* already gone */ }
            // A cancelled animation still sits on the timeline until it is garbage
            // collected; without its effect it costs about half as much there (measured).
            try { anim.effect = null; } catch { /* read-only in some engines */ }
            watched.delete(anim);
        }
    };
    setInterval(sweep, SWEEP_MS);
    stats.on = true;
})();
