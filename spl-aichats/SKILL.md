---
name: spl-aichats
version: "2.0"
last_updated: "2026-08-11"
description: "The complete AI-Chats Protocol v3.2 in one self-contained skill. Use when the user says \"log this session\", \"set up aichats\", \"update ai-chats\", \"document this conversation\", \"/spl-aichats\", or \"/spl-aichats repair\"."
user_invocable: true
---

# /spl-aichats - The AI-Chats Protocol, end to end

One skill that owns the whole `.aichats/` system: **initialize**, **log**, and **repair**. Everything it needs ships inside this skill directory. No sibling skill is required.

## Dispatch table (read this first)

| Invocation | Mode | What happens |
|---|---|---|
| `/spl-aichats` | **Log** (default) | Log the current session into `<repo>/.aichats/`. Runs Part A. |
| `/spl-aichats init` | **Init** | Create `.aichats/`, drop in `README.md` and a fresh `INDEX.md`. Nothing else. Part 0 only. |
| `/spl-aichats repair` | **Repair, dry run** | Scan `~/.claude/projects/`, find undocumented sessions, print the plan. **Writes nothing.** Runs Part B. |
| `/spl-aichats repair --apply` | **Repair, write** | Same scan, then create the missing folders, `--00.md` summaries, and merge `INDEX.md`. |
| `/spl-aichats repair --apply --commit` | **Repair, write, commit** | As above, then `git add .aichats` and commit per repo. Local only, never pushes. |

**The bare word `repair` is a dry run on purpose.** Show the plan, then hand the user the `--apply` command. Never write on the bare word.

## Verify it worked (run this, every time)

A step is not done because it was attempted. After any mode, confirm the artifact exists:

```bash
# structure is present
test -f .aichats/README.md && test -f .aichats/INDEX.md && echo "structure OK"
# today's session folder has a --00 and INDEX names it
ls -d .aichats/$(date +%F)-* 2>/dev/null
grep -c "$(date +%F)" .aichats/INDEX.md
```

Report the actual output. If a check fails, say so plainly rather than claiming success.

## Canonical folder name

The directory is **`.aichats/`**, no hyphen. `.ai-chats/` is a stale alias you may still see in older docs. Every script here and the canonical protocol doc use `.aichats/`. If a repo has both, `.aichats/` wins and the other should be merged into it.

## What ships in this skill

```
spl-aichats/
  SKILL.md                        this file, the full procedure
  references/PROTOCOL-v3.2.md     the canonical protocol spec, long form
  assets/aichats-README.md        the README.md to drop into a repo's .aichats/
  scripts/parse-sessions.mjs      per-project session parser (Node, no deps)
  scripts/repair.mjs              multi-repo reconstruction engine (Node, no deps)
```

After install, the skill lives at `~/.claude/skills/spl-aichats/`. Every path below is written relative to that, so a fresh install works with no edits.

---

# Part 0: Initialize

Run this whenever `.aichats/` is missing, and always before the first log in a repo.

1. `mkdir -p <repo>/.aichats`
2. Copy the protocol README in so the repo carries its own copy:

```bash
cp ~/.claude/skills/spl-aichats/assets/aichats-README.md <repo>/.aichats/README.md
```

3. If `<repo>/.aichats/INDEX.md` is absent, create it:

```markdown
# AI-Chats Index

**Last Updated:** YYYY-MM-DD
**Total Sessions:** 0
**Total Files:** 0

## Sessions

| Date | Session | Model | Topic | Outcome | Files |
|---|---|---|---|---|---|

## Statistics
- Models used: (none yet)
```

4. Never git-ignore `.aichats/`. It is tracked source of truth. A log that is not in version control does not exist on the next machine.

---

# Part A: Log the current session (default mode)

## A1. Mandatory rules, no exceptions

1. **No spaces in filenames.** Use `-`.
2. **Double dash before the sequence number**: `Model-Name--NN.md`, never `Model-Name-NN.md`.
3. **`--00.md` is the summary** (overview, technical details, lessons, next steps). **`--01.md` and up are VERBATIM exchanges.** Never paraphrase a user message or an assistant reply. If a tool result is enormous, keep the meaningful excerpt and write `[output elided]` where you cut.
4. **`INDEX.md` is mandatory** and gets updated on every single run.
5. `<repo>/.aichats/README.md` is the canonical spec. On any conflict, it wins. If the repo's copy is a stub, replace it from `assets/aichats-README.md`.

