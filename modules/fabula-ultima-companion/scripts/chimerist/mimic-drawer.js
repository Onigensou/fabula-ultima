/**
 * Spell Mimic in battle (Wave 2) — the screens, drawn in the learner's plate drawer (drawer-views.js).
 * Ported from the approved mockup (tools/move-engine/moves/chimerist/page/part-stand.js mmPrompt / mmRoll / mmForget,
 * page.css .ch-*), with the user's 12-03 changes: "Not now" became "Skip", and a checkbox
 * "Do not remind again until the end of battle" silences THAT spell for the rest of the battle.
 *
 * Runs on the answering client (the owner, or the GM when the owner is offline). It rolls the check, spends the
 * invokes on the learner's own sheet, and returns the answer; the GM applies it (mimic-battle.js).
 *
 * Differences from the mockup (all forced by the real game, listed for the review):
 *   - the prompt is its own view (pickDocked repaints its whole view on every hover, so it can't hold a checkbox);
 *     the tiles, the card and the footer use the same drawer classes;
 *   - Divination and Lucky Seven buttons appear when the character has them (the mockup's Keren had neither);
 *   - Invoke Bond asks which Bond when there is more than one (same pick row as the Trait's die pick);
 *   - memory full: the forget picker comes right after Confirm, and "Learned." shows after it (the mockup said
 *     "Learned." first, but backing out of the picker keeps the spell in Seen, so the line would have been wrong).
 */
import { ensureDrawerStyles, footerHTML, escapeHtml, keysBlockedFor, htmlToCardText, pickDocked } from "../battle-director/drawer-views.js";
import { plateDrawerHost, holdPlateDrawer } from "../battle-director/director-player-hud.js";
import { playUiHoverSfx, playUiClickSfx } from "../battle-director/director-ui-sfx.js";
import { playSfx } from "../battle-director/director-sfx.js";
import * as F from "./mimic-flow.js";

const MOD = "fabula-ultima-companion";
const TAG = "[FU Mimic]";
const STYLE_ID = "fu-mimic-drawer-styles";

