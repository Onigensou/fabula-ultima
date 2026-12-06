// Pure rules for external-target-pick.js (node-testable: external-target-pick-rules.test.mjs).

/** "One Enemy" → "enemy", "One Ally" → "ally", anything else → "creature". */
export function categoryOfSkillTarget(text) {
  const s = String(text ?? "").toLowerCase();
  if (/\benem(y|ies)\b/.test(s)) return "enemy";
  if (/\ball(y|ies)\b/.test(s)) return "ally";
  return "creature";
}

/** The BD targeting row for one Opportunity pick. */
export function buildPickRow({ category, includeSource = false, hasReactorToken = true }) {
  // Without a source token there is no side to compare against: fall back to
  // the absolute sides (enemy = hostile tokens, ally = the party's tokens).
  let cat = category;
  if (!hasReactorToken) cat = category === "enemy" ? "hostile" : category === "ally" ? "party" : "creature";
  const row = {
    candidate_source: "combat",
    category: cat,
    mode: "exact",
    count: 1,
    exclude_self: !includeSource,
    // A single obvious target still gets a Confirm pass (BD default), never a silent pick.
    auto_target: "confirm",
  };
  // Hindering a fallen enemy does nothing; an ally pick keeps KO'd allies (the GM may rule on them).
  if (category === "enemy") row.exclude_defeated = true;
  return row;
}

/** "Affliction — Choose Target" → "Affliction" (the picker banner reads "Pick a target for Affliction"). */
export function effectNameOfTitle(title) {
  const s = String(title ?? "").split(/\s+[—–-]\s+/)[0].trim();
  return s || null;
}
