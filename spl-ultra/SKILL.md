---
name: spl-ultra
description: "Maximum-power orchestration mode that activates ultrathink extended thinking and spawns a full agent team to tackle whatever task follows. Use when the user says 'ultra mode', 'go hard', 'full power', or invokes /spl-ultra."
user_invocable: true
version: "1.0"
last_updated: "2026-07-31"
---

# /spl-ultra — Maximum Power Orchestration

One command. Ultrathink ON. Full team spawned. No half measures. It costs far more than a normal run.

## When to Use

- User invokes `/spl-ultra`
- User says "ultra mode", "go hard", "full power", "throw everything at this"
- User wants maximum firepower on a task — speed, depth, and quality all maxed out

## Phase 1: Activate Ultrathink

**Immediately** apply maximum reasoning depth to all orchestration decisions in this session.

Output this activation banner:

```
=====================================
  ULTRA MODE ACTIVATED
  Ultrathink: ON (max reasoning)
  Team: ASSEMBLING
  Models: UPGRADED
=====================================
```

Set these constraints for the remainder of the session:
- All orchestrator decisions use maximum extended thinking
- All spawned agents use upgraded models (see Phase 3)
- Say the cost once, before spawning: how many agents, on which models, and that this uses many times the tokens of one agent. Then go on. The user opted in by invoking ultra mode
- Aggressive parallelism — prefer parallel patterns over sequential

## Phase 2: Task Assessment

Determine what the team will tackle. Two paths:

### Path A: Task Already Stated
If the user provided a task alongside `/spl-ultra` (e.g., `/spl-ultra build the auth system`), extract the task and proceed to Phase 3.

### Path B: No Task Yet
Ask exactly this: **"Ultra mode is live. What are we destroying today?"**

Wait for the user's response, then proceed to Phase 3.

### Task Classification

Classify the task into one of these categories:

| Category | Signals | Team Pattern |
|----------|---------|--------------|
| `review` | "review", "audit", "check", "scan" | Parallel Specialists (3-5 agents) |
| `feature` | "build", "create", "add", "implement" | Layered Architecture (4 agents) |
| `debug` | "fix", "broken", "failing", "bug", "error" | Adversarial Debate (5 agents) |
| `discover` | "explore", "understand", "map", "document" | Explore Swarm (6+ agents) |
| `refactor` | "refactor", "clean up", "reorganize", "migrate" | Pipeline Sequential (3 agents) |
| `research` | "research", "investigate", "compare", "evaluate" | Hub-and-Spoke (4-6 agents) |
| `custom` | None of the above | Design custom team from task requirements |

## Phase 3: Team Assembly

### Pre-Flight (Mandatory)

1. **Environment check**: Check for `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` in the environment or `settings.json`. If it is missing, say that agent teams need it and ask before you add it. On a no, use ordinary subagents instead.
2. **Platform detection**: Windows = `in-process` mode. WSL/Linux/macOS = `auto` mode.
3. **Context budget**: Check current context usage. If >50%, warn user but proceed (they asked for ultra mode).
4. **Project context**: Read `CLAUDE.md`, the README, and any handoff or plan file the repo has, to understand its current state. Run `git status` and note what was already changed before you start.

### Model Upgrade Matrix (Ultra Mode Overrides)

Ultra mode bumps every role up one tier:

| Standard Role | Standard Model | Ultra Mode Model |
|---------------|---------------|-----------------|
| Explorer / Docs | Haiku | **Sonnet** |
| Test Runner | Haiku | **Sonnet** |
| Feature Developer | Sonnet | **Opus** |
| Security Reviewer | Sonnet | **Opus** |
| Performance Analyst | Sonnet | **Opus** |
| Lead / Orchestrator | Sonnet | **Opus** |
| Architect | Opus | **Opus** |

### Team Templates by Category

#### `review` — Full-Spectrum Code Review (4 agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| security-reviewer | Explore | Opus | Vulnerabilities, auth issues, injection, secrets |
| performance-reviewer | Explore | Opus | Complexity, N+1 queries, memory, blocking ops |
| architecture-reviewer | Plan | Opus | Design patterns, coupling, SOLID, maintainability |
| testing-reviewer | Explore | Sonnet | Coverage, edge cases, assertions, flaky patterns |

Lead synthesizes all reports into a unified action plan with prioritized findings.

#### `feature` — Full-Stack Feature Team (4-5 agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| architect | Plan | Opus | API contract, data model, interface design |
| backend-dev | general-purpose | Opus | Server-side implementation |
| frontend-dev | general-purpose | Opus | Client-side implementation |
| test-engineer | general-purpose | Sonnet | Tests against API contracts and UI |
| docs-writer | Explore | Sonnet | Documentation updates |

Pipeline: Architect defines contract (plan approval) -> backend + frontend in parallel -> tests -> docs.

