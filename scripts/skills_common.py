"""Shared rules of the Smart Engineer skill package (validate, package, sync).

Runs on Windows and Linux with the standard library; PyYAML is used when installed.
"""
import importlib.util
import json
import re
import sys
from pathlib import Path

VERSION = "1.0.0"
EXPECTED = (
    "smart-engineer-core", "software-architecture", "backend-engineering",
    "frontend-engineering", "cad-bim-engineering", "architectural-design",
    "quantity-surveying", "ai-orchestration", "testing-debugging", "github-devops",
)
REPO = Path(__file__).resolve().parents[1]
DEFAULT_ROOT = REPO / ".claude" / "skills"
NAME = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
RESERVED = ("claude", "anthropic")
# portable profile: Claude.ai help states 200 characters, the open specification allows 1024
MAX_DESCRIPTION = 200
MAX_NAME = 64
MAX_LINES = 500
SPEC_FIELDS = {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
FOLDERS = ("references", "scripts", "assets")
JUNK_DIRS = {"__pycache__", ".pytest_cache", ".ruff_cache"}
JUNK_FILES = {".DS_Store", "Thumbs.db", "desktop.ini"}
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
INLINE = re.compile(r"`((?:references|scripts|assets)/[^`\s]+)")
FENCE = re.compile(r"^```.*?^```", re.MULTILINE | re.DOTALL)


def _secret_scanner():
    path = DEFAULT_ROOT / "github-devops" / "scripts" / "pre_commit_check.py"
    spec = importlib.util.spec_from_file_location("pre_commit_check", path)
    module = importlib.util.module_from_spec(spec)
    previous, sys.dont_write_bytecode = sys.dont_write_bytecode, True
    try:
        spec.loader.exec_module(module)
    finally:
        sys.dont_write_bytecode = previous
    return module.scan_files


def parse_frontmatter(text: str) -> tuple[dict, str]:
    """Return (fields, body). Raises ValueError on anything that is not clearly valid."""
    match = re.match(r"---\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)(.*)", text, re.DOTALL)
    if not match:
        raise ValueError("SKILL.md must start with a '---' frontmatter block")
    block, body = match.groups()
    try:
        import yaml
    except ImportError:
        return _minimal_yaml(block), body
    try:
        data = yaml.safe_load(block)
    except yaml.YAMLError as error:
        raise ValueError(f"invalid YAML: {str(error).splitlines()[0]}") from None
    if not isinstance(data, dict):
        raise ValueError("frontmatter must be a mapping")
    keys = re.findall(r"^([^\s#:][^:]*):", block, re.MULTILINE)
    if len(keys) != len(set(keys)):
        raise ValueError("duplicate frontmatter key")
    return data, body


def _minimal_yaml(block: str) -> dict:
    """Strict subset: one 'key: value' per line, plain or double-quoted string."""
    data = {}
    for line in block.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        match = re.fullmatch(r"([A-Za-z][\w-]*):[ \t]+(.*?)[ \t]*", line)
        if not match:
            raise ValueError("install PyYAML to check this frontmatter syntax")
        key, value = match.groups()
        if key in data:
            raise ValueError("duplicate frontmatter key")
        if value.startswith('"'):
            try:
                value = json.loads(value)
            except ValueError:
                raise ValueError(f"invalid quoted value for {key}") from None
        elif (not value or value[0] in "'[]{}&*!|>%@`#," or ": " in value or " #" in value
              or value.endswith(":")):
            raise ValueError(f"value of {key} must be double-quoted")
        data[key] = value
    return data


def skill_files(folder: Path) -> list[Path]:
    """Files that belong to a skill, in stable order. Caches and OS files are ignored."""
    found = []
    for path in folder.rglob("*"):
        relative = path.relative_to(folder)
        if JUNK_DIRS.intersection(relative.parts) or path.suffix == ".pyc":
            continue
        if path.name in JUNK_FILES:
            continue
        if path.is_symlink() or path.is_file():
            found.append(path)
    return sorted(found, key=lambda p: p.relative_to(folder).as_posix())


def validate_skill(folder: Path) -> tuple[list[str], dict]:
    errors: list[str] = []
    if folder.is_symlink():
        return [f"{folder.name}: skill folder must not be a symbolic link"], {}
    if "SKILL.md" not in [p.name for p in folder.iterdir()]:
        return [f"{folder.name}: SKILL.md is missing (the name is case sensitive)"], {}
    files = skill_files(folder)
    relative = [p.relative_to(folder).as_posix() for p in files]
    for path, name in zip(files, relative):
        if path.is_symlink():
            errors.append(f"{name}: symbolic links are not portable")
        if re.search(r'[<>:"\\|?*\x00-\x1f]', name):
            errors.append(f"{name}: file name is not valid on Windows")
        parts = name.split("/")
        if len(parts) > 1 and parts[0] not in FOLDERS:
            errors.append(f"{name}: only {', '.join(FOLDERS)} folders are used")
        if len(parts) > 2:
            errors.append(f"{name}: keep files one level deep")
    if len({n.lower() for n in relative}) != len(relative):
        errors.append("file names differ only by letter case")
    if errors:
        return [f"{folder.name}: {e}" for e in errors], {}

    texts = {}
    for path, name in zip(files, relative):
        try:
            texts[name] = path.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            if not name.startswith("assets/"):
                errors.append(f"{name}: must be UTF-8 text")
    meta = {}
    try:
        meta, body = parse_frontmatter(texts.get("SKILL.md", ""))
    except ValueError as error:
        errors.append(f"SKILL.md: {error}")
    else:
        name, description = meta.get("name"), meta.get("description")
        if not isinstance(name, str) or not NAME.fullmatch(name) or len(name) > MAX_NAME:
            errors.append("name: required, kebab-case, at most 64 characters")
        elif name != folder.name:
            errors.append(f"name {name!r} differs from the folder name")
        elif any(word in name for word in RESERVED):
            errors.append("name: must not contain a reserved vendor word")
        if not isinstance(description, str) or not description.strip():
            errors.append("description: required")
        elif len(description) > MAX_DESCRIPTION:
            errors.append(f"description: {len(description)} characters, limit {MAX_DESCRIPTION}")
        elif "<" in description or ">" in description:
            errors.append("description: must not contain angle brackets")
        elif "use " not in description.lower():
            errors.append("description: say when to use the skill ('Use when ...')")
        for field in sorted(set(meta) - SPEC_FIELDS, key=str):
            errors.append(f"frontmatter field {field!r} is not in the specification")
        if not body.strip():
            errors.append("SKILL.md: body is empty")
        if len(texts["SKILL.md"].splitlines()) >= MAX_LINES:
            errors.append(f"SKILL.md: keep under {MAX_LINES} lines")

    mentioned = set()
    root = folder.resolve()
    for name, text in texts.items():
        if not name.endswith(".md"):
            continue
        plain = FENCE.sub("", text)
        targets = [(t, (folder / name).parent) for t in LINK.findall(plain)]
        targets += [(t, folder) for t in INLINE.findall(plain)]
        for target, base in targets:
            if re.match(r"[a-z][a-z0-9+.-]*:", target) or target.startswith("#"):
                continue
            resolved = (base / target.split("#")[0]).resolve()
            if root != resolved and root not in resolved.parents:
                errors.append(f"{name}: link {target!r} leaves the skill folder")
            elif not resolved.exists():
                errors.append(f"{name}: missing file {target!r}")
            elif name == "SKILL.md" and resolved.is_file():
                mentioned.add(resolved.relative_to(root).as_posix())
    skill_md = texts.get("SKILL.md", "")
    for name, text in texts.items():
        if name != "SKILL.md" and name not in mentioned and name not in skill_md:
            errors.append(f"{name}: not referenced from SKILL.md")
        try:
            if name.endswith(".py"):
                compile(text, name, "exec")
            elif name.endswith(".json"):
                json.loads(text)
        except (SyntaxError, ValueError) as error:
            errors.append(f"{name}: does not parse ({type(error).__name__})")
    errors += _secret_scanner()(folder, relative)
    return [f"{folder.name}: {e}" for e in errors], meta


def validate_root(root: Path, expected: tuple = EXPECTED) -> list[str]:
    if not root.is_dir():
        return [f"{root}: skills folder not found"]
    errors, names, descriptions = [], {}, {}
    folders = sorted(p for p in root.iterdir() if p.name not in JUNK_FILES)
    for folder in folders:
        if not folder.is_dir():
            errors.append(f"{folder.name}: unexpected file in the skills folder")
            continue
        found, meta = validate_skill(folder)
        errors += found
        for key, seen in (("name", names), ("description", descriptions)):
            value = meta.get(key)
            if isinstance(value, str):
                if value in seen:
                    errors.append(f"{folder.name}: duplicate {key}, also in {seen[value]}")
                seen[value] = folder.name
    present = {f.name for f in folders if f.is_dir()}
    errors += [f"{n}: expected skill is missing" for n in expected if n not in present]
    errors += [f"{n}: not in the expected list (scripts/skills_common.py)"
               for n in sorted(present - set(expected))]
    return errors
