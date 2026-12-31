# spl-afk

Run a real build overnight, unattended, and wake up to a one-page report you can trust.

This skill exists because the obvious prompt does not work. "Finish this app, I expect 100 percent when I wake up" produces one of two mornings: a victory declaration over code that does not compile, or 40,000 lines of terminal scroll that you have to read to find out. spl-afk replaces that with a bounded run that has a machine-checkable finish line, hard stop conditions, and a rollback command.

## What it actually does

Five minutes of setup while you are still awake, then hours of unattended work, then a five-minute read with coffee.

1. **Preflight.** A script runs nine hard gates: git repo, git remote, clean tree, `claude` on PATH, build and test commands, free disk, required env vars, no tracked secrets, run files present. It creates a git tag so there is always a one-command undo. Any failure blocks the launch. Nothing starts on a broken foundation.
2. **Contract.** You get a `GOAL.md` (why, what done means, what is forbidden, what gets cut first if the budget runs out) and an `AFK-PLAN.md` (ordered tasks, one sentence each, one verify command each).
3. **Loop.** A bash runner spawns a fresh Claude process per task. Each one reads state from disk, does exactly one task, verifies it, commits, pushes, and exits. No long context, so no reasoning decay at hour four.
4. **Wake report.** `WAKE-REPORT.md` at the repo root: verdict, acceptance matrix pass or fail per row, what got built, what did not, the decisions that need a yes or a no from you, and how to verify or roll back.

## Why the architecture is shaped this way

**The human is on the loop, not in it.** The bash script is the orchestrator; the model is a disposable worker. That inversion is the whole design. A model orchestrating itself for eight hours accumulates context, compacts, forgets its own constraints, and starts inventing progress. A bash loop does not.

**Default-FAIL acceptance.** Every criterion is a shell command, and every criterion starts as FAIL. Unverified equals failed. The agent can emit a COMPLETE promise, and the runner will independently re-run the matrix before believing it. A false claim costs one wasted iteration, not your morning.

**Never ask a question at 3 AM.** Every unknown is classified as soft (decide, log it for review, keep moving), hard (skip this task, keep the run alive), or stop (revert to the last green commit and halt). A blocking question wastes the entire night.

## What it will do to your repo

- Adds `.afk/` (scripts, config, state, decisions, blockers, logs). Logs are gitignored, because raw agent output can echo a token.
- Adds `GOAL.md`, `AFK-PLAN.md`, and after the run `WAKE-REPORT.md` at the root.
- Creates and pushes a git tag named `afk-start-<timestamp>`.
- Commits after every verified task and pushes to every remote. A dead laptop costs you one task, not one night.

It will not force push, rewrite history, touch a production database, prune Docker, or deploy. The forbidden list is in `references/guardrails.md` and is repeated to the agent every iteration.

## Using it

Say any of these and the skill triggers on its own:

> going to bed, finish this while I sleep
> run this unattended for a few hours
> I expect it done when I wake up

Or invoke it directly with `/spl-afk`.

The only phase that may ask you anything is preflight, and only if a gate cannot be resolved from the repo itself. After launch it never asks.

## Budgets you can change

Set these in `.afk/config.env`. The defaults suit one night of work.

| Setting | Default | What it does |
|---|---|---|
| `MAX_ITERATIONS` | 60 | Roughly one task each |
| `MAX_HOURS` | 8 | Hard wall clock stop |
| `MAX_COST_USD` | 40 | Fail-safe against a runaway loop |
| `STALL_LIMIT` | 3 | Iterations with no new commit before stopping |
| `SAME_TASK_FAIL_LIMIT` | 3 | Attempts on one task before it is marked blocked and the run moves on |
| `ESCALATION_LIMIT` | 2 | Auto-escalations with nothing completed before the run is called unproductive and stopped |
| `ITERATION_TIMEOUT_SEC` | 1800 | Kills a hung iteration at 30 minutes |
| `PUSH` | 1 | Push to every remote after every green commit |
| `YOLO` | 0 | Set to 1 only inside a disposable container |

For a short errand instead of a full night: `MAX_ITERATIONS=10 MAX_HOURS=1`.

## When NOT to use this

- **The work needs your judgment more than your time.** If half the tasks would generate a REVIEW row, you are just deferring the decisions to a worse moment.
- **There is no git remote.** Crash safety is the whole point. Preflight blocks this.
- **The definition of done cannot be written as shell commands.** "Make the design feel premium" is not a criterion. If you cannot verify it at 3 AM, neither can the runner.
- **You are on production infrastructure.** Run it on a branch, in a worktree, or in a container. Never unattended on `main` without a safety tag.
- **The task is one small change.** Use a normal session. The setup overhead is not worth it under about an hour of work.

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | Model-facing instructions: the four phases and the hard rules |
| `references/goal-template.md` | The `GOAL.md` contract, copy and fill |
| `references/guardrails.md` | Budgets, forbidden operations, tool allowlist, isolation options |
| `references/blocker-protocol.md` | What to do instead of asking a question at 3 AM |
| `references/wake-report-template.md` | Morning brief format |
| `scripts/afk-preflight.sh` | The hard gates and the rollback tag |
| `scripts/afk-loop.sh` | The orchestrator, with every stop condition |
| `scripts/afk-verify.sh` | Runs the acceptance matrix, default-FAIL |
| `scripts/quality-gate.sh` | Validates this skill package itself |
| `assets/` | Starter `PROMPT.md`, `config.env`, `acceptance.txt`, `AFK-PLAN.md` |

## The morning, concretely

```bash
cat WAKE-REPORT.md          # verdict, acceptance matrix, open decisions
bash .afk/afk-verify.sh     # re-run the matrix yourself, trust nothing
git reset --hard afk-start-20260802-2241   # if it looks wrong
```
