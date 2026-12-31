---
name: spl-git-init
description: Initialize a new project repository end to end. Verifies the git commit identity before writing anything, guarantees the default branch is main and never master, lays down the default stack skeleton, writes README, CLAUDE.md project memory, docs/tech-stack.md, docs/DECISIONS.md, docs/GLOSSARY.md, a correct .gitignore, a secrets pre-commit gate, and makes the first commit. Offers /grill-me so the PRD and INTENT are seeded with real answers instead of guesses. Then finds whichever remote-setup skill this machine already has and offers to wire remotes and push. The scaffold itself is offline, idempotent, and never overwrites an existing file. Use when starting a new project, or when an existing repo is missing its scaffolding.
user_invocable: true
version: "2.0"
last_updated: "2026-07-30"
---

# /spl-git-init - New Repository Initializer

Takes a bare directory to a committed, documented, stack-correct repository in
one invocation, then offers to wire remotes and push. The scaffold itself
makes zero network calls. Safe to run twice.

## Arguments

| Argument | Effect |
|----------|--------|
| *(none)* | Initialize the current directory |
| `<dir>` | Initialize `./<dir>/`, creating it if needed. The directory name becomes the project slug |
| `--minimal` | Git, docs, README, and CLAUDE.md only. No application scaffold |
| `--deploy` | Also write `compose.yaml`, `Caddyfile.snippet`, and the deploy workflow |
| `--no-ci` | Skip the CI workflow |
| `--dry-run` | Print the file manifest, write nothing |
| `--force` | Proceed even if the target already has commits |
| `--fix-global` | Also set this machine's `init.defaultBranch` to `main`, when it is unset or `master` |

---

## Workflow

The ordering below is load-bearing. Step 5 must run after step 3 and step 6
must run after step 5. See "Why this order" at the bottom.

### 1. Gather the two facts the templates need

Do not stop and interrogate the user. Derive what you can, ask for nothing
that can be inferred, and use a labeled placeholder for the rest.

| Fact | How to get it |
|---|---|
| Project slug | The target directory name, lowercased and hyphenated |
| Project name | The slug in title case, unless the user gave one |
| Purpose | One sentence from the user's request. If there is genuinely nothing to go on, the template writes a placeholder that says "Replace this" |

### 1b. Verify the commit identity before anything is written

Every commit is stamped with `user.name` and `user.email` permanently. A wrong
one is history to rewrite, not a setting to change, so it gets checked at the
front rather than discovered at the commit.

```bash
git config user.name; git config user.email
git config --global init.defaultBranch
```

`scaffold.sh` refuses to write a single file when either value is empty, and
it prints what to run. It only ever **reads** identity. It writes none, at any
scope, because a global `user.email` write silently re-authors the author line
on every other repo on the machine.

**Present is not the same as correct.** A machine often carries an address
from an old job, a personal account, or a throwaway used once to get past this
same prompt. Every commit from here on inherits it, publicly, forever.

So show what it resolved to and let the user confirm, in one exchange:

```
Your commits will be authored as:
  Sam Rivera <sam@oldjob.example.com>

  a. ⭐ That is correct, keep going.
  b. Wrong address. Fix it globally, for every repo on this machine.
  c. Wrong for this project only. Fix it just here.
```

Three rules that keep this honest:

- **Never invent an address.** Not from a username, not from a domain that
  appears elsewhere in the project, not from a similar-looking one. If it is
  not set and the user has not said it, ask.
- **Never write it silently.** Offer, then do what they picked. A global
  `user.email` write re-authors future commits in every repo they own.
- **A global `CLAUDE.md` that states a canonical identity outranks git.** That
  is a stated fact and git config is just a cache of one. Show the mismatch and
  offer the fix. If no such file exists, whatever git holds is correct by
  default and is not yours to second-guess.

### 1c. main, never master

The default branch is `main` in every repo this skill touches, with no
exceptions and no flag to opt out. It is the industry default now, and
`master` carries a connotation nobody needs to inherit from a scaffold.

`scaffold.sh` enforces it rather than assuming it:

- New repos get `git init -b main`, with a `symbolic-ref` fallback for git
  older than 2.28.
- An existing repo sitting on `master` is renamed. If no commits exist yet,
  HEAD is repointed; if they do, `git branch -m master main` keeps the history.
- If that repo has already **pushed** master, the rename stays local and the
  script prints the three server-side steps rather than touching the network.
  Push `main`, change the server's default branch, *then* delete remote
  `master`. That order matters. Reverse it and the repo is briefly headless.
