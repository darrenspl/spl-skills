---
name: spl-wrapup
description: "The single end-of-session wrap-up. Invoke when the user says \"wrap up\", \"wrap up the session\", \"log this session\", \"update ai-chats\", \"close out\", or \"/spl-wrapup\". (The old separate wrap-up-session skill was folded in here.)"
version: "2.0"
last_updated: "2026-08-11"
user_invocable: true
---

# /spl-wrapup - The One Session Wrap-Up

The single, authoritative end-of-session skill. It consolidates session logging, git hygiene, client comms, and analytics into one place. Session logging is **delegated** to `/spl-aichats`, which owns the AI-Chats Protocol. See "Dependency: /spl-aichats" below before running this skill for the first time.

## Modes

| Invocation | Runs | Use when |
|---|---|---|
| `/spl-wrapup` *(default)* | **Full closeout** - all steps 0–13. | Real end-of-session: ship the work, update the client, close the books. |
| `/spl-wrapup --log-only` *(alias `--light`)* | **Steps 0–1 only**: session summary + `.aichats/` log. **No** commit, push, RESUME edit, board sync, client email, branch cleanup, or insights. | A quick checkpoint / "just log this" with zero side effects. |

**Never auto-fire.** Run only when the user explicitly invokes `/spl-wrapup` or asks to wrap up / log the session.

---

## Dependency: `/spl-aichats`

This skill has one hard dependency. Step 1 does not work without it.

| | |
|---|---|
| **Skill** | `/spl-aichats` |
| **Installed at** | `~/.claude/skills/spl-aichats/` |
| **Source** | the same repo this skill ships in, `spl-aichats/` |
| **What it owns** | the `.aichats/` directory layout, the file naming rules, the `--00` summary and `--NN` verbatim formats, and `INDEX.md` |
| **What this skill calls** | `/spl-aichats` with no argument, its default log mode |
| **Required in** | both modes. `--log-only` is Step 0 plus this call and nothing else |

### Why it is a separate skill and not inlined

The protocol has a life outside a wrap-up. You log mid-session, you initialize a
new repo, you repair a history that drifted. Those are three modes this skill
never uses, and copying only the log half into this file leaves two documents
describing the same file format, which drift within a month.

### What `/spl-aichats` does when Step 1 calls it

1. Creates `.aichats/` and drops in `README.md` and `INDEX.md` if the repo has none.
2. Picks today's session folder, or reuses one when this session continues an earlier one.
3. Writes `<Model>--00.md`: summary, technical details, lessons learned, next steps.
4. Writes `<Model>--01.md` and up, one per exchange, verbatim.
5. Updates `INDEX.md` with a new row and refreshed counts.
6. Reports the folder path and file count. It never commits and never pushes.

Its other two modes, `init` and `repair`, are not part of a wrap-up. Do not call
them from here. `repair` in particular rewrites history and defaults to a dry
run for that reason.

### If it is not installed

Check first:

```bash
test -d ~/.claude/skills/spl-aichats && echo installed || echo missing
```

Missing is not a reason to skip the log and not a reason to fabricate one. Tell
the user it is missing, point them at `spl-aichats/` in this repo, and offer the
minimum by hand: create `.aichats/YYYY-MM-DD-NN-topic/`, write one `--00.md`
holding the Step 0 summary, and add a row to `INDEX.md`. Say plainly that the
verbatim exchange files were skipped.

---

## Optional integrations: `.wrapup.json`

Five of the steps below reach outside git. Every one of them is **off unless
this repo opts in**, and the opt-in lives in one file you own:

```json
{
  "handoff": { "enabled": false, "command": "/spl-hand-off" },
  "board":   { "enabled": false, "command": "" },
  "client":  { "enabled": false, "command": "" },
  "insights":{ "enabled": false, "command": "" },
  "nextPrompt": { "enabled": false, "command": "" }
}
```

Read it once, at the top of the run:

