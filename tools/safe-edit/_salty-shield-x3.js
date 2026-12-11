// Salty eat-once Shield x3 (user 12-11, plan of 12-07): 10/20/30 (Dark 40) -> 30/60/90 (Dark 120).
// The 3-tier dish model is unchanged. Party PCs holding the old Fortress Roast Shield 30 -> 90.
// Updates each dish's flag + description + its AE description (only the number changes).
// Refuses to write if a current value is not the expected old one (idempotent: already-new = skip).
// Usage: node _salty-shield-x3.js [--dry]
const { safeEdit, getDoc } = require("./lib");
const { assertGameClosed } = require("./lib/lock");

const DRY = process.argv.includes("--dry");
const MOD = "fabula-ultima-companion";
const DISHES = [
  { id: "KlYnR1HMsffA4h45", ae: "er4TF30sueHSjolO", from: 10, to: 30 },  // Salt-Cured Camp Bread
  { id: "yB7IA4xUxtF69kaq", ae: null,               from: 20, to: 60 },  // Smoked Cutlet
  { id: "jAooP1bMhGYfaXJ0", ae: "u8JJv8OljOjMp6dB", from: 30, to: 90 },  // Fortress Roast
  { id: "CkV2DarkSalty000", ae: "CkV2AeDkSalty000", from: 40, to: 120 }, // Abyssal Crab Roast (Dark)
];
const ACTORS = ["dafTLBUscCDNgq8H", "gdJZ1L1kv5mjTTMr", "uJFaNQCSvwwsr2AW", "Z4CFy505cD3nzl1W"]; // Hina Keren Blanche Zarg

const swap = (html, from, to) => {
  const a = `<strong>${from} Shield</strong>`, b = `<strong>${to} Shield</strong>`;
  if (html.includes(b) && !html.includes(a)) return null;            // already done
  if (html.split(a).length !== 2) throw new Error(`expected exactly one "${a}" in: ${html}`);
  return html.replace(a, b);
};

(async () => {
  assertGameClosed();
  for (const d of DISHES) {
    const item = await getDoc(`Item.${d.id}`);
    const cur = item.flags?.[MOD]?.cookingDish?.instant?.shield;
    const patch = {};
    if (cur === d.from) patch[`flags.${MOD}.cookingDish.instant.shield`] = d.to;
    else if (cur !== d.to) throw new Error(`${item.name}: shield ${cur}, expected ${d.from}`);
    const desc = swap(item.system.props.description, d.from, d.to);
    if (desc) patch["system.props.description"] = desc;
    console.log(item.name, JSON.stringify(patch));
    if (!DRY && Object.keys(patch).length) await safeEdit({ uuid: `Item.${d.id}`, patch, note: `salty shield x3: ${item.name} ${d.from}->${d.to}` });
    if (d.ae) {
      const ae = await getDoc(`Item.${d.id}.ActiveEffect.${d.ae}`);
      const aeDesc = swap(ae.description, d.from, d.to);
      console.log("  AE", ae.name, aeDesc ? "update" : "already");
      if (!DRY && aeDesc) await safeEdit({ uuid: `Item.${d.id}.ActiveEffect.${d.ae}`, patch: { description: aeDesc }, note: `salty shield x3: ${ae.name} AE text` });
    }
  }
  for (const id of ACTORS) {
    const a = await getDoc(`Actor.${id}`);
    const sv = a.system.props.shield_value;
    console.log(a.name, "shield", JSON.stringify(sv));
    if (Number(sv) === 90) continue;
    if (Number(sv) !== 30) throw new Error(`${a.name}: shield ${sv}, expected 30`);
    if (!DRY) await safeEdit({ uuid: `Actor.${id}`, patch: { "system.props.shield_value": typeof sv === "string" ? "90" : 90 }, note: `salty shield x3: ${a.name} 30->90` });
  }
  console.log(DRY ? "dry run, nothing written" : "done");
})().catch(e => { console.error(e.message); process.exit(1); });
