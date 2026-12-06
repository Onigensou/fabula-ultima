// prompt-answerer: keeps a real-battle test run from stalling on a human-wait prompt.
// Proven cause (tools/handoffs/requiem-stall-hunt-2026-11-24.md): the Check Requester overlay waits
// forever until every panel is rolled + confirmed, and a crit inside it opens an opportunity picker.
// In play the GM rolls for absent players; a test has no GM, so this answers for one.
//
// What it answers (in-page poller, 100 ms tick, each element only once, after `delay` ms on screen):
//   cr           #oni-cr-backdrop: click every enabled .oni-cr-roll-btn, then each visible .oni-cr-confirm-btn
//   opportunity  .oni-opp-backdrop picker: "decline" (default) | "spend" | "ignore"
//   takeover     GM only: .oni-opp-btn-takeover (the picker sits on an offline/silent player) after takeoverDelay
//   extra        opts.extra = [{ name, selector, delay? }]: click any matching enabled, visible element
// NOT answered on purpose: director reaction menus / card Confirm / pickers. Drivers (proof-c ...) drive and
// assert those themselves; auto-answering would hide what they test. Add them through `extra` if a run needs it.
//
// Every answer pushes {t, perf, kind, ...} into window.__promptAnswers; drainPromptAnswers(page) empties it.
// Default ON. Off: FVTT_AUTO_ANSWER=0, or { enabled:false }. GM page only unless FVTT_AUTO_ANSWER=all / { players:true }.
// Tunables via env: FVTT_AUTO_ANSWER_DELAY (ms, default 1500), FVTT_AUTO_ANSWER_OPP (decline|spend|ignore).

/** In-page core. Self-contained (it is serialised into the page). `win` is a window or a test fake. */
export function promptAnswererCore(win, opts) {
  if (win.__promptAnswerer) return win.__promptAnswerer;
  const o = { delay: 1500, takeoverDelay: 6000, tick: 100, opportunity: "decline", players: false, extra: [], ...opts };
  const doc = win.document;
  const log = (win.__promptAnswers = win.__promptAnswers ?? []);
  const now = () => (win.performance?.now ? win.performance.now() : Date.now());
  const seen = new WeakMap();        // element -> first time it was seen actionable
  const done = new WeakSet();        // element -> already answered
  const slotOf = (b) => String(b.dataset?.slot ?? "").slice(-20);
  const visible = (b) => !(b.style?.display === "none" || b.disabled) && (b.getClientRects ? b.getClientRects().length > 0 : true);
  const ready = (el, delay) => {
    if (done.has(el)) return false;
    if (!seen.has(el)) { seen.set(el, now()); }
    return now() - seen.get(el) >= delay;
  };
  const click = (el, kind, extra = {}) => {
    done.add(el);
    log.push({ t: Date.now(), perf: Math.round(now()), kind, ...extra });
    el.click();
  };
  const all = (root, sel) => Array.from(root.querySelectorAll(sel));
  const amGM = () => { const u = win.game?.user; return u ? !!u.isGM : null; };

  function step() {
    const gm = amGM();
    if (gm === null) return;                 // game not ready: nothing to answer yet
    if (!gm && !o.players) return;           // GM page only by default
    const cr = doc.getElementById("oni-cr-backdrop");
    if (cr) {
      for (const b of all(cr, ".oni-cr-roll-btn:not(:disabled)")) {
        if (ready(b, o.delay)) click(b, "cr-roll", { slot: slotOf(b), die: b.dataset?.die ?? null });
      }
      for (const b of all(cr, ".oni-cr-confirm-btn")) {
        if (visible(b) && ready(b, o.delay)) click(b, "cr-confirm", { slot: slotOf(b) });
      }
    }
    if (o.opportunity !== "ignore") {
      const sel = o.opportunity === "spend" ? ".oni-opp-btn-spend" : ".oni-opp-btn-decline";
      for (const b of all(doc, ".oni-opp-backdrop " + sel + ":not(:disabled)")) {
        if (ready(b, o.delay)) click(b, "opportunity-" + o.opportunity);
      }
      if (gm) {
        for (const b of all(doc, ".oni-opp-backdrop .oni-opp-btn-takeover:not(:disabled)")) {
          if (ready(b, o.takeoverDelay)) click(b, "opportunity-takeover");
        }
      }
    }
    for (const r of o.extra) {
      for (const b of all(doc, r.selector)) {
        if (visible(b) && ready(b, r.delay ?? o.delay)) click(b, "extra", { name: r.name ?? r.selector });
      }
    }
  }
  const timer = win.setInterval(() => { try { step(); } catch (e) { log.push({ t: Date.now(), kind: "error", msg: String(e?.message ?? e) }); } }, o.tick);
  return (win.__promptAnswerer = { step, stop: () => win.clearInterval(timer), opts: o });
}

/** Resolve options: explicit > env. Returns null when disabled. */
export function resolveOptions(opts = {}) {
  const env = process.env.FVTT_AUTO_ANSWER;
  if (opts.enabled === false || env === "0" || env === "false") return null;
  const o = { ...opts };
  delete o.enabled;
  if (env === "all") o.players = true;
  if (process.env.FVTT_AUTO_ANSWER_DELAY && o.delay == null) o.delay = Number(process.env.FVTT_AUTO_ANSWER_DELAY);
  if (process.env.FVTT_AUTO_ANSWER_OPP && o.opportunity == null) o.opportunity = process.env.FVTT_AUTO_ANSWER_OPP;
  return o;
}

/** Install on a Playwright page: survives navigations (init script) and starts now on the open page. */
export async function installPromptAnswerer(page, opts = {}) {
  const o = resolveOptions(opts);
  if (!o) return false;
  const boot = (arg) => { const { src, options } = arg; const core = (0, eval)("(" + src + ")"); core(window, options); };
  const arg = { src: promptAnswererCore.toString(), options: o };
  await page.addInitScript(boot, arg);
  try { await page.evaluate(boot, arg); } catch { /* page mid-navigation: the init script covers the next load */ }
  return true;
}

/** Return and clear the answers logged so far on this page. */
export async function drainPromptAnswers(page) {
  return page.evaluate(() => { const a = window.__promptAnswers ?? []; window.__promptAnswers = []; return a; });
}
