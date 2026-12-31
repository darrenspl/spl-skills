#!/usr/bin/env bash
#
# scaffold.sh -- mechanical half of the spl-git-init skill.
#
# Creates a new project repository: git init, the default stack skeleton, docs,
# project memory, CI, and the pre-commit secrets gate. Makes zero network
# calls. Never overwrites an existing file. Safe to re-run.
#
# Usage:
#   scaffold.sh [options] [target-dir]
#
# Options:
#   --name "Project Name"     Human readable name  (default: derived from dir)
#   --purpose "One sentence"  What the project is  (default: placeholder)
#   --minimal                 Git + docs + memory only, no application scaffold
#   --deploy                  Also write compose.yaml, Caddyfile, deploy workflow
#   --no-ci                   Skip the CI workflow
#   --dry-run                 Print what would happen, write nothing
#   --force                   Proceed even if the target already has commits
#   --commit                  Stage and make the initial commit when done
#   --commit-only             Skip scaffolding, only stage and commit
#   --fix-global              Also set the machine's init.defaultBranch to main
#                             when it is unset or set to master. Off by default,
#                             because this is the one write that leaves the repo
#   -h, --help                This text
#
# Identity: user.name and user.email must resolve before anything is written.
# This script only ever reads them. It never writes an identity, at any scope,
# because a wrong global user.email silently re-authors every other repo on the
# machine.
#
# Branch: main, always. A repo that arrives on master is renamed. The word
# master is not used for a default branch here.
#
# Exit codes: 0 ok, 1 usage or precondition failure.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ASSETS="$SKILL_DIR/assets"

TARGET="."
PROJECT_NAME=""
PROJECT_PURPOSE=""
MINIMAL=0
DEPLOY=0
WITH_CI=1
DRY_RUN=0
FORCE=0
DO_COMMIT=0
COMMIT_ONLY=0
FIX_GLOBAL=0

CREATED=0
SKIPPED=0
CREATED_LIST=""
SKIPPED_LIST=""

die() { echo "ERROR: $*" >&2; exit 1; }
note() { echo "  $*"; }

usage() {
    grep '^#' "$SCRIPT_DIR/scaffold.sh" | sed -e '1d' -e 's/^#\{1,\} \{0,1\}//'
    exit 0
}

while [ $# -gt 0 ]; do
    case "$1" in
        --name)         PROJECT_NAME="${2:-}"; shift 2 ;;
        --purpose)      PROJECT_PURPOSE="${2:-}"; shift 2 ;;
        --minimal)      MINIMAL=1; shift ;;
        --deploy)       DEPLOY=1; shift ;;
        --no-ci)        WITH_CI=0; shift ;;
        --dry-run)      DRY_RUN=1; shift ;;
        --force)        FORCE=1; shift ;;
        --commit)       DO_COMMIT=1; shift ;;
        --commit-only)  COMMIT_ONLY=1; DO_COMMIT=1; shift ;;
        --fix-global)   FIX_GLOBAL=1; shift ;;
        -h|--help)      usage ;;
        -*)             die "unknown option: $1" ;;
        *)              TARGET="$1"; shift ;;
    esac
done

# ---------------------------------------------------------------------------
# Preflight
# ---------------------------------------------------------------------------
command -v git >/dev/null 2>&1 || die "git is not installed. Everything else depends on it."
[ -d "$ASSETS" ] || die "asset directory not found at $ASSETS"

mkdir -p "$TARGET"
TARGET="$(cd "$TARGET" && pwd)"

SLUG="$(basename "$TARGET" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9-' '-' | sed 's/-\{1,\}/-/g; s/^-//; s/-$//')"
[ -n "$SLUG" ] || die "could not derive a project slug from $TARGET"

if [ -z "$PROJECT_NAME" ]; then
    PROJECT_NAME="$(echo "$SLUG" | tr '-' ' ' | awk '{for(i=1;i<=NF;i++){$i=toupper(substr($i,1,1)) substr($i,2)}; print}')"
fi
if [ -z "$PROJECT_PURPOSE" ]; then
    PROJECT_PURPOSE="<One sentence: what this project does and who it is for. Replace this.>"
fi

YEAR="$(date +%Y)"
TODAY="$(date +%F)"

