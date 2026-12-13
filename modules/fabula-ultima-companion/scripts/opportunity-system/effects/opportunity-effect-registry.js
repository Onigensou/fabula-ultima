// ============================================================================
// Opportunity System — Effect Registry
//
// Mirror of CAMP.ActivityRegistry for the opportunity system.
//
// Each effect file calls:
//   window["oni.OppEffectRegistry"].register("id", async (ctx) => { ... });
//
// The manager reads effects via:
//   window["oni.OpportunityEffects"][optionId]
// which is a Proxy backed by the registry Map — no manager changes needed.
//
// Shared helpers for effect files:
//   window["oni.OppEffectUtils"].resolveActor(uuid)
//   window["oni.OppEffectUtils"].pickToken({ title, excludeActorId })
// ============================================================================
(() => {
  const TAG = "[ONI][OpportunitySystem:EffectRegistry]";

  // ── Registry Map ─────────────────────────────────────────────────────────────
  const _registry = new Map();

  // ── window["oni.OpportunityEffects"] — Proxy used by the manager ─────────────
  // manager calls: effects[optionId](ctx)
  window["oni.OpportunityEffects"] = new Proxy(_registry, {
    get(map, id) {
      if (typeof id !== "string") return undefined;
      return map.get(id) ?? null;
    },
    has(map, id) { return map.has(id); },
  });

  // ── Registration API used by individual effect files ─────────────────────────
  //
  // Handlers may be either:
  //   - async function(ctx) { ... }           legacy: runs after the banner
  //   - { pre: async (ctx) => result,         pre  runs BEFORE the banner (targeting, etc.)
  //       post: async (ctx, preResult) => {} } post runs AFTER the banner
  //
  // pre() returns a serializable plain object on success, or null to cancel.
  // post() receives the same plain object so it can resolve live tokens/actors.
  window["oni.OppEffectRegistry"] = Object.freeze({
    register(id, handler) {
      const isLegacyFn = typeof handler === "function";
      const isPhased   = handler && typeof handler === "object"
        && (typeof handler.pre === "function" || typeof handler.post === "function");
      if (!isLegacyFn && !isPhased) {
        console.warn(TAG, `register("${id}"): handler must be a function or { pre, post } object.`);
        return;
      }
      if (_registry.has(id)) console.warn(TAG, `Effect "${id}" already registered — overwriting.`);
      _registry.set(id, handler);
      console.debug(TAG, `Registered effect: ${id}`, isPhased ? "(pre/post)" : "(legacy fn)");
    },
    has(id)  { return _registry.has(id); },
    getAll() { return Array.from(_registry.entries()); },
  });

  // ── Shared helpers ────────────────────────────────────────────────────────────

  /** Resolve the world-actor from any UUID (token or actor). */
  async function resolveActor(uuid) {
    if (!uuid) return null;
    const doc   = await fromUuid(uuid).catch(() => null);
    const actor = doc?.actor ?? (doc?.documentName === "Actor" ? doc : null);
    if (!actor) return null;
    return actor.isToken ? (game.actors?.get(actor.id) ?? actor) : actor;
  }

  /**
   * Pick a single target token using the JRPG Targeting UI.
   * Always returns a PlaceableToken or null (cancelled / no valid targets).
   *
   * API is at globalThis["__ONI_JRPG_TARGETING_API__"], installed on "setup".
   *
   * Known issue: requestTargeting's promise can hang if the UI's animateOut()
   * never fires .finished (seen when the user confirms before animateIn()
   * fully settles). We work around this by racing the session promise against
   * a store-poll: the store is written BEFORE the exit animation starts, so
   * the poll picks up the result within ≤80 ms regardless of animation state.
   *
   * @param {object}  opts
   * @param {string}  [opts.title]           Shown as the targeting UI header text
   * @param {string}  [opts.skillTarget]     Targeting string, e.g. "One Creature"
   * @param {string}  [opts.sourceActorUuid] UUID of the acting actor
   * @param {boolean} [opts.includeSource]   If true, source actor's own tokens
   *                                         remain in the eligible list (allows
   *                                         self-targeting). Default: false.
   */
  async function pickToken({
    title           = "Choose Target",
    skillTarget     = "One Creature",
    sourceActorUuid = null,
    includeSource   = false,
  } = {}) {
    // In a Battle Director battle, pick the director's way (its combat list,
    // its picker, the GM's copy alongside): battle-director/external-target-pick.js.
    // Outside battle (or no host reachable) the JRPG picker below stays.
    const bdPick = globalThis.__FU_BD_EXT_PICK__;
    if (bdPick?.pick && isInBattle()) {
      const r = await bdPick.pick({ sourceActorUuid, skillTarget, includeSource, title });
      if (r?.reason !== "no-host") {
        if (!r?.ok || !r.tokenUuid) { console.debug(TAG, "[pickToken] BD pick → null", r); return null; }
        const live = (canvas?.tokens?.placeables ?? []).find(t => t.document?.uuid === r.tokenUuid);
        if (live) return live;
        // Not on this client's canvas (a GM viewing another scene): hand back the placeable shape.
        const doc = await fromUuid(r.tokenUuid).catch(() => null);
        return doc?.object ?? (doc ? { id: doc.id, name: doc.name, document: doc, actor: doc.actor } : null);
      }
    }

    const targeting = globalThis["__ONI_JRPG_TARGETING_API__"];
    console.debug(TAG, "[pickToken] entry", { title, skillTarget, sourceActorUuid, includeSource, apiFound: !!targeting });

    if (!targeting) {
      console.error(TAG, "[pickToken] JRPG Targeting API not found at globalThis[\"__ONI_JRPG_TARGETING_API__\"]");
      ui.notifications?.error("[Opportunity] Targeting API not available.");
      return null;
    }

    // Build allowed list — optionally keep source actor's tokens in it
    let allowedTokenUuids;
    if (sourceActorUuid) {
      const srcDoc   = await fromUuid(sourceActorUuid).catch(() => null);
      const srcActor = srcDoc?.actor ?? (srcDoc?.documentName === "Actor" ? srcDoc : null);
      const srcId    = srcActor?.id ?? null;
      console.debug(TAG, "[pickToken] source actor resolved", { srcId, srcName: srcActor?.name, includeSource });
      const allowed  = (canvas?.tokens?.placeables ?? [])
        .filter(t => t.actor && (includeSource || !srcId || t.actor.id !== srcId))
        .map(t => t.document?.uuid)
        .filter(Boolean);
      if (allowed.length) allowedTokenUuids = allowed;
      console.debug(TAG, "[pickToken] allowed token UUIDs", allowedTokenUuids ?? "(all)");
    }

    // Unique sessionId so the store-race can verify it's our result
    const sessionId = `opp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    // Every other client watches this pick (pill + mirrored cursor): see
    // opportunity-target-spectator.js. Null when no opportunity is resolving.
    const spec = window["oni.OppTargetSpectator"]?.beginTokenPick?.({ allowedTokenUuids }) ?? null;

    const sessionPromise = targeting.requestTargeting({
      sessionId,
      skillTarget,
      sourceActorUuid: sourceActorUuid ?? null,
      ...(allowedTokenUuids ? { allowedTargetTokenUuids: allowedTokenUuids } : {}),
      uiTitleText: title,
      userId: game.user.id,
    }).catch(e => { console.error(TAG, "[pickToken] requestTargeting error:", e); return null; });

    // Store-race: the store is written before animateOut starts, so we can
    // resolve via the store even if requestTargeting's promise hangs.
    let storeRaceCleanup = null;
    const storeRacePromise = new Promise(resolve => {
      const userId = game.user.id;
      let pollId;
      const check = () => {
        const stored = targeting.getLastResult?.(userId);
        if (stored?.sessionId !== sessionId) return;
        clearInterval(pollId);
        // Stored tokens use { uuid, id }; live tokens use { tokenUuid, tokenId }.
        // Normalise to { tokenUuid, tokenId } so the PlaceableToken lookup below
        // works regardless of which branch resolved.
        const adaptedTokens = (stored.tokens ?? []).map(t => ({
          ...t, tokenUuid: t.uuid, tokenId: t.id,
        }));
        console.debug(TAG, "[pickToken] store-race resolved", { sessionId, confirmed: stored.confirmed, tokenCount: adaptedTokens.length });
        resolve({ ok: stored.confirmed, confirmed: stored.confirmed, cancelled: stored.cancelled, tokens: adaptedTokens });
      };
      pollId = setInterval(check, 80);
      storeRaceCleanup = () => clearInterval(pollId);
      setTimeout(() => { clearInterval(pollId); resolve(null); }, 30_000);
    });

    const result = await Promise.race([sessionPromise, storeRacePromise]);
    storeRaceCleanup?.();   // stop the poll if sessionPromise won
    console.debug(TAG, "[pickToken] result", { confirmed: result?.confirmed, cancelled: result?.cancelled, tokenCount: result?.tokens?.length });

    if (!result?.confirmed || !result.tokens?.length) {
      console.debug(TAG, "[pickToken] → null (cancelled or no tokens)");
      spec?.cancel();
      return null;
    }

    // Resolve back to a live PlaceableToken
    const info  = result.tokens[0];
    const found = (canvas?.tokens?.placeables ?? []).find(t =>
      t.document?.uuid === info.tokenUuid || t.id === info.tokenId
    );
    console.debug(TAG, "[pickToken] → PlaceableToken", found ? found.name : "NOT FOUND on canvas");
    if (found) spec?.lock(found); else spec?.cancel();
    return found ?? null;
  }

  // ── Resolve non-GM owner user ID for an actor UUID ───────────────────────────
  function resolveOwnerUserId(actorUuid) {
    if (!actorUuid) return null;
    const shortId   = String(actorUuid).replace(/^Actor\./, "").replace(/^.*\.Actor\./, "");

    // Spectator-aware path: party-linked participant first, never a spectator.
    const S = globalThis.FUCompanion?.api?.Spectator;
    if (S?.deciderUserIdForActor) {
      const actor = game.actors?.get(shortId)
        ?? (canvas?.tokens?.placeables ?? []).find(t => t.actor?.uuid === actorUuid || t.actor?.id === shortId)?.actor
        ?? null;
      return actor ? S.deciderUserIdForActor(actor, { requireActive: false }) : null;
    }

    const candidates = [];

    const worldActor = game.actors?.get(shortId);
    if (worldActor) {
      for (const [userId, level] of Object.entries(worldActor.ownership ?? {})) {
        if (level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) {
          const user = game.users?.get(userId);
          if (user && !user.isGM) candidates.push(userId);
        }
      }
    } else {
      for (const t of (canvas?.tokens?.placeables ?? [])) {
        const actor = t.actor;
        if (!actor) continue;
        if (actor.uuid !== actorUuid && actor.id !== shortId) continue;
        for (const [userId, level] of Object.entries(actor.ownership ?? {})) {
          if (level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) {
            const user = game.users?.get(userId);
            if (user && !user.isGM) candidates.push(userId);
          }
        }
        break;
      }
    }
    return candidates[0] ?? null;
  }

  // Shared helper: build a high-z-index (100030) modal that floats above ALL
  // overlays (check-requester at 100010, opportunity wheel at 100020).
  // Foundry's Dialog renders at Foundry's own z-index counter (~100–1000) which
  // is invisible when any of our full-screen backdrops are open.
  function _oniModal({ title, bodyHtml, onConfirm, onCancel }) {
    const esc = s => String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
    const wrap = document.createElement("div");
    wrap.style.cssText = [
      "position:fixed;inset:0;z-index:100030",
      "background:rgba(0,0,0,.65)",
      "display:flex;align-items:center;justify-content:center",
      "font-family:'Signika',serif",
    ].join(";");
    wrap.innerHTML = `
      <div style="background:#2a1e0f;border:2px solid #8b6914;border-radius:12px;
        padding:20px 24px;min-width:340px;max-width:480px;box-shadow:0 8px 32px rgba(0,0,0,.7);">
        <div style="font-size:1rem;font-weight:700;color:#fcd470;margin-bottom:10px;">${esc(title)}</div>
        ${bodyHtml}
        <div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end;">
          <button class="oni-modal-cancel" style="padding:6px 18px;background:#555;color:#ddd;
            border:1px solid #777;border-radius:6px;cursor:pointer;font-family:inherit;">Cancel</button>
          <button class="oni-modal-confirm" style="padding:6px 18px;background:#4caf50;color:#fff;
            border:2px solid #2e7d32;border-radius:6px;cursor:pointer;font-weight:700;font-family:inherit;">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector(".oni-modal-cancel").addEventListener("click", () => { close(); onCancel(); });
    wrap.querySelector(".oni-modal-confirm").addEventListener("click", () => { close(); onConfirm(wrap); });
    return wrap;
  }

  /**
   * Show a GM-side text-input prompt above all overlays.
   * Returns the trimmed string, or null if cancelled / empty.
   */
  function gmTextPrompt({ title = "Enter Text", label = "", placeholder = "", multiline = true } = {}) {
    return new Promise(resolve => {
      const escAttr = s => String(s ?? "").replaceAll("&","&amp;").replaceAll('"',"&quot;");
      const fieldId = "oni-gtp-field";
      const field   = multiline
        ? `<textarea id="${fieldId}" rows="3" placeholder="${escAttr(placeholder)}"
             style="width:100%;padding:6px;resize:vertical;box-sizing:border-box;font-family:inherit;background:#1a1208;color:#e8d8a0;border:1px solid #6b4c1a;border-radius:4px;"></textarea>`
        : `<input id="${fieldId}" type="text" placeholder="${escAttr(placeholder)}"
             style="width:100%;padding:6px;box-sizing:border-box;font-family:inherit;background:#1a1208;color:#e8d8a0;border:1px solid #6b4c1a;border-radius:4px;" />`;
      const body = `${label ? `<p style="margin:0 0 6px;color:#c8a864;font-size:.875rem;">${label}</p>` : ""}${field}`;

      const wrap = _oniModal({
        title,
        bodyHtml: body,
        onConfirm: (el) => {
          const val = String(el.querySelector(`#${fieldId}`)?.value ?? "").trim();
          resolve(val || null);
        },
        onCancel: () => resolve(null),
      });

      // Focus field and wire Enter key
      setTimeout(() => {
        const f = wrap.querySelector(`#${fieldId}`);
        f?.focus();
        if (!multiline) {
          f?.addEventListener("keydown", e => {
            if (e.key === "Enter") { e.preventDefault(); wrap.querySelector(".oni-modal-confirm")?.click(); }
          });
        }
      }, 30);
    });
  }

  /**
   * Show an item-picker above all overlays for a given actor (GM-side).
   * Returns the chosen Item document, or null if cancelled / no items.
   */
  function pickItem(actor) {
    const items = Array.from(actor?.items ?? []).filter(i => i.name);
    if (!items.length) {
      ui.notifications?.warn(`[Opportunity] ${actor?.name ?? "Actor"} has no items.`);
      return Promise.resolve(null);
    }
    if (items.length === 1) return Promise.resolve(items[0]);

    return new Promise(resolve => {
      const esc  = s => String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
      const opts = items.map((it, i) => `<option value="${i}">${esc(it.name)}</option>`).join("");
      const body = `<select id="oni-pi-sel" style="width:100%;padding:6px;background:#1a1208;color:#e8d8a0;border:1px solid #6b4c1a;border-radius:4px;font-family:inherit;">${opts}</select>`;
      _oniModal({
        title:     `Lost Item — ${esc(actor.name)}`,
        bodyHtml:  body,
        onConfirm: (el) => {
          const idx = parseInt(el.querySelector("#oni-pi-sel")?.value ?? "0", 10);
          resolve(items[Number.isFinite(idx) ? idx : 0] ?? null);
        },
        onCancel:  () => resolve(null),
      });
    });
  }

  /**
   * Is a Battle Director battle running? Outside one, "an ally" means a party
   * member, not a canvas token: in dungeon mode the whole party is ONE token, so a
   * token picker can never offer the other members (bug list 11-08 #16).
   */
  // Every client: the director instance lives only on the host GM, so a
  // player's client asks the host tracker (external-target-pick isLive) and
  // falls back to director-spawned tokens on the canvas.
  function isInBattle() {
    try { if (globalThis.FUCompanion?.api?.experimental?.battleDirector?.isRunning?.()) return true; } catch { /* next */ }
    try { if (globalThis.__FU_BD_EXT_PICK__?.isLive?.()) return true; } catch { /* next */ }
    return (canvas?.tokens?.placeables ?? []).some(t => !!t.document?.flags?.["fabula-ultima-companion"]?.directorSpawned);
  }

  /** The current game's party (member_id_1..8 on the game DB actor), as Actors. */
  async function getPartyMemberActors() {
    const out = [];
    try {
      const data = await globalThis.FUCompanion?.api?.getCurrentGameDb?.();
      const props = data?.db?.system?.props ?? null;
      for (let i = 1; i <= 8 && props; i++) {
        const raw = String(props[`member_id_${i}`] ?? "").trim();
        if (!raw) continue;
        const actor = await fromUuid(raw.includes(".") ? raw : `Actor.${raw}`).catch(() => null);
        if (actor && !out.some(a => a.uuid === actor.uuid)) out.push(actor);
      }
    } catch (e) { console.error(TAG, "[getPartyMemberActors] failed:", e); }
    return out;
  }

  /**
   * Pick one party member (out-of-battle counterpart of pickToken).
   * Returns the chosen Actor, or null if cancelled / no party.
   */
  async function pickPartyMember({ title = "Choose a party member", sourceActorUuid = null, includeSource = true } = {}) {
    let members = await getPartyMemberActors();
    if (!includeSource && sourceActorUuid) members = members.filter(a => a.uuid !== sourceActorUuid);
    if (!members.length) {
      ui.notifications?.warn("[Opportunity] No party members found for the current game.");
      return null;
    }
    const esc  = s => String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
    const preIdx = Math.max(0, members.findIndex(a => a.uuid === sourceActorUuid));
    const opts = members.map((a, i) => `<option value="${i}"${i === preIdx ? " selected" : ""}>${esc(a.name)}</option>`).join("");
    const body = `<select id="oni-pm-sel" style="width:100%;padding:6px;background:#1a1208;color:#e8d8a0;border:1px solid #6b4c1a;border-radius:4px;font-family:inherit;">${opts}</select>`;
    // Every other client sees a read-only portrait copy of this pick, with the
    // live highlight (opportunity-target-spectator.js). Null outside an opportunity.
    const spec = window["oni.OppTargetSpectator"]?.beginPartyPick?.({ members, sel: preIdx }) ?? null;
    return new Promise(resolve => {
      const wrap = _oniModal({
        title,
        bodyHtml: body,
        onConfirm: (el) => {
          const idx = parseInt(el.querySelector("#oni-pm-sel")?.value ?? "0", 10);
          const i = Number.isFinite(idx) ? idx : 0;
          if (members[i]) spec?.lock(i); else spec?.cancel();
          resolve(members[i] ?? null);
        },
        onCancel: () => { spec?.cancel(); resolve(null); },
      });
      if (spec) {
        const selEl = wrap.querySelector("#oni-pm-sel");
        const echo = () => {
          const i = parseInt(selEl?.value ?? "", 10);
          if (Number.isFinite(i)) spec.select(i);
        };
        selEl?.addEventListener("change", echo);
        selEl?.addEventListener("input", echo);
      }
    });
  }

  window["oni.OppEffectUtils"] = Object.freeze({
    resolveActor,
    pickToken,
    isInBattle,
    getPartyMemberActors,
    pickPartyMember,
    resolveOwnerUserId,
    gmTextPrompt,
    pickItem,
  });

  console.debug(TAG, "Effect registry ready.");
})();
