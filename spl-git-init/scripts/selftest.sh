#!/usr/bin/env bash
#
# selftest.sh -- proves scaffold.sh works before you trust it with a
# real project. Scaffolds into a throwaway directory and asserts the result.
#
# Usage: bash selftest.sh
# Exit 0 if every assertion passes, 1 otherwise.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCAFFOLD="$SCRIPT_DIR/scaffold.sh"

PASS=0
FAIL=0

ok()   { PASS=$((PASS + 1)); echo "  PASS  $1"; }
bad()  { FAIL=$((FAIL + 1)); echo "  FAIL  $1"; }
check() { if [ "$1" -eq 0 ]; then ok "$2"; else bad "$2"; fi; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PROJ="$WORK/demo-app"

echo "spl-git-init selftest"
echo "workdir: $WORK"
echo ""

# ---------------------------------------------------------------------------
# 1. Dry run writes nothing
# ---------------------------------------------------------------------------
echo "1. dry run"
bash "$SCAFFOLD" --dry-run --name "Demo App" "$PROJ" >/dev/null 2>&1
if [ -e "$PROJ/README.md" ]; then bad "dry run wrote files"; else ok "dry run wrote nothing"; fi
rm -rf "$PROJ"

# ---------------------------------------------------------------------------
# 2. Full scaffold
# ---------------------------------------------------------------------------
echo "2. full scaffold"
bash "$SCAFFOLD" --name "Demo App" --purpose "A demo." --deploy --commit "$PROJ" >/dev/null 2>&1
check $? "scaffold exited clean"

EXPECTED="
README.md
CLAUDE.md
CONTRIBUTING.md
CHANGELOG.md
LICENSE
.gitignore
.gitattributes
.editorconfig
.env.example
.githooks/pre-commit
docs/PRD.md
docs/INTENT.md
docs/tech-stack.md
docs/DECISIONS.md
docs/GLOSSARY.md
.aichats/README.md
config/README.md
package.json
tsconfig.json
biome.json
svelte.config.js
vite.config.ts
tailwind.config.js
postcss.config.js
drizzle.config.ts
playwright.config.ts
src/app.html
src/app.css
src/routes/+layout.svelte
src/routes/+page.svelte
src/lib/server/auth.ts
src/lib/server/db/index.ts
src/lib/server/db/schema.ts
tests/unit/smoke.test.ts
tests/e2e/smoke.spec.ts
static/robots.txt
.github/workflows/ci.yml
compose.yaml
Caddyfile.snippet
.github/workflows/deploy.yml
"
MISSING=""
for f in $EXPECTED; do
    if [ ! -f "$PROJ/$f" ]; then MISSING="$MISSING $f"; fi
done
if [ -z "$MISSING" ]; then ok "all expected files present"; else bad "missing:$MISSING"; fi

# ---------------------------------------------------------------------------
# 3. Git state
# ---------------------------------------------------------------------------
echo "3. git state"
BRANCH="$(git -C "$PROJ" symbolic-ref --short HEAD 2>/dev/null)"
if [ "$BRANCH" = "main" ]; then ok "default branch is main"; else bad "default branch is '$BRANCH'"; fi

COMMITS="$(git -C "$PROJ" rev-list --count HEAD 2>/dev/null || echo 0)"
if [ "$COMMITS" = "1" ]; then ok "exactly one commit"; else bad "commit count is $COMMITS"; fi

DIRT="$(git -C "$PROJ" status --porcelain)"
if [ -z "$DIRT" ]; then ok "working tree clean"; else bad "working tree dirty: $DIRT"; fi

HOOKS="$(git -C "$PROJ" config core.hooksPath || true)"
if [ "$HOOKS" = ".githooks" ]; then ok "hooks path wired"; else bad "hooks path is '$HOOKS'"; fi

# ---------------------------------------------------------------------------
# 4. Token substitution left no placeholders
# ---------------------------------------------------------------------------
echo "4. templating"
LEFTOVER="$(grep -rl '{{[A-Z_]\{1,\}}}' "$PROJ" --exclude-dir=.git 2>/dev/null || true)"
if [ -z "$LEFTOVER" ]; then ok "no unsubstituted tokens"; else bad "tokens left in: $LEFTOVER"; fi

if grep -q "Demo App" "$PROJ/README.md"; then ok "project name substituted"; else bad "project name missing"; fi
if grep -q "demo-app" "$PROJ/docs/tech-stack.md"; then ok "slug reached tech-stack.md"; else bad "slug missing from tech-stack.md"; fi

# ---------------------------------------------------------------------------
# 5. House style: no em-dash anywhere in the generated tree
# ---------------------------------------------------------------------------
echo "5. house style"
EMDASH="$(printf '\xe2\x80\x94')"
HITS="$(grep -rl "$EMDASH" "$PROJ" --exclude-dir=.git 2>/dev/null || true)"
if [ -z "$HITS" ]; then ok "zero em-dash characters"; else bad "em-dash in: $HITS"; fi

# ---------------------------------------------------------------------------
# 6. Secrets gate actually blocks
# ---------------------------------------------------------------------------
echo "6. secrets gate"
printf 'SECRET=live\n' > "$PROJ/.env"
git -C "$PROJ" add -f .env >/dev/null 2>&1
if git -C "$PROJ" commit -m "test: should be blocked" >/dev/null 2>&1; then
    bad "pre-commit hook allowed a .env commit"
    git -C "$PROJ" reset --hard HEAD~1 >/dev/null 2>&1
else
    ok "pre-commit hook blocked the .env commit"
fi
git -C "$PROJ" reset >/dev/null 2>&1
rm -f "$PROJ/.env"

if git -C "$PROJ" check-ignore -q .env; then ok ".env is gitignored"; else bad ".env is not gitignored"; fi

# ---------------------------------------------------------------------------
# 7. Idempotency
# ---------------------------------------------------------------------------
echo "7. idempotency"
BEFORE="$(find "$PROJ" -path "$PROJ/.git" -prune -o -type f -print | sort)"
bash "$SCAFFOLD" --name "Demo App" --deploy "$PROJ" >/dev/null 2>&1
AFTER="$(find "$PROJ" -path "$PROJ/.git" -prune -o -type f -print | sort)"
if [ "$BEFORE" = "$AFTER" ]; then ok "re-run created no new files"; else bad "re-run changed the tree"; fi

RECOMMITS="$(git -C "$PROJ" rev-list --count HEAD)"
if [ "$RECOMMITS" = "1" ]; then ok "re-run made no new commit"; else bad "commit count now $RECOMMITS"; fi

if git -C "$PROJ" status --porcelain | grep -q .; then bad "re-run dirtied the tree"; else ok "re-run left the tree clean"; fi

# ---------------------------------------------------------------------------
# 8. Minimal mode
# ---------------------------------------------------------------------------
echo "8. minimal mode"
MIN="$WORK/tiny-thing"
bash "$SCAFFOLD" --minimal --commit "$MIN" >/dev/null 2>&1
if [ -f "$MIN/docs/tech-stack.md" ]; then ok "minimal keeps docs/tech-stack.md"; else bad "minimal dropped tech-stack.md"; fi
if [ -f "$MIN/package.json" ]; then bad "minimal wrote an app scaffold"; else ok "minimal skipped the app scaffold"; fi
if [ -f "$MIN/CLAUDE.md" ]; then ok "minimal keeps CLAUDE.md"; else bad "minimal dropped CLAUDE.md"; fi

# ---------------------------------------------------------------------------
# 9. master is renamed to main, on both the unborn and the committed path
# ---------------------------------------------------------------------------
echo "9. master becomes main"

UNBORN="$WORK/legacy-unborn"
mkdir -p "$UNBORN"
git -C "$UNBORN" init -b master >/dev/null 2>&1 || git -C "$UNBORN" init >/dev/null 2>&1
git -C "$UNBORN" symbolic-ref HEAD refs/heads/master
bash "$SCAFFOLD" --minimal --commit "$UNBORN" >/dev/null 2>&1
B="$(git -C "$UNBORN" symbolic-ref --short HEAD 2>/dev/null || echo none)"
if [ "$B" = "main" ]; then ok "unborn master renamed to main"; else bad "unborn master left on '$B'"; fi

BORN="$WORK/legacy-born"
mkdir -p "$BORN"
git -C "$BORN" init -b master >/dev/null 2>&1 || git -C "$BORN" init >/dev/null 2>&1
git -C "$BORN" symbolic-ref HEAD refs/heads/master
echo legacy > "$BORN/old.txt"
git -C "$BORN" add -A >/dev/null 2>&1
git -C "$BORN" commit -m "pre-existing" >/dev/null 2>&1
bash "$SCAFFOLD" --minimal --commit "$BORN" >/dev/null 2>&1
B="$(git -C "$BORN" symbolic-ref --short HEAD 2>/dev/null || echo none)"
if [ "$B" = "main" ]; then ok "committed master renamed to main"; else bad "committed master left on '$B'"; fi
if git -C "$BORN" show-ref --verify --quiet refs/heads/master; then
    bad "master branch still exists after rename"
else
    ok "master branch is gone after rename"
fi
if git -C "$BORN" log --oneline | grep -q "pre-existing"; then
    ok "rename preserved existing history"
else
    bad "rename lost existing history"
fi

# ---------------------------------------------------------------------------
# 10. Identity gate refuses to scaffold without user.name and user.email
# ---------------------------------------------------------------------------
echo "10. identity gate"
NOID="$WORK/no-identity"
OUT="$(GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null \
       GIT_AUTHOR_NAME= GIT_AUTHOR_EMAIL= \
       bash "$SCAFFOLD" --minimal "$NOID" 2>&1)" && RC=0 || RC=$?
if [ "${RC:-0}" -ne 0 ]; then ok "missing identity exits non-zero"; else bad "missing identity was allowed"; fi
if echo "$OUT" | grep -q "git identity is not set"; then
    ok "missing identity explains itself"
else
    bad "missing identity gave no usable message"
fi
if [ -f "$NOID/README.md" ]; then bad "identity gate ran after writing files"; else ok "identity gate blocked before any write"; fi

# ---------------------------------------------------------------------------
echo ""
echo "passed: $PASS   failed: $FAIL"
if [ "$FAIL" -ne 0 ]; then exit 1; fi
echo "selftest OK"
