/*
 * Stem loader for adaptive-bgm: fetch + decodeAudioData with a cache, progress and a clear failure result, so a
 * caller can fall back to plain Playlist playback. No Foundry, no DOM.
 *
 *   const loader = createStemLoader({ context, baseUrl });
 *   const r = await loader.load('drums.flac', { onProgress });   // { ok:true, buffer, bytes, url } | { ok:false, reason, url, status?, error? }
 *   const all = await loader.loadAll(score.stems.map(s => s.file), { onProgress });   // { ok, buffers[], failed[] }
 *   engine = new MusicEngine({ context, destination, loadBuffer: (url) => loader.load(url) });   // engine.prepare(score) then works
 *
 * reason: 'missing' (HTTP 404/410), 'http' (other status), 'network' (fetch threw), 'decode' (decodeAudioData failed),
 * 'aborted'. Decoding goes through the GIVEN context (a suspended context decodes too), so buffers come out at its rate.
 * fetch uses cache:'reload' with a full GET (director-sfx.js does the same: dodges the Forge 206 range-decode bug).
 */
export function createStemLoader({ context, baseUrl = '', fetchImpl = null, cache = new Map() } = {}) {
  const doFetch = fetchImpl || ((u, o) => fetch(u, o));
  const join = (u) => /^([a-z]+:)?\/\//i.test(u) || u.startsWith('/') || !baseUrl ? u : baseUrl.replace(/\/?$/, '/') + u;
  async function decode(ab) {
    // Promise form; older engines only had the callback form.
    return await new Promise((res, rej) => { const p = context.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
  }
  async function load(file, { onProgress = null, signal = null } = {}) {
    const url = join(file);
    if (cache.has(url)) return cache.get(url);
    const job = (async () => {
      let resp;
      try { resp = await doFetch(url, { cache: 'reload', signal }); }
      catch (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'aborted' : 'network', url, error: String(e) }; }
      if (!resp.ok) return { ok: false, reason: resp.status === 404 || resp.status === 410 ? 'missing' : 'http', url, status: resp.status };
      let ab;
      try {
        const total = Number(resp.headers.get('content-length')) || 0;
        if (onProgress && resp.body && resp.body.getReader) {
          const rd = resp.body.getReader(), parts = []; let got = 0;
          for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress({ url, loaded: got, total, phase: 'fetch' }); }
          const u8 = new Uint8Array(got); let o = 0; for (const p of parts) { u8.set(p, o); o += p.length; }
          ab = u8.buffer;
        } else ab = await resp.arrayBuffer();
      } catch (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'aborted' : 'network', url, error: String(e) }; }
      const bytes = ab.byteLength;
      if (onProgress) onProgress({ url, loaded: bytes, total: bytes, phase: 'decode' });
      try {
        const buffer = await decode(ab);
        return { ok: true, buffer, bytes, url, decodedBytes: buffer.length * buffer.numberOfChannels * 4 };
      } catch (e) { return { ok: false, reason: 'decode', url, bytes, error: String(e && e.message || e) }; }
    })();
    cache.set(url, job);
    const r = await job;
    if (!r.ok) cache.delete(url);   // a failure is not cached: a later retry fetches again
    return r;
  }
  async function loadAll(files, { onProgress = null, signal = null } = {}) {
    const buffers = [], failed = [];
    let i = 0;
    for (const f of files) {
      const r = await load(f, { signal, onProgress: onProgress ? (p) => onProgress({ ...p, index: i, count: files.length }) : null });
      if (r.ok) buffers.push(r.buffer); else failed.push(r);
      i++;
      if (onProgress) onProgress({ url: r.url, index: i, count: files.length, phase: r.ok ? 'done' : 'failed' });
    }
    return { ok: failed.length === 0, buffers: failed.length ? [] : buffers, failed };
  }
  function clear() { cache.clear(); }
  return { load, loadAll, clear, cache };
}
