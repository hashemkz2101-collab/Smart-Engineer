---
name: github-devops
description: "Git and delivery: branches, commit and PR review, GitHub Actions, CI/CD, versions, releases, change control, handoff updates. Use for Git, pull request, CI or release work."
---

# GitHub and DevOps

## Permission rule

No commit, push, merge, tag, release or deployment without the owner's explicit permission for
that action. An older line in the handoff allowed merging without waiting; the newer instruction
(permission required) applies until the owner says otherwise. Also never force-push, rewrite
history or delete branches without permission.

## Before any change

`git status`, current branch, last commit, remote state. Keep uncommitted work; do not stash,
reset or clean it away without permission.

## Preparing a change

1. Work on a feature branch from up-to-date `main`.
2. Keep one purpose per change. Review the full diff.
3. Run `scripts/pre_commit_check.py --repo <root>` (secrets and forbidden files; read-only).
4. Run tests (testing-debugging).
5. Show the owner the summary, diff statistics and test results; ask before committing.

## Review and CI

Read the diff against the base, check CI job results themselves (a merged pull request is not
proof of a pass), and report unverified results as unverified.

References: [git and CI](references/git-and-ci.md), [handoff](references/handoff.md).

Script and file paths without `repo:` are relative to this skill's folder.
