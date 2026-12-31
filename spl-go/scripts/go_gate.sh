#!/usr/bin/env bash
# go_gate.sh <INT>
# Prints exactly "GO" (exit 0) or "STOP <reason>" (exit 1), and logs the answer
# as a "gate" event. GO is printed only after its event line is written. Run it
# right before every start. Anything but GO means start nothing. It reads the
# disk and the environment, never the chat's memory, so a stop from outside holds.
#
# STOP when any of these is true:
#   - INT/.spl-go/run.md is missing or cannot be read (Preflight writes it)
#   - run.md has a line starting "Stopping: yes"
#   - INT/.spl-go/STOP exists, or the file named by $SPL_GO_STOP_FILE exists
#   - run.md has a line "Cooldown until: <N>" with N still ahead. N is whole
#     seconds since 1970, as printed by: date +%s. No line is fine. A line with
#     anything else (empty, spaces inside, letters, over 12 digits) means STOP.
#     With several lines, every one counts.
#   - $SPL_GO_GATE is set and that command does not exit 0 within 60 seconds.
#     This is the yes or no of a script that starts these chats. It runs as:
#       sh -c "$SPL_GO_GATE" go_gate <INT>
#     An error or a timeout counts as no. A command that ignores the stop
#     signal is killed 5 seconds later, and that is a no too. This needs a
#     timeout command that accepts -k (GNU); without one the answer is STOP.
#     SPL_GO_GATE is optional: set it only from a script that starts these chats.
#     After a yes, the disk checks above run once more, so a stop written while
#     the command ran still holds. SPL_GO_GATE_TIMEOUT (seconds) exists so the
#     test can prove the limit quickly; leave it unset in real runs.
set -u
int=${1:?usage: go_gate.sh <INT>}
here=$(dirname "$0")
run="$int/.spl-go/run.md"
stop() {
  echo "STOP $*"
  bash "$here/go_event.sh" "$int" gate "STOP $*"
  exit 1
}
local_stops() { # every stop that lives on this machine's disk
  [ -f "$run" ] || stop "no run.md at $run"
  text=$(cat "$run" 2>/dev/null) || stop "cannot read $run"
  printf '%s\n' "$text" | grep -q '^Stopping: yes' && stop "run.md says Stopping: yes"
  [ -e "$int/.spl-go/STOP" ] && stop "STOP file $int/.spl-go/STOP"
  [ -n "${SPL_GO_STOP_FILE:-}" ] && [ -e "$SPL_GO_STOP_FILE" ] && stop "STOP file $SPL_GO_STOP_FILE"
  now=$(date +%s)
  while IFS= read -r cool; do # every Cooldown line counts, an empty one too
    case $cool in 'Cooldown until:'*) ;; *) continue ;; esac
    cool=${cool#Cooldown until:}
    cool=${cool#"${cool%%[![:space:]]*}"}; cool=${cool%"${cool##*[![:space:]]}"} # trim both ends
    case $cool in
      '' | *[!0-9]* | ?????????????*)
        stop "Cooldown until: must be seconds since 1970 (date +%s), found [$cool]" ;;
    esac
    [ "$cool" -gt "$now" ] && stop "cooldown until $cool"
  done <<EOF
$text
EOF
}
local_stops
if [ -n "${SPL_GO_GATE:-}" ]; then
  timeout -k 1 1 true 2>/dev/null || stop "no usable timeout command"
  { timeout -k 5 "${SPL_GO_GATE_TIMEOUT:-60}" sh -c "$SPL_GO_GATE" go_gate "$int"; } >/dev/null 2>&1 ||
    stop "SPL_GO_GATE said no (exit $?)"
  local_stops # a stop written while that command ran still counts
fi
# The event is written first: a GO that left no line in the log is a STOP.
bash "$here/go_event.sh" "$int" gate GO || { echo "STOP cannot write the gate event"; exit 1; }
echo GO
