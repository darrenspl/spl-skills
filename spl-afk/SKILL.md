---
name: spl-afk
version: "1.0"
last_updated: "2026-08-02"
user_invocable: true
description: "Set up and launch a fully autonomous, unattended build session so a project reaches a verified done state while the user is asleep or away from the keyboard. Prefer this over an ad-hoc \"just finish it\" prompt, which has no stop conditions, no verification, and no rollback path."
---

# spl-afk: Autonomous Away-From-Keyboard Build Runs

Turn "finish this app while I sleep" into a bounded, verifiable, crash-safe autonomous run.

## Why the naive prompt fails

The prompt "finish this app, I expect 100% when I wake up" has eight failure modes. This skill removes each one.

| Failure mode | Cause | Control in this skill |
|---|---|---|
| Agent declares victory on vibes | No machine-checkable definition of done | Default-FAIL acceptance matrix |
| Code that does not build | No verification gate | `afk-verify.sh` runs before every commit |
| Reasoning decay after 3 hours | One long context, repeated compaction | Fresh process per task (Ralph pattern) |
| Work lost to a crash | State lives in context | Files plus git plus push after each task |
| Destructive action | No blast radius limit | Forbidden operations list, tool allowlist |
| Infinite token burn | No stop conditions | Iteration, wall-clock, cost, and stall caps |
| Agent stalls on a question | Blocking clarification | Blocker protocol: assume, log, continue |
| Wake up to 40,000 lines of terminal | No summary | `WAKE-REPORT.md`, 25 lines, plain language |

## Execution model

Human is on the loop, not in it. The bash runner is the orchestrator. Each Claude process is a disposable worker that reads state from disk, does exactly one task, verifies it, commits, and exits.

```
PREFLIGHT (human present, 5 min)
   -> GOAL.md          why + what "done" means
   -> AFK-PLAN.md      ordered tasks, each verifiable
   -> .afk/config.env  budgets and guardrails
   -> git safety tag   one-command rollback
LOOP (human absent, hours)
   -> fresh claude -p per task -> verify -> commit -> push -> exit
   -> stop on COMPLETE, BLOCKED, budget cap, or stall
WAKE (human returns, 5 min)
   -> WAKE-REPORT.md   done / blocked / decisions needed / how to verify
```

---

## Phase 0: Preflight (do this while the user is still at the keyboard)

Run these steps in order. Stop and report if a hard gate fails.

1. **Detect the project.** Read `README.md`, `package.json`, `CLAUDE.md`, `PRD.md`, `INTENT.md`, and any `docs/` or `specs/` folder. Never ask for facts the repo already states.
2. **Run the hard gates.** Execute `scripts/afk-preflight.sh`. It checks git repo, git remote, working tree, build command, test command, disk space, `claude` CLI, and required environment variables. Any failure blocks launch.
3. **Resolve the scope.** Convert the vague ask into a bounded scope. State what is in scope, what is explicitly out of scope, and what gets cut first if the budget runs out.
4. **Harvest the unknowns.** List every question the run could hit. For each one, write a default assumption in `GOAL.md` under Assumptions. The runner never stops to ask; it uses the documented default and flags it for review.
5. **Write the acceptance matrix.** Every criterion is a shell command with exit code 0 as the pass signal. A criterion with no command is not a criterion.
6. **Set the budgets.** Iterations, wall clock, cost cap, and stall limit. Defaults are in `references/guardrails.md`.
7. **Confirm launch in one message.** Show the scope, the acceptance matrix, the budgets, and the rollback command. Then start the loop. Do not present an option menu.

Preflight is the only phase that may ask a question, and only one, and only if a hard gate cannot be resolved from the repo.

---

## Phase 1: Write GOAL.md

Use `references/goal-template.md`. `GOAL.md` is the stable contract. It changes rarely. It answers why the work exists, what done means, what is forbidden, and which assumptions were made.

