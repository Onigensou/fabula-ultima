// ============================================================================
// Camp Activity — Sing
// Target: One ally
// Requires: Chanter or Dancer
// Effect: Choose one attribute (DEX, INS, MIG, WLP). The target's chosen
//         attribute increases by one die size until the end of their next rest.
// ============================================================================
(() => {
  const CAMP      = globalThis.CampSystem ??= {};
  const MODULE_ID = "fabula-ultima-companion";
  const ICON      = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Ain/EEPassive1.png";
  const ATTRS     = [["dex", "DEX"], ["ins", "INS"], ["mig", "MIG"], ["wlp", "WLP"]];
  const MAX_DIE   = 12;

  async function _postChat(icon, title, lines) {
    const msg = await ChatMessage.create({
      content: `
        <div style="display:flex;align-items:flex-start;gap:10px;padding:4px 0;">
          <img src="${icon}" style="width:36px;height:36px;border-radius:6px;border:none;flex-shrink:0;">
          <div>
            <div style="font-weight:700;font-size:1em;color:#6b3a1f;">${title}</div>
            ${lines.map(l => `<div style="font-size:.88em;margin-top:3px;">${l}</div>`).join("")}
          </div>
        </div>`,
    });
    return msg;
  }

  // The performer's player picks an ally. A dismissed picker is asked again: the
  // night is spent either way, so a stray Escape should not waste it.
  async function _pick(actor, spec) {
    for (let i = 0; i < 3; i++) {
      const v = await globalThis.FUCompanion?.api?.campBuffs?.pickAs(actor, spec);
      if (v != null) return v;
    }
    return null;
  }

  async function _allies(actor) {
    const party = await CAMP.Party.resolve();
    return party.filter(e => e.actorId !== actor.id).map(e => e.actor).filter(Boolean);
  }

  Hooks.once("ready", () => {
    CAMP.ActivityRegistry?.register("sing", {
      async execute(actor, _scene) {
        if (!actor) return;
        CAMP.Sound?.play(CAMP.SFX?.CAMP_START);
        const allies = await _allies(actor);
        if (!allies.length) { ui.notifications?.warn("Sing: no other party members."); return; }
        const id = await _pick(actor, {
          title: "Sing", subtitle: "Who do you sing for?",
          options: allies.map(a => ({ primary: a.name, imageUrl: a.img, value: a.id })),
        });
        const target = game.actors?.get(id ?? "");
        if (!target) { ui.notifications?.warn(`${actor.name}: Sing ended without a target.`); return; }

        // Another song on the same ally is replaced, so its die must not count.
        const existing = target.effects.find(e => e.flags?.[MODULE_ID]?.singAttribute);
        const old = existing?.flags?.[MODULE_ID]?.singAttribute ?? null;
        const dieOf = (k) => (parseInt(target.system?.props?.[`${k}_current`]) || 6) - (k === old ? 2 : 0);
        const attr = await _pick(actor, {
          title: "Sing", subtitle: `Which attribute of ${target.name} does your song lift?`,
          options: ATTRS.map(([k, label]) => ({
            primary: label, value: k, disabled: dieOf(k) >= MAX_DIE,
            secondary: dieOf(k) >= MAX_DIE ? `Already d${MAX_DIE}` : `d${dieOf(k)} → d${dieOf(k) + 2}`,
          })),
        });
        if (!attr) { ui.notifications?.warn(`${actor.name}: Sing ended without an attribute.`); return; }
        const label = ATTRS.find(([k]) => k === attr)?.[1] ?? attr.toUpperCase();

        const effectData = {
          name:        `Sing (${label})`,
          img:         ICON,
          description: `Until the end of your next rest, increases your ${label} by one die size.`,
          origin:      `Actor.${actor.id}`,
          disabled:    false,
          changes:     [{ key: `bonus_${attr}`, mode: 2, value: "2", priority: null }],
          statuses:    ["permanent"],
          flags: { [MODULE_ID]: { campRestCharges: 1, singAttribute: attr, singCasterId: actor.id } },
        };
        if (existing) await existing.update(effectData);
        else await target.createEmbeddedDocuments("ActiveEffect", [effectData]);
        await _postChat(ICON, `${actor.name} — Sing`, [`<strong>${target.name}</strong>'s <strong>${label}</strong> rises by one die size until the end of their next rest.`]);
        await new Promise(r => setTimeout(r, 1500));
      },
    });
  });
})();
