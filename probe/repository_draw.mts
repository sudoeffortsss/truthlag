/** What the intervals become when packages from one repository are drawn together.
 *
 *    npx tsx probe/repository_draw.mts
 *
 *  `aucInterval` draws packages one at a time, as if each were a separate observation. Many
 *  are not: they are released together from one repository, and a single advisory can name
 *  several of them. This draws whole repositories, cases and controls apart, so packages
 *  that stand or fall together stay together. A package without a repository link stands
 *  alone. It reads the scored database and calls no model. */
import { writeFile } from "node:fs/promises";
import { openDb } from "../src/db/migrate.js";
import { auc, aucInterval, mulberry32 } from "../src/harness/metrics.js";
import { readUniverse } from "../src/ingest/registry.js";
import { isProbe, latestScores } from "../src/report/leaderboard.js";
import { SCORING_DATE } from "../src/snapshot/build.js";

const RESAMPLES = 2000;
const SEED = 20260906;

const names = (await readUniverse()).map((m) => m.name);
const db = await openDb();
const hash = (await db.query<{ universe_hash: string }>(
  `SELECT universe_hash FROM universe WHERE member_count = $1`, [names.length],
)).rows[0]!.universe_hash;

const links = await db.query<{ name: string; link: string | null }>(
  `SELECT DISTINCT ON (o.external_id) o.external_id AS name,
          o.payload #>> ARRAY['versions', s.latest_version, 'repo'] AS link
     FROM snapshot s
     JOIN observation o ON o.source = 'npm_packument' AND o.external_id = s.pkg_name
    WHERE s.as_of_date = $1 AND s.pkg_name = ANY($2::text[]) AND o.payload IS NOT NULL
    ORDER BY o.external_id, o.fetched_at DESC`,
  [SCORING_DATE, names],
);
const repository = new Map<string, string>();
for (const { name, link } of links.rows) {
  const found = /(?:github|gitlab|bitbucket)[^/:]*[/:]+([^/]+\/[^/#]+)/i.exec(link ?? "");
  if (found) repository.set(name, found[1]!.toLowerCase().replace(/\.git$/, ""));
}
const groupOf = (name: string): string => repository.get(name) ?? `alone: ${name}`;

/** One entry per repository, holding the scores of its packages. */
function grouped(rows: Array<{ pkg_name: string; score: number }>): number[][] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const key = groupOf(r.pkg_name);
    groups.set(key, [...(groups.get(key) ?? []), r.score]);
  }
  return [...groups.values()];
}

function repositoryInterval(cases: number[][], controls: number[][]): [number, number] {
  const random = mulberry32(SEED);
  const draw = (groups: number[][]): number[] =>
    groups.flatMap(() => groups[Math.floor(random() * groups.length)]!);
  const drawn = Array.from({ length: RESAMPLES }, () => auc(draw(cases), draw(controls)));
  drawn.sort((a, b) => a - b);
  return [drawn[Math.floor(0.025 * RESAMPLES)]!, drawn[Math.floor(0.975 * RESAMPLES)]!];
}

const round = (x: number): number => Number(x.toFixed(4));
const policies: Record<string, unknown> = {};
const board = await latestScores(db, hash, names, SCORING_DATE);
for (const { policy, rows } of board.filter((p) => !isProbe(p.policy))) {
  const scored = rows.flatMap((r) => (r.score === null ? [] : [{ ...r, score: r.score }]));
  const cases = scored.filter((r) => r.is_case), controls = scored.filter((r) => !r.is_case);
  const values = (rs: typeof scored): number[] => rs.map((r) => r.score);
  const alone = aucInterval(values(cases), values(controls));
  const together = repositoryInterval(grouped(cases), grouped(controls));
  policies[policy] = {
    auc: round(auc(values(cases), values(controls))),
    packages_drawn: [round(alone.lo), round(alone.hi)],
    repositories_drawn: together.map(round),
  };
}

const cases = board[0]!.rows.filter((r) => r.is_case).map((r) => r.pkg_name);
const largest = (await db.query<{ source_id: string; n: string }>(
  `SELECT source_id, count(*) AS n FROM outcome
    WHERE kind = 'advisory' AND as_of_date = $1 AND pkg_name = ANY($2::text[])
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1`, [SCORING_DATE, cases],
)).rows[0]!;
await db.close();

const result = {
  resamples: RESAMPLES,
  seed: SEED,
  cases: cases.length,
  repositories_of_the_cases: new Set(cases.map(groupOf)).size,
  most_cases_from_one_advisory: { id: largest.source_id, cases: Number(largest.n) },
  policies,
};
console.log(JSON.stringify(result, null, 1));
await writeFile("probe/repository_draw_result.json", JSON.stringify(result, null, 1) + "\n");