```bash
test -f .wrapup.json && cat .wrapup.json || echo "no .wrapup.json, optional steps are off"
```

Rules, and they are not negotiable:

- **No file means no optional steps.** Report each as `- skipped, not
  configured`. That is a correct, complete run, not a degraded one. A wrap-up on
  a plain git repo with no config is the normal case.
- **Never guess a command.** If `enabled` is true and `command` is empty, say so
  and skip. Do not substitute a command you found elsewhere on the machine.
- **Never write this file yourself.** Adding an integration is a deliberate act
  by the person who owns the repo. Offer, in one line, and stop.
- **The tools named are examples, not requirements.** Any of these slots can hold
  whatever your team actually uses: a Jira CLI, a Linear command, a
  Slack webhook, a shell script. This skill only knows how to call what the file
  names.

Steps 4.5, 9, 10, 12, and 13 are the five. Everything else in this skill runs on
git alone and needs no configuration.

---

## Step 0 - Session Accomplishment Summary (DISPLAY FIRST, always)

Before any file or git operation, generate and show the user:

```
## What we accomplished this session
1. **[Bold title]** - one-line description
2. ...

## What's NOT done
1. **[Item]** - why it's not done / what's left
   (mandatory section - if nothing, say "Nothing - all tasks complete")

## Recommendation
**a)** next immediate step
**b)** alternative / deferred step
```

How to generate: diff the session start→now, scan the conversation for attempted/completed/abandoned tasks, compare against `handoff.md` / `RESUME.md`. Be specific (files, functions, bugs) - not vague. Include anything that FAILED or was REVERTED. This same summary feeds the RESUME entry (Step 4), the `.aichats` `--00` summary (Step 1), and the commit message (Step 6).

---

## Step 1 - Enforce the AI-Chats Protocol (delegated to `/spl-aichats`)

Invoke `/spl-aichats` and let it log the session into `<repo>/.aichats/`. Do not
reimplement the protocol here. `/spl-aichats` owns it, and a second copy of the
rules in this file is a second copy to keep in sync.

```
/spl-aichats
```

Feed it the Step 0 accomplishment summary. That summary becomes the
`--00.md` Conversation Summary, so Step 0 has to run first.

Then verify the artifact before moving on. A step is not done because it was
attempted:

```bash
ls -d .aichats/$(date +%F)-* 2>/dev/null
grep -c "$(date +%F)" .aichats/INDEX.md
```

Report the real output. If either check comes back empty, say so and stop
rather than committing a session that was never logged.

If `/spl-aichats` is not installed, see the fallback in "Dependency:
/spl-aichats" below.

> **If `--log-only`: stop here.** Report the folder path + file count. Do not commit/push (offer it).

---

## Step 2 - Analyze changes
`git status --porcelain`; count modified / staged / new. If clean, say so and skip to the banner.

## Step 3 - Prune RESUME.md (rolling 7-day window)
Remove session entries older than 7 days **except** any marked `<!-- pin -->`. Create `RESUME.md` if absent.

## Step 4 - Append the RESUME.md entry
Add a dated entry from Step 0: what's done, files changed, key commits, next steps. Pin (`<!-- pin -->`) major-milestone entries.

## Step 4.5 - Regenerate the handoff doc (optional, `handoff`)

Skip unless `.wrapup.json` sets `handoff.enabled` to true. Then run its
`command`, which is expected to write `docs/handoff.md`.

Even when configured, it runs only when ALL of these hold:

1. Full closeout (never on `--log-only`).
2. The session did substantive work: Step 0 lists real accomplishments or materially changed next steps, not just logging, Q&A, or a re-run.
3. `docs/handoff.md` was not already regenerated during THIS session.

When it runs: stage `docs/handoff.md` with the Step 6 commit. When skipped: say why in one line.

If the configured command also emits a next-session prompt, hold it. Step 13
owns that output, and showing two competing prompts makes the user decide which
one to trust. Surface this one only if Step 13 is skipped.

