"""Report the scanner's inputs, even on PRs with no coverable code changes."""

from pathlib import Path
import re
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
frontend_lines = {}
source = None
record = {}
totals = {}
for line in lcov:
    tag, _, value = line.partition(":")
    if tag == "SF":
        if source is not None:
            raise SystemExit(f"Unterminated LCOV record for {source}")
        source = Path(value)
        if source not in frontend_sources:
            raise SystemExit(f"Unresolved LCOV source: {value}")
    elif tag in ("DA", "LF", "LH", "end_of_record") and source is None:
        raise SystemExit(f"LCOV {tag} without a source")
    elif tag == "DA":
        match = re.fullmatch(r"([1-9]\d*),(\d+)(?:,[^,]+)?", value, re.ASCII)
        if not match:
            raise SystemExit(f"Invalid LCOV line data for {source}")
        number, count = map(int, match.groups())
        if number in record:
            raise SystemExit(f"Duplicate LCOV line {number} for {source}")
        record[number] = count > 0
    elif tag in ("LF", "LH"):
        if tag in totals or not value.isdecimal():
            raise SystemExit(f"Invalid LCOV {tag} for {source}")
        totals[tag] = int(value)
    elif line == "end_of_record":
        if totals != {"LF": len(record), "LH": sum(record.values())}:
            raise SystemExit(f"LCOV totals do not match line data for {source}")
        for number, covered in record.items():
            key = (source, number)
            frontend_lines[key] = covered or frontend_lines.get(key, False)
        source = None
        record.clear()
        totals.clear()
if source is not None:
    raise SystemExit(f"Unterminated LCOV record for {source}")
report("Frontend", sum(frontend_lines.values()), len(frontend_lines))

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
