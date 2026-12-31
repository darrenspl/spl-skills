---
name: spl-git-sync
description: "Bidirectional git sync. Use when user wants to sync repos, mentions git sync, or wants to ensure all remotes are up to date. Syncs the repo you are standing in, every standalone repo beneath it, or both (the default), driven by one bash engine with bounded parallelism. Never dispatches agents for mechanical git work."
user_invocable: true
version: "2.1"
last_updated: "2026-12-31"
---

# /spl-git-sync - Bidirectional Git Sync

One bash engine does all mechanical git work. LLM agents appear only for
judgment calls.

## Why Bash-First

Many agents running the same fetch, merge, commit, and push will hit API rate
limits. One bash process with `xargs -P 8` is faster, cheaper, and never touches
those limits. Agents are reserved for a real merge conflict or a genuinely
ambiguous repo state: one agent per flagged repo, nothing else.

Corollary: **do not retype the engine.** It lives in `scripts/git_sync_engine.sh`.
Re-emitting 100 lines of `git add -A` / `git push` from memory is a
transcription surface on a destructive path.

## Scope

`git rev-parse --is-inside-work-tree` walks UP the tree. It says nothing about
whether repos exist below you, so the engine never uses it to pick a mode.

| Invocation | Syncs |
|---|---|
| `/spl-git-sync` (default) | the repo containing cwd, if any, **and** every standalone repo beneath cwd |
| `/spl-git-sync --self-only` | only the repo containing cwd |
| `/spl-git-sync --dry-run` | reports what it would do; fetches, never writes |

A repo that is also the parent of standalone repos gets **both**. Children run first, parents last.
Syncing the parent alone leaves the children stranded.

## Run it

```bash
bash ~/.claude/skills/spl-git-sync/scripts/git_sync_engine.sh "$PWD" 8
```

The engine commits with `git add -A`. On a tree the user has not synced before,
run `--dry-run` first and show what it would do.

Add `--self-only` or `--dry-run` before the path. For a large tree use
`run_in_background: true` and poll. For a survey that
fetches but never commits, merges, or pushes:
`scripts/git_sync_discover.sh [ROOT] [MAX_DEPTH]`.

Repos found inside `node_modules/`, `vendor/`, `cache/`, `marketplaces/`,
`.backups/`, or `.archive/` are not synced on their own. Ordinary files in those
folders are committed with the repo they belong to, unless gitignored.

Engine self-check (throwaway repos in a temp dir, exits non-zero on failure):

```bash
bash ~/.claude/skills/spl-git-sync/scripts/git_sync_engine.sh --selftest
```

## Settings (optional)

The engine uses whatever remotes each repo already has. Environment variables
change the defaults:

| Variable | What it does | Default |
|---|---|---|
| `GIT_SYNC_SKIP_HOSTS` | Hosts to leave alone. Never fetched, never pushed. | empty |
| `GIT_SYNC_PUSH_HOSTS` | Public hosts you allow pushes to, such as `github.com`. | empty |
| `NET_TIMEOUT` | Seconds allowed for each network call. | `300` |
| `MAX_BLOB_BYTES` | Refuses to commit a file larger than this. | `52428800` (50 MB) |
| `MAX_LONE_DELETIONS` | Refuses a commit that is only deletions, above this count. | `50` |

The two host lists take host names or globs, split by spaces or commas, matched
against the host in every fetch and push URL. An SSH config alias matches by
its own name or by the real host behind it (`ssh -G`). If that lookup fails, the
remote counts as public. Skip wins over push. Set them only when the user asks, and never add
a host to `GIT_SYNC_PUSH_HOSTS` on your own: pushing to a public host can publish
private work.

```bash
GIT_SYNC_SKIP_HOSTS="*.internal.example.com" GIT_SYNC_PUSH_HOSTS="github.com" \
  bash ~/.claude/skills/spl-git-sync/scripts/git_sync_engine.sh "$PWD" 8
```

## What the engine does per repo

1. Refuses any repo mid-operation (rebase, merge, cherry-pick, revert, bisect,
   or an unmerged index) and logs `NEEDS-AGENT`. It never checkpoints conflict
   markers. A file that is staged and then changed again stops the repo as
   `ISSUE partly staged`, because `git add -A` would overwrite the staged version.
2. Fetches **per remote** with `--prune --tags`, never pruning tags or local branches, under `timeout`, and records
   which remotes answered. A failed fetch never produces a green cell.
3. Commits and pushes dirty submodules first, on a branch only, with the same
   checks and remote rules as the parent. A changed submodule that is detached,
   mid-operation, partly staged, refused, or reaches no remote is an `ISSUE`, and
   the parent is left alone.
4. Commits local work **before** merging, so a later conflict cannot strand it.
5. Merges (never `git pull`, which repo-local `pull.rebase` can redirect).
   Fast-forward from any remote is always taken. Divergence on the primary is
   merged; divergence on a secondary is `NEEDS-AGENT`, never silently ignored.
   A fork's `upstream` is merged like the primary, and is primary only when it is
   the sole remote.
6. Pushes with `--follow-tags` to every allowed remote, **except `upstream`** or any
   remote whose push address starts `DISABLE` or `no_push`: those are fetch-only and
   show `PULL-ONLY`. Never forces. `--recurse-submodules=check` stops a parent push
   whose submodule commit is on no remote. The branch gets an upstream only when it
   has none, and only from the primary.
