# Layering and contracts

## Where code goes

| Concern | Location |
|---|---|
| Model types and rules | `packages/building-model` and `app/modules/building_model` (keep identical) |
| Editing operations | `packages/cad-engine` (pure functions, no DOM) |
| Rendering and input | `apps/web` |
| Persistence, auth, server calculation | `services/backend/app/modules/<name>` |

## Changing the building model

1. Raise `SCHEMA_VERSION` in TypeScript and Python together.
2. Add an upgrade step for every older version; never drop data.
3. Add golden cases and tests on both sides.
4. Regenerate the API contract and client types.

## Changing the API

Change routes and schemas, run `python scripts/export_openapi.py` in `services/backend`, then
`npm run gen:api` at the root. Hand-editing generated files is not allowed.

## Open design debts (check whether still true)

- Each saved version stores the full model; the version list has no pagination.
- Collections such as walls exist in the model without UI.
- An `approval` value sent by the client is accepted; approval needs a server-side action.
