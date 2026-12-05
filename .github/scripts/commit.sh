#!/usr/bin/env bash
# Shared commit + push helper for content workflows.
# Usage: bash .github/scripts/commit.sh "<commit message>" <pathspec>...
#
# - commits only if something actually changed
# - retries the push with rebase when another workflow won the race
set -euo pipefail

MSG="${1:?Usage: commit.sh <message> <pathspec>...}"
shift

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git add -- "$@"

if git diff --cached --quiet; then
  echo "No changes to commit."
  exit 0
fi

git commit -m "$MSG"

BRANCH="${GITHUB_REF_NAME:-main}"
for i in 1 2 3; do
  if git push origin "HEAD:refs/heads/${BRANCH}"; then
    echo "Pushed successfully (attempt ${i})."
    exit 0
  fi
  echo "Push failed (attempt ${i}); another run may have committed first. Rebasing..."
  git fetch origin "${BRANCH}"
  git rebase "origin/${BRANCH}" || {
    git rebase --abort
    echo "::error::Rebase conflict while retrying push. Manual intervention needed."
    exit 1
  }
done

echo "::error::Push failed after 3 attempts."
exit 1
