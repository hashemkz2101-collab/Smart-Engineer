# Backend

```bash
pip install -c requirements.lock -e ".[dev]"
export SE_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/smart_engineer
alembic upgrade head
uvicorn --factory app.main:create_app
python scripts/export_openapi.py   # after API changes, then: npm run gen:api
pytest        # API tests wipe the database they point to: use a dedicated test database
```