# ---------------------------------------------------------------------------
# Identity gate. Runs before anything is written, not before the commit.
#
# Git only complains about a missing identity at commit time, which is 35 files
# too late, and an unset user.name used to fall back to the unix account name
# and stamp that into LICENSE. Both failures are the same failure: find out now.
#
# Read only. Resolving from the repo when one exists means a repo-local
# override is respected instead of being reported as the global value.
# ---------------------------------------------------------------------------
git_id() {
    if [ -d "$TARGET/.git" ]; then
        git -C "$TARGET" config "$1" 2>/dev/null || true
    else
        git config "$1" 2>/dev/null || true
    fi
}

GIT_NAME="$(git_id user.name)"
GIT_EMAIL="$(git_id user.email)"

if [ -z "$GIT_NAME" ] || [ -z "$GIT_EMAIL" ]; then
    echo "ERROR: git identity is not set, so the first commit would be unattributable." >&2
    echo "" >&2
    [ -n "$GIT_NAME" ]  || echo "  user.name  is unset" >&2
    [ -n "$GIT_EMAIL" ] || echo "  user.email is unset" >&2
    echo "" >&2
    echo "Set them, then run this again. Use your real name and an address you own:" >&2
    echo "" >&2
    echo "  git config --global user.name  \"Your Name\"" >&2
    echo "  git config --global user.email \"you@example.com\"" >&2
    echo "" >&2
    echo "Scope them to this repo instead with --local, run from inside it." >&2
    exit 1
fi

note "identity: $GIT_NAME <$GIT_EMAIL>"

AUTHOR="$GIT_NAME"

if [ -d "$TARGET/.git" ] && [ "$FORCE" -eq 0 ] && [ "$COMMIT_ONLY" -eq 0 ]; then
    if git -C "$TARGET" rev-parse HEAD >/dev/null 2>&1; then
        echo "NOTE: $TARGET is already a repository with commits."
        echo "      Continuing in fill-the-gaps mode. Nothing existing is overwritten."
    fi
fi

# ---------------------------------------------------------------------------
# Token substitution
# ---------------------------------------------------------------------------
esc() { printf '%s' "$1" | sed 's/[\\&|]/\\&/g'; }

NAME_E="$(esc "$PROJECT_NAME")"
SLUG_E="$(esc "$SLUG")"
PURPOSE_E="$(esc "$PROJECT_PURPOSE")"
AUTHOR_E="$(esc "$AUTHOR")"

# emit <source-relative-to-assets> <dest-relative-to-target>
emit() {
    src="$ASSETS/$1"
    dest="$TARGET/$2"
    [ -f "$src" ] || die "missing template: $src"
    if [ -e "$dest" ]; then
        SKIPPED=$((SKIPPED + 1))
        SKIPPED_LIST="$SKIPPED_LIST  exists  $2"$'\n'
        return 0
    fi
    CREATED=$((CREATED + 1))
    CREATED_LIST="$CREATED_LIST  create  $2"$'\n'
    if [ "$DRY_RUN" -eq 1 ]; then return 0; fi
    mkdir -p "$(dirname "$dest")"
    sed -e "s|{{PROJECT_NAME}}|$NAME_E|g" \
        -e "s|{{PROJECT_SLUG}}|$SLUG_E|g" \
        -e "s|{{PROJECT_PURPOSE}}|$PURPOSE_E|g" \
        -e "s|{{AUTHOR}}|$AUTHOR_E|g" \
        -e "s|{{LICENSE_NAME}}|MIT|g" \
        -e "s|{{YEAR}}|$YEAR|g" \
        -e "s|{{DATE}}|$TODAY|g" \
        "$src" > "$dest"
    if [ -x "$src" ]; then chmod +x "$dest"; fi
    return 0
}

