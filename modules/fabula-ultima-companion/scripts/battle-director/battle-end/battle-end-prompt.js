// Battle End Prompt — GM dialog for the BATTLE_ENDING state.
//
// Auto-fills outcome (victory/defeat) from DirectorCombat state; return scene
// from sourceSceneId; victory BGM name from the game DB. GM can override any
// field. EXP and Zenit default to 0 (no Record Writer equivalent in BD).
//
// Returns a Promise<{ ok, outcome, returnSceneId, expByActorId, zenitByActorId, bgm, fx }>
// resolving when the GM confirms or cancels.

import { log } from "../logger.js";
import { victoryBgmName, profileVictoryBgm } from "./battle-end-auto.js";

async function fetchVictoryBgmFromDb() {
  try {
    const api = window?.FUCompanion?.api;
    if (!api?.getCurrentGameDb) return "";
    const { source: db } = await api.getCurrentGameDb();
    const raw = db?.system?.props?.victory_bgm;
    return typeof raw === "string" ? raw.trim() : "";
  } catch {
    return "";
  }
}

function getScenePreviewSrc(scene) {
  return scene?.background?.src || scene?.thumb || scene?.img || "";
}

function safeNumber(v, fallback = 0) {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : fallback;
}

function safeInt(v, fallback = 0) {
  return Math.floor(safeNumber(v, fallback));
}

// The Sealing Crystal's ending holds every screen black (crystal-death-show.js,
// DOM overlay z-index 10050) while this prompt is up: the GM must see it above
// that. Foundry restacks a window by writing an inline z-index on focus, which
// an !important rule outranks, so a click on the dialog cannot sink it.
const ABOVE_BLACK_CLASS = "fud-battle-end-above-black";
function ensureAboveBlackStyle() {
  const id = "fud-battle-end-prompt-style";
  if (document.getElementById(id)) return;
  const st = document.createElement("style");
  st.id = id;
  st.textContent = `.${ABOVE_BLACK_CLASS} { z-index: 10060 !important; }`;
  document.head.appendChild(st);
}

// The line under the Return Scene select. A battle with its own return point
// says plainly when the GM's pick means the party will NOT be moved there.
export function returnLabel(sceneId, sceneName, returnTo) {
  if (!sceneId) return "Selected: (None)";
  const name = sceneName ?? sceneId;
  if (returnTo?.point && returnTo.sceneId) {
    return sceneId === returnTo.sceneId
      ? `Selected: ${name} — this battle's return point; the party is moved there.`
      : `Selected: ${name} — NOT this battle's return scene: the party will not be moved to its return point.`;
  }
  return `Selected: ${name}`;
}

// The prompts open on this client, so a battle that is dropped (a save is being
// loaded over it) can take its own down. Closing one counts as Cancel.
const _open = new Set();
export function closeBattleEndPrompts() { for (const close of [..._open]) close(); }

