# Backend

```bash
pip install -e ".[dev]"
export SE_DATABASE_URL=postgresql+psycopg://USER:PASSWORD@localhost:5432/smart_engineer
alembic upgrade head
uvicorn --factory app.main:create_app
pytest        # API tests wipe the database they point to: use a dedicated test database
```
