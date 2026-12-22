// The startup file for cPanel's "Setup Node.js App". Loads the settings file, then starts the
// release that `current` names. deploy.sh changes `current` and restarts the app.
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const settings = path.join(root, "settings.env");
// Settings made in the cPanel screen win over the file. Values are taken as they are.
for (const line of fs.readFileSync(settings, "utf8").split(/\r?\n/)) {
  const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
process.env.NODE_ENV = "production";
// Only reachable through the web server, never directly from outside.
process.env.HOSTNAME = "127.0.0.1";
// Backups live next to this folder, never inside it.
process.env.BACKUP_DIR ||= path.join(path.dirname(root), "pixdesk-backups");

const name = fs.readFileSync(path.join(root, "current"), "utf8").trim();
if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith("."))
  throw new Error("Bad release name in `current`");
// Next's own server file: it works from its own folder and listens on PORT (LiteSpeed redirects that).
require(path.join(root, "releases", name, "server.js"));
