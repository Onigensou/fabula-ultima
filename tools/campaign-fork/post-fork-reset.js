// post-fork-reset — run ONCE in the new world, game OPEN, as GM (page.evaluate / console).
// Turns the copied party database actor into a fresh, empty party for the new campaign.
// Uses Foundry's document API (embedded items, CSB tables), never raw LevelDB writes.
//
//   await (async (opts) => { <this file's body> })({ newName: "Mistilteinn Party", gameName: "Mystery of Mistilteinn" })
//
// Refuses to run in the source world (guard on game.world.id).
async function postForkReset({ partyId = "t6E3CQ0pGxwLgXrn", newName, gameName, sourceWorld = "fabula-ultima-2", dryRun = false } = {}) {
  if (!game.user.isGM) throw new Error("GM only");
  if (game.world.id === sourceWorld) throw new Error(`refusing: this is the source world ${sourceWorld}`);
  const party = game.actors.get(partyId);
  if (!party) throw new Error(`party actor ${partyId} not found`);
  const P = party.system?.props ?? {};
  const report = { world: game.world.id, party: party.name, itemsDeleted: 0, tablesCleared: [], propsReset: 0, flagsCleared: [] };

  // 1) Stash: every embedded item.
  const itemIds = party.items.map((i) => i.id);
  report.itemsDeleted = itemIds.length;

  // 2) CSB tables / item lists: delete every row key (an update MERGES objects, so {} alone would keep them).
  const TABLES = ["consumable_list", "inventory_list", "itemContainer2", "itemContainer3", "itemContainer4", "key_list",
    "material_list", "recipe_list", "weapon_list", "victory_image_table", "guest_table", "global_switch_table", "global_variable_table"];
  const upd = { name: newName ?? party.name };
  for (const t of TABLES) {
    const v = P[t];
    if (v && typeof v === "object") { for (const k of Object.keys(v)) upd[`system.props.${t}.-=${k}`] = null; report.tablesCleared.push(`${t}(${Object.keys(v).length})`); }
  }

  // 3) Scalars: campaign name, members (active + bench + away), money, progress counters.
  const set = (k, v) => { if (k in P) { upd[`system.props.${k}`] = v; report.propsReset++; } };
  set("game_name", gameName ?? P.game_name);
  for (let i = 1; i <= 6; i++) {
    for (const f of ["id", "name", "sprite", "member"]) { set(`member_${f}_${i}`, ""); set(`bench_${f}_${i}`, ""); }
    for (const f of ["currenthp", "currentmp", "currentip", "currentzp", "maxhp", "maxmp", "maxip", "exp", "level", "zenit"]) { set(`member_${f}_${i}`, 0); set(`bench_${f}_${i}`, 0); }
    set(`party_member_${i}`, "");
  }
  for (let i = 1; i <= 4; i++) { set(`away_id_${i}`, ""); set(`away_name_${i}`, ""); }
  set("total_zenit", 0); set("zenit", 0); set("gacha_pity", "0"); set("fishing_exp", "0"); set("current_dungeon", "");
  set("random_battle_percentage", P.minimum_encounter_percenter ?? "25");
  for (const k of Object.keys(P)) if (/^fish_.*_check$/.test(k)) set(k, false);

  // 4) Module flags that record play history (the rest are engine knobs and stay).
  const F = party.flags?.["fabula-ultima-companion"] ?? {};
  for (const f of ["gacha", "skillCheckLog", "battleGrade", "eventState", "travelDay", "movementControlState"]) {
    if (f in F) { upd[`flags.fabula-ultima-companion.-=${f}`] = null; report.flagsCleared.push(f); }
  }

  if (dryRun) return { ...report, dryRun: true, updateKeys: Object.keys(upd).length };
  if (itemIds.length) await party.deleteEmbeddedDocuments("Item", itemIds);
  await party.update(upd);
  const after = game.actors.get(partyId);
  report.after = { name: after.name, items: after.items.size, game_name: after.system?.props?.game_name, member_name_1: after.system?.props?.member_name_1, guest_table: Object.keys(after.system?.props?.guest_table ?? {}).length };
  return report;
}
