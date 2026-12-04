// turbo — the runner's performance switch (see lib/slots.mjs).
//
//   node tools/snapshot-runner/bin/turbo.mjs           # show the mode + busy slots
//   node tools/snapshot-runner/bin/turbo.mjs on        # turbo: no parallel cap, normal priority
//   node tools/snapshot-runner/bin/turbo.mjs off       # polite: cap + below-normal priority (opts this machine in)
//   node tools/snapshot-runner/bin/turbo.mjs max <n>   # polite cap (default 3)
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readLimits, limitsFile, HOME } from "../lib/slots.mjs";

const [cmd, arg] = process.argv.slice(2);
const limits = readLimits();
if (cmd === "on") limits.mode = "turbo";
else if (cmd === "off") limits.mode = "polite";
else if (cmd === "max") limits.maxParallel = Math.max(1, Number(arg) || 3);
else if (cmd) { console.error("usage: turbo.mjs [on|off|max <n>]"); process.exit(2); }
if (cmd) { mkdirSync(HOME, { recursive: true }); writeFileSync(limitsFile(), JSON.stringify(limits, null, 1)); }

let busy = [];
try { busy = readdirSync(resolve(HOME, "slots")).filter((f) => f.endsWith(".lock")).map((f) => `${f} pid ${readFileSync(resolve(HOME, "slots", f), "utf8").trim()}`); } catch {}
console.log(limits.mode === "turbo"
  ? "TURBO: runs start at once, normal priority (the PC may get sluggish)"
  : `POLITE: at most ${limits.maxParallel} runs at once, below-normal priority`);
console.log(busy.length ? `busy slots: ${busy.join(", ")}` : "busy slots: none");
