// oni.sfx core, split out of oni-helpers.js so it can be tested in Node.
//
// Plays through director-sfx playSfx (a decoded AudioBuffer, preloaded by the asset cache) instead of a cold
// `new Audio(url)` stream. A streamed cue that arrived late was faded and paused by its fadeAfter timer (which
// starts at play(), not at first sound) before it was heard — silent the FIRST cast, fine once the browser cache
// had the file. Here the fade is scheduled from the source's REAL start.
//
// LATE-START RULE: a cue with fadeAfter > 0 that has not started within `fadeAfter` ms of its scheduled time (delay)
// is SKIPPED: its fade window has already passed, and a late cue would play out of sync with the picture. Cues with
// no fadeAfter always play, however late. A skip logs one console.warn.
//
// Return value: callers use the returned element (slayer-fx.js, nox ghoul-hound S_long: `a.volume` read/write,
// `a.pause()`), so a small handle is returned: volume get/set (gain), pause()/stop() (cut), play() no-op,
// currentTime 0. A volume set BEFORE the buffer has started is applied at start by playSfx's own gain only if
// the caller passed it in `volume`; later sets act on the live gain. delay > 0 still returns null.

export function createOniSfx({ sfxUrl, playSfx, disposers, AudioCtor = globalThis.Audio, webAudio, timers = {}, warn = console.warn } = {}) {
  const setT = timers.setTimeout ?? globalThis.setTimeout, clearT = timers.clearTimeout ?? globalThis.clearTimeout;
  const hasWebAudio = () => (webAudio != null ? !!webAudio : !!(globalThis.AudioContext || globalThis.webkitAudioContext)) && typeof playSfx === "function";

  function makeHandle(h, getVol) {
    let pendingVol = null;
    return {
      get volume() { try { return h.gain ? h.gain.gain.value : (pendingVol ?? getVol()); } catch { return getVol(); } },
      set volume(v) { pendingVol = Math.max(0, Math.min(1, Number(v) || 0)); try { if (h.gain) h.gain.gain.value = pendingVol; } catch { /* gone */ } },
      get currentTime() { return 0; }, set currentTime(_) {},
      pause() { h.stop(); }, stop() { h.stop(); }, play() { return Promise.resolve(); },
      _handle: h,
    };
  }

  function playOne(url, { volume, rate, fadeAfter, fadeMs, offset }) {
    const vol = Math.max(0, Math.min(1, volume));
    if (hasWebAudio()) {
      try {
        const opts = { rate, offset };
        if (fadeAfter > 0) {
          opts.fade = { at: fadeAfter / 1000, until: (fadeAfter + Math.max(0, fadeMs)) / 1000 };
          opts.maxLateMs = fadeAfter;
          opts.onSkip = (late) => warn("[oni] sfx skipped (stream late, fade window passed)", url, Math.round(late) + "ms");
        }
        opts.onError = (e) => warn("[oni] sfx failed", url, e?.name ?? e);
        const h = playSfx(url, vol, opts);
        return makeHandle(h, () => vol);
      } catch (e) { warn("[oni] sfx webaudio failed, falling back", url, e?.name); }
    }
    return playAudioElement(url, { vol, rate, fadeAfter, fadeMs, offset });
  }

  function playAudioElement(url, { vol, rate, fadeAfter, fadeMs, offset }) {
    try {
      const a = new AudioCtor(url);
      a.volume = vol;
      a.playbackRate = rate;
      if (offset > 0) { try { a.currentTime = offset; } catch { /* before metadata */ } }
      const p = a.play();
      p?.catch?.((e) => warn("[oni] sfx play rejected", url, e?.name));
      if (fadeAfter > 0) {
        const t0 = setT(() => {
          const v0 = a.volume;
          const start = Date.now();
          const step = () => {
            const k = fadeMs > 0 ? Math.min(1, (Date.now() - start) / fadeMs) : 1;
            try { a.volume = Math.max(0, v0 * (1 - k)); } catch { /* gone */ }
            if (k >= 1) { try { a.pause(); } catch { /* gone */ } return; }
            (globalThis.requestAnimationFrame ?? ((f) => setT(f, 16)))(step);
          };
          step();
        }, fadeAfter);
        disposers.push(() => clearT(t0));
      }
      return a;
    } catch (e) { warn("[oni] sfx play failed", url, e?.name ?? e); return null; }
  }

  return function sfx(nameOrUrl, { volume = 1, rate = 1, delay = 0, fadeAfter = 0, fadeMs = 400, offset = 0 } = {}) {
    const url = sfxUrl(nameOrUrl);
    if (!url) { warn("[oni] sfx not found:", nameOrUrl); return null; }
    const args = { volume, rate, fadeAfter, fadeMs, offset };
    if (delay > 0) {
      // Dispose cancels a cue not yet started; one already sounding is left to ring out (as before).
      const t = setT(() => playOne(url, args), delay);
      disposers.push(() => clearT(t));
      return null;
    }
    return playOne(url, args);
  };
}
