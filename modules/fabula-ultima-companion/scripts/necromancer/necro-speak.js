/**
 * Necromancer — Children of the Grave (Halloween bonus): "You can always communicate verbally with undead creatures.
 * Once per scene, you may ask an undead a single question; they are compelled to answer truthfully."
 *
 *  - Speaking: the skill's transfer AE "Speaks with the Dead" grants the Undead language (necro-languages.js).
 *  - The question, in battle: the companion skill "Children of the Grave: Speak with the Dead" (a free action, One
 *    creature, undead only) runs effect kind `speak_with_dead` (runSpeak below).
 *  - The question, out of battle: the Party Menu's Languages block has a "Speak with the Dead" button (players can't
 *    open the token HUD of an NPC, and walk maps swallow the right-click), which lists the undead on the scene; the GM
 *    also gets a button on an undead token's HUD.
 *  - The box is the Clairvoyance question box (esper-clairvoyance.js postPrompt), answered in the undead's own voice.
 *
 * Once per scene: a hidden marker effect "Spoke with the Dead" on the Necromancer, keyed to the Foundry scene and to
 * whether a battle runs there. A battle is its own scene: the GM's client clears the markers when a battle starts or
 * ends (fuBattleFocusChanged), and a field marker counts only on its own scene. The battle skill's availability reads
 * AE_COUNT_SPOKE_WITH_THE_DEAD.
 * API: FUCompanion.api.speakWithDead
 */
import { battleActive } from "../battle-director/battle-focus.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Necromancer]";
export const SKILL = "Children of the Grave";
export const MARK = "Spoke with the Dead";
const MARK_IMG = "icons/magic/death/skull-humanoid-white-blue.webp";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const owns = (a) => !!(a?.items?.contents ?? [...(a?.items ?? [])]).find((i) => i.name === SKILL);
const species = (a) => String(a?.flags?.[NS]?.species_override ?? a?.system?.props?.species ?? "").trim().toLowerCase();
export const isUndead = (a) => species(a) === "undead";

/** Where "this scene" is: the running battle, else the Foundry scene. */
function sceneKey() {
  const id = canvas?.scene?.id ?? game.scenes?.viewed?.id ?? "";
  return `${battleActive() ? "battle" : "scene"}:${id}`;
}
const marks = (a) => (a?.effects?.contents ?? [...(a?.effects ?? [])]).filter((e) => e.name === MARK);
export function usedThisScene(necro) {
  const k = sceneKey();
  return marks(necro).some((e) => e.flags?.[NS]?.speakKey === k);
}
async function mark(necro) {
  const k = sceneKey();
  const old = marks(necro).map((e) => e.id);
  if (old.length) await necro.deleteEmbeddedDocuments("ActiveEffect", old);
  await necro.createEmbeddedDocuments("ActiveEffect", [{ name: MARK, img: MARK_IMG, transfer: false, disabled: false, changes: [],
    flags: { [NS]: { speakKey: k, hidden: true, category: "marker" } } }]);
}

/** Ask: checks, mark, post the box. → the prompt message, or null (with a notice). */
export async function speak(necro, undead, { quiet = false } = {}) {
  const say = (t) => { if (!quiet) ui.notifications?.warn?.(t); return null; };
  if (!necro || !undead) return say("Speak with the Dead: pick an undead creature.");
  if (!owns(necro)) return say(`${necro.name} doesn't know Children of the Grave.`);
  if (!isUndead(undead)) return say(`${undead.name} isn't undead.`);
  if (usedThisScene(necro)) return say(`${necro.name} already asked an undead a question this scene.`);
  await mark(necro);
  const C = await import("../esper/esper-clairvoyance.js");
  const msg = await C.postPrompt(necro, undead, {
    title: `Speak with the Dead: ${undead.name}`,
    intro: `Ask ${undead.name} one question. The dead must answer truthfully.`,
    voice: true, hint: null, source: SKILL,
  });
  console.log(TAG, `Speak with the Dead: ${necro.name} → ${undead.name}`);
  return msg;
}

/** Effect kind `speak_with_dead` (the battle skill): the first undead among the action targets. */
export async function runSpeak(row, ctx) {
  if (ctx?.captureMode || ctx?.mode === "preview") return { ok: true, kind: "speak_with_dead", skipped: true };
  const necro = ctx?.reactorActor ?? ctx?.actor ?? null;
  const { resolveTargetRef } = await import("../battle-director/skill-targeting.js");
  const tr = await resolveTargetRef(row.target_ref || "action_targets", ctx);
  const tokens = tr?.ok ? (tr.tokens ?? []) : [];
  const undead = tokens.map((t) => t?.actor ?? t?.document?.actor ?? null).find((a) => isUndead(a)) ?? null;
  if (!necro || !undead) return { ok: false, kind: "speak_with_dead", reason: "no-undead" };
  const msg = await speak(necro, undead);
  return msg ? { ok: true, kind: "speak_with_dead", applied: [undead.uuid], messageId: msg.id } : { ok: false, kind: "speak_with_dead", reason: "used" };
}

