# spl-aichats-repair

**One question: which chats did I have, and why is `.aichats/` missing some of them?**

It reads the Claude Code chat logs, finds every chat that has no record, and writes
the missing record into the repo that chat did its work in.

```
/spl-aichats-repair
```

---

## The one rule it follows

A chat that clearly did its work in one repo gets its record in **that repo**, even
when the chat was started in `~/src`.

A chat with no clear repo is filed under the repo it was started in. If it was started
in no repo, see "How a chat finds its repo".

This page often uses `~/src` as the example. Some people make the folder that holds all
their repos a git repo too, one that git-ignores the repos inside it. This page calls
that a folder repo. You do not need one.

---

## What you get

A plan first. Then one question. After your yes: the records, the moves, a rebuilt
index, a commit and a push.

### 1. The plan

The engine prints what it will write before it writes anything. This is a
made-up sample, cut short.

```
=== .aichats repair DRY RUN (plan only) ===
Sessions: 40  |  repos targeted: 6  |  create: 12  |  already documented: 27  |  misfiled: 2

~/src/my-app [git]  (+9 new, 3 existing)
     - 2026-01-05  Opus-4.5     3t  login-page-layout
     - 2026-01-08  Opus-4.5    11t  password-reset-email  also: my-api
     ... +7 more
~/src/my-api [git]  (+2 new, 0 existing)
     - 2026-01-09  Sonnet-4.5  10t  rate-limit-errors
     ... +1 more
[UNROUTED] ~/.claude/.ai-chats-unrouted/tmp-scratch  (+1 new, 0 existing)
     - 2026-01-07  Sonnet-4.5   4t  quick-regex-question

Misfiled records (filed in one repo, the work was in another); --apply --move-misfiled moves them:
     - ~/src/.aichats/2026-01-06-03-search-box  ->  ~/src/my-app/.aichats  [deliverable writes (w 12.0)]
     - ~/src/.aichats/2025-11-02-01-api-tokens  ->  ~/src/my-api/.aichats  [log gone, repo named on the record's Project or Repo line]

Records left in place (they may belong in another repo, but the owner or the target is not certain):
     - ~/src/my-app/.aichats/2026-01-04-01-broken-link  [it was made through the shell, so its owner is a guess]

1 chat(s) skipped as still running (last message under 60 minutes old).

1 session(s) had no routable repo; they land under ~/.claude/.ai-chats-unrouted/ if applied.

Review the plan above, then re-run with --apply to write.
```

How to read it:

| Word in the plan | Meaning |
|---|---|
| `create` | Chats with no record anywhere. One record is written for each. |
| `already documented` | Chats that have a record. They are skipped. |
| `misfiled` | The record sits in one repo, but the files the chat wrote are in another. Or the log is gone and the record itself names another repo. |
| `left in place` | The record may belong in another repo, but whose it is or where it belongs is not certain. It is never moved. The reason is printed. |
| `Repos skipped whole` | The repo's `.aichats` folder, its `.archive` folder or its `INDEX.md` is a link (for a quarantine folder: that folder, or `~/.claude/.ai-chats-unrouted` above it). Nothing is written, moved or committed there. |
| `[UNROUTED]` | No repo could be found for the chat. See "How a chat finds its repo". |
| `still running` | The last message is under 60 minutes old. The chat is left for the next run. |
| `11t` | 11 human turns. |
| `also:` | Other repos the chat touched. |

### 2. One summary file per missing chat

Each chat with no record gets one folder and one `--00.md` file. A sample:

