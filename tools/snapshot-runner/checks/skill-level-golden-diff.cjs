// Diff two skill-level-golden.js dumps: node skill-level-golden-diff.cjs before.json after.json [--json out.json]
const fs = require("fs");
const [, , beforePath, afterPath, flag, outPath] = process.argv;
const A = JSON.parse(fs.readFileSync(beforePath, "utf8"));
const B = JSON.parse(fs.readFileSync(afterPath, "utf8"));
const diffs = [];
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const keys = new Set([...Object.keys(A.actors ?? {}), ...Object.keys(B.actors ?? {})]);
for (const ak of keys) {
  const a = A.actors?.[ak], b = B.actors?.[ak];
  if (!a || !b) { diffs.push({ actor: ak, what: a ? "missing after" : "missing before" }); continue; }
  for (const sk of new Set([...Object.keys(a.skills), ...Object.keys(b.skills)])) {
    const x = a.skills[sk], y = b.skills[sk];
    if (!x || !y) { diffs.push({ actor: ak, skill: sk, what: "skill missing on one side" }); continue; }
    for (const f of ["sl", "slName", "rsl", "inPlay", "pm"]) if (!same(x[f], y[f])) diffs.push({ actor: ak, skill: sk, gear: y.gear, field: f, before: x[f], after: y[f] });
    if (x.iprops && y.iprops) for (const k of new Set([...Object.keys(x.iprops), ...Object.keys(y.iprops)])) {
      if (!same(x.iprops[k], y.iprops[k])) diffs.push({ actor: ak, skill: sk, gear: y.gear, field: "item." + k, before: x.iprops[k], after: y.iprops[k] });
    }
  }
  for (const pk of new Set([...Object.keys(a.props), ...Object.keys(b.props)])) {
    if (!same(a.props[pk], b.props[pk])) diffs.push({ actor: ak, field: "props." + pk, before: a.props[pk], after: b.props[pk] });
  }
  if (!same(a.status, b.status)) {
    const sa = new Set(Array.isArray(a.status) ? a.status : [String(a.status)]), sb = new Set(Array.isArray(b.status) ? b.status : [String(b.status)]);
    diffs.push({ actor: ak, field: "status", removed: [...sa].filter((m) => !sb.has(m)), added: [...sb].filter((m) => !sa.has(m)) });
  }
  if (!same(a.menu, b.menu)) {
    const ma = new Set(a.menu ?? []), mb = new Set(b.menu ?? []);
    diffs.push({ actor: ak, field: "menu", removed: [...ma].filter((m) => !mb.has(m)), added: [...mb].filter((m) => !ma.has(m)) });
  }
}
console.log(`before: ${A.meta?.actors} actors / ${A.meta?.skills} skills; after: ${B.meta?.actors} / ${B.meta?.skills}; errors ${A.errors?.length}/${B.errors?.length}`);
console.log(`differences: ${diffs.length}`);
for (const d of diffs.slice(0, 80)) console.log(JSON.stringify(d));
if (flag === "--json" && outPath) fs.writeFileSync(outPath, JSON.stringify(diffs, null, 1));
