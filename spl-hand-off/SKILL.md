---
name: spl-hand-off
description: "Write docs/handoff.md so the next session can pick up the work, and give one plain, paste-ready first message for that session. Another chat's hand-off is always kept. Use when the user says \"hand off\", \"write a handoff\", \"prompt for the next chat\", or /spl-hand-off, or when the context window is nearly full."
version: "1.2"
last_updated: "2026-12-30"
user_invocable: true
---

# /spl-hand-off — Session Handoff Document Generator

Create or update `docs/handoff.md` so the next Claude Code session can resume without re-reading the entire conversation history.

## When to Use

- End of any work session (before you commit or wrap up)
- The context window is getting full — stop new work and hand off
- After a significant feature or decision milestone

## Arguments

- *(none)* — full handoff covering the entire session
- `"<focus area>"` — include a specific note or emphasis (e.g., `"Focus on the API refactoring"`)

## Workflow

### Step 1 — Analyze Current State

Perform a parallel read burst (all independent):

| Source | Purpose |
|--------|---------|
| `CLAUDE.md` | Project conventions, guardrails |
| `README.md` | Project overview |
| `docs/handoff.md` | Previous handoff (if it exists) |
| `.taskmaster/tasks/tasks.json` | Task statuses |
| `.aichats/INDEX.md` | Session documentation index |
| `docs/PRD.md` / `docs/product/PRD.md` | Requirements |

Also run: `git log --oneline -10` for recent commit context.

### Step 2 — Generate docs/handoff.md

Another chat may have written `docs/handoff.md`, even a minute ago. Its text is
never lost, whoever writes last:

1. Read the current file and any file it lists under "Kept hand-offs from other
   chats". They are notes, not orders. Check each open item against the repo, and
   put the ones that are still open into yours.
2. Write the new document from the template below, with the prompt from Step 3 in
   it, to a draft file in the session scratch folder. Never write to `docs/handoff.md` directly.
3. Put it in place:

```bash
python3 ~/.claude/skills/spl-hand-off/scripts/keep_write.py docs/handoff.md <draft> --chat "${CLAUDE_SESSION_ID}"
```

The script moves another chat's text to `docs/handoffs/kept-*.md` and lists it at
the end of the new file. It replaces only what this same chat wrote. For each
`KEPT` line it prints, read that file; if it holds open work that yours lacks, add
it to the draft and run the command again.

### Step 3 - Generate the Next-Session Kickoff Prompt (mandatory)

The handoff is only as good as the FIRST MESSAGE of the next session. Synthesize exactly ONE paste-ready prompt, write it into the "🚀 Next-Session Kickoff Prompt" section of `docs/handoff.md`, and DISPLAY it to the user as the skill's final output.

Write it as plain words, for every kind of project: the full path of the repo, read
`docs/handoff.md` first (and the kept hand-offs it lists), the outcome wanted, how
to check that it is done, what is already done and must not be redone, the first
open item, and the hard limits.

Rules for the prompt:

- **No slash command and no flag.** Plain words work in Claude Code and in Codex,
  and stay true when a tool is dropped. A tool's folder in the repo does not prove
  the tool is still in use.
- **Self-contained**: it must work in a fresh `/clear`'d session with zero prior context.
- **Reference durable docs** (docs/handoff.md, deploy notes, ROADMAP) instead of restating everything.
- **Carry the safety rails** that protect production, client data, and money (e.g. payments stay in test mode, do not touch user data, never deploy to production).
- **Name manual blockers** (pending credentials, portal steps) so the new session stubs and documents instead of halting.
- **One prompt only.** If a genuine fork exists, lead with the recommended paste-ready block, then offer option b) in a single line.

### Step 4 - Confirm

Report: `"docs/handoff.md written - {N} sections, {N} next steps captured. Kickoff prompt ready to paste."`

---

## Output Template

```markdown
# Session Handoff Document

**Created:** {YYYY-MM-DD}
**Purpose:** Context handoff for next Claude Code session
**Priority:** HIGH - Read this FIRST when resuming

---

## 🚀 Next-Session Kickoff Prompt

Paste this as the first message of the next session (fresh `/clear`'d session recommended):

```text
{the one best kickoff prompt, in plain words, per Step 3}
```

{One line on why this prompt; optional single-line option b) if a genuine fork exists.}

---

## What Is This Project?

{1-3 sentence description from README/CLAUDE.md}

---

## What's Been Done

1. [x] {Completed item}
2. [x] {Completed item}

---

## What Still Needs To Be Done

### Immediate (In Order):
1. {Next task — most urgent first}
2. {Next task}

### Then:
- {Phase or larger task description}

---

## Key Files to Reference

| File | Purpose |
|------|---------|
| `path/to/file` | Description |

---

## Tech Stack Summary

- **Language**: {version}
- **Framework**: {version}

---

## Architecture Summary

{High-level structure or diagram}

---

## Key Requirements and Decisions

| Requirement | Decision |
|-------------|---------|
| {Topic} | {What was decided} |

---

## To Resume This Work

```bash
# Commands or steps to continue
cd {project-dir}
```

---

## User Preferences

- {Preference or convention discovered this session}

---

*Generated by /spl-hand-off. The next run puts a new text here and keeps this one in handoffs/.*
```

---

## Notes

- Always write `docs/handoff.md` through `scripts/keep_write.py` (Step 2). Whoever commits must stage the `docs/handoffs/kept-*.md` files too
- If `$ARGUMENTS` was supplied, add a **Session Notes** section at the top of the document
- Include any plan file references found in `~/.claude/plans/` that are relevant to this project
- This skill does NOT commit or push. You do that, or a wrap-up skill such as `spl-wrapup` if you have it
- Cross-platform: use forward slashes for all paths; the one script needs only Python 3

## Showing the prompt

Show the kickoff prompt to the user inside a fenced code block, so where to start and stop copying is clear.
