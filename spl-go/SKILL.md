---
name: spl-go
description: >-
  Assesses the current repo (what it is, what was done lately, what is still
  left), ranks and plans the next work, then keeps progress going: this chat
  becomes an orchestrator that hands each task to a subagent or a Codex worker
  in its own git worktree, checks the evidence itself, gets an independent
  review, merges, pushes, and starts the next task, while asking for missing facts
  without ever stopping. Use when the user says "go", "/spl-go", "keep going",
  "work the list", "what's left, then do it", "burn down the tasks", or
  "orchestrate this repo". Do not use for a one-off task
  in this chat with no repo progress in mind, an overnight run on its own branch
  with no chat open (use /spl-afk), or approving a plan just proposed (use
  /spl-recommended).
version: "2.5"
last_updated: "2026-12-13"
user_invocable: true
model: inherit
effort: high
---

# /spl-go: Assess the Repo, Then Keep It Moving

Assess the current repo: what it is, what was done lately, and above all what is
still left. Rank it, plan it, then act, and keep making progress on what is
already known.

The chat plans, dispatches, checks, and merges. Workers do the work. Each
finished task costs the chat about 3 lines, not a full task's worth of reading,
so one chat can carry a long list.

## Modes

| Invocation | Does |
|---|---|
| `/spl-go` | Start or resume the run in the current repo |
| `/spl-go --max N` | Up to N workers at once (default 2, cap 3) |
| `/spl-go --hours H` | Stop dispatching after H hours (default 8) |
| `/spl-go --dry-run` | Preflight, assessment, and the first wave's briefs, no dispatch |
| `/spl-go T12 T15` | Work only these task ids |

## Operating Doctrine

1. **The chat never does the work.** It reads task summaries, writes briefs,
   runs checks, merges. It never edits product code, never reads a worker's
   transcript or full log, and reads command output by tail only (20 lines).
   Why: every line the chat reads stays in its context for the whole run.
2. **Disk is the memory.** Everything needed to resume lives in the
   integration checkout's `.spl-go/` and `.taskmaster/`. After a context
   summary, re-read `.spl-go/run.md` (active rows only) before the next step.