# ---------------------------------------------------------------------------
# 1b. The branch is main. Never master.
#
# main is the industry default and master carries baggage nobody here needs to
# inherit. A repo that arrives on master gets renamed. -b covers the fresh
# case; this covers a repo made by an older git, by another tool, or by a
# machine whose init.defaultBranch was never changed.
# ---------------------------------------------------------------------------
ensure_main() {
    [ "$DRY_RUN" -eq 1 ] && { note "would verify the branch is main"; return 0; }

    cur="$(git -C "$TARGET" symbolic-ref --short HEAD 2>/dev/null || true)"
    [ -n "$cur" ] || { note "branch: HEAD is detached, leaving it alone"; return 0; }
    [ "$cur" = "main" ] && { note "branch: main"; return 0; }

    if [ "$cur" != "master" ]; then
        note "branch: $cur, not master, leaving it alone"
        return 0
    fi

    # Unborn master: no commit exists, so repoint HEAD. Nothing to rename.
    if ! git -C "$TARGET" rev-parse HEAD >/dev/null 2>&1; then
        git -C "$TARGET" symbolic-ref HEAD refs/heads/main
        note "branch: master -> main (no commits yet, repointed HEAD)"
        return 0
    fi

    remote_master="$(git -C "$TARGET" for-each-ref --format='%(refname:short)' \
        'refs/remotes/*/master' 2>/dev/null || true)"

    git -C "$TARGET" branch -m master main
    note "branch: master -> main"

    # A pushed master is not ours to delete and not ours to push over. Say what
    # is left rather than reaching for the network from a scaffold script.
    if [ -n "$remote_master" ]; then
        echo ""
        echo "  NOTE: this repo still has a remote master branch:"
        echo "$remote_master" | sed 's/^/          /'
        echo "        The local rename does not touch the server. Finish it yourself:"
        echo "          git -C $TARGET push -u origin main"
        echo "          change the default branch to main in the server's settings"
        echo "          git -C $TARGET push origin --delete master"
        echo "        Do the middle step before the last one or you orphan the repo."
        echo ""
    fi
}

# ---------------------------------------------------------------------------
# Commit-only path
# ---------------------------------------------------------------------------
do_commit() {
    [ -d "$TARGET/.git" ] || die "$TARGET is not a git repository"
    ensure_main
    if [ "$DRY_RUN" -eq 1 ]; then
        echo "would run: git add -A && git commit -m 'chore: initial commit (spl-git-init scaffold)'"
        return 0
    fi
    git -C "$TARGET" add -A
    if git -C "$TARGET" diff --cached --quiet; then
        echo "Nothing staged. No commit made."
        return 0
    fi
    if git -C "$TARGET" rev-parse HEAD >/dev/null 2>&1; then
        git -C "$TARGET" commit -m "chore: scaffold repository structure (spl-git-init)"
    else
        git -C "$TARGET" commit -m "chore: initial commit (spl-git-init scaffold)"
    fi
}

if [ "$COMMIT_ONLY" -eq 1 ]; then
    do_commit
    exit 0
fi

# ---------------------------------------------------------------------------
# 1. git init
# ---------------------------------------------------------------------------
echo "spl-git-init: $PROJECT_NAME  ($SLUG)"
echo "target: $TARGET"
echo ""

