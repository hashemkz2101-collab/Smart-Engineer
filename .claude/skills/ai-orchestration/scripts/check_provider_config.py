#!/usr/bin/env python3
"""Offline check of an AI provider configuration. Makes no network call; prints no secret."""
import argparse
import json
import os
import re
import sys
from datetime import date
from urllib.parse import urlsplit

TYPES = {"anthropic", "qwen_api", "qwen_local", "other"}
PROVIDER_KEYS = {"id", "type", "enabled", "model", "base_url", "api_key_env",
                 "region_policy_checked_on", "capabilities"}
PLACEHOLDER = "SET_FROM_CONFIG"
ENV_NAME = re.compile(r"(?=.*_)[A-Z][A-Z0-9_]{2,100}")
KEY_LIKE = re.compile(r"\bsk-[A-Za-z0-9_-]{16,}")


def is_date(value):
    try:
        return isinstance(value, str) and date.fromisoformat(value) <= date.today()
    except ValueError:
        return False


def check(config, env=None):
    errors, warnings = [], []
    providers = config.get("providers") if isinstance(config, dict) else None
    if not isinstance(providers, list) or not providers:
        return ["providers: a non-empty list is required"], warnings
    if KEY_LIKE.search(json.dumps(config)):
        errors.append("a value looks like an API key; keys belong in environment variables")
    known = {}
    for index, p in enumerate(providers):
        if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not p["id"]:
            errors.append(f"providers[{index}]: needs a string id")
            continue
        pid = p["id"]
        if pid in known:
            errors.append(f"{pid}: duplicate id")
        known[pid] = p
        # unknown keys are rejected, so a pasted key cannot hide under a new name
        for extra in sorted(set(p) - PROVIDER_KEYS):
            errors.append(f"{pid}: unknown field {extra!r}")
        if p.get("type") not in TYPES:
            errors.append(f"{pid}: type must be one of {sorted(TYPES)}")
        if type(p.get("enabled")) is not bool:
            errors.append(f"{pid}: enabled must be true or false")
        key_env = p.get("api_key_env")
        if key_env is not None and not (isinstance(key_env, str) and ENV_NAME.fullmatch(key_env)):
            errors.append(f"{pid}: api_key_env must be an environment variable NAME")
            key_env = None
        url = p.get("base_url")
        parts = urlsplit(url) if isinstance(url, str) and url != PLACEHOLDER else None
        if parts is not None:
            if parts.username or parts.password or parts.query:
                errors.append(f"{pid}: base_url must not contain credentials or a query")
            local = parts.hostname in ("127.0.0.1", "localhost", "::1")
            if parts.scheme != "https" and not (parts.scheme == "http" and local):
                errors.append(f"{pid}: base_url must use https (http only for localhost)")
        capabilities = p.get("capabilities", {})
        if not isinstance(capabilities, dict):
            errors.append(f"{pid}: capabilities must be an object")
        if p.get("enabled") is True:
            for field in ("model", "base_url"):
                if not p.get(field) or p.get(field) == PLACEHOLDER:
                    errors.append(f"{pid}: enabled but {field} is not configured")
            if p.get("type") in ("anthropic", "qwen_api") and not key_env:
                errors.append(f"{pid}: enabled remote provider needs api_key_env")
            if p.get("type") == "anthropic" and not is_date(p.get("region_policy_checked_on")):
                errors.append(f"{pid}: record region_policy_checked_on (YYYY-MM-DD) before enabling")
            if env is not None and key_env and not env.get(key_env):
                errors.append(f"{pid}: environment variable {key_env} is not set")
    routing = config.get("routing")
    if not isinstance(routing, dict) or not routing:
        errors.append("routing: a non-empty object is required")
        return errors, warnings
    for task, route in routing.items():
        order = route.get("order") if isinstance(route, dict) else None
        if not isinstance(order, list) or not order:
            errors.append(f"routing.{task}: order must be a non-empty list")
            continue
        for pid in order:
            if pid not in known:
                errors.append(f"routing.{task}: unknown provider {pid!r}")
        if route.get("sensitive") and route.get("independent_validation") is not True:
            errors.append(f"routing.{task}: sensitive task needs independent_validation true")
        usable = []
        for pid in order:
            p = known.get(pid)
            if not p or p.get("enabled") is not True:
                continue
            caps = p.get("capabilities") if isinstance(p.get("capabilities"), dict) else {}
            if all(isinstance(caps.get(c), dict) and is_date(caps[c].get("verified_on"))
                   for c in route.get("requires", [])):
                usable.append(pid)
        if not usable:
            warnings.append(f"routing.{task}: no enabled provider with verified capabilities")
    return errors, warnings


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config")
    parser.add_argument("--check-env", action="store_true",
                        help="require key variables of enabled providers to be set")
    args = parser.parse_args(argv)
    try:
        with open(args.config, encoding="utf-8") as handle:
            errors, warnings = check(json.load(handle), os.environ if args.check_env else None)
    except (OSError, ValueError, TypeError, AttributeError) as error:
        print(f"error: cannot check the file: {type(error).__name__}", file=sys.stderr)
        return 2
    for item in warnings:
        print(f"warning: {item}")
    for item in errors:
        print(f"error: {item}")
    print("config is invalid" if errors else "config is structurally valid (no connection tested)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
