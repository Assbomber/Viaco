#!/usr/bin/env bash
# Enforces Conventional Commits on the commit message subject line.
# Called by the Lefthook commit-msg hook with the path to the message file.
#   Format: <type>(<optional scope>)!: <description>
#   e.g.    feat(trips): allow hosts to approve join requests

set -euo pipefail

msg_file="${1:?usage: check-commit-msg.sh <commit-msg-file>}"
subject="$(grep -v '^#' "$msg_file" | head -n 1)"

# Let git's own generated messages through.
if [[ "$subject" =~ ^(Merge|Revert|fixup!|squash!|amend!) ]]; then
  exit 0
fi

types="feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert"
pattern="^($types)(\([a-z0-9._/-]+\))?!?: .+"

if [[ ! "$subject" =~ $pattern ]]; then
  cat >&2 <<EOF
✗ Commit message doesn't follow Conventional Commits:

    $subject

  Expected:  <type>(<scope>): <description>
  Types:     ${types//|/, }
  Examples:  feat(trips): add join request flow
             fix(api): return 404 for unknown trip
             chore: bump Go to 1.27.4
EOF
  exit 1
fi

if [ "${#subject}" -gt 100 ]; then
  echo "✗ Commit subject is ${#subject} characters; keep it at 100 or fewer." >&2
  exit 1
fi