- `--fix-global` sets the machine's `init.defaultBranch` to `main`, and only
  when it is unset or literally `master`. It is behind a flag because it is
  the one write in the script that outlives the repository. A value that is
  neither is treated as deliberate and left alone.

Offer `--fix-global` when the preflight above shows `init.defaultBranch` unset
or `master`. Skip the offer entirely when it already reads `main`.

### 2. Run the scaffold

```bash
bash <skill-dir>/scripts/scaffold.sh \
  --name "Acme Dashboard" \
  --purpose "Internal dashboard for tracking order status." \
  ./acme-dashboard
```

This does the mechanical work: `git init -b main`, every file from `assets/`
with token substitution, and `core.hooksPath` pointed at `.githooks` so the
secrets gate is live before anything can be committed.

Report the created and skipped counts it prints. Do not re-list every file.

### 3. Confirm the skeleton landed

```bash
git -C ./acme-dashboard status --short
```

You should see the full untracked tree. Nothing is committed yet, on purpose.

### 4. Fill in what the templates left blank

**4a. Offer `/grill-me` first, before writing a single word of it.**

The docs below are only as good as what you actually know. Most invocations
arrive with one sentence of purpose, which is enough to name a directory and
nowhere near enough to write a truthful PRD. Guessing here is worse than
leaving the file blank, because a fabricated PRD reads as decided.

`/grill-me` is a relentless one-question-at-a-time interview that walks the
decision tree and makes the user answer for real. Its output is exactly the
input these five files need.

Offer it, inline, as lettered text:

```
Scaffold is down. Before I write docs/PRD.md and docs/INTENT.md, I only
have one sentence to go on, so most of it would be guesswork.

  a. ⭐ Run /grill-me now. It interviews you until the problem, users,
        non-goals, constraints, and stack deviations are real answers.
        Then I fill all five docs from what you said.
  b. Skip it. I fill in only what this conversation already established
        and leave the rest honestly blank for you to finish later.
```

Two hard rules:

- **You cannot run it.** `/grill-me` is marked `disable-model-invocation`,
  so the user has to type it. Ask, then stop and wait. Do not paraphrase the
  interview yourself and do not proceed as if it ran.
- **Accept `b` without arguing.** An honest blank is a legitimate choice and
  step 4b already handles it correctly.

If the grilling runs, come back here afterward and fill the docs from its
answers, then carry any architectural decision it produced into step 7 as
ADR-0002. An interview that never reaches `docs/` was a conversation, not a
decision record.

**4b. Write the files.**

Open these and replace the placeholder text with what you actually know from
the conversation. This is the judgment half of the skill and it is the half
that makes the repository worth having.

| File | What to fill |
|---|---|
| `README.md` | The Overview paragraph. Everything else is already correct |
| `docs/PRD.md` | Problem, users, goals, and above all the non-goals |
| `docs/INTENT.md` | North star, guiding principles, deliberate constraints |
| `docs/tech-stack.md` | Only if this project deviates. See below |
| `docs/GLOSSARY.md` | Any domain term the user has already used |

Leave a section blank rather than inventing content for it. An honest blank
is a prompt to fill it in. Invented content reads as decided and never gets
revisited.

### 5. Run `/init`

```
/init
```

Claude Code scans the repository and writes or extends `CLAUDE.md` from what
it finds. It runs here, after the skeleton exists, because on an empty
directory it has nothing to read.

### 6. Restore the curated CLAUDE.md block

`/init` may rewrite `CLAUDE.md`. After it finishes, verify these three
sections survived intact and re-apply them from
`assets/common/CLAUDE.md.tmpl` if they did not:

- **Stack** (the table plus the pointer to `docs/tech-stack.md`)
- **Conventions** (the eight numbered rules)
- **Never change** (the load-bearing list)

The curated block is authoritative. Anything `/init` discovered about the
codebase is additive and belongs below it, never in place of it.

### 7. Seed the decision log

`docs/DECISIONS.md` ships with ADR-0001 already written: starting from the
default stack, with its consequences and what would reverse it. If the user
chose a different stack, replace that ADR with one recording what they actually
decided. An ADR describing a choice nobody made is worse than no ADR. If the conversation
produced any other real architectural decision, append it now as ADR-0002.
A decision that lives only in a chat log did not happen.

