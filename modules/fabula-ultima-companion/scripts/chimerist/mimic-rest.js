/**
 * Spell Mimic — retries at a rest (Wave 2, Rule 3: "retry at the next camp or inn rest").
 * After the party rests (camp-system/rest-api.js, before the save), every Chimerist rolls once for each spell on
 * their Seen list, through the Check Requester (its own panel and invokes). A pass learns it; memory full asks what
 * to forget (the owner's list picker), and backing out keeps it in Seen. A fail keeps it in Seen for the next rest.
 * The spell is learned from the copy of the creature's action that Seen keeps (the creature is long gone).
 * GM only.
 */
import { warn, log } from "../battle-director/logger.js";
import * as F from "./mimic-flow.js";
import { bookState, canLearn, learn, seenSources, unsee } from "./mimic-grimoire.js";

const TAG = "[FU Mimic]";
const MOD = "fabula-ultima-companion";
const ACTION_FORGET = "mimicRestForget";
const FORGET_TIMEOUT_MS = 10 * 60 * 1000;   // nobody answers: the new spell stays in Seen

// A rest happens outside battle, where the Battle Director's intent channel is not running, so the owner's
// list is asked for straight over socketlib (executeAsUser returns what the player picked).
let _socket = null;
function ensureSocket() {
  if (_socket) return _socket;
  if (!game.modules?.get("socketlib")?.active || !window.socketlib) return null;
  try {
    _socket = window.socketlib.registerModule(MOD);
    _socket.register(ACTION_FORGET, (spec) => showForgetList(spec));
  } catch (e) { warn(`${TAG} socket registration failed`, e); _socket = null; }
  return _socket;
}
Hooks.once("ready", () => ensureSocket());

async function showForgetList(spec) {
  const { pickFromList } = await import("../battle-director/list-picker.js");
  const keys = await pickFromList({ ...spec, dock: false, zIndex: 120 });
  return Array.isArray(keys) ? keys : null;
}
async function askOwner(userId, spec) {
  const sock = ensureSocket();
  if (!sock) return null;
  try {
    return await Promise.race([
      sock.executeAsUser(ACTION_FORGET, userId, spec),
      new Promise((r) => setTimeout(() => r(null), FORGET_TIMEOUT_MS)),
    ]);
  } catch (e) { warn(`${TAG} the forget list could not reach the player: kept in Seen`, e); return null; }
}
const cap1 = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1).toLowerCase() : "");

function ownerUserIdFor(actor) {
  const S = globalThis.FUCompanion?.api?.Spectator;
  if (S?.deciderUserIdForActor) return S.deciderUserIdForActor(actor);
  const c = (game.users?.contents ?? []).filter((u) => !u.isGM && u.active && actor.testUserPermission?.(u, "OWNER"));
  c.sort((a, b) => a.id.localeCompare(b.id));
  return c[0]?.id ?? null;
}

/** Memory full after a pass: which spells to forget (null = keep the new one in Seen). */
async function pickForget(actor, spellName, needSlots) {
  const st = bookState(actor);
  const need = Math.max(1, Number(needSlots) || 1);
  const spec = {
    title: `Forget one for ${spellName}`,
    subtitle: need > 1 ? `Memory full: pick spells worth ${need} slots to forget. They go back to Seen.` : "Memory full: pick one spell to forget. It goes back to Seen.",
    options: st.known.map((k) => ({ value: k.key, label: k.name, primary: k.name, imageUrl: k.img || undefined,
      secondary: `${cap1(k.source?.species)}${k.source?.species ? " · " : ""}${k.tier ?? ""}${Number(k.slots) > 1 ? ` · ${k.slots} slots` : ""}` })),
    multiSelect: true, maxSelect: need > 1 ? 0 : 1, confirmLabel: "Forget", cancelLabel: "Keep in Seen",
  };
  const slotsOf = (key) => Number(st.known.find((k) => k.key === key)?.slots) || 1;
  const owner = ownerUserIdFor(actor);
  for (let tries = 0; tries < 3; tries++) {
    let keys;
    keys = owner ? await askOwner(owner, spec) : await showForgetList(spec);
    if (!Array.isArray(keys) || !keys.length) return null;
    if (keys.reduce((n, k) => n + slotsOf(k), 0) >= need) return keys;
    ui.notifications?.warn(`Pick spells worth ${need} slots.`);
  }
  return null;
}

/**
 * One rest: every Chimerist rolls for every Seen spell. Awaited by the rest, so the save captures the result.
 * @param {Actor[]} actors  the party that rested
 * @returns {Promise<Array<{ actor, spell, result }>>}
 */
export async function onRest(actors) {
  const out = [];
  if (!game.user?.isGM) return out;
  const CR = globalThis.ONI?.CheckRequester;
  for (const actor of actors ?? []) {
    try {
      const st = bookState(actor);
      if (st.sl < 1) continue;
      for (const { key, entry, item } of seenSources(actor)) {
        if (!item) continue;   // an entry from before Seen kept the action: nothing to learn from
        const creature = { creature: entry.creature ?? "", species: entry.species ?? "", level: Number(entry.level) || 0, actorUuid: entry.sourceUuid ?? "" };
        const c = canLearn(actor, item, creature);
        if (!c.ok) {
          if (c.reason === "known") await unsee(actor, key);   // learned some other way since
          out.push({ actor: actor.name, spell: item.name, result: `skip:${c.reason}` });
          continue;
        }
        if (!CR?.requestOne) { warn(`${TAG} rest retry: no Check Requester`); return out; }
        const attrs = bookState(actor).attrs;
        const res = await CR.requestOne(actor, {
          attrA: attrs.attr1, attrB: attrs.attr2, dl: c.dl, label: `Spell Mimic · ${item.name}`,
          mode: "interactive", allowInvokes: true, postChat: true, hiddenDl: false, context: { mimic: key },
        });
        const o = res ? F.outcomeOf({ total: res.total, isCrit: res.isCrit, isFumble: res.isFumble }, c.dl) : { pass: false };
        if (!o.pass) { out.push({ actor: actor.name, spell: item.name, result: "failed" }); continue; }
        let forgetKeys = [];
        if (c.needSlots > 0) {
          forgetKeys = await pickForget(actor, item.name, c.needSlots);
          if (!forgetKeys) { out.push({ actor: actor.name, spell: item.name, result: "kept" }); continue; }
        }
        const r = await learn(actor, item, creature, { forgetKeys });
        if (!r.ok) { out.push({ actor: actor.name, spell: item.name, result: `refused:${r.reason}` }); continue; }
        try { globalThis.FU?.SystemMessage?.broadcast?.(F.learnedLine(actor.name, item.name, item.system?.props?.skill_type)); } catch {}
        out.push({ actor: actor.name, spell: item.name, result: "learned" });
      }
    } catch (e) {
      warn(`${TAG} rest retry failed for ${actor?.name}`, e);
    }
  }
  if (out.length) log(`${TAG} rest retries: ${out.map((r) => `${r.actor} ${r.spell} ${r.result}`).join("; ")}`);
  return out;
}