if [ ! -d "$TARGET/.git" ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
        note "would run: git init -b main"
    else
        git -C "$TARGET" init -b main >/dev/null 2>&1 || {
            git -C "$TARGET" init >/dev/null
            git -C "$TARGET" symbolic-ref HEAD refs/heads/main
        }
        note "git init -b main"
    fi
else
    note "git repository already present, leaving it alone"
fi

ensure_main

# The machine-level default, so the next repo starts on main without help.
# Behind a flag: it is the only write in this script that outlives the repo.
if [ "$FIX_GLOBAL" -eq 1 ]; then
    gdb="$(git config --global init.defaultBranch 2>/dev/null || true)"
    if [ "$gdb" = "main" ]; then
        note "global init.defaultBranch: already main"
    elif [ -z "$gdb" ] || [ "$gdb" = "master" ]; then
        if [ "$DRY_RUN" -eq 1 ]; then
            note "would set global init.defaultBranch=main (was '${gdb:-unset}')"
        else
            git config --global init.defaultBranch main
            note "global init.defaultBranch: ${gdb:-unset} -> main"
        fi
    else
        note "global init.defaultBranch is '$gdb', deliberate, leaving it alone"
    fi
fi

# ---------------------------------------------------------------------------
# 2. Common skeleton
# ---------------------------------------------------------------------------
emit common/README.md.tmpl              README.md
emit common/CLAUDE.md.tmpl              CLAUDE.md
emit common/CONTRIBUTING.md.tmpl        CONTRIBUTING.md
emit common/CHANGELOG.md.tmpl           CHANGELOG.md
emit common/LICENSE.tmpl                LICENSE
emit common/dot-gitignore               .gitignore
emit common/dot-gitattributes           .gitattributes
emit common/dot-editorconfig            .editorconfig
emit common/dot-env.example             .env.example
emit common/githooks-pre-commit         .githooks/pre-commit

emit common/docs/PRD.md.tmpl            docs/PRD.md
emit common/docs/INTENT.md.tmpl         docs/INTENT.md
emit common/docs/tech-stack.md.tmpl     docs/tech-stack.md
emit common/docs/DECISIONS.md.tmpl      docs/DECISIONS.md
emit common/docs/GLOSSARY.md.tmpl       docs/GLOSSARY.md

emit common/aichats-README.md           .aichats/README.md
emit common/config-README.md            config/README.md

# ---------------------------------------------------------------------------
# 3. Application scaffold
# ---------------------------------------------------------------------------
if [ "$MINIMAL" -eq 0 ]; then
    emit sveltekit/package.json.tmpl        package.json
    emit sveltekit/tsconfig.json            tsconfig.json
    emit sveltekit/biome.json               biome.json
    emit sveltekit/svelte.config.js         svelte.config.js
    emit sveltekit/vite.config.ts           vite.config.ts
    emit sveltekit/tailwind.config.js       tailwind.config.js
    emit sveltekit/postcss.config.js        postcss.config.js
    emit sveltekit/drizzle.config.ts        drizzle.config.ts
    emit sveltekit/playwright.config.ts     playwright.config.ts

    emit sveltekit/src/app.html             src/app.html
    emit sveltekit/src/app.css              src/app.css
    emit sveltekit/src/routes/+layout.svelte  "src/routes/+layout.svelte"
    emit sveltekit/src/routes/+page.svelte    "src/routes/+page.svelte"
    emit sveltekit/src/lib/server/auth.ts     src/lib/server/auth.ts
    emit sveltekit/src/lib/server/db/index.ts  src/lib/server/db/index.ts
    emit sveltekit/src/lib/server/db/schema.ts src/lib/server/db/schema.ts

    emit sveltekit/tests/unit/smoke.test.ts  tests/unit/smoke.test.ts
    emit sveltekit/tests/e2e/smoke.spec.ts   tests/e2e/smoke.spec.ts
    emit sveltekit/static/robots.txt         static/robots.txt
fi

if [ "$WITH_CI" -eq 1 ] && [ "$MINIMAL" -eq 0 ]; then
    emit sveltekit/ci.yml           .github/workflows/ci.yml
fi

if [ "$DEPLOY" -eq 1 ]; then
    emit deploy/compose.yaml.tmpl           compose.yaml
    emit deploy/Caddyfile.snippet.tmpl      Caddyfile.snippet
    emit deploy/deploy.yml          .github/workflows/deploy.yml
fi

# ---------------------------------------------------------------------------
# 4. Hooks
# ---------------------------------------------------------------------------
if [ "$DRY_RUN" -eq 0 ] && [ -f "$TARGET/.githooks/pre-commit" ]; then
    chmod +x "$TARGET/.githooks/pre-commit"
    git -C "$TARGET" config core.hooksPath .githooks
    note "core.hooksPath set to .githooks (secrets gate is live)"
fi

# ---------------------------------------------------------------------------
# 5. Report
# ---------------------------------------------------------------------------
echo ""
if [ -n "$CREATED_LIST" ]; then printf '%s' "$CREATED_LIST"; fi
if [ -n "$SKIPPED_LIST" ]; then printf '%s' "$SKIPPED_LIST"; fi
echo ""
echo "created: $CREATED   skipped (already existed): $SKIPPED"

if [ "$DRY_RUN" -eq 1 ]; then
    echo ""
    echo "DRY RUN. Nothing was written."
    exit 0
fi

if [ "$DO_COMMIT" -eq 1 ]; then
    echo ""
    do_commit
fi

echo ""
echo "Next: fill in docs/PRD.md, then 'bun install' and 'cp .env.example .env'."