A `/grill-me` session in step 4a is the most likely source of these. Walk its
answers and write down every one that settled a genuine architectural choice,
including the ones the user rejected and why.

### 8. First commit

```bash
bash <skill-dir>/scripts/scaffold.sh --commit-only ./acme-dashboard
```

Commits everything as `chore: initial commit (spl-git-init scaffold)`.

The scaffold script stops here. It adds no remote and pushes nothing, because
guessing the host is how repositories end up pointed at the wrong server.
Wiring remotes is a separate, deliberate act, and step 9 is where it happens
with the user in the loop.

### 9. Offer to wire remotes and push

A repository that exists on one disk is a repository with no backup. Now that
there is a commit worth pushing, offer to point it at a server. Do not skip
this step and do not perform it silently.

**9a. Find what this machine already knows about remotes.**

Never hardcode a remote URL and never assume a particular skill is installed.
Look first. Two passes, cheapest one first.

Pass 1, match on name. This is almost always enough:

```bash
find ~/.claude/commands ~/.claude/skills -maxdepth 2 -iname '*remote*' \
  \( -name '*.md' -o -type d \) 2>/dev/null | sort -u
```

Pass 2, only if pass 1 came back empty, match on content. Scope it hard or it
drowns in vendored `node_modules` and shipped binaries:

```bash
grep -rliE 'git remote (add|set-url)|remotes.to.add' --include='*.md' \
  --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=test \
  ~/.claude/commands ~/.claude/skills 2>/dev/null | sort -u
```

Either pass returns several files, because remote-setup commands accumulate
aliases and unrelated skills mention `git remote` in passing. Resolve them to
one before showing the user anything:

- Drop anything whose subject is not remote setup. A deploy, clone, or
  bootstrap skill that happens to run `git remote add` somewhere in its
  workflow is not the tool for this step.
- A file whose header says `DEPRECATED`, `alias`, or `forwards to /<name>` is
  not a candidate either. It names its successor. Follow the pointer.
- What survives is the canonical command. Read the file before offering it, so
  the summary you show describes what it actually does rather than what its
  name implies. Some of these push unconditionally the moment they run, and the
  user should know that before choosing.
- If two genuine candidates survive with no alias marker between them, list
  both as lettered options and let the user pick. Do not guess.
- **Finding nothing is a normal outcome, not a failure.** Most machines have no
  such command. Go to option `c` below and ask for a URL.

**9b. Confirm the destination, because a wrong guess is expensive.**

Remote-setup commands hardcode a host and an account or org, and the hardcoded
value is right for whoever wrote the command and nobody else. A repo pointed at
the wrong namespace is a repo the user cannot find and, if the namespace
belongs to someone else, one they should not have pushed to.

State the exact host, namespace, and repo name you are about to use, in one
line, and let the user correct it before anything runs. Pass the repo name
explicitly when it differs from the directory name.

Never reconstruct a URL from memory, from another project, or from a pattern
you have seen before. Either a command on this machine specifies it or the user
tells you.

**9c. Present the choice inline, as lettered text.**

No popups and no question dialogs. Write the options into the reply:

```
Local commit is in. Nothing is backed up yet.

  a. ⭐ Run /<the command you found> acme-dashboard
        origin -> <the exact URL that command will use>
        <any second remote it adds, and where>
        then pushes main to it.
  b. Same, but into a different account or org (tell me which).
  c. Give me a remote URL and I will wire origin to it by hand.
        Works with GitHub, GitLab, Codeberg, a self-hosted forge, anything.
  d. Skip. Stays local only.
```

Fill the angle brackets in from the file you read in 9a. Do not show the user a
placeholder, and do not show a URL you have not verified that command produces.
If discovery found nothing, drop `a` and `b` and offer only `c` and `d`.

Mark the recommended option with a star. Say plainly what gets pushed where,
because a remote list is not something anyone should have to infer from a
command name.

**9d. Execute the answer.**

- **a or b**: invoke the canonical command with the repo name as its argument.
  It handles init checks, remote add or set-url, ssh-agent, and the push.
  Report the remotes it configured and the push result. If the invocation
  itself fails, do not stop and do not hand the work back. You read the file
  in 9a, so wire the remotes inline from the URLs it specifies and push.
- **c**: `git remote add origin <url>` then `git push -u origin main`. Do not
  invent a second remote the user did not ask for.
- **d**: accept it without arguing, and say once that the repo is local only
  so the next session knows.

