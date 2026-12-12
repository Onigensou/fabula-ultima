// ============================================================================
// Conflict Event — Draconic Presence.
//
// The hazard of Fafnir Castle (every battle map there except the Dragon's Gate
// bridge, which runs its own event). The rules:
//
//   1. At the start of the conflict, 2 different debuffs are drawn at random
//      from the 7 below. The whole party is offered the same pair.
//   2. Each hero picks one. It lasts for this conflict only and cannot be
//      cleansed (it is a plain AE with no status id and directorPermanent).
//   3. Max HP / Max MP: current is clamped to the new max; at conflict end the
//      max comes back and the amount the clamp cut off is returned.
//
// Timing: onConflictStart is awaited inside the Start of Conflict window
// BEFORE the forced pass, Unleash and High Speed, so picks land first.
// The pick uses BD's own remotePick (list picker on the owner's client, BD plate
// "waiting", GM "Answer for them"); no timer. Heroes are asked one at a time.
//
// Fast local build (user 2026-12-12): no HUD keyword chips / party Status page
// entries yet.
// ============================================================================

import { registerConflictEvent } from "../conflict-event-registry.js";
import { SimMode } from "../../battle-director/sim/sim-mode.js";

const M = "fabula-ultima-companion";
const EVENT_ID = "draconic-presence";
const AE_FLAG = "draconicPresence";          // flags[M].draconicPresence = { combatId, optionId, cut: { hp, mp } }
const PAIR_FLAG = "draconicPresencePair";    // scene flag: { combatId, pair: [id, id] } so F5 re-offers the same pair
const ICON = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/FFXIVIcons%20Battle(PvE)/BLU/doom.png";

// The 7 debuffs. `changes` are standard Foundry AE changes (mode 1 = multiply, 2 = add),
// the same keys the Debuff library uses (Bane, Blind, Slow/Dazed/Weak/Shaken, Armor Break).
// `vital` options are computed per hero at apply time.
export const OPTIONS = Object.freeze([
  { id: "dealt", name: "Draconic Presence: Faltering Strikes", text: "You deal 15% less damage.",
    changes: [{ key: "flags.fabula-ultima-companion.damage_dealt_mult_all", mode: 1, value: "0.85" }] },
  { id: "taken", name: "Draconic Presence: Laid Bare", text: "You take 15% more damage.",
    changes: [{ key: "flags.fabula-ultima-companion.damage_taken_mult", mode: 1, value: "1.15" }] },
  { id: "guard", name: "Draconic Presence: Cracked Guard", text: "Your DEF and MDEF are reduced by 2.",
    changes: [{ key: "defense", mode: 2, value: "-2" }, { key: "magic_defense", mode: 2, value: "-2" }] },
  { id: "accuracy", name: "Draconic Presence: Shaking Hands", text: "Your Accuracy is reduced by 2.",
    changes: [{ key: "check_mod_accuracy", mode: 2, value: "-2" }] },
  { id: "dice", name: "Draconic Presence: Dragon's Dread", text: "All your attribute dice shrink by one size (never below d6).",
    changes: ["dex", "ins", "mig", "wlp"].map((a) => ({ key: `bonus_${a}`, mode: 2, value: "-2" })) },
  { id: "hp", name: "Draconic Presence: Fading Heart", text: "Your Max HP is reduced by 20%.", vital: { res: "hp", pct: 0.20 } },
  { id: "mp", name: "Draconic Presence: Drained Spirit", text: "Your Max MP is reduced by 30%.", vital: { res: "mp", pct: 0.30 } },
]);

const byId = (id) => OPTIONS.find((o) => o.id === id) ?? null;

/** Two different option ids, drawn at random. Pure (rng injectable). */
export function drawPair(rng = Math.random) {
  const ids = OPTIONS.map((o) => o.id);
  const a = ids.splice(Math.floor(rng() * ids.length), 1)[0];
  const b = ids[Math.floor(rng() * ids.length)];
  return [a, b];
}

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** Party hero: no npc_rank AND no species (see reference_pc_npc_discriminator), on the friendly side. */
function isHero(entry) {
  const a = entry?.actor;
  const p = a?.system?.props ?? {};
  if (String(p.npc_rank ?? "").trim() || String(p.species ?? "").trim()) return false;
  if (a?.flags?.[M]?.isPersistentSummon) return false;
  const disp = entry?.token?.document?.disposition ?? entry?.token?.disposition;
  return disp == null || disp === 1;
}

