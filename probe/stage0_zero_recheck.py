"""Ask npm again for the case candidates that the F14 repair still records at 0 downloads.

    python3 probe/stage0_zero_recheck.py

probe/stage0_downloads_fix.py looked up 332 scoped names with six threads and stored a
lookup that failed as 0, so its output cannot tell "nobody downloaded this" from "npm did
not answer". 88 of the 823 candidates read 0. This asks for those 88 one at a time, under
the rate limit measured in F1, and records a failure as a failure.

It changes nothing else. The frozen universe does not contain what it finds (F14).
"""
import json, time, urllib.error, urllib.parse, urllib.request

WINDOW = "2022-12-01:2022-12-31"
MIN_DOWNLOADS = 1000

pool = json.load(open("probe/stage0_ghsa_pool_result.json"))
zeros = sorted(n for n, v in pool["downloads_at_d"].items() if v == 0)


def lookup(name):
    """The figure npm gives, or the reason there is none. Never 0 for a failure."""
    url = f"https://api.npmjs.org/downloads/point/{WINDOW}/{urllib.parse.quote(name, safe='')}"
    reason = ""
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return json.load(r)["downloads"], None
        except urllib.error.HTTPError as e:
            reason = f"HTTP {e.code}"
            if e.code == 404:
                break
        except Exception as e:
            reason = type(e).__name__
        time.sleep(5 * (attempt + 1))
    return None, reason


downloads, failed = {}, {}
for name in zeros:
    figure, reason = lookup(name)
    if reason:
        failed[name] = reason
    else:
        downloads[name] = figure
    time.sleep(1.1)

qualify = sorted((n for n, v in downloads.items() if v >= MIN_DOWNLOADS), key=lambda n: -downloads[n])
json.dump({"probe_date": time.strftime("%Y-%m-%d", time.gmtime()), "window": WINDOW,
           "asked": len(zeros), "failed": failed,
           "at_least_1000": len(qualify), "at_least_1000_scoped": sum(n.startswith("@") for n in qualify),
           "really_zero": sorted(n for n, v in downloads.items() if v == 0),
           "downloads": dict(sorted(downloads.items(), key=lambda x: -x[1]))},
          open("probe/stage0_zero_recheck_result.json", "w"), indent=1)
print(f"asked {len(zeros)}, answered {len(downloads)}, failed {len(failed)}")
print(f"at least {MIN_DOWNLOADS:,} downloads in {WINDOW}: {len(qualify)}")
for n in qualify[:10]:
    print(f"  {downloads[n]:>13,}  {n}")
