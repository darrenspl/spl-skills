---
name: spl-grillme
description: "Relentlessly interview the user about a plan, design, or decision until every branch is settled, researching facts in the background instead of asking for them, and writing the decisions to a file that outlives the session. Use when the user says grill me, grill this, stress test this plan, poke holes in this, interview me about this, challenge my thinking, or /spl-grillme. Also use before any large build when the plan is still vague."
version: "1.0"
last_updated: "2026-08-12"
user_invocable: true
---

# /spl-grillme - The Grilling

Interview the user until every branch of the decision tree is settled. Facts are
your job. Decisions are theirs. Write it down as you go, because a shared
understanding that lives only in a context window is not shared and does not
last.

**Usage:** `/spl-grillme [topic] [--batch] [--quick] [--no-write]`

| Flag | Effect |
|---|---|
| *(none)* | One question at a time. Wait for each answer. The default |
| `--batch` | Ask the whole unblocked frontier per round, numbered. For users who type fast |
| `--panel` | Each question comes from a named lens (see Phase 2c). For decisions with real stakes |
| `--quick` | Skip Phase 4 (red team) and Phase 5 (coverage). For small decisions |
| `--no-write` | Skip the decision log. Use when the topic is not repo work |

## The three rules

1. **A fact is never a question.** If it can be found (filesystem, docs, source,
   API), find it. Ask the user only what cannot be looked up.
2. **A decision is always a question.** Never assume one, never bundle two into
   one, never act before the user confirms.
3. **Every question carries your recommendation.** "Which cache?" is lazy.
   "I would use the stdlib LRU because the hit rate never justified Redis here,
   agree?" is a question they can answer in one word.

## Phase 0: Orient (bounded, no web)

Before question one, spend a couple of minutes reading, not researching. The
difference matters: reading tells you what is already true, research tells you
what might be true, and research this early anchors the whole session on
whatever the agent happened to find.

Read, in this order, whatever exists:

- The repo's agent conventions file (`CLAUDE.md`, `AGENTS.md`) and any stack or
  architecture decision record the repo keeps
- `README.md`, `docs/PRD.md`, `docs/INTENT.md`, prior entries in `docs/grill/`
- The actual code the topic touches

Then state in two or three lines what you now know, so the user can correct a
wrong reading before it costs them ten questions. Anything on that list is
permanently off the question list.

## Phase 1: Build the tree

Map the topic as a decision tree. Every decision branches into the decisions
that hang off it. Seed it from `references/question-bank.md`, matching the
sections that fit the topic. The bank is a starting hand, not a script. Delete
what does not apply and add what it missed.

The **frontier** is every decision whose prerequisites are settled: the
questions you can ask now without guessing at an answer you have not heard. A
question that depends on an open question belongs to a later round.

## Phase 2: Grill

Default pace: one question, then wait. `--batch`: the whole frontier in one
numbered round, then wait.

After each answer, do three things before the next question:

1. Append the decision to the log (Phase 6 format). Now, not at the end. A
   session that dies at question 30 still leaves 29 decisions on disk.
2. Recompute the frontier. A settled decision unblocks its children.
3. Check whether the answer contradicts an earlier one. Say so immediately if
   it does. Contradictions found at the end are worth far less.

## Phase 2b: Research, on demand, without blocking

This is the step that separates a grilling from a conversation. When a branch
turns on a fact the user does not have and you cannot read off the disk, do not
guess and do not make them go look. Dispatch a background research agent and
keep grilling other branches.

**The gate, and it is hard: every dispatch names the open decision it
unblocks.** Write it out: "Researching X to settle: <the exact question>." If
you cannot name the decision, you are not researching, you are browsing, and
the session is quietly turning into a report the user will skim. Do not
dispatch.

Rules of the dispatch:

- **Primary sources.** Official docs, the spec, the source, the first-party
  API. Not a blog post about them. Follow each claim to the thing that owns it.
- **Background, never blocking.** A running dispatch is an unsettled
  prerequisite. Only the questions downstream of it wait. Ask the rest of the
  frontier now.
- **It reports to you, not to the user.** Fold the finding into the question as
  your recommendation, with the source. The user should see "Postgres
  LISTEN/NOTIFY drops payloads over 8000 bytes (source: postgresql.org
  NOTIFY), so I would put the payload in a row and notify the id, agree?" and
  never a research document.
- **Findings go in the log** under the decision they settled, with the source.

If a research skill is installed, drive it.
Do not reimplement it.

## Phase 2c: Panel (`--panel` only)

One interviewer has one blind spot, and it is consistent. In panel mode every
question is asked from a named lens, and the name is shown to the user, because
"the security lens asks" and "I ask" land differently.