// ── constants from the mockup (one block, so a diff against part-stand.js is easy) ──
export const MM = Object.freeze({
  TICKS: 9, TICK_MS: 70, TICK_VOL: 0.18,          // mmTick(B, "AB", 9): 9 × 70 ms, cursor at .18
  REROLL_TICKS: 8,                                // the rerolled die ticks 8 times
  RESULT_VOL: 0.4, AFTER_RESULT_MS: 250,          // decide / buzzer at .4, then the invoke row
  INVOKE_VOL: 0.3, REROLL_RESULT_VOL: 0.45,       // magic1 at .3 on an invoke, decide at .45 on its result
  END_LINE_MS: 1100,                              // "Learned." / "Not learned." stays this long
  AIM: "#e8a04a",
});
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SFX = {
  cursor: FORGE + "Sound/Soundboard/Cursor1.ogg", decide: FORGE + "Sound/Soundboard/Decision1.ogg",
  buzzer: FORGE + "Sound/Soundboard/Buzzer1.ogg", magic1: FORGE + "Sound/Soundboard/Magic1.ogg",
};
const sfx = (k, v) => { try { playSfx(SFX[k], v); } catch { /* sound is never a blocker */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function ensureStyles() {
  ensureDrawerStyles();
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  // page.css lines 21-36 (the learning roll), as approved.
  st.textContent = `
.ch-rollbox { width: 100%; display: block; }
.ch-roll { display: flex; align-items: center; justify-content: center; gap: 14px; padding: 14px 8px 6px; font: 700 22px var(--dhud-ui, system-ui); color: #2b1d10; }
.ch-roll > i { font-style: normal; opacity: .7; }
.ch-die { min-width: 92px; padding: 6px 10px 8px; border-radius: 10px; text-align: center; background: rgba(90,60,30,.07); border: 1px solid rgba(122,78,32,.35); }
.ch-die small { display: block; font-size: 12px; font-weight: 600; opacity: .75; } .ch-die b { display: block; font-size: 34px; line-height: 1.1; }
.ch-roll.is-pass .ch-die.sum { background: rgba(80,170,90,.2); border-color: #3e9a55; } .ch-roll.is-fail .ch-die.sum { background: rgba(210,70,80,.16); border-color: #c23c48; }
.ch-res { text-align: center; font-size: 16px; color: #2b1d10; min-height: 26px; padding-bottom: 8px; } .ch-res b { color: #8a4b12; }
.ch-inv { display: flex; gap: 8px; justify-content: center; padding: 0 8px 8px; } .ch-inv[hidden], .ch-pick[hidden] { display: none; }
.ch-ib { display: flex; flex-direction: column; align-items: center; padding: 6px 14px; border-radius: 8px; cursor: pointer; font: 700 14px var(--dhud-ui, system-ui); color: #2b1d10; background: rgba(232,200,138,.35); border: 1px solid rgba(122,78,32,.45); }
.ch-ib small { font-size: 11px; font-weight: 600; opacity: .75; } .ch-ib:hover { filter: brightness(1.06); } .ch-ib.used { opacity: .4; text-decoration: line-through; pointer-events: none; }
.ch-pick { display: flex; gap: 8px; align-items: center; justify-content: center; padding: 0 8px 8px; font: 700 14px var(--dhud-ui, system-ui); color: #2b1d10; } .ch-pick em { font-style: normal; opacity: .75; margin-right: 4px; }
.ch-pick span { padding: 5px 14px; border-radius: 14px; cursor: pointer; background: rgba(90,60,30,.08); border: 1px solid rgba(122,78,32,.4); } .ch-pick span:hover { background: rgba(232,200,138,.5); }
.ch-die.is-aim { outline: 3px solid ${MM.AIM}; outline-offset: 2px; }
/* the roll view needs more than the drawer's 117 px working area: the main row grows, the footer stays */
.dhv-view.mm-roll { height: auto; grid-template-rows: auto 38px; }
.dhv-view.mm-roll .dhv-main { display: block; }
/* the checkbox, in the prompt's footer */
.mm-quiet { display: inline-flex; align-items: center; gap: 6px; font: 600 12px var(--dhud-ui, "Signika", sans-serif); color: #4b4338; cursor: pointer; white-space: nowrap; font-style: normal; }
.mm-quiet input { margin: 0; width: 14px; height: 14px; accent-color: #8e2219; cursor: pointer; }
.mm-quiet .k { font: 700 9.5px var(--dhud-ui, "Signika", sans-serif); padding: 1px 4px; border-radius: 3px; color: #a3967f; }
/* no drawer on this client (a GM without the desk): the same views in a floating parchment box */
.mm-float { position: fixed; left: 50%; bottom: 16%; transform: translateX(-50%); width: 620px; max-width: 94vw; z-index: 96;
  background: linear-gradient(180deg, #f6f1e6, #ebe3d0); border: 2px solid #7a6a55; border-radius: 14px; box-shadow: 0 16px 48px rgba(0,0,0,.55); }
.mm-float .mm-crumb { font: 800 11px var(--dhud-ui, "Signika", sans-serif); letter-spacing: .1em; text-transform: uppercase; color: #7a6a55; padding: 8px 18px 0; }
`;
  document.head.appendChild(st);
}

// ── where the screens go ───────────────────────────────────────────────────
function floatHost() {
  const box = document.createElement("div");
  box.className = "mm-float";
  box.innerHTML = `<div class="mm-crumb"></div><div class="mm-slot"></div>`;
  document.body.appendChild(box);
  const slot = box.querySelector(".mm-slot"), crumb = box.querySelector(".mm-crumb");
  return {
    float: true,
    mount(node) { slot.replaceChildren(node); },
    setCrumb(t) { crumb.textContent = t ?? ""; },
    pushCrumb(t) { crumb.textContent = `${crumb.textContent.split("›")[0].trim()} › ${t}`; },
    setCard() {},
    release() { box.remove(); },
  };
}
function openHost(actorId) {
  const hold = holdPlateDrawer(actorId);
  const host = plateDrawerHost({ autoOpen: true }) ?? floatHost();
  return { host, close: () => { try { host.release?.(); } catch {} try { hold?.(); } catch {} } };
}

const cardEntry = (spec, body, tag = "") => ({
  key: `mimic|${spec.key}|${tag}`, kind: "context", name: spec.spellName, from: "Spell Mimic",
  img: spec.spellImg || null, iconHTML: "", chips: [], body: htmlToCardText(body), reason: "",
});
const onKeys = (view, fn) => {
  const h = (e) => {
    if (view.inert || keysBlockedFor(view)) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === "INPUT" && ae.type !== "checkbox" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (fn(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener("keydown", h, true);
  return () => window.removeEventListener("keydown", h, true);
};

// ── 1. the prompt: Learn / Skip + the checkbox ──────────────────────────────
function promptView(host, spec, signal) {
  const t = spec.text;
  const tiles = [
    { primary: t.learn.primary, secondary: t.learn.secondary, img: spec.mimicImg || spec.spellImg, value: "learn",
      card: `<p>${t.saw}</p><p>${t.theirs}</p><p><b>${t.yours}</b></p><p>Learn: ${spec.attrs.attr1} d${spec.dice.dA} + ${spec.attrs.attr2} d${spec.dice.dB} against DL ${spec.dl} (${t.odds}%). ${t.memory}</p>` },
    { primary: t.skip.primary, secondary: t.skip.secondary, icon: "💤", value: "skip",
      card: `<p>${spec.spellName} goes to ${spec.learner}'s Seen list. ${spec.learner} can roll for it at the next camp or inn rest, or when it's cast again.</p>` },
  ];
  let cur = 0, quiet = false, done = false, resolveFn;
  const promise = new Promise((r) => { resolveFn = r; });
  const view = document.createElement("div");
  view.className = "dhv-view is-in";
  const tileHTML = (r, i) => `<div class="dhv-tile${i === cur ? " is-cur" : ""}" data-i="${i}"><span class="cur">▶</span>`
    + (r.img ? `<span class="dhv-ic"><img src="${escapeHtml(r.img)}" alt=""></span>` : `<span class="dhv-ic">${r.icon}</span>`)
    + `<div style="min-width:0"><div class="t">${escapeHtml(r.primary)}</div><div class="s">${escapeHtml(r.secondary)}</div></div><span class="n">${i + 1}</span></div>`;
  const paint = () => {
    view.innerHTML = `<div class="dhv-main"><div class="dhv-tiles" style="--n:2">${tiles.map(tileHTML).join("")}</div></div>`
      + footerHTML({ text: `<label class="mm-quiet"><input type="checkbox" data-mm="quiet"${quiet ? " checked" : ""}>${escapeHtml(F.QUIET_LABEL)}<span class="k">Q</span></label>`,
        back: "", go: "Confirm" });
    host.setCard?.(cardEntry(spec, tiles[cur].card, tiles[cur].value));
    signal?.({ step: "prompt", cur: tiles[cur].value, quiet });
  };
  const setCur = (i) => { if (i === cur || i < 0 || i >= tiles.length) return; cur = i; playUiHoverSfx(); paint(); };
  const finish = (value) => {
    if (done) return;
    done = true; offKeys(); view.inert = true;
    resolveFn({ pick: value, quiet });
  };
  const choose = () => { playUiClickSfx(); finish(tiles[cur].value); };
  const toggleQuiet = () => { quiet = !quiet; playUiHoverSfx(); paint(); };
  view.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-i]"); if (el) setCur(Number(el.dataset.i)); });
  view.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-mm=quiet]") || e.target.closest?.(".mm-quiet")) {
      e.stopPropagation();
      if (e.target.matches?.("input")) { quiet = e.target.checked; playUiHoverSfx(); signal?.({ step: "prompt", cur: tiles[cur].value, quiet }); }
      return;
    }
    const b = e.target.closest?.("[data-dhv]");
    if (b) { e.stopPropagation(); choose(); return; }
    const el = e.target.closest?.("[data-i]");
    if (el) { e.stopPropagation(); cur = Number(el.dataset.i); choose(); }
  });
  view.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); playUiClickSfx(); finish("skip"); });
  const offKeys = onKeys(view, (k) => {
    if (k === "Escape" || k === "x" || k === "X") { playUiClickSfx(); finish("skip"); return true; }
    if (k === "Enter" || k === "z" || k === "Z" || k === " ") { choose(); return true; }
    if (k === "ArrowLeft" || k === "ArrowUp") { setCur(cur - 1); return true; }
    if (k === "ArrowRight" || k === "ArrowDown") { setCur(cur + 1); return true; }
    if (k === "1" || k === "2") { cur = Number(k) - 1; choose(); return true; }
    if (k === "q" || k === "Q") { toggleQuiet(); return true; }
    return false;
  });
  host.setCrumb?.("Spell Mimic");
  host.mount(view);
  paint();
  requestAnimationFrame(() => view.classList.remove("is-in"));
  return { promise, cancel: () => finish("skip") };
}

