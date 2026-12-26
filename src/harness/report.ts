/**
 * Prints the leaderboard.
 *
 *   npx tsx src/harness/report.ts
 *   npx tsx src/harness/report.ts --no-report-unknowns   # demonstrates rule 3
 *
 * This is the first place in the pipeline that reads `outcome`. Everything before it —
 * ingest, reconstruction, scoring — ran without ever seeing a label.
 *
 * The scores come from `latestScores`, the same function the results page uses. This file
 * used to read the newest run by itself, so once the model arm had run it printed the
 * model and no rules.
 */

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, openDb } from "../db/migrate.js";
import { readUniverse } from "../ingest/registry.js";
import { isProbe, latestScores } from "../report/leaderboard.js";
import { SCORING_DATE } from "../snapshot/build.js";
import { computeMetrics } from "./metrics.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const HIDE_UNKNOWNS = process.argv.includes("--no-report-unknowns");

function pct(x: number): string {
  return Number.isNaN(x) ? "   n/a" : `${(x * 100).toFixed(1).padStart(5)}%`;
}

async function main(): Promise<void> {
  // Rule 3, enforced before anything is read, so it also answers on a fresh clone.
  if (HIDE_UNKNOWNS) {
    console.error(
      `refusing to print a headline metric.\n` +
        `  --no-report-unknowns suppresses the abstention and no_answer columns,\n` +
        `  and an AUC without them is not a number this benchmark will stand behind.\n` +
        `  See BLUEPRINT.md section 7, rule 3.`,
    );
    process.exit(2);
  }

  const db = await openDb();
  try {
    await migrate(db);

    const { universe_hash: universeHash } = JSON.parse(
      await readFile(join(ROOT, "universe", "universe.json"), "utf8"),
    ) as { universe_hash: string };
    const members = (await readUniverse()).map((m) => m.name);
    const scores = (await latestScores(db, universeHash, members, SCORING_DATE)).filter(
      (p) => !isProbe(p.policy),
    );
    if (scores.length === 0) {
      console.error("no run found on the frozen universe; run src/policies/run.ts first");
      process.exit(1);
    }

    console.log(`truthlag report`);
    console.log(`  runs          : ${[...new Set(scores.map((p) => p.runId))].sort((a, b) => a - b).join(", ")}`);
    console.log(`  scoring date  : ${SCORING_DATE}`);
    console.log(`  universe hash : ${universeHash.slice(0, 16)}...`);
    console.log(`  headline      : AUC (case-control makes precision@k uninterpretable)\n`);

    const results = scores.map((p) => computeMetrics(p.policy, p.rows));
    results.sort((a, b) => (b.ok ? b.auc : -1) - (a.ok ? a.auc : -1));
    const width = Math.max(...results.map((m) => m.policy.length));

    console.log(
      `  ${"policy".padEnd(width)} ${"AUC".padStart(6)} ${"95% CI".padStart(16)}  ` +
        `${"cases".padStart(5)} ${"ctrls".padStart(5)}  ${"scored".padStart(6)} ` +
        `${"abstain".padStart(7)} ${"no_ans".padStart(6)}  ${"top10%".padStart(6)} ` +
        `${"falseflag".padStart(9)}`,
    );
    console.log(`  ${"-".repeat(width + 89)}`);

    for (const m of results) {
      if (!m.ok) {
        console.log(`  ${m.policy.padEnd(width)} REFUSED  ${m.reason}`);
        continue;
      }
      const ci = `[${m.aucCi.lo.toFixed(3)}, ${m.aucCi.hi.toFixed(3)}]`;
      // A rate that cannot be anything but zero is marked, not printed as if it were a
      // measurement (FINDINGS.md F12).
      const ff = m.guardrails.falseFlagIsTautological
        ? "    n/a*"
        : pct(m.guardrails.activeControlFalseFlagRate);
      console.log(
        `  ${m.policy.padEnd(width)} ${m.auc.toFixed(3).padStart(6)} ${ci.padStart(16)}  ` +
          `${String(m.casesScored).padStart(5)} ${String(m.controlsScored).padStart(5)}  ` +
          `${pct(m.coverage.scoredFraction)} ${pct(m.coverage.abstainRate)} ` +
          `${pct(m.coverage.noAnswerRate)}  ` +
          `${pct(m.guardrails.topDecileCaseRecall)} ${ff}`,
      );
    }

    const baseline = results.find((m) => m.ok && m.policy === "popularity");
    const floor = results.find((m) => m.ok && m.policy === "random");
    console.log(`\n  reading this table:`);
    console.log(
      `    AUC 0.5 is chance. Above 0.5 means the policy ranks cases above controls.`,
    );
    console.log(
      `    An interval containing 0.500 means chance is not excluded at this sample size.`,
    );
    const chancy = results.filter((m) => m.ok && m.aucCi.includesChance);
    if (chancy.length > 0) {
      console.log(
        `    indistinguishable from chance: ` +
          chancy.map((m) => (m.ok ? m.policy : "")).join(", "),
      );
    }
    const taut = results.filter((m) => m.ok && m.guardrails.falseFlagIsTautological);
    if (taut.length > 0) {
      console.log(
        `\n    * falseflag is n/a for ${taut.map((m) => (m.ok ? m.policy : "")).join(", ")}: ` +
          `these rank by staleness, so no actively maintained control can enter their\n` +
          `      riskiest decile and the rate is 0 by construction, not by precision.`,
      );
    }
    if (floor?.ok) {
      console.log(`    random     = ${floor.auc.toFixed(3)}  <- the floor`);
    }
    if (baseline?.ok) {
      console.log(
        `    popularity = ${baseline.auc.toFixed(3)}  <- the number every other ` +
          `policy has to beat`,
      );
      const beaten = results.filter(
        (m) => m.ok && !m.policy.includes(":") && m.policy !== "popularity" &&
          m.policy !== "random" && m.auc > baseline.auc,
      );
      console.log(
        `\n  rules beating popularity: ` +
          (beaten.length === 0
            ? `none`
            : beaten.map((m) => (m.ok ? `${m.policy} (${m.auc.toFixed(3)})` : "")).join(", ")),
      );
    }

    console.log(
      `\n  Reminder on interpretation: cases are packages that received a GHSA advisory,\n` +
        `  and advisories are found by people looking. 37% of cases sit above a million\n` +
        `  monthly downloads. These numbers measure agreement with where attention went,\n` +
        `  not with where danger was. See FINDINGS.md F4.`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
