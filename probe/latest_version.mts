/** Which release counts as the live one, and does it matter?
 *
 *    npx tsx probe/latest_version.mts
 *
 *  The snapshot takes the last version published before the scoring date. npm does not keep
 *  which version carried the `latest` tag on a past day, so that release can be a
 *  pre-release, or a fix to an older line, and not what `npm install` would have given.
 *  This counts both, and scores `age` again on stable releases alone. It reads the scored
 *  database and calls no model. */
import { writeFile } from "node:fs/promises";
import { openDb } from "../src/db/migrate.js";
import { auc } from "../src/harness/metrics.js";
import { readUniverse } from "../src/ingest/registry.js";
import { SCORING_DATE } from "../src/snapshot/build.js";

type Core = [number, number, number];
const DAY = 86_400_000;
const asOf = Date.parse(`${SCORING_DATE}T00:00:00Z`);

/** The three numbers of a version, or null when it is not one. */
function core(version: string): Core | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
const isStable = (version: string): boolean => /^\d+\.\d+\.\d+(\+.*)?$/.test(version);
const higher = (a: Core, b: Core): boolean =>
  a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];

const universe = await readUniverse();
const isCase = new Map(universe.map((m) => [m.name, m.role === "case"]));
const db = await openDb();
const rows = (await db.query<{ name: string; live: string; time: Record<string, string> }>(
  `SELECT DISTINCT ON (o.external_id) o.external_id AS name, s.latest_version AS live,
          o.payload -> 'time' AS time
     FROM snapshot s
     JOIN observation o ON o.source = 'npm_packument' AND o.external_id = s.pkg_name
    WHERE s.as_of_date = $1 AND s.reconstructed AND s.pkg_name = ANY($2::text[])
      AND o.payload IS NOT NULL
    ORDER BY o.external_id, o.fetched_at DESC`,
  [SCORING_DATE, universe.map((m) => m.name)],
)).rows;
await db.close();

let prerelease = 0, olderLine = 0;
const age = { any: { cases: [] as number[], controls: [] as number[] },
              stable: { cases: [] as number[], controls: [] as number[] } };
for (const { name, live, time } of rows) {
  const before = Object.entries(time)
    .filter(([version, at]) =>
      version !== "created" && version !== "modified" && Date.parse(at) < asOf);
  const stable = before.filter(([version]) => isStable(version));
  const liveCore = core(live);
  if (live.includes("-")) prerelease++;
  else if (liveCore && stable.some(([version]) => higher(core(version)!, liveCore))) olderLine++;

  const side = isCase.get(name) ? "cases" : "controls";
  const days = (found: typeof before): number =>
    Math.floor((asOf - Math.max(...found.map(([, at]) => Date.parse(at)))) / DAY);
  age.any[side].push(days(before));
  if (stable.length > 0) age.stable[side].push(days(stable));
}

const round = (x: number): number => Number(x.toFixed(4));
const result = {
  scoring_date: SCORING_DATE,
  packages: rows.length,
  live_is_a_prerelease: prerelease,
  live_is_on_an_older_line: olderLine,
  packages_with_a_stable_release: age.stable.cases.length + age.stable.controls.length,
  age_auc: round(auc(age.any.cases, age.any.controls)),
  age_auc_stable_only: round(auc(age.stable.cases, age.stable.controls)),
};
console.log(JSON.stringify(result, null, 1));
await writeFile("probe/latest_version_result.json", JSON.stringify(result, null, 1) + "\n");
