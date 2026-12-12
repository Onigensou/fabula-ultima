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
 * fetch uses cache:'no-cache' with a full GET (no Range header, so no Forge 206 range-decode bug; director-sfx.js uses 'reload' for
 * the same reason). 'no-cache' revalidates: the browser asks the server with If-None-Match / If-Modified-Since and gets a 304
 * (no body) when the file is unchanged, a full 200 when it changed. 'reload' (before 2026-12-12) always re-downloaded all 63 MB.
 *
 * Prefetch (2026-12-12): prefetchStemBytes(urls) downloads the raw (still encoded) bytes ahead of the battle into SHARED_BYTES,
 * with no audio context and no decoding (decoding ~63 MB of FLAC is ~400 MB of AudioBuffers: that stays at battle start). A
 * later load() of the same URL joins the in-flight download or takes the finished bytes (consumed once: decodeAudioData detaches
 * them), so there is ONE fetch per file. A failed prefetch is dropped silently; load() then fetches as before.
 */
export function createByteStore() { return new Map(); }   // url -> { promise, listeners:Set, loaded, total, result|null }
export const SHARED_BYTES = createByteStore();
const FETCH_CACHE_MODE = 'no-cache';
export const STEM_FETCH_CACHE = FETCH_CACHE_MODE;

async function readBytes(resp, url, onProgress) {
  const total = Number(resp.headers.get('content-length')) || 0;
  if (onProgress && resp.body && resp.body.getReader) {
    const rd = resp.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress({ url, loaded: got, total, phase: 'fetch' }); }
    const u8 = new Uint8Array(got); let o = 0; for (const p of parts) { u8.set(p, o); o += p.length; }
    return u8.buffer;
  }
  return await resp.arrayBuffer();
}

/**
 * Start downloading raw bytes for `urls` (absolute) into `store`, one fetch per url, idempotent. Never rejects,
 * never throws. Returns a promise of { ok, failed } counts (settled when every download ended).
 */
export function prefetchStemBytes(urls, { store = SHARED_BYTES, fetchImpl = null } = {}) {
  const doFetch = fetchImpl || ((u, o) => fetch(u, o));
  const jobs = [];
  for (const url of urls || []) {
    if (store.has(url)) { jobs.push(store.get(url).promise); continue; }
    const e = { listeners: new Set(), loaded: 0, total: 0, result: null, promise: null };
    const onProgress = (p) => { e.loaded = p.loaded; e.total = p.total || p.loaded; for (const fn of e.listeners) { try { fn(p); } catch { /* ignore */ } } };
    e.promise = (async () => {
      try {
        const resp = await doFetch(url, { cache: FETCH_CACHE_MODE });
        if (!resp.ok) throw new Error('http ' + resp.status);
        const ab = await readBytes(resp, url, onProgress);
        e.result = { ab };
        return true;
      } catch { if (store.get(url) === e) store.delete(url); return false; }   // silent: load() fetches by itself
    })();
    store.set(url, e);
    jobs.push(e.promise);
  }
  return Promise.all(jobs).then((r) => ({ ok: r.filter(Boolean).length, failed: r.filter((x) => !x).length })).catch(() => ({ ok: 0, failed: urls?.length ?? 0 }));
}
/** Drop prefetched bytes (all, or the given urls). */
export function clearPrefetchedBytes(urls = null, store = SHARED_BYTES) { if (!urls) store.clear(); else for (const u of urls) store.delete(u); }

export function createStemLoader({ context, baseUrl = '', fetchImpl = null, cache = new Map(), bytes = SHARED_BYTES } = {}) {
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
      let ab = null;
      const pre = bytes.get(url);
      if (pre) {   // a prefetch is running or done: join it (no second download)
        const fwd = onProgress ? (p) => onProgress(p) : null;
        if (fwd) { pre.listeners.add(fwd); if (pre.loaded) fwd({ url, loaded: pre.loaded, total: pre.total, phase: 'fetch' }); }
        const okPre = await pre.promise;
        if (fwd) pre.listeners.delete(fwd);
        if (okPre && pre.result && bytes.get(url) === pre) { ab = pre.result.ab; pre.result = null; bytes.delete(url); }   // consumed once
      }
      if (!ab) {
      let resp;
      try { resp = await doFetch(url, { cache: FETCH_CACHE_MODE, signal }); }
      catch (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'aborted' : 'network', url, error: String(e) }; }
      if (!resp.ok) return { ok: false, reason: resp.status === 404 || resp.status === 410 ? 'missing' : 'http', url, status: resp.status };
      try { ab = await readBytes(resp, url, onProgress); }
      catch (e) { return { ok: false, reason: e && e.name === 'AbortError' ? 'aborted' : 'network', url, error: String(e) }; }
      }
      const nbytes = ab.byteLength;
      if (onProgress) onProgress({ url, loaded: nbytes, total: nbytes, phase: 'decode' });
      try {
        const buffer = await decode(ab);
        return { ok: true, buffer, bytes: nbytes, url, decodedBytes: buffer.length * buffer.numberOfChannels * 4 };
      } catch (e) { return { ok: false, reason: 'decode', url, bytes: nbytes, error: String(e && e.message || e) }; }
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