If discovery in 9a found nothing at all, this machine has no remote-setup
command. Fall back to option c: ask for a URL, wire origin, push. Do not
guess a private server URL from memory on a machine that never had one.

**9e. If the push fails.**

Almost always one of three things. Report which, do not retry blindly:

| Symptom | Cause and fix |
|---|---|
| `repository does not exist` | The repo may need creating on the server first. Create it there, then push again |
| `Permission denied (publickey)` | Key not loaded. `ssh-add -l`, then `ssh-add ~/.ssh/id_ed25519` |
| Hangs, then times out | Wrong host, or a VPN is down. Verify the host resolves before touching the remote config |

### 10. Verify

```bash
git -C ./acme-dashboard log --oneline
git -C ./acme-dashboard status --porcelain    # must print nothing
```

Then report to the user: file count, where the docs live, whether remotes were
wired and pushed, and the single next action (fill in `docs/PRD.md`).

---

## docs/tech-stack.md, and why the stack is a default and not a rule

`references/default-stack.md` is a **default**, not a house standard and not a
recommendation about your situation. It exists so a new project is not blocked
on a week of stack deliberation at the exact moment you know least about the
problem. `docs/tech-stack.md` is this project's copy of it, and editing that
copy is the expected behavior, not an exception.

Say this out loud when you scaffold. The single most common failure here is a
person inheriting SvelteKit and PostgreSQL as if they were requirements, when
their employer standardizes on React, their team already runs MySQL, or their
client mandates a cloud they cannot leave. **Every one of those is a good
reason to change a row.** The default has no authority over their context.

What the file adds, and why it earns its place:

1. A **Changes from the default** table. Layer, what the default said, what
   this project uses, the reason, and a link to the ADR. An empty table means
   the defaults were kept, which is also a decision.
2. A **Rejected for this project** table, empty on purpose, so the same tool
   does not get re-proposed every few months once they *have* weighed one.

Do not seed this file from anything outside the project. Not another repo, not
a stack document elsewhere on the machine, not something from a past session.
The bundled reference is the only source, which is what lets this skill behave
identically on a fresh laptop and a machine that has been in use for years.

Two things to encourage rather than assume, when the conversation gives you
anything to work with: fill the **Changes** table during step 4 instead of
leaving the defaults in place unexamined, and put the reasoning in the ADR
while the reason is still fresh.

---

## What gets created

Marked **(+)** where the file goes beyond what a plain `git init` gives you.
The reasoning for each one is in `references/file-manifest.md`.

```
project/
├── README.md                  name, purpose, stack, run instructions, structure
├── CLAUDE.md                  project memory: stack, conventions, never change
├── CONTRIBUTING.md        (+) branch, commit, and pre-push conventions
├── CHANGELOG.md           (+) Keep a Changelog skeleton
├── LICENSE                (+) MIT [ASSUMPTION]
├── .gitignore                 secrets, deps, build, caches, editors
├── .gitattributes         (+) line ending normalization
├── .editorconfig          (+) 120 cols, LF, matching Biome
├── .env.example           (+) documents every variable, holds no secret
├── .githooks/pre-commit   (+) blocks .env and live-looking credentials
├── docs/
│   ├── PRD.md             (+) what we are building
│   ├── INTENT.md          (+) why, and what we are not optimizing for
│   ├── tech-stack.md          this project's stack plus deviations
│   ├── DECISIONS.md           ADR log, seeded with ADR-0001
│   └── GLOSSARY.md            domain and stack vocabulary
├── .aichats/README.md     (+) session log protocol
├── config/README.md           non-secret runtime config
├── src/
│   ├── app.html, app.css
│   ├── routes/                +layout.svelte, +page.svelte
│   └── lib/server/            auth.ts, db/index.ts, db/schema.ts
├── static/                    SvelteKit serves assets from here, not public/
├── tests/
│   ├── unit/smoke.test.ts (+) one green Vitest test from commit one
│   └── e2e/smoke.spec.ts  (+) one green Playwright test
├── .github/workflows/ci.yml (+) lint, typecheck, test on push
├── package.json, tsconfig.json, biome.json
├── svelte.config.js, vite.config.ts, tailwind.config.js, postcss.config.js
├── drizzle.config.ts, playwright.config.ts
└── compose.yaml, Caddyfile.snippet, .github/workflows/deploy.yml   (--deploy)
```

Not created: `.planning/` and `.taskmaster/`, because planning tools
own those. `.gitignore` carries an explicit comment that `.planning/` is
tracked on purpose and must never be added to it.

