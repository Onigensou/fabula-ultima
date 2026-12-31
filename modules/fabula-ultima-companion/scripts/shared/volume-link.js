/**
 * Volume link — makes our own sound players follow the player's Interface volume.
 *
 * Foundry's volume sliders only reach sounds played through its three audio
 * channels. Much of this module plays sound another way (an <audio> element, or
 * its own AudioContext, for timing and pitch), and those ignored the slider.
 *
 *   new FUVolume.Audio(src)   in place of `new Audio(src)`: a real <audio>
 *                             element whose `volume` is scaled by the setting
 *   FUVolume.out(ctx)         in place of `ctx.destination`: a gain that follows
 *                             the setting (one per context)
 *   FUVolume.factor()         the scale itself
 *
 * Scale: 1 at 0.5, the setting's default, so a player who never moved the
 * slider hears exactly what they heard before. 0 = silent, 1 = twice as loud
 * (an <audio> element stops at its own full volume). Sounds already playing
 * follow a change at once.
 *
 * Do not use it for a sound that reads the setting itself (event-rows-media,
 * gacha-audio, credits-roll …): it would count twice.
 *
 * Classic script, loaded early: everything stays inside the IIFE.
 */
(() => {
  const DEFAULT = 0.5;
  const NativeAudio = globalThis.Audio;
  const native = globalThis.HTMLMediaElement
    ? Object.getOwnPropertyDescriptor(globalThis.HTMLMediaElement.prototype, "volume") : null;

  function factor() {
    let v;
    try { v = Number(game.settings.get("core", "globalInterfaceVolume")); } catch { return 1; }   // before the setting exists
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) / DEFAULT : 1;
  }

  const live = new Set();   // WeakRefs: { ref, apply }
  function track(target, apply) {
    if (live.size > 200) for (const t of live) if (!t.ref.deref()) live.delete(t);
    live.add({ ref: new WeakRef(target), apply });
  }
  function refresh() {
    for (const t of live) { const x = t.ref.deref(); if (x) t.apply(x); else live.delete(t); }
  }

  function LinkedAudio(src) {
    const a = src === undefined ? new NativeAudio() : new NativeAudio(src);
    if (!native?.set) return a;
    let own = 1;   // the volume the caller asked for
    const apply = (el) => native.set.call(el, Math.max(0, Math.min(1, own * factor())));
    Object.defineProperty(a, "volume", {
      configurable: true,
      get: () => own,
      set: (v) => { const n = Number(v); own = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : own; apply(a); },
    });
    apply(a);
    track(a, apply);
    return a;
  }

  const outs = new WeakMap();   // AudioContext -> GainNode
  function out(ctx) {
    let g = outs.get(ctx);
    if (g) return g;
    try {
      g = ctx.createGain();
      g.gain.value = factor();
      g.connect(ctx.destination);
      outs.set(ctx, g);
      track(g, (n) => { n.gain.value = factor(); });
      return g;
    } catch { return ctx.destination; }
  }

  globalThis.FUVolume = Object.freeze({ Audio: LinkedAudio, out, factor });
  globalThis.Hooks?.on?.("globalInterfaceVolumeChanged", refresh);
})();
