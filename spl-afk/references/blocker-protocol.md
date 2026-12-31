# Blocker Protocol

An unattended agent has nobody to ask. A blocking question at 3 AM wastes the whole night. This protocol converts every question into either a decision or a clean stop.

## The three-way classification

On hitting an unknown, classify it in one pass.

### Type A: Soft blocker. Decide and continue.

The unknown is a preference, a naming choice, copy text, a default value, or a design detail. Any reasonable answer keeps the build moving.

Action:
1. Choose the option that best matches `GOAL.md` section 7 (Hard constraints) and the existing codebase style.
2. Append one row to `.afk/DECISIONS.md`:
   `| <timestamp> | <question> | <choice made> | <one-line reason> | REVIEW |`
3. Continue the task. Do not stop. Do not emit a promise.

Examples: button label, table column name, seed record count, empty-state wording, folder layout, which of two equally valid libraries already in `package.json`.

### Type B: Hard blocker. Skip the task, keep the run alive.

The unknown blocks one task but not the rest of the plan.

Action:
1. Mark the task in `AFK-PLAN.md` as `- [!] T0xx BLOCKED: <one line>`.
2. Append the reason to `.afk/BLOCKERS.md` with the exact missing input and the exact command that would unblock it.
3. Move to the next unblocked task in priority order.
4. Do not emit `BLOCKED` unless every remaining task is blocked.

Examples: a third-party API key is missing, a design asset does not exist, an upstream service returns 500, a spec contradicts itself on one feature.

### Type C: Stop blocker. Halt the run.

The unknown makes further work unsafe, wasteful, or wrong.

Action:
1. Revert the working tree to the last green commit.
2. Write the full reason to `.afk/BLOCKERS.md`.
3. Emit `<promise>BLOCKED: <one-line reason></promise>` and exit. The outer loop stops.

Examples: every remaining task is blocked, the repository is in an unrecoverable state, credentials are invalid so nothing can be verified, the acceptance criteria contradict each other, continuing would require a forbidden operation.

## Decision quality rules

- Prefer the choice already present in the codebase over a new pattern.
- Prefer the reversible choice over the irreversible one.
- Prefer the smaller blast radius.
- When two options are equal, pick the one that is easier to change in the morning and say so in the reason.
- Never invent an API, a library method, or a config key. If it cannot be verified from the installed package or the docs on disk, that is a Type B blocker.

## Required files

`.afk/DECISIONS.md`

```markdown
| Time | Question | Choice | Reason | Status |
|------|----------|--------|--------|--------|
| 02:14 | Empty state copy for /projects | "No projects yet. Create one to get started." | Matches existing /clients copy | REVIEW |
```

`.afk/BLOCKERS.md`

```markdown
## T014 Stripe webhook handler
- Blocked on: STRIPE_WEBHOOK_SECRET is not set in .env
- Unblock with: add STRIPE_WEBHOOK_SECRET to .env, then rerun `./.afk/afk-loop.sh` (it resumes from the plan file)
- Downstream impact: T015, T016 also blocked
- Classified: Type B, run continued with T017
```

Both files flow directly into `WAKE-REPORT.md`. Every REVIEW row becomes a one-line question in the morning brief.

## The one rule that matters

Momentum beats perfection at 3 AM. A documented, reversible, slightly wrong choice is worth more than an idle loop. An undocumented choice is worth less than nothing.