// ── 2. the roll: dice, verdict and the Invoke row on ONE view (mmRoll) ─────
const CRI = () => globalThis.ONI?.CheckRequester?._internal ?? null;
async function rollFace(faces) {
  try { if (globalThis.ONI?.Dice?.roll) return (await globalThis.ONI.Dice.roll(1, faces)).total; } catch {}
  const r = new Roll(`1d${faces}`); await r.evaluate(); return Number(r.total) || 1;
}
const traitRes = (actor) => CRI()?.getTraitResource?.(actor) ?? { key: "fabula_point", label: "Fabula Point", short: "FP" };
const traitPts = (actor) => Number(actor?.system?.props?.[traitRes(actor).key] ?? 0) || 0;
const fpOf = (actor) => Number(actor?.system?.props?.fabula_point ?? 0) || 0;

/** What this learner can invoke right now (each once per roll). */
function invokesFor(actor) {
  const I = CRI();
  return {
    trait: traitPts(actor) >= 1,
    bond: fpOf(actor) >= 1 && (I?.collectBonds?.(actor) ?? []).length > 0,
    divination: !!I?.findDivinationAe?.(actor),
    lucky: !!I?.findLuckyState?.(actor),
  };
}

function rollView(host, spec, actor, signal) {
  const { attrs, dice, dl } = spec;
  const d = [0, 0];
  let bonus = 0, out = null, done = false, busy = true, resolveFn;
  const used = new Set();
  const invokes = [];
  const promise = new Promise((r) => { resolveFn = r; });
  const v = document.createElement("div");
  v.className = "dhv-view mm-roll is-in";
  const can = invokesFor(actor);
  const ib = (k, label, sub) => (can[k] ? `<span class="ch-ib" data-inv="${k}">${label}<small>${sub}</small></span>` : "");
  const res = traitRes(actor);
  v.innerHTML = `<div class="dhv-main"><div class="ch-rollbox"><div class="ch-roll"><div class="ch-die" data-d="A"><small>${attrs.attr1} d${dice.dA}</small><b>?</b></div><i>+</i><div class="ch-die" data-d="B"><small>${attrs.attr2} d${dice.dB}</small><b>?</b></div><i>=</i><div class="ch-die sum"><small>vs DL ${dl}</small><b>?</b></div></div>
    <div class="ch-res"></div>
    <div class="ch-inv" hidden>${ib("trait", "🎭 Invoke Trait", `1 ${res.short} · reroll a die`)}${ib("bond", "🤝 Invoke Bond", "1 FP · + your Bond")}${ib("divination", "🔮 Divination", "reroll both dice")}${ib("lucky", "🍀 Lucky Seven", "a die becomes your number")}</div>
    <div class="ch-pick" hidden></div></div></div>`
    + footerHTML({ text: `<span class="cnt">Spell Mimic</span> · ${escapeHtml(spec.spellName)}`, back: "", go: "Confirm", goOk: false });
  const B = v.querySelectorAll(".ch-die b"), resEl = v.querySelector(".ch-res"), box = v.querySelector(".ch-roll"),
    inv = v.querySelector(".ch-inv"), pk = v.querySelector(".ch-pick"), go = v.querySelector('[data-dhv="go"]');
  const dieEl = (w) => v.querySelector(`.ch-die[data-d="${w}"]`);
  const total = () => d[0] + d[1] + bonus;
  const compute = () => {
    const fumble = d[0] === 1 && d[1] === 1, crit = !fumble && d[0] === d[1] && d[0] >= 6;
    out = F.outcomeOf({ total: total(), isCrit: crit, isFumble: fumble }, dl);
    return out;
  };
  const show = () => {
    compute();
    B[0].textContent = d[0]; B[1].textContent = d[1]; B[2].textContent = total();
    box.classList.toggle("is-pass", out.pass); box.classList.toggle("is-fail", !out.pass);
    resEl.innerHTML = F.resultLine(out, total(), dl).html;
    const anyLeft = [...inv.querySelectorAll(".ch-ib")].some((el) => !el.classList.contains("used"));
    inv.hidden = out.crit || out.fumble || !anyLeft;
    signal?.({ step: "roll", a: d[0], b: d[1], bonus, total: total(), dl, pass: out.pass, crit: out.crit, fumble: out.fumble });
  };
  const tick = async (which, n) => {
    for (let i = 0; i < n; i++) {
      if (which.includes("A")) B[0].textContent = 1 + Math.floor(Math.random() * dice.dA);
      if (which.includes("B")) B[1].textContent = 1 + Math.floor(Math.random() * dice.dB);
      sfx("cursor", MM.TICK_VOL); await wait(MM.TICK_MS);
    }
  };
  // a small choice row under the Invoke row (which die / which Bond); resolves the picked value, or null
  const pickRow = (label, opts, aim = false) => new Promise((resolve) => {
    pk.innerHTML = `<em>${escapeHtml(label)}</em>` + opts.map((o) => `<span data-p="${escapeHtml(o.value)}">${escapeHtml(o.label)}</span>`).join("");
    pk.hidden = false;
    const clearAim = () => { dieEl("A").classList.remove("is-aim"); dieEl("B").classList.remove("is-aim"); };
    const over = (e) => {
      const s = e.target.closest?.("[data-p]"); if (!aim || !s) return;
      clearAim(); for (const w of String(s.dataset.p)) if (w === "A" || w === "B") dieEl(w).classList.add("is-aim");
    };
    const click = (e) => { const s = e.target.closest?.("[data-p]"); if (!s) return; e.stopPropagation(); end(s.dataset.p); };
    const end = (val) => { pk.removeEventListener("pointerover", over); pk.removeEventListener("click", click); pk._cancel = null; pk.hidden = true; clearAim(); resolve(val); };
    pk.addEventListener("pointerover", over); pk.addEventListener("click", click);
    pk._cancel = () => end(null);
  });

  const doInvoke = async (k) => {
    if (busy || used.has(k) || out?.crit || out?.fumble) return;
    const I = CRI();
    busy = true;
    try {
      if (k === "trait") {
        if (traitPts(actor) < 1) { ui.notifications?.warn(`Not enough ${res.label}s (need 1).`); return; }
        sfx("decide", MM.INVOKE_VOL);
        const which = await pickRow("Reroll which?", [{ value: "A", label: attrs.attr1 }, { value: "B", label: attrs.attr2 }, { value: "AB", label: "Both" }], true);
        if (!which) return;
        await actor.update({ [`system.props.${res.key}`]: traitPts(actor) - 1 });
        if (res.key === "fabula_point") await globalThis.FUCompanion?.api?.symbols?.onInvokePaid?.(actor);
        used.add(k); invokes.push(`trait:${which}`); sfx("magic1", MM.INVOKE_VOL);
        for (const w of which) dieEl(w).classList.add("is-aim");
        await tick(which, MM.REROLL_TICKS);
        if (which.includes("A")) d[0] = await rollFace(dice.dA);
        if (which.includes("B")) d[1] = await rollFace(dice.dB);
        dieEl("A").classList.remove("is-aim"); dieEl("B").classList.remove("is-aim");
      } else if (k === "bond") {
        const bonds = I?.collectBonds?.(actor) ?? [];
        if (fpOf(actor) < 1 || !bonds.length) { ui.notifications?.warn("Not enough Fabula Points (need 1)."); return; }
        sfx("decide", MM.INVOKE_VOL);
        let bond = bonds[0];
        if (bonds.length > 1) {
          const idx = await pickRow("Which Bond?", bonds.map((b) => ({ value: String(b.idx), label: `${b.name} +${b.bonus}` })));
          if (!idx) return;
          bond = bonds.find((b) => String(b.idx) === idx) ?? bond;
        }
        await actor.update({ "system.props.fabula_point": fpOf(actor) - 1 });
        await globalThis.FUCompanion?.api?.symbols?.onInvokePaid?.(actor);
        used.add(k); invokes.push(`bond:${bond.name}`); bonus += Number(bond.bonus) || 0; sfx("magic1", MM.INVOKE_VOL);
      } else if (k === "divination") {
        const r = await I?.consumeDivinationCharge?.(actor);
        if (!r?.ok) { ui.notifications?.warn("Divination: no charge left."); return; }
        used.add(k); invokes.push("divination"); sfx("magic1", MM.INVOKE_VOL);
        await tick("AB", MM.REROLL_TICKS);
        d[0] = await rollFace(dice.dA); d[1] = await rollFace(dice.dB);
      } else if (k === "lucky") {
        const luck = I?.findLuckyState?.(actor);
        if (!luck) { ui.notifications?.warn("Lucky Seven unavailable (no Ready charge this scene)."); return; }
        const L = luck.luckyNumber;
        sfx("decide", MM.INVOKE_VOL);
        const which = await pickRow(`Replace with ${L}?`, [{ value: "A", label: `${attrs.attr1} ${d[0]} → ${L}` }, { value: "B", label: `${attrs.attr2} ${d[1]} → ${L}` }], true);
        if (!which) return;
        const api = I.chargesApi?.();
        if (luck.viaReady) {
          const spent = await api?.consume?.(luck.readyEffect, { count: 1, deleteWhenEmpty: true });
          if (!spent?.ok) { ui.notifications?.error("Lucky Seven: could not spend the once-per-scene charge."); return; }
        }
        if (luck.sceneId) { try { await luck.storeEffect.update({ [`flags.${MOD}.${I.LS_USED_SCENE_FLAG}`]: luck.sceneId }); } catch (e) { console.warn(TAG, "Lucky Seven marker", e); } }
        const i = which === "B" ? 1 : 0, old = d[i];
        d[i] = Math.min(i ? dice.dB : dice.dA, L);   // a die cannot show more than its size
        try { await api?.set?.(luck.storeEffect, old, { deleteWhenEmpty: false }); } catch (e) { console.warn(TAG, "Lucky Seven store", e); }
        used.add(k); invokes.push(`lucky:${which}`); sfx("magic1", MM.INVOKE_VOL);
      }
      inv.querySelector(`[data-inv="${k}"]`)?.classList.add("used");
      show(); sfx(out.pass ? "decide" : "buzzer", MM.REROLL_RESULT_VOL);
    } catch (e) {
      console.error(TAG, "invoke failed", e);
      ui.notifications?.error("Spell Mimic: the invoke failed (see console).");
    } finally { busy = false; }
  };
  const confirm = () => {
    if (busy || done || !out) return;
    done = true; offKeys(); v.inert = true; playUiClickSfx();
    resolveFn({ a: d[0], b: d[1], bonus, total: total(), ...out, invokes });
  };
  v.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-dhv]");
    if (b) { e.stopPropagation(); if (!b.classList.contains("is-off")) confirm(); return; }
    const i = e.target.closest?.("[data-inv]");
    if (i) { e.stopPropagation(); doInvoke(i.dataset.inv); }
  });
  const offKeys = onKeys(v, (k) => {
    if (k === "Enter" || k === "z" || k === "Z") { if (!pk.hidden) return false; confirm(); return true; }
    if (k === "Escape" && !pk.hidden) { pk._cancel?.(); return true; }
    return false;
  });
  host.mount(v);
  host.pushCrumb?.("Check");
  requestAnimationFrame(() => v.classList.remove("is-in"));
  (async () => {
    await tick("AB", MM.TICKS);
    d[0] = await rollFace(dice.dA); d[1] = await rollFace(dice.dB);
    show(); sfx(out.pass ? "decide" : "buzzer", MM.RESULT_VOL);
    await wait(MM.AFTER_RESULT_MS);
    go.classList.remove("is-off"); go.setAttribute("aria-disabled", "false");
    busy = false;
  })().catch((e) => { console.error(TAG, "roll failed", e); busy = false; });
  return {
    promise,
    endLine(html) { resEl.innerHTML = html; inv.hidden = true; pk.hidden = true; go.classList.add("is-off"); },
    view: v,
    cancel: () => { if (done) return; done = true; offKeys(); v.inert = true; resolveFn(null); },
  };
}

