---
name: spl-aichats-repair
description: >-
  Finds every Claude Code chat that has no .aichats record and writes the missing
  record into the repo the chat did its work in, moves records that were filed in
  the wrong repo, rebuilds each INDEX.md, then commits and pushes after one yes. Runs one bundled
  engine over the chat logs in ~/.claude/projects/ for all repos at once. Use when
  .aichats is missing chats, out of sync, or filed in the wrong repo, or when the user
  says "repair aichats", "sync my aichats", "aichats are missing", "rebuild the
  aichats index", or /spl-aichats-repair. Do not use to log the chat you are in now
  (that is /spl-aichats or /spl-wrapup).
model: inherit
effort: medium
user-invocable: true
metadata:
  version: "2.0"
  last_updated: "2026-12-31"
---

# /spl-aichats-repair: write the missing .aichats records

**The rule.** A chat that clearly did its work in one repo gets its record in THAT repo's
`.aichats/`, even when the chat was started somewhere else, such as a parent folder like
`~/src`. Only a chat with no clear repo is filed under the repo it was started in.
The engine enforces this. Never file a record somewhere else by hand.

One engine does the work: `assets/repair.mjs` (plain Node, nothing to install). Run it;
do not redo its steps by hand. It reads the chat logs under `~/.claude/projects/`, picks
each chat's repo from the files it wrote (subagent files included) and the commits it
made (a tool call that failed or was denied counts for nothing), and never writes a
second record for a chat that already has one, as far as it can see: the search for old
records looks only under `~/src`, in `~/.claude`, and in the repos the chat used. A record
filed anywhere else can be missed, and that chat gets a second one. Tell the user this when
their repos live outside `~/src`.

It also copies a README into each `.aichats/` that has none, when the `spl-aichats` skill is installed.

## Steps

### 1. Dry run and show the plan (writes nothing, about 30 seconds)

```bash
ENGINE=~/.claude/skills/spl-aichats-repair/assets/repair.mjs
PLAN="$(mktemp -d)/aichats-plan.json"; echo "$PLAN"   # a private temp folder, never a shared path
node "$ENGINE" --json > "$PLAN"
node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));
console.log(p.totals);
console.log("MISFILED");for(const m of p.misfiled)console.log(" ",m.folder,"->",m.to,"|",m.reason);
console.log("LEFT IN PLACE");for(const l of p.left)console.log(" ",l.folder,"|",l.reason);
console.log("BLOCKED");for(const b of p.blocked)console.log(" ",b.repo,"|",b.reason);
console.log("UNROUTED");for(const r of p.repos)if(r.kind==="unrouted")for(const s of r.newSessions)console.log(" ",s.date,s.topic,"|",s.reason);
console.log("ORPHANS",p.orphans)' "$PLAN"
```

Shell variables may not last from one command to the next. Set `ENGINE` and `PLAN` again in
each later step, with the path printed here.

All repos are the default. Only when the user names one repo, add `--repo <path>` (any
path inside that repo) to every engine command below. Such a run lists misfiled records but
never moves them, because a move writes in two repos. Tell the user the counts in plain
words, then the misfiled and unrouted lists. `misfiled`: the record sits in one repo, the
files the chat wrote are in another; or the chat's log is gone and the record's own
`Project:` or `Repo:` line names one other repo (only for records in a folder repo: a
git repo that holds other repos and git-ignores them, as some people make of `~/src`; each
entry has a `reason`). `left`: a record that may belong in another repo,
but whose it is or where it belongs is not certain; the engine never moves these, so
show the list and its reasons and do not move them by hand. With the reason `a file in it
looks like it holds a secret`, give the path only, never the value. It also lists a second record
of a chat that is already filed in the right repo (a copy made by hand or by an older
run): report it, do not delete it. `blocked`: a repo whose `.aichats`, `.archive` or
`INDEX.md` is a link, or a quarantine folder that is a link or sits under one; the
engine writes, moves and commits nothing there. Report it
and do not replace the link. `unrouted`: no clear work, and the start folder is
gone or in no repo; these go to `~/.claude/.ai-chats-unrouted/<start path>/.aichats/`.
`stillRunning`: last message under 60 minutes old, left for the next run (the chat
running this skill is one). `repos[].newSessions[]` has each planned record's `id`,
`date`, `topic`, `topics`, `file` and `reason`.

### 2. Ask once, then apply

Never ask which chats to record: it is all of them. Ask one question for the whole plan (write
the records, move the misfiled ones, commit, push) and wait for the answer. Skip the question
only when the user already said yes to all of that in this chat. Say in the question:

- A record quotes the chat's own words and file paths. A push sends it to every remote of that
  repo, a public one too.
- A push also sends any other commits on that branch that were not pushed yet, and it can
  start whatever that repo runs on push, such as a deploy.
