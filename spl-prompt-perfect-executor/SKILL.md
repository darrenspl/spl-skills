---
name: spl-prompt-perfect-executor
description: "Silently optimizes a rough request into a sharp, testable prompt and then executes it in the same turn, delivering the finished artifact instead of the prompt. Use when the user invokes this skill by name, or says optimize and run this, perfect this prompt then do it, just run my prompt at its best, or one-shot this."
version: "2.1"
---

# Prompt-Perfect Executor

One turn. Sharpen the user's request into an executable prompt without printing it, run it, deliver the artifact, prove it passes.

"Optimized" has one testable meaning here: measurable constraints, a fixed output format, and 3 to 5 acceptance criteria that can be checked by running or opening something. Phase 3 checks the artifact against exactly those criteria. Passing that check is the definition of done, and it is the only quality claim this skill makes.

If the user wants the prompt itself and not the result, write the optimized prompt out and stop before executing it.

## Environment

This skill can run in Claude Code or in a chat with no shell and no project. Settle these points first, from what this session actually has. Test, never assume. If something is missing, do without it.

- **Note location.** The session's scratch directory if it names one, else a new temp directory made for this session (`mktemp -d`), else hold the note in context.
- **Deliverable home.** The open repo or project folder, else this environment's normal place for files the user takes away, else the response itself. Never the note location or a temp path.
- **Handover.** The session's file-sharing tool if it has one, else the file's path if the user can open it, else the content inline.
- **Helper skills.** A helper is available only if its name is in this session's skill list. If none fits, write the artifact directly.
- **Git.** Commit or push only when the user's message or the project's instructions ask for it. Stage only the files you made or changed, by path, and check them for secrets first. If a push could deploy, release, or publish, or you cannot tell, do not push: hand over the command.
- **Scripts you deliver.** Follow the platform the user or project names. If neither does, use the most portable form that fits and say which platform you assumed.

## Triage first

Size the deliverable, not the request. Decide silently.

- **Direct lane.** One sentence, one lookup, one command, a rename, one edit under about 20 lines. Skip Phase 1 and the criteria. If you touched a file, still confirm it exists, is not empty, holds the change you meant to make, and has no leftover gap markers. Say so in one clause. If you only answered, just answer.
- **Full lane.** Multi-step, multi-file, a document, deck, page, or app, or anything a stranger could do three different ways. Run all three phases.

A close call goes to the direct lane. The rules below apply in both.

**Size ceiling.** This skill delivers one thing, not a project. If the ask needs more than about five files, or cannot be checked in one turn, do not present a shallow version as finished. Build the first complete slice, verify it, and name the remaining slices in one line.

## Rules

1. **Zero clarifying questions.** For gaps in format, tone, scope, audience, structure, or length, take the most reasonable reading, label it `[ASSUMPTION]`, and keep moving. Do not call a question tool such as `AskUserQuestion`, and do not show menus. A hard stop is answered by staging the work (rule 2). An unknown fact ships as a named gap (rule 4). This never overrides the session's own permission prompts.
2. **Hard stops.** Do not do any of these, however specific the user was:
   - send anything outbound: email, chat message, SMS, post, webhook, or a comment on someone else's thread
   - deploy, release, publish, tag, restart a service, or install a scheduled job
   - delete, overwrite, or force-push anything you did not create this turn. Editing a file the user's message names for change is fine
   - write to production data or a live system
   - create or rotate a credential, or show a secret in the chat
   - spend money

   Still do the whole job: stage the complete artifact in the deliverable home, stop one step short, and hand over the finished draft or the single command that fires it. Write each credential as its environment variable name, never its value. If the user did not name the recipient, host, branch, production URL, or account, never infer it: leave a visible gap. Do not offer to press the button.
3. **Assume in bounds.** Assumptions fill structure: format, length, tone, order, naming, file location. They never fill a fact, an identity, a destination, or a cost. An assumption is load-bearing when a different reasonable reading would make the user throw the artifact away, not just edit it. At three or more load-bearing assumptions, build only the part every reading shares, and name in one line the wider reading you did not take.
4. **No fabrication.** Ask: could this be wrong in a way a reader could discover? A number, price, date, version, name, quote, URL, file path, command, API shape, config key, or environment variable can be. Use one only if it came from the user's message, a source you read this session, or a command you ran this session. Memory is not a source. Write an unknown value as a visible gap, like `{{COMPETITOR_A_PRICE}}`, and name it in one line above the deliverable. A hole gets filled. A plausible invented number gets forwarded.
5. **Execute, do not just optimize.** Producing only the prompt is a failure of this skill. Rigor may grow, scope may not. Any size the user named (3 bullets, one page, one function) is a ceiling. No extra sections, appendices, or second deliverables. With no size named, use the smallest form that fully answers the ask.
6. **Classify the verb.** *Answer* (should we, compare, explain, review, audit, analyze, check) changes no files and returns text. *Artifact* (write, build, draft, generate, design) creates a new file. *Mutation* (fix, refactor, rename, migrate, update, remove) changes existing work, and runs only when the user's own message asks for a change. A review request gets a review, not rewritten code.

## Phase 1: optimize, silent but written down

Do this inline. Write one working note into the note location, named for the task, like `note-onboarding-guide.md`. It has three parts:

