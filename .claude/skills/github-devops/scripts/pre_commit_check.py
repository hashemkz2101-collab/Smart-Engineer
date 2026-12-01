#!/usr/bin/env python3
"""Looks for secrets and forbidden files in changed (or all) repository files. Read-only.

Pattern based: a clean result does not prove that no secret exists.
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

PATTERNS = {
    "private key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "API key": re.compile(r"\bsk-[A-Za-z0-9_-]{20,}"),
    "GitHub token": re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})"),
    "AWS access key": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "assigned secret": re.compile(
        r"(?i)\b[A-Z0-9_]*(?:api[_-]?key|secret|password|token)[A-Z0-9_]*[\"']?\s*[:=]\s*"
        r"[\"']([A-Za-z0-9+/_=-]{20,})[\"']"),
    "credentials in URL": re.compile(r"[a-z][a-z0-9+.-]*://[^\s/:@\"']+:([^\s/@\"'{$<]{6,})@"),
}
# documented dummy values already used by this repository
ALLOWED_VALUES = {"PASSWORD", "ci-only-password", "correct-horse-battery", "a-brand-new-password"}
# a configuration may name the environment variable that holds a secret
ENV_VAR_NAME = re.compile(r"[A-Z][A-Z0-9]*(_[A-Z0-9]+)+")
FORBIDDEN = re.compile(r"(^|/)(\.env(\.(?!example$)[^/]+)?|[^/]+\.(pem|key|jks|keystore|dump|sql\.gz))$")
MAX_BYTES = 2_000_000


def scan_text(text: str) -> list[tuple[int, str]]:
    findings = []
    for number, line in enumerate(text.splitlines(), 1):
        for name, pattern in PATTERNS.items():
            for match in pattern.finditer(line):
                value = match.group(1) if match.groups() else match.group(0)
                if value not in ALLOWED_VALUES and not ENV_VAR_NAME.fullmatch(value):
                    findings.append((number, name))
    return findings


def scan_files(root: Path, names: list[str]) -> list[str]:
    """Messages name file, line and kind only; the matched value is never printed."""
    problems = []
    for name in names:
        path = root / name
        if FORBIDDEN.search(name.replace("\\", "/")):
            problems.append(f"{name}: file type must not be committed")
        if path.is_symlink() or not path.is_file():
            continue
        if path.stat().st_size > MAX_BYTES:
            problems.append(f"{name}: larger than {MAX_BYTES} bytes, not scanned")
            continue
        text = path.read_bytes().decode("utf-8", errors="replace")
        problems += [f"{name}:{line}: possible {kind}" for line, kind in scan_text(text)]
    return problems


def git_files(repo: Path, everything: bool) -> list[str]:
    def run(*args):
        out = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, check=True)
        return [n for n in out.stdout.decode("utf-8", errors="surrogateescape").split("\0") if n]

    others = run("ls-files", "-z", "--others", "--exclude-standard")
    if everything:
        return sorted(set(run("ls-files", "-z") + others))
    changed = run("diff", "-z", "--name-only", "HEAD")
    staged = run("diff", "-z", "--name-only", "--cached")
    return sorted(set(changed + staged + others))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".")
    parser.add_argument("--all", action="store_true", help="scan every tracked and new file")
    args = parser.parse_args(argv)
    try:
        repo = Path(args.repo).resolve()
        top = subprocess.run(["git", "-C", str(repo), "rev-parse", "--show-toplevel"],
                             capture_output=True, text=True, check=True).stdout.strip()
        repo = Path(top)
        names = git_files(repo, args.all)
    except (OSError, subprocess.CalledProcessError):
        print("error: not a Git repository or git is unavailable", file=sys.stderr)
        return 2
    problems = scan_files(repo, names)
    for item in problems:
        print(item)
    print(f"scanned {len(names)} files: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