// ── 3. memory full: forget one (mmForget) ──────────────────────────────────
function forgetView(host, spec) {
  const need = Math.max(1, Number(spec.needSlots) || 1);
  const items = (spec.known ?? []).map((k) => ({
    primary: k.name, secondary: `${k.speciesLabel || ""}${k.speciesLabel ? " · " : ""}${k.tier || ""}${Number(k.slots) > 1 ? ` · ${k.slots} slots` : ""}`,
    ...(k.img ? { imageUrl: k.img } : { fallbackIcon: "📖" }), value: k.key,
  }));
  return pickDocked(host, {
    title: "Forget one", crumb: "Spell Mimic · Forget",
    subtitle: need > 1 ? `Memory full: pick spells worth ${need} slots to forget. They go back to Seen.` : "Memory full: pick one spell to forget. It goes back to Seen.",
    multiSelect: true, maxSelect: need > 1 ? 0 : 1, confirmLabel: "Forget", cancelLabel: "Keep in Seen",
    groups: [{ items }],
  });
}

// ── Camera Obscura: pick one of the studied enemy's spells (no check) ──────
/**
 * The Study already rolled 13+, so there is no learning check (decided 12-03): the player picks one spell, or none,
 * then the forget pick when memory is full. Same drawer, same list view as the forget pick.
 */
