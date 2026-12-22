#!/bin/bash
# Rehearses the server without a server: a temporary folder, a stand-in web server, and the real
# app.js and deploy.sh.
#
#   deploy/rehearse.sh                                   every path, with tiny pretend releases
#   deploy/rehearse.sh dist/release.tar.gz settings.env  the real package, with these settings
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
PACKAGE="${1:-}"; SETTINGS="${2:-}"
[ -z "$PACKAGE" ] || { PACKAGE="$(cd "$(dirname "$PACKAGE")" && pwd)/$(basename "$PACKAGE")"; SETTINGS="$(cd "$(dirname "$SETTINGS")" && pwd)/$(basename "$SETTINGS")"; }
export PORT="${PORT:-4610}"
export PIXDESK_PAUSE=0.3 PIXDESK_TRIES=12
WORK="$(mktemp -d)"; ROOT="$WORK/pixdesk"; URL="http://127.0.0.1:$PORT"
mkdir -p "$ROOT/tmp" "$ROOT/incoming"
cp "$HERE/server/app.js" "$HERE/server/deploy.sh" "$ROOT/"
WEB=""; FAILED=0
finish() { [ -z "$WEB" ] || kill "$WEB" 2>/dev/null; wait 2>/dev/null; sleep 0.5; rm -rf "$WORK"; }
trap finish EXIT

check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  X   $1: expected '$3', got '$2'"; FAILED=1; fi; }
now() { curl -sS -m 5 "$URL/release.json" 2>/dev/null | sed -n 's/.*"release":"\([^"]*\)".*/\1/p'; }
code() { curl -sS -m 30 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null; }
deploy() { bash "$ROOT/deploy.sh"; }
last() { grep -c -- "$1" "$ROOT/deploy.log" 2>/dev/null; }
send() { cp "$1" "$ROOT/incoming/release.tar.gz"; sha256sum "$1" > "$ROOT/incoming/release.tar.gz.sha256"; }

if [ -n "$PACKAGE" ]; then
  cp "$SETTINGS" "$ROOT/settings.env"; chmod 600 "$ROOT/settings.env"
  name="$(tar -xzOf "$PACKAGE" ./RELEASE)"
  node "$HERE/stand-in.cjs" "$ROOT" & WEB=$!
  send "$PACKAGE"; PIXDESK_PAUSE=2 PIXDESK_TRIES=20 deploy
  check "the package is running" "$(now)" "$name"
  check "sign-in page" "$(code "$URL/login")" 200
  check "signed out: the dashboard sends you to sign in" "$(code "$URL/dashboard")" 307
  check "background jobs need the secret" "$(code -X POST "$URL/api/cron")" 401
  check "background jobs ran" "$(last 'background jobs answered')" 0
  check "database step ran" "$(last '^database: ')" "${EXPECT_DB_LINES:-1}"
  check "invoices: a PDF from the package's own files" "$(cd "$ROOT/releases/$name" && node --input-type=module - < "$HERE/try-pdf.mjs" 2>> "$ROOT/stderr.log" | cut -c1-8)" "a PDF of"
  check "no settings file inside the package" "$(tar -tzf "$PACKAGE" | grep -cE '(^|/)(\.env|settings\.env)')" 0
  [ $FAILED = 0 ] || { echo "--- deploy.log"; tail -n 20 "$ROOT/deploy.log"; echo "--- stderr.log"; tail -n 30 "$ROOT/stderr.log"; }
  exit $FAILED
fi

