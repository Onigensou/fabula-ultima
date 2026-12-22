// post-fork-reset — run ONCE in the new world, game OPEN, as GM (page.evaluate / console).
// Gives the new campaign its OWN party database actor:
//   1) a fresh party actor built from the copied one's structure (same CSB template, same engine
//      option_* knobs), with no items, money, members, story switches or play-history flags;
//   2) optional placeholder member(s), so party-based systems have someone to read during groundwork;
//   3) the "Current Game" actor pointed at the new party (props.game_id + movementControlState);
//   4) the copied source-campaign party actor deleted (unless keepOld).
// Uses Foundry's document API only, never raw LevelDB writes. Refuses to run in the source world.
//
//   await (async (opts) => { <this file's body>; return postForkReset(opts); })({ newName: "...", gameName: "...", members: ["<actorId>"] })
async function postForkReset({ partyId = "t6E3CQ0pGxwLgXrn", currentGameId = "DMpK5Bi119jIrCFZ", newName, gameName,
  members = [], keepOld = false, sourceWorld = "fabula-ultima-2", dryRun = false } = {}) {
  if (!game.user.isGM) throw new Error("GM only");
  if (game.world.id === sourceWorld) throw new Error(`refusing: this is the source world ${sourceWorld}`);
  const old = game.actors.get(partyId);
  if (!old) throw new Error(`party actor ${partyId} not found`);
  const cg = game.actors.get(currentGameId);
  if (!cg) throw new Error(`Current Game actor ${currentGameId} not found`);
  const memberActors = members.map((id) => { const a = game.actors.get(id); if (!a) throw new Error(`placeholder member ${id} not found`); return a; });
  const report = { world: game.world.id, from: old.name, newName, tablesCleared: [], propsReset: 0, flagsCleared: [], members: memberActors.map((a) => a.name) };

  // 1) Fresh copy of the structure. toObject() gives plain data; we clear it before it is ever created.
  const data = old.toObject();
  delete data._id; data.items = []; data.effects = [];
  data.name = newName ?? old.name;
  if (data.prototypeToken) data.prototypeToken.name = data.name;
  const P = data.system?.props ?? {};
  const TABLES = ["consumable_list", "inventory_list", "itemContainer2", "itemContainer3", "itemContainer4", "key_list",
    "material_list", "recipe_list", "weapon_list", "victory_image_table", "guest_table", "global_switch_table", "global_variable_table"];
  for (const t of TABLES) if (P[t] && typeof P[t] === "object") { report.tablesCleared.push(`${t}(${Object.keys(P[t]).length})`); P[t] = {}; }
  const set = (k, v) => { if (k in P) { P[k] = v; report.propsReset++; } };
  set("name", data.name);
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
  // 2) Placeholder members (slot 1..n). Party sync fills HP/MP/level from the actor itself.
  memberActors.forEach((a, i) => { const n = i + 1; set(`member_id_${n}`, `Actor.${a.id}`); set(`member_name_${n}`, a.name); });
  const F = data.flags?.["fabula-ultima-companion"] ?? {};
  for (const f of ["gacha", "skillCheckLog", "battleGrade", "eventState", "travelDay", "movementControlState"]) if (f in F) { delete F[f]; report.flagsCleared.push(f); }
  if (data.flags?.theatre) { delete data.flags.theatre; report.flagsCleared.push("theatre"); }

  if (dryRun) return { ...report, dryRun: true };
  const party = await Actor.create(data, { keepId: false });

  // 3) Point the Current Game actor at the new party.
  const mcs = foundry.utils.duplicate(cg.flags?.["fabula-ultima-companion"]?.movementControlState ?? {});
  Object.assign(mcs, { partyActorId: party.id, partyActorUuid: party.uuid, partyActorName: party.name, currentControllerUserId: null, currentControllerUserName: null });
  await cg.update({ "system.props.game_id": `Actor.${party.id}`, "flags.fabula-ultima-companion.movementControlState": mcs });

  // 4) The copied source-campaign party goes.
  if (!keepOld) await old.delete();

  const after = game.actors.get(party.id);
  report.after = { id: party.id, name: after.name, items: after.items.size, game_name: after.system?.props?.game_name,
    member_name_1: after.system?.props?.member_name_1, member_id_1: after.system?.props?.member_id_1,
    currentGamePointsTo: game.actors.get(currentGameId)?.system?.props?.game_id, oldStillThere: !!game.actors.get(partyId) };
  return report;
}
