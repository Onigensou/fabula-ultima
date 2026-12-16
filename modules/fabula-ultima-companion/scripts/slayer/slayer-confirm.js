/**
 * Slayer (Dark Fantasy Atlas) — the action card's CONFIRM (state-handlers, before the accepted pills fold in).
 *
 * Exploit (decision sl-ex-villain "prompt"): "A Villain may spend 2 Ultima Points to cancel out this effect." A pill whose
 * carrier item has flags.fabula-ultima-companion.villainCancelUp = N, aimed at a creature with an npc_rank and N+ Ultima
 * Points, is put to the GM (the GM's own screen; the GM speaks for the Villain): "Cancel it" pays N UP and turns the pill
 * down, so its Fabula Point is never charged and the +SL never lands. "Let it stand" keeps it.
 * Then a kept Exploit plays its approved cue (sl_exploit: the hunter's glint and the traced line) before the attack's
 * own animation.
 *
 * Tests: globalThis.__FU_SLAYER_TEST = { villainCancel: true | false } answers the prompt. A sim / headless run with no
 * answer keeps the pill (nobody to ask).
 */
import { canVillainCancel } from "./slayer-rules.js";

const NS = "fabula-ultima-companion";
const TAG = "[FU Slayer]";
const CUE_CAP_MS = 2500;
const uuidOf = (t) => (typeof t === "string" ? t : t?.tokenUuid ?? t?.uuid ?? null);

function itemOf(uuid) { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } }

async function askGm({ villain, slayer, skillName, cost }) {
  const seam = globalThis.__FU_SLAYER_TEST;
  if (seam && typeof seam.villainCancel === "boolean") return seam.villainCancel;
  let headless = globalThis.__FU_HARNESS_HEADLESS__ === true || typeof document === "undefined";
  try { const { SimMode } = await import("../battle-director/sim/sim-mode.js"); if (SimMode?.active) headless = true; } catch { /* */ }
  if (headless) return false;
  const { pickFromList } = await import("../battle-director/list-picker.js");
  const sub = `${slayer} uses ${skillName} on ${villain}. ${villain} may spend ${cost} Ultima Points to cancel it.`;
  const v = await pickFromList({
    title: `${villain}: cancel ${skillName}?`, subtitle: sub, dock: false, zIndex: 120,
    options: [
      { primary: `Cancel it (${cost} UP)`, value: 1, cardHtml: `<p>${sub}</p>` },
      { primary: "Let it stand", value: 0 },
    ],
    cancelLabel: "Let it stand",
  });
  return v === 1;
}

/**
 * decisions: CONFIRM's reactionDecisions (mutated: a cancelled pill's decision becomes "skip").
 * cardReactions: the card's candidates (carrierUuid / rowKey). ar: the action result.
 */
export async function vetoPills({ director = null, ar = null, decisions = [], cardReactions = [] } = {}) {
  const out = { cancelled: [], kept: [] };
  if (!game.user?.isGM) return out;
  const targets = (ar?.targets ?? []).map(uuidOf).filter(Boolean);
  for (const d of decisions ?? []) {
    if (d?.decision !== "apply") continue;
    const cand = (cardReactions ?? []).find((p) => p.rowKey === d.rowKey && p.carrierUuid === d.carrierUuid) ?? null;
    const item = itemOf(d.carrierUuid ?? cand?.carrierUuid);
    const cost = Number(item?.flags?.[NS]?.villainCancelUp ?? 0) || 0;
    if (!cost) continue;
    const tok = targets.length === 1 ? itemOf(targets[0]) : null;
    const foe = tok?.actor ?? null;
    const slayer = item?.parent?.documentName === "Actor" ? item.parent : null;
    if (foe && canVillainCancel(foe.system?.props, cost)) {
      let cancel = false;
      try { cancel = await askGm({ villain: foe.name, slayer: slayer?.name ?? "The Slayer", skillName: item.name, cost }); }
      catch (e) { console.warn(TAG, "villain prompt threw", e); }
      if (cancel) {
        const up = Number(foe.system?.props?.ultima_point ?? 0) || 0;
        try { await foe.update({ "system.props.ultima_point": Math.max(0, up - cost) }); } catch (e) { console.warn(TAG, "UP write failed", e); }
        d.decision = "skip";
        out.cancelled.push({ item: item.name, villain: foe.name, cost });
        try { globalThis.FU?.SystemMessage?.broadcast?.([`{w:${String(foe.name).replace(/[{}]/g, "")}} spends ${cost} Ultima Points: ${item.name} is cancelled.`]); } catch { /* */ }
        console.log(`${TAG} ${foe.name} spends ${cost} UP: ${item.name} cancelled`);
        continue;
      }
    }
    out.kept.push({ item: item?.name ?? null, target: tok?.uuid ?? null, slayer });
  }
  // the kept Exploits: the approved cue, before the attack's own animation (fast-forwarded when nobody watches)
  for (const k of out.kept) {
    if (!k.slayer || !k.target) continue;
    const skill = k.slayer.items?.getName?.(k.item);
    if (!skill?.flags?.[NS]?.animSolo) continue;
    try {
      const A = await import("./slayer-anim.js");
      const caster = ar?.attacker?.tokenUuid ?? A.tokenOf(k.slayer);
      const res = await A.playGated({ skill, casterTokenUuid: caster, plan: { m: "sl_exploit", foes: [k.target] } });
      if (res?.endPromise) await Promise.race([res.endPromise, new Promise((r) => setTimeout(r, CUE_CAP_MS))]);
    } catch (e) { console.warn(TAG, "Exploit cue threw", e); }
  }
  globalThis.__FU_SLAYER_LOG = [...(globalThis.__FU_SLAYER_LOG ?? []).slice(-40), { kind: "veto", cancelled: out.cancelled.length, kept: out.kept.length }];
  return out;
}
