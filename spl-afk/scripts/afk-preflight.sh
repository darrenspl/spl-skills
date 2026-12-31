#!/usr/bin/env bash
# afk-preflight.sh - hard gates before an unattended run.
# Exit 0 means safe to launch. Any non-zero exit blocks the launch.
# Idempotent. Safe to re-run.

set -uo pipefail

AFK_DIR="${AFK_DIR:-.afk}"
MIN_FREE_GB="${MIN_FREE_GB:-5}"
ALLOW_DIRTY="${ALLOW_DIRTY:-0}"

PASS=0
FAIL=0
REPORT="$AFK_DIR/PREFLIGHT.md"

mkdir -p "$AFK_DIR/logs"

ok()   { printf '  PASS  %s\n' "$1"; PASS=$((PASS+1)); echo "| PASS | $1 |" >> "$REPORT.tmp"; }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); echo "| FAIL | $1 |" >> "$REPORT.tmp"; }
warn() { printf '  WARN  %s\n' "$1"; echo "| WARN | $1 |" >> "$REPORT.tmp"; }

: > "$REPORT.tmp"
echo "=== AFK PREFLIGHT ==="

# --- Gate 1: git repository -------------------------------------------------
if git rev-parse --git-dir >/dev/null 2>&1; then
  ok "git repository detected"
else
  bad "not a git repository. Run: git init"
fi

# --- Gate 2: git remote -----------------------------------------------------
if [ -n "$(git remote 2>/dev/null)" ]; then
  ok "git remote present: $(git remote get-url "$(git remote | head -1)" 2>/dev/null)"
else
  bad "no git remote. Crash safety requires a push target."
fi

# --- Gate 3: working tree ---------------------------------------------------
# The AFK scaffolding itself is written moments before this runs, so it is never
# counted as dirt. Everything else is. Without this exemption the gate can never
# pass on a first launch.
DIRT=$(git status --porcelain 2>/dev/null \
  | grep -vE "^.. (GOAL\.md|AFK-PLAN\.md|WAKE-REPORT\.md|$AFK_DIR/)" || true)
if [ -z "$DIRT" ]; then
  ok "working tree clean (AFK scaffolding exempt)"
elif [ "$ALLOW_DIRTY" = "1" ]; then
  warn "working tree dirty, accepted by ALLOW_DIRTY=1"
else
  bad "working tree dirty. Commit or stash, or set ALLOW_DIRTY=1. Offenders: $(echo "$DIRT" | head -3 | tr '\n' ' ')"
fi

# --- Gate 4: claude CLI -----------------------------------------------------
if command -v claude >/dev/null 2>&1; then
  ok "claude CLI: $(claude --version 2>/dev/null | head -1)"
else
  bad "claude CLI not found on PATH"
fi

# --- Gate 5: build and test commands ----------------------------------------
if [ -f package.json ]; then
  for s in build test; do
    if grep -q "\"$s\"[[:space:]]*:" package.json; then
      ok "package.json script present: $s"
    else
      warn "package.json has no \"$s\" script. Acceptance matrix must not reference it."
    fi
  done
else
  warn "no package.json. Define verify commands manually in GOAL.md."
fi

# --- Gate 6: disk space -----------------------------------------------------
FREE_GB=$(df -Pk . | awk 'NR==2 {printf "%d", $4/1048576}')
if [ "${FREE_GB:-0}" -ge "$MIN_FREE_GB" ]; then
  ok "free disk: ${FREE_GB} GB"
else
  bad "free disk ${FREE_GB} GB is below ${MIN_FREE_GB} GB"
fi

# --- Gate 7: required environment variables ---------------------------------
if [ -f "$AFK_DIR/required-env.txt" ]; then
  while IFS= read -r var; do
    [ -z "$var" ] && continue
    case "$var" in \#*) continue ;; esac
    if [ -n "${!var:-}" ]; then
      ok "env set: $var"
    else
      bad "env missing: $var"
    fi
  done < "$AFK_DIR/required-env.txt"
else
  warn "no $AFK_DIR/required-env.txt. Create it if the run needs credentials."
fi

# --- Gate 8: secrets are not tracked ----------------------------------------
if git ls-files 2>/dev/null | grep -Eq '(^|/)\.env$|\.pem$|\.key$'; then
  bad "secrets appear to be tracked by git. Remove them before an unattended run."
else
  ok "no tracked .env, .pem, or .key files"
fi

# --- Gate 9: required run files ---------------------------------------------
for f in GOAL.md AFK-PLAN.md \
         "$AFK_DIR/PROMPT.md" "$AFK_DIR/acceptance.txt" \
         "$AFK_DIR/afk-loop.sh" "$AFK_DIR/afk-verify.sh"; do
  if [ -f "$f" ]; then ok "$f present"; else bad "$f missing"; fi
done

# --- Gate 10: logs stay out of git ------------------------------------------
# Iteration logs capture raw agent output, which can echo a token. They are
# never committed. Written here so the guarantee does not depend on the caller.
if [ ! -f "$AFK_DIR/.gitignore" ]; then
  printf 'logs/\nHEARTBEAT\n' > "$AFK_DIR/.gitignore"
fi
if grep -q '^logs/$' "$AFK_DIR/.gitignore" 2>/dev/null; then
  ok "$AFK_DIR/.gitignore excludes logs"
else
  bad "$AFK_DIR/.gitignore does not exclude logs/"
fi

# --- Safety tag -------------------------------------------------------------
TAG="afk-start-$(date +%Y%m%d-%H%M%S)"
if git rev-parse --git-dir >/dev/null 2>&1 && [ "$FAIL" -eq 0 ]; then
  if git tag "$TAG" >/dev/null 2>&1; then
    ok "rollback tag created: $TAG"
    echo "$TAG" > "$AFK_DIR/ROLLBACK_TAG"
    git push --tags >/dev/null 2>&1 && ok "tag pushed" || warn "tag not pushed"
  else
    warn "could not create tag $TAG"
  fi
fi

# --- Report -----------------------------------------------------------------
{
  echo "# AFK Preflight Report"
  echo
  echo "Generated: $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo
  echo "| Result | Check |"
  echo "|--------|-------|"
  cat "$REPORT.tmp"
  echo
  echo "**Passed:** $PASS  **Failed:** $FAIL"
} > "$REPORT"
rm -f "$REPORT.tmp"

echo
echo "Passed: $PASS   Failed: $FAIL   Report: $REPORT"

if [ "$FAIL" -gt 0 ]; then
  echo "PREFLIGHT BLOCKED. Fix the failures above before launching."
  exit 1
fi
echo "PREFLIGHT CLEAR. Safe to launch."
exit 0
