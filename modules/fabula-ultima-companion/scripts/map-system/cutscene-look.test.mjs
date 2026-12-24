// node scripts/map-system/cutscene-look.test.mjs
// On a painted street with the CS001 screen morning, the cutscene's look wins while the HUD is hidden
// (painted-look grade steps aside, morning tint shows); with the HUD back, the street's grade returns.
globalThis.Hooks = { on() {}, once() {} };
globalThis.addEventListener = () => {};
const { cutsceneOwnsLook } = await import("./painted-look.js");
const { tintWanted, readScreenMorning } = await import("./map-screen-morning.js");
const M = "fabula-ultima-companion";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const street = { flags: { [M]: { paintedLook: { v: 1, variants: [{ id: "day" }] }, ambience: { screenMorning: true } } } };
const plainStreet = { flags: { [M]: { paintedLook: { v: 1, variants: [{ id: "day" }] } } } };
const plain = { flags: { [M]: { ambience: { screenMorning: true } } } };
ok(cutsceneOwnsLook(true, street) === true, "street + HUD hidden: grade steps aside");
ok(cutsceneOwnsLook(false, street) === false, "street + HUD shown: grade shows");
ok(cutsceneOwnsLook(true, plainStreet) === false, "street without screen morning: grade always shows");
ok(cutsceneOwnsLook(true, null) === false, "no scene");
ok(tintWanted(true, street) === true, "street + HUD hidden: tint shows");
ok(tintWanted(false, street) === false, "street + HUD shown: tint fades out");
ok(tintWanted(false, plain) === true, "plain map: tint always");
ok(tintWanted(true, plain) === true, "plain map + HUD hidden: tint");
ok(JSON.stringify(readScreenMorning(true)) === '{"tint":true,"leaves":true}', "readScreenMorning(true)");
console.log(fail ? `${pass} passed, ${fail} failed` : `all ${pass} passed`);
process.exit(fail ? 1 : 0);
