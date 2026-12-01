---
name: software-architecture
description: "Software design for Smart Engineer: module boundaries, dependencies, layering, API and database design, scalability, security. Use for architecture decisions, refactors or new modules."
---

# Software architecture

## Method

1. Name the problem and the constraint that makes it matter. Check existing code first.
2. Offer at most three options, including "extend what exists". Give cost, risk and reversibility.
3. Recommend one. Prefer the simplest option that meets current needs.
4. Record a decision that is hard to reverse with [the ADR template](assets/adr-template.md).
5. Get owner approval before broad structural change, a new runtime or service, or replacing a
   chosen technology.

## Invariants

- Modular monolith in `repo:services/backend`; a module owns its models, schemas and routes.
- One shared building model. AI and UI change it only through validated commands.
- Interactive editing in TypeScript; calculation and validation in Python; both agree on
  `repo:tests/golden`.
- The web app stays a static export so web and Windows share it.
- The core works with no AI provider available.
- Stored project versions are never rewritten; schema changes upgrade on read or by reviewed migration.

## Review checklist

- Dependency direction: UI to client to API; domain code imports no web or database framework.
- New dependency: need, license compatibility (record it), maintenance, size.
- API: versioned under `/api/v1`, stable error codes, bounded input sizes.
- Authorization checked on the server for every object.
- Behaviour at the model limits (large drawings, many versions) is measured, not assumed.

Details: [layering and contracts](references/layering-and-contracts.md).
