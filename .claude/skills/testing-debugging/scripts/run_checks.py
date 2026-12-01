#!/usr/bin/env python3
"""Runs the repository checks that this machine can run and reports the rest as SKIPPED."""
import argparse
import importlib.util
import os
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit


def plan(repo: Path, allow_db_wipe: bool, env: dict) -> list[tuple]:
    """(name, command or None, working directory, reason when skipped, extra environment)"""
    backend = repo / "services/backend"
    npm = shutil.which("npm")
    node_ready = npm and (repo / "node_modules").is_dir()
    no_node = "npm or node_modules missing (run npm ci)"

    def has(module):
        return importlib.util.find_spec(module) is not None

    steps = [
        ("typescript tests", [npm, "test"] if node_ready else None, repo, no_node, {}),
        ("web build", [npm, "run", "build:web"] if node_ready else None, repo, no_node, {}),
        ("ruff", [sys.executable, "-m", "ruff", "check", "."] if has("ruff") else None,
         backend, "ruff not installed", {}),
    ]
    unit = ["tests/test_building_model.py", "tests/test_security.py"]
    if (backend / "tests/test_dxf_convert.py").is_file():
        unit.append("tests/test_dxf_convert.py")
    steps.append(("backend unit tests",
                  [sys.executable, "-m", "pytest", "-q", *unit]
                  if has("pytest") and has("pydantic") else None,
                  backend, "pytest or pydantic not installed", {"SE_DATABASE_URL": ""}))
    url = env.get("SE_DATABASE_URL", "")
    database = urlsplit(url).path.lstrip("/")
    reason = None
    if not allow_db_wipe:
        reason = "clears the database; pass --allow-db-wipe"
    elif "test" not in database.lower():
        reason = "SE_DATABASE_URL must name a database containing 'test'"
    elif not all(has(m) for m in ("pytest", "fastapi", "sqlalchemy", "alembic", "psycopg")):
        reason = "backend dependencies not installed"
    steps.append(("backend API and contract tests",
                  None if reason else [sys.executable, "-m", "pytest", "-q", "tests/test_api.py",
                                       "tests/test_contract.py"], backend, reason, {}))
    skill_tests = repo / "tests/skills"
    steps.append(("skill system tests",
                  [sys.executable, "-m", "unittest", "discover", "-s", "tests/skills"]
                  if skill_tests.is_dir() else None, repo, "tests/skills not present", {}))
    steps.append(("browser end-to-end", None, repo,
                  "needs running API, database and web server; see .github/workflows/ci.yml", {}))
    return steps


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".")
    parser.add_argument("--list", action="store_true", help="show the plan without running")
    parser.add_argument("--allow-db-wipe", action="store_true")
    args = parser.parse_args(argv)
    repo = Path(args.repo).resolve()
    if not (repo / "services/backend").is_dir():
        print("error: --repo must be the Smart Engineer root", file=sys.stderr)
        return 2
    results = []
    for name, command, cwd, reason, extra in plan(repo, args.allow_db_wipe, dict(os.environ)):
        if command is None:
            results.append((name, "SKIPPED", reason))
        elif args.list:
            results.append((name, "PLANNED", " ".join(command)))
        else:
            print(f"--- {name}", flush=True)
            try:
                code = subprocess.run(command, cwd=cwd, env={**os.environ, **extra},
                                      timeout=1800).returncode
                results.append((name, "PASS" if code == 0 else "FAIL", f"exit {code}"))
            except (OSError, subprocess.TimeoutExpired) as error:
                results.append((name, "FAIL", type(error).__name__))
    print("\nSummary")
    for name, status, note in results:
        print(f"{status:8} {name}: {note}")
    if any(r[1] == "FAIL" for r in results):
        return 1
    return 3 if any(r[1] == "SKIPPED" for r in results) and not args.list else 0


if __name__ == "__main__":
    sys.exit(main())
