/**
 * [CheckRoller] Timing — the approved dice timing (mockup check-roller r13)
 * -----------------------------------------------------------------------------
 * Pure: no DOM, no Foundry. Every number the approved mockup used lives here or
 * in styles/check-roller.css; nothing else in check-roller/ holds a duration.
 *
 * The random part (which of the four holds a die uses, the tumbling faces) is
 * seeded by the roll, so every screen shows the same dice settling at the same
 * moment, and the GM's client knows when a roll has landed without asking.
 *
 * Harness: node scripts/check-roller/check-roller.test.mjs
 */
(() => {
  const ONI = (globalThis.ONI = globalThis.ONI || {});

  const DICE = {
    // Request Check's roll and the battle card's reroll. [normal, tense]
    check: { stagger: [950, 1200], mid: [480, 700], short: [280, 400], approach: [240, 380], tick: [140, 200], spin: [48, 22] },
    reroll: { stagger: [760, 1000], mid: [380, 560], short: [220, 320], approach: [200, 320], tick: [120, 170], spin: [40, 20] },
  };
  const T = {
    DICE,
    GAP: [500, 900],        // the second die stops this long after the first; the longer one while it can still make a critical or fumble
    SPINUP: 470,
    SURPRISE: 0.08,         // Request Check's chance of a tense hold with nothing at stake
    TOTAL: { lead: 380, tick: 56, rise: 800, slow: 60, step: DICE.reroll.approach[0], hold: DICE.reroll.stagger[0] },
    BEFORE: 260,            // card is up, dice not yet moving
    AFTER: 160,             // last number to "landed", no bonuses
    STEP: 320,              // between two bonuses
    INVOKE_PAUSE: 1650,     // Trait / Lucky Seven: read the dice in the side panel before the total moves
    DIVI_PAUSE: 300,
    SETTLE: 200,
    COUNT: { each: 90, all: 520 },
    SECS: 12,
    FUMBLE: { wait: 500, fade: 2200, fp: 700 },
    CLOSE: 360,
    IV: 200,
    FOLD: [280, 200],
  };

  // ── seeded random ────────────────────────────────────────────────────────
  function rng(seed) {
    let h = 1779033703;
    for (const c of String(seed)) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => {
      h = (h + 0x6d2b79f5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const upto = (rnd, n) => 1 + Math.floor(rnd() * n);

  // ── one die ──────────────────────────────────────────────────────────────
  // It lands on the result and holds, or one, two or three short and ticks up.
  function planDie(rnd, k, N, F, table, i) {
    const c = Math.floor(rnd() * 4), low = (v) => { while (v < 1) v += F; return v; }, q = [];
    for (let n = Math.min(c, F - 1); n >= 1; n--) q.push(low(N - n));
    const steps = q.length
      ? q.map((v, n) => [v, n === 0 ? table.approach[i] : n === 1 ? table.short[i] + table.tick[i] : table.mid[i] + table.tick[i]])
      : [[N, table.approach[i]]];
    return { k, N, F, steps, first: low((q[0] ?? N) - 1), ms: steps.reduce((a, x) => a + x[1], 0) + table.stagger[i] };
  }
  function frames(rnd, p, table, stop) {
    const slow = stop - p.ms, out = [];
    let t = 0, was = -1;
    for (;;) {
      t += table.spin[0] + Math.floor(rnd() * table.spin[1]);
      if (t > slow - 40) break;
      let v; do v = upto(rnd, p.F); while (v === was);
      out.push([t, (was = v)]);
    }
    out.push([slow, p.first]);
    t = slow;
    for (const [v, ms] of p.steps) { t += ms; out.push([t, v]); }
    return { k: p.k, value: p.N, frames: out, stop };
  }

  /**
   * One throw. keys: which dice move ("a", "b"); val / faces: { a, b } after the
   * throw; sum: the total that rolls with them (first roll only).
   * → { dice: [{ k, value, frames: [[ms, face]], stop }], total: { frames, stop } | null, end }
   */
  function plan({ seed, keys, val, faces, reroll = false, sum = null }) {
    const table = reroll ? DICE.reroll : DICE.check, rnd = rng(seed);
    const tense = (k) => { const v = val[k === "a" ? "b" : "a"], s = rnd() < T.SURPRISE; return v === 1 || (v >= 6 && v <= faces[k]) || s ? 1 : 0; };
    const one = keys.length === 1;
    const p1 = planDie(rnd, keys[0], val[keys[0]], faces[keys[0]], table, one ? tense(keys[0]) : rnd() < T.SURPRISE ? 1 : 0);
    const stop1 = T.SPINUP + p1.ms, dice = [frames(rnd, p1, table, stop1)];
    let end = stop1, total = null;
    if (!one) {
      const i = tense(keys[1]), stop2 = stop1 + T.GAP[i];
      let p2; do p2 = planDie(rnd, keys[1], val[keys[1]], faces[keys[1]], table, i); while (stop2 - p2.ms < 300);
      dice.push(frames(rnd, p2, table, stop2));
      end = stop2;
      if (sum != null) { total = planTotal(rnd, sum, faces.a + faces.b, stop2); end = total.stop; }
    }
    return { dice, total, end };
  }
  // The total starts while the second die still holds, then slows and holds one
  // short of the result like a die.
  function planTotal(rnd, to, F, stop2) {
    const { lead, tick, slow: s, step, hold } = T.TOTAL, slow = stop2 + s, out = [];
    let was = to;
    for (let t = stop2 - lead; t < slow - 40; t += tick) {
      let v; do v = 1 + upto(rnd, F - 1); while (v === was || v === to);
      out.push([t, (was = v)]);
    }
    const near = (n) => (to - n > 0 ? to - n : to + n);
    out.push([slow, near(2)], [slow + step, near(1)]);
    return { value: to, frames: out, stop: slow + step + hold };
  }

  /** A changed total rolls through the numbers in between: [[ms, n], …, [ms, to]]. */
  function count(from, to, hold = 0) {
    const n = Math.abs(to - from), d = Math.sign(to - from), ms = Math.min(T.COUNT.each, T.COUNT.all / Math.max(1, n)), out = [];
    let t = 0;
    for (let i = 1; i < n; i++) { out.push([t, from + d * i]); t += ms; }
    if (n) t += hold;
    out.push([t, to]);
    return out;
  }

  // ── how long a change takes, start to landed ─────────────────────────────
  const DICE_KINDS = new Set(["roll", "trait", "lucky", "divi"]);
  const last = (list) => list[list.length - 1][0];
  const seedOf = (id, seq) => `${id}:${seq}`;
  /** kind, seq, keys, val, faces, mods: [value…] (first roll), from / to: totals. */
  function lengthOf({ id, seq, kind, keys, val, faces, mods = [], from, to }) {
    if (kind === "roll") {
      let sum = val.a + val.b, ms = T.BEFORE + plan({ seed: seedOf(id, seq), keys: ["a", "b"], val, faces, sum }).end;
      if (!mods.length) return ms + T.AFTER;
      ms += T.STEP;
      for (const m of mods) { ms += last(count(sum, sum + m)) + T.STEP; sum += m; }
      return ms;
    }
    if (DICE_KINDS.has(kind)) {
      return plan({ seed: seedOf(id, seq), keys, val, faces, reroll: true }).end
        + (kind === "divi" ? T.DIVI_PAUSE : T.INVOKE_PAUSE) + last(count(from, to, T.TOTAL.hold)) + T.SETTLE;
    }
    return last(count(from, to)) + T.SETTLE;
  }

  ONI.CheckRollerTiming = Object.freeze({ ...T, rng, plan, count, lengthOf, seedOf, DICE_KINDS });
})();
