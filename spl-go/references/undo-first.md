# Undo first: when /spl-go may run a destructive step

SKILL.md "Destructive Steps" points here. The helper is
`scripts/undo_snapshot.py`; `scripts/self_test.py` proves it. The aim: if
something goes wrong, the damage can be reversed easily.

## The rule in one line

A destructive step may run without asking only when a working undo exists
BEFORE the step runs, the undo has been proven by restoring it, and the exact
command to use it is written down where the user can find it.

"Proven" means the restored files themselves were checked, not an exit code. A backup that was never restored is not a backup.

## What counts as destructive

Judge by what information could be lost, not by the command name. A step is
destructive when, after it runs, some bytes, rows, refs, or settings that
existed before exist nowhere else. Common cases: `rm`, `mv` over a path,
overwriting a file, `git reset --hard`, `git clean`, `git checkout -- <file>`,
`git branch -D`, `git stash drop`, `git push --force`, any SQL `DELETE`,
`UPDATE`, `DROP`, `TRUNCATE`, or `ALTER ... DROP COLUMN` (a down migration does
not bring the values back), `docker compose down -v`, `docker volume rm`,
`docker system prune`, re-running a script that rewrites its own output.

A step is NOT destructive, and needs none of this, only when the exact current
bytes already live somewhere else, checked this turn:

- A tracked file whose working copy equals the pushed copy:
  `git diff --quiet <remote>/<branch> -- <file>` exits 0.
- A folder on the rebuild list: `node_modules`, `.venv`, `__pycache__`,
  `dist`, `build`, `.next`, `target`, `.cache`, and only when it is ignored by
  `.gitignore`. Any other "cache" goes to Lane 2, because it may hold the only
  copy of something.

## Before any step: refuse these targets

`/spl-go` refuses outright (Lane 3) when the target path:

- contains `~/.spl-go-undo`, a repo's `docs/undo-log.md`, or the script needed
  to restore (the operation would destroy its own undo);
- contains a mount point (`findmnt -R <path>` lists more than the path itself).
  Backup and delete must cross the same boundary, and a mount is never backed
  up here, so a target with one inside is never touched;
- is a whole disk, partition, volume group, or pool;
- resolves through a symlink to somewhere outside the repo or `$HOME`.

## Three lanes

Every destructive step goes into exactly one lane. When unsure, take the
stricter lane.

### Lane 1: the tool keeps an undo, just do it

| Act | Undo that must exist first | Check |
|---|---|---|
| Delete a local git branch | tag `spl-go-undo/<date>/<branch>` at its tip | `git rev-parse <tag>` equals the old tip |
| `git reset --hard`, rebase, amend | tag at old HEAD, `git status --porcelain --ignored` empty | tag resolves; nothing untracked or ignored to lose. If not empty, Lane 2 |
| Remove a tracked file | working copy equals pushed copy | `git diff --quiet <remote>/<branch> -- <file>` |
| Delete a rebuild-list folder | it is on the list and ignored | `git check-ignore <path>` |

### Lane 2: make the undo, prove it by restoring, then do it

The order is fixed. Steps 1 to 5 chain with `&&`, so any failure
stops before the destructive step. Step 7 runs no matter how step 6 ended.

1. **Reconcile first.** Read the undo log. A row left at `started` from an
   earlier run means that run died mid-step: check it and restore if needed
   before anything new.
2. **Size it.** `du -sx` the target. Free space after the backup must stay
   above 10 percent of the disk and above 20 GB. If not, Lane 3.
3. **Freeze the writer.** Stop the service, container, or process that writes
   the target, and keep it stopped through step 7. A consistent backup is not
   enough: writes made after the backup and before the delete would be lost.
   If the writer cannot be stopped, Lane 3.
4. **Make and prove the backup** with `scripts/undo_snapshot.py save`. It writes to `~/.spl-go-undo/<YYYY-MM-DD-HHMMSS>-<slug>/`:
   - a tar of the target, same boundary as the delete;
   - `manifest.json`: every file's path, sha256, size, and mode, read from the
     SOURCE before the tar is made, plus the restore command;
   - then it restores the tar into a scratch folder and checks every file's
     sha256 and mode against the manifest. Any mismatch, or zero files, stops.
     Every size gets this check; a check that skips big backups is no check.
