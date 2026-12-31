#!/usr/bin/env bash
# test_go_scripts.sh: checks go_gate.sh, go_worker_alive.sh, go_event.sh, and
# go_push_safe.sh in a temp INT folder. Prints PASS or FAIL per check, exits 1 on the first FAIL. Run it with bash.
set -u
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d) || exit 1
sp=; wp=
trap '[ -n "$sp" ] && kill "$sp" 2>/dev/null; [ -n "$wp" ] && kill -KILL -- "-$wp" 2>/dev/null; rm -rf "$tmp"' EXIT
int="$tmp/int"; run="$int/.spl-go/run.md"; log="$int/.spl-go/events.log"; pf="$tmp/w.pid"
git init -q "$tmp/int" && git init -q "$tmp/int2" || { echo "FAIL: this test needs git"; exit 1; }   # INT is always a git checkout
# check <label> <wanted pattern> <got>; gate [VAR=value ...] runs the gate with that environment
check() { case $3 in $2) echo "PASS $1" ;; *) echo "FAIL $1: wanted [$2], got [$3]"; exit 1 ;; esac; }
gate() { local out rc; out=$(env "$@" bash "$here/go_gate.sh" "$int"); rc=$?; echo "$out" >> "$int.calls"; echo "$out rc=$rc"; }
alive() { local out rc; out=$(bash "$here/go_worker_alive.sh" "$1"); rc=$?; echo "$out rc=$rc"; }

check "gate: no run.md is STOP" "STOP no run.md* rc=1" "$(gate)"
printf 'Started: now\nMax: 1\n' > "$run"
check "gate: plain run.md is GO" "GO rc=0" "$(gate)"
echo "Stopping: yes" >> "$run"
check "gate: Stopping: yes written from outside is STOP" "STOP *Stopping: yes rc=1" "$(gate)"
printf 'Started: now\nNote: not Stopping: yes here\n' > "$run"
check "gate: the words in the middle of a line are not a stop" "GO rc=0" "$(gate)"
touch "$int/.spl-go/STOP"
check "gate: STOP file in .spl-go is STOP" "STOP STOP file */.spl-go/STOP rc=1" "$(gate)"
rm "$int/.spl-go/STOP"; touch "$tmp/halt"
check "gate: file named by SPL_GO_STOP_FILE is STOP" "STOP STOP file */halt rc=1" "$(gate SPL_GO_STOP_FILE="$tmp/halt")"
check "gate: SPL_GO_STOP_FILE naming no file is GO" "GO rc=0" "$(gate SPL_GO_STOP_FILE="$tmp/none")"
echo "Cooldown until: $(( $(date +%s) + 600 ))" >> "$run"
check "gate: cooldown still ahead is STOP" "STOP cooldown until * rc=1" "$(gate)"
printf 'Started: now\nCooldown until: %s\n' "$(( $(date +%s) - 5 ))" > "$run"
check "gate: cooldown already past is GO" "GO rc=0" "$(gate)"
for bad in '3:15 pm' '' '2 000' '99999999999999999999999' '9999999999\nCooldown until: 5' 'soon\nCooldown until: 5' '5\nCooldown until:'; do
  printf 'Started: now\nCooldown until: %b\n' "$bad" > "$run"
  check "gate: cooldown value [$bad] is STOP" "STOP [Cc]ooldown until* rc=1" "$(gate)"
done
printf 'Started: now\n' > "$run"; chmod 000 "$run"   # a root user can still read it, so skip then
[ -r "$run" ] || check "gate: run.md that cannot be read is STOP" "STOP cannot read* rc=1" "$(gate)"
chmod 644 "$run"
if timeout -k 1 1 true 2>/dev/null; then   # these need a timeout command that accepts -k
  check "gate: SPL_GO_GATE exit 0 is GO" "GO rc=0" "$(gate SPL_GO_GATE=true)"
  check "gate: SPL_GO_GATE gets INT as its first argument" "GO rc=0" "$(gate SPL_GO_GATE='test -f "$1/.spl-go/run.md"')"
  check "gate: SPL_GO_GATE exit 3 is STOP" "STOP SPL_GO_GATE said no (exit 3) rc=1" "$(gate SPL_GO_GATE='exit 3')"
  check "gate: SPL_GO_GATE that cannot run is STOP" "STOP SPL_GO_GATE said no (exit 127) rc=1" "$(gate SPL_GO_GATE=/no/such/command)"
  check "gate: SPL_GO_GATE past its time limit is STOP" "STOP SPL_GO_GATE said no (exit 124) rc=1" "$(gate SPL_GO_GATE='sleep 5' SPL_GO_GATE_TIMEOUT=1)"
  check "gate: a STOP file made while SPL_GO_GATE ran is STOP" "STOP STOP file * rc=1" "$(gate SPL_GO_GATE='touch "$1/.spl-go/STOP"')"
  rm -f "$int/.spl-go/STOP"; s=$(date +%s); got=$(gate SPL_GO_GATE='trap "" TERM; sleep 20' SPL_GO_GATE_TIMEOUT=1)
  check "gate: SPL_GO_GATE that ignores TERM is stopped inside 12 seconds" "STOP SPL_GO_GATE said no (exit *) rc=1 fast" "$got $([ $(( $(date +%s) - s )) -lt 12 ] && echo fast || echo slow)"