function dpEffectsOf(actor) {
  return (actor?.effects ?? []).filter((e) => e?.flags?.[M]?.[AE_FLAG]);
}

/** Remove a hero's Draconic Presence AE(s) and give back what the max clamp cut off. */
async function stripAndRestore(actor) {
  const effs = dpEffectsOf(actor);
  if (!effs.length) return false;
  const give = { hp: 0, mp: 0 };
  for (const e of effs) {
    const cut = e.flags[M][AE_FLAG]?.cut ?? {};
    give.hp += num(cut.hp); give.mp += num(cut.mp);
  }
  await actor.deleteEmbeddedDocuments("ActiveEffect", effs.map((e) => e.id));
  const upd = {};
  const p = actor.system?.props ?? {};
  // A KO'd hero gets the max back but stays down.
  if (give.hp > 0 && num(p.current_hp) > 0) upd["system.props.current_hp"] = Math.min(num(p.max_hp), num(p.current_hp) + give.hp);
  if (give.mp > 0) upd["system.props.current_mp"] = Math.min(num(p.max_mp), num(p.current_mp) + give.mp);
  if (Object.keys(upd).length) await actor.update(upd);
  return true;
}

async function applyOption(actor, opt, combatId) {
  const p = actor.system?.props ?? {};
  let changes = opt.changes ?? [];
  let cutRes = null;
  if (opt.vital) {
    const max = num(p[`max_${opt.vital.res}`]);
    const drop = Math.max(1, Math.floor(max * opt.vital.pct));
    changes = [{ key: `max_${opt.vital.res}`, mode: 2, value: String(-drop) }];
    cutRes = opt.vital.res;
  }
  const before = num(p[`current_${cutRes}`]);
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: opt.name,
    img: ICON,
    description: `<p>${opt.text} Lasts until the end of this conflict.</p>`,
    changes,
    flags: { [M]: { [AE_FLAG]: { combatId, optionId: opt.id, cut: { hp: 0, mp: 0 } }, directorPermanent: true, uncleansable: true } },
  }]);
  if (cutRes && ae) {
    const newMax = num(actor.system?.props?.[`max_${cutRes}`]);
    if (before > newMax) {
      await actor.update({ [`system.props.current_${cutRes}`]: newMax });
      await ae.update({ [`flags.${M}.${AE_FLAG}.cut.${cutRes}`]: before - newMax });
    }
  }
}

/** Is this conflict still the live one? A stopped / replaced battle must not keep asking. */
function stillLive(director, combatId) {
  const bd = globalThis.FUCompanion?.api?.experimental?.battleDirector;
  if (bd?.isRunning && !bd.isRunning()) return false;
  // The battle now running must be THIS director (a stopped one keeps its own combatId).
  const active = bd?.getActiveDirector?.() ?? null;
  if (active && director && active !== director) return false;
  const cur = (active ?? director)?.combatId ?? null;
  return !cur || cur === combatId;
}

/** Resolves when the conflict stops being live (closes an open picker). */
function whenDead(director, combatId) {
  let tid = null;
  const p = new Promise((res) => { tid = setInterval(() => { if (!stillLive(director, combatId)) { clearInterval(tid); res(); } }, 1000); });
  p.stop = () => clearInterval(tid);
  return p;
}

async function askHero(ctx, actor, pair, combatId) {
  const spec = {
    title: `Draconic Presence: ${actor.name}`,
    subtitle: `${actor.name}: the dragon's presence weighs on you. Choose your burden for this battle.`,
    cancelLabel: "Back",
    options: pair.map((id) => {
      const o = byId(id);
      return { value: id, primary: o.name.replace(/^Draconic Presence: /, ""), secondary: o.text, imageUrl: ICON, color: "#8e1c1c" };
    }),
  };
  const director = ctx.director;
  let ownerId = null;
  try {
    const { ownerUserIdForActor } = await import("../../battle-director/action-card.js");
    ownerId = ownerUserIdForActor(actor);
  } catch {}
  for (let tries = 0; tries < 6; tries++) {
    if (!stillLive(director, combatId) || dpEffectsOf(actor).length) return null;
    const dead = whenDead(director, combatId);
    let v = null;
    try {
      if (ownerId && ownerId !== game.user?.id && director?.intentChannel) {
        const { remotePick, REMOTE_PICK_KINDS } = await import("../../battle-director/remote-pick.js");
        v = await remotePick({ channel: director.intentChannel, targetUserId: ownerId, combatId: director.combatId ?? null,
          kind: REMOTE_PICK_KINDS.LIST, spec, onTimeoutValue: null, externalCancel: dead });
      } else {
        const { pickFromList } = await import("../../battle-director/list-picker.js");
        v = await pickFromList({ ...spec, zIndex: 97, externalCancel: dead });
      }
    } finally { dead.stop(); }
    if (pair.includes(v)) return v;
  }
  // A pick is required; after repeated cancels the first option stands.
  return stillLive(director, combatId) ? pair[0] : null;
}

