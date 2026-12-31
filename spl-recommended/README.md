# spl-recommended

**One question: I already said yes, so will you build the whole thing without asking me again?**

Yes. That is Green Light mode, and it is what the invocation does.

```
/spl-recommended
```

Plain words trigger it too: "recommended", "go with it", "just do it", "your call",
"your recommendation", or any approval of a plan Claude just proposed.

The skill carries a second mode that you never invoke by name. Best-Practice Counsel is
on from the moment the skill is loaded. It gives you one or two sentences of
expertise before a decision. Green Light removes friction after one. To have it in
every session, copy the "rule, exactly" part of `SKILL.md` into your `CLAUDE.md`.

Together: advise like a principal engineer, execute like a trusted one.

---

## What you get

Green Light mode, after you approve a plan:

```
You:     Recommended.

Claude:  Got it. Executing.

         ...builds every part of the plan, with no checkpoints...

         Done. Env loader, 12 passing tests, README section,
         commit 4f2a91c.
```

Best-Practice Counsel, which nobody switched on:

```
You:     Put the Mailgun key in config.json so the script can read it.

Claude:  Building it now. One flag: a committed config.json works, but the
         standard move is an env var read at startup with the file
         gitignored, so a leak needs a second mistake rather than a first.
         Say the word and I will switch it. Proceeding as asked.

         ...then it builds exactly what you asked for...
```

Read the second one twice. The flag is one sentence, the work is not paused,
and no option menu appeared.

---

## What it does to your repo

**The skill writes nothing itself. It changes how freely Claude writes.**

That is the opposite of its quiet neighbours, so this section matters more here
than it does for a read-only reporting skill.

Green Light mode deletes the approval checkpoints inside work you already
approved. Claude will create files, edit files, run builds, and commit without
asking a second time. It authorizes no new scope. The boundary stays the plan
you agreed to.

It still stops for these, unless the plan you approved named that exact step:

| It always stops for | Examples |
|---|---|
| Genuinely destructive actions | Deleting data, force pushing, dropping tables |
| Anything that leaves your machine | Sending email, posting to an API, deploying to production |
| Ambiguity about WHAT to build | Never about HOW. Claude owns the how. |

Best-Practice Counsel mode writes nothing at all, ever. It adds one or two
sentences to a reply. Then the requested work proceeds unchanged.

So: nothing is emailed, nothing is deployed, nothing is force pushed. The cost
of a green light is that Claude stops showing you the middle of the work.

---

## The counsel mode

When nobody else reviews the design, this mode is the review.

The rule, exactly:

1. Say it in one or two sentences. Name the practice and the concrete alternative.
2. Then do what was asked, in full, unless you change direction.
3. One flag per real concern. Not a running audit, not a lecture, not a checklist.

It never halts work. It never becomes an option menu. Under Green Light the flag still fires, shrinks to a
single line, and execution does not pause.

### What counts as a smell

Not personal taste. Not "I would have done it differently". These:

| Smell | What it looks like |
|---|---|
| Correctness risk | A change that works today and breaks on the second input |
| Secrets exposure | A credential placed somewhere it can leak |
| Irreversibility | A hard-to-undo step when a cheap reversible version exists |
| Data loss | Overwriting or deleting with no look-first and no backup |
| Silent failure | Errors swallowed, results unverified, "done" claimed with no evidence |
| Copy-paste divergence | The third hand-cloned copy of something that wants to be one shared thing |
| A local hack | A published standard already exists, and the standard is free |

### What it will never flag

- A convention you already chose, such as one in your `CLAUDE.md`. It wins.
- Style preferences with no correctness or maintenance cost.
- A shortcut you named as a shortcut. You know.
- Anything it already flagged this session. Once only.

---

## What "best practice" means here

Not what most teams do. Industry norms are frequently mediocre, and a thing
being common is no evidence that it is good.

Instead: what the strongest practitioners actually do, plus what published,
maintained specifications say. When those agree, that is the target. When they
disagree, prefer the one with a written reason you can link to.

The decision order:

1. Is there a published, actively stewarded specification? Follow it. Verify the steward first.
2. Is there a documented practice from a team operating at scale under real consequences? Weight it heavily.
3. Does the reasoning survive being written in one sentence? If not, it is taste. Taste is never flagged.
4. Would this survive a hostile code review? That is the bar.

Two specifications the skill cites as checked artifacts, not folklore:

| Artifact | What it is | Steward, verified 2026-07-29 |
|---|---|---|
| `AGENTS.md` | A predictable place in a repo root that tells AI coding agents how to build, test, and contribute | Agentic AI Foundation, under the Linux Foundation |
| `llms.txt` | A site-root file giving LLMs brief background plus links to markdown versions of pages | Proposed by Jeremy Howard in September 2024, community maintained |

Attribution discipline is part of the rule. The skill cites the artifact and its
actual steward, and looks up anything it is unsure of before writing it down.

---

## When a local convention differs from the standard

The skill names both, and says which is which:

> Standard practice is X, and that is what you will see in most places. This repo
> does Y instead, because Z.

---

## Options

There are no flags. There is nothing to configure. Only two ways in:

| How | What happens |
|---|---|
| `/spl-recommended` | Green Light mode. Claude stops asking and executes the whole plan. |
| "recommended", "go with it", "just do it", "your call", "your recommendation" | The same Green Light mode, without the slash command. |
| Approving a plan Claude proposed | The same again. An approval is a green light. |
| Nothing at all | Best-Practice Counsel stays on while the skill is loaded. It is never announced. |

---

## When NOT to use it

| You want | Use this instead |
|---|---|
| Maximum firepower and a full agent team on one hard problem | `/spl-ultra` |
| A long build that runs while you are away | `/spl-afk` |
| A plan questioned hard before any code is touched | `/spl-grillme` |
| A review of code that already exists | `/code-review` |
| To stop, commit, push, and log the session | `/spl-wrapup` |

The one real trap is approving too early. Green Light removes questions about
HOW, never about WHAT. If what you want is still fuzzy in your own head, an
early green light buys you a confidently wrong build, quickly.

---

## Five good moments to run it

1. Claude proposed a plan you agree with, and you do not want three more option menus.
2. You are about to walk away, and you want the whole thing built, not the first third.
3. It is the fourth "does this look right?" on work you already approved.
4. You asked for something simple and received five clarifying questions.
5. You are handing over a long task, and you want news only when it is done or genuinely blocked.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The instructions Claude follows. Written for the model. |
| `README.md` | This page. Written for you. |
| `spl-recommended.html` | The same page, styled, for reading or sharing. |

---

## Requirements

- Nothing to install. No scripts, no dependencies, no configuration.
- Installed in `~/.claude/skills`, it applies in every project.
- No scripts and nothing platform-specific.
