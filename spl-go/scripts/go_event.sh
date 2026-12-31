#!/usr/bin/env bash
# go_event.sh <INT> <event> <detail...>
# Appends one line "<ISO UTC time> <event> <detail>" to INT/.spl-go/events.log,
# so a test can read what a run did and when.
# Events: gate, start, worker-end, first-action, merge, stop.
# The log stays out of git (the repo's info/exclude, never .gitignore): a line
# written while the chat merges or rebases must not make INT look changed.
# The STOP file is kept out the same way, so "git add .spl-go" never commits it.
# This script fails, and writes nothing, unless INT is a git checkout and git
# ignores both paths. The gate then answers STOP.
set -u
[ "$#" -ge 2 ] || { echo "usage: go_event.sh <INT> <event> <detail...>" >&2; exit 2; }
int=$1; event=$2; shift 2
top=$(git -C "$int" rev-parse --show-toplevel 2>/dev/null) && [ "$top" -ef "$int" ] ||
  { echo "go_event.sh: $int is not the top of a git checkout, so nothing was written" >&2; exit 1; }
mkdir -p "$int/.spl-go" || exit 1
x=$(git -C "$int" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/info
for f in .spl-go/events.log .spl-go/STOP; do
  git -C "$int" check-ignore -q "$f" && continue
  { mkdir -p "$x"
    [ -s "$x/exclude" ] && [ -n "$(tail -c 1 "$x/exclude")" ] && echo >> "$x/exclude" # end the last line first
    echo "$f" >> "$x/exclude"; } 2>/dev/null
  git -C "$int" check-ignore -q "$f" ||
    { echo "go_event.sh: cannot keep $f out of git, so nothing was written" >&2; exit 1; }
done
printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$event" "$*" >> "$int/.spl-go/events.log"
