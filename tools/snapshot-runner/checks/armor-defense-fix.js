// 2026-12-07-armor-defense-effects: the four items carry their DEF / M.DEF effects (world + owned copies).
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
for (let i = 0; i < 240 && !(game.items.get("SageDstGevurah01")?.effects?.find((e) => e.name === "Armor MDEF")); i++) await wait(250);
const want = { SageDstGevurah01: ["Armor DEF", "Armor MDEF"], FeyWndRobe000001: ["Armor DEF", "Armor MDEF"], AA4Q5zF1fnkriTFk: ["Armor DEF", "Armor MDEF"], sHMfimeSyKQcj8bM: ["DEF UP", "MDEF UP"] };
for (const [id, names] of Object.entries(want)) {
  const it = game.items.get(id);
  const have = it?.effects?.map((e) => e.name) ?? [];
  ok(`${it?.name ?? id}: ${names.join(" + ")}`, names.every((n) => have.filter((x) => x === n).length === 1), have);
  const copies = game.actors.contents.flatMap((a) => a.items.filter((i) => i.name === it?.name).map((i) => `${a.name}:${i.effects.map((e) => e.name).join("/")}`));
  ok(`${it?.name ?? id}: owned copies fixed`, copies.every((c) => names.every((n) => c.includes(n))), copies);
}
return out;