// ctx.scene can be a plain snapshot (no setFlag): resolve the Scene document.
function sceneDoc(scene) {
  const id = scene?.id ?? scene?._id ?? null;
  return (id && game.scenes?.get?.(id)) || (typeof scene?.setFlag === "function" ? scene : null) || canvas?.scene || null;
}

async function readPair(sceneRaw, combatId) {
  const scene = sceneDoc(sceneRaw);
  const saved = scene?.getFlag?.(M, PAIR_FLAG);
  if (saved?.combatId === combatId && Array.isArray(saved.pair) && saved.pair.every(byId)) return saved.pair;
  const pair = drawPair();
  try { await scene?.setFlag?.(M, PAIR_FLAG, { combatId, pair }); } catch {}
  return pair;
}

registerConflictEvent({
  id: EVENT_ID,
  label: "Draconic Presence",
  description: "At the start of the conflict each hero picks one of two randomly drawn debuffs. It lasts until the conflict ends.",

  ruling: {
    color: "#8e1c1c",
    line: "The dragon's presence weighs on every hero.",
    pages: [
      { text: "At the start of the battle, every hero picks **one of two** burdens. Everyone is offered the same two." },
      { text: "The burden lasts **until the battle ends** and cannot be removed." },
    ],
  },

  async onConflictStart(ctx) {
    const director = ctx.director;
    const combatId = director?.combatId ?? director?.dCombat?.id ?? "?";
    const all = typeof ctx.allCombatants === "function" ? await ctx.allCombatants() : await ctx.combatants();
    const heroes = all.filter(isHero);
    // Leftovers from an earlier conflict (sims skip teardown; a crash): give back and clear.
    for (const h of heroes) {
      const stale = dpEffectsOf(h.actor).filter((e) => e.flags[M][AE_FLAG]?.combatId !== combatId);
      if (stale.length) await stripAndRestore(h.actor);
    }
    const todo = heroes.filter((h) => !dpEffectsOf(h.actor).length && num(h.actor.system?.props?.current_hp) > 0);
    if (!todo.length) return;
    const pair = await readPair(ctx.scene, combatId);
    ctx.log?.(`pair ${pair.join(" / ")} for ${todo.map((h) => h.actor.name).join(", ")}`);
    const picks = [];
    for (const h of todo) {
      // Sims: no prompts; random pick.
      const sim = !!SimMode.active;
      if (!stillLive(director, combatId)) return;   // battle stopped mid-pick: ask nobody else
      if (dpEffectsOf(h.actor).length) continue;    // already picked (reload / twin loop)
      const id = sim ? pair[Math.floor(Math.random() * 2)] : await askHero(ctx, h.actor, pair, combatId);
      if (!id || dpEffectsOf(h.actor).length) continue;
      await applyOption(h.actor, byId(id), combatId);
      picks.push(`${h.actor.name}: ${byId(id).name.replace(/^Draconic Presence: /, "")}`);
    }
    if (picks.length) {
      try {
        await ChatMessage.create({ content: `<p><strong>Draconic Presence</strong></p><p>${picks.join("<br>")}</p>`, speaker: { alias: "Draconic Presence" } });
      } catch {}
    }
  },

  async onConflictEnd(ctx) {
    const all = typeof ctx.allCombatants === "function" ? await ctx.allCombatants() : await ctx.combatants();
    for (const e of all) if (e?.actor) await stripAndRestore(e.actor);
    try { await sceneDoc(ctx.scene)?.unsetFlag?.(M, PAIR_FLAG); } catch {}
  },
});