else
  echo "SKIP the SPL_GO_GATE checks: no timeout command that accepts -k here"
fi
# A timeout command that does not work stands in for a system without GNU timeout.
mkdir "$tmp/bin"; printf '#!/bin/sh\nexit 127\n' > "$tmp/bin/timeout"; chmod +x "$tmp/bin/timeout"
check "gate: SPL_GO_GATE with no usable timeout command is STOP" "STOP no usable timeout command rc=1" "$(gate "PATH=$tmp/bin:$PATH" SPL_GO_GATE=true)"
mkdir -p "$tmp/int2/.spl-go/events.log"; echo "Started: now" > "$tmp/int2/.spl-go/run.md"
check "gate: no GO when the gate event cannot be written" "STOP cannot write* rc=1" "$(int="$tmp/int2"; gate 2>/dev/null)"

stamp='20[0-9][0-9]-[01][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-6][0-9]Z'
calls=$(wc -l < "$int.calls" | tr -d ' ')
check "event: the gate logged every answer" "$calls" "$(grep -c "^$stamp gate " "$log")"
check "event: last gate line is a dated STOP with its reason" "$stamp gate STOP no usable timeout command" "$(tail -n 1 "$log")"
check "event: each GO is logged as a bare GO" "$(grep -c '^GO$' "$int.calls")" "$(grep -c "^$stamp gate GO\$" "$log")"
bash "$here/go_event.sh" "$int" start T1-a1 codex bulk
check "event: go_event.sh appends one dated line" "$stamp start T1-a1 codex bulk" "$(tail -n 1 "$log")"
check "event: nothing was lost or doubled" "$(( calls + 1 ))" "$(wc -l < "$log" | tr -d ' ')"
check "event: fewer than two arguments is an error" "rc=2" "$(bash "$here/go_event.sh" "$int" 2>/dev/null; echo "rc=$?")"
git init -q "$tmp/repo" && bash "$here/go_event.sh" "$tmp/repo" stop test && bash "$here/go_event.sh" "$tmp/repo" stop test
touch "$tmp/repo/.spl-go/STOP"; x="$tmp/repo/.git/info/exclude"
check "event: the log and the STOP file are kept out of git, each listed once" "1 1 " "$(grep -c '^.spl-go/events.log$' "$x") $(grep -c '^.spl-go/STOP$' "$x") $(git -C "$tmp/repo" status --porcelain)"
# An exclude file that cannot be written: nothing may be logged, and the gate must say STOP.
git init -q "$tmp/repo2"; rm -rf "$tmp/repo2/.git/info/exclude"; mkdir -p "$tmp/repo2/.git/info/exclude" "$tmp/repo2/.spl-go"
echo "Started: now" > "$tmp/repo2/.spl-go/run.md"
check "event: fails when the paths cannot be kept out of git" "rc=1" "$(bash "$here/go_event.sh" "$tmp/repo2" stop test 2>/dev/null; echo "rc=$?")"
check "gate: STOP when the paths cannot be kept out of git" "STOP cannot write* rc=1" "$(int="$tmp/repo2"; gate 2>/dev/null)"
# An exclude file whose last line has no line end: the new rule must not join the old one.
git init -q "$tmp/repo3"; mkdir -p "$tmp/repo3/.git/info"; printf 'old-rule' > "$tmp/repo3/.git/info/exclude"
bash "$here/go_event.sh" "$tmp/repo3" stop test 2>/dev/null; rc=$?; x="$tmp/repo3/.git/info/exclude"
check "event: a rule is added on its own line" "rc=0 1 1" "rc=$rc $(grep -cx 'old-rule' "$x") $(grep -cx '.spl-go/events.log' "$x")"
# A plain folder is not an INT: nothing may be logged, and the gate must say STOP.
mkdir -p "$tmp/plain/.spl-go"; echo "Started: now" > "$tmp/plain/.spl-go/run.md"
check "event: fails in a folder that is not a git checkout" "rc=1" "$(bash "$here/go_event.sh" "$tmp/plain" stop test 2>/dev/null; echo "rc=$?")"
check "gate: STOP in a folder that is not a git checkout" "STOP cannot write* rc=1" "$(int="$tmp/plain"; gate 2>/dev/null)"

