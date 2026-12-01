#!/usr/bin/env python3
"""Check the skills and install them into a skills folder (for example ~/.claude/skills).

Without --apply nothing is written. A target skill that differs is never overwritten unless
--force is given, and then its old folder is moved to a backup first. Other skills in the
target are left alone. Exit: 0 in sync, 1 changes pending, 2 invalid source or conflict.
"""
import argparse
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
from skills_common import (  # noqa: E402
    DEFAULT_ROOT, EXPECTED, parse_frontmatter, skill_files, validate_root,
)


def content(folder: Path) -> dict:
    # line endings are ignored so that a Windows checkout is not reported as different
    return {p.relative_to(folder).as_posix(): p.read_bytes().replace(b"\r\n", b"\n")
            for p in skill_files(folder)}


def plan(root: Path, target: Path) -> tuple[dict, list[str]]:
    states, conflicts = {}, []
    if target.is_dir():
        for other in sorted(target.iterdir()):
            if other.name.lower() in EXPECTED and other.name not in EXPECTED:
                conflicts.append(f"{other.name}: differs from an expected name only by case")
            manifest = other / "SKILL.md"
            if not manifest.is_file():
                continue
            try:
                name = parse_frontmatter(manifest.read_text("utf-8"))[0].get("name")
            except (ValueError, OSError):
                continue
            if name in EXPECTED and name != other.name:
                conflicts.append(f"{other.name}: another folder already declares the name {name}")
    for name in EXPECTED:
        destination = target / name
        if destination.is_symlink() or (destination.exists() and not destination.is_dir()):
            conflicts.append(f"{name}: target is a link or a file; resolve it by hand")
            states[name] = "blocked"
        elif not destination.exists():
            states[name] = "new"
        elif content(destination) == content(root / name):
            states[name] = "same"
        else:
            states[name] = "different"
    return states, conflicts


def install(root: Path, target: Path, states: dict) -> Path | None:
    backup = None
    target.mkdir(parents=True, exist_ok=True)
    for name, state in states.items():
        if state == "same":
            continue
        destination = target / name
        if state == "different":
            if backup is None:
                stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
                # next to the target, so the backup is not loaded as a skill
                backup = target.parent / f"{target.name}-backup-{stamp}"
                backup.mkdir()
            shutil.move(str(destination), str(backup / name))
        for path in skill_files(root / name):
            copy = destination / path.relative_to(root / name)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, copy)
    return backup


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--target", type=Path, help="skills folder to compare with or install into")
    parser.add_argument("--apply", action="store_true", help="write the changes")
    parser.add_argument("--force", action="store_true",
                        help="replace differing skills after backing them up")
    args = parser.parse_args(argv)
    errors = validate_root(args.root)
    for error in errors:
        print(f"error: {error}")
    if errors:
        return 2
    if args.target is None:
        if args.apply:
            print("error: --apply needs --target")
            return 2
        print(f"source is complete and valid: {len(EXPECTED)} skills ready to install")
        return 0
    root, target = args.root.resolve(), args.target.expanduser().resolve()
    if target == root or root in target.parents or target in root.parents:
        if target == root:
            print("target is the source folder: nothing to synchronise")
            return 0
        print("error: source and target must not contain each other")
        return 2
    states, conflicts = plan(root, target)
    for name, state in states.items():
        print(f"{state:10} {name}")
    different = [n for n, s in states.items() if s == "different"]
    if different and not args.force:
        conflicts.append(f"{len(different)} skill(s) differ; review them, then use --force")
    for conflict in conflicts:
        print(f"conflict: {conflict}")
    if conflicts:
        return 2
    if all(s == "same" for s in states.values()):
        print("in sync")
        return 0
    if not args.apply:
        print("dry run: use --apply to write")
        return 1
    backup = install(root, target, states)
    if backup:
        print(f"previous versions moved to {backup}")
    print("installed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
