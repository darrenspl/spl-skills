# Guardrails

Blast radius control for unattended runs. Read this before writing `.afk/config.env`.

## 1. Default budgets

| Setting | Default | Reason |
|---------|---------|--------|
| `MAX_ITERATIONS` | 60 | Roughly one task each, covers a full night |
| `MAX_HOURS` | 8 | Matches a sleep cycle. Hard wall clock stop |
| `MAX_COST_USD` | 40 | Fail-safe against a runaway loop |
| `STALL_LIMIT` | 3 | Three iterations with no new commit means it is stuck |
| `SAME_TASK_FAIL_LIMIT` | 3 | Three failed verifies on one task means escalate, not retry |
| `ESCALATION_LIMIT` | 2 | Two auto-escalations with no task completed means the worker is broken, stop the run |
| `ITERATION_TIMEOUT_SEC` | 1800 | Kill a hung process at 30 min |
| `SLEEP_BETWEEN_SEC` | 5 | Lets file writes settle, keeps logs readable |

Scale down for a short errand run: `MAX_ITERATIONS=10 MAX_HOURS=1`.

## 2. Forbidden operations

The runner must never execute these. Put them in the deny list and repeat them in `GOAL.md`.

**Destructive to work**
- `git push --force`, `git push -f` on any shared branch
- `git reset --hard` past the safety tag
- `git clean -fdx` outside a build output folder
- `rm -rf` on any path outside the repo working tree
- rewriting history: `rebase`, `filter-branch`, `commit --amend` on pushed commits

**Destructive to data**
- `DROP DATABASE`, `DROP SCHEMA`, `TRUNCATE` on anything but a disposable test database
- `drizzle-kit push` against a production connection string
- deleting or overwriting any backup, volume, or snapshot

**Destructive to infrastructure**
- `docker system prune`, `docker volume rm`, `podman system reset`
- `systemctl stop` or `restart` on sshd, the reverse proxy, or the database
- editing firewall rules, DNS records, or TLS certificates
- any deploy to production, unless the run is explicitly a deploy run with its own rollback plan

**Destructive to secrets**
- writing any key, token, password, or connection string into a tracked file, a log, or `WAKE-REPORT.md`
- committing `.env`, `.env.local`, or anything matching `*secret*`, `*.pem`, `*.key`

## 3. Tool allowlist

`Bash(bash:*)` is not optional. The worker runs `bash .afk/afk-verify.sh` every iteration, and a tool the allowlist omits becomes a permission prompt with nobody awake to answer it: the run hangs until the iteration timeout, every iteration, all night.

Prefer a scoped allowlist over full bypass. Full bypass belongs only in a disposable container or VM.

Scoped, recommended for a repo on a workstation:

```bash
claude -p "$(cat .afk/PROMPT.md)" \
  --allowedTools "Read,Write,Edit,Glob,Grep,Bash(bash:*),Bash(git:*),Bash(bun:*),Bash(bunx:*),Bash(node:*),Bash(python3:*),Bash(ls:*),Bash(cat:*),Bash(mkdir:*)" \
  --permission-mode acceptEdits
```

Full bypass, only inside a container with a deploy key and no production credentials:

```bash
claude -p "$(cat .afk/PROMPT.md)" --dangerously-skip-permissions
```

Rule of thumb from Huntley: assume the box gets popped. Ask what the blast radius is. A container with one deploy key and no `.env` is a small radius. Your workstation with cloud credentials in the shell environment is a large one.

## 4. Isolation options, ranked

1. **Dedicated container or VM** with the repo mounted and a deploy key only. Best isolation.
2. **Git worktree** at `~/.afk-worktrees/<project>-<timestamp>` on a branch (never a shared `/tmp` path, concurrent runs collide there). The main working copy stays untouched.
3. **Feature branch** in place plus a safety tag. Lowest friction, acceptable for a solo repo with a remote.

Never run unattended directly on `main` without a safety tag and a remote.

## 5. Crash safety

- Push after every green commit. A dead laptop then costs one task, not one night.
- Write `.afk/HEARTBEAT` on every iteration. A stale heartbeat older than `ITERATION_TIMEOUT_SEC` means the run died. The wake report says so.
- `WAKE-REPORT.md` is written by an `EXIT` trap, so it exists even on kill or crash.

## 6. Environment preconditions

Preflight blocks the launch if any of these fail.

- `git rev-parse --git-dir` succeeds
- `git remote -v` lists at least one remote
- working tree is clean, or the operator explicitly accepted a dirty tree
- `claude --version` succeeds and a valid session or key is present
- the build command and the test command both exist in `package.json`
- free disk is above 5 GB
- required environment variables from `.afk/required-env.txt` are all set and non-empty

## 7. What the runner does instead of asking

See `blocker-protocol.md`. Short version: pick the documented default, log the decision, keep moving, flag it in the wake report.
