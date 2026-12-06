// Pure helpers (no Foundry): parse a spec result file, format a report, build/format the suite table.
export const short = (v, n = 220) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s == null ? "" : s.length > n ? s.slice(0, n - 3) + "..." : s; };

/** Normalise a result file ({spec, verdict, result:{...}}, or a bare Ledger result) into one flat summary. */
export function summarise(file, name = null) {
  const r = file?.result ?? file ?? {};
  const rows = Array.isArray(r.rows) ? r.rows : [];
  const count = (s) => rows.filter((x) => x.status === s).length;
  const fa = r.fps?.all ?? null;
  return {
    spec: file?.spec ?? name ?? "?", verdict: file?.verdict ?? r.verdict ?? "NO-RESULT",
    pass: r.pass ?? count("pass"), fail: r.fail ?? count("fail"), void: r.void ?? count("void"), total: r.total ?? rows.length,
    wallS: r.wallS ?? null, reason: r.reason ?? null, staging: !!file?.staging,
    bad: rows.filter((x) => x.status === "fail" || x.status === "void"),
    fps: fa && fa.n ? { avgFps: fa.avgFps, avgMs: fa.avgMs, p95Ms: fa.p95Ms, worstMs: fa.worstMs, over33: fa.over33, over100: fa.over100, n: fa.n } : null,
    spikes: r.fps?.spikes ?? [], consoleErrorCount: r.consoleErrorCount ?? 0,
  };
}
export const fpsLine = (f) => f ? `fps ${f.avgFps} avg (${f.avgMs} ms) / p95 ${f.p95Ms} / worst ${f.worstMs} ms, >33 ms ${f.over33}, >100 ms ${f.over100} (${f.n} frames)` : "fps: none";

export function formatReport(s, { evidenceChars = 220, spikes = false } = {}) {
  const L = [`${s.spec}: ${s.verdict}  pass ${s.pass} / fail ${s.fail} / void ${s.void}  (${s.total} rows${s.wallS != null ? ", " + s.wallS + " s" : ""})${s.reason ? "  - " + s.reason : ""}`];
  for (const r of s.bad) L.push(`  ${String(r.status).toUpperCase()}  ${r.name}${r.message ? "  [" + short(r.message, evidenceChars) + "]" : ""}${r.evidence != null ? "  evidence " + short(r.evidence, evidenceChars) : ""}`);
  L.push("  " + fpsLine(s.fps));
  if (spikes) for (const k of (s.spikes ?? []).slice(0, 5)) L.push(`    spike p${k.phase} t=${k.t}s ${k.ms} ms ${k.state ?? ""} r${k.round ?? ""}`);
  if (s.consoleErrorCount) L.push(`  console errors: ${s.consoleErrorCount}`);
  return L;
}

/** Suite table rows: spec / verdict / P-F-V / wall / fps. `rows` = [{name, verdict, pass, fail, void, wallS, fps}] */
export function formatSuiteTable(rows) {
  const w = Math.max(4, ...rows.map((r) => String(r.name).length));
  const head = `${"spec".padEnd(w)}  ${"verdict".padEnd(8)}  ${"P-F-V".padEnd(9)}  ${"wall".padStart(7)}  fps (avg/p95ms/worst ms)`;
  const out = [head, "-".repeat(head.length)];
  for (const r of rows) {
    const f = r.fps;
    out.push(`${String(r.name).padEnd(w)}  ${String(r.verdict).padEnd(8)}  ${`${r.pass ?? "-"}-${r.fail ?? "-"}-${r.void ?? "-"}`.padEnd(9)}  ${(r.wallS != null ? r.wallS + " s" : "-").padStart(7)}  ${f ? `${f.avgFps}/${f.p95Ms}/${f.worstMs}` : "-"}`);
  }
  const ok = rows.filter((r) => r.verdict === "PASS").length;
  out.push(`${ok}/${rows.length} PASS`);
  return out;
}
/** One suite row from a runSpec outcome (res = ledger result). */
export function suiteRow(name, res, out) {
  const s = summarise({ spec: name, result: res, verdict: res?.verdict });
  return { name, verdict: s.verdict, pass: s.pass, fail: s.fail, void: s.void, wallS: s.wallS, fps: s.fps, out: out ?? null };
}
