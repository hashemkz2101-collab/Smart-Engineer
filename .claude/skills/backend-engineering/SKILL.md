---
name: backend-engineering
description: "Python backend work: FastAPI, Pydantic, SQLAlchemy, Alembic, PostgreSQL, auth, file processing, validation, engineering APIs. Use when changing server code or the database."
---

# Backend engineering

Established stack in `repo:services/backend`: Python (3.11 or newer; CI uses 3.12), FastAPI,
Pydantic 2, SQLAlchemy 2, Alembic, PostgreSQL via psycopg. Do not replace any of it without a
written reason and owner approval. SQLite is not supported by the current tests or settings;
adding it for local use is a design decision, not a configuration change.

## Procedure

1. Read the module you change and its tests.
2. Define request and response schemas; reject unknown or oversized input.
3. Check ownership on the server before reading or writing an object.
4. Database change: add a new Alembic migration. Never edit an applied one. Never run a migration
   against a database that is not clearly a test or local database without permission.
5. Test, then regenerate the API contract if the API changed.

## Commands (run in `repo:services/backend`)

```
pip install -c requirements.lock -e ".[dev]"
ruff check .
pytest
python scripts/export_openapi.py
```

API tests truncate and migrate the database in `SE_DATABASE_URL`. Point it only at a disposable
test database. Without it they are skipped, which is not a pass.

Conventions and security points: [backend conventions](references/backend-conventions.md).