```markdown
# AI Chat Session: Password reset email
- **Date:** 2026-01-08
- **Model:** Opus-4.5
- **Tool:** Claude Code
- **Project:** my-app
- **Topic:** Password reset email
- **Session ID:** 00000000-0000-4000-8000-000000000001
- **Exchanges:** 11
- **Branch(es):** main
- **Reconstructed:** Yes, created by /spl-aichats-repair from conversation logs (routed by files-touched)

## Summary
The reset email is now sent, and its link stops working after one hour.

## Key Topics Discussed
- send an email when someone asks for a new password
- make the link stop working after one hour

## Files Touched (this repo)
- `src/reset.js`
- `docs/login.md`

## Also Touched (other repos)
- `~/src/my-api`

## Status
Reconstructed from the conversation log. Not reviewed by a person.

## Source
- **Raw conversation log:** `~/.claude/projects/-home-you-src-my-app/00000000-0000-4000-8000-000000000001.jsonl`
- **Routing:** deliverable writes (w 48.0)
- **Reconstructed by:** /spl-aichats-repair on 2026-01-10
```

Where each part comes from:

| Part | Source |
|---|---|
| Heading, Topic, folder name | The chat's title when it has one, else its first real message, else its last reply. |
| Summary | The last real reply in the chat, cut to 300 characters. |
| Key Topics | The first five real messages you typed. |
| Files Touched | Up to 30 files the chat wrote in this repo. Session notes are left out. |
| Routing | The reason the engine picked this repo. |

Word-for-word exchange files (`--01.md`, `--02.md`) are never written. The summary
names the log it was built from. Claude Code deletes old logs after a while, so that
path often stops working, and then the summary is the only copy left. That is a good
reason to run the repair often.

### 3. Misfiled records moved

A record is misfiled in two cases:

- The chat's log still exists, and the files the chat wrote are in another repo.
- The log is gone, the record sits in a folder repo, and its own
  `Project:` or `Repo:` line names exactly one other repo.

With `--move-misfiled`, the record folder is moved into the right repo. The folder
keeps its name. If that name is taken there, it gets the next free number for that
day. In the summary file the `Project:` line is corrected, and a `Session ID:` line is
added when the summary does not name the chat, so the next run still knows the record.
Word-for-word exchange files are not changed, and a link inside the record is copied as
it is. The index in both repos is rebuilt.

The move cannot leave half a record behind. First the old folder is taken out of the way in one step, into a folder beside it whose name starts with `.moving-`. Then it is copied next to its new place, and the summary is corrected in the copy. The new copy is put in place whole, and only then is the old folder removed. If the copy fails, it is deleted and the old folder is put back. A move does not start when the old folder could not be removed afterwards, or when a folder inside the record cannot be read. If a file in the old folder still cannot be removed (a locked file, say), what is left stays in that `.moving-` folder, and git sees the old record go as one whole delete. A `.moving-` folder is never a record and is never committed. The engine removes only the ones it made itself in that run. Any other `.moving-` entry is left alone, and every run with `--apply` prints its path until you remove it.

A record is moved only when it is certain whose it is and where it belongs. If not, it stays, and the plan lists it under "Records left in place" with the reason. That is the case when two chats claim the record, when another file in it names a different chat, when its Session ID is not on a label line at the top of the summary, above the first heading of any kind (a line like `Previous Session ID:` does not count), or the top names two chats, on two lines or on one, when two copies of the chat's log name two repos or one copy is still running, when the record folder is a link, when one of the two repos is on the "Repos skipped whole" list, when it has no `--00.md` summary, has more than one, or that file is a link, when it was made with a shell command, when the chat edited a file in it but did not write its summary (only a summary the chat made new counts, not an edit and not a write over a summary that was already there), when it sits in a folder that git does not know as a repo, when it sits in a `.aichats` folder deeper in the repo (a docs example, say) and not in the repo's own, when the other repo wins only by a commit on a command line that ended in an error, when the other repo git-ignores one of the record's files (the move would take that file out of version control), and when its `Project:` and `Repo:` lines name more than one repo or a repo with a space in its name. A `Project:` or `Repo:` line is read in these places only: at the top of the summary, above the first heading, under `## Technical Details`, and under a heading that is only `## Repository`, `## Repo` or `## Project`. Under any other heading it is not read, because those parts hold the chat's own words. A line like `Repo: not ~/src/foo` or `Repo: none` names no repo. A bare repo name on a `Repo:` line never picks the target, but it counts as a second repo. A path on that line that is no repo makes any other name on the line a guess, so the record stays. A record also stays when the chat wrote its summary in a work folder that is gone and a record with the same name now sits in the repo. On a `Project:` line that holds more than the project (`Project: src | Branch: x`), a move changes the project only and keeps the rest. A record also stays when a file in it looks like it holds a secret. Git settings left in the shell that starts the run (`GIT_DIR`, `GIT_WORK_TREE`) are dropped first, so no commit can land in another repo.

