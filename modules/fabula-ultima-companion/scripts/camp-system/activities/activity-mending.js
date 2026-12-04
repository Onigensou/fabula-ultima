// ============================================================================
// Camp Activity — Mending
// Target: One ally
// Requires: Spiritist, Tailor, or Wayfarer
// Effect: The ally gains Shield equal to floor(level / 2). Shields do not stack:
//         the higher one stays.
// ============================================================================
(() => {
  const CAMP = globalThis.CampSystem ??= {};
  const ICON = "icons/svg/shield.svg";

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
    CAMP.ActivityRegistry?.register("mending", {
      async execute(actor, _scene) {
        if (!actor) return;
        CAMP.Sound?.play(CAMP.SFX?.CAMP_START);
        const allies = await _allies(actor);
        if (!allies.length) { ui.notifications?.warn("Mending: no other party members."); return; }
        const amountOf = (a) => Math.floor((parseInt(a.system?.props?.level) || 1) / 2);
        const id = await _pick(actor, {
          title: "Mending", subtitle: "Whose wounds do you tend?",
          options: allies.map(a => ({ primary: a.name, secondary: `Shield ${amountOf(a)}`, imageUrl: a.img, value: a.id })),
        });
        const target = game.actors?.get(id ?? "");
        if (!target) { ui.notifications?.warn(`${actor.name}: Mending ended without a target.`); return; }
        const amount = amountOf(target);
        const cur = parseInt(target.system?.props?.shield_value) || 0;
        if (amount > cur) await target.update({ "system.props.shield_value": amount });
        await _postChat(ICON, `${actor.name} — Mending`, [
          amount > cur ? `<strong>${target.name}</strong> gains <strong>${amount} Shield</strong>.`
                       : `<strong>${target.name}</strong> keeps their stronger Shield (${cur}).`,
        ]);
        await new Promise(r => setTimeout(r, 1500));
      },
    });
  });
})();