// ── out of battle ─────────────────────────────────────────────────────────
const undeadOnScene = () => (canvas?.scene?.tokens?.contents ?? []).filter((t) => !t.hidden && t.actor && isUndead(t.actor));
function necroFor(user = game.user) {
  const mine = user?.character;
  if (owns(mine)) return mine;
  return (game.actors?.contents ?? []).find((a) => a.hasPlayerOwner && owns(a) && (user?.isGM || a.testUserPermission?.(user, "OWNER"))) ?? null;
}

/** The picker: the undead on this scene. */
export async function pickAndSpeak(necro) {
  if (!necro) return null;
  if (usedThisScene(necro)) { ui.notifications?.warn?.(`${necro.name} already asked an undead a question this scene.`); return null; }
  const list = undeadOnScene();
  if (!list.length) { ui.notifications?.info?.("No undead here to speak with."); return null; }
  if (list.length === 1) return speak(necro, list[0].actor);
  const opts = list.map((t, i) => `<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="radio" name="fu-swd" value="${i}" ${i ? "" : "checked"}>
    <img src="${esc(t.texture?.src ?? t.actor?.img)}" width="32" height="32" style="border:0;object-fit:contain">${esc(t.name)}</label>`).join("");
  const pick = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Speak with the Dead" },
    content: `<p>Which undead does ${esc(necro.name)} question?</p>${opts}`,
    ok: { label: "Ask", callback: (ev, button) => Number(button.form.elements["fu-swd"].value) },
    rejectClose: false,
  }).catch(() => null);
  if (pick == null || !list[pick]) return null;
  return speak(necro, list[pick].actor);
}

function installTokenHud() {
  Hooks.on("renderTokenHUD", (hud, html) => {
    try {
      if (!game.user?.isGM) return;
      const npc = hud?.object?.actor;
      if (!npc || npc.hasPlayerOwner || !isUndead(npc)) return;
      const necro = necroFor();
      if (!necro) return;
      const root = html?.[0] ?? html;
      const col = root?.querySelector?.(".col.right");
      if (!col) return;
      const btn = document.createElement("div");
      btn.className = "control-icon fu-swd-hud";
      btn.title = `Speak with the Dead (${necro.name})`;
      btn.innerHTML = `<i class="fas fa-skull"></i>`;
      btn.addEventListener("click", (ev) => { ev.preventDefault(); speak(necro, npc); });
      col.appendChild(btn);
    } catch (e) { console.warn(TAG, "token HUD", e); }
  });
}

// The Party Menu button (party-menu-stats.js socTab): data-fu-speak-dead="<actor uuid>".
function installMenuButton() {
  document.addEventListener("click", async (ev) => {
    const b = ev.target?.closest?.("[data-fu-speak-dead]");
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const necro = await fromUuid(b.dataset.fuSpeakDead).catch(() => null);
    if (!necro?.isOwner) return;
    await pickAndSpeak(necro);
  }, true);
}

// GM: a battle is its own scene; markers from before it (or from it) are cleared at its start and end.
function installClear() {
  const clear = async (keep = null) => {
    if (!game.user?.isGM) return;
    for (const a of game.actors?.contents ?? []) {
      const ids = marks(a).filter((e) => e.flags?.[NS]?.speakKey !== keep).map((e) => e.id);
      if (ids.length) await a.deleteEmbeddedDocuments("ActiveEffect", ids).catch(() => {});
    }
  };
  let last;   // the first call (at ready) only records the state: a GM reload must not clear the markers
  Hooks.on("fuBattleFocusChanged", (b) => { const was = last; last = !!b; if (was !== undefined && was !== last) clear(); });
}

Hooks.once("init", () => {
  globalThis.FUCompanion = globalThis.FUCompanion ?? {};
  globalThis.FUCompanion.api = globalThis.FUCompanion.api ?? {};
  globalThis.FUCompanion.api.speakWithDead = { speak, pickAndSpeak, usedThisScene, isUndead, runSpeak };
  installTokenHud();
  installMenuButton();
  installClear();
});
