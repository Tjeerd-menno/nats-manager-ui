"""Report the scanner's inputs, even on PRs with no coverable code changes."""

from pathlib import Path
import xml.etree.ElementTree as ET


def report(label: str, hit: int, total: int) -> None:
    if not 0 < hit <= total:
        raise SystemExit(f"{label} has no usable coverage ({hit}/{total} lines)")
    print(f"| {label} | {hit:,} / {total:,} | {hit / total:.1%} |")


print("## Test coverage inputs\n")
print("| Report | Lines hit | Line coverage |")
print("| --- | ---: | ---: |")

lcov = Path("src/NatsManager.Frontend/coverage/lcov.info").read_text(encoding="utf-8").splitlines()
# Never probe arbitrary paths supplied by a report.
frontend = Path("src/NatsManager.Frontend/src")
frontend_sources = {p for p in frontend.rglob("*") if not p.is_symlink() and p.is_file()}
for line in lcov:
    if line.startswith("SF:") and Path(line[3:]) not in frontend_sources:
        raise SystemExit(f"Unresolved LCOV source: {line[3:]}")
report("Frontend", sum(int(s[3:]) for s in lcov if s.startswith("LH:")),
       sum(int(s[3:]) for s in lcov if s.startswith("LF:")))

# Count each production line once, even when several suites exercise it.
root = Path.cwd() / "src"
backend_sources = {p for p in root.rglob("*.cs")
                   if "Migrations" not in p.parts and not p.is_symlink() and p.is_file()}
lines = {}
for path in sorted(Path("coverage").glob("*.xml")):
    hits = 0
    for module in ET.parse(path).iter("module"):
        if not module.get("name", "").startswith("NatsManager."):
            continue
        sources = {f.attrib["id"]: Path.cwd() / f.attrib["path"] for f in module.iter("source_file")}
        sources = {i: p for i, p in sources.items() if p in backend_sources}
        for block in module.iter("range"):
            source = sources.get(block.attrib["source_id"])
            if source is None:
                continue
            covered = block.attrib["covered"] in ("yes", "partial")
            hits += covered
            for number in range(int(block.attrib["start_line"]), int(block.attrib["end_line"]) + 1):
                key = (source, number)
                lines[key] = covered or lines.get(key, False)
    if not hits:
        raise SystemExit(f"{path} contains no hits in application code")
report(".NET", sum(lines.values()), len(lines))
print("\nThese totals describe test reports before SonarCloud applies its own scope and new-code rules.")