sleep 60 & sp=$!
{ echo "$sp"; TZ=UTC ps -o lstart= -p "$sp"; } > "$pf"
check "alive: live pid with its own start time" "alive rc=0" "$(alive "$pf")"
{ echo "$sp"; ps -o lstart= -p "$sp"; } > "$pf"
check "alive: old pid file with a local start time" "alive rc=0" "$(alive "$pf")"
printf '%s\nThu Jan  1 00:00:00 1970\n' "$sp" > "$pf"
check "alive: reused pid, different start time" "dead rc=1" "$(alive "$pf")"
echo "$sp" > "$pf"
check "alive: no start time on line 2 is unknown" "unknown rc=2" "$(alive "$pf")"
{ echo "$sp"; TZ=UTC ps -o lstart= -p "$sp"; } > "$pf"
mkdir "$tmp/nops"; printf '#!/bin/sh\nexit 1\n' > "$tmp/nops/ps"; chmod +x "$tmp/nops/ps"   # a ps that cannot answer
check "alive: the pid runs but ps cannot give its start time is unknown" "unknown rc=2" "$(PATH="$tmp/nops:$PATH" alive "$pf")"
kill "$sp"; wait "$sp" 2>/dev/null; sp=
check "alive: the worker has ended" "dead rc=1" "$(alive "$pf")"
if [ -d /proc/self/task ] && command -v python3 >/dev/null; then   # the number now belongs to a thread of another process
  python3 -c 'import threading,time; t=threading.Thread(target=time.sleep,args=(20,)); t.start(); print(t.native_id,flush=True)' > "$tmp/tid" & sp=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$tmp/tid" ] && break; sleep 0.3; done
  { cat "$tmp/tid"; echo "Mon Jan  1 00:00:00 2024"; } > "$pf"
  check "alive: the number is a thread of another process" "dead rc=1" "$(alive "$pf")"
  kill "$sp" 2>/dev/null; sp=
fi
check "alive: no pid file" "dead rc=1" "$(alive "$tmp/none.pid")"
printf 'not-a-pid\nx\n' > "$pf"
check "alive: line 1 is not a number is unknown" "unknown rc=2" "$(alive "$pf")"
: > "$pf"
check "alive: an empty pid file is unknown" "unknown rc=2" "$(alive "$pf")"
if command -v setsid >/dev/null 2>&1; then   # a wrapper shell that dies while its child lives on
  setsid bash -c 'printf "%s\n%s\n" $$ "$(TZ=UTC ps -o lstart= -p $$)" > "$0.tmp"; mv "$0.tmp" "$0"; sleep 30 & wait' "$tmp/w2.pid" &
  until [ -s "$tmp/w2.pid" ]; do sleep 0.1; done
  wp=$(sed -n 1p "$tmp/w2.pid"); kill -KILL "$wp"; sleep 0.3
  check "alive: the wrapper shell died but its child lives on" "alive rc=0" "$(alive "$tmp/w2.pid")"
  kill -KILL -- "-$wp"; wp=; sleep 0.3
  check "alive: the wrapper and its whole group have ended" "dead rc=1" "$(alive "$tmp/w2.pid")"
fi

# go_push_safe.sh: a run nobody is watching pushes only to a branch named afk/...
safe() { local out rc; out=$(bash "$here/go_push_safe.sh" "$@"); rc=$?; echo "$out rc=$rc"; }
check "push: afk/x is safe" "safe rc=0" "$(safe afk/x)"
check "push: main is local only" "local-only main rc=1" "$(safe main)"
check "push: an empty branch name is local only" "local-only* rc=1" "$(safe '')"
check "push: no branch name is local only" "local-only* rc=1" "$(safe)"
check "push: xafk/y is local only" "local-only xafk/y rc=1" "$(safe xafk/y)"
echo "ALL PASS"