The same list names one more kind of record: a second record of a chat that is already filed in the right repo. It can be a copy made by hand, or one left by an older run. Look at it and remove it by hand. The same record in a loop copy of the repo (`.worktrees/<repo>-<task>`) is not listed.

### 4. A rebuilt INDEX.md

Every dated folder in `.aichats/`, newest first, between two marker lines. Anything
you wrote by hand outside the markers is kept.

### 5. A commit and a push

The skill commits its records in each repo it wrote to, then pushes only the repos that
got a commit to their remotes and checks that the remote holds the same commit.

---

## What it does to your repos

This one writes. Read this part before you run it.

**It asks once, for the whole plan.** It does not ask which chats to record. After your
yes it writes a record for every chat that has none, commits, and pushes. You can say
yes to the writing and no to the push.

**A record quotes your chat.** It holds your first messages, the last reply and file
paths. A push sends that to every remote of the repo. If the repo is public, so is the
record. Read the new records first.

**Secrets are taken out, by pattern.** Private keys, common token forms, and long
`password=` or `token=` values become `[removed: looks like a secret]`. A misfiled
record that holds one is not moved or committed, only listed. This is a pattern check.
It can miss a secret.

**Inside each repo:**

| Action | Detail |
|---|---|
| Creates `.aichats/` | Only if the folder is missing. |
| Copies a README | From the `spl-aichats` skill, only when that skill is installed and `.aichats/README.md` is missing. |
| Creates chat folders | One per chat with no record, named `YYYY-MM-DD-NN-topic`. |
| Writes `Model--00.md` | One summary file in each new folder. |
| Moves misfiled folders | Only with `--move-misfiled`. Only the summary file changes: its `Project:` line, and a `Session ID:` line when it did not name the chat. |
| Updates `.aichats/INDEX.md` | Only the part between the two markers. The old file is copied to `.aichats/.archive/INDEX.<timestamp>.md` first. |

**It never writes a second record for a chat.** A chat counts as recorded when its ID
is on a `Session ID`, `transcript` or `conversation log` line of a record, or when the
chat wrote a record itself, with a file edit or with a shell command. A chat that only
edited another chat's record, or a record dated outside its own days, does not count
as recorded, so it gets a record of its own. The engine
checks the `.aichats` folders of every repo under `~/src`, of `~/.claude` and
`~/.claude/skills`, of the quarantine folders, and of each repo the chat ran in.
`INDEX.md`, `README.md` and the index backups in `.archive` are not records, so a chat
that is only named there still gets its record.

**INDEX.md is handled with care.** A hand-written index with no markers is kept as it
is, and the generated list is added below it. An index with only one of the two
markers is left alone, and the engine prints its path. The skill puts the missing
marker back and runs the engine with `--apply --repo <path>` to rebuild that index.
The index is never changed in place: the new one is written to a temp file and then put in place whole, with the file mode of the old one. If one index cannot be written, the engine prints the repo and goes on with the rest. The same holds for a record and for a log: one chat that cannot be written, or one chat log that cannot be read, is listed, and the run goes on.

**Links are never followed.** If a repo's `.aichats` folder, its `.archive` folder or its `INDEX.md` is a link, a write there would land outside the repo. Such a repo is skipped whole: no record is written, nothing is moved in or out, and nothing is committed. The plan lists it under "Repos skipped whole" with the reason. The same holds for a quarantine folder when it, or `~/.claude/.ai-chats-unrouted` above it, is a link.