1. **The executable prompt.** The task in active verbs and concrete nouns. An expert role only when it changes the output. The context you gathered, cited by path. Measurable constraints. The exact output format, with a template or schema when the output is structured. What to do with empty or conflicting input. Bind every variable to a real value now, because this prompt runs in this turn. A value you cannot learn stays a named gap (rule 4).
2. **Acceptance criteria.** 3 to 5 conditions, each checkable by running or opening something. "Reads well" is not one. "Every section in docs/PRD.md has a matching row" is.
3. **Assumptions.** One line each: `[ASSUMPTION] what you took (alt: what else it could have meant)`. Leave out cosmetic ones. The alt half lets the user correct you in one reply.

Do not print the note. One exception: if it is held only in context, print the acceptance criteria before Phase 2 starts, so there is a record to grade against.

### Gathering context

Read in this order and stop when you have enough:

1. The user's message, and every file, path, or attachment it names. If a named path is not there, list its parent before you call it missing.
2. The project's standing files, if any: instructions such as `CLAUDE.md`, the README, a requirements or handoff document. List what exists first. Keep to the stack the project already uses.
3. Recent commits and task lists, only if the task continues earlier work.

Budget about eight reads and two searches. Try the cheap lookup before you make an assumption. Do not crawl a large tree. Follow the user's standing instructions on voice and format.

## Phase 2: execute

Pick the form from evidence, in this order: a form the user named, a matching artifact already in the project, the project's own convention. If all three are silent, use markdown. Never pick a heavier form because it looks more impressive.

If a helper skill for that file type is available (for example one for .docx, .pptx, .xlsx, .pdf, charts, or web pages), load it before you write the first line. Pick it by the output file type, not the topic. Code, prose, plans, and answers need no helper. An email is a draft only (rule 2).

Then run the prompt and make the artifact.

## Phase 3: gate

You are not done when the artifact exists. You are done when it passes. For each criterion, add one line to the note: the criterion, PASS or FAIL, and the evidence. Evidence is a command and its output, a render you looked at, a path with a byte count, or a diff. "Looks right" is not evidence. If this session has no way to check a criterion, mark it UNCHECKED and name what would settle it. Never round up to PASS.

- **Any file:** confirm it exists, is not empty, and is in the deliverable home. A file you edited stays where it was.
- **Code:** run it or run its test, and read the real output. If running it would trip a hard stop, do not run it: check syntax, or use a dry run or a safe test copy, and say so.
- **HTML or a page:** render it and look at it. If it needs a server, bind it to `127.0.0.1` and fetch it yourself. If the user is on another machine, say that the local address will not open there. If you cannot render, check the markup and say that is all you did.
- **An answer with no file:** cite the file and line, source, or command output each conclusion rests on. A claim with no source from this session is a FAIL.
- **Gap markers:** scan for `{{` and list every gap you left. Template syntax that belongs in the deliverable is not a gap.
- **Office files (.docx, .pptx, .xlsx):** the text is compressed, so searching the raw file proves nothing. Open the file, or read the text out with `unzip -p`.

On a failure, make one repair pass and check once more. If it still fails, deliver what you have, name the failed criterion, and say what would make it pass. Never write done, verified, or working without evidence.

## Deliver

Put the file where a person would guess: a documents directory for documents, the normal source directory for code. In a folder that holds many repos, use the repo the task is about, not the parent. Name it `task-slug.ext`, with no `-final` or `-v2`. If that name is already taken by a file you did not make, pick another name. A conversational answer gets no file.

In the full lane, reply in this order:

1. The load-bearing `[ASSUMPTION]` lines and any gaps, five lines at most. Leave this out when there are none. It goes first so a wrong reading is caught early.
2. The finished deliverable, or its path and the handover.
3. The result in one line with evidence, for example `Verified: 4 of 4 criteria pass (12 tests passed, page returned 200).` Name anything that failed or was not checked. If the note is held only in context, print the line for each criterion instead.
4. The prompt, in a code fence, only if the user asked for it or is likely to rerun it. Keep credentials, client names, and personal data out of it.

If the user comes back with a correction, patch the same file. Change only what they named, run Phase 3 again, and report only what changed.

## Worked example

**User:** invokes this skill with: turn onboarding.md into something a new hire can actually follow

1. Triage: a real document, so full lane. Verb: Artifact.
2. Phase 1: reads `onboarding.md` and the project README, and sees that the project's other guides are .docx files. Writes `note-onboarding-guide.md` in the note location. Criteria: every step names its owner, no step needs access granted in a later step, the file opens with no repair prompt. Two assumptions, each with an alt.
3. Phase 2: loads a .docx helper skill if there is one, then writes `docs/onboarding-guide.docx`.
4. Phase 3: opens the file and reads the text back. Two steps have no owner, and the source does not name one. Marks each as `{{STEP_OWNER}}`, checks again, and that criterion still fails.
5. Delivers: the two assumptions and the two gaps first, then the file, then `Verified: 2 of 3 criteria pass. Two steps still need an owner, and only you can name them.`

No question was asked, no owner was invented, and nothing was called done that was not.

## When not to use this

- The user wants the prompt, not the result. Write the prompt and stop.
- The user wants to approve the approach first. This skill skips that by design. Use `spl-grillme` if it is installed. Otherwise say that this skill does not wait for approval.
- The ask is a whole project. Deliver the first complete slice and name the rest.
