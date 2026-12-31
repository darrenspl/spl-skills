# GOAL.md Template

Copy this into the repo root as `GOAL.md`. Fill every section. Delete nothing.

This file is the contract. The runner reads it fresh on every iteration. It must be readable with zero prior context.

---

```markdown
# GOAL: <project name> unattended run

**Started:** <YYYY-MM-DD HH:MM and time zone>
**Operator:** away from keyboard, expected back <time or "morning">
**Rollback tag:** `afk-start-<timestamp>`
**Budget:** <N> iterations / <N> hours / $<N> max

---

## 1. Why this run exists

One paragraph. The business or personal reason. Not the task list.

## 2. Definition of done

The run is done when every row below returns exit code 0.
Every row starts as FAIL. Unverified equals FAIL.

| ID | Criterion | Verify command | Status |
|----|-----------|----------------|--------|
| A1 | Type check is clean | `bun run check` | FAIL |
| A2 | Lint is clean | `bunx biome check .` | FAIL |
| A3 | All tests pass | `bun run test` | FAIL |
| A4 | Production build succeeds | `bun run build` | FAIL |
| A5 | App boots and serves / | `./.afk/smoke.sh` | FAIL |
| A6 | No TODO or placeholder in src | `! grep -rn "TODO\|FIXME\|placeholder" src/` | FAIL |

Add one row per user-visible feature. A feature with no verify command is not in scope.

## 3. In scope

- Bullet list. Concrete. Each maps to tasks in AFK-PLAN.md.

## 4. Explicitly out of scope

- Do not build these. Do not propose them. Do not "improve" them.
- Include the tempting adjacent work: refactors, dependency bumps, design changes.

## 5. Budget-cut order (pre-decided)

If the budget runs out, the following are dropped in this order. Never renegotiate mid-run.

1. <lowest value item>
2. <next>
3. <next>

Never cut: <the things this project cannot ship without, such as backups or access control>.

## 6. Assumptions (decided in advance, flagged for review)

Every question the run could hit, answered now.

| # | Question | Default answer used | Confidence |
|---|----------|---------------------|------------|
| 1 | Which auth provider? | Better Auth, already in package.json | high |
| 2 | Seed data volume? | 20 rows per table, faker | medium |
| 3 | Empty-state copy? | Write plain, no marketing voice | low, review this |

Low-confidence assumptions go in the wake report as "needs a decision".

## 7. Hard constraints

- Stack: <what this project already uses>. No new dependencies without a matching entry here.
- TypeScript strict. No `any`. No unjustified `as` casts.
- <Any other rule this project must keep, such as access rules on every table>
- Full implementations only. No stubs, no mocks in shipped paths.

## 8. Commands

| Purpose | Command |
|---------|---------|
| Install | `bun install` |
| Dev | `bun run dev` |
| Type check | `bun run check` |
| Lint | `bunx biome check .` |
| Test | `bun run test` |
| Build | `bun run build` |
| Migrate | `bun run db:push` |

## 9. Per-iteration contract

Each fresh process must:
1. Read `GOAL.md`, `AFK-PLAN.md`, `.afk/STATE.md`, `CLAUDE.md`.
2. Search the codebase before implementing. Reimplementing existing code is the top failure mode.
3. Pick exactly ONE unchecked task, highest priority first.
4. Implement it fully.
5. Run `./.afk/afk-verify.sh`. If it fails, fix it in this same iteration or revert the working tree.
6. Mark the task `[x]` in `AFK-PLAN.md`, append one line to `.afk/STATE.md`.
7. `git add -A && git commit` then push.
8. Emit `<promise>COMPLETE</promise>` only when every acceptance row passes. Emit `<promise>BLOCKED: reason</promise>` on a hard blocker. Otherwise emit nothing and exit.
9. STOP. Do not start a second task.
```

---

## Writing rules for GOAL.md

- Short sentences. One instruction per sentence.
- Imperative mood. "Run the build." Not "the build should be run."
- No adjectives that cannot be measured. "Fast" is not a criterion. "Responds under 200 ms on `/api/health`" is.
- Put the critical constraints at the top and the bottom. Middle-of-context content gets ignored.
