#!/usr/bin/env bash
# afk-loop.sh - outer orchestrator for an unattended build run.
#
# Human is on the loop, not in it. Each iteration spawns a fresh claude
# process with an empty context, does ONE task, verifies, commits, exits.
#
# Usage:
#   ./.afk/afk-loop.sh              start or resume
#   ./.afk/afk-loop.sh --dry-run    print the plan and exit
#
# Stops on: COMPLETE promise, BLOCKED promise, iteration cap, wall-clock cap,
# cost cap, stall (no new commit), or repeated verify failure.
#
# Writes WAKE-REPORT.md on every exit path, including kill and crash.

set -uo pipefail

AFK_DIR="${AFK_DIR:-.afk}"
mkdir -p "$AFK_DIR/logs"

# ---------------------------------------------------------------- config ----
# shellcheck disable=SC1090
[ -f "$AFK_DIR/config.env" ] && . "$AFK_DIR/config.env"

MAX_ITERATIONS="${MAX_ITERATIONS:-60}"
MAX_HOURS="${MAX_HOURS:-8}"
MAX_COST_USD="${MAX_COST_USD:-40}"
STALL_LIMIT="${STALL_LIMIT:-3}"
SAME_TASK_FAIL_LIMIT="${SAME_TASK_FAIL_LIMIT:-3}"
# Consecutive auto-escalations tolerated before the run is called unproductive.
ESCALATION_LIMIT="${ESCALATION_LIMIT:-2}"
ITERATION_TIMEOUT_SEC="${ITERATION_TIMEOUT_SEC:-1800}"
SLEEP_BETWEEN_SEC="${SLEEP_BETWEEN_SEC:-5}"
MODEL="${MODEL:-opus}"
PROMPT_FILE="${PROMPT_FILE:-$AFK_DIR/PROMPT.md}"
# Bash(bash:*) is mandatory: the worker is told to run .afk/afk-verify.sh, and a
# tool it cannot call becomes a silent permission stall with nobody awake to say yes.
ALLOWED_TOOLS="${ALLOWED_TOOLS:-Read,Write,Edit,Glob,Grep,Bash(bash:*),Bash(git:*),Bash(bun:*),Bash(bunx:*),Bash(node:*),Bash(npm:*),Bash(python3:*),Bash(ls:*),Bash(cat:*),Bash(mkdir:*),Bash(rg:*),Bash(grep:*)}"
PERMISSION_MODE="${PERMISSION_MODE:-acceptEdits}"
YOLO="${YOLO:-0}"          # 1 = --dangerously-skip-permissions (containers only)
PUSH="${PUSH:-1}"

START_EPOCH=$(date +%s)
RUN_ID="$(date +%Y%m%d-%H%M%S)"
RUN_LOG="$AFK_DIR/logs/run-$RUN_ID.log"
STATE="$AFK_DIR/STATE.md"
HEARTBEAT="$AFK_DIR/HEARTBEAT"
ROLLBACK_TAG="$(cat "$AFK_DIR/ROLLBACK_TAG" 2>/dev/null || echo "unknown")"

ITER=0
STALL=0
SAME_TASK=""
SAME_TASK_FAILS=0
ESCALATIONS=0
DONE_COUNT_START=0
TOTAL_COST=0
COMMITS_START=$(git rev-list --count HEAD 2>/dev/null || echo 0)
VERDICT="CRASHED"
STOP_REASON="runner exited unexpectedly"

log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*" | tee -a "$RUN_LOG"; }

# Every remote, not just the default one. Work is only safe once it
# is on every remote, and a run that pushed to one of two is half-backed-up.
push_all() {
  [ "$PUSH" = "1" ] || return 0
  local branch remote
  branch="$(git branch --show-current 2>/dev/null)"
  [ -n "$branch" ] || return 0
  for remote in $(git remote 2>/dev/null); do
    git push "$remote" "$branch" >/dev/null 2>&1 \
      || git push -u "$remote" "$branch" >/dev/null 2>&1 \
      || log "push to $remote failed, work is local only"
  done
}

# The first still-open task in the plan, e.g. "T004". Empty when the plan is done.
current_task() {
  grep -oE '^- \[ \] (P[0-9] )?T[0-9]+' AFK-PLAN.md 2>/dev/null \
    | head -1 | grep -oE 'T[0-9]+'
}

