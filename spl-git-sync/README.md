# spl-git-sync

**One question: is any of my work stranded on this machine?**

It answers by fixing it. It syncs the repo you stand in, and every repo below it.

```
/spl-git-sync
```

It uses the remotes each repo already has. There is nothing to set up.

---

## What you get

The engine prints one line per repo. This is a made-up example:

```
scope=all root=/home/you/code self=none repos=3 jobs=8 dry-run=0
=== RESULTS ===
/home/you/code/my-app|OK|committed pushed:origin |PROVEN:origin=0/0@1a2b3c4 |UNPROVEN:none
/home/you/code/my-notes|NEEDS-AGENT|merge conflict with origin/main|PROVEN:none|UNPROVEN:none
/home/you/code/my-site|ISSUE|already in sync|PROVEN:origin=0/0@5d6e7f8 |UNPROVEN:backup=UNREACHABLE(rc128)
```

Claude turns that into a table, then lists the problems.

A remote counts as synced only when it shows `0/0` under `PROVEN`. That means the
engine fetched again after the push and found no difference. A push that seemed to
work is not proof.

If a remote pushes to one address and fetches from another, both are checked. When the
push address does not hold your latest commit, you see `PUSH-ADDRESS-DIFFERS`, and the
repo is an `ISSUE`.

---

## What it does to your repo

**This one writes.** Read this section before the first run.

On every repo it processes, without asking you again, it will:

1. **Fetch** from every remote, one at a time.
2. **Commit and push changed submodules first.**
3. **Commit everything.** It runs `git add -A`, then commits as
   `sync: checkpoint <today's date>`. Untracked files are included.
4. **Merge in remote work.** The main remote is `origin`. With no `origin`, it is the
   first remote listed that is not `upstream`.
5. **Push your current branch** to every remote it may push to.
6. **Fetch again** and check that both sides match.

> **The sharp edge is `git add -A`.** A stray build folder, a downloaded file,
> or a secret in the tree becomes a commit. Your name is on it. Read
> `.gitignore` first, and start with `--dry-run`.

### What it will never do

| Never | Detail |
|---|---|
| Push to a public host on its own | GitHub, GitLab, Bitbucket, and Codeberg are fetched but not pushed. You can allow a host. See Settings. |
| Push to `upstream` | It is fetch only. So is any remote whose push address starts with `DISABLE` or `no_push`. |
| Resolve a merge conflict by itself | It aborts the merge and flags the repo. |
| Force-push | Not in the engine, and not in a conflict agent either. |
| Touch a repo in the middle of a rebase or merge | It is flagged and left alone. |
| Swallow a repo inside another repo | The inner repo is left out of the outer commit, and you get a warning. |
| Overwrite a partly staged file | If you staged a file and then changed it again, the repo stops as `ISSUE` and nothing is touched. |
| Commit a huge file or a mass deletion | Over 50 MB, or more than 50 deletions and nothing else, stops that repo. What you had staged stays staged. |
| Add or guess a remote | A repo with no remotes is reported. |

The same checks run inside submodules. If a changed submodule cannot be synced, the
main repo is left alone and reported.

### What it skips on purpose

- Repos found inside `node_modules/`, `vendor/`, `cache/`, `marketplaces/`,
  `.backups/`, or `.archive/`. Only repos are skipped. Plain files in those folders
  are committed with your repo unless `.gitignore` lists them.
- Empty repos with no commits yet.
- A detached HEAD, because there is no branch to push.
- Branches you do not have checked out. If one holds commits that are on no remote,
  the report names it.

Running it twice is safe. The second run finds nothing to do.

---

## Options

| Option | What it does |
|---|---|
| none | The repo you are in, and every repo below you |
| `--self-only` | Only the repo you are in |
| `--dry-run` | Shows what it would do. It fetches, but does not commit, merge, or push. |

You can also run the engine yourself. The folder and the number of repos at a time
come last. The defaults are the current folder and `8`.

```bash
bash ~/.claude/skills/spl-git-sync/scripts/git_sync_engine.sh --dry-run ~/code 8
```

## Settings

All of these are optional environment variables.

| Variable | What it does | Default |
|---|---|---|
| `GIT_SYNC_SKIP_HOSTS` | Hosts to leave alone. Never fetched, never pushed. | empty |
| `GIT_SYNC_PUSH_HOSTS` | Public hosts you allow pushes to, such as `github.com`. | empty |
| `NET_TIMEOUT` | Seconds allowed for each network call. | `300` |
| `MAX_BLOB_BYTES` | Refuses to commit a file larger than this. | `52428800` (50 MB) |
| `MAX_LONE_DELETIONS` | Refuses a commit that is only deletions, above this count. | `50` |

The two host lists take names or patterns, split by spaces or commas. The engine
checks the host in every fetch and push address. An SSH alias matches by its own name
or by the real host behind it. If the real host cannot be found, the remote is treated
as public. Skip wins over push.

```bash
export GIT_SYNC_SKIP_HOSTS="*.internal.example.com"
export GIT_SYNC_PUSH_HOSTS="github.com"
```

If your repos live on GitHub, you need the second line. Without it, they are fetched
and merged but not pushed, and they show as `ISSUE`.

---

## The five result statuses

| Status | Means | What follows |
|---|---|---|
| `OK` | Synced, or already in sync | Counted in the summary |
| `SKIP` | Empty repo, or detached HEAD | Listed, no action |
| `ISSUE` | Something is not proven: a failed push or commit, a partly staged file, a submodule that cannot be synced, a push address that differs, a remote that is down, a public host that is not allowed, no remotes, or work on no remote | Listed for you to fix |
| `ERROR` | Not a repo, or unreadable | Listed for you to fix |
| `NEEDS-AGENT` | Merge conflict, split history, or an unfinished git operation | One agent per repo, after the scan |

---

## Why it is bash and not agents

Many agents running the same git commands hit rate limits. One bash process does not.
An agent is used only for a repo marked `NEEDS-AGENT`. A failed login or a missing
remote is a line in the report, never an agent job.

---

## When NOT to use it

| You want | Use this instead |
|---|---|
| To see what is out of sync without changing your files | `scripts/git_sync_discover.sh` in this skill |
| To set up a new repo | `/spl-git-init` |
| To close a session | `/spl-wrapup` |

---

## Good moments to run it

1. You touched six repos today and cannot name which ones you pushed.
2. A shutdown or a handover is next.
3. You worked offline or on a second machine.
4. A rebuild or a move is coming, and nothing may live only on this disk.
5. A server was down earlier, and you want the backlog pushed now.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The instructions Claude follows |
| `README.md` | This page |
| `spl-git-sync.html` | The same page, styled |
| `scripts/git_sync_engine.sh` | The engine that does the sync |
| `scripts/git_sync_discover.sh` | A survey that fetches but never commits, merges, or pushes |

The survey prints one tab-separated line per repo per remote: path, branch, remote,
address, ahead, behind, status, local changes, and public or not.
Give it a folder and a search depth. The defaults are the current folder and `4`.

```bash
bash ~/.claude/skills/spl-git-sync/scripts/git_sync_discover.sh ~/code 4
```

To test the engine on throwaway repos in a temp folder:

```bash
bash ~/.claude/skills/spl-git-sync/scripts/git_sync_engine.sh --selftest
```

---

## Requirements

- `git`, `bash`, `find`, `xargs`, and `mktemp`.
- A git name and email. Without them the commit fails and the repo shows as `ISSUE`.
- Access to your remotes that works without a password prompt. The engine never stops
  to ask. A new SSH host key is accepted the first time. A changed key is refused.
- `timeout` is used when it is there. Stock macOS does not have it.
