#!/bin/bash
# Runs on the cPanel server every 5 minutes (Cron Jobs). Installs a release that arrived in
# incoming/, or goes back to the previous one, then runs PixDesk's background jobs.
#
#   incoming/release.tar.gz + release.tar.gz.sha256   install it (the .sha256 is uploaded last)
#   incoming/go-back                                  an empty file: return to the previous release
#
# The running version is only replaced after every step has worked. See deploy.log.
set -u
umask 077
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1
mkdir -p incoming releases tmp
LOG="$ROOT/deploy.log"
KEEP=3
: >> "$LOG"

say() { echo "$(date -u '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

# One value from the settings file, without running the file as a script.
setting() { sed -n "s/^$1=//p" settings.env | head -n 1 | tr -d '\r'; }

# One run at a time. A lock left by a killed run is ignored after 30 minutes.
if ! mkdir tmp/lock 2>/dev/null; then
  [ -n "$(find tmp/lock -maxdepth 0 -mmin +30 2>/dev/null)" ] || exit 0
  say "ignoring an old lock"
fi
trap 'rm -rf tmp/lock tmp/unpack' EXIT

# The release the site itself reports, or nothing.
live() { curl -sS -m 20 "$(setting NEXT_PUBLIC_APP_URL)/release.json?$(date +%s)" 2>/dev/null | sed -n 's/.*"release":"\([A-Za-z0-9._-]*\)".*/\1/p'; }

point_to() { printf '%s\n' "$1" > tmp/current.new && mv tmp/current.new current && date > tmp/restart.txt; }

switch_to() {
  local old before i
  old="$(cat current 2>/dev/null)"
  before="$(live)"
  point_to "$1"
  for i in $(seq 1 "${PIXDESK_TRIES:-20}"); do
    if [ "$(live)" = "$1" ]; then
      [ -z "$old" ] || printf '%s\n' "$old" > previous
      say "now running $1"
      return 0
    fi
    sleep "${PIXDESK_PAUSE:-5}"
  done
  # Only undone when the old version did answer this same question: then the new one is at fault.
  if [ -n "$old" ] && [ "$before" = "$old" ]; then
    point_to "$old"
    say "FAILED: $1 didn't answer, went back to $old (see stderr.log)"
    return 1
  fi
  [ -z "$old" ] || printf '%s\n' "$old" > previous
  say "switched to $1, but the site doesn't report it (first install? check the app in cPanel)"
}

# POSTs to the running app. The secret goes in through stdin, never in the process list.
call() { printf 'header = "Authorization: Bearer %s"\n' "$(setting CRON_SECRET)" | curl -sS -m 120 -o /dev/null -w '%{http_code}' -X POST -K - "$(setting NEXT_PUBLIC_APP_URL)/api/cron$1" 2>> "$LOG"; }

# Database changes, if this release has any: first a backup by the version still running (it
# knows the old tables), then the changes. Stops on any problem.
database_step() {
  local code
  "$NODE" "$1/migrate.cjs" check settings.env >> "$LOG" 2>&1
  code=$?
  [ $code = 0 ] && return 0
  [ $code = 10 ] || return 1
  if [ -f current ]; then
    [ "$(call '?do=backup')" = 200 ] || { say "no backup from the running version"; return 1; }
    say "backup saved before the database changes"
  fi
  "$NODE" "$1/migrate.cjs" apply settings.env >> "$LOG" 2>&1
}

install_release() {
  local file=incoming/release.tar.gz want have name dir
  want="$(cut -c1-64 "$file.sha256")"
  have="$(sha256sum "$file" | cut -c1-64)"
  # Taken out of incoming either way, so a bad upload isn't tried again every 5 minutes.
  mv "$file" tmp/release.tar.gz && rm -f "$file.sha256" || return 1
  if [ "$want" != "$have" ]; then say "REFUSED: the checksum doesn't match (incomplete upload?)"; return 1; fi

  rm -rf tmp/unpack && mkdir tmp/unpack
  if ! tar -xzf tmp/release.tar.gz -C tmp/unpack; then say "REFUSED: can't unpack it"; return 1; fi
  rm -f tmp/release.tar.gz
  name="$(tr -d '\r\n' < tmp/unpack/RELEASE 2>/dev/null)"
  case "$name" in ''|.*|*[!A-Za-z0-9._-]*) say "REFUSED: no valid release name inside"; return 1;; esac
  if [ ! -f tmp/unpack/server.js ] || [ ! -f tmp/unpack/migrate.cjs ]; then say "REFUSED: $name is incomplete"; return 1; fi
  if [ "$name" = "$(cat current 2>/dev/null)" ]; then say "$name is already running"; return 0; fi

  dir="releases/$name"
  rm -rf "$dir" && mv tmp/unpack "$dir" || { say "REFUSED: can't store $name"; return 1; }

  if ! database_step "$dir"; then
    say "FAILED: database step of $name; still running $(cat current 2>/dev/null || echo nothing)"
    rm -rf "$dir"
    return 1
  fi
  switch_to "$name"

  # Keep the newest few, and always the running and the previous one.
  ls -1t releases | tail -n +$((KEEP + 1)) | while read -r old; do
    [ "$old" = "$(cat current)" ] || [ "$old" = "$(cat previous 2>/dev/null)" ] || rm -rf "releases/$old"
  done
}

go_back() {
  local prev
  rm -f incoming/go-back
  prev="$(cat previous 2>/dev/null)"
  if [ -z "$prev" ] || [ ! -f "releases/$prev/server.js" ]; then say "can't go back: no previous release here"; return 1; fi
  switch_to "$prev"
}

# Node: NODE_BIN in the settings file, else the one cPanel made for this app.
NODE="$(setting NODE_BIN)"
[ -n "$NODE" ] || NODE="$(ls -d "$HOME"/nodevenv/"$(basename "$ROOT")"/*/bin/node 2>/dev/null | sort -V | tail -n 1)"
[ -n "$NODE" ] || NODE="$(command -v node)"

if [ -f incoming/release.tar.gz ] && [ -f incoming/release.tar.gz.sha256 ]; then
  if [ -x "$NODE" ]; then install_release; else say "FAILED: Node.js not found; set NODE_BIN in settings.env"; fi
elif [ -f incoming/go-back ]; then
  go_back
fi

# Background jobs (reminders, retainers, the daily backup): also wakes an app the server stopped.
if [ -f current ]; then
  code="$(call '')"
  [ "$code" = 200 ] || say "background jobs answered ${code:-nothing}"
fi

# Keep the log small.
[ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -lt 500000 ] || { tail -n 500 "$LOG" > tmp/log && mv tmp/log "$LOG"; }
exit 0
