"""Can a change of maintainers be read back from the registry? F5 and the README said no.

    python3 probe/maintainer_history.py [raw/packument]

Two questions. First, over the registry pages stored when the frozen universe was ingested:
does the version that was live on the scoring date carry its own maintainer list, and do
those lists differ from one version to the next? Second, asked of the registry today: what
is left of versions that were pulled because they shipped malware?

Prints and stores counts only. Names are compared in memory and never written out. raw/ is
not in the repository, so without it only the second question can be repeated.
"""
import gzip, json, pathlib, sys, time, urllib.parse, urllib.request

D, YEAR_BEFORE = "2023-01-01", "2022-01-01"
PULLED = {
    "event-stream": ["3.3.6"], "ua-parser-js": ["0.7.29", "0.8.0", "1.0.0"],
    "coa": ["2.0.3", "2.0.4", "2.1.1", "2.1.3", "3.0.1", "3.1.3"], "rc": ["1.2.9", "1.3.9", "2.3.9"],
    "debug": ["4.4.2"], "chalk": ["5.6.1"], "nx": ["20.9.0", "20.10.0", "21.5.0", "21.6.0"],
    "axios": ["0.30.4", "1.14.1"],
}


def people(entry):
    """The set of maintainer names on a version, or on the package itself."""
    listed = entry.get("maintainers")
    return frozenset(m.get("name") if isinstance(m, dict) else str(m)
                     for m in (listed if isinstance(listed, list) else []))


def stored_pages(root, wanted):
    """The newest stored page of every package in the universe."""
    newest = {}
    for path in root.rglob("*.json.gz"):
        page = json.loads(gzip.decompress(path.read_bytes()))
        name, modified = page.get("name"), (page.get("time") or {}).get("modified", "")
        if name in wanted and modified >= newest.get(name, ("",))[0]:
            newest[name] = (modified, page)
    return {name: page for name, (_, page) in newest.items()}


rows = [line.split("\t") for line in open("universe/universe.tsv").read().strip().split("\n")[1:]]
universe = {r[0] for r in rows}
result = {"probe_date": time.strftime("%Y-%m-%d", time.gmtime()), "scoring_date": D}

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "raw/packument")
if root.is_dir():
    n = dict.fromkeys(["live_version_still_there", "live_version_lists_maintainers",
                       "list_ever_changed_between_versions", "list_changed_in_the_year_before",
                       "current_list_differs_from_last_version", "versions_ever", "versions_gone",
                       "packages_with_a_version_gone"], 0)
    pages = stored_pages(root, universe)
    for page in pages.values():
        when = {v: t for v, t in (page.get("time") or {}).items()
                if v not in ("created", "modified", "unpublished")}
        versions = page.get("versions") or {}
        order = sorted((v for v in versions if v in when), key=lambda v: when[v])
        gone = [v for v in when if v not in versions]
        n["versions_ever"] += len(when)
        n["versions_gone"] += len(gone)
        n["packages_with_a_version_gone"] += bool(gone)
        live = max((v for v in when if when[v] < D), key=lambda v: when[v], default=None)
        if live in versions:
            n["live_version_still_there"] += 1
            n["live_version_lists_maintainers"] += bool(people(versions[live]))
        listed = [(when[v], people(versions[v])) for v in order if people(versions[v])]
        changed = [t for (_, a), (t, b) in zip(listed, listed[1:]) if a != b]
        n["list_ever_changed_between_versions"] += bool(changed)
        n["list_changed_in_the_year_before"] += any(YEAR_BEFORE <= t < D for t in changed)
        n["current_list_differs_from_last_version"] += bool(listed) and listed[-1][1] != people(page)
    result["stored_pages"] = {"universe": len(universe), "pages_found": len(pages), **n}

left = {}
for name, versions in PULLED.items():
    url = "https://registry.npmjs.org/" + urllib.parse.quote(name, safe="")
    with urllib.request.urlopen(url, timeout=60) as r:
        page = json.load(r)
    left[name] = {v: {"details_left": v in page["versions"], "published": page["time"].get(v)}
                  for v in versions}
    time.sleep(0.5)
asked = [v for versions in left.values() for v in versions.values()]
result["pulled_versions"] = {"asked": len(asked), "details_left": sum(v["details_left"] for v in asked),
                             "publish_time_left": sum(bool(v["published"]) for v in asked), "by_package": left}

json.dump(result, open("probe/maintainer_history_result.json", "w"), indent=1)
print(json.dumps({k: v for k, v in result.items() if k != "pulled_versions"}, indent=1))
print({k: v for k, v in result["pulled_versions"].items() if k != "by_package"})
