// node tools/fvtt-playwright/lib/bind-local.test.cjs: every TCP listen form lands on 127.0.0.1; pipes untouched.
require(require("path").join(__dirname, "bind-local.cjs"));
const net = require("net"), http = require("http");
const cases = [
  (s, cb) => s.listen(0, cb),
  (s, cb) => s.listen(0, "0.0.0.0", cb),
  (s, cb) => s.listen(0, "::", cb),
  (s, cb) => s.listen({ port: 0 }, cb),
  (s, cb) => s.listen({ port: 0, host: "::" }, cb),
  (s, cb) => s.listen(cb),
  (s, cb) => s.listen("0", cb),
  (s, cb) => s.listen(0, 511, cb),
];
(async () => {
  const out = [];
  for (const [i, c] of cases.entries()) {
    const s = http.createServer();
    await new Promise((r) => c(s, r));
    out.push(i + ":" + s.address().address);
    await new Promise((r) => s.close(r));
  }
  // a named pipe still works
  const p = net.createServer(); await new Promise((r) => p.listen("\\\\.\\pipe\\bindlocal-test-" + process.pid, r)); out.push("pipe:" + typeof p.address()); p.close();
  const bad = out.filter((x) => !/127\.0\.0\.1$|^pipe:string$/.test(x));
  console.log(out.join(" "));
  if (process.env.FVTT_BIND_ALL !== "1" && bad.length) { console.error("NOT LOCAL:", bad.join(" ")); process.exit(1); }
  console.log("bind-local OK");
})();
