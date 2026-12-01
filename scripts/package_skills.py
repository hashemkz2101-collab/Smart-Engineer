#!/usr/bin/env python3
"""Build one ZIP per skill (<name>/SKILL.md inside) plus manifest.json, then verify them."""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
from skills_common import (  # noqa: E402
    DEFAULT_ROOT, EXPECTED, REPO, VERSION, parse_frontmatter, skill_files, validate_root,
    validate_skill,
)


def build_zip(folder: Path, target: Path) -> list[str]:
    """Same input bytes give the same ZIP bytes (fixed order, time and permissions)."""
    names = []
    with zipfile.ZipFile(target, "w") as archive:
        for path in skill_files(folder):
            name = f"{folder.name}/{path.relative_to(folder).as_posix()}"
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes())
            names.append(name)
    return names


def verify_zip(target: Path, name: str) -> list[str]:
    """Extract one ZIP alone into an empty folder and validate what comes out."""
    with zipfile.ZipFile(target) as archive:
        if archive.testzip() is not None:
            return [f"{target.name}: corrupt entry"]
        names = archive.namelist()
        bad = [n for n in names if not n.startswith(f"{name}/") or ".." in n.split("/")
               or "\\" in n]
        if bad or f"{name}/SKILL.md" not in names or len(names) != len(set(names)):
            return [f"{target.name}: wrong structure"]
        with tempfile.TemporaryDirectory() as temp:
            archive.extractall(temp)
            return [f"{target.name}: {e}" for e in validate_skill(Path(temp) / name)[0]]


def source_state(root: Path) -> dict:
    def git(*args):
        try:
            done = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
        except OSError:
            return None
        return done.stdout.strip() if done.returncode == 0 else None

    head, status = git("rev-parse", "HEAD"), git("status", "--porcelain", "--", ".")
    return {"git_head": head, "uncommitted_skill_changes": None if status is None else bool(status)}


def package(root: Path, out: Path, built_at: str | None = None) -> tuple[list[str], dict]:
    errors = validate_root(root)
    if errors:
        return errors, {}
    root_resolved, out_resolved = root.resolve(), out.resolve()
    if out_resolved == root_resolved or root_resolved in out_resolved.parents:
        return ["output folder must be outside the skills folder"], {}
    out.mkdir(parents=True, exist_ok=True)
    if built_at is None:
        epoch = os.environ.get("SOURCE_DATE_EPOCH")
        moment = (datetime.fromtimestamp(int(epoch), timezone.utc) if epoch
                  else datetime.now(timezone.utc))
        built_at = moment.strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = {"package": "smart-engineer-skills", "version": VERSION, "built_at": built_at,
                "source": source_state(root), "skills": []}
    for name in EXPECTED:
        target = out / f"{name}.zip"
        files = build_zip(root / name, target)
        errors += verify_zip(target, name)
        meta, _ = parse_frontmatter((root / name / "SKILL.md").read_text("utf-8"))
        manifest["skills"].append({
            "name": name, "version": VERSION, "built_at": built_at, "file": target.name,
            "sha256": hashlib.sha256(target.read_bytes()).hexdigest(),
            "bytes": target.stat().st_size, "description": meta["description"], "files": files})
    if errors:
        return errors, {}
    (out / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", "utf-8")
    return [], manifest


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--out", type=Path, default=REPO / "dist" / "skills")
    args = parser.parse_args(argv)
    errors, manifest = package(args.root, args.out)
    for error in errors:
        print(f"error: {error}")
    if errors:
        print("no manifest written; do not distribute files in the output folder")
        return 1
    print(f"built and verified {len(manifest['skills'])} ZIP files in {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
