# Git and CI

CI is `.github/workflows/ci.yml`: jobs `model`, `skills` (Linux and Windows), `backend`, `web`, `windows`, `e2e`, on pushes to
`main`, pull requests and manual start. `repo:scripts/ci-run.sh` exposes failing output as annotations.

## Review checklist

- Scope matches the request; no unrelated files.
- Generated files match their source.
- Migrations are new files; no data loss.
- No secret, dump, key or `.env` file. The repository is public.
- New dependency has a recorded license and a lock file update.
- Workflow changes keep least-privilege permissions.

## Versions and releases

No release process or tags are established. Propose version, changelog, build artifacts, rollback
and database backup steps, and wait for approval. Repository license is not chosen; raise this
before distribution or before adding copyleft code.
