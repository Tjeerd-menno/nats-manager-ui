#!/usr/bin/env python3
"""Run the pull request gates locally, building once and running the rest side by side.

Run from anywhere: python3 .github/scripts/verify.py [--configuration Debug] [--skip-integration]

Prints one line per gate, and the end of the output of each gate that failed. The integration
tests need a container runtime. The full output of every gate is kept in the folder named on
the last line.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "src/NatsManager.Frontend"
FAILURE_LINES = 60


def run(name: str, command: list[str], cwd: Path, logs: Path) -> bool:
    started = time.monotonic()
    log = logs / f"{name}.log"
    # npm is npm.cmd on Windows, which subprocess only finds by its full path.
    executable = shutil.which(command[0])
    if executable is None:
        print(f"FAIL {name}: '{command[0]}' is not on PATH", flush=True)
        return False
    with log.open("wb") as output:
        code = subprocess.run([executable, *command[1:]], cwd=cwd, stdout=output, stderr=subprocess.STDOUT).returncode
    report = f"{'ok  ' if code == 0 else 'FAIL'} {name} ({time.monotonic() - started:.0f}s)"
    if code != 0:
        tail = log.read_text(encoding="utf-8", errors="replace").splitlines()[-FAILURE_LINES:]
        report = "\n".join([report, *(f"    {line}" for line in tail)])
    print(report, flush=True)
    return code == 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--configuration", default="Release", help="build configuration (default: Release)")
    parser.add_argument("--skip-integration", action="store_true", help="leave out the tests that need a container runtime")
    options = parser.parse_args()

    # Gate output holds characters that a Windows console code page cannot encode.
    sys.stdout.reconfigure(errors="replace")
    logs = Path(tempfile.mkdtemp(prefix="nats-manager-verify-"))
    suites = ["Domain", "Application", "Infrastructure", "Web"]
    if not options.skip_integration:
        suites.append("Integration")

    def dotnet_tests(suite: str) -> bool:
        project = f"tests/NatsManager.{suite}.Tests/NatsManager.{suite}.Tests.csproj"
        return run(
            f"test-{suite.lower()}",
            ["dotnet", "test", "--project", project, "--configuration", options.configuration, "--no-build"],
            ROOT,
            logs,
        )

    # Two at a time: the build and most suites already use several cores each.
    with ThreadPoolExecutor(max_workers=2) as backend, ThreadPoolExecutor(max_workers=1) as frontend:
        build = backend.submit(
            run, "build", ["dotnet", "build", "NatsManager.slnx", "--configuration", options.configuration], ROOT, logs
        )
        results = [
            backend.submit(run, "guidance", [sys.executable, ".github/scripts/check-agent-guidance.py"], ROOT, logs),
            frontend.submit(run, "lint", ["npm", "run", "lint"], FRONTEND, logs),
            frontend.submit(run, "frontend-build", ["npm", "run", "build"], FRONTEND, logs),
            frontend.submit(run, "frontend-test", ["npm", "test"], FRONTEND, logs),
        ]
        built = build.result()
        if built:
            results += [backend.submit(dotnet_tests, suite) for suite in suites]
        else:
            print("skip .NET tests, because the build failed", flush=True)
        passed = built
        for result in results:
            if not result.result():
                passed = False

    print(f"{'All gates passed' if passed else 'Some gates failed'}. Full output: {logs}")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
