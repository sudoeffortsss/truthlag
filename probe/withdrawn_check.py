"""Why did GitHub and OSV disagree in F13? Because one of them returns withdrawn advisories.

    curl -o /tmp/osv_npm.zip https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip
    python3 probe/withdrawn_check.py /tmp/osv_npm.zip

Compares the two result files F13 was written from, looks up when each advisory was
withdrawn in the OSV bulk export, and lists the cases whose only advisories were withdrawn,
with the date of the last one. The set was drawn on 2026-09-07.
"""
import collections, json, sys, zipfile

PROBED = "2026-09-07"                                  # the day F13's two probes ran
WINDOW = ("2023-01-01", "2026-09-01")
export = zipfile.ZipFile(sys.argv[1])
names = set(export.namelist())

records = {}


def record(ghsa):
    if ghsa not in records:
        records[ghsa] = json.loads(export.read(f"{ghsa}.json")) if f"{ghsa}.json" in names else {}
    return records[ghsa]


def ids(path):
    by_package = json.load(open(path))["by_package"]
    return {p: {a["id"] for a in found} for p, found in by_package.items()}


github, osv = ids("probe/ghsa_dates_result.json"), ids("probe/osv_dates_result.json")
only_github = [(p, i) for p in github for i in sorted(github[p] - osv.get(p, set()))]
only_osv = [(p, i) for p in osv for i in sorted(osv[p] - github.get(p, set()))]
withdrawn_first = [(p, i) for p, i in only_github
                   if (record(i).get("withdrawn") or "9999")[:10] <= PROBED]

rows = [line.split("\t") for line in open("universe/universe.tsv").read().strip().split("\n")[1:]]
cases = {r[0] for r in rows if r[1] == "case"}
standing = collections.defaultdict(list)
for name in sorted(n for n in names if n.startswith("GHSA")):
    advisory = json.loads(export.read(name))
    if not WINDOW[0] <= advisory["published"][:10] < WINDOW[1]:
        continue
    for package in {a.get("package", {}).get("name") for a in advisory.get("affected", [])
                    if a.get("package", {}).get("ecosystem") == "npm"} & cases:
        standing[package].append((advisory.get("withdrawn") or "")[:10])
withdrawn_cases = {p: max(standing[p]) for p in sorted(cases) if standing[p] and all(standing[p])}

result = {
    "only_github_returned": len(only_github),
    "of_those_withdrawn_before_the_probe": len(withdrawn_first),
    "only_osv_returned": len(only_osv),
    "only_osv_by_package": dict(collections.Counter(p for p, _ in only_osv)),
    "github_advisories_read_for_those": {p: len(github[p]) for p, _ in only_osv},
    "packages_osv_returned_nothing_for": {
        p: {i: record(i).get("withdrawn", "")[:10] for i in sorted(github[p])}
        for p in sorted(github) if not osv.get(p)},
    "cases": len(cases),
    "cases_with_no_advisory_in_the_export": sorted(cases - set(standing)),
    "cases_with_only_withdrawn_advisories": withdrawn_cases,
}
json.dump(result, open("probe/withdrawn_check_result.json", "w"), indent=1)
print(json.dumps(result, indent=1))
