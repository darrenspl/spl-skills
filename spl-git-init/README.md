# spl-git-init

**Takes an empty folder to a committed, documented, working repository in one command.**

You run it once at the start of a project. Ten minutes later you have a repo
with a real README, a product spec, a decision log, a secrets gate that cannot
be bypassed, two passing tests, working CI, and a first commit. No boilerplate
copied from your last project, no half-remembered `.gitignore`, no "I'll write
the docs later."

---

## Quick start

```
/spl-git-init my-new-project
```

That is the whole invocation. The skill asks you at most two questions, and
only when the answer genuinely changes what it writes.

To see exactly what would happen without writing anything:

```
/spl-git-init --dry-run my-new-project
```

---

## What you actually get

Roughly 35 files. The ones that matter, and why they earn their place:

| File | What it is for |
|---|---|
| `README.md` | How someone else runs your project |
| `CLAUDE.md` | Project memory. What an AI assistant needs to not break things |
| `docs/PRD.md` | What you are building, and explicitly what you are **not** |
| `docs/INTENT.md` | Why. The north star, and what you deliberately gave up |
| `docs/DECISIONS.md` | Architecture decision log, seeded with your first entry |
| `docs/tech-stack.md` | What this project runs on, plus anything you changed |
| `docs/GLOSSARY.md` | Domain vocabulary, so terms mean one thing |
| `.githooks/pre-commit` | Blocks `.env` files and live-looking credentials |
| `.env.example` | Documents every variable, holds no secret |
| `tests/` | One passing unit test and one passing e2e test, from commit one |
| `.github/workflows/ci.yml` | Lint, typecheck, test on every push |

Plus a working SvelteKit application skeleton, TypeScript and Tailwind config,
and a Docker Compose deployment setup if you ask for it.

**Not created:** `.planning/` and `.taskmaster/`. Those belong to other tools
and this skill stays out of their way.

---

## The stack is a default, not a rule

The scaffold ships with an opinionated stack: TypeScript on Bun, SvelteKit,
PostgreSQL with Drizzle, Tailwind, Vitest and Playwright. It is there so you
are not blocked for a week choosing a stack at the exact moment you know least
about the problem.

**Change any of it.** Your employer standardizes on React. Your team already
runs MySQL. Your client mandates AWS. All real, all fine. The default has no
authority over your situation.

The only rule is that you write the change down, in the *Changes from the
default* table in `docs/tech-stack.md`, with a matching entry in
`docs/DECISIONS.md`. Six months from now nobody can tell a deliberate choice
from an accident unless somebody wrote it down. That habit is the actual
lesson here; the specific stack is not.

---

## What it does, in order

The order is deliberate. Several steps look like they could move and cannot.

1. **Works out the project name** from the folder you gave it.
2. **Checks your git identity** before writing a single file. If `user.name` or
   `user.email` is missing it stops and tells you the two commands to run.
3. **Guarantees the branch is `main`.** A repo that arrives on `master` gets
   renamed, history intact.
4. **Writes the files.** Nothing that already exists is touched.
5. **Offers `/grill-me`** before writing your PRD, because a PRD written from
   one sentence of context is fiction.
6. **Runs `/init`** so your `CLAUDE.md` reflects the actual code.
7. **Seeds the decision log** with the choices you actually made.
8. **Makes the first commit.**
9. **Offers to wire remotes and push.** Nothing leaves your machine until you
   pick an option.
10. **Verifies** the tree is clean and tells you the one next thing to do.

Why identity is checked first: every commit is stamped with your name and email
permanently. Getting it wrong is a history rewrite, not a settings change. Git
only complains at commit time, which is thirty-five files too late.

---

## Options

| Flag | What it does |
|---|---|
| *(none)* | Initialize the current directory |
| `<dir>` | Initialize `./<dir>/`, creating it if needed |
| `--minimal` | Git, docs, and README only. No application code |
| `--deploy` | Also write Docker Compose, Caddy config, and a deploy workflow |
| `--no-ci` | Skip the CI workflow |
| `--dry-run` | Show the file list, write nothing |
| `--force` | Continue even if the folder already has commits |
| `--fix-global` | Set this machine's default branch to `main` for future repos |

---

## Things it will not do to you

- **It never overwrites.** Every write is skip-if-exists and every skip is
  reported. Run it against a half-finished repo and it fills the gaps only.
- **The scaffold makes zero network calls.** Nothing is fetched, nothing is
  sent, nothing is pushed until you explicitly choose to in step 9.
- **It never writes your git identity.** It reads it and refuses to run if it
  is missing. Changing it is your call, at the scope you pick, because a global
  `user.email` write re-authors future commits in every repo you own.
- **It warns rather than refuses** when the folder already has commits.
- **Safe to run twice.** Running it again on a finished repo creates nothing
  and commits nothing.

---

## Verifying it works

```bash
bash scripts/selftest.sh
```

Twenty-six assertions against a throwaway directory: a dry run writes nothing,
every expected file appears, the branch is `main` with exactly one commit and a
clean tree, no template placeholders survive, the pre-commit hook genuinely
blocks a `.env` commit, a second run changes nothing, a repo handed over on
`master` comes back on `main` with its history intact, and a machine with no git
identity is refused before a single file is written.

Run it after changing anything in `assets/` or `scripts/`.

---

## When not to use this

- **Cloning an existing project.** Use `git clone`.
- **Adding one missing file** to a working repo. Write the file.
- **A repo whose structure is dictated by a framework CLI** (`create-next-app`,
  `cargo new`). Run that first, then use `--minimal` here to add the docs layer
  on top.

---

## Common problems

| What you see | What it means |
|---|---|
| `git identity is not set` | Set `user.name` and `user.email`, then run again. The skill will not guess |
| `{{PROJECT_NAME}}` left in a file | That file existed before the scaffold ran, so it was skipped. Delete it and re-run |
| The hook blocks a commit you think is clean | Read what it printed. It blocks real env files and live-looking credentials. Look again before reaching for `--no-verify` |
| Branch is not `main` | Git older than 2.28. Check with `git symbolic-ref --short HEAD` |
| Remote `master` survived a rename | Deliberate. The skill never pushes. Follow the three steps it printed, in that order |

---

## Files in this skill

| Path | What it holds |
|---|---|
| `SKILL.md` | The instructions the AI assistant follows. Not written for humans |
| `README.md` | This file |
| `scripts/scaffold.sh` | Does the mechanical work. Offline, idempotent |
| `scripts/selftest.sh` | The 26 assertions |
| `assets/` | Every file template |
| `references/default-stack.md` | The default stack, bundled so the skill depends on nothing outside its own folder |
| `references/file-manifest.md` | Every generated file, with the reason it exists |

---

*Every default here is labeled as a default. Change what does not fit you.*
