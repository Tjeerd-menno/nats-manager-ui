"""Translate NuGet restore results to GitHub dependency submission manifests."""

import json
import sys
from pathlib import Path

# Match Component Detection's runtime asset and analyzer rules.
ASSET_GROUPS = ("runtime", "runtimeTargets", "resource", "native", "contentFiles", "build", "buildMultiTargeting")


def scope(package, library):
    if any(Path(path).name != "_._" for group in ASSET_GROUPS for path in package.get(group, ())):
        return "runtime"
    for path in library.get("files", ()):
        if path.startswith("analyzers/") and path.lower().endswith(".dll") and not path.lower().endswith(".resources.dll"):
            return "runtime"
    return "development"


def resolved_packages(assets):
    # Every project currently restores one target. Fail rather than silently dropping a second graph.
    (target,) = assets["targets"].values()
    (framework,) = assets["project"]["frameworks"].values()
    direct = {name.lower() for name in framework.get("dependencies", {})}
    packages = {key: item for key, item in target.items() if item["type"] == "package"}
    urls = {key.split("/")[0].lower(): "pkg:nuget/" + key.replace("/", "@") for key in packages}
    if missing := direct - urls.keys():
        raise ValueError(f"Direct packages missing from restore: {sorted(missing)}")

    resolved = {}
    for key, package in packages.items():
        name = key.split("/")[0].lower()
        url = urls[name]
        resolved[url] = {
            "package_url": url,
            "relationship": "direct" if name in direct else "indirect",
            "scope": scope(package, assets["libraries"].get(key, {})),
            "dependencies": [urls[child.lower()] for child in package.get("dependencies", {})],
        }
    return resolved


def manifests(projects):
    result = {}
    for project in projects:
        path = Path(project).parent / "obj/project.assets.json"
        assets = json.loads(path.read_text(encoding="utf-8-sig"))
        result[project] = {
            "name": project,
            "file": {"source_location": project},
            "resolved": resolved_packages(assets),
        }
    if not any(item["resolved"] for item in result.values()):
        raise ValueError("Restore produced no packages")
    return result


if __name__ == "__main__":
    json.dump(manifests(sys.argv[1:]), sys.stdout)
