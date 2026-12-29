"""Verify the guidance check against a small repository with pinned dependencies."""

import io
import tempfile
import unittest
from contextlib import redirect_stdout
from importlib import import_module
from pathlib import Path
from unittest.mock import patch

guidance = import_module("check-agent-guidance")


class AgentGuidanceTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        frontend = root / "src/NatsManager.Frontend"
        (frontend / "src").mkdir(parents=True)
        (frontend / "src/App.tsx").touch()
        (frontend / "package.json").write_text(
            '{"dependencies":{"@ui/core":"^2.3.4"},"devDependencies":{"runner":"~1.0.2"}}'
        )
        (root / "Directory.Packages.props").write_text(
            '<Project><PackageVersion Include="NATS.Net" Version="2.7.1"/></Project>'
        )
        self.doc = root / "AGENTS.md"
        self.enterContext(patch.multiple(guidance, ROOT=root, FRONTEND=frontend, GUIDANCE=[self.doc]))

    def check(self, text, expected_exit):
        self.doc.write_text(text, encoding="utf-8")
        with redirect_stdout(io.StringIO()) as output:
            self.assertEqual(guidance.main(), expected_exit)
        return output.getvalue()

    def test_accepts_root_and_frontend_paths_and_matching_versions(self):
        result = self.check(
            "See src/NatsManager.Frontend/package.json and src/App.tsx.\n"
            "Use @ui/core v2.3.4, runner 1.0.2 and NATS.Net 2.7.1.", 0
        )
        self.assertIn("agent guidance OK", result)

    def test_reports_all_stale_claims_with_line_numbers(self):
        result = self.check(
            "See tests/Missing.cs.\n@ui/core 1.0.0, runner v1.0.0 and nats.net 2.7.0\nSmartLab.Api", 1
        )
        self.assertIn("AGENTS.md:1: names 'tests/Missing.cs'", result)
        self.assertIn("AGENTS.md:2: says @ui/core 1.0.0, but the repo pins 2.3.4", result)
        self.assertIn("AGENTS.md:2: says runner 1.0.0, but the repo pins 1.0.2", result)
        self.assertIn("AGENTS.md:2: says nats.net 2.7.0, but the repo pins 2.7.1", result)
        self.assertIn("AGENTS.md:3: mentions 'SmartLab'", result)
        self.assertIn("5 stale claim(s)", result)

    def test_ignores_path_placeholders_unpinned_names_and_partial_words(self):
        self.check("src/.../Example.cs, unknown 9.9.9 and smartlabel", 0)
