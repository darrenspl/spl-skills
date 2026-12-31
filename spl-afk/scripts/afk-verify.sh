#!/usr/bin/env bash
# afk-verify.sh - runs the acceptance matrix. Default-FAIL.
# Reads .afk/acceptance.txt, one criterion per line:
#   ID|human readable criterion|shell command
# Lines starting with # are ignored.
#
# Exit 0 only when every criterion passes.
# Writes .afk/ACCEPTANCE.md and prints a compact table.

set -uo pipefail

AFK_DIR="${AFK_DIR:-.afk}"
MATRIX="${MATRIX:-$AFK_DIR/acceptance.txt}"
OUT="$AFK_DIR/ACCEPTANCE.md"
LOG="$AFK_DIR/logs/verify-$(date +%Y%m%d-%H%M%S).log"
TIMEOUT_SEC="${VERIFY_TIMEOUT_SEC:-600}"

mkdir -p "$AFK_DIR/logs"

if [ ! -f "$MATRIX" ]; then
  echo "FATAL: $MATRIX not found. No acceptance matrix means nothing can pass."
  exit 2
fi

TOTAL=0
PASSED=0

{
  echo "# Acceptance Matrix"
  echo
  echo "Run: $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo
  echo "| ID | Criterion | Status |"
  echo "|----|-----------|--------|"
} > "$OUT"

printf '%-6s %-45s %s\n' "ID" "CRITERION" "STATUS"

while IFS='|' read -r id crit cmd; do
  [ -z "${id:-}" ] && continue
  case "$id" in \#*) continue ;; esac
  TOTAL=$((TOTAL+1))

  {
    echo "===== $id : $crit"
    echo "----- cmd: $cmd"
  } >> "$LOG"

  if timeout "$TIMEOUT_SEC" bash -c "$cmd" >> "$LOG" 2>&1; then
    STATUS="PASS"
    PASSED=$((PASSED+1))
  else
    STATUS="FAIL"
  fi

  printf '%-6s %-45s %s\n' "$id" "${crit:0:45}" "$STATUS"
  echo "| $id | $crit | $STATUS |" >> "$OUT"
done < "$MATRIX"

{
  echo
  echo "**$PASSED of $TOTAL passed.**"
  echo
  echo "Log: \`$LOG\`"
} >> "$OUT"

echo
echo "$PASSED of $TOTAL passed. Detail: $OUT  Log: $LOG"

[ "$PASSED" -eq "$TOTAL" ] && [ "$TOTAL" -gt 0 ] && exit 0
exit 1
