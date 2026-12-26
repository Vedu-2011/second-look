#!/bin/bash
# The one scored run of research/pour-3. Usage: 16-pour-3-run.sh app|plain <range, like 1-10> [cache|off]
# App: four parts side by side. The first part starts alone for up to a minute, so the shared instructions are cached first.
# If its calls never read the cache, the other parts do not start: run again with "off" (same words either way).
# Safe to start again: finished pours are skipped and paid readings are reused. Caps are per log: 4 x $1.40 app, $0.90 plain.
set -u
WHAT=$1; RANGE=$2; MODE=${3:-cache}
KEY=research/pour-3/key.json; POURS=research/data/pour-3/pours; OUT=research/pour-3/answers; LOG=research/data/pour-3/log
FIRST=$OUT/spend-app-0.jsonl; FIRST_CALLS=8; FIRST_WAIT_SECONDS=60
mkdir -p "$LOG" "$OUT"

# A dropped connection is picked up again, four tries at most.
again() {
  local log=$1; shift
  for _ in 1 2 3 4; do "$@" >> "$log" 2>&1 && return 0; sleep 8; done
  echo "STOPPED: $*" >> "$log"; return 1
}
part() { again "$LOG/app-$1.txt" npx tsx scripts/pour-test/4-run-app.mts $KEY $POURS $OUT 1.40 "$RANGE" "$1" 4 "$MODE"; }
settled() { grep -c '"usd"' "$FIRST" 2>/dev/null || true; }

case "$WHAT" in
  plain) again "$LOG/plain.txt" npx tsx scripts/pour-test/5-run-plain.mts $KEY $POURS $OUT 0.90 "$RANGE" 3; exit $? ;;
  app) ;;
  *) echo "app or plain"; exit 2 ;;
esac

part 0 &
if [ "$MODE" = cache ]; then
  for _ in $(seq $FIRST_WAIT_SECONDS); do
    [ "$(settled)" -ge $FIRST_CALLS ] 2>/dev/null && break
    sleep 1
  done
  if ! grep -qE '"cacheRead":[1-9]' "$FIRST"; then
    echo "NO CACHE READS yet: only part 0 runs. Look at $FIRST, then run again with off."
    wait; exit 3
  fi
fi
for i in 1 2 3; do part $i & done
wait
