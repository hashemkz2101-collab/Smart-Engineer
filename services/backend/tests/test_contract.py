import json
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

from scripts.export_openapi import TARGET, contract  # noqa: E402


def test_committed_contract_matches_the_api():
    assert json.loads(Path(TARGET).read_text("utf-8")) == contract(), (
        "run: python scripts/export_openapi.py && npm run gen:api"
    )
