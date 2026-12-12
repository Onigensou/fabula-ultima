// ============================================================================
// gpu-warm.js — make a PIXI program's GPU program OFF the main thread, before its first use (2026-12-12, oath-perf-b2).
//
// Why: PIXI 7 makes a program on the frame that first draws with it (ShaderSystem.generateProgram): compile, link, then
// a LINK_STATUS read that blocks this thread until the GPU process has finished. On ANGLE / D3D11 a heavy filter blocks
// there for a long time (the Oath's dizzy blur: 80-97 ms), so even an idle-time warm-up render is one long frame.
//
// How: with KHR_parallel_shader_compile, compile + link return at once and COMPLETION_STATUS_KHR can be polled without
// blocking. makeProgramAhead does PIXI's own steps on PIXI's own Program, spread over frames: compile both shaders and
// link; when done, read the active attributes, bind them in sorted order and link again (what PIXI does for GLSL 1.00);
// when THAT is done, hand the finished WebGLProgram to PIXI.generateProgram through a gl proxy whose create / compile /
// link calls return or skip what is already made, so PIXI builds its GLProgram (attribute + uniform data) without a
// blocking link, and the result is installed as program.glPrograms[CONTEXT_UID]. The first real draw then makes nothing.
//
// Not "link a copy and hope the program cache hits": measured, that works on a bare page (83 -> 1.5 ms) but MISSES on
// the Foundry page (Staging, 85 ms either way), so this works on PIXI's own program object instead.
//
// No extension, a lost context, a program PIXI already made, or any failure: resolves ({ ok: false, why }) with nothing
// installed, and the old path (made on first use) stands. Never rejects.
//
// STATUS: proven on a bare page with Foundry's PIXI 7.4.2 on the real GPU (tools/handoffs/oath-perf-b2.md); not yet
// wired into a show, so not yet proven on the Foundry page. Wire + one Staging run is the next step.
// ============================================================================

const POLL_MS = 16;
const TIMEOUT_MS = 15000;

function parallelExt(gl) {
  try { return gl?.getExtension?.("KHR_parallel_shader_compile") ?? null; } catch { return null; }
}

/** Is the off-thread path there on this renderer? */
export function canMakeAhead(renderer = globalThis.canvas?.app?.renderer) {
  return !!parallelExt(renderer?.gl) && typeof globalThis.PIXI?.generateProgram === "function";
}

/**
 * Make `program` (a PIXI.Program) for `renderer` without blocking: -> Promise<{ ok, why, wallMs, mainMs, polls }>.
 * mainMs = the time this thread spent in the calls (what a frame pays); wallMs = start to installed.
 */
export function makeProgramAhead(program, { renderer = globalThis.canvas?.app?.renderer, timeoutMs = TIMEOUT_MS } = {}) {
  const t0 = performance.now();
  let mainMs = 0, polls = 0;
  const result = (ok, why) => ({ ok, why, wallMs: +(performance.now() - t0).toFixed(1), mainMs: +mainMs.toFixed(2), polls });
  const gl = renderer?.gl, uid = renderer?.CONTEXT_UID;
  if (!gl || !program?.vertexSrc || !program?.fragmentSrc || !program.glPrograms) return Promise.resolve(result(false, "no gl or program"));
  if (program.glPrograms[uid]) return Promise.resolve(result(true, "already made"));
  const make = globalThis.PIXI?.generateProgram;
  if (typeof make !== "function") return Promise.resolve(result(false, "no PIXI.generateProgram"));
  const ext = parallelExt(gl);
  if (!ext) return Promise.resolve(result(false, "no KHR_parallel_shader_compile"));
  if (program.extra?.transformFeedbackVaryings) return Promise.resolve(result(false, "transform feedback (not handled)"));
  if (gl.isContextLost?.()) return Promise.resolve(result(false, "context lost"));

  const timed = (fn) => { const a = performance.now(); try { return fn(); } finally { mainMs += performance.now() - a; } };
  let vs = null, fs = null, p = null, adopted = false;
  const cleanup = () => {
    if (adopted) return;   // PIXI owns them now (it deletes the shaders itself)
    try { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); if (p) gl.deleteProgram(p); } catch { /* lost */ }
  };
  try {
    timed(() => {
      vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, program.vertexSrc); gl.compileShader(vs);
      fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, program.fragmentSrc); gl.compileShader(fs);
      p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    });
  } catch (e) { cleanup(); return Promise.resolve(result(false, `start: ${e?.message ?? e}`)); }

  // PIXI relinks with sorted attribute locations unless the vertex shader is GLSL 3.00 (generateProgram)
  const es3 = /^[ \t]*#[ \t]*version[ \t]+300[ \t]+es[ \t]*$/m.test(program.vertexSrc);
  return new Promise((resolve) => {
    let stage = es3 ? 2 : 1;
    const finish = (ok, why) => { cleanup(); resolve(result(ok, why)); };
    const adopt = () => {
      // PIXI's own generateProgram over a gl whose make-steps hand back what is already made and linked
      const skip = () => {};
      const proxy = new Proxy(gl, {
        get(t, k) {
          if (k === "createShader") return (type) => (type === t.VERTEX_SHADER ? vs : fs);
          if (k === "shaderSource" || k === "compileShader" || k === "attachShader" || k === "linkProgram") return skip;
          if (k === "createProgram") return () => p;
          const v = t[k];
          return typeof v === "function" ? v.bind(t) : v;
        },
      });
      const glp = timed(() => make(proxy, program));
      // the locations PIXI recorded must be the ones the linked program has (they are, unless the bind step differed)
      for (const [name, a] of Object.entries(program.attributeData ?? {})) {
        if (gl.getAttribLocation(p, name) !== a.location) throw new Error(`attribute ${name} at ${gl.getAttribLocation(p, name)}, PIXI expects ${a.location}`);
      }
      program.glPrograms[uid] = glp;
      adopted = true;
    };
    const poll = () => {
      try {
        if (gl.isContextLost?.()) return finish(false, "context lost");
        if (program.glPrograms[uid]) return finish(true, "made meanwhile (first use came first)");
        polls++;
        if (!timed(() => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
          if (performance.now() - t0 > timeoutMs) return finish(false, "timeout");
          return void setTimeout(poll, POLL_MS);
        }
        if (!timed(() => gl.getProgramParameter(p, gl.LINK_STATUS))) return finish(false, "link failed");
        if (stage === 1) {
          stage = 2;
          timed(() => {
            const names = [];
            const n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
            for (let i = 0; i < n; i++) { const a = gl.getActiveAttrib(p, i); if (a && !a.name.startsWith("gl_")) names.push(a.name); }
            names.sort((a, b) => (a > b ? 1 : -1));
            names.forEach((nm, i) => gl.bindAttribLocation(p, i, nm));
            gl.linkProgram(p);
          });
          return void setTimeout(poll, POLL_MS);
        }
        adopt();
        finish(true, "made");
      } catch (e) {
        finish(false, `poll: ${e?.message ?? e}`);
      }
    };
    setTimeout(poll, POLL_MS);
  });
}
