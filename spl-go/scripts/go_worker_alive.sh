#!/usr/bin/env bash
# go_worker_alive.sh <pidfile>
# Prints "alive" (exit 0), "dead" (exit 1), or "unknown" (exit 2) for a Codex worker.
# The pid file has two lines: the pid, then that pid's start time as printed by
#   TZ=UTC ps -o lstart= -p <pid>
# Alive means the pid exists AND still has that start time. A pid the system
# gave to another process has a different start time, so it reads as dead and
# is never waited on or stopped. No pid file reads as dead: the launch line
# writes the file before it starts Codex. A file that is there but does not
# hold a pid and a start time reads as unknown, and so does a pid that runs
# while ps cannot give its start time. Unknown is never safe to clean up: the
# worker may still be running. The pid names the wrapper shell around Codex;
# when that shell is gone but its process group still has a member, it is alive.
set -u
f=${1:?usage: go_worker_alive.sh <pidfile>}
squeeze() { set -- $1; echo "$*"; }   # unquoted on purpose: trims and joins spaces
pid=$(sed -n 1p "$f" 2>/dev/null | tr -d '[:space:]')
want=$(squeeze "$(sed -n 2p "$f" 2>/dev/null)")
[ -e "$f" ] || { echo dead; exit 1; }
case $pid in '' | *[!0-9]*) echo unknown; exit 2 ;; esac
case $want in *[0-9]:[0-9][0-9]:[0-9][0-9]*) ;; *) echo unknown; exit 2 ;; esac # not a start time
now=$(squeeze "$(TZ=UTC ps -o lstart= -p "$pid" 2>/dev/null)")
if [ -n "$now" ]; then
  # The second try (no TZ) reads pid files that hold a local start time.
  if [ "$now" = "$want" ] || [ "$(squeeze "$(ps -o lstart= -p "$pid" 2>/dev/null)")" = "$want" ]; then
    echo alive; exit 0
  fi
  echo dead; exit 1 # the pid now belongs to another process, so the old group is empty
fi
# kill -0 also says yes to a thread number. When the number is now a thread of
# another process, the worker is gone, and waiting on it would never end.
tg=$(awk '/^Tgid:/ {print $2}' "/proc/$pid/status" 2>/dev/null || true)
if [ -z "$tg" ] || [ "$tg" = "$pid" ]; then
  kill -0 "$pid" 2>/dev/null && { echo unknown; exit 2; } # it runs, but ps gave no start time
fi
# The wrapper shell is gone. Codex may live on in its process group, whose id
# is that pid (the system does not hand a pid out again while its group lives).
pgrep -g "$pid" >/dev/null 2>&1 && { echo alive; exit 0; }
echo dead; exit 1
