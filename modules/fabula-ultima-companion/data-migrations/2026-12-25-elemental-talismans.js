/**
 * Migration: 2026-12-25-elemental-talismans  (8-piece accessory cycle, one per element)
 * ---------------------------------------------------------------------------
 * Designed with the user 2026-12-25 (proposal page "Elemental Talismans proposal").
 * A simple early-game accessory for builds that lean on one element:
 *
 *   <Element> Talisman   Uncommon  1000z   "You deal 10% more <Element> damage."
 *   Elements: Fire, Ice, Air, Earth, Bolt, Light, Dark, Poison (Physical left out).
 *
 * Mechanics: one equip-linked transfer AE per item, ADD on the attacker's Damage %
 * family key `damage_outgoing_percentage_<element>` (shared/stat-rules.js rule 2,
 * folded by BD before DR / crit / efficiency / affinity). Copies STACK by design
 * (user 12-25: 10% + stacking over 15% unique): two Fire Talismans = +20%.
 *
 * Loot (user 12-25): roulette only, no shop. Every RollTable named "<…> - Accessory"
 * that has rows: existing rows' weights ×2 (their odds against each other unchanged),
 * each Talisman weight 1, then normalize (ranges + formula 1d<total>). The cycle as a
 * whole then drops like 4 ordinary accessories. Empty placeholder tables (Overworld)
 * are skipped. Matched by name, so it covers every world that loads the module
 * (no campaign tag: items are shared across games).
 *
 * Icons: Ys dreamcatcher pendants (Item Icon/Accessories/Ys/); Dark + Poison are
 * recolours uploaded 12-25 as Talisman_Dark.webp / Talisman_Poison.webp.
 *
 * SEED-ONLY: fixed item ids, rows deduped by documentId, tables flagged once doubled.
 * Re-running creates nothing twice and never doubles a table twice.
 */

export const key = "2026-12-25-elemental-talismans";
export const description = "Elemental Talismans: 8 Uncommon accessories (+10% damage of one element, stacking) + rows in every '- Accessory' roulette table.";

const M = "fabula-ultima-companion";
const FLAG = "elementalTalismans";
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const YS = `${FORGE}Item%20Icon/Accessories/Ys/`;
const DONOR = "6fN45LX3i4bmqIFY";          // Mage Hat (plain accessory)
const FOLDER = "6mmwacB3WSm0f9bN";         // Accessories (Uncommon)
const PRICE = 1000;
const PCT = 10;

// Styled element link, house markup (harvested from Bolt/Fire/Ice/Air/Light item text;
// Dark/Earth/Poison had no glowing snippet yet, so their glow uses the damage-number colour).
const LINK_STYLE = (glow) => `box-sizing: border-box; user-select: text; scrollbar-width: thin; scrollbar-color: rgb(93, 20, 43) rgba(0, 0, 0, 0); cursor: pointer; --content-link-background: rgba(0, 0, 0, 0.1); background-image: none !important; background-position: initial !important; background-size: initial !important; background-repeat: initial !important; background-attachment: initial !important; background-origin: initial !important; background-clip: initial !important; background-color: rgb(102, 102, 102); padding: 0px !important; border: none !important; border-radius: 2px; white-space: nowrap; word-break: break-all; color: inherit; font-weight: bold; text-decoration: underline; display: inline-flex; align-items: center; position: relative; top: 2px; text-shadow: rgb(${glow}) 0px 0px 4px; font-family: Signika, sans-serif; font-size: 14px; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px;`;
const link = (id, name, glow) =>
  `<span style="text-decoration: underline;"><span style="font-family: Signika, sans-serif"><a class="content-link" draggable="true" data-link="" data-uuid="Item.${id}" data-id="${id}" data-type="Item" data-tooltip="Equippable Item Item" aria-describedby="tooltip" style="${LINK_STYLE(glow)}"><strong><span style="text-decoration: underline;">${name}</span></strong></a></span></span>`;

const ITEMS = [
  { el: "fire",   name: "Fire",   id: "ElemTalismFire01", ae: "ElTalFireDmgAE01", elItem: "0sFCVCoM6FRrQP2f", glow: "255, 174, 0",
    img: `${YS}Pyrios_Stone.webp`,       flavor: "A coal-red stone bound in sinew. It stays warm long after the campfire dies." },
  { el: "ice",    name: "Ice",    id: "ElemTalismIce001", ae: "ElTalIceDmgAE001", elItem: "Osq3NN3QCtiW7otU", glow: "166, 227, 255",
    img: `${YS}Fenrir_Stone.webp`,       flavor: "Frost forms on its feathers even in summer." },
  { el: "air",    name: "Air",    id: "ElemTalismAir001", ae: "ElTalAirDmgAE001", elItem: "imkMQLnCLaFbaS6Y", glow: "168, 255, 187",
    img: `${YS}Snake_Stone.webp`,        flavor: "The feathers stir when no wind blows." },
  { el: "earth",  name: "Earth",  id: "ElemTalismEarth1", ae: "ElTalEarthDmgAE1", elItem: "ZyOMe6IkUTlBzfjw", glow: "181, 121, 63",
    img: `${YS}Lightning_Stone.webp`,    flavor: "An amber bead from deep in a quarry. It still smells faintly of rain on stone." },
  { el: "bolt",   name: "Bolt",   id: "ElemTalismBolt01", ae: "ElTalBoltDmgAE01", elItem: "5XAuMMbDPlLzhJLw", glow: "215, 169, 255",
    img: `${YS}Ys9-Barghest_Stone.webp`, flavor: "The hoop crackles at a touch. Its owners learn to stop flinching." },
  { el: "light",  name: "Light",  id: "ElemTalismLight1", ae: "ElTalLightDmgAE1", elItem: "IQaK3IzvfFp4I1xB", glow: "202, 189, 154",
    img: `${YS}Ys9-Apis_Stone.webp`,     flavor: "The pale gem catches light that isn't there." },
  { el: "dark",   name: "Dark",   id: "ElemTalismDark01", ae: "ElTalDarkDmgAE01", elItem: "vKU8UYT6DBhgOjtE", glow: "140, 108, 255",
    img: `${YS}Talisman_Dark.webp`,      flavor: "It hangs a little heavier after sundown." },
  { el: "poison", name: "Poison", id: "ElemTalismPoisn1", ae: "ElTalPoisnDmgAE1", elItem: "tDcCWc67Ary9nVxe", glow: "63, 174, 108",
    img: `${YS}Talisman_Poison.webp`,    flavor: "Its feathers are dyed with something nobody should touch bare-handed." },
];
export const TALISMAN_IDS = ITEMS.map((i) => i.id);