## A2. Discover

- Ensure `.aichats/` exists (Part 0 if not). Read `.aichats/INDEX.md` if present.
- Get today's absolute date as `YYYY-MM-DD`. Never say "today" in a file.
- List existing `.aichats/YYYY-MM-DD-*` folders.

## A3. Pick or create the session folder

- Reuse an existing folder when today's folder matches this session's topic, **or** when this session is a continuation of an earlier folder (a session that ran past midnight keeps the folder it started in). Continue the `--NN` numbering inside it.
- Otherwise create `.aichats/YYYY-MM-DD-NN-kebab-desc/` where `NN` is the next two digit sequence for that date and `kebab-desc` is 2 to 4 words. The folder has no `.md` extension.

Correct: `.aichats/2026-07-29-01-statusline-burndown/`
Wrong: `.aichats/2026-07-29-1-statusline burndown.md/`

## A4. Model filename prefix

The running model plus version, spaces replaced by dashes, no extension:

`Opus-5`, `Opus-4.8`, `Sonnet-5`, `Haiku-4.5`, `Fable-5`, `Gemini-Pro-2.5`, `GPT-4o`

If several models worked in one folder, **each model keeps its own `--NN` series**. Never overwrite another model's files.

## A5. Write `<Prefix>--00.md`

```markdown
# AI Chat Session: <Topic>
- **Date:** YYYY-MM-DD
- **Model:** <full model + version>
- **Topic:** <one line>
- **Tool:** Claude Code
- **Project:** <repo name>
- **Exchange Count:** <N>

## 💡 Conversation Summary
<overview, objectives, key decisions, outcome>

## 🔧 Technical Details
<files created and modified with paths, commands run, dependencies, config changes, commit SHAs>

## 📚 Lessons Learned
<what worked, what did not, gotchas worth remembering>

## ⏭️ Next Steps
<unfinished work, follow-ups, open questions>

## 📁 Exchange Index
- [01 - short title](./<Prefix>--01.md)
- [02 - short title](./<Prefix>--02.md)
```

Include what FAILED or got REVERTED. A summary that only lists wins is a summary nobody can trust later.

## A6. Write `<Prefix>--01.md`, `--02.md`, one per exchange, VERBATIM

An exchange is one user turn plus the assistant response to it.

```markdown
# Exchange NN: <brief title>
- **Timestamp:** YYYY-MM-DD
- **Context:** <what was happening before this exchange>

## User Input
<EXACT verbatim user message>

## AI Response
<COMPLETE verbatim assistant reply>

## Tool Calls
<tools invoked plus key arguments>

## Function Results
<key excerpts, note where output was elided>

## Files Read/Modified
<paths plus a one line note each>
```

## A7. Update `INDEX.md`

- Bump **Last Updated** to today's date.
- Bump **Total Sessions** and **Total Files**.
- Add a newest first row to the sessions table: Date, Session, Model, Topic, Outcome, Files.
- Refresh the statistics block and the models-used list.

Status emojis: ✅ Complete, 🚧 In Progress, 🔄 Continued, ⚠️ Issues.

If `INDEX.md` does not exist, create it from the Part 0 template.

## A8. Report

Print the folder path and the file count. In log mode this skill does **not** commit, push, or email. Offer the commit; do not run it.

---

# Part B: Repair (`/spl-aichats repair`)

Rebuild `.aichats/` from Claude Code's own conversation logs when sessions were never documented, when `INDEX.md` drifted, or when a repo adopted the protocol late.

## B1. Where the source data lives

Claude Code writes one JSONL per session under `~/.claude/projects/<mapped-folder>/`. The folder name is the repo's absolute path with separators turned into dashes.

`/home/you/src/my-app` becomes `-home-you-src-my-app`

If the mapping is not obvious, list `~/.claude/projects/` and fuzzy match.

