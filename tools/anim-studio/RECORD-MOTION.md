# record-motion: record any move as an .mp4 with its sounds

Plays an `animation_script` headless on the Snapshot Runner (a throwaway copy of the world, no live
server, nothing written to the real world) and writes a 30 fps H.264 + AAC video with the script's sounds
mixed in at the moments it started them.

```
node tools/anim-studio/bin/record-motion.mjs --script <anim.js> --caster "<actor name>" \
     --targets "Hina,Keren,Blanche,Zarg" --ms <animation length + tail> --out <dir> [--name <file>]
```

Example (Nidhogg's Call of the Master, 4.6 s video):

```
node tools/anim-studio/bin/record-motion.mjs --script tools/anim-studio/nidhogg-call-of-the-master.js \
     --caster "Nidhogg, Dragon King" --targets "Hina,Keren,Blanche,Zarg" --ms 4300 \
     --out tools/anim-studio/captures/motion/call-of-the-master --name call-of-the-master
```

## Outputs (in `--out`)

| file | what |
|---|---|
| `<name>.mp4` | 1280×720 (default) H.264 yuv420p + AAC 48 kHz stereo, `+faststart`; plays in a browser `<video>` |
| `frames/f00000.jpg …` | every captured frame (frame i = i/fps s of video time); use them as stills |
| `sfx/` | the downloaded sound files |
| `record.json` | the setup (tokens, scene, rigged tokens, GL renderer), `marks` (`start` = oni:animationStart, `gates` = each oni:animationEnd), `playAtMs`, every logged sound `{ kind, url, at, volume, offset, rate, stop }`, the cues as mixed, `plans` (any `globalThis.__<name>Plan` the script left, e.g. Call of the Master's per-target hit times with `--cfg '{"debug":true}'`), page errors |

Video time 0 is the first frame. The script is started after `--lead` ms (default 300), so
**script time = video time − lead**. The tool prints each sound as `sound <ms> vol <v> <url>`.

## Options

| option | default | meaning |
|---|---|---|
| `--script` | (required) | the generated animation script (plain JS, the same file `anim-studio push` takes) |
| `--caster` | none | actor name (exact, or a part of it: "Nidhogg, Dragon King") |
| `--targets` | `Hina,Keren,Blanche,Zarg` | comma-separated actor names; passed to the script as its targets |
| `--enemies` | none | extra enemies to stand on the field (not targets) |
| `--caster-side` | auto | `enemy` / `party`; auto = party if the caster is a PC name |
| `--ms` | 5000 | animation time to record after the script starts (cover its tail) |
| `--lead` | 300 | video time before the script starts |
| `--fps` | 30 | frame rate (frames are exact animation-time steps of 1/fps) |
| `--width` / `--height` | 1280 / 16:9 | the page size = the video size |
| `--snapshot` / `--port` | `snap-cotm` / 30111 | which runner snapshot to serve, and on which port |
| `--scene` | the snapshot's view scene | a scene name in the snapshot |
| `--cfg '<json>'` | none | merged over the script's `const CFG = {...}` (try a tweak without regenerating) |
| `--setup '<json>'` | none | pre-stage hook, run on every stage (also after the fps pass). `{"spawnSoulFragment": {"owner":"Blanche","slot":0,"hp":12}}` (object or array) spawns the real Soul Fragment token as soul-tithe.js does (owner texture mirrored, tint, alpha, `soulFragmentOwner` flag). Name it in `--targets` as `"<owner>'s Soul Fragment"`. |
| `--stills` | off | look-iteration mode: run the show once, screenshot only at the `--at` times, write `<out>/stills/{sNN-tT.TT.png, sheet.jpg, stills.json}`. No fps pass, no audio, no mux, no mp4, no `record.json`/`fps.json` (a stills run is never a recorded take). Prints times, sheet path and the script's own frame cost (`plan.cost`, when the script leaves a `__*Plan`). |
| `--at 0.8,1.5,2.2` | 6 even | stills times in script seconds (after the script starts; the lead is added for you). Clamped to `--ms`. |
| `--stills-n N` | 6 | evenly spaced stills when `--at` is not given |
| `--ui` | off | keep Foundry's UI chrome (default: everything but the board is hidden) |
| `--jpeg` / `--crf` | 92 / 18 | frame JPEG quality / x264 quality |

Env: `FVTT_GPU` and `FVTT_NO_THROTTLE` default to `true` here (real GPU, no background throttling); set
`FVTT_GPU=false` for software GL. `FFMPEG=<exe>` picks the encoder.

## How it works

- **Placement = the director's.** Party on the diagonal ref (1202,162) → (1367,492), enemies on the legacy
  column ref (336,279) → (274,411) spread ×1.8 (a single enemy stands at its middle), in the scene's conflict
  stage rect (director-init `computeLayout`, the layout giant bosses keep). Enemies are mirrored
  (`texture.scaleX = −|scaleX|`) and hostile, `sprite_battle` is used when set, the camera is put at the rest
  framing (`FUCompanion.api.camera.restViewFor`). The snapshot must contain the scene and the actors.
- **Virtual clock.** Right before the script starts, `performance.now`, `Date.now`, `setTimeout`,
  `setInterval` and `requestAnimationFrame` are replaced by a clock the recorder steps: per frame it runs
  every timer due in that 1/fps slice in time order (draining microtasks after each), then the rAF callbacks
  (PIXI's ticker, so the canvas renders), then pins every CSS animation (`document.getAnimations()`, e.g.
  `oni.screenshake`) to the same clock, then screenshots. A slow headless frame cannot stretch or stutter
  the video: the page simply waits. Network loads (textures, imports, sounds) complete in real time while the
  recorder steps, so a slow first load still delays whatever waits on it, roughly as on a live client;
  preload in the script if it matters.
- **Sounds.** An init script hooks `HTMLMediaElement.play` / `pause` (oni.sfx's `new Audio`) and
  `AudioBufferSourceNode.start` (director `playSfx`, Foundry AudioHelper; the URL comes from tagging
  `fetch` → `decodeAudioData`), logging start time, volume, offset and rate while recording. The sounds still
  play in the page (behaviour unchanged). After capture each URL is downloaded and mixed with ffmpeg
  (`atrim` from the offset, cut + 0.15 s fade at a `pause`, `volume`, `adelay`, `amix normalize=0`).
  WebAudio starts log `volume: null` (the gain node is not read) and are mixed at 0.6.

## Setup

- **ffmpeg with libx264 + aac.** Looked up in this order: `FFMPEG`, `ffmpeg` on PATH, the
  `imageio-ffmpeg` Python package. If none: `python -m pip install --user imageio-ffmpeg`. (Playwright's own
  ffmpeg is VP8-only and does not qualify.)
- **A snapshot** with the scene + the actors (game closed or open, it reads the world from disk):
  `cd tools/fvtt-playwright && node ../snapshot-runner/bin/build-snapshot.mjs --profile cotm --snapshot snap-cotm`
  (`tools/snapshot-runner/runner.cotm.json`: Valley_Battlemap003, the party, Nidhogg). For another fight,
  copy that profile with its scene and actor names and pass `--snapshot`.
- One headless client at a time (machine rule). A recording boots in ~40 s and captures ~10–15 frames/s.

## Differences from a live client

- No battle is running: no HUD / GM desk / turn order, no director damage numbers or hurt reactions (those
  are DOM fired by the director at the gate), and nothing the engine does after the gate (e.g. Soul Tithe's
  tearing) is in the video. `oni.hit` cues fire but nothing listens outside a Chain action.
- The hit/miss map is empty, so a script that reads `params.hits` treats every target as hit.
- Real GPU by default, so the look matches a GPU client; with `FVTT_GPU=false` it is SwiftShader
  (same pixels for our CPU-drawn pixel FX, slower).
- The page has no audio output; the sound comes only from the mux. Sound fades a script does on its own
  (volume ramps) are not reproduced, only a cut at `pause`.
- Webm `oni.vfx` / video textures play on real time, not the virtual clock, so they run fast relative to
  the rest in the recording. Not used by Call of the Master; handle before recording a webm-heavy move.

## Iterate with stills, record the candidate once

| step | command | cost |
|---|---|---|
| look iteration (shape, colour, timing of one beat) | `record-batch --only <id> --stills --at 0.8,1.5,2.2` | one boot + the clock stepped to the last still; no fps pass, no mux |
| direction question (pace, colour, camera) | `record-batch --only <id> --cfg-variants '[{"name":"slow","cfg":{...}},{"name":"fast","cfg":{...}}]' --stills` | one boot per variant, stills in `review/out/<id>/variants/<name>/stills/` |
| candidate / final take | `record-batch --only <id>` (default) | video + real-time fps pass, as before |
| variants as video for the user | `record-batch --only <id> --cfg-variants '[...]'` (add `--no-fps` for a quick A/B) | one take per variant; shown side by side on the clip's card |

`record-batch` flags: `--stills [--at ..|--stills-n N]`, `--cfg-variants '<json>'` (needs exactly one `--only`), `--variants` (uses the
clip's `variants` manifest field). A variant is `{ "name": "slow", "cfg": {...} }`, or a bare cfg object (named v1, v2, ...); names match
`[a-z0-9-]+`. Its cfg is merged over the clip's own `cfg`. `variants` is not part of the clip's input hash, so adding variants does not
invalidate the base take. Variants replace the base take for that run; the base clip.mp4 / record.json / index.json entry are not written
(a video variant run does refresh index.json, adding a `variants` list to the clip; a stills run never touches index.json).

Board: a clip with variants shows them side by side under its card; each has its own verdict, doc id
`<clipId>__<variantVersion>__<variantName>` (the base keeps `<clipId>__<version>`; earlier-version history ignores variant docs).

Use stills for look iterations and look at `stills/sheet.jpg`; run video + the fps pass only on the candidate you hand to the user.
Stills cannot show motion defects (pop, stutter, timing against sound): the final take still covers those.

## Warm: one page for a whole batch

A cold take pays ~40 s of boot (server, Chromium, Foundry, canvas, staging) every time. `--warm` boots ONE page and records every
selected job in it:

```
node tools/with-slot.mjs --owner <you> -- node tools/anim-studio/bin/record-batch.mjs --only a,b,c --stills --at 0.8,1.5,2.2 --warm
node tools/with-slot.mjs --owner <you> -- node tools/anim-studio/bin/record-batch.mjs --only a,b,c --warm            # real takes
node tools/anim-studio/bin/record-motion.mjs --warm-jobs jobs.json [--warm-results res.json]   # jobs.json = [ {"args":[...record-motion args...]}, ... ]
```

Same outputs as a cold batch (`record.json`, `clip.mp4`, stills, ...); a per-job `warm.json` next to them says what happened (`mode`
`boot` / `warm` / `reload`, the reason, reset timings). The cold default is unchanged (`record-motion` alone, `record-batch` without `--warm`).

Between two jobs (lib/warm-recorder.mjs) the page is put back: the virtual clock is taken off (pending timers / rAF go back to the real
clock, the clocks continue from where the show left them), the recorder's hooks and globals are dropped, Token Mold's per-session counter
is zeroed (without it the second take's tokens are labelled "Nidhogg B" in the video), and every world document the show wrote goes back to
the boot baseline with the Snapshot Runner's `www/warm.js` reset. Then a probe (hook listener counts, PIXI display-tree histogram, open
windows, body children, leftover `__*Plan` globals, session counters) must equal the probe taken at boot; any difference means a show left
something behind, and the page is RELOADED instead (`warm: reload: reset left residue: ...`). Also reloaded: module code
(`modules/fabula-ultima-companion/{scripts,styles,module.json}`, `tools/snapshot-runner/www`) newer than the boot, a changed `--setup` or
`--scene`, and any job after a failed one. A new snapshot, port or page size starts a new browser + server.

Identity: take N+1 in a warm page matches a cold take on the show's own timeline (oni:animationEnd mark, sound cue times, token layout and
labels, the script's own frame-cost sample count). Check with `node tools/anim-studio/bin/compare-takes.mjs <coldOut> <warmOut> [--noise <secondColdOut>]`.
Pixels cannot be compared strictly: two COLD takes already differ in 9-15 % of pixels (the 3D stage's phase follows the page's age; pixel-FX
particles), so the stills check is against that cold-vs-cold floor and is a sanity check, not proof.
Gotchas: the real-time fps pass in a warm page is optimistic (shaders and textures are already hot): the first job of a warm batch, or a cold take,
is the honest number for a sign-off. `--clock-origin <ms>` / `--seed <n>` (opt-in; pin the virtual clock's start and seed Math.random; they remove the
background-phase noise from cold-vs-cold) do not combine with `--warm`: the crystal crest DOM outlasts the reset, so every job reloads.
