#!/usr/bin/env bash
# git_sync_engine.sh - the spl-git-sync engine.
#
# Usage:
#   git_sync_engine.sh [--self-only] [--dry-run] [ROOT] [JOBS]
#   git_sync_engine.sh --selftest
#   git_sync_engine.sh --worker <repo>      (internal, used by xargs)
#   git_sync_engine.sh --classify <remote>  (internal: push | pull-only | public | skip)
#   git_sync_engine.sh --submodule <path>   (internal, run inside a dirty submodule)
#
# Syncs the repo at ROOT (if ROOT is inside one) AND every standalone repo
# beneath it. Children run first, parents last. Never lets a parent repo
# swallow a nested standalone repo as a phantom gitlink.
#
# Result line (one per repo, appended to $RESULTS, printed at the end):
#   <repo>|<STATUS>|<detail>|PROVEN:<r>=<a>/<b>@<sha> ...|UNPROVEN:<r>=<reason> ...
# STATUS: OK | SKIP | ISSUE | ERROR | NEEDS-AGENT
# Exit 0 only when no repo is ISSUE / ERROR / NEEDS-AGENT.
#
# Optional settings (environment). Lists hold host names or globs, split by
# spaces or commas, matched against the host in each fetch and push URL:
#   GIT_SYNC_SKIP_HOSTS  hosts never contacted at all, e.g. "*.internal.example.com"
#   GIT_SYNC_PUSH_HOSTS  public hosts you allow pushes to, e.g. "github.com"
#   NET_TIMEOUT          seconds per network call (300)
#   MAX_BLOB_BYTES       refuse to commit a larger file (52428800)
#   MAX_LONE_DELETIONS   refuse a commit of only deletions above this count (50)

set -u

# ---------------------------------------------------------------- hardening
export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=true SSH_ASKPASS=true \
       SSH_ASKPASS_REQUIRE=never GIT_PAGER=cat PAGER=cat GIT_OPTIONAL_LOCKS=0
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o PreferredAuthentications=publickey -o ConnectTimeout=8 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o StrictHostKeyChecking=accept-new -o ControlMaster=no -o ControlPath=none}"
export NET_TIMEOUT="${NET_TIMEOUT:-300}"
export MAX_BLOB_BYTES="${MAX_BLOB_BYTES:-52428800}"   # 50MB
export MAX_LONE_DELETIONS="${MAX_LONE_DELETIONS:-50}"
export GIT_SYNC_SKIP_HOSTS="${GIT_SYNC_SKIP_HOSTS:-}"
export GIT_SYNC_PUSH_HOSTS="${GIT_SYNC_PUSH_HOSTS:-}"

if command -v timeout >/dev/null 2>&1; then
  TO="timeout -k 5 $NET_TIMEOUT"
else
  TO=""
fi
export TO

# shellcheck disable=SC2086   # $TO is an intentional command prefix
gnet() { $TO git "$@"; }

# Prune stale tracking refs, but never touch a local tag or branch: name the refs here and
# ignore the remote's own refspec, which could force them over refs/tags or refs/heads.
fetch_remote() {
  gnet fetch --prune --no-prune-tags --refmap= --quiet "$1" "+refs/heads/*:refs/remotes/$1/*" 2>/dev/null \
    && { gnet fetch --no-prune --no-prune-tags --refmap= --quiet "$1" 'refs/tags/*:refs/tags/*' 2>/dev/null || true; }
}

warn() { printf 'WARN: %s\n' "$*" >&2; }

# A fork's "upstream" (the repo it was forked from) is pull-only: merge from it, never push to it.
# Same for any remote whose push address was turned off (DISABLED..., no_push).
is_pull_only() {
  [ "$1" = upstream ] && return 0
  case "$(git remote get-url --push "$1" 2>/dev/null)" in DISABLE*|no_push*|no-push*) return 0 ;; esac
  return 1
}

# Public hosts are never pushed to unless GIT_SYNC_PUSH_HOSTS names them.
is_public_url() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
    *github.com*|*gitlab.com*|*bitbucket.org*|*codeberg.org*) return 0 ;;
  esac
  return 1
}

url_host() { # lower-case host of a git URL, empty for a local path
  local u="$1" h=""
  case "$u" in
    *://*) h="${u#*://}"; h="${h%%/*}"; h="${h##*@}"
           case "$h" in \[*) h="${h#\[}"; h="${h%%\]*}" ;; *) h="${h%%:*}" ;; esac ;;
    /*|./*|../*) ;;
    *:*)   h="${u%%:*}"; h="${h##*@}"
           case "$h" in */*) h="" ;; esac ;;
  esac
  printf '%s' "$h" | tr '[:upper:]' '[:lower:]'
}

# The real host behind an SSH address: an alias in the SSH config can point at a
# public host. ssh -G only reads the config. Empty: not SSH. "?": could not tell.
ssh_real_host() {
  local u="$1" host="$2" login port="" out
  [ -n "$host" ] || return 0
  case "$u" in
    ssh://*|git+ssh://*|ssh+git://*)
      login="${u#*://}"; login="${login%%/*}"
      port="$(printf '%s' "$login" | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p')" ;;
    *://*) return 0 ;;
    *) login="${u%%:*}" ;;
  esac
  case "$login" in *@*) login="${login%@*}@$host" ;; *) login="$host" ;; esac
  case "$login" in -*) printf '?'; return ;; esac
  out="$(sh -c "$GIT_SSH_COMMAND -G \"\$@\"" ssh ${port:+-p "$port"} "$login" 2>/dev/null </dev/null \
    | sed -n 's/^hostname //p' | head -n1 | tr '[:upper:]' '[:lower:]')"
  printf '%s' "${out:-?}"
}

host_in_list() { # host_in_list <host> <list of names or globs>
  local p pats
  [ -n "$1" ] || return 1
  # read -a, not an unquoted loop: a pattern must never expand to file names
  read -r -a pats <<< "$(printf '%s' "$2" | tr ',\n' '  ' | tr '[:upper:]' '[:lower:]')"
  for p in ${pats[@]+"${pats[@]}"}; do
    # shellcheck disable=SC2254  # the pattern is meant to glob
    case "$1" in $p) return 0 ;; esac
  done
  return 1
}

