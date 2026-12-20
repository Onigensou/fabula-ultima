// Shop tabs: fishing rods sit under Tackle, every other key item (Skeletal
// Key) under Key Items (12-19 bug: the Skeletal Key showed as Tackle). Runner only:
//   FVTT_HEADLESS=true FVTT_CANVAS=off node bin/run.mjs --snapshot snap-a4-rest --port 30151 --eval checks/shop-key-tab.js --dump results/shop-key-tab.json
const HAKO = "srAH3OHOoK0tvFih";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };

const { ShopWindowApp } = await import("/modules/fabula-ultima-companion/scripts/shop-system/shopWindow-app.js");
const hako = game.actors.get(HAKO);
const keyItems = hako.items.filter((i) => String(i.system?.props?.item_type ?? "").toLowerCase() === "key");
out.keyItems = keyItems.map((i) => [i.name, ShopWindowApp._shopCategory(i)]);
const skel = keyItems.find((i) => i.name === "Skeletal Key");
const rod = keyItems.find((i) => /Rod$/.test(i.name));
ok("Skeletal Key → key", skel && ShopWindowApp._shopCategory(skel) === "key");
ok("rod → tackle", rod && ShopWindowApp._shopCategory(rod) === "tackle");

await ShopWindowApp.open(hako.uuid, { spectate: true });
await wait(1500);
const root = document.querySelector(".fu-shop-tabs")?.closest(".app, .window-app, dialog, body") ?? document;
const tab = (k) => root.querySelector(`.fu-shop-tab[data-tab="${k}"]`);
ok("Tackle tab shown", !!tab("tackle"), tab("tackle")?.title);
ok("Key Items tab shown", tab("key")?.title === "Key Items", tab("key")?.title);
const keyPanel = root.querySelector('.fu-shop-panel[data-panel="key"]')?.textContent ?? "";
const tacklePanel = root.querySelector('.fu-shop-panel[data-panel="tackle"]')?.textContent ?? "";
ok("Skeletal Key in Key Items panel", /Skeletal Key/.test(keyPanel) && !/Skeletal Key/.test(tacklePanel));
ok("rod in Tackle panel", !!rod && tacklePanel.includes(rod.name) && !keyPanel.includes(rod.name));

out.pass = out.fails.length === 0;
return out;
