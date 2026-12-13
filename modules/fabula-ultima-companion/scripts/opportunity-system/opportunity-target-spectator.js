// ============================================================================
// Opportunity System — Target-pick spectator view (out of battle only)
//
// Approved mockup: session-mode/mockups/ux-batch-1213 tab "2. OPPORTUNITY
// TARGET" (12-13). Ported 1:1 — texts, colours, sizes, timings, sounds.
//
// After the wheel, an effect's pre phase picks a target. The picker's client
// used to broadcast nothing, so every other client saw silence. Now:
//
//   Creature target (pickToken → JRPG targeting):
//     every OTHER client gets the "Spectating — Hina is choosing a target for
//     Affliction…" pill and a mirrored cursor on its own map: dashed gold ring
//     + bobbing arrow + blue name tag, moving (220 ms ease) to whatever token
//     the picker hovers / targets. BattleCursor_2 on each move. On the pick the
//     ring locks red, white flash, opportunity_confirmed, gold line
//     "✦ Affliction → Imp A" for 2 s, then it all clears. Cancel clears.
//
//   Party-member target (pickPartyMember):
//     a read-only copy of the portrait picker (tag "HINA IS CHOOSING", title
//     "Succor: choose a party member"), gold glow following the picker's
//     selection (BattleCursor_2), lock = red glow + flash + confirmed + chip
//     "Hina → Keren"; plus the pill "Spectating — Hina is choosing who gets
//     Succor…".
//
// Messages ride the opportunity channel (module.fabula-ultima-companion, OPP_
// prefix); opportunity-manager.js hands them to receive(). Pure UI: nothing
// here can change the outcome. Only the picker's client sends, and only when
// the cursor lands on a DIFFERENT target (no per-frame traffic).
//
// Battle is untouched: there pickToken goes through the Battle Director's own
// remote pick (bd-ext-pick + dhud-wait + ally-watch) and never reaches here.
//
// API: window["oni.OppTargetSpectator"]
//   setPickContext({ key, actorName, optionId, optionLabel } | null)   manager
//   beginTokenPick({ allowedTokenUuids })  → { lock(token), cancel() } | null
//   beginPartyPick({ members, sel })       → { select(i), lock(i), cancel() } | null
//   handles(type) / receive(msg)                                         manager
// ============================================================================
(() => {
  const TAG       = "[ONI][OpportunitySystem:TargetSpectator]";
  const MODULE_ID = "fabula-ultima-companion";
  const SOCKET_CH = `module.${MODULE_ID}`;
  const GUARD     = "__ONI_OPP_TARGET_SPECTATOR__";
  if (window[GUARD]) return;
  window[GUARD] = true;

  // ── Messages ────────────────────────────────────────────────────────────────
  const MSG = Object.freeze({
    TGT_OPEN:  "OPP_SPEC_TGT_OPEN",   // { key, pickerName, optionLabel, sceneId }
    TGT_MOVE:  "OPP_SPEC_TGT_MOVE",   // { key, tokenId, sceneId }
    TGT_LOCK:  "OPP_SPEC_TGT_LOCK",   // { key, tokenId, sceneId, targetName }
    TGT_CLOSE: "OPP_SPEC_TGT_CLOSE",  // { key }
    PM_OPEN:   "OPP_SPEC_PM_OPEN",    // { key, pickerName, optionId, optionLabel, members:[{name,img}], sel }
    PM_SEL:    "OPP_SPEC_PM_SEL",     // { key, sel }
    PM_LOCK:   "OPP_SPEC_PM_LOCK",    // { key, sel }
    PM_CLOSE:  "OPP_SPEC_PM_CLOSE",   // { key }
  });
  const ALL_TYPES = new Set(Object.values(MSG));

  // ── Mockup constants (one block — diff against template.html) ─────────────
  const FORGE_SOUND_BASE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/";
  const SFX_CURSOR  = FORGE_SOUND_BASE + "BattleCursor_2.wav";
  const SFX_CONFIRM = FORGE_SOUND_BASE + "opportunity_confirmed.wav";
  const VOL_CURSOR  = 0.5;    // sfx("BattleCursor_2", .5)
  const VOL_CONFIRM = 0.45;   // sfx("opportunity_confirmed", .45)
  const ARROW_DY    = -120;   // cursorOn(): arrow at y - 120
  const TAG_DY      = 96;     // cursorOn(): name tag at y + 96
  const LOCK_HOLD_MS = 2000;  // gold line "for ~2 s", then everything clears
  const FLASH_MS    = 600;    // flash(): .g-flash removed after 600 ms (.45 s anim)
  const SPEC_MAX_MS = 130_000; // stale guard: a lost close never strands an overlay

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function playSound(url, vol) {
    try { (foundry.audio.AudioHelper ?? AudioHelper).play({ src: url, volume: vol, autoplay: true }, false); }
    catch (_) {}
  }

  // ── Styles (copied from the mockup; class names prefixed oni-ots-) ─────────
  const STYLE_ID = "oni-opp-target-spectator-styles";
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      .oni-ots-layer{position:fixed;inset:0;pointer-events:none;z-index:60;overflow:hidden}
      .oni-ots-top{position:fixed;inset:0;pointer-events:none;z-index:100015;overflow:hidden}
      .oni-ots-ring{position:absolute;width:170px;height:170px;margin:-85px 0 0 -85px;border-radius:50%;pointer-events:none;box-sizing:content-box}
      .oni-ots-ring.cursor{border:3px dashed #ffd36b;box-shadow:0 0 16px 4px rgba(255,211,107,.45),inset 0 0 14px rgba(255,211,107,.35);animation:oni-ots-spin 3.2s linear infinite;transition:left .22s cubic-bezier(.2,.8,.2,1),top .22s cubic-bezier(.2,.8,.2,1)}
      .oni-ots-ring.lock{border:4px solid #ff6a4a;box-shadow:0 0 26px 8px rgba(255,90,60,.6);animation:none}
      .oni-ots-arrow{position:absolute;margin-left:-14px;width:0;height:0;border-left:14px solid transparent;border-right:14px solid transparent;border-top:20px solid #ffd36b;filter:drop-shadow(0 2px 2px #000);animation:oni-ots-bob .7s ease-in-out infinite alternate;transition:left .22s cubic-bezier(.2,.8,.2,1),top .22s cubic-bezier(.2,.8,.2,1)}
      .oni-ots-ptag{position:absolute;transform:translateX(-50%);background:#1f5aa0;color:#fff;font:700 13px "Signika",sans-serif;padding:2px 8px;border-radius:9px;border:2px solid #f6f1e6;white-space:nowrap;transition:left .22s cubic-bezier(.2,.8,.2,1),top .22s cubic-bezier(.2,.8,.2,1)}
      @keyframes oni-ots-spin{to{transform:rotate(360deg)}}
      @keyframes oni-ots-bob{from{transform:translateY(0)}to{transform:translateY(-8px)}}
      .oni-ots-pill{position:absolute;left:50%;top:calc(100vh - 120px);transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 22px;border-radius:24px;background:rgba(20,15,8,.92);border:2px solid #b7935a;color:#f4ead2;font:700 17px "Signika",sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.6);white-space:nowrap}
      .oni-ots-pill .dot{width:11px;height:11px;border-radius:50%;background:#ffd36b;box-shadow:0 0 10px #ffd36b;animation:oni-ots-pulse 1s ease-in-out infinite alternate}
      .oni-ots-pill b{color:#ffd36b}
      @keyframes oni-ots-pulse{from{opacity:.4}to{opacity:1}}
      .oni-ots-gold{position:absolute;left:50%;top:150px;transform:translateX(-50%);font:700 30px "Cinzel","Georgia",serif;color:#ffe2a0;text-shadow:0 0 10px rgba(255,200,90,.65),0 2px 2px #000;white-space:nowrap}
      .oni-ots-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
      .oni-ots-flash.go{animation:oni-ots-flash .45s ease-out}
      @keyframes oni-ots-flash{0%{opacity:.55}100%{opacity:0}}
      .oni-ots-dim{position:absolute;inset:0;background:#000;opacity:.45}
      .oni-ots-pp{position:absolute;left:calc(50vw - 350px);top:calc(50vh - 210px);width:700px;padding:14px 16px 46px;border:2px solid #7a6a55;border-radius:14px;background:linear-gradient(180deg,#f6f1e6,#ebe3d0);box-shadow:0 16px 48px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.5) inset;color:#3a3228;font-family:"Inter","Signika","Segoe UI",sans-serif;box-sizing:content-box;text-align:left;line-height:normal}
      .oni-ots-pp .tag{display:inline-block;font-size:9.5px;font-weight:900;letter-spacing:.5px;color:#7a6a55;padding:2px 8px;border:1px solid #7a6a55;border-radius:6px;background:rgba(255,255,255,.45);margin-bottom:4px}
      .oni-ots-pp .ttl{font-size:15px;font-weight:900;letter-spacing:.32px;text-transform:uppercase;text-align:center;padding-bottom:7px;border-bottom:2px solid #7a6a55;margin-bottom:8px}
      .oni-ots-pp .prow{display:flex;gap:14px;justify-content:center;margin-top:14px}
      .oni-ots-pp .pcol{width:150px;text-align:center}
      .oni-ots-pp .pf{width:96px;height:96px;margin:0 auto;border-radius:12px;border:3px solid #7a6a55;background:#2a2420 center 15%/cover no-repeat;position:relative;transition:filter .3s,border-color .3s;box-sizing:content-box}
      .oni-ots-pp .nm{font-weight:800;font-size:13.5px;margin-top:4px}
      .oni-ots-pp .chip{position:absolute;left:0;right:0;margin:auto;width:max-content;bottom:12px;display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:9px;border:1px solid #2f7a3c;background:#fff8;white-space:nowrap;color:#2f7a3c}
      .oni-ots-pp .chip::before{content:"✓"}
    `;
    document.head.appendChild(s);
  }

  function el(html, parent) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    const n = t.content.firstElementChild;
    parent.appendChild(n);
    return n;
  }

  function flash(parent) {
    const f = el('<div class="oni-ots-flash"></div>', parent);
    f.classList.add("go");
    setTimeout(() => f.remove(), FLASH_MS);
  }

  // ── Pill wording ────────────────────────────────────────────────────────────
  // Party picks name what the pick is FOR. "who gets X" reads right for every
  // current party-pick opportunity (Advantage, Succor, Calm, Sooth); Bonding
  // keeps the mockup's own line in case it ever moves onto this picker.
  const PARTY_PHRASE = {
    bonding: label => `who to <b>Bond</b> with…`,
  };
  const partyPhrase = (optionId, label) =>
    (PARTY_PHRASE[optionId] ?? (l => `who gets <b>${esc(l)}</b>…`))(label);

  // ── Shared state on a SPECTATOR client ─────────────────────────────────────
  let _spec = null;   // { key, kind:"tgt"|"pm", layer, top, ..., timer }

  function clearSpec(key = null) {
    const s = _spec;
    if (!s) return;
    if (key && s.key !== key) return;
    _spec = null;
    clearTimeout(s.timer);
    clearTimeout(s.holdTimer);
    if (s.raf) cancelAnimationFrame(s.raf);
    s.layer?.remove();
    s.top?.remove();
  }

  function newSpec(kind, key) {
    clearSpec();
    ensureStyles();
    const layer = el('<div class="oni-ots-layer"></div>', document.body);   // map-space (under the UI)
    const top   = el('<div class="oni-ots-top"></div>', document.body);     // screen-space (over everything)
    _spec = { kind, key, layer, top, timer: setTimeout(() => clearSpec(key), SPEC_MAX_MS) };
    return _spec;
  }

  // Token centre → viewport px on THIS client (its own camera).
  function tokenScreenPos(tokenId, sceneId) {
    if (sceneId && canvas?.scene?.id && sceneId !== canvas.scene.id) return null;
    const t = canvas?.tokens?.get?.(tokenId);
    if (!t || !t.visible) return null;
    const c = t.center;
    const p = canvas.stage.worldTransform.apply(new PIXI.Point(c.x, c.y));
    const r = canvas.app?.view?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    return { x: p.x + r.left, y: p.y + r.top };
  }

  // ── Creature target: spectator side ────────────────────────────────────────
  function cursorEls(s, name) {
    if (s.ring) return;
    s.ring  = el('<div class="oni-ots-ring cursor"></div>', s.layer);
    s.arrow = el('<div class="oni-ots-arrow"></div>', s.layer);
    s.ptag  = name ? el(`<div class="oni-ots-ptag">${esc(name)}</div>`, s.layer) : null;
  }

  function placeCursor(s, pos) {
    const set = (n, x, y) => {
      if (!n) return;
      const l = `${Math.round(x)}px`, t = `${Math.round(y)}px`;
      if (n.style.left !== l) n.style.left = l;
      if (n.style.top !== t) n.style.top = t;
    };
    set(s.ring, pos.x, pos.y);
    set(s.arrow, pos.x, pos.y + ARROW_DY);
    set(s.ptag, pos.x, pos.y + TAG_DY);
  }

  // Follow the camera: the ring sits on a token, not on a screen point.
  function trackLoop() {
    const s = _spec;
    if (!s || s.kind !== "tgt") return;
    if (s.tokenId && s.ring) {
      const pos = tokenScreenPos(s.tokenId, s.sceneId);
      const vis = pos ? "" : "none";
      for (const n of [s.ring, s.arrow, s.ptag]) if (n && n.style.display !== vis) n.style.display = vis;
      if (pos) placeCursor(s, pos);
    }
    s.raf = requestAnimationFrame(trackLoop);
  }

  function tgtOpen(p) {
    const s = newSpec("tgt", p.key);
    s.pickerName = p.pickerName ?? "";
    s.optionLabel = p.optionLabel ?? "Opportunity";
    s.sceneId = p.sceneId ?? null;
    s.pill = el(`<div class="oni-ots-pill"><span class="dot"></span>Spectating — <b>${esc(s.pickerName)}</b> is choosing a target for <b>${esc(s.optionLabel)}</b>…</div>`, s.top);
    s.raf = requestAnimationFrame(trackLoop);
    if (p.tokenId) tgtMove({ key: p.key, tokenId: p.tokenId, sceneId: p.sceneId }, { silent: true });
  }

  function tgtMove(p, { silent = false } = {}) {
    const s = _spec;
    if (!s || s.kind !== "tgt" || s.key !== p.key || s.locked) return;
    if (p.tokenId === s.tokenId) return;
    const first = !s.ring;
    s.tokenId = p.tokenId;
    if (p.sceneId) s.sceneId = p.sceneId;
    const pos = tokenScreenPos(s.tokenId, s.sceneId);
    if (first) {
      cursorEls(s, s.pickerName);
      // First placement: no slide in from 0,0 — park it, then re-enable the ease.
      for (const n of [s.ring, s.arrow, s.ptag]) if (n) n.style.transition = "none";
      if (pos) placeCursor(s, pos);
      void s.ring.offsetWidth;
      for (const n of [s.ring, s.arrow, s.ptag]) if (n) n.style.transition = "";
    } else if (pos) {
      placeCursor(s, pos);
    }
    // cursorOn() appears silently; each MOVE ticks.
    if (!first && !silent && pos) playSound(SFX_CURSOR, VOL_CURSOR);
  }

  function tgtLock(p) {
    const s = _spec;
    if (!s || s.kind !== "tgt" || s.key !== p.key) return;
    if (p.tokenId && p.tokenId !== s.tokenId) tgtMove({ key: p.key, tokenId: p.tokenId, sceneId: p.sceneId }, { silent: true });
    s.locked = true;
    if (s.ring) { s.ring.classList.add("lock"); s.arrow.style.borderTopColor = "#ff6a4a"; }
    s.pill?.remove();
    flash(s.top);
    playSound(SFX_CONFIRM, VOL_CONFIRM);
    const who = p.targetName || canvas?.tokens?.get?.(p.tokenId)?.name || "";
    el(`<div class="oni-ots-gold">✦ ${esc(s.optionLabel)}${who ? ` → ${esc(who)}` : ""}</div>`, s.top);
    s.holdTimer = setTimeout(() => clearSpec(s.key), LOCK_HOLD_MS);
  }

  // ── Party member: spectator side ───────────────────────────────────────────
  const GLOW_HOVER = "0 0 0 4px #ffd36b,0 0 18px #ffd36b";
  const GLOW_LOCK  = "0 0 0 4px #ff6a4a,0 0 22px #ff6a4a";

  function pmHighlight(s, i, glow = GLOW_HOVER) {
    s.cols.forEach((c, j) => { c.querySelector(".pf").style.boxShadow = j === i ? glow : "none"; });
  }

  function pmOpen(p) {
    const members = Array.isArray(p.members) ? p.members : [];
    if (!members.length) return;
    const s = newSpec("pm", p.key);
    s.pickerName = p.pickerName ?? "";
    s.members = members;
    const label = p.optionLabel ?? "Opportunity";
    el('<div class="oni-ots-dim"></div>', s.top);
    s.pill = el(`<div class="oni-ots-pill"><span class="dot"></span>Spectating — <b>${esc(s.pickerName)}</b> is choosing ${partyPhrase(p.optionId, label)}</div>`, s.top);
    s.panel = el(`<div class="oni-ots-pp"><div class="tag">${esc(String(s.pickerName).toUpperCase())} IS CHOOSING</div><div class="ttl">${esc(label)}: choose a party member</div><div class="prow"></div></div>`, s.top);
    const row = s.panel.querySelector(".prow");
    s.cols = members.map(m => {
      const col = el(`<div class="pcol"><div class="pf"></div><div class="nm">${esc(m.name)}</div></div>`, row);
      if (m.img) col.querySelector(".pf").style.backgroundImage = `url("${String(m.img).replace(/"/g, "%22")}")`;
      return col;
    });
    s.sel = Number.isInteger(p.sel) && p.sel >= 0 && p.sel < members.length ? p.sel : null;
    if (s.sel !== null) pmHighlight(s, s.sel);
  }

  function pmSel(p) {
    const s = _spec;
    if (!s || s.kind !== "pm" || s.key !== p.key || s.locked) return;
    const i = Number(p.sel);
    if (!Number.isInteger(i) || i < 0 || i >= s.cols.length || i === s.sel) return;
    s.sel = i;
    pmHighlight(s, i);
    playSound(SFX_CURSOR, VOL_CURSOR);
  }

  function pmLock(p) {
    const s = _spec;
    if (!s || s.kind !== "pm" || s.key !== p.key) return;
    const i = Number(p.sel);
    if (!Number.isInteger(i) || i < 0 || i >= s.cols.length) { clearSpec(s.key); return; }
    s.locked = true;
    s.sel = i;
    pmHighlight(s, i, GLOW_LOCK);
    flash(s.top);
    playSound(SFX_CONFIRM, VOL_CONFIRM);
    el(`<div class="chip">${esc(s.pickerName)} → ${esc(s.members[i]?.name ?? "")}</div>`, s.panel);
    s.holdTimer = setTimeout(() => clearSpec(s.key), LOCK_HOLD_MS);
  }

  // ── Dispatch (called by opportunity-manager.js's socket listener) ──────────
  function receive(msg) {
    const p = msg?.payload ?? {};
    if (!p.key) return;
    try {
      switch (msg.type) {
        case MSG.TGT_OPEN:  tgtOpen(p); break;
        case MSG.TGT_MOVE:  tgtMove(p); break;
        case MSG.TGT_LOCK:  tgtLock(p); break;
        case MSG.PM_OPEN:   pmOpen(p); break;
        case MSG.PM_SEL:    pmSel(p); break;
        case MSG.PM_LOCK:   pmLock(p); break;
        case MSG.TGT_CLOSE:
        case MSG.PM_CLOSE:  clearSpec(p.key); break;
      }
    } catch (e) { console.error(TAG, "receive failed", msg?.type, e); }
  }

  // ── Picker side ─────────────────────────────────────────────────────────────
  // The manager publishes who is picking and for which opportunity just before
  // the effect's pre phase runs, and clears it after.
  let _ctx = null;
  let _seq = 0;
  function setPickContext(ctx) { _ctx = ctx ? { ...ctx } : null; }

  const emit = (type, payload) => { try { game.socket.emit(SOCKET_CH, { type, payload }); } catch (e) { console.warn(TAG, "emit failed", e); } };
  const inBattle = () => { try { return !!window["oni.OppEffectUtils"]?.isInBattle?.(); } catch { return false; } };
  const pickKey = () => `${_ctx?.key ?? "opp"}:t${++_seq}`;

  /**
   * Start broadcasting a creature pick. Returns null (and sends nothing) when no
   * opportunity is being resolved here, or in battle.
   */
  function beginTokenPick({ allowedTokenUuids = null } = {}) {
    if (!_ctx || inBattle()) return null;
    const key = pickKey();
    const sceneId = canvas?.scene?.id ?? null;
    const allowed = Array.isArray(allowedTokenUuids) && allowedTokenUuids.length ? new Set(allowedTokenUuids) : null;
    const eligible = t => !!t?.actor && (!allowed || allowed.has(t.document?.uuid));
    let lastId = null, done = false;

    const send = t => {
      if (done || !eligible(t) || t.id === lastId) return;
      lastId = t.id;
      emit(MSG.TGT_MOVE, { key, tokenId: t.id, sceneId });
    };
    const onHover  = (t, hovered) => { if (hovered) send(t); };
    const onTarget = (user, t, targeted) => { if (targeted && user?.id === game.user?.id) send(t); };
    const hHover  = Hooks.on("hoverToken", onHover);
    const hTarget = Hooks.on("targetToken", onTarget);

    emit(MSG.TGT_OPEN, { key, pickerName: _ctx.actorName ?? "", optionLabel: _ctx.optionLabel ?? "Opportunity", sceneId });

    const stop = () => { done = true; Hooks.off("hoverToken", hHover); Hooks.off("targetToken", hTarget); };
    return {
      key,
      lock(token) {
        if (done) return;
        stop();
        if (!token?.id) { emit(MSG.TGT_CLOSE, { key }); return; }
        emit(MSG.TGT_LOCK, { key, tokenId: token.id, sceneId, targetName: token.name ?? token.document?.name ?? "" });
      },
      cancel() { if (done) return; stop(); emit(MSG.TGT_CLOSE, { key }); },
    };
  }

  /** Start broadcasting a party-member pick. members: Actor[]; sel: start index. */
  function beginPartyPick({ members = [], sel = 0 } = {}) {
    if (!_ctx || inBattle() || !members.length) return null;
    const key = pickKey();
    let last = sel, done = false;
    emit(MSG.PM_OPEN, {
      key,
      pickerName:  _ctx.actorName ?? "",
      optionId:    _ctx.optionId ?? null,
      optionLabel: _ctx.optionLabel ?? "Opportunity",
      members:     members.map(a => ({ name: a.name, img: a.img ?? null })),
      sel,
    });
    return {
      key,
      select(i) { if (done || i === last) return; last = i; emit(MSG.PM_SEL, { key, sel: i }); },
      lock(i)   { if (done) return; done = true; emit(MSG.PM_LOCK, { key, sel: i }); },
      cancel()  { if (done) return; done = true; emit(MSG.PM_CLOSE, { key }); },
    };
  }

  window["oni.OppTargetSpectator"] = Object.freeze({
    MSG,
    handles: type => ALL_TYPES.has(type),
    receive,
    clear: () => clearSpec(),
    setPickContext,
    getPickContext: () => (_ctx ? { ..._ctx } : null),
    beginTokenPick,
    beginPartyPick,
    isShowing: () => !!_spec,
  });

  console.debug(TAG, "ready");
})();