**One writing run at a time.** A run with `--apply` puts a lock file at `~/.claude/.aichats-repair.lock` and removes it when it ends. A second run with `--apply` started in that time stops with a message and writes nothing, so two runs cannot write two records for one chat. A lock left by a run that was killed is taken over by the next run. A dry run needs no lock.

**Git:** the commit holds only what the engine wrote or moved in `.aichats`. Your own
other changes stay out of it, staged or not. `INDEX.md` is the exception: it is one
file, so your open edits in it go along. When a record moves, the repo it left is
committed only after the repo it went to holds it in a commit. The commit goes on the branch that repo has
checked out. A repo in the middle of a merge or a rebase is skipped, and the engine
says so. When `.aichats` is its own git repo, the commit lands in there.

**Network:** the engine never uses it. The push step of the skill sends the
`.aichats` commits to each repo's own git remotes. It fetches first and will not push
over a remote that is ahead. A push also sends any other commits on that branch that
you had not pushed yet. A remote named `upstream` is skipped.
A push can start whatever that repo runs on push, such as a deploy.

**Outside your repos**, four paths can change:

| Path | When |
|---|---|
| `~/.claude/.ai-chats-unrouted/<start path>/.aichats/` | A chat matched no repo, so its record lands here. With `--commit` it is committed when `~/.claude` is a git repo. |
| `~/.claude/.ai-chats-orphan-backups/<timestamp>/` | A backup copy, made and compared before `--rehome-orphans --apply` moves a folder. No good backup, no move. |
| `~/.claude/.aichats-repair.pending.json` | The list of what the engine wrote and has not committed yet. A later run with `--commit` takes it from there. It is gone once all is committed. |
| `~/.claude/.aichats-repair.lock` | The lock file. It is there only while a run with `--apply` is going. |

---

## Options

The skill runs the engine for you. You can also run it by hand:

```bash
node ~/.claude/skills/spl-aichats-repair/assets/repair.mjs
node ~/.claude/skills/spl-aichats-repair/assets/repair.mjs --apply --move-misfiled --commit
```

| Flag | What changes |
|---|---|
| *(none)* | Dry run. It prints the plan and writes nothing. This is the default. |
| `--apply` | Writes the plan: folders, `--00.md` summaries, updated INDEX.md. |
| `--move-misfiled` | Together with `--apply`: moves each misfiled record folder into the repo the work was in. |
| `--commit` | Together with `--apply`: commits what the engine wrote or moved, in each repo. Prints `committed: <path>` for each one. Local only. |
| `--repo <path>` | Limits the run to one repo. Any path inside the repo works. A path in no repo stops the run with a message. With `--apply` it also rebuilds that repo's index, even when there is no new record to write. It lists misfiled records but never moves them. |
| `--json` | Prints the plan as JSON: `totals`, `repos`, `skipped`, `misfiled`, `left`, `blocked`, `orphans`. |
| `--rehome-orphans` | For a `.aichats` folder in `~` or `~/src` that is in no repo. Prints where each chat folder would go. With `--apply` it moves them, after a backup. A folder moves only when it has a dated name and one summary that names one chat at the top. It runs alone and writes no new records. |
| `--min-exch N` | Fewest human turns for a chat that did no work in a repo. Default 3. |
| `--projects <dir>` | Reads logs from another folder. Default `~/.claude/projects`. |

What could not be committed is remembered, and the next run with `--commit` takes it. To
commit only one repo later (after a merge was in the way, say), name it:

```bash
node ~/.claude/skills/spl-aichats-repair/assets/repair.mjs --apply --commit --repo ~/src/some-repo
```

---

## Which chats count