## Step 5 - Pre-commit gate (MANDATORY, full closeout only)
Runs immediately before the commit. `--log-only` never reaches this step (it stops after Step 1). Do not commit until every check below passes.

1. **List the files about to be committed.** Stage explicit paths only (never `git add -A` / `git add .` blanket staging), then print the exact list: `git diff --cached --name-only`.
2. **House-style scan of the staged diff's ADDED lines.** The bundled example is an em-dash check, because an em dash in code or docs is almost always a paste from somewhere else: `git diff --cached | grep '^+' | grep -P '\x{2014}'`. Any hit: fix the offending file, re-stage it, re-scan until clean. Swap the pattern for whatever your team actually forbids, or drop the check. The point is that the fix happens BEFORE the commit attempt, not after a rejected one.
3. **Quick verification.** If the repo has an obvious fast test/lint command (a `package.json` `test`/`lint` script, `pytest`, `cargo test`), run it with a sensible timeout (a few minutes). On failure: fix it, or explicitly report the failure to the user. Never commit broken work silently.
4. **Never commit first and fix in a follow-up commit.** The gate passes, then the commit happens. No exceptions.

## Step 6 - Commit (EXPLICIT PATHS ONLY)
**Never `git add -A` / `git add .`** - especially with concurrent sessions, that sweeps another session's work. Stage the specific paths this session touched. Commit message:
```
Session YYYY-MM-DD HH:MM - <brief summary from Step 0>
```

**Follow the repo's commit convention, not this one.** If the project uses
Conventional Commits (`feat:`, `fix:`, `chore:`), use that instead; a changelog
generator or a release tool may depend on it. Check `CONTRIBUTING.md` and the
last twenty commits before assuming.

**Attribution is a project decision.** Some teams require a
`Co-Authored-By:` trailer naming the AI model, some forbid it outright. Follow
what the repo says. Add nothing when it says nothing.

If on the default branch and the work warrants it, branch first per repo convention. Commit/push only the user's work - never secrets or `.env`.

## Step 7 - Push to ALL remotes
`for r in $(git remote); do git push "$r" <branch>; done` (fall back to `push -u` if no upstream). Report each.

## Step 8 - Changelog check
If `CHANGELOG.md` has entries under `## [Unreleased]` and nothing was pushed this run, warn to run `/changelog` or push to trigger the hook.

## Step 9 - Sync the project board (optional, `board`)

Skip unless `.wrapup.json` sets `board.enabled` to true. Then run its `command`
and report what it returned.

The slot is deliberately tool-agnostic. Jira, Linear, Trello, Planka, Plane, a
GitHub Projects CLI, or a shell script are all valid. This skill does not know
or care which; it runs the command the repo named.

**Never run a board tool's setup or first-time mapping from a wrap-up.** Pointing
a repo at a board is a deliberate act, not a side effect of closing a session.
If the configured command reports that the repo is not mapped yet, say so and
stop. Do not map it.

## Step 10 - Stakeholder update (optional, `client`)

Skip unless `.wrapup.json` sets `client.enabled` to true. Then run its `command`
and report the result.

This step sends something outward, to a person who is not in the room. Three
rules follow from that:

1. **Show the recipient and the subject before sending**, and let the user stop
   it. One line is enough. An outward send is not reversible.
2. **Copy the sender**, so there is a record on their side too.
3. **Never compose and send in one motion when the config is ambiguous.** An
   empty `command` with `enabled` true means skip and say why, never improvise a
   send path.

If the repo has no such config, this step does not exist for that repo. Say
`- skipped, not configured` and move on.

## Step 11 - Clean merged branches
Delete local branches merged into `main`/`master`. Never delete the current branch or `main`/`master`/`develop`; never delete unmerged branches. Report deleted + skipped counts.

## Step 11.5 - Note what this skill got wrong (always, both modes)

