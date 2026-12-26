/** Does any advisory affect the version that was live on the scoring date?
 *
 *    curl -o /tmp/osv_npm.zip https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip
 *    unzip -q /tmp/osv_npm.zip 'GHSA-*' -d /tmp/osv_ghsa
 *    npx tsx probe/affected_version.mts /tmp/osv_ghsa
 *
 *  The label asks only whether an advisory that names the package was published in the
 *  window. This compares the version ranges of those advisories with the version that was
 *  live on 2023-01-01, meaning the last one published before that day, and then scores
 *  every policy again on the cases that pass. It reads the scored database and calls no
 *  model (F18). */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openDb } from "../src/db/migrate.js";
import { auc, aucInterval } from "../src/harness/metrics.js";
import { readUniverse } from "../src/ingest/registry.js";
import { WINDOW_END, WINDOW_START } from "../src/outcomes/build.js";
import { isProbe, latestScores } from "../src/report/leaderboard.js";
import { SCORING_DATE } from "../src/snapshot/build.js";

interface Affected {
  package?: { ecosystem: string; name: string };
  versions?: string[];
  ranges?: Array<{ events: Array<Record<string, string>> }>;
}
interface Advisory {
  id: string;
  published: string;
  withdrawn?: string;
  affected?: Affected[];
  database_specific?: { cwe_ids?: string[] };
}

/** Semver order. Also takes the short forms a few advisories use, such as 1.90. */
function compare(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, ...rest] = v.replace(/^v/, "").replace(/\+.*$/, "").split("-");
    const n = core!.split(".").map(Number);
    return { core: [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0], pre: rest.join("-") };
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i]! - y.core[i]!;
  if (x.pre === y.pre) return 0;
  // A pre-release comes before its release.
  if (x.pre === "") return 1;
  if (y.pre === "") return -1;
  const p = x.pre.split("."), q = y.pre.split(".");
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    const s = p[i], t = q[i];
    if (s === undefined) return -1;
    if (t === undefined) return 1;
    if (s === t) continue;
    const sn = /^\d+$/.test(s), tn = /^\d+$/.test(t);
    if (sn && tn) return Number(s) - Number(t);
    if (sn !== tn) return sn ? -1 : 1;
    return s < t ? -1 : 1;
  }
  return 0;
}

/** In OSV, "0" means the very first version, pre-releases included. */
const reached = (version: string, at: string): boolean => at === "0" || compare(version, at) >= 0;

/** OSV's rule: walk the events in order, in at `introduced`, out at `fixed`. */
function covers(version: string, affected: Affected[]): boolean {
  return affected.some((a) =>
    (a.versions ?? []).includes(version) ||
    (a.ranges ?? []).some((range) => {
      const events = range.events
        .flatMap((e) => Object.entries(e))
        .sort(([, x], [, y]) => (x === "0" ? -1 : y === "0" ? 1 : compare(x, y)));
      let inside = false;
      for (const [kind, at] of events) {
        if (kind === "introduced" && reached(version, at)) inside = true;
        if (kind === "fixed" && reached(version, at)) inside = false;
        if (kind === "last_affected" && compare(version, at) > 0) inside = false;
      }
      return inside;
    }));
}

/** True when every range starts after this version. */
function introducedLater(version: string, affected: Affected[]): boolean {
  const starts = affected.flatMap((a) =>
    (a.ranges ?? []).flatMap((r) => r.events.flatMap((e) => e["introduced"] ?? [])));
  return starts.length > 0 && starts.every((at) => !reached(version, at));
}

/** Releases that shipped malware, usually after an account was hijacked. The advisory for
 *  `@solana/web3.js` is one too, and carries no CWE-506 tag. */
const shippedMalware = (a: Advisory): boolean =>
  (a.database_specific?.cwe_ids ?? []).includes("CWE-506") || a.id === "GHSA-jcxm-7wvp-g6p5";

const AFFECTS = "affects the live version";
const LATER = "introduced later";
const PAST = "already fixed, or on another release line";
const MIXED = "some introduced later, some already fixed";
const MALWARE = "only releases that shipped malware";
const WITHDRAWN = "only withdrawn advisories";

const dir = process.argv[2];
if (!dir) throw new Error("usage: npx tsx probe/affected_version.mts <folder of GHSA-*.json>");

const universe = await readUniverse();
const cases = new Set(universe.filter((m) => m.role === "case").map((m) => m.name));

