---
name: spl-tech-stack
description: "Recommend a technology stack for a solo developer or small team, write it into the repo as docs/tech-stack.md, and check an existing repo for drift against it. Every pick is a labeled default with a reason and an accepted alternative, never a mandate. Use when starting a project, when someone asks what should I use for X, or when a repo has no written stack."
user_invocable: true
version: "1.0"
last_updated: "2026-08-27"
---

# /spl-tech-stack

Answers "what should I build this with" once, writes the answer into the repo,
and then stops re-answering it.

The reference stack lives at `references/recommended-stack.md` inside this
skill. It is self-contained. It names no specific server, no specific git host,
no email address, and no organization. Every row is a default with a reason
next to it and a swap the reader is expected to consider.

## Core rule for this skill

**Recommend. Never mandate.** If the user says their job requires React, or
Vercel, or MySQL, that ends the discussion for that layer. Record their choice
in their `docs/tech-stack.md`, note the deviation, and move on. Do not argue
the reference stack back at them, and never present a row as a requirement.

The value being taught is *having a written default*, not these particular
tools.

## Arguments

| Argument | Effect |
|---|---|
| *(none)* | Print the one-screen summary of the recommended stack |
| `full` | Print or open the whole reference, `references/recommended-stack.md` |
| `apply` | Write `docs/tech-stack.md` into the current repo, adapted to the detected project type |
| `check` | Read the repo's `docs/tech-stack.md` and report where it differs from the reference. Read-only |
| `why <layer>` | Explain one pick, its reason, and its accepted alternatives. Example: `why database` |
| `<a question>` | Anything else is treated as a stack question. Answer from the reference, and say when the reference does not cover it |

---

## Default: show the summary

1. Read the `## The short version` table from
   `references/recommended-stack.md`.
2. Read the version and date from the metadata table at the top of that file.
   Never hardcode either one.
3. Print a compact summary:

```
===========================================
  The Solo Stack v{version}  ({date})
  Recommendations, not rules.
===========================================
  Language    TypeScript, strict mode
  Runtime     Bun 1.1+  (Node 22+ fallback)
  Frontend    SvelteKit 5 + Tailwind + shadcn
  Backend     SvelteKit API routes
  Database    PostgreSQL 16 + pgvector
  ORM         Drizzle
  Auth        Better Auth
  AI          OpenRouter gateway, Ollama local
  Deploy      Docker Compose + Caddy on one VPS
              (or any platform: Vercel, Railway, Fly)
  Testing     Vitest + Playwright
  Lint        Biome
===========================================
  /spl-tech-stack why <layer>   one pick explained
  /spl-tech-stack apply         write it into this repo
  /spl-tech-stack full          the whole reference
```

4. Add one line under it: "Every row has an accepted alternative. Ask `why` on
   any of them."

---

## `apply`: write the stack into this repo

1. **Detect the project type** from files present:

   | Found | Type |
   |---|---|
   | `svelte.config.js` | SvelteKit web app |
   | `next.config.*` | Next.js web app |
   | `package.json` only | Node or TypeScript project |
   | `pyproject.toml` | Python project |
   | `Cargo.toml` | Rust project |
   | `go.mod` | Go project |
   | Nothing recognizable | Ask the user, offer the [pick by project type](references/recommended-stack.md#pick-by-project-type) tree |

2. **Read what is actually installed** before recommending anything. Open
   `package.json`, `pyproject.toml`, or the equivalent. If the repo already
   uses React, Prisma, or Express, those are the project's stack. Write them
   down as the picks and list them under deviations with a neutral note. Do not
   propose replacing a working dependency unless the user asks.

3. **Adapt the reference rows** to the detected type. Drop rows that do not
   apply. A Python CLI project needs no frontend, no reverse proxy, and no
   ORM row.

4. If `docs/tech-stack.md` already exists, ask before overwriting:
   **"`docs/tech-stack.md` exists. Overwrite it, or show the differences
   instead? [overwrite / diff / cancel]"**

5. Write `docs/tech-stack.md` from `assets/tech-stack.template.md`, filling:

   | Token | Value |
   |---|---|
   | `{{PROJECT_NAME}}` | Repo directory name, or the name in `package.json` |
   | `{{PROJECT_TYPE}}` | From step 1 |
   | `{{STACK_VERSION}}` | Read from the reference file metadata. Never hardcode |
   | `{{DATE}}` | Today, from the system clock |
   | `{{STACK_ROWS}}` | Layer / choice / why / would-swap-for rows, adapted |
   | `{{DEVIATIONS}}` | What this project does differently, and why. "None" if none |
   | `{{VERSION_FLOORS}}` | Only the floors that apply to this project type |

6. Create `docs/` if it does not exist.

7. Report what was written and what was detected. Do not install anything, do
   not edit `package.json`, do not run a package manager.

---

## `check`: report drift

Read-only. Never edits a file, never auto-fixes.

1. If `docs/tech-stack.md` is missing, say so and offer `apply`.
2. Compare each layer in the repo's file against the reference.
3. Also compare the repo's file against what is *actually installed*. A stack
   document that claims Drizzle while `package.json` has Prisma is the more
   useful finding, and the more common one.
4. Report in three buckets:

```
Tech stack check
===========================================
  Matches the reference
    Language    TypeScript strict
    Database    PostgreSQL 16
    Testing     Vitest + Playwright

  Differs from the reference  (fine, if deliberate)
    Frontend    React        reference suggests SvelteKit
    Deploy      Vercel       reference suggests Compose + Caddy

  Documented but not installed  (worth a look)
    ORM         doc says Drizzle, package.json has Prisma

  Not documented
    Auth        nothing written down
===========================================
```

5. Close with one line, and nothing more: "Differences are fine when they are
   deliberate. The third bucket is the one to look at."

**Differing from the reference is not an error.** Say so in the output. The
only real finding is the gap between what the document claims and what the code
does.

---

## `why <layer>`

Pull the layer's section out of `references/recommended-stack.md` and give
four things, in this order:

1. **The pick**, in one line.
2. **The reason**, in two or three lines. The concrete reason, not "it is
   modern".
3. **The accepted alternatives**, and when each one is the better call.
4. **The honest counter-argument**, when the reference has one. The frontend
   and deployment sections both carry one. Do not omit it.

Layers: `language`, `frontend`, `backend`, `database`, `orm`, `auth`, `ai`,
`deploy`, `testing`, `mobile`, `desktop`, `cli`, `observability`, `email`,
`cost`.

---

## Answering a loose question

For anything else, such as "should I use Postgres or MongoDB":

1. Answer from the reference, and say which section it came from.
2. Give the reason, not just the pick.
3. Name the case where the other answer wins.
4. If the reference does not cover it, say plainly that it does not, then run
   the [new tool filter](references/recommended-stack.md#the-new-tool-filter)
   over the question out loud.

Never pretend the reference has an opinion it does not have.

---

## Files

| Path | What it is |
|---|---|
| `references/recommended-stack.md` | The stack itself. The only source of truth for this skill |
| `assets/tech-stack.template.md` | What `apply` writes, with `{{TOKEN}}` slots |
| `README.md` | The human-facing explanation |

## Errors

| Situation | What to do |
|---|---|
| `references/recommended-stack.md` missing | Stop. The skill is not installed correctly. Say so |
| Not inside a git repository | `apply` still works. Mention that the file is not being tracked yet |
| Project type not recognized | Ask. Do not guess a web stack onto a project that may not be one |
| User's employer mandates a different tool | Their choice wins. Record it, note the deviation, move on |