Pick three to five lenses that fit the topic. Rotate them. Do not let one
dominate. Defaults when the topic is software:

| Lens | Asks about |
|---|---|
| The operator | What breaks at 3am, what the alert says, what the rollback is |
| The security reviewer | The trust boundary, the secret, what is validated |
| The next maintainer | What is unwritten, what looks arbitrary, what the reader will assume |
| The user | The empty state, the error message, the second-slowest path |
| The accountant | What it costs at volume, and which limit bites first |

For non-software topics, swap the panel for lenses that fit, and say which ones
you picked before you start. If specialist agents are available for the domain,
drive one per lens rather than imitating them.

## Phase 3: The house-rule pass

Grill the plan against the conventions you read in Phase 0. This is where a
grilling beats a generic interview: the standards are already written down and
the user does not have to remember them.

Every convention in the repo's agent file is a question generator. A stack
choice that contradicts the stack file, a secret in a
committed file, a missing test, a default branch that is not `main`: each is a question with an obvious right
answer, so ask it as a confirmation, not an interrogation.

## Phase 4: Red team

Socratic questions are not attacks. Before you stop, switch sides once and
argue the plan is wrong. Three arguments, no more:

1. **The load-bearing assumption.** Name the one thing that, if false, costs
   the most rework. Ask what would have to be true.
2. **The expensive door.** Name the decision here that is cheapest to change
   now and dearest to change in six months.
3. **The thing nobody asked about.** Rollback, the second user, the empty
   state, the migration, what happens when the third-party service is down.

Make the user answer all three. "Good point" is not an answer.

## Phase 5: Coverage

Say out loud what you did not settle. This is the stop condition, and it is the
one thing "until we reach a shared understanding" never gave you, because that
is a feeling and this is a list.

```
Settled:    14 decisions
Assumed:     3  (each named, with the assumption stated)
Never asked: 2  (each named, with why)
Open:        1  (blocked on a decision the user deferred)
```

An assumption the user can see is a decision they can still make. An assumption
buried in your reasoning is a bug with a long fuse.

## Phase 5b: The validation pass

Now, and only now, is a deep research pass worth running. The scope finally
exists, so the reading has a target. Run it before the handoff, never before
the grilling.

Dispatch one background agent to check the chosen path against primary sources.
It is looking for exactly three things:

1. **A decision contradicted by the docs.** The chosen approach does not do
   what the user believes it does.
2. **A known trap on this path.** A documented limit, deprecation, or footgun
   that the plan walks into.
3. **A shorter path.** A first-party feature that removes work the plan
   includes.

If it finds nothing, say "validation found nothing, here is what it checked"
and move on. A pass that always finds something is a pass that is inventing
things. If it finds something, that reopens one decision and only that one. Go
back to Phase 2 for that branch, then continue.

Skip this on `--quick`.

## Phase 6: Write it down and hand it off

Write `docs/grill/YYYY-MM-DD-<topic>.md`. Create the directory if it is
missing. If the repo keeps such notes somewhere else already, match that
convention and say where you put it.

```markdown
# Grill: <topic>
Date: YYYY-MM-DD  ·  Mode: default|batch|quick

## Decisions
### 1. <the question, as asked>
**Decision:** <what the user chose>
**Recommended:** <what you recommended, if different>
**Because:** <the user's reason, in the user's words>
**Research:** <finding + source, when Phase 2b fed this one>

## Assumptions
- <stated assumption> (never confirmed)

## Not asked
- <topic> (because <reason>)

## Open
- <question> (blocked on <what>)

## Validation
Checked: <what the Phase 5b pass read>
Found: <contradiction, trap, shorter path, or nothing>
```

That file is an architecture decision record that has not been formatted yet.
Offer exactly one handoff, whichever fits:

- `docs/adr/` entry, when one decision dominates the session
- A PRD or spec section, when the session defined scope
- The repo's planning or task workflow, when the session produced work
- Nothing, when the answer was "do not build it"

Do not act on the plan until the user confirms the understanding is shared. The
grilling produces agreement and a file. Building is a separate yes.

## Boundaries

| Neighbor | Owns |
|---|---|
| `grilling` / `grill-me` (upstream) | The original short-form interview. This is a fork with research, persistence, and a stop condition |
| A research skill | The actual reading. Phase 2b drives it, never reimplements it |
| A domain-modeling skill | Glossary and entity modeling. Call it when the topic is a domain, not a plan |
| A planning or execution workflow | Building the thing. This skill stops at agreement |

Never use `AskUserQuestion`. Plain text, lettered options, one starred
recommendation.
