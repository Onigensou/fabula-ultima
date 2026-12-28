/**
 * [CheckRoller] Panel — pick two Attributes and roll
 * -----------------------------------------------------------------------------
 * The "openDialog" adapter of ONI.CheckRoller. Same content as the old window
 * (pickers, Advanced with type, DL label and modifiers), but it is our own panel:
 * it grows out of the dice button and shrinks back into it. Approved mockup:
 * check-roller r13. Looks: styles/check-roller.css.
 *
 * openDialog(context) → the payload to roll, or null when it was cancelled.
 *   context.dl (number), context.dlVisibility "shown" | "hidden",
 *   context.visibility "all" | "gm" | "self". The dice button sets none of them:
 *   a check with a Difficulty Level is Request Check's job.
 */
(() => {
  const TAG = "[ONI][CheckRoller:Panel]";
  const MANAGER = globalThis.ONI?.CheckRoller;
  if (!MANAGER?.screen) { console.error(`${TAG} checkRoller-screen.js must load first`); return; }
  const Rules = globalThis.ONI.CheckRules, Screen = MANAGER.screen;

  const ORDER = ["MIG", "DEX", "INS", "WLP"];
  const START = { a: "DEX", b: "MIG" };
  const TYPES = [["Attribute", "Attribute Check"], ["Accuracy", "Accuracy Check"], ["Magic", "Magic Check"], ["Opposed", "Opposed Check"], ["Open", "Open Check (DL Hidden)"]];
  // Attribute switch: the old one drifts aside and fades out; near the end of that
  // fade the next one fades in from the other side.
  const SLIDE = { move: 58, out: 210, start: 150, in: 340, easeOut: "cubic-bezier(.4,0,.7,.4)", easeIn: "cubic-bezier(.22,1,.36,1)" };
  const GROW = [{ opacity: 0, transform: "scale(.06)" }, { opacity: 1, transform: "scale(1.045)", offset: 0.5, easing: "ease-in-out" }, { transform: "scale(.982)", offset: 0.72, easing: "ease-in-out" }, { transform: "scale(1.007)", offset: 0.88, easing: "ease-in-out" }, { opacity: 1, transform: "scale(1)" }];
  const SHRINK = [{ opacity: 1, transform: "scale(1)", easing: "ease-out" }, { opacity: 1, transform: "scale(1.035)", offset: 0.3, easing: "cubic-bezier(.6,0,.9,.4)" }, { opacity: 0, transform: "scale(.05)" }];
  const GROW_MS = 520, SHRINK_MS = 270, SQUASH_AT = 190, WHEEL_MS = 90;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const int = (v) => Math.trunc(Number(v) || 0);
  const ICON = {
    dice: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 2l8 7-8 7-8-7zM13 15l5-5h5v12H11v-5z"/></svg>`,
    x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l7 7 7-7 2 2-7 7 7 7-2 2-7-7-7 7-2-2 7-7-7-7z"/></svg>`,
  };
  const TAIL = `<svg class="tail" viewBox="0 0 24 34" aria-hidden="true"><path d="M0 3C8 6 15 11 22 18C14 18 7 22 0 31"/></svg>`;

  /** Who rolls: the GM's selected token, or the player's own character. */
  function rollerTarget() {
    const tok = canvas?.tokens?.controlled?.[0], doc = tok?.document;
    const fromToken = tok?.actor && doc
      ? { actor: tok.actor, uuid: doc.uuid, name: tok.name ?? tok.actor.name, img: tok.actor.img ?? doc.texture?.src ?? "" } : null;
    if (game.user.isGM) return fromToken;
    const c = game.user.character;
    return c ? { actor: c, uuid: c.uuid, name: c.name, img: c.img ?? "" } : fromToken;
  }

  let pan = null, open = null;      // open = { who, form, context, resolve }

  // ── markup ───────────────────────────────────────────────────────────────
  const face = (k) => { const a = open.form[k]; return `<img src="${MANAGER.CONST.ICONS[a]}" alt="">${a}`; };
  const size = (k) => `d${Rules.dieOf(open.who.actor, open.form[k])}`;
  const picker = (k) => `<div class="pc" data-pick="${k}"><button type="button" data-crp="cyc" data-v="${k}-" aria-label="Previous Attribute">◀</button><button type="button" class="mid" data-crp="cyc" data-v="${k}+" aria-label="Next Attribute"><span class="face">${face(k)}</span><i class="dsz">${size(k)}</i></button><button type="button" data-crp="cyc" data-v="${k}+" aria-label="Next Attribute">▶</button></div>`;
  const modRow = (m, i) => `<div class="mr"><input type="text" data-f="l${i}" aria-label="Modifier source ${i + 1}" placeholder="Source (e.g., Buff: Inspired)" value="${esc(m[0])}"><input type="number" data-f="v${i}" aria-label="Modifier value ${i + 1}" value="${m[1]}"><button type="button" class="rm" data-crp="rm" data-v="${i}" aria-label="Remove modifier ${i + 1}">✕</button></div>`;
  function html() {
    const { form, who, context } = open;
    return `<div class="sh"><div class="pk">${picker("a")}${picker("b")}</div><div class="adv"><button type="button" data-crp="adv" aria-expanded="false"><span>Advanced</span><i>(click to expand)</i></button><div class="fold"><div class="clip"><div class="in"><div><b>Roller</b>: ${esc(game.user.name)}<br><b>Actor</b>: ${esc(who.name)}</div><div class="g2"><label>Check Type<select data-f="type">${TYPES.map(([v, l]) => `<option value="${v}"${v === form.type ? " selected" : ""}>${l}</option>`).join("")}</select></label><label>DL (GM-set)<span class="dl">${context.dl ?? "—"}</span></label></div><div class="mh"><b>Modifiers</b><button type="button" data-crp="add">+ Add</button></div><div class="ml">${form.mods.map(modRow).join("")}</div></div></div></div></div></div><div class="ft"><button type="button" class="def" data-crp="roll">${ICON.dice} Roll</button><button type="button" data-crp="cancel">${ICON.x} Cancel</button></div>${TAIL}`;
  }

  // ── motion ───────────────────────────────────────────────────────────────
  const dieButton = () => document.getElementById("oni-cr-button");
  function squash() {
    if (!Screen.calm()) dieButton()?.animate([{ scale: "1" }, { scale: "1.18 .8", offset: 0.3 }, { scale: ".9 1.12", offset: 0.6 }, { scale: "1" }], { duration: 340, easing: "ease-out" });
  }
  /** Beside the dice button. In a battle the GM's button is hidden (the GM desk opens this): stand on the desk instead. */
  function place() {
    const b = dieButton()?.getBoundingClientRect(), beside = !!b?.width && getComputedStyle(dieButton()).visibility !== "hidden";
    pan.classList.toggle("notail", !beside);
    const base = beside ? null : window.oni?.HudDock?.rightBase?.();
    pan.style.right = base ? `${Math.max(12, innerWidth - base.x)}px` : "";
    pan.style.bottom = base ? `${Math.max(38, innerHeight - base.top + 12)}px` : "";
    pan.style.setProperty("--ocr-org", base ? "100% 100%" : "calc(100% + 44px) calc(100% - 30px)");
  }
  function show() {
    pan.getAnimations().forEach((a) => a.cancel());
    pan.innerHTML = html(); pan.hidden = false; pan.inert = false;
    place(); squash(); Screen.sfx("open");
    document.body.classList.add("ocr-pan-open");
    if (!Screen.calm()) pan.animate(GROW, { duration: GROW_MS, easing: "cubic-bezier(.2,.8,.3,1)" });
    pan.querySelector(".def").focus({ preventScroll: true });
  }
  function hide() {
    pan.inert = true; document.body.classList.remove("ocr-pan-open");
    const end = () => { pan.hidden = true; };
    if (Screen.calm()) return end();
    pan.animate(SHRINK, { duration: SHRINK_MS, fill: "forwards" }).finished.then(end, () => {});
    setTimeout(squash, SQUASH_AT);
  }
  function close(payload = null) {
    if (!open) return;
    const { resolve } = open;
    open = null; hide(); resolve(payload);
  }

  function slide(k, dir) {
    const m = pan.querySelector(`[data-pick="${k}"] .mid`), calm = Screen.calm();
    const swap = (cls, content, move) => {
      const cur = m.querySelector(`.${cls}:not(.out)`);
      if (calm) { cur.innerHTML = content; return; }
      const enter = (el, delay) => el.animate([{ transform: `translateX(${dir * move}px)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1 }], { duration: SLIDE.in, delay, easing: SLIDE.easeIn, fill: "backwards" });
      const st = getComputedStyle(cur), op = Number(st.opacity);
      // Pressed again before the new one is visible: change what is coming in.
      if (op < 0.08 && m.querySelector(`.${cls}.out`)) {
        const left = Math.max(0, SLIDE.start - (cur._in?.currentTime ?? 0));
        cur.getAnimations().forEach((a) => a.cancel()); cur.innerHTML = content; cur._in = enter(cur, left);
        return;
      }
      const from = st.transform === "none" ? "translateX(0)" : st.transform;
      cur.getAnimations().forEach((a) => a.cancel());
      cur.classList.add("out"); cur.setAttribute("aria-hidden", "true");
      cur.animate([{ transform: from, opacity: op }, { transform: `translateX(${-dir * move}px)`, opacity: 0 }], { duration: SLIDE.out, easing: SLIDE.easeOut, fill: "forwards" }).finished.then(() => cur.remove(), () => {});
      const now = document.createElement(cur.tagName);
      now.className = cls; now.innerHTML = content; m.append(now); now._in = enter(now, SLIDE.start);
    };
    swap("face", face(k), SLIDE.move); swap("dsz", size(k), 0);
  }

  // ── actions ──────────────────────────────────────────────────────────────
  function drawMods() { pan.querySelector(".ml").innerHTML = open.form.mods.map(modRow).join(""); }
  function payload() {
    const { form, who, context } = open;
    const parts = form.mods.map(([l, v]) => ({ label: String(l).trim(), value: int(v) })).filter((m) => m.label || m.value).map((m) => ({ label: m.label || "Modifier", value: m.value }));
    const out = {
      kind: "fu_check",
      meta: {
        userId: game.user.id, userName: game.user.name, actorUuid: who.uuid, actorName: who.name,
        visibility: String(context.visibility ?? "all"),
        dlVisibility: form.type !== "Open" && context.dlVisibility === "shown" ? "shown" : "hidden",
        invoked: { trait: false, bond: false }, ui: { tuning: { portraitUrl: who.img } },
      },
      check: {
        type: form.type, attrs: [form.a, form.b],
        dice: { A: Rules.dieOf(who.actor, form.a), B: Rules.dieOf(who.actor, form.b) },
        modifier: { total: parts.reduce((n, m) => n + m.value, 0), parts },
      },
    };
    if (context.dl != null) out.check.dl = context.dl;
    return out;
  }
  const ACT = {
    cyc(v) {
      const k = v[0], d = v[1] === "+" ? 1 : -1;
      open.form[k] = ORDER[(ORDER.indexOf(open.form[k]) + d + ORDER.length) % ORDER.length];
      Screen.sfx("scroll"); slide(k, d);
    },
    adv() {
      const a = pan.querySelector(".adv"), on = a.classList.toggle("on");
      a.firstElementChild.setAttribute("aria-expanded", on); Screen.sfx("scroll");
    },
    add() { open.form.mods.push(["", 0]); drawMods(); const l = pan.querySelector(".ml"); l.scrollTop = l.scrollHeight; Screen.sfx("scroll"); },
    rm(v) { open.form.mods.splice(Number(v), 1); if (!open.form.mods.length) open.form.mods.push(["", 0]); drawMods(); Screen.sfx("scroll"); },
    roll() { close(payload()); },
    cancel() { Screen.sfx("open"); close(); },
  };

  function build() {
    if (pan) return;
    pan = document.createElement("div");
    pan.id = "oni-crs-pan"; pan.hidden = true;
    pan.setAttribute("role", "dialog"); pan.setAttribute("aria-label", "Check Roller");
    document.body.append(pan);
    pan.addEventListener("click", (e) => { const b = e.target.closest("[data-crp]"); if (open && b) { e.stopPropagation(); ACT[b.dataset.crp](b.dataset.v); } });
    pan.addEventListener("input", (e) => {
      const f = e.target.dataset.f; if (!open || !f) return;
      if (f === "type") open.form.type = e.target.value;
      else open.form.mods[Number(f.slice(1))][f[0] === "l" ? 0 : 1] = e.target.value;
    });
    let wheelAt = -999;
    pan.addEventListener("wheel", (e) => {
      const p = e.target.closest("[data-pick]"); if (!open || !p) return;
      e.preventDefault();
      if (e.timeStamp - wheelAt < WHEEL_MS) return;
      wheelAt = e.timeStamp; ACT.cyc(p.dataset.pick + (e.deltaY > 0 ? "+" : "-"));
    }, { passive: false });
    addEventListener("keydown", (e) => {
      if (!open) return;
      const field = pan.contains(e.target) && e.target.matches("input, select");
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); ACT.cancel(); }
      else if (e.key === "Enter" && field && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); ACT.roll(); }
    }, true);
    addEventListener("resize", () => { if (open) place(); });
  }

  MANAGER.registerAdapter("openDialog", async (context = {}) => {
    if (open) { ACT.cancel(); return null; }      // the button again closes it
    if (MANAGER.isRunning() || Screen.rolling()) return null;
    const who = rollerTarget();
    if (!who) {
      ui.notifications?.warn(game.user.isGM ? "Check Roller (GM): Please select a token first." : "Check Roller: No linked actor (and no controlled token).");
      return null;
    }
    if (Screen.choosing()) Screen.cancel();
    build();
    const dl = context.dl == null || !Number.isFinite(Number(context.dl)) ? null : int(context.dl);
    return new Promise((resolve) => {
      open = { who, resolve, context: { ...context, dl }, form: { ...START, type: "Attribute", mods: [["", 0], ["", 0]] } };
      show();
    });
  });
  MANAGER.panel = { isOpen: () => !!open, close: () => close() };
  console.debug(`${TAG} Installed`);
})();
