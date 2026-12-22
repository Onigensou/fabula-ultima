// pending.mjs — what is a client waiting on, answer it, or watch for new choices.
// Talks to a running Foundry page over its debug port (like session-mode/live.mjs);
// never reloads or moves anything. Uses FUCompanion.api.test.pending()/answer()
// (modules/.../battle-director/pending-choices.js).
//
//   node pending.mjs list   [--port 9225]                      open choices, one line each
//   node pending.mjs answer <id> <option|index> [--port N]     click an option
//   node pending.mjs watch  [--port N] [--for Zarg,Keren] [--every 300]
//        prints ONE line the moment a new choice opens (and "closed" when it goes).
//        Run it under the Monitor tool so each line wakes the agent instead of a
//        polling gap. --for keeps only choices about those characters (plus any
//        choice the scan could not attribute, which is shown with "?").
//        --changes also prints CHANGED when an open choice's options change (each die
//        rolled on a check panel is one) — off by default, it floods the Monitor.
//
// Exit codes: 0 ok, 1 not connected / answer refused.

const argv = process.argv.slice(2);
const opts = { port: 9225, every: 300, for: null, changes: false };
const words = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--port" || a === "--every") opts[a.slice(2)] = Number(argv[++i]);
  else if (a === "--changes") opts.changes = true;
  else if (a === "--for") opts.for = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  else words.push(a);
}
const [cmd = "list", ...rest] = words;

function die(msg) { console.log(`NOT DONE: ${msg}`); process.exit(1); }

async function connect() {
  let tabs;
  try { tabs = await (await fetch(`http://127.0.0.1:${opts.port}/json`, { signal: AbortSignal.timeout(2000) })).json(); }
  catch { die(`nothing on debug port ${opts.port}`); }
  const page = tabs.find((t) => t.type === "page" && /\/game/.test(t.url));
  if (!page) die(`no game page on port ${opts.port}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("debug connection failed")); });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const w = waiting.get(msg.id);
    if (w) { waiting.delete(msg.id); w(msg); }
  };
  ws.onclose = () => { for (const w of waiting.values()) w({ error: { message: "closed" } }); waiting.clear(); };
  const evaluate = (expression) => new Promise((res) => {
    const myId = ++id;
    waiting.set(myId, res);
    ws.send(JSON.stringify({ id: myId, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  }).then((msg) => {
    if (msg.error) throw new Error(msg.error.message);
    if (msg.result?.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception?.description ?? "page threw");
    return msg.result?.result?.value ?? null;
  });
  return { ws, evaluate };
}

const PENDING = `(() => { const t = globalThis.FUCompanion?.api?.test; if (!t?.pending) return { missing: true }; return { list: t.pending() }; })()`;

function line(p) {
  const opts = p.options.map((o) => `${o.n}:${o.label}`).join(" | ");
  return `${p.id} [${p.kind}] ${p.for ?? "?"}: ${p.title ?? p.text.slice(0, 60)}${p.locked ? ` (LOCKED: ${p.locked})` : ""} — ${p.options.length} option(s): ${opts}`;
}

const { ws, evaluate } = await connect();

if (cmd === "list") {
  const r = await evaluate(PENDING);
  if (r?.missing) die("this page has no FUCompanion.api.test.pending (module older than the pending-choices build?)");
  if (!r.list.length) console.log("nothing pending");
  for (const p of r.list) console.log(line(p));
  ws.close();
} else if (cmd === "answer") {
  const [pid, ...w] = rest;
  if (!pid || !w.length) die("usage: answer <id> <option|index>");
  const want = w.join(" ");
  const arg = /^\d+$/.test(want) ? Number(want) : want;
  const r = await evaluate(`FUCompanion.api.test.answer(${JSON.stringify(pid)}, ${JSON.stringify(arg)})`);
  console.log(r?.ok ? `answered ${pid}: ${r.clicked}` : `NOT DONE: ${r?.reason ?? "no answer api"}`);
  ws.close();
  process.exit(r?.ok ? 0 : 1);
} else if (cmd === "watch") {
  const open = new Map();   // id → line
  const wanted = (p) => !opts.for || !p.for || opts.for.some((n) => p.for.toLowerCase().startsWith(n.toLowerCase()));
  console.log(`watching port ${opts.port}${opts.for ? ` for ${opts.for.join(", ")}` : ""}`);
  let missingSaid = false;
  for (;;) {
    let r;
    try { r = await evaluate(PENDING); }
    catch (e) { console.log(`connection lost: ${e.message}`); process.exit(1); }
    if (r?.missing) {
      if (!missingSaid) { console.log("page has no pending api yet (still loading?)"); missingSaid = true; }
    } else {
      const now = new Set();
      for (const p of r.list) {
        if (!wanted(p)) continue;
        now.add(p.id);
        const l = line(p);
        if (!open.has(p.id)) console.log(`OPEN ${l}`);
        else if (opts.changes && open.get(p.id) !== l) console.log(`CHANGED ${l}`);
        open.set(p.id, l);
      }
      for (const id of [...open.keys()]) if (!now.has(id)) { console.log(`closed ${id}`); open.delete(id); }
    }
    await new Promise((res) => setTimeout(res, Math.max(100, opts.every)));
  }
} else {
  die(`unknown command ${cmd} (list | answer | watch)`);
}
