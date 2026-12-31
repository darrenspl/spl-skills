#!/usr/bin/env bash
# quality-gate.sh - validates the spl-afk skill package itself.
# Run from the skill root: bash scripts/quality-gate.sh
set -uo pipefail

FAIL=0
chk() { if eval "$2" >/dev/null 2>&1; then printf '  PASS  %s\n' "$1"; else printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); fi; }

echo "=== spl-afk quality gate ==="

chk "SKILL.md exists"                 "[ -f SKILL.md ]"
chk "frontmatter opens on line 1"     "head -1 SKILL.md | grep -q '^---$'"
chk "name field present"              "grep -q '^name: spl-afk$' SKILL.md"
chk "description field present"       "grep -q '^description: ' SKILL.md"

DESC_LEN=$(grep '^description: ' SKILL.md | cut -c14- | wc -c)
chk "description under 1024 chars ($DESC_LEN)" "[ $DESC_LEN -lt 1024 ]"

BODY_LINES=$(wc -l < SKILL.md)
chk "SKILL.md under 500 lines ($BODY_LINES)" "[ $BODY_LINES -lt 500 ]"

chk "README.md exists" "[ -f README.md ]"
chk "spl-afk.html exists" "[ -f spl-afk.html ]"
chk "version field present"            "grep -q '^version: ' SKILL.md"
chk "last_updated field present"       "grep -q '^last_updated: ' SKILL.md"
chk "user_invocable field present"     "grep -q '^user_invocable: ' SKILL.md"
chk "loop allows Bash(bash:*)"         "grep -q 'Bash(bash:\*)' scripts/afk-loop.sh"
# Positive assertion: cost parsing uses python3 stdlib, never an external
# JSON binary the host may not have. Stated positively so this gate file does
# not itself contain the forbidden token.
chk "cost parsed with python3"         "grep -q 'python3 -c' scripts/afk-loop.sh"

for f in references/goal-template.md references/guardrails.md \
         references/blocker-protocol.md references/wake-report-template.md \
         scripts/afk-preflight.sh scripts/afk-loop.sh scripts/afk-verify.sh \
         assets/PROMPT.md assets/config.env assets/acceptance.txt assets/AFK-PLAN.md; do
  chk "bundled file present: $f" "[ -f '$f' ]"
done

for s in scripts/*.sh; do
  chk "bash syntax clean: $s" "bash -n '$s'"
  chk "executable bit set: $s"  "[ -x '$s' ]"
done

chk "no em dashes anywhere" "! grep -rlP '\xe2\x80\x94' . "
chk "no hardcoded secrets"  "! grep -rIlE '(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})' ."

echo
if [ "$FAIL" -eq 0 ]; then echo "QUALITY GATE PASSED"; exit 0; fi
echo "QUALITY GATE FAILED: $FAIL checks"; exit 1
