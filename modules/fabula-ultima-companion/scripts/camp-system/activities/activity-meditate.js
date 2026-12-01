// ============================================================================
// Camp Activity — Meditate
// Target: Yourself
// Requires: Monk or Invoker
// Effect: Once before the next rest, when you spend MP, you may reduce that cost
//         by 30 (minimum 0). Using it lives in camp-buffs.js: a reaction on the
//         action card in a battle, a question for the healing menu and Rituals.
// ============================================================================
(() => {
  const CAMP      = globalThis.CampSystem ??= {};
  const MODULE_ID = "fabula-ultima-companion";
  const ICON      = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Skill%20Icon/Elsword/Aisha/MysticAlchemistSkill5.png";
  const REDUCTION = 30;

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

  Hooks.once("ready", () => {
    CAMP.ActivityRegistry?.register("meditate", {
      async execute(actor, _scene) {
        if (!actor) return;
        CAMP.Sound?.play(CAMP.SFX?.CAMP_START);
        const effectData = {
          name:        "Meditate",
          img:         ICON,
          description: `Once before the next rest, when you spend MP, you may reduce that cost by ${REDUCTION} (minimum 0).`,
          origin:      `Actor.${actor.id}`,
          disabled:    false,
          changes:     [],
          statuses:    ["permanent"],
          flags: {
            [MODULE_ID]: {
              campRestCharges:   1,
              meditateReduction: REDUCTION,
              reactionConfig:    globalThis.FUCompanion?.api?.campBuffs?.rules?.meditateReactionConfig(REDUCTION) ?? null,
            },
          },
        };
        const existing = actor.effects.find(e => e.flags?.[MODULE_ID]?.meditateReduction != null);
        if (existing) await existing.update(effectData);
        else await actor.createEmbeddedDocuments("ActiveEffect", [effectData]);
        await _postChat(ICON, `${actor.name} — Meditate`, [effectData.description]);
        await new Promise(r => setTimeout(r, 1500));
      },
    });
  });
})();