| Left out | Why |
|---|---|
| `agent-*.jsonl` files | Those are subagent logs, not your chats. The files a subagent wrote still count for the chat that started it. |
| Auto-summaries | Short machine-made summary runs, found by their first line. |
| Chats with no real model | Machine runs, and observer runs of the claude-mem plugin (a working folder inside `.claude-mem`). |
| Chats under 3 human turns that did no work | False starts and one-line checks. Change the bar with `--min-exch`. |
| Chats still running | Last message under 60 minutes old. Their repo can still change. |

A short chat **is** kept when it did work: it wrote a file in a real repo, or it made
a git commit. One prompt that changed a file and committed it gets a record.

Tool results, skill text, hook text and compaction summaries never count as turns.
The same goes for the setup commands `/model`, `/effort`, `/mcp` and `/clear`, for
notices that a background task ended, and for messages sent by another chat.

---

## How a chat finds its repo

The folder name under `~/.claude/projects/` only says where a chat was started. The
engine looks at what the chat did, and gives points to each repo.

| What the chat did | Points | Counts as real work |
|---|---|---|
| Wrote or edited a file (subagent files too) | 3 each | Yes |
| Made a git commit | 3 each | Yes |
| `cd` or `git -C` into a folder | 2 each | No |
| Had a working folder there | 1.5 | No |
| Read a file | 0.3 each | No |
| Wrote a bookkeeping file | 0.15 each | No |

1. **Real work wins.** The repo with the most real-work points gets the record. On a
   tie, a repo that sits inside the other one wins: `~/src/foo` beats `~/src`, and
   `~/.claude/skills` beats `~/.claude`.
2. **Bookkeeping never decides.** Session notes in `.aichats/`, `RESUME.md`,
   `HANDOFF.md`, `INDEX.md`, plan files, memory files and your own
   `~/.claude/CLAUDE.md` change in almost every chat. A commit that holds only those does not
   count.
3. **No real work anywhere?** The repo with the most points wins, unless the top two
   are within one point of each other.
4. **No clear repo: the start folder.** With a close tie or no points at all, the
   record goes to the repo the chat was started in. A chat started in `~/src` lands in
   `~/src/.aichats/` when `~/src` is itself a git repo.
5. **Start folder gone or in no repo?** If exactly one repo on this machine has the
   same folder name as one of the chat's working folders, it gets the record. This
   saves chats from another machine.
6. **Still nothing: the quarantine folder.** The record goes to
   `~/.claude/.ai-chats-unrouted/`, in a folder named after the start path. This
   is where a chat from a temp folder that no longer exists ends up.

A few special cases:

- A commit is counted for the folder its own `git -C` names. With no `git -C`, it is
  the folder of the last `cd` before it. A `git -C` on an earlier command does not
  carry over, and a `cd` inside `( ... )` ends where the bracket closes. The words
  `git commit` inside an `echo`, or inside the message of another commit, are not a
  commit. Neither is `git commit --dry-run`.
- What a commit holds is read from the paths it names, after `--` or as plain words
  after its options. If it names none, it is read from the `git add` commands before it
  in the same repo, back to the commit before. With `-a` the commit takes every changed
  file, so the `git add` list is not used. A redirect like `> /dev/null` is not a path.
- A commit whose staged files are not in the chat's folder today (the shell stood
  somewhere else, or the files are gone since) still shows that the chat did work, so a
  short chat is kept. It gives no repo any points.
- The wrap-up commit does not count. A chat started in `~/src` writes its files in
  `~/src/foo` and then runs `git add -A && git commit` in `~/src`: that commit gives
  `~/src` no real-work points, because it names no file and the chat wrote no file of
  `~/src` itself. A commit that names its work files (`git commit -- app/x.js`) always
  counts.
- A worktree inside a repo counts for that repo, even when the repo git-ignores the
  folder it is in (`.claude/worktrees/`).
- A `.aichats` folder is never picked as the repo, even when it is a git repo itself.
  `~/src/.aichats` counts as `~/src`.
- A task worktree that was removed later, `.worktrees/<repo>-<task>`, counts for `<repo>`.
- A repo does not own a path it git-ignores. In a folder repo like `~/src`, a deleted
  repo under `~/src` does not count as work in `~/src`.