#### `debug` — Adversarial Bug Hunt (5 agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| investigator-1 | general-purpose | Opus | Hypothesis A: data/state issue |
| investigator-2 | general-purpose | Opus | Hypothesis B: logic/control flow issue |
| investigator-3 | general-purpose | Opus | Hypothesis C: integration/timing issue |
| investigator-4 | general-purpose | Sonnet | Hypothesis D: config/environment issue |
| devils-advocate | Plan | Opus | Challenge ALL theories, demand evidence |

Each investigator must report evidence FOR and AGAINST their theory. Lead facilitates debate, identifies strongest theory, spawns fixer.

#### `discover` — Maximum Exploration Swarm (6+ agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| Per major directory | Explore | Sonnet | One agent per module/directory |

All agents work in parallel, all read-only. Each reports a 500-token summary. Lead aggregates into comprehensive architecture documentation.

#### `refactor` — Safe Refactoring Pipeline (3 agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| refactor-planner | Plan | Opus | Analyze, identify smells, propose plan (plan approval) |
| refactor-implementer | general-purpose | Opus | Execute approved plan, atomic commits |
| refactor-verifier | general-purpose | Sonnet | Run tests, verify behavior preservation |

**IMPORTANT**: Create backup branch BEFORE starting. Lead runs tests between stages.

#### `research` — Deep Research Hub (4-6 agents)

| Agent | Type | Model | Scope |
|-------|------|-------|-------|
| researcher-1..N | Explore | Opus | Each researches a different angle/approach |
| synthesizer | Plan | Opus | Synthesize all findings into recommendations |

Lead defines research questions, dispatches researchers in parallel, synthesizer combines findings.

#### `custom` — Design from Task Requirements

If no template fits:
1. Identify 3-5 distinct work streams from the task
2. Assign one agent per stream using the model upgrade matrix
3. Define exclusive file ownership per agent
4. Set up quality gates between dependent stages
5. Spawn all independent agents in parallel

### Spawn Protocol

For each agent, use this prompt structure:

```markdown
You are [ROLE] on team ultra-[task-name].

## Your Mission
[1-2 sentence summary]

## Context
- Project: [from CLAUDE.md]
- Current state: [from the handoff or plan file, if there is one]
- Tech stack: [from docs/tech-stack.md or CLAUDE.md]

## Scope
WRITE to: [exclusive file patterns]
READ from: [allowed read patterns]

## Responsibilities
1. [Primary deliverable]
2. [Secondary deliverable]

## DO NOT
- Modify files outside your WRITE scope
- Make architectural decisions without messaging the lead
- Skip tests or quality checks

## Success Criteria
- [ ] [Measurable outcome 1]
- [ ] [Measurable outcome 2]

## Communication
- Message the lead when: milestone complete, blocker hit, decision needed
- Use direct messages only — no broadcasting

## When Done
1. Mark tasks as completed
2. Message lead with summary
```

**Spawn all independent agents in a single message** (parallel tool calls). For pipeline patterns, spawn downstream agents first (they wait for unblocked tasks).

## Phase 4: Execute and Monitor

### Lead Mode
- 2-3 agents: Lead participates (does work too)
- 4+ agents: **Delegate mode** (Shift+Tab) — lead only orchestrates

### Check-In Cadence
- Every 10-15 minutes: TaskList check, read messages
- Immediate intervention on: file ownership violations, stuck agents, quality failures

### Quality Gates
Between pipeline stages:
1. Previous agent marks task complete
2. Lead reviews deliverable
3. Lead runs automated checks (tests, lint)
4. Lead approves and unblocks next stage

## Phase 5: Wrap-Up

When all tasks complete:

1. **Collect**: Read all completed task outputs, verify acceptance criteria
2. **Shutdown**: Send `shutdown_request` to each teammate (workers first, lead last)
3. **Clean up**: TeamDelete to remove team files
4. **Update state**: Update the handoff or plan file, if the repo already keeps one
5. **Commit**: Stage only the files the team changed, by path. Never `git add -A`. Leave out anything that was already changed before the run. Nothing changed: no commit. Never push, deploy, or send anything
6. **Report**: Output results summary

```
=====================================
  ULTRA MODE COMPLETE
  Pattern: [pattern used]
  Agents: [N]
  Tasks: [completed/total]
  Time: [wall clock]
=====================================
```

## Ultra Mode Principles

1. **Always team** — no solo fallback. The whole point is firepower.
2. **Models upgraded** — every role bumped up one tier.
3. **Cost said once** — name it before spawning, then go.
4. **Max parallelism** — parallel over sequential whenever possible.
5. **Ultrathink stays on** — maximum reasoning for every orchestration decision.
6. **File ownership is sacred** — no two agents write the same file, ever.
7. **Quality gates enforced** — speed without correctness is waste.
