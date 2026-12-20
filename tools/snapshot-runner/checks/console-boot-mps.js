// Console boot answers Monk's Player Settings "Data Sync" (V1 Dialog.wait) as Ignore.
// Needs a shim at modules/monks-player-settings/_a4-test.js (a frame from that module path).
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { steps: {}, fails: [] };
const ok = (name, cond, detail) => { out.steps[name] = { pass: !!cond, detail }; if (!cond) out.fails.push(name); };
const CB = FUCompanion.api.consoleBoot;
ok("booting window open", CB.booting());
await game.user.update({ "flags.monks-player-settings.save-id": 7 });
await game.user.update({ "flags.monks-player-settings.-=ignore-id": null });
const shim = await import("/modules/monks-player-settings/_a4-test.js");
const before = document.querySelectorAll(".dialog").length;
const res = await Promise.race([shim.callSync("Data Sync"), wait(3000).then(() => "TIMEOUT")]);
ok("Data Sync resolved without a dialog", res === null && document.querySelectorAll(".dialog").length === before, res);
await wait(300);
ok("ignore-id moved to save-id", game.user.flags["monks-player-settings"]?.["ignore-id"] === 7, game.user.flags["monks-player-settings"]?.["ignore-id"]);
ok("logged", CB.log().some((e) => e.level === "dialog" && /Data Sync/.test(e.message)));
// another title from the same module still shows
const p = shim.callSync("Browser refresh");
await wait(800);
const dlg = [...document.querySelectorAll(".app.dialog")].find((d) => /Browser refresh/.test(d.textContent));
ok("other dialog still shows", !!dlg);
dlg?.querySelector("button")?.click();
await Promise.race([p, wait(2000)]);
out.pass = out.fails.length === 0;
return out;
