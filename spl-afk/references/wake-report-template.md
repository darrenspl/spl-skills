# WAKE-REPORT.md Template

The first thing the user reads with coffee. It has one job: get them from zero context to a correct decision in under five minutes.

Written by the `EXIT` trap in `afk-loop.sh`, so it exists on every path including crash and kill.

Chat summary: 25 lines maximum. Full detail lives in the file.

---

```markdown
# WAKE REPORT: <project name>

**Verdict:** DONE / PARTIAL / BLOCKED / CRASHED
**Ran:** 22:41 to 05:18 ET (6h 37m) | 41 of 60 iterations | 38 commits | ~$27
**Rollback:** `git reset --hard afk-start-20260802-2241`
**Branch:** `afk/2026-08-02`  (pushed)

---

## 1. Definition of done

| ID | Criterion | Status |
|----|-----------|--------|
| A1 | Type check clean | PASS |
| A2 | Lint clean | PASS |
| A3 | Tests pass (47/47) | PASS |
| A4 | Production build | PASS |
| A5 | App boots and serves / | PASS |
| A6 | No placeholders in src | FAIL: 2 hits, see section 3 |

**5 of 6 passed.**

## 2. What got built

Six lines maximum. Features, not commits.

- Auth flow end to end: signup, login, session, logout
- Projects CRUD with RLS on every query
- Dashboard shell with the glass theme
- 47 tests, 81 percent line coverage

## 3. What did not finish

| Task | Reason | Effort to close |
|------|--------|-----------------|
| T031 export to CSV | Blocked, no column spec | 20 min once the spec exists |
| A6 placeholder scan | 2 TODOs left in `src/lib/billing/` | 15 min |

## 4. Decisions that need your review

Only low-confidence and REVIEW rows. Each one is answerable with a yes or a no.

1. Used Better Auth email-and-password only, skipped OAuth. Keep it?
2. Empty-state copy is plain, not marketing voice. Keep it?
3. Seeded 20 rows per table with faker. Keep or wipe?

## 5. Verify it yourself in 3 minutes

```bash
git checkout afk/2026-08-02
bun install && bun run check && bun run test && bun run dev
# open http://localhost:5173, sign up, create a project, refresh
```

## 6. If it looks wrong

```bash
git reset --hard afk-start-20260802-2241
```

## 7. Suggested next run

One line. The single highest-value next task, ready to become the next GOAL.md.

---
Logs: `.afk/logs/run-20260802-2241.log`
Decisions: `.afk/DECISIONS.md` | Blockers: `.afk/BLOCKERS.md` | State: `.afk/STATE.md`
```

---

## Writing rules

- Verdict first. Never bury it.
- Numbers, not adjectives. "38 commits" not "made good progress".
- Never claim a PASS that the verify script did not produce. Default-FAIL applies to the report too.
- Never paste a stack trace into the report. Point at the log line number.
- Never include a secret, a token, or a connection string.
- Section 4 questions must be answerable in one word. If a question needs a paragraph, it belonged in preflight.