## B2. Parse one project (scoped repair)

```bash
node ~/.claude/skills/spl-aichats/scripts/parse-sessions.mjs "$HOME/.claude/projects/<mapped-folder>"
```

Emits JSON per session: `sessionId`, `date`, `model`, `exchangeCount`, `firstUserMessages`, `firstAssistantTexts`, `isAutoSummary`.

It automatically drops agent subprocess logs (`agent-*.jsonl`), Haiku auto-summary sessions, and sessions under 3 exchanges (false starts).

## B3. Or run the multi-repo engine (recommended)

`repair.mjs` walks every project, routes each session to the correct git repo by the **deliverable files it touched** rather than the lossy folder name, dedupes by session UUID, and merges each repo's `INDEX.md` non-destructively.

```bash
# dry run, writes nothing, this is what bare `repair` does
node ~/.claude/skills/spl-aichats/scripts/repair.mjs

# scope to one repo
node ~/.claude/skills/spl-aichats/scripts/repair.mjs --repo /path/to/repo

# actually write
node ~/.claude/skills/spl-aichats/scripts/repair.mjs --apply

# write and commit per repo, local only
node ~/.claude/skills/spl-aichats/scripts/repair.mjs --apply --commit
```

Flags: `--apply` write, `--repo <path>` single repo, `--rehome-orphans` fold `.aichats` dumps from non-git dirs into real repos, `--commit` commit after writing, `--json` machine readable plan, `--min-exch N` minimum human turns to count a session (default 3), `--projects <dir>` override the projects root.

## B4. Show the gap report, then act

Print the table, then **document every missing session automatically**. Do not ask which ones to create; the answer is always all of them.

```
| # | Date       | Topic                    | Model    | Exchanges | Status        |
|---|------------|--------------------------|----------|-----------|---------------|
| 1 | 2026-04-01 | Skill improvement        | Opus-4.6 | 21        | ❌ Missing     |
| 2 | 2026-04-08 | Deployment consolidation | Opus-4.6 | 255       | ⚠️ Partial     |
| 3 | 2026-04-13 | Current session          | Opus-5   | ongoing   | 🚧 In progress |
```

## B5. What repair writes

For each undocumented session: `.aichats/YYYY-MM-DD-NN-topic/` plus one `<Model>--00.md` carrying the standard header, a synthesized summary, key topics, technical details, and a status line.

**Repair never creates `--01.md` and up.** Verbatim exchange files would be enormous and the JSONL is already the authoritative record. The `--00.md` is the index pointer back to it.

Every reconstructed file is marked as such and ends with:

```markdown
## Source
- **Raw conversation log:** `~/.claude/projects/<folder>/<session-id>.jsonl`
- **Reconstructed by:** /spl-aichats repair on YYYY-MM-DD
```

## B6. Rebuild INDEX.md

Regenerate `.aichats/INDEX.md` covering **all** sessions, pre-existing and newly reconstructed, newest first.

## B7. Report and snapshot

Tell the user how many sessions were discovered versus documented, what got created, and anything that could not be reconstructed with the reason.

That report is the deliverable. Do not add analytics, snapshots, or side effects to a repair run; a tool that rewrites history should do only that.

---

## Design principles for repair

1. **Non-destructive.** Never overwrite an existing `.aichats/` file.
2. **Summary only.** Repair produces `--00.md`, never verbatim exchanges.
3. **Source linked.** Every reconstructed file points back to its JSONL.
4. **Clearly marked.** A reconstruction is labeled a reconstruction.
5. **Sync everything.** Never ask which sessions to document.
6. **Cross repo.** Works anywhere, discovers the project mapping itself.

## Edge cases

- **Several sessions on one date:** sequence numbers 01, 02, 03.
- **Session spans midnight:** use the START date and keep the original folder.
- **Under 3 exchanges:** filtered out, almost always a false start.
- **Only slash command invocations:** still document it if real work happened.
- **Existing partial documentation:** do not overwrite, flag as ⚠️ Partial.

---

# Why this exists, and how it maps to industry practice

Read this before teaching the skill to anyone. It is the difference between a local habit and a defensible engineering practice.

## The problem it solves

