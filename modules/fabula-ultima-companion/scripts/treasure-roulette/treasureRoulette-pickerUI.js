// ============================================================================
// [TreasureRoulette] Picker UI • Foundry VTT v12
// ----------------------------------------------------------------------------
// The two Skeletal Key screens. Same contract as the recipient and equip
// screens, so TR.Flow drives them through askScreen() exactly like those:
//   show({ payload, interactive, requestId }) -> Promise<choice | null>
//   hide(opts)
//
// KeyPromptUI — "Use a Skeletal Key?", asked BEFORE the roulette opens. It names
//   only the roulette type and the key count: the pool does not exist yet, so
//   the question is "pick or spin", never "is this pool worth a key?".
//     -> { use: boolean }
//
// PickerUI — the roulette ring itself, opened through UI.openRing so it is the
//   exact screen a spin would show, with the wheel replaced by the player's
//   hand: hover a panel for its tooltip, click it, confirm on its full card.
//   Unlike the other screens it does not answer through its promise: every
//   confirmed pick goes to opts.onChoice({ tableResultId }), because the host may
//   turn a pick down (control was handed over meanwhile) and the picker must
//   then still be usable. The promise only settles (null) when it closes.
//   There is no time limit: the party may talk it over for as long as it likes.
//   hide({ keep: true }) leaves the ring on screen, inert, so the reveal
//   (UI.play on the locked packet) can adopt it without a blink. A safety timer
//   takes it down if no reveal ever claims it.
//
// WHO PICKS
// payload.authority names the one user whose clicks count; TR.Flow keeps it on
// the Movement Control main controller and pushes changes through setAuthority().
// Everyone else watches: they can hover every panel, and see which one the
// picker has open in its confirmation. A GM also gets a Take over button, for
// when the controller is gone. The key prompt is simply inert for watchers.
// ============================================================================