const pctAe = (it) => ({
  _id: it.ae, name: `${it.name} Damage +${PCT}%`, img: it.img, transfer: true, disabled: false, statuses: [], type: "base",
  system: {}, sort: 0, tint: "#ffffff", description: "", duration: {}, origin: null,
  changes: [{ key: `damage_outgoing_percentage_${it.el}`, mode: 2, priority: null, value: `\${isEquipped ? ${PCT} : 0}$` }],
  flags: { [M]: { [FLAG]: "ae" } },
});

const STRIP_PROPS = { item_skill_passive: {}, item_skill_active: {}, related_item_list: {}, item_activeEffect: "" };
function buildItem(it) {
  const donor = game.items.get(DONOR);
  if (!donor) throw new Error(`donor ${DONOR} missing`);
  const d = donor.toObject();
  const name = `${it.name} Talisman`;
  d._id = it.id; d.name = name; d.img = it.img; d.folder = game.folders.get(FOLDER) ? FOLDER : null;
  d.effects = [pctAe(it)];
  d.system.container = null; d.system.uniqueId = it.id;
  d.system.props = {
    ...d.system.props, ...STRIP_PROPS,
    name, id: it.id, uuid: `Item.${it.id}`, img: it.img,
    item_type: "accessory", item_rarity: "Uncommon", item_cost: String(PRICE),
    isEquipped: false, isSet: false, set_name: "", set_description: "",
    item_def_bonus: "0", item_mdef_bonus: "0",
    description: `<ul><li><p>You deal ${PCT}% more ${link(it.elItem, it.name, it.glow)} damage.</p></li></ul>`,
    flavor_text: `<p><em>${it.flavor}</em></p>`,
  };
  d.flags = { "custom-system-builder": d.flags?.["custom-system-builder"] ?? {}, [M]: { [FLAG]: "created" } };
  delete d._stats; delete d.sort; delete d.ownership;
  return d;
}

async function createItems(out) {
  for (const it of ITEMS) {
    if (!/^[A-Za-z0-9]{16}$/.test(it.id) || !/^[A-Za-z0-9]{16}$/.test(it.ae)) throw new Error(`bad id ${it.id}/${it.ae}`);
    if (game.items.get(it.id)) { out.push(`= ${it.name} Talisman`); continue; }
    await Item.createDocuments([buildItem(it)], { keepId: true });
    out.push(`+ ${it.name} Talisman`);
  }
}

// Old rows ×2 once (table flag), add missing Talismans at weight 1, normalize.
async function addToTable(t, out) {
  const ids = new Set(TALISMAN_IDS);
  const doubled = t.getFlag(M, FLAG) === "doubled";
  if (!doubled) {
    const ups = t.results.filter((r) => !ids.has(r.documentId))
      .map((r) => ({ _id: r.id, weight: Math.max(1, Number(r.weight) || 1) * 2 }));
    if (ups.length) await t.updateEmbeddedDocuments("TableResult", ups);
    await t.setFlag(M, FLAG, "doubled");   // right away: a later failure must never double twice
  }
  const have = new Set(t.results.map((r) => r.documentId));
  const rows = [];
  for (const id of TALISMAN_IDS) {
    if (have.has(id)) continue;
    const it = game.items.get(id);
    if (!it) continue;
    rows.push({ type: "document", documentCollection: "Item", documentId: id, text: it.name, img: it.img, weight: 1, range: [1, 1], drawn: false });
  }
  if (rows.length) await t.createEmbeddedDocuments("TableResult", rows);
  if (!doubled || rows.length) await t.normalize();
  out.push(!doubled || rows.length ? `~ ${t.name} +${rows.length} (${t.formula})` : `= ${t.name}`);
}

export async function migrate(game, log = () => {}) {
  const out = [];
  await createItems(out);
  const tables = game.tables.filter((t) => / - Accessory$/.test(t.name) && t.results.size > 0);
  for (const t of tables) await addToTable(t, out);
  if (!tables.length) out.push("! no '- Accessory' tables with rows");
  for (const l of out) log(l);
  return { applied: true, summary: out.join(" | ") };
}
