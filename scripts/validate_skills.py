#!/usr/bin/env python3
"""Validate every skill in .claude/skills. Exit 0 when valid, 1 otherwise."""
import argparse
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from skills_common import DEFAULT_ROOT, EXPECTED, validate_root  # noqa: E402


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    args = parser.parse_args(argv)
    errors = validate_root(args.root)
    for error in errors:
        print(f"error: {error}")
    print(f"{len(errors)} error(s); expected skills: {len(EXPECTED)}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
