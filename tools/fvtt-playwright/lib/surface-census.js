// surface-census — who saw what, on every client of a multi-client run (playtest kit tool 4, 2026-12-21).
//
// The largest bug shape that reached the table (16 of ~88, 11-10..12-21) was the WRONG CLIENT: a prompt
// meant for a player opened on the GM desk only (Double Shot orbment, co-dev battle menus), a result
// showed on one client only (Bodyguard), or players stared at nothing while the GM decided (Hinder,
// Reassemble: "it froze"). The sim answers every human gate on the GM, so runner tests never see it.
//
// Two halves:
//   censusCore(win, opts)   IN-PAGE (serialised into each client). Polls the DOM and records every
//                           surface (window, dialog, overlay, menu, notification) that opens or closes
//                           after install. Anything already on screen at install is the baseline (HUD).
//   analyseCensus(input)    PURE (node). Turns the per-client events into a who-saw-what matrix and
//                           warnings for the wrong-client shapes.

/** In-page core. Self-contained: it is serialised with toString() and run in each client page. */
export function censusCore(win, opts) {
  if (win.__surfaceCensus) return win.__surfaceCensus;
  const o = { tick: 200, textChars: 160, ...(opts || {}) };
  const doc = win.document;
  const SEL = [
    ".app.window-app", ".application", ".dialog", "#notifications .notification",
    "[id^='oni-']", "[class*='oni-'][class*='backdrop']", "[class*='oni-'][class*='overlay']",
    "[class*='oni-'][class*='menu']", "[class*='oni-'][class*='picker']", "[class*='fu-'][class*='menu']",
    "[class*='bd-'][class*='menu']", "[class*='reaction-menu']", "[class*='target-picker']",
  ].join(",");
  const now = () => Date.now();
  const events = [];
  const open = new Map();      // element -> id
  const baseline = new WeakSet();
  let seq = 0;
  const visible = (el) => {
    if (!el.isConnected) return false;
    const cs = win.getComputedStyle ? win.getComputedStyle(el) : null;
    if (cs && (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0)) return false;
    return el.getClientRects ? el.getClientRects().length > 0 : true;
  };
  const candidates = () => {
    const all = Array.from(doc.querySelectorAll(SEL));
    // top-most candidate only: a button row inside a dialog is not its own surface
    return all.filter((el) => !all.some((p) => p !== el && p.contains(el)));
  };
  const describe = (el) => {
    const title = (el.querySelector?.(".window-title, header h1, h2, h3, .title")?.textContent ?? "").trim();
    const text = String(el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, o.textChars);
    const buttons = Array.from(el.querySelectorAll?.("button, [data-action], a.button, .dialog-button, [role='button']") ?? [])
      .filter((b) => !b.disabled && visible(b));
    const cls = String(el.className?.baseVal ?? el.className ?? "").split(/\s+/).filter(Boolean).slice(0, 4).join(".");
    const kind = el.closest?.("#notifications") ? "notification"
      : /backdrop|overlay/.test(cls) ? "overlay"
      : /menu|picker/.test(cls) ? "menu"
      : /dialog/.test(cls) ? "dialog" : "window";
    return { title, text, kind, sel: (el.id ? `#${el.id}` : "") + (cls ? `.${cls}` : ""), decision: buttons.length > 0 && kind !== "notification", buttons: buttons.slice(0, 6).map((b) => String(b.textContent ?? "").trim().slice(0, 30)) };
  };
  for (const el of candidates()) if (visible(el)) baseline.add(el);
  const poll = () => {
    const seen = new Set();
    for (const el of candidates()) {
      if (baseline.has(el) || !visible(el)) continue;
      seen.add(el);
      if (!open.has(el)) {
        const id = `s${++seq}`;
        open.set(el, id);
        events.push({ t: now(), ev: "open", id, ...describe(el) });
      }
    }
    for (const [el, id] of open) {
      if (!seen.has(el)) { open.delete(el); events.push({ t: now(), ev: "close", id }); }
    }
  };
  const timer = win.setInterval(poll, o.tick);
  poll();
  const api = {
    events,
    drain: () => events.splice(0),
    stop: () => { win.clearInterval(timer); poll(); },
  };
  win.__surfaceCensus = api;
  return api;
}