Rules:
- Acceptance criteria are **default-FAIL**. Unverified equals failed.
- Every criterion carries a runnable command.
- Scope cuts are **pre-ranked**. The runner never decides priority at 3 AM.
- No placeholders, no stubs, no `TODO`, no mock data in a completed task.

## Phase 2: Write AFK-PLAN.md

Decompose the scope into tasks that each fit in one fresh context window. Test for right-sizing: a task must be describable in one sentence and verifiable by one command. "Add authentication" fails this test. "Add the Better Auth session table and migration" passes.

Format:

```markdown
## Phase 1: Foundation
- [ ] T001 Add users table to Drizzle schema | verify: bun run check
- [ ] T002 Generate and apply migration | verify: bun run db:push
```

Order by dependency: schema, then server, then API, then UI, then polish. Mark each task `[P1]` to `[P5]` so the budget-cut ordering is machine readable.

## Phase 3: Launch the loop

Install the runner into the repo. Every file below is required; the loop refuses to start without them.

```bash
mkdir -p .afk/logs
cp ~/.claude/skills/spl-afk/scripts/afk-*.sh .afk/
cp ~/.claude/skills/spl-afk/assets/PROMPT.md .afk/
cp ~/.claude/skills/spl-afk/assets/config.env .afk/
cp ~/.claude/skills/spl-afk/assets/acceptance.txt .afk/
chmod +x .afk/afk-*.sh
```

Then edit `.afk/acceptance.txt` and `.afk/config.env` for this project, write `GOAL.md` and `AFK-PLAN.md` at the repo root, and run `bash .afk/afk-preflight.sh`. It creates the rollback tag and the `.afk/.gitignore` that keeps iteration logs out of git. Commit the scaffolding, then launch:

```bash
nohup ./.afk/afk-loop.sh > .afk/logs/run-$(date +%Y%m%d-%H%M%S).log 2>&1 &
```

`nohup` plus background means an SSH drop does not kill the run. On a server, prefer `tmux new -d -s afk './.afk/afk-loop.sh'`.

The loop stops on any of these, and only these:
- `<promise>COMPLETE</promise>` with a clean verify pass
- `<promise>BLOCKED: reason</promise>` on a hard blocker
- iteration cap, wall-clock cap, or cost cap reached
- N consecutive iterations with no new commit (stall detector)
- N consecutive verify failures on the same task, which auto-blocks that task and moves on
- N consecutive auto-escalations with no task actually completed, which means the worker is not productive

## Phase 4: Wake report

The runner writes `WAKE-REPORT.md` on every exit path, including crash paths. Use `references/wake-report-template.md`. Cap it at 25 lines in chat. Full detail goes in the file.

The report answers four questions in this order:
1. Is it done? (acceptance matrix, PASS/FAIL per row)
2. What broke?
3. What needs a human decision?
4. How do I verify or roll back in under five minutes?

---

## Reference files

Read these when the phase calls for them.

- `references/goal-template.md` - the GOAL.md contract, copy and fill
- `references/guardrails.md` - forbidden operations, budgets, tool allowlist, blast radius
- `references/blocker-protocol.md` - what to do instead of asking a question at 3 AM
- `references/wake-report-template.md` - morning brief format

## Scripts

- `scripts/afk-preflight.sh` - hard gates, safety tag, environment check
- `scripts/afk-loop.sh` - the outer orchestrator with all stop conditions
- `scripts/afk-verify.sh` - runs the acceptance matrix, default-FAIL

## Hard rules

1. Never launch without a passing preflight.
2. Never launch without a git remote. Push after every green task.
3. Never let the agent decide scope priority mid-run. Pre-rank it.
4. Never leave a task half-done at exit. Revert to the last green commit instead.
5. Never write secrets, keys, or tokens into any `.afk/` file or log.
6. Never run destructive commands from `references/guardrails.md`.
7. Progress output stays under 25 lines per report. Verbose logs go to files.
