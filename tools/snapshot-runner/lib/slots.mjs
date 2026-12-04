// slots — keeps runner runs from flooding the PC (2026-12-05).
//
// OPT-IN, per machine: with no ~/.fu-runner/limits.json the runner behaves as it always did
// (turbo: no cap, normal priority), so a co-dev who never opts in sees no change.
// Opt in with `node bin/turbo.mjs off` (writes the file with mode polite).
// Polite mode: at most `maxParallel` runs at once across every session; the rest wait
// for a free slot. Every run (node, its server, its headless Chrome) also runs at below-normal
// priority, so the desktop and the real game come first.
// Turbo mode: no cap, normal priority. Flip it for this machine with `node bin/turbo.mjs on|off`,
// or for one run with `--turbo`.
//
// A slot is a file ~/.fu-runner/slots/slot-<n>.lock holding the owner's pid, created exclusively
// ("wx"). A lock whose pid is gone is stale and gets taken over, so a crashed run never jams it.
import { openSync, writeSync, closeSync, readFileSync, unlinkSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { setPriority, constants, homedir } from "node:os";

// One place for the whole machine (not the tool folder: worktrees have their own copy of the tool,
// and Claude sessions point TEMP at per-session folders), so every checkout shares the same cap.
export const HOME = resolve(homedir(), ".fu-runner");
export const limitsFile = () => resolve(HOME, "limits.json");

export function readLimits() {
  const def = { mode: "turbo", maxParallel: 3 };   // no file = not opted in = old behaviour
  try { return { ...def, ...JSON.parse(readFileSync(limitsFile(), "utf8")) }; } catch { return def; }
}

const fs_exists = (p) => existsSync(p);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// Returns a release() function. Logs while waiting so the caller can see why it is idle.
export async function acquireSlot(tool, { turbo = false, log = console.log } = {}) {
  const limits = readLimits();
  if (turbo || limits.mode === "turbo") {
    if (fs_exists(limitsFile())) log(`[run] turbo mode: no parallel cap, normal priority`);   // silent on machines that never opted in
    return () => {};
  }

  // Below-normal priority for this process; Windows children (server, Chrome) inherit it.
  try { setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL); } catch {}

  const dir = resolve(HOME, "slots");
  mkdirSync(dir, { recursive: true });
  const max = Math.max(1, Number(limits.maxParallel) || 3);
  let waitedSince = 0, lastLog = 0;
  for (;;) {
    for (let n = 1; n <= max; n++) {
      const file = resolve(dir, `slot-${n}.lock`);
      try {
        const fd = openSync(file, "wx"); writeSync(fd, String(process.pid)); closeSync(fd);
        if (waitedSince) log(`[run] got slot ${n}/${max} after ${Math.round((Date.now() - waitedSince) / 1000)} s`);
        let released = false;
        const release = () => {
          if (released) return; released = true;
          try { if (readFileSync(file, "utf8").trim() === String(process.pid)) unlinkSync(file); } catch {}
        };
        process.once("exit", release);
        for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.once(sig, () => { release(); process.exit(130); });
        return release;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        let owner = NaN; try { owner = Number(readFileSync(file, "utf8").trim()); } catch {}
        if (owner && !alive(owner)) { try { unlinkSync(file); } catch {} n--; continue; }   // stale: retry this slot
        if (!owner && existsSync(file)) { /* being written right now: treat as busy */ }
      }
    }
    if (!waitedSince) waitedSince = Date.now();
    if (Date.now() - lastLog > 30000) { log(`[run] all ${max} runner slots busy (polite mode), waiting... (node bin/turbo.mjs on, or --turbo, skips the cap)`); lastLog = Date.now(); }
    await new Promise((r) => setTimeout(r, 2000));
  }
}
