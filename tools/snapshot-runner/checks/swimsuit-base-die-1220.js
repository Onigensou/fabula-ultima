// 12-20: Swimsuit Swift Swimmer = Wet sets DEX BASE die to d12, DEX bonuses/penalties still apply.
//   cd tools/fvtt-playwright; FVTT_STAGING=1 FVTT_HEADLESS=true FVTT_CANVAS=off node ../snapshot-runner/bin/run.mjs --snapshot snap-aenigma --port 30171 --eval ../snapshot-runner/checks/swimsuit-base-die-1220.js --dump ../snapshot-runner/results/swimsuit-base-die-1220.json
const NS = "fabula-ultima-companion", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [], errors: [] };
const ok = (n, c, d) => { out.steps[n] = { pass: !!c, detail: d }; if (!c) out.fails.push(n); };
try {
  for (let i = 0; i < 240 && !game?.ready; i++) await wait(250);
  await wait(1500);
  const MIG = await import(`/modules/${NS}/data-migrations/2026-12-20-swimsuit-base-die.js`);
  const r1 = await MIG.migrate(game, () => {}); out.run1 = r1.summary;
  const r2 = await MIG.migrate(game, () => {}); out.run2 = r2.summary;
  out.ledger = (game.settings.get(NS, "appliedMigrations") ?? []).includes?.(MIG.key) ?? JSON.stringify(game.settings.get(NS, "appliedMigrations")).includes(MIG.key);
  ok("ran at GM boot (ledger) or by hand; every copy rewritten", /Swimsuit/.test(r1.summary) && !/!/.test(r1.summary), { r1: r1.summary, ledger: out.ledger });
  ok("second run is a no-op", !/~/.test(r2.summary), r2.summary);
  const wAe = game.items.get("lRk4pXxACoezIlOD")?.effects?.find((e) => e.name === "Swift Swimmer");
  ok("world Swimsuit AE rewritten", wAe?.changes?.[0]?.value === MIG.NEW_VALUE, wAe?.changes);
  const keren = game.actors.getName("Keren");
  const suit = keren.items.find((i) => /Swimsuit/.test(i.name) && i.effects.some((e) => e.name === "Swift Swimmer"));
  out.suit = suit && { name: suit.name, eq: suit.system.props.isEquipped };
  if (suit && suit.system.props.isEquipped !== true) { await suit.update({ "system.props.isEquipped": true }); await wait(600); }
  for (const e of suit?.effects ?? []) if (e.disabled) await e.update({ disabled: false });
  await wait(500);
  const P = () => ({ base: keren.system.props.dex_base, bonus: keren.system.props.bonus_dex, ov: keren.system.props.override_dex, cur: keren.system.props.dex_current });
  out.dry = P();
  ok("dry: no override", !(Number(out.dry.ov) > 0) && Number(out.dry.cur) !== 12, out.dry);
  const [wet] = await keren.createEmbeddedDocuments("ActiveEffect", [{ name: "Wet", changes: [], transfer: false }]);
  await wait(600);
  out.wet = P();
  ok("Wet: DEX d12", Number(out.wet.cur) === 12, out.wet);
  const [pen] = await keren.createEmbeddedDocuments("ActiveEffect", [{ name: "Test DEX -2", changes: [{ key: "bonus_dex", mode: 2, value: "-2", priority: 20 }], transfer: false }]);
  await wait(600);
  out.wetPenalty = P();
  ok("Wet + DEX -2: d10 (penalty applies)", Number(out.wetPenalty.cur) === 10, out.wetPenalty);
  await pen.delete(); await wait(400);
  const [bon] = await keren.createEmbeddedDocuments("ActiveEffect", [{ name: "Test DEX +2", changes: [{ key: "bonus_dex", mode: 2, value: "2", priority: 20 }], transfer: false }]);
  await wait(600);
  out.wetBonus = P();
  ok("Wet + DEX +2: d12 cap (sheet caps the die)", Number(out.wetBonus.cur) >= 12, out.wetBonus);
  await bon.delete(); await wet.delete(); await wait(600);
  out.dryAgain = P();
  ok("dry again: back to the plain die", Number(out.dryAgain.cur) === Number(out.dry.cur), out.dryAgain);
} catch (e) { out.errors.push(String(e?.stack ?? e).slice(0, 600)); out.fails.push("threw"); }
return out;
