import * as S from "./servant-look-state.js";
let fail = 0;
const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", n, ok ? "" : `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
const near = (n, a, b, e) => { const ok = a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= e); if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", n, ok ? "" : `got ${a} want ${b}`); };

// the real lift (soul-fx-runtime liftMatrix(0)): L=1.6, screen=[.07,.19,.08]
const L = 1.6, SC = [0.07, 0.19, 0.08];
const lift = []; for (let i = 0; i < 3; i++) { const r = [0, 0, 0, 0, SC[i]]; r[i] = L * (1 - SC[i]); lift.push(...r); } lift.push(0, 0, 0, 1, 0);
const TINT = 0xa6ff9c;

// servantLookWanted truth table
const ok = { canvasReady: true, shouldRender: true, hasCore: true, permanent: true, ascended: false, phase: "exposed", coreHp: 100, isServant: true, oathShowRunning: false, ascensionShowRunning: false };
eq("all gates pass (exposed)", S.servantLookWanted(ok), true);
eq("phase down passes", S.servantLookWanted({ ...ok, phase: "down" }), true);
for (const [n, patch] of Object.entries({
  "canvas not ready": { canvasReady: false }, "no render": { shouldRender: false }, "no core": { hasCore: false },
  "not permanent": { permanent: false }, "falling + permanent": { phase: "falling" }, "phase null": { phase: null },
  ascended: { ascended: true }, "core hp 0": { coreHp: 0 }, "core hp missing": { coreHp: undefined },
  "oath show": { oathShowRunning: true }, "ascension show": { ascensionShowRunning: true }, "not servant": { isServant: false },
  "show flag omitted": { oathShowRunning: undefined }, "ascended omitted": { ascended: undefined },
})) eq(`off: ${n}`, S.servantLookWanted({ ...ok, ...patch }), false);
eq("empty input off", S.servantLookWanted(), false);

// holdTint
const DOC = 0xffffff, W = S.wantedTint({ tint: TINT, k: 1 }, DOC);
eq("wantedTint k=1 = look tint", W, TINT);
eq("wantedTint k=0 = doc", S.wantedTint({ tint: TINT, k: 0 }, DOC), DOC);
eq("holdTint fills on doc", S.holdTint(DOC, DOC, null, W), W);
eq("holdTint fills on last written", S.holdTint(0x123456, DOC, 0x123456, W), W);
eq("holdTint leaves foreign tint", S.holdTint(0xff0000, DOC, W, W), null);
eq("holdTint already correct", S.holdTint(W, DOC, W, W), null);
eq("holdTint ramp step from last write", S.holdTint(0xd0ffd0, DOC, 0xd0ffd0, W), W);

// holdAlpha
eq("holdAlpha fills on base", +S.holdAlpha(1, 1, null, 1).toFixed(6), 0.9);
eq("holdAlpha k=0 base", S.holdAlpha(1, 1, null, 0), null);
eq("holdAlpha fills on last write", +S.holdAlpha(0.9, 1, 0.9, 0).toFixed(6), 1);
eq("holdAlpha leaves hidden 0", S.holdAlpha(0, 1, 0.9, 1), null);
eq("holdAlpha leaves fade 0.4", S.holdAlpha(0.4, 1, 0.9, 1), null);
eq("holdAlpha never raises above base", S.holdAlpha(1, 1, null, 0), null);
eq("holdAlpha scales base 0.5", +S.holdAlpha(0.5, 0.5, null, 1).toFixed(6), 0.45);
eq("holdAlpha already there", S.holdAlpha(0.9, 1, 0.9, 1), null);

// svgMatrixFor == tint then lift at 5 colours
const colours = [[255, 255, 255], [0, 0, 0], [200, 120, 40], [30, 90, 250], [128, 128, 128]];
const clamp = (v) => Math.max(0, Math.min(1, v));
const tr = [(TINT >> 16 & 255) / 255, (TINT >> 8 & 255) / 255, (TINT & 255) / 255];
const M = S.svgMatrixFor("#a6ff9c", lift);
eq("svg matrix 20 values", M.length, 20);
for (const c of colours) {
  const tinted = c.map((v, i) => v / 255 * tr[i]);
  const want = [0, 1, 2].map((i) => clamp(lift[i * 5 + i] * tinted[i] + lift[i * 5 + 4]) * 255);
  const got = [0, 1, 2].map((i) => clamp(M[i * 5] * c[0] / 255 + M[i * 5 + 1] * c[1] / 255 + M[i * 5 + 2] * c[2] / 255 + M[i * 5 + 4]) * 255);
  near(`svg fold rgb(${c})`, got, want, 1);
}
near("svg alpha row", M.slice(15), [0, 0, 0, 1, 0], 0);

// baseTintFor
S.clearAllLooks();
eq("baseTintFor no look = doc (same ref)", S.baseTintFor({ id: "a" }, [0.5, 0.5, 0.5]) !== null && S.baseTintFor("a", [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5]);
S.setLook("a", { tint: "#a6ff9c", alpha: 0.9, matrix20: lift, k: 1 });
near("baseTintFor multiply (token obj)", S.baseTintFor({ id: "a" }, [0.5, 1, 0.5]), tr.map((v, i) => v * [0.5, 1, 0.5][i]), 1e-9);
S.setLook("a", { tint: TINT, alpha: 0.9, matrix20: lift, k: 0.5 });
near("baseTintFor half ramp", S.baseTintFor("a", [1, 1, 1]), tr.map((v) => 1 + (v - 1) * 0.5), 1e-9);
S.setLook("a", { tint: TINT, alpha: 0.9, matrix20: lift, k: 0 });
eq("baseTintFor k=0 = doc", S.baseTintFor("a", [0.2, 0.3, 0.4]), [0.2, 0.3, 0.4]);

// register / clear
S.setLook("a", { tint: "#a6ff9c", alpha: 0.9, matrix20: lift });
eq("lookOf default k=1, int tint", [S.lookOf("a").k, S.lookOf("a").tint, S.lookOf({ id: "a" }) === S.lookOf("a")], [1, TINT, true]);
eq("lookOf unknown null", S.lookOf("zz"), null);
S.setLook("b", { tint: TINT, alpha: 0.9 });
S.clearLook("a");
eq("clearLook one", [S.lookOf("a"), S.lookOf("b") !== null], [null, true]);
S.clearAllLooks();
eq("clearAllLooks", S.lookOf("b"), null);
eq("cssLookFor null without look/document", S.cssLookFor("b"), null);

// stand-in expiry (injected clock)
S.noteStandIn("a", 500, 1000);
eq("standIn up before expiry", S.standInUp("a", 1499), true);
eq("standIn down at expiry", S.standInUp("a", 1500), false);
eq("standIn gone after expiry", S.standInUp("a", 1000), false);
S.noteStandIn("a", 500, 1000); S.clearLook("a");
eq("clearLook drops stand-in", S.standInUp("a", 1000), false);

// (ascension-flame-pose) fireArtStale: re-bake only when the shown art differs from the bake's art, settled
eq("fire art: same art -> not stale", S.fireArtStale("Keren.webm", "Keren.webm", true), false);
eq("fire art: crisis shown over an idle bake -> stale", S.fireArtStale("Keren.webm", "Keren_Crisis.webm", true), true);
eq("fire art: mid one-shot (not settled) -> not stale", S.fireArtStale("Keren.webm", "Keren_Hurt.webm", false), false);
eq("fire art: loop with no recorded art -> left alone", S.fireArtStale(null, "Keren_Crisis.webm", true), false);
eq("fire art: shown art unknown -> left alone", S.fireArtStale("Keren.webm", null, true), false);

console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
