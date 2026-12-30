"""Exercise the coverage summary against small LCOV and Visual Studio reports."""

import io
import runpy
import tempfile
import unittest
from contextlib import chdir, redirect_stdout
from pathlib import Path

SCRIPT = Path(__file__).with_name("coverage-summary.py").resolve()


class CoverageSummaryTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(chdir(self.enterContext(tempfile.TemporaryDirectory())))
        self.lcov = Path("src/NatsManager.Frontend/coverage/lcov.info")
        self.lcov.parent.mkdir(parents=True)
        app = Path("src/NatsManager.Frontend/src/app.ts")
        app.parent.mkdir()
        app.touch()
        self.source = f"SF:{app.as_posix()}\n"
        self.lcov.write_text(self.source + "DA:1,2\nDA:2,1\nDA:3,0\nLF:3\nLH:2\nend_of_record\n")
        Path("coverage").mkdir()
        Path("src/App.cs").touch()
        self.xml = Path("coverage/Domain.xml")
        self.xml.write_text(
            '<module name="NatsManager.Domain"><source_file id="1" path="src/App.cs"/>'
            '<range source_id="1" start_line="1" end_line="2" covered="yes"/>'
            '<range source_id="1" start_line="3" end_line="3" covered="no"/></module>'
        )

    def summary(self):
        with redirect_stdout(io.StringIO()) as output:
            runpy.run_path(str(SCRIPT))
        return output.getvalue()

    def test_merges_overlapping_suite_hits_without_double_counting(self):
        second = self.xml.read_text().replace('covered="yes"', 'covered="no"')
        Path("coverage/Web.xml").write_text(second.replace('end_line="3" covered="no"', 'end_line="3" covered="partial"'))
        result = self.summary()
        self.assertIn("| Frontend | 2 / 3 | 66.7% |", result)
        self.assertIn("| .NET | 3 / 3 | 100.0% |", result)

    def test_ignores_non_application_ranges_and_other_modules(self):
        extra = (
            '<module name="ThirdParty"><range/></module>'
            '<module name="NatsManager.Web"><source_file id="2" path="src/NatsManager.Frontend/src/app.ts"/>'
            '<range source_id="2" start_line="1" end_line="4" covered="yes"/></module>'
        )
        self.xml.write_text(f"<results>{self.xml.read_text()}{extra}</results>")
        self.assertIn("| .NET | 2 / 3 | 66.7% |", self.summary())

    def test_rejects_lcov_totals_without_matching_line_records(self):
        for record in (
            "LF:8\nLH:7\nend_of_record\n",
            "DA:1,1\nLF:1\nLH:1\nend_of_record\n",
            self.source + "LF:8\nLH:7\nend_of_record\n",
            self.source + "DA:1,0\nLF:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,1\nLF:2\nLH:1\nend_of_record\n",
            self.source + "DA:0,1\nLF:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,\u0661\nLF:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,-1\nLF:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,1\nLF:1\nLH:1\n",
            self.source + self.source + "DA:1,1\nLF:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,1\nDA:1,1\nLF:2\nLH:2\nend_of_record\n",
            self.source + "DA:1,1\nLF:1\nLH:1\nLH:1\nend_of_record\n",
            self.source + "DA:1,1\nLF:invalid\nLH:1\nend_of_record\n",
        ):
            with self.subTest(record=record):
                self.lcov.write_text(record, encoding="utf-8")
                with self.assertRaisesRegex(SystemExit, "LCOV"):
                    self.summary()

    def test_merges_lcov_lines_per_source_including_unhit_and_empty_files(self):
        app = Path("src/NatsManager.Frontend/src")
        (app / "unused.ts").touch()
        (app / "types.ts").touch()
        self.lcov.write_text(
            self.lcov.read_text()
            + "TN:\n" + self.source + "DA:1,1,checksum\nDA:3,4\nLF:2\nLH:2\nend_of_record\n"
            + "SF:src/NatsManager.Frontend/src/unused.ts\nDA:1,0\nLF:1\nLH:0\nend_of_record\n"
            + "SF:src/NatsManager.Frontend/src/types.ts\nLF:0\nLH:0\nend_of_record\n"
        )
        self.assertIn("| Frontend | 3 / 4 | 75.0% |", self.summary())

    def test_rejects_unmapped_lcov_source(self):
        self.lcov.write_text("SF:src/NatsManager.Frontend/src/unknown.ts\nLH:1\nLF:1\n")
        with self.assertRaisesRegex(SystemExit, "Unresolved LCOV source"):
            self.summary()

    def test_rejects_existing_file_outside_frontend(self):
        self.lcov.write_text("SF:src/App.cs\nLH:1\nLF:1\n")
        with self.assertRaisesRegex(SystemExit, "Unresolved LCOV source"):
            self.summary()

    def test_rejects_empty_frontend_report(self):
        self.lcov.write_text("")
        with self.assertRaisesRegex(SystemExit, "Frontend has no usable coverage"):
            self.summary()

    def test_rejects_suite_without_hits_even_if_other_suites_pass(self):
        Path("coverage/Web.xml").write_text(self.xml.read_text().replace('covered="yes"', 'covered="no"'))
        with self.assertRaisesRegex(SystemExit, "Web.xml contains no hits"):
            self.summary()


if __name__ == "__main__":
    unittest.main()
