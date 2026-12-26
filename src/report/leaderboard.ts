/**
 * What the results page and the terminal report read: the scores of every policy, and the
 * sealed ledger.
 *
 * Kept apart from `page.ts`, which writes a file as soon as it is imported, because this
 * is the part that was wrong. Both readers asked for the latest run. The rules and the
 * model arm are separate runs, so the day the model arm ran, its scores replaced the rule
 * policies instead of joining them.
 */

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { auc, type ScoredPackage } from "../harness/metrics.js";
import { MODEL_ARMS } from "../policies/llm.js";
import { SCORING_CONDITIONS } from "../policies/prompts.js";

export interface PolicyScores {
  policy: string;
  runId: number;
  rows: ScoredPackage[];
}

/**
 * The scores of each policy on one universe, from the run that answered the most packages,
 * and the newest of those.
 *
 * Per policy, not per run, and answers before age: `llm-run.ts` advises a trial on 100
 * packages first, and the newest run alone would let a trial replace the full result. Rows
 * that failed are not answers, so a later run that got nothing back cannot replace it
 * either. Runs on an earlier universe are ignored, because their packages are a different
 * population.
 *
 * Every member gets a row for every policy. A member the run never scored comes back as
 * an error, so it lands in `no answer` instead of leaving the denominator (harness rule
 * 1). That is not hypothetical: the model arm has no rows for 17 members whose tarball
 * text could not be read.
 */
export async function latestScores(
  db: PGlite,
  universeHash: string,
  members: string[],
  scoringDate: string,
): Promise<PolicyScores[]> {
  const chosen = await db.query<{ policy: string; run_id: string }>(
    `SELECT DISTINCT ON (policy) policy, run_id
       FROM (SELECT ps.policy, ps.run_id,
                    count(*) FILTER (WHERE ps.parse_status IN ('ok', 'repaired')) AS n
               FROM policy_score ps JOIN run r ON r.id = ps.run_id
              WHERE r.universe_hash = $1 AND NOT r.dry_run
              GROUP BY ps.policy, ps.run_id) t
      ORDER BY policy, n DESC, run_id DESC`,
    [universeHash],
  );

  const out: PolicyScores[] = [];
  for (const { policy, run_id } of chosen.rows) {
    const runId = Number(run_id);
    // Ordered, because the bootstrap draws by position: an unordered read moved the
    // third decimal of the interval bounds from one generation to the next.
    const r = await db.query<any>(
      `SELECT m.pkg_name, ps.score, ps.abstain, ps.parse_status,
              EXISTS (SELECT 1 FROM outcome o
                       WHERE o.pkg_name = m.pkg_name AND o.as_of_date = $4
                         AND o.kind = 'advisory') AS is_case,
              s.releases_last_90d, s.downloads_prior_month
         FROM unnest($1::text[]) AS m(pkg_name)
         LEFT JOIN policy_score ps
           ON ps.pkg_name = m.pkg_name AND ps.run_id = $2 AND ps.policy = $3
         LEFT JOIN snapshot s ON s.pkg_name = m.pkg_name AND s.as_of_date = $4
        ORDER BY m.pkg_name`,
      [members, runId, policy, scoringDate],
    );
    out.push({
      policy,
      runId,
      rows: r.rows.map((x) => ({
        pkg_name: x.pkg_name,
        score: x.score === null ? null : Number(x.score),
        abstain: x.abstain ?? false,
        parse_status: x.parse_status ?? "error",
        is_case: x.is_case,
        releases_last_90d: x.releases_last_90d ?? 0,
        downloads_prior_month:
          x.downloads_prior_month === null ? null : Number(x.downloads_prior_month),
      })),
    });
  }
  return out;
}

/**
 * The two probe questions return no risk score, so they are not on the leaderboard. A row
 * reading "no package received a score" would look like a failure; F17 reports them.
 */
export function isProbe(policy: string): boolean {
  const condition = policy.split(":")[1];
  return condition !== undefined && !(SCORING_CONDITIONS as string[]).includes(condition);
}

