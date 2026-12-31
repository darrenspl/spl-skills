# spl-ultra

**One question: what happens when a full team of upgraded agents attacks this task?**

```
/spl-ultra fix the login timeout
```

Give it a task and the team assembles at once. Type `/spl-ultra` alone and it asks
exactly one question first: *"Ultra mode is live. What are we destroying today?"*

Then it stays in ultra mode for the rest of the session.

---

## What you get

An activation banner, a named team, the work, and a closing banner.
Here is a debug run:

```
=====================================
  ULTRA MODE ACTIVATED
  Ultrathink: ON (max reasoning)
  Team: ASSEMBLING
  Models: UPGRADED
=====================================

Task:     login times out on the second attempt
Category: debug
Pattern:  Adversarial Bug Hunt, 5 agents

  investigator-1     Opus     Hypothesis A: data and state
  investigator-2     Opus     Hypothesis B: logic and control flow
  investigator-3     Opus     Hypothesis C: integration and timing
  investigator-4     Sonnet   Hypothesis D: config and environment
  devils-advocate    Opus     Challenges every theory, demands evidence

Delegate mode ON. The lead orchestrates and writes nothing itself.

=====================================
  ULTRA MODE COMPLETE
  Pattern: Adversarial Bug Hunt
  Agents: 5
  Tasks: 7/7
  Time: 22m
=====================================
```

The two banners are fixed text. The roster between them changes with your task.

---

## What it does to your repo

Read this section twice. This skill is not read-only, and it costs far more than a normal run.

| Action | Does it? | Detail |
|---|---|---|
| Writes source files | **Yes** | The feature, debug, refactor, and custom teams edit code. Each agent owns an exclusive set of files. |
| Edits your settings | **Only if you say yes** | Agent teams need `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` in `settings.json`. If it is missing, it asks first. |
| Commits | **Yes** | Phase 5 commits the files the team changed, by path. |
| Writes state files | If you have one | Phase 5 updates the handoff or plan file your repo already keeps. |
| Reads your project docs | Yes | Pre-flight reads `CLAUDE.md`, the README, and any handoff or plan file. |
| Creates a backup branch | Only for refactor | The refactor pipeline branches before it changes anything. |
| Pushes to a remote | No | It commits locally. Pushing stays your call. |
| Deploys | No | Nothing leaves your machine. |
| Sends email | No | It has no outbound path of any kind. |

Two consequences worth stating plainly:

- **Start from a clean tree.** It leaves your earlier edits out of its commit, but a file
  that both you and the team changed is hard to split.
- **It tells you the cost, then starts.** You opted in by invoking it. It names the agents
  and models once, and does not wait for a second yes.

The `review` and `discover` teams are the mild ones. Their agents only read and
report, so there is nothing to commit.

---

## Options

There are no flags. You control two things: the words you type, and nothing else.

| Command | What happens |
|---|---|
| `/spl-ultra <task>` | Classifies the task, picks a team pattern, and starts. |
| `/spl-ultra` | Asks "what are we destroying today", waits for your answer, then starts. |

Your wording picks the team. The classifier reads it for these signals:

| Your words contain | Team pattern | Size |
|---|---|---|
| review, audit, check, scan | Parallel Specialists | 3 to 5 agents |
| build, create, add, implement | Layered Architecture | 4 to 5 agents |
| fix, broken, failing, bug, error | Adversarial Debate | 5 agents |
| explore, understand, map, document | Explore Swarm | 6 or more agents |
| refactor, clean up, reorganize, migrate | Pipeline Sequential | 3 agents |
| research, investigate, compare, evaluate | Hub and Spoke | 4 to 6 agents |
| none of the above | A team designed from your task | 3 to 5 agents |

Every role also moves up one model tier for the run. Explorers and test runners
become Sonnet. Developers, reviewers, and the lead become Opus.

---

## When NOT to use it

| You want | Use this instead |
|---|---|
| A small edit, or one clear next step | A normal chat |
| The repo's whole to-do list worked through | `/spl-go` |
| A long build that runs while you are away | `/spl-afk` |
| Approval of a plan you already agreed on | `/spl-recommended` |
| To close out: log, commit, push | `/spl-wrapup` |

One more case: your context is already above 50 percent. Ultra mode warns you and
proceeds anyway. A fresh window serves you better.

---

## Good moments to run it

1. A whole feature is waiting, and you have the afternoon for it.
2. A bug survived two ordinary attempts, and you want five theories tested at once.
3. You inherited a codebase and need a map of it today.
4. A release is close, and you want security, performance, architecture, and tests
   reviewed in parallel.
5. A refactor you keep avoiding, because a backup branch and a verifier make it safe.

---

## Files in this skill

| File | Purpose |
|---|---|
| `SKILL.md` | The instructions Claude follows. Written for the model. |
| `README.md` | This page. Written for you. |
| `spl-ultra.html` | The same page, styled, for reading or sharing. |

No scripts and no dependencies of its own.

---

## Requirements

- Claude Code with agent teams available.
- `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` in `settings.json`. Ultra mode asks
  before it adds it.
- Model access for Opus and Sonnet. The upgrade matrix assumes both.
- Windows runs teams in `in-process` mode. WSL, Linux, and macOS run `auto` mode.
- Budget for the run. Four or more Opus agents cost real money.
