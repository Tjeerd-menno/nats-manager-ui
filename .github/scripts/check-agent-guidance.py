#!/usr/bin/env python3
"""Fail when hand-written agent guidance names a path that does not exist or a
package version that differs from the one the repo pins.

Run from the repository root: python3 .github/scripts/check-agent-guidance.py
"""
from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "src/NatsManager.Frontend"

# Hand-written agent guidance.
GUIDANCE = [
    ROOT / "AGENTS.md",
    ROOT / ".github/copilot-instructions.md",
    *sorted((ROOT / ".github/instructions").glob("*.md")),
    *sorted((ROOT / ".github/skills").rglob("*.md")),
]

PATH_RE = re.compile(r"(?<![\w/.@-])((?:\.github|\.agents|\.specify|src|tests|docs|specs)/[\w./-]*[\w-])")
# In the next two patterns everything after the leading run is optional, so a run
# never fails and is never rescanned from each of its characters.
# A token, plus the version that follows it, if any (see named_versions).
TOKEN_RE = re.compile(r"[\w.@/-]+(?=(?:\s+v?(\d+\.\d+\.\d+)\b)?)")
NAME_START_RE = re.compile(r"@?[A-Za-z]")
# A number, plus the rest of the version it starts, if any (see first_version).
NUMBER_RE = re.compile(r"\d+(\.\d+\.\d+)?")
# Terms from SmartLab (smart-lab-monorepo), whose guidance has been copied in by
# mistake before. Each alternative is a literal whole word (smart-lab-ui and
# SmartLab.Api match, smartlabel does not), so nothing backtracks.
FOREIGN_RE = re.compile(r"\b(?:smart-?lab|comecer|autofixture|pnpm\s+exec\s+nx)\b", re.IGNORECASE)


def first_version(spec: str) -> str | None:
    """Return the first 1.2.3 in a package.json version range."""
    return next((number[0] for number in NUMBER_RE.finditer(spec) if number[1]), None)


def pinned_versions() -> dict[str, str]:
    pins: dict[str, str] = {}
    package = json.loads((FRONTEND / "package.json").read_text(encoding="utf-8"))
    for section in ("dependencies", "devDependencies"):
        for name, spec in package.get(section, {}).items():
            version = first_version(spec)
            if version:
                pins[name.lower()] = version
    props = ET.parse(ROOT / "Directory.Packages.props")
    for item in props.iter("PackageVersion"):
        pins[item.get("Include", "").lower()] = item.get("Version", "")
    return pins


def path_exists(candidate: str) -> bool:
    candidate = candidate.rstrip(".")
    return any((base / candidate).exists() for base in (ROOT, FRONTEND))


def named_versions(line: str) -> Iterator[tuple[str, str]]:
    """Yield each (name, version) pair written as "name 1.2.3" or "name v1.2.3"."""
    consumed = 0  # end of the previous pair; a version is not also the next name
    for token in TOKEN_RE.finditer(line):
        start = NAME_START_RE.search(line, max(token.start(), consumed), token.end())
        if start and token[1]:
            yield line[start.start():token.end()], token[1]
            consumed = token.end(1)


def missing_paths(line: str) -> Iterator[str]:
    for path in PATH_RE.findall(line):
        if "..." not in path and not path_exists(path):
            yield f"names '{path}', which does not exist"


def stale_versions(line: str, pins: dict[str, str]) -> Iterator[str]:
    for name, version in named_versions(line):
        pinned = pins.get(name.lower())
        if pinned and pinned != version:
            yield (
                f"says {name} {version}, but the repo pins {pinned}; "
                "drop the version or update it"
            )


def foreign_terms(line: str) -> Iterator[str]:
    for term in FOREIGN_RE.findall(line):
        yield (
            f"mentions '{term}', which belongs to another repository; "
            "remove or adapt guidance copied from elsewhere"
        )


def check_doc(doc: Path, pins: dict[str, str]) -> Iterator[str]:
    rel = doc.relative_to(ROOT)
    for number, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
        for problem in (*missing_paths(line), *stale_versions(line, pins), *foreign_terms(line)):
            yield f"{rel}:{number}: {problem}"


def main() -> int:
    pins = pinned_versions()
    failures = [failure for doc in GUIDANCE for failure in check_doc(doc, pins)]
    for failure in failures:
        print(failure)
    if failures:
        print(f"{len(failures)} stale claim(s) in agent guidance")
        return 1
    print(f"agent guidance OK ({len(GUIDANCE)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