async function runCameraSession(host, spec, { signal, isCancelled, setCurrent }) {
  const items = (spec.choices ?? []).map((c) => ({
    primary: c.spellName, secondary: c.line, ...(c.spellImg ? { imageUrl: c.spellImg } : { fallbackIcon: "📖" }),
    value: c.key, cardHtml: c.card,
  }));
  signal?.({ step: "camera" });
  const cur = pickDocked(host, {
    title: "Camera Obscura", crumb: "Spell Mimic · Camera Obscura",
    subtitle: `Study ${spec.total}: learn one of the ${spec.creature}'s spells. No check needed.`,
    confirmLabel: "Learn", cancelLabel: "Not now", groups: [{ items }],
  });
  setCurrent(cur);
  const key = await cur.promise;
  const choice = (spec.choices ?? []).find((c) => c.key === key);
  if (isCancelled() || !choice) { signal?.({ step: "done", pick: "skip" }); return { pick: "skip", quiet: false }; }
  let forgetKeys = [];
  if (choice.needSlots > 0) {
    const sub = { ...spec, needSlots: choice.needSlots };
    const slotsOf = (k) => Number((spec.known ?? []).find((x) => x.key === k)?.slots) || 1;
    signal?.({ step: "forget" });
    for (;;) {
      const fv = forgetView(host, sub);
      setCurrent(fv);
      const keys = await fv.promise;
      if (isCancelled() || !keys) { signal?.({ step: "done", pick: "skip" }); return { pick: "skip", quiet: false }; }
      if (keys.reduce((n, k) => n + slotsOf(k), 0) >= choice.needSlots) { forgetKeys = keys; break; }
      ui.notifications?.warn(`Pick spells worth ${choice.needSlots} slots.`);
    }
  }
  signal?.({ step: "done", pick: "learn", learned: true });
  return { pick: "learn", quiet: false, choiceKey: choice.key, forgetKeys, roll: { pass: true, camera: true } };
}

