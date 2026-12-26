# truthlag

**Do npm dependency risk signals actually predict anything?**

Everyone ranks packages by something: downloads, staleness, release cadence, provenance,
an aggregate health score. Few people have measured whether those signals beat sorting by
download count. An earlier study, [Zahan et al., 2022](https://arxiv.org/abs/2210.14884),
found that npm and PyPI packages with higher security scores had more reported
vulnerabilities, not fewer.

truthlag is not another scanner. It is a ruler for the scanners.

It reconstructs what was knowable about a package on **2023-01-01**, scores it with
several competing policies using only information available that day, and then checks
what actually happened over the following three and a half years.

---

## Status

**Retrospective arm scored, 75 cases short (see below). The Gemini arm has been run; the two Claude arms are registered and priced, and deliberately unrun.**

```
policy          AUC           95% CI  scored abstain no_ans  top10% falseflag
popularity    0.529   [0.503, 0.553]   99.5%   0.2%   0.3%   12.6%  32.8%
random        0.504   [0.479, 0.529]   99.7%   0.0%   0.3%    9.5%  47.5%
cadence       0.402   [0.381, 0.424]   98.6%   1.1%   0.3%    5.9%     n/a*
composite     0.372   [0.348, 0.394]   99.7%   0.0%   0.3%    5.3%   8.1%
age           0.357   [0.334, 0.380]   99.7%   0.0%   0.3%    5.6%     n/a*

rules beating popularity: none
* falseflag cannot be anything but 0 for a staleness-ranked policy. See F12.
```

These are the rule rows of `npm run report`, which prints the model rows beside them. The
0.2% `abstain` for `popularity` is five packages whose download lookup failed (HTTP 429).
Read it as no answer.

**No rule beats download count, and download count barely beats chance**: 0.529 against a
0.504 floor, with an interval whose lower bound is 0.503. That interval draws packages one at
a time. Drawing whole repositories puts its lower bound at 0.499, and then it includes
chance. Read the second half with care. Controls are matched to cases on download band, so
most of what download count knows is taken out by design
([limitations](#known-limitations-stated-first-rather-than-last)). The three policies built
from actual health signals land far *below* chance, and the raw features say why:

```
              n   days stale   rel/90d   versions      downloads   repo   install hook
controls  2,561        110.9     14.70      139.4      8,141,850    92%           1.6%
cases       643         65.5     17.63      229.9     15,400,220    97%           6.2%
```

The other 11 controls could not be reconstructed. They are left out of these averages, not
counted as zero.

Packages that received an advisory were **fresher by 45 days**, shipped **more often**,
had **1.6x the version history**, and were more likely to be developed in public. Every
health signal points the wrong way. The one exception is the install hook, at 6.2% against
1.6%, the only input here that is a risk marker rather than a health marker. (The cases
were also 1.9x more downloaded, but with the bands matched, that is not a finding.)

"Stale means risky" is inverted against this ground truth, and the gap stays between
packages with similar downloads. One likely reason is attention: a vulnerability has to be
**found** and reported. Another is that active packages keep adding new code. This data
cannot separate the two. Inverted, `age` scores 0.643, higher than any of the five rules as
written.

**On matched controls, the model beats download count or ties it, depending on what it is
asked.** `gemini-2.5-flash` read the first 8,000 characters of each package's README and the
first 3,000 of its `package.json`, as they stood that day. Asked whether an advisory would
be published, it scores **0.814**, the best number in the benchmark. Asked whether a
developer should adopt the package, the same model on the same text scores 0.529, which is
where download count lands. The advisory question also tells the model that someone has to
find and report the flaw. The adoption question does not mention advisories. One caveat: the
text is from that day, but the model was trained on data up to January 2025. On advisories
published before that date it scores 0.827, on the later ones 0.802. See
**[F17](FINDINGS.md)**.

> These figures replace an earlier run on 383 cases. A bug in the case-pool probe had
> silently dropped every scoped package, and every plain-named one that shared a request
> with them, `ajv`, `axios` and `body-parser` included. The repaired set is 68% larger, and
> the gap between the best and the worst rule roughly doubled. The packages the bug removed
> were fresher and released more often than the ones it kept, so the broken sample leaned
> toward the conventional wisdom.
>
> The repair was not complete. It recorded failed lookups as zero downloads, so 75 more
> scoped packages, `@babel/core` and `@babel/traverse` among them, belong in the cases and
> are not there yet. In a trial run with them put back, no rule's AUC moved by more than
> 0.005. The model was not run on them. See **[F14](FINDINGS.md)**.

**[Full results page →](https://sudoeffortsss.github.io/truthlag/)**

Scoring the rules costs nothing and calls no model. The model arm cost $14.78.

| stage | state |
|---|---|
| API feasibility, ground truth, scoring date | ✅ F1–F7 |
| schema and migrations | ✅ 10 tables |
| universe frozen | ✅ 3,215 packages, hash `00ecc34b2137ea` |
| ingest and reconstruction | ✅ 3,204 of 3,215 (F8 describes the first draw) |
| rule policies and harness | ✅ F11–F14 |
| **first numbers** | ✅ **above, $0** |
| Gemini arm | ✅ 19,188 calls, $14.78, F15 and F17 |
| Claude arms | ⏸ registered and priced, cutoffs verified (F15), no client yet, **deliberately unrun** |
| prospective arm | ✅ running since 2026-09-06, predictions for 105 of the first 109 days |

`npm run estimate` prints what running the model arms would cost and exits without
calling anything. Spending is a decision with a number attached; the project does not
make it quietly.

The Gemini arm ran and cost **$14.78** for 19,188 calls. The two Claude arms are priced
at **$90.51 batched** together, over the hard ceiling of $50 that `BudgetGate` throws at
rather than warns about. Haiku alone, at $30.17, would fit under it. So "deliberately
unrun" is a choice as well as a limit: whether three to six times the price buys more
accuracy is worth asking, and nobody has paid for the answer yet. The price is in the
estimator's output rather than in a footnote.

Read [`FINDINGS.md`](./FINDINGS.md) first — it is the most useful thing in here.

---

## The three rules that make this a benchmark and not a dashboard

**1. Anything unanswerable stays in the denominator.**
A package that could not be fetched and a model response that will not parse are both
recorded as `no_answer`, never dropped. Silently excluding records like that is how "94% of
packages are healthy" becomes a lie. One gap stays open: an advisory nobody has published
yet is invisible here. When this was written, on 2026-09-05, a CVSS 9.5 advisory
(`GHSA-2xp9-vwfh-vxw4`) returned 404 from both the GitHub and OSV APIs. It was published
three days later.

**2. Abstention is scored separately from being wrong.**
A policy may decline to answer and say how much evidence it had. The leaderboard reports
the abstention rate. The harness also computes what share of the declined packages were
cases, though no report prints that yet.

**3. The headline number never comes without 1 and 2.**
The harness returns coverage with every AUC, and asking the report to hide it
(`npm run report -- --no-report-unknowns`) exits with an error.

> The idea behind rule 3 is not ours. Andrew Nesbitt, who runs ecosyste.ms, put it
> better: treating a missing signal as a low score is the most serious error you can
> make, because rendered out, `null` and `0` look identical. truthlag turns that
> sentence into an assertion that halts the program.

---

## Method in one paragraph

Take the 4,334 `GHSA-*` advisories published between 2023-01-01 and 2026-09-01, resolve
them to the npm packages they affect, and keep the ones that were genuinely alive on the
scoring date: at least 1,000 downloads in December 2022 and at least one release in the
preceding year. That yields **643 cases**, 75 short of the 718 that meet the rule (F14).
Match each 1:4 with controls that had no advisory in the window, in the same download band
and with the same style of name (`@org/name` or plain). Controls were picked from a snapshot
dated 2022-11-09, so 135 of them had slipped under 1,000 downloads by December. With those
removed and the bands kept at 1:4, `popularity` scores about 0.53. Reconstruct every
package's state as of 2023-01-01 from registry data that still exists today. Score with
competing policies, including two that must be beaten for any of this to matter: `random`
and `popularity`. Compare against what actually happened.

Malware advisories (`MAL-*`) are excluded on purpose. They are 96.8% of the npm advisory
corpus and a completely different phenomenon. See `FINDINGS.md` F3.

---

## Policies under test

Cheap deterministic policies score every package:

| policy | what it uses |
|---|---|
| `random` | nothing — the floor. A signal that cannot beat this is noise |
| `popularity` | download rank alone — **the control group that matters** |
| `age` | days since last publish |
| `cadence` | change in release rhythm |
| `composite` | a weighted blend, in the style of an aggregate health score |

`provenance` is missing on purpose: npm provenance reached GA in September 2023, after
the scoring date, and exactly one package had an attestation to measure (F5, F8). It is
not built for the prospective arm either: the daily job runs the five rules above.

Then a language model reads the text the rules never open, the README and `package.json` as
they stood on the scoring date, and returns a structured judgement with an explicit
abstain option:

| policy | model | published cutoff | cases pre/post | cost |
|---|---|---|---|---|
| `llm-flash-lite` | Gemini 2.5 Flash | 2025-01 | 312 / 331 | **$14.78 spent**, 19,188 calls |
| `llm-haiku` | Claude Haiku 4.5 | 2025-07 | 377 / 266 | $30.17 batched, not run |
| `llm-sonnet` | Claude Sonnet 5 | 2026-01 | 457 / 186 | $60.34 batched, not run |

The first row keeps the name it was registered under. Flash-Lite was listed by the API but
returned 404 when called, so what ran is `gemini-2.5-flash`: the same published cutoff, at
three times the input price and six times the output price.

Three tiers are registered so that "which model" is an axis the benchmark can measure
rather than a decision someone has to defend: **how much accuracy does three to six times
the price buy?** Only the first has run. Every score carries its own token count and
dollar cost. (The table mixes two prices: the $14.78 was paid at list price, and the Claude
figures are batch prices, which are half of list. All three batched come to $10.04, $30.17
and $60.34, which is where three to six times comes from. These are estimates from ten
calls, at 2,613 input tokens per call. The full Gemini run averaged 1,662, so real bills
could be lower.)

**The cutoff column is a hard requirement, not documentation.** Every case in the
evaluation set carries a GHSA publication date, and a model trained past that date may be
recalling the advisory rather than predicting it. The only defence is to split the cases
at the model's cutoff and compare the strata, so `assertStratifiable()` refuses to price
or run an arm whose cutoff is unpublished, or whose split leaves a stratum too small to
tell its own AUC from chance.

That requirement cost us the obvious choice. `gemini-3.1-flash-lite` was registered here
first; its model card states no cutoff at all. Nor do the newer 3.x cards help, because
where they do give a date they immediately hedge it — *"March 2026 … in others they may
experience the model's knowledge is limited to January 2025"* — which is not a boundary
anything can be split on. The 2.5 generation was the newest Gemini with an unhedged date when
this was registered, and it happens to split this set 312/331, the most balanced of the three.

Anthropic's own documentation disagrees with itself on Haiku 4.5, publishing *"Reliable
knowledge cutoff | Feb 2025"* and *"Training data cutoff | Jul 2025"* on the same page.
That is registered as an experiment rather than routed around: score both boundaries and
see which one performance actually steps at.

---

## Known limitations, stated first rather than last

**Advisories measure scrutiny, not danger.** 37% of our positives are packages doing over
a million downloads a month, against 5.2% of the packages eligible as controls. A
vulnerability has to be *found* to become an advisory, and nobody is looking at a package
with three downloads a month. This bias sits underneath everything here and sampling cannot
fix it. (`FINDINGS.md` F4)

**The label asks only whether an advisory was published in the window.** Whether it affects
the version that was live on 2023-01-01 was checked afterwards: 515 of the 643 cases have at
least one that does. `color` does not. It is a case because version 5.0.1 shipped malware in
2025, while 4.2.3 was live. Ten more should not be there: their only advisories had already
been withdrawn when the set was drawn. Without those ten no score moves by more than 0.004,
and keeping just the 515 moves none by more than 0.01. (`FINDINGS.md` F13, F18)

**Download count is handicapped here by design.** Controls are matched to cases on download
band, which takes out most of what `popularity` knows, and 0.529 is what is left. Against
all 71,732 eligible controls, the band alone would score about 0.80. What the matched set
asks is narrower: with sizes evened out between the two groups, does the signal still rank
the packages that got an advisory higher?

**Ground truth arrives late.** Median disclosure lag for npm vulnerabilities is about
31.5 months, counted from the first affected release ([Zerouali et al.,
2021](https://arxiv.org/abs/2106.06747)), so recent events are badly under-observed. The
scoring date is set three and a half years back for exactly this reason, and the residual
bias is still real.

**Maintainer changes have not been tested, though they could be.** This section used to say
the registry keeps no history of them. It keeps most of it: every version carries the
maintainer list from the day it was published. Two things cannot be read back. A change made
between two releases has no date, and a version that is pulled takes its details with it.
The prospective arm records how many maintainers each package has, from 2026-09-09 onward,
and from 2026-09-06 for the 610 packages that were already in the first universe. That shows
someone joining or leaving, but not a swap. (`FINDINGS.md` F19)

**The prospective arm has no popularity baseline yet.** The daily job does not fetch
download counts, so `popularity` gives no package a score, in any file. Until that is
fixed, the ledger can compare the other rules with `random` but not with the control that
matters.

**The live version is the last one published, not the one `npm install` gave.** npm does not
keep which version carried the `latest` tag on a past day. For 358 of the 3,204 packages the
last release before 2023-01-01 was a pre-release, and for another 86 it was a fix to an older
line. The README and `package.json` the model read come from that same release. Counting
stable releases alone, `age` scores 0.368 instead of 0.357. (`probe/latest_version.mts`)

**The intervals treat packages as independent, and many are not.** The 643 cases come from
543 repositories, and one advisory accounts for eight of them. Drawing whole repositories
instead of single packages widens the intervals: the model asked about advisories goes from
[0.796, 0.832] to [0.790, 0.836], `popularity` from [0.503, 0.553] to [0.499, 0.560], and the
model asked about adoption from [0.504, 0.554] to [0.495, 0.560]. The first result stands.
The other two then include 0.5. (`probe/repository_draw.mts`)

**The model was never shown 17 of the packages.** Eleven could not be reconstructed and
six had no readable tarball. The results page counts them as no answer. Of the rest, 186
shipped no README, so the model judged them on `package.json` alone, and 780 READMEs filled
the 8,000 character cap.

**Case-control changes what the numbers mean.** The positive rate is set by the design,
not by nature, so `precision@k` is not directly interpretable and AUC is the headline
instead.

**The universe is not npm.** It is packages with real usage and real advisories. Nothing
here extrapolates to the 4.3 million package registry as a whole.

---

## Two arms

**Retrospective** produces the numbers, and carries the unavoidable problem of every
backtest: we already know how the story ended.

**Prospective** answers that. A scheduled GitHub Action snapshots the current state, runs
the five rules, writes the predictions to `predictions/YYYY-MM-DD.jsonl`, and commits
them before the outcomes exist. The git history is public, and GitHub recorded its own run
for every daily seal within seconds of the commit, so the dates do not rest on git alone.

The schedule is daily and the record is not perfect. Of the 109 days up to 2026-12-23,
three have no file and one has a file with no predictions in it. 2026-09-07 was sealed with
an empty date, so no package could be reconstructed and all 9,575 of its rows are errors.
2026-09-08 is missing because the same bug had stopped the job (F16). 2026-12-01 and
2026-12-15 are missing because GitHub started those runs so late that they crossed
midnight UTC and took the next day's date. The gaps stay as gaps. The first file covers
the earlier universe of 1,915 packages; the current one starts on 2026-09-09.

It will not produce a meaningful result for a long time — the base rate is low and
disclosure is slow. It is running anyway, and saying so is the point.

---

## Reproducing this

The database is [PGlite](https://github.com/electric-sql/pglite): real Postgres compiled
to WASM, running in-process. No Docker, no server, nothing to install beyond npm
packages. That is a deliberate choice — a benchmark nobody can re-run is a blog post.

```bash
npm install
npm run migrate     # creates the schema
npm test            # no network; one test is that storing the same fetch twice adds no rows
```

The scores are not in this repository. `npm run ingest`, `npm run snapshot`, `npm run score`
and `npm run report` rebuild the rule table at no cost, by fetching all 3,215 packages from
npm again. The model arm cannot be repeated with the same model: since 2026-12-01 Google
sends `gemini-2.5-flash` requests to `gemini-3.5-flash-lite`, whose cutoff is hedged (F15).

The probe scripts behind the findings are in `probe/`. The ones that sample use a fixed
seed, but they draw from the live registry or the local database, so a re-run can pick
different packages. Most of the Python ones save their raw results next to them as JSON.

---

## Documents

- **[`FINDINGS.md`](./FINDINGS.md)** — what we assumed, tested, and had to change. Start here.
- **[`BLUEPRINT.md`](./BLUEPRINT.md)** — the full design, including what we deliberately are not doing.

---

## Author

**Allen Cai** · [LinkedIn](https://www.linkedin.com/in/cheng-cai-woodmont/) · [GitHub](https://github.com/sudoeffortsss)

Corrections and refutations are welcome and will be credited — that is rather the point
of publishing the method before the results.

---

## License

**Code.** Copyright 2026 Cheng (Allen) Cai. All rights reserved. You may read this code and run it on your own computer. You may not use, copy, change, or redistribute it, or present it as your own work. See [LICENSE](LICENSE).

**Data.** [CC BY-SA 4.0](DATA_LICENSE.md). The share-alike term is inherited from
[ecosyste.ms](https://ecosyste.ms), whose historical open data release (© 2022 Andrew
Nesbitt) is what makes point-in-time reconstruction possible at all.

Versions published before this change, made on 2026-12-27, were released under Apache-2.0.
