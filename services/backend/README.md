# Backend

```bash
pip install -c requirements.lock -e ".[dev]"
export SE_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/smart_engineer
alembic upgrade head
uvicorn --factory app.main:create_app
python scripts/export_openapi.py   # after API changes, then: npm run gen:api
pytest        # API tests wipe the database they point to: use a dedicated test database
```

## Desktop (Windows) mode: SQLite

```bash
python -m app.local_server --data-dir ./data   # 127.0.0.1:18765, SQLite file, migrations run at start
```

One local user is created at first start (`POST /api/v1/local/setup`); registration is disabled.
The Windows installer packages this program as `se-backend.exe` (workflow `windows.yml`).