(() => {
  const TAG = "[TreasureRoulette][PickerUI]";
  const STYLE_ID = "oni-tr-picker-style";
  const HEAD_CLASS = "tr-pk-head";
  const FOOT_CLASS = "tr-pk-foot";

  // A kept ring that no reveal adopts (the flow died between pick and lock) is
  // removed after this long rather than left up as a dead overlay.
  const KEEP_SAFETY_MS = 20000;

  const kit = () => globalThis.ONI?.TreasureRoulette?.UIKit;
  const rouletteUI = () => window["oni.TreasureRoulette.UI"];
  const esc = (s) => (kit()?.esc ?? ((v) => String(v ?? "")))(s);

  // The confirmation ignores input this long, so a double-click on a panel
  // cannot answer it.
  const CONFIRM_ARM_MS = 500;

  // A pick the host never acted on (lost message, refused) unlocks after this.
  const SUBMIT_UNLOCK_MS = 4000;

  const waitingFor = (who, what = "") =>
    who ? `Waiting for ${who}${what}…` : `Waiting for the party leader${what}…`;

  function ensureStyles() {
    kit()?.ensureKitStyles?.();
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = `
      /* The ring lays its panels out with pointer-events off — a spin is not
         clickable. The picker turns them back on. */
      .oni-treasure-roulette-overlay.tr-pk-live .oni-roulette-panel {
        pointer-events: auto;
      }
      .oni-treasure-roulette-overlay.tr-pk-live.tr-pk-interactive .oni-roulette-panel {
        cursor: pointer;
      }
      .oni-treasure-roulette-overlay.tr-pk-live .oni-roulette-panel:hover {
        opacity: 1;
        filter: brightness(1.06);
        transform: translate(-50%, -50%) scale(1.03);
      }
      .oni-treasure-roulette-overlay.tr-pk-live.tr-pk-interactive .oni-roulette-panel:hover {
        box-shadow:
          0 14px 26px rgba(0,0,0,0.35),
          0 0 0 3px rgba(255, 235, 185, 0.55),
          inset 0 0 0 2px rgba(60,35,20,0.25);
      }

      .oni-treasure-roulette-overlay .${HEAD_CLASS} {
        position: absolute; top: 4vh; left: 0; right: 0;
        text-align: center; pointer-events: none;
        font-family: "Signika", "Palatino Linotype", Palatino, Georgia, serif;
      }
      .${HEAD_CLASS} .tr-pk-title {
        font-size: 36px; font-weight: 800; letter-spacing: 1px;
        color: #fff6e2;
        text-shadow: 0 3px 0 rgba(0,0,0,.5), 0 0 22px rgba(255,200,110,.35);
      }
      .${HEAD_CLASS} .tr-pk-keys {
        margin-top: 6px; display: inline-flex; align-items: center; gap: 8px;
        font-size: 15px; color: rgba(255,233,190,.85);
        text-shadow: 0 2px 6px rgba(0,0,0,.8);
      }
      .oni-treasure-roulette-overlay .${FOOT_CLASS} {
        position: absolute; left: 0; right: 0; bottom: 3vh;
        text-align: center; pointer-events: none;
        font-family: "Signika", "Palatino Linotype", serif;
        font-size: 13px; font-style: italic; color: rgba(240,220,176,.7);
      }

      /* The panel the picker is considering, as watchers see it. Not
         .oni-selected: that one belongs to the spin and the reveal. */
      .oni-treasure-roulette-overlay.tr-pk-live .oni-roulette-panel.tr-pk-considered {
        opacity: 1; filter: brightness(1.06);
        box-shadow:
          0 14px 26px rgba(0,0,0,0.35),
          0 0 0 4px rgba(255, 214, 120, 0.9),
          0 0 26px rgba(255, 200, 110, 0.55);
      }
      .${FOOT_CLASS} .tr-pk-status b { font-style: normal; color: #fff0cf; }
      .${FOOT_CLASS} .tr-pk-take {
        pointer-events: auto; display: inline-block; margin-top: 8px;
        padding: 5px 14px; border-radius: 7px; cursor: pointer;
        font-size: 13px; font-style: normal; font-weight: 700; color: #3b2314;
        background: linear-gradient(178deg, #f3e5c4, #dcc9a4);
        border: 1px solid #8B6914; opacity: .75;
      }
      .${FOOT_CLASS} .tr-pk-take:hover { opacity: 1; }

      /* Body of the key prompt. */
      .tr-kp-key {
        display: flex; align-items: center; justify-content: center;
        gap: 12px; margin-bottom: 10px;
      }
      .tr-kp-count { font-size: 22px; font-weight: 800; }
      .tr-kp-text { font-size: 15px; line-height: 1.45; }
    `;
    document.head.appendChild(s);
  }

  // --------------------------------------------------------------------------
  // Key prompt
  // --------------------------------------------------------------------------
  let _prompt = null;

  const KeyPromptUI = {
    /** @returns {Promise<{use: boolean} | null>} */
    show({ payload, interactive = false } = {}) {
      const K = kit();
      if (!K?.confirm) return Promise.resolve(null);
      ensureStyles();
      _prompt?.close(null);

      const count = Number(payload?.count ?? 0) || 0;
      const name = payload?.name ?? "Skeletal Key";
      const label = payload?.rouletteLabel || "Treasure";

      const c = K.confirm({
        title: "Use a Skeletal Key?",
        bodyHTML: `
          <div class="tr-kp-key">
            ${K.imgHTML(payload?.icon, { size: 52, alt: name })}
            <div class="tr-kp-count">${esc(name)} &times;${count}</div>
          </div>
          <div class="tr-kp-text">Choose your reward from the <b>${esc(label)}</b> roulette instead of spinning for it.</div>`,
        yes: "Use Key",
        no: "Spin",
        interactive,
        waitingText: waitingFor(payload?.controllerName),
        yesSound: "EQUIP_YES",
        noSound: "EQUIP_NO",
      });
      _prompt = c;

      return c.result.then((v) => {
        if (_prompt === c) _prompt = null;
        return v == null ? null : { use: v === true };
      });
    },

    hide() {
      const c = _prompt;
      _prompt = null;
      c?.close(null);
    },
  };

  // --------------------------------------------------------------------------
  // Picker
  // --------------------------------------------------------------------------
  // The open picker, if any.
  let _pick = null;

  const canPick = (st) => !!st.authority && st.authority === game.user?.id;

  function stripLive(overlay, panels) {
    overlay.classList.remove("tr-pk-live", "tr-pk-interactive");
    overlay.querySelector(`.${HEAD_CLASS}`)?.remove();
    overlay.querySelector(`.${FOOT_CLASS}`)?.remove();
    panels?.forEach((p) => p.classList.remove("tr-pk-considered"));
  }

  // Everything that depends on who may pick and what they are considering.
  function render(st) {
    const mine = canPick(st);
    const { overlay, panels } = st.ring;
    overlay.classList.toggle("tr-pk-interactive", mine && !st.submitted);

    const at = st.rows.findIndex((r) => r?.tableResultId === st.considering);
    panels.forEach((p, i) => p.classList.toggle("tr-pk-considered", i === at));

    let status;
    if (st.submitted) status = "Taking it…";
    else if (mine) status = "Hover to inspect · Click to choose";
    else if (at >= 0) {
      status = `${esc(st.authorityName || "The party leader")} is considering <b>${esc(st.rows[at].name)}</b>…`;
    } else {
      status = `${esc(waitingFor(st.authorityName, " to choose"))} · Hover to inspect`;
    }
    st.statusEl.innerHTML = status;

    if (st.takeEl) {
      st.takeEl.textContent = st.takenOver && mine ? "Give back control" : "Take over (GM)";
      // Nothing to take when the pick is already this GM's by default.
      st.takeEl.style.display = mine && !st.takenOver ? "none" : "";
    }
  }

  function consider(st, tableResultId) {
    if (st.considering === tableResultId) return;
    st.considering = tableResultId;
    render(st);
    st.opts.onConsider?.(tableResultId);
  }

  function dropConfirm(st) {
    st.confirmToken = null;
    const c = st.confirm;
    st.confirm = null;
    c?.close(null);
  }

  async function askConfirm(st, row) {
    const K = kit();
    const token = (st.confirmToken = {});   // also blocks a second click while the card renders
    K.tooltip.hide();
    K.Sound.play("SELECT");
    consider(st, row.tableResultId);

    // The card the hover shows, so the last look before taking it is the full one.
    const card = await K.tooltip.html(
      st.details[row.tableResultId] ?? { kind: "text", name: row.name, img: row.img }
    );
    if (_pick !== st || st.confirmToken !== token || !canPick(st)) return;

    const c = K.confirm({
      title: "Take this reward?",
      bodyHTML: card,
      yes: "Take it",
      no: "Go Back",
      defaultYes: false,      // Enter and Escape both go back
      armMs: CONFIRM_ARM_MS,
      auto: true,
    });
    st.confirm = c;
    const ok = await c.result;
    if (st.confirm === c) st.confirm = null;
    if (st.confirmToken === token) st.confirmToken = null;
    if (_pick !== st || !canPick(st)) return;   // closed, or handed over, meanwhile

    if (ok !== true) { consider(st, null); return; }

    st.submitted = true;
    render(st);
    clearTimeout(st.unlockTimer);
    st.unlockTimer = setTimeout(() => {
      if (_pick !== st || !st.submitted) return;
      st.submitted = false;
      consider(st, null);
      render(st);
    }, SUBMIT_UNLOCK_MS);
    st.opts.onChoice?.({ tableResultId: row.tableResultId });
  }

  const PickerUI = {
    /**
     * @param {object}   opts
     * @param {object}   opts.payload      see TR.Flow; carries authority/considering
     * @param {function} [opts.onChoice]   a confirmed pick: ({ tableResultId })
     * @param {function} [opts.onConsider] the panel being confirmed, or null
     * @param {function} [opts.onTakeOver] GM only: (take: boolean)
     * @param {function} [opts.onFail]     the screen could not open
     * @returns {Promise<null>} settles when the picker closes
     */
    show({ payload, requestId = null, ...opts } = {}) {
      const K = kit();
      const UI = rouletteUI();
      const rows = Array.isArray(payload?.displayPool) ? payload.displayPool : [];

      if (!K?.confirm || !UI?.openRing || !rows.length) {
        console.warn(TAG, "picker cannot open (UI/UIKit missing or empty pool).");
        opts.onFail?.();
        return Promise.resolve(null);
      }

      ensureStyles();
      if (_pick) PickerUI.hide();

      const ring = UI.openRing({ requestId: requestId ?? payload?.requestId, rows });
      const { overlay, panels } = ring;
      overlay.classList.add("tr-pk-live");

      // The key tracker: the player has just spent one, so say how many are left.
      const remaining = Number(payload?.keysRemaining);
      const head = document.createElement("div");
      head.className = HEAD_CLASS;
      head.innerHTML = `
        <div class="tr-pk-title">Choose your reward</div>
        <div class="tr-pk-keys">
          ${K.imgHTML(payload?.keyIcon, { size: 22, alt: "" })}
          <span>Skeletal Key used${Number.isFinite(remaining) ? ` &middot; ${remaining} left` : ""}</span>
        </div>`;
      overlay.appendChild(head);

      const foot = document.createElement("div");
      foot.className = FOOT_CLASS;
      const statusEl = document.createElement("div");
      statusEl.className = "tr-pk-status";
      foot.appendChild(statusEl);
      overlay.appendChild(foot);

      return new Promise((resolve) => {
        const st = {
          ring, rows, resolve, opts, statusEl,
          requestId: requestId ?? payload?.requestId ?? null,
          details: payload?.details ?? {},
          authority: payload?.authority?.userId ?? null,
          authorityName: payload?.authority?.name ?? null,
          takenOver: !!payload?.authority?.takenOver,
          considering: payload?.considering ?? null,
          confirm: null, confirmToken: null,
          submitted: false, unlockTimer: null, takeEl: null,
        };
        // A picker who reloaded with a confirmation open starts over.
        if (canPick(st)) st.considering = null;
        _pick = st;

        if (game.user?.isGM && opts.onTakeOver) {
          st.takeEl = document.createElement("div");
          st.takeEl.className = "tr-pk-take";
          st.takeEl.addEventListener("click", () => {
            if (_pick === st) st.opts.onTakeOver(!(st.takenOver && canPick(st)));
          });
          foot.appendChild(st.takeEl);
        }

        panels.forEach((panel, i) => {
          const row = rows[i];

          panel.addEventListener("mouseenter", () => {
            if (_pick !== st || st.confirmToken) return;
            K.Sound.play("HOVER");
            K.tooltip.show(panel, st.details[row?.tableResultId]);
          });
          panel.addEventListener("mouseleave", () => {
            if (_pick === st) K.tooltip.hide();
          });
          panel.addEventListener("click", () => {
            if (_pick !== st || !row || !canPick(st) || st.confirmToken || st.submitted) return;
            askConfirm(st, row).catch((e) => {
              console.error(TAG, "confirm failed:", e);
              if (_pick === st) { dropConfirm(st); consider(st, null); }
            });
          });
        });

        render(st);
        UI.easeIn?.(ring);
      });
    },

    /** The pick moved to another user (hand-off, take over, give back). */
    setAuthority(requestId, { userId = null, name = null, takenOver = false } = {}) {
      const st = _pick;
      if (!st || st.requestId !== requestId) return;
      const changed = st.authority !== userId;
      st.authority = userId;
      st.authorityName = name;
      st.takenOver = !!takenOver;
      if (changed) {
        // Whatever was open belonged to the previous picker.
        dropConfirm(st);
        st.submitted = false;
        st.considering = null;
        clearTimeout(st.unlockTimer);
      }
      render(st);
    },

    /** Watchers: the panel the picker has open in its confirmation. */
    setConsidering(requestId, tableResultId = null, userId = null) {
      const st = _pick;
      if (!st || st.requestId !== requestId || canPick(st)) return;
      if (userId && userId !== st.authority) return;
      st.considering = tableResultId;
      render(st);
    },

    /** The request id on screen, or null. */
    openRequestId: () => _pick?.requestId ?? null,

    /**
     * @param {object}  [opts]
     * @param {boolean} [opts.keep]  leave the ring up for the reveal to adopt
     */
    hide({ keep = false } = {}) {
      const st = _pick;
      if (!st) return;
      _pick = null;

      const done = st.resolve;
      st.resolve = null;
      clearTimeout(st.unlockTimer);
      dropConfirm(st);
      kit()?.tooltip?.hide?.();

      const { overlay } = st.ring;
      stripLive(overlay, st.ring.panels);

      if (keep && overlay.isConnected) {
        overlay.dataset.awaitReveal = "1";
        setTimeout(() => {
          if (overlay.isConnected && overlay.dataset.awaitReveal === "1") {
            rouletteUI()?.closeRing?.(st.ring);
          }
        }, KEEP_SAFETY_MS);
      } else {
        rouletteUI()?.closeRing?.(st.ring);
      }

      done?.(null);
    },
  };

  globalThis.ONI ??= {};
  globalThis.ONI.TreasureRoulette ??= {};
  globalThis.ONI.TreasureRoulette.KeyPromptUI = KeyPromptUI;
  globalThis.ONI.TreasureRoulette.PickerUI = PickerUI;
  window["oni.TreasureRoulette.KeyPromptUI"] = KeyPromptUI;
  window["oni.TreasureRoulette.PickerUI"] = PickerUI;

  console.debug(TAG, "installed.");
})();
