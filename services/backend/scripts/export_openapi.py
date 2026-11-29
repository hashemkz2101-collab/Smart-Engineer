"""Writes the API contract to contracts/openapi.json (run from services/backend)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

TARGET = Path(__file__).parents[3] / "contracts" / "openapi.json"


def contract() -> dict:
    # no database connection is opened while building the schema
    return create_app(Settings(database_url="postgresql+psycopg://x:x@localhost/x")).openapi()


if __name__ == "__main__":
    TARGET.parent.mkdir(exist_ok=True)
    TARGET.write_text(
        json.dumps(contract(), indent=2, sort_keys=True, ensure_ascii=False) + "\n", "utf-8"
    )
    print(TARGET)
