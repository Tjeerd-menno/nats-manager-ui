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
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "src/NatsManager.Frontend"

# Hand-written guidance only. Spec-kit's generated agents, prompts and skills
# (.github/agents, .github/prompts, .agents/skills) carry template examples.
GUIDANCE = [
    ROOT / "AGENTS.md",
    ROOT / ".github/copilot-instructions.md",
    *sorted((ROOT / ".github/instructions").glob("*.md")),
    *sorted((ROOT / ".github/skills").rglob("*.md")),
]

PATH_RE = re.compile(r"(?<![\w/.@-])((?:\.github|\.agents|\.specify|src|tests|docs|specs)/[\w./-]*[\w-])")
VERSION_RE = re.compile(r"(@?[A-Za-z][\w.@/-]*)\s+v?(\d+\.\d+\.\d+)\b")


def pinned_versions() -> dict[str, str]:
    pins: dict[str, str] = {}
    package = json.loads((FRONTEND / "package.json").read_text(encoding="utf-8"))
    for section in ("dependencies", "devDependencies"):
        for name, spec in package.get(section, {}).items():
            match = re.search(r"\d+\.\d+\.\d+", spec)
            if match:
                pins[name.lower()] = match.group(0)
    props = ET.parse(ROOT / "Directory.Packages.props")
    for item in props.iter("PackageVersion"):
        pins[item.get("Include", "").lower()] = item.get("Version", "")
    return pins


def path_exists(candidate: str) -> bool:
    candidate = candidate.rstrip(".")
    return any((base / candidate).exists() for base in (ROOT, FRONTEND))


def main() -> int:
    pins = pinned_versions()
    failures: list[str] = []
    for doc in GUIDANCE:
        rel = doc.relative_to(ROOT)
        for number, line in enumerate(doc.read_text(encoding="utf-8").splitlines(), 1):
            for path in PATH_RE.findall(line):
                if "..." not in path and not path_exists(path):
                    failures.append(f"{rel}:{number}: names '{path}', which does not exist")
            for name, version in VERSION_RE.findall(line):
                pinned = pins.get(name.lower())
                if pinned and pinned != version:
                    failures.append(
                        f"{rel}:{number}: says {name} {version}, but the repo pins {pinned}; "
                        "drop the version or update it"
                    )
    for failure in failures:
        print(failure)
    if failures:
        print(f"{len(failures)} stale claim(s) in agent guidance")
        return 1
    print(f"agent guidance OK ({len(GUIDANCE)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
