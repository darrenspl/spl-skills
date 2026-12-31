# spl-grillme

A relentless interview that sharpens a plan before you build it, looks up its
own facts, and leaves a file behind.

```
/spl-grillme                     the plan you just described
/spl-grillme the auth rewrite    a topic
/spl-grillme --batch             a full round of questions at a time
/spl-grillme --panel             every question from a named lens
/spl-grillme --quick             small decision, skip the ceremony
```

## Where this came from

Matt Pocock published a skill called `grill-me`, and the whole thing is about
four hundred words: interview the user one question at a time, look facts up
instead of asking, do not act until you both agree. It works because it is
small.

This is a fork. The original does four things and stops. This one keeps all
four and adds the parts that hurt when they are missing.

## What you get that the original does not

**It writes the session down.** Every settled decision lands in
`docs/grill/YYYY-MM-DD-topic.md` as it happens, with what you chose, what was
recommended, and your reason in your words. A session that dies at question 30
still leaves 29 decisions on disk. That file is an architecture decision record
that has not been formatted yet.

**It researches, in the background, mid-session.** When a branch turns on a
fact you do not have, it dispatches a research agent against primary sources
and keeps grilling the other branches while that runs. The finding comes back
folded into a question as a recommendation with a source, not as a document you
have to read.

**It never researches first.** This is the part that took the most thought. A
front-loaded research phase sounds better than it is: at the start of a
grilling there is no scope yet, so the agent reads the wrong things, and worse,
whatever it finds anchors the entire conversation. So the skill reads your repo
before question one (fast, local, no web) and saves real research for the
moment a specific decision is blocked on it, plus one validation pass at the
end once the scope actually exists.

**Every research dispatch has to name the decision it unblocks.** No naming, no
dispatch. Without that rule the grilling quietly becomes a research report you
skim, which is the failure mode of every tool like this.

**It grills your plan against your own rules.** Phase 0 reads your `CLAUDE.md`,
your stack file, your existing docs. Then it asks about the places the plan
contradicts them. Conventions you already wrote down should not be things you
have to remember.

**It argues with you once.** Before it stops, it switches sides and makes three
arguments that the plan is wrong: the assumption that costs the most if false,
the decision that is cheap now and expensive in six months, and the thing
nobody asked about. "Good point" is not an accepted answer.

**It tells you what it never asked.** The original ends when you feel you
agree. This one ends with a count: settled, assumed, never asked, still open,
each one named. An assumption you can see is a decision you can still make.

**It has a question bank.** `references/question-bank.md` holds starting
questions by domain: scope, schema, state, contracts, auth, failure, empty
states, cost, dependencies. Not so the questions are clever. So two grillings of
the same topic, months apart, cover the same ground.

**It hands off.** Ends by offering exactly one next step: an ADR, a spec
section, your planning workflow, or nothing at all when the answer was "do not
build it."

## The four modes

| Mode | When |
|---|---|
| default | One question, wait, next. Best for thinking out loud |
| `--batch` | Every unblocked question per round, numbered. Best when you type fast and know the domain |
| `--panel` | Each question from a named lens: operator, security, next maintainer, user, accountant. Best for decisions with real stakes |
| `--quick` | Skips the red team, the coverage report, and the validation pass. Best for a decision that will take five questions |

Add `--no-write` when the topic is not repo work and you do not want a file.

## When not to use it

- **You already know what to build.** Grilling a settled plan burns time and
  invites second-guessing. Build it.
- **The decision is reversible and cheap.** A grilling costs more than the
  mistake would.
- **You want research, not questions.** Use a research skill directly.
- **You want the model to decide.** This skill deliberately will not. Facts are
  its job, decisions are yours, and it will keep handing them back.

## Common problems

**It keeps asking things it could look up.** Phase 0 failed, usually because
the repo has no conventions file or the topic is not in the repo at all. Point
it at the right directory, or paste the constraint once.

**It went and researched something irrelevant.** The Phase 2b gate was skipped.
Every dispatch must name the decision it unblocks. Say "which decision does
that unblock" and it will either answer or drop it.

**The questions feel generic.** The question bank is a starting hand and it is
supposed to be pruned. Tell it what does not apply and it will rebuild the tree.

**It stopped early.** Ask for the coverage report. "Never asked" and "assumed"
are where the remaining risk is sitting.

**Too slow.** Use `--batch`. Most of the wait is the one-at-a-time pace, not
the thinking.

## Files

| Path | What |
|---|---|
| `SKILL.md` | The instructions the model follows |
| `references/question-bank.md` | Starting questions by domain, plus the three red-team questions |
| `spl-grillme.html` | The page version of this README |

No scripts. There is nothing mechanical here, which is why there is nothing to
run and nothing to break.

## Credit

Forked from `grill-me` and `grilling` by Matt Pocock
(github.com/mattpocock/skills, `skills/productivity/`). The one-at-a-time pace,
the "facts are your job, decisions are mine" split, and the refusal to act
before agreement are all his. The research loop, the decision log, the coverage
report, the house-rule pass, the red team, and the panel are the fork.
