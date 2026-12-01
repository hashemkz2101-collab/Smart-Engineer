# Smart Engineer

Building-engineering software (web + Windows). Only part of the goal is implemented.
Reply to the owner in Persian.

## Start every task

1. Read `DEVELOPMENT_HANDOFF.md`, then check the real Git state. Code wins over documents.
2. Load the `smart-engineer-core` skill and only the specialist skills it routes to
   (`.claude/skills/`).

## Always

- No commit, push, merge or release without the owner's explicit permission. Standing permission (2026-12-01): PRs for requested work are merged without per-PR approval once CI is green and there are no conflicts.
- No destructive change, no unrequested rewrite, keep uncommitted work.
- Never describe planned or partial features as existing; report tests that did not run.
- No secrets in code, skills or Git (public repository). No paid service or model change
  without approval.

## Commands

- `npm ci && npm test && npm run build:web`
- Backend: see `services/backend/README.md` (API tests wipe the database they point to)
- Skills: `python scripts/validate_skills.py`, `python -m unittest discover -s tests/skills`

Details live in the skills and in `docs/ai/`.
