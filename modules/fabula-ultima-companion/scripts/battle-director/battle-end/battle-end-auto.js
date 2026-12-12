// The battle-end prompt's own defaults, without the dialog. A quiet ending that
// asks `battleEndStyle.skipPrompt` (the Dragon King's Ascension) goes straight
// through with these. Same values the prompt pre-fills: the detected outcome,
// the battle's return scene (context.return) else the source scene, and the
// quiet ending's unticked music + camera pan. No awards.
export function autoPromptResult(endCtx, scenes = globalThis.game?.scenes) {
  const has = (id) => !!id && (!scenes?.get || !!scenes.get(id));
  const returnSceneId = (has(endCtx?.returnTo?.sceneId) ? endCtx.returnTo.sceneId : null)
    ?? (has(endCtx?.sourceSceneId) ? endCtx.sourceSceneId : null)
    ?? "";
  const quiet = !!endCtx?.ending?.quiet;
  const outcome = endCtx?.outcome === "defeat" || endCtx?.outcome === "escaped" ? endCtx.outcome : "victory";
  const expByActorId = {}, zenitByActorId = {};
  for (const id of endCtx?.partyActorIds ?? []) { expByActorId[id] = 0; zenitByActorId[id] = 0; }
  return {
    ok: true,
    outcome,
    debug: false,
    returnSceneId,
    expByActorId,
    zenitByActorId,
    bgm: { name: outcome === "victory" ? "Victory Fanfare" : "Defeat Theme", playMusic: !quiet },
    fx:  { playAnimation: !quiet },
  };
}
