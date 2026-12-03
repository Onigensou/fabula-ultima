/**
 * Boot logos timeline: the numbers must match the approved mockup r4
 * (logos end at 14.7 s, title fully in at 15.9 s) and a key press must move
 * to the next card, card by card, then to the title.
 *
 * Runs title-splash.js in a small fake browser/Foundry global; no DOM needed.
 */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, "title-splash.js"), "utf8");

const hooks = {};
const ctx = {
  console: { log() {}, debug() {}, warn: console.warn },
  Hooks: { once: (n, f) => (hooks[n] = f), on: (n, f) => (hooks[n] = f) },
  performance, Math, URLSearchParams, location: { search: "" },
};
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);

let pass = 0, fail = 0;
const eq = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};

const S = ctx.TitleScreen.Splash;
const { buildTimeline, cardOpacity, skipTarget } = S._test;

console.log("timeline");
{
  const seg = buildTimeline(true);
  eq("order", seg.map(s => s.id), ["lead", "A", "gC", "C", "gE", "E", "gB", "B", "gapT", "T"]);
  eq("logos end (title fade starts) at 14.7 s", seg.find(s => s.id === "T").t0, 14700);
  eq("title fully in at 15.9 s", seg.at(-1).t1, 15900);
  eq("Onigashima card 0.5 to 3.9 s", [seg[1].t0, seg[1].t1], [500, 3900]);
  const seen = buildTimeline(false);
  eq("seen this tab: title fade only", seen.map(s => [s.id, s.t1 - s.t0]), [["lead", 0], ["T", 1200]]);
}

console.log("card opacity");
{
  const A = buildTimeline(true)[1];
  eq("before", cardOpacity(A, 400), 0);
  eq("half way in", cardOpacity(A, 800), 0.5);
  eq("holding", cardOpacity(A, 2000), 1);
  eq("fading out", cardOpacity(A, 3600), 0.5);
}

console.log("mash: one card per press");
{
  const seg = buildTimeline(true);
  const starts = id => seg.find(s => s.id === id).t0;
  eq("press on Onigashima → Onibi", skipTarget(seg, 1500), starts("C"));
  eq("press again while fading → Battle Director", skipTarget(seg, starts("C")), starts("E"));
  eq("then → presents", skipTarget(seg, starts("E")), starts("B"));
  eq("then → title", skipTarget(seg, starts("B")), starts("T"));
  eq("press in the black lead-in → Onigashima", skipTarget(seg, 100), starts("A"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