Version control preserves **what changed**. It does not preserve **why**, what was tried and abandoned, or what the constraint was that made the ugly solution the right one. On a team, that context survives in code review threads, tickets, and other people's heads. A solo developer working with an AI agent has none of those. The session transcript is the only place the reasoning ever existed.

## The standard practices this sits on top of

| Established practice | What it does | What `.aichats/` adds |
|---|---|---|
| **Architecture Decision Records** (Nygard, 2011). Short immutable markdown files recording a decision, its context, and its consequences. | Captures the reasoning behind a decision at the moment it is made. | An ADR is written deliberately for a big decision. A session log is captured automatically for every decision, including the small ones nobody would file an ADR for. |
| **Docs as code.** Documentation lives in the repo, in markdown, versioned and reviewed with the code. | The docs move with the branch and cannot drift onto a wiki nobody updates. | Same discipline, applied to conversation rather than reference docs. |
| **`AGENTS.md`** (agents.md, stewarded by the Agentic AI Foundation under the Linux Foundation). A predictable file at the repo root telling AI coding agents how to build, test, and contribute. In 60k+ public repos. | Gives the next agent the project's conventions. | `AGENTS.md` is forward looking, the rules. `.aichats/` is backward looking, the history. A repo wants both, and they are complementary rather than competing. |
| **`llms.txt`** (llmstxt.org, proposed by Jeremy Howard, 2024). Brief background plus links to markdown, because context windows cannot hold everything. | Points a model at the right subset instead of the whole corpus. | `INDEX.md` is exactly this pattern scoped to session history: read the index, open only the sessions that matter. |

Stewardship was verified 2026-07-29. Re-check before citing it, because it moves.

## The design decisions, and the reasoning for each

Every one of these is a tradeoff, not an obvious truth. Teach the tradeoff.

1. **Summaries are separate from verbatim transcripts.** `--00.md` is the readable layer, `--01.md` and up are the raw record. Nobody reads 300 exchanges, and nobody trusts a summary they cannot check. Separating them gives you both. This mirrors why a good PR has a description AND a diff.
2. **Repair defaults to a dry run.** A tool that rewrites history should show you the plan first. This is the same instinct as `terraform plan` before `apply` and `git rebase -i` before it rewrites. Destructive-by-default is the failure mode.
3. **Repair never fabricates verbatim exchanges.** It writes summaries and links back to the source JSONL. A reconstruction presented as a primary record is worse than no record, because it looks authoritative and is not. Everything reconstructed is labeled reconstructed.
4. **Repair is non-destructive.** It never overwrites an existing file. Idempotent and safe to re-run is the property that makes a tool usable without fear.
5. **Routing is by files touched, not by folder name.** Folder names are lossy and get renamed. The deliverables a session actually modified are ground truth. Prefer the durable signal over the convenient one.
6. **The log is committed, never gitignored.** If it is not in version control it does not exist on the next machine.

## Teaching note

Teach the standard first, then the local variant, and label which is which.

| What the industry does | What this skill does | Why the difference |
|---|---|---|
| ADRs for significant decisions, in `docs/adr/` | A session log for every session, in `.aichats/` | Solo plus AI means small decisions have no other witness. Volume is the point |
| `AGENTS.md` at the repo root for agent conventions | `.aichats/README.md` carries the protocol, `AGENTS.md` is still recommended alongside it | They answer different questions. Add both |
| Conventional Commits for machine-readable history | `Session YYYY-MM-DD HH:MM - summary` | Optimized for session recall rather than changelog generation. On a team, use Conventional Commits |
| CI enforces the docs check | A skill plus a commit-time hook | Same enforcement idea at solo scale. On a team, put it in CI |

The transferable lesson is not the folder name. It is: **capture the reasoning while you still have it, keep it next to the code, make it greppable, and make the tool that writes it safe to re-run.** Take that habit to any team and it will fit, whatever they call the folder.

## Relationship to other skills

- **`/spl-wrapup`** calls this skill as Step 1 of an end-of-session closeout, then does git, RESUME, and its optional integrations on top. Use `/spl-wrapup` for a real closeout; use this skill directly when you only want the log or the repair.
