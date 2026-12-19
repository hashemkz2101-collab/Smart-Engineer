from alembic import context
from sqlalchemy import create_engine

from app.config import Settings
from app.db import Base
from app.modules.project_core import models as _projects  # noqa: F401
from app.modules.user_management import models as _users  # noqa: F401

url = context.config.attributes.get("database_url") or Settings.from_env().database_url
engine = create_engine(url)
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
