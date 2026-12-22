// Plays the web server in a rehearsal: runs app.js, and starts it again when tmp/restart.txt changes
// or when the app stops. Usage: node stand-in.cjs <server folder>  (PORT in the environment)
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(process.argv[2]);
const errors = fs.openSync(path.join(root, "stderr.log"), "a");
const stamp = () => {
  try {
    return fs.statSync(path.join(root, "tmp", "restart.txt")).mtimeMs;
  } catch {
    return 0;
  }
};
let app = null;
let seen = -1;
let startAt = 0;
setInterval(() => {
  const now = stamp();
  if (now !== seen) {
    seen = now;
    startAt = 0;
    if (app) return void app.kill();
  }
  if (app || now === 0 || Date.now() < startAt) return;
  app = spawn(process.execPath, [path.join(root, "app.js")], {
    cwd: root,
    stdio: ["ignore", errors, errors],
  });
  app.on("exit", () => {
    app = null;
    startAt = seen === stamp() ? Date.now() + 1000 : 0;
  });
}, 100);
const stop = () => {
  app?.kill();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
process.on("exit", () => app?.kill());