- Temp folders, paths from another operating system, and commands run over `ssh` give
  no points.
- A path in a log that does not start at the root (a file written or read) is counted from the chat's own folder at that point, never from the folder the engine runs in.
- A tool call that failed or was refused gives no points and claims no record: a file edit that was denied, a shell command that a hook blocked. A shell command that ran and ended in an error still counts, because the log does not say which part failed. The one exception is a commit that is the last command on its line: that commit did not go in. Any other commit on such a line can say where a new record goes, but a record that is already filed is never moved on it alone.

Each summary records the routing reason, so you can read why a chat landed where it did.

---

## Known limits

- **Some checks look only under `~/src`.** A chat finds its repo anywhere on your disk.
  But the search of all repos for old records, the match by folder name, and the match
  for a removed `.worktrees` folder read repos under `~/src` and up to four folders
  deep. If your repos live elsewhere, a record is still found in the repo the chat did
  its work in or ran in. One filed in some third repo is not, and that chat would get
  a second record. Read the plan with that in mind.
- **An old record moves only when it says where it belongs.** When the log is gone,
  the engine has the record's `Project:` and `Repo:` lines and nothing else. A record
  in `~/src/.aichats` that names no other repo there, or names two, or names a repo
  with a space in its name, stays in `~/src`.
- **A second clone is its own repo.** A chat that worked in a clone or a loop copy of
  a repo gets its record in that copy, on the branch checked out there.
- **Some records are known but never moved.** A loose record file that is not in a
  dated folder, a folder that names two chats or that two chats claim, a record folder
  that is a link, a record with no plain `--00.md` summary file or with more than one,
  a record the chat made with a shell command, a record whose summary the chat did not
  write, and a record in a `.aichats` folder deeper in the repo all
  count as "already documented", and they stay where they are. The plan lists each one
  with the reason.
- **Folder names can be noise.** The name is three words from the title or the first
  message. The skill renames the few that say nothing.

---

## When NOT to use it

| You want | Use this instead |
|---|---|
| To log the chat you are in right now | `/spl-wrapup`, or `/spl-aichats` on its own |
| A handoff file for the next chat | `/spl-hand-off` |
| To commit and push everything else in a repo | `/spl-git-sync` |

The closest neighbour is `/spl-aichats`. It records the chat you are having. This one
records the chats you already had and never wrote down.

`/spl-aichats` also has a repair mode. That one is older and simpler. This skill is the
fuller, newer repair, and it does not need `/spl-aichats` to be installed. It knows the
records the older one wrote, so it does not write them again.

---

## Good moments to run it

1. You worked from one parent folder like `~/src` all week, and the records piled up in `~/src/.aichats` and not in the repos.
2. You cloned a repo on a second machine and `.aichats/` holds far fewer folders than you expect.
3. INDEX.md lists five chats and the folder holds twenty.
4. A long unattended run ended, and its chats have no records.
5. Once a week, before Claude Code deletes the old logs.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The steps Claude follows. Written for the model. |
| `README.md` | This page. Written for you. |
| `spl-aichats-repair.html` | The same page, styled, for reading or sharing. |
| `assets/repair.mjs` | The engine. Reads every log, picks the repo, writes, moves, updates each INDEX.md, commits. |
| `assets/repair.test.mjs` | 56 tests for the engine. Each one builds its own throwaway home folder. |

Run the tests after any change to the engine:

```bash
node --test ~/.claude/skills/spl-aichats-repair/assets/repair.test.mjs
```

---

## Requirements

- This folder in `~/.claude/skills/`. It needs no other skill.
- `node` 18 or newer on PATH. The engine is one plain file with nothing to install.
- `git` on PATH.
- Claude Code chat logs under `~/.claude/projects/`. Without them there is nothing to
  rebuild.
- Works on Windows and on Linux or WSL. The engine handles both path styles and skips
  paths that belong to the other operating system.
