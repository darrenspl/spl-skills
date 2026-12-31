# spl-hand-off

**One question: what is the single best first message for my next session?**

It writes `docs/handoff.md` so the next session can resume, then hands you one
paste-ready prompt to open that session with.

```
/spl-hand-off
```

---

## What you get

Two things. A file on disk, and a prompt printed in the chat.

```
docs/handoff.md written - 10 sections, 4 next steps captured. Kickoff prompt ready to paste.

Paste this as the first message of the next session:

Ship my-app to a working preview.
Work in /home/you/my-app. Read docs/handoff.md first, then do the Immediate list in order.
Remaining: add sample data, build the list screen, run the tests.
Constraints: payments stay in test mode. Never deploy to production.
Blocked on credentials: stub the payment service and document the gap, do not halt.

Why this one: the list screen is the last screen before the preview.
```

The prompt comes in a code block, so you know where to start and stop copying.

The file itself is a fixed skeleton, so you always know where to look:

```
# Session Handoff Document

## Next-Session Kickoff Prompt      <- the same prompt, stored
## What Is This Project?
## What's Been Done
## What Still Needs To Be Done      <- Immediate (in order), then Then
## Key Files to Reference
## Tech Stack Summary
## Architecture Summary
## Key Requirements and Decisions
## To Resume This Work
## User Preferences
## Kept hand-offs from other chats   <- only when there are any
```

---

## What it does to your repo

**It writes `docs/handoff.md`, in the repo you are standing in.** It creates the
`docs/` folder if that folder does not exist yet. When another chat's hand-off is
already there, that text moves to `docs/handoffs/` first.

Read this part before your first run:

| Action | Does it happen? |
|---|---|
| Writes `docs/handoff.md` | **Yes.** Every run. |
| Creates `docs/` if missing | **Yes.** |
| Replaces the hand-off this same chat wrote | **Yes.** Unless somebody changed it since: then that version is kept. |
| Replaces another chat's hand-off | **It is kept.** The old text moves to `docs/handoffs/kept-*.md`, and the new file lists it. |
| Touches any other file in your repo | No, apart from `docs/handoffs/`. |
| Commits | No. You do that, or `/spl-wrapup` if you have it. |
| Pushes to a remote | No. |
| Emails, deploys, or starts a server | No. |

Two chats can wrap up in the same minute and neither loses a word. Without the
script, the second one could wipe the first one's prompt. Kept
files stay until you delete them. Put notes that must last in the PRD, the ROADMAP,
or a decision record.

Everything else the skill touches, it only reads:

| It reads | For |
|---|---|
| `CLAUDE.md` | Project conventions and guardrails |
| `README.md` | What the project is |
| `docs/handoff.md` | The previous handoff, if one exists |
| `.taskmaster/tasks/tasks.json` | Task statuses |
| `.aichats/INDEX.md` | The session documentation index |
| `docs/PRD.md` or `docs/product/PRD.md` | Requirements |
| `git log --oneline -10` | Recent commit context |
| `~/.claude/plans/` | Plan files relevant to this project |

---

## The kickoff prompt, which is the real point

A handoff file nobody reads is worth nothing. The value is the first message of
the next session, so the skill writes exactly one and prints it.

It is plain words, for every kind of project: which repo, read `docs/handoff.md`
first, the outcome, how to check it, what not to redo, and the first open item.

Five rules keep the prompt usable:

- **It holds no slash command.** You can paste it into Claude Code or Codex, and it
  stays right when a tool goes away.
- **It is self-contained.** It works in a fresh session with zero prior context.
- **It points at durable docs** instead of restating them, so it stays short.
- **It carries the safety rails** that protect production, client data, and money.
- **It names manual blockers**, so the new session stubs the gap instead of halting.

The prompt is written new each time. Finished work is dropped, the work that is
really left is listed, and the hard limits stay.

If a genuine fork exists, you get the recommended prompt first, then one line
offering option b. You never get two prompts to choose between.

---

## Options

| Command | What changes |
|---|---|
| `/spl-hand-off` | The default. A full handoff covering the whole session. |
| `/spl-hand-off "Focus on the API refactoring"` | Adds a Session Notes section at the top of the document, carrying your emphasis. |

There are no flags. The argument is free text, and it only adds a section.

---

## When NOT to use it

If you want to finish the session for real (log it, commit, push), use a wrap-up
skill. `/spl-wrapup`, in the same repo as this one, does that. This skill only
writes the hand-off.

---

## Good moments to run it

1. The context window is getting full. Stop new work and write the handoff while the chat still remembers.
2. Right before you commit or wrap up, so the commit carries a current handoff.
3. You just finished a feature, or made a decision the next session must not relitigate.
4. You are moving to another machine, or another person continues tomorrow.
5. You plan to clear the chat, and you want the first message of the new one ready.

If you use `/spl-wrapup`, it can run this for you. Turn that on in its
`.wrapup.json` file. You do not need it to use this skill.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The instructions Claude follows. Written for the model. |
| `scripts/keep_write.py` | Puts the new hand-off in place and keeps another chat's text. |
| `scripts/test_keep_write.py` | The check: twelve chats write at once and no text is lost. |
| `README.md` | This page. Written for you. |
| `spl-hand-off.html` | The same page, styled, for reading or sharing. |

---

## Install and requirements

- Put this folder at `~/.claude/skills/spl-hand-off`.
- Run it from the project directory you want the handoff for. It writes there.
- Python 3, standard library only. Nothing to install.
- Made for Linux, macOS, and Windows. Tested on Linux only.
