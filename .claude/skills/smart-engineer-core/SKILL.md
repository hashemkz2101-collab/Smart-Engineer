---
name: smart-engineer-core
description: "Coordinates work on the Smart Engineer product: goals, real status, safety rules, task splitting, skill routing. Use when starting, planning or resuming any Smart Engineer task."
---

# Smart Engineer core

Smart Engineer is building-engineering software for web and Windows: CAD, architecture,
structure, MEP, 3D/BIM, quantities, cost, drawings and AI guidance on one shared building
model. That is the goal; only part of it exists. The owner communicates in Persian.

## Start of a task

1. Read `repo:DEVELOPMENT_HANDOFF.md`. It is the record of state between sessions and accounts.
2. Check Git reality (branch, HEAD, uncommitted changes). `scripts/project_snapshot.py --repo <repo root>`
   prints it together with modules and declared engineering libraries (read-only).
3. If the repository and the handoff disagree, trust the code and report the difference.
4. Read only the files the task touches. Do not reread unchanged documents already read in this session.
5. If the repository is not available (for example in a chat without file access), ask for the
   files. Never describe code from memory.

## Rules that always apply

- Never present a planned or partial capability as existing. Say implemented, partial, planned or
  unknown, and name the evidence (file, test, CI run).
- No destructive change: do not remove auth, users, projects, permissions, database, migrations,
  files, history or backups. Keep uncommitted work of others.
- No commit, push, merge or release without the owner's explicit permission (see github-devops).
- No rewrite of working code without a stated reason; no broad architecture change without approval.
- No secrets in code, skills or Git. The repository is public.
- Engineering results are not certified until validated by deterministic code and reviewed by a
  qualified engineer.

## Work in small tasks

Split into independent tasks, each with a definition of done and its own test. Report every task
as: change summary, files, test results (including what was not run), next step.
Details: [task workflow](references/task-workflow.md).

## Skill routing

Load only what the task needs.

| Task | Skill |
|---|---|
| Boundaries, dependencies, API or database design | software-architecture |
| Python, FastAPI, auth, database, server-side files | backend-engineering |
| Next.js, React, UI, Tauri shell | frontend-engineering |
| Geometry, layers, dimensions, DXF/DWG/IFC/PDF, BIM model | cad-bim-engineering |
| Floor plans, spaces, site constraints, plan quality | architectural-design |
| Takeoff, areas, volumes, cost | quantity-surveying |
| AI providers, gateway, model choice, usage cost | ai-orchestration |
| Tests, bugs, verification | testing-debugging |
| Git, pull requests, CI, releases, handoff update | github-devops |

Repository layout and conventions: [repo map](references/repo-map.md).

Script and file paths without `repo:` are relative to this skill's folder.
