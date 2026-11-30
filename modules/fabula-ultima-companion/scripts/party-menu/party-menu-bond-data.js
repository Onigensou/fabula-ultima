// Party Menu — reading bonds. Shared by the Bonds view and the battle's player
// Study card, so both show the same bonds and the same portraits. Read-only.

export const BOND_POSITIVE = new Set(["admiration", "loyalty", "affection"]);
export const BOND_ICON = {
  admiration: "fa-star", inferiority: "fa-arrow-down-wide-short", loyalty: "fa-handshake", mistrust: "fa-eye-slash",
  affection: "fa-heart", hatred: "fa-heart-crack",
};

// Names are typed by hand on the sheet ("⭐️ Geist", "Wanderring flame") — compare letters only.
export const bondNorm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

export function bondsOf(actor) {
  const BU = globalThis.BondUpdater;
  if (!BU || !actor) return [];
  return BU.readBondsAll(actor).map((b) => {
    const feelings = [b.e1, b.e2, b.e3].map((e) => String(e ?? "").trim().toLowerCase()).filter(Boolean);
    const pos = feelings.filter((f) => BOND_POSITIVE.has(f)).length;
    return {
      key: String(b.idx),
      name: String(b.name ?? "").trim(),
      rel: String(b.rel ?? "").trim(),
      picks: [b.e1, b.e2, b.e3].map((e) => String(e ?? "").trim().toLowerCase()),
      feelings,
      strength: feelings.length,
      tone: !feelings.length ? "none" : pos === feelings.length ? "pos" : pos === 0 ? "neg" : "mixed",
      temp: b.idx === "temp" || b.source === "ae",
      effectId: b.effectId ?? null,
    };
  });
}

/**
 * The actor a bond names, when this user may see who that is: a party member,
 * an actor they can see, or a creature in the Bestiary. Otherwise just the name —
 * a bond with a stranger must not show a portrait the party has never seen.
 */
export function bondTarget(name, party = []) {
  const n = bondNorm(name);
  if (!n) return null;
  const member = party.find((a) => bondNorm(a.name) === n);
  if (member) return { actor: member, party: true };
  const any = game.actors?.find((a) => bondNorm(a.name) === n);
  if (!any) return null;
  if (game.user?.isGM || any.testUserPermission?.(game.user, "LIMITED")) return { actor: any, party: false };
  const seen = globalThis.FUCompanion?.api?.encyclopedia?.getPageForActor?.(any.uuid);
  return seen ? { actor: any, party: false } : null;
}