// ── the whole session on the answering client ──────────────────────────────
/**
 * @param {object} spec  built by mimic-battle.js (JSON-safe: it crosses the socket)
 * @param {{ signal?:Function, externalCancel?:Promise }} o
 * @returns {Promise<{ pick:"learn"|"skip", quiet:boolean, roll?:object, forgetKeys?:string[], keepSeen?:boolean }>}
 */
export async function runMimicSession(spec, { signal = null, externalCancel = null } = {}) {
  ensureStyles();
  const actor = game.actors?.get(spec.actorId) ?? (spec.actorUuid ? fromUuidSync(spec.actorUuid) : null);
  const { host, close } = openHost(spec.actorId);
  let current = null;
  let cancelled = false;
  externalCancel?.then?.(() => { cancelled = true; current?.cancel?.(); current?.cleanup?.(); });
  try {
    sfx("cursor", 0.3);
    if (spec.mode === "camera") {
      return await runCameraSession(host, spec, { signal, isCancelled: () => cancelled, setCurrent: (c) => { current = c; } });
    }
    current = promptView(host, spec, signal);
    const { pick, quiet } = await current.promise;
    if (cancelled || pick !== "learn" || !actor) { signal?.({ step: "done", pick: "skip", quiet }); return { pick: "skip", quiet }; }

    current = rollView(host, spec, actor, signal);
    const roll = await current.promise;
    if (!roll) return { pick: "skip", quiet };
    const rv = current;
    if (!roll.pass) {
      rv.endLine("<b>Not learned.</b> Kept in Seen: retry at the next rest, or the next time it's cast.");
      signal?.({ step: "done", pick: "learn", learned: false, roll, quiet });
      await wait(MM.END_LINE_MS);
      return { pick: "learn", quiet, roll };
    }
    let forgetKeys = [];
    if (spec.full) {
      const need = Math.max(1, Number(spec.needSlots) || 1);
      const slotsOf = (k) => Number((spec.known ?? []).find((x) => x.key === k)?.slots) || 1;
      signal?.({ step: "forget" });
      for (;;) {
        current = forgetView(host, spec);
        const keys = await current.promise;
        if (cancelled || !keys) {
          signal?.({ step: "done", pick: "learn", learned: false, keepSeen: true, roll, quiet });
          return { pick: "learn", quiet, roll, keepSeen: true };
        }
        if (keys.reduce((n, k) => n + slotsOf(k), 0) >= need) { forgetKeys = keys; break; }
        ui.notifications?.warn(`Pick spells worth ${need} slots.`);
      }
      host.mount(rv.view);
    }
    rv.endLine(`<b>Learned.</b> ${escapeHtml(spec.spellName)} joins ${escapeHtml(spec.learner)}'s spells.`);
    signal?.({ step: "done", pick: "learn", learned: true, roll, quiet });
    await wait(MM.END_LINE_MS);
    return { pick: "learn", quiet, roll, forgetKeys };
  } finally {
    close();
  }
}
