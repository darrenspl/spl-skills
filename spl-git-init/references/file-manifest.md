# File Manifest - what gets created, and why

Every file `/spl-git-init` writes, with the reason it earns its place. If a
file cannot justify itself here, it should not be in the scaffold.

---

## Requested explicitly

| File | Why |
|---|---|
| `README.md` | Name, purpose, stack table, prerequisites, run instructions, script table, project structure, and links to every doc. The one file a newcomer reads |
| `CLAUDE.md` | Project memory for AI agents. Stack, eight conventions, and a **Never change** list of load-bearing decisions |
| `docs/DECISIONS.md` | Append-only ADR log, seeded with ADR-0001 (adopting the stack) and a blank ADR-0002 template. An architectural decision that lives only in a chat log did not happen |
| `docs/GLOSSARY.md` | Domain terms plus the stack vocabulary a newcomer will hit immediately: runes, pgvector, HNSW, RRF, tsvector, forward_auth, server-only |
| `docs/tech-stack.md` | This project's authoritative stack, with a Deviations table and a Rejected table. Per project because real projects drift from canonical, and undocumented drift is indistinguishable from an accident |
| `.gitignore` | Secrets first, then dependencies, build output, test artifacts, caches, Python, editors, logs. Ends with a DELIBERATELY TRACKED block naming `.planning/`, `docs/`, `.aichats/`, and `CLAUDE.md` |

---

## Added, with justification

### `.env.example`

The stack's first deployment hard rule is that `.env` never enters git. That
rule creates a documentation problem: how does the next person know which
variables the app needs? A committed example file is the answer. It lists
every variable with a safe placeholder and no real value.

### `.githooks/pre-commit`

A rule with no gate is a suggestion. This hook blocks two things: a staged
real `.env` file, and a diff that adds something matching a live credential
pattern (`sk-`, `sk-ant-`, `ghp_`, `AKIA`, a PEM private key header). It runs
Biome only when `node_modules/.bin/biome` actually exists, because a hook that
blocks the very first commit on a fresh clone is a hook people delete.

Installed via `git config core.hooksPath .githooks`, which means it travels
with the repository instead of living in an untracked `.git/hooks/`.

### `.gitattributes`

`* text=auto eol=lf`. Non-optional on Windows 11 plus WSL2, where the same
repository gets checked out by two systems with different line ending
defaults. Without it, every diff becomes a whole-file rewrite and code review
stops working. Also marks binaries and collapses lockfiles in diffs.

### `.editorconfig`

120 character lines, LF, tabs for TypeScript, four spaces for Python, matching
the Biome and Ruff settings the stack specifies. It exists for the editors
that do not read `biome.json`.

### `LICENSE`

A repository with no license is legally "all rights reserved", which is
almost never what the author intends. [ASSUMPTION] MIT, current year, holder
taken from `git config user.name`.

### `CHANGELOG.md`

Keep a Changelog plus SemVer skeleton. Free on day zero. Reconstructing the
history of a year-old project from commit messages is not free.

### `CONTRIBUTING.md`

Branch naming, Conventional Commits with examples, the four checks to run
before pushing, the secrets rule, and when to write an ADR. Short on purpose.
People often get this part wrong, and pointing at a file is cheaper than
repeating yourself.

### `docs/PRD.md` and `docs/INTENT.md`

PRD covers what and for whom, including a non-goals section that keeps the project
from growing sideways. INTENT covers why, plus an explicit "what we are NOT
optimizing for" list that stops well-meaning contributors from optimizing for
the wrong thing.

### `.aichats/README.md`

The session log protocol directory, tracked in git. The reason a decision was
made often survives only here.

### `tests/unit/smoke.test.ts` and `tests/e2e/smoke.spec.ts`

One passing test each. A test directory containing zero tests gets deleted
within a week; a directory with one green test makes CI meaningful from the
first commit, and gives the next test somewhere obvious to go.

### `.github/workflows/ci.yml`

Install, lint, typecheck, unit test on every push and pull request. Default-on
because it needs no infrastructure: the runner is the only prerequisite, and
if there is no runner the workflow simply never fires.

### `config/`

Non-secret runtime configuration that IS committed: feature flag defaults,
seed data, prompt templates, rate limit tables. Its README states the
dividing line. If leaking the file would matter, it belongs in `.env`.

---

## Gated behind `--deploy`

`compose.yaml`, `Caddyfile.snippet`, and `.github/workflows/deploy.yml`.

These are the canonical deployment pattern and they are correct, but each one
references infrastructure that does not exist on day zero: a VPS, a container
registry, a DNS record, a shared proxy network. Writing them by default means
shipping three files that cannot work yet, which trains people to ignore
generated config. They are one flag away when the infrastructure is real.

---

## Deliberately not created

| Not created | Why |
|---|---|
| `.planning/` | Planning tools own it, and an empty one can confuse them. `.gitignore` carries an explicit comment that it is tracked on purpose and must never be added |
| `.taskmaster/` | The TaskMaster CLI owns its own layout, and it changes between versions |
| `SECURITY.md` | Ceremony for a solo or small-team project. The pre-commit hook does the actual security work |
| `CODE_OF_CONDUCT.md` | Same. Meaningful for a public project with outside contributors, noise before that |
| `public/` | SvelteKit serves static assets from `static/`. A `public/` directory would look right and silently do nothing. Called out in the README structure section |
| Git remotes | Guessing a host is how repositories end up pointed at the wrong server. Adding a remote is one deliberate command |

---

## Token substitution

Applied to every copied file, not only the `.tmpl` ones.

| Token | Source |
|---|---|
| `{{PROJECT_SLUG}}` | Target directory name, lowercased and hyphenated |
| `{{PROJECT_NAME}}` | `--name`, or the slug in title case |
| `{{PROJECT_PURPOSE}}` | `--purpose`, or a placeholder that says "Replace this" |
| `{{AUTHOR}}` | `git config user.name`, falling back to the current username |
| `{{YEAR}}` | Current year |
| `{{DATE}}` | Current date, ISO |
| `{{LICENSE_NAME}}` | MIT |

The `.tmpl` suffix only means "strip this suffix on copy". Files without it,
such as `src/routes/+page.svelte`, are substituted too. The selftest asserts
that no `{{TOKEN}}` survives anywhere in the generated tree.