# The one place that decides what may happen to a remote. Every fetch AND push URL
# is checked, so a push URL cannot hide behind an allowed fetch URL.
#   skip: never contacted   pull-only, public: fetched, never pushed   push: both
remote_class() {
  local u host real seen=0 public=0
  while IFS= read -r u; do
    seen=1
    host="$(url_host "$u")"
    real="$(ssh_real_host "$u" "$host")"
    if host_in_list "$host" "$GIT_SYNC_SKIP_HOSTS" || host_in_list "$real" "$GIT_SYNC_SKIP_HOSTS"; then
      echo skip; return
    fi
    if is_public_url "$u" || is_public_url "$real" || [ "$real" = '?' ]; then
      host_in_list "$host" "$GIT_SYNC_PUSH_HOSTS" || host_in_list "$real" "$GIT_SYNC_PUSH_HOSTS" || public=1
    fi
  done < <({ git remote get-url --all "$1"; git remote get-url --push --all "$1"; } 2>/dev/null)
  if is_pull_only "$1"; then echo pull-only
  elif [ "$public" = 1 ] || [ "$seen" = 0 ]; then echo public   # no readable URL: never push
  else echo push; fi
}

# A directory is a real submodule only when a superproject declares its path
# in .gitmodules. Superproject alone is not enough: a phantom gitlink also
# reports a superproject. Filesystem type of .git proves nothing.
owned_by_superproject() {
  local d="$1" sup rel
  sup="$(git -C "$d" rev-parse --show-superproject-working-tree 2>/dev/null)" || return 1
  [ -n "$sup" ] || return 1
  rel="${d#"$sup"/}"
  git config -f "$sup/.gitmodules" --get-regexp '^submodule\..*\.path$' 2>/dev/null \
    | cut -d' ' -f2- | grep -qxF "$rel"
}

declared_submodule_paths() {
  [ -f .gitmodules ] || return 0
  git config -f .gitmodules --get-regexp '^submodule\..*\.path$' 2>/dev/null | cut -d' ' -f2-
}

primary_of() { # primary_of <newline list of remotes>
  local p
  if printf '%s\n' "$1" | grep -x origin >/dev/null; then echo origin; return; fi
  p="$(printf '%s\n' "$1" | grep -vx upstream | head -n1)"
  echo "${p:-upstream}"
}

# -u only for the primary, and only when the branch tracks nothing yet.
track_flag() { # track_flag <remote> <branch> <primary>
  if [ "$1" = "$3" ] && [ -z "$(git config "branch.$2.remote")" ]; then echo -u; fi
}

# True when every push address that differs from the fetch address holds HEAD.
push_side_current() { # push_side_current <remote> <branch>
  local u fetch head
  fetch="$(git remote get-url "$1")"; head="$(git rev-parse HEAD)"
  while IFS= read -r u; do
    [ "$u" = "$fetch" ] && continue
    [ "$(gnet ls-remote "$u" "refs/heads/$2" 2>/dev/null </dev/null | awk -v r="refs/heads/$2" '$2==r{print $1}')" = "$head" ] || return 1
  done < <(git remote get-url --push --all "$1")
}

# Why the repo in the current directory must not be checkpointed. Empty: go ahead.
blocked() {
  local f g
  g="$(git rev-parse --git-dir)"
  for f in rebase-merge rebase-apply MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG; do
    if [ -e "$g/$f" ]; then echo "operation in progress ($f)"; return; fi
  done
  if [ -n "$(git ls-files --unmerged)" ]; then echo "unmerged paths in index, refusing to checkpoint"; return; fi
  if git status --porcelain --untracked-files=no --ignore-submodules=dirty | grep -E '^[MADRCT][MADRCT]' >/dev/null; then
    echo "partly staged: a file is staged and changed again since, commit or unstage it first"
  fi
}

