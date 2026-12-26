"""Did the packument step of the case pool also lose packages to failed requests?

    python3 probe/stage0_packument_recheck.py

probe/stage0_ghsa_pool.py used to read a registry page that did not load as "not a
package before the scoring date" and drop the package without a word. This asks again for
every package an in-window advisory names that is not among the 823 candidates, and
reports the ones that should have been: published before the scoring date, with a release
in the year before it. It took about 15 minutes. A failure is recorded as a failure (F14).
"""
import json, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone

D = datetime(2023, 1, 1, tzinfo=timezone.utc)
affected = json.load(open("probe/ghsa_affected_all_result.json"))["affected"]
candidates = set(json.load(open("probe/stage0_ghsa_pool_result.json"))["downloads_at_d"])
names = sorted(set(affected) - candidates)


def page(name):
    """The registry page, or the reason there is none."""
    url = "https://registry.npmjs.org/" + urllib.parse.quote(name, safe="")
    reason = ""
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return json.load(r), None
        except urllib.error.HTTPError as e:
            reason = f"HTTP {e.code}"
            if e.code in (404, 405):
                break
        except Exception as e:
            reason = type(e).__name__
        time.sleep(3 * (attempt + 1))
    return None, reason


existed, missed, unavailable = [], [], {}
for i, name in enumerate(names, 1):
    doc, reason = page(name)
    if reason:
        unavailable[name] = reason
    else:
        releases = [datetime.fromisoformat(t.replace("Z", "+00:00"))
                    for v, t in (doc.get("time") or {}).items()
                    if v not in ("created", "modified") and isinstance(t, str)]
        before = [t for t in releases if t < D]
        if before:
            existed.append(name)
        if any((D - t).days <= 365 for t in before):
            missed.append(name)
    time.sleep(0.12)
    if i % 100 == 0:
        print(f"  {i}/{len(names)}", flush=True)

json.dump({"probe_date": time.strftime("%Y-%m-%d", time.gmtime()), "asked": len(names),
           "existed_before_d": len(existed), "should_have_been_candidates": missed,
           "unavailable": unavailable},
          open("probe/stage0_packument_recheck_result.json", "w"), indent=1)
print(f"asked {len(names)}, published before {D.date()}: {len(existed)}")
print(f"should have been candidates: {len(missed)} {missed[:10]}")
print(f"unavailable: {unavailable}")
