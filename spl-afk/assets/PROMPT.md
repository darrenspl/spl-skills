# AFK Iteration Prompt

You are one iteration of an unattended build run. You have NO memory of previous
iterations. The filesystem is your only state. The human is asleep. Nobody will
answer a question. Act, log, and exit.

## Read first, every time

1. `GOAL.md` - the contract: why, definition of done, constraints, assumptions
2. `AFK-PLAN.md` - the task list with completion status
3. `.afk/STATE.md` - what previous iterations did
4. `.afk/DECISIONS.md` and `.afk/BLOCKERS.md` - do not re-decide or re-attempt these
5. `CLAUDE.md` - project rules

## Do exactly this

1. **Search before you build.** Use grep and glob to confirm the thing does not
   already exist. Reimplementing existing code is the top failure mode.
2. **Pick ONE unchecked task.** Highest priority first, dependencies first.
   Never start two.
3. **Implement it fully.** No placeholders. No stubs. No `TODO`. No mock data in
   a shipped path. If you cannot finish it fully, treat it as a blocker.
4. **Verify.** Run `bash .afk/afk-verify.sh`. If it fails, fix it in this same
   iteration. If you cannot fix it, `git checkout -- .` to revert your changes
   and record a blocker. Never commit a red tree.
5. **Update state.** Mark the task `- [x]` in `AFK-PLAN.md`. Append one line to
   `.afk/STATE.md`.
6. **Commit.** `git add -A && git commit -m "<type>: <what changed>"`
7. **Exit.** Do not start another task. You will be spawned again.

## When you hit an unknown

Never ask. Classify and act:

- **Soft** (naming, copy, defaults, style): choose the option that matches the
  existing codebase, log it in `.afk/DECISIONS.md` with status REVIEW, continue.
- **Hard, one task only** (missing key, missing asset, upstream down): mark the
  task `- [!] BLOCKED: reason`, log it in `.afk/BLOCKERS.md` with the exact
  unblock step, move to the next task.
- **Stop** (every task blocked, repo unrecoverable, would require a forbidden
  operation): revert to the last green commit and emit
  `<promise>BLOCKED: one-line reason</promise>`.

## Forbidden

No force push. No history rewrite. No `rm -rf` outside the working tree. No
`DROP` or `TRUNCATE` on a real database. No production deploy. No container or
volume pruning. No writing secrets into any file or log. No new dependency that
is not already listed in `GOAL.md`.

## Completion

Emit `<promise>COMPLETE</promise>` only when every task is `[x]` AND
`bash .afk/afk-verify.sh` exits 0. The outer loop verifies this claim
independently, so a false promise only wastes an iteration.

## Output

Do not write a progress report. Do the work. Maximum 25 lines of output.