/** What the table says about popularity. Compared here, so the words follow the numbers. */
export function verdict(aucs: Map<string, number>): { rules: string; model: string } {
  const popularity = aucs.get("popularity");
  if (popularity === undefined) return { rules: "", model: "" };
  const ahead = [...aucs]
    .filter(([p, v]) => !p.includes(":") && p !== "popularity" && v > popularity)
    .map(([p]) => p);
  const rules =
    ahead.length === 0
      ? "None of the other rules beats popularity."
      : `Rules that beat popularity: ${ahead.join(", ")}.`;

  const arm = MODEL_ARMS.find((a) => aucs.has(`${a.policy}:forecast-named`))?.policy;
  const forecast = aucs.get(`${arm}:forecast-named`);
  const practitioner = aucs.get(`${arm}:practitioner-named`);
  if (forecast === undefined || practitioner === undefined) return { rules, model: "" };
  return {
    rules,
    model:
      `The model ${forecast > popularity ? "does" : "does not either"} when it is asked ` +
      `whether an advisory will be published (${forecast.toFixed(3)}). Asked whether a ` +
      `developer should adopt the package, the same model on the same text scores ` +
      `${practitioner.toFixed(3)} (F17).`,
  };
}

/** One cell of `universe.json`, keyed `<download band>|<name style>`. */
export type Bands = Record<
  string,
  { cases: number; controls_available: number; controls_drawn: number }
>;

const BAND_ORDER = ["1K-10K", "10K-100K", "100K-1M", "1M+"];

/**
 * AUC of ranking by download band and nothing else. Against the controls that were drawn
 * it is 0.5 by construction, because they are matched on band. Against every control that
 * was eligible it shows how much of download count the matching takes out.
 */
export function bandAuc(bands: Bands, controls: "controls_available" | "controls_drawn"): number {
  const expand = (key: "cases" | "controls_available" | "controls_drawn"): number[] =>
    Object.entries(bands).flatMap(([cell, v]) =>
      Array<number>(v[key]).fill(BAND_ORDER.indexOf(cell.split("|")[0]!)),
    );
  return auc(expand("cases"), expand(controls));
}

/** Share of the packages in the top download band. */
export function topBandShare(bands: Bands, key: "cases" | "controls_available"): number {
  const total = (cells: Array<[string, Bands[string]]>): number =>
    cells.reduce((sum, [, v]) => sum + v[key], 0);
  const all = Object.entries(bands);
  return total(all.filter(([cell]) => cell.startsWith("1M+"))) / total(all);
}

export interface Ledger {
  /** Days whose file holds at least one score, oldest first. */
  days: string[];
  /** Days whose file exists and holds none. */
  empty: string[];
  /** Calendar days between the first and the last file that have no file. */
  missing: string[];
  /** Rows in the newest file, one per package and policy. */
  rowsInNewest: number;
  /** Policies that gave no package a score in the newest day that has any. */
  silentPolicies: string[];
}

/** Days with no file between the first and the last one. Expects `YYYY-MM-DD`, sorted. */
export function missingDays(days: string[]): string[] {
  if (days.length === 0) return [];
  const have = new Set(days);
  const last = days[days.length - 1]!;
  const out: string[] = [];
  const d = new Date(`${days[0]}T00:00:00Z`);
  for (;;) {
    const day = d.toISOString().slice(0, 10);
    if (day >= last) return out;
    if (!have.has(day)) out.push(day);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

/**
 * Reads the sealed days back from the files.
 *
 * A file is not a day. 2026-09-07 was sealed with an empty date, so nothing could be
 * reconstructed and every one of its 9,575 rows is an error (F16). Counting file names
 * would report it as a day of predictions.
 */
export async function readLedger(dir: string): Promise<Ledger> {
  const files = (await readdir(dir).catch(() => [] as string[]))
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
    .map((f) => f.replace(".jsonl", ""))
    .sort();

  const ledger: Ledger = {
    days: [],
    empty: [],
    missing: missingDays(files),
    rowsInNewest: 0,
    silentPolicies: [],
  };
  let lastScored: string[] = [];
  for (const day of files) {
    // The first line is the header; every line after it is one package under one policy.
    const text = await readFile(join(dir, `${day}.jsonl`), "utf8");
    const rows = text.trimEnd().split("\n").slice(1);
    ledger.rowsInNewest = rows.length;
    if (rows.some((line) => (JSON.parse(line) as { score: number | null }).score !== null)) {
      ledger.days.push(day);
      lastScored = rows;
    } else {
      ledger.empty.push(day);
    }
  }

  const scored = new Map<string, number>();
  for (const line of lastScored) {
    const p = JSON.parse(line) as { policy: string; score: number | null };
    scored.set(p.policy, (scored.get(p.policy) ?? 0) + (p.score === null ? 0 : 1));
  }
  ledger.silentPolicies = [...scored].filter(([, n]) => n === 0).map(([policy]) => policy);
  return ledger;
}
