#!/usr/bin/env bash
# go_push_safe.sh <branch>
# Prints "safe" (exit 0) only when the branch name starts with "afk/".
# Anything else, or no name, prints "local-only <branch>" (exit 1).
# A run nobody is watching (SPL_UNATTENDED=1) pushes only to an afk/ branch,
# because in many repos a push to any other branch is the release trigger.
# Run it in Preflight and again right before every push.
set -u
case ${1:-} in afk/*) echo safe; exit 0 ;; esac
echo "local-only ${1:-}"
exit 1