# Commit everything in the current repo. On refusal: sets $why, puts the index back
# as it was, returns 1. Adds to the caller's $did.
checkpoint() { # checkpoint <label for warnings>
  local declared nested rel idx bak had=0 tot dels big links
  local excl=()
  declared="$(declared_submodule_paths)"
  nested="$(find . -mindepth 2 -name .git -prune -print 2>/dev/null \
      | sed 's|^\./||; s|/\.git$||')"
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    printf '%s\n' "$declared" | grep -qxF "$rel" && continue
    # already gitignored: git leaves it alone, and naming it makes git add fail
    git check-ignore -q -- "$rel" && continue
    excl+=(":(exclude,literal)$rel")
    warn "$1: nested standalone repo '$rel' is NOT a submodule. Excluded from the parent commit so it is never staged as a phantom gitlink. Decide: gitignore it, or register a real submodule."
  done <<EOF
$nested
EOF
  [ "${#excl[@]}" -gt 0 ] && did="${did}nested-excluded(${#excl[@]}) "
  if [ "$DRY_RUN" = 1 ]; then
    [ -n "$(git status --porcelain)" ] && did="${did}would-commit "
    return 0
  fi

  idx="$(git rev-parse --git-path index)"
  bak="$(mktemp "${RESULTS%/*}/index.XXXXXX")" || { why="cannot back up the index, nothing done"; return 1; }
  if [ -e "$idx" ]; then
    had=1
    cp -p "$idx" "$bak" || { why="cannot back up the index, nothing done"; return 1; }
  fi
  refuse() { # refuse <reason>
    why="$1"
    # someone else holds the index: leave it to them
    if [ -e "$idx.lock" ]; then why="$why (index is locked, not restored)"; return 1; fi
    if [ "$had" = 0 ]; then rm -f "$idx"
    elif ! { cp -p "$bak" "$idx.git-sync" && mv -f "$idx.git-sync" "$idx"; }; then
      why="$why (could not restore the index)"
    fi
    return 1
  }

  git add -A -- . ${excl[@]+"${excl[@]}"} 2>/dev/null \
    || { refuse "git add failed, nothing committed or pushed (run git add -A by hand to see why)"; return 1; }
  links="$(git -c core.quotePath=false diff --cached --raw --no-renames | awk '$2=="160000"' | cut -f2- \
         | while IFS= read -r rel; do printf '%s\n' "$declared" | grep -qxF "$rel" || printf '%s ' "$rel"; done)"
  [ -z "$links" ] || { refuse "refused: nested repo staged but not in .gitmodules: $links"; return 1; }
  tot="$(git diff --cached --numstat | wc -l)"
  dels="$(git diff --cached --numstat --diff-filter=D | wc -l)"
  if [ "$dels" -gt "$MAX_LONE_DELETIONS" ] && [ "$dels" -eq "$tot" ]; then
    refuse "refused: checkpoint would be $dels deletions and nothing else (unmounted path?)"; return 1
  fi
  big="$(git diff --cached --name-only -z --diff-filter=AM \
         | while IFS= read -r -d '' f; do
             [ -f "$f" ] && [ "$(wc -c <"$f")" -gt "$MAX_BLOB_BYTES" ] && printf '%s ' "$f"
           done)"
  [ -z "$big" ] || { refuse "refused: oversized files staged: $big (gitignore them or use LFS)"; return 1; }
  git diff --cached --quiet && return 0
  git commit -q -m "sync: checkpoint $DATE" >/dev/null 2>&1 \
    || { refuse "commit failed, nothing pushed (hook, signing, or missing user.name / user.email?)"; return 1; }
  did="${did}committed "
}

# Runs inside one submodule. A SUBMODULE-BLOCKED line stops the parent.
sync_submodule() { # sync_submodule <path>
  local why did="" b r cls primary any=""
  why="$(blocked)"
  [ -z "$why" ] || { echo "SUBMODULE-BLOCKED $1 $why"; return; }
  [ -n "$(git status --porcelain)" ] || return
  b="$(git branch --show-current)"
  [ -n "$b" ] || { echo "SUBMODULE-BLOCKED $1 changes on a detached HEAD"; return; }
  if [ "$DRY_RUN" = 1 ]; then echo "SUBMODULE-NOTE $1 would-commit"; return; fi
  checkpoint "$1" || { echo "SUBMODULE-BLOCKED $1 $why"; return; }
  [ -z "$(git status --porcelain --untracked-files=no)" ] \
    || { echo "SUBMODULE-BLOCKED $1 still has changes (in a submodule of its own?)"; return; }
  primary="$(primary_of "$(git remote)")"
  for r in $(git remote); do
    cls="$(remote_class "$r")"
    if [ "$cls" != push ]; then echo "SUBMODULE-SKIP $1 $r $cls"; continue; fi
    # shellcheck disable=SC2046  # empty or -u
    if gnet push --recurse-submodules=check -q $(track_flag "$r" "$b" "$primary") "$r" "refs/heads/$b:refs/heads/$b" 2>/dev/null; then any=1
    else echo "SUBMODULE-FAIL $1 $r"; fi
  done
  [ -n "$any" ] || echo "SUBMODULE-BLOCKED $1 work reached no remote"
}

# ---------------------------------------------------------------- per repo
sync_one() {
  local repo="$1"
  local proven="" unproven="" did="" why="" branch remotes primary
  local reachable="" unreach="" r rc
  local pushed="" failed="" pubskip="" pullonly="" otherb=""

  emit() { printf '%s|%s|%s|PROVEN:%s|UNPROVEN:%s\n' \
      "$repo" "$1" "$2" "${proven:-none}" "${unproven:-none}" >> "$RESULTS"; }

  cd "$repo" 2>/dev/null || { emit ERROR "cd failed"; return; }
  git rev-parse --git-dir >/dev/null 2>&1 || { emit ERROR "not a git repo"; return; }

  # Any operation mid-flight is a judgment call, never a checkpoint. A partly staged
  # file is the user's call: git add -A would overwrite the staged version.
  why="$(blocked)"
  case "$why" in
    "") ;;
    partly*) emit ISSUE "$why"; return ;;
    *) emit NEEDS-AGENT "$why"; return ;;
  esac
  git rev-parse -q --verify HEAD >/dev/null || { emit SKIP "empty repo (no commits)"; return; }
  branch="$(git branch --show-current)"
  [ -n "$branch" ] || { emit SKIP "detached HEAD (nothing committed, nothing pushed)"; return; }
  remotes="$(git remote)"
  [ -n "$remotes" ] || { emit ISSUE "no remotes configured (add one, then run again)"; return; }

  local kept="" skipped=""
  for r in $remotes; do
    if [ "$(remote_class "$r")" = skip ]; then skipped="$skipped$r "; continue; fi
    kept="$kept$r"$'\n'
  done
  remotes="${kept%$'\n'}"  # stay newline-delimited like `git remote`: primary selection is line-based
  [ -n "$remotes" ] || { emit ISSUE "every remote is on a skipped host (GIT_SYNC_SKIP_HOSTS), nothing synced: $skipped"; return; }

  # 1) Fetch per remote so failure is attributable. Never --all.
  for r in $remotes; do
    if fetch_remote "$r"; then
      reachable="$reachable$r "
    else
      rc=$?
      unreach="$unreach$r "
      if [ "$rc" -eq 124 ]; then unproven="$unproven$r=UNREACHABLE(timeout) "
      else unproven="$unproven$r=UNREACHABLE(rc$rc) "; fi
    fi
  done
  [ -n "$reachable" ] || { emit ISSUE "no remote reachable"; return; }

  # 2) Dirty submodules commit and push first, so the parent records a
  #    gitlink that actually exists on a server.
  if [ -f .gitmodules ]; then
    local subout subrc
    # shellcheck disable=SC2016  # expansions are for the inner foreach shell
    subout="$(git submodule foreach --quiet 'bash "$SCRIPT" --submodule "$sm_path"' 2>&1)"; subrc=$?
    # Pushing the parent now could record a gitlink nobody else can fetch, or report
    # OK over work still sitting in the submodule.
    if [ "$subrc" -ne 0 ] || printf '%s' "$subout" | grep SUBMODULE-BLOCKED >/dev/null; then
      emit ISSUE "submodule not synced, parent left alone: $(printf '%s' "$subout" | tr '|\n' '/;')"; return
    fi
    if [ -n "$subout" ]; then
      warn "$repo submodules: $(printf '%s' "$subout" | tr '\n' ';')"
      did="${did}submodule-notes "
    fi
  fi

  # 3) Commit local work BEFORE merging, so a later conflict cannot strand it.
  checkpoint "$repo" || { emit ISSUE "$why"; return; }

  # 4) Merge incoming. Fast-forward from ANY remote is always safe.
  #    Real divergence is a judgment call, never an automatic merge on a secondary.
  primary="$(primary_of "$remotes")"

  local order behind ahead
  order="$primary $(printf '%s\n' "$remotes" | grep -vx "$primary" | tr '\n' ' ')"
  for r in $order; do
    [ -n "$r" ] || continue
    case " $unreach " in *" $r "*) continue ;; esac
    git rev-parse -q --verify "$r/$branch" >/dev/null || continue
    behind="$(git rev-list --count "HEAD..$r/$branch")"
    [ "$behind" -eq 0 ] && continue
    ahead="$(git rev-list --count "$r/$branch..HEAD")"
    if [ "$DRY_RUN" = 1 ]; then did="${did}would-merge($r:$behind) "; continue; fi
    if [ "$ahead" -eq 0 ]; then
      if git merge --ff-only -q "$r/$branch" >/dev/null 2>&1; then
        did="${did}ff($r) "
      else
        emit NEEDS-AGENT "fast-forward from $r/$branch failed (dirty worktree?)"; return
      fi
    elif [ "$r" = "$primary" ] || is_pull_only "$r"; then
      # merge, never pull: no pull.rebase config can redirect this
      if git -c merge.autoStash=false merge --no-edit -q "$r/$branch" >/dev/null 2>&1; then
        did="${did}merged($r) "
      else
        git merge --abort >/dev/null 2>&1 || git rebase --abort >/dev/null 2>&1 || true
        emit NEEDS-AGENT "merge conflict with $r/$branch"; return
      fi
    else
      emit NEEDS-AGENT "DIVERGED from secondary $r: $behind commit(s) exist ONLY on $r, $ahead only local. Not merged, not pushed."
      return
    fi
  done

  # 5) Push. Public remotes are declined on purpose, which is not a failure.
  local err
  for r in $remotes; do
    case " $unreach " in *" $r "*) continue ;; esac
    case "$(remote_class "$r")" in
      push) ;;
      pull-only) pullonly="$pullonly$r "; continue ;;
      *) pubskip="$pubskip$r "; continue ;;
    esac
    if git rev-parse -q --verify "$r/$branch" >/dev/null; then
      ahead="$(git rev-list --count "$r/$branch..HEAD")"
      [ "$ahead" -eq 0 ] && push_side_current "$r" "$branch" && continue
      if [ "$DRY_RUN" = 1 ]; then did="${did}would-push($r:$ahead) "; continue; fi
    elif [ "$DRY_RUN" = 1 ]; then did="${did}would-push-new($r) "; continue
    fi
    # shellcheck disable=SC2046  # empty or -u
    err="$(gnet push --recurse-submodules=check --follow-tags -q $(track_flag "$r" "$branch" "$primary") "$r" "refs/heads/$branch:refs/heads/$branch" 2>&1 >/dev/null)"; rc=$?
    if [ "$rc" -eq 0 ]; then
      pushed="$pushed$r "
    elif printf '%s' "$err" | grep -qiE 'non-fast-forward|fetch first'; then
      emit NEEDS-AGENT "push REJECTED non-fast-forward by $r: commits exist only on $r, merge required"
      return
    elif [ "$rc" -eq 124 ]; then
      failed="$failed$r(timeout) "
    else
      failed="$failed$r($(printf '%s' "$err" | head -1 | cut -c1-60)) "
    fi
  done
  [ -n "$pushed" ] && did="${did}pushed:${pushed}"
  [ -n "$pubskip" ] && did="${did}public-declined:${pubskip}"
  [ -n "$pullonly" ] && did="${did}pull-only-not-pushed:${pullonly}"
  [ -n "$skipped" ] && did="${did}skipped-host:${skipped}"

  # 6) Proof. A remote is Synced only with a successful fetch this run and 0/0.
  for r in $remotes; do
    case " $unreach " in *" $r "*) continue ;; esac      # already UNPROVEN
    case " $pubskip " in *" $r "*) unproven="$unproven$r=PUBLIC-DECLINED "; continue ;; esac
    case " $pullonly " in *" $r "*) proven="$proven$r=PULL-ONLY "; continue ;; esac
    case " $pushed " in
      *" $r "*)
        fetch_remote "$r" \
          || { unproven="$unproven$r=UNPROVEN(refetch-failed) "; continue; } ;;
    esac
    if ! git rev-parse -q --verify "$r/$branch" >/dev/null; then
      unproven="$unproven$r=NO-BRANCH "; continue
    fi
    ahead="$(git rev-list --count "$r/$branch..HEAD")"
    behind="$(git rev-list --count "HEAD..$r/$branch")"
    if [ "$ahead" -eq 0 ] && [ "$behind" -eq 0 ] && ! push_side_current "$r" "$branch"; then
      unproven="$unproven$r=PUSH-ADDRESS-DIFFERS "
    elif [ "$ahead" -eq 0 ] && [ "$behind" -eq 0 ]; then
      proven="$proven$r=0/0@$(git rev-parse --short "$r/$branch") "
    else
      unproven="$unproven$r=$ahead/$behind "
    fi
  done

  # 7) Only the checked-out branch is synced. Name any branch, this one included,
  #    with commits that are on no remote, or they vanish.
  local b2 n
  for b2 in $(git for-each-ref --format='%(refname:short)' refs/heads/); do
    n="$(git rev-list --count "$b2" --not --remotes 2>/dev/null || echo 0)"
    [ "$n" -gt 0 ] && otherb="$otherb$b2($n) "
  done
  [ -n "$otherb" ] && did="${did}local-only-branches:$otherb"

  if [ -n "$failed" ]; then emit ISSUE "${did:-no-op} push-failed:$failed"; return; fi
  if [ -n "$unproven" ] || [ -n "$otherb" ]; then emit ISSUE "${did:-no-op}"; return; fi
  emit OK "${did:-already in sync}"
}

# ---------------------------------------------------------------- selftest
selftest() {
  local tmp rc=0 out fails=0
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/gitsync-selftest.XXXXXX")" || return 1
  trap 'rm -rf "${tmp:?}"' RETURN
  # your own git config and settings must not change the result
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  export GIT_SYNC_SKIP_HOSTS="" GIT_SYNC_PUSH_HOSTS=""
  export GIT_AUTHOR_NAME=selftest GIT_AUTHOR_EMAIL=selftest@example.com
  export GIT_COMMITTER_NAME=selftest GIT_COMMITTER_EMAIL=selftest@example.com

  t() { # t <label> <shell-expr>
    if eval "$2" >/dev/null 2>&1; then printf 'PASS %s\n' "$1"
    else printf 'FAIL %s\n' "$1"; fails=$((fails+1)); fi
  }

  mkdir -p "$tmp/remotes" "$tmp/work"
  local b
  for b in parent child solo; do git init -q -b main --bare "$tmp/remotes/$b.git"; done

  seedrepo() { # seedrepo <dir> <remote-url>
    git init -q -b main "$1"
    echo seed > "$1/seed.txt"
    git -C "$1" add -A
    git -C "$1" commit -q -m init
    git -C "$1" remote add origin "$2"
  }

  # solo: clean repo, never pushed. Run 1 pushes it, run 2 must be a no-op.
  seedrepo "$tmp/work/solo" "$tmp/remotes/solo.git"

  # parent: repo containing a standalone child repo, plus a dead remote
  seedrepo "$tmp/work/parent" "$tmp/remotes/parent.git"
  git -C "$tmp/work/parent" remote add dead "$tmp/nope/none.git"
  echo drift > "$tmp/work/parent/p.txt"

  # child: standalone repo nested inside parent, with local work to commit
  seedrepo "$tmp/work/parent/child" "$tmp/remotes/child.git"
  echo drift > "$tmp/work/parent/child/c.txt"

  # fork: no origin; "mine" is its own remote, upstream is the original repo. Upstream has a new
  # commit and the fork has its own work. The fork must take upstream's commit and
  # must never push its own work into upstream.
  git init -q -b main --bare "$tmp/remotes/fork.git"
  seedrepo "$tmp/work/tmpl" "$tmp/remotes/tmpl.git"
  git init -q -b main --bare "$tmp/remotes/tmpl.git"
  git -C "$tmp/work/tmpl" push -q origin main
  git clone -q -o upstream "$tmp/remotes/tmpl.git" "$tmp/work/fork"
  git -C "$tmp/work/fork" remote add mine "$tmp/remotes/fork.git"
  echo mine > "$tmp/work/fork/fork-only.txt"
  git -C "$tmp/work/fork" add -A && git -C "$tmp/work/fork" commit -q -m fork-work
  echo fix > "$tmp/work/tmpl/fix.txt"
  git -C "$tmp/work/tmpl" add -A && git -C "$tmp/work/tmpl" commit -q -m template-fix
  git -C "$tmp/work/tmpl" push -q origin main
  local tmpl_head   # used inside eval'd assertions below
  # shellcheck disable=SC2034
  tmpl_head="$(git -C "$tmp/remotes/tmpl.git" rev-parse main)"

  local t0 t1   # used inside eval'd assertions below
  # shellcheck disable=SC2034
  t0="$(date +%s)"
  out="$(bash "$SCRIPT" "$tmp/work" 4 2>&1)" || rc=$?
  # shellcheck disable=SC2034
  t1="$(date +%s)"

  printf '%s\n' "$out" | sed 's/^/    /'

  t "child repo committed and pushed to its own bare remote" \
    "[ \"\$(git -C '$tmp/remotes/child.git' rev-parse main)\" = \"\$(git -C '$tmp/work/parent/child' rev-parse HEAD)\" ]"
  t "parent repo committed and pushed to its own bare remote" \
    "[ \"\$(git -C '$tmp/remotes/parent.git' rev-parse main)\" = \"\$(git -C '$tmp/work/parent' rev-parse HEAD)\" ]"
  t "nested repo NOT swallowed as a gitlink" \
    "[ -z \"\$(git -C '$tmp/work/parent' ls-files --stage | grep '^160000')\" ]"
  t "nested repo warning names the child" \
    "printf '%s' \"\$out\" | grep -q \"nested standalone repo 'child'\""
  t "unreachable remote reported, not silently green" \
    "printf '%s' \"\$out\" | grep -q 'dead=UNREACHABLE'"
  t "reachable remote carries 0/0 proof" \
    "printf '%s' \"\$out\" | grep -q 'origin=0/0@'"
  t "fork merged the original repo's new commit from upstream" \
    "[ -f '$tmp/work/fork/fix.txt' ]"
  t "fork work NOT pushed to upstream (pull-only)" \
    "[ \"\$(git -C '$tmp/remotes/tmpl.git' rev-parse main)\" = '$tmpl_head' ]"
  t "fork pushed to its own remote" \
    "[ \"\$(git -C '$tmp/remotes/fork.git' rev-parse main)\" = \"\$(git -C '$tmp/work/fork' rev-parse HEAD)\" ]"
  t "engine exits non-zero when a repo had a real problem" "[ '$rc' -ne 0 ]"
  t "run bounded in time (no hang on dead remote)" "[ \$(( t1 - t0 )) -lt 60 ]"

  # second run must be a no-op for the clean, fully synced repo
  local before after out2   # out2 is used inside an eval'd assertion
  # shellcheck disable=SC2034
  before="$(git -C "$tmp/work/solo" rev-list --count HEAD)"
  # shellcheck disable=SC2034
  out2="$(bash "$SCRIPT" "$tmp/work" 4 2>&1)" || true
  after="$(git -C "$tmp/work/solo" rev-list --count HEAD)"
  t "already-synced repo makes no new commit on a second run" "[ '$before' = '$after' ]"
  t "already-synced repo reports OK / already in sync" \
    "printf '%s' \"\$out2\" | grep -q 'solo|OK|already in sync'"

  # dry-run writes nothing
  echo drift >> "$tmp/work/solo/a.txt"
  bash "$SCRIPT" --dry-run "$tmp/work" 4 >/dev/null 2>&1 || true
  t "--dry-run does not commit" \
    "[ \"\$(git -C '$tmp/work/solo' rev-list --count HEAD)\" = '$after' ]"

  # The ssh stand-in runs the server side on this machine. Its -G knows one alias.
  # shellcheck disable=SC2016
  printf '%s\n' '#!/bin/sh' 'g=; for a; do [ "$a" != -G ] || g=1; done' '[ -n "$g" ] || { eval "$a"; exit; }' \
    'case "$a" in *broken*) exit 1 ;; *work-alias) echo "hostname github.com" ;; *) echo "hostname ${a#*@}" ;; esac' \
    > "$tmp/fakessh"; chmod +x "$tmp/fakessh"
  export GIT_SSH_COMMAND="'$tmp/fakessh'" GIT_SSH_VARIANT=ssh

  # settings: what each remote is classed as
  git init -q "$tmp/cls"
  c() { # c <expected> <skip-hosts> <push-hosts> <fetch-url> [push-url] [name]
    local n="${6:-r}" got
    git -C "$tmp/cls" remote add "$n" "$4"
    [ -z "${5:-}" ] || git -C "$tmp/cls" remote set-url --push "$n" "$5"
    got="$(cd "$tmp/cls" && GIT_SYNC_SKIP_HOSTS="$2" GIT_SYNC_PUSH_HOSTS="$3" bash "$SCRIPT" --classify "$n")"
    git -C "$tmp/cls" remote remove "$n"
    t "class $1: skip='$2' push='$3' $4 ${5:-} ${6:-}" "[ '$got' = '$1' ]"
  }
  local priv=ssh://git@code.example.com:7999/a/b.git gh=github.com:a/b.git
  c push '' '' "$priv"
  c skip 'code.example.com' '' "$priv"
  c skip 'x.example.org, *.EXAMPLE.com' '' 'me@Code.example.com:a/b.git'
  c skip '*.example.com' '' /srv/a.git "$priv"
  c push 'example.com' '' "$priv"
  c push 'code.example.com' '' /srv/code.example.com/b.git
  c public '' '' "$gh"
  c public '' '' https://GitHub.com/a/b.git
  c public '' '' "$priv" "$gh"
  c push '' 'gitlab.com github.com' "$gh"
  c public '' 'github.com' https://gitlab.com/a/b.git
  c skip 'github.com' 'github.com' "$gh"
  c pull-only '' 'github.com' "$gh" '' upstream
  c pull-only '' '' "$priv" DISABLED
  c public '' '' git@work-alias:a/b.git
  c public '' '' ssh://me@work-alias:22/a/b.git
  c push '' 'github.com' work-alias:a/b.git
  c push '' 'work-alias' work-alias:a/b.git
  c skip 'github.com' '' work-alias:a/b.git
  c skip 'work-alias' '' work-alias:a/b.git
  c public '' '' broken:a/b.git

  # settings, end to end
  mkdir "$tmp/set"
  for b in pub skip both sub super; do git init -q -b main --bare "$tmp/remotes/$b.git"; done
  one() { bash "$SCRIPT" --self-only "$1" 2>&1; }
  head_of() { git -C "$1" rev-parse -q --verify main; }

  seedrepo "$tmp/set/pub" "ssh://github.com$tmp/remotes/pub.git"
  out="$(one "$tmp/set/pub")"
  t "public host not pushed by default, and not reported OK" \
    "! head_of '$tmp/remotes/pub.git' && printf '%s' \"\$out\" | grep -q '|ISSUE|.*PUBLIC-DECLINED'"
  out="$(GIT_SYNC_PUSH_HOSTS=github.com one "$tmp/set/pub")"
  t "GIT_SYNC_PUSH_HOSTS lets the named public host be pushed and proven" \
    "[ \"\$(head_of '$tmp/remotes/pub.git')\" = \"\$(head_of '$tmp/set/pub')\" ] && printf '%s' \"\$out\" | grep -q '|OK|.*origin=0/0@'"

  seedrepo "$tmp/set/skip" "ssh://git@code.example.com$tmp/remotes/skip.git"
  echo drift > "$tmp/set/skip/s.txt"
  out="$(GIT_SYNC_SKIP_HOSTS='*.example.com' one "$tmp/set/skip")"
  t "only remote skipped: ISSUE, no commit, no push" \
    "printf '%s' \"\$out\" | grep -q '|ISSUE|every remote is on a skipped host' && [ \"\$(git -C '$tmp/set/skip' rev-list --count HEAD)\" = 1 ] && ! head_of '$tmp/remotes/skip.git'"
  git -C "$tmp/set/skip" remote add other "$tmp/remotes/both.git"
  out="$(GIT_SYNC_SKIP_HOSTS='*.example.com' one "$tmp/set/skip")"
  t "skipped host left alone while the other remote syncs" \
    "head_of '$tmp/remotes/both.git' && ! head_of '$tmp/remotes/skip.git' && printf '%s' \"\$out\" | grep -q '|OK|.*skipped-host:origin'"

  # the read-only survey honors the skip list, hides tokens, and takes spaces in paths
  mv "$tmp/set/skip" "$tmp/set/a b"
  git -C "$tmp/set/a b" remote set-url origin https://user:s3cret@code.example.com/a/b.git
  out="$(GIT_SYNC_SKIP_HOSTS='*.example.com' bash "$(dirname "$SCRIPT")/git_sync_discover.sh" "$tmp/set/a b" 2>&1)"
  t "survey: skipped host not contacted, other remote synced" \
    "printf '%s' \"\$out\" | grep -q 'skipped_host' && printf '%s' \"\$out\" | grep -q 'a b.main.other.*synced'"
  t "survey never prints a token from a URL" "! printf '%s' \"\$out\" | grep -q s3cret"

  # work that only a pull-only remote could take is still stranded
  git clone -q -o upstream "$tmp/remotes/tmpl.git" "$tmp/set/uponly"
  echo mine > "$tmp/set/uponly/m.txt"
  out="$(one "$tmp/set/uponly")"
  t "upstream as the only remote: local work is an ISSUE, never pushed" \
    "printf '%s' \"\$out\" | grep -q '|ISSUE|.*local-only-branches:main(1)' && [ \"\$(head_of '$tmp/remotes/tmpl.git')\" = '$tmpl_head' ]"

  # submodule whose only remote is upstream: never pushed, parent never published
  seedrepo "$tmp/set/subsrc" "$tmp/remotes/sub.git"
  git -C "$tmp/set/subsrc" push -q origin main
  seedrepo "$tmp/set/super" "$tmp/remotes/super.git"
  git -C "$tmp/set/super" -c protocol.file.allow=always submodule --quiet add "$tmp/remotes/sub.git" mod >/dev/null 2>&1
  git -C "$tmp/set/super" commit -q -m add-mod
  git -C "$tmp/set/super" push -q origin main
  git -C "$tmp/set/super/mod" remote rename origin upstream >/dev/null 2>&1
  echo drift > "$tmp/set/super/mod/d.txt"
  local sub_head super_head
  # shellcheck disable=SC2034
  sub_head="$(head_of "$tmp/remotes/sub.git")"
  # shellcheck disable=SC2034
  super_head="$(head_of "$tmp/remotes/super.git")"
  out="$(one "$tmp/set/super")"
  t "submodule upstream never pushed, parent reported" \
    "[ \"\$(head_of '$tmp/remotes/sub.git')\" = '$sub_head' ] && printf '%s' \"\$out\" | grep -q '|ISSUE|submodule not synced.*reached no remote'"
  one "$tmp/set/super" >/dev/null
  t "second run still never publishes a gitlink nobody can fetch" \
    "[ \"\$(head_of '$tmp/remotes/super.git')\" = '$super_head' ]"

  # a commit that fails must not look like a synced repo
  echo drift > "$tmp/set/pub/x.txt"
  mkdir -p "$tmp/set/pub/.git/hooks"
  printf '#!/bin/sh\nexit 1\n' > "$tmp/set/pub/.git/hooks/pre-commit"; chmod +x "$tmp/set/pub/.git/hooks/pre-commit"
  out="$(GIT_SYNC_PUSH_HOSTS=github.com one "$tmp/set/pub")"
  t "failed commit is an ISSUE" "printf '%s' \"\$out\" | grep -q '|ISSUE|commit failed'"

  # a gitignored nested repo is the documented fix for the warning: it must not break git add
  seedrepo "$tmp/set/ign" "$tmp/remotes/solo2.git"; git init -q -b main --bare "$tmp/remotes/solo2.git"
  git init -q -b main "$tmp/set/ign/kid"; echo kid/ > "$tmp/set/ign/.gitignore"
  out="$(one "$tmp/set/ign")"
  t "gitignored nested repo: parent still commits and syncs" "printf '%s' \"\$out\" | grep -q '|OK|.*committed'"

  # helpers for the cases below: a pushed repo, and everything a refusal must not change
  pushed() { # pushed <name>
    git init -q -b main --bare "$tmp/remotes/$1.git"
    seedrepo "$tmp/set/$1" "$tmp/remotes/$1.git"
    git -C "$tmp/set/$1" push -q -u origin main
  }
  snap() { git -C "$1" rev-parse HEAD; git -C "$1" ls-files --stage; git -C "$1" status --porcelain; }
  # shellcheck disable=SC2034
  local s0 s1   # used inside eval'd assertions

  # partly staged file: untouched
  pushed part
  echo staged > "$tmp/set/part/seed.txt"; git -C "$tmp/set/part" add seed.txt; echo later > "$tmp/set/part/seed.txt"
  s0="$(snap "$tmp/set/part")"; out="$(one "$tmp/set/part")"; s1="$(snap "$tmp/set/part")"
  t "partly staged file: ISSUE, staged version kept" \
    "[ \"\$s0\" = \"\$s1\" ] && printf '%s' \"\$out\" | grep -q '|ISSUE|partly staged'"

  # a remote's own refspecs cannot redirect a push or force a fetch over local tags
  pushed spec
  git -C "$tmp/set/spec" tag keep; git -C "$tmp/set/spec" push -q origin keep
  git -C "$tmp/set/spec" config remote.origin.push '+refs/heads/main:refs/heads/elsewhere'
  git -C "$tmp/set/spec" config --add remote.origin.fetch '+refs/tags/*:refs/tags/*'
  echo n > "$tmp/set/spec/n"; git -C "$tmp/set/spec" add n; git -C "$tmp/set/spec" commit -qm n
  git -C "$tmp/set/spec" tag -f keep >/dev/null; s0="$(git -C "$tmp/set/spec" rev-parse keep)"
  out="$(one "$tmp/set/spec")"; s1="$(git -C "$tmp/set/spec" rev-parse keep)"
  t "configured refspecs: push goes to the same branch, local tag kept" \
    "[ \"\$s0\" = \"\$s1\" ] && printf '%s' \"\$out\" | grep -q '|OK|' && ! git -C '$tmp/remotes/spec.git' rev-parse -q --verify refs/heads/elsewhere"

  # refused commit: the index comes back as it was
  pushed big
  echo a > "$tmp/set/big/a"; git -C "$tmp/set/big" add a; echo 0123456789abcdef > "$tmp/set/big/b"
  s0="$(snap "$tmp/set/big")"; out="$(MAX_BLOB_BYTES=10 one "$tmp/set/big")"; s1="$(snap "$tmp/set/big")"
  t "refused commit restores the index" \
    "[ \"\$s0\" = \"\$s1\" ] && printf '%s' \"\$out\" | grep -q '|ISSUE|refused: oversized'"

  # tag pruning in the user's config must not delete local tags
  pushed tags
  git -C "$tmp/set/tags" config fetch.prune true
  git -C "$tmp/set/tags" config fetch.pruneTags true
  git -C "$tmp/set/tags" config remote.origin.pruneTags true
  git -C "$tmp/set/tags" config --add remote.origin.fetch '+refs/tags/*:refs/tags/*'
  git -C "$tmp/set/tags" tag mine
  bash "$SCRIPT" --dry-run --self-only "$tmp/set/tags" >/dev/null 2>&1
  one "$tmp/set/tags" >/dev/null
  bash "$(dirname "$SCRIPT")/git_sync_discover.sh" "$tmp/set/tags" >/dev/null 2>&1
  t "local-only tag survives dry run, real run, and survey" "git -C '$tmp/set/tags' rev-parse -q --verify refs/tags/mine"

  # a submodule that cannot be checkpointed stops the parent
  git init -q -b main --bare "$tmp/remotes/sub2.git"
  git -C "$tmp/set/subsrc" push -q "$tmp/remotes/sub2.git" main
  pushed super2
  git -C "$tmp/set/super2" -c protocol.file.allow=always submodule --quiet add "$tmp/remotes/sub2.git" mod >/dev/null 2>&1
  git -C "$tmp/set/super2" commit -q -m add-mod
  # git itself refuses to push a submodule to a plain path, so go through the ssh stand-in
  git -C "$tmp/set/super2/mod" remote set-url origin "ssh://git@code.example.com$tmp/remotes/sub2.git"
  git -C "$tmp/set/super2" push -q origin main
  local mod="$tmp/set/super2/mod" mg
  mg="$(git -C "$mod" rev-parse --absolute-git-dir)"
  held() { # held <label> <reason>: neither the submodule nor the parent changed
    echo drift > "$tmp/set/super2/p.txt"
    s0="$(snap "$mod"; snap "$tmp/set/super2")"; out="$(one "$tmp/set/super2")"; s1="$(snap "$mod"; snap "$tmp/set/super2")"
    t "submodule $1: ISSUE, submodule and parent untouched" \
      "[ \"\$s0\" = \"\$s1\" ] && printf '%s' \"\$out\" | grep -q '|ISSUE|submodule not synced.*$2'"
  }
  echo drift > "$mod/d.txt"
  git -C "$mod" rev-parse HEAD > "$mg/MERGE_HEAD";   held "mid-merge" MERGE_HEAD;     rm "$mg/MERGE_HEAD"
  mkdir "$mg/rebase-merge";                          held "mid-rebase" rebase-merge;  rmdir "$mg/rebase-merge"
  git -C "$mod" checkout -q --detach;                held "dirty and detached" detached; git -C "$mod" checkout -q main
  echo one > "$mod/seed.txt"; git -C "$mod" add seed.txt; echo two > "$mod/seed.txt"
  held "partly staged" "partly staged"
  git -C "$mod" add seed.txt
  MAX_BLOB_BYTES=2 held "with an oversized file" oversized
  out="$(one "$tmp/set/super2")"
  t "submodule cleared: it and the parent are pushed" \
    "printf '%s' \"\$out\" | grep -q '|OK|' && [ \"\$(head_of '$tmp/remotes/sub2.git')\" = \"\$(head_of '$mod')\" ] && [ \"\$(head_of '$tmp/remotes/super2.git')\" = \"\$(head_of '$tmp/set/super2')\" ]"

  # nested repo deep down, then the same one staged by hand
  pushed deep
  mkdir -p "$tmp/set/deep/1/2/3/4/5/6/7"
  seedrepo "$tmp/set/deep/1/2/3/4/5/6/7/kid" /nope
  echo drift > "$tmp/set/deep/1/2/3/x.txt"
  out="$(one "$tmp/set/deep")"
  t "deeply nested repo excluded, parent still synced" \
    "printf '%s' \"\$out\" | grep -q '|OK|nested-excluded(1) committed' && ! git -C '$tmp/set/deep' ls-files --stage | grep '^160000'"
  git -C "$tmp/set/deep" add 1/2/3/4/5/6/7/kid 2>/dev/null
  # shellcheck disable=SC2034
  s0="$(snap "$tmp/set/deep")"; out="$(one "$tmp/set/deep")"; s1="$(snap "$tmp/set/deep")"
  t "undeclared gitlink refused" \
    "[ \"\$s0\" = \"\$s1\" ] && printf '%s' \"\$out\" | grep -q '|ISSUE|.*not in .gitmodules: 1/2/3/4/5/6/7/kid'"

  # a second remote must not take over what the branch tracks
  pushed track
  git init -q -b main --bare "$tmp/remotes/bak.git"; git init -q -b main --bare "$tmp/remotes/bak2.git"
  git -C "$tmp/set/track" remote add backup "$tmp/remotes/bak.git"
  one "$tmp/set/track" >/dev/null
  t "backup remote pushed, branch still tracks origin" \
    "head_of '$tmp/remotes/bak.git' && [ \"\$(git -C '$tmp/set/track' config branch.main.remote)\" = origin ]"
  git -C "$tmp/set/track" branch --unset-upstream
  git -C "$tmp/set/track" remote add backup2 "$tmp/remotes/bak2.git"
  one "$tmp/set/track" >/dev/null
  t "backup remote never becomes the upstream of an untracked branch" \
    "head_of '$tmp/remotes/bak2.git' && [ -z \"\$(git -C '$tmp/set/track' config branch.main.remote)\" ]"
  t "first push to the primary sets the upstream" "[ \"\$(git -C '$tmp/work/solo' config branch.main.remote)\" = origin ]"

  # push address differs from fetch address: the fetch side alone proves nothing
  pushed two
  git init -q -b main --bare "$tmp/remotes/two-push.git"
  git -C "$tmp/set/two" remote set-url --push origin "$tmp/remotes/two-push.git"
  out="$(bash "$SCRIPT" --dry-run --self-only "$tmp/set/two" 2>&1)"
  t "push address behind: not proven" \
    "printf '%s' \"\$out\" | grep -q '|ISSUE|.*UNPROVEN:origin=PUSH-ADDRESS-DIFFERS'"
  out="$(one "$tmp/set/two")"
  t "push address brought up to date, then proven" \
    "head_of '$tmp/remotes/two-push.git' && printf '%s' \"\$out\" | grep -q '|OK|.*origin=0/0@'"

  printf '\nselftest: %s failure(s)\n' "$fails"
  [ "$fails" -eq 0 ]
}

# ---------------------------------------------------------------- main
SCRIPT="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
export SCRIPT

if [ "${1:-}" = "--classify" ]; then
  remote_class "$2"
  exit 0
fi

if [ "${1:-}" = "--submodule" ]; then
  unset GIT_DIR   # set by git submodule foreach
  sync_submodule "$2"
  exit 0
fi

if [ "${1:-}" = "--worker" ]; then
  sync_one "$2"
  exit 0
fi

SELF_ONLY=0
DRY_RUN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --self-only) SELF_ONLY=1; shift ;;
    --dry-run)   DRY_RUN=1; shift ;;
    --selftest)  DRY_RUN=0; export DRY_RUN RESULTS=/dev/null DATE=selftest
                 selftest; exit $? ;;
    -h|--help)   sed -n '2,27p' "$SCRIPT"; exit 0 ;;
    --) shift; break ;;
    -*) printf 'unknown flag: %s\n' "$1" >&2; exit 2 ;;
    *)  break ;;
  esac
done
export DRY_RUN

ROOT="${1:-.}"
JOBS="${2:-8}"
ROOT="$(cd "$ROOT" 2>/dev/null && pwd -P)" || { echo "no such directory: ${1:-.}" >&2; exit 2; }

# Sessions may run in parallel, so every run gets its own private directory and
# removes it on the way out, however it exits.
RUNDIR="$(mktemp -d "${TMPDIR:-/tmp}/git-sync-run.XXXXXX")" || {
  echo "cannot create run directory" >&2; exit 2; }
chmod 700 "$RUNDIR"
KEEP_RUNDIR="${KEEP_RUNDIR:-0}"
cleanup_rundir() {
  if [ "$KEEP_RUNDIR" = 1 ]; then
    echo "run directory kept: $RUNDIR" >&2
  else
    rm -rf "${RUNDIR:?}"
  fi
}
trap cleanup_rundir EXIT
trap 'trap - EXIT; cleanup_rundir; exit 130' INT
trap 'trap - EXIT; cleanup_rundir; exit 143' TERM

RESULTS="$RUNDIR/results"
: > "$RESULTS"
DATE="$(date +%Y-%m-%d)"
export RESULTS DATE

REPOS="$RUNDIR/repos"
: > "$REPOS"

SELF="$(git -C "$ROOT" rev-parse --show-toplevel 2>/dev/null || true)"

if [ "$SELF_ONLY" = 1 ]; then
  [ -n "$SELF" ] || { echo "--self-only: $ROOT is not inside a git repo" >&2; exit 2; }
  printf '%s\0' "$SELF" >> "$REPOS"
else
  # Enumerate. Prune junk during the walk, prune .git so object stores are
  # never descended, keep .git files/symlinks (worktrees) by not using -type d.
  find "$ROOT" \
      \( -name node_modules -o -name vendor -o -name .backups -o -name .archive \
         -o -name cache -o -name marketplaces \) -prune \
      -o -name .git -prune -print0 2>/dev/null \
    | while IFS= read -r -d '' g; do
        d="${g%/.git}"
        [ "$d" = "$g" ] && continue
        owned_by_superproject "$d" && continue
        printf '%s\0' "$d"
      done >> "$REPOS"
  # ROOT may sit inside a repo whose toplevel is above ROOT.
  if [ -n "$SELF" ] && ! grep -qzxF "$SELF" "$REPOS" 2>/dev/null; then
    printf '%s\0' "$SELF" >> "$REPOS"
  fi
fi

COUNT="$(tr -cd '\000' < "$REPOS" | wc -c | tr -d ' ')"
printf 'scope=%s root=%s self=%s repos=%s jobs=%s dry-run=%s results=%s\n' \
  "$([ "$SELF_ONLY" = 1 ] && echo self-only || echo all)" \
  "$ROOT" "${SELF:-none}" "$COUNT" "$JOBS" "$DRY_RUN" "$RESULTS"
[ "$COUNT" -gt 0 ] || { echo "no repos found"; exit 0; }

# Deepest first, one depth bucket at a time: a parent never runs concurrently
# with its own child, so the parent always sees a settled child.
depth_of() { printf '%s' "$1" | tr -dc '/' | wc -c; }

DEPTHS="$(while IFS= read -r -d '' p; do depth_of "$p"; echo; done < "$REPOS" | sort -run)"
for D in $DEPTHS; do
  while IFS= read -r -d '' p; do
    [ "$(depth_of "$p")" -eq "$D" ] && printf '%s\0' "$p"
  done < "$REPOS" \
    | xargs -0 -P "$JOBS" -n1 bash "$SCRIPT" --worker
done

echo "=== RESULTS ==="
sort "$RESULTS"

ROWS="$(wc -l < "$RESULTS" | tr -d ' ')"
if [ "$ROWS" -lt "$COUNT" ]; then
  warn "only $ROWS of $COUNT repos reported a result. Treat the run as failed."
  exit 1
fi

if grep -qE '\|(ISSUE|ERROR|NEEDS-AGENT)\|' "$RESULTS"; then
  exit 1
fi
exit 0