3. **A worker's "done" is a claim.** A task is done only after the chat reruns
   its checks on the exact commit that gets pushed, and a
   reviewer that did not build it (another company's model when there is one)
   passed that commit.
4. **One worker, one worktree, one branch.** Never a shared writable checkout.
   Workers never write the main checkout or the integration checkout.
5. **Keep going.** No menus, no "should I". A blocked task is parked and the
   next one starts. Stop only for the reasons in Stop Rules.
6. **Decide, log, move.** A choice that can be undone: take the option you
   would recommend, add one line to `docs/DECISIONS.md` (date, question, pick,
   why), and keep going. Asking about these costs more than the rare redo. Ask only a one-way choice (Lane 3 in
   `references/undo-first.md`).
7. **Ask without stopping.** A fact only the user has goes on the "Needs from
   the user" list in run.md, with the task it blocks. Work that can go ahead on a
   stated assumption goes ahead, marked `[ASSUMPTION]` in the brief. Work that
   cannot is parked `blocked`. A choice that can be undone never goes on this
   list: it is decided under 6. Raise an ask as a question once, in the reply where it first
   comes up, then again only when it blocks all the work left.
8. **[hard] The start gate.** Right before every start, run
   `bash ~/.claude/skills/spl-go/scripts/go_gate.sh INT`
   and read its one line. A start is anything that sets a model working: a
   worker's first try, a retry, a split, the assessment, a review, a respawn
   on another model, a try after a cooldown.
   - `GO`: log it with `go_event.sh INT start <attempt> <kind>`, then start
     that one thing. Attempt is `T<id>-a<n>`, or `-` when there is none.
     Kind is one of codex, codex-bulk, opus, sonnet, fable, review, split,
     assess.
   - Anything else (`STOP <reason>`, an error, no output): start nothing.
   - One answer covers one start. Never reuse an earlier `GO`, and never
     decide from what the chat remembers.
   - After a `STOP`: for a cooldown, keep one timer running and ask the gate
     again when it ends. For any other reason, stop starting, let running
     workers finish, and go to Close Out. Never remove the line or the file
     that said stop; whoever put it there removes it.

   Why: the stop comes from outside the chat (a line in run.md, a `STOP`
   file, the yes or no of a script that started this chat). A chat that goes by
   memory misses it and starts one more retry or task.

## Files and Checkouts

| Path | Holds |
|---|---|
| `<main>` | The user's own checkout. The run never writes it; at the end it is fast-forwarded only if its tree is clean (another session may be working there). |
| `<repo parent>/.worktrees/<repo>-go/` | The integration checkout (`INT`), detached at the branch tip. All merges and all bookkeeping commits happen here. |
| `INT/.taskmaster/tasks/tasks.json` | The to-do list (Task Master's file format), the one authority on what is left. Read and change it only through `scripts/go_tasks.py`. |
| `INT/.spl-go/run.md` | Settings, `Checks:`, `Remote:`, counters, and the ACTIVE attempt rows only |
| `INT/.spl-go/history.md` | Finished attempt rows, appended, never re-read during the run |
| `INT/.spl-go/events.log` | One dated line per gate answer, start, worker end (Codex workers only; a subagent's end is its notification), first action, merge, and stop. Only `scripts/go_event.sh` writes it. Git never tracks it; Close Out copies it to the logs folder. |
| `INT/.spl-go/STOP` | An empty file anyone may create to stop new starts (Doctrine 8). Git never tracks it, and Close Out never removes INT while it exists. |
| `INT/.spl-go/briefs/T<id>-a<n>.md` | The contract each worker reads (`references/worker-brief.md`) |
| `INT/.spl-go/results/T<id>-a<n>.json` | Each worker's result, copied from its worktree |
| `<repo parent>/.worktrees/<repo>-T<id>-a<n>/` | One worker's checkout, removed after merge |
| `<repo parent>/.worktrees/.spl-go-logs/<repo>/` | Command and worker logs, outside every repo |

`go_tasks.py` runs as `python3 ~/.claude/skills/spl-go/scripts/go_tasks.py --repo INT ...`.
`go_gate.sh`, `go_event.sh`, `go_worker_alive.sh`, and `go_push_safe.sh` run as `bash ~/.claude/skills/spl-go/scripts/<name> ...`.

## Phase 1: Preflight (once per run)

1. `git -C <main> rev-parse --show-toplevel`. Read `docs/handoff.md` and
   `CLAUDE.md`, if they exist, by section, not whole.
2. **Remote.** `git -C <main> rev-parse --abbrev-ref @{u}` names the upstream
   remote and branch. None, or its branch name is not the local branch name (a
   feature branch that tracks `main`): the run is local only (merges, no pushes);
   say so in the reply. Write the push list to run.md as `Remote:`: the upstream,
   plus every other remote that fetched without error and already has the branch.
   Every push in this run goes to that list and nowhere else. When env `SPL_UNATTENDED` is
   `1`, the run pushes only to a branch named `afk/...`: run
   `go_push_safe.sh <branch>` with the upstream branch name here, and again
   right before every push. Every unattended push names its destination in
   full, `git push <remote> HEAD:refs/heads/<branch>`, never the bare branch
   name: a `remote.<name>.push` setting can send it elsewhere. Anything but
   `safe`: this run is local only
   (merges, no pushes). Write `Remote: none (unattended, not an afk/ branch)`
   to run.md, say so in the reply, and Close Out and wrap-up push nothing.
   Why: in many repos a push is itself the release trigger, and nobody is
   watching.
3. **Integration checkout.** `git fetch --all --prune --tags`, then create INT if
   missing: `git -C <main> worktree add --detach <INT> <remote>/<branch>` (local
   only: `<branch>`). If INT exists and holds `.spl-go/STOP`: push nothing,
   start nothing, say in the reply that the STOP file is there and that a
   person removes it, and end here, before any settings commit, push, or
   Close Out. Otherwise, if INT exists, fast-forward it to the remote tip.
4. **Resume check.** `--dry-run`: only read run.md and list its active rows;
   change, merge, and push nothing. Otherwise, if `INT/.spl-go/run.md` exists, first remove a
   `Stopping: yes (run: ...)` line left by an earlier run: this skill wrote it
   (Stop Rules), and left in place it would stop this run too. Leave a bare
   `Stopping: yes` line alone: the start gate says STOP until its owner
   removes it. Say so in the reply, tell the reader to remove the line to
   restart, and start nothing. Then
   reconcile every active row before anything new (Phase 5). Also replay any
   `docs/undo-log.md` row still at `started` (`references/undo-first.md`).
5. **Find the list.** No task file yet: make an empty one, never over an
   existing one:
   `f=INT/.taskmaster/tasks/tasks.json; [ -e "$f" ] || { mkdir -p "${f%/*}" && echo '{"master":{"tasks":[]}}' > "$f"; }`
   Then `go_tasks.py summary`. Also seed from `docs/handoff.md`
   "What Still Needs To Be Done" and the last numbered next steps in this chat,
   with `go_tasks.py add`, skipping titles already on the list.
6. **Find the checks.** The repo's own test, lint, and build commands from
   `package.json`, `Makefile`, `pyproject.toml`, or `CLAUDE.md`. Run them once
   in INT. Write them to run.md as `Checks:`. Red on the base: the first task is
   "make the checks green", nothing else runs before it.
7. `--dry-run`: write run.md, push nothing, start no model. Read the Phase 1.5
   sources yourself, by section, write the first briefs, show them, and end here.
   Otherwise write run.md settings (start time, `--max`, `--hours`), commit in INT, push. Unattended: `go_push_safe.sh <branch>`
   first, and push only on `safe`, as
   `git push <remote> HEAD:refs/heads/<branch>`.

## Phase 1.5: Assess (each new run)

Skip only when `INT/.spl-go/assessment.md` is under 24 hours old.

1. Run the start gate (Doctrine 8), then dispatch one read-only subagent
   (`model: "opus", effort: "high"`, background: it weighs what is left and
   ranks it, judgment and no code) with the worker rules from the brief template. It reads what exists of `README.md`,
   `docs/PRD.md`, `docs/INTENT.md`, `CLAUDE.md`,
   `docs/handoff.md`, `docs/DECISIONS.md`, the newest `.aichats/` entry,
   `git log --oneline -30`, `TODO`/`FIXME` markers, and the Checks results, and
   writes `INT/.spl-go/assessment.md`, 60 lines at most:
   - what the repo is and who it is for (2 lines);
   - what was done in the last 2 weeks (5 lines);
   - what is still left, each item with where it was found;
   - the ranked next tasks, each as one `go_tasks.py add` line with
     `--priority` and `--verify`;
   - facts only the user can give, each with the task it blocks.
   It replies with the 10-line top of that file only.
2. The chat runs the `add` lines for items not already on the list (match by
   title), and copies the facts into "Needs from the user" in run.md.
3. Rank: red checks first, then tasks that unblock the most other tasks, then
   work toward the goals in `docs/INTENT.md` and `docs/PRD.md`, then cleanup.
   Set priorities with `go_tasks.py prio <id> <high|medium|low>`, existing
   tasks included, so `next` returns that order.
4. Still no runnable task: say so with the assessment's top lines and the
   "Needs from the user" list, then go to Close Out.

## Phase 2: Pick and Size

`go_tasks.py next --n <free slots + 2>`. For each pick, `go_tasks.py show <id>`
(trimmed, for the chat).

- **Size test:** one sentence, one observable result, one command that proves
  it, 15 to 45 minutes of work. Fails: run the start gate, then dispatch a
  read-only opus subagent (`model: "opus", effort: "high"`) to split it. It returns
  `go_tasks.py add ... --parent <id>` lines; run them. The
  parent now waits on its children and comes back as a short task that checks
  the parent's own acceptance once they are done, so tasks that depend on the
  parent stay linked.
- **Parallel test:** two tasks run at once only when their owned file lists do
  not overlap and neither touches a lockfile, a schema, a migration, a shared
  config, or a running service, database, or port. Otherwise one after the other.

## Phase 3: Dispatch

For each task that passed both tests, up to `--max` at once:

1. Add the attempt row to run.md as `starting` (task, attempt, worktree,
   branch, worker kind), commit in INT. A crash after this point is
   recoverable; a crash before it left nothing behind.
2. `git -C INT worktree add <repo parent>/.worktrees/<repo>-T<id>-a<n> -b go/T<id>-a<n> HEAD`
3. Write the brief from `references/worker-brief.md`. Append the task with
   `go_tasks.py show <id> --full >> <brief>`, so the full task text reaches the
   worker without passing through the chat.
4. Run the start gate (Doctrine 8). Not `GO`: remove the new worktree and
   branch (`git worktree remove --force`, `git branch -D`; both are empty, so
   Lane 1), drop the row, commit, and start nothing. `GO`: log the `start`
   event, then start the worker from the table in `references/worker-brief.md`
   in the background (`Agent` with `run_in_background: true` and the `model`
   and `effort` its row names, both on every call, or Bash with
   `run_in_background: true` for the Codex launch line, which writes its pid
   file `<logs>/T<id>-a<n>.pid` first and its own `worker-end` event last).
5. Row to `running` with the handle (agent name or pid); `go_tasks.py set <id> in-progress`.

Then end the turn the way "The Loop" below says.

## The Loop: what wakes the chat

The chat does nothing between turns, so every turn must leave something
behind that will wake it. Three things do:

1. **A worker finishing.** Background subagents and background Bash commands
   send a notification when they end, and that starts a new turn. The Codex
   launch line waits for its worker, so its notification means the worker has
   ended.
2. **The heartbeat.** Every turn that ends with workers running also starts
   one background timer: Bash `sleep 1200` with `run_in_background: true`.
   Only one at a time; if one is already running, start none. When it ends,
   the chat runs the stall check below, refills free slots, and starts a new
   timer if workers are still running. Why: a hung worker sends no
   notification, and without a timer the run would sit still forever.
3. **The cooldown timer** after a rate limit (Stop Rules).

Before ending any turn, in this order:

- A row is `review-pending`: ask the start gate. `GO`: redo Phase 4 from step
  3 for that attempt before any worker starts. `STOP` for a cooldown: make
  sure one timer is running and end the turn. Why: its worker already ended,
  so nothing else will wake that review.
- Runnable tasks exist and a slot is free: go to Phase 3 now. Its start gate
  decides whether anything starts, never this list and never the chat's memory.
- Workers are running, or the gate named a cooldown: make sure one timer is
  running.
- No worker is running, and either no task is runnable or the gate said
  `STOP` for a reason other than a cooldown: this is the end, go to Close Out.
  Never for a cooldown while a row is `review-pending`.

Never end a turn with runnable tasks, free slots, and no gate answer from this
turn.

**Stall check** (each heartbeat): first collect any result files, so a
worker that just finished is never stopped. Then a `running` row older than 60
minutes whose log and commits did not change in the last 20 minutes is stuck:

1. Mark the row `stopping`. Its slot stays taken.
2. Codex: only if `go_worker_alive.sh <pid file>` prints `alive`
   (it matches the pid on line 1 against the start time on line 2, so a reused
   pid, which belongs to something else, is never stopped), stop the whole
   process group: `kill -TERM -- -$(sed -n 1p <pid file>)`, wait up to 30
   seconds for the script to print `dead`, then
   `kill -KILL -- -$(sed -n 1p <pid file>)`. Subagent: the `TaskStop` tool.
3. Only once the worker is confirmed gone: free the slot and apply the retry
   rule. Not confirmed: leave the row `stopping` and check again next heartbeat.

The loop runs only while this chat is open. Closing the chat ends it; running
`/spl-go` again in a new chat picks up from disk (Phase 5).

## Phase 4: Check, Review, Merge (each time a worker finishes)

Before anything else for this attempt, log it:
`go_event.sh INT first-action T<id>-a<n>`. Why: the log then shows
how long finished work waited.

Then, in the worker's worktree, every step chained with `&&`:

1. **Result.** Copy `.spl-go-result.json` to `INT/.spl-go/results/`, then delete
   it from the worktree. Status must be `submitted`, and its `commit` must equal
   `git rev-parse HEAD`. `failed` or `blocked`: skip to the retry rule.
2. **Clean.** `git status --porcelain --untracked-files=no` is empty (no
   uncommitted change to a tracked file), then `git clean -fdq` removes untracked
   files that are not ignored, so the checks run on committed files only. The
   worktree is throwaway and its work is in commits, so this is Lane 1.
3. **Rebase first.** `git rebase <INT HEAD>`. A conflict: `git rebase --abort`
   and give the task attempt n+1 with "rebase onto <sha>" in the brief.
4. **Scope.** `git diff --name-only <INT HEAD>...HEAD` lists only owned files.
   The main checkout's `git status --porcelain` is unchanged since dispatch.
5. **Evidence.** Rerun each "Done means" command and the Checks line on this
   rebased commit, output to a log, tail only. Never trust the worker's codes.
6. **Review** this same rebased commit. Docs-only change: no review. Logic
   change: a review is a start, so run the start gate first (Doctrine 8). Not
   `GO`: set the row to `review-pending`, leave the worktree, and stop here.
   After a cooldown this same chat retries the review when the gate reopens
   (The Loop). After any other stop the row stays active, so Close Out keeps
   INT, and the next run picks the attempt up in Phase 5. `GO`:
   a reviewer that did not build it (table in `references/worker-brief.md`).
   Findings: attempt n+1 on the same branch with the findings in the brief.
7. **Merge.** In INT: `git merge --ff-only go/T<id>-a<n>`, then
   `go_event.sh INT merge T<id>-a<n> <sha>`, `go_tasks.py set <id> done`,
   follow-ups become tasks with `go_tasks.py add`,
   move the row to history.md, commit `.spl-go/` and `.taskmaster/` by explicit
   path, and push `HEAD:refs/heads/<branch>` to each remote on the `Remote:` list, never forced. Unattended:
   `go_push_safe.sh <branch>` first, and push only on `safe`, as
   `git push <remote> HEAD:refs/heads/<branch>`.
8. **Push rejected** (someone else pushed): in INT, `git fetch <remote>` and
   `git rebase <remote>/<branch>`, then rerun steps 5 and 6 on the result: it is a
   new commit. Push again once; a second rejection parks the task as `blocked`.
   When env `SPL_UNATTENDED` is `1`, none of that: a rejected push is never
   rebased or retried. `go_tasks.py set <id> blocked`, one line in run.md with
   the reason "push rejected", create the file `INT/.spl-go/STOP` (a person
   removes it; the run's own stop line would be cleared by the next run), keep
   INT, and push nothing more: the run is local only from here.
9. **Clean up.** `git worktree remove --force` the worker's checkout and
   `git branch -D` its branch, both only after step 7 merged it (Lane 1). Back to Phase 2 to refill the slot.

**Retry rule.** A failed step gives attempt n+1 with the failure in the
brief. Every attempt n+1 is a start, so the start gate runs first. A `STOP`
from the start gate is never a failed step and never uses up an attempt. Two
failed attempts: `go_tasks.py set <id> blocked`, one line in
run.md, move on.

## Phase 5: Resume (a new chat, or after a crash)

For each active row in run.md, decide whether its worker is alive before
touching its branch:

- `starting`: the crash came during launch, so the worker may or may not be
  running. Check the same evidence as below (`go_worker_alive.sh` on its pid
  file, result file, commits). Only with none of the three: remove its
  worktree and requeue.
- `running`, Codex: alive when `go_worker_alive.sh <pid file>` prints `alive`.
  Never run `kill -0` on the file itself: it holds two lines (the pid, then
  its start time). Alive: wait for it. Dead: go on below.
- `running`, subagent: alive only in the same chat that started it (it will
  notify). In a new chat it is dead.
- Dead with a result file: Phase 4. Dead with commits but no result: Phase 4
  from step 2, treating the commits as unverified. Dead with neither: mark
  `lost`, remove the worktree, requeue as attempt n+1.
- `go_worker_alive.sh` prints `unknown` (the pid file is there but cannot be
  read): never clean up. Leave the row, the worktree, and the branch alone,
  count the slot as taken, and put it on the "Needs from the user" list. Why:
  the worker may still be running.
- `review-pending`: the worker ended and its checks passed, but the review has
  not run. Redo Phase 4 from step 3.

## Destructive Steps

Destructive steps are fine when a proven way to reverse them exists first. The full rule is `references/undo-first.md`. In short:

- Lane 1, the tool keeps an undo (a tag before a reset, a merged branch): do it.
- Lane 2, make the undo first: `scripts/undo_snapshot.py save --slug <name> <path>`
  backs up, restores to scratch, and checks every file's hash and mode. Only on
  exit 0, with a `started` row in `docs/undo-log.md`, does the step run. Then
  check the result whatever the step returned.
- Lane 3, no backup can undo it (anything sent to people, money, secrets,
  client-visible, any SSH host or shared server, force push to a shared branch,
  repo create or delete, storage you cannot back up elsewhere): the task is parked and
  one question asks.

Workers follow the same lanes; their brief says so.

## Stop Rules

Stop dispatching, let running workers finish, then close out, when:

- no task can move: every task is `done`, `blocked`, `deferred`, or
  `cancelled`, and no worker is running. Tasks blocked only on the user stay
  on the "Needs from the user" list in the final reply;
- the `--hours` limit is reached;
- the start gate says `STOP` for a reason other than a cooldown. Someone
  outside stopped the run: a bare `Stopping: yes` line in run.md, the file
  `INT/.spl-go/STOP`, the file named by env `SPL_GO_STOP_FILE`, or a no from
  the command in env `SPL_GO_GATE`. Both are optional, for a script that starts
  these chats;
- three tasks in a row failed both attempts (something larger is wrong);
- a check on the base branch turns red after a merge (stop and fix that first);
- the user says stop.

An empty list is not a stop by itself. First run Phase 1.5 again (handoff,
open tasks, follow-ups from this run) and add every
task that does not need a fact from the user. Close out only when that refill
finds nothing. Why: a run that waits on the user while other work is possible
wastes hours.

When the run stops itself (any reason in this section except a `STOP` that
came from outside), first add the line `Stopping: yes (run: <reason>)` to
run.md, starting at the first column. The start gate reads it from disk, so
nothing starts after it, in this chat or in a new one. That covers reviews
too: an attempt that finishes after the stop waits for the next run.

A rate limit or credit wall is a model swap, never a stop: fable to opus, opus
to sonnet, Codex to a Claude worker, Claude to a Codex worker when `codex` is
installed and the code may go to it. The respawn names its effort
too: opus at xhigh, sonnet at high. The respawn is a start, so the
start gate runs first. If nothing is left to swap to, add the line
`Cooldown until: <N>` to run.md, starting at the first column, where N is
`$(( $(date +%s) + 900 ))`. The gate reads N as seconds since 1970 and treats
any other text there as STOP. Then start a background `sleep 900` as a timer,
and ask the gate again when it ends.

A long run is not a stop reason. The chat summarizes itself when full; disk
holds the state (Doctrine 2).

## Close Out

1. Log `go_event.sh INT stop <reason>`. Anything left `blocked` or `deferred`:
   write it in INT's `docs/handoff.md` under "What Still Needs To Be Done", task id
   and one line each (`/spl-hand-off` when it is installed, else by hand). Commit it
   in INT by explicit path and push it under the push rules above.
2. Run the Checks once more in INT on
   the pushed head. Close Out pushes nothing in a local-only run. If `<main>`
   has a clean tree, `git -C <main> merge --ff-only <INT HEAD>`. Otherwise, and
   always in a
   local-only run, first keep the work on a branch:
   `git -C INT branch go/done-<YYYY-MM-DD-HHMM> HEAD`, and name it in the reply.
   Then decide whether INT stays. Keep INT in place when run.md still has an
   active row (an attempt running or `review-pending`), an outside stop is in
   place (the file `INT/.spl-go/STOP`, or a `Stopping: yes` line in run.md
   that is not the run's own), or an unattended push was rejected. Why: Phase
   5 needs the rows and result files on INT's disk, some not yet committed,
   and removing INT would delete the STOP file and lift the stop. Only with none of the three: copy
   the event log out (removing INT deletes it) with
   `mkdir -p <logs> && cat INT/.spl-go/events.log >> <logs>/events.log`, and
   remove INT with `git worktree remove` only if that copy succeeded.
3. Run `/spl-wrapup` when it is installed. It writes the session record,
   commits, and pushes. Tell it in the call to push only to the remotes on the
   `Remote:` list. Not installed: step 1 already saved the handoff.
   First run `echo "${SPL_UNATTENDED:-}"`. If it prints `1`, nobody is watching
   this run: tell wrap-up in the call to skip its board sync and its stakeholder
   update, and to deploy nothing (list what is built but not live in the
   handoff instead). Do
   none of the three yourself. In a local-only run, or after a rejected push,
   also tell it to push nothing. Why: a run nobody watches must not change a
   board, send mail, or deploy.

## Reply Shape

Short, one item per thing. Per finished task: one
item, `T<id> done: <what changed>, checks <n>/<n>, reviewed by <who>, <sha>`.
Per blocked task: one item with the reason. A new "Needs from the user" ask is
one question, once, with the task it blocks and the assumption the run is using
meanwhile (Doctrine 7). The first reply of a run also carries 3 items from the
assessment: what the repo is, what was done lately, the top 3 tasks.
The last line names how many tasks are done, running, and left.

## Defaults

| Setting | Default |
|---|---|
| Model and effort | `inherit` (the main session's model), `high`: judgment-heavy orchestration |
| Task authority | `.taskmaster/tasks/tasks.json`, made in Preflight when missing |
| Workers at once | 2, cap 3 |
| Hours per run | 8 |
| Attempts per task | 2 |
| Integration | rebase in the worktree, push without force to each remote on the `Remote:` list |

## Examples

### Typical
Repo with 6 pending tasks. Preflight finds `bun test` and `bun run check`.
Tasks 4 and 7 own different folders: two workers start (Codex on 4, it has an
exact spec; opus on 7, an unclear bug). The reply is 6 lines and says two workers are running. Task 4
finishes: checks rerun green, a Claude reviewer passes it, it is merged and pushed to
origin, task 9 starts in the free slot.

### Edge
A new chat resumes. Row T7-a1 is `running`, a Codex worker, and its pid is
gone. No result file, two commits on `go/T7-a1`. The chat runs Phase 4 from
the Clean step, treating the commits as unverified, and continues.

### Wrong (and why)
The chat opens `src/auth.ts` to "just fix the small thing" itself, then reads a
400-line test log. Wrong: the chat's context now carries both for the rest of
the run. Brief a worker; read the last 20 lines.

## Verification

A run is done only when: `go_tasks.py summary` shows no `pending` or
`in-progress` task, every `done` task has a row with the checks rerun by the
chat and a reviewer named, the pushed head passes the Checks, and
`git ls-remote` shows each remote at that head. If something cannot be checked,
say what in the last line of the reply.

## Boundaries

| Neighbor | Owns |
|---|---|
| `/spl-afk` | Unattended overnight runs on a branch, driven by a bash loop |
| `/spl-recommended` | "Go with it" after a proposed plan |
| `/spl-wrapup` | The end-of-session record; `/spl-go` calls it, never rewrites it |
