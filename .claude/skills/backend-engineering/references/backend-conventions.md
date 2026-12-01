# Backend conventions (as found in the code)

- App factory `app.main:create_app`; settings from `SE_*` environment variables in `app/config.py`.
- Routers are mounted under `/api/v1`; errors are stable string codes (`project_not_found`,
  `version_conflict`), which the web app translates to Persian messages.
- A missing object and another user's object give the same 404.
- Saves use optimistic concurrency with `base_version`; restore appends a new version.
- Projects are soft deleted.
- Passwords use scrypt from the standard library; only token hashes are stored.
- Models forbid extra fields and use strict integer types.

## Adding an engineering API

- Inputs carry units; geometry is integer millimetres.
- Calculations are deterministic functions with tests, separate from the route.
- Responses include the inputs, method and warnings needed to review the result.

## File processing

- Treat every upload as hostile: size limit, type check by content, parse in isolation, timeouts,
  no path from the client used on disk.
- Creating a design in the application must never require uploading a file.

## Known gaps (verify in the handoff)

No registration rate limit or email verification; no IP rate limit; request size limit left to
the web server; expired tokens are not cleaned; the lock file was generated on Linux.