Before the banner, ask the session's own question: **did anything this session
reveal that a skill should change?** A correction that exposed a missing rule, a
documented rule that got violated, a workflow done by hand that wants a skill, a
section nobody ever uses.

Say them out loud, in one line each. That is the whole step.

If the repo keeps a running list, append there. `docs/lessons-learned.md` is a
reasonable place and needs no configuration. Nothing worth noting is a valid
answer, and the honest one most sessions. Do NOT invent one to fill the step,
and do NOT fix the skill here: noticing is the whole job.

This step exists because these observations surface during work and evaporate at
session end. Wrap-up is the last moment they are still in context.

## Step 12 - Session analytics (optional, `insights`)

Skip unless `.wrapup.json` sets `insights.enabled` to true. Then run its
`command` and show whatever it returns, a path or a URL.

Analytics never block a wrap-up. If the command fails, report the failure in one
line and continue to Step 13. The commit is already in and the push already
happened; a broken report does not undo either.

## Step 13 - Next-session prompt (full closeout only, LAST step before the banner)

Produce ONE paste-ready prompt the user can run immediately after `/clear` to
keep the project moving with zero re-orientation. This is the wrap-up's real
deliverable: the session ends, the momentum does not.

**How:** if `.wrapup.json` sets `nextPrompt.enabled` with a `command`, run it and
feed it two inputs it cannot mine on its own, the Step 0 accomplishment summary
and the Step 4.5 handoff. **With no such config, compose the prompt directly.**
This step is not optional; only the helper command is. The skeleton either way:

- The goal, in one sentence.
- A definition of done somebody else could check.
- A do-not-redo inventory of what already shipped.
- The remaining work, in order.
- Hard constraints and decisions already made.
- The conditions under which to stop and ask rather than proceed.

**The prompt must survive a cold start.** It lands in a fresh session with zero
context, so it must be self-contained: absolute dates, full paths, no "as
discussed" and no reference to this session. A fresh context happily repeats
finished work, which is what the do-not-redo list prevents. Where a decision is
already made, state it as a constraint; never make the fresh session re-ask what
this one settled.

**Skip rule:** skip (with a one-line reason) only when the project is genuinely
done or the next step is a human decision no autonomous run can make. In that
case say exactly what is needed instead, and surface Step 4.5's output if one
exists.

**Output:** display the prompt in a fenced block. If it runs longer than roughly
30 lines, ALSO write it to `docs/next-session-prompt.md`, because handing
somebody something they cannot see whole does not help them. End the step by
telling the user: `/clear`, then paste this.

---

## Completion banner (MANDATORY at the end of a full run)
```
🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁
            SESSION WRAP-UP COMPLETE!
🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁
```
Then a one-line status per step (✓ / - skipped / ! warning).

## 🏁 MANDATORY FINAL LINE (ALWAYS, no exceptions)
The **very last line** of every `/spl-wrapup` response - after the banner, after the per-step status lines, after any closing prose - MUST be exactly **50 checkered-flag emoji** on their own line, nothing else:
```
🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁🏁
```
This applies to both full and `--log-only` runs. It is always the final thing printed - never follow it with more text.

---

## Repo guardrails (always)
- **Stage explicit paths only - never `git add -A`/`.`** (concurrent sessions + secrets).
- Treat `.personal/` as private - don't surface or commit its contents unless asked.
- Never commit secrets or `.env`.
- For multi-day single sessions, keep logging into the **original** session folder (it reflects when the session started).

## Relationship to other skills

- **`/spl-aichats`** owns the AI-Chats Protocol and is the one hard dependency, used by Step 1. See "Dependency: /spl-aichats" above. Use it directly when you want the log mid-session, when initializing a repo, or when repairing a drifted history. This skill calls only its default log mode.
- Everything named in `.wrapup.json` is a **loose** dependency. The repo declares it, this skill runs it, and neither knows anything about the other. That is the point: a wrap-up should not care whether your team uses Jira or Linear.