/** Install the census in a Playwright page. */
export async function installCensus(page, opts = {}) {
  await page.evaluate(`(${censusCore.toString()})(window, ${JSON.stringify(opts)})`);
}
export async function collectCensus(page) {
  return page.evaluate(() => { const c = window.__surfaceCensus; if (!c) return null; c.stop(); return c.events.slice(); });
}

/**
 * Pure analysis.
 * input: {
 *   clients: [{ user, isGM, spectator?, events: [...] }],
 *   owners:  { "<actor name>": ["<user name>", ...] }   (non-GM owners of player characters)
 *   windowMs (4000): how close in time a matching surface on the owner's client must be
 *   blindMs  (3000): a GM decision open this long with no surface at all on any player = silent wait
 * }
 */
export function analyseCensus({ clients, owners = {}, windowMs = 4000, blindMs = 3000 }) {
  const warnings = [];
  const gm = clients.find((c) => c.isGM);
  const players = clients.filter((c) => !c.isGM);
  const connected = new Set(players.map((c) => c.user));
  const opens = (c) => (c.events ?? []).filter((e) => e.ev === "open");
  const closeOf = (c, id) => (c.events ?? []).find((e) => e.ev === "close" && e.id === id)?.t ?? null;
  const mentions = (e) => Object.keys(owners).filter((name) => name && (`${e.title} ${e.text}`).includes(name));

  // Matrix: one row per distinct surface (by title, else selector), one column per client.
  const key = (e) => (e.title || e.sel || e.kind).slice(0, 60);
  const rows = new Map();
  for (const c of clients) for (const e of opens(c)) {
    const k = `${e.kind}: ${key(e)}`;
    if (!rows.has(k)) rows.set(k, {});
    rows.get(k)[c.user] = (rows.get(k)[c.user] ?? 0) + 1;
  }

  if (gm) {
    for (const e of opens(gm)) {
      if (!e.decision) continue;
      // A decision about a player's character that never reached that player.
      for (const name of mentions(e)) {
        const ownersOnline = (owners[name] ?? []).filter((u) => connected.has(u));
        if (!ownersOnline.length) continue;
        const reached = ownersOnline.some((u) => {
          const pc = players.find((p) => p.user === u);
          // the owner's surface must open AROUND or AFTER the GM's: an earlier, unrelated prompt
          // that happened to close just before does not count (self-test 2026-12-21)
          return opens(pc).some((pe) => pe.decision && pe.t >= e.t - 500 && pe.t <= e.t + windowMs);
        });
        if (!reached) {
          warnings.push({ code: "gm-only-decision", surface: key(e), actor: name, owners: ownersOnline, t: e.t,
            message: `A decision about ${name} ("${key(e)}") opened on the GM desk, but no decision opened on ${ownersOnline.join(" / ")}'s client within ${windowMs / 1000} s. Should the player make this choice?` });
        }
      }
      // The GM decides for a while; players see nothing at all (they think the game froze).
      const end = closeOf(gm, e.id) ?? Math.max(e.t, ...clients.flatMap((c) => (c.events ?? []).map((x) => x.t)));
      if (end - e.t >= blindMs && players.length) {
        const anySeen = players.some((p) => (p.events ?? []).some((pe) => pe.t >= e.t - 500 && pe.t <= end));
        if (!anySeen) {
          warnings.push({ code: "silent-wait", surface: key(e), t: e.t, ms: end - e.t,
            message: `The GM had "${key(e)}" open for ${((end - e.t) / 1000).toFixed(1)} s and no player client showed anything meanwhile. Players may think the game froze.` });
        }
      }
    }
  }
  return {
    matrix: [...rows].map(([surface, by]) => ({ surface, ...Object.fromEntries(clients.map((c) => [c.user, by[c.user] ?? 0])) })),
    warnings,
  };
}

export function formatCensus(report, users) {
  const L = [];
  const w = Math.max(10, ...report.matrix.map((r) => r.surface.length));
  L.push(`${"surface".padEnd(Math.min(w, 70))}  ${users.map((u) => u.slice(0, 10).padStart(10)).join(" ")}`);
  for (const r of report.matrix) L.push(`${r.surface.slice(0, 70).padEnd(Math.min(w, 70))}  ${users.map((u) => String(r[u] || "·").padStart(10)).join(" ")}`);
  if (report.warnings.length) {
    L.push("", "WARNINGS");
    for (const x of report.warnings) L.push(`  [${x.code}] ${x.message}`);
  } else L.push("", "no wrong-client warnings");
  return L.join("\n");
}
