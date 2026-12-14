// TFA Pilot proof shots (1920x1080, sidebar collapsed): docked panel out / drive / heart / flex, Garage, first-visit frame pick.
//   cd Data/tools/fvtt-playwright && FVTT_HEADLESS=true node ../snapshot-runner/bin/run.mjs --snapshot snap-tfapilot --port 30371 \
//     --code feat/tfa-pilot --canvas low --viewport 1920x1080 --eval <this file> --dump out.json   → snap-tfapilot/shots/pilot-*.png
const NS = "fabula-ultima-companion"; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 240 && !FUCompanion.api.pilot; i++) await wait(250);
const P = FUCompanion.api.pilot; const k = game.actors.find((a) => a.name === "Keren" && a.hasPlayerOwner);
try { ui.sidebar?.collapse?.(); } catch { /* */ }
const out = { shots: [] }; const shot = async (n) => { await wait(700); out.shots.push(await window.__runnerShot?.(`pilot-${n}`)); };
for (const s of ["Personal Vehicle", "Heart in the Engine", "Flexible Configuration", "Compression Tech"]) if (!k.items.getName(s)) {
  const d = game.items.find((i) => i.name === s && i.type === "equippableItem").toObject(); delete d._id; await k.createEmbeddedDocuments("Item", [d]); }
await k.update({ "system.props.current_mp": k.system.props.max_mp });
await P.save(k, { frame: "mecha", name: "Ironclad", skin: 1, owned: ["machinegun", "standard", "counterstrike", "claymore", "targeting"], en: ["machinegun", "standard", "counterstrike"], hands: { main: "machinegun", off: null } });
await P.showTurnPanel(k.id); await shot("out");
await P.board(k); await P.showTurnPanel(k.id); await shot("drive");
const pp = P.openPanelPick({ mode: "heart", actorId: k.id, heartSL: 1, steedFree: false, mp: 50, canPurge: false }); await shot("heart");
document.querySelector('#fu-pilot-root [data-pvz="heart-skip"]')?.click(); await pp; await wait(500);
const pf = P.openPanelPick({ mode: "flex", actorId: k.id, flexSL: 1, label: "Flexible Configuration" }); await shot("flex");
document.querySelector('#fu-pilot-root [data-pvz="flex-cancel"]')?.click(); await pf; await wait(500);
await P.leave(k);
document.getElementById("fu-pilot-root")?.remove();
await FUCompanion.api.partyMenu.open({ view: "class", actorId: k.id }); await wait(800); await shot("garage");
await FUCompanion.api.partyMenu.close?.(); await k.update({ [`flags.${NS}.-=pilot`]: null }); await wait(300);
await FUCompanion.api.partyMenu.open({ view: "class", actorId: k.id }); await wait(800); await shot("frames");
await FUCompanion.api.partyMenu.close?.();
return out;
