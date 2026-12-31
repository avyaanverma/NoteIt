#!/usr/bin/env bash
set -euo pipefail

REPO="avyaanverma/NoteIt"

git fetch origin

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Uncommitted changes detected."
  exit 1
fi

SHA=$(git rev-parse HEAD)

if ! git merge-base --is-ancestor origin/main "$SHA"; then
  echo "Integrate the latest main before running checks."
  exit 1
fi

REMOTE_SHA=$(gh pr view --json headRefOid --jq .headRefOid)

if [[ "$SHA" != "$REMOTE_SHA" ]]; then
  echo "Local commit doesn't match the PR commit."
  exit 1
fi

status() {
  gh api --method POST "repos/$REPO/statuses/$SHA" \
    -f state="$1" \
    -f context="$2" \
    -f description="$3" \
    --silent
}

FAILED=0

check() {
  local NAME="$1"
  shift

  status pending "local/$NAME" "Running locally"

  if "$@" &&
     [[ "$(git rev-parse HEAD)" == "$SHA" ]] &&
     [[ -z "$(git status --porcelain)" ]]; then
    status success "local/$NAME" "Passed locally"
  else
    status failure "local/$NAME" "Failed local verification"
    FAILED=1
  fi
}

check typecheck npm run typecheck
check lint npm run lint
check tests npm test

exit "$FAILED"
