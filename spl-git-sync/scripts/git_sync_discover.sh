#!/usr/bin/env bash
# git_sync_discover.sh - Discover all git repos under a root directory
# and report their sync status with all configured remotes.
#
# Usage: git_sync_discover.sh [ROOT_DIR] [MAX_DEPTH]
#   ROOT_DIR   - Directory to scan (default: the current directory)
#   MAX_DEPTH  - Max find depth (default: 4)
#
# Output: Tab-separated lines per repo:
#   REPO_PATH \t BRANCH \t REMOTE_NAME \t REMOTE_URL \t AHEAD \t BEHIND \t STATUS \t LOCAL_CHANGES \t PUBLIC
#
# STATUS values: synced, push_needed, pull_needed, diverged, unreachable, no_remote_branch, detached,
#                no_remotes, skipped_host (named in GIT_SYNC_SKIP_HOSTS, not contacted)
# PUBLIC values: yes, no

set -euo pipefail

ROOT_DIR="${1:-.}"
MAX_DEPTH="${2:-4}"
ROOT_DIR="$(cd "$ROOT_DIR" && pwd -P)"
ENGINE="$(cd "$(dirname "$0")" && pwd)/git_sync_engine.sh"

# Never stop to ask for a password or passphrase
export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=true SSH_ASKPASS=true SSH_ASKPASS_REQUIRE=never
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=8}"
TO=""
if command -v timeout >/dev/null 2>&1; then TO="timeout 10"; fi

# Public host patterns to flag
PUBLIC_HOSTS="github\.com|gitlab\.com|bitbucket\.org|codeberg\.org"

# Discover all git repos
find "$ROOT_DIR" -maxdepth "$MAX_DEPTH" -name ".git" -type d 2>/dev/null | sed 's/\/\.git$//' | sort |
while IFS= read -r repo; do
    cd "$repo" 2>/dev/null || continue

    # Get current branch
    branch=$(git branch --show-current 2>/dev/null)
    if [ -z "$branch" ]; then
        # Detached HEAD
        short_hash=$(git rev-parse --short HEAD 2>/dev/null || echo "unknown")
        local_changes=$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')
        printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
            "$repo" "DETACHED@$short_hash" "-" "-" "0" "0" "detached" "$local_changes" "no"
        continue
    fi

    # Count local changes
    local_changes=$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')

    # Get remotes
    remotes=$(git remote 2>/dev/null)

    if [ -z "$remotes" ]; then
        printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
            "$repo" "$branch" "-" "-" "0" "0" "no_remotes" "$local_changes" "no"
        continue
    fi

    for remote in $remotes; do
        url=$(git remote get-url "$remote" 2>/dev/null || echo "unknown")

        # Never print a user name or token held in the URL
        url=$(printf '%s' "$url" | sed 's#://[^/@]*@#://#')

        # Check if public
        is_public="no"
        if echo "$url" | grep -qiE "$PUBLIC_HOSTS"; then
            is_public="yes"
        fi

        # Fetch (silently, with timeout), unless the host is on your skip list
        # shellcheck disable=SC2086  # $TO is an intentional command prefix
        if [ "$(bash "$ENGINE" --classify "$remote")" = skip ]; then
            ahead="-"
            behind="-"
            status="skipped_host"
        elif $TO git fetch --no-prune --no-prune-tags "$remote" --quiet </dev/null 2>/dev/null; then
            # Check if remote branch exists
            if git rev-parse --verify "$remote/$branch" >/dev/null 2>&1; then
                ahead=$(git rev-list --count "$remote/$branch..HEAD" 2>/dev/null || echo "0")
                behind=$(git rev-list --count "HEAD..$remote/$branch" 2>/dev/null || echo "0")

                if [ "$ahead" -eq 0 ] && [ "$behind" -eq 0 ]; then
                    status="synced"
                elif [ "$ahead" -gt 0 ] && [ "$behind" -eq 0 ]; then
                    status="push_needed"
                elif [ "$ahead" -eq 0 ] && [ "$behind" -gt 0 ]; then
                    status="pull_needed"
                else
                    status="diverged"
                fi
            else
                ahead="0"
                behind="0"
                status="no_remote_branch"
            fi
        else
            ahead="-"
            behind="-"
            status="unreachable"
        fi

        printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
            "$repo" "$branch" "$remote" "$url" "$ahead" "$behind" "$status" "$local_changes" "$is_public"
    done
done
