/**
 * ONI — Check tags: the one list of what a check is FOR (Stealth, Perception...).
 *
 * Read by Request Check (check-requester/cr-sidebar-button.js), the Run Check
 * event row (event-system/event-rows-check.js) and the Party Menu's Social tab
 * (party-menu/party-menu-stats.js). Add a tag here and all three show it.
 *
 * `key` is matched BY STRING against gear's check_buff_action, and is saved in
 * event rows: never rename or remove one. Study and the battle-only tokens
 * (hinder, initiative) are also passed by the Battle Director; the battle-only
 * ones are left out because nobody picks them.
 *
 * `dice` is only a hint in the tooltip; whoever asks for the check picks the pair.
 *
 * A classic script, so the classic scripts above can read it at load:
 * globalThis.ONI.CheckTags. Keep it ahead of them in module.json.
 */
(() => {
  const ONI = (globalThis.ONI = globalThis.ONI || {});
  if (ONI.CheckTags) return;

  const ANY = { key: "any", label: "Any", icon: "fa-asterisk", hint: "No special kind. Only bonuses to every check apply." };

  const GROUPS = [
    { label: "Body", tags: [
      { key: "strength", label: "Strength", icon: "fa-dumbbell", hint: "Lift, push, break or hold something heavy." },
      { key: "mobility", label: "Mobility", icon: "fa-person-running", hint: "Climb, jump, swim, balance or dodge." },
      { key: "endurance", label: "Endurance", icon: "fa-heart-pulse", dice: "MIG + WLP", hint: "Withstand poison gas, cold, a held breath or a forced march." }
    ] },
    { label: "Finesse", tags: [
      { key: "stealth", label: "Stealth", icon: "fa-user-secret", hint: "Hide or move without being noticed." },
      { key: "stealing", label: "Stealing", icon: "fa-hand-holding", hint: "Pick a pocket or take something unseen." },
      { key: "lockpick", label: "Lockpicking", icon: "fa-key", hint: "Open a lock or disarm a mechanism." }
    ] },
    { label: "Mind", tags: [
      { key: "study", label: "Study", icon: "fa-book-open", hint: "Recall or work out facts about magic, history, creatures or places." },
      { key: "perception", label: "Perception", icon: "fa-eye", dice: "INS + DEX", hint: "Spot an ambush, hear a noise or search a room for clues." },
      { key: "tracking", label: "Tracking", icon: "fa-paw", hint: "Follow a trail or find the way in the wild." },
      { key: "medicine", label: "Medicine", icon: "fa-kit-medical", dice: "INS + INS", hint: "Give first aid, treat poison or illness, or examine a body." },
      { key: "resolve", label: "Resolve", icon: "fa-shield-heart", dice: "WLP + WLP", hint: "Resist fear, temptation, curses or mind tricks." }
    ] },
    { label: "Social", tags: [
      { key: "persuade", label: "Persuading", icon: "fa-comments", hint: "Convince, bargain or ask for a favour." },
      { key: "intimidation", label: "Intimidation", icon: "fa-face-angry", hint: "Threaten or pressure someone." },
      { key: "deception", label: "Deception", icon: "fa-masks-theater", dice: "INS + WLP", hint: "Lie, bluff, wear a disguise or create a distraction." },
      { key: "empathy", label: "Empathy", icon: "fa-hand-holding-heart", dice: "INS + WLP", hint: "Sense a lie, read a mood, or calm a person or an animal." },
      { key: "appearance", label: "Appearance", icon: "fa-shirt", hint: "Impress with looks or style." },
      { key: "dancing", label: "Dancing", icon: "fa-music", hint: "Dance or perform for others." }
    ] },
    { label: "Craft", tags: [
      { key: "cooking", label: "Cooking", icon: "fa-utensils", hint: "Prepare food or judge ingredients." },
      { key: "repair", label: "Repairing", icon: "fa-screwdriver-wrench", hint: "Fix or tinker with an object or machine." },
      { key: "digging", label: "Digging", icon: "fa-trowel", hint: "Dig something up or clear a way through." }
    ] }
  ];

  const LIST = [ANY, ...GROUPS.flatMap((g) => g.tags)];
  const KEYS = new Set(LIST.map((t) => t.key));
  for (const t of LIST) Object.freeze(t);
  for (const g of GROUPS) { Object.freeze(g.tags); Object.freeze(g); }

  const has = (key) => KEYS.has(key);
  const tip = (t) => (t.dice ? `${t.hint} Suggested dice: ${t.dice}.` : t.hint);

  /** <option>s for a single-pick <select>: nothing, Any, then one optgroup per group. */
  function optionsHTML(current = "") {
    const opt = (t) => `<option value="${t.key}" title="${tip(t)}"${t.key === current ? " selected" : ""}>${t.label}</option>`;
    return `<option value=""${has(current) ? "" : " selected"}>(nothing)</option>${opt(ANY)}`
      + GROUPS.map((g) => `<optgroup label="${g.label}">${g.tags.map(opt).join("")}</optgroup>`).join("");
  }

  ONI.CheckTags = Object.freeze({ ANY, GROUPS: Object.freeze(GROUPS), LIST: Object.freeze(LIST), has, tip, optionsHTML });
})();
