"""Exercise the dependency graph against small NuGet restore results."""

import json
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path

from nuget_graph import manifests


def package(**assets):
    return {"type": "package", **assets}


class NuGetGraphTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(chdir(self.enterContext(tempfile.TemporaryDirectory())))
        self.project = "src/App/App.csproj"
        self.assets = Path("src/App/obj/project.assets.json")
        self.assets.parent.mkdir(parents=True)

    def restore(self, target, direct=(), libraries=None):
        self.assets.write_text(json.dumps({
            "targets": {"net10.0": target},
            "libraries": libraries or {},
            "project": {
                "restore": {"sdkAnalysisLevel": "11.0.100"},
                "frameworks": {"net10.0": {"dependencies": {name: {} for name in direct}}},
            },
        }))

    def test_submits_resolved_packages_and_edges_without_sdk_or_project_nodes(self):
        self.restore({
            "Example/2.1.0": package(dependencies={"child": "[1.0,2.0)"}, runtime={"lib/a.dll": {}}),
            "Child/1.5.0": package(runtime={"lib/_._": {}}),
            "Local/1.0.0": {"type": "project", "dependencies": {"Other": "3.0.0"}},
            "Other/3.0.0": package(),
        }, ["example"], {"Other/3.0.0": {"files": ["analyzers/dotnet/cs/a.dll"]}})
        graph = manifests([self.project])[self.project]
        self.assertEqual(graph["file"]["source_location"], self.project)
        parent, child, other = ("pkg:nuget/Example@2.1.0", "pkg:nuget/Child@1.5.0", "pkg:nuget/Other@3.0.0")
        self.assertEqual(graph["resolved"], {
            parent: {"package_url": parent, "relationship": "direct", "scope": "runtime", "dependencies": [child]},
            child: {"package_url": child, "relationship": "indirect", "scope": "development", "dependencies": []},
            other: {"package_url": other, "relationship": "indirect", "scope": "runtime", "dependencies": []},
        })

    def test_accepts_empty_domain_but_rejects_empty_snapshot(self):
        self.restore({})
        with self.assertRaisesRegex(ValueError, "no packages"):
            manifests([self.project])
        path = Path("tests/obj/project.assets.json")
        path.parent.mkdir(parents=True)
        self.assets.rename(path)
        self.restore({"Example/1.0.0": package()}, ["Example"])
        self.assertEqual(manifests([self.project, "tests/Test.csproj"])["tests/Test.csproj"]["resolved"], {})

    def test_fails_when_a_project_was_not_restored(self):
        with self.assertRaises(FileNotFoundError):
            manifests([self.project])

    def test_rejects_missing_direct_and_transitive_packages(self):
        self.restore({"Other/1.0.0": package()}, ["Missing"])
        with self.assertRaisesRegex(ValueError, "missing"):
            manifests([self.project])
        self.restore({"Other/1.0.0": package(dependencies={"Missing": "1.0.0"})})
        with self.assertRaises(KeyError):
            manifests([self.project])
