# /spl-go

Looks over the repo first: what it is, what was done lately, and what is
still left. Then it ranks the work and works through it from start to finish. The chat you type in
becomes the manager. It hands each task to a worker, checks the work itself,
gets a fresh reviewer that did not build it to check the change, merges it, pushes it, and starts
the next task. The chat never does the work itself, so its memory fills slowly
and one chat can finish a long list.

## Quick start

Open a chat in the repo and type:

```
/spl-go
```

Other forms:

| Command | What it does |
|---|---|
| `/spl-go` | Start, or pick up where the last run stopped |
| `/spl-go --max 3` | Run up to 3 workers at once (default 2, never more than 3) |
| `/spl-go --hours 4` | Stop starting new tasks after 4 hours (default 8) |
| `/spl-go --dry-run` | Do the setup and write the first briefs, start nothing |
| `/spl-go T12 T15` | Work only tasks 12 and 15 |

## What it needs

- A git repo. The to-do list lives in `.taskmaster/tasks/tasks.json`; the run
  makes that file if it is missing. If no task is ready, it adds tasks from `docs/handoff.md` or from the next steps in the chat.
- The repo's own test, lint, or build commands. It finds them and runs them
  before every merge.
- `python3` and `bash`.
- `codex` is optional. With it, Codex does some of the work and the reviews,
  and your code is sent to OpenAI. Without it, Claude workers do it all.

Each finished task is pushed to the branch you are on, on every remote that has
it. If your branch tracks a branch with another name, nothing is pushed. If a push to that branch releases your app, start from another branch.

## What lands in the repo

| Path | What it is |
|---|---|
| `.spl-go/run.md` | Settings, the check commands, one row per worker attempt |
| `.spl-go/briefs/` | The written instructions each worker followed |
| `.spl-go/results/` | What each worker reported back |
| `.spl-go/history.md`, `.spl-go/assessment.md` | Finished attempts, and the ranked list of what is left |
| `docs/DECISIONS.md` | Each choice it made for you, and why |
| `docs/handoff.md` | What is still blocked at the end |
| `docs/undo-log.md` | Only if a step removed data: what, where the backup is, how to undo |
| `.taskmaster/tasks/tasks.json` | Task status updates |

Workers run in `../.worktrees/<repo>-T<id>-a<n>/` (a separate checkout per task),
and those folders are removed once the work is merged. Their logs go to
`../.worktrees/.spl-go-logs/`, outside the repo.

## How a task moves

```mermaid
flowchart LR
  A[pending] --> B[brief written]
  B --> C[worker in its own checkout]
  C --> D[chat reruns the checks]
  D -->|fail| B
  D -->|pass| E[fresh reviewer checks it]
  E -->|findings| B
  E -->|pass| F[merge, push]
  F --> G[done, next task starts]
```

Two failed tries and the task is marked blocked, and the run moves on.

## When it needs something from you

It never stops to ask about a choice you would agree with. It takes the pick it
would recommend, writes one line in `docs/DECISIONS.md`, and keeps going. A
fact only you have goes on the "Needs from the user" list in `.spl-go/run.md`.
It is asked once, then again only when it blocks all the work left. The run
keeps working on everything else.

## Deleting things

A step that removes data runs only when it can be undone. Git steps that keep
their own undo run as normal. Anything else gets a backup first with
`scripts/undo_snapshot.py`, which restores the backup into a scratch folder and
checks every file before the delete runs. Steps no backup can undo (email,
money, logins, client-facing work, other servers) are never run. The chat asks
you instead. Full rule: `references/undo-first.md`.

To undo a step, run the restore command written in `docs/undo-log.md`:

```
python3 ~/.claude/skills/spl-go/scripts/undo_snapshot.py restore ~/.spl-go-undo/<folder>
```

## When not to use it

- One small task: ask for it in a normal chat.
- An overnight run with no chat open: use `/spl-afk`.
- Saying yes to a plan just proposed: use `/spl-recommended`.

## How to check it

```
python3 ~/.claude/skills/spl-go/scripts/self_test.py
bash ~/.claude/skills/spl-go/scripts/test_go_scripts.sh
```

The first tests the task reader and the backup tool. The second tests the start
gate, the event log, and the push check. Each ends with `ALL PASS`.

## Common problems

| What you see | Why | Fix |
|---|---|---|
| "no task file" | The repo has no `.taskmaster/` | Run `/spl-go`; setup makes an empty one |
| A push keeps getting rejected | Someone else pushed in between | The run rebases and retries once, then marks the task blocked |
| `REFUSED: ... holds the undo folder` | The delete would remove its own backup | Expected; that step will not run |
| Codex worker cannot commit | The worktree's git data sits outside its sandbox | The call needs both `--add-dir` paths from `references/worker-brief.md` |
