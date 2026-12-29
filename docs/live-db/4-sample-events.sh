#!/usr/bin/env bash
# SeatSync live DB: STEP 4 = add the fictional sample events and movies (server/sampleEvents.json).
#
#   bash docs/live-db/4-sample-events.sh                  # DRY RUN: prints the plan, writes nothing
#   bash docs/live-db/4-sample-events.sh --apply          # backup first, then insert, then log
#   bash docs/live-db/4-sample-events.sh --undo           # DRY RUN of the removal
#   bash docs/live-db/4-sample-events.sh --undo --apply   # backup first, then remove, then log
#
# Insert-only: events and their seats, one transaction per event. Ids are derived from each
# sample's key, so an event that is already there is skipped whole and running twice adds nothing.
# Undo removes only these sample events, and only those with no booking, no booked or held seat and no
# admin edit; the rest are reported and kept. Users and bookings are never written.
# The connection string (it holds the password) is never printed and never passed as an argument.
# The URI is the one written in .env; an exported MONGODB_URI that differs stops the script.
#
# For tests: SEATSYNC_URI replaces the URI from .env (which is then not read), SEATSYNC_LOG is the
# log file for a local target, and SEATSYNC_LOCAL_ONLY=1 refuses anything but localhost.
set -uo pipefail   # no -e: exit codes are checked where they matter
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO" || exit 1

APPLY=0; UNDO=0
for a in "$@"; do
  case "$a" in
    --apply) APPLY=1 ;;
    --undo) UNDO=1 ;;
    *) echo "Unknown option: $a (use --apply and/or --undo)" >&2; exit 2 ;;
  esac
done

if [ -n "${SEATSYNC_URI+set}" ]; then
  U="$SEATSYNC_URI"   # set but empty is an error below, never a fall back to the live database
else
  # Parsed from the file itself: dotenv's config() would let an exported MONGODB_URI win silently.
  U=$(node -e "const f=require('fs');process.stdout.write(f.existsSync('.env')&&require('dotenv').parse(f.readFileSync('.env')).MONGODB_URI||'')")
  if [ -n "$U" ] && [ -n "${MONGODB_URI:-}" ] && [ "$MONGODB_URI" != "$U" ]; then
    echo "Your shell exports a MONGODB_URI that differs from the one in .env. Run 'unset MONGODB_URI' and try again." >&2
    exit 1
  fi
fi
[ -n "$U" ] || { echo "No database URI (MONGODB_URI in .env, or SEATSYNC_URI)" >&2; exit 1; }
mask() { sed -E 's#mongodb(\+srv)?://[^ "]+#<uri>#g'; }

# LOCAL only when every host is this machine; anything else is treated as the live database.
HOSTS=${U#*://}; HOSTS=${HOSTS%%[/?]*}; HOSTS=${HOSTS##*@}
TARGET=LOCAL
case "$U" in mongodb://*) ;; *) TARGET=LIVE ;; esac
IFS=',' read -r -a LIST <<< "$HOSTS"
for h in "${LIST[@]}"; do
  case "${h%%:*}" in localhost|127.0.0.1) ;; *) TARGET=LIVE ;; esac
done
echo "== Target: $TARGET database"
if [ "${SEATSYNC_LOCAL_ONLY:-}" = 1 ] && [ "$TARGET" != LOCAL ]; then
  echo "SEATSYNC_LOCAL_ONLY is set: refusing a non-local database." >&2
  exit 1
fi

SS_URI="$U" SS_CHECK=1 SS_TARGET="$TARGET" node docs/live-db/sample-events.mjs 2>&1 | mask
RC=$?   # pipefail: node's failure, not sed's success
[ "$RC" -eq 0 ] || exit "$RC"

WHAT=$([ "$UNDO" = 1 ] && echo "remove sample events" || echo "add sample events")
if [ "$APPLY" = 1 ]; then
  D="$HOME/Backups/seatsync/$(date +%Y-%m-%d_%H%M%S)-before-sample-events$([ "$UNDO" = 1 ] && echo -undo)"
  mkdir -p "$D" && chmod 700 "$HOME/Backups" "$HOME/Backups/seatsync" "$D" || { echo "FAILED: cannot create $D" >&2; exit 1; }
  echo "== Fresh backup to $D"
  # The URI goes to mongodump in a private file, not on its command line (visible in `ps`).
  CFG=""
  trap '[ -n "$CFG" ] && rm -f "$CFG"' EXIT
  trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM
  CFG=$(umask 077 && mktemp "${TMPDIR:-/tmp}/seatsync-dump.XXXXXX") || { echo "FAILED: no temp file. Nothing was changed." >&2; exit 1; }
  Y=${U//\\/\\\\}; Y=${Y//\"/\\\"}
  printf 'uri: "%s"\n' "$Y" > "$CFG"
  mongodump --config="$CFG" --out "$D" --quiet 2>&1 | mask
  RC=$?
  rm -f "$CFG"; CFG=""
  if [ "$RC" -ne 0 ] || [ -z "$(find "$D" -name 'events.bson' -size +0 2>/dev/null)" ] || [ -z "$(find "$D" -name 'seats.bson' -size +0 2>/dev/null)" ]; then
    echo "FAILED: backup did not complete (mongodump exit $RC). Nothing was changed." >&2
    exit 1
  fi
  chmod -R go-rwx "$D"
fi

OUT=$(SS_URI="$U" SS_APPLY="$APPLY" SS_UNDO="$UNDO" node docs/live-db/sample-events.mjs 2>&1 | mask)
RC=$?
echo "$OUT"

if [ "$APPLY" = 0 ]; then
  if [ "$RC" -ne 0 ]; then echo "FAILED: exit $RC. Nothing was written." >&2; exit "$RC"; fi
  echo "Dry run only. Re-run with --apply to back up and $WHAT."
  exit 0
fi

# Only the live database is recorded in the repo's log. A run that stopped partway is recorded too.
LOG="docs/LIVE-DB-LOG.md"
[ "$TARGET" = LOCAL ] && LOG="${SEATSYNC_LOG:-}"
if [ -n "$LOG" ]; then
  {
    echo
    echo "## $(date '+%Y-%m-%d %H:%M %Z') - SeatSync: $WHAT$([ "$RC" -ne 0 ] && echo " - FAILED PARTWAY (exit $RC)")"
    echo "- Backup taken before: $D"
    echo "- Result:"
    echo "$OUT" | sed '/^$/d; s/^/  - /'
  } >> "$LOG" || { echo "WARNING: could not log to $LOG" >&2; [ "$RC" -ne 0 ] || exit 1; LOG=""; }
  [ -n "$LOG" ] && echo "Logged to $LOG"
fi

UNDO_CMD="bash \"$REPO/docs/live-db/4-sample-events.sh\" --undo --apply"
if [ "$RC" -ne 0 ]; then
  echo "FAILED: exit $RC. Each event listed above as done is complete (one transaction each); the others are unchanged." >&2
  if [ "$UNDO" = 1 ]; then echo "To finish removing: $UNDO_CMD" >&2; else echo "To undo what was added: $UNDO_CMD" >&2; fi
  exit "$RC"
fi
[ "$UNDO" = 1 ] || echo "Undo: $UNDO_CMD"