# ----------------------------------------------------------- wake report ----
write_wake_report() {
  local end_epoch elapsed hours mins commits_now commits_made
  end_epoch=$(date +%s)
  elapsed=$(( end_epoch - START_EPOCH ))
  hours=$(( elapsed / 3600 )); mins=$(( (elapsed % 3600) / 60 ))
  commits_now=$(git rev-list --count HEAD 2>/dev/null || echo 0)
  commits_made=$(( commits_now - COMMITS_START ))

  # Refresh the acceptance matrix so the report never claims an unverified PASS.
  bash "$AFK_DIR/afk-verify.sh" >/dev/null 2>&1
  local acc_pass acc_total
  acc_pass=$(grep -c '| PASS |' "$AFK_DIR/ACCEPTANCE.md" 2>/dev/null); acc_pass=${acc_pass:-0}
  acc_total=$(grep -cE '\| (PASS|FAIL) \|' "$AFK_DIR/ACCEPTANCE.md" 2>/dev/null); acc_total=${acc_total:-0}

  {
    echo "# WAKE REPORT: $(basename "$PWD")"
    echo
    echo "**Verdict:** $VERDICT"
    echo "**Stop reason:** $STOP_REASON"
    echo "**Ran:** ${hours}h ${mins}m | $ITER of $MAX_ITERATIONS iterations | $commits_made commits | ~\$$TOTAL_COST"
    echo "**Branch:** \`$(git branch --show-current 2>/dev/null)\`"
    echo "**Rollback:** \`git reset --hard $ROLLBACK_TAG\`"
    echo
    echo "---"
    echo
    echo "## 1. Definition of done"
    echo
    if [ -f "$AFK_DIR/ACCEPTANCE.md" ]; then
      sed -n '/^| ID/,$p' "$AFK_DIR/ACCEPTANCE.md"
    else
      echo "No acceptance matrix was produced. Treat everything as FAIL."
    fi
    echo
    echo "**$acc_pass of $acc_total acceptance criteria passed.**"
    echo
    echo "## 2. Tasks completed"
    echo
    grep -E '^- \[x\]' AFK-PLAN.md 2>/dev/null | tail -30 || echo "None recorded."
    echo
    echo "## 3. Tasks not finished"
    echo
    grep -E '^- \[( |!)\]' AFK-PLAN.md 2>/dev/null || echo "None outstanding."
    echo
    echo "## 4. Decisions that need your review"
    echo
    if [ -f "$AFK_DIR/DECISIONS.md" ]; then
      grep 'REVIEW' "$AFK_DIR/DECISIONS.md" || echo "None flagged."
    else
      echo "None flagged."
    fi
    echo
    echo "## 5. Blockers"
    echo
    [ -f "$AFK_DIR/BLOCKERS.md" ] && cat "$AFK_DIR/BLOCKERS.md" || echo "None."
    echo
    echo "## 6. Verify it yourself"
    echo
    echo '```bash'
    echo "git checkout $(git branch --show-current 2>/dev/null)"
    echo "bash $AFK_DIR/afk-verify.sh"
    echo '```'
    echo
    echo "## 7. If it looks wrong"
    echo
    echo '```bash'
    echo "git reset --hard $ROLLBACK_TAG"
    echo '```'
    echo
    echo "---"
    echo "Logs: \`$RUN_LOG\` | State: \`$STATE\` | Decisions: \`$AFK_DIR/DECISIONS.md\`"
    echo
    echo "---"
    echo "Created: $(date '+%Y-%m-%d %I:%M %p %Z')"
  } > WAKE-REPORT.md

  log "WAKE-REPORT.md written. Verdict: $VERDICT"

  if [ "$PUSH" = "1" ]; then
    git add WAKE-REPORT.md "$AFK_DIR" >/dev/null 2>&1
    git commit -m "afk: wake report for run $RUN_ID [$VERDICT]" >/dev/null 2>&1
    push_all
  fi
}
trap write_wake_report EXIT

# ------------------------------------------------------------- dry run ------
if [ "${1:-}" = "--dry-run" ]; then
  trap - EXIT
  echo "Model: $MODEL | Max iter: $MAX_ITERATIONS | Max hours: $MAX_HOURS | Cost cap: \$$MAX_COST_USD"
  echo "Prompt: $PROMPT_FILE"
  echo "Rollback tag: $ROLLBACK_TAG"
  echo "Open tasks:"
  grep -E '^- \[ \]' AFK-PLAN.md 2>/dev/null | head -20
  exit 0
fi