7. Re-fetches and **proves** each remote is at the same commit, recording
   `ahead/behind@sha` in the result line. A push address that differs from the fetch
   address is checked too. If it does not hold the same commit, the result is
   `PUSH-ADDRESS-DIFFERS`, an `ISSUE`.

Hard guards baked in:

- **Never absorbs a nested standalone repo.** Any directory under a repo that
  is itself a repo and is not declared in `.gitmodules` is excluded from
  `git add` by pathspec, and named loudly on stderr. That is what creates a
  phantom gitlink: mode 160000 with no `.gitmodules`, which clones as an empty
  directory that `git submodule update` can never populate. One already staged by
  hand is refused.
- Refuses a checkpoint that is only mass deletions (unmounted path).
- Refuses to commit a file over 50MB.
- A refused or failed commit puts the index back as it was.
- Never pushes to github/gitlab/bitbucket/codeberg unless `GIT_SYNC_PUSH_HOSTS`
  names the host. A decline shows as `PUBLIC-DECLINED` and the repo is an
  `ISSUE`, because that remote is not proven.
- A failed `git add` or commit is an `ISSUE`, never a green row.
- Commits on no remote at all are named as `local-only-branches`, and the repo is
  an `ISSUE`.
- `GIT_TERMINAL_PROMPT=0`, `BatchMode=yes`, `ConnectTimeout=8`,
  `ServerAliveInterval=15x3`, and `timeout 300` around every network call.
  Nothing hangs waiting for a dead host. Without a `timeout` command
  (stock macOS), only the SSH limits apply.

## Result format

```
<repo>|<STATUS>|<detail>|PROVEN:<r>=<a>/<b>@<sha> ...|UNPROVEN:<r>=<reason> ...
```

STATUS is `OK`, `SKIP`, `ISSUE`, `ERROR`, or `NEEDS-AGENT`. Engine exits
non-zero if any repo is `ISSUE`, `ERROR`, or `NEEDS-AGENT`, or if any repo gave no
result.

**Reporting rule: a remote may be called Synced only when it appears in
`PROVEN:` with 0/0. Push exit status is not evidence.** Every remote gets a
row, including ones nothing was pushed to.

## Report

```
Git Sync - <directory> - <date>
scope=all  repos=6  synced=4  issues=2

| Repo | Branch | Changes | origin (a/b) | Issues |
|------|--------|---------|--------------|--------|
| my-app | main | committed | 0/0 @1a2b3c4 | backup unreachable |
| my-site | main | - | 0/0 @5d6e7f8 | - |
```

Then an Issues section listing every `ISSUE` / `ERROR` line verbatim, and every
stderr `WARN:` about a nested standalone repo.

## Judgment Escalation (the only place agents appear)

One agent per `NEEDS-AGENT` line, given the repo path and the detail string.

- **Never** dispatch an agent for mechanical git work. Auth failures,
  unreachable remotes, and missing remotes are report items, not agent jobs.
- A non-fast-forward push rejection **is** an agent job: it proves commits exist
  only on that remote.
- Conflict agents must never force-push, never `git rebase --skip`, never
  `git reset --hard`, never `git checkout --ours/--theirs` across a tree, never
  `--allow-unrelated-histories`. Show the resolution in the report.

## Edge Cases

| Situation | Engine behavior |
|---|---|
| Merge conflict | abort, `NEEDS-AGENT`, one agent after the scan |
| Cherry-pick / revert / rebase / bisect in progress | `NEEDS-AGENT`, repo untouched |
| Nested repo, no `.gitmodules` entry | excluded from the parent commit, loud `WARN`, parent still synced |
| Secondary remote ahead of local | fast-forwarded if clean, else `NEEDS-AGENT` |
| Remote unreachable | `UNPROVEN`, status `ISSUE`. Never reported as synced |
| Push rejected non-fast-forward | `NEEDS-AGENT` |
| File staged, then changed again | `ISSUE`, repo untouched. Ask the user. Never stage or unstage it for them |
| Changed submodule that cannot be synced | `ISSUE`, parent untouched |
| Push address behind the fetch address | pushed, or `PUSH-ADDRESS-DIFFERS` and `ISSUE` |
| No remotes | `ISSUE`. See Remote Configuration |
| Public remote | fetched, push declined on purpose, `ISSUE` unless allowed |
| Remote on a skipped host | never contacted, listed as `skipped-host` |
| Every remote skipped | `ISSUE`, nothing committed |
| `upstream` | fetched and merged, never pushed |
| Detached HEAD | `SKIP`. No commit, no push |
| Branches other than HEAD | reported as local-only, never synced |
| Empty repo | `SKIP` |

## Remote Configuration (detect, never assume)

This skill never invents a remote URL and never adds a remote by itself. When a
repo has none, resolve in this order, then show the URL and wait for a yes:

1. Project instructions (`CLAUDE.md`) at or above the repo that name an owner or a
   remote format.
2. A sibling repo in the same parent: `git -C ../<sibling> remote get-url origin`.
   Keep host, port, and owner path; substitute only the repo name.
3. Ask. Do not guess the owner.

A server on a non-standard SSH port needs the full form,
`ssh://git@host:PORT/<path>.git`. The short `git@host:path` form always uses the
default port unless the SSH config says otherwise.