export async function showBattleEndPrompt(endCtx) {
  const { outcome: detectedOutcome, sourceSceneId, partyActorIds, defaultRewards } = endCtx;
  // A quiet ending (the defeat style asked for it): the music and the camera pan
  // start unticked, and the dialog sits above the ending's black.
  const quiet = !!endCtx.ending?.quiet;
  const returnTo = endCtx.returnTo ?? null;
  const defaultExpByActorId   = defaultRewards?.expByActorId   ?? {};
  const defaultZenitByActorId = defaultRewards?.zenitByActorId ?? {};

  const dbVictoryBgm = await fetchVictoryBgmFromDb();

  const defaultMode = detectedOutcome;
  const defaultBgmName = defaultMode === "victory"
    ? victoryBgmName({ profileBgm: profileVictoryBgm(), dbBgm: dbVictoryBgm })
    : "Defeat Theme";
  // Escaped runs the defeat-shaped tail (prompt → FX → transition): no summary,
  // no rank, no rewards. Getting away is not winning.
  const isEscaped = defaultMode === "escaped";

  // The battle's own return point (payload context.return) wins over where the
  // party came from; the transition then puts the party token at its point.
  const returnScene = (returnTo?.sceneId ? game.scenes?.get?.(returnTo.sceneId) : null)
    ?? (sourceSceneId ? game.scenes?.get?.(sourceSceneId) : null);
  const defaultReturnSceneId = returnScene?.id ?? "";
  const returnFrom = (returnTo?.sceneId && returnScene?.id === returnTo.sceneId)
    ? "this battle's return point — the party is moved there"
    : "from battle source scene";

  const scenes = (game.scenes?.contents ?? [])
    .slice()
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  const sceneOptionsHtml = scenes.map(sc => {
    const sel = sc.id === defaultReturnSceneId ? "selected" : "";
    return `<option value="${sc.id}" ${sel}>${sc.name}</option>`;
  }).join("");

  const rewardRowsHtml = partyActorIds.length
    ? partyActorIds.map(actorId => {
        const actor      = game.actors?.get?.(actorId);
        const name       = actor?.name ?? `(Missing: ${actorId})`;
        const defExp     = safeNumber(defaultExpByActorId[actorId],   0);
        const defZenit   = safeInt(defaultZenitByActorId[actorId], 0);
        const expVal     = defExp   > 0 ? defExp.toFixed(2)   : "0";
        const zenitVal   = defZenit > 0 ? String(defZenit)    : "0";
        return `
          <tr>
            <td style="padding:6px 8px;vertical-align:middle;overflow:hidden;">
              <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${name}</div>
              <div style="opacity:0.6;font-size:11px;word-break:break-all;">${actorId}</div>
            </td>
            <td style="padding:6px 8px;vertical-align:middle;">
              <input type="number" step="0.01" min="0" name="exp_${actorId}" value="${expVal}"
                style="width:100%;min-width:0;box-sizing:border-box;" />
            </td>
            <td style="padding:6px 8px;vertical-align:middle;">
              <input type="number" step="1" min="0" name="zenit_${actorId}" value="${zenitVal}"
                style="width:100%;min-width:0;box-sizing:border-box;" />
            </td>
          </tr>`;
      }).join("")
    : `<tr><td colspan="3" style="opacity:0.8;padding:8px;">No party actors detected in this battle.</td></tr>`;

  const existingReturnName = returnScene?.name ?? "(not detected)";

  const content = `
    <form id="bdBattleEndForm" autocomplete="off">
      <div style="display:flex;gap:12px;flex-direction:column;">

        <div style="padding:10px;border:1px solid rgba(255,255,255,0.15);border-radius:10px;">
          <div style="font-weight:800;margin-bottom:6px;">Battle End Mode</div>
          <div style="display:flex;gap:14px;align-items:center;">
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="radio" name="mode" value="victory" ${defaultMode === "victory" ? "checked" : ""}/>
              <span>Victory</span>
            </label>
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="radio" name="mode" value="defeat" ${defaultMode === "defeat" ? "checked" : ""}/>
              <span>Defeat</span>
            </label>
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="radio" name="mode" value="escaped" ${isEscaped ? "checked" : ""}/>
              <span>Escaped</span>
            </label>
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="radio" name="mode" value="debug" />
              <span>Debug</span>
            </label>
          </div>
          <div style="opacity:0.75;font-size:12px;margin-top:4px;">
            Auto-detected from battle state. Victory enables EXP + Zenit + Summary UI.
            Escaped returns to the scene with no rewards — the party got away, they didn't win.
            Debug returns to the scene with no animation, music, or rewards.
          </div>
        </div>

        <div style="padding:10px;border:1px solid rgba(255,255,255,0.15);border-radius:10px;">
          <div style="font-weight:800;margin-bottom:6px;">Return Scene</div>
          <div style="display:grid;grid-template-columns:1fr 220px;gap:12px;align-items:start;">
            <div>
              <select id="bd_returnSceneSel" name="returnSceneId" style="width:100%;">
                <option value="" ${defaultReturnSceneId ? "" : "selected"}>(None)</option>
                ${sceneOptionsHtml}
              </select>
              <div id="bd_returnSceneLabel" style="opacity:0.75;font-size:12px;margin-top:4px;">
                Default: ${existingReturnName} — ${returnFrom}.
              </div>
            </div>
            <div style="border:1px solid rgba(255,255,255,0.15);border-radius:10px;overflow:hidden;">
              <div style="padding:6px 8px;font-weight:800;font-size:12px;opacity:0.85;">Preview</div>
              <div style="height:120px;background:rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;">
                <img id="bd_returnSceneThumb" src="" alt="" style="max-width:100%;max-height:120px;display:none;" />
                <div id="bd_returnSceneThumbEmpty" style="opacity:0.75;font-size:12px;padding:8px;text-align:center;">No preview</div>
              </div>
            </div>
          </div>
        </div>

        <div style="padding:10px;border:1px solid rgba(255,255,255,0.15);border-radius:10px;">
          <div style="font-weight:800;margin-bottom:6px;">Victory BGM &amp; FX</div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="checkbox" name="playMusic" ${quiet ? "" : "checked"} />
              <span>Play Music</span>
            </label>
            <label style="display:flex;gap:6px;align-items:center;">
              <input type="checkbox" name="playAnimation" ${quiet ? "" : "checked"} />
              <span>Play Animation</span>
            </label>
          </div>
          ${quiet ? `<div style="opacity:0.75;font-size:12px;margin-top:4px;">Quiet ending (${endCtx.ending?.label ?? endCtx.ending?.style ?? "defeat style"}): no victory music, no camera pan, and the result screen plays without the level-up sound. The players are on a black screen.</div>` : ""}
          <div style="margin-top:8px;">
            <div style="opacity:0.75;font-size:12px;margin-bottom:4px;">BGM Name (searched across all playlists)</div>
            <input type="text" name="bgmName" value="${defaultBgmName}" style="width:100%;" />
          </div>
        </div>

        <div style="padding:10px;border:1px solid rgba(255,255,255,0.15);border-radius:10px;">
          <div style="font-weight:800;margin-bottom:6px;">Rewards per Party Member (Victory only)</div>
          <table style="width:100%;table-layout:fixed;border-collapse:collapse;">
            <colgroup>
              <col style="width:52%"><col style="width:24%"><col style="width:24%">
            </colgroup>
            <thead>
              <tr>
                <th style="text-align:left;padding:6px 8px;opacity:0.8;">Actor</th>
                <th style="text-align:left;padding:6px 8px;opacity:0.8;">EXP</th>
                <th style="text-align:left;padding:6px 8px;opacity:0.8;">Zenit</th>
              </tr>
            </thead>
            <tbody>${rewardRowsHtml}</tbody>
          </table>
          <div style="opacity:0.75;font-size:12px;margin-top:6px;">Auto-computed from enemy data. GM can override. Ignored on Defeat.</div>
        </div>

      </div>
    </form>`;

  return new Promise((resolve) => {
    let settled = false;
    function settleWith(result) {
      if (settled) return;
      settled = true;
      _open.delete(dismiss);
      resolve(result);
    }
    function dismiss() {
      settleWith({ ok: false });
      try { dlg.close(); } catch (_) {}
    }

    const dlg = new Dialog({
      title: "[BD] Battle End",
      content,
      buttons: {
        cancel: {
          icon: '<i class="fas fa-times"></i>',
          label: "Cancel",
          callback: () => settleWith({ ok: false }),
        },
        confirm: {
          icon: '<i class="fas fa-check"></i>',
          label: "Confirm",
          callback: (html) => {
            const form = html?.[0]?.querySelector?.("#bdBattleEndForm");
            if (!form) { settleWith({ ok: false }); return; }

            const fd = new FormData(form);
            const mode = String(fd.get("mode") ?? "victory");
            const debug = mode === "debug";
            const returnSceneId = String(fd.get("returnSceneId") ?? "");
            const bgmName = String(fd.get("bgmName") ?? "");
            // Debug mode forgoes music, animation, and rewards by default.
            const playMusic = !debug && fd.get("playMusic") === "on";
            const playAnimation = !debug && fd.get("playAnimation") === "on";

            // Escaped zeroes rewards on the SAME footing as debug: the party
            // withdrew, so there is nothing to award regardless of what the
            // pre-filled fields say.
            const escaped = mode === "escaped";
            const noRewards = debug || escaped;

            const expByActorId = {};
            const zenitByActorId = {};
            for (const id of partyActorIds) {
              expByActorId[id]   = noRewards ? 0 : safeNumber(fd.get(`exp_${id}`), 0);
              zenitByActorId[id] = noRewards ? 0 : safeInt(fd.get(`zenit_${id}`), 0);
            }

            // Debug returns to the scene like a victory, but skips the reward pipeline.
            const outcome = debug ? "victory"
              : escaped ? "escaped"
              : (mode === "defeat" ? "defeat" : "victory");

            log("[BattleEnd:Prompt] Confirmed", { mode, outcome, debug, returnSceneId, bgmName });
            settleWith({
              ok: true,
              outcome,
              debug,
              returnSceneId,
              expByActorId,
              zenitByActorId,
              bgm: { name: bgmName, playMusic },
              fx:  { playAnimation },
            });
          },
        },
      },
      default: "confirm",
      close: () => settleWith({ ok: false }),
    }, quiet ? { classes: ["dialog", ABOVE_BLACK_CLASS] } : {});
    if (quiet) ensureAboveBlackStyle();

    _open.add(dismiss);
    dlg.render(true);

    // Wire scene preview after render
    setTimeout(() => {
      const root = dlg.element?.[0];
      if (!root) return;
      const sel   = root.querySelector("#bd_returnSceneSel");
      const img   = root.querySelector("#bd_returnSceneThumb");
      const empty = root.querySelector("#bd_returnSceneThumbEmpty");
      const label = root.querySelector("#bd_returnSceneLabel");

      function applyPreview(sceneId) {
        const sc = game.scenes?.get?.(sceneId);
        const src = getScenePreviewSrc(sc);
        if (label) label.textContent = returnLabel(sceneId, sc?.name, returnTo);
        if (img && empty) {
          if (src) {
            img.src = src; img.style.display = "";
            empty.style.display = "none";
          } else {
            img.removeAttribute("src"); img.style.display = "none";
            empty.style.display = "";
          }
        }
      }

      applyPreview(defaultReturnSceneId);
      sel?.addEventListener("change", ev => applyPreview(String(ev?.target?.value ?? "")));

      // Debug forgoes music, animation, and rewards. Escaped keeps the music and
      // the transition (the party is going somewhere) but zeroes the rewards, so
      // the two modes share the reward half and differ on the presentation half.
      const music = root.querySelector('input[name="playMusic"]');
      const anim  = root.querySelector('input[name="playAnimation"]');
      const rewardInputs = root.querySelectorAll('input[name^="exp_"], input[name^="zenit_"]');
      function applyMode(mode) {
        const debug = mode === "debug";
        const noRewards = debug || mode === "escaped";
        if (music) { music.checked = !debug && !quiet; music.disabled = debug; }
        if (anim)  { anim.checked  = !debug && !quiet; anim.disabled  = debug; }
        rewardInputs.forEach(inp => {
          inp.disabled = noRewards;
          if (noRewards) inp.value = "0";
        });
      }
      root.querySelectorAll('input[name="mode"]').forEach(r =>
        r.addEventListener("change", ev => applyMode(String(ev?.target?.value ?? "")))
      );
      // Reflect the auto-detected mode immediately — an escaped battle should
      // open with its reward fields already zeroed and locked, not require a
      // click on the radio that is already checked to get there.
      applyMode(defaultMode);
    }, 0);
  });
}