5. **Write the undo log row** with status `started` and commit it, before the
   destructive step runs.
6. **Do the narrowest version** of the step, once. Prefer a move into the undo
   folder over `rm`. One step per undo folder. A batch over 20 paths is Lane 3.
7. **Check the result** with a live command, whatever step 6 returned (file
   gone, row count, service back up after the freeze ends). Set the log row to
   `checked`. If the result is wrong, restore, check the restore, set the row
   to `restored`, and say so first in the reply.

How to make and prove the undo, by kind of target:

| What | Make the undo | Prove it |
|---|---|---|
| Files and folders | `undo_snapshot.py save` | scratch restore, per-file sha256 and mode match |
| Uncommitted git work | `undo_snapshot.py save` on the whole work tree, `.git` included | scratch restore; `git status` in the copy matches |
| A whole repo (a main checkout, where `.git` is a folder) | tar of the folder with `.git`, plus `git lfs fetch --all` first when LFS is used | scratch restore; `git fsck` and `git status` in the copy with `GIT_CEILING_DIRECTORIES` set to the scratch folder, so git cannot fall back to the original |
| A linked worktree (`.git` is a one-line file) | tag its branch tip (Lane 1) and `undo_snapshot.py save` its files; the tar alone holds only a pointer, not the history | `git cat-file -e <tag>`; scratch restore of the files |
| Postgres | `pg_dump -Fc` plus `pg_dumpall --globals-only` | restore into a scratch database; row counts and a per-table hash of ordered rows match |
| SQLite | Python `sqlite3` `.backup()` | open the copy; per-table row count and hash of ordered rows match |
| Docker volume | tar from a throwaway container, writer stopped | scratch restore, per-file sha256 match; compose file is committed |
| Config file outside git | `undo_snapshot.py save` | same as files |
| Force push, branch only the user uses | push old tip to `spl-go-undo/<date>/<branch>` on every remote, then `git push --force-with-lease=<branch>:<old-tip>` | `git ls-remote` shows the backup ref on each remote |

### Lane 3: still ask first

No backup can undo these, or the harm lands on someone else first. `/spl-go`
puts one question in the reply, skips the step, and keeps working the rest of
the list.

- Anything sent to people: email, chat, a post, a card a client sees.
- Money: payments, refunds, plan changes, paid credits.
- Secrets and logins: rotating, revoking, or deleting a key or account.
- Anything a client sees, including a production deploy of client work.
- Any host reached over SSH, and any shared server. A snapshot of
  the whole server is not enough: rolling it back also undoes other people's work.
- Data in an outside service with no export and no trash.
- Any force push. After the user's yes, use the force push row in Lane 2.
- Anything on storage you cannot back up elsewhere.
- Creating or deleting a repo.
- Any step that hit a refuse rule, failed a Lane 2 check, or could not freeze
  its writer.

## The undo log

One file per repo: `docs/undo-log.md`, committed with the work, so the restore
command is in git even if the chat is gone. Work outside any repo logs to
`~/.spl-go-undo/undo-log.md`.

| when | what | lane | backup path | proof | restore command | status |
|---|---|---|---|---|---|---|

Status moves `started`, then `checked` (or `restored`), then `kept` once
the user has used the result for 14 days without a restore.

Every destructive step also gets one numbered item in the final reply: what
was removed, where the backup is, and the restore command in a copyable block.

## Keeping and clearing backups

- Backups stay at least 14 days.
- `undo_snapshot.py prune` removes only folders older than 14 days whose row
  is `kept`. It never removes anything else.

## What a same-disk backup covers

The undo folder sits on the same disk as the target. That undoes a mistake. It
does not cover a dead disk; that is the normal backup job's work.

## Where this conflicts with other rules

If the user's or the repo's `CLAUDE.md` is stricter, such as "always ask before
deleting data", the stricter rule wins. This file never loosens it.