- The engine takes out common secret shapes (private keys, known token forms, `password=` and
  `token=` values). It is a pattern check and can miss some.

If the yes covers writing but not committing, leave out `--commit` and skip step 4. If it does
not cover pushing, skip step 4.

```bash
OUT="$(dirname "$PLAN")/apply.txt"
node "$ENGINE" --apply --move-misfiled --commit > "$OUT" 2>&1; echo "exit $?"; cat "$OUT"
```

Each commit holds only what the engine wrote or moved, on the branch that repo has checked
out. Other changes in `.aichats` stay as they were, but `INDEX.md` is taken whole. What could
not be committed is remembered in `~/.claude/.aichats-repair.pending.json`, and a later run
with `--commit` takes it. For any later run here, use `>> "$OUT"` so step 4 sees it. When
`.aichats` is its own git repo (it has a `.git`), the commit lands inside it. A moved record keeps its
files; the engine fixes the `Project:` line of its summary and adds a `Session ID:` line
when the summary does not name the chat. Act on these output lines, and report each one:

- `INDEX.md has one auto marker without its pair, left alone: <path>`: records written,
  that index not rebuilt. Put the missing marker back on a line of its own:
  `<!-- ai-chats:auto:start -->` goes above the `# AI-Chats Index` heading that the end
  marker closes; `<!-- ai-chats:auto:end -->` goes below the last `### ` entry of that
  list. Then run `node "$ENGINE" --apply --commit --repo <that repo>`. If it is not
  plain where the marker belongs, change nothing and report the path.
- `committed: <repo>`: this repo has a new commit. Step 4 pushes these and no others.
- `... was moved out, and <repo> has not committed it yet`: the old repo waits, so the record is
  never missing from both. Fix the cause in the repo it went to, then run step 2 again.
- `not committed, merge or rebase in progress: <repo>` and `commit failed in <repo>: ...`:
  the record is written but not committed. Do not finish the merge or work around the
  error. Report it; once the cause is gone, `node "$ENGINE" --apply --commit --repo <repo>`
  commits what the engine wrote there.
- `INDEX.md looks like it holds a secret, left alone: <path>`: that index was not rebuilt or
  committed. Tell the user the path, never the value.
- `index not rebuilt in <repo>: ...`: that index was not written; the records are.
  `not written: chat <id> in <path>: ...`: that one record was not written; the rest
  were. `index left alone: ...` and `not committed: <repo>: ...`: the repo is on the
  `blocked` list. Change nothing and report the line.
- `move skipped`, `move fail` (the record is still where it was, whole), and
  `moved, but the old folder could not be removed in full` (the record is whole in its
  new repo; what is left of the old folder is in the `.moving-` folder the line names,
  which is never a record and never committed): report as they are.
- `left alone, not made by this run: <path>`: a `.moving-` entry the engine did not
  make. It is never removed and never committed. Report the path; do not delete it.
- `Another repair run is writing (pid N)`: exit 1, nothing written. One `--apply` run at
  a time (lock file `~/.claude/.aichats-repair.lock`). Wait and run again. Remove the
  lock file only when no repair is running.
- `chat log skipped, it could not be read: <path>`: that one chat was left out; the
  rest of the run went on. Report the path.

### 3. Fix junk folder names

New folders are `<date>-<NN>-<topic>`; the topic is three words from the chat's title or
first message, so a few come out as noise (`https-image-x7f3k`). Rename only those,
with two or three plain words from that chat's `topics`. A loop run is named from its
last reply (`t002-done-committed`); leave those. Rename only in a repo with a `committed:`
line. For each rename:

```bash
git -C "$REPO" mv ".aichats/$OLD" ".aichats/$NEW"
# then change the "### $OLD" heading in "$REPO/.aichats/INDEX.md" to "### $NEW"
git -C "$REPO" commit -q -m "docs(ai-chats): rename session folder" -- ".aichats/$OLD" ".aichats/$NEW" .aichats/INDEX.md
```

When `.aichats` is its own git repo, work inside it: `git -C "$REPO/.aichats" mv "$OLD" "$NEW"`,
commit with `-- "$OLD" "$NEW" INDEX.md`. For an unrouted folder, when `~/.claude` is a git repo: `git -C ~/.claude mv`
the folder, and commit the old path, the new path and that `INDEX.md`. When nothing was
committed, skip this step: the engine remembers those folders by name.

### 4. Push every repo the engine committed

Only after the yes in step 2. If a new record holds a password, key or token, do not push that
repo: tell the user which file it is in, never the value. Fetch first, never push over a remote
that is ahead, then ask the remote what it holds. A remote named `upstream` is skipped: in a
fork that is someone else's repo.

