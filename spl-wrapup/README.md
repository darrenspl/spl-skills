# spl-wrapup

**One question: what still has to happen before I close this session?**

It answers by doing all of it. Logging the session, committing, pushing, updating
the board, mailing the client, and tidying branches happen in one command.

```
/spl-wrapup
```

This is the only skill in the family that writes to your repo, pushes code, and
sends email. Read section 3 before the first run.

---

## What you get

The run opens with the accomplishment summary and closes with a status line per
step. Here is a real shape of it.

```
## What we accomplished this session
1. **Context reader shipped** - context_read.py handles live, missing, and stale files.
2. **Recap caps enforced** - hook_check.py validates a draft before it is sent.

## What's NOT done
1. **Terminal colors unproven** - nobody has looked at the three bands on your screen.

## Recommendation
**a)** Check the colors and I finish the push.
**b)** Ship now and check colors next session.

...

🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁
            SESSION WRAP-UP COMPLETE!
🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁

✓ .aichats  2026-07-31-01-recap-skill  (4 files)
✓ RESUME.md  1 entry added, 2 stale entries pruned
✓ handoff    docs/handoff.md regenerated
✓ commit     a91c4e2  Session 2026-07-31 16:20 - recap skill
✓ push       origin ok, backup ok
- board      not configured, skipped
- client     not configured, skipped
✓ branches   1 deleted, 2 unmerged skipped
- insights   not configured, skipped
```

The very last line of every run is exactly 50 checkered flags. That is the
signal the whole sequence finished, and nothing is ever printed after it.

---

## What it does to your repo

Read this section twice. The default run is not read only.

### Files it writes

| What | Where | Note |
|---|---|---|
| Session log | `<repo>/.aichats/YYYY-MM-DD-NN-topic/` | Written by `/spl-aichats`. A `--00` summary and one verbatim `--NN` file per exchange. |
| Session index | `<repo>/.aichats/INDEX.md` | Written by `/spl-aichats`. Created if missing, updated on every run. |
| Resume log | `<repo>/RESUME.md` | Created if missing. One dated entry appended. |
| Handoff doc | `<repo>/docs/handoff.md` | Only on a full closeout, and only when the session did substantive work. |

### Things it deletes

**RESUME.md entries older than seven days are removed.** Entries you marked with
`<!-- pin -->` survive. Anything else drops out of the file. If you keep notes in
RESUME.md that you want forever, pin them before you run this.

**Local branches already merged into `main` or `master` are deleted.** It never
deletes the current branch, and never `main`, `master`, or `develop`. It never
deletes an unmerged branch. It reports the deleted and skipped counts.

### Things it sends

**It pushes to every configured remote, not just origin.** If your repo has a
second remote for backup, it receives the branch too.

**Everything that reaches outside git is off by default.** Board sync, the
stakeholder email, the handoff doc, and analytics only run if you create a
`.wrapup.json` naming the command to use. See "Optional integrations" below. On
a repo without that file, those steps report `skipped, not configured` and the
run is still complete.

**It ends by handing you the next prompt.** The last step before the banner
writes one paste-ready prompt for this project, built from what the session
actually finished and what remains. Run `/clear`, paste it, and the project keeps
moving in a fresh session with nothing re-asked and nothing redone. When it runs
long it also arrives as `docs/next-session-prompt.md`, so you are never copying
something you cannot see whole. This step is not optional; it is skipped only
when the project is done or the next move is a decision only you can make, and
the run says which.

### The commit

It stages explicit paths only. It never runs `git add -A` or `git add .`, because
another session running in the same repo would have its work swept into your
commit. Before committing it lists the staged files, scans the added lines for
em-dashes, and runs an obvious fast test or lint script if the repo has one. The
commit happens after those checks pass, never before.

### The safe mode

```
/spl-wrapup --log-only
```

Stops after the session log. You get the accomplishment summary and the
`.aichats/` files, and nothing else. No commit, no push, no RESUME edit, no board
sync, no email, no branch deletion. Use it when you want the record without the
consequences.

---

## Options

| Command | What runs |
|---|---|
| `/spl-wrapup` | The default. Full closeout, steps 0 to 13, ending with the next-session prompt. |
| `/spl-wrapup --log-only` | Summary plus the `.aichats/` log. Stops there. Zero side effects. |
| `/spl-wrapup --light` | The same thing. `--light` is an alias for `--log-only`. |

It never fires on its own. It runs when you invoke it or ask to close the session.

---

## When NOT to use it

This skill performs actions. Most of the time you want it, the split is easy.

| You want | Do this instead |
|---|---|
| Only the session log, mid-session | `/spl-aichats` |
| To repair a `.aichats/` history that drifted | `/spl-aichats repair` |
| The session logged but nothing committed | `/spl-wrapup --log-only` |
| To commit one specific change right now | Just commit it. This is a closeout, not a commit helper |
| To push without the rest of the closeout | `git push` |

That third row deserves its own sentence. If you want the record without the
consequences, do not go looking for a lighter skill. Run `--log-only`.

---

## Good moments to run it

1. Real end of a work session, when the code is ready to leave your machine.
2. A milestone landed and somebody outside the room should hear about it today.
3. You are switching to a different repo and want this one closed cleanly.
4. You are about to `/clear` and want a prompt that picks the work back up.
5. A quick checkpoint with `--log-only`, when you only want the record.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The instructions Claude follows. Written for the model. |
| `README.md` | This page. Written for you. |
| `spl-wrapup.html` | The same page, styled, for reading or sharing. |

---

## Requirements

- **`/spl-aichats` must be installed.** It is the one hard dependency. It owns
  the `.aichats/` folder layout, the file naming, and `INDEX.md`, and this skill
  calls it to do the session log. Without it the log step cannot run, in either
  mode. It ships in the same repo as this skill. Check with:

  ```bash
  test -d ~/.claude/skills/spl-aichats && echo installed || echo missing
  ```

  If it is missing, the wrap-up says so instead of skipping quietly, and offers
  to write a minimal summary by hand.
- `git`, with the remotes you want already configured.
- Everything else works on a plain repo with no extra setup.

---

## Optional integrations

Four steps reach outside git: the handoff doc, board sync, the stakeholder
update, and analytics. **All four are off until you turn them on**, and the
switch is one file at your repo root, `.wrapup.json`:

```json
{
  "handoff":    { "enabled": false, "command": "" },
  "board":      { "enabled": false, "command": "" },
  "client":     { "enabled": false, "command": "" },
  "insights":   { "enabled": false, "command": "" },
  "nextPrompt": { "enabled": false, "command": "" }
}
```

Set `enabled` to true and put the command your team actually uses in `command`.
A Jira CLI, a Linear command, a Slack webhook, a shell script, another skill.
This wrap-up does not know or care which tool it is; it runs what you named and
reports what came back.

Three things worth knowing:

1. **No file is the normal case.** Those steps report `skipped, not configured`
   and the run is complete. Nothing is degraded.
2. **It will never write this file for you.** Wiring an integration is a
   deliberate act by whoever owns the repo. It offers, once, then stops.
3. **`nextPrompt` is different.** The last step always produces a next-session
   prompt. The config only lets you swap in your own generator for it.

The stakeholder update in particular sends something to a person who is not in
the room. It shows you the recipient and the subject before it sends, and an
outward send cannot be taken back.
