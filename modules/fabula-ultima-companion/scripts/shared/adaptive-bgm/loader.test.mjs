// Run: node loader.test.mjs. Loader single-flight with the early byte prefetch, cache mode, failure paths, scene detection.
import { createStemLoader, createByteStore, prefetchStemBytes, STEM_FETCH_CACHE } from "./loader.js";
import { isNidhoggBattleScene, prefetchForScene } from "./ready-gate.js";
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("FAIL", n); } };
const eq = (n, a, b) => ok(`${n} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`, JSON.stringify(a) === JSON.stringify(b));
const resp = (n = 8, status = 200) => ({ ok: status < 400, status, headers: { get: () => String(n) }, arrayBuffer: async () => new ArrayBuffer(n) });
const ctx = { decodeAudioData: async (ab) => ({ length: ab.byteLength, numberOfChannels: 2, duration: 1 }) };
function rig(over = {}) {
  const calls = [];
  const fetchImpl = async (u, o) => { calls.push([u, o?.cache]); if (over.delay) await new Promise(r => setTimeout(r, over.delay)); if (over.throwFor?.(u, calls.length)) throw new Error("net"); return resp(8, over.status?.(u) ?? 200); };
  return { calls, fetchImpl, store: createByteStore() };
}

eq("cache mode is no-cache (revalidate)", STEM_FETCH_CACHE, "no-cache");
{ const r = rig(); const l = createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store });
  await l.load("http://x/a.flac"); eq("plain load fetches with cache:'no-cache'", r.calls, [["http://x/a.flac", "no-cache"]]); }
{ const r = rig();   // prefetch, then battle load: one fetch per file
  const urls = ["http://x/a.flac", "http://x/b.flac"];
  const res = await prefetchStemBytes(urls, { store: r.store, fetchImpl: r.fetchImpl });
  eq("prefetch result", res, { ok: 2, failed: 0 });
  const l = createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store });
  const all = await l.loadAll(urls);
  eq("prefetch then load: still ONE fetch per file", r.calls.length, 2);
  ok("loadAll ok", all.ok); eq("bytes consumed from the store", r.store.size, 0);
  const l2 = createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store }); await l2.load(urls[0]);
  eq("a later fresh loader (second battle) fetches again (bytes are consumed once)", r.calls.length, 3); }
{ const r = rig({ delay: 20 });   // load while the prefetch is in flight joins it
  const p = prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl });
  const l = createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store });
  const x = await l.load("http://x/a.flac"); await p;
  ok("in-flight join ok", x.ok); eq("in-flight join: one fetch", r.calls.length, 1);
  const p2 = prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl }); await p2;
  eq("prefetch is idempotent per url while held", r.calls.length, 2); /* a.flac was consumed, so this one fetches anew */
  await prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl }); eq("second prefetch of a held url: no new fetch", r.calls.length, 2); }
{ const r = rig({ throwFor: (u, n) => n === 1 });   // prefetch failure: silent, battle load fetches by itself
  const res = await prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl });
  eq("failed prefetch resolves (never rejects)", res, { ok: 0, failed: 1 }); eq("failed prefetch leaves nothing in the store", r.store.size, 0);
  const l = createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store });
  ok("battle load after a failed prefetch succeeds", (await l.load("http://x/a.flac")).ok); eq("it fetched again", r.calls.length, 2); }
{ const r = rig({ status: () => 404 });
  const res = await prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl }); eq("404 prefetch is a silent failure", res, { ok: 0, failed: 1 });
  const x = await createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store }).load("http://x/a.flac");
  eq("the battle load still reports 'missing' exactly as before", [x.ok, x.reason], [false, "missing"]); }
{ const bad = await prefetchStemBytes(["u"], { store: createByteStore(), fetchImpl: () => { throw new Error("sync"); } }); eq("a synchronously throwing fetch is contained", bad, { ok: 0, failed: 1 }); }
{ const r = rig({ delay: 5 }); const prog = [];
  const p = prefetchStemBytes(["http://x/a.flac"], { store: r.store, fetchImpl: r.fetchImpl });
  const x = await createStemLoader({ context: ctx, fetchImpl: r.fetchImpl, bytes: r.store }).load("http://x/a.flac", { onProgress: (q) => prog.push(q.phase) }); await p;
  ok("progress still reaches the decode phase after joining", x.ok && prog.includes("decode")); }

// scene detection + the hook helper
ok("scene by name", isNidhoggBattleScene({ name: "The Great Seal" }));
ok("scene by button flag", isNidhoggBattleScene({ name: "x", flags: { "fabula-ultima-companion": { gmEventButton: { label: "Start Nidhogg Battle" } } } }));
ok("another scene is not it", !isNidhoggBattleScene({ name: "Nether Bridge" }) && !isNidhoggBattleScene(null));
{ const seen = []; const snd = { flags: { "fabula-ultima-companion": { adaptive: { score: "nidhogg", baseUrl: "ost/nidhogg-battle/assets/stems/" } } } };
  const opts = (find) => ({ find, prefetch: async (s, b) => { seen.push([s, b]); return { ok: 21, failed: 0 }; } });
  eq("wrong scene: nothing", prefetchForScene({ name: "Other" }, opts(() => snd)), null);
  eq("no adaptive track: nothing, no throw", prefetchForScene({ name: "The Great Seal" }, opts(() => null)), null);
  const p = prefetchForScene({ name: "The Great Seal" }, opts(() => snd)); await p;
  eq("great seal: one prefetch of the track's score + baseUrl", seen, [["nidhogg", "ost/nidhogg-battle/assets/stems/"]]);
  eq("a second visit does not download again", prefetchForScene({ name: "The Great Seal" }, opts(() => snd)), null);
  eq("a throwing finder is contained", prefetchForScene({ name: "The Great Seal" }, opts(() => { throw new Error("x"); })), null); }
{ const s2 = { flags: { "fabula-ultima-companion": { adaptive: { score: "s2", baseUrl: "b/" } } } };
  const r = await prefetchForScene({ name: "The Great Seal" }, { find: () => s2, prefetch: async () => ({ ok: 1, failed: 1 }) });
  eq("a partial prefetch is reported", r, { ok: 1, failed: 1 });
  let n = 0; await prefetchForScene({ name: "The Great Seal" }, { find: () => s2, prefetch: async () => { n++; return { ok: 2, failed: 0 }; } });
  eq("a failed prefetch may retry on the next visit", n, 1); }
console.log(`loader: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