```bash
sed -n 's/^committed: //p' "$OUT" | sort -u |
while read -r d; do
  b=$(git -C "$d" branch --show-current 2>/dev/null)
  [ -n "$b" ] || { echo "SKIP (not a repo, or no branch): $d"; continue; }
  rs=$(git -C "$d" remote | grep -vx upstream)
  [ -n "$rs" ] || { echo "NO REMOTE: $d"; continue; }
  printf '%s\n' "$rs" | while read -r r; do
    git -C "$d" fetch -q "$r" || { echo "FETCH FAILED $r: $d"; continue; }
    if git -C "$d" rev-parse -q --verify "$r/$b" >/dev/null && ! git -C "$d" merge-base --is-ancestor "$r/$b" HEAD
    then echo "REMOTE AHEAD $r/$b: $d"; continue; fi
    git -C "$d" push -q "$r" "$b" &&
      [ "$(git -C "$d" rev-parse HEAD)" = "$(git -C "$d" ls-remote "$r" "refs/heads/$b" | cut -f1)" ] &&
      echo "SYNCED $r/$b: $d" || echo "PUSH FAILED $r: $d"
  done
done
```

`REMOTE AHEAD`: when that repo has no other uncommitted changes, run
`git -C "$d" pull --rebase "$r" "$b"` and the loop again; on a conflict,
`git -C "$d" rebase --abort` and report the repo. Call a repo synced only when every one
of its remotes printed `SYNCED`. Report every other line as it is.

## Verification

```bash
node "$ENGINE" --json | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>console.log(JSON.parse(s).totals))'
```

`create` must be 0 and `misfiled` must be 0 (not `misfiled` after a `--repo` run, which only lists
those). One allowed cause for a new `create`: a
chat that was `stillRunning` in step 1 has gone quiet since; run step 2 again for it.
Anything else is a fault: stop and report it, never apply again to make the number move.
After any edit to the engine: `node --test ~/.claude/skills/spl-aichats-repair/assets/repair.test.mjs`.

## Other engine flags (full table: README.md)

`--rehome-orphans`: only when `orphans` is not empty (a `.aichats` in `~` or `~/src` that is
in no repo). Runs alone, writes no new records, prints where each folder would go; with
`--apply` it moves them after a backup to `~/.claude/.ai-chats-orphan-backups/`.
No flags at all: the dry run as text. Also `--min-exch N` and `--projects <dir>`.

## Design principles

1. **Dry run first.** Nothing is written without `--apply`.
2. **One record per chat.** Recorded means: its ID is on a `Session ID`, `transcript` or
   `conversation log` line of a record, or the chat wrote the record itself (Write tool
   or shell), in a folder dated inside the chat's own days. Index files and their
   backups are not records. A chat that only edited another chat's record is not
   recorded and gets its own.
3. **Nothing is overwritten.** `INDEX.md` is merged between its two markers after a copy
   to `.aichats/.archive/`, and put in place whole, never written in place. A repo whose
   `.aichats`, `.archive` or `INDEX.md` is a link is skipped whole (`blocked`): no
   write, no move, no commit. One `--apply` run at a time (lock file). A moved record keeps its files; only its summary changes
   (`Project:` line, and a `Session ID:` line when it did not name the chat). A move
   takes the old folder out of the way in one rename (a `.moving-` folder), copies it, and
   removes it last; it does not start when that folder could not be removed. Never moved, and listed under `left` with the reason: a loose
   record file, a record two chats claim or that names another chat, one whose chat has
   two log copies that name two repos or a copy still running, one made through the
   shell, one whose summary the chat did not write (an edit or a write over an old summary does not count) or wrote in a work folder that is gone, one in a folder git does not know as a repo, one in a `.aichats` deeper in the
   repo, one that the other repo wins only by a commit on a command line that ended
   in an error, one with a file the other repo git-ignores, one whose folder is a link, one with no plain `--00.md` summary file or with
   more than one, one whose Session ID is not on a label that opens a line at the top
   (`Previous Session ID:` does not count; nor a top that names two chats), and one whose `Project:` and `Repo:` lines (read at the top, under
   `## Technical Details` and under a plain `## Repository` heading only) name two repos or a repo with a space in its name.
4. **Summary only.** One `--00.md` per chat, marked as reconstructed, naming its log and
   why that repo. No word-for-word exchange files.
5. **Sync everything.** One yes covers the whole plan. Never ask which chats to record.

## Assumptions

- `model: inherit`, `effort: medium`: the engine does the thinking; the turn runs
  commands, reads their output and renames a few folders.
- This skill needs no other skill. `/spl-aichats` has an older, simpler repair mode; use one
  of the two, not both in one go.
- The push loop lives here because this skill commits `.aichats` alone, never the other open
  changes in a repo.
