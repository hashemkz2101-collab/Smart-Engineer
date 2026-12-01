# Test matrix

| Change | Minimum |
|---|---|
| Model or geometry | TypeScript and Python tests with shared golden cases |
| CAD operation | engine tests including degenerate input; e2e if user visible |
| API route | API test with authorization failure cases; contract test; regenerate types |
| Migration | upgrade, downgrade on a test database, model comparison, data preservation case |
| UI | build, e2e step, manual screen check |
| Windows | CI Windows job; real install test before release |
| Auth or files | abuse cases: limits, other user's object, malformed and huge input |
| AI | adapter tests with fake responses, timeout and invalid-output cases; no live key in tests |

## Existing commands

- `npm test` (model, CAD engine, API client), `npm run build:web`
- `ruff check .` and `pytest` in `services/backend`
- `python tests/e2e/test_web.py <screenshot path>` with both servers running (see `ci.yml`)

## Known untested areas (check the handoff)

Touch and mobile, Firefox and Safari, large models, real SMTP, installer on Windows, deployment.