const byPackage = new Map<string, Array<{ advisory: Advisory; affected: Affected[] }>>();
for (const file of await readdir(dir)) {
  if (!file.startsWith("GHSA-")) continue;
  const advisory = JSON.parse(await readFile(join(dir, file), "utf8")) as Advisory;
  const day = advisory.published.slice(0, 10);
  if (day < WINDOW_START || day >= WINDOW_END) continue;
  for (const name of new Set((advisory.affected ?? [])
    .filter((a) => a.package?.ecosystem === "npm").map((a) => a.package!.name))) {
    if (!cases.has(name)) continue;
    const affected = advisory.affected!.filter(
      (a) => a.package?.ecosystem === "npm" && a.package.name === name);
    byPackage.set(name, [...(byPackage.get(name) ?? []), { advisory, affected }]);
  }
}

const db = await openDb();
const live = new Map((await db.query<{ pkg_name: string; latest_version: string }>(
  `SELECT pkg_name, latest_version FROM snapshot
    WHERE as_of_date = $1 AND reconstructed`, [SCORING_DATE],
)).rows.map((r) => [r.pkg_name, r.latest_version]));

const packages: Record<string, { live: string; class: string }> = {};
for (const name of [...cases].sort()) {
  const version = live.get(name);
  const found = byPackage.get(name);
  if (!version || !found) throw new Error(`${name}: no live version, or no advisory in ${dir}`);
  const standing = found.filter((f) => !f.advisory.withdrawn);
  const ordinary = standing.filter((f) => !shippedMalware(f.advisory));
  const later = ordinary.filter((f) => introducedLater(version, f.affected)).length;
  packages[name] = {
    live: version,
    class:
      standing.length === 0 ? WITHDRAWN
      : ordinary.length === 0 ? MALWARE
      : ordinary.some((f) => covers(version, f.affected)) ? AFFECTS
      : later === ordinary.length ? LATER
      : later === 0 ? PAST
      : MIXED,
  };
}
const count = (c: string): number => Object.values(packages).filter((p) => p.class === c).length;

const manifest = JSON.parse(
  await readFile(new URL("../universe/universe.json", import.meta.url), "utf8"),
) as { universe_hash: string };
const cell = new Map(universe.map((m) => [m.name, `${m.band}|${m.name.startsWith("@")}`]));
const round = (x: number): number => Number(x.toFixed(4));
const scores: Record<string, unknown> = {};
for (const { policy, rows } of await latestScores(
  db, manifest.universe_hash, universe.map((m) => m.name), SCORING_DATE,
)) {
  if (isProbe(policy)) continue;
  const scored = rows.filter((r) => r.score !== null);
  const controls = scored.filter((r) => !r.is_case);
  const all = scored.filter((r) => r.is_case);
  const kept = all.filter((r) => packages[r.pkg_name]!.class === AFFECTS);
  const measure = (group: typeof all) => {
    const c = group.map((r) => r.score!), k = controls.map((r) => r.score!);
    const ci = aucInterval(c, k);
    return { cases: c.length, auc: round(auc(c, k)), lo: round(ci.lo), hi: round(ci.hi) };
  };
  // Dropping cases loosens the 1:4 match, so also weight the controls back to it.
  const tally = (group: typeof all) => {
    const n = new Map<string, number>();
    for (const r of group) n.set(cell.get(r.pkg_name)!, (n.get(cell.get(r.pkg_name)!) ?? 0) + 1);
    return n;
  };
  const caseCells = tally(kept), controlCells = tally(controls);
  let won = 0, total = 0;
  for (const k of controls) {
    const at = cell.get(k.pkg_name)!;
    const weight = (caseCells.get(at) ?? 0) / controlCells.get(at)!;
    for (const c of kept) {
      won += weight * (c.score! > k.score! ? 1 : c.score! === k.score! ? 0.5 : 0);
      total += weight;
    }
  }
  scores[policy] = {
    all: measure(all),
    affects_live_version: measure(kept),
    affects_live_version_rematched_auc: round(won / total),
    without_withdrawn: measure(all.filter((r) => packages[r.pkg_name]!.class !== WITHDRAWN)),
  };
}
await db.close();

const result = {
  read_on: new Date().toISOString().slice(0, 10),
  source: "https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip",
  cases: cases.size,
  affects_live_version: count(AFFECTS),
  advisories_but_none_affects_it: {
    introduced_later: count(LATER),
    already_fixed_or_another_line: count(PAST),
    mixed: count(MIXED),
  },
  only_releases_that_shipped_malware: count(MALWARE),
  only_withdrawn_advisories: count(WITHDRAWN),
  scores,
  packages,
};
await writeFile(
  new URL("affected_version_result.json", import.meta.url), JSON.stringify(result, null, 1) + "\n",
);
const { packages: _, ...summary } = result;
console.log(JSON.stringify(summary, null, 1));
