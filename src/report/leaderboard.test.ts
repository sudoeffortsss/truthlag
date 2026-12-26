import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../db/migrate.js";
import {
  bandAuc,
  isProbe,
  latestScores,
  missingDays,
  readLedger,
  topBandShare,
  verdict,
  type Bands,
} from "./leaderboard.js";

const DATE = "2023-01-01";
const LATER = "2026-12-01";
const MEMBERS = ["a", "b", "c"];

let db: PGlite;

/** One row. A null value is a call that failed. */
async function score(
  run: number, policy: string, pkg: string, value: number | null,
): Promise<void> {
  await db.query(
    `INSERT INTO policy_score (run_id, pkg_name, as_of_date, policy, score, parse_status)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [run, pkg, DATE, policy, value, value === null ? "error" : "ok"],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await migrate(db);
  for (const hash of ["old", "now"]) {
    await db.query(
      `INSERT INTO universe (universe_hash, scoring_date, window_start, window_end,
                             member_count, case_count, control_count, selection_rule)
       VALUES ($1, $2, $2, '2026-09-01', 3, 1, 2, '{}'::jsonb)`,
      [hash, DATE],
    );
  }
  // Run 1 is on an earlier universe. Runs 2 and 3 are the rules, scored twice. Run 4 is
  // the model arm, which covers two of the three members. Run 5 is a later trial of the
  // model arm on one package. Run 6 is a dry run. Run 7 asked about every member and got
  // nothing back.
  for (const [id, hash, dry] of [
    [1, "old", false], [2, "now", false], [3, "now", false],
    [4, "now", false], [5, "now", false], [6, "now", true], [7, "now", false],
  ] as const) {
    await db.query(
      `INSERT INTO run (id, universe_hash, scoring_date, dry_run) VALUES ($1, $2, $3, $4)`,
      [id, hash, DATE, dry],
    );
  }
  // `b` was deprecated and `c` got its advisory against a later scoring date. Neither
  // makes a case here.
  for (const [pkg, date, kind] of [
    ["a", DATE, "advisory"], ["b", DATE, "deprecated"], ["c", LATER, "advisory"],
  ] as const) {
    await db.query(
      `INSERT INTO outcome (pkg_name, as_of_date, kind, source_id, confidence)
       VALUES ($1, $2, $3, 'GHSA-1', 'strong')`,
      [pkg, date, kind],
    );
  }
  for (const [pkg, date, releases, downloads] of [
    ["a", DATE, 4, 5000], ["a", LATER, 9, 9999], ["b", DATE, 0, null],
  ] as const) {
    await db.query(
      `INSERT INTO snapshot (pkg_name, as_of_date, version_count, releases_last_90d,
                             releases_last_365d, downloads_prior_month)
       VALUES ($1, $2, 9, $3, $3, $4)`,
      [pkg, date, releases, downloads],
    );
  }
  for (const pkg of MEMBERS) {
    await score(1, "popularity", pkg, 0.1);
    await score(2, "popularity", pkg, 0.2);
    await score(3, "popularity", pkg, 0.3);
    await score(6, "popularity", pkg, 0.6);
    await score(7, "llm-x:forecast-named", pkg, null);
  }
  await score(1, "retired", "a", 0.9);
  await score(4, "llm-x:forecast-named", "a", 0.8);
  await score(4, "llm-x:forecast-named", "b", 0.4);
  await score(5, "llm-x:forecast-named", "a", 0.1);
});

afterAll(async () => {
  await db.close();
});

describe("latestScores", () => {
  it("keeps the rules on the board after a model arm has run", async () => {
    // The case that broke. The page read the newest run, so once run 4 existed the rule
    // policies in run 3 were gone from it. The trial, the dry run and the run that failed
    // must not count.
    const got = await latestScores(db, "now", MEMBERS, DATE);
    expect(got.map((p) => [p.policy, p.runId])).toEqual([
      ["llm-x:forecast-named", 4],
      ["popularity", 3],
    ]);
  });

  it("counts a member the run never scored as no answer, not as absent", async () => {
    const model = (await latestScores(db, "now", MEMBERS, DATE))[0]!;
    expect(model.rows.map((r) => r.pkg_name)).toEqual(MEMBERS);
    expect(model.rows[2]).toMatchObject({ score: null, abstain: false, parse_status: "error" });
  });

  it("labels and describes each member as of the scoring date only", async () => {
    const { rows } = (await latestScores(db, "now", MEMBERS, DATE))[1]!;
    expect(rows.map((r) => r.is_case)).toEqual([true, false, false]);
    expect(rows.map((r) => r.releases_last_90d)).toEqual([4, 0, 0]);
    expect(rows.map((r) => r.downloads_prior_month)).toEqual([5000, null, null]);
  });
});

describe("what the page says about the table", () => {
  it("says the model beats popularity only when it does", () => {
    const board = (forecast: number) =>
      new Map([
        ["popularity", 0.529], ["age", 0.357],
        ["llm-flash-lite:forecast-named", forecast], ["llm-flash-lite:practitioner-named", 0.5],
      ]);
    expect(verdict(board(0.814)).rules).toBe("None of the other rules beats popularity.");
    expect(verdict(board(0.814)).model).toMatch(/^The model does when .*\(0\.814\)/);
    expect(verdict(board(0.186)).model).toMatch(/^The model does not either when .*\(0\.186\)/);
    expect(verdict(new Map([["popularity", 0.4], ["age", 0.6]]))).toEqual({
      rules: "Rules that beat popularity: age.",
      model: "",
    });
  });

  it("keeps the probe questions off the leaderboard", () => {
    expect(["llm-x:recall", "llm-x:reidentify"].map(isProbe)).toEqual([true, true]);
    expect(["llm-x:forecast-blind", "popularity"].map(isProbe)).toEqual([false, false]);
  });

  it("measures what matching on download band takes out of download count", async () => {
    const { bands } = JSON.parse(await readFile("universe/universe.json", "utf8")) as {
      bands: Bands;
    };
    expect(bandAuc(bands, "controls_drawn")).toBe(0.5);
    expect(bandAuc(bands, "controls_available")).toBeCloseTo(0.8, 2);
    expect(topBandShare(bands, "cases")).toBeCloseTo(0.365, 3);
    expect(topBandShare(bands, "controls_available")).toBeCloseTo(0.052, 3);
  });
});

describe("the sealed ledger", () => {
  it("names the days that have no file", () => {
    expect(missingDays(["2026-11-30", "2026-12-02", "2026-12-03"])).toEqual(["2026-12-01"]);
    expect(missingDays(["2026-09-06"])).toEqual([]);
    expect(missingDays([])).toEqual([]);
  });

  it("counts a file with no score in it as empty, not as a day, even the newest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "truthlag-"));
    const row = (policy: string, value: number | null) =>
      JSON.stringify({ pkg: "a", policy, score: value });
    const seal = (name: string, rows: string[]) =>
      writeFile(join(dir, name), ["{}", ...rows].join("\n") + "\n");
    await seal("2026-09-06.jsonl", [row("age", 1)]);
    await seal("2026-09-07.jsonl", [row("age", null), row("popularity", null)]);
    await seal("2026-09-09.jsonl", [row("popularity", null), row("age", 1), row("age", 0)]);
    await seal("2026-09-10.jsonl", [row("popularity", null), row("age", null)]);
    // The unnamed file from F16 must not count as anything.
    await seal(".jsonl", [row("age", 1)]);
    expect(await readLedger(dir)).toEqual({
      days: ["2026-09-06", "2026-09-09"],
      empty: ["2026-09-07", "2026-09-10"],
      missing: ["2026-09-08"],
      rowsInNewest: 2,
      silentPolicies: ["popularity"],
    });
    await rm(dir, { recursive: true });
  });

  it("reports an absent ledger as no days", async () => {
    expect(await readLedger(join(tmpdir(), "truthlag-no-such-directory"))).toEqual({
      days: [], empty: [], missing: [], rowsInNewest: 0, silentPolicies: [],
    });
  });
});
