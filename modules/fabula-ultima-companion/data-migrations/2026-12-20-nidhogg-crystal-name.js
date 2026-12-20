/**
 * Data migration — Nidhogg's soul crystal gets its own name (todo 12-19 #22).
 * ---------------------------------------------------------------------------
 * The Nidhogg fight has two enemies: the Dragon King (Actor.UfL16aNJqFM6Zw55,
 * "🌟 Nidhogg, Dragon King") and his soul crystal (Actor.nR6asin3do1U1eLj),
 * which was also called plain "Nidhogg". Study is per creature and stays
 * separate (user decision 12-20), so the crystal is renamed to say it is a
 * second target of its own: "Nidhogg's Soul Crystal" (its Study text: "the red
 * crystal ... that holds the king of dragons' soul. Nidhogg's true body").
 *
 * Every engine reference to the crystal is by id (the Dragon King's
 * bossCycle.core, the Start Battle row's enemies list names only the Dragon
 * King, by id), so nothing resolves it by name. Renamed here:
 *   1. the world actor: name, system.props.name, prototypeToken.name;
 *   2. any placed token of it still carrying the old name (keepName flag too);
 *   3. its Monster Encyclopedia page (flag actorUuid), name and, when the
 *      encyclopedia API is up, the rendered page text.
 * Idempotent: each part checks the current value. Missing docs are skipped.
 * Foundry V12.
 */

export const key = "2026-12-20-nidhogg-crystal-name";
export const description = "Nidhogg's soul crystal (Actor.nR6asin3do1U1eLj) renamed 'Nidhogg' -> \"Nidhogg's Soul Crystal\" (actor, prototype, placed tokens, encyclopedia page).";

const M = "fabula-ultima-companion";
const ACTOR_ID = "nR6asin3do1U1eLj";
const OLD = "Nidhogg";
export const NEW_NAME = "Nidhogg's Soul Crystal";

export async function migrate(game, log = () => {}) {
  const out = [];
  const actor = game.actors.get(ACTOR_ID);
  if (!actor) {
    log(`skip: actor ${ACTOR_ID} not in this world`);
    return { applied: true, summary: "crystal actor not present: nothing to do" };
  }

  // 1. the actor
  const upd = {};
  if (actor.name === OLD) upd.name = NEW_NAME;
  if (String(actor.system?.props?.name ?? "") === OLD) upd["system.props.name"] = NEW_NAME;
  if (String(actor.prototypeToken?.name ?? "") === OLD) upd["prototypeToken.name"] = NEW_NAME;
  if (Object.keys(upd).length) {
    await actor.update(upd);
    out.push(`actor: ${Object.keys(upd).join(", ")}`);
  }

  // 2. placed tokens of the crystal still named the old way
  for (const scene of game.scenes ?? []) {
    const ups = [];
    for (const td of scene.tokens ?? []) {
      if (td.actorId !== ACTOR_ID) continue;
      const u = { _id: td.id };
      if (td.name === OLD) u.name = NEW_NAME;
      if (td.flags?.[M]?.keepName === OLD) u[`flags.${M}.keepName`] = NEW_NAME;
      if (Object.keys(u).length > 1) ups.push(u);
    }
    if (ups.length) {
      await scene.updateEmbeddedDocuments("Token", ups);
      out.push(`tokens: ${ups.length} on ${scene.name}`);
    }
  }

  // 3. the encyclopedia page(s) about it
  const uuid = `Actor.${ACTOR_ID}`;
  const api = globalThis.FUCompanion?.api?.encyclopedia ?? null;
  for (const entry of game.journal ?? []) {
    for (const page of entry.pages ?? []) {
      const f = page.flags?.[M]?.encyclopedia;
      if (f?.actorUuid !== uuid) continue;
      const pu = {};
      if (page.name === OLD) pu.name = NEW_NAME;
      if (typeof api?.renderPage === "function" && (pu.name || String(page.text?.content ?? "").includes(`>${OLD}<`))) {
        try {
          pu["text.content"] = await api.renderPage(uuid, {
            bestResult: f.bestResult ?? 0, bestResultBy: f.bestResultBy ?? null, lastUpdated: f.lastUpdated ?? Date.now(),
          });
        } catch (e) { log(`page text not re-rendered (${e?.message ?? e}); the next Study refreshes it`); }
      }
      if (Object.keys(pu).length) {
        await page.update(pu);
        out.push(`encyclopedia page: ${Object.keys(pu).join(", ")}`);
      }
    }
  }

  if (!out.length) out.push("= crystal already renamed");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