---

## Safety

- **Never overwrites.** Every write is skip-if-exists, and every skip is
  reported. Running this against a half-built repository fills the gaps and
  touches nothing else.
- **The scaffold is offline.** `scaffold.sh` makes zero network calls on any
  path, and it never touches remote configuration.
- **Remotes are opt in.** Nothing is pushed until the user picks an option in
  step 9. The scaffold and the first commit never reach a network, so a
  declined push leaves a complete, working local repository.
- **Warns, does not refuse,** when the target already has commits. It
  continues in fill-the-gaps mode.
- **Never writes a git identity.** It reads `user.name` and `user.email` and
  refuses to run when either is missing. Changing them is the user's call, at
  the scope the user picks.
- **Global config is opt in.** The only setting outside the repository is
  `init.defaultBranch`, and only with `--fix-global`, and only when it is
  unset or `master`.

---

## Verification

```bash
bash <skill-dir>/scripts/selftest.sh
```

Twenty-six assertions across ten groups, run against a throwaway directory:
dry run writes nothing, every expected file appears, branch is `main` with
exactly one commit and a clean tree, no template tokens survive, zero em-dash
characters in the generated tree, the pre-commit hook actually blocks a `.env`
commit, a second run creates nothing and commits nothing, and `--minimal`
drops the app scaffold while keeping the docs, a repo handed over on `master`
comes back on `main` with its history intact and no `master` branch left, and a
machine with no git identity is refused before a single file is written.

Run it after any change to `assets/` or `scripts/`.

---

## Why this order

Three orderings look right and are wrong.

**Writing CLAUDE.md before `/init`.** `/init` generates `CLAUDE.md` from
codebase analysis. Run it first against an empty directory and it has nothing
to read; run it after a curated `CLAUDE.md` and it can overwrite the curated
content. Scaffold, then `/init`, then restore the curated block on top.

**Committing before the hooks are wired.** `core.hooksPath` has to be set
before the first `git add`, or the first commit is the one commit the secrets
gate never sees.

**Checking the identity at commit time.** Git only complains about a missing
`user.email` when you commit, which is thirty-five files too late, and an
unset `user.name` used to fall back to the unix account name and stamp that
into `LICENSE`. Both are the same failure. The gate runs before the first
write, so the fix costs one command instead of a history rewrite.

**Renaming master after wiring remotes.** Rename first, while the repo is
still local and the rename is a one-liner. Do it after a push and you are
reconciling a server default branch, a stale `origin/master`, and a broken
upstream instead.

**Linting in the pre-commit hook on a fresh clone.** Dependencies are not
installed yet, so the lint step fails and blocks the initial commit. The hook
therefore runs Biome only when `node_modules/.bin/biome` actually exists. A
hook that blocks the very first commit is a hook people delete.

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `git identity is not set` | `user.name` or `user.email` is empty. Set them at global or repo scope, then re-run. The script will not guess |
| Commits attributed to the wrong address | The identity was wrong before the commit, not after. `git commit --amend --reset-author` fixes the last one only. Check step 1b next time |
| Repo still on `master` after a run | It was on a branch that is neither, or HEAD was detached. Both are left alone on purpose. Check `git symbolic-ref --short HEAD` |
| Remote `master` survived the rename | Deliberate. The script never pushes. Follow the three steps it printed, in that order |
| `missing template: ...` | The skill folder was copied without `assets/`. Copy the whole directory |
| Branch is not `main` | Git older than 2.28. The script falls back to `symbolic-ref`; verify with `git symbolic-ref --short HEAD` |
| Pre-commit hook never fires | `git config core.hooksPath` is unset, or `.githooks/pre-commit` lost its executable bit. Re-run the scaffold |
| `{{PROJECT_NAME}}` still in a file | The file was created before the scaffold ran and was therefore skipped. Delete it and re-run |
| Hook blocks a commit you believe is clean | Read what it printed. It blocks real env files and live-looking credentials. If it fired, look again before reaching for `--no-verify` |

---

## Related

- `references/default-stack.md` - the default stack, bundled inside the skill so
  it depends on nothing outside this folder and behaves the same on every
  machine. A starting point to edit, not a standard to comply with
- `references/file-manifest.md` - every file created, with the reason it earns
  its place
- `/grill-me` - the interview offered in step 4a. User-invoked only, forwards
  to `/grilling`. Use it whenever the docs would otherwise be guesswork
