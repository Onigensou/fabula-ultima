// Gourmet wave 1 — the Pantry gauge on the real Director HUD (plate + party card ring). GPU window, 1920x1080.
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { shots: [], notes: [] };
const shot = async (n) => { try { out.shots.push(await window.__runnerShot(`gourmet-${n}`)); } catch (e) { out.notes.push(`shot ${n}: ${e?.message ?? e}`); } };
try {
for (let i = 0; i < 240 && !FUCompanion.api.experimental?.sim?.mode; i++) await wait(250);
await wait(2500);
ui.sidebar?.collapse?.();
const G = FUCompanion.api.gourmet;
const cook = game.actors.getName("Blanche"), ally = game.actors.getName("Zarg");
for (const id of ["0Vih9E0FXoykGEf7", "NdYvkBHuy2fJRp0K"]) {
  const m = game.items.get(id);
  if (m && !cook.items.getName(m.name)) { const d = m.toObject(); delete d._id; await cook.createEmbeddedDocuments("Item", [d]); }
}
await wait(800);
await cook.update({ [`flags.${NS}.gourmet`]: G.rules.normalize({ started: true, pantry: { bitter: 3, salty: 1, sour: 2, sweet: 5, umami: 0, pick: 1 } }) });
// A character the GM user "plays", so the GM sees the plate too.
await game.user.update({ character: cook.id }).catch(() => {});
const hud = await import(`/modules/${NS}/scripts/battle-director/director-player-hud.js`);
const tok = (a) => canvas.scene.tokens.find((t) => t.actor?.id === a.id) ?? null;
await hud.buildDirectorHud([{ actor: cook, token: tok(cook) }, { actor: ally, token: tok(ally) }], canvas.scene);
await wait(2500);
out.plate = !!document.querySelector(".fu-gg");
out.ring = !!document.querySelector(".fu-gg-ring");
out.html = (document.querySelector(".fu-gg")?.outerHTML ?? document.querySelector(".fu-gg-ring")?.outerHTML ?? "").slice(0, 400);
await shot("8-hud");
// a Pantry change pops the jar
await cook.update({ [`flags.${NS}.gourmet.pantry.umami`]: 2 });
await wait(250);
await shot("9-hud-pop");
out.pop = !!document.querySelector(".fu-gg-jar.pop");
} catch (e) { out.fatal = String(e?.stack ?? e).slice(0, 1500); }
return out;
