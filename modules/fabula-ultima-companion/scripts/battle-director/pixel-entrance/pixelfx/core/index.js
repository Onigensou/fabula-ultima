// pixelfx core, trimmed for the entrance mockup: the modules the six effects here use.
// (The full library also exports acts, the rig, chains and backdrops.)

export * from "./math.js";
export * from "./color.js";
export * from "./particles.js";
export * from "./shapes.js";
export { Particles, Bits, Lights, Blazes, P, PF, B, GRAVITY, FIRE_RAMP, SMOKE_RAMP, sparkle, flare, band, crystal } from "./sim.js";
export { Painter } from "./painter.js";
export { createFrame, clearFrame, createFx, composite, painterFor, resolveOptions, trackFrame, markFrame, frameOf, frameUploadRect, frameResourceClass, frameTexture, dirtyFramesOn, FRAME_STATS } from "./fx.js";
export { stockActor, drawActor, actorAlphaOf, HERO, HERO2, HERO_PAL, DUMMY_PAL } from "./actor.js";
export { READY } from "./poses.js";
