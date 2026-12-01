#!/usr/bin/env python3
"""Read-only snapshot of the Smart Engineer repository state. Standard library only."""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

LIBRARIES = ("ezdxf", "ifcopenshell", "shapely", "three", "reportlab", "openpyxl", "python-docx")


def git(repo: Path, *args: str) -> str:
    try:
        done = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True,
                              encoding="utf-8", timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.rstrip() if done.returncode == 0 else ""


def declared_dependencies(repo: Path) -> dict:
    """Which engineering libraries appear as declared dependencies (not proof of a feature)."""
    names: set[str] = set()
    for manifest in [repo / "package.json", *repo.glob("apps/*/package.json"),
                     *repo.glob("packages/*/package.json")]:
        if manifest.is_file():
            data = json.loads(manifest.read_text("utf-8"))
            for key in ("dependencies", "devDependencies"):
                names.update(data.get(key, {}))
    for manifest in repo.glob("services/*/pyproject.toml"):
        # quoted requirement strings; the name ends at the first version or extra marker
        names.update(re.findall(r'"([A-Za-z0-9_.-]+)(?=[\[<>=~!;" ])',
                                manifest.read_text("utf-8")))
    lowered = {n.lower() for n in names}
    return {lib: lib in lowered for lib in LIBRARIES}


def snapshot(repo: Path) -> dict:
    docs = ("DEVELOPMENT_HANDOFF.md", "CLAUDE.md", "README.md",
            "docs/MASTER_ROADMAP_AND_ARCHITECTURE.md", "docs/PRODUCT_SPEC.md")
    modules = repo / "services/backend/app/modules"
    return {
        "branch": git(repo, "rev-parse", "--abbrev-ref", "HEAD") or None,
        "head": git(repo, "log", "-1", "--format=%H %ad %s", "--date=short") or None,
        "uncommitted": git(repo, "status", "--porcelain").splitlines(),
        "recent_commits": git(repo, "log", "-5", "--format=%h %s").splitlines(),
        "documents": {d: (repo / d).is_file() for d in docs},
        "backend_modules": sorted(p.name for p in modules.iterdir()
                                  if (p / "__init__.py").is_file()) if modules.is_dir() else [],
        "packages": sorted(p.parent.name for p in repo.glob("packages/*/package.json")),
        "apps": sorted(p.parent.name for p in repo.glob("apps/*/package.json")),
        "declared_libraries": declared_dependencies(repo),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="repository root")
    repo = Path(parser.parse_args().repo).resolve()
    if not (repo / "DEVELOPMENT_HANDOFF.md").is_file():
        print(f"error: {repo} does not look like the Smart Engineer root", file=sys.stderr)
        return 2
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(snapshot(repo), indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