# A pretend release: make <name> [ok|crash] [database: none|change|broken] [name written inside]
make() {
  local d="$WORK/make"; rm -rf "$d"; mkdir -p "$d/public"
  printf '%s\n' "${4:-$1}" > "$d/RELEASE"; printf '{"release":"%s"}\n' "$1" > "$d/public/release.json"
  if [ "${2:-ok}" = crash ]; then echo 'throw new Error("pretend crash");' > "$d/server.js"; else cat > "$d/server.js" <<'JS'
const fs = require("node:fs"), path = require("node:path");
require("node:http").createServer((req, res) => {
  const say = (code, text) => { res.statusCode = code; res.end(text); };
  if (req.url.startsWith("/release.json")) return say(200, fs.readFileSync(path.join(__dirname, "public/release.json")));
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return say(401, "");
  if (req.url === "/api/cron?do=backup") fs.appendFileSync(process.env.EVENTS, `backup by ${process.env.BACKUP_DIR ? "" : "nobody "}${fs.readFileSync(path.join(__dirname, "RELEASE"), "utf8")}`);
  say(200, "{}");
}).listen(process.env.PORT);
JS
  fi
  cat > "$d/migrate.cjs" <<JS
const fs = require("node:fs"), kind = "${3:-none}", events = /^EVENTS=(.*)\$/m.exec(fs.readFileSync(process.argv[3], "utf8"))[1];
if (process.argv[2] === "check") process.exit(kind === "none" ? 0 : 10);
fs.appendFileSync(events, "database " + kind + "\n"); process.exit(kind === "broken" ? 1 : 0);
JS
  tar -czf "$WORK/$1.tar.gz" -C "$d" .
}
EVENTS="$WORK/events"; command -v cygpath >/dev/null && EVENTS="$(cygpath -m "$EVENTS")"; : > "$EVENTS"
printf 'NEXT_PUBLIC_APP_URL=%s\nCRON_SECRET=pretend-secret\nEVENTS=%s\n' "$URL" "$EVENTS" > "$ROOT/settings.env"
node "$HERE/stand-in.cjs" "$ROOT" & WEB=$!

echo "first install"
deploy; check "nothing uploaded: nothing happens" "$(ls "$ROOT/releases" | wc -l | tr -d ' ')" 0
make r1; cp "$WORK/r1.tar.gz" "$ROOT/incoming/release.tar.gz"; deploy
check "half an upload (no checksum yet) waits" "$([ -f "$ROOT/current" ] || echo waiting)" waiting
send "$WORK/r1.tar.gz"; deploy; check "r1 is running" "$(now)" r1

echo "a new version that changes the database"
make r2 ok change; send "$WORK/r2.tar.gz"; deploy
check "r2 is running" "$(now)" r2
check "the old version saved a backup first" "$(tr '\n' ',' < "$EVENTS")" "backup by r1,database change,"

echo "bad uploads and bad releases never replace r2"
make r3; send "$WORK/r3.tar.gz"; echo x >> "$ROOT/incoming/release.tar.gz"; deploy
check "damaged upload" "$(now) $(last 'checksum doesn')" "r2 1"
make evil ok none ../../evil; send "$WORK/evil.tar.gz"; deploy
check "a release name that leaves the folder" "$(now) $(last 'no valid release name')" "r2 1"
make r4 ok broken; send "$WORK/r4.tar.gz"; deploy
check "database step fails" "$(now) $(last 'FAILED: database step of r4') $(ls "$ROOT/releases" | tr '\n' ' ')" "r2 1 r1 r2 "
make r5 crash; send "$WORK/r5.tar.gz"; PIXDESK_TRIES=5 deploy
check "it crashes at start" "$(cat "$ROOT/current") $(last 'went back to r2')" "r2 1"
sleep 1.5; check "r2 answers again" "$(now)" r2

echo "going back"
touch "$ROOT/incoming/go-back"; deploy; check "back to r1, not to the crashed one" "$(now)" r1
touch "$ROOT/incoming/go-back"; deploy; check "and forward again" "$(now)" r2

echo "the rest"
mkdir "$ROOT/tmp/lock"; make r6; send "$WORK/r6.tar.gz"; deploy
check "a second run at the same time does nothing" "$(now)" r2
touch -d '40 minutes ago' "$ROOT/tmp/lock"; deploy; check "a forgotten lock is ignored" "$(now)" r6
for n in r7 r8; do sleep 1; make $n; send "$WORK/$n.tar.gz"; deploy; done
check "only the last 3 stay" "$(ls "$ROOT/releases" | tr '\n' ' ')" "r6 r7 r8 "
sed -i 's/^CRON_SECRET=.*/CRON_SECRET=other/' "$ROOT/settings.env"; deploy
check "refused background jobs are reported" "$(last 'background jobs answered 401')" 1
check "no secret in the log" "$(last 'pretend-secret')" 0
[ $FAILED = 0 ] && echo "all good" || { echo "--- deploy.log"; cat "$ROOT/deploy.log"; }
exit $FAILED
