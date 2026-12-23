// bind-local.cjs: keep a TEST server on this machine only.
//
// Foundry v12 has no listen-address option (its express server calls listen(port) with no host,
// which binds every interface), and neither did our snapshot-runner servers. A server on every
// interface pops the Windows Firewall prompt and is reachable from the network. This preload
// rewrites every TCP listen in the process to 127.0.0.1. Pipes / unix sockets are left alone.
//
// Used by the TEST launchers only:
//   - tools/fvtt-playwright/lib/server.js   node launcher: node --require <this> main.js ...
//     (sandboxes, the co-dev harness, tools/staging-world)
//   - tools/snapshot-runner/bin/server.mjs, warm.mjs   import it in-process
// NEVER the real game host (the desktop app / session-mode live hosting): players must reach that one.
//
// Opt out for one run (e.g. a LAN device test on a sandbox): FVTT_BIND_ALL=1
//
// Load it either way:  node --require tools/fvtt-playwright/lib/bind-local.cjs script.js
//                      import ".../tools/fvtt-playwright/lib/bind-local.cjs";   (ESM, side effect)
"use strict";
const net = require("net");

if (process.env.FVTT_BIND_ALL !== "1" && !net.Server.prototype.listen.__bindLocal) {
  const HOST = "127.0.0.1";
  const orig = net.Server.prototype.listen;
  const patched = function listen(...args) {
    const a0 = args[0];
    if (a0 && typeof a0 === "object" && !Array.isArray(a0) && !(a0 instanceof net.Server) && a0.path === undefined && a0.handle === undefined && a0._handle === undefined && a0.fd === undefined) {
      args[0] = { ...a0, host: HOST };                       // listen({ port, host? })
    } else if (typeof a0 === "number" || (typeof a0 === "string" && /^\d+$/.test(a0)) || a0 === undefined || a0 === null || typeof a0 === "function") {
      if (typeof a0 === "function" || a0 === undefined || a0 === null) args.splice(0, a0 == null ? 1 : 0, 0);   // listen() / listen(cb) = random port
      if (typeof args[1] === "string") args[1] = HOST;       // listen(port, host, ...)
      else args.splice(1, 0, HOST);                          // listen(port[, backlog][, cb])
    }
    return orig.apply(this, args);
  };
  patched.__bindLocal = true;
  net.Server.prototype.listen = patched;
}