# --------------------------------------------------------------- guards -----
for f in GOAL.md AFK-PLAN.md "$PROMPT_FILE" "$AFK_DIR/acceptance.txt"; do
  if [ ! -f "$f" ]; then
    VERDICT="BLOCKED"; STOP_REASON="missing required file: $f"
    log "FATAL: $STOP_REASON"; exit 2
  fi
done

log "=== AFK RUN $RUN_ID START ==="
log "caps: iter=$MAX_ITERATIONS hours=$MAX_HOURS cost=\$$MAX_COST_USD stall=$STALL_LIMIT"

# ----------------------------------------------------------------- loop -----
while [ "$ITER" -lt "$MAX_ITERATIONS" ]; do
  ITER=$((ITER+1))
  date +%s > "$HEARTBEAT"

  ELAPSED_H=$(( ( $(date +%s) - START_EPOCH ) / 3600 ))
  if [ "$ELAPSED_H" -ge "$MAX_HOURS" ]; then
    VERDICT="PARTIAL"; STOP_REASON="wall clock cap reached (${MAX_HOURS}h)"
    log "STOP: $STOP_REASON"; break
  fi

  if awk "BEGIN{exit !($TOTAL_COST >= $MAX_COST_USD)}"; then
    VERDICT="PARTIAL"; STOP_REASON="cost cap reached (\$$MAX_COST_USD)"
    log "STOP: $STOP_REASON"; break
  fi

  if ! grep -qE '^- \[ \]' AFK-PLAN.md; then
    log "no unchecked tasks remain, running final verification"
    if bash "$AFK_DIR/afk-verify.sh"; then
      VERDICT="DONE"; STOP_REASON="all tasks complete and acceptance matrix fully passed"
      log "STOP: $STOP_REASON"; break
    fi
    if grep -qE '^- \[!\]' AFK-PLAN.md; then
      VERDICT="BLOCKED"
      STOP_REASON="every remaining task is blocked and the acceptance matrix still fails"
      log "STOP: $STOP_REASON"; break
    fi
    log "plan is empty but acceptance failed. Agent must add remediation tasks."
  fi

  HEAD_BEFORE=$(git rev-parse HEAD 2>/dev/null)
  TASK_BEFORE="$(current_task)"
  log "--- iteration $ITER/$MAX_ITERATIONS --- task ${TASK_BEFORE:-none}"

  if [ "$YOLO" = "1" ]; then
    OUTPUT=$(timeout "$ITERATION_TIMEOUT_SEC" claude -p "$(cat "$PROMPT_FILE")" \
      --model "$MODEL" --output-format json --dangerously-skip-permissions 2>&1)
  else
    OUTPUT=$(timeout "$ITERATION_TIMEOUT_SEC" claude -p "$(cat "$PROMPT_FILE")" \
      --model "$MODEL" --output-format json \
      --allowedTools "$ALLOWED_TOOLS" --permission-mode "$PERMISSION_MODE" 2>&1)
  fi
  RC=$?
  echo "$OUTPUT" >> "$RUN_LOG"

  if [ "$RC" -eq 124 ]; then
    log "iteration timed out after ${ITERATION_TIMEOUT_SEC}s"
  fi

  # Cost accounting via python3 stdlib only, no external JSON tool. Degrades
  # safely if the CLI output shape changes: an unparseable line contributes zero.
  ICOST=$(printf '%s' "$OUTPUT" | python3 -c '
import json, sys
total = 0.0
for line in sys.stdin:
    line = line.strip()
    if not line.startswith("{"):
        continue
    try:
        obj = json.loads(line)
    except Exception:
        continue
    if isinstance(obj, dict) and isinstance(obj.get("total_cost_usd"), (int, float)):
        total = float(obj["total_cost_usd"])
print("%.4f" % total)
' 2>/dev/null)
  if [ -n "${ICOST:-}" ]; then
    TOTAL_COST=$(awk "BEGIN{printf \"%.2f\", $TOTAL_COST + $ICOST}")
  fi

  # Promises
  if echo "$OUTPUT" | grep -q '<promise>COMPLETE</promise>'; then
    log "COMPLETE promise received, verifying independently"
    if bash "$AFK_DIR/afk-verify.sh"; then
      VERDICT="DONE"; STOP_REASON="COMPLETE promise confirmed by independent verification"
      log "STOP: $STOP_REASON"; break
    fi
    log "COMPLETE promise REJECTED: acceptance matrix still failing. Continuing."
  fi

  if echo "$OUTPUT" | grep -q '<promise>BLOCKED'; then
    VERDICT="BLOCKED"
    STOP_REASON="$(echo "$OUTPUT" | grep -o '<promise>BLOCKED[^<]*' | head -1)"
    log "STOP: $STOP_REASON"; break
  fi

  # Same-task escalation. Retrying one task forever is the expensive failure
  # mode: it burns the whole night on the one thing that cannot work. After
  # SAME_TASK_FAIL_LIMIT attempts the task is marked blocked and the run moves
  # on. The escalation is committed so the stall detector sees progress.
  TASK_AFTER="$(current_task)"
  DONE_NOW=$(grep -cE '^- \[x\]' AFK-PLAN.md 2>/dev/null || echo 0)
  if [ "$DONE_NOW" -gt "$DONE_COUNT_START" ]; then
    ESCALATIONS=0
    DONE_COUNT_START="$DONE_NOW"
  fi
  if [ -n "$TASK_AFTER" ] && [ "$TASK_AFTER" = "$TASK_BEFORE" ]; then
    if [ "$TASK_AFTER" = "$SAME_TASK" ]; then
      SAME_TASK_FAILS=$((SAME_TASK_FAILS+1))
    else
      SAME_TASK="$TASK_AFTER"; SAME_TASK_FAILS=1
    fi
    log "task $TASK_AFTER still open (attempt $SAME_TASK_FAILS/$SAME_TASK_FAIL_LIMIT)"
    if [ "$SAME_TASK_FAILS" -ge "$SAME_TASK_FAIL_LIMIT" ]; then
      log "escalating $TASK_AFTER to BLOCKED after $SAME_TASK_FAILS attempts"
      # Temp file plus mv, not sed -i: the in-place flag is not portable to BSD sed.
      sed "s|^- \[ \] \(.*$TASK_AFTER\)|- [!] \1 BLOCKED: $SAME_TASK_FAILS failed attempts, see log|" \
        AFK-PLAN.md > AFK-PLAN.md.afktmp && mv AFK-PLAN.md.afktmp AFK-PLAN.md
      {
        echo "## $TASK_AFTER auto-escalated"
        echo "- Blocked on: $SAME_TASK_FAILS consecutive iterations produced no completion"
        echo "- Unblock with: read $RUN_LOG, fix by hand, reopen the task in AFK-PLAN.md"
        echo
      } >> "$AFK_DIR/BLOCKERS.md"
      git add AFK-PLAN.md "$AFK_DIR/BLOCKERS.md" >/dev/null 2>&1
      git commit -m "afk: escalate $TASK_AFTER to blocked after $SAME_TASK_FAILS attempts" >/dev/null 2>&1
      SAME_TASK=""; SAME_TASK_FAILS=0
      # A worker that completes nothing would otherwise walk the whole plan,
      # blocking every task in turn, and burn the night doing it. The escalation
      # commit defeats the stall detector, so count escalations separately.
      ESCALATIONS=$((ESCALATIONS+1))
      if [ "$ESCALATIONS" -ge "$ESCALATION_LIMIT" ]; then
        VERDICT="BLOCKED"
        STOP_REASON="worker completed no task across $ESCALATIONS escalations, the run is not productive"
        log "STOP: $STOP_REASON"; break
      fi
    fi
  else
    SAME_TASK=""; SAME_TASK_FAILS=0
  fi

  # Stall detection
  HEAD_AFTER=$(git rev-parse HEAD 2>/dev/null)
  if [ "$HEAD_BEFORE" = "$HEAD_AFTER" ]; then
    STALL=$((STALL+1))
    log "no new commit this iteration (stall $STALL/$STALL_LIMIT)"
    if [ "$STALL" -ge "$STALL_LIMIT" ]; then
      VERDICT="BLOCKED"; STOP_REASON="stalled: $STALL_LIMIT iterations with no commit"
      log "STOP: $STOP_REASON"; break
    fi
  else
    STALL=0
    log "committed: $(git log -1 --pretty=%s)"
    push_all
  fi

  printf '%s | iter %s | cost %s | %s\n' "$(date '+%H:%M')" "$ITER" "$TOTAL_COST" "$(git log -1 --pretty=%s 2>/dev/null)" >> "$STATE"
  sleep "$SLEEP_BETWEEN_SEC"
done

if [ "$ITER" -ge "$MAX_ITERATIONS" ] && [ "$VERDICT" = "CRASHED" ]; then
  VERDICT="PARTIAL"; STOP_REASON="iteration cap reached ($MAX_ITERATIONS)"
fi

log "=== AFK RUN $RUN_ID END: $VERDICT ($STOP_REASON) ==="
exit 0
